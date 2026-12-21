import { request } from './api.js';
import { node } from './state.js';

const stamp = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });
const navBadge = document.querySelector('#unread-badge');
const mailBadge = document.querySelector('#mail-badge');
const noticeTab = document.querySelector('[data-mail-tab="notices"]');
const inboxTab = document.querySelector('[data-mail-tab="inbox"]');
const memberLink = document.querySelector('#nav-member');

function showBadge(element, count) {
  element.hidden = !count;
  element.textContent = count > 99 ? '99+' : String(count);
}

function showUnread(unread) {
  showBadge(navBadge, unread.total);
  showBadge(mailBadge, unread.total);
  inboxTab.textContent = unread.mail ? '收件匣（' + unread.mail + '）' : '收件匣';
  noticeTab.textContent = unread.notices ? '通知（' + unread.notices + '）' : '通知';
  memberLink.setAttribute('aria-label', unread.total ? '選單，' + unread.total + ' 則未讀' : '選單');
}

async function refreshUnread() {
  try {
    showUnread((await request('/api/voyage/notices?count=1', { auth: true })).unread);
  } catch {
    // 未讀數字只是提示，讀不到就先不顯示。
  }
}

// ---------- 站內信箱 ----------
const tabs = [...document.querySelectorAll('[data-mail-tab]')];
const panels = {
  inbox: document.querySelector('#mail-inbox'), sent: document.querySelector('#mail-sent'),
  compose: document.querySelector('#mail-compose'), blocked: document.querySelector('#mail-blocked'), notices: document.querySelector('#mail-notices'),
};
const mailStatus = document.querySelector('#mail-status');
const compose = panels.compose;
const search = document.querySelector('#mail-search');
const results = document.querySelector('#mail-results');
const recipientLabel = document.querySelector('#mail-recipient');
const mailText = document.querySelector('#mail-text');
const mailCount = document.querySelector('#mail-count');
const remainingLabel = document.querySelector('#mail-remaining');
const sendButton = document.querySelector('#mail-send');
let current = 'inbox';
let info = { remaining: null, limit: 10, maxChars: 1000, blocked: [] };
let recipient;
let operation;
let searching;

function setRemaining(value) {
  info.remaining = value;
  remainingLabel.textContent = value === null ? '' : '本日剩餘 ' + value + ' 封（每天最多 ' + info.limit + ' 封）';
  syncSend();
}

function syncSend() {
  sendButton.disabled = !recipient || !mailText.value.trim() || info.remaining === 0;
  if (info.remaining === 0 && !mailStatus.textContent) mailStatus.textContent = '今天的寄信額度已用完，明天再寄。';
}

async function loadInfo() {
  try {
    info = await request('/api/voyage/mail?info=1', { auth: true });
    setRemaining(info.remaining);
  } catch (error) {
    mailStatus.textContent = error.message;
  }
}

function dialogFor(title, build) {
  const dialog = node('dialog', '', 'crew-dialog');
  dialog.setAttribute('aria-label', title);
  const form = node('form', '');
  form.method = 'dialog';
  const feedback = node('p', '');
  feedback.setAttribute('role', 'status');
  const actions = node('div', '', 'actions');
  const cancel = node('button', '取消', 'button secondary');
  cancel.type = 'button';
  cancel.addEventListener('click', () => dialog.close());
  const confirm = node('button', '確認', 'button');
  actions.append(cancel, confirm);
  const fields = build(feedback);
  form.append(...fields, actions, feedback);
  dialog.append(node('h2', title), form);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return { form, confirm, feedback, close: () => dialog.close() };
}

function reportDialog(mail, onDone) {
  let reason;
  const { form, confirm, feedback, close } = dialogFor('檢舉這封信', () => {
    const label = node('label', '檢舉原因（會連同這封信交給督導）');
    reason = document.createElement('textarea');
    reason.rows = 4;
    reason.maxLength = 500;
    reason.required = true;
    label.append(reason);
    return [node('p', '只有這一封信和你寫的原因會交給督導，其他信件督導看不到。'), label];
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    confirm.disabled = true;
    try {
      await request('/api/voyage/mail', { auth: true, body: { action: 'report', id: mail.id, reason: reason.value } });
      close();
      onDone();
    } catch (error) {
      feedback.textContent = error.message;
      confirm.disabled = false;
    }
  });
}

function blockDialog(mail, onDone) {
  const { form, confirm, feedback, close } = dialogFor('封鎖 ' + mail.fromName, () => [
    node('p', '封鎖後，對方寄來的信不會進你的收件匣，也不會通知你。對方不會知道自己被封鎖。你隨時可以在「封鎖名單」解除。'),
  ]);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    confirm.disabled = true;
    try {
      await request('/api/voyage/mail', { auth: true, body: { action: 'block', userId: mail.from } });
      close();
      onDone();
    } catch (error) {
      feedback.textContent = error.message;
      confirm.disabled = false;
    }
  });
}

function inboxItem(mail) {
  const item = node('details', '', 'card mail-item' + (mail.read ? '' : ' unread'));
  const summary = node('summary', '');
  const head = node('span', '', 'mail-head');
  head.append(node('strong', mail.fromName), node('span', stamp.format(mail.timestamp), 'post-date'));
  summary.append(head);
  const tag = node('span', '新', 'mail-tag new');
  tag.hidden = mail.read;
  summary.append(' ', tag);
  const body = node('p', mail.body, 'mail-body');
  const actions = node('div', '', 'actions');
  const reply = node('button', '回信', 'button secondary');
  const report = node('button', '檢舉', 'button secondary');
  const block = node('button', '封鎖', 'button secondary');
  for (const control of [reply, report, block]) control.type = 'button';
  reply.addEventListener('click', () => { chooseRecipient({ id: mail.from, name: mail.fromName }); select('compose'); });
  report.addEventListener('click', () => reportDialog(mail, () => { mailStatus.textContent = '已檢舉，督導會查看這封信。'; }));
  block.addEventListener('click', () => blockDialog(mail, () => { item.remove(); mailStatus.textContent = '已封鎖。'; refreshUnread(); }));
  actions.append(reply, report, block);
  item.append(summary, body, actions);
  let marked = mail.read;
  item.addEventListener('toggle', async () => {
    if (!item.open || marked) return;
    marked = true;
    try {
      await request('/api/voyage/mail', { auth: true, body: { action: 'read', id: mail.id } });
      item.classList.remove('unread');
      tag.hidden = true;
      refreshUnread();
    } catch (error) {
      marked = false;
      mailStatus.textContent = error.message;
    }
  });
  return item;
}

function sentItem(mail) {
  const item = node('article', '', 'card mail-item');
  const head = node('div', '', 'mail-head');
  head.append(node('strong', '寄給 ' + mail.toName), node('span', stamp.format(mail.timestamp), 'post-date'));
  item.append(head, node('p', mail.body, 'mail-body'), node('span', mail.read ? '已讀' : '已送出', 'mail-tag'));
  return item;
}

async function loadBox(box) {
  const panel = panels[box];
  panel.replaceChildren(node('p', '正在載入…'));
  try {
    const { mails, next } = await request('/api/voyage/mail?box=' + box, { auth: true });
    const render = box === 'inbox' ? inboxItem : sentItem;
    panel.replaceChildren(...(mails.length ? mails.map(render) : [node('p', box === 'inbox' ? '收件匣是空的。' : '還沒有寄出的信。')]));
    if (next) panel.append(node('p', '只顯示最近的信件。', 'post-date'));
  } catch (error) {
    panel.replaceChildren(node('p', error.message));
  }
}

async function loadBlocked() {
  await loadInfo();
  const panel = panels.blocked;
  if (!info.blocked.length) {
    panel.replaceChildren(node('p', '目前沒有封鎖任何人。'));
    return;
  }
  panel.replaceChildren(...info.blocked.map(person => {
    const row = node('div', '', 'card notice-item');
    const unblock = node('button', '解除封鎖', 'button secondary');
    unblock.type = 'button';
    unblock.addEventListener('click', async () => {
      unblock.disabled = true;
      try {
        await request('/api/voyage/mail', { auth: true, body: { action: 'unblock', userId: person.id } });
        mailStatus.textContent = '已解除封鎖。';
        loadBlocked();
        refreshUnread();
      } catch (error) {
        mailStatus.textContent = error.message;
        unblock.disabled = false;
      }
    });
    row.append(node('strong', person.name || '成員'), unblock);
    return row;
  }));
}

function chooseRecipient(person) {
  recipient = person;
  recipientLabel.textContent = '收件人：' + person.name;
  recipientLabel.hidden = false;
  results.replaceChildren();
  operation = undefined;
  syncSend();
}

function select(name) {
  current = name;
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.mailTab === name));
  for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== name;
  mailStatus.textContent = '';
  if (name === 'inbox' || name === 'sent') loadBox(name);
  if (name === 'compose') loadInfo();
  if (name === 'blocked') loadBlocked();
  if (name === 'notices') loadNotices();
}

for (const tab of tabs) tab.addEventListener('click', () => select(tab.dataset.mailTab));

search.addEventListener('input', () => {
  clearTimeout(searching);
  const query = search.value.trim();
  if (!query) { results.replaceChildren(); return; }
  searching = setTimeout(async () => {
    try {
      const { members } = await request('/api/voyage/mail-members?q=' + encodeURIComponent(query), { auth: true });
      results.replaceChildren(...(members.length ? members.map(person => {
        const choice = node('button', person.name, 'button secondary');
        choice.type = 'button';
        choice.addEventListener('click', () => chooseRecipient(person));
        return choice;
      }) : [node('p', '找不到這個暱稱。', 'post-date')]));
    } catch (error) {
      mailStatus.textContent = error.message;
    }
  }, 300);
});

mailText.addEventListener('input', () => {
  mailCount.textContent = Array.from(mailText.value).length + ' / ' + info.maxChars;
  operation = undefined;
  syncSend();
});

compose.addEventListener('submit', async event => {
  event.preventDefault();
  const text = mailText.value.trim();
  if (!recipient || !text || sendButton.disabled) return;
  if (!operation || operation.text !== text || operation.to !== recipient.id) {
    operation = { text, to: recipient.id, operationId: crypto.randomUUID() };
  }
  sendButton.disabled = true;
  try {
    const data = await request('/api/voyage/mail', { auth: true, body: { action: 'send', ...operation } });
    mailText.value = '';
    mailCount.textContent = '0 / ' + info.maxChars;
    operation = undefined;
    mailStatus.textContent = '已送出給 ' + recipient.name + '。' + (data.remaining === 0 ? '今天的寄信額度已用完。' : '');
    setRemaining(data.remaining);
  } catch (error) {
    mailStatus.textContent = error.message;
    if (error.status === 429) setRemaining(0);
  } finally {
    syncSend();
  }
});

// ---------- 站內通知 ----------
const noticesList = document.querySelector('#notices-list');
const noticesStatus = document.querySelector('#notices-status');
const pushMail = document.querySelector('#push-mail');
const pushComment = document.querySelector('#push-comment');

function openPost(notice) {
  if (notice.kind === 'attend' || notice.kind === 'digest') {
    location.hash = '#gatherings';
    return;
  }
  const url = new URL(location.href);
  url.search = '';
  url.searchParams.set('post', notice.threadKind + '.' + notice.threadId);
  url.hash = '#post';
  history.pushState(null, '', url);
  window.dispatchEvent(new Event('hashchange'));
}

function noticeItem(notice) {
  const item = node('article', '', 'card notice-item' + (notice.read ? '' : ' unread'));
  const text = node('div', '');
  text.append(node('strong', notice.text), node('p', stamp.format(notice.timestamp), 'post-date'));
  const open = node('button', notice.kind === 'attend' || notice.kind === 'digest' ? '查看聚會' : '查看貼文', 'button secondary');
  open.type = 'button';
  open.addEventListener('click', async () => {
    if (!notice.read) {
      try { await request('/api/voyage/notices', { auth: true, body: { action: 'read', id: notice.id } }); } catch { /* 仍然前往貼文 */ }
      refreshUnread();
    }
    openPost(notice);
  });
  item.append(text, open);
  return item;
}

async function loadNotices() {
  noticesStatus.textContent = '正在載入…';
  try {
    const data = await request('/api/voyage/notices', { auth: true });
    noticesList.replaceChildren(...data.notices.map(noticeItem));
    noticesStatus.textContent = data.notices.length ? '' : '目前沒有通知。';
    pushMail.checked = data.settings.pushMail;
    pushComment.checked = data.settings.pushComment;
    showUnread(data.unread);
  } catch (error) {
    noticesStatus.textContent = error.message;
  }
}

document.querySelector('#notices-read-all').addEventListener('click', async () => {
  try {
    const data = await request('/api/voyage/notices', { auth: true, body: { action: 'readAll' } });
    noticesList.replaceChildren(...data.notices.map(noticeItem));
    showUnread(data.unread);
  } catch (error) {
    noticesStatus.textContent = error.message;
  }
});

for (const [input, key] of [[pushMail, 'pushMail'], [pushComment, 'pushComment']]) {
  input.addEventListener('change', async () => {
    try {
      await request('/api/voyage/notices', { auth: true, body: { action: 'settings', [key]: input.checked } });
      noticesStatus.textContent = '已儲存推播設定。';
    } catch (error) {
      input.checked = !input.checked;
      noticesStatus.textContent = error.message;
    }
  });
}

function onRoute() {
  if (location.hash === '#notifications') { current = 'notices'; location.replace('#mailbox'); return; }
  if (location.hash === '#mailbox') { loadInfo(); select(current); }
  else refreshUnread();
}

// 船員名片的「寫站內信」：帶著收件人直接進寫信頁
document.addEventListener('voyage-compose-mail', ({ detail }) => {
  search.value = '';
  chooseRecipient(detail);
  current = 'compose';
  if (location.hash === '#mailbox') select('compose');
  else location.hash = '#mailbox';
});

window.addEventListener('hashchange', onRoute);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshUnread(); });
setInterval(() => { if (!document.hidden) refreshUnread(); }, 120000);
onRoute();
refreshUnread();

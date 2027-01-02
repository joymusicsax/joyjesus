// 團契主題討論頁：教案（讀 Notion）、靈修教練、主題簡報、認領角色、發文，以及這一週的討論貼文
import { lineAvatar, request } from './api.js';
import { node } from './state.js';
import { ownPostControls } from './post-management.js';
import { discussionActions, discussionLabels } from './replies.js';
import { coverFrame } from './cover-edit.js';
import { render } from './guide.js';
import { openPostShare } from './post-actions.js';

const list = document.querySelector('#series-topic-list');
const title = document.querySelector('#series-topic-title');
const meta = document.querySelector('#series-topic-meta');
const status = document.querySelector('#series-topic-status');
const more = document.querySelector('#series-topic-more');
const coverBox = document.querySelector('#topic-cover');
const lessonBody = document.querySelector('#topic-lesson-body');
const slides = document.querySelector('#topic-slides');
const rolesBox = document.querySelector('#topic-roles');
const form = document.querySelector('#topic-compose-form');
const prompt = document.querySelector('#topic-compose-prompt');
const composeBody = document.querySelector('#topic-compose-body');
const text = document.querySelector('#topic-compose-text');
const feedback = document.querySelector('#topic-compose-status');
const me = document.querySelector('#topic-me');
const shareButton = document.querySelector('#topic-share-card') || document.createElement('button');   // 頁面是舊版時也不要當掉
const joinButton = document.querySelector('#topic-join') || document.createElement('button');
const joinStatus = document.querySelector('#topic-join-status') || document.createElement('p');
const zoomLink = document.querySelector('#topic-zoom') || document.createElement('a');
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
const dayFormat = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
let thread;
let week;
let cursor;
let serial = 0;
let operation;

const topicOf = () => week && { title: week.topic || '第 ' + week.n + ' 週', date: week.date };

function card(entry, previous) {
  const article = node('article', '', 'card topic-post');
  article.dataset.id = entry.id;
  const head = node('div', '', 'post-head');
  const avatar = node('span', entry.author.slice(0, 1), 'avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const who = node('div', '', 'post-who');
  const time = node('time', dateFormat.format(entry.timestamp), 'post-date');
  time.dateTime = new Date(entry.timestamp).toISOString();
  who.append(node('h3', entry.author), time);
  const label = entry.intent && entry.intent !== 'comment' ? discussionLabels[entry.intent] : '團契討論';
  head.append(avatar, who, node('span', '📖 ' + label, 'post-tag post-tag-reflection'));
  article.append(head, node('p', entry.body, 'post-text'), discussionActions(entry, false, topicOf()));
  if (entry.mine) article.append(ownPostControls(entry, 'reflection', result => {
    if (result.removed) article.remove();
    else card({ ...entry, ...result.post }, article);
    document.dispatchEvent(new Event('voyage-discussion-updated'));
  }));
  if (previous) previous.replaceWith(article);
  else list.append(article);
}

async function loadPosts(current) {
  more.hidden = true;
  const params = new URLSearchParams({ kind: 'series', threadId: thread });
  if (cursor) params.set('cursor', cursor);
  const data = await request('/api/voyage/replies?' + params, { auth: true });
  if (current !== serial) return;
  for (const entry of data.entries) if (!list.querySelector('[data-id="' + entry.id + '"]')) card(entry);
  cursor = data.next;
  more.hidden = !cursor;
  status.textContent = list.childElementCount ? '' : '還沒有人分享，來當第一個吧。';
}

// ---- 認領角色：會前禱告／聚會司會／主題主講 ----
function paintRoles(data) {
  if (!data.roles) { rolesBox.hidden = true; return; }
  rolesBox.hidden = false;
  rolesBox.replaceChildren(...data.roles.map(role => {
    const box = node('div', '', 'role-box');
    const act = async (action, memberId) => {
      box.classList.add('busy');
      try {
        const next = await request('/api/voyage/series-role', { auth: true, body: { thread, role: role.key, action, ...(memberId ? { memberId } : {}) } });
        week = { ...week, ...next };
        paintRoles(next);
      } catch (error) {
        status.textContent = error.message;
        box.classList.remove('busy');
      }
    };
    const person = (name, pending) => {
      const row = node('span', '', 'role-person');
      const avatar = node('span', name.slice(0, 1), 'avatar');
      avatar.setAttribute('aria-hidden', 'true');
      row.append(avatar, node('span', name));
      return pending ? [row, node('span', '待確認', 'role-pending')] : [row];
    };
    const head = node('span', role.label, 'role-label');
    const holder = role.holders[0];
    if (holder) {
      const body = person(holder.name + (role.holders.length > 1 ? ' 等' + role.holders.length + '人' : ''), false);
      const content = node(role.mine === 'holder' && !data.locked ? 'button' : 'div', '', 'role-main');
      content.append(head, ...body);
      if (content.localName === 'button') {
        content.type = 'button';
        content.title = '點一下可以退出這個角色';
        content.addEventListener('click', () => { if (confirm('要退出「' + role.label + '」嗎？')) act('release'); });
      }
      box.append(content);
      if (data.canApprove) {
        const clear = node('button', '移除', 'role-action');
        clear.type = 'button';
        clear.addEventListener('click', () => { if (confirm('要移除 ' + holder.name + ' 的「' + role.label + '」嗎？')) act('clear', holder.id); });
        box.append(clear);
      }
    } else if (role.pending) {
      const own = role.mine === 'pending';
      const content = node(own ? 'button' : 'div', '', 'role-main');
      content.append(head, ...person(role.pending.name, true));
      if (own) {
        content.type = 'button';
        content.title = '點一下取消認領';
        content.addEventListener('click', () => act('release'));
      }
      box.append(content);
      if (data.canApprove) {
        const actions = node('span', '', 'role-actions');
        const ok = node('button', '確認', 'role-action');
        const no = node('button', '退回', 'role-action');
        for (const button of [ok, no]) button.type = 'button';
        ok.addEventListener('click', () => act('approve', role.pending.id));
        no.addEventListener('click', () => act('reject', role.pending.id));
        actions.append(ok, no);
        box.append(actions);
      }
    } else {
      const claim = node(data.locked ? 'div' : 'button', '', 'role-main');
      claim.append(head, node('span', data.locked ? '本場無人認領' : '點擊認領', 'role-claim'));
      if (!data.locked) {
        claim.type = 'button';
        claim.addEventListener('click', () => act('claim'));
      }
      box.append(claim);
    }
    return box;
  }));
}

// ---- 參加聚會（舉手）----
const isIn = () => ['待確認', '已確認'].includes(week?.attendance);
function paintJoin() {
  // 聚會過了就不再給會議連結
  const url = /^https?:\/\/[^\s]+$/.test(week?.meetingUrl || '') && !week.ended ? week.meetingUrl : '';
  zoomLink.hidden = !url;
  if (url) zoomLink.href = url;
  else zoomLink.removeAttribute('href');
  joinButton.hidden = !week || week.ended;
  joinButton.textContent = isIn() ? '已參加' : '我要參加';
  joinButton.setAttribute('aria-pressed', String(isIn()));
  joinButton.disabled = week?.attendance === '已確認';
}
async function setJoined(on) {
  const current = serial;
  joinButton.disabled = true;
  joinStatus.textContent = '';
  try {
    const result = await request('/api/series/report', { auth: true, body: { thread, date: week.date, on } });
    if (current !== serial) return;
    week.attendance = (result.on ?? Boolean(result.already)) ? '待確認' : null;
    paintJoin();
    joinStatus.textContent = isIn() ? '已登記參加，聚會見。' : '已取消參加。';
    document.dispatchEvent(new Event('voyage-series-updated'));
  } catch (error) {
    if (current !== serial) return;
    paintJoin();
    joinStatus.textContent = error.message;
  }
}
joinButton.addEventListener('click', () => {
  if (!week) return;
  if (!isIn() || confirm('要取消參加嗎？')) setJoined(!isIn());
});
// 從聚會提醒卡片按「我要參加」進來：直接登記，網址上的指令用過就拿掉
function joinFromCard() {
  const url = new URL(location.href);
  if (url.searchParams.get('action') !== 'join' || url.searchParams.get('series') !== thread) return;
  url.searchParams.delete('action');
  history.replaceState(history.state, '', url);
  if (!week.ended && !isIn()) setJoined(true);
  else if (isIn()) joinStatus.textContent = '你已經登記參加了。';
}

async function open() {
  const match = /^#series-discussion\/([a-f0-9]{32}\.[1-5])$/.exec(location.hash);
  if (!match) return;
  const current = ++serial;
  if (thread !== match[1]) {
    text.value = '';
    operation = undefined;
    composeBody.hidden = true;
  }
  thread = match[1];
  week = undefined;
  cursor = undefined;
  title.textContent = '團契主題討論';
  meta.textContent = '';
  coverBox.replaceChildren();
  lessonBody.replaceChildren();
  slides.hidden = true;
  shareButton.hidden = true;
  rolesBox.hidden = true;
  joinButton.hidden = true;
  zoomLink.hidden = true;
  zoomLink.removeAttribute('href');
  joinStatus.textContent = '';
  list.replaceChildren();
  more.hidden = true;
  status.textContent = '正在載入…';
  try {
    const data = await request('/api/voyage/series?week=' + encodeURIComponent(thread), { auth: true, fresh: true });
    if (current !== serial) return;
    week = data.week;
    title.textContent = week.topic || '第 ' + week.n + ' 週';
    meta.textContent = week.series + '・' + dayFormat.format(new Date(week.date + 'T00:00:00+08:00'));
    const picture = week.cover || week.visual;
    const reopen = () => { document.dispatchEvent(new Event('voyage-series-updated')); open(); };
    // 每一週有自己的封面（沒設就用系列的預設圖）；系列預設封面是整個系列共用。按鈕都在圖片右上角
    const options = [];
    if (week.canEditCover && week.eventId) options.push({ kind: 'event', id: week.eventId, hasCover: Boolean(week.cover), noun: '本週封面' });
    if (week.canEditCover) options.push({ kind: 'series', id: thread.split('.')[0], hasCover: Boolean(week.visual), noun: '系列預設封面' });
    if (picture || options.length) coverBox.append(coverFrame({ src: picture, options, onDone: reopen }));
    // 教案直接顯示 Notion 這一週頁面的內容
    lessonBody.replaceChildren(...(week.lessonBlocks?.length ? render(week.lessonBlocks) : [node('p', '這週的教案還沒放上來。', 'post-date')]));
    shareButton.hidden = false;
    if (week.slides) { slides.href = week.slides; slides.hidden = false; }
    paintRoles(week);
    paintJoin();
    joinFromCard();
    await loadPosts(current);
  } catch (error) {
    if (current === serial) status.textContent = error.message;
  }
}

// ---- 行內發文 ----
function showComposer(on) {
  composeBody.hidden = !on;
  prompt.hidden = on;
  if (on) text.focus();
}
prompt.addEventListener('focus', () => showComposer(true));
document.querySelector('#topic-compose-cancel').addEventListener('click', () => { showComposer(false); feedback.textContent = ''; });
more.addEventListener('click', () => loadPosts(serial).catch(error => { status.textContent = error.message; more.hidden = false; }));

form.addEventListener('submit', async event => {
  event.preventDefault();
  const value = text.value.trim();
  if (!value || !week) return;
  const intent = form.elements.intent.value;
  if (operation?.text !== value || operation.intent !== intent) operation = { text: value, intent, operationId: crypto.randomUUID() };
  const buttons = form.querySelectorAll('[type=submit]');
  buttons.forEach(button => { button.disabled = true; });
  const current = serial;
  try {
    const data = await request('/api/voyage/replies', { auth: true, body: { kind: 'series', threadId: thread, ...operation } });
    operation = undefined;
    text.value = '';
    feedback.textContent = '';
    showComposer(false);
    if (current === serial) {
      card(data.reply);
      status.textContent = '';
    }
    document.dispatchEvent(new Event('voyage-discussion-updated'));
    document.dispatchEvent(new Event('voyage-gift-updated'));
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
});

shareButton.addEventListener('click', () => {
  if (!week) return;
  const own = url => typeof url === 'string' && url.startsWith(location.origin + '/api/voyage/cover?') ? url : '';
  openPostShare('series', thread, { content: {
    label: '線上團契主題討論', title: week.topic || '第 ' + week.n + ' 週',
    meta: dayFormat.format(new Date(week.date + 'T00:00:00+08:00')) + '・' + week.series, image: own(week.cover || week.visual), link: week.meetingUrl || '',
  } });
});

lineAvatar().then(url => {
  if (!url) return;
  const picture = document.createElement('img');
  picture.src = url;
  picture.alt = '';
  picture.referrerPolicy = 'no-referrer';
  me.replaceChildren(picture);
}).catch(() => {});

window.addEventListener('hashchange', open);
open();

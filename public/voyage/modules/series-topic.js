// 團契主題討論頁：教案、靈修雲、分享與發問，以及這一週的討論貼文
import { request } from './api.js';
import { node } from './state.js';
import { ownPostControls } from './post-management.js';
import { discussionActions, discussionLabels } from './replies.js';

const list = document.querySelector('#series-topic-list');
const meta = document.querySelector('#series-topic-meta');
const status = document.querySelector('#series-topic-status');
const more = document.querySelector('#series-topic-more');
const lessonDialog = document.querySelector('#lesson-dialog');
const composer = document.querySelector('#topic-compose');
const form = document.querySelector('#topic-compose-form');
const text = document.querySelector('#topic-compose-text');
const feedback = document.querySelector('#topic-compose-status');
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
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

async function open() {
  const match = /^#series-discussion\/([a-f0-9]{32}\.[1-5])$/.exec(location.hash);
  if (!match) return;
  const current = ++serial;
  if (thread !== match[1]) {
    text.value = '';
    operation = undefined;
  }
  thread = match[1];
  week = undefined;
  cursor = undefined;
  meta.textContent = '';
  list.replaceChildren();
  more.hidden = true;
  status.textContent = '正在載入…';
  try {
    const data = await request('/api/voyage/series?week=' + encodeURIComponent(thread), { auth: true });
    if (current !== serial) return;
    week = data.week;
    meta.textContent = week.series + '・' + week.date + (week.topic ? '・' + week.topic : '');
    await loadPosts(current);
  } catch (error) {
    if (current === serial) status.textContent = error.message;
  }
}

// 教案是純文字；裡面的 https 網址變成可以點的連結
function linked(value) {
  return value.split(/(https:\/\/[^\s，。、）)]+)/).map((part, index) => {
    if (!(index % 2)) return part;
    const link = node('a', part);
    link.href = part;
    link.target = '_blank';
    link.rel = 'noopener';
    return link;
  });
}

document.querySelector('#topic-lesson').addEventListener('click', () => {
  if (!week) return;
  document.querySelector('#lesson-title').textContent = '參考教案｜' + (week.topic || '第 ' + week.n + ' 週');
  document.querySelector('#lesson-text').replaceChildren(...linked(week.lesson || '這週的教案還沒放上來。'));
  lessonDialog.showModal();
});
document.querySelector('#topic-share').addEventListener('click', () => {
  if (!week) return;
  feedback.textContent = '';
  composer.showModal();
});
composer.querySelector('[data-close]').addEventListener('click', () => composer.close());
more.addEventListener('click', () => loadPosts(serial).catch(error => { status.textContent = error.message; more.hidden = false; }));

form.addEventListener('submit', async event => {
  event.preventDefault();
  const value = text.value.trim();
  if (!value) return;
  const intent = form.elements.intent.value;
  if (operation?.text !== value || operation.intent !== intent) operation = { text: value, intent, operationId: crypto.randomUUID() };
  const buttons = form.querySelectorAll('[type=submit]');
  buttons.forEach(button => { button.disabled = true; });
  const current = serial;
  try {
    const data = await request('/api/voyage/replies', { auth: true, body: { kind: 'series', threadId: thread, ...operation } });
    operation = undefined;
    text.value = '';
    composer.close();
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

window.addEventListener('hashchange', () => {
  for (const dialog of [composer, lessonDialog]) if (dialog.open) dialog.close();
  open();
});
open();

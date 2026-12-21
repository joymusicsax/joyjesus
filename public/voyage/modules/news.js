// 船員消息：船長發公告，每則都是可以按愛心、留言的貼文
import { request } from './api.js';
import { node } from './state.js';
import { postActions } from './post-actions.js';
import { replyPanel } from './replies.js';

const list = document.querySelector('#news-list');
const status = document.querySelector('#news-status');
const add = document.querySelector('#news-add');
const composer = document.querySelector('#news-compose');
const form = document.querySelector('#news-compose-form');
const scope = document.querySelector('#news-scope');
const text = document.querySelector('#news-text');
const feedback = document.querySelector('#news-compose-status');
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
let entries = [];
let operation;

const tag = entry => node('span', entry.scope === 'all' ? '全團契' : entry.boat || '小船', 'post-tag' + (entry.scope === 'all' ? '' : ' post-tag-reflection'));

// 每則公告就是一張貼文卡：愛心、留言直接在卡片上展開／收起，不跳頁
function card(entry) {
  const article = node('article', '', 'news-item');
  const head = node('div', '', 'post-head');
  const avatar = node('span', entry.author.slice(0, 1), 'avatar');
  avatar.setAttribute('aria-hidden', 'true');
  const who = node('div', '', 'post-who');
  who.append(node('h3', entry.author), node('span', dateFormat.format(entry.timestamp), 'post-date'));
  head.append(avatar, who, tag(entry));
  article.append(head, node('p', entry.body, 'post-text'),
    postActions('announce', entry.id, replyPanel('announce', entry.id), { noShare: true }));
  if (entry.mine) {
    const remove = node('button', '刪除公告', 'button secondary');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      if (!confirm('要刪除這則公告嗎？')) return;
      remove.disabled = true;
      try {
        await request('/api/voyage/news', { auth: true, body: { remove: true, id: entry.id } });
        entries = entries.filter(item => item.id !== entry.id);
        renderList();
      } catch (error) {
        remove.disabled = false;
        article.append(node('p', error.message));
      }
    });
    article.append(remove);
  }
  return article;
}

function renderList() {
  list.replaceChildren(...entries.map(card));
  status.textContent = entries.length ? '' : '目前沒有公告。';
}

async function load() {
  if (location.hash !== '#gifts') return;
  status.textContent = entries.length ? '' : '正在載入公告…';
  try {
    const data = await request('/api/voyage/news', { auth: true });
    entries = data.entries;
    add.hidden = !data.targets.length;
    scope.replaceChildren(...data.targets.map(target => new Option(target.label, target.value)));
    renderList();
  } catch (error) {
    status.textContent = error.message;
  }
}

add.addEventListener('click', () => { feedback.textContent = ''; composer.showModal(); });
composer.querySelector('[data-close]').addEventListener('click', () => composer.close());
form.addEventListener('submit', async event => {
  event.preventDefault();
  const value = text.value.trim();
  if (!value) return;
  if (operation?.text !== value || operation.scope !== scope.value) operation = { text: value, scope: scope.value, operationId: crypto.randomUUID() };
  const buttons = form.querySelectorAll('[type=submit]');
  buttons.forEach(button => { button.disabled = true; });
  try {
    const { entry } = await request('/api/voyage/news', { auth: true, body: operation });
    operation = undefined;
    text.value = '';
    composer.close();
    entries = [entry, ...entries.filter(item => item.id !== entry.id)];
    renderList();
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
});
window.addEventListener('hashchange', () => {
  if (composer.open) composer.close();
  load();
});
load();

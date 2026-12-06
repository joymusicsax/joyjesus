import { login, request } from './api.js';
import { node, read, write } from './state.js';

const load = document.querySelector('#member-prayer-load');
const list = document.querySelector('#member-prayer-list');
const status = document.querySelector('#member-prayer-status');
const more = document.querySelector('#member-prayer-more');
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeZone: 'Asia/Taipei' });
const shown = new Set();
let nextCursor;
let loaded = false;
let loading = false;

export function renderLegacyPrayer(post, { timeline = false } = {}) {
  const card = node('article', '', timeline ? 'card' : 'member-prayer-post');
  if (timeline) card.append(node('p', '🙏 請求代禱', 'eyebrow'));
  card.append(node('h3', post.name));
  const time = new Date(post.time);
  if (post.time && Number.isFinite(+time)) {
    const date = node('time', dateFormat.format(time), 'post-date');
    date.dateTime = time.toISOString();
    card.append(date);
  }
  card.append(node('p', post.text, 'post-text'));
  const feedback = node('p', '');
  feedback.setAttribute('role', 'status');
  const pray = node('button', '', 'button secondary');
  const key = 'voyage-member-prayer-' + post.id;
  pray.type = 'button';
  pray.disabled = read(key, false);
  pray.textContent = pray.disabled ? '已代禱' : '為你禱告';
  const form = node('form', '');
  const label = node('label', '匿名回應代禱');
  const input = document.createElement('textarea');
  input.rows = 2;
  input.maxLength = 1000;
  input.required = true;
  label.append(input);
  const submit = node('button', '送出回應', 'button secondary');
  form.append(label, submit);
  const history = node('details', '', 'shared-replies');
  history.append(node('summary', '查看先前回應'));
  const responses = node('div', '');
  const replyStatus = node('p', '');
  replyStatus.setAttribute('role', 'status');
  history.append(responses, replyStatus);
  let reading = false;
  let readHistory = false;
  async function loadReplies() {
    if (reading || readHistory || !history.open) return;
    reading = true;
    replyStatus.textContent = '正在載入回應…';
    try {
      const { replies } = await request('/api/board/replies?post=' + encodeURIComponent(post.id), { auth: true });
      responses.replaceChildren(...replies.map(reply => {
        const item = node('div', '', 'reply');
        item.append(node('strong', reply.name), node('p', reply.text, 'post-text'));
        return item;
      }));
      replyStatus.textContent = replies.length ? '' : '目前沒有回應。';
      readHistory = true;
    } catch (error) {
      replyStatus.textContent = error.message;
    } finally {
      reading = false;
    }
  }
  history.addEventListener('toggle', loadReplies);
  pray.addEventListener('click', async () => {
    pray.disabled = true;
    try {
      await request('/api/board/heart', { auth: true, body: { id: post.id } });
      write(key, true);
      pray.textContent = '已代禱';
      document.dispatchEvent(new Event('voyage-official-task-updated'));
    } catch (error) {
      feedback.textContent = error.message;
      pray.disabled = false;
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    submit.disabled = true;
    try {
      await request('/api/board/replies', { auth: true, body: { post: post.id, text, anon: true } });
      if (input.value.trim() === text) input.value = '';
      readHistory = false;
      if (history.open) loadReplies();
      feedback.textContent = '已送出匿名回應。';
      document.dispatchEvent(new Event('voyage-official-task-updated'));
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  card.append(pray, history, form, feedback);
  return card;
}

async function loadPosts({ older = false, signIn = false } = {}) {
  if (loading || (older && !nextCursor)) return;
  loading = true;
  load.disabled = more.disabled = true;
  status.textContent = '正在載入代禱事項…';
  try {
    if (signIn && !await login()) return;
    const query = new URLSearchParams({ kind: 'pray' });
    if (older) query.set('cursor', nextCursor);
    const { posts, next } = await request('/api/board?' + query, { auth: true });
    if (!older) {
      shown.clear();
      list.replaceChildren();
    }
    for (const post of posts) {
      if (shown.has(post.id)) continue;
      shown.add(post.id);
      list.append(renderLegacyPrayer(post));
    }
    loaded = true;
    nextCursor = next;
    more.hidden = !nextCursor;
    load.hidden = true;
    status.textContent = shown.size ? '' : '目前沒有團契代禱事項。';
  } catch (error) {
    status.textContent = error.message;
    load.hidden = older;
    load.textContent = error.status === 401 ? '使用 LINE 登入' : '重新載入團契代禱';
  } finally {
    loading = false;
    load.disabled = more.disabled = false;
  }
}

function loadOnEntry() {
  if (location.hash === '#prayer-board' && !loaded) loadPosts();
}
load.addEventListener('click', () => loadPosts({ signIn: true }));
more.addEventListener('click', () => loadPosts({ older: true }));
window.addEventListener('hashchange', loadOnEntry);
loadOnEntry();

import { login, request } from './api.js';
import { node } from './state.js';
import { postActions } from './post-actions.js';
import { replyPanel } from './replies.js';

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
  // 回覆都走新系統（文字或錄音、只能公開）；先前在舊系統的回應仍會唯讀顯示。
  const history = replyPanel('legacy', post.id, [], undefined, { prayer: true, canPrivate: false, legacyPostId: post.id });
  card.append(postActions('legacy', post.id, history, {
    content: { label: '代禱事項', title: post.anon ? '匿名旅人' : post.name, body: post.text },
  }));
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

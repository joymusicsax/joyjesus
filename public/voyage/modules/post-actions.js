import { request } from './api.js';
import { node, read, write } from './state.js';

const icons = {
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  comment: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3H13a8.5 8.5 0 0 1 8 8v.5Z',
  share: 'M12 16V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2',
};
const stats = new Map();
const observers = new WeakMap();
const visibility = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) if (isIntersecting) {
    visibility.unobserve(target);
    observers.get(target)();
  }
});

function action(icon, label, count) {
  const button = node('button', '', 'post-action post-action-' + icon);
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', icons[icon]);
  svg.append(path);
  button.append(svg);
  if (count) button.append(node('span', '…'));
  return button;
}

export function postUrl(kind, id) {
  const url = new URL('/liff/', location.origin);
  const env = new URL(location.href).searchParams.get('env');
  if (env) url.searchParams.set('env', env);
  if (kind === 'event') url.hash = 'event-discussion/' + id;
  else url.searchParams.set('post', kind + '.' + id);
  return url.href;
}

export function openPostShare(kind, id, { published = false, privatePost = false } = {}) {
  const url = postUrl(kind, id);
  const dialog = node('dialog', '', 'crew-dialog post-share');
  const title = node('h2', published ? '貼文已發布' : '分享貼文');
  const intro = node('p', privatePost ? '這篇貼文僅限自己閱讀。你可以複製連結留存。' :
    '想分享到小船群組，或傳給你的屬靈夥伴嗎？');
  const label = node('label', '貼文連結');
  const input = document.createElement('input');
  input.value = url;
  input.readOnly = true;
  label.append(input);
  const controls = node('div', '', 'actions');
  const copy = node('button', '複製連結', 'button secondary');
  const close = node('button', '關閉', 'button secondary');
  const feedback = node('p', '');
  feedback.setAttribute('role', 'status');
  if (!privatePost) {
    const line = node('a', '分享到 LINE', 'button');
    line.href = 'https://social-plugins.line.me/lineit/share?url=' + encodeURIComponent(url);
    line.target = '_blank';
    line.rel = 'noopener noreferrer';
    controls.append(line);
    if (navigator.share) {
      const share = node('button', '更多分享方式', 'button secondary');
      share.addEventListener('click', async () => {
        try { await navigator.share({ url }); }
        catch (error) { if (error.name !== 'AbortError') feedback.textContent = '可以複製連結後分享。'; }
      });
      controls.append(share);
    }
  }
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url);
      feedback.textContent = '已複製貼文連結。';
    } catch {
      input.select();
      feedback.textContent = '請複製已選取的連結。';
    }
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.setAttribute('aria-label', title.textContent);
  controls.append(copy, close);
  dialog.append(title, intro, label, controls, feedback);
  document.body.append(dialog);
  dialog.showModal();
}

export function refreshPostActions(kind, id) {
  stats.get(kind + ':' + id)?.load(true);
}

export function postActions(kind, id, panel, { privatePost = false, local = false } = {}) {
  const element = node('div', '', 'post-interactions');
  const bar = node('div', '', 'post-actions');
  const heart = action('heart', '按愛心', true);
  const comment = action('comment', '留言', true);
  const share = action('share', '分享');
  const feedback = node('p', '', 'post-action-status');
  feedback.setAttribute('role', 'status');
  comment.setAttribute('aria-expanded', 'false');
  heart.setAttribute('aria-pressed', 'false');
  const key = kind + ':' + id;
  const path = '/api/voyage/interactions';
  const query = new URLSearchParams({ kind, threadId: id });
  let state = stats.get(key);
  if (!state) {
    state = { data: local ? { liked: read('post-heart-' + key, false), comments: 0 } : null, listeners: new Set() };
    state.update = data => {
      state.data = data;
      for (const listener of state.listeners) if (listener() === false) state.listeners.delete(listener);
    };
    state.load = (force = false) => {
      if (local || (state.data && !force)) return Promise.resolve();
      if (!state.pending) {
        state.pending = request(path + '?' + query, { auth: true })
          .then(state.update).catch(() => {}).finally(() => { state.pending = null; });
      }
      return state.pending;
    };
    stats.set(key, state);
  }
  const update = () => {
    if (!element.isConnected) return false;
    if (!state.data) return true;
    heart.setAttribute('aria-pressed', String(state.data.liked));
    heart.setAttribute('aria-label', state.data.liked ? '收回愛心' : '按愛心');
    heart.lastChild.textContent = state.data.hearts ?? Number(state.data.liked);
    comment.lastChild.textContent = state.data.comments;
    comment.setAttribute('aria-label', '留言 ' + state.data.comments + ' 則');
    return true;
  };
  observers.set(element, () => {
    state.listeners.add(update);
    update();
    state.load();
  });
  visibility.observe(element);
  comment.disabled = share.disabled = local;
  if (local) {
    comment.title = share.title = '此錄音儲存在本機裝置';
    comment.lastChild.textContent = '0';
  }
  comment.addEventListener('click', () => { panel.open = !panel.open; });
  panel?.addEventListener('toggle', () => comment.setAttribute('aria-expanded', String(panel.open)));
  panel?.classList.add('post-action-comments');
  share.addEventListener('click', () => openPostShare(kind, id, { privatePost }));
  heart.addEventListener('click', async () => {
    if (state.mutating) return;
    state.mutating = heart.disabled = true;
    feedback.textContent = '';
    try {
      await state.load();
      const liked = !state.data?.liked;
      if (local) {
        write('post-heart-' + key, liked);
        state.update({ liked, comments: 0 });
      } else {
        state.update(await request(path, { auth: true, body: { kind, threadId: id, liked } }));
        if (kind === 'legacy' && liked) document.dispatchEvent(new Event('voyage-official-task-updated'));
      }
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      state.mutating = heart.disabled = false;
    }
  });
  bar.append(heart, comment, share);
  element.append(bar, feedback);
  if (panel) element.append(panel);
  return element;
}

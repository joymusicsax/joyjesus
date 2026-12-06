import { postActions, refreshPostActions } from './post-actions.js';
import { request } from './api.js';
import { node } from './state.js';

export function replyPanel(kind, threadId, localNotes = []) {
  const panel = node('details', '', 'shared-replies');
  panel.append(node('summary', '留言'));
  const list = node('div', '');
  const status = node('p', '');
  status.setAttribute('role', 'status');
  const more = node('button', '讀取更多留言', 'button secondary');
  more.type = 'button';
  more.hidden = true;
  const reload = node('button', '重新載入', 'button secondary');
  reload.type = 'button';
  reload.hidden = true;
  const form = document.createElement('form');
  const label = node('label', '寫留言');
  const text = document.createElement('textarea');
  text.rows = 2;
  text.maxLength = 500;
  text.required = true;
  label.append(text);
  const send = node('button', '送出留言', 'button');
  send.type = 'submit';
  let intent;
  if (kind === 'event' || kind === 'series') {
    const selectLabel = node('label', '留言類型');
    intent = document.createElement('select');
    intent.append(new Option('一般回應', 'comment'), new Option('讀經提問', 'reading-question'));
    selectLabel.append(intent);
    form.append(selectLabel);
  }
  form.append(label, send);
  panel.append(list, more, reload, form, status);
  let cursor;
  let loaded = false;
  let loading = false;
  let operation;
  const ids = new Set();

  function show(entry) {
    if (ids.has(entry.id)) return;
    ids.add(entry.id);
    const row = node('article', '', 'reply');
    row.append(node('strong', entry.author), node('p', entry.body));
    if (kind === 'event') row.append(postActions('reflection', entry.id, replyPanel('reflection', entry.id), {
      content: { label: '團契主題分享', title: entry.author, body: entry.body },
    }));
    list.append(row);
  }

  async function load() {
    if (loading) return;
    loading = true;
    reload.hidden = true;
    try {
      const params = new URLSearchParams({ kind, threadId });
      if (cursor) params.set('cursor', cursor);
      const data = await request('/api/voyage/replies?' + params, { auth: true });
      data.entries.forEach(show);
      cursor = data.next;
      more.hidden = !cursor;
      loaded = true;
      status.textContent = ids.size ? '' : '目前沒有留言。';
    } catch (error) {
      status.textContent = error.message;
      reload.hidden = false;
    } finally {
      loading = false;
    }
  }

  panel.addEventListener('toggle', () => { if (panel.open && !loaded) load(); });
  more.addEventListener('click', load);
  reload.addEventListener('click', load);

  if (localNotes.length) {
    const drafts = node('details', '', 'shared-replies');
    drafts.append(node('summary', '此裝置先前留下的留言'));
    for (const note of localNotes) {
      const row = node('div', '', 'actions');
      const use = node('button', '帶入編輯框', 'button secondary');
      use.type = 'button';
      use.addEventListener('click', () => { text.value = note; text.focus(); });
      row.append(node('p', note), use);
      drafts.append(row);
    }
    panel.append(drafts);
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const value = text.value.trim();
    if (!value || send.disabled) return;
    const category = intent?.value || 'comment';
    if (operation?.text !== value || operation.intent !== category) {
      operation = { text: value, intent: category, operationId: crypto.randomUUID() };
    }
    send.disabled = true;
    try {
      const data = await request('/api/voyage/replies', { auth: true, body: { kind, threadId, ...operation } });
      show(data.reply);
      refreshPostActions(kind, threadId);
      if (['event', 'series', 'reflection'].includes(kind)) {
        document.dispatchEvent(new Event('voyage-discussion-updated'));
      }
      if (text.value.trim() === value) text.value = '';
      operation = undefined;
      status.textContent = '留言已發佈。';
      document.dispatchEvent(new Event('voyage-gift-updated'));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      send.disabled = false;
    }
  });
  return panel;
}

import { ownPostControls } from './post-management.js';
import { postActions, refreshPostActions } from './post-actions.js';
import { request } from './api.js';
import { node } from './state.js';
import { createVoicePlayer } from './voice-player.js';
import { createRecordButton, createVoiceRecorder } from './voice-recorder.js';

export const discussionLabels = { discussion: '發起討論', comment: '回應', 'reading-question': '提問' };

export function gatheringTopicLabel(topic) {
  if (!topic?.date) return topic?.title || '團契討論';
  const date = topic.date.length === 10 ? topic.date :
    new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Taipei' }).format(new Date(topic.date));
  return [topic.title, date].filter(Boolean).join('｜');
}

export function discussionActions(entry, nested = false, topic = entry.topic || entry.discussion) {
  const kind = nested ? 'discussion-reply' : 'reflection';
  const threaded = !nested;
  return postActions(kind, entry.id, threaded ? replyPanel(kind, entry.id) : null, {
    heartOnly: !threaded,
    content: { label: '團契討論', title: gatheringTopicLabel(topic), meta: entry.author, body: entry.body },
  });
}

// options.prayer：請求代禱的留言框，可選文字或錄音，並可選公開或只給原發文者看。
// options.canPrivate：能不能選「只有原發文者看得到」（舊版代禱沒有可驗證的作者，不能選）。
// options.legacyPostId：舊版代禱的 id，用來唯讀顯示舊系統裡先前的回應。
export function replyPanel(kind, threadId, localNotes = [], topic, options = {}) {
  const prayer = Boolean(options.prayer);
  const canPrivate = prayer && options.canPrivate !== false && kind === 'feed';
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
  const label = node('label', '', 'reply-input');
  const text = document.createElement('textarea');
  text.rows = 1;
  text.maxLength = 500;
  text.required = true;
  text.placeholder = '寫留言…';
  text.setAttribute('aria-label', '寫留言');
  text.addEventListener('input', () => { text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight, 160) + 'px'; });
  label.append(text);
  const send = node('button', '送出', 'button reply-send');
  send.type = 'submit';
  form.append(label, send);
  panel.append(list, more, reload, form, status);
  let cursor;
  let loaded = false;
  let loading = false;
  let operation;
  const ids = new Set();
  const urls = [];
  let legacyShown = false;

  function show(entry, previous) {
    if (!previous && ids.has(entry.id)) return;
    ids.add(entry.id);
    const row = node('article', '', 'reply');
    const avatar = node('span', entry.author.slice(0, 1), 'avatar reply-avatar');
    avatar.setAttribute('aria-hidden', 'true');
    const body = node('div', '', 'reply-main');
    const bubble = node('div', '', 'reply-bubble');
    bubble.append(node('strong', entry.author));
    const scoped = ['event', 'series', 'reflection'].includes(kind);
    if (scoped) bubble.append(' ', node('span', discussionLabels[entry.intent] || '回應', 'event-region'));
    if (entry.kind === 'audio') {
      bubble.append(createVoicePlayer({
        label: entry.author + '的錄音回覆',
        load: () => request('/api/voyage/audio?id=' + encodeURIComponent(entry.id), { auth: true, blob: true }),
        register: url => urls.push(url),
      }));
    } else bubble.append(node('p', entry.body));
    body.append(bubble);
    if (prayer && entry.audience === 'private') body.append(node('p', '🔒 只有原發文者與回覆者看得到', 'post-date'));
    if ((prayer || kind === 'announce') && entry.mine) {
      body.append(ownPostControls(entry, 'prayer-reply', () => {
        ids.delete(entry.id);
        row.remove();
        refreshPostActions(kind, threadId);
      }, { removeOnly: true }));
    }
    if (scoped) body.append(discussionActions(entry, kind === 'reflection', topic));
    if (scoped && entry.mine) {
      const target = kind === 'reflection' ? 'discussion-reply' : 'reflection';
      body.append(ownPostControls(entry, target, result => {
        if (result.removed) {
          ids.delete(entry.id);
          row.remove();
          refreshPostActions(kind, threadId);
        } else show(result.post, row);
        document.dispatchEvent(new Event('voyage-discussion-updated'));
      }));
    }
    row.append(avatar, body);
    if (previous) previous.replaceWith(row);
    else list.append(row);
  }

  async function load() {
    if (loading) return;
    loading = true;
    reload.hidden = true;
    try {
      if (options.legacyPostId && !legacyShown) {
        const old = await request('/api/board/replies?post=' + encodeURIComponent(options.legacyPostId), { auth: true });
        legacyShown = true;
        for (const entry of old.replies) {
          const row = node('article', '', 'reply');
          row.append(node('strong', entry.name), node('p', entry.text));
          list.append(row);
          ids.add('old:' + entry.id);
        }
      }
      const params = new URLSearchParams({ kind, threadId });
      if (cursor) params.set('cursor', cursor);
      const data = await request('/api/voyage/replies?' + params, { auth: true });
      data.entries.forEach(entry => show(entry));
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
  // ---- 請求代禱：文字／錄音二擇一，並可選誰看得到 ----
  let mode = 'text';
  let audio;
  let audioOperation;
  let preview;
  let voice;
  let sync = () => {};
  let setAudio = () => {};
  const chosenAudience = () => (form.elements.audience?.value === 'private' ? 'private' : 'public');
  if (prayer) {
    const optionSet = (title, name, choices) => {
      const set = node('fieldset', '', 'reply-options');
      set.append(node('legend', title));
      const group = node('div', '', 'reply-choices');
      set.append(group);
      for (const [value, label, checked] of choices) {
        const choice = node('label', '', 'reply-choice');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = value;
        input.checked = checked;
        choice.append(input, ' ', label);
        group.append(choice);
      }
      return set;
    };
    const modes = optionSet('回覆方式', 'mode', [['text', '文字', true], ['audio', '錄音', false]]);
    const audioBox = node('div', '', 'reply-audio');
    audioBox.hidden = true;
    const recordButton = createRecordButton();
    const previewHolder = node('div', '');
    const remove = node('button', '移除錄音', 'button secondary');
    remove.type = 'button';
    remove.hidden = true;
    audioBox.append(node('p', '錄音會保留到你自己刪除為止。點一下開始、再點一下暫停；準備好就按「送出」。', 'post-date'), recordButton, previewHolder, remove);
    const visibility = canPrivate ? optionSet('誰看得到', 'audience', [
      ['public', '公開（團契成員都看得到）', true], ['private', '只有原發文者看得到', false]]) : null;

    sync = () => {
      const audioMode = mode === 'audio';
      text.required = !audioMode;
      label.hidden = audioMode;
      audioBox.hidden = !audioMode;
      send.textContent = audioMode ? '送出錄音' : '送出';
      remove.hidden = !audio || voice?.active;
      if (!send.dataset.busy) send.disabled = audioMode && !audio && !voice?.active;
    };
    setAudio = blob => {
      audio = blob;
      audioOperation = blob ? { operationId: crypto.randomUUID() } : undefined;
      if (preview) URL.revokeObjectURL(preview);
      preview = undefined;
      previewHolder.replaceChildren(blob ? createVoicePlayer({
        label: '錄音預覽', load: async () => blob, register: url => { preview = url; },
      }) : '');
      sync();
    };
    voice = createVoiceRecorder({
      button: recordButton, hasAudio: () => Boolean(audio),
      onStatus: message => { status.textContent = message; },
      onAudio: setAudio, onReset: () => setAudio(undefined), onChange: sync,
    });
    remove.addEventListener('click', () => setAudio(undefined));
    modes.addEventListener('change', () => {
      mode = form.elements.mode.value;
      if (mode !== 'audio') voice.stop();
      sync();
    });
    panel.addEventListener('toggle', () => { if (!panel.open) voice.stop(); });
    form.replaceChildren(...[modes, label, audioBox, visibility, send].filter(Boolean));
    sync();
  }

  async function submitAudio() {
    send.dataset.busy = '1';
    send.disabled = true;
    try {
      voice.pause();
      await voice.finish();
      if (!audio) {
        status.textContent = '還沒有錄音。';
        return;
      }
      const body = new FormData();
      body.append('kind', kind);
      body.append('threadId', threadId);
      body.append('operationId', audioOperation.operationId);
      body.append('audience', chosenAudience());
      body.append('audio', audio, 'prayer-reply');
      const data = await request('/api/voyage/replies', { auth: true, body });
      show(data.reply);
      refreshPostActions(kind, threadId);
      setAudio(undefined);
      if (form.elements.audience) form.elements.audience.value = 'public';
      status.textContent = '錄音回覆已送出。';
      document.dispatchEvent(new Event('voyage-gift-updated'));
      if (kind === 'legacy') document.dispatchEvent(new Event('voyage-official-task-updated'));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      delete send.dataset.busy;
      voice.render();
      sync();
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (send.disabled) return;
    if (prayer && mode === 'audio') {
      await submitAudio();
      return;
    }
    const value = text.value.trim();
    if (!value) return;
    const category = 'comment';
    const audience = prayer ? chosenAudience() : undefined;
    if (operation?.text !== value || operation.intent !== category || operation.audience !== audience) {
      operation = { text: value, intent: category, operationId: crypto.randomUUID(), ...(audience ? { audience } : {}) };
    }
    send.disabled = true;
    try {
      const data = await request('/api/voyage/replies', { auth: true, body: { kind, threadId, ...operation } });
      show(data.reply);
      if (kind === 'legacy') document.dispatchEvent(new Event('voyage-official-task-updated'));
      refreshPostActions(kind, threadId);
      if (['event', 'series', 'reflection'].includes(kind)) {
        document.dispatchEvent(new Event('voyage-discussion-updated'));
      }
      if (text.value.trim() === value) { text.value = ''; text.style.height = 'auto'; }
      if (form.elements.audience) form.elements.audience.value = 'public';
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

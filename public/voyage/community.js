import { ownPostControls } from './modules/post-management.js';
import { iconLink } from './modules/icons.js';
import { shareDestination } from './modules/line-share.js';
import { openPostShare, postActions } from './modules/post-actions.js';
import { renderLegacyPrayer } from './modules/member-prayer.js';
import { giftRadar, giftScale, giftTotal } from './modules/gifts.js';
import { discussionActions, discussionLabels, gatheringTopicLabel, replyPanel } from './modules/replies.js';
import { login, request } from './modules/api.js';
import { regions } from './modules/places.js';

(() => {
  const feedForm = document.querySelector('#feed-form');
  const feedText = document.querySelector('#feed-text');
  const feedTextLabel = document.querySelector('#feed-text-label');
  const bodyPanel = document.querySelector('#compose-body');
  const audienceDialog = document.querySelector('#audience-dialog');
  const audience = document.querySelector('#audience-form').elements['audience'];
  const anonymousOption = document.querySelector('#prayer-anonymous-option');
  const anonymousInput = document.querySelector('#prayer-anonymous');
  const closeComposer = document.querySelector('#close-compose');
  const suggestions = document.querySelector('#feed-suggestions');
  const count = document.querySelector('#feed-count');
  const recovery = document.querySelector('#feed-recovery');
  const progress = document.querySelector('#feed-progress');
  const confirmation = document.querySelector('#compose-confirm');
  const resume = document.querySelector('#resume-compose');
  const removeRecording = document.querySelector('#record-remove');
  const draftId = 'composer-draft';
  const feedStatus = document.querySelector('#feed-status');
  const feedList = document.querySelector('#feed-list');
  const streamStatus = document.querySelector('#timeline-load-status');
  const pagination = document.querySelector('#feed-sentinel');
  const moreButton = document.querySelector('#feed-more');
  const publishButton = document.querySelector('#feed-publish');
  const recordToggle = document.querySelector('#record-toggle');
  const recordLabel = recordToggle.querySelector('.rec-label');
  const recordTime = recordToggle.querySelector('.rec-time');
  const audioPreview = document.querySelector('#record-preview');
  const profileForm = document.querySelector('#profile-form');
  const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
  const lifetime = 72 * 60 * 60 * 1000;
  const pageSize = 10;
  const kinds = { light: '📝 亮光分享', audio: '✝️ 禱告錄音', prayer: '🙏 請求代禱', reflection: '團契主題分享' };
  let crew = [];
  let posts = [];
  let sharedPosts = [];
  let mySharedPosts = [];
  let sharedNext;
  let legacyPrayers = [];
  let legacyNext;
  const timelineIds = new Set();
  let sharedLoading = false;
  let pendingTextOperation;
  let profile;
  let linePicture;
  let displayed = 0;
  let urls = [];
  let recorder;
  let recordElapsed = 0;
  let recordResumedAt = 0;
  let recordTicker;
  const maxAudioBytes = 7.5 * 1024 * 1024;
  let currentAudio;
  let previewUrl;
  let expiryTimer;
  let database;
  let lastAudioMode = false;
  let savedDraft;
  let publishing = false;
  let selectedAudience = 'public';
  let selectedAnonymous = false;
  let assignedBoat;

  function transact(mode, action) {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('posts', mode);
      const request = action(transaction.objectStore('posts'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('joyjesus-voyage-feed', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('posts', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function allPosts() {
    return sharedPosts.concat(posts.filter(post => post.kind === 'audio' && post.audience === 'public')).sort((first, second) => second.timestamp - first.timestamp);
  }

  function sharePostContent(post) {
    return { label: kinds[post.kind], title: post.author, body: post.body };
  }

  function applyPostChange(post, result, card) {
    const update = entries => entries.flatMap(entry => entry.id !== post.id ? [entry] :
      result.removed ? [] : [{ ...entry, ...result.post }]);
    sharedPosts = update(sharedPosts);
    mySharedPosts = update(mySharedPosts);
    posts = update(posts);
    const section = card.closest('#single-post-content');
    if (section) {
      section.replaceChildren(result.removed ? element('p', '這則內容已刪除。') :
        makePost({ ...post, ...result.post }));
    } else {
      resetFeed(Math.max(displayed, pageSize));
    }
  }

  function sharedAudio(post, article) {
    const player = document.createElement('audio');
    player.controls = true;
    player.hidden = true;
    const button = element('button', '播放禱告錄音', 'button secondary');
    button.type = 'button';
    const status = element('p', '可聆聽至 ' + dateFormat.format(post.expiresAt), 'post-date');
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const blob = await request('/api/voyage/audio?id=' + encodeURIComponent(post.id), { auth: true, blob: true });
        if (!article.isConnected || post.expiresAt <= Date.now()) return;
        player.src = URL.createObjectURL(blob);
        urls.push(player.src);
        player.hidden = false;
        button.hidden = true;
        player.play().catch(() => {});
      } catch (error) {
        status.textContent = error.message;
        button.disabled = false;
      }
    });
    article.append(button, player, status);
  }

  function makePost(post) {
    const article = element('article', '', 'card');
    article.dataset.postId = post.id;
    const time = element('time', dateFormat.format(post.timestamp), 'post-date');
    time.dateTime = new Date(post.timestamp).toISOString();
    const audienceLabel = { private: '・僅限自己', friends: '・限好友' }[post.audience] ?? '';
    article.append(element('p', kinds[post.kind] + audienceLabel, 'eyebrow'), element('h3', post.author), time);
    if (post.body) article.append(element('p', post.body, 'post-text'));
    if (!post.shared && post.kind === 'audio') article.append(element('p', '此裝置的錄音', 'post-date'));
    if (post.shared && post.kind === 'audio') sharedAudio(post, article);
    if (post.audio) {
      const player = document.createElement('audio');
      player.controls = true;
      player.preload = 'none';
      player.setAttribute('aria-label', post.author + '的禱告錄音');
      player.src = URL.createObjectURL(post.audio);
      urls.push(player.src);
      article.append(player, element('p', '可聆聽至 ' + dateFormat.format(post.timestamp + lifetime), 'post-date'));
    }
    const thread = post.threadKind || 'feed';
    article.append(thread === 'reflection' ? discussionActions(post) :
      postActions(thread, post.id, post.shared ? replyPanel(thread, post.id) : null,
        { privatePost: post.audience != null && post.audience !== 'public', local: !post.shared, content: sharePostContent(post) }));
    if (post.mine || post.audio) article.append(ownPostControls(post, thread, result => applyPostChange(post, result, article), {
      localDelete: post.audio ? () => transact('readwrite', store => store.delete(post.id)) : undefined,
    }));
    return article;
  }

  function makeDiscussionPost(post) {
    const article = element('article', '', 'card');
    const { kind, id } = post.discussion;
    const title = gatheringTopicLabel(post.discussion);
    const source = iconLink('返回討論串：' + title, 'discussion');
    source.classList.add('discussion-source');
    source.href = kind === 'reflection' ? shareDestination(kind, id, 'comments') :
      '#' + kind + '-discussion/' + id;
    source.append(element('span', title));
    const heading = element('h3', '');
    heading.append(source);
    const date = element('time', dateFormat.format(post.timestamp), 'post-date');
    date.dateTime = new Date(post.timestamp).toISOString();
    article.append(element('p', '團契主題・' + (discussionLabels[post.intent] || '回應'), 'eyebrow'), heading,
      element('p', post.author, 'post-date'), date, element('p', post.body, 'post-text'), discussionActions(post, kind === 'reflection'));
    if (post.mine) article.append(ownPostControls(post, kind === 'reflection' ? 'discussion-reply' : 'reflection',
      result => applyPostChange(post, result, article)));
    return article;
  }

  function availableTimeline() {
    const newestUnseen = Math.max(
      sharedNext ? sharedPosts.at(-1)?.timestamp ?? Infinity : -Infinity,
      legacyNext ? legacyPrayers.at(-1)?.timestamp ?? Infinity : -Infinity,
    );
    const entries = allPosts().concat(legacyPrayers)
      .filter(post => post.timestamp >= newestUnseen);
    return entries.sort((first, second) => second.timestamp - first.timestamp);
  }

  function appendPage(limit) {
    const pending = availableTimeline().filter(post => !timelineIds.has(post.id));
    const entries = pending.slice(0, Math.max(0, limit - displayed));
    if (entries.length) feedList.querySelector('[data-empty]')?.remove();
    for (const post of entries) {
      const card = post.legacy ? renderLegacyPrayer(post.legacy, { timeline: true }) :
        post.discussion ? makeDiscussionPost(post) : makePost(post);
      feedList.append(card);
      timelineIds.add(post.id);
    }
    displayed += entries.length;
    pagination.hidden = pending.length <= entries.length && !sharedNext && !legacyNext;
  }

  function resetFeed(limit = pageSize) {
    feedList.replaceChildren();
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    displayed = 0;
    timelineIds.clear();
    appendPage(limit);
    if (!displayed && !sharedNext && !legacyNext) {
      const empty = element('p', '目前沒有動態。');
      empty.dataset.empty = '';
      feedList.append(empty);
    }
    renderBoatFeed();
    const prayers = document.querySelector('#prayer-feed');
    const prayerPosts = allPosts().filter(post => post.kind !== 'light' && post.audience !== 'friends' && !post.discussion);
    prayers.replaceChildren(...(prayerPosts.length ? prayerPosts.map(post => {
      const article = makePost(post);
      const response = element('button', '為你禱告', 'button secondary prayer-response');
      response.type = 'button';
      const key = 'voyage-prayer-response-' + post.id;
      try {
        response.disabled = localStorage.getItem(key) === 'yes';
      } catch {
        // The action below reports a storage failure.
      }
      if (response.disabled) response.textContent = '已代禱';
      response.addEventListener('click', () => {
        try {
          localStorage.setItem(key, 'yes');
          response.textContent = '已代禱';
          response.disabled = true;
        } catch {
          response.textContent = '無法儲存，請重試';
        }
      });
      article.append(response);
      return article;
    }) : [element('p', '目前沒有代禱或語音祝福。')]));
    for (const [id, predicate] of [
      ['#my-interactions', post => post.kind === 'light'],
      ['#my-prayers', post => post.kind !== 'light'],
    ]) {
      const list = document.querySelector(id);
      const items = mySharedPosts.concat(posts).filter(predicate).sort((a, b) => b.timestamp - a.timestamp);
      list.replaceChildren(...(items.length ? items.map(makePost) : [element('p', '目前沒有紀錄。')]));
    }
  }

  function renderBoatFeed() {
    const description = document.querySelector('#boat-feed-description');
    const list = document.querySelector('#boat-feed');
    const boat = assignedBoat ?? '未登船';
    description.textContent = boat === '未登船'
      ? '你目前未登船。加入小船後，就能在這裡查看同船成員發布的內容。'
      : boat + '・顯示同船成員的分享';
    const items = boat === '未登船' ? [] : allPosts().filter(post =>
      !post.discussion && post.boat === boat && post.audience !== 'friends');
    list.replaceChildren(...(items.length ? items.map(makePost) :
      (boat === '未登船' ? [] : [element('p', '目前沒有同船成員的分享。')])));
  }

  document.addEventListener('voyage-boat-loaded', event => {
    assignedBoat = event.detail;
    renderCrew();
    resetFeed(Math.max(displayed, pageSize));
  });

  async function purgeExpired() {
    clearTimeout(expiryTimer);
    const now = Date.now();
    const active = entries => entries.filter(post => !post.expiresAt || post.expiresAt > now);
    const shared = active(sharedPosts);
    const mine = active(mySharedPosts);
    if (shared.length !== sharedPosts.length || mine.length !== mySharedPosts.length) {
      sharedPosts = shared;
      mySharedPosts = mine;
      resetFeed(Math.max(displayed, pageSize));
      if (location.hash === '#post') loadSinglePost();
    }
    const expired = posts.filter(post => post.kind === 'audio' && post.timestamp + lifetime <= now);
    if (expired.length) {
      const expiredIds = new Set(expired.map(post => post.id));
      posts = posts.filter(post => !expiredIds.has(post.id));
      resetFeed(Math.max(displayed, pageSize));
      for (const id of expiredIds) {
        try {
          await transact('readwrite', store => store.delete(id));
        } catch {
          feedStatus.textContent = '已隱藏到期錄音，瀏覽器未能清除其本機資料。';
        }
      }
    }
    if (savedDraft?.audio && savedDraft.timestamp + lifetime <= Date.now()) {
      savedDraft = { ...savedDraft, audio: undefined };
      if (!savedDraft.body.trim()) savedDraft = undefined;
      resume.hidden = !savedDraft;
      await transact('readwrite', store => savedDraft ? store.put(savedDraft) : store.delete(draftId)).catch(() => {});
    }
    const next = Math.min(savedDraft?.audio ? savedDraft.timestamp + lifetime : Infinity, ...posts.filter(post => post.kind === 'audio').map(post => post.timestamp + lifetime),
      ...sharedPosts.concat(mySharedPosts).filter(post => post.expiresAt).map(post => post.expiresAt));
    if (Number.isFinite(next)) expiryTimer = setTimeout(purgeExpired, Math.max(0, next - Date.now()));
  }

  function updateComposer() {
    const selected = feedForm.elements['post-kind'].value;
    const audioMode = selected === 'audio';
    const tooLong = feedText.value.length > 1500;
    bodyPanel.hidden = !selected || publishing;
    closeComposer.hidden = bodyPanel.hidden;
    document.querySelector('#text-fields').hidden = !selected || audioMode;
    document.querySelector('#audio-fields').hidden = !audioMode;
    feedText.required = Boolean(selected) && !audioMode;
    feedTextLabel.textContent = selected === 'prayer' ? '請求代禱' : '亮光分享';
    feedText.placeholder = selected === 'prayer' ? '你希望大家為什麼禱告？' : '今天有什麼亮光想分享？';
    feedText.style.height = 'auto';
    feedText.style.height = feedText.scrollHeight + 'px';
    feedText.setAttribute('aria-invalid', String(tooLong));
    count.textContent = feedText.value.length + ' / 1500';
    count.classList.toggle('over-limit', tooLong);
    if (!audioMode && lastAudioMode && recorderActive()) recorder.stop();
    lastAudioMode = audioMode;
    removeRecording.hidden = !currentAudio || recorderActive();
    renderRecordButton();
    publishButton.disabled = publishing || !selected ||
      (audioMode ? (!currentAudio && !recorderActive()) : (!feedText.value.trim() || tooLong));
  }

  function updateSuggestions() {
    suggestions.replaceChildren();
    const position = feedText.selectionStart;
    const token = feedText.value.slice(0, position).match(/(?:^|[\s（(])([@#])([^\s@#]*)$/u);
    if (token) {
      const [, prefix, query] = token;
      const values = prefix === '@' ? [...new Set(crew.map(member => member.nickname))] :
        ['每日亮光', '團契預習', '代禱', '同行'];
      for (const name of values.filter(value => value && value.includes(query)).slice(0, 5)) {
        const option = element('button', prefix + name, 'button secondary');
        option.type = 'button';
        option.addEventListener('click', () => {
          feedText.setRangeText(prefix + name + ' ', position - prefix.length - query.length, position, 'end');
          feedText.focus();
          updateComposer();
          updateSuggestions();
        });
        suggestions.append(option);
      }
    }
    suggestions.hidden = !suggestions.childElementCount;
  }

  function clearPreview() {
    currentAudio = undefined;
    audioPreview.pause();
    audioPreview.removeAttribute('src');
    audioPreview.hidden = true;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = undefined;
  }

  function setPreview(audio) {
    if (pendingTextOperation?.kind === 'audio') pendingTextOperation = undefined;
    clearPreview();
    currentAudio = audio;
    previewUrl = URL.createObjectURL(audio);
    audioPreview.src = previewUrl;
    audioPreview.hidden = false;
  }

  function collapseComposer() {
    feedForm.reset();
    selectedAudience = 'public';
    selectedAnonymous = false;
    suggestions.hidden = true;
    clearPreview();
    recovery.hidden = true;
    resume.hidden = !savedDraft;
    updateComposer();
  }

  async function saveComposeDraft({ keepEditor = false } = {}) {
    const draft = {
      pendingTextOperation,
      id: draftId, kind: feedForm.elements['post-kind'].value, body: feedText.value,
      audience: selectedAudience, anonymous: selectedAnonymous, audio: currentAudio, timestamp: Date.now(),
    };
    try {
      await transact('readwrite', store => store.put(draft));
      savedDraft = draft;
      if (!keepEditor) collapseComposer();
      feedStatus.textContent = '草稿已儲存。';
      await purgeExpired();
    } catch {
      feedStatus.textContent = '無法儲存草稿，內容仍保留在編輯區。';
    }
  }

  function recorderActive() {
    return recorder?.state === 'recording' || recorder?.state === 'paused';
  }

  function recordedMs() {
    return recordElapsed + (recorder?.state === 'recording' ? performance.now() - recordResumedAt : 0);
  }

  function formatTime(ms) {
    const total = Math.floor(ms / 1000);
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }

  function renderRecordButton() {
    const state = recorder?.state;
    const active = recorderActive();
    recordToggle.classList.toggle('is-recording', state === 'recording');
    recordToggle.classList.toggle('is-paused', state === 'paused');
    recordTime.hidden = !active;
    recordTime.textContent = formatTime(recordedMs());
    if (state === 'recording') {
      recordLabel.textContent = '錄音中';
      recordToggle.setAttribute('aria-label', '暫停錄音，已錄 ' + formatTime(recordedMs()));
    } else if (state === 'paused') {
      recordLabel.textContent = '繼續錄音';
      recordToggle.setAttribute('aria-label', '繼續錄音，已錄 ' + formatTime(recordedMs()));
    } else {
      recordLabel.textContent = currentAudio ? '重新錄音' : '開始錄音';
      recordToggle.removeAttribute('aria-label');
    }
  }

  function tickRecordTimer() {
    clearInterval(recordTicker);
    if (recorder?.state === 'recording') recordTicker = setInterval(renderRecordButton, 250);
    renderRecordButton();
  }

  function pauseRecording() {
    if (recorder?.state !== 'recording') return;
    recordElapsed += performance.now() - recordResumedAt;
    recorder.pause();
    feedStatus.textContent = '已暫停，可按「繼續錄音」接著錄，或按「發佈」送出。';
    tickRecordTimer();
    updateComposer();
  }

  function resumeRecording() {
    if (recorder?.state !== 'paused') return;
    recordResumedAt = performance.now();
    recorder.resume();
    feedStatus.textContent = '錄音中…點一下可暫停。';
    tickRecordTimer();
    updateComposer();
  }

  // 結束錄音並等待音檔備妥（currentAudio 已設定）
  function finishRecording() {
    if (!recorderActive()) return Promise.resolve();
    if (recorder.state === 'recording') recordElapsed += performance.now() - recordResumedAt;
    return new Promise(resolve => {
      recorder.addEventListener('stop', resolve, { once: true });
      recorder.stop();
    });
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      feedStatus.textContent = '這個瀏覽器無法使用錄音，請以支援麥克風的 HTTPS 瀏覽器開啟。';
      return;
    }
    if (currentAudio && !confirm('重新錄音會取代目前這段錄音，要繼續嗎？')) return;
    let stream;
    recordToggle.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (document.querySelector('#home').hidden || feedForm.elements['post-kind'].value !== 'audio') {
        stream.getTracks().forEach(track => track.stop());
        recordToggle.disabled = false;
        return;
      }
      try {
        recorder = new MediaRecorder(stream, { audioBitsPerSecond: 48000 });
      } catch {
        recorder = new MediaRecorder(stream);
      }
      recorder.start(1000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      recordToggle.disabled = false;
      feedStatus.textContent = '無法開始錄音。請檢查麥克風權限和裝置。';
      return;
    }
    const chunks = [];
    let bytes = 0;
    let autoStopped = false;
    recorder.addEventListener('dataavailable', event => {
      if (!event.data.size) return;
      chunks.push(event.data);
      bytes += event.data.size;
      if (bytes >= maxAudioBytes && recorderActive()) {
        autoStopped = true;
        recorder.stop();
      }
    });
    recorder.addEventListener('stop', () => {
      clearInterval(recordTicker);
      stream.getTracks().forEach(track => track.stop());
      recordToggle.disabled = false;
      const audio = new Blob(chunks, { type: recorder.mimeType });
      if (audio.size) setPreview(audio);
      feedStatus.textContent = !audio.size ? '沒有收到錄音，請再試一次。'
        : autoStopped ? '錄音長度已接近單則上限，已自動結束，可先播放確認再發佈。'
        : '錄音已完成，可先播放確認。';
      updateComposer();
    }, { once: true });
    clearPreview();
    recordElapsed = 0;
    recordResumedAt = performance.now();
    recordToggle.disabled = false;
    feedStatus.textContent = '錄音中…點一下可暫停。';
    tickRecordTimer();
    updateComposer();
  }

  function toggleRecording() {
    if (recorder?.state === 'recording') pauseRecording();
    else if (recorder?.state === 'paused') resumeRecording();
    else startRecording();
  }

  function mergePage(current, entries) {
    const known = new Set(current.map(entry => entry.id));
    return current.concat(entries.filter(entry => !known.has(entry.id)));
  }

  async function loadShared(append = false) {
    if (sharedLoading || (append && !sharedNext && !legacyNext)) return;
    sharedLoading = true;
    moreButton.disabled = true;
    const target = displayed + pageSize;
    const params = new URLSearchParams({ kind: 'pray' });
    if (append && legacyNext) params.set('cursor', legacyNext);
    const [feed, prayers] = await Promise.allSettled([
      !append || sharedNext ? request('/api/voyage/feed' + (append ? '?cursor=' + encodeURIComponent(sharedNext) : ''), { auth: true }) : null,
      !append || legacyNext ? request('/api/board?' + params, { auth: true }) : null,
    ]);
    if (feed.status === 'fulfilled' && feed.value) {
      sharedPosts = mergePage(append ? sharedPosts : [], feed.value.entries.map(post => ({ ...post, shared: true })));
      sharedNext = feed.value.next;
    }
    if (prayers.status === 'fulfilled' && prayers.value) {
      const entries = prayers.value.posts.flatMap(post => {
        const timestamp = Date.parse(post.time);
        return Number.isFinite(timestamp) ? [{ id: 'legacy-prayer:' + post.id, timestamp, legacy: post }] : [];
      });
      legacyPrayers = mergePage(append ? legacyPrayers : [], entries);
      legacyNext = prayers.value.next;
    }
    if (append) appendPage(target);
    else resetFeed();
    purgeExpired();
    const failures = [feed.status === 'rejected' && '動態貼文', prayers.status === 'rejected' && '舊版代禱'].filter(Boolean);
    streamStatus.textContent = failures.length ? '無法載入' + failures.join('與') + '，可重新讀取。' : '';
    moreButton.textContent = failures.length ? '重新讀取動態' : '載入更多';
    if (failures.length) pagination.hidden = false;
    moreButton.disabled = false;
    sharedLoading = false;
  }

  async function loadMine() {
    try {
      const data = await request('/api/voyage/feed?mine=1', { auth: true });
      mySharedPosts = data.entries.map(post => ({ ...post, shared: true }));
      resetFeed(Math.max(displayed, pageSize));
    } catch (error) {
      for (const selector of ['#my-interactions', '#my-prayers']) {
        document.querySelector(selector).prepend(element('p', error.message));
      }
    }
  }

  async function publishPost() {
    if (publishing || publishButton.disabled) return;
    const kind = feedForm.elements['post-kind'].value;
    const text = kind === 'audio' ? '' : feedText.value.trim();
    publishing = true;
    bodyPanel.hidden = true;
    closeComposer.hidden = true;
    recovery.hidden = true;
    progress.hidden = false;
    feedStatus.textContent = '正在儲存貼文…';
    let published;
    try {
      if (kind === 'audio') {
        if (pendingTextOperation?.kind !== 'audio') {
          pendingTextOperation = { kind: 'audio', operationId: crypto.randomUUID() };
        }
        const form = new FormData();
        form.append('audio', currentAudio, 'prayer-recording');
        form.append('operationId', pendingTextOperation.operationId);
        const { post } = await request('/api/voyage/audio', { auth: true, body: form });
        published = { ...post, shared: true };
        sharedPosts = [published, ...sharedPosts.filter(entry => entry.id !== post.id)];
        mySharedPosts = [published, ...mySharedPosts.filter(entry => entry.id !== post.id)];
        pendingTextOperation = undefined;
      } else {
        const anonymous = kind === 'prayer' && selectedAnonymous;
        if (!pendingTextOperation || pendingTextOperation.text !== text ||
          pendingTextOperation.kind !== kind || pendingTextOperation.audience !== selectedAudience ||
          Boolean(pendingTextOperation.anonymous) !== anonymous) {
          pendingTextOperation = { operationId: crypto.randomUUID(), text, kind, audience: selectedAudience, anonymous };
        }
        const data = await request('/api/voyage/feed', { auth: true, body: pendingTextOperation });
        const post = { ...data.post, shared: true };
        published = post;
        if (post.audience === 'public') sharedPosts = [post, ...sharedPosts.filter(entry => entry.id !== post.id)];
        mySharedPosts = [post, ...mySharedPosts.filter(entry => entry.id !== post.id)];
        pendingTextOperation = undefined;
      }
      if (savedDraft) {
        savedDraft = undefined;
        if (database) await transact('readwrite', store => store.delete(draftId)).catch(() => {});
      }
      collapseComposer();
      resetFeed();
      if (kind === 'audio') await purgeExpired();
      feedStatus.textContent = kind === 'audio' ? '禱告錄音已發布，團契成員可在 72 小時內聆聽。' : '貼文已儲存到伺服器。';
    } catch (error) {
      recovery.hidden = false;
      if (database) await saveComposeDraft({ keepEditor: true });
      const retained = pendingTextOperation && savedDraft?.pendingTextOperation?.operationId === pendingTextOperation.operationId;
      feedStatus.textContent = error.message + (retained ? ' 草稿已儲存，可以重試。' : ' 內容已保留，可以重試或儲存草稿。');
    } finally {
      publishing = false;
      progress.hidden = true;
      updateComposer();
    }
    if (published) openPostShare('feed', published.id, {
      published: true, privatePost: published.audience !== 'public', content: sharePostContent(published),
    });
  }

  let singleRequest = 0;
  async function loadSinglePost() {
    const serial = ++singleRequest;
    if (location.hash !== '#post') return;
    const list = document.querySelector('#single-post-content');
    const share = new URL(location.href).searchParams.get('post') || '';
    const [kind, threadId] = share.split('.');
    list.replaceChildren(element('p', '正在載入貼文…'));
    try {
      const query = new URLSearchParams({ kind, threadId, post: '1' });
      const { post } = await request('/api/voyage/interactions?' + query, { auth: true });
      if (serial !== singleRequest) return;
      const card = kind === 'legacy' ? renderLegacyPrayer(post, { timeline: true }) :
        makePost({ ...post, kind: post.kind || 'reflection', shared: true, threadKind: kind });
      list.replaceChildren(card);
      if (new URL(location.href).searchParams.get('action') === 'comments') {
        card.querySelector('.post-action-comment')?.click();
      }
    } catch (error) {
      if (serial === singleRequest) list.replaceChildren(element('p', error.message));
    }
  }
  window.addEventListener('hashchange', loadSinglePost);
  loadSinglePost();

  function openProfile(member, trigger) {
    const dialog = element('dialog', '', 'crew-dialog');
    const title = element('h2', member.nickname || '我的名片');
    title.id = 'member-dialog-title';
    dialog.setAttribute('aria-labelledby', title.id);
    dialog.append(title);
    const details = element('dl', '');
    for (const [label, value] of [
      ['居住地區', member.city], ['所屬小船', member.boat], ['自我介紹', member.intro || (member.hidden ? '依本人隱私設定隱藏' : '')], ['總積分', member.gifts ? giftTotal(member.gifts) + ' 分' : '暫時無法載入'],
    ]) {
      details.append(element('dt', label), element('dd', value || '尚未填寫'));
    }
    const close = element('button', '關閉', 'button secondary');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    dialog.append(details, giftRadar(member.gifts, giftScale(crew)));
    if (member.id) {
      const share = element('button', '分享名片', 'button');
      share.type = 'button';
      share.addEventListener('click', () => openPostShare('profile', member.id, {
        content: {
          label: '船員名片',
          title: member.nickname,
          image: member.avatar,
          meta: [member.city, member.publicDetails ? member.boat : '', member.gifts ? '總積分 ' + giftTotal(member.gifts) + ' 分' : ''].filter(Boolean).join('・'),
          body: member.publicDetails ? member.intro : '',
        },
      }));
      dialog.append(share);
    }
    dialog.append(close);
    dialog.addEventListener('close', () => {
      dialog.remove();
      trigger.focus();
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  function paintAvatar(avatar, member) {
    avatar.textContent = (member.nickname || '我').slice(0, 1);
    if (member.avatar) {
      const image = document.createElement('img');
      image.src = member.avatar;
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => {
        avatar.textContent = (member.nickname || '我').slice(0, 1);
      }, { once: true });
      avatar.replaceChildren(image);
    }
  }

  function crewCard(member) {
    const card = element('button', '', 'crew-row');
    card.type = 'button';
    const avatar = element('span', '', 'avatar');
    avatar.setAttribute('aria-hidden', 'true');
    paintAvatar(avatar, member);
    const left = element('span', '', 'crew-left');
    left.append(avatar);
    left.append(element('span', member.gifts ? '總積分 ' + giftTotal(member.gifts) + ' 分' : '積分暫不可用', 'crew-meta'));
    const info = element('span', '', 'crew-info');
    info.append(element('strong', member.nickname || '我的名片'));
    info.append(element('span', [member.city, member.boat].filter(Boolean).join('・'), 'crew-meta'));
    if (member.intro) info.append(element('span', member.intro, 'crew-description'));
    card.append(left, info);
    card.addEventListener('click', () => openProfile(member, card));
    return card;
  }

  const profileStatus = document.querySelector('#member-profile-status');
  const crewStatus = document.querySelector('#crew-load-status');
  const profilePlace = profileForm.elements.place;
  const editor = document.querySelector('#profile-editor');
  for (const name of ['選擇地區', ...regions]) profilePlace.add(new Option(name, name === '選擇地區' ? '' : name));

  function updatePlace() {
    const isOther = profilePlace.value === '其他';
    document.querySelector('#profile-other').hidden = !isOther;
    profileForm.elements.placeOther.required = isOther;
  }

  document.addEventListener('voyage-line-avatar', event => {
    linePicture = event.detail;
    renderCrew();
  });

  function renderCrew() {
    for (const id of ['#crew-strip', '#crew-list']) {
      document.querySelector(id).replaceChildren(...crew.map(member => crewCard(member.mine ? { ...member, avatar: linePicture } : member)));
    }
    const myCard = document.querySelector('#my-card');
    const navAvatar = document.querySelector('#nav-avatar');
    myCard.replaceChildren(...(profile ? [crewCard({ ...profile, avatar: linePicture })] : []));
    if (linePicture || profile) paintAvatar(navAvatar, { ...profile, avatar: linePicture });
    else navAvatar.replaceChildren(document.querySelector('#nav-avatar-default').content.cloneNode(true));
  }

  let loadingDirectory;
  async function loadDirectory() {
    if (loadingDirectory) return loadingDirectory;
    loadingDirectory = (async () => {
      try {
        const [{ intros }, data] = await Promise.all([
          request('/api/intro?gifts=1', { auth: true }),
          request('/api/me', { auth: true }),
        ]);
        crew = intros.map(entry => ({
          id: entry.id, publicDetails: entry.scope === '全團契', nickname: entry.name, city: entry.region, intro: entry.intro, boat: entry.boat,
          hidden: entry.hidden, scope: entry.scope, mine: entry.mine, gifts: entry.gifts,
        }));
        profile = crew.find(member => member.mine);
        assignedBoat = data.boat?.name || undefined;
        if (profile) {
          profileForm.elements.nick.value = profile.nickname;
          profileForm.elements.intro.value = profile.intro;
          profileForm.elements.scope.value = profile.scope || '只給船長';
          profilePlace.value = regions.includes(profile.city) ? profile.city : (profile.city ? '其他' : '');
          profileForm.elements.placeOther.value = profilePlace.value === '其他' ? profile.city : '';
          updatePlace();
        }
        editor.hidden = !profile;
        profileStatus.textContent = profile ? '' : '目前沒有可讀取的個人名片。';
        crewStatus.textContent = crew.length ? '' : '目前沒有可顯示的船員。';
        renderCrew();
        renderBoatFeed();
      } finally {
        loadingDirectory = undefined;
      }
    })();
    return loadingDirectory;
  }

  async function refreshDirectory(signIn = false) {
    try {
      if (signIn && !await login()) return;
      await loadDirectory();
    } catch (error) {
      profileStatus.textContent = crewStatus.textContent = error.message;
    }
  }

  let profileShareRequest = 0;
  async function loadSharedProfile() {
    const serial = ++profileShareRequest;
    if (location.hash !== '#shared-profile') return;
    const panel = document.querySelector('#shared-profile-content');
    panel.replaceChildren(element('p', '正在讀取名片…'));
    try {
      await loadDirectory();
      if (serial !== profileShareRequest) return;
      const id = new URL(location.href).searchParams.get('profile');
      const member = crew.find(candidate => candidate.id === id);
      panel.replaceChildren(member ? crewCard(member.mine ? { ...member, avatar: linePicture } : member) :
        element('p', '找不到這張名片。'));
    } catch (error) {
      if (serial === profileShareRequest) panel.replaceChildren(element('p', error.message));
    }
  }
  window.addEventListener('hashchange', loadSharedProfile);
  loadSharedProfile();

  function refreshForRoute() {
    if (['#member', '#gifts', '#crew'].includes(location.hash)) refreshDirectory();
  }

  document.querySelector('#member-profile-login').addEventListener('click', () => refreshDirectory(true));
  document.querySelector('#crew-login').addEventListener('click', () => refreshDirectory(true));
  window.addEventListener('hashchange', refreshForRoute);
  document.addEventListener('voyage-gift-updated', refreshForRoute);
  profilePlace.addEventListener('change', updatePlace);
  profileForm.addEventListener('submit', async event => {
    event.preventDefault();
    const message = document.querySelector('#profile-status');
    const button = profileForm.querySelector('button');
    button.disabled = true;
    try {
      const body = Object.fromEntries(new FormData(profileForm));
      await request('/api/intro', { auth: true, body });
      message.textContent = '已更新共用名冊。';
      document.dispatchEvent(new Event('voyage-official-task-updated'));
      await loadDirectory();
    } catch (error) {
      message.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  const loadMore = () => {
    if (moreButton.textContent === '重新讀取動態') {
      moreButton.textContent = '載入更多';
      return loadShared();
    }
    if (availableTimeline().some(post => !timelineIds.has(post.id))) appendPage(displayed + pageSize);
    else loadShared(true);
  };
  moreButton.addEventListener('click', loadMore);
  window.addEventListener('scroll', () => {
    if (!pagination.hidden && moreButton.textContent !== '重新讀取動態' && !document.querySelector('#home').hidden &&
        pagination.getBoundingClientRect().top < window.innerHeight - 85) loadMore();
  }, { passive: true });
  window.addEventListener('hashchange', () => {
    if (document.querySelector('#home').hidden && recorderActive()) recorder.stop();
    if (['#prayers', '#interactions'].includes(location.hash)) loadMine();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && database) purgeExpired();
  });
  feedForm.addEventListener('change', event => {
    if (publishing || event.target.name !== 'post-kind') return;
    suggestions.hidden = true;
    updateComposer();
  });
  feedText.addEventListener('input', () => {
    updateComposer();
    updateSuggestions();
  });
  feedText.addEventListener('keyup', event => {
    if (event.key === 'Escape') suggestions.hidden = true;
    if (event.key.startsWith('Arrow')) updateSuggestions();
  });
  feedText.addEventListener('click', updateSuggestions);
  closeComposer.addEventListener('click', async () => {
    if (recorderActive()) await finishRecording();
    if (feedText.value.trim() || currentAudio) {
      confirmation.returnValue = 'continue';
      confirmation.showModal();
    } else collapseComposer();
  });
  confirmation.addEventListener('close', async () => {
    if (confirmation.returnValue === 'save') await saveComposeDraft();
    if (confirmation.returnValue === 'discard') {
      try {
        if (savedDraft) await transact('readwrite', store => store.delete(draftId));
        savedDraft = undefined;
        collapseComposer();
        feedStatus.textContent = '已捨棄草稿。';
      } catch {
        feedStatus.textContent = '無法捨棄草稿，內容仍保留在編輯區。';
      }
    }
  });
  resume.addEventListener('click', () => {
    feedForm.elements['post-kind'].value = savedDraft.kind;
    selectedAudience = ['friends', 'private'].includes(savedDraft.audience) ? 'private' : 'public';
    selectedAnonymous = savedDraft.anonymous === true;
    feedText.value = savedDraft.body;
    if (savedDraft.audio) setPreview(savedDraft.audio);
    pendingTextOperation = savedDraft.pendingTextOperation;
    resume.hidden = true;
    updateComposer();
  });
  removeRecording.addEventListener('click', () => {
    clearPreview();
    updateComposer();
  });
  document.querySelector('#save-failed-compose').addEventListener('click', saveComposeDraft);
  feedForm.addEventListener('submit', event => {
    event.preventDefault();
    if (publishButton.disabled || audienceDialog.open) return;
    if (feedForm.elements['post-kind'].value === 'audio') {
      pauseRecording();
      if (!confirm('公開這段禱告錄音給團契成員聆聽 72 小時？')) return;
      finishRecording().then(publishPost);
      return;
    }
    audienceDialog.returnValue = 'cancel';
    audience.value = selectedAudience;
    anonymousOption.hidden = feedForm.elements['post-kind'].value !== 'prayer';
    anonymousInput.checked = !anonymousOption.hidden && selectedAnonymous;
    audienceDialog.showModal();
  });
  audienceDialog.addEventListener('close', () => {
    if (audienceDialog.returnValue !== 'publish') return;
    selectedAudience = audience.value;
    selectedAnonymous = !anonymousOption.hidden && anonymousInput.checked;
    publishPost();
  });
  recordToggle.addEventListener('click', toggleRecording);

  for (const link of document.querySelectorAll('[data-compose]')) {
    link.addEventListener('click', () => {
      feedForm.elements['post-kind'].value = link.dataset.compose;
      updateComposer();
    });
  }

  renderCrew();
  refreshForRoute();
  resetFeed();
  let discussionChanged = false;
  document.addEventListener('voyage-discussion-updated', () => { discussionChanged = true; });
  window.addEventListener('hashchange', () => {
    if (discussionChanged && ['', '#home'].includes(location.hash) && !sharedLoading) {
      discussionChanged = false;
      loadShared();
    }
  });
  loadShared();
  if (['#prayers', '#interactions'].includes(location.hash)) loadMine();
  openDatabase().then(async db => {
    database = db;
    const stored = await transact('readonly', store => store.getAll());
    savedDraft = stored.find(post => post.id === draftId);
    resume.hidden = !savedDraft;
    posts = stored.filter(post => post.id !== draftId && !post.demo);
    await purgeExpired();
    resetFeed();
  }).catch(() => {
    feedStatus.textContent = '瀏覽器目前無法開啟本機貼文儲存。';
  });
})();

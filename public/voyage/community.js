import { renderLegacyPrayer } from './modules/member-prayer.js';
import { giftRadar, giftScale, giftTotal } from './modules/gifts.js';
import { replyPanel } from './modules/replies.js';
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
  const startButton = document.querySelector('#record-start');
  const stopButton = document.querySelector('#record-stop');
  const audioPreview = document.querySelector('#record-preview');
  const profileForm = document.querySelector('#profile-form');
  const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
  const lifetime = 72 * 60 * 60 * 1000;
  const pageSize = 10;
  const kinds = { light: '📝 亮光分享', audio: '✝️ 禱告錄音', prayer: '🙏 請求代禱' };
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

  function makePost(post) {
    const article = element('article', '', 'card');
    article.dataset.postId = post.id;
    const time = element('time', dateFormat.format(post.timestamp), 'post-date');
    time.dateTime = new Date(post.timestamp).toISOString();
    const audienceLabel = { private: '・僅限自己', friends: '・限好友' }[post.audience] ?? '';
    article.append(element('p', kinds[post.kind] + audienceLabel, 'eyebrow'), element('h3', post.author), time);
    if (post.body) article.append(element('p', post.body, 'post-text'));
    if (post.shared) article.append(replyPanel('feed', post.id));
    else if (post.kind === 'audio') article.append(element('p', '此裝置的錄音', 'post-date'));
    if (post.audio) {
      const player = document.createElement('audio');
      player.controls = true;
      player.preload = 'none';
      player.setAttribute('aria-label', post.author + '的禱告錄音');
      player.src = URL.createObjectURL(post.audio);
      urls.push(player.src);
      article.append(player, element('p', '可聆聽至 ' + dateFormat.format(post.timestamp + lifetime), 'post-date'));
    }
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
      feedList.append(post.legacy ? renderLegacyPrayer(post.legacy, { timeline: true }) : makePost(post));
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
    const prayerPosts = allPosts().filter(post => post.kind !== 'light' && post.audience !== 'friends');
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
      post.boat === boat && post.audience !== 'friends');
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
    const next = Math.min(savedDraft?.audio ? savedDraft.timestamp + lifetime : Infinity, ...posts.filter(post => post.kind === 'audio').map(post => post.timestamp + lifetime));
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
    if (!audioMode && lastAudioMode && recorder?.state === 'recording') recorder.stop();
    lastAudioMode = audioMode;
    removeRecording.hidden = !currentAudio;
    publishButton.disabled = publishing || !selected ||
      (audioMode ? (!currentAudio || recorder?.state === 'recording') : (!feedText.value.trim() || tooLong));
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

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      feedStatus.textContent = '這個瀏覽器無法使用錄音，請以支援麥克風的 HTTPS 瀏覽器開啟。';
      return;
    }
    let stream;
    startButton.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (document.querySelector('#home').hidden || feedForm.elements['post-kind'].value !== 'audio') {
        stream.getTracks().forEach(track => track.stop());
        startButton.disabled = false;
        return;
      }
      recorder = new MediaRecorder(stream);
      recorder.start();
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      startButton.disabled = false;
      feedStatus.textContent = '無法開始錄音。請檢查麥克風權限和裝置。';
      return;
    }
    const chunks = [];
    const timer = setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
    }, 3 * 60 * 1000);
    recorder.addEventListener('dataavailable', event => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener('stop', () => {
      clearTimeout(timer);
      stream.getTracks().forEach(track => track.stop());
      startButton.disabled = false;
      stopButton.disabled = true;
      const audio = new Blob(chunks, { type: recorder.mimeType });
      if (audio.size) setPreview(audio);
      feedStatus.textContent = audio.size ? '錄音已完成，可先播放確認。' : '沒有收到錄音，請再試一次。';
      updateComposer();
    }, { once: true });
    clearPreview();
    stopButton.disabled = false;
    feedStatus.textContent = '錄音中…';
    updateComposer();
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
    try {
      if (kind === 'audio') {
        const post = { id: crypto.randomUUID(), kind, body: '', author: profile?.nickname || '我',
          timestamp: Date.now(), audience: 'private', audio: currentAudio };
        await transact('readwrite', store => store.add(post));
        posts.push(post);
      } else {
        const anonymous = kind === 'prayer' && selectedAnonymous;
        if (!pendingTextOperation || pendingTextOperation.text !== text ||
          pendingTextOperation.kind !== kind || pendingTextOperation.audience !== selectedAudience ||
          Boolean(pendingTextOperation.anonymous) !== anonymous) {
          pendingTextOperation = { operationId: crypto.randomUUID(), text, kind, audience: selectedAudience, anonymous };
        }
        const data = await request('/api/voyage/feed', { auth: true, body: pendingTextOperation });
        const post = { ...data.post, shared: true };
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
      feedStatus.textContent = kind === 'audio' ? '錄音已儲存至這個裝置的「我的禱告」。' : '貼文已儲存到伺服器。';
    } catch (error) {
      recovery.hidden = false;
      if (kind !== 'audio' && database) await saveComposeDraft({ keepEditor: true });
      const retained = kind !== 'audio' && savedDraft?.pendingTextOperation?.operationId === pendingTextOperation?.operationId;
      feedStatus.textContent = error.message + (retained ? ' 草稿已儲存，可以重試。' : ' 內容已保留，可以重試或儲存草稿。');
    } finally {
      publishing = false;
      progress.hidden = true;
      updateComposer();
    }
  }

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
    dialog.append(details, giftRadar(member.gifts, giftScale(crew)), close);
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
          nickname: entry.name, city: entry.region, intro: entry.intro, boat: entry.boat,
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
    if (document.querySelector('#home').hidden && recorder?.state === 'recording') recorder.stop();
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
  feedText.…985 tokens truncated…c="./modules/entry.js" type="module"></script>
</head>
<body>
  <section class="line-gate" id="line-gate" aria-labelledby="line-gate-title">
    <div class="line-gate-scene" aria-hidden="true">
      <span class="line-gate-sun"></span>
      <svg class="line-gate-boat" focusable="false"><use href="./assets/icons.svg#boat"></use></svg>
    </div>
    <div class="line-gate-content">
      <h1 id="line-gate-title" tabindex="-1">揪喜樂<br>航海日誌</h1>
      <p>連結 LINE 帳號，帶上你的船員紀錄一起出發。</p>
      <button class="line-sign-in" id="line-gate-sign-in" type="button" disabled>使用 LINE 登入</button>
      <p class="line-gate-status" id="line-gate-status" role="status">正在檢查 LINE 登入狀態…</p>
      <noscript><p>請啟用 JavaScript 以連結 LINE 帳號。</p></noscript>
    </div>
  </section>

  <div id="voyage-app" hidden>
  <header class="masthead">
    <div class="brand"><a href="#home" aria-label="揪喜樂首頁" title="揪喜樂首頁" class="icon-link"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#ocean"></use></svg></a><span>揪喜樂 <small>航海日誌</small></span></div>
  </header>
  <template id="nav-avatar-default"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#people"></use></svg></template>

  <nav class="nav" aria-label="主要導覽">
    <a href="#home" class="icon-link" aria-label="首頁" title="首頁"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#ocean"></use></svg><span class="shortcut-label">首頁</span></a>
    <a href="#gatherings" class="icon-link" aria-label="聚會消息" title="聚會消息"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#calendar"></use></svg><span class="shortcut-label">聚會消息</span></a>
    <a href="#gifts" class="icon-link" aria-label="船員甲板" title="船員甲板"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#fishing-boat"></use></svg><span class="shortcut-label">船員甲板</span></a>
    <a href="#member" class="icon-link" aria-label="會員中心" title="會員中心"><span id="nav-avatar" class="avatar" aria-hidden="true"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#people"></use></svg></span><span class="shortcut-label">會員中心</span></a>
  </nav>

  <main id="main">
    <section id="home" aria-labelledby="home-title">
      <h1 id="home-title" class="visually-hidden">首頁</h1>
      <aside class="card bulletin" aria-labelledby="bulletin-title">
        <h2 id="bulletin-title">公告欄</h2>
        <p id="bulletin-event"><a href="#gatherings" class="icon-link" aria-label="查看聚會消息" title="查看聚會消息"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#calendar"></use></svg></a></p>
        <p><a href="#topic" class="icon-link" aria-label="團契主題預習與討論" title="團契主題預習與討論"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#discussion"></use></svg></a></p>
      </aside>

      <form class="card composer" id="feed-form">
        <div class="compose-heading">
          <h2>發文</h2>
          <button class="compose-close" id="close-compose" type="button" aria-label="關閉發文" hidden>×</button>
        </div>
        <fieldset class="post-options">
          <legend class="visually-hidden">發文類型</legend>
          <label><input type="radio" name="post-kind" value="light" aria-label="亮光分享"><span aria-hidden="true">📝</span><span class="kind-label">亮光分享</span></label>
          <label><input type="radio" name="post-kind" value="audio" aria-label="禱告錄音"><span aria-hidden="true">✝️</span><span class="kind-label">禱告錄音</span></label>
          <label><input type="radio" name="post-kind" value="prayer" aria-label="請求代禱"><span aria-hidden="true">🙏</span><span class="kind-label">請求代禱</span></label>
        </fieldset>
        <div id="compose-body" hidden>
        <div id="text-fields">
          <label for="feed-text" id="feed-text-label">今天有什麼亮光？</label>
          <textarea id="feed-text" rows="2" aria-describedby="feed-count"></textarea>
          <div id="feed-suggestions" class="actions" role="group" aria-label="名稱與標籤建議" hidden></div>
          <p class="post-date" id="feed-count">0 / 1500</p>
        </div>
        <div id="audio-fields" hidden>
          <p>錄音暫存 72 小時，每則最多錄製 3 分鐘。</p>
          <div class="actions">
            <button class="button secondary" id="record-start" type="button">開始錄音</button>
            <button class="button secondary" id="record-stop" type="button" disabled>停止錄音</button>
          </div>
          <audio id="record-preview" controls hidden></audio>
          <button class="button secondary" id="record-remove" type="button" hidden>移除錄音</button>
        </div>
        <div class="compose-footer">
          <p class="post-date">草稿及錄音只儲存在此裝置，文字貼文可跨裝置讀取。</p>
          <button class="button" id="feed-publish" type="submit" disabled>發佈</button>
        </div>
        </div>
        <button class="button secondary" id="resume-compose" type="button" hidden>繼續編輯草稿</button>
        <div id="feed-recovery" class="actions" hidden>
          <button class="button" type="submit">重新發佈</button>
          <button class="button secondary" id="save-failed-compose" type="button">儲存草稿</button>
        </div>
        <progress id="feed-progress" aria-label="貼文儲存中" hidden></progress>
        <p id="feed-status" role="status"></p>
      </form>

      <h2 class="section-title">最新動態</h2>
      <p id="timeline-load-status" role="status"></p>
      <div class="stack" id="feed-list" aria-live="polite"></div>
      <div id="feed-sentinel" hidden><button class="button secondary" type="button" id="feed-more">載入更多</button></div>
    </section>

    <section id="topic" aria-labelledby="topic-title" hidden>
      <h1 id="topic-title">一起討論團契主題</h1>
      <div class="card" id="topic-source"><p>聚會內容請至聚會消息查看。</p></div>
      <p class="notice">這裡的預習筆記只儲存在此瀏覽器。</p>
      <form class="card" id="reflection-form">
        <h2>記下預習想法</h2>
        <label for="kind">分享類型</label>
        <select id="kind"><option value="reflection">我的反思</option><option value="question">想討論的問題</option></select>
        <label for="reflection">你想記下什麼？</label>
        <textarea id="reflection" maxlength="1500" rows="4" required></textarea>
        <div class="actions">
          <button class="button" type="submit">儲存預習筆記</button>
          <button class="button secondary" type="button" id="save-draft">儲存私人草稿</button>
        </div>
      </form>
      <h2>我的預習筆記</h2>
      <div id="threads" class="stack"></div>
    </section>

    <section id="member" aria-labelledby="member-title" hidden>
      <h1 id="member-title">會員中心</h1>
      <div class="stack">
        <section class="card" aria-labelledby="my-card-title">
          <h2 id="my-card-title">我的名片</h2>
          <div id="my-card"></div>
          <button class="button secondary" id="member-profile-login" type="button">LINE 登入／重新讀取名片</button>
          <p id="member-profile-status" role="status"></p>
          <details id="profile-editor" hidden>
            <summary>編輯自我介紹</summary>
            <form id="profile-form">
              <label for="profile-name">暱稱</label><input id="profile-name" name="nick" maxlength="20" required>
              <label for="profile-city">居住地區</label><select id="profile-city" name="place" required></select>
              <div id="profile-other" hidden><label for="profile-place-other">國家或城市</label><input id="profile-place-other" name="placeOther" maxlength="30"></div>
              <label for="profile-scope">介紹公開範圍</label><select id="profile-scope" name="scope"><option>只給船長</option><option>同船</option><option>全團契</option></select>
              <label for="profile-intro">自我介紹</label><textarea id="profile-intro" name="intro" rows="3" maxlength="500"></textarea>
              <button class="button" type="submit">儲存資料</button>
              <p role="status" id="profile-status"></p>
            </form>
          </details>
        </section>
        <nav class="card member-links" aria-label="我的內容">
          <a href="#light" class="icon-link" aria-label="上帝亮光" title="上帝亮光"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#sun"></use></svg><span class="shortcut-label">上帝亮光</span></a>
          <a href="#my-boat" class="icon-link" aria-label="我的小船" title="我的小船"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#boat"></use></svg><span class="shortcut-label">我的小船</span></a>
          <a href="#mailbox" class="icon-link" aria-label="站內信箱" title="站內信箱"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#mail"></use></svg><span class="shortcut-label">站內信箱</span></a>
        </nav>
        <nav class="card member-links" aria-label="發起">
          <a href="#start-event" class="icon-link" aria-label="發起活動" title="發起活動"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#calendar-add"></use></svg><span class="shortcut-label">發起活動</span></a>
          <a href="#start-service" class="icon-link" aria-label="發起服務" title="發起服務"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#heart"></use></svg><span class="shortcut-label">發起服務</span></a>
          <a href="#topic" class="icon-link" aria-label="發起討論" title="發起討論"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#discussion"></use></svg><span class="shortcut-label">發起討論</span></a>
          <a href="#start-challenge" class="icon-link" aria-label="發起挑戰" title="發起挑戰"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#fishing"></use></svg><span class="shortcut-label">發起挑戰</span></a>
        </nav>
        <nav class="card member-links" aria-label="參與團契">
          <a href="#join-team" class="icon-link" aria-label="成為同工" title="成為同工"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#people"></use></svg><span class="shortcut-label">成為同工</span></a>
          <a href="#giving" class="icon-link" aria-label="參與奉獻" title="參與奉獻"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#heart"></use></svg><span class="shortcut-label">參與奉獻</span></a>
          <a href="#feedback" class="icon-link" aria-label="意見留言" title="意見留言"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#compose"></use></svg><span class="shortcut-label">意見留言</span></a>
        </nav>
      </div>
    </section>

    <section id="my-boat" aria-labelledby="my-boat-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="my-boat-title">我的小船</h1>
      <p id="boat-feed-description"></p>
      <div class="stack" id="boat-feed"></div>
      <div class="card" id="boat-account">
        <div class="actions"><button class="button secondary" id="boat-login" type="button">LINE 登入／重新整理</button><a id="boat-line-entry" hidden class="icon-link" aria-label="加入登船口 LINE 群組" title="加入登船口 LINE 群組"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#sign-in"></use></svg></a></div>
        <p id="boat-account-status" role="status"></p>
        <div class="actions">
          <a href="#survey-small" class="icon-link" aria-label="填寫小船問卷" title="填寫小船問卷"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#clipboard"></use></svg></a><a href="#survey-big" class="icon-link" aria-label="填寫大船問卷" title="填寫大船問卷"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#book"></use></svg></a>
          <a href="#boat" id="take-boat-quiz" hidden class="icon-link" aria-label="先做分船測驗" title="先做分船測驗"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#boat"></use></svg></a>
        </div>
        <p id="survey-progress"></p>
      </div>
    </section>

    <section id="mailbox" aria-labelledby="mailbox-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="mailbox-title">站內信箱</h1>
      <p>舊版沒有站內信資料，正式站內信功能尚未啟用。</p>
    </section>

    <section id="interactions" aria-labelledby="interactions-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="interactions-title">互動紀錄</h1>
      <div class="stack" id="my-interactions"></div>
      <p><a href="#journal" class="icon-link" aria-label="查看我的航海日誌與預習草稿" title="查看我的航海日誌與預習草稿"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#book"></use></svg></a></p>
    </section>

    <section id="prayers" aria-labelledby="prayers-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="prayers-title">我的禱告</h1>
      <div class="stack" id="my-prayers"></div>
    </section>

    <section id="start-event" aria-labelledby="new-event-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="new-event-title">發起活動</h1>
      <form class="card" id="event-form">
        <input type="hidden" name="category" value="activity">
        <fieldset id="event-service" hidden disabled>
          <legend>服務內容</legend>
          <label for="service-for">服務對象</label><input id="service-for" name="serviceFor" maxlength="80" required>
          <label for="service-work">需要哪些服務協助？</label><textarea id="service-work" name="serviceWork" maxlength="500" rows="3" required></textarea>
        </fieldset>
        <label for="event-mode">發起方式</label><select id="event-mode" name="mode"><option value="simple">簡易版</option><option value="advanced">進階版</option></select>
        <label for="event-region">地區標籤</label><select id="event-region" name="region" required><option value="">請選擇</option><option>北</option><option>中</option><option>南</option><option>東</option><option>線上</option><option>其他</option></select>
        <label for="event-title">活動名稱</label><input id="event-title" name="title" maxlength="80" required>
        <label for="event-date">日期與時間（台灣時間）</label><input id="event-date" name="date" type="datetime-local" required>
        <label for="event-place">地點或線上連結</label><input id="event-place" name="place" maxlength="300" required>
        <label for="event-notes">活動介紹</label><textarea id="event-notes" name="notes" maxlength="1500" rows="4" required></textarea>
        <fieldset id="event-advanced" disabled hidden>
          <legend>進階報名設定</legend>
          <label for="event-registration">報名表連結（HTTPS）</label><input id="event-registration" name="registrationUrl" type="url" required>
          <label for="event-deadline">報名截止（台灣時間）</label><input id="event-deadline" name="deadline" type="datetime-local">
          <label for="event-capacity">人數上限</label><input id="event-capacity" name="capacity" type="number" min="1" max="10000">
          <label for="event-registration-info">資格、費用或報名須知</label><textarea id="event-registration-info" name="registrationInfo" maxlength="1500" rows="4" required></textarea>
        </fieldset>
        <div class="actions"><button class="button" type="submit">發佈到團契資料</button><a href="#gatherings" class="icon-link" aria-label="查看聚會消息" title="查看聚會消息"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#calendar"></use></svg></a></div>
        <p id="event-status" role="status"></p>
      </form>
    </section>

    <section id="member-action" aria-labelledby="member-action-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="member-action-title">參與團契</h1>
      <form class="card" id="member-action-form">
        <p>這份內容儲存為此瀏覽器的草稿。</p>
        <label for="member-action-text">內容</label>
        <textarea id="member-action-text" rows="4" maxlength="1500" required></textarea>
        <button class="button" type="submit">儲存草稿</button>
        <p id="member-action-status" role="status"></p>
      </form>
      <p id="giving-info" hidden>正式奉獻資訊待團契提供。</p>
    </section>

    <section id="light" aria-labelledby="light-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="light-title">上帝亮光</h1>
      <div class="stack">
        <article class="card"><h2>團契回顧</h2><p>查看舊版已公開的團契影片。</p><a href="#courses" class="icon-link" aria-label="查看團契回顧" title="查看團契回顧"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#book"></use></svg></a></article>
        <article class="card"><h2>靈修筆記</h2><div class="actions"><a href="#home" data-compose="light" class="icon-link" aria-label="分享每日亮光" title="分享每日亮光"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#compose"></use></svg></a><a href="#interactions" class="icon-link" aria-label="查看我的分享" title="查看我的分享"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#list"></use></svg></a><a href="#journal" class="icon-link" aria-label="查看預習草稿" title="查看預習草稿"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#clipboard"></use></svg></a></div></article>
        <article class="card"><h2>禱告祝福</h2><p>語音祝福暫存 72 小時。</p><a href="#prayer-board" class="icon-link" aria-label="開啟禱告板" title="開啟禱告板"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#lifebuoy"></use></svg></a></article>
      </div>
    </section>

    <section id="courses" aria-labelledby="courses-title" hidden>
      <a href="#light" class="icon-link" aria-label="返回上帝亮光" title="返回上帝亮光"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="courses-title">團契回顧</h1>
      <div class="stack" id="course-list"></div>
    </section>

    <section id="prayer-board" aria-labelledby="prayer-board-title" hidden>
      <a href="#light" class="icon-link" aria-label="返回上帝亮光" title="返回上帝亮光"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="prayer-board-title">禱告祝福</h1>
      <div class="actions"><a href="#home" data-compose="audio" class="icon-link" aria-label="錄製禱告祝福" title="錄製禱告祝福"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#mic"></use></svg></a><a href="#home" data-compose="prayer" class="icon-link" aria-label="提出代禱請求" title="提出代禱請求"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#compose"></use></svg></a><a href="#prayers" class="icon-link" aria-label="我的禱告" title="我的禱告"><svg class="link-icon marine-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#lifebuoy"></use></svg></a></div>
      <section class="card">
        <h2>團契代禱事項</h2>
        <button id="member-prayer-load" class="button secondary" type="button" hidden>重新載入團契代禱</button>
        <p id="member-prayer-status" role="status"></p>
        <div class="stack" id="member-prayer-list"></div>
        <button id="member-prayer-more" class="button secondary" type="button" hidden>載入較早的代禱事項</button>
      </section>
      <h2 class="section-title">此瀏覽器的代禱</h2>
      <div class="stack" id="prayer-feed"></div>
    </section>

    <section id="gatherings" aria-labelledby="gatherings-title" hidden>
      <h1 id="gatherings-title">聚會消息</h1>
      <div class="gathering-toolbar"><p class="post-date">團契近期活動</p><div class="actions"><a href="#start-service" class="icon-link" aria-label="發起服務" title="發起服務"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#heart"></use></svg></a><a href="#start-event" class="icon-link" aria-label="發起活動" title="發起活動"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#calendar-add"></use></svg></a></div></div>
      <button class="button secondary" id="reload-events" type="button" hidden>重新載入</button>
      <div id="event-list" class="gathering-list" tabindex="0" role="region" aria-label="聚會卡片，可向下捲動"></div>
      <p id="meeting-status" role="status"></p>
    </section>

    <section id="event-discussion" aria-labelledby="event-discussion-title" hidden>
      <a href="#gatherings" class="icon-link" aria-label="返回聚會消息" title="返回聚會消息"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="event-discussion-title">活動討論</h1>
      <div id="event-discussion-panel"></div>
    </section>

    <section id="boat" aria-labelledby="boat-title" hidden>
      <a href="#my-boat" class="icon-link" aria-label="返回我的小船" title="返回我的小船"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="boat-title">分船測驗</h1>
      <p>完成分船和登船後，才會建立你的團契船員紀錄。</p>
      <form class="card" id="boat-quiz">
        <div id="boat-questions"></div>
        <button class="button" type="submit">查看分流結果</button>
      </form>
      <form class="card" id="boat-result" hidden>
        <h2 id="boat-result-name"></h2>
        <label for="join-email">Email</label><input id="join-email" name="email" type="email" required>
        <label for="join-place">居住地區</label><select id="join-place" name="place" required></select>
        <div id="join-other" hidden><label for="join-place-other">國家或城市</label><input id="join-place-other" name="placeOther" maxlength="30"></div>
        <button class="button" type="submit">確認登船</button>
      </form>
      <p id="boat-status" role="status"></p>
    </section>

    <section id="survey" aria-labelledby="survey-title" hidden>
      <a href="#my-boat" class="icon-link" aria-label="返回我的小船" title="返回我的小船"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="survey-title">船員問卷</h1>
      <p id="survey-intro"></p>
      <p id="survey-status" role="status"></p>
      <button class="button secondary" id="survey-login" type="button" hidden>LINE 登入</button>
      <form class="card stack" id="survey-form" hidden>
        <div id="survey-fields"></div>
        <button class="button" type="submit">送出問卷</button>
      </form>
    </section>

    <section id="gifts" aria-labelledby="gifts-title" hidden>
      <h1 id="gifts-title">船員甲板</h1>
      <section class="card" aria-labelledby="crew-title">
        <div class="heading-row"><h2 id="crew-title">船員名冊</h2><a href="#crew" class="icon-link" aria-label="顯示全部" title="顯示全部"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#list"></use></svg></a></div>
        <div class="crew-strip" id="crew-strip" tabindex="0" role="region" aria-label="船員名片，可向下捲動"></div>
      </section>
      <section class="card tasks" aria-labelledby="tasks-title">
        <h2 id="tasks-title">任務列表</h2>
        <p id="task-progress" role="status"></p>
        <div class="actions"><button id="task-login" class="button secondary" type="button">LINE 登入／更新正式任務</button></div>
        <div id="task-list"></div>
      </section>
    </section>

    <section id="crew" aria-labelledby="crew-page-title" hidden>
      <a href="#gifts" class="icon-link" aria-label="返回船員甲板" title="返回船員甲板"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="crew-page-title">船員名冊</h1>
      <p>名冊依舊版的自我介紹公開範圍顯示。</p>
      <button class="button secondary" id="crew-login" type="button">LINE 登入／重新讀取名冊</button>
      <p id="crew-load-status" role="status"></p>
      <div class="stack" id="crew-list"></div>
    </section>

    <section id="journal" aria-labelledby="journal-title" hidden>
      <a href="#member" class="icon-link" aria-label="返回會員中心" title="返回會員中心"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#back"></use></svg></a>
      <h1 id="journal-title">我的航海日誌</h1>
      <article class="card">
        <h2>本場私人草稿</h2>
        <p id="draft-preview"></p>
        <a class="button icon-link" href="#topic" aria-label="回到本場預習" title="回到本場預習"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#book"></use></svg></a>
      </article>
    </section>
    <p id="status" class="notice" role="status" hidden></p>
    <dialog id="calendar-dialog" class="crew-dialog" aria-labelledby="calendar-title">
      <form method="dialog">
        <h2 id="calendar-title">加到日曆？</h2>
        <p id="calendar-message"></p>
        <div class="actions">
          <button class="button secondary" value="close">關閉</button>
          <a class="button icon-link" id="calendar-download" download="joyjesus-event.ics" aria-label="加到日曆" title="加到日曆"><svg class="link-icon" aria-hidden="true" focusable="false"><use href="./assets/icons.svg#calendar-add"></use></svg></a>
          <button class="button secondary" type="button" id="calendar-cancel" hidden>取消參加</button>
        </div>
      </form>
    </dialog>
    <dialog id="audience-dialog" class="crew-dialog" aria-labelledby="audience-title">
      <form id="audience-form" method="dialog">
        <div class="compose-heading">
          <h2 id="audience-title">誰可以看見</h2>
          <button class="compose-close" value="cancel" aria-label="關閉受眾選項">×</button>
        </div>
        <fieldset class="audience-options">
          <legend class="visually-hidden">貼文受眾</legend>
          <label><input type="radio" name="audience" value="public" checked> 公開（預設）</label>
          <label><input type="radio" name="audience" value="private"> 僅限自己</label>
        </fieldset>
        <label id="prayer-anonymous-option" class="module-check" hidden><input id="prayer-anonymous" type="checkbox"> 匿名發佈</label>
        <div class="compose-footer"><button class="button" value="publish">確認發佈</button></div>
      </form>
    </dialog>
    <dialog id="compose-confirm" class="crew-dialog" aria-labelledby="compose-confirm-title">
      <form method="dialog">
        <h2 id="compose-confirm-title">要保留這則草稿嗎？</h2>
        <div class="actions">
          <button class="button" value="save">儲存草稿</button>
          <button class="button secondary" value="discard">捨棄</button>
          <button class="button secondary" value="continue" autofocus>繼續編輯</button>
        </div>
      </form>
    </dialog>
    <noscript><p>請啟用 JavaScript 以使用導覽和資料讀取。</p></noscript>
  </main>
  </div>

</body>
</html>

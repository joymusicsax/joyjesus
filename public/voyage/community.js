(() => {
  const feedForm = document.querySelector('#feed-form');
  const feedText = document.querySelector('#feed-text');
  const feedTextLabel = document.querySelector('#feed-text-label');
  const bodyPanel = document.querySelector('#compose-body');
  const audienceDialog = document.querySelector('#audience-dialog');
  const audience = document.querySelector('#audience-form').elements['audience'];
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
  const exampleTime = Date.now();
  const kinds = { light: '📝 亮光分享', audio: '✝️ 禱告錄音', prayer: '🙏 請求代禱' };
  const crew = [
    { nickname: '小恩', city: '臺北市', interests: '讀經、登山', recent: '和小船一起讀完路加福音第十章。', boat: '晨光小船', points: 120, badges: '關懷者' },
    { nickname: '阿和', city: '臺中市', interests: '木工、攝影', recent: '和夥伴一起準備上週聚會。', boat: '和平小船', points: 85, badges: '動員者' },
    { nickname: '小滿', city: '高雄市', interests: '音樂、手作', recent: '為小組錄了一段禱告。', boat: '晨光小船', points: 60, badges: '代禱者' },
    { nickname: '以樂', city: '臺南市', interests: '閱讀、散步', recent: '第一次參加線上團契。', boat: '未登船', points: 10, badges: '尚無徽章' },
  ].map((member, index) => ({ ...member, updatedAt: exampleTime - (index + 1) * 86400000 }));
  const examples = [
    ['light', '小恩', '讀到撒馬利亞人的故事，我想到可以先問對方需要什麼，再決定怎麼幫忙。'],
    ['prayer', '小滿', '這週有一次重要的面談，想請大家為我能平靜表達代禱。'],
    ['light', '阿和', '謝謝昨晚一起準備聚會的夥伴，有人留下來陪我收拾，我很感動。'],
    ['light', '以樂', '今天讀經時把最有感的一句寫下來，晚上再看一次，有了新的想法。'],
    ['prayer', '小恩', '想為正在照顧家人的朋友代禱，求他也能找到休息的時間。'],
    ['light', '小滿', '小組裡有人願意耐心聽完我的問題，我想把這份耐心也給別人。'],
    ['light', '阿和', '這次預習讓我注意到，撒馬利亞人除了停下，也安排了後續照顧。'],
    ['prayer', '以樂', '下週第一次參與服事，求我能安心和夥伴配搭。'],
    ['light', '小恩', '原來一起讀經，可以從分享自己還不懂的地方開始。'],
    ['light', '小滿', '今天打電話問候一位久未見面的朋友，謝謝有機會重新聯絡。'],
    ['prayer', '阿和', '請為新的小船聚會代禱，讓第一次來的人能自在地加入。'],
    ['light', '以樂', '聚會後把大家的提問再看一遍，發現有人也在想和我一樣的事。'],
  ].map(([kind, author, body], index) => ({
    id: 'demo-' + index, kind, author, body, timestamp: exampleTime - (index + 1) * 3600000, demo: true,
  }));
  let posts = [];
  let profile = readProfile();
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
    return [...posts.filter(post => post.audience !== 'private'), ...examples].sort((first, second) => second.timestamp - first.timestamp);
  }

  function makePost(post) {
    const article = element('article', '', 'card');
    article.dataset.postId = post.id;
    const time = element('time', dateFormat.format(post.timestamp), 'post-date');
    time.dateTime = new Date(post.timestamp).toISOString();
    const audienceLabel = { private: '・僅限自己', friends: '・限好友' }[post.audience] ?? '';
    article.append(element('p', kinds[post.kind] + audienceLabel, 'eyebrow'), element('h3', post.author + (post.demo ? '（示範）' : '')), time);
    if (post.body) article.append(element('p', post.body, 'post-text'));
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

  function appendPage(limit) {
    const entries = allPosts();
    for (const post of entries.slice(displayed, limit)) feedList.append(makePost(post));
    displayed = Math.min(limit, entries.length);
    pagination.hidden = displayed >= entries.length;
  }

  function resetFeed(limit = pageSize) {
    feedList.replaceChildren();
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    displayed = 0;
    appendPage(limit);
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
          if (post.demo) document.dispatchEvent(new CustomEvent('voyage-preview-action', { detail: 'prayed' }));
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
      const items = posts.filter(predicate).sort((a, b) => b.timestamp - a.timestamp);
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
      !post.demo && post.boat === boat && post.audience !== 'friends');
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
      const values = prefix === '@' ? [...crew.map(member => member.nickname), profile.nickname] :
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
    suggestions.hidden = true;
    clearPreview();
    recovery.hidden = true;
    resume.hidden = !savedDraft;
    updateComposer();
  }

  async function saveComposeDraft() {
    const draft = {
      id: draftId, kind: feedForm.elements['post-kind'].value, body: feedText.value,
      audience: selectedAudience, audio: currentAudio, timestamp: Date.now(),
    };
    try {
      await transact('readwrite', store => store.put(draft));
      savedDraft = draft;
      collapseComposer();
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

  async function publishPost() {
    if (publishing || publishButton.disabled) return;
    const kind = feedForm.elements['post-kind'].value;
    const post = {
      id: crypto.randomUUID(), kind, body: kind === 'audio' ? '' : feedText.value.trim(),
      author: profile.nickname || '我', boat: assignedBoat, timestamp: Date.now(), audience: selectedAudience,
      ...(kind === 'audio' ? { audio: currentAudio } : {}),
    };
    publishing = true;
    bodyPanel.hidden = true;
    closeComposer.hidden = true;
    recovery.hidden = true;
    progress.hidden = false;
    feedStatus.textContent = '正在儲存貼文…';
    try {
      await transact('readwrite', store => {
        if (savedDraft) store.delete(draftId);
        return store.add(post);
      });
      savedDraft = undefined;
      posts.push(post);
      if (post.audience !== 'private' && ['light', 'audio'].includes(post.kind)) {
        document.dispatchEvent(new CustomEvent('voyage-preview-action', {
          detail: post.kind === 'light' ? 'shared-light' : 'published-prayer',
        }));
      }
      collapseComposer();
      resetFeed();
      await purgeExpired();
      feedStatus.textContent = post.audience === 'friends' ? '已發佈為限好友貼文（本機預覽）。' : '已發佈至此瀏覽器的動態時報。';
    } catch {
      recovery.hidden = false;
      feedStatus.textContent = '發佈失敗。內容已保留，可以重新發佈或儲存草稿。';
    } finally {
      publishing = false;
      progress.hidden = true;
      updateComposer();
    }
  }

  function readProfile() {
    const defaults = { nickname: '', city: '', interests: '', recent: '', intro: '', boat: '未登船', points: 0, badges: '尚無徽章' };
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem('joyjesus-voyage-profile')) };
    } catch {
      return defaults;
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
      ['居住城市', member.city], ['興趣', member.interests], ['最近事蹟', member.recent],
      ['所屬小船', member.boat], ['累積積分', String(member.points)], ['徽章', member.badges],
    ]) {
      details.append(element('dt', label), element('dd', value || '尚未填寫'));
    }
    const close = element('button', '關閉', 'button secondary');
    close.type = 'button';
    close.addEventListener('click', () => dialog.close());
    dialog.append(details, close);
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
    left.append(avatar, element('span', member.points + ' 分', 'crew-meta'), element('span', member.badges, 'crew-meta'));
    const info = element('span', '', 'crew-info');
    info.append(element('strong', member.nickname || '我的名片'));
    info.append(element('span', (member.city || '城市未填寫') + '・' + member.boat, 'crew-meta'));
    info.append(element('span', '興趣｜' + (member.interests || '尚未填寫'), 'crew-description'));
    info.append(element('span', '最近事蹟｜' + (member.recent || '尚未填寫'), 'crew-description'));
    card.append(left, info);
    card.addEventListener('click', () => openProfile(member, card));
    return card;
  }

  function renderCrew() {
    const ownCard = { ...profile, boat: assignedBoat ?? '未登船' };
    const sorted = [ownCard, ...crew].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const id of ['#crew-strip', '#crew-list']) {
      document.querySelector(id).replaceChildren(...sorted.map(crewCard));
    }
    document.querySelector('#my-card').replaceChildren(crewCard(ownCard));
    const navAvatar = document.querySelector('#nav-avatar');
    if (profile.avatar) paintAvatar(navAvatar, profile);
    else navAvatar.replaceChildren(document.querySelector('#nav-avatar-default').content.cloneNode(true));
  }

  for (const key of ['nickname', 'city', 'interests', 'recent', 'intro']) profileForm.elements[key].value = profile[key];
  profileForm.addEventListener('submit', async event => {
    event.preventDefault();
    const next = { ...profile, updatedAt: Date.now() };
    const message = document.querySelector('#profile-status');
    for (const [key, value] of new FormData(profileForm)) next[key] = value.trim();
    if (!next.nickname) {
      message.textContent = '請填寫暱稱。';
      return;
    }
    const fileInput = document.querySelector('#profile-avatar');
    const file = fileInput.files[0];
    if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 512 * 1024)) {
      message.textContent = '請選擇 512 KB 以下的 JPG、PNG 或 WebP 圖檔。';
      return;
    }
    const save = profileForm.querySelector('button');
    save.disabled = true;
    try {
      if (file) {
        next.avatar = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(file);
        });
      }
      localStorage.setItem('joyjesus-voyage-profile', JSON.stringify(next));
      profile = next;
      fileInput.value = '';
      renderCrew();
      message.textContent = '已更新此瀏覽器的公開名片預覽。';
    } catch {
      message.textContent = '瀏覽器無法儲存資料。';
    } finally {
      save.disabled = false;
    }
  });

  const loadMore = () => appendPage(displayed + pageSize);
  moreButton.addEventListener('click', loadMore);
  window.addEventListener('scroll', () => {
    if (!pagination.hidden && !document.querySelector('#home').hidden &&
        pagination.getBoundingClientRect().top < window.innerHeight - 85) loadMore();
  }, { passive: true });
  window.addEventListener('hashchange', () => {
    if (document.querySelector('#home').hidden && recorder?.state === 'recording') recorder.stop();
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
  closeComposer.addEventListener('click', () => {
    if (recorder?.state === 'recording') {
      feedStatus.textContent = '請先停止錄音。';
      return;
    }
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
    selectedAudience = savedDraft.audience === 'friends' ? 'friends' : 'public';
    feedText.value = savedDraft.body;
    if (savedDraft.audio) setPreview(savedDraft.audio);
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
    audienceDialog.returnValue = 'cancel';
    audience.value = selectedAudience;
    audienceDialog.showModal();
  });
  audienceDialog.addEventListener('close', () => {
    if (audienceDialog.returnValue !== 'publish') return;
    selectedAudience = audience.value;
    publishPost();
  });
  startButton.addEventListener('click', startRecording);
  stopButton.addEventListener('click', () => {
    if (recorder?.state === 'recording') recorder.stop();
  });

  document.addEventListener('voyage-profile-updated', () => {
    profile = readProfile();
    renderCrew();
    resetFeed(Math.max(displayed, pageSize));
  });
  for (const link of document.querySelectorAll('[data-compose]')) {
    link.addEventListener('click', () => {
      feedForm.elements['post-kind'].value = link.dataset.compose;
      updateComposer();
    });
  }

  renderCrew();
  resetFeed();
  openDatabase().then(async db => {
    database = db;
    const stored = await transact('readonly', store => store.getAll());
    savedDraft = stored.find(post => post.id === draftId);
    resume.hidden = !savedDraft;
    posts = stored.filter(post => post.id !== draftId);
    await purgeExpired();
    resetFeed();
  }).catch(() => {
    feedStatus.textContent = '瀏覽器目前無法開啟本機貼文儲存。';
  });
})();

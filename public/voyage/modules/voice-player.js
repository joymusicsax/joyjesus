const playIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
const pauseIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 5h3.6v14H7zm6.4 0H17v14h-3.6z" fill="currentColor"/></svg>';

let playing;

function clock(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–:––';
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}

// 自製的禱告錄音播放器。load() 在第一次播放時才取得音檔，回傳 Blob。
export function createVoicePlayer({ label, load, register }) {
  const root = document.createElement('div');
  root.className = 'voice-player';
  const audio = new Audio();
  audio.preload = 'metadata';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'voice-toggle';
  const seek = document.createElement('input');
  seek.type = 'range';
  seek.className = 'voice-seek';
  seek.min = '0';
  seek.max = '0';
  seek.step = 'any';
  seek.value = '0';
  seek.disabled = true;
  seek.setAttribute('aria-label', label + '的播放位置');
  const time = document.createElement('span');
  time.className = 'voice-time';
  const message = document.createElement('p');
  message.className = 'post-date voice-message';
  message.hidden = true;
  message.setAttribute('role', 'status');
  root.append(toggle, seek, time);
  const wrapper = document.createDocumentFragment();
  wrapper.append(root, message);

  let loaded = false;
  let loading = false;
  let dragging = false;
  let probing = false;

  const duration = () => (Number.isFinite(audio.duration) ? audio.duration : NaN);

  function render() {
    const total = duration();
    const current = audio.currentTime || 0;
    const isPlaying = !audio.paused && !audio.ended;
    toggle.innerHTML = isPlaying ? pauseIcon : playIcon;
    toggle.setAttribute('aria-label', (isPlaying ? '暫停' : '播放') + label);
    toggle.disabled = loading;
    root.classList.toggle('is-playing', isPlaying);
    const known = Number.isFinite(total) && total > 0;
    seek.disabled = !loaded || !known;
    seek.max = known ? String(total) : '0';
    if (!dragging) seek.value = String(Math.min(current, known ? total : 0));
    const ratio = known ? Math.min(1, Math.max(0, Number(seek.value) / total)) : 0;
    seek.style.setProperty('--progress', (ratio * 100).toFixed(2) + '%');
    time.textContent = loaded ? clock(Number(seek.value)) + ' / ' + clock(total) : '0:00 / –:––';
    seek.setAttribute('aria-valuetext', time.textContent);
  }

  // MediaRecorder 產生的 webm 常沒有總長度（duration 為 Infinity）：
  // 先跳到很後面，讓瀏覽器掃過整個檔案算出長度，再回到開頭。
  function resolveDuration() {
    if (audio.duration !== Infinity) return;
    probing = true;
    const finish = () => {
      if (audio.duration === Infinity) return;
      audio.removeEventListener('timeupdate', finish);
      audio.currentTime = 0;
      probing = false;
      render();
    };
    audio.addEventListener('timeupdate', finish);
    audio.currentTime = 1e101;
  }

  async function start() {
    if (!loaded) {
      loading = true;
      message.hidden = true;
      render();
      try {
        const blob = await load();
        const url = URL.createObjectURL(blob);
        register?.(url);
        audio.src = url;
        loaded = true;
      } catch (error) {
        loading = false;
        message.textContent = error.message || '無法播放這段錄音。';
        message.hidden = false;
        render();
        return;
      }
      loading = false;
    }
    if (playing && playing !== audio) playing.pause();
    try {
      await audio.play();
      playing = audio;
    } catch {
      message.textContent = '瀏覽器無法播放這段錄音。';
      message.hidden = false;
    }
    render();
  }

  toggle.addEventListener('click', () => {
    if (loaded && !audio.paused && !audio.ended) audio.pause();
    else start();
  });
  seek.addEventListener('pointerdown', () => { dragging = true; });
  seek.addEventListener('input', () => {
    dragging = true;
    audio.currentTime = Number(seek.value);
    render();
  });
  seek.addEventListener('change', () => {
    dragging = false;
    audio.currentTime = Number(seek.value);
    render();
  });
  for (const type of ['pointerup', 'pointercancel', 'blur']) seek.addEventListener(type, () => { dragging = false; });
  audio.addEventListener('loadedmetadata', () => { resolveDuration(); render(); });
  audio.addEventListener('durationchange', render);
  audio.addEventListener('timeupdate', () => { if (!probing) render(); });
  audio.addEventListener('play', render);
  audio.addEventListener('pause', render);
  audio.addEventListener('ended', () => {
    audio.currentTime = 0;
    render();
  });
  audio.addEventListener('error', () => {
    message.textContent = '無法播放這段錄音。';
    message.hidden = false;
    render();
  });
  render();
  return wrapper;
}

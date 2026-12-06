// 單鍵計時錄音：開始 → 錄音中（紅點閃爍＋計時）→ 暫停／繼續。結束由呼叫端決定（例如按「發佈」）。
export function createRecordButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button secondary record-toggle';
  const dot = document.createElement('span');
  dot.className = 'rec-dot';
  dot.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span');
  label.className = 'rec-label';
  label.textContent = '開始錄音';
  const time = document.createElement('span');
  time.className = 'rec-time';
  time.hidden = true;
  time.textContent = '00:00';
  button.append(dot, label, time);
  return button;
}

function clock(ms) {
  const total = Math.floor(ms / 1000);
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

export function createVoiceRecorder({
  button, hasAudio = () => false, canStart = () => true, onChange = () => {}, onStatus = () => {},
  onAudio = () => {}, onReset = () => {}, maxBytes = 7.5 * 1024 * 1024,
}) {
  const label = button.querySelector('.rec-label');
  const time = button.querySelector('.rec-time');
  let recorder;
  let elapsed = 0;
  let resumedAt = 0;
  let ticker;

  const active = () => recorder?.state === 'recording' || recorder?.state === 'paused';
  const ms = () => elapsed + (recorder?.state === 'recording' ? performance.now() - resumedAt : 0);

  function render() {
    const state = recorder?.state;
    button.classList.toggle('is-recording', state === 'recording');
    button.classList.toggle('is-paused', state === 'paused');
    time.hidden = !active();
    time.textContent = clock(ms());
    if (state === 'recording') {
      label.textContent = '錄音中';
      button.setAttribute('aria-label', '暫停錄音，已錄 ' + clock(ms()));
    } else if (state === 'paused') {
      label.textContent = '繼續錄音';
      button.setAttribute('aria-label', '繼續錄音，已錄 ' + clock(ms()));
    } else {
      label.textContent = hasAudio() ? '重新錄音' : '開始錄音';
      button.removeAttribute('aria-label');
    }
  }

  function tick() {
    clearInterval(ticker);
    if (recorder?.state === 'recording') ticker = setInterval(render, 250);
    render();
    onChange();
  }

  function pause() {
    if (recorder?.state !== 'recording') return;
    elapsed += performance.now() - resumedAt;
    recorder.pause();
    onStatus('已暫停，可按「繼續錄音」接著錄，或直接送出。');
    tick();
  }

  function resume() {
    if (recorder?.state !== 'paused') return;
    resumedAt = performance.now();
    recorder.resume();
    onStatus('錄音中…點一下可暫停。');
    tick();
  }

  // 結束錄音並等待音檔備妥（onAudio 已被呼叫）。
  function finish() {
    if (!active()) return Promise.resolve();
    if (recorder.state === 'recording') elapsed += performance.now() - resumedAt;
    return new Promise(resolve => {
      recorder.addEventListener('stop', resolve, { once: true });
      recorder.stop();
    });
  }

  function stop() {
    if (active()) recorder.stop();
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      onStatus('這個瀏覽器無法使用錄音，請以支援麥克風的 HTTPS 瀏覽器開啟。');
      return;
    }
    if (hasAudio() && !confirm('重新錄音會取代目前這段錄音，要繼續嗎？')) return;
    let stream;
    button.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!canStart()) {
        stream.getTracks().forEach(track => track.stop());
        button.disabled = false;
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
      button.disabled = false;
      onStatus('無法開始錄音。請檢查麥克風權限和裝置。');
      return;
    }
    const chunks = [];
    let bytes = 0;
    let autoStopped = false;
    const current = recorder;
    current.addEventListener('dataavailable', event => {
      if (!event.data.size) return;
      chunks.push(event.data);
      bytes += event.data.size;
      if (bytes >= maxBytes && (current.state === 'recording' || current.state === 'paused')) {
        autoStopped = true;
        current.stop();
      }
    });
    current.addEventListener('stop', () => {
      clearInterval(ticker);
      stream.getTracks().forEach(track => track.stop());
      button.disabled = false;
      const audio = new Blob(chunks, { type: current.mimeType });
      if (audio.size) onAudio(audio, { autoStopped });
      onStatus(!audio.size ? '沒有收到錄音，請再試一次。'
        : autoStopped ? '錄音長度已接近單則上限，已自動結束，可先播放確認再送出。'
        : '錄音已完成，可先播放確認。');
      render();
      onChange();
    }, { once: true });
    onReset();
    elapsed = 0;
    resumedAt = performance.now();
    button.disabled = false;
    onStatus('錄音中…點一下可暫停。');
    tick();
  }

  button.addEventListener('click', () => {
    if (recorder?.state === 'recording') pause();
    else if (recorder?.state === 'paused') resume();
    else start();
  });

  return { render, pause, resume, finish, stop, ms, get active() { return active(); }, get state() { return recorder?.state || 'inactive'; } };
}

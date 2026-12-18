import { request } from './api.js';

const PLAYLIST = 'PLZCr0ZQElmYXKLLGkDRweo32-qWk-S2PW';
const home = document.querySelector('#home');
const card = document.querySelector('#home-video');
const badge = document.querySelector('#home-video-badge');
const title = document.querySelector('#home-video-title');
const frame = document.querySelector('#home-video-frame');
const link = document.querySelector('#home-video-link');
let current;

function label(video) {
  if (video.status === 'live') return '🔴 直播中';
  if (video.status !== 'upcoming') return '最新影片';
  const start = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
  return '即將直播｜' + start.format(new Date(video.start));
}

function player(video) {
  const element = document.createElement('iframe');
  element.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(video.id) + '?rel=0&playsinline=1';
  element.title = video.title;
  element.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  element.allowFullscreen = true;
  element.referrerPolicy = 'strict-origin-when-cross-origin';
  return element;
}

async function refresh() {
  try {
    const { video } = await request('/api/public/latest-video');
    if (!video) { card.hidden = true; return; }
    badge.textContent = label(video);
    title.textContent = video.title;
    link.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(video.id) + '&list=' + PLAYLIST;
    // 同一部影片不重建播放器，才不會打斷觀看
    if (video.id !== current || !frame.firstChild) {
      current = video.id;
      frame.replaceChildren(player(video));
    }
    frame.hidden = false;
    card.hidden = false;
  } catch {
    if (current) return;
    badge.textContent = '影片暫時無法載入';
    title.textContent = '團契影片';
    link.href = 'https://www.youtube.com/playlist?list=' + PLAYLIST;
    frame.hidden = true;
    card.hidden = false;
  }
}

// 離開首頁就停止播放，回來時再載入
window.addEventListener('hashchange', () => {
  if (home.hidden) frame.replaceChildren();
  else refresh();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && !home.hidden) refresh(); });
if (!home.hidden) refresh();

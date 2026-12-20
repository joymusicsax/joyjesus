import { request } from './api.js';
import { badge as liveBadge, player } from './youtube.js';

const PLAYLIST = 'PLZCr0ZQElmYXKLLGkDRweo32-qWk-S2PW';
const home = document.querySelector('#home');
const card = document.querySelector('#home-video');
const badge = document.querySelector('#home-video-badge');
const title = document.querySelector('#home-video-title');
const frame = document.querySelector('#home-video-frame');
const link = document.querySelector('#home-video-link');
let current;

async function refresh() {
  try {
    const { video } = await request('/api/public/latest-video');
    if (!video) { card.hidden = true; return; }
    badge.textContent = liveBadge(video) || '最新影片';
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

import { request } from './api.js';
import { iconLink } from './icons.js';
import { node } from './state.js';

const list = document.querySelector('#course-list');
let loaded = false;
async function showVideos() {
  if (location.hash !== '#courses' || loaded) return;
  loaded = true;
  list.replaceChildren(node('p', '載入團契回顧中…'));
  try {
    const data = await request('/api/public/videos');
    const groups = [...(data.featured?.length ? [{ label: '精選', videos: data.featured }] : []), ...data.months];
    list.replaceChildren();
    if (!groups.length) list.append(node('p', '目前沒有已公開的團契回顧。'));
    for (const group of groups) {
      const card = node('article', '', 'card');
      card.append(node('h2', group.label));
      for (const video of group.videos.filter(video => /^[\w-]{11}$/.test(video.id))) {
        const row = node('div', '', 'actions');
        const link = iconLink('播放：' + video.title, 'external');
        link.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(video.id);
        row.append(node('span', video.title), link);
        card.append(row);
      }
      list.append(card);
    }
  } catch (error) {
    loaded = false;
    list.replaceChildren(node('p', error.message));
  }
}
window.addEventListener('hashchange', showVideos);
showVideos();

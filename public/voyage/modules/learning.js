import { request } from './api.js';
import { node } from './state.js';
import { badge, player } from './youtube.js';

const list = document.querySelector('#course-list');
const card = document.querySelector('#course-player');
const cardBadge = document.querySelector('#course-player-badge');
const cardTitle = document.querySelector('#course-player-title');
const frame = document.querySelector('#course-player-frame');
let loaded = false;
let current;

function play(video, autoplay) {
  current = video;
  cardBadge.textContent = badge(video) || video.date || '';
  cardTitle.textContent = video.title;
  frame.replaceChildren(player(video, { autoplay }));
  card.hidden = false;
  for (const row of list.querySelectorAll('.video-row')) row.setAttribute('aria-current', String(row.dataset.id === video.id));
}

function row(video) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'video-row';
  button.dataset.id = video.id;
  const image = document.createElement('img');
  image.src = 'https://i.ytimg.com/vi/' + encodeURIComponent(video.id) + '/mqdefault.jpg';
  image.alt = '';
  image.loading = 'lazy';
  const text = node('span', '');
  text.append(node('span', video.title, 'video-row-title'), node('span', badge(video) || video.date || '', 'post-date'));
  button.append(image, text);
  button.addEventListener('click', () => {
    play(video, true);
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  return button;
}

// 播放清單有的都列出來；Notion 影片庫整理過的標題、日期、精選優先
export function groupVideos(archive, playlist) {
  const featured = archive?.featured || [];
  const known = new Map([...featured, ...(archive?.months || []).flatMap(month => month.videos)].map(video => [video.id, video]));
  const all = new Map(known);
  for (const video of playlist?.videos || []) all.set(video.id, { ...video, ...known.get(video.id) });
  const valid = video => /^[\w-]{11}$/.test(video.id);
  const starred = featured.map(video => all.get(video.id)).filter(valid);
  const rest = [...all.values()].filter(video => valid(video) && !featured.some(item => item.id === video.id))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const months = new Map();
  for (const video of rest) {
    const label = video.date ? video.date.slice(0, 4) + ' 年 ' + Number(video.date.slice(5, 7)) + ' 月' : '其他';
    if (!months.has(label)) months.set(label, []);
    months.get(label).push(video);
  }
  return [...(starred.length ? [{ label: '精選', videos: starred }] : []), ...[...months].map(([label, videos]) => ({ label, videos }))];
}

async function load() {
  loaded = true;
  list.replaceChildren(node('p', '載入團契回顧中…'));
  const [archive, playlist] = await Promise.all(['/api/public/videos', '/api/public/latest-video']
    .map(path => request(path).catch(error => ({ error }))));
  // 其中一邊失敗就先用另一邊；之後回到這一頁會再試一次
  if (archive.error || playlist.error) loaded = false;
  const groups = groupVideos(archive, playlist);
  list.replaceChildren();
  if (!groups.length) {
    list.append(node('p', archive.error?.message || '目前沒有團契回顧。'));
    return;
  }
  for (const group of groups) {
    const section = node('article', '', 'card');
    section.append(node('h2', group.label), ...group.videos.map(row));
    list.append(section);
  }
  const everything = groups.flatMap(group => group.videos);
  const first = everything.find(video => video.id === playlist.video?.id) || playlist.video || everything[0];
  if (location.hash === '#courses') play(first, false);
  else current = first;
}

// 離開這一頁就停止播放
window.addEventListener('hashchange', () => {
  if (location.hash !== '#courses') frame.replaceChildren();
  else if (!loaded) load();
  else if (current) play(current, false);
});
if (location.hash === '#courses') load();

// 影片回顧：讀取與整理（公開頁和管理後台共用）
import { DB, queryAll, createPage, W, P, id } from './notion.js';

export function readVideo(pg) {
  return {
    id: id(pg),
    vid: P.text(pg, '影片ID'),
    title: P.title(pg, '標題'),
    date: P.date(pg, '日期'),
    star: P.check(pg, '星號'),
    order: P.num(pg, '排序'),
    show: P.check(pg, '顯示'),
  };
}

// 從網址或單純的 ID 取出 11 碼 YouTube 影片 ID
export function parseVid(s) {
  s = String(s || '').trim();
  let m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{11}$/.test(s) ? s : null;
}

// 排序規則：「排序」數字小的在前（沒填的排最後）；同樣就新的在前
export function sortVideos(a, b) {
  const x = a.order ?? 1e9, y = b.order ?? 1e9;
  if (x !== y) return x - y;
  return String(b.date || '').localeCompare(String(a.date || ''));
}

export async function allVideos(env) {
  const pages = await queryAll(env, DB.videos, {});
  return pages.map(readVideo).filter((v) => v.vid);
}

// ---------- 從 YouTube 播放清單同步到 Notion ----------
export const PLAYLIST_ID = 'PLZCr0ZQElmYXKLLGkDRweo32-qWk-S2PW';

// 標題裡常帶日期（20261117、2024年10月1日），寫進「日期」欄，標題本身去掉這段
export function parseTitleDate(t) {
  let m = String(t).match(/(20\d{2})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = String(t).match(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return null;
}
export function cleanTitle(t) {
  let s = String(t)
    .replace(/揪喜樂團契\s*20\d{6}/g, '')
    .replace(/20\d{6}\s*揪喜樂團契/g, '')
    .replace(/20\d{2}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日/g, '')
    .replace(/\b20\d{6}\b/g, '');
  s = s.replace(/[｜|]\s*[｜|]/g, '｜').replace(/^[\s｜|]+|[\s｜|]+$/g, '').trim();
  return s || String(t).trim();
}

// 回傳 { added, total }；新影片「顯示」預設關閉，等督導確認後才會出現在官網
export async function syncPlaylist(env) {
  if (!env.YOUTUBE_API_KEY) return { error: '尚未設定 YOUTUBE_API_KEY' };
  const items = [];
  let token = '';
  for (let i = 0; i < 6; i++) {
    const u = 'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=' + PLAYLIST_ID + '&key=' + env.YOUTUBE_API_KEY + (token ? '&pageToken=' + token : '');
    const r = await fetch(u);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { error: 'YouTube 回應錯誤：' + (j.error?.message || r.status) };
    items.push(...(j.items || []));
    token = j.nextPageToken;
    if (!token) break;
  }
  const have = new Set((await allVideos(env)).map((v) => v.vid));
  let added = 0;
  for (const it of items) {
    const vid = it.contentDetails?.videoId;
    const title = it.snippet?.title || '';
    if (!vid || have.has(vid) || /^(Private|Deleted) video$/i.test(title)) continue;
    have.add(vid);
    const pub = it.contentDetails?.videoPublishedAt;                       // 上傳時間（UTC）
    const date = parseTitleDate(title) || (pub ? new Date(new Date(pub).getTime() + 8 * 3600e3).toISOString().slice(0, 10) : null);
    const props = { '標題': W.title(cleanTitle(title)), '影片ID': W.text(vid), '星號': W.check(false), '顯示': W.check(false) };
    if (date) props['日期'] = W.date(date);
    await createPage(env, DB.videos, props);
    added++;
  }
  return { added, total: items.length };
}

// ---------- 首頁播放器：清單中「直播中 → 即將直播 → 最新一部」----------
// 直接看 YouTube 播放清單，不受 Notion「顯示」欄控制。
const STALE_UPCOMING_MS = 12 * 3600e3;   // 排定時間過了半天還沒開播，就不再當成即將直播
const when = (s) => Date.parse(s || '') || 0;
const taipeiDay = (ms) => new Date(ms + 8 * 3600e3).toISOString().slice(0, 10);

const state = (v) => v.snippet?.liveBroadcastContent || 'none';
const scheduled = (v) => when(v.liveStreamingDetails?.scheduledStartTime);
const started = (v) => when(v.liveStreamingDetails?.actualStartTime) || scheduled(v) || when(v.snippet?.publishedAt);
const day = (v) => parseTitleDate(v.snippet?.title || '') || taipeiDay(started(v));
const newestFirst = (a, b) => day(b).localeCompare(day(a)) || started(b) - started(a);
// 能在頁面裡播的影片；排定時間過了半天還沒開播的不算
const playable = (items, now) => items.filter((v) => v.status?.privacyStatus !== 'private' && v.status?.embeddable !== false
  && !(state(v) === 'upcoming' && !(scheduled(v) > now - STALE_UPCOMING_MS)));
const summary = (v) => ({
  id: v.id,
  title: cleanTitle(v.snippet?.title || ''),
  status: state(v) === 'none' ? 'video' : state(v),
  date: day(v),
  start: state(v) === 'upcoming' ? v.liveStreamingDetails.scheduledStartTime : null,
});

export const listVideos = (items, now = Date.now()) => playable(items, now).sort(newestFirst).map(summary);

export function pickLatest(items, now = Date.now()) {
  const videos = playable(items, now);
  const live = videos.filter((v) => state(v) === 'live').sort((a, b) => started(b) - started(a))[0];
  const upcoming = videos.filter((v) => state(v) === 'upcoming').sort((a, b) => scheduled(a) - scheduled(b))[0];
  // 標題有日期就用聚會日期，之後才補上傳的舊影片不會被當成最新
  const v = live || upcoming || videos.filter((x) => state(x) === 'none').sort(newestFirst)[0];
  return v ? summary(v) : null;
}

async function youtube(env, path) {
  const r = await fetch('https://www.googleapis.com/youtube/v3/' + path + '&key=' + env.YOUTUBE_API_KEY);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('YouTube ' + (j.error?.message || r.status));
  return j;
}

// 回傳 { video: 首頁要播的那一部, videos: 清單全部（新到舊） }
export async function readPlaylist(env) {
  const ids = [];
  let token = '';
  for (let i = 0; i < 6; i++) {
    const page = await youtube(env, 'playlistItems?part=contentDetails&maxResults=50&playlistId=' + PLAYLIST_ID + (token ? '&pageToken=' + token : ''));
    ids.push(...(page.items || []).map((it) => it.contentDetails?.videoId).filter(Boolean));
    token = page.nextPageToken;
    if (!token) break;
  }
  const details = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = await youtube(env, 'videos?part=snippet,status,liveStreamingDetails&id=' + ids.slice(i, i + 50).join(','));
    details.push(...(batch.items || []));
  }
  return { video: pickLatest(details), videos: listVideos(details) };
}

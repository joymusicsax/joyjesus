// GET /api/public/latest-video — 首頁播放器：直播中、即將直播或最新一部影片
import { handle, json, HttpError } from '../../../lib/notion.js';
import { latestFromPlaylist } from '../../../lib/videos.js';

export const onRequestGet = handle(async ({ env, waitUntil }) => {
  if (!env.YOUTUBE_API_KEY) throw new HttpError(503, '影片暫時無法載入。');
  // 快取 2 分鐘：開播後很快就換上直播，又不會用完 YouTube 每日額度
  const cache = globalThis.caches?.default, key = new Request('https://joyjesus.com/__latest_video');
  const hit = cache && await cache.match(key);
  if (hit) return hit;
  let video;
  try { video = await latestFromPlaylist(env); }
  catch (e) { console.error(e.message); throw new HttpError(502, '影片暫時無法載入。'); }
  const response = json({ video }, 200, 120);
  if (cache) waitUntil(cache.put(key, response.clone()));
  return response;
});

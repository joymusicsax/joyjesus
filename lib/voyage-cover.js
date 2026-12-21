// 活動封面圖：先上傳到 KV（3 天內沒被活動使用就自動消失），發佈活動時「認領」成永久，網址寫成 Notion 頁面封面
import { DB, HttpError, P, id as pageIdOf, isSupervisor, notion, updatePage } from './notion.js';
import { isEvent } from './voyage-community.js';
import { ownerProperty } from './voyage-events.js';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
const MAX = 3 * 1024 * 1024;
const PENDING_SECONDS = 3 * 24 * 3600;
const key = id => 'cover:' + id;

function imageType(bytes) {
  const start = Array.from(bytes.slice(0, 12));
  if (start[0] === 0xff && start[1] === 0xd8 && start[2] === 0xff) return 'image/jpeg';
  if (start[0] === 0x89 && start[1] === 0x50 && start[2] === 0x4e && start[3] === 0x47) return 'image/png';
  if (String.fromCharCode(...start.slice(0, 4)) === 'RIFF' && String.fromCharCode(...start.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export async function putCover(env, request) {
  if (!env.VOYAGE_AUDIO) throw new HttpError(503, '圖片儲存尚未啟用。');
  if (Number(request.headers.get('content-length')) > MAX + 4096) throw new HttpError(413, '圖片太大，請換一張 3 MB 以內的。');
  const file = (await request.formData().catch(() => null))?.get('image');
  if (!file?.size || file.size > MAX) throw new HttpError(400, '請選一張 3 MB 以內的圖片。');
  const buffer = await file.arrayBuffer();
  const type = imageType(new Uint8Array(buffer));
  if (!type) throw new HttpError(400, '只支援 JPG、PNG、WebP 圖片。');
  const id = crypto.randomUUID();
  await env.VOYAGE_AUDIO.put(key(id), buffer, { expirationTtl: PENDING_SECONDS, metadata: { type } });
  return { id, url: new URL(request.url).origin + '/api/voyage/cover?id=' + id };
}

export async function readCover(env, id) {
  if (!uuid.test(id || '') || !env.VOYAGE_AUDIO) throw new HttpError(404, '找不到圖片。');
  const { value, metadata } = await env.VOYAGE_AUDIO.getWithMetadata(key(id), { type: 'arrayBuffer' });
  if (!value || !metadata?.type) throw new HttpError(404, '找不到圖片。');
  return new Response(value, { headers: {
    'content-type': metadata.type, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff',
  } });
}

// 發佈活動時：確認網址真的是這個網站剛上傳的封面，並把它改成永久保存。回傳可寫進 Notion 的網址
export async function claimCover(env, request, value) {
  if (!value) return null;
  const origin = new URL(request.url).origin;
  const match = typeof value === 'string' && value.startsWith(origin + '/api/voyage/cover?id=')
    ? value.slice((origin + '/api/voyage/cover?id=').length) : '';
  if (!uuid.test(match)) throw new HttpError(400, '封面圖片無效，請重新上傳。');
  const { value: data, metadata } = await env.VOYAGE_AUDIO.getWithMetadata(key(match), { type: 'arrayBuffer' });
  if (!data) throw new HttpError(400, '封面圖片已過期，請重新上傳。');
  await env.VOYAGE_AUDIO.put(key(match), data, { metadata });
  return origin + '/api/voyage/cover?id=' + match;
}

const pageId = /^[a-f\d]{32}$/;
// 團契系列的週次列（在「團契內容」，系列欄有值）。就算標籤還是「團契規劃」也能換封面
const isWeekRow = page => page.parent?.database_id?.replace(/-/g, '') === DB.events && !page.archived && !page.in_trash
  && (page.properties['系列']?.relation || []).length > 0;

// 既有活動 / 團契系列換封面（或移除）。圖片先用 putCover 上傳，這裡把網站的圖片連結寫進 Notion：
// 活動 → 頁面封面；團契系列 →「主視覺」欄位。誰能換：督導；活動的發起人也能換自己的活動
export async function setCover(env, request, member, input) {
  const kind = input?.kind;
  const target = String(input?.id || '').replace(/-/g, '');
  if (!['event', 'series'].includes(kind) || !pageId.test(target)) throw new HttpError(400, '找不到要換封面的項目。');
  const page = await notion(env, 'pages/' + target, null, 'GET').catch(() => null);
  const found = kind === 'event' ? page && (isEvent(page) || isWeekRow(page))
    : page && !page.archived && page.parent?.database_id?.replace(/-/g, '') === DB.series;
  if (!found) throw new HttpError(404, '找不到要換封面的項目。');
  if (!canEditCover(env, member, kind, page)) throw new HttpError(403, kind === 'event' ? '只有督導或活動發起人可以換封面。' : '只有督導可以換系列封面。');
  const previous = kind === 'event' ? page.cover?.external?.url : page.properties['主視覺']?.files?.[0]?.external?.url;
  const cover = await claimCover(env, request, input.cover || '');
  if (kind === 'event') await notion(env, 'pages/' + target, { cover: cover ? { type: 'external', external: { url: cover } } : null }, 'PATCH');
  else await updatePage(env, target, { '主視覺': { files: cover ? [{ type: 'external', name: '主視覺', external: { url: cover } }] : [] } });
  // 被換掉的舊圖如果是網站自己存的，就清掉
  const prefix = new URL(request.url).origin + '/api/voyage/cover?id=';
  if (previous?.startsWith(prefix) && previous !== cover && uuid.test(previous.slice(prefix.length))) {
    await env.VOYAGE_AUDIO.delete(key(previous.slice(prefix.length))).catch(() => {});
  }
  return { cover };
}

export function canEditCover(env, member, kind, page) {
  if (!member) return false;
  if (isSupervisor(member)) return true;
  if (kind !== 'event') return false;
  return (page.properties[ownerProperty(env)]?.relation || []).some(entry => entry.id.replace(/-/g, '') === pageIdOf(member));
}

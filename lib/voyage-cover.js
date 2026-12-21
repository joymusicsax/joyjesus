// 活動封面圖：先上傳到 KV（3 天內沒被活動使用就自動消失），發佈活動時「認領」成永久，網址寫成 Notion 頁面封面
import { HttpError } from './notion.js';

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

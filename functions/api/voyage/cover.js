// POST /api/voyage/cover — 成員上傳活動封面圖（multipart: image）；GET ?id= 讀取圖片
import { handle, json } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { putCover, readCover } from '../../../lib/voyage-cover.js';

export const onRequestGet = handle(async ({ env, request }) => readCover(env, new URL(request.url).searchParams.get('id')));

export const onRequestPost = handle(async ({ env, request }) => {
  await memberIdentity(env, request);
  const { url } = await putCover(env, request);
  return json({ url }, 201);
});

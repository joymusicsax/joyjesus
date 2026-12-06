import { handle, json, readJson } from '../../../lib/notion.js';
import { feed, memberIdentity, publish } from '../../../lib/voyage-community.js';
import { mirrorPost } from '../../../lib/voyage-sheets.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const params = new URL(request.url).searchParams;
  return json(await feed(env, me, params.get('cursor'), params.get('mine') === '1'));
});

export const onRequestPost = handle(async ({ env, request, waitUntil }) => {
  const me = await memberIdentity(env, request);
  const input = await readJson(request);
  let result;
  try {
    result = await publish(env, me, input);
  } catch (error) {
    if (error.status && error.status < 500) throw error;
    console.error('Voyage post storage:', error);
    return json({ error: '貼文資料庫暫時無法寫入。', code: 'VOYAGE_POST_STORAGE' }, 502);
  }
  const { post, created } = result;
  if (created && post.audience === 'public' && env.VOYAGE_SHEETS_SERVICE_ACCOUNT && env.VOYAGE_SHEETS_ID && waitUntil) {
    waitUntil(mirrorPost(env, post).catch(error => console.error('Voyage Sheets sync:', error.message)));
  }
  return json({ post }, created ? 201 : 200);
});

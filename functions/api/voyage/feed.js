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
  const { post, created } = await publish(env, me, await readJson(request));
  if (created && post.audience === 'public' && env.VOYAGE_SHEETS_SERVICE_ACCOUNT && env.VOYAGE_SHEETS_ID && waitUntil) {
    waitUntil(mirrorPost(env, post).catch(error => console.error('Voyage Sheets sync:', error.message)));
  }
  return json({ post }, created ? 201 : 200);
});

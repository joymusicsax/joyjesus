import { handle, json, readJson } from '../../../lib/notion.js';
import { changeOwnPost, memberIdentity } from '../../../lib/voyage-community.js';
import { updateMirroredPost } from '../../../lib/voyage-sheets.js';

export const onRequestPost = handle(async ({ env, request, waitUntil }) => {
  const me = await memberIdentity(env, request);
  const result = await changeOwnPost(env, me, await readJson(request));
  const { post, removed } = result;
  if (post.kind && post.audience === 'public' && post.kind !== 'audio' && env.VOYAGE_SHEETS_SERVICE_ACCOUNT && env.VOYAGE_SHEETS_ID && waitUntil) {
    waitUntil(updateMirroredPost(env, post, removed).catch(error => console.error('Voyage Sheets edit:', error.message)));
  }
  return json(removed ? { removed } : { post });
});

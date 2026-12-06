import { handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity, postInteractions, setPostHeart, singlePost } from '../../../lib/voyage-community.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const params = new URL(request.url).searchParams;
  const kind = params.get('kind');
  const threadId = params.get('threadId');
  return json(params.has('post')
    ? { post: await singlePost(env, me, kind, threadId) }
    : await postInteractions(env, me, kind, threadId));
});

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  return json(await setPostHeart(env, me, await readJson(request)));
});

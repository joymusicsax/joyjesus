import { handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity, replies, reply } from '../../../lib/voyage-community.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const params = new URL(request.url).searchParams;
  return json(await replies(env, me, params.get('kind'), params.get('threadId'), params.get('cursor')));
});

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  return json({ reply: await reply(env, me, await readJson(request)) });
});

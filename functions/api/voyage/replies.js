import { HttpError, handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity, replies, reply, replyAudio } from '../../../lib/voyage-community.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const params = new URL(request.url).searchParams;
  return json(await replies(env, me, params.get('kind'), params.get('threadId'), params.get('cursor')));
});

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  if ((request.headers.get('content-type') || '').startsWith('multipart/form-data')) {
    if (Number(request.headers.get('content-length')) > 9 * 1024 * 1024) throw new HttpError(413, '錄音檔案太大。');
    return json({ reply: await replyAudio(env, me, await request.formData()) }, 201);
  }
  return json({ reply: await reply(env, me, await readJson(request)) });
});

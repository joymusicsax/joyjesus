import { handle, HttpError, json } from '../../../lib/notion.js';
import { memberIdentity, publishAudio, readAudio } from '../../../lib/voyage-community.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  return readAudio(env, me, new URL(request.url).searchParams.get('id'));
});

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  if (Number(request.headers.get('content-length')) > 9 * 1024 * 1024) throw new HttpError(413, '錄音檔案太大。');
  const data = await request.formData();
  return json({ post: await publishAudio(env, me, data.get('operationId'), data.get('audio'), data.get('audience') || 'public') }, 201);
});

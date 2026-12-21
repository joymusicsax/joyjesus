// GET /api/voyage/news — 船員消息；POST 發公告或刪除
import { handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { listNews, postNews, removeNews } from '../../../lib/voyage-news.js';

export const onRequestGet = handle(async ({ env, request }) => json(await listNews(env, await memberIdentity(env, request))));

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const input = await readJson(request);
  return json(input.remove === true ? await removeNews(env, me, input.id) : await postNews(env, me, input));
});

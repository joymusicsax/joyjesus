// POST /api/voyage/cover-set — 既有活動／團契系列換封面。body: { kind: 'event' | 'series', id, cover: 網站上傳後的圖片網址，空字串＝移除 }
import { handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { setCover } from '../../../lib/voyage-cover.js';

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  return json(await setCover(env, request, me.member, await readJson(request)));
});

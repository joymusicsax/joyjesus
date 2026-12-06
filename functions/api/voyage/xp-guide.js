// GET /api/voyage/xp-guide — 首頁「xp養成說明書」。內容來自 Notion 頁面，歡歡可以直接在 Notion 編輯。
import { HttpError, findMember, handle, json, verifyLine } from '../../../lib/notion.js';
import { readGuide } from '../../../lib/voyage-guide.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  if (!(await findMember(env, user.userId))) throw new HttpError(403, '登上小船之後就能看說明書');
  return json({ blocks: await readGuide(env) });
});

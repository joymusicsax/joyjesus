// GET /api/voyage/devotion — 靈修雲：給任何 AI 聊天工具用的指令，內容在 Notion 頁面
import { HttpError, findMember, handle, json, verifyLine } from '../../../lib/notion.js';
import { readDevotion } from '../../../lib/voyage-guide.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  if (!(await findMember(env, user.userId))) throw new HttpError(403, '登上小船之後就能使用靈修雲');
  try {
    return json({ blocks: await readDevotion(env) });
  } catch (error) {
    console.error('Voyage devotion:', error.message);
    throw new HttpError(503, '靈修雲的內容還沒開放給網站讀取。');
  }
});

// POST /api/voyage/feedback — 成員送出意見留言，寫進 Notion
import { handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { sendFeedback } from '../../../lib/voyage-feedback.js';

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  return json(await sendFeedback(env, me, await readJson(request)));
});

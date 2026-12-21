// GET /api/voyage/attend-counts — 各場聚會「要參加」的人數（成員才看得到）
import { handle, json } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { attendCounts } from '../../../lib/voyage-attend-counts.js';

export const onRequestGet = handle(async ({ env, request }) => {
  await memberIdentity(env, request);
  return json(await attendCounts(env));
});

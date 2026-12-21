// POST /api/voyage/series-role — 主題討論頁認領會前禱告／聚會司會／主題主講
// body: { thread: '<系列id>.<週次>', role: 'prayer'|'host'|'speaker', action: 'claim'|'release'|'approve'|'reject'|'clear', memberId? }
import { handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { changeRole, seriesRoles } from '../../../lib/voyage-series-roles.js';

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const input = await readJson(request);
  await changeRole(env, me, input);
  return json(await seriesRoles(env, me, input.thread));
});

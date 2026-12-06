import { HttpError, handle, isSupervisor, json } from '../../../../lib/notion.js';
import { memberIdentity } from '../../../../lib/voyage-community.js';
import { listReports } from '../../../../lib/voyage-mail.js';

// 只有督導可以看檢舉。只回傳被檢舉的那一封信與原因，看不到其他信件。
export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  if (!isSupervisor(me.member)) throw new HttpError(403, '只有督導可以查看檢舉。');
  return json(await listReports(env, me));
});

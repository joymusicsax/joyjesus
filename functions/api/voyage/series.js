import { handle, json, seriesAttendance } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { listSeries, seriesWeek } from '../../../lib/voyage-series.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const member = await memberIdentity(env, request);
  const thread = new URL(request.url).searchParams.get('week');
  if (thread) return json({ week: await seriesWeek(env, thread) });
  const series = await listSeries(env);
  await Promise.all(series.map(async entry => {
    try {
      entry.attendance = await seriesAttendance(env, member.id, entry.id);
    } catch {
      entry.attendance = null;
    }
  }));
  return json({ series });
});

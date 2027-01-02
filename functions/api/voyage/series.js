import { handle, isSupervisor, json, seriesAttendance, todayTW } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { listSeries, seriesWeek, weekLesson } from '../../../lib/voyage-series.js';
import { seriesRoles } from '../../../lib/voyage-series-roles.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const member = await memberIdentity(env, request);
  const thread = new URL(request.url).searchParams.get('week');
  if (thread) {
    const week = await seriesWeek(env, thread);
    const [lessonBlocks, roles, attendance] = await Promise.all([weekLesson(env, week), seriesRoles(env, member, thread),
      seriesAttendance(env, member.id, thread.split('.')[0]).catch(() => ({}))]);
    return json({ week: { ...week, lessonBlocks, ...roles, canEditCover: isSupervisor(member.member),
      attendance: attendance[week.date] || null, ended: week.date < todayTW() } });
  }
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

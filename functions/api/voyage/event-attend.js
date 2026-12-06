// POST /api/voyage/event-attend — 活動「舉手參加」。
// body: { id: 活動頁面 id, on: true | false }
//   on=true  新增一筆「舉手參加」完成紀錄（確認狀態＝待確認），所屬小船船長收到站內通知。
//   on=false 取消還沒被確認的那筆。
// 活動結束後由船長或督導確認出席，確認後才算 xp（動員者）。
import { DB, HttpError, P, W, createPage, findMember, handle, id, json, nowTW, notion, queryAll, readJson, todayTW, verifyLine } from '../../../lib/notion.js';
import { isEvent } from '../../../lib/voyage-community.js';
import { noteAttendance } from '../../../lib/voyage-mail.js';

export const onRequestPost = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  const member = await findMember(env, user.userId);
  if (!member) throw new HttpError(403, '請先登上一艘小船');
  const body = await readJson(request);
  const eventId = String(body?.id || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(eventId)) throw new HttpError(400, '找不到這場活動。');
  const event = await notion(env, 'pages/' + eventId, null, 'GET').catch(() => null);
  if (!event || !isEvent(event)) throw new HttpError(404, '找不到這場活動。');
  const day = (P.date(event, 'Created') || '').slice(0, 10);
  const title = P.title(event, 'Name');

  const mine = (await queryAll(env, DB.logs, { filter: { and: [
    { property: '成員', relation: { contains: id(member) } },
    { property: '聚會', relation: { contains: eventId } },
  ] } })).filter(log => !log.archived && P.select(log, '確認狀態') !== '退回');

  if (body.on === false) {
    if (mine.some(log => P.select(log, '確認狀態') !== '待確認')) throw new HttpError(400, '船長已經確認你出席了，不能取消。');
    await Promise.all(mine.map(log => notion(env, 'pages/' + id(log), { archived: true }, 'PATCH')));
    await noteAttendance(env, { member, date: day, topic: title, on: false });
    return json({ ok: true, on: false });
  }
  if (day && day < todayTW()) throw new HttpError(400, '這場活動已經結束了。');
  if (mine.length) return json({ ok: true, already: true });
  await createPage(env, DB.logs, {
    '紀錄': W.title(`${P.title(member, '暱稱')}｜${title}${day ? ' ' + day.slice(5).replace('-', '/') : ''}`),
    '成員': W.rel([id(member)]),
    '聚會': W.rel([eventId]),
    ...(day ? { '系列聚會日': W.date(day) } : {}),
    '完成日期': W.datetime(nowTW()),
    '紀錄方式': W.select('舉手參加'),
    '確認狀態': W.select('待確認'),
  });
  await noteAttendance(env, { member, date: day || todayTW(), topic: title, on: true });
  return json({ ok: true, on: true });
});

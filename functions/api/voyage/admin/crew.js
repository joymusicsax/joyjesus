import {
  DB, P, HttpError, boatMap, boatOf, captainBoats, findMember, handle, id, isSupervisor, json, notion, verifyLine,
} from '../../../../lib/notion.js';
import { SURVEYS } from '../../../../lib/survey.js';

const surveyTypes = Object.values(SURVEYS);
const parentId = page => page.parent?.database_id?.replace(/-/g, '');
const active = page => !page.archived && !page.in_trash;

async function allRows(env, database, query = {}) {
  const rows = [];
  let cursor;
  do {
    const batch = await notion(env, 'databases/' + database + '/query', {
      ...query, page_size: 100, start_cursor: cursor,
    });
    rows.push(...batch.results.filter(active));
    cursor = batch.has_more ? batch.next_cursor : undefined;
  } while (cursor);
  return rows;
}

function surveyRecord(page) {
  const type = P.select(page, '問卷');
  const definition = surveyTypes.find(survey => survey.name === type);
  const full = P.text(page, '完整回答');
  const answers = [];
  if (!full && definition) {
    for (const { col, q } of definition.sections.flatMap(section => section.items)) {
      if (!col) continue;
      const value = P.multi(page, col).join('、') || P.text(page, col) ||
        P.select(page, col) || P.num(page, col);
      if (value != null && value !== '') answers.push({ label: q, value: String(value) });
    }
    const mission = P.text(page, '使命宣言');
    if (mission) answers.push({ label: '使命宣言', value: mission });
  }
  return { id: id(page), type, submittedAt: P.date(page, '送出時間') || page.created_time || null, full, answers };
}

export const onRequestGet = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  const manager = await findMember(env, user.userId);
  if (!manager) throw new HttpError(403, '沒有查看船員名冊的權限。');
  const boats = await boatMap(env);
  const supervisor = isSupervisor(manager);
  const captain = new Set(captainBoats(manager, boats));
  if (!supervisor && !captain.size) throw new HttpError(403, '只有督導與小組長可以查看船員填表資料。');

  const memberId = new URL(request.url).searchParams.get('member');
  if (memberId !== null) {
    if (!/^[0-9a-f]{32}$/i.test(memberId)) throw new HttpError(400, '找不到這位船員。');
    const member = await notion(env, 'pages/' + memberId, null, 'GET');
    if (parentId(member) !== DB.members || !active(member)) throw new HttpError(404, '找不到這位船員。');
    if (!supervisor && !captain.has(boatOf(member, boats))) throw new HttpError(403, '只能查看自己負責的小船。');
    const rows = await allRows(env, DB.survey, {
      filter: { property: '成員', relation: { contains: id(member) } },
      sorts: [{ property: '送出時間', direction: 'descending' }],
    });
    const submissions = rows.filter(page => P.rel(page, '成員').includes(id(member))).map(surveyRecord);
    return json({ submissions });
  }

  const members = await allRows(env, DB.members, { sorts: [{ property: '暱稱', direction: 'ascending' }] });
  return json({
    members: members.flatMap(member => {
      const boat = boatOf(member, boats);
      if (!supervisor && !captain.has(boat)) return [];
      return [{
        id: id(member), boatId: boats.byId[boat] ? boat : null, name: P.title(member, '暱稱') || '未填暱稱',
        status: P.select(member, '狀態'), circle: P.select(member, '圈層'),
      }];
    }),
  });
});

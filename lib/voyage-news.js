// 船員消息：全團契公告所有成員看得到，小船公告只有該船看得到。存在「團契內容」的 voyage:announce: 紀錄
import { DB, HttpError, P, boatMap, boatOf, captainBoats, id, isSupervisor, notion, queryAll } from './notion.js';
import { decode, persist, records, titled } from './voyage-community.js';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const pageId = /^[a-f\d]{32}$/i;
const MAX = 1000;

async function reader(env, me) {
  const boats = await boatMap(env);
  const captain = captainBoats(me.member, boats);
  const own = boatOf(me.member, boats);
  const name = boat => boats.byId[boat] ? P.title(boats.byId[boat], '船名') : '';
  // 能發到哪裡：船長與督導可發全團契；船長另外可發自己的船
  const targets = captain.length || isSupervisor(me.member)
    ? [{ value: 'all', label: '全團契' }, ...captain.filter(name).map(boat => ({ value: boat, label: name(boat) + '（只有本船看得到）' }))]
    : [];
  return { visible: new Set(['all', ...captain, ...(own ? [own] : [])]), targets, name };
}

const view = (page, row, me) => ({ id: id(page), author: row.author, body: row.body, scope: row.scope === 'all' ? 'all' : 'boat',
  boat: row.boat, timestamp: Date.parse(page.created_time), mine: row.owner === me.id });

export async function listNews(env, me) {
  const [{ visible, targets }, result] = await Promise.all([reader(env, me), records(env, titled('starts_with', 'voyage:announce:'), null, 30)]);
  return {
    entries: result.results.flatMap(page => {
      const row = decode(page);
      return row && visible.has(row.scope) ? [view(page, row, me)] : [];
    }),
    targets,
  };
}

export async function postNews(env, me, input) {
  const body = typeof input.text === 'string' ? input.text.trim() : '';
  if (!body || body.length > MAX || !uuid.test(input.operationId)) throw new HttpError(400, '公告請填 1 到 ' + MAX + ' 字。');
  const { targets, name } = await reader(env, me);
  if (!targets.some(target => target.value === input.scope)) throw new HttpError(403, '只有船長可以發公告。');
  const row = { author: me.name, owner: me.id, body, scope: input.scope, boat: input.scope === 'all' ? '' : name(input.scope) };
  const { page } = await persist(env, 'voyage:announce:' + input.scope + ':' + me.id + ':' + input.operationId.toLowerCase(), row);
  return { entry: view(page, decode(page) || row, me) };
}

export async function removeNews(env, me, newsId) {
  if (!pageId.test(newsId || '')) throw new HttpError(404, '找不到公告。');
  const page = await notion(env, 'pages/' + newsId, null, 'GET');
  const row = page.parent?.database_id?.replace(/-/g, '') === DB.events && !page.archived
    && P.title(page, 'Name').startsWith('voyage:announce:') && decode(page);
  if (!row) throw new HttpError(404, '找不到公告。');
  if (row.owner !== me.id && !isSupervisor(me.member)) throw new HttpError(403, '只能刪除自己發的公告。');
  await notion(env, 'pages/' + newsId, { archived: true }, 'PATCH');
  return { removed: true };
}

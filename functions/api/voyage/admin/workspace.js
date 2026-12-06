import { isEvent } from '../../../../lib/voyage-community.js';
import {
  DB, P, W, HttpError, boatMap, captainBoats, findMember, handle, id, isSupervisor,
  json, notion, queryAll, readJson, updatePage, verifyLine,
} from '../../../../lib/notion.js';
import { eventRegion } from '../../../../lib/voyage-events.js';

const pageId = /^[0-9a-f]{32}$/i;

async function identity(env, request) {
  const user = await verifyLine(env, request);
  const member = await findMember(env, user.userId);
  if (!member) throw new HttpError(403, '請先完成登船。');
  return { member, supervisor: isSupervisor(member) };
}

function ownsEvent(env, event, member) {
  return Boolean(env.VOYAGE_EVENT_OWNER_PROPERTY &&
    P.rel(event, env.VOYAGE_EVENT_OWNER_PROPERTY).includes(id(member)));
}

export const onRequestGet = handle(async ({ env, request }) => {
  const { member, supervisor } = await identity(env, request);
  const owner = env.VOYAGE_EVENT_OWNER_PROPERTY;
  if (new URL(request.url).searchParams.get('access') === '1') {
    if (supervisor || captainBoats(member, await boatMap(env)).length) return json({ allowed: true });
    if (!owner) return json({ allowed: false });
    const result = await notion(env, 'databases/' + DB.events + '/query', {
      filter: { and: [
        { property: owner, relation: { contains: id(member) } },
        { or: ['團契活動', '團契內容'].map(value => ({ property: 'Tags', select: { equals: value } })) },
      ] },
      page_size: 1,
    });
    return json({ allowed: result.results.some(event => isEvent(event) && ownsEvent(env, event, member)) });
  }
  const [boats, events] = await Promise.all([
    boatMap(env),
    supervisor || owner ? queryAll(env, DB.events, {
      filter: supervisor ? { or: ['團契活動', '團契內容'].map(value => ({ property: 'Tags', select: { equals: value } })) }
        : { property: owner, relation: { contains: id(member) } },
      sorts: [{ property: 'Created', direction: 'descending' }],
    }) : [],
  ]);
  const captain = captainBoats(member, boats);
  return json({
    name: P.title(member, '暱稱'),
    supervisor,
    captain: captain.length > 0,
    ownerEnabled: Boolean(owner),
    boats: boats.boats.filter(boat => supervisor || captain.includes(id(boat)))
      .map(boat => ({ id: id(boat), name: P.title(boat, '船名') })),
    events: events.filter(event => !event.archived && !event.in_trash &&
      (supervisor || ownsEvent(env, event, member)))
      .map(event => ({
        id: id(event), title: P.title(event, 'Name'), date: P.date(event, 'Created'), region: eventRegion(event),
      })),
  });
});

export const onRequestPost = handle(async ({ env, request }) => {
  const { member, supervisor } = await identity(env, request);
  const body = await readJson(request);
  const eventId = typeof body?.id === 'string' ? body.id : '';
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const announcement = typeof body?.announcement === 'string' ? body.announcement.trim() : '';
  if (!pageId.test(eventId) || (!title && !announcement) || title.length > 80 || announcement.length > 1500) {
    throw new HttpError(400, '請提供有效的活動名稱或公告。');
  }
  const event = await notion(env, 'pages/' + eventId, null, 'GET');
  if (!isEvent(event)) throw new HttpError(404, '找不到活動。');
  if (!supervisor && !ownsEvent(env, event, member)) throw new HttpError(403, '只能管理自己發起的活動。');

  if (title && title !== P.title(event, 'Name')) await updatePage(env, eventId, { Name: W.title(title) });
  if (announcement) {
    await notion(env, 'blocks/' + eventId + '/children', {
      children: [{
        type: 'callout',
        callout: { icon: { type: 'emoji', emoji: '📣' }, rich_text: W.text(announcement).rich_text },
      }],
    }, 'PATCH');
  }
  return json({ ok: true });
});

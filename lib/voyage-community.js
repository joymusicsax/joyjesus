import { DB, P, W, HttpError, boatMap, boatOf, createPage, findMember, id, longText, notion, verifyLine } from './notion.js';

export const POST_TAG = '航海動態紀錄';
export const REPLY_TAG = '航海留言紀錄';
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const pageId = /^[a-f\d]{32}$/i;
const stream = (owner, audience) => 'voyage:post:' + audience + ':' + owner + ':';
const tagged = tag => ({ property: 'Tags', select: { equals: tag } });
const titled = (op, value) => ({ property: 'Name', title: { [op]: value } });
export const isEvent = page => inEvents(page) && ['團契內容', '團契活動'].includes(P.select(page, 'Tags'));

function inEvents(page) {
  return page.parent?.database_id?.replace(/-/g, '') === DB.events && !page.archived && !page.in_trash;
}

export async function memberIdentity(env, request) {
  const user = await verifyLine(env, request);
  const member = await findMember(env, user.userId);
  if (!member) throw new HttpError(403, '請先完成登船。');
  return { member, id: id(member), name: P.title(member, '暱稱') || user.name };
}

function decode(page) {
  try { return JSON.parse(P.text(page, '備註')); } catch { return null; }
}

function content(page, row, me) {
  return { id: id(page), author: row.author, body: row.body, timestamp: Date.parse(P.date(page, 'Created') || page.created_time),
    ...(row.kind ? { kind: row.kind, boat: row.boat, audience: row.audience, mine: row.owner === me } : {}) };
}

function bodyText(body, max) {
  const value = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!uuid.test(body?.operationId) || !value || value.length > max) throw new HttpError(400, '請填寫有效的內容。');
  return value;
}

async function records(env, tag, filter, cursor, size = 20, sort = 'descending') {
  return notion(env, 'databases/' + DB.events + '/query', {
    filter: { and: [tagged(tag), filter] }, page_size: size, start_cursor: cursor || undefined,
    sorts: [{ property: 'Created', direction: sort }],
  });
}

async function persist(env, tag, name, payload) {
  const existing = await records(env, tag, titled('equals', name), null, 1);
  if (existing.results.length) return { page: existing.results[0], created: false };
  const page = await createPage(env, DB.events, {
    Name: W.title(name), Tags: W.select(tag), Created: W.date(new Date().toISOString()), '備註': longText(JSON.stringify(payload)),
  });
  return { page, created: true };
}

function pageOf(result, me) {
  return {
    entries: result.results.flatMap(page => {
      const row = decode(page);
      return row?.author && typeof row.body === 'string' ? [content(page, row, me)] : [];
    }),
    next: result.has_more ? result.next_cursor : null,
  };
}

export async function feed(env, me, cursor, mine) {
  const filter = mine ? { or: ['public', 'private'].map(audience => titled('starts_with', stream(me.id, audience))) }
    : titled('starts_with', 'voyage:post:public:');
  return pageOf(await records(env, POST_TAG, filter, cursor), me.id);
}

export async function publish(env, me, input) {
  const body = bodyText(input, 1500);
  if (!['light', 'prayer'].includes(input.kind) || !['public', 'private'].includes(input.audience)) {
    throw new HttpError(400, '目前只支援公開或僅自己可見的文字貼文。');
  }
  const boats = await boatMap(env);
  const boat = boats.byId[boatOf(me.member, boats)];
  const row = { author: me.name, owner: me.id, body, kind: input.kind, audience: input.audience,
    boat: boat ? P.title(boat, '船名') : '' };
  const { page, created } = await persist(env, POST_TAG, stream(me.id, input.audience) + input.operationId.toLowerCase(), row);
  return { post: content(page, decode(page) || row, me.id), created };
}

async function threadPrefix(env, me, kind, threadId) {
  if (!['event', 'feed'].includes(kind) || !pageId.test(threadId)) throw new HttpError(400, '找不到這個討論。');
  const thread = await notion(env, 'pages/' + threadId, null, 'GET');
  if (kind === 'event') {
    if (!isEvent(thread)) throw new HttpError(404, '找不到聚會。');
  } else {
    const row = inEvents(thread) && P.select(thread, 'Tags') === POST_TAG && decode(thread);
    if (!row || (row.audience !== 'public' && row.owner !== me.id)) throw new HttpError(404, '找不到貼文。');
  }
  return 'voyage:reply:' + kind + ':' + threadId.toLowerCase() + ':';
}

export async function replies(env, me, kind, threadId, cursor) {
  const prefix = await threadPrefix(env, me, kind, threadId);
  return pageOf(await records(env, REPLY_TAG, titled('starts_with', prefix), cursor, 30, 'ascending'), me.id);
}

export async function reply(env, me, input) {
  const body = bodyText(input, 500);
  const prefix = await threadPrefix(env, me, input.kind, input.threadId);
  const row = { author: me.name, owner: me.id, body };
  const { page } = await persist(env, REPLY_TAG, prefix + me.id + ':' + input.operationId.toLowerCase(), row);
  return content(page, decode(page) || row, me.id);
}

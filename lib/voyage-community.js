import { DB, P, W, HttpError, boatMap, boatOf, createPage, findMember, id, longText, notion, verifyLine } from './notion.js';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const pageId = /^[a-f\d]{32}$/i;
const stream = (owner, audience) => 'voyage:post:' + audience + ':' + owner + ':';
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

async function records(env, filter, cursor, size = 20, sort = 'descending') {
  return notion(env, 'databases/' + DB.events + '/query', {
    filter, page_size: size, start_cursor: cursor || undefined,
    sorts: [{ timestamp: 'created_time', direction: sort }],
  });
}

async function persist(env, name, payload) {
  const existing = await records(env, titled('equals', name), null, 1);
  if (existing.results.length) return { page: existing.results[0], created: false };
  const page = await createPage(env, DB.events, {
    Name: W.title(name), '備註': longText(JSON.stringify(payload)),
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
  return pageOf(await records(env, filter, cursor), me.id);
}

export async function publish(env, me, input) {
  const body = bodyText(input, 1500);
  if (!['light', 'prayer'].includes(input.kind) || !['public', 'private'].includes(input.audience)) {
    throw new HttpError(400, '目前只支援公開或僅自己可見的文字貼文。');
  }
  const anonymous = input.kind === 'prayer' && input.anonymous === true;
  let boatName = '';
  if (!anonymous) try {
    const boats = await boatMap(env);
    const boat = boats.byId[boatOf(me.member, boats)];
    boatName = boat ? P.title(boat, '船名') : (P.select(me.member, '測驗結果') || '');
  } catch (error) {
    console.error('Voyage post boat lookup:', error.message);
    boatName = P.select(me.member, '測驗結果') || '';
  }
  const row = { author: anonymous ? '匿名旅人' : me.name, owner: me.id, body, kind: input.kind,
    audience: input.audience, boat: boatName };
  const { page, created } = await persist(env, stream(me.id, input.audience) + input.operationId.toLowerCase(), row);
  return { post: content(page, decode(page) || row, me.id), created };
}

async function readThread(env, me, kind, threadId) {
  if (!['event', 'feed'].includes(kind) || !pageId.test(threadId)) throw new HttpError(400, '找不到這個討論。');
  const thread = await notion(env, 'pages/' + threadId, null, 'GET');
  let gift;
  if (kind === 'event') {
    if (!isEvent(thread)) throw new HttpError(404, '找不到聚會。');
    const author = env.VOYAGE_EVENT_OWNER_PROPERTY && P.rel(thread, env.VOYAGE_EVENT_OWNER_PROPERTY).includes(me.id);
    if (!author) gift = 'care';
  } else {
    const row = inEvents(thread) && P.title(thread, 'Name').startsWith('voyage:post:') && decode(thread);
    if (!row || (row.audience !== 'public' && row.owner !== me.id)) throw new HttpError(404, '找不到貼文。');
    if (row.audience === 'public' && row.owner !== me.id) gift = row.kind === 'prayer' ? 'prayer' : 'care';
  }
  return { prefix: 'voyage:reply:' + kind + ':' + threadId.toLowerCase() + ':', gift };
}

export async function replies(env, me, kind, threadId, cursor) {
  const { prefix } = await readThread(env, me, kind, threadId);
  return pageOf(await records(env, titled('starts_with', prefix), cursor, 30, 'ascending'), me.id);
}

export async function reply(env, me, input) {
  const body = bodyText(input, 500);
  const { prefix, gift } = await readThread(env, me, input.kind, input.threadId);
  const category = gift && input.kind === 'event' && input.intent === 'reading-question' ? 'teaching' : gift;
  const row = { author: me.name, owner: me.id, body, gift: category };
  const { page } = await persist(env, prefix + me.id + ':' + input.operationId.toLowerCase(), row);
  return content(page, decode(page) || row, me.id);
}

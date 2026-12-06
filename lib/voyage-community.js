import { seriesWeek } from './voyage-series.js';
import { DB, P, W, HttpError, autoComplete, boatMap, boatOf, createPage, findMember, id, longText, notion, queryAll, verifyLine } from './notion.js';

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

const discussionReply = /^voyage:reply:(event|series|reflection):([a-f0-9]{32}(?:\.[1-5])?):/;

async function timelineDiscussion(env, me, kind, threadId) {
  if (kind === 'series') {
    const week = await seriesWeek(env, threadId);
    return { kind: 'series', id: threadId, title: week.series + '｜' + (week.topic || '第 ' + week.n + ' 週') };
  }
  if (kind === 'reflection') {
    const { thread } = await readThread(env, me, kind, threadId);
    const parent = discussionReply.exec(P.title(thread, 'Name'));
    return { kind, id: threadId, title: P.title(await notion(env, 'pages/' + parent[2], null, 'GET'), 'Name') };
  }
  const { thread } = await readThread(env, me, 'event', threadId);
  return { kind, id: threadId, title: P.title(thread, 'Name') };
}

export async function feed(env, me, cursor, mine) {
  const filter = mine ? { or: ['public', 'private'].map(audience => titled('starts_with', stream(me.id, audience))) }
    : { or: ['voyage:post:public:', 'voyage:reply:event:', 'voyage:reply:series:', 'voyage:reply:reflection:']
      .map(prefix => titled('starts_with', prefix)) };
  const result = await records(env, filter, cursor);
  if (mine) return pageOf(result, me.id);

  const threads = new Map();
  const entries = [];
  for (const page of result.results) {
    const row = decode(page);
    if (!row?.author || typeof row.body !== 'string') continue;
    const match = discussionReply.exec(P.title(page, 'Name'));
    if (!match) {
      entries.push(content(page, row, me.id));
      continue;
    }
    const [key, kind, threadId] = match;
    if (!threads.has(key)) {
      try {
        threads.set(key, await timelineDiscussion(env, me, kind, threadId));
      } catch (error) {
        if (error.status !== 400 && error.status !== 404 && error.status !== 502) throw error;
        threads.set(key, null);
      }
    }
    const discussion = threads.get(key);
    if (discussion) entries.push({ ...content(page, row, me.id), kind: 'reflection', discussion });
  }
  return { entries, next: result.has_more ? result.next_cursor : null };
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

export async function readThread(env, me, kind, threadId) {
  if (kind === 'series') {
    await seriesWeek(env, threadId);
    return { prefix: 'voyage:reply:series:' + threadId + ':', gift: 'care' };
  }
  if (!['event', 'feed', 'legacy', 'reflection'].includes(kind) || !pageId.test(threadId)) throw new HttpError(400, '找不到這個討論。');
  const thread = await notion(env, 'pages/' + threadId, null, 'GET');
  let gift;
  if (kind === 'event') {
    if (!isEvent(thread)) throw new HttpError(404, '找不到聚會。');
    const author = env.VOYAGE_EVENT_OWNER_PROPERTY && P.rel(thread, env.VOYAGE_EVENT_OWNER_PROPERTY).includes(me.id);
    if (!author) gift = 'care';
  } else if (kind === 'legacy') {
    if (thread.parent?.database_id?.replace(/-/g, '') !== DB.board || thread.archived || thread.in_trash ||
        P.select(thread, '選擇上面的項目') !== '我要禱告') throw new HttpError(404, '找不到代禱事項。');
  } else if (kind === 'reflection') {
    const parent = /^voyage:reply:event:([a-f0-9]{32}):/.exec(P.title(thread, 'Name'));
    const row = inEvents(thread) && decode(thread);
    if (!parent || !row || typeof row.body !== 'string') throw new HttpError(404, '找不到分享。');
    await readThread(env, me, 'event', parent[1]);
    if (row.owner !== me.id) gift = 'care';
  } else {
    const row = inEvents(thread) && P.title(thread, 'Name').startsWith('voyage:post:') && decode(thread);
    if (!row || (row.audience !== 'public' && row.owner !== me.id)) throw new HttpError(404, '找不到貼文。');
    if (row.audience === 'public' && row.owner !== me.id) gift = row.kind === 'prayer' ? 'prayer' : 'care';
  }
  return { prefix: 'voyage:reply:' + kind + ':' + threadId.toLowerCase() + ':', gift, thread };
}

export async function replies(env, me, kind, threadId, cursor) {
  const { prefix } = await readThread(env, me, kind, threadId);
  return pageOf(await records(env, titled('starts_with', prefix), cursor, 30, 'ascending'), me.id);
}

export async function reply(env, me, input) {
  const body = bodyText(input, 500);
  const { prefix, gift } = await readThread(env, me, input.kind, input.threadId);
  const category = gift && ['event', 'series'].includes(input.kind) && input.intent === 'reading-question' ? 'teaching' : gift;
  const row = { author: me.name, owner: me.id, body, gift: category };
  const { page } = await persist(env, prefix + me.id + ':' + input.operationId.toLowerCase(), row);
  return content(page, decode(page) || row, me.id);
}


export async function singlePost(env, me, kind, threadId) {
  const { thread } = await readThread(env, me, kind, threadId);
  if (kind === 'legacy') {
    const anon = P.check(thread, '是否想匿名');
    return { id: id(thread), anon, name: anon ? '匿名旅人' : P.title(thread, '稱呼'),
      text: P.text(thread, '內容'), time: thread.created_time };
  }
  return content(thread, decode(thread), me.id);
}

const heartPrefix = (kind, threadId) => 'voyage:heart:' + kind + ':' + threadId.toLowerCase() + ':';

export async function postInteractions(env, me, kind, threadId) {
  const { prefix, thread } = await readThread(env, me, kind, threadId);
  const heart = heartPrefix(kind, threadId);
  const [reactions, comments] = await Promise.all([
    queryAll(env, DB.events, { filter: titled('starts_with', heart) }),
    kind === 'legacy'
      ? queryAll(env, DB.replies, { filter: { property: '回覆對象', relation: { contains: threadId } } })
      : queryAll(env, DB.events, { filter: titled('starts_with', prefix) }),
  ]);
  const members = new Set(reactions.map(row => P.title(row, 'Name').slice(heart.length)));
  return { liked: members.has(me.id), hearts: members.size + (kind === 'legacy' ? P.num(thread, 'hearts') || 0 : 0),
    comments: comments.length };
}

export async function setPostHeart(env, me, { kind, threadId, liked }) {
  if (typeof liked !== 'boolean') throw new HttpError(400, '請提供愛心狀態。');
  await readThread(env, me, kind, threadId);
  const name = heartPrefix(kind, threadId) + me.id;
  if (liked) {
    const { created } = await persist(env, name, {});
    if (kind === 'legacy' && created) {
      await autoComplete(env, me.member, '為你禱告').catch(error => console.error('Voyage prayer task:', error.message));
    }
  } else {
    const rows = await queryAll(env, DB.events, { filter: titled('equals', name) });
    await Promise.all(rows.map(row => notion(env, 'pages/' + id(row), { archived: true }, 'PATCH')));
  }
  return postInteractions(env, me, kind, threadId);
}

export async function publicShareMetadata(env, kind, threadId) {
  if (kind !== 'feed' || !pageId.test(threadId)) return null;
  const thread = await notion(env, 'pages/' + threadId, null, 'GET');
  if (!inEvents(thread) || !P.title(thread, 'Name').startsWith('voyage:post:public:')) return null;
  const row = decode(thread);
  if (row?.audience !== 'public' || row.kind !== 'light' || typeof row.body !== 'string') return null;
  return { title: '亮光分享｜揪喜樂・航海日誌', description: Array.from(row.body).slice(0, 120).join('') };
}

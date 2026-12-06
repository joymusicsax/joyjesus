import { seriesWeek } from './voyage-series.js';
import { DB, P, W, HttpError, autoComplete, boatMap, boatOf, createPage, findMember, id, longText, notion, queryAll, updatePage, verifyLine } from './notion.js';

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

function replyIntent(page, row) {
  if (['discussion', 'comment', 'reading-question'].includes(row.intent)) return row.intent;
  const title = P.title(page, 'Name');
  if (title.startsWith('voyage:reply:event:')) return 'discussion';
  return row.gift === 'teaching' ? 'reading-question' : 'comment';
}

function content(page, row, me) {
  return { id: id(page), author: row.author, body: row.body, timestamp: Date.parse(P.date(page, 'Created') || page.created_time),
    ...(!row.kind ? { intent: replyIntent(page, row) } : {}),
    ...(row.kind ? { kind: row.kind, boat: row.boat, audience: row.audience } : {}),
    ...(row.expiresAt ? { expiresAt: row.expiresAt } : {}), mine: row.owner === me };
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
      return row?.author && typeof row.body === 'string' && !expired(row) ? [content(page, row, me)] : [];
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
    const source = await timelineDiscussion(env, me, parent[1], parent[2]);
    return { kind, id: threadId, title: source.title };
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
    if (!row?.author || typeof row.body !== 'string' || expired(row)) continue;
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
  if (!['event', 'feed', 'legacy', 'reflection', 'discussion-reply'].includes(kind) || !pageId.test(threadId)) throw new HttpError(400, '找不到這個討論。');
  const thread = await notion(env, 'pages/' + threadId, null, 'GET');
  let gift;
  let canReply = true;
  if (kind === 'event') {
    if (!isEvent(thread)) throw new HttpError(404, '找不到聚會。');
    const author = env.VOYAGE_EVENT_OWNER_PROPERTY && P.rel(thread, env.VOYAGE_EVENT_OWNER_PROPERTY).includes(me.id);
    if (!author) gift = 'care';
  } else if (kind === 'legacy') {
    if (thread.parent?.database_id?.replace(/-/g, '') !== DB.board || thread.archived || thread.in_trash ||
        P.select(thread, '選擇上面的項目') !== '我要禱告') throw new HttpError(404, '找不到代禱事項。');
  } else if (kind === 'reflection' || kind === 'discussion-reply') {
    const parent = discussionReply.exec(P.title(thread, 'Name'));
    const row = inEvents(thread) && decode(thread);
    const validParents = kind === 'reflection' ? ['event', 'series'] : ['reflection'];
    if (!parent || !validParents.includes(parent[1]) || !row || typeof row.body !== 'string') {
      throw new HttpError(404, '找不到分享。');
    }
    const parentThread = await readThread(env, me, parent[1], parent[2]);
    if (kind === 'discussion-reply' && !parentThread.canReply) throw new HttpError(404, '找不到討論回應。');
    canReply = kind === 'reflection' && replyIntent(thread, row) === 'discussion';
    if (canReply && row.owner !== me.id) gift = 'care';
  } else {
    const row = inEvents(thread) && P.title(thread, 'Name').startsWith('voyage:post:') && decode(thread);
    if (!row || expired(row) || (row.audience !== 'public' && row.owner !== me.id)) throw new HttpError(404, '找不到貼文。');
    if (row.audience === 'public' && row.owner !== me.id) gift = row.kind === 'prayer' ? 'prayer' : 'care';
  }
  return { prefix: 'voyage:reply:' + kind + ':' + threadId.toLowerCase() + ':', gift, thread, canReply };
}

export async function replies(env, me, kind, threadId, cursor) {
  const { prefix, canReply } = await readThread(env, me, kind, threadId);
  if (canReply === false) throw new HttpError(400, '這則留言沒有討論串。');
  return pageOf(await records(env, titled('starts_with', prefix), cursor, 30, 'ascending'), me.id);
}

export async function reply(env, me, input) {
  const body = bodyText(input, 500);
  const { prefix, gift, canReply } = await readThread(env, me, input.kind, input.threadId);
  if (canReply === false) throw new HttpError(400, '這則留言沒有討論串。');
  const topLevel = ['event', 'series'].includes(input.kind);
  const intent = topLevel && ['discussion', 'reading-question'].includes(input.intent) ? input.intent : 'comment';
  const category = gift && intent === 'reading-question' ? 'teaching' : gift;
  const row = { author: me.name, owner: me.id, body, gift: category, intent };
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
  const { prefix, thread, canReply } = await readThread(env, me, kind, threadId);
  const heart = heartPrefix(kind, threadId);
  const [reactions, comments] = await Promise.all([
    queryAll(env, DB.events, { filter: titled('starts_with', heart) }),
    canReply === false ? [] : kind === 'legacy'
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


const expired = row => row.kind === 'audio' && row.expiresAt <= Date.now();
export const audioMime = /^(?:audio\/(?:webm|ogg|mp4|mpeg|wav|aac|x-m4a)|video\/mp4)(?:;[^\r\n]+)?$/i;
const audioKey = row => 'voyage:audio:' + row.owner + ':' + row.audioId;

export async function publishAudio(env, me, operationId, file) {
  if (!env.VOYAGE_AUDIO) throw new HttpError(503, '公開錄音儲存尚未啟用。');
  if (!uuid.test(operationId) || !file?.size || file.size > 8 * 1024 * 1024 || !audioMime.test(file.type)) {
    throw new HttpError(400, '請提供 8 MB 以內的有效錄音。');
  }
  const audioId = operationId.toLowerCase();
  const name = stream(me.id, 'public') + audioId;
  const existing = (await records(env, titled('equals', name), null, 1)).results[0];
  if (existing) {
    const row = decode(existing);
    if (row?.kind !== 'audio' || expired(row)) throw new HttpError(409, '請重新錄製禱告。');
    return content(existing, row, me.id);
  }
  const expiry = Math.floor(Date.now() / 1000) + 72 * 60 * 60;
  const row = { author: me.name, owner: me.id, body: '', kind: 'audio', audience: 'public',
    audioId, expiresAt: expiry * 1000, mime: file.type };
  await env.VOYAGE_AUDIO.put(audioKey(row), await file.arrayBuffer(), { expiration: expiry });
  const { page } = await persist(env, name, row);
  return content(page, decode(page) || row, me.id);
}

export async function readAudio(env, me, postId) {
  const { thread } = await readThread(env, me, 'feed', postId);
  const row = decode(thread);
  if (row.kind !== 'audio' || !env.VOYAGE_AUDIO) throw new HttpError(404, '找不到錄音。');
  const audio = await env.VOYAGE_AUDIO.get(audioKey(row), { type: 'stream', cacheTtl: 30 });
  if (!audio || expired(row)) throw new HttpError(404, '錄音已到期或移除。');
  return new Response(audio, { headers: {
    'content-type': audioMime.test(row.mime) ? row.mime : 'application/octet-stream',
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
  } });
}

export async function changeOwnPost(env, me, input) {
  const { kind, id: postId, remove } = input;
  if (!['feed', 'reflection', 'discussion-reply'].includes(kind)) throw new HttpError(400, '找不到發文。');
  const { thread } = await readThread(env, me, kind, postId);
  const row = decode(thread);
  if (row.owner !== me.id) throw new HttpError(403, '只能修改自己的內容。');
  if (remove === true) {
    await notion(env, 'pages/' + postId, { archived: true }, 'PATCH');
    if (row.kind === 'audio' && env.VOYAGE_AUDIO) await env.VOYAGE_AUDIO.delete(audioKey(row)).catch(error => console.error(error.message));
    return { removed: true, post: content(thread, row, me.id) };
  }
  const body = typeof input.text === 'string' ? input.text.trim() : '';
  if ((!body && row.kind !== 'audio') || body.length > (kind === 'feed' ? 1500 : 500)) throw new HttpError(400, '請填寫有效內容。');
  const next = { ...row, body };
  const page = await updatePage(env, postId, { '備註': longText(JSON.stringify(next)) });
  return { post: content(page, next, me.id) };
}

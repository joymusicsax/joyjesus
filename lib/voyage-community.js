import { seriesWeek } from './voyage-series.js';
import { noteComment } from './voyage-mail.js';
import { ownerProperty } from './voyage-events.js';
import { DB, P, W, HttpError, autoComplete, boatMap, boatOf, captainBoats, createPage, findMember, id, longText, notion, queryAll, updatePage, verifyLine } from './notion.js';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const pageId = /^[a-f\d]{32}$/i;
const stream = (owner, audience) => 'voyage:post:' + audience + ':' + owner + ':';
export const titled = (op, value) => ({ property: 'Name', title: { [op]: value } });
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

export function decode(page) {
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
    ...(row.kind ? { kind: row.kind, boat: row.boat, audience: row.audience } : row.audience ? { audience: row.audience } : {}),
    ...(row.expiresAt ? { expiresAt: row.expiresAt } : {}), mine: row.owner === me };
}

function bodyText(body, max) {
  const value = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!uuid.test(body?.operationId) || !value || value.length > max) throw new HttpError(400, '請填寫有效的內容。');
  return value;
}

export async function records(env, filter, cursor, size = 20, sort = 'descending') {
  return notion(env, 'databases/' + DB.events + '/query', {
    filter, page_size: size, start_cursor: cursor || undefined,
    sorts: [{ timestamp: 'created_time', direction: sort }],
  });
}

export async function persist(env, name, payload) {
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
  const { topic } = await readThread(env, me, kind, threadId);
  return { kind, id: threadId, ...topic };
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
    const week = await seriesWeek(env, threadId);
    const topic = { title: week.topic || '第 ' + week.n + ' 週', date: week.date };
    return { prefix: 'voyage:reply:series:' + threadId + ':', gift: 'care', topic };
  }
  if (!['event', 'feed', 'legacy', 'reflection', 'discussion-reply', 'announce'].includes(kind) || !pageId.test(threadId)) throw new HttpError(400, '找不到這個討論。');
  const thread = await notion(env, 'pages/' + threadId, null, 'GET');
  let gift;
  let topic;
  let canReply = true;
  let origin;   // 這則回應所屬的主題討論（聚會或團契系列），用來帶回原本的討論頁
  if (kind === 'event') {
    if (!isEvent(thread)) throw new HttpError(404, '找不到聚會。');
    topic = { title: P.title(thread, 'Name'), date: P.date(thread, 'Created') };
    const author = P.rel(thread, ownerProperty(env)).includes(me.id);
    if (!author) gift = 'care';
  } else if (kind === 'announce') {
    const row = inEvents(thread) && P.title(thread, 'Name').startsWith('voyage:announce:') && decode(thread);
    if (!row) throw new HttpError(404, '找不到公告。');
    if (row.scope !== 'all') {
      const boats = await boatMap(env);
      if (row.scope !== boatOf(me.member, boats) && !captainBoats(me.member, boats).includes(row.scope)) throw new HttpError(404, '找不到公告。');
    }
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
    topic = parentThread.topic;
    origin = kind === 'reflection' ? { kind: parent[1], id: parent[2] } : parentThread.origin;
    if (kind === 'discussion-reply' && !parentThread.canReply) throw new HttpError(404, '找不到討論回應。');
    canReply = kind === 'reflection';
    if (canReply && row.owner !== me.id) gift = 'care';
  } else {
    const row = inEvents(thread) && P.title(thread, 'Name').startsWith('voyage:post:') && decode(thread);
    if (!row || expired(row) || (row.audience !== 'public' && row.owner !== me.id)) throw new HttpError(404, '找不到貼文。');
    if (row.audience === 'public' && row.owner !== me.id) gift = row.kind === 'prayer' ? 'prayer' : 'care';
  }
  return { prefix: 'voyage:reply:' + kind + ':' + threadId.toLowerCase() + ':', gift, thread, canReply, topic, origin };
}

export async function replies(env, me, kind, threadId, cursor) {
  const { prefix, canReply } = await readThread(env, me, kind, threadId);
  if (canReply === false) throw new HttpError(400, '這則留言沒有討論串。');
  const result = await records(env, titled('starts_with', prefix), cursor, 30, 'ascending');
  result.results = result.results.filter(page => readableReply(decode(page), me.id));
  return pageOf(result, me.id);
}

// 回覆的可見範圍。私密回覆只有回覆者與原發文者讀得到；舊版代禱沒有可驗證的作者帳號，只能公開。
function replyVisibility(input, thread) {
  const wanted = input.audience ?? 'public';
  if (!['public', 'private'].includes(wanted)) throw new HttpError(400, '請選擇回覆的可見範圍。');
  if (wanted === 'public') return { audience: 'public' };
  if (input.kind === 'legacy') throw new HttpError(400, '舊版代禱沒有可驗證的發文者，只能公開回覆。');
  const parent = input.kind === 'feed' ? decode(thread) : null;
  if (parent?.kind !== 'prayer' || !parent.owner) throw new HttpError(400, '只有請求代禱可以設定只給發文者看。');
  return { audience: 'private', recipient: parent.owner };
}

// 公開回覆人人可讀；私密回覆只有回覆者與原發文者可讀。
const readableReply = (row, memberId) => !row || row.audience !== 'private' || row.owner === memberId || row.recipient === memberId;

// 貼文有人留言，通知貼文作者（舊版代禱沒有可驗證的作者帳號，無法通知）。
async function notifyAuthor(env, me, kind, threadId, thread, audio) {
  if (!['feed', 'reflection'].includes(kind)) return;
  await noteComment(env, { actor: me, owner: decode(thread)?.owner, threadKind: kind, threadId, audio });
}

async function legacyReplyDone(env, me, kind) {
  if (kind === 'legacy') await autoComplete(env, me.member, '甲板回應').catch(error => console.error('Voyage prayer task:', error.message));
}

export async function reply(env, me, input) {
  const body = bodyText(input, input.kind === 'legacy' ? 1000 : 500);
  const { prefix, gift, canReply, thread } = await readThread(env, me, input.kind, input.threadId);
  if (canReply === false) throw new HttpError(400, '這則留言沒有討論串。');
  const topLevel = ['event', 'series'].includes(input.kind);
  const intent = topLevel && ['discussion', 'reading-question'].includes(input.intent) ? input.intent : 'comment';
  // 讀經提問算教導者；發起討論算動員者；其餘回應算原本的維度（代禱者／關懷者）。
  const category = gift && intent === 'reading-question' ? 'teaching' : gift === 'care' && intent === 'discussion' ? 'mobilizing' : gift;
  const visibility = input.audience === undefined ? {} : replyVisibility(input, thread);
  const row = { author: me.name, owner: me.id, body, gift: category, intent, ...visibility };
  const { page, created } = await persist(env, prefix + me.id + ':' + input.operationId.toLowerCase(), row);
  if (created) {
    await legacyReplyDone(env, me, input.kind);
    await notifyAuthor(env, me, input.kind, input.threadId, thread, false);
  }
  return content(page, decode(page) || row, me.id);
}

// 請求代禱的錄音回覆（multipart）。音檔放 KV，回覆資料走 voyage:reply: 系統。
export async function replyAudio(env, me, form) {
  if (!env.VOYAGE_AUDIO) throw new HttpError(503, '公開錄音儲存尚未啟用。');
  const kind = form.get('kind');
  const threadId = String(form.get('threadId') || '');
  const file = form.get('audio');
  const operationId = String(form.get('operationId') || '');
  if (!['feed', 'legacy'].includes(kind)) throw new HttpError(400, '這裡不能用錄音回覆。');
  if (!uuid.test(operationId) || !file?.size || file.size > maxAudioBytes || !audioMime.test(file.type)) {
    throw new HttpError(400, '請提供 8 MB 以內的有效錄音。');
  }
  const { prefix, gift, thread } = await readThread(env, me, kind, threadId);
  if (kind === 'feed' && decode(thread)?.kind !== 'prayer') throw new HttpError(400, '只有請求代禱可以用錄音回覆。');
  const visibility = replyVisibility({ kind, audience: form.get('audience') || 'public' }, thread);
  const audioId = operationId.toLowerCase();
  const name = prefix + me.id + ':' + audioId;
  const existing = (await records(env, titled('equals', name), null, 1)).results[0];
  if (existing) return content(existing, decode(existing), me.id);
  const row = { author: me.name, owner: me.id, body: '', kind: 'audio', gift, intent: 'comment', audioId, mime: file.type, ...visibility };
  await env.VOYAGE_AUDIO.put(audioKey(row), await file.arrayBuffer());
  try {
    const { page } = await persist(env, name, row);
    await legacyReplyDone(env, me, kind);
    await notifyAuthor(env, me, kind, threadId, thread, true);
    return content(page, decode(page) || row, me.id);
  } catch (error) {
    await env.VOYAGE_AUDIO.delete(audioKey(row)).catch(() => {});
    throw error;
  }
}

export async function singlePost(env, me, kind, threadId) {
  const { thread, topic, origin } = await readThread(env, me, kind, threadId);
  if (kind === 'legacy') {
    const anon = P.check(thread, '是否想匿名');
    return { id: id(thread), anon, name: anon ? '匿名旅人' : P.title(thread, '稱呼'),
      text: P.text(thread, '內容'), time: thread.created_time };
  }
  return { ...content(thread, decode(thread), me.id), ...(topic ? { topic } : {}), ...(origin ? { discussion: { ...origin, ...topic } } : {}) };
}

const heartPrefix = (kind, threadId) => 'voyage:heart:' + kind + ':' + threadId.toLowerCase() + ':';

// 留言數只算這位讀者看得到的回覆；舊版代禱另外加上舊系統的回覆。
async function visibleComments(env, me, kind, threadId, prefix) {
  const current = (await queryAll(env, DB.events, { filter: titled('starts_with', prefix) }))
    .filter(page => readableReply(decode(page), me.id));
  if (kind !== 'legacy') return current;
  const old = await queryAll(env, DB.replies, { filter: { property: '回覆對象', relation: { contains: threadId } } });
  return current.concat(old);
}

export async function postInteractions(env, me, kind, threadId) {
  const { prefix, thread, canReply } = await readThread(env, me, kind, threadId);
  const heart = heartPrefix(kind, threadId);
  const [reactions, comments] = await Promise.all([
    queryAll(env, DB.events, { filter: titled('starts_with', heart) }),
    canReply === false ? [] : visibleComments(env, me, kind, threadId, prefix),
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
const maxAudioBytes = 8 * 1024 * 1024;
export const audioMime = /^(?:audio\/(?:webm|ogg|mp4|mpeg|wav|aac|x-m4a)|video\/mp4)(?:;[^\r\n]+)?$/i;
const audioKey = row => 'voyage:audio:' + row.owner + ':' + row.audioId;

export async function publishAudio(env, me, operationId, file, audience = 'public') {
  if (!env.VOYAGE_AUDIO) throw new HttpError(503, '公開錄音儲存尚未啟用。');
  if (!['public', 'private'].includes(audience)) throw new HttpError(400, '請選擇誰可以聆聽。');
  if (!uuid.test(operationId) || !file?.size || file.size > maxAudioBytes || !audioMime.test(file.type)) {
    throw new HttpError(400, '請提供 8 MB 以內的有效錄音。');
  }
  const audioId = operationId.toLowerCase();
  const name = stream(me.id, audience) + audioId;
  const earlier = await records(env, { or: ['public', 'private'].map(side => titled('equals', stream(me.id, side) + audioId)) }, null, 1);
  const existing = earlier.results[0];
  if (existing) {
    const row = decode(existing);
    if (row?.kind !== 'audio' || expired(row)) throw new HttpError(409, '請重新錄製禱告。');
    return content(existing, row, me.id);
  }
  const row = { author: me.name, owner: me.id, body: '', kind: 'audio', audience, audioId, mime: file.type };
  await env.VOYAGE_AUDIO.put(audioKey(row), await file.arrayBuffer());
  const { page } = await persist(env, name, row);
  return content(page, decode(page) || row, me.id);
}

export async function readAudio(env, me, postId) {
  if (!pageId.test(postId || '') || !env.VOYAGE_AUDIO) throw new HttpError(404, '找不到錄音。');
  const page = await notion(env, 'pages/' + postId, null, 'GET');
  const name = inEvents(page) ? P.title(page, 'Name') : '';
  const row = name && decode(page);
  if (row?.kind !== 'audio' || expired(row)) throw new HttpError(404, '找不到錄音。');
  if (name.startsWith('voyage:post:')) {
    if (row.audience !== 'public' && row.owner !== me.id) throw new HttpError(404, '找不到錄音。');
  } else {
    const parent = /^voyage:reply:(feed|legacy):([a-f0-9]{32}):/.exec(name);
    if (!parent || !readableReply(row, me.id)) throw new HttpError(404, '找不到錄音。');
    await readThread(env, me, parent[1], parent[2]);
  }
  const audio = await env.VOYAGE_AUDIO.get(audioKey(row), { type: 'stream', cacheTtl: 30 });
  if (!audio) throw new HttpError(404, '找不到這段錄音，可能已被作者刪除。');
  return new Response(audio, { headers: {
    'content-type': audioMime.test(row.mime) ? row.mime : 'application/octet-stream',
    'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
  } });
}

async function removePrayerReply(env, me, postId, remove) {
  if (remove !== true) throw new HttpError(400, '代禱回覆目前只能刪除。');
  if (!pageId.test(postId || '')) throw new HttpError(404, '找不到回覆。');
  const page = await notion(env, 'pages/' + postId, null, 'GET');
  const row = inEvents(page) && /^voyage:reply:(feed|legacy|announce):[a-f0-9]{32}:/.test(P.title(page, 'Name')) && decode(page);
  if (!row) throw new HttpError(404, '找不到回覆。');
  if (row.owner !== me.id) throw new HttpError(403, '只能修改自己的內容。');
  await notion(env, 'pages/' + postId, { archived: true }, 'PATCH');
  if (row.kind === 'audio' && env.VOYAGE_AUDIO) await env.VOYAGE_AUDIO.delete(audioKey(row)).catch(error => console.error(error.message));
  return { removed: true, post: content(page, row, me.id) };
}

export async function changeOwnPost(env, me, input) {
  const { kind, id: postId, remove } = input;
  if (kind === 'prayer-reply') return removePrayerReply(env, me, postId, remove);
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

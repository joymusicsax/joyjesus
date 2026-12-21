// 站內信箱與站內通知：信件、封鎖、檢舉、貼文留言通知、LINE 推播設定。
// 資料沿用 Notion「團契內容」，以 Name 前綴區分：voyage:mail: / block: / report: / notice: / pref:
import { DB, P, HttpError, boatMap, boatOf, captainBoats, id, isSupervisor, longText, notion, pushLine, queryAll, readAllSeries, todayTW, updatePage } from './notion.js';
import { decode, persist, records, titled } from './voyage-community.js';

export const MAIL_MAX_CHARS = 1000;
export const MAIL_DAILY_LIMIT = 10;
const NOTICE_MERGE_MS = 60 * 60 * 1000;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const memberId = /^[a-f\d]{32}$/i;
const mailName = (from, to, op = '') => 'voyage:mail:' + from + ':' + to + ':' + op;
const blockName = (blocker, blocked) => 'voyage:block:' + blocker + ':' + blocked;
const prefName = member => 'voyage:pref:' + member;
const noticePrefix = (owner, threadKind, threadId) => 'voyage:notice:' + owner + ':comment:' + threadKind + ':' + String(threadId).toLowerCase() + ':';
const liffUrl = (env, path = '') => 'https://miniapp.line.me/' + (env.VOYAGE_LIFF_ID || '2012557389-Jfp3TUw4') + path;

const taipeiDate = (time = Date.now()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' }).format(time);
const taipeiDayStart = (time = Date.now()) => new Date(taipeiDate(time) + 'T00:00:00+08:00').toISOString();

function parseMailName(name) {
  const match = /^voyage:mail:([a-f\d]{32}):([a-f\d]{32}):/i.exec(name);
  return match ? { from: match[1], to: match[2] } : null;
}

function mailView(page, row, me) {
  const names = parseMailName(P.title(page, 'Name'));
  return {
    id: id(page), from: names.from, to: names.to, fromName: row.fromName, toName: row.toName, body: row.body,
    timestamp: Date.parse(P.date(page, 'Created') || page.created_time), read: Boolean(row.readAt),
    mine: names.from === me.id,
  };
}

async function loadMember(env, memberPageId) {
  if (!memberId.test(memberPageId || '')) throw new HttpError(404, '找不到這位成員。');
  let page;
  try {
    page = await notion(env, 'pages/' + memberPageId, null, 'GET');
  } catch {
    throw new HttpError(404, '找不到這位成員。');
  }
  if (page.parent?.database_id?.replace(/-/g, '') !== DB.members || page.archived || page.in_trash) {
    throw new HttpError(404, '找不到這位成員。');
  }
  return page;
}

// ---- 封鎖 ----
async function isBlocked(env, blocker, blocked) {
  return Boolean((await records(env, titled('equals', blockName(blocker, blocked)), null, 1)).results.length);
}

async function blockedSet(env, me) {
  const rows = await queryAll(env, DB.events, { filter: titled('starts_with', 'voyage:block:' + me + ':') });
  return new Map(rows.map(page => {
    const target = P.title(page, 'Name').split(':')[3];
    return [target, decode(page)?.name || ''];
  }));
}

export async function listBlocked(env, me) {
  return [...(await blockedSet(env, me.id))].map(([userId, name]) => ({ id: userId, name }));
}

export async function blockMember(env, me, targetId) {
  if (targetId === me.id) throw new HttpError(400, '不能封鎖自己。');
  const target = await loadMember(env, targetId);
  await persist(env, blockName(me.id, targetId), { name: P.title(target, '暱稱') || '成員' });
  return { blocked: await listBlocked(env, me) };
}

export async function unblockMember(env, me, targetId) {
  if (!memberId.test(targetId || '')) throw new HttpError(400, '找不到這位成員。');
  const rows = await queryAll(env, DB.events, { filter: titled('equals', blockName(me.id, targetId)) });
  await Promise.all(rows.map(page => notion(env, 'pages/' + id(page), { archived: true }, 'PATCH')));
  return { blocked: await listBlocked(env, me) };
}

// ---- 推播與通知設定 ----
export async function readSettings(env, memberIdValue) {
  const row = (await records(env, titled('equals', prefName(memberIdValue)), null, 1)).results[0];
  const data = (row && decode(row)) || {};
  return { pushMail: data.pushMail !== false, pushComment: data.pushComment !== false };
}

export async function saveSettings(env, me, input) {
  const next = { ...(await readSettings(env, me.id)) };
  for (const key of ['pushMail', 'pushComment']) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'boolean') throw new HttpError(400, '請提供開或關。');
    next[key] = input[key];
  }
  const existing = (await records(env, titled('equals', prefName(me.id)), null, 1)).results[0];
  if (existing) await updatePage(env, id(existing), { '備註': longText(JSON.stringify(next)) });
  else await persist(env, prefName(me.id), next);
  return next;
}

async function pushTo(env, memberPageId, text) {
  try {
    const member = await notion(env, 'pages/' + memberPageId, null, 'GET');
    await pushLine(env, P.text(member, 'LINE userId'), text);
  } catch (error) {
    console.error('Voyage LINE push:', error.message);
  }
}

// ---- 信件 ----
export async function sentToday(env, me) {
  const result = await records(env, {
    and: [titled('starts_with', 'voyage:mail:' + me + ':'), { timestamp: 'created_time', created_time: { on_or_after: taipeiDayStart() } }],
  }, null, 100);
  return result.results.length;
}

export async function mailRemaining(env, me) {
  return Math.max(0, MAIL_DAILY_LIMIT - await sentToday(env, me.id));
}

export async function sendMail(env, me, input) {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || Array.from(text).length > MAIL_MAX_CHARS) throw new HttpError(400, '信件內容請填 1 到 ' + MAIL_MAX_CHARS + ' 字。');
  if (!uuid.test(input.operationId)) throw new HttpError(400, '請重新送出。');
  if (input.to === me.id) throw new HttpError(400, '不能寄給自己。');
  const target = await loadMember(env, input.to);
  const name = mailName(me.id, input.to, input.operationId.toLowerCase());
  const existing = (await records(env, titled('equals', name), null, 1)).results[0];
  if (existing) return { mail: mailView(existing, decode(existing), me), remaining: await mailRemaining(env, me) };
  if (await sentToday(env, me.id) >= MAIL_DAILY_LIMIT) {
    throw new HttpError(429, '今天的寄信額度已用完（每天最多 ' + MAIL_DAILY_LIMIT + ' 封），明天再寄。');
  }
  // 被收件人封鎖時照常存檔、對寄件人顯示「已送出」，但不進收件匣、不推播，也不告知被封鎖。
  const blocked = await isBlocked(env, input.to, me.id);
  const row = { fromName: me.name, toName: P.title(target, '暱稱') || '成員', body: text, ...(blocked ? { blocked: true } : {}) };
  const { page } = await persist(env, name, row);
  if (!blocked && (await readSettings(env, input.to)).pushMail) {
    await pushTo(env, input.to, '你收到一封新的站內信。\n' + liffUrl(env, '#mailbox'));
  }
  return { mail: mailView(page, row, me), remaining: await mailRemaining(env, me) };
}

const inboxFilter = me => ({ and: [titled('contains', ':' + me + ':'), titled('does_not_contain', 'voyage:mail:' + me + ':'), titled('starts_with', 'voyage:mail:')] });

async function inboxPages(env, me, cursor, size = 30) {
  const [result, blocks] = await Promise.all([records(env, inboxFilter(me.id), cursor, size), blockedSet(env, me.id)]);
  const kept = result.results.flatMap(page => {
    const names = parseMailName(P.title(page, 'Name'));
    const row = decode(page);
    return names && names.to === me.id && row && !row.blocked && !blocks.has(names.from) ? [{ page, row }] : [];
  });
  return { kept, next: result.has_more ? result.next_cursor : null };
}

export async function listMail(env, me, box, cursor) {
  if (box === 'sent') {
    const result = await records(env, titled('starts_with', 'voyage:mail:' + me.id + ':'), cursor, 30);
    return {
      mails: result.results.flatMap(page => { const row = decode(page); return row ? [mailView(page, row, me)] : []; }),
      next: result.has_more ? result.next_cursor : null,
    };
  }
  const { kept, next } = await inboxPages(env, me, cursor);
  return { mails: kept.map(({ page, row }) => mailView(page, row, me)), next };
}

async function readableMail(env, me, mailId, { recipientOnly = false } = {}) {
  if (!memberId.test(mailId || '')) throw new HttpError(404, '找不到這封信。');
  const page = await notion(env, 'pages/' + mailId, null, 'GET');
  const names = page.parent?.database_id?.replace(/-/g, '') === DB.events && !page.archived ? parseMailName(P.title(page, 'Name')) : null;
  const row = names && decode(page);
  if (!row || (names.to !== me.id && (recipientOnly || names.from !== me.id))) throw new HttpError(404, '找不到這封信。');
  if (names.to === me.id && (row.blocked || (await blockedSet(env, me.id)).has(names.from))) throw new HttpError(404, '找不到這封信。');
  return { page, row, names };
}

export async function openMail(env, me, mailId) {
  const { page, row, names } = await readableMail(env, me, mailId);
  if (names.to === me.id && !row.readAt) {
    row.readAt = Date.now();
    await updatePage(env, mailId, { '備註': longText(JSON.stringify(row)) });
  }
  return { mail: mailView(page, row, me) };
}

// ---- 檢舉：只把被檢舉的那一封與原因交給督導 ----
export async function reportMail(env, me, input) {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (!reason || reason.length > 500) throw new HttpError(400, '請寫下檢舉原因（500 字以內）。');
  const { page, row, names } = await readableMail(env, me, input.id, { recipientOnly: true });
  const name = 'voyage:report:' + me.id + ':' + id(page);
  const { created } = await persist(env, name, {
    mailId: id(page), from: names.from, fromName: row.fromName, to: me.id, reporter: me.id, reporterName: me.name,
    reason, mailBody: row.body, mailAt: Date.parse(page.created_time), status: 'open', reportedAt: Date.now(),
  });
  if (created) {
    const supervisors = await queryAll(env, DB.members, { filter: { property: '同工角色', multi_select: { contains: '督導' } } });
    await Promise.all(supervisors.map(member => pushLine(env, P.text(member, 'LINE userId'),
      '有一封站內信被檢舉，請到管理端查看。\n' + liffUrl(env, '/admin/#reports')).catch(() => false)));
  }
  return { reported: true };
}

export async function listReports(env, me) {
  const rows = await queryAll(env, DB.events, { filter: titled('starts_with', 'voyage:report:') });
  return {
    reports: rows.flatMap(page => {
      const row = decode(page);
      return row ? [{ id: id(page), ...row }] : [];
    }).sort((first, second) => second.reportedAt - first.reportedAt),
  };
}

// ---- 站內通知 ----
export async function noteComment(env, { actor, owner, threadKind, threadId, audio = false }) {
  try {
    if (!owner || owner === actor.id) return;
    if (await isBlocked(env, owner, actor.id)) return;
    const prefix = noticePrefix(owner, threadKind, threadId);
    const latest = (await records(env, titled('starts_with', prefix), null, 1)).results[0];
    const row = latest && decode(latest);
    const now = Date.now();
    if (row && now - row.firstAt < NOTICE_MERGE_MS) {
      await updatePage(env, id(latest), { '備註': longText(JSON.stringify({ ...row, count: row.count + 1, lastAt: now, read: false, lastAudio: audio })) });
      return;
    }
    await persist(env, prefix + now, { kind: 'comment', threadKind, threadId, count: 1, firstAt: now, lastAt: now, read: false, lastAudio: audio });
    if ((await readSettings(env, owner)).pushComment) {
      await pushTo(env, owner, '有人回應了你的貼文。\n' + liffUrl(env, '?post=' + threadKind + '.' + threadId));
    }
  } catch (error) {
    console.error('Voyage notice:', error.message);
  }
}

// ---- 聚會報名：通知小船船長，聚會當天晚上 8:30 再彙整通知船長與督導 ----
const attendName = (owner, date) => 'voyage:notice:' + owner + ':attend:' + date;
const digestName = (owner, date) => 'voyage:notice:' + owner + ':digest:' + date;
const shortDate = date => Number(date.slice(5, 7)) + '/' + Number(date.slice(8, 10));

async function upsertNotice(env, name, row) {
  const existing = (await records(env, titled('equals', name), null, 1)).results[0];
  if (existing) await updatePage(env, id(existing), { '備註': longText(JSON.stringify(row)) });
  else await persist(env, name, row);
}

async function captainsOf(env, boatId, bm) {
  const members = await queryAll(env, DB.members, {});
  return members.filter(member => captainBoats(member, bm).includes(boatId)).map(id);
}

// 船員舉手（on）或放下手（!on）時，更新所屬小船船長那一天的「報名」通知。
export async function noteAttendance(env, { member, date, topic, on }) {
  try {
    const bm = await boatMap(env);
    const boat = boatOf(member, bm);
    if (!boat) return;
    const name = P.title(member, '暱稱');
    for (const captain of await captainsOf(env, boat, bm)) {
      if (captain === id(member)) continue;
      const existing = (await records(env, titled('equals', attendName(captain, date)), null, 1)).results[0];
      const row = (existing && decode(existing)) || { kind: 'attend', date, topic, names: [] };
      const names = on ? [...new Set([...row.names, name])] : row.names.filter(item => item !== name);
      if (!names.length) {
        if (existing) await notion(env, 'pages/' + id(existing), { archived: true }, 'PATCH');
        continue;
      }
      const now = Date.now();
      await upsertNotice(env, attendName(captain, date), { ...row, topic, names, lastAt: now, firstAt: row.firstAt || now, read: false });
    }
  } catch (error) {
    console.error('Voyage attendance notice:', error.message);
  }
}

// 聚會當天晚上 8:30（台北時間）由排程呼叫：把今天已舉手的人，依小船彙整成通知給船長，全部給督導。
export async function dailyAttendanceDigest(env, today = todayTW()) {
  const logs = await queryAll(env, DB.logs, { filter: { and: [
    { property: '系列聚會日', date: { equals: today } },
    { property: '紀錄方式', select: { equals: '舉手參加' } },
  ] } });
  const going = logs.filter(log => P.select(log, '確認狀態') !== '退回' && P.rel(log, '系列').length);
  const series = await readAllSeries(env, await queryAll(env, DB.series, {}));
  const meetingDay = series.some(entry => entry.weeks.some(week => week.date === today));
  if (!meetingDay) return { sent: 0, meetingDay: false };
  const [members, bm] = await Promise.all([queryAll(env, DB.members, {}), boatMap(env)]);
  const byId = new Map(members.map(member => [id(member), member]));
  const perBoat = new Map();
  const everyone = [];
  for (const log of going) {
    const member = byId.get(P.rel(log, '成員')[0]);
    if (!member) continue;
    const name = P.title(member, '暱稱');
    const boat = boatOf(member, bm);
    everyone.push({ name, boat });
    if (boat) perBoat.set(boat, [...(perBoat.get(boat) || []), name]);
  }
  const boatName = boatId => bm.byId[boatId] ? P.title(bm.byId[boatId], '船名') : '未分船';
  const line = (names, scope) => names.length
    ? '今天（' + shortDate(today) + '）聚會，' + scope + '有 ' + names.length + ' 位報名：' + names.join('、')
    : '今天（' + shortDate(today) + '）聚會，' + scope + '目前沒有人報名。';
  const now = Date.now();
  let sent = 0;
  for (const [boatId, names] of perBoat) {
    for (const captain of await captainsOf(env, boatId, bm)) {
      await upsertNotice(env, digestName(captain, today), { kind: 'digest', date: today, text: line(names, boatName(boatId)), count: names.length, firstAt: now, lastAt: now, read: false });
      sent += 1;
    }
  }
  const text = everyone.length
    ? '今天（' + shortDate(today) + '）聚會共 ' + everyone.length + ' 位報名：' + [...perBoat].map(([boatId, names]) => boatName(boatId) + ' ' + names.length + ' 位').concat(everyone.some(item => !item.boat) ? ['未分船 ' + everyone.filter(item => !item.boat).length + ' 位'] : []).join('、')
    : line([], '全團契');
  for (const member of members.filter(isSupervisor)) {
    await upsertNotice(env, digestName(id(member), today), { kind: 'digest', date: today, text, count: everyone.length, firstAt: now, lastAt: now, read: false });
    sent += 1;
  }
  return { sent, going: everyone.length };
}

function noticeView(page, row) {
  if (row.kind === 'attend') {
    return { id: id(page), kind: 'attend', text: shortDate(row.date) + ' 聚會有 ' + row.names.length + ' 位船員報名：' + row.names.join('、'),
      count: row.names.length, timestamp: row.lastAt, read: Boolean(row.read) };
  }
  if (row.kind === 'digest') return { id: id(page), kind: 'digest', text: row.text, count: row.count, timestamp: row.lastAt, read: Boolean(row.read) };
  const text = row.count > 1 ? '你的貼文有 ' + row.count + ' 則新留言' : row.lastAudio ? '有人用錄音回應你' : '有人回應了你的貼文';
  return { id: id(page), kind: 'comment', text, count: row.count, threadKind: row.threadKind, threadId: row.threadId, timestamp: row.lastAt, read: Boolean(row.read) };
}

export async function listNotices(env, me) {
  const result = await records(env, titled('starts_with', 'voyage:notice:' + me.id + ':'), null, 50);
  return result.results.flatMap(page => { const row = decode(page); return row ? [noticeView(page, row)] : []; })
    .sort((first, second) => second.timestamp - first.timestamp);
}

export async function markNotices(env, me, input) {
  const result = await records(env, titled('starts_with', 'voyage:notice:' + me.id + ':'), null, 100);
  for (const page of result.results) {
    const row = decode(page);
    if (!row || row.read || (!input.all && id(page) !== input.id)) continue;
    await updatePage(env, id(page), { '備註': longText(JSON.stringify({ ...row, read: true })) });
  }
  return { notices: await listNotices(env, me) };
}

// 未讀數字 = 未讀信（最近 100 封收件）+ 未讀通知。
export async function unreadCounts(env, me) {
  const [{ kept }, notices] = await Promise.all([inboxPages(env, me, null, 100), listNotices(env, me)]);
  const mail = kept.filter(({ row }) => !row.readAt).length;
  const notice = notices.filter(entry => !entry.read).length;
  return { mail, notices: notice, total: mail + notice };
}

export async function searchMembers(env, me, query) {
  const q = String(query || '').trim().slice(0, 20);
  if (!q) return { members: [] };
  const result = await notion(env, 'databases/' + DB.members + '/query', {
    filter: { property: '暱稱', title: { contains: q } }, page_size: 20,
  });
  return { members: result.results.filter(page => id(page) !== me.id && !page.archived).map(page => ({ id: id(page), name: P.title(page, '暱稱') })) };
}

// 主題討論「認領角色」的通知：站內通知（點開去聚會消息），對方有開留言推播就再 LINE 通知
export async function notifyMember(env, memberId, text) {
  try {
    const now = Date.now();
    await persist(env, 'voyage:notice:' + memberId + ':digest:role-' + now + '-' + crypto.randomUUID().slice(0, 8),
      { kind: 'digest', text, count: 1, firstAt: now, lastAt: now, read: false });
    if ((await readSettings(env, memberId)).pushComment) await pushTo(env, memberId, text + '\n' + liffUrl(env, '#gatherings'));
  } catch (error) {
    console.error('Voyage role notice:', error.message);
  }
}

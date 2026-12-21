import { DB, P, id, notion, queryAll, weekRows } from './notion.js';
import { ownerProperty } from './voyage-events.js';

export const GIFT_AXES = Object.freeze(['prayer', 'care', 'mobilizing', 'service', 'teaching']);

const pointValues = { prayer: 10, care: 10, teaching: 10, mobilizing: 10 };
const dayInTaipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' });
const replyName = /^voyage:reply:(event|feed|series):([a-f0-9]{32}(?:\.[1-5])?):([a-f0-9]{32}):/;

function readAward(page) {
  try {
    const row = JSON.parse(P.text(page, '備註'));
    const match = replyName.exec(P.title(page, 'Name'));
    const date = Date.parse(page.created_time || P.date(page, 'Created'));
    // 「發起討論」算動員者；一般回應算關懷者。錄音回應（沒有文字）也算。
    const gift = row.gift === 'care' && row.intent === 'discussion' ? 'mobilizing' : row.gift;
    const hasContent = (typeof row.body === 'string' && row.body.trim()) || row.audioId;
    if (!match || row.owner !== match[3] || !Object.hasOwn(pointValues, gift) || !hasContent || !Number.isFinite(date)) return null;
    return { id: id(page), owner: row.owner, thread: match[1] + ':' + match[2], gift, date };
  } catch {
    return null;
  }
}

// 回應計分：每人每串第一次有效回應 +10，每台北曆日最多 2 串。
export function replyAwards(pages) {
  const seen = new Set();
  const counts = new Map();
  const result = [];
  const awards = pages.map(readAward).filter(Boolean)
    .sort((a, b) => a.date - b.date || a.id.localeCompare(b.id));
  for (const entry of awards) {
    const threadKey = entry.owner + ':' + entry.thread;
    if (seen.has(threadKey)) continue;
    seen.add(threadKey);
    const daily = entry.owner + ':' + dayInTaipei.format(entry.date);
    const used = counts.get(daily) || 0;
    if (used >= 2) continue;
    counts.set(daily, used + 1);
    result.push({ owner: entry.owner, gift: entry.gift, xp: pointValues[entry.gift], date: entry.date });
  }
  return result;
}

export function tallyGifts(pages) {
  const scores = new Map();
  for (const award of replyAwards(pages)) {
    const score = scores.get(award.owner) || emptyGifts();
    score[award.gift] += award.xp;
    scores.set(award.owner, score);
  }
  return scores;
}

export const giftTotal = scores => GIFT_AXES.reduce((total, axis) => total + (Number(scores?.[axis]) || 0), 0);

export function emptyGifts() {
  return Object.fromEntries(GIFT_AXES.map(axis => [axis, 0]));
}

async function replyPages(env) {
  const pages = [];
  let cursor;
  do {
    const result = await notion(env, 'databases/' + DB.events + '/query', {
      filter: { property: 'Name', title: { starts_with: 'voyage:reply:' } },
      page_size: 100,
      start_cursor: cursor || undefined,
      sorts: [{ timestamp: 'created_time', direction: 'ascending' }],
    });
    pages.push(...result.results.filter(page => !page.archived && !page.in_trash));
    cursor = result.has_more ? result.next_cursor : null;
  } while (cursor);
  return pages;
}

export async function giftScores(env) {
  return tallyGifts(await replyPages(env));
}

// ---- 任務、基本資料加分，以及「近 90 天活躍」排序用的分數 ----
export const GIFT_LABELS = Object.freeze({ prayer: '代禱者', care: '關懷者', mobilizing: '動員者', service: '服務者', teaching: '教導者' });
const labelToAxis = Object.fromEntries(Object.entries(GIFT_LABELS).map(([axis, label]) => [label, axis]));

export const PROFILE_BONUS = 5;       // 填「興趣」「最近在幹嘛」各一次
export const RECENT_DAYS = 90;

const levelOf = stage => Number(/^L(\d)/.exec(stage || '')?.[1]) || 0;

// Notion「任務」的「XP」欄留空時的預設分數。
export function defaultTaskXp(quest) {
  const type = P.select(quest, '類型');
  const level = levelOf(P.select(quest, '階段'));
  if (type === '成長任務') {
    const base = { 微參與: 5, 主動參與: 10, 共同實踐: 20 }[P.select(quest, '難度')] ?? 5;
    return level >= 3 ? base * 2 : base;
  }
  if (type === '角色任務') return { 3: 20, 4: 40, 5: 60 }[level] ?? 20;
  const route = P.select(quest, '航程');
  if (route === '徽章支線') return 10;
  return 5;
}

export function taskXp(quest) {
  const set = P.num(quest, 'XP');
  return Number.isFinite(set) && set >= 0 ? set : defaultTaskXp(quest);
}

// 只看 Notion「任務」的「恩賜維度」欄；說不清楚屬於哪一類的任務留空，只算總 xp、不進雷達圖。
export function taskAxis(quest) {
  return labelToAxis[P.select(quest, '恩賜維度')] || null;
}

export const profileBonus = member =>
  (P.text(member, '興趣').trim() ? PROFILE_BONUS : 0) + (P.text(member, '最近在幹嘛').trim() ? PROFILE_BONUS : 0);

const confirmedLog = log => ['已確認', null].includes(P.select(log, '確認狀態'));

// 已確認的任務完成紀錄 → 每位成員每個任務只算一次。
export function taskAwards(logs, quests) {
  const questById = new Map(quests.map(quest => [id(quest), quest]));
  const seen = new Set();
  const awards = [];
  const rows = logs.filter(log => !log.archived && !log.in_trash && confirmedLog(log)).map(log => ({
    log,
    member: P.rel(log, '成員')[0],
    quest: questById.get(P.rel(log, '任務')[0]),
    date: Date.parse(P.date(log, '確認日期') || P.date(log, '完成日期') || log.created_time),
  })).filter(row => row.member && row.quest && Number.isFinite(row.date)).sort((a, b) => a.date - b.date);
  for (const row of rows) {
    const key = row.member + ':' + id(row.quest);
    if (seen.has(key)) continue;
    seen.add(key);
    const xp = taskXp(row.quest);
    if (xp > 0) awards.push({ owner: row.member, gift: taskAxis(row.quest), xp, date: row.date });
  }
  return awards;
}

// 自己發出的禱告也算代禱者：公開的「禱告錄音」與「請求代禱」貼文，每篇 +10，每台北曆日最多 2 篇。
export function ownPrayerAwards(posts) {
  const counts = new Map();
  const awards = [];
  const rows = posts.filter(page => !page.archived && !page.in_trash && P.title(page, 'Name').startsWith('voyage:post:public:')).map(page => {
    try { return { row: JSON.parse(P.text(page, '備註')), date: Date.parse(page.created_time || P.date(page, 'Created')), id: id(page) }; } catch { return null; }
  }).filter(item => item && item.row && ['prayer', 'audio'].includes(item.row.kind) && item.row.audience === 'public' && item.row.owner && Number.isFinite(item.date))
    .sort((a, b) => a.date - b.date || a.id.localeCompare(b.id));
  for (const { row, date } of rows) {
    const daily = row.owner + ':' + dayInTaipei.format(date);
    const used = counts.get(daily) || 0;
    if (used >= 2) continue;
    counts.set(daily, used + 1);
    awards.push({ owner: row.owner, gift: 'prayer', xp: XP.ownPrayer, date });
  }
  return awards;
}

// ---- 出席、團契分工、活動發起與同工 ----
export const XP = Object.freeze({ onlineAttend: 5, physicalAttend: 10, talk: 30, host: 20, pray: 10, initiate: 20, staff: 10, ownPrayer: 10 });
const taipeiNoon = date => Date.parse(date + 'T12:00:00+08:00');
const ATTEND_WAYS = ['舉手參加', '聚會簽到'];

// 參加線上團契（系列聚會日）與參加活動：經船長確認後算「動員者」。
// 有「任務」關聯的紀錄已經用任務 xp 算過，這裡不重複算。
export function attendanceAwards(logs, events) {
  const eventById = new Map(events.map(event => [id(event), event]));
  const seen = new Set();
  const awards = [];
  for (const log of logs) {
    if (log.archived || log.in_trash || !confirmedLog(log) || P.rel(log, '任務').length) continue;
    if (!ATTEND_WAYS.includes(P.select(log, '紀錄方式'))) continue;
    const owner = P.rel(log, '成員')[0];
    if (!owner) continue;
    const eventId = P.rel(log, '聚會')[0];
    let key, xp, date;
    if (eventId && eventById.has(eventId)) {
      const event = eventById.get(eventId);
      key = owner + ':event:' + eventId;
      xp = P.select(event, '聚會形式') === '實體' ? XP.physicalAttend : XP.onlineAttend;
      date = Date.parse(P.date(event, 'Created'));
    } else if (P.rel(log, '系列').length && P.date(log, '系列聚會日')) {
      const day = P.date(log, '系列聚會日').slice(0, 10);
      key = owner + ':series:' + P.rel(log, '系列')[0] + ':' + day;
      xp = XP.onlineAttend;
      date = taipeiNoon(day);
    } else continue;
    if (seen.has(key) || !Number.isFinite(date)) continue;
    seen.add(key);
    awards.push({ owner, gift: 'mobilizing', xp, date });
  }
  return awards;
}

const SERIES_ROLES = [['主講', 'mobilizing', XP.talk], ['主持', 'service', XP.host], ['禱告', 'prayer', XP.pray]];

// 團契系列每週的主講（動員者）、主持（服務者）、帶禱告（代禱者）；聚會日過了才算。
// weeks＝「團契內容」裡屬於系列的週次列。還沒搬過去的舊系列，仍讀系列頁面上舊的「第N週…」欄位。
export function seriesRoleAwards(series, today, weeks = []) {
  const awards = [];
  const seen = new Set();
  const give = (key, owner, gift, xp, day) => {
    if (seen.has(key)) return;
    seen.add(key);
    awards.push({ owner, gift, xp, date: taipeiNoon(day) });
  };
  for (const row of weeks) {
    const day = (P.date(row, 'Created') || '').slice(0, 10);
    if (!day || day > today) continue;
    for (const [role, gift, xp] of SERIES_ROLES) {
      for (const owner of P.rel(row, role)) give([id(row), role, owner].join(':'), owner, gift, xp, day);
    }
  }
  const migrated = new Set(weeks.flatMap(row => P.rel(row, '系列')));
  for (const row of series) {
    if (migrated.has(id(row))) continue;
    for (const week of [1, 2, 3, 4, 5]) {
      const day = (P.date(row, '第' + week + '週') || '').slice(0, 10);
      if (!day || day > today) continue;
      for (const [role, gift, xp] of SERIES_ROLES) {
        for (const owner of P.rel(row, '第' + week + '週' + role)) give([id(row), week, role, owner].join(':'), owner, gift, xp, day);
      }
    }
  }
  return awards;
}

// 活動「狀態」改成「完成」後：發起人 +20、參與活動的同工各 +10，都算「服務者」。
export function eventRoleAwards(events, ownerKey = '發起人') {
  const awards = [];
  for (const event of events) {
    if (event.archived || event.in_trash || P.select(event, '狀態') !== '完成') continue;
    const date = Date.parse(P.date(event, 'Created'));
    if (!Number.isFinite(date)) continue;
    const owners = new Set(P.rel(event, ownerKey));
    for (const owner of owners) awards.push({ owner, gift: ['service', 'mobilizing'], xp: XP.initiate, date });
    for (const owner of new Set(P.rel(event, '同工'))) if (!owners.has(owner)) awards.push({ owner, gift: 'service', xp: XP.staff, date });
  }
  return awards;
}

// 每位成員：gifts（五軸）、xp（累計總分）、recent（近 90 天的回應＋任務 xp，用來排序）。
export function buildBoard({ replies, logs, quests, members, series = [], weeks = [], events = [], posts = [], ownerKey = '發起人', now = Date.now() }) {
  const since = now - RECENT_DAYS * 86400000;
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  const board = new Map();
  const slot = owner => {
    if (!board.has(owner)) board.set(owner, { gifts: emptyGifts(), xp: 0, recent: 0 });
    return board.get(owner);
  };
  for (const member of members) slot(id(member)).xp += profileBonus(member);
  const awards = [...replyAwards(replies), ...taskAwards(logs, quests), ...attendanceAwards(logs, events),
    ...seriesRoleAwards(series, today, weeks), ...eventRoleAwards(events, ownerKey), ...ownPrayerAwards(posts)];
  for (const award of awards) {
    const entry = slot(award.owner);
    // 一個動作可以同時算進兩個維度（例如發起活動），總 xp 只加一次。
    for (const axis of [].concat(award.gift || [])) entry.gifts[axis] += award.xp;
    entry.xp += award.xp;
    if (award.date >= since) entry.recent += award.xp;
  }
  return board;
}

export async function xpBoard(env, members) {
  const [replies, posts, quests, logs, series, weeks, events] = await Promise.all([
    replyPages(env),
    queryAll(env, DB.events, { filter: { property: 'Name', title: { starts_with: 'voyage:post:public:' } } }),
    queryAll(env, DB.quests, {}),
    queryAll(env, DB.logs, {}),
    queryAll(env, DB.series, {}),
    weekRows(env),
    queryAll(env, DB.events, { filter: { or: ['團契活動', '團契內容'].map(tag => ({ property: 'Tags', select: { equals: tag } })) } }),
  ]);
  return buildBoard({ replies, posts, logs, quests, members, series, weeks, events, ownerKey: ownerProperty(env) });
}

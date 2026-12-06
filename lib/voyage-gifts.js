import { DB, P, id, notion, queryAll } from './notion.js';

export const GIFT_AXES = Object.freeze(['prayer', 'care', 'mobilizing', 'service', 'teaching']);

const pointValues = { prayer: 10, care: 10, teaching: 10 };
const dayInTaipei = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short' });
const replyName = /^voyage:reply:(event|feed|series):([a-f0-9]{32}(?:\.[1-5])?):([a-f0-9]{32}):/;

function readAward(page) {
  try {
    const row = JSON.parse(P.text(page, '備註'));
    const match = replyName.exec(P.title(page, 'Name'));
    const date = Date.parse(page.created_time || P.date(page, 'Created'));
    if (!match || row.owner !== match[3] || !Object.hasOwn(pointValues, row.gift) ||
        typeof row.body !== 'string' || !row.body.trim() || !Number.isFinite(date)) return null;
    return { id: id(page), owner: row.owner, thread: match[1] + ':' + match[2], gift: row.gift, date };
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
// 任務角色（陪伴者…）對應到五種恩賜；Notion「任務」的「恩賜維度」欄有填時以該欄為準。
const roleToAxis = { 陪伴者: 'care', 引導者: 'teaching', 行動者: 'service', 創作者: 'service', 連結者: 'mobilizing', 倡議者: 'mobilizing' };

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

export function taskAxis(quest) {
  const label = P.select(quest, '恩賜維度');
  if (label && labelToAxis[label]) return labelToAxis[label];
  for (const role of P.multi(quest, '角色')) if (roleToAxis[role]) return roleToAxis[role];
  return null;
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

// 每位成員：gifts（五軸）、xp（累計總分）、recent（近 90 天的回應＋任務 xp，用來排序）。
export function buildBoard({ replies, logs, quests, members, now = Date.now() }) {
  const since = now - RECENT_DAYS * 86400000;
  const board = new Map();
  const slot = owner => {
    if (!board.has(owner)) board.set(owner, { gifts: emptyGifts(), xp: 0, recent: 0 });
    return board.get(owner);
  };
  for (const member of members) slot(id(member)).xp += profileBonus(member);
  for (const award of [...replyAwards(replies), ...taskAwards(logs, quests)]) {
    const entry = slot(award.owner);
    if (award.gift) entry.gifts[award.gift] += award.xp;
    entry.xp += award.xp;
    if (award.date >= since) entry.recent += award.xp;
  }
  return board;
}

export async function xpBoard(env, members) {
  const [replies, quests, logs] = await Promise.all([
    replyPages(env),
    queryAll(env, DB.quests, {}),
    queryAll(env, DB.logs, { filter: { property: '任務', relation: { is_not_empty: true } } }),
  ]);
  return buildBoard({ replies, logs, quests, members });
}

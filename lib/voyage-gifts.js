import { DB, P, id, notion } from './notion.js';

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

export function tallyGifts(pages) {
  const scores = new Map();
  const seen = new Set();
  const counts = new Map();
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
    const score = scores.get(entry.owner) || emptyGifts();
    score[entry.gift] += pointValues[entry.gift];
    scores.set(entry.owner, score);
  }
  return scores;
}

export const giftTotal = scores => GIFT_AXES.reduce((total, axis) => total + (Number(scores?.[axis]) || 0), 0);

export function emptyGifts() {
  return Object.fromEntries(GIFT_AXES.map(axis => [axis, 0]));
}

export async function giftScores(env) {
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
  return tallyGifts(pages);
}

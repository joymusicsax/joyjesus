// 聚會提醒：把某一天（或最近一場）的聚會做成 LINE 大卡片，給 Make 推播或回覆到群組
import { DB, P, id, queryAll, todayTW, nowTW } from './notion.js';
import { eventRegion, readEventBlocks } from './voyage-events.js';
import { listSeries } from './voyage-series.js';
import { parseTimes } from './time.js';
import { lineFlexMessage, shareBlocks } from '../public/voyage/modules/line-flex.js';

const MINI_APP = 'https://miniapp.line.me/2012557389-Jfp3TUw4';
const MAX_MESSAGES = 5;   // LINE 一次推播最多 5 則

const dayFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'long', timeZone: 'Asia/Taipei' });
const weekdayFormat = new Intl.DateTimeFormat('zh-TW', { weekday: 'short', timeZone: 'Asia/Taipei' });

export const nextDay = (date) => {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};

const link = (param, value, action) => MINI_APP + '?' + new URLSearchParams({ [param]: value, ...(action ? { action } : {}) });
const meeting = (value) => /^https?:\/\/[^\s]+$/.test(value || '') && value.length <= 1000 ? value : '';

// startsAt 有時間就用它，只有日期時從文字（備註、系列的聚會時間）找；都沒有就是整天
function startTime(startsAt, text) {
  if ((startsAt || '').length > 10) {
    return new Date(Date.parse(startsAt) + 8 * 3600e3).toISOString().slice(11, 16);
  }
  const times = parseTimes((startsAt || '').slice(0, 10), text);
  return times.allDay ? '' : times.start.slice(11, 16);
}

// 結束時刻（YYYY-MM-DDTHH:MM，台北）：文字寫了起訖就用它，只有開始時間算 2 小時，都沒有就到當天最後
function endTime(day, time, text) {
  if (!time) return day + 'T23:59';
  const times = parseTimes(day, text);
  const end = !times.allDay && times.start.slice(11, 16) === time ? times.end : parseTimes(day, time).end;
  return end.slice(0, 16);
}

const longDate = (date, time) => {
  const day = new Date(date + 'T00:00:00+08:00');
  return `${dayFormat.format(day)}（${weekdayFormat.format(day)}）${time ? ' ' + time : ''}`;
};

// when：today／tomorrow = 那一天的每一場；next = 最近一場還沒結束的（群組打關鍵字時回覆）
export async function meetingReminders(env, origin, when) {
  const today = todayTW();
  const tomorrow = nextDay(today);
  const next = when === 'next';
  const date = when === 'tomorrow' ? tomorrow : today;
  const labelFor = (day) => day === today ? '今天的聚會' : day === tomorrow ? '明天的聚會' : '下一場聚會';
  // 只有網站自己存的封面才放進卡片（Notion 直接上傳的圖片網址一小時就失效）
  const image = (url) => typeof url === 'string' && url.startsWith(origin + '/api/voyage/cover?') ? url : '';

  const [rows, series] = await Promise.all([
    queryAll(env, DB.events, { filter: { and: [
      { property: 'Created', date: { on_or_after: today } },
      { or: [
        { property: 'Tags', select: { equals: '團契內容' } },
        { property: 'Tags', select: { equals: '團契活動' } },
      ] },
      { property: '系列', relation: { is_empty: true } },
    ] } }),
    listSeries(env),
  ]);

  const found = [];
  for (const page of rows) {
    const startsAt = P.date(page, 'Created') || '';
    const note = P.text(page, '備註');
    const time = startTime(startsAt, note);
    // 帶時間的日期換成台北的日曆日再比對
    const day = startsAt.length > 10 ? new Date(Date.parse(startsAt) + 8 * 3600e3).toISOString().slice(0, 10) : startsAt;
    if (!next && day !== date) continue;
    found.push({ page, day, time, note });
  }
  const weeks = series.flatMap((entry) => entry.weeks.filter((week) => next || week.date === date)
    .map((week) => ({ entry, week, day: week.date, time: startTime(week.date, entry.time), note: entry.time })));

  // 當天只提醒還沒開始的聚會；最近一場則是進行中的也算
  const now = nowTW().slice(0, 16);
  const upcoming = ({ day, time, note }) => next
    ? endTime(day, time, note) > now
    : when === 'tomorrow' || !time || time > now.slice(11);
  let chosen = [...found, ...weeks].filter(upcoming)
    .sort((first, second) => (first.day + first.time).localeCompare(second.day + second.time));
  if (next) chosen = chosen.slice(0, 1);

  const cards = await Promise.all([
    ...chosen.filter(({ page }) => page).map(async ({ page, day, time, note }) => {
      const label = labelFor(day);
      const region = eventRegion(page);
      // 前一天的提醒不放會議連結，當天才放
      const join = when === 'tomorrow' ? '' : meeting(page.properties['網址']?.url || P.text(page, '網址'));
      const blocks = await readEventBlocks(env, id(page)).catch(() => []);
      return { day, time, title: P.title(page, 'Name'), card: {
        label, wide: true,
        title: P.title(page, 'Name'),
        image: image(page.cover?.external?.url),
        meta: [longDate(day, time), region === '其他' ? '' : region].filter(Boolean).join('・'),
        body: note.replace(/^【地區：[^】]+】/, '').trim().slice(0, 120),
        blocks: shareBlocks(blocks),
        buttons: [
          ...(join ? [{ label: '點擊加入線上聚會', uri: join }] : []),
          { label: '我要參加', uri: link('event', id(page), 'join') },
          { label: '查看聚會討論', uri: link('event', id(page)) },
        ],
      } };
    }),
    ...chosen.filter(({ week }) => week).map(({ entry, week, day, time }) => {
      const label = labelFor(day);
      const title = week.topic || '第 ' + week.n + ' 週';
      const join = when === 'tomorrow' ? '' : meeting(entry.meetingUrl);
      return { day, time, title, card: {
        label, wide: true, title,
        image: image(week.cover || entry.visual),
        meta: longDate(week.date, time) + '・' + entry.name,
        body: entry.subtitle || '',
        blocks: [],
        buttons: [
          ...(join ? [{ label: '點擊加入線上聚會', uri: join }] : []),
          { label: '我要參加', uri: link('series', entry.id + '.' + week.n, 'join') },
          { label: '查看聚會討論', uri: link('series', entry.id + '.' + week.n) },
        ],
      } };
    }),
  ]);
  cards.sort((first, second) => first.time.localeCompare(second.time));

  const messages = cards.slice(0, MAX_MESSAGES).map(({ title, card }) => ({
    ...lineFlexMessage(card),
    altText: `${card.label}｜${title}`.slice(0, 400),
  }));
  return { date: next ? cards[0]?.day || '' : date, count: messages.length, titles: cards.slice(0, MAX_MESSAGES).map(({ title }) => title), messages };
}

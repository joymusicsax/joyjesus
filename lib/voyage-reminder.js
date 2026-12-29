// 聚會提醒：把某一天的聚會做成 LINE 大卡片，給 Make 推播到群組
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

const link = (param, value) => MINI_APP + '?' + new URLSearchParams({ [param]: value });
const meeting = (value) => /^https?:\/\/[^\s]+$/.test(value || '') && value.length <= 1000 ? value : '';

// startsAt 有時間就用它，只有日期時從文字（備註、系列的聚會時間）找；都沒有就是整天
function startTime(startsAt, text) {
  if ((startsAt || '').length > 10) {
    return new Date(Date.parse(startsAt) + 8 * 3600e3).toISOString().slice(11, 16);
  }
  const times = parseTimes((startsAt || '').slice(0, 10), text);
  return times.allDay ? '' : times.start.slice(11, 16);
}

const longDate = (date, time) => {
  const day = new Date(date + 'T00:00:00+08:00');
  return `${dayFormat.format(day)}（${weekdayFormat.format(day)}）${time ? ' ' + time : ''}`;
};

export async function meetingReminders(env, origin, when) {
  const today = todayTW();
  const date = when === 'tomorrow' ? nextDay(today) : today;
  const label = when === 'tomorrow' ? '明天的聚會' : '今天的聚會';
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
    if (day !== date) continue;
    found.push({ page, day, time, note });
  }
  const weeks = series.flatMap((entry) => entry.weeks.filter((week) => week.date === date)
    .map((week) => ({ entry, week, time: startTime(week.date, entry.time) })));

  // 當天只提醒還沒開始的聚會
  const now = nowTW().slice(11, 16);
  const upcoming = ({ time }) => when === 'tomorrow' || !time || time > now;

  const cards = await Promise.all([
    ...found.filter(upcoming).map(async ({ page, day, time, note }) => {
      const region = eventRegion(page);
      const join = meeting(page.properties['網址']?.url || P.text(page, '網址'));
      const blocks = await readEventBlocks(env, id(page)).catch(() => []);
      return { time, title: P.title(page, 'Name'), card: {
        label, wide: true,
        title: P.title(page, 'Name'),
        image: image(page.cover?.external?.url),
        meta: [longDate(day, time), region === '其他' ? '' : region].filter(Boolean).join('・'),
        body: note.replace(/^【地區：[^】]+】/, '').trim().slice(0, 120),
        blocks: shareBlocks(blocks),
        buttons: [
          ...(join ? [{ label: '點擊加入線上聚會', uri: join }] : []),
          { label: '查看聚會', uri: link('event', id(page)) },
        ],
      } };
    }),
    ...weeks.filter(upcoming).map(({ entry, week, time }) => {
      const title = week.topic || '第 ' + week.n + ' 週';
      return { time, title, card: {
        label, wide: true, title,
        image: image(week.cover || entry.visual),
        meta: longDate(week.date, time) + '・' + entry.name,
        body: entry.subtitle || '',
        blocks: [],
        buttons: [{ label: '查看聚會', uri: link('series', entry.id + '.' + week.n) }],
      } };
    }),
  ]);
  cards.sort((first, second) => first.time.localeCompare(second.time));

  const messages = cards.slice(0, MAX_MESSAGES).map(({ title, card }) => ({
    ...lineFlexMessage(card),
    altText: `${label}｜${title}`.slice(0, 400),
  }));
  return { date, count: messages.length, titles: cards.slice(0, MAX_MESSAGES).map(({ title }) => title), messages };
}

import { DB, HttpError, notion, queryAll, readAllSeries, readSeriesPage, todayTW } from './notion.js';
import { readPage } from './voyage-guide.js';

// 近期團契聚會：所有還沒結束的系列，每一週一張卡片（封面：該週自己的圖，沒有就用系列的圖）
export async function listSeries(env) {
  const pages = await queryAll(env, DB.series, {
    sorts: [{ timestamp: 'created_time', direction: 'descending' }],
  });
  const today = todayTW();
  return (await readAllSeries(env, pages)).map(({ id, name, subtitle, visual, current, time, meetingUrl, weeks }) => ({
    id, name, subtitle, visual, current, time, meetingUrl,
    weeks: weeks.filter(week => week.date >= today).map(({ n, date, topic, cover, eventId }) => ({ n, date, topic, cover: cover || null, eventId: eventId || null })),
  })).filter(series => series.name && series.weeks.length)
    .sort((first, second) => first.weeks[0].date.localeCompare(second.weeks[0].date) || Number(second.current) - Number(first.current));
}

export async function seriesWeek(env, threadId) {
  const match = /^([a-f0-9]{32})\.([1-5])$/.exec(threadId || '');
  if (!match) throw new HttpError(400, '找不到這週的團契聚會。');
  const page = await notion(env, 'pages/' + match[1], null, 'GET');
  if (page.parent?.database_id?.replace(/-/g, '') !== DB.series || page.archived || page.in_trash) {
    throw new HttpError(404, '找不到這個系列。');
  }
  const series = await readSeriesPage(env, page);
  const week = series.weeks.find(entry => entry.n === Number(match[2]));
  if (!week) throw new HttpError(404, '這週尚未安排團契聚會。');
  const { speakers, hosts, prayers, ...open } = week;
  return { ...open, series: series.name, visual: series.visual, meetingUrl: series.meetingUrl, lesson: week.lesson || '' };
}

// 參考教案：優先讀該週頁面的內文（編號清單、標題、連結都保留）；頁面沒內容就用「教案」文字欄，一行一段
export async function weekLesson(env, week) {
  if (week.eventId) {
    const blocks = await readPage(env, week.eventId).catch(() => []);
    if (blocks.length) return blocks;
  }
  return (week.lesson || '').split(/\n+/).map(line => line.trim()).filter(Boolean)
    .map(line => ({ type: 'paragraph', content: [{ text: line, href: '', bold: false }] }));
}

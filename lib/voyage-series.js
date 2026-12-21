import { DB, HttpError, P, notion, queryAll, readSeries, todayTW } from './notion.js';

export async function listSeries(env) {
  const pages = await queryAll(env, DB.series, {
    sorts: [{ timestamp: 'created_time', direction: 'descending' }],
  });
  const today = todayTW();
  return pages.map(page => {
    const { id, name, subtitle, visual, current, weeks } = readSeries(page);
    return { id, name, subtitle, visual, current, weeks: weeks.filter(week => week.date >= today) };
  }).filter(series => series.name && series.weeks.length)
    .sort((first, second) => first.weeks[0].date.localeCompare(second.weeks[0].date) || Number(second.current) - Number(first.current))
    .slice(0, 2);
}

export async function seriesWeek(env, threadId) {
  const match = /^([a-f0-9]{32})\.([1-5])$/.exec(threadId || '');
  if (!match) throw new HttpError(400, '找不到這週的團契聚會。');
  const page = await notion(env, 'pages/' + match[1], null, 'GET');
  if (page.parent?.database_id?.replace(/-/g, '') !== DB.series || page.archived || page.in_trash) {
    throw new HttpError(404, '找不到這個系列。');
  }
  const series = readSeries(page);
  const week = series.weeks.find(entry => entry.n === Number(match[2]));
  if (!week) throw new HttpError(404, '這週尚未安排團契聚會。');
  return { ...week, series: series.name, lesson: P.text(page, '第' + week.n + '週教案') };
}

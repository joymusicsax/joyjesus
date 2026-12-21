// 團契系列管理（只有督導可以用）
// GET  /api/series/admin — 最近的系列
// POST /api/series/admin — 新增或更新  body: { id?, name, subtitle, weeks: [{date, topic}], current }
import { DB, notion, queryAll, createPage, updatePage, W, id, handle, json, verifyLine, findMember, readJson, HttpError,
  isSupervisor, readAllSeries, seriesRoster, weekRows, P } from '../../../lib/notion.js';

export async function requireSupervisor(env, request) {
  const user = await verifyLine(env, request);
  const m = await findMember(env, user.userId);
  if (!m || !isSupervisor(m)) throw new HttpError(403, '只有督導可以管理團契系列');
  return m;
}

export const onRequestGet = handle(async ({ env, request }) => {
  await requireSupervisor(env, request);
  const r = await notion(env, `databases/${DB.series}/query`, { sorts: [{ timestamp: 'created_time', direction: 'descending' }], page_size: 12 });
  const series = await readAllSeries(env, r.results);
  // 目前系列附上每次聚會的舉手名單
  await Promise.all(series.filter((x) => x.current).map(async (x) => { x.roster = await seriesRoster(env, x.id); }));
  return json({ series });
});

const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

export const onRequestPost = handle(async ({ env, request }) => {
  await requireSupervisor(env, request);
  const b = await readJson(request);
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) throw new HttpError(400, '請填系列名稱');
  const weeks = (Array.isArray(b.weeks) ? b.weeks : []).filter((w) => okDate(w.date)).slice(0, 5)
    .sort((a, c) => a.date.localeCompare(c.date));
  if (weeks.length < 1) throw new HttpError(400, '請至少填一個聚會日期');

  const props = {
    '系列名稱': W.title(name),
    '副標': String(b.subtitle || '').trim() ? W.text(String(b.subtitle).trim().slice(0, 120)) : { rich_text: [] },
    '目前系列': W.check(!!b.current),
    '聚會時間': String(b.time || '').trim() ? W.text(String(b.time).trim().slice(0, 40)) : { rich_text: [] },
    '會議連結': { url: /^https:\/\//.test(String(b.meetingUrl || '').trim()) ? String(b.meetingUrl).trim() : null },
  };
  let pageId = b.id && /^[0-9a-f]{32}$/.test(String(b.id).replace(/-/g, '')) ? String(b.id).replace(/-/g, '') : null;
  if (pageId) {
    const pg = await notion(env, 'pages/' + pageId, null, 'GET');
    if ((pg.parent?.database_id || '').replace(/-/g, '') !== DB.series) throw new HttpError(400, '找不到這個系列');
    await updatePage(env, pageId, props);
  } else {
    pageId = id(await createPage(env, DB.series, props));
  }
  await saveWeeks(env, pageId, name, weeks);
  // 只能有一個「目前系列」
  if (b.current) {
    const others = await queryAll(env, DB.series, { filter: { property: '目前系列', checkbox: { equals: true } } });
    await Promise.all(others.filter((o) => id(o) !== pageId).map((o) => updatePage(env, id(o), { '目前系列': W.check(false) })));
  }
  return json({ ok: true, id: pageId });
});

// 每一週是「團契內容」裡的一列：已經有的週次更新日期與主題，新的週次建立，拿掉的週次封存
export async function saveWeeks(env, seriesId, seriesName, weeks) {
  const existing = new Map((await weekRows(env, seriesId)).map((row) => [P.num(row, '週次'), row]));
  for (let n = 1; n <= 5; n++) {
    const w = weeks[n - 1];
    const row = existing.get(n);
    if (!w) {
      if (row) await notion(env, 'pages/' + id(row), { archived: true }, 'PATCH');
      continue;
    }
    const topic = String(w.topic || '').trim().slice(0, 80);
    const fields = { Name: W.title(topic || `${seriesName} 第${n}週`), Created: W.date(w.date) };
    // 日期沒變就不動它，才不會把 Notion 上填的聚會時間洗掉
    if (row && (P.date(row, 'Created') || '').slice(0, 10) === w.date) delete fields.Created;
    if (row) await updatePage(env, id(row), fields);
    else await createPage(env, DB.events, { ...fields, Tags: W.select('團契內容'), '聚會形式': W.select('線上'), '系列': W.rel([seriesId]), '週次': W.num(n) });
  }
}

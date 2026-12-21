import { DB, W, notion, handle, json, verifyLine, findMember, readJson, HttpError, id } from '../../../lib/notion.js';
import { REGIONS, regionOption, ownerProperty } from '../../../lib/voyage-events.js';
import { claimCover } from '../../../lib/voyage-cover.js';

function text(value, limit) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const parsed = new Date(value + ':00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 16) === value;
}

function paragraph(content, link) {
  return { type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content, ...(link ? { link: { url: link } } : {}) } }] } };
}

export const onRequestPost = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  const member = await findMember(env, user.userId);
  if (!member) throw new HttpError(403, '請先完成登船再發起活動。');
  const body = await readJson(request);
  const title = text(body?.title, 80), place = text(body?.place, 300), notes = text(body?.notes, 1500);
  const { date, region, mode } = body || {};
  if (!title || !place || !notes || !validDate(date) || !REGIONS.includes(region) || !['simple', 'advanced'].includes(mode)) {
    throw new HttpError(400, '請填寫活動名稱、日期、地點、地區與介紹。');
  }
  const service = body.category === 'service';
  const children = [paragraph('地點｜' + place), paragraph(notes)];
  const fields = {};
  if (service) {
    const target = text(body.serviceFor, 80);
    const work = text(body.serviceWork, 500);
    if (!target || !work) throw new HttpError(400, '請填寫服務對象與需要協助的內容。');
    children.push(paragraph('服務對象｜' + target), paragraph('服務內容｜' + work));
    fields['服務對象'] = W.text(target);
    fields['服務內容'] = W.text(work);
  }
  const quota = text(body.capacity, 8);
  if (quota) {
    if (!/^\d+$/.test(quota) || Number(quota) < 1 || Number(quota) > 10000) throw new HttpError(400, '人數請填 1 到 10000 的數字。');
    if (mode !== 'advanced') {
      children.push(paragraph('活動名額｜' + Number(quota)));
      fields['人數上限'] = W.num(Number(quota));
    }
  }
  const cover = await claimCover(env, request, body.cover);
  if (mode === 'advanced') {
    const info = text(body.registrationInfo, 1500);
    const url = text(body.registrationUrl, 500);
    const deadline = text(body.deadline, 16);
    const capacity = text(body.capacity, 8);
    let registrationUrl;
    try { registrationUrl = new URL(url); } catch {}
    if (!info || registrationUrl?.protocol !== 'https:' ||
      (deadline && (!validDate(deadline) || deadline > date)) ||
      (capacity && (!/^\d+$/.test(capacity) || Number(capacity) < 1 || Number(capacity) > 10000))) {
      throw new HttpError(400, '請確認 HTTPS 報名表連結、截止時間、名額與報名說明。');
    }
    children.push(paragraph('報名說明｜' + info), paragraph('開啟報名表', registrationUrl.href));
    if (deadline) children.push(paragraph('報名截止｜' + deadline.replace('T', ' ') + '（台灣時間）'));
    if (capacity) children.push(paragraph('活動名額｜' + Number(capacity)));
    fields['報名連結'] = { url: registrationUrl.href };
    fields['報名說明'] = W.text(info);
    if (deadline) fields['報名截止'] = W.datetime(deadline + ':00+08:00');
    if (capacity) fields['人數上限'] = W.num(Number(capacity));
  }
  const pg = await notion(env, 'pages', {
    parent: { database_id: DB.events },
    properties: {
      [ownerProperty(env)]: W.rel([id(member)]),
      '地區': W.select(regionOption(region)), '地點': W.text(place), '類別': W.select(service ? '服務' : '活動'),
      ...fields,
      Name: W.title(title), Created: W.datetime(date + ':00+08:00'), Tags: W.select('團契活動'),
      '聚會形式': W.select(region === '線上' ? '線上' : region === '其他' ? '其他' : '實體'),
      '備註': W.text('【地區：' + region + '】' + (service ? '服務｜' : '') + date.slice(11) + '・' + place),
    },
    ...(cover ? { cover: { type: 'external', external: { url: cover } } } : {}),
    children,
  });
  return json({ id: id(pg) }, 201);
});

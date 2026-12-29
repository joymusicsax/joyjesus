import { isEvent } from '../../lib/voyage-community.js';
// GET /api/event?id=<聚會 id> — 聚會詳情（需要 LINE 登入）：Notion 欄位＋頁面內文
// 不回傳「密碼」等敏感欄位。
import { notion, P, handle, json, verifyLine, findMember, HttpError } from '../../lib/notion.js';
import { canEditCover } from '../../lib/voyage-cover.js';
import { eventRegion, readEventBlocks } from '../../lib/voyage-events.js';
import { parseTimes } from '../../lib/time.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  const pid = (new URL(request.url).searchParams.get('id') || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(pid)) throw new HttpError(400, '找不到這場聚會');
  const pg = await notion(env, 'pages/' + pid, null, 'GET');
  if (!isEvent(pg)) throw new HttpError(404, '找不到這場聚會');

  const blocks = await readEventBlocks(env, pid);
  const startsAt = P.date(pg, 'Created');
  const date = (startsAt || '').slice(0, 10);
  const note = P.text(pg, '備註');
  return json({
    id: pid,
    title: P.title(pg, 'Name'),
    date,
    startsAt,
    region: eventRegion(pg),
    times: parseTimes(date, note),
    note,
    type: P.select(pg, 'Tags'),
    kind: P.select(pg, '聚會形式'),
    speaker: P.text(pg, '主講') || P.select(pg, '主講') || '',
    host: P.text(pg, '主持') || P.select(pg, '主持') || '',
    link: pg.properties['網址']?.url || P.text(pg, '網址') || null,
    cover: pg.cover ? (pg.cover.file?.url || pg.cover.external?.url) : null,
    blocks,
    canEditCover: canEditCover(env, await findMember(env, user.userId), 'event', pg),
  });
});

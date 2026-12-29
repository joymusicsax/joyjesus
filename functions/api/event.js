import { isEvent } from '../../lib/voyage-community.js';
// GET /api/event?id=<聚會 id> — 聚會詳情（需要 LINE 登入）：Notion 欄位＋頁面內文
// 不回傳「密碼」等敏感欄位。
import { notion, P, handle, json, verifyLine, findMember, HttpError } from '../../lib/notion.js';
import { canEditCover } from '../../lib/voyage-cover.js';
import { eventRegion } from '../../lib/voyage-events.js';
import { parseTimes } from '../../lib/time.js';

const plain = (rt) => (rt || []).map((t) => t.plain_text).join('');

export const onRequestGet = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  const pid = (new URL(request.url).searchParams.get('id') || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(pid)) throw new HttpError(400, '找不到這場聚會');
  const pg = await notion(env, 'pages/' + pid, null, 'GET');
  if (!isEvent(pg)) throw new HttpError(404, '找不到這場聚會');

  // 頁面內文：段落、標題、清單、引言、圖片
  const blocks = [];
  let cursor;
  do {
    const options = new URLSearchParams({ page_size: '100' });
    if (cursor) options.set('start_cursor', cursor);
    const r = await notion(env, `blocks/${pid}/children?${options}`, null, 'GET');
    for (const b of r.results) {
      const v = b[b.type] || {};
      if (['paragraph', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item', 'quote', 'callout', 'to_do'].includes(b.type)) {
        let text = plain(v.rich_text);
        // 引言框（callout）與引言的內文多半寫在子區塊，一起讀進來
        if (b.has_children && (b.type === 'callout' || b.type === 'quote')) {
          const inner = await notion(env, `blocks/${b.id}/children?page_size=100`, null, 'GET');
          text = [text, ...inner.results.map((child) => plain(child[child.type]?.rich_text))].filter((part) => part.trim()).join('\n\n');
        }
        if (text.trim()) blocks.push({ type: b.type, text, link: (v.rich_text || []).map((t) => t.href).find(Boolean) || null,
          ...(v.icon?.emoji ? { icon: v.icon.emoji } : {}) });
      } else if (b.type === 'image') {
        const url = v.file?.url || v.external?.url; if (url) blocks.push({ type: 'image', url });
      } else if (b.type === 'divider') blocks.push({ type: 'divider' });
    }
    cursor = r.has_more ? r.next_cursor : undefined;
  } while (cursor && blocks.length < 500);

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

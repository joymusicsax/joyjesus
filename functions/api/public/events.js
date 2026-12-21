// GET /api/public/events — 近期聚會（官網「近期活動」與 LIFF「聚會消息」共用）
import { DB, queryAll, P, id, handle, json, todayTW } from '../../../lib/notion.js';

import { eventRegion, inferEventRegion } from '../../../lib/voyage-events.js';

import { readLegacyPublic } from '../../../lib/voyage-public.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const legacy = await readLegacyPublic(env, request, 'events');
  if (legacy) return json({ events: legacy.events.map(event => ({
    ...event, region: event.region || inferEventRegion(event.kind, event.note || ''),
  })) }, 200, 120);
  const rows = await queryAll(env, DB.events, {
    filter: {
      and: [
        { property: 'Created', date: { on_or_after: todayTW() } },
        { or: [
          { property: 'Tags', select: { equals: '團契內容' } },
          { property: 'Tags', select: { equals: '團契活動' } },
        ] },
        // 團契系列的每一週（系列欄有值）顯示在「線上團契主題討論」，不出現在行事曆
        { property: '系列', relation: { is_empty: true } },
      ],
    },
    sorts: [{ property: 'Created', direction: 'ascending' }],
  });
  const events = rows.map((pg) => ({
    id: id(pg),
    title: P.title(pg, 'Name'),
    date: P.date(pg, 'Created'),
    region: eventRegion(pg),
    ...(P.select(pg, '類別') === '服務' || P.text(pg, '備註').includes('】服務｜') ? { category: 'service' } : {}),
    kind: P.select(pg, '聚會形式'),        // 線上／實體／其他／null
    type: P.select(pg, 'Tags'),            // 團契內容／團契活動
    featured: P.check(pg, '顯示在下一站'),
    cover: pg.cover ? (pg.cover.external?.url || pg.cover.file?.url || null) : null,
    link: pg.properties['網址']?.url || P.text(pg, '網址') || null,
    note: P.text(pg, '備註'),            // 時間・地點等，例如「21:00–22:30・地點請見 LINE 群組公告」
  }));
  return json({ events }, 200, 300);
});

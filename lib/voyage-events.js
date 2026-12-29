import { P, PLACES, notion } from './notion.js';

export const REGIONS = ['北', '中', '南', '東', '線上', '其他'];

// Notion「團契內容」的「地區」欄選項（北部、中部…）。
export const regionOption = region => ['北', '中', '南', '東'].includes(region) ? region + '部' : region;

// 活動發起人的關聯欄名稱。預設「發起人」；需要時可用環境變數 VOYAGE_EVENT_OWNER_PROPERTY 覆寫。
export const ownerProperty = env => env.VOYAGE_EVENT_OWNER_PROPERTY || '發起人';

export function eventRegion(page) {
  const note = P.text(page, '備註');
  for (const value of [P.select(page, '地區'), ...P.multi(page, '地區'), note.match(/^【地區：([^】]+)】/)?.[1]]) {
    const region = value?.replace(/部$/, '');
    if (REGIONS.includes(region)) return region;
  }
  return inferEventRegion(P.select(page, '聚會形式'), P.text(page, '地點') + ' ' + note);
}

export function inferEventRegion(kind, location) {
  if (kind === '線上') return '線上';
  location = location.replace(/臺/g, '台');
  for (const region of REGIONS.slice(0, 4)) {
    if (PLACES[region + '部'].some(city => location.includes(city))) return region;
  }
  return '其他';
}

const plain = (rt) => (rt || []).map((t) => t.plain_text).join('');

export async function readEventBlocks(env, pid) {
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
  return blocks;
}

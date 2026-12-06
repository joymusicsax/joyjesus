import { P, PLACES } from './notion.js';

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

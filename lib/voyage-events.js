import { P, PLACES } from './notion.js';

export const REGIONS = ['北', '中', '南', '東', '線上', '其他'];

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

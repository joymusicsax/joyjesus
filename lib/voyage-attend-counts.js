// 聚會消息卡片的「N 人要參加」：統計還沒到的聚會日、「舉手參加」且沒被退回的完成紀錄
import { DB, P, id, queryAll, todayTW } from './notion.js';

// 回傳 { counts: { <活動id>: n, '<系列id>.<日期>': n } }
export async function attendCounts(env) {
  const logs = await queryAll(env, DB.logs, { filter: { and: [
    { property: '紀錄方式', select: { equals: '舉手參加' } },
    { property: '系列聚會日', date: { on_or_after: todayTW() } },
  ] } });
  const counts = {};
  for (const log of logs) {
    if (log.archived || P.select(log, '確認狀態') === '退回') continue;
    const [event] = P.rel(log, '聚會');
    const [series] = P.rel(log, '系列');
    const day = (P.date(log, '系列聚會日') || '').slice(0, 10);
    const key = event || (series && day ? series + '.' + day : '');
    if (key) counts[key] = (counts[key] || 0) + 1;
  }
  return { counts };
}

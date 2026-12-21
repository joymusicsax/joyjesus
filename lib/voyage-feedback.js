// 意見留言：成員在航海日誌送出的意見，寫進 Notion「💬 意見留言」資料庫，由歡歡閱讀、標記處理進度
import { DB, HttpError, P, W, boatMap, boatOf, createPage, notion } from './notion.js';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const MAX = 1000;
const DAILY = 5;

export async function sendFeedback(env, me, input) {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > MAX || !uuid.test(input.operationId || '')) throw new HttpError(400, '意見請填 1 到 ' + MAX + ' 字。');
  const operation = input.operationId.toLowerCase();
  // 同一次送出重試時不重複建立
  const same = await notion(env, 'databases/' + DB.feedback + '/query', {
    filter: { property: '操作代碼', rich_text: { equals: operation } }, page_size: 1,
  });
  if (same.results.length) return { sent: true, remaining: null };
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const recent = await notion(env, 'databases/' + DB.feedback + '/query', {
    filter: { and: [
      { property: '成員ID', rich_text: { equals: me.id } },
      { timestamp: 'created_time', created_time: { on_or_after: since } },
    ] }, page_size: DAILY,
  });
  if (recent.results.length >= DAILY) throw new HttpError(429, '今天已經送出 ' + DAILY + ' 則意見，明天再寫吧。');
  const boats = await boatMap(env);
  const boat = boatOf(me.member, boats);
  const boatName = boat && boats.byId[boat] ? P.title(boats.byId[boat], '船名') : '';
  const chars = Array.from(text);
  await createPage(env, DB.feedback, {
    '摘要': W.title(chars.slice(0, 30).join('') + (chars.length > 30 ? '…' : '')),
    '內容': { rich_text: text.match(/[\s\S]{1,1900}/g).map(content => ({ text: { content } })) },
    '留言者': W.text(me.name),
    '小船': W.text(boatName),
    '成員ID': W.text(me.id),
    '操作代碼': W.text(operation),
    '狀態': W.select('新收到'),
  });
  return { sent: true, remaining: DAILY - recent.results.length - 1 };
}

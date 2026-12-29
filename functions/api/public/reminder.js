// GET /api/public/reminder?day=today|tomorrow|next — 聚會大卡片，給 Make 送到 LINE 群組
// today／tomorrow 是那一天的每一場；next 是最近一場還沒結束的，給群組關鍵字回覆用，沒有聚會時改回一句文字。
// 回傳 { date, count, titles, messages, payload }。
// payload 是 messages 的 JSON 字串，Make 直接放進推播內容的 "messages" 就好，不用自己處理換行與引號。
import { HttpError, handle, json } from '../../../lib/notion.js';
import { meetingReminders } from '../../../lib/voyage-reminder.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const url = new URL(request.url);
  const day = url.searchParams.get('day');
  if (!['today', 'tomorrow', 'next'].includes(day)) throw new HttpError(400, 'day 要是 today、tomorrow 或 next');
  const result = await meetingReminders(env, url.origin, day);
  if (day === 'next' && !result.count) result.messages = [{ type: 'text', text: '目前還沒有排定的聚會，之後再來看看 🙏' }];
  return json({ ...result, payload: JSON.stringify(result.messages) }, 200, 60);
});

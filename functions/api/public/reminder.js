// GET /api/public/reminder?day=today|tomorrow — 那一天的聚會提醒大卡片，給 Make 推播到 LINE 群組
// 回傳 { date, count, titles, messages, payload }。
// payload 是 messages 的 JSON 字串，Make 直接放進推播內容的 "messages" 就好，不用自己處理換行與引號。
import { HttpError, handle, json } from '../../../lib/notion.js';
import { meetingReminders } from '../../../lib/voyage-reminder.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const url = new URL(request.url);
  const day = url.searchParams.get('day');
  if (!['today', 'tomorrow'].includes(day)) throw new HttpError(400, 'day 要是 today 或 tomorrow');
  const result = await meetingReminders(env, url.origin, day);
  return json({ ...result, payload: JSON.stringify(result.messages) }, 200, 60);
});

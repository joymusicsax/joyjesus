// POST /api/voyage/cron/attendance — 聚會當天晚上 8:30（台北時間）彙整報名名單，通知各小船船長與督導。
// 由 GitHub Actions 排程呼叫（.github/workflows/attendance-digest.yml），需帶 X-Cron-Secret，
// 對應 Cloudflare Pages 的環境變數 VOYAGE_CRON_SECRET。
import { HttpError, handle, json } from '../../../../lib/notion.js';
import { dailyAttendanceDigest } from '../../../../lib/voyage-mail.js';

function sameSecret(given, expected) {
  if (typeof given !== 'string' || !expected || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export const onRequestPost = handle(async ({ env, request }) => {
  if (!env.VOYAGE_CRON_SECRET) throw new HttpError(503, '尚未設定排程密鑰。');
  if (!sameSecret(request.headers.get('x-cron-secret'), env.VOYAGE_CRON_SECRET)) throw new HttpError(401, '不允許。');
  return json(await dailyAttendanceDigest(env));
});

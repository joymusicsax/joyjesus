import { HttpError } from './notion.js';

// The preview can display the same already-public data without sharing production credentials.
export async function readLegacyPublic(env, request, file) {
  const host = new URL(request.url).hostname;
  if (env.NOTION_TOKEN || host !== 'voyage-redesign.joyjesus-web.pages.dev') return null;
  if (!['events', 'videos', 'content'].includes(file)) throw new HttpError(404, '找不到資料。');
  const response = await fetch('https://joyjesus-web.pages.dev/api/public/' + file, {
    headers: { Accept: 'application/json' },
    redirect: 'manual',
  });
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new HttpError(502, '目前無法載入原有公開資料。');
  }
  return response.json();
}

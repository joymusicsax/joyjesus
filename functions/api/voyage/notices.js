import { HttpError, handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { listNotices, markNotices, readSettings, saveSettings, unreadCounts } from '../../../lib/voyage-mail.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  if (new URL(request.url).searchParams.has('count')) return json({ unread: await unreadCounts(env, me) });
  const [notices, unread, settings] = await Promise.all([listNotices(env, me), unreadCounts(env, me), readSettings(env, me.id)]);
  return json({ notices, unread, settings });
});

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const input = await readJson(request);
  if (input.action === 'read') return json({ ...(await markNotices(env, me, { id: input.id })), unread: await unreadCounts(env, me) });
  if (input.action === 'readAll') return json({ ...(await markNotices(env, me, { all: true })), unread: await unreadCounts(env, me) });
  if (input.action === 'settings') return json({ settings: await saveSettings(env, me, input) });
  throw new HttpError(400, '不支援這個操作。');
});

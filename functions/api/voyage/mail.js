import { HttpError, handle, json, readJson } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { MAIL_DAILY_LIMIT, MAIL_MAX_CHARS, blockMember, listBlocked, listMail, mailRemaining, openMail, reportMail, sendMail, unblockMember } from '../../../lib/voyage-mail.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const params = new URL(request.url).searchParams;
  if (params.has('info')) {
    return json({ remaining: await mailRemaining(env, me), limit: MAIL_DAILY_LIMIT, maxChars: MAIL_MAX_CHARS, blocked: await listBlocked(env, me) });
  }
  const box = params.get('box') === 'sent' ? 'sent' : 'inbox';
  return json(await listMail(env, me, box, params.get('cursor')));
});

export const onRequestPost = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  const input = await readJson(request);
  switch (input.action) {
    case 'send': return json(await sendMail(env, me, input), 201);
    case 'read': return json(await openMail(env, me, input.id));
    case 'report': return json(await reportMail(env, me, input));
    case 'block': return json(await blockMember(env, me, input.userId));
    case 'unblock': return json(await unblockMember(env, me, input.userId));
    default: throw new HttpError(400, '不支援這個操作。');
  }
});

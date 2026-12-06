import { handle, json } from '../../../lib/notion.js';
import { memberIdentity } from '../../../lib/voyage-community.js';
import { searchMembers } from '../../../lib/voyage-mail.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const me = await memberIdentity(env, request);
  return json(await searchMembers(env, me, new URL(request.url).searchParams.get('q')));
});

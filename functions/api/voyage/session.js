import { findMember, handle, json, verifyLine } from '../../../lib/notion.js';

export const onRequestGet = handle(async ({ env, request }) => {
  const identity = await verifyLine(env, request);
  const member = await findMember(env, identity.userId);
  return json({ registered: Boolean(member), picture: identity.picture });
});

import { P, findMember, handle, json, verifyLine } from '../../../lib/notion.js';

// 基本資料「完成」＝居住地區與自我介紹都有填。興趣、最近在幹嘛是加分項，不算必填。
export function profileOf(member) {
  const place = P.text(member, '居住地區').trim();
  const intro = P.text(member, '自我介紹').trim();
  return {
    complete: Boolean(place && intro),
    nick: P.title(member, '暱稱'),
    place,
    intro,
    interests: P.text(member, '興趣'),
    lately: P.text(member, '最近在幹嘛'),
    scope: P.select(member, '介紹公開範圍') || '全團契',
  };
}

export const onRequestGet = handle(async ({ env, request }) => {
  const identity = await verifyLine(env, request);
  const member = await findMember(env, identity.userId);
  return json({ registered: Boolean(member), picture: identity.picture, ...(member ? { profile: profileOf(member) } : {}) });
});

// POST /api/join — 新朋友做完測驗，按「登上這艘船」
// body: { boat: '恩典漂漂船' | '浪子返航號' | '摩西分海號', place: 縣市或國家（必填，'其他' 時帶 placeOther）, intro?: string, introScope?: '只給船長'|'同船'|'全團契', from?: 'yishuang' }
// 1. 建立成員，先掛在測驗結果那艘船（之後可在 Notion 改）
// 2. 官方帳號推播入口群組邀請給新朋友、新船員通知給該船船長（有設定 LINE_OA_TOKEN 才會發）
// 3. from=yishuang（異雙筷子招募）：名冊「來源」記下來，並通知督導到異雙後台邀請進正式群
import { DB, notion, createPage, updatePage, P, W, id, handle, json, verifyLine, findMember, readJson, nowTW, HttpError,
  boatMap, pushLine, ENTRY_GROUP_URL, ENTRY_GROUP_MSG, parsePlace, completeIntroQuest, cleanEmail,
  isOaFriend, ADD_FRIEND_URL, queryAll } from '../../lib/notion.js';

const BOATS = ['恩典漂漂船', '浪子返航號', '摩西分海號'];
const SCOPES = ['只給船長', '同船', '全團契'];
const SOURCES = new Map([['yishuang', '異雙筷子']]);

export const onRequestPost = handle(async ({ env, request }) => {
  const user = await verifyLine(env, request);
  const { boat, intro, introScope, place, placeOther, nick, email, from } = await readJson(request);
  const mail = cleanEmail(email);
  const nickname = String(nick || '').trim().slice(0, 20) || user.name;
  if (!BOATS.includes(boat)) throw new HttpError(400, '請選擇一艘小船');
  const source = SOURCES.get(from);
  const loc = parsePlace(place, placeOther);
  const scope = SCOPES.includes(introScope) ? introScope : '全團契';
  const introText = String(intro || '').trim().slice(0, 500);

  const exists = await findMember(env, user.userId);
  if (exists) return json({ ok: true, already: true, groupUrl: ENTRY_GROUP_URL, groupMsg: ENTRY_GROUP_MSG });

  if (!(await isOaFriend(env, user.userId))) {
    return json({ error: '請先把「揪喜樂團契」官方帳號加為好友，再按一次登船。', code: 'NEED_FRIEND', addFriendUrl: ADD_FRIEND_URL }, 403);
  }

  const bm = await boatMap(env);
  const boatId = bm.byName[boat];
  const props = {
    '暱稱': W.title(nickname),
    'Email': W.email(mail),
    'LINE userId': W.text(user.userId),
    '圈層': W.select('小船船員'),
    '狀態': W.status('待船長聯繫'),
    '測驗結果': W.select(boat),
    '來源': W.select(source || 'LIFF 測驗'),
    '加入日期': W.datetime(nowTW()),
    '介紹公開範圍': W.select(scope),
    '居住地區': W.text(loc.place),
    '地區': W.select(loc.area),
  };
  if (boatId) props['所屬小船'] = W.rel([boatId]);
  if (introText) props['自我介紹'] = W.text(introText);
  const page = await createPage(env, DB.members, props);

  // 送出自我介紹＝完成第一個任務
  await completeIntroQuest(env, id(page), nickname).catch((e) => console.error(e));

  // 推播：新朋友 → 入口群組邀請
  const sent = await pushLine(env, user.userId, `${ENTRY_GROUP_MSG}\n👉 ${ENTRY_GROUP_URL}`);
  if (sent) await updatePage(env, id(page), { '入口群組': W.check(true) }).catch(() => {});

  // 推播：該船船長 → 新船員通知
  if (boatId) {
    const capIds = P.rel(bm.byId[boatId], '船長');
    await Promise.all(capIds.map(async (cid) => {
      const cap = await notion(env, 'pages/' + cid, null, 'GET').catch(() => null);
      const to = cap && P.text(cap, 'LINE userId');
      if (to) await pushLine(env, to, `⛵ 新船員登上了${boat}：${nickname}\n請到船長甲板看看，並邀請他進小船群組。\nhttps://miniapp.line.me/2012557389-Jfp3TUw4/deck`);
    }));
  }

  // 推播：督導 → 異雙來的人要回異雙後台邀請。人已經登船了，通知失敗不能讓登船失敗
  if (source) {
    try {
      const supervisors = await queryAll(env, DB.members, { filter: { property: '同工角色', multi_select: { contains: '督導' } } });
      await Promise.all(supervisors.map((m) => pushLine(env, P.text(m, 'LINE userId'),
        `🥢 ${source}來的新朋友登船了：${nickname}（${boat}）\n請到異雙後台邀請進正式群。`)));
    } catch (e) { console.error(e); }
  }
  return json({ ok: true, groupUrl: ENTRY_GROUP_URL, groupMsg: ENTRY_GROUP_MSG });
});

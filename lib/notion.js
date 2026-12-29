// Notion 與 LINE 共用工具。只在伺服器端（Cloudflare Pages Functions）執行。
// 需要的環境變數：
//   NOTION_TOKEN     Notion integration 的金鑰（Secret）
//   LINE_CHANNEL_ID  LINE MINI App 頻道的 Channel ID（開發,審核,正式 三個用逗號分隔）
//   LINE_OA_TOKEN    （選用）官方帳號 Messaging API 的 Channel access token（Secret），用來推播登船提醒

// 「航海系統」各資料庫的 ID（不是機密，可以公開）
export const DB = {
  members: '1f4e4ef494314213b65172be67a0b134',   // 🧭 成員名冊
  boats: 'db69135e9b454588a4abd504e3b02a12',     // ⛵ 小船
  quests: 'cfb48240efdc449e8c7667d94dcc470b',    // 🗺️ 任務
  logs: 'dcded645b59e46f186e0cbbcfe7c8195',      // ✅ 完成紀錄
  teams: '436cf12310c043d799b12fd22ef55311',     // 🚤 出航小隊
  blessings: 'cf900b112b084184a3333169bcc18ce9', // 🍾 漂流瓶祝福
  stories: '0605c12446ad4220974c7d1aabbe0b2d',   // 📜 漂流瓶故事投稿
  events: '1743602e1c81800db858f1d3cc62445c',    // 團契內容（既有）
  board: '720cf066176b4bce8f27d37ae8f6b21e',     // 團契留言板（既有）
  replies: '4adfe109bfe24cd197582911fab1cad3',   // 留言回覆（既有）
  series: '7101de5e00e3408eb110a24215b9c21b',    // 🎨 團契系列
  survey: '41a3602e1c8181a2be22f4e0d318b2d1',    // 🧭 船員探索問卷
  videos: '41f3602e1c81817ca95dfb1180aaa6b7',    // 🎬 影片回顧（官網 /videos）
  feedback: '43d3602e1c8181bf9f1be758b9a550bf',  // 💬 意見留言（航海日誌「意見留言」）
};

// 首頁「🪧 xp養成說明書」的 Notion 頁面。歡歡直接在這一頁編輯，網站會即時讀取。
export const DEVOTION_PAGE = '3f23602e1c81802c8be5fc631857bcb2';   // 靈修教練的 AI 指令頁
export const XP_GUIDE_PAGE = '42e3602e1c8181f1b85ae497f05080b8';

// 新朋友登船後先進的「入口群組」
export const ENTRY_GROUP_URL = 'https://line.me/ti/g/ap8W-gETaT';
// 居住地區：台灣依縣市、海外依國家；選「其他」可自填。另外自動歸到「地區」（北中南東離島海外）方便在 Notion 篩選
export const PLACES = {
  北部: ['台北市', '新北市', '基隆市', '桃園市', '新竹市', '新竹縣', '宜蘭縣'],
  中部: ['苗栗縣', '台中市', '彰化縣', '南投縣', '雲林縣'],
  南部: ['嘉義市', '嘉義縣', '台南市', '高雄市', '屏東縣'],
  東部: ['花蓮縣', '台東縣'],
  離島: ['澎湖縣', '金門縣', '連江縣'],
  海外: ['馬來西亞', '香港', '新加坡', '中國', '澳洲', '美國', '加拿大'],
};
// 回傳 { place, area }；不合法就丟錯
export function parsePlace(place, other) {
  if (place === '其他') {
    const t = String(other || '').trim().slice(0, 30);
    if (!t) throw new HttpError(400, '請填寫你住的國家或城市');
    return { place: t, area: '海外' };
  }
  for (const [area, list] of Object.entries(PLACES)) if (list.includes(place)) return { place, area };
  throw new HttpError(400, '請選擇居住地區');
}
// 「寫下你的自我介紹」：送出自我介紹就自動完成
export const INTRO_QUEST_ID = '4153602e1c818106b15bfc5f8d9debd8';
export const ENTRY_GROUP_MSG = '登船邀請：歡迎你加入入口群組，小船的船長會邀請你進入小船群組唷';

const NOTION_VERSION = '2022-06-28';

export async function notion(env, path, body, method = 'POST') {
  if (!env.NOTION_TOKEN) throw new HttpError(500, '伺服器尚未設定 NOTION_TOKEN');
  const res = await fetch('https://api.notion.com/v1/' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + env.NOTION_TOKEN,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(502, 'Notion 回應錯誤：' + (data.message || res.status));
  return data;
}

export async function queryAll(env, dbId, body = {}) {
  let results = [];
  let cursor;
  do {
    const page = await notion(env, `databases/${dbId}/query`, { ...body, start_cursor: cursor, page_size: 100 });
    results = results.concat(page.results);
    cursor = page.has_more ? page.next_cursor : undefined;
  } while (cursor && results.length < 500);
  return results;
}

export const createPage = (env, dbId, properties) =>
  notion(env, 'pages', { parent: { database_id: dbId }, properties });

export const updatePage = (env, pageId, properties) =>
  notion(env, 'pages/' + pageId, { properties }, 'PATCH');

// ---------- 讀取 Notion 屬性 ----------
const plain = (arr) => (arr || []).map((t) => t.plain_text).join('');
export const P = {
  title: (pg, k) => plain(pg.properties[k]?.title),
  text: (pg, k) => plain(pg.properties[k]?.rich_text),
  select: (pg, k) => pg.properties[k]?.select?.name || pg.properties[k]?.status?.name || null,
  multi: (pg, k) => (pg.properties[k]?.multi_select || []).map((o) => o.name),
  rel: (pg, k) => (pg.properties[k]?.relation || []).map((r) => r.id.replace(/-/g, '')),
  date: (pg, k) => pg.properties[k]?.date?.start || null,
  check: (pg, k) => !!pg.properties[k]?.checkbox,
  num: (pg, k) => pg.properties[k]?.number ?? null,
  formula: (pg, k) => {
    const f = pg.properties[k]?.formula;
    return f ? f[f.type] : null;
  },
  rollup: (pg, k) => {
    const r = pg.properties[k]?.rollup;
    return r ? (r.type === 'number' ? r.number : r[r.type]) : null;
  },
};
export const id = (pg) => pg.id.replace(/-/g, '');

// ---------- 寫入 Notion 屬性 ----------
export const W = {
  title: (s) => ({ title: [{ text: { content: String(s).slice(0, 1900) } }] }),
  text: (s) => ({ rich_text: [{ text: { content: String(s).slice(0, 1900) } }] }),
  select: (s) => ({ select: { name: s } }),
  status: (s) => ({ status: { name: s } }),
  date: (s) => ({ date: { start: s } }),
  datetime: (s) => ({ date: { start: s, time_zone: null } }),  // s 含 +08:00，Notion 會存成日期＋時間
  rel: (ids) => ({ relation: ids.map((x) => ({ id: x })) }),
  check: (b) => ({ checkbox: !!b }),
  num: (n) => ({ number: n }),
  email: (e) => ({ email: e || null }),
};
// 檢查 Email 格式（回傳小寫去空白；不合法就丟錯）
export function cleanEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) || e.length > 120) throw new HttpError(400, '請填寫正確的 Email');
  return e;
}

// 台北時間的現在：寫進 Notion 的時間戳記（日期＋時間，+08:00）
export function nowTW() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19) + '+08:00';
}
// 台北時間的今天（YYYY-MM-DD）
export function todayTW() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// ---------- 航海日誌自己的登入碼 ----------
// LINE 的 ID token 只有 1 小時效期。LINE 驗證通過後，替這台裝置產生一組隨機登入碼，不設期限。
// 不能拿會員編號當登入碼：成員名單、分享連結都看得到會員編號，拿到就能冒用別人。
// 要讓某人的裝置全部重新登入：到 Cloudflare KV 刪掉 session:<LINE userId>: 開頭的資料。
const LOGIN_CODE = /^joy1\.([\w-]{1,64})\.([\da-f]{64})$/;
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
// 伺服器只存登入碼的雜湊，看得到儲存內容的人也拿不到登入碼
const codeKey = async (userId, secret) => `session:${userId}:${hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))}`;

export async function issueLoginCode(env, identity) {
  if (!env.VOYAGE_AUDIO) return null;
  const secret = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.VOYAGE_AUDIO.put(await codeKey(identity.userId, secret), JSON.stringify({ name: identity.name, picture: identity.picture, createdAt: nowTW() }));
  return `joy1.${identity.userId}.${secret}`;
}

async function verifyLoginCode(env, userId, secret) {
  const saved = env.VOYAGE_AUDIO && await env.VOYAGE_AUDIO.get(await codeKey(userId, secret), { type: 'json' });
  if (!saved) throw new HttpError(401, 'LINE 登入已過期，請重新開啟');
  return { userId, name: saved.name, picture: saved.picture, viaCode: true };
}

// ---------- LINE 身分驗證 ----------
// 前端送來 liff.getIDToken()，這裡向 LINE 驗證，只相信 LINE 回傳的 userId。
export async function verifyLine(env, request) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw new HttpError(401, '請先用 LINE 登入');
  const code = LOGIN_CODE.exec(token);
  if (code) return verifyLoginCode(env, code[1], code[2]);
  if (!env.LINE_CHANNEL_ID) throw new HttpError(500, '伺服器尚未設定 LINE_CHANNEL_ID');
  // LINE MINI App 有開發／審核／正式三個 Channel ID，用逗號分隔都接受
  const ids = String(env.LINE_CHANNEL_ID).split(',').map(s => s.trim()).filter(Boolean);
  let j = null;
  for (const id of ids) {
    const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ id_token: token, client_id: id }),
    });
    if (res.ok) { j = await res.json(); break; }
  }
  if (!j) throw new HttpError(401, 'LINE 登入已過期，請重新開啟');
  return { userId: j.sub, name: j.name || '旅人', picture: typeof j.picture === 'string' && /^https:\/\//.test(j.picture) ? j.picture : null };
}

export async function findMember(env, userId) {
  const r = await notion(env, `databases/${DB.members}/query`, {
    filter: { property: 'LINE userId', rich_text: { equals: userId } },
    page_size: 1,
  });
  return r.results[0] || null;
}

// ---------- 回應 ----------
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function json(data, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    },
  });
}

export function handle(fn) {
  return async (ctx) => {
    try {
      return await fn(ctx);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      return json({ error: e.message || '發生錯誤' }, status);
    }
  };
}

export async function readJson(request) {
  try { return await request.json(); } catch { throw new HttpError(400, '資料格式錯誤'); }
}

// ---------- 官方帳號推播 ----------
// 沒設定 LINE_OA_TOKEN 時直接略過，不影響主要流程。對方要是官方帳號好友才收得到。
// 登船前要先把官方帳號加為好友，之後的通知才送得到。
// 只有 LINE 明確回「查不到」(404) 才擋；沒設權杖或 LINE 暫時出錯一律放行，不能讓新朋友卡住。
export const ADD_FRIEND_URL = 'https://lin.ee/rn4IiXA';
export async function isOaFriend(env, userId) {
  if (!env.LINE_OA_TOKEN || !userId) return true;
  try {
    const res = await fetch('https://api.line.me/v2/bot/profile/' + encodeURIComponent(userId), {
      headers: { Authorization: 'Bearer ' + env.LINE_OA_TOKEN },
    });
    return res.status !== 404;
  } catch (e) { console.error(e); return true; }
}

export async function pushLine(env, to, text) {
  if (!env.LINE_OA_TOKEN || !to) return false;
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.LINE_OA_TOKEN },
      body: JSON.stringify({ to, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }),
    });
    if (!res.ok) console.error('LINE push', res.status, await res.text());
    return res.ok;
  } catch (e) { console.error(e); return false; }
}

// ---------- 小船與權限 ----------
// 成員「所在的船」：先看「所屬小船」，還沒分配就用測驗結果對應的船
export async function boatMap(env) {
  const boats = await queryAll(env, DB.boats, {});
  const byName = {}, byId = {};
  boats.forEach((b) => { byName[P.title(b, '船名')] = id(b); byId[id(b)] = b; });
  return { boats, byName, byId };
}
export function boatOf(m, bm) {
  return P.rel(m, '所屬小船')[0] || bm.byName[P.select(m, '測驗結果')] || null;
}
// 我當船長的船（id 陣列）
// 1) 小船「船長」欄位有我；2) 或我的同工角色有「船長」，就算我所屬那艘船的船長
//    （避免 Notion 的船長欄位指到舊的／已刪除的成員頁，船長甲板就看不到船員）
export function captainBoats(m, bm) {
  const me = id(m);
  const set = new Set(bm.boats.filter((b) => P.rel(b, '船長').includes(me)).map(id));
  if (P.multi(m, '同工角色').includes('船長')) { const b = boatOf(m, bm); if (b) set.add(b); }
  return [...set];
}
export const isSupervisor = (m) => P.multi(m, '同工角色').includes('督導');
// 確認狀態：空白（同工在 Notion 手動新增）視為已確認
// 送出自我介紹 → 自動完成第一個任務（已確認）
export async function completeIntroQuest(env, memberId, nickname) {
  const prev = await queryAll(env, DB.logs, { filter: { and: [
    { property: '成員', relation: { contains: memberId } },
    { property: '任務', relation: { contains: INTRO_QUEST_ID } },
  ] } });
  if (prev.some((lg) => P.select(lg, '確認狀態') !== '退回')) return false;
  await createPage(env, DB.logs, {
    '紀錄': W.title(`${nickname}｜寫下你的自我介紹`),
    '成員': W.rel([memberId]),
    '任務': W.rel([INTRO_QUEST_ID]),
    '完成日期': W.datetime(nowTW()),
    '紀錄方式': W.select('表單送出'),
    '確認狀態': W.select('已確認'),
  });
  return true;
}
export const logConfirmed = (lg) => { const s = P.select(lg, '確認狀態'); return s !== '待確認' && s !== '退回'; };

// ---------- 團契系列 ----------
// 系列本身（名稱、副標、主視覺、會議連結、目前系列、聚會時間）放在「🎨 團契系列」；
// 每一週是「團契內容」裡的一列：系列＝所屬系列、週次＝1～5、Name＝主題、Created＝聚會日、教案、主講／主持／禱告（關聯成員）。
// thread id 仍然是「<系列 id>.<週次>」。
export function readWeek(row) {
  const day = (P.date(row, 'Created') || '').slice(0, 10);
  const n = P.num(row, '週次');
  if (!day || !Number.isInteger(n) || n < 1 || n > 5) return null;
  return {
    n, date: day, topic: P.title(row, 'Name'), eventId: id(row), lesson: P.text(row, '教案'), slides: row.properties['簡報連結']?.url || null,
    cover: row.cover ? (row.cover.external?.url || row.cover.file?.url || null) : null,
    speakers: P.rel(row, '主講'), hosts: P.rel(row, '主持'), prayers: P.rel(row, '禱告'),
  };
}

// rows＝這個系列在「團契內容」的週次列。沒給（舊系列還沒搬）就讀系列頁面上舊的「第N週」欄位
export function readSeries(pg, rows) {
  const f = (pg.properties['主視覺']?.files || [])[0];
  let weeks = [];
  if (rows) {
    weeks = rows.map(readWeek).filter(Boolean);
  } else {
    for (let n = 1; n <= 5; n++) {
      const date = P.date(pg, `第${n}週`);
      if (date) weeks.push({ n, date: date.slice(0, 10), topic: P.text(pg, `第${n}週主題`), lesson: P.text(pg, `第${n}週教案`) });
    }
  }
  weeks.sort((a, b) => a.date.localeCompare(b.date));
  return {
    id: id(pg),
    name: P.title(pg, '系列名稱'),
    subtitle: P.text(pg, '副標'),
    visual: f ? (f.file?.url || f.external?.url || null) : null,
    current: P.check(pg, '目前系列'),
    time: P.text(pg, '聚會時間'),                         // 例如 21:00–22:30
    meetingUrl: pg.properties['會議連結']?.url || null,   // ZOOM：只透過需要登入的 API 給出
    weeks,
  };
}

// 「團契內容」裡屬於系列的週次列（給了 seriesId 就只拿那個系列）
export function weekRows(env, seriesId) {
  return queryAll(env, DB.events, { filter: { property: '系列', relation: seriesId ? { contains: seriesId } : { is_not_empty: true } } });
}

export function groupWeekRows(rows) {
  const groups = new Map();
  for (const row of rows) for (const seriesId of P.rel(row, '系列')) groups.set(seriesId, [...(groups.get(seriesId) || []), row]);
  return groups;
}

// 一次讀好多個系列（只多一次查詢，不會每個系列各查一次）
export async function readAllSeries(env, pages) {
  const groups = groupWeekRows(await weekRows(env));
  return pages.map((pg) => readSeries(pg, groups.get(id(pg))));
}

// 讀單一系列頁面（含它的週次列）
export async function readSeriesPage(env, pg) {
  const rows = await weekRows(env, id(pg));
  return readSeries(pg, rows.length ? rows : undefined);
}

export async function currentSeries(env) {
  const r = await notion(env, `databases/${DB.series}/query`, {
    filter: { property: '目前系列', checkbox: { equals: true } },
    sorts: [{ timestamp: 'created_time', direction: 'descending' }],
    page_size: 1,
  });
  return r.results[0] ? readSeriesPage(env, r.results[0]) : null;
}
// 某成員在某系列的出席狀態：{ 'YYYY-MM-DD': '已確認' | '待確認' | '退回' }
export async function seriesAttendance(env, memberId, seriesId) {
  const logs = await queryAll(env, DB.logs, { filter: { and: [
    { property: '成員', relation: { contains: memberId } },
    { property: '系列', relation: { contains: seriesId } },
  ] } });
  const out = {};
  const rank = { '已確認': 3, '待確認': 2, '退回': 1 };
  logs.forEach((lg) => {
    const d = (P.date(lg, '系列聚會日') || '').slice(0, 10); if (!d) return;
    const st = logConfirmed(lg) ? '已確認' : P.select(lg, '確認狀態');
    if (!out[d] || rank[st] > rank[out[d]]) out[d] = st;
  });
  return out;
}

// 某系列每個日期舉手（含已確認）的人數與名單：{ 'YYYY-MM-DD': [{ name, status }] }
export async function seriesRoster(env, seriesId) {
  const logs = await queryAll(env, DB.logs, { filter: { property: '系列', relation: { contains: seriesId } } });
  const memberIds = [...new Set(logs.map((lg) => P.rel(lg, '成員')[0]).filter(Boolean))];
  const names = {};
  await Promise.all(memberIds.map((mid) => notion(env, 'pages/' + mid, null, 'GET').then((pg) => { names[mid] = P.title(pg, '暱稱'); }).catch(() => {})));
  const out = {};
  logs.forEach((lg) => {
    const st = logConfirmed(lg) ? '已確認' : P.select(lg, '確認狀態');
    if (st === '退回') return;
    const d = (P.date(lg, '系列聚會日') || '').slice(0, 10); if (!d) return;
    const mid = P.rel(lg, '成員')[0];
    (out[d] = out[d] || []).push({ name: names[mid] || '', status: st });
  });
  return out;
}

// ---------- 成長任務／角色任務 ----------
// 小船船員看得到大船與共同使命的任務，但是鎖住（待解鎖）
export function questLocked(member, q) {
  const circle = P.select(member, '圈層') || '小船船員';
  const qc = P.select(q, '任務圈層');
  return circle === '小船船員' && !!qc && qc !== '小船';
}
// 長文字拆成多段 rich_text（每段上限 2000 字）
export function longText(s) {
  const t = String(s || '');
  const out = [];
  for (let i = 0; i < t.length && out.length < 50; i += 1900) out.push({ text: { content: t.slice(i, i + 1900) } });
  return { rich_text: out };
}
// 完成時的感謝：顯示在畫面上，也用 LINE@ 推播給本人
export async function thankMember(env, member, questName, thanks) {
  const to = P.text(member, 'LINE userId');
  const msg = `🎉 任務完成：${questName}\n${thanks || '謝謝你，我們都看見了。'}\n\n打開航海日誌 👉 https://miniapp.line.me/2012557389-Jfp3TUw4/log`;
  return pushLine(env, to, msg);
}
// 系統檢核的任務：送出就自動完成（已確認）。check 是「檢核方式」：文字送出／甲板回應／為你禱告／小船問卷／大船問卷
// questId 有給就只完成那一個；沒給就完成所有這種檢核方式、還沒完成的任務
export async function autoComplete(env, member, check, { questId = null, note = '' } = {}) {
  const quests = questId
    ? [await notion(env, 'pages/' + questId, null, 'GET')]
    : await queryAll(env, DB.quests, { filter: { and: [
        { property: '啟用', checkbox: { equals: true } },
        { property: '檢核方式', select: { equals: check } },
      ] } });
  const done = [];
  for (const q of quests) {
    if (!P.check(q, '啟用') || P.select(q, '檢核方式') !== check) continue;
    if (questLocked(member, q)) continue;
    const prev = await queryAll(env, DB.logs, { filter: { and: [
      { property: '成員', relation: { contains: id(member) } },
      { property: '任務', relation: { contains: id(q) } },
    ] } });
    if (prev.some((lg) => P.select(lg, '確認狀態') !== '退回')) continue;
    const name = P.title(q, '任務名稱');
    const props = {
      '紀錄': W.title(`${P.title(member, '暱稱')}｜${name}`),
      '成員': W.rel([id(member)]),
      '任務': W.rel([id(q)]),
      '完成日期': W.datetime(nowTW()),
      '紀錄方式': W.select('表單送出'),
      '確認狀態': W.select('已確認'),
    };
    if (note) props['備註'] = longText(note);
    await createPage(env, DB.logs, props);
    const thanks = P.text(q, '感謝回饋');
    await thankMember(env, member, name, thanks).catch(() => {});
    done.push({ id: id(q), name, thanks });
  }
  return done;
}

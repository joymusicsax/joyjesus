// node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/join.js';

const ENDPOINT = 'https://joyjesus-web.pages.dev/liff/';
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
};
const { captureSource, joinSource, forgetSource } = await import('../public/voyage/modules/source.js');
const open = (href) => { globalThis.location = new URL(href); captureSource(); };

test('from 在 liff.state 轉址前後都讀得到，之後沒帶參數也還記得', () => {
  for (const href of [ENDPOINT + '?liff.state=%3Ffrom%3Dyishuang', ENDPOINT + '?from=yishuang#boat']) {
    forgetSource();
    open(href);
    open(ENDPOINT);
    assert.equal(joinSource(), 'yishuang');
  }
});

test('白名單以外的值不記；超過 30 天作廢', () => {
  forgetSource();
  open(ENDPOINT + '?from=evil');
  assert.equal(joinSource(), undefined);
  store.set('joy_from', JSON.stringify({ from: 'yishuang', at: Date.now() - 31 * 86400_000 }));
  assert.equal(joinSource(), undefined);
});

// 假的 LINE 與 Notion：記下寫進名冊的欄位和推播內容
async function join(body, { member, supervisorQueryFails } = {}) {
  const created = [], pushes = [];
  const text = (s) => ({ rich_text: [{ plain_text: s }] });
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const data = init.body && !(init.body instanceof URLSearchParams) ? JSON.parse(init.body) : null;
    const ok = (v) => new Response(JSON.stringify(v), { status: 200 });
    if (u.includes('oauth2')) return ok({ sub: 'Unew', name: '小明' });
    if (u.includes('/message/push')) { pushes.push(data); return ok({}); }
    if (u.includes('api.line.me/v2/bot/profile')) return ok({});
    if (u.endsWith('/pages') && init.method === 'POST') { created.push(data.properties); return ok({ id: 'new-page' }); }
    const filter = JSON.stringify(data?.filter || {});
    if (filter.includes('督導')) {
      if (supervisorQueryFails) return new Response('{}', { status: 400 });
      return ok({ results: [{ id: 'sup', properties: { 'LINE userId': text('Usup') } }] });
    }
    if (filter.includes('Unew') && member) return ok({ results: [member] });
    return ok({ results: [], properties: {} });
  };
  const request = new Request('https://x.test/api/join', {
    method: 'POST', headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
    body: JSON.stringify({ boat: '恩典漂漂船', place: '台北市', email: 'test@example.com', ...body }),
  });
  const env = { NOTION_TOKEN: 'n', LINE_CHANNEL_ID: '1', LINE_OA_TOKEN: 'o' };
  const res = await onRequestPost({ env, request });
  const out = { status: res.status, body: await res.json(), created, pushes };
  return out;
}
const toSupervisor = (r) => r.pushes.filter((p) => p.to === 'Usup').map((p) => p.messages[0].text);
const toNewcomer = (r) => r.pushes.filter((p) => p.to === 'Unew');

test('異雙來的人：來源記異雙筷子、通知督導，入口群推播照舊', async () => {
  const r = await join({ from: 'yishuang' });
  assert.equal(r.status, 200);
  assert.equal(r.created[0]['來源'].select.name, '異雙筷子');
  assert.equal(toSupervisor(r).length, 1);
  assert.match(toSupervisor(r)[0], /異雙後台邀請進正式群/);
  assert.equal(toNewcomer(r).length, 1);
});

test('其他人與亂填的值：照舊記 LIFF 測驗，不通知督導', async () => {
  for (const from of [undefined, 'evil', 'constructor', ['yishuang']]) {
    const r = await join({ from });
    assert.equal(r.created[0]['來源'].select.name, 'LIFF 測驗');
    assert.equal(toSupervisor(r).length, 0);
    assert.equal(toNewcomer(r).length, 1);
  }
});

test('已是成員：不新增、不改來源、不推播', async () => {
  const r = await join({ from: 'yishuang' }, { member: { id: 'old', properties: {} } });
  assert.equal(r.body.already, true);
  assert.equal(r.created.length, 0);
  assert.equal(r.pushes.length, 0);
});

test('查督導失敗不影響登船', async () => {
  const r = await join({ from: 'yishuang' }, { supervisorQueryFails: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
});

test('LINE App 內重新登入：迷你程式網址帶著 from', async () => {
  forgetSource();
  let sent;
  globalThis.location = Object.assign(new URL(ENDPOINT + '?from=yishuang#boat'), { assign: (href) => { sent = new URL(href); } });
  const { login } = await import('../public/voyage/modules/api.js');
  globalThis.window = { liff: { init: async () => {}, isLoggedIn: () => false, isInClient: () => true } };
  globalThis.fetch = async () => new Response(JSON.stringify({ liffId: '2012557389-Jfp3TUw4' }), { status: 200 });
  assert.equal(await login(), false);
  assert.equal(sent.host, 'miniapp.line.me');
  assert.equal(sent.searchParams.get('from'), 'yishuang');
});

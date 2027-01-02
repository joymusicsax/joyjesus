import { captureSource, joinSource } from './source.js';

// 一載入就記下來，趕在 LINE 登入改寫網址之前
captureSource();

let lineSetup;
let lineAppId;

async function line() {
  lineSetup ||= (async () => {
    const current = new URL(location.href);
    let mode = current.searchParams.get('env');
    const liffState = current.searchParams.get('liff.state');
    if (!mode && liffState) mode = new URL(liffState, current).searchParams.get('env');
    try {
      if (mode) sessionStorage.setItem('joy_env', mode);
      else mode = sessionStorage.getItem('joy_env');
    } catch {}
    const query = mode ? '?env=' + encodeURIComponent(mode) : '';
    const config = await request('/api/voyage/config' + query);
    if (!config.liffId) throw new Error('此環境尚未設定新版 LINE 登入。');
    if (!window.liff) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error('無法載入 LINE 登入，請重新整理後再試。'));
        document.head.append(script);
      });
    }
    lineAppId = config.liffId;
    await window.liff.init({ liffId: lineAppId });
    return window.liff;
  })().catch(error => {
    lineSetup = undefined;
    throw error;
  });
  return lineSetup;
}

function tokenExpiring(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload));
    return typeof exp === 'number' && exp * 1000 <= Date.now() + 30_000;
  } catch {
    return false;
  }
}

function signInError(message, code) {
  const error = new Error(message);
  error.status = 401;
  error.code = code;
  return error;
}

// 航海日誌自己的登入碼：LINE 憑證 1 小時就過期，過期後改用這組碼。使用者看不到，也不用輸入。
const codeName = () => 'joy_login:' + lineAppId;
let codeRequest;

function savedCode(liff) {
  try {
    const code = localStorage.getItem(codeName());
    if (!code) return null;
    // 同一台裝置換了 LINE 帳號，不能沿用前一個人的登入碼
    const current = liff.getDecodedIDToken?.()?.sub;
    if (current && code.split('.')[1] !== current) {
      localStorage.removeItem(codeName());
      return null;
    }
    return code;
  } catch {
    return null;
  }
}

function forgetCode() {
  try { localStorage.removeItem(codeName()); } catch {}
}

function keepCode(liff, token) {
  if (savedCode(liff)) return;
  codeRequest ||= fetch('/api/voyage/session', { method: 'POST', headers: { Authorization: 'Bearer ' + token } })
    .then(response => response.ok ? response.json() : Promise.reject(new Error('login code')))
    .then(data => { if (data.code) localStorage.setItem(codeName(), data.code); })
    .catch(() => { codeRequest = undefined; });
}

export async function login({ renew = false } = {}) {
  const liff = await line();
  const signedIn = liff.isLoggedIn();
  const token = signedIn ? liff.getIDToken() : null;
  if (!renew && (savedCode(liff) || (signedIn && token && !tokenExpiring(token)))) return true;

  if (liff.isInClient?.()) {
    const native = new URL('https://miniapp.line.me/' + lineAppId);
    const current = new URL(location.href);
    const routes = { '/liff/admin/': '/admin/', '/liff/log': '/log', '/liff/news': '/news', '/liff/deck': '/deck' };
    native.pathname += routes[current.pathname] || '';
    native.hash = current.hash;
    const mode = current.searchParams.get('env');
    if (mode) native.searchParams.set('env', mode);
    const from = joinSource();
    if (from) native.searchParams.set('from', from);
    location.assign(native.href);
    return false;
  }
  if (signedIn) liff.logout();
  const redirect = new URL(location.href);
  for (const key of ['code', 'state', 'liff.state', 'liffClientId', 'error', 'error_description']) {
    redirect.searchParams.delete(key);
  }
  liff.login({ redirectUri: redirect.href });
  return false;
}

export async function lineAvatar() {
  const liff = await line();
  return (await liff.getProfile()).pictureUrl;
}

export async function request(path, { auth = false, body, fresh = false, blob = false } = {}) {
  const headers = new Headers();
  let liff, lineToken, code;
  if (auth) {
    liff = await line();
    const token = liff.getIDToken();
    if (token && !tokenExpiring(token)) lineToken = token;
    else code = savedCode(liff);
    if (!lineToken && !code) {
      if (token) throw signInError('LINE 登入已過期，請重新登入。', 'LINE_RENEW_REQUIRED');
      if (liff.isLoggedIn()) throw signInError('LINE 憑證未取得，請重新登入。', 'LINE_RENEW_REQUIRED');
      throw signInError('請先用 LINE 登入。', 'LINE_LOGIN_REQUIRED');
    }
    headers.set('Authorization', 'Bearer ' + (lineToken || code));
  }
  const multipart = body instanceof FormData;
  if (body && !multipart) headers.set('Content-Type', 'application/json');
  const send = () => fetch(path, {
    headers, method: body ? 'POST' : 'GET', body: multipart ? body : body ? JSON.stringify(body) : undefined,
    cache: fresh ? 'reload' : 'default',
  });
  let response = await send();
  // 手機時間不準時，過期的 LINE 憑證會看起來還能用；被退回就改用登入碼再送一次
  if (lineToken && response.status === 401 && (code = savedCode(liff))) {
    lineToken = undefined;
    headers.set('Authorization', 'Bearer ' + code);
    response = await send();
  }
  if (code && response.status === 401) forgetCode();
  if (lineToken && response.ok) keepCode(liff, lineToken);
  if (blob && response.ok) return response.blob();
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    if (auth && response.status === 401) throw signInError('LINE 登入已過期或驗證未通過，請重新登入。', 'LINE_RENEW_REQUIRED');
    const error = new Error(data?.code === 'VOYAGE_POST_STORAGE' ? '貼文資料庫暫時無法寫入（POST_STORAGE）。' : (response.status >= 500 && response.status !== 503) || !data ? '目前無法連線到團契資料，請稍後再試。' : data.error || '操作失敗。');
    error.status = response.status;
    error.code = data?.code;
    error.addFriendUrl = data?.addFriendUrl;
    throw error;
  }
  return data;
}

// 分享出去的連結改用迷你程式網址：收到的人在迷你程式裡打開，才能再把圖文卡片傳下去
export function toMiniApp(url) {
  const entry = location.origin + '/liff/';
  return lineAppId && url.startsWith(entry + '?') ? 'https://miniapp.line.me/' + lineAppId + url.slice(entry.length) : url;
}

// 回傳 true／false＝在 LINE 的卡片選擇器裡送出了／沒送出；null＝這個環境用不了選擇器（例如 LINE 的一般瀏覽器），由呼叫端改用文字分享
export async function shareLineMessage(message) {
  const liff = await line();
  if (!liff.isInClient?.() || !liff.isLoggedIn() || !liff.isApiAvailable?.('shareTargetPicker') || !liff.shareTargetPicker) return null;
  for (const button of message.contents?.footer?.contents || []) {
    if (button.action?.uri) button.action.uri = toMiniApp(button.action.uri);
  }
  return Boolean(await liff.shareTargetPicker([message], { isMultiple: true }));
}

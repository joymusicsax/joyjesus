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

export async function login({ renew = false } = {}) {
  const liff = await line();
  const signedIn = liff.isLoggedIn();
  const token = signedIn ? liff.getIDToken() : null;
  if (!renew && signedIn && token && !tokenExpiring(token)) return true;

  if (liff.isInClient?.()) {
    const native = new URL('https://miniapp.line.me/' + lineAppId);
    const current = new URL(location.href);
    const routes = { '/liff/admin/': '/admin/', '/liff/log': '/log', '/liff/news': '/news', '/liff/deck': '/deck' };
    native.pathname += routes[current.pathname] || '';
    native.hash = current.hash;
    const mode = current.searchParams.get('env');
    if (mode) native.searchParams.set('env', mode);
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
  if (auth) {
    const liff = await line();
    const token = liff.getIDToken();
    if (!token) {
      if (liff.isLoggedIn()) throw signInError('LINE 憑證未取得，請重新登入。', 'LINE_RENEW_REQUIRED');
      throw signInError('請先用 LINE 登入。', 'LINE_LOGIN_REQUIRED');
    }
    if (tokenExpiring(token)) throw signInError('LINE 登入已過期，請重新登入。', 'LINE_RENEW_REQUIRED');
    headers.set('Authorization', 'Bearer ' + token);
  }
  const multipart = body instanceof FormData;
  if (body && !multipart) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, {
    headers, method: body ? 'POST' : 'GET', body: multipart ? body : body ? JSON.stringify(body) : undefined,
    cache: fresh ? 'reload' : 'default',
  });
  if (blob && response.ok) return response.blob();
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    if (auth && response.status === 401) throw signInError('LINE 登入已過期或驗證未通過，請重新登入。', 'LINE_RENEW_REQUIRED');
    const error = new Error(data?.code === 'VOYAGE_POST_STORAGE' ? '貼文資料庫暫時無法寫入（POST_STORAGE）。' : (response.status >= 500 && response.status !== 503) || !data ? '目前無法連線到團契資料，請稍後再試。' : data.error || '操作失敗。');
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function shareLineMessage(message) {
  const liff = await line();
  if (!liff.isLoggedIn() || !liff.isApiAvailable?.('shareTargetPicker') || !liff.shareTargetPicker) {
    throw new Error('目前無法開啟 LINE 卡片分享。可以在 LINE 內開啟航海日誌再試，或複製連結。');
  }
  return Boolean(await liff.shareTargetPicker([message], { isMultiple: true }));
}

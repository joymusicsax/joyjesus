let lineSetup;

async function line() {
  lineSetup ||= (async () => {
    const config = await request('/api/voyage/config');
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
    await window.liff.init({ liffId: config.liffId });
    return window.liff;
  })().catch(error => {
    lineSetup = undefined;
    throw error;
  });
  return lineSetup;
}

export async function login() {
  const liff = await line();
  if (liff.isLoggedIn()) return true;
  liff.login({ redirectUri: location.href });
  return false;
}

export async function request(path, { auth = false, body, fresh = false } = {}) {
  const headers = new Headers();
  if (auth) {
    const liff = await line();
    const token = liff.getIDToken();
    if (!token) {
      const error = new Error('請先用 LINE 登入。');
      error.status = 401;
      throw error;
    }
    headers.set('Authorization', 'Bearer ' + token);
  }
  if (body) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, {
    headers, method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    cache: fresh ? 'reload' : 'default',
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const error = new Error(response.status >= 500 || !data ? '目前無法連線到團契資料，請稍後再試。' : data.error || '操作失敗。');
    error.status = response.status;
    throw error;
  }
  return data;
}

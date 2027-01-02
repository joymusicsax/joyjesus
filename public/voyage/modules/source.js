// 招募來源：邀請連結帶 ?from=yishuang，登船時送給 /api/join。
// 沒加好友的人會被擋下，之後可能從別的入口回來（網址沒有參數），所以在這台裝置記 30 天。
const SOURCES = ['yishuang'];
const KEY = 'joy_from';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
let current;

export function captureSource() {
  const url = new URL(location.href);
  const state = url.searchParams.get('liff.state');
  const from = url.searchParams.get('from') || (state && new URL(state, url).searchParams.get('from'));
  if (!SOURCES.includes(from)) return;
  current = from;
  try { localStorage.setItem(KEY, JSON.stringify({ from, at: Date.now() })); } catch {}
}

export function joinSource() {
  if (current) return current;
  try {
    const { from, at } = JSON.parse(localStorage.getItem(KEY));
    if (SOURCES.includes(from) && Date.now() - at < KEEP_MS) return from;
  } catch {}
}

export function forgetSource() {
  current = undefined;
  try { localStorage.removeItem(KEY); } catch {}
}

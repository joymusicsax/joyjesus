import { lineAvatar, login, request } from './api.js';

const gate = document.querySelector('#line-gate');
const app = document.querySelector('#voyage-app');
const button = document.querySelector('#line-gate-sign-in');
const status = document.querySelector('#line-gate-status');
let renew = false;

async function openVoyage() {
  const { registered, picture, profile } = await request('/api/voyage/session', { auth: true });
  if (typeof registered !== 'boolean') throw new Error('目前無法確認 LINE 身分。');
  if (!registered) {
    const url = new URL(location.href);
    url.hash = '#boat';
    history.replaceState(history.state, '', url);
  }
  const share = new URL(location.href);
  if (registered && !share.hash) {
    const profile = share.searchParams.get('profile') || '';
    const event = share.searchParams.get('event') || '';
    const series = share.searchParams.get('series') || '';
    if (/^(feed|legacy|reflection)\.[a-f0-9]{32}$/.test(share.searchParams.get('post') || '')) share.hash = '#post';
    else if (/^[a-f0-9]{32}$/.test(profile)) share.hash = '#shared-profile';
    else if (/^[a-f0-9]{32}$/.test(event)) share.hash = '#event-discussion/' + event;
    else if (/^[a-f0-9]{32}\.[1-5]$/.test(series)) share.hash = '#series-discussion/' + series;
    if (share.hash) history.replaceState(history.state, '', share);
  }
  // 手機上的頁面可能是部署前的舊版，和新的程式檔對不上；遇到這種情況自動重新整理一次
  let broken = false;
  try {
    await import('../app.js');
    await import('../community.js');
    broken = (await import('./index.js')).failed.length > 0;
  } catch (error) {
    console.error('Voyage load failed:', error);
    broken = true;
  }
  try {
    if (broken && !sessionStorage.getItem('voyage-refreshed')) {
      sessionStorage.setItem('voyage-refreshed', '1');
      location.reload();
      return;
    }
    if (!broken) sessionStorage.removeItem('voyage-refreshed');
  } catch { /* 無法使用 sessionStorage 就直接往下走 */ }
  document.dispatchEvent(new CustomEvent('voyage-session', { detail: { registered, profile } }));
  const showAvatar = avatar => {
    if (typeof avatar === 'string' && /^https:\/\//.test(avatar)) {
      document.dispatchEvent(new CustomEvent('voyage-line-avatar', { detail: avatar }));
    }
  };
  if (picture) showAvatar(picture);
  else lineAvatar().then(showAvatar).catch(() => {});
  gate.hidden = true;
  app.hidden = false;
  const heading = app.querySelector('main > section:not([hidden]) h1');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

function ready(error) {
  renew = error?.code === 'LINE_RENEW_REQUIRED';
  status.textContent = error?.code === 'LINE_LOGIN_REQUIRED' ? '' : (error?.message || '');
  button.textContent = renew ? '重新登入 LINE' : '使用 LINE 登入';
  button.disabled = false;
}

button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = '正在連結 LINE 帳號…';
  try {
    if (await login({ renew })) await openVoyage();
  } catch (error) {
    ready(error);
  }
});

openVoyage().catch(ready);

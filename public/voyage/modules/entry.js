import { lineAvatar, login, request } from './api.js';

const gate = document.querySelector('#line-gate');
const app = document.querySelector('#voyage-app');
const button = document.querySelector('#line-gate-sign-in');
const status = document.querySelector('#line-gate-status');

async function openVoyage() {
  const { registered, picture } = await request('/api/voyage/session', { auth: true });
  if (typeof registered !== 'boolean') throw new Error('目前無法確認 LINE 身分。');
  if (!registered) {
    const url = new URL(location.href);
    url.hash = '#boat';
    history.replaceState(history.state, '', url);
  }
  await import('../app.js');
  await import('../community.js');
  await import('./index.js');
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
  status.textContent = error?.status === 401 ? '' : (error?.message || '');
  button.disabled = false;
}

button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = '正在連結 LINE 帳號…';
  try {
    if (await login()) await openVoyage();
  } catch (error) {
    ready(error);
  }
});

openVoyage().catch(ready);

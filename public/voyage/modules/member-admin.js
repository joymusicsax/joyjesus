import { request } from './api.js';

const link = document.querySelector('#member-admin-link');
let check = 0;

async function updateAdminLink() {
  const serial = ++check;
  link.hidden = true;
  if (location.hash !== '#member') return;
  try {
    const { allowed } = await request('/api/voyage/admin/workspace?access=1', { auth: true });
    if (serial !== check || allowed !== true) return;
    const destination = new URL(location.href);
    destination.pathname = /^\/liff(?:\/|$)/.test(location.pathname) ? '/liff/admin/' : '/voyage/admin/';
    destination.hash = '';
    for (const key of [...destination.searchParams.keys()]) {
      if (key !== 'env') destination.searchParams.delete(key);
    }
    link.href = destination.href;
    link.hidden = false;
  } catch {
    // Keep the shortcut hidden until server-side authorization succeeds.
  }
}

window.addEventListener('hashchange', updateAdminLink);
window.addEventListener('pageshow', event => { if (event.persisted) updateAdminLink(); });
updateAdminLink();

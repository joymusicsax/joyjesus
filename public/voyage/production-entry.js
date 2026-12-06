(() => {
  const url = new URL(location.href);
  const host = url.hostname;
  if (host !== 'joyjesus-web.pages.dev' && host !== 'joyjesus.com' && host !== 'www.joyjesus.com') return;
  if (url.pathname === '/voyage/' || url.pathname === '/voyage/admin/') {
    url.hostname = 'joyjesus-web.pages.dev';
    url.pathname = url.pathname.replace('/voyage/', '/liff/');
    location.replace(url.href);
    return;
  }
  if (url.hash) return;
  const aliases = { '/liff/log': '#journal', '/liff/news': '#gatherings', '/liff/deck': '#gifts' };
  const target = aliases[url.pathname.replace(/\/$/, '')];
  if (target) {
    url.hash = target;
    history.replaceState(history.state, '', url.href);
  }
})();

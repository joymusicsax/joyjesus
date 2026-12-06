import { publicShareMetadata } from '../../lib/voyage-community.js';

const routes = new Map([
  ['/liff', '/voyage/'],
  ['/liff/', '/voyage/'],
  ['/liff/log', '/voyage/'],
  ['/liff/news', '/voyage/'],
  ['/liff/deck', '/voyage/'],
  ['/liff/admin', '/voyage/admin/'],
  ['/liff/admin/', '/voyage/admin/'],
]);

export async function onRequestGet({ env, request, next }) {
  const current = new URL(request.url);
  const source = routes.get(current.pathname.replace(/\/$/, '') || '/');
  if (!source) return next();
  if (current.hostname === 'joyjesus.com' || current.hostname === 'www.joyjesus.com') {
    current.hostname = 'joyjesus-web.pages.dev';
    return Response.redirect(current, 302);
  }
  const asset = new URL(source, current);
  const response = await env.ASSETS.fetch(asset);
  if (!response.ok) return response;
  let html = (await response.text()).replace(/((?:src|href)=")(\.\.?\/[^"]+)"/g, (_, attribute, path) => {
    const target = new URL(path, asset);
    // Navigation from the management shell returns through the existing LINE entry.
    const href = path === '../' ? '/liff/' : target.pathname + target.search + target.hash;
    return attribute + href + '"';
  });
  const share = current.searchParams.get('post');
  if (source === '/voyage/' && /^[a-z]+\.[a-f0-9]{32}$/.test(share || '')) {
    const [kind, id] = share.split('.');
    const metadata = await publicShareMetadata(env, kind, id).catch(() => null) || {
      title: '揪喜樂・航海日誌｜查看貼文',
      description: '使用 LINE 登入以查看貼文。',
    };
    const escape = value => value.replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
    html = html.replace('</head>', () => '<meta property="og:title" content="' + escape(metadata.title) + '">' +
      '<meta property="og:description" content="' + escape(metadata.description) + '"></head>');
  }
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' },
  });
}

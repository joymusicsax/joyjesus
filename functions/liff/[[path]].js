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
  const html = (await response.text()).replace(/((?:src|href)=")(\.\.?\/[^"]+)"/g, (_, attribute, path) => {
    const target = new URL(path, asset);
    // Navigation from the management shell returns through the existing LINE entry.
    const href = path === '../' ? '/liff/' : target.pathname + target.search + target.hash;
    return attribute + href + '"';
  });
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' },
  });
}

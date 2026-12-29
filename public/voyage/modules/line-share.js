import { shareLineMessage } from './api.js';
import { lineFlexMessage } from './line-flex.js';

export function shareDestination(kind, id, action) {
  const url = new URL('/liff/', location.origin);
  const env = new URL(location.href).searchParams.get('env');
  if (env) url.searchParams.set('env', env);
  if (kind === 'event' || kind === 'activity') url.searchParams.set('event', id);
  else if (kind === 'profile') url.searchParams.set('profile', id);
  else if (kind === 'series') url.searchParams.set('series', id);
  else url.searchParams.set('post', kind + '.' + id);
  if (action) url.searchParams.set('action', action);
  return url.href;
}

export function shareCard(kind, id, content = {}) {
  const destinations = {
    event: ['查看聚會'],
    activity: ['查看活動'],
    profile: ['查看名片'],
    reflection: ['查看討論', '前往留言', 'comments'],
    series: ['查看主題討論'],
  };
  const [primary, secondary, target] = destinations[kind] || ['查看貼文', '前往留言', 'comments'];
  const join = /^https?:\/\/[^\s]+$/.test(content.link || '') && content.link.length <= 1000 ? content.link : '';
  return {
    join,
    blocks: content.blocks || [],
    label: content.label || '團契貼文',
    title: content.title || '',
    body: content.body || '',
    meta: content.meta || '',
    image: /^https:\/\/[^\s]+$/.test(content.image || '') ? content.image : '',
    wide: kind !== 'profile',
    buttons: [
      ...(join ? [{ label: '點擊加入線上聚會', uri: join }] : []),
      { label: primary, uri: shareDestination(kind, id) },
      ...(secondary ? [{ label: secondary, uri: shareDestination(kind, id, target) }] : []),
    ],
  };
}

export async function sendShareCard(card) {
  return shareLineMessage(lineFlexMessage(card));
}

// 卡片選擇器用不了時，改開 LINE 的標準分享畫面（傳一段文字加連結）
export function lineTextShareUrl(card) {
  // 經文框不放進純文字版，免得網址長到 LINE 打不開
  const links = card.join ? ['點擊加入線上聚會：' + card.join, '查看聚會：' + card.buttons[1].uri] : [card.buttons[0]?.uri];
  const text = [card.label, card.title, card.meta, card.body, ...card.blocks.filter(block => !block.boxed).map(block => block.text), ...links].filter(Boolean).join('\n');
  return 'https://line.me/R/msg/text/?' + encodeURIComponent(text);
}

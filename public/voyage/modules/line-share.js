import { shareLineMessage } from './api.js';

const brand = '揪喜樂・航海日誌';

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

export function lineFlexMessage(card) {
  const text = (value, options) => ({ type: 'text', text: value, wrap: true, ...options });
  return {
    type: 'flex',
    altText: brand + '｜' + card.label,
    contents: {
      type: 'bubble',
      header: {
        type: 'box', layout: 'vertical', backgroundColor: '#DCEFEA',
        contents: [text(brand, { weight: 'bold', color: '#15595B' })],
      },
      body: {
        type: 'box', layout: 'vertical', spacing: 'md',
        contents: [
          text(card.label, { color: '#15595B', size: 'sm' }),
          ...(card.image ? [card.wide
            ? { type: 'image', url: card.image, size: 'full', aspectRatio: '16:9', aspectMode: 'cover' }
            : { type: 'image', url: card.image, size: 'sm', aspectRatio: '1:1', aspectMode: 'cover', align: 'start' }] : []),
          ...(card.title ? [text(card.title, { weight: 'bold', size: 'lg' })] : []),
          ...(card.meta ? [text(card.meta, { color: '#426062', size: 'sm' })] : []),
          ...(card.body ? [text(card.body, { size: 'sm' })] : []),
          ...card.blocks.map(block => block.boxed
            ? { type: 'box', layout: 'vertical', backgroundColor: '#F3F1EC', cornerRadius: '8px', paddingAll: '12px', contents: [text(block.text, { size: 'sm' })] }
            : text(block.text, { size: 'sm' })),
        ],
      },
      footer: {
        type: 'box', layout: 'vertical', spacing: 'sm',
        contents: card.buttons.map(({ label, uri }, index) => ({
          type: 'button', style: index ? 'secondary' : 'primary',
          ...(index ? {} : { color: '#15595B' }),
          action: { type: 'uri', label, uri },
        })),
      },
    },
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

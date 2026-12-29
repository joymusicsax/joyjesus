// LINE 大卡片（Flex Message）的樣式。網頁的「分享到 LINE」與伺服器的聚會提醒共用，所以這裡不能用瀏覽器專屬的東西
const brand = '揪喜樂・航海日誌';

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

// 行事曆分享卡固定帶兩段：歡迎詞（頁面第一段文字）與主題內容（第一個引言框；
// 沒有引言框就接著取歡迎詞以外的內文）。太長就節錄，卡片才不會拉得太高
export function shareBlocks(blocks = []) {
  const clip = (value, size) => value.length > size ? value.slice(0, size).trimEnd() + '…' : value;
  const tidy = value => value.split('\n').map(line => line.trim()).filter(Boolean).join('\n');
  const texts = blocks.filter(block => block.text?.trim());
  const welcome = texts.find(block => block.type === 'paragraph');
  const topic = texts.find(block => block.type === 'callout') || texts.find(block => block.type === 'quote');
  const rest = topic ? tidy(topic.text) : texts.filter(block => block !== welcome).map(block => tidy(block.text)).join('\n');
  return [
    welcome && { text: clip(tidy(welcome.text), 80) },
    rest && { text: clip(rest, 100), boxed: true },
  ].filter(Boolean);
}

// 讀取 Notion 說明書頁面，轉成網站可以安全顯示的簡單區塊（標題、段落、清單、連結）。
import { XP_GUIDE_PAGE, notion } from './notion.js';

const SITE = /^https:\/\/joyjesus-web\.pages\.dev\/liff\/?(#.*)?$/;

function runs(richText) {
  return (richText || []).map(item => {
    const raw = item.href || item.text?.link?.url || '';
    const site = SITE.exec(raw);
    // 站內連結改成 #hash，在 LINE 裡直接切換頁面；其他只接受 https。
    const href = site ? (site[1] || '#home') : /^https:\/\//.test(raw) ? raw : '';
    return { text: item.plain_text ?? item.text?.content ?? '', href, bold: Boolean(item.annotations?.bold) };
  });
}

const textTypes = ['paragraph', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item', 'quote', 'callout'];

export function simplify(blocks) {
  return blocks.flatMap(block => {
    if (block.type === 'divider') return [{ type: 'divider' }];
    if (!textTypes.includes(block.type)) return [];
    const content = runs(block[block.type]?.rich_text);
    if (!content.some(run => run.text.trim())) return [];
    return [{ type: block.type, content }];
  });
}

export async function readGuide(env) {
  const blocks = [];
  let cursor;
  do {
    const result = await notion(env, 'blocks/' + XP_GUIDE_PAGE + '/children?page_size=100' + (cursor ? '&start_cursor=' + cursor : ''), null, 'GET');
    blocks.push(...result.results);
    cursor = result.has_more ? result.next_cursor : null;
  } while (cursor);
  return simplify(blocks);
}

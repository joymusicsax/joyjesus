import { request } from './api.js';

const body = document.querySelector('#xp-guide-body');
const teaser = document.querySelector('#xp-notice-text');
const status = document.querySelector('#xp-guide-status');
const tags = { heading_1: 'h2', heading_2: 'h2', heading_3: 'h3', paragraph: 'p', quote: 'blockquote', callout: 'p', divider: 'hr' };
let loaded;

function inline(content) {
  return content.map(run => {
    let node;
    if (run.href) {
      node = document.createElement('a');
      node.href = run.href;
      if (!run.href.startsWith('#')) { node.target = '_blank'; node.rel = 'noopener noreferrer'; }
    } else {
      node = document.createElement(run.bold ? 'strong' : 'span');
    }
    node.textContent = run.text;
    return node;
  });
}

// 指令區塊：附一顆「複製指令」
function promptBox(text) {
  const box = document.createElement('div');
  box.className = 'prompt-box';
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'button';
  copy.textContent = '複製指令';
  const content = document.createElement('pre');
  content.textContent = text;
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = '已複製';
    } catch {
      getSelection().selectAllChildren(content);
      copy.textContent = '請長按選取的文字複製';
    }
  });
  box.append(copy, content);
  return box;
}

// Notion 的清單項目要包進 <ul>／<ol>，連續的同類項目放在同一個清單裡。
export function render(blocks) {
  const nodes = [];
  let list;
  for (const block of blocks) {
    if (block.type === 'bulleted_list_item' || block.type === 'numbered_list_item') {
      const tag = block.type === 'bulleted_list_item' ? 'ul' : 'ol';
      if (!list || list.localName !== tag) { list = document.createElement(tag); nodes.push(list); }
      const item = document.createElement('li');
      item.append(...inline(block.content));
      list.append(item);
      continue;
    }
    list = undefined;
    if (block.type === 'code') {
      nodes.push(promptBox(block.text));
      continue;
    }
    const element = document.createElement(tags[block.type] || 'p');
    if (block.type !== 'divider') element.append(...inline(block.content));
    nodes.push(element);
  }
  return nodes;
}

async function load() {
  loaded ||= request('/api/voyage/xp-guide', { auth: true }).then(data => {
    const blocks = data.blocks || [];
    if (!blocks.length) return;
    body.replaceChildren(...render(blocks));
    const first = blocks.find(block => block.type === 'paragraph');
    if (first && teaser) teaser.textContent = first.content.map(run => run.text).join('');
  }).catch(() => { loaded = undefined; status.textContent = ''; });
  return loaded;
}

load();
window.addEventListener('hashchange', () => { if (location.hash === '#xp-guide') load(); });

// 靈修教練：顯示 Notion 指令頁，指令可以一鍵複製
import { request } from './api.js';
import { render } from './guide.js';

const body = document.querySelector('#devotion-body');
const status = document.querySelector('#devotion-status');
const back = document.querySelector('#devotion-back');
let loaded;
let from = '#gatherings';

async function load() {
  if (location.hash !== '#devotion') return;
  back.href = from;
  if (loaded) return;
  loaded = true;
  status.textContent = '正在載入指令…';
  try {
    const { blocks } = await request('/api/voyage/devotion', { auth: true });
    body.replaceChildren(...render(blocks));
    body.hidden = !blocks.length;
    status.textContent = blocks.length ? '' : '指令還沒放上來。';
  } catch (error) {
    loaded = false;
    status.textContent = error.message;
  }
}

window.addEventListener('hashchange', event => {
  const previous = new URL(event.oldURL).hash;
  if (previous.startsWith('#series-discussion/')) from = previous;
  load();
});
load();

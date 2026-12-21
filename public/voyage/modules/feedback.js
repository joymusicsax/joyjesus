// 意見留言（送到 Notion）與參與奉獻資訊
import { request } from './api.js';

const form = document.querySelector('#feedback-form');
const text = document.querySelector('#feedback-text');
const count = document.querySelector('#feedback-count');
const status = document.querySelector('#feedback-status');
let operation;

text.addEventListener('input', () => {
  count.textContent = Array.from(text.value).length + ' / 1000';
  operation = undefined;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const value = text.value.trim();
  if (!value) return;
  if (operation?.text !== value) operation = { text: value, operationId: crypto.randomUUID() };
  const button = form.querySelector('[type=submit]');
  button.disabled = true;
  status.textContent = '正在送出…';
  try {
    await request('/api/voyage/feedback', { auth: true, body: operation });
    operation = undefined;
    text.value = '';
    count.textContent = '0 / 1000';
    status.textContent = '已送出，謝謝你的意見。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
window.addEventListener('hashchange', () => { if (location.hash !== '#feedback') status.textContent = ''; });

const copy = document.querySelector('#giving-copy');
const copied = document.querySelector('#giving-copy-status');
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText('1171979176287');
    copied.textContent = '已複製帳號 1171979176287（808 玉山銀行）。';
  } catch {
    copied.textContent = '無法自動複製，請直接選取上面的帳號。';
  }
});

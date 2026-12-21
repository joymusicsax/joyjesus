// 發起聚會的封面照片：點一下選照片，縮到 1280px 內再上傳（發佈時才送出）
import { request } from './api.js';

const pick = document.querySelector('#event-cover-pick');
const remove = document.querySelector('#event-cover-remove');
const file = document.querySelector('#event-cover-file');
const preview = document.querySelector('#event-cover-preview');
const status = document.querySelector('#event-cover-status');
let blob = null;
let uploaded = null;
let objectUrl = null;

async function shrink(source) {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!result) throw new Error('圖片處理失敗');
  return result;
}

function show() {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = blob ? URL.createObjectURL(blob) : null;
  preview.hidden = !blob;
  if (blob) preview.src = objectUrl; else preview.removeAttribute('src');
  remove.hidden = !blob;
  pick.textContent = blob ? '更換封面照片' : '新增封面照片';
  pick.closest('.cover-area').classList.toggle('has-cover', Boolean(blob));
}

pick.addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const chosen = file.files[0];
  file.value = '';
  if (!chosen) return;
  status.textContent = '正在處理照片…';
  try {
    blob = await shrink(chosen);
    uploaded = null;
    status.textContent = '';
    show();
  } catch {
    status.textContent = '這張照片無法使用，請換一張 JPG 或 PNG。';
  }
});
remove.addEventListener('click', () => { blob = null; uploaded = null; status.textContent = ''; show(); });

// 發佈前呼叫：有選照片就上傳，回傳封面網址；沒選回傳空字串
export async function uploadCover() {
  if (!blob) return '';
  if (uploaded) return uploaded;
  const body = new FormData();
  body.append('image', blob, 'cover.jpg');
  uploaded = (await request('/api/voyage/cover', { auth: true, body })).url;
  return uploaded;
}

export function resetCover() { blob = null; uploaded = null; status.textContent = ''; show(); }

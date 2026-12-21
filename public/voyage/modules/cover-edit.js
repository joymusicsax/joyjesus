// 既有活動／團契系列換封面：選照片 → 上傳到網站 → 把網站的圖片連結寫進 Notion
import { request } from './api.js';
import { shrinkImage } from './image.js';
import { node } from './state.js';

// kind: 'event' | 'series'；onDone 在換好之後呼叫（通常是重新載入）
export function coverEditor({ kind, id, hasCover, onDone, noun = '封面' }) {
  const wrap = node('div', '', 'cover-editor');
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png,image/webp,image/heic';
  file.hidden = true;
  const change = node('button', hasCover ? '更換' + noun + '照片' : '新增' + noun + '照片', 'button secondary');
  change.type = 'button';
  const remove = node('button', '移除' + noun, 'button secondary');
  remove.type = 'button';
  remove.hidden = !hasCover;
  const status = node('p', '', 'post-date');
  status.setAttribute('role', 'status');

  async function save(cover) {
    await request('/api/voyage/cover-set', { auth: true, body: { kind, id, cover } });
    status.textContent = cover ? '封面已更新。' : '封面已移除。';
    onDone?.();
  }
  const busy = on => { change.disabled = remove.disabled = on; };

  change.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen) return;
    busy(true);
    status.textContent = '正在處理並上傳照片…';
    try {
      const body = new FormData();
      body.append('image', await shrinkImage(chosen), 'cover.jpg');
      const { url } = await request('/api/voyage/cover', { auth: true, body });
      await save(url);
    } catch (error) {
      status.textContent = error.message || '這張照片無法使用，請換一張 JPG 或 PNG。';
    } finally {
      busy(false);
    }
  });
  remove.addEventListener('click', async () => {
    if (!confirm('要移除封面照片嗎？')) return;
    busy(true);
    try { await save(''); } catch (error) { status.textContent = error.message; } finally { busy(false); }
  });
  wrap.append(change, remove, file, status);
  return wrap;
}

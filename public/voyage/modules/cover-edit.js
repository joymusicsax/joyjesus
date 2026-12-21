// 既有活動／團契系列換封面：選照片 → 上傳到網站 → 把網站的圖片連結寫進 Notion。
// 所有封面按鈕都收在圖片右上角的「編輯封面」，點一下展開；還沒有圖片時也是同一個位置。
import { request } from './api.js';
import { shrinkImage } from './image.js';
import { node } from './state.js';

// src：目前顯示的圖片（沒有就顯示灰色版位）。options：每一個可以換的封面
// [{ kind: 'event' | 'series', id, hasCover, noun }]。onDone 在換好之後呼叫（通常是重新載入）
export function coverFrame({ src, options, onDone }) {
  const frame = node('div', '', 'cover-frame' + (src ? '' : ' empty'));
  if (src) {
    const picture = document.createElement('img');
    picture.src = src;
    picture.alt = '';
    frame.append(picture);
  }
  const menu = node('div', '', 'cover-menu');
  const toggle = node('button', '', 'cover-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.append(node('span', '✎', 'cover-toggle-icon'), node('span', src ? '編輯封面' : '新增封面'));
  const panel = node('div', '', 'cover-panel');
  panel.hidden = true;
  const status = node('p', '', 'post-date');
  status.setAttribute('role', 'status');
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/jpeg,image/png,image/webp,image/heic';
  file.hidden = true;
  let target;

  const busy = on => { for (const button of panel.querySelectorAll('button')) button.disabled = on; };
  async function save(option, cover) {
    await request('/api/voyage/cover-set', { auth: true, body: { kind: option.kind, id: option.id, cover } });
    status.textContent = cover ? '封面已更新。' : '封面已移除。';
    onDone?.();
  }

  for (const option of options) {
    const change = node('button', option.hasCover ? '更換' + option.noun + '照片' : '新增' + option.noun + '照片', 'cover-item');
    change.type = 'button';
    change.addEventListener('click', () => { target = option; file.click(); });
    panel.append(change);
    if (option.hasCover) {
      const remove = node('button', '移除' + option.noun, 'cover-item cover-remove-item');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (!confirm('要移除「' + option.noun + '」嗎？')) return;
        busy(true);
        try { await save(option, ''); } catch (error) { status.textContent = error.message; } finally { busy(false); }
      });
      panel.append(remove);
    }
  }
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen || !target) return;
    busy(true);
    status.textContent = '正在處理並上傳照片…';
    try {
      const body = new FormData();
      body.append('image', await shrinkImage(chosen), 'cover.jpg');
      const { url } = await request('/api/voyage/cover', { auth: true, body });
      await save(target, url);
    } catch (error) {
      status.textContent = error.message || '這張照片無法使用，請換一張 JPG 或 PNG。';
    } finally {
      busy(false);
    }
  });
  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
  });
  panel.append(status, file);
  menu.append(toggle, panel);
  frame.append(menu);
  return frame;
}

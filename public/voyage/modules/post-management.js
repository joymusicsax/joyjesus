import { request } from './api.js';
import { node } from './state.js';

export function ownPostControls(entry, kind, changed, { localDelete, removeOnly = false } = {}) {
  const controls = node('div', '', 'actions');
  const run = (remove, trigger) => {
    const dialog = node('dialog', '', 'crew-dialog');
    const title = remove ? '刪除內容' : '編輯內容';
    const form = node('form', '');
    const input = document.createElement('textarea');
    input.rows = 4;
    input.maxLength = kind === 'feed' ? 1500 : 500;
    input.value = entry.body || '';
    const feedback = node('p', '');
    feedback.setAttribute('role', 'status');
    if (remove) form.append(node('p', '確定要刪除這則內容嗎？'));
    else {
      const label = node('label', entry.kind === 'audio' ? '錄音說明' : '內容');
      label.append(input);
      form.append(label);
    }
    const buttons = node('div', '', 'actions');
    const cancel = node('button', '取消', 'button secondary');
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    const save = node('button', remove ? '確認刪除' : '儲存', 'button');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (save.disabled) return;
      save.disabled = cancel.disabled = true;
      try {
        const result = localDelete ? (await localDelete(), { removed: true }) :
          await request('/api/voyage/post-management', {
            auth: true, body: { kind, id: entry.id, remove, text: input.value },
          });
        dialog.close();
        changed(result);
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        save.disabled = cancel.disabled = false;
      }
    });
    buttons.append(cancel, save);
    form.append(buttons, feedback);
    dialog.append(node('h2', title), form);
    dialog.setAttribute('aria-label', title);
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (trigger.isConnected) trigger.focus();
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  };
  for (const [label, remove] of [['編輯', false], ['刪除', true]]) {
    if ((localDelete || removeOnly) && !remove) continue;
    const button = node('button', label, 'button secondary');
    button.type = 'button';
    button.addEventListener('click', () => run(remove, button));
    controls.append(button);
  }
  return controls;
}

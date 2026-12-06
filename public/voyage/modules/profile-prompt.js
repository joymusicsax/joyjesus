// 登入後，如果基本資料（居住地區、自我介紹）還沒填完，跳出提示。已註冊的舊成員也一樣。
import { request } from './api.js';
import { regions } from './places.js';

function node(tag, text = '', className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function field(label, control, hint) {
  const wrap = node('label', label);
  if (hint) wrap.append(node('small', hint, 'field-hint'));
  wrap.append(control);
  return wrap;
}

function openPrompt(profile) {
  const dialog = node('dialog', '', 'crew-dialog profile-prompt');
  dialog.setAttribute('aria-labelledby', 'profile-prompt-title');
  const title = node('h2', '先讓大家認識你', '');
  title.id = 'profile-prompt-title';
  const lead = node('p', '填好居住地區與自我介紹，新朋友就能找到你。興趣和最近在幹嘛不一定要填，填了各加 5 xp。');

  const form = node('form', '', 'profile-prompt-form');
  const nick = Object.assign(node('input'), { name: 'nick', maxLength: 20, required: true, value: profile.nick || '' });
  const place = Object.assign(node('select'), { name: 'place', required: true });
  place.add(new Option('選擇地區', ''));
  for (const name of regions) place.add(new Option(name, name));
  const other = Object.assign(node('input'), { name: 'placeOther', maxLength: 30 });
  const otherWrap = field('國家或城市', other);
  otherWrap.hidden = true;
  const known = regions.includes(profile.place);
  place.value = known ? profile.place : (profile.place ? '其他' : '');
  other.value = known || !profile.place ? '' : profile.place;
  const syncOther = () => { otherWrap.hidden = place.value !== '其他'; other.required = place.value === '其他'; };
  place.addEventListener('change', syncOther);
  syncOther();
  const interests = Object.assign(node('input'), { name: 'interests', maxLength: 100, value: profile.interests || '', placeholder: '例如：唱詩、登山、手沖咖啡' });
  const lately = Object.assign(node('input'), { name: 'lately', maxLength: 200, value: profile.lately || '', placeholder: '例如：在學烘焙、準備考試' });
  const intro = Object.assign(node('textarea'), { name: 'intro', rows: 3, maxLength: 500, required: true, value: profile.intro || '' });
  const scope = Object.assign(node('select'), { name: 'scope' });
  for (const name of ['全團契', '同船', '只給船長']) scope.add(new Option(name, name));
  scope.value = profile.scope || '全團契';

  const status = node('p', '');
  status.setAttribute('role', 'status');
  const save = Object.assign(node('button', '儲存', 'button'), { type: 'submit' });
  const later = Object.assign(node('button', '稍後再說', 'button secondary'), { type: 'button' });
  later.addEventListener('click', () => dialog.close());
  const actions = node('div', '', 'actions');
  actions.append(save, later);
  form.append(
    field('暱稱', nick), field('居住地區', place), otherWrap,
    field('興趣（非必填）', interests), field('最近在幹嘛（非必填）', lately),
    field('自我介紹', intro), field('誰看得到這些介紹', scope), status, actions,
  );
  form.addEventListener('submit', async event => {
    event.preventDefault();
    save.disabled = true;
    status.textContent = '儲存中…';
    try {
      await request('/api/intro', { auth: true, body: Object.fromEntries(new FormData(form)) });
      document.dispatchEvent(new Event('voyage-official-task-updated'));
      document.dispatchEvent(new Event('voyage-profile-saved'));
      dialog.close();
    } catch (error) {
      status.textContent = error.message;
      save.disabled = false;
    }
  });

  dialog.append(title, lead, form);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

document.addEventListener('voyage-session', event => {
  const { registered, profile } = event.detail || {};
  if (registered && profile && !profile.complete) openPrompt(profile);
});

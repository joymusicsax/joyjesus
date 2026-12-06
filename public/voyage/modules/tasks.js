import { login, request } from './api.js';
import { node, read, write } from './state.js';
import { iconLink } from './icons.js';

const list = document.querySelector('#task-list');
const progress = document.querySelector('#task-progress');
const loginButton = document.querySelector('#task-login');
const actionKey = 'voyage-observed-actions';
const levels = ['初次登船', '開始同行', '參與團契', '操練恩賜', '一起帶領'];
const examples = [
  [
    ['寫下你的自我介紹', '#member', () => Boolean(read('joyjesus-voyage-profile', {}).intro?.trim())],
    ['為一位夥伴禱告', '#prayer-board', () => observed('prayed')],
  ],
  [
    ['完成小船探索問卷', '#survey-small'],
    ['分享一則靈修亮光', '#home', () => observed('shared-light')],
  ],
  [
    ['預習本場經文並提出問題', '#topic', () =>
      Boolean(read('joyjesus-voyage-demo-v1', {}).posts?.some(post => !post.example && post.kind === 'question'))],
    ['參與一場線上聚會', '#gatherings'],
  ],
  [
    ['發佈一段祝福禱告', '#prayer-board', () => observed('published-prayer')],
    ['在團契中分享一段見證', '#gatherings'],
  ],
  [
    ['與同工共同帶領一個環節', '#gatherings'],
    ['發起並完成一場同行活動', '#start-event'],
  ],
];
const checkRoutes = {
  '小船問卷': '#survey-small', '大船問卷': '#survey-big',
  '為你禱告': '#prayer-board', '甲板回應': '#prayer-board',
  '舉手參加': '#gatherings',
};
let official;

function observed(action) {
  return read(actionKey, []).includes(action);
}

document.addEventListener('voyage-preview-action', event => {
  if (!observed(event.detail)) write(actionKey, [...read(actionKey, []), event.detail]);
});

function taskRow(name, state, route) {
  const row = node('li', '', 'task-row');
  row.append(node('span', name), node('span', state, state === '已完成' ? 'task-done' : 'post-date'));
  if (route) {
    const link = iconLink('前往操作：' + name, 'forward');
    link.href = route;
    row.append(link);
  }
  return row;
}

function writtenTask(task, row) {
  const form = node('form', '', 'task-submission');
  const label = node('label', task.prompt || '輸入要提交的任務內容');
  const text = document.createElement('textarea');
  text.rows = 3;
  text.required = true;
  text.minLength = 2;
  text.maxLength = 2000;
  label.append(text);
  const submit = node('button', '送出內容', 'button secondary');
  const feedback = node('p', '');
  feedback.setAttribute('role', 'status');
  form.append(label, submit, feedback);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (text.value.trim().length < 2) {
      feedback.textContent = '請至少輸入兩個字。';
      return;
    }
    submit.disabled = true;
    try {
      await request('/api/task/submit', { auth: true, body: { questId: task.id, text: text.value.trim() } });
      await refreshOfficial();
    } catch (error) {
      feedback.textContent = error.message;
      submit.disabled = false;
    }
  });
  row.append(form);
}

function render() {
  const open = new Set([...list.querySelectorAll('details[open]')].map(section => section.dataset.level));
  list.replaceChildren();
  let total = 0;
  let done = 0;
  const source = official ? levels.map(() => []) : examples;
  if (official) {
    for (const task of official) {
      const stage = Number(String(task.stage || '').match(/[1-5]/)?.[0]) || 1;
      source[stage - 1].push(task);
    }
  }
  source.forEach((tasks, index) => {
    const level = node('details', '');
    level.dataset.level = String(index);
    level.open = open.has(String(index));
    level.append(node('summary', '第 ' + (index + 1) + ' 關｜' + levels[index]));
    const rows = node('ul', '', 'task-rows');
    for (const task of tasks) {
      const [name, route, proof] = official ? [task.name, checkRoutes[task.check], () => task.done > 0] : task;
      const complete = Boolean(proof?.());
      if (!task.locked) {
        total++;
        if (complete) done++;
      }
      const state = complete ? '已完成' : task.locked ? '待解鎖' : task.pending ? '待確認' :
        (!official && !proof ? '待正式紀錄' : '未完成');
      const row = taskRow(name, state, complete || task.locked || task.pending ? undefined : route);
      if (official && !complete && !task.locked && !task.pending && task.check === '文字送出') writtenTask(task, row);
      rows.append(row);
    }
    level.append(tasks.length ? rows : node('p', '這一關目前沒有開放的任務。'));
    list.append(level);
  });
  progress.textContent = '已完成 ' + done + '／' + total + ' 項' + (official ? '（正式任務）' : '（本機操作預覽）');
}

async function refreshOfficial() {
  const data = await request('/api/me', { auth: true });
  if (!data.member) throw new Error('請先完成登船，再查看正式任務。');
  official = data.quests ?? [];
  render();
}

loginButton.addEventListener('click', async () => {
  loginButton.disabled = true;
  try {
    if (await login()) await refreshOfficial();
  } catch (error) {
    progress.textContent = error.message;
  } finally {
    loginButton.disabled = false;
  }
});
function refreshOnDeck() {
  if (location.hash !== '#gifts') return;
  render();
  refreshOfficial().catch(() => {});
}
window.addEventListener('hashchange', refreshOnDeck);
document.addEventListener('voyage-official-task-updated', () => {
  if (official) refreshOfficial().catch(() => {});
});
render();
refreshOnDeck();

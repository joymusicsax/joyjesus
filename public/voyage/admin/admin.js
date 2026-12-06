import { login, request } from '../modules/api.js';
import { node } from '../modules/state.js';

const status = document.querySelector('#admin-status');
const workspace = document.querySelector('#admin-workspace');
const navigation = [...workspace.querySelectorAll('nav a')];
const sections = [...workspace.querySelectorAll(':scope > section')];
const seriesForm = document.querySelector('#series-form');
const seriesStatus = document.querySelector('#series-status');
const crewStatus = document.querySelector('#crew-admin-status');
const weeks = document.querySelector('#series-weeks');
let data;
let crew = [];
let pending = [];
let series = [];
let demo = false;

function button(label, handler) {
  const element = node('button', label, 'button secondary');
  element.type = 'button';
  element.addEventListener('click', handler);
  return element;
}

function pickSection() {
  if (workspace.hidden) return;
  const route = navigation.find(link => link.hash === location.hash && !link.hidden)?.hash || '#overview';
  for (const link of navigation) {
    if (link.hash === route) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const section of sections) section.hidden = '#' + section.id !== route;
}

function summaryCard(count, label) {
  const card = node('article', '', 'card');
  card.append(node('h3', label), node('p', String(count), 'admin-stat'));
  return card;
}

function drawSummary() {
  document.querySelector('#admin-summary').replaceChildren(
    ...(data.supervisor ? [summaryCard(series.length, '團契系列')] : []),
    ...(data.supervisor || data.captain ? [summaryCard(data.boats.length, '可管理小船'), summaryCard(pending.length, '待確認紀錄')] : []),
    ...(data.supervisor || data.events.length ? [summaryCard(data.events.length, '可管理活動')] : []),
  );
  if (!document.querySelector('#admin-summary').children.length) {
    document.querySelector('#admin-summary').append(node('p', '這個帳號目前沒有可管理的小船、系列或活動。'));
  }
}

function setSeries(entry = {}) {
  seriesForm.reset();
  for (const name of ['id', 'name', 'subtitle', 'time', 'meetingUrl']) seriesForm.elements[name].value = entry[name] || '';
  seriesForm.elements.current.checked = Boolean(entry.current);
  for (let index = 0; index < 5; index++) {
    seriesForm.elements['date' + index].value = entry.weeks?.[index]?.date || '';
    seriesForm.elements['topic' + index].value = entry.weeks?.[index]?.topic || '';
  }
  seriesStatus.textContent = '';
  seriesForm.hidden = false;
  seriesForm.elements.name.focus();
}

for (let index = 0; index < 5; index++) {
  const row = node('div', '', 'admin-week');
  for (const [name, label, type] of [
    ['date', '第 ' + (index + 1) + ' 場日期', 'date'],
    ['topic', '第 ' + (index + 1) + ' 場主題', 'text'],
  ]) {
    const field = node('label', label);
    const input = document.createElement('input');
    input.name = name + index;
    input.type = type;
    if (type === 'text') input.maxLength = 80;
    field.append(input);
    row.append(field);
  }
  weeks.append(row);
}

function drawSeries() {
  const list = document.querySelector('#series-list');
  list.replaceChildren();
  if (!series.length) list.append(node('p', '目前沒有團契系列。'));
  for (const entry of series) {
    const card = node('article', '', 'card');
    card.append(node('h3', entry.name), node('p', entry.current ? '目前系列' : '其他系列'));
    const dates = node('ul', '');
    for (const week of entry.weeks || []) {
      const count = entry.roster?.[week.date]?.length;
      dates.append(node('li', week.date + '｜' + (week.topic || '主題未設定') + (count == null ? '' : '・' + count + ' 人舉手')));
    }
    const actions = node('div', '', 'actions');
    actions.append(button('編輯系列', () => setSeries(entry)));
    card.append(dates, actions);
    list.append(card);
  }
}

seriesForm.addEventListener('submit', async event => {
  event.preventDefault();
  const values = new FormData(seriesForm);
  const entry = Object.fromEntries(['id', 'name', 'subtitle', 'time', 'meetingUrl'].map(field => [field, values.get(field)]));
  entry.current = values.has('current');
  entry.weeks = Array.from({ length: 5 }, (_, index) => ({
    date: values.get('date' + index), topic: values.get('topic' + index),
  })).filter(week => week.date);
  if (!entry.weeks.length) {
    seriesStatus.textContent = '請至少填一個聚會日期。';
    return;
  }
  const submit = seriesForm.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    if (demo) {
      if (entry.current) series.forEach(item => { item.current = false; });
      entry.id ||= crypto.randomUUID();
      series = [entry, ...series.filter(item => item.id !== entry.id)];
    } else {
      const saved = await request('/api/series/admin', { auth: true, body: entry });
      entry.id = saved.id;
      seriesForm.elements.id.value = saved.id;
      series = (await request('/api/series/admin', { auth: true })).series;
    }
    seriesForm.elements.id.value = entry.id;
    drawSeries();
    drawSummary();
    seriesStatus.textContent = demo ? '示範系列已儲存於本次預覽。' : '系列已儲存至 Notion。';
  } catch (error) {
    seriesStatus.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

async function confirm(record, action, actions) {
  for (const control of actions.children) control.disabled = true;
  try {
    if (!demo) await request('/api/confirm', { auth: true, body: { logId: record.id, action } });
    pending = pending.filter(item => item.id !== record.id);
    drawPending();
    drawSummary();
    crewStatus.textContent = action === 'confirm' ? '已確認紀錄。' : '已退回紀錄。';
  } catch (error) {
    crewStatus.textContent = error.message;
    for (const control of actions.children) control.disabled = false;
  }
}

function drawPending() {
  const queue = document.querySelector('#pending-list');
  queue.replaceChildren();
  if (!pending.length) queue.append(node('p', '目前沒有待確認紀錄。'));
  for (const record of pending) {
    const row = node('div', '', 'admin-entry');
    const actions = node('div', '', 'actions');
    actions.append(button('確認', () => confirm(record, 'confirm', actions)), button('退回', () => confirm(record, 'reject', actions)));
    row.append(node('strong', record.name), node('p', record.quest || record.kind), actions);
    queue.append(row);
  }
}

const surveyDate = new Intl.DateTimeFormat('zh-TW', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei',
});
const demoSubmissions = [
  { type: '小船問卷', submittedAt: '2026-12-02T20:35:00+08:00', full: '我想認識願意一起讀經的夥伴。\n這個月想為一位夥伴代禱。' },
];

function drawSubmissions(container, submissions) {
  container.replaceChildren();
  const types = [...new Set(['小船問卷', '大船問卷', ...submissions.map(entry => entry.type || '其他問卷')])];
  for (const type of types) {
    const group = node('div', '', 'survey-submission-group');
    const entries = submissions.filter(entry => (entry.type || '其他問卷') === type);
    group.append(node('h4', type));
    if (!entries.length) group.append(node('p', '尚未提交。', 'post-date'));
    for (const [index, entry] of entries.entries()) {
      const details = node('details', '');
      details.open = index === 0;
      const date = entry.submittedAt && new Date(entry.submittedAt);
      const label = date && Number.isFinite(+date) ? surveyDate.format(date) : '提交時間未記錄';
      details.append(node('summary', (index === 0 ? '最新提交｜' : '先前提交｜') + label));
      if (entry.full) details.append(node('p', entry.full, 'survey-answer'));
      else if (entry.answers?.length) {
        const answers = node('dl', '', 'survey-answer');
        for (const answer of entry.answers) answers.append(node('dt', answer.label), node('dd', answer.value));
        details.append(answers);
      } else details.append(node('p', '原始紀錄沒有可顯示的回答。'));
      group.append(details);
    }
    container.append(group);
  }
}

function memberCard(member) {
  const details = node('details', '', 'managed-member');
  const summary = node('summary', member.name + [member.status, member.circle].filter(Boolean)
    .map(value => '・' + value).join(''));
  const content = node('div', '', 'managed-surveys');
  content.setAttribute('aria-live', 'polite');
  details.append(summary, content);
  let loading = false;
  let loaded = false;
  async function loadResponses() {
    if (loaded || loading || !details.open) return;
    loading = true;
    content.replaceChildren(node('p', '正在讀取填表資料…'));
    try {
      const { submissions } = demo ? { submissions: member.submissions || [] } :
        await request('/api/voyage/admin/crew?member=' + encodeURIComponent(member.id), { auth: true });
      if (!details.isConnected) return;
      drawSubmissions(content, submissions);
      loaded = true;
    } catch (error) {
      content.replaceChildren(node('p', error.message), button('重新讀取', loadResponses));
    } finally {
      loading = false;
    }
  }
  details.addEventListener('toggle', loadResponses);
  return details;
}

function drawCrews() {
  const roster = document.querySelector('#managed-crews');
  roster.replaceChildren();
  const groups = [...data.boats];
  if (data.supervisor && crew.some(member => !member.boatId)) groups.push({ id: null, name: '尚未分船' });
  for (const boat of groups) {
    const group = node('details', '', 'admin-entry');
    group.open = groups.length === 1;
    const members = crew.filter(member => member.boatId === boat.id);
    group.append(node('summary', boat.name + '（' + members.length + ' 人）'));
    if (!members.length) group.append(node('p', '這艘小船目前沒有可顯示的船員。'));
    group.append(...members.map(memberCard));
    roster.append(group);
  }
  if (!groups.length) roster.append(node('p', '目前沒有可顯示的船員。'));
  drawPending();
}

function drawEvents() {
  const list = document.querySelector('#managed-events');
  list.replaceChildren();
  if (!data.ownerEnabled && !demo) list.append(node('p', 'Notion 尚未啟用活動發起人欄位。'));
  if (!data.events.length) list.append(node('p', '目前沒有可管理的活動。'));
  for (const event of data.events) {
    const card = node('details', '', 'card');
    const summary = node('summary', event.title);
    const form = node('form', '');
    const title = node('label', '活動名稱');
    const name = document.createElement('input');
    name.value = event.title;
    name.maxLength = 80;
    name.required = true;
    title.append(name);
    const note = node('label', '新增活動公告');
    const announcement = document.createElement('textarea');
    announcement.rows = 3;
    announcement.maxLength = 1500;
    note.append(announcement);
    const actions = node('div', '', 'actions');
    const submit = node('button', '儲存活動', 'button');
    submit.type = 'submit';
    actions.append(submit);
    if (!demo) {
      const discussion = node('a', '開啟活動討論頁');
      discussion.href = '../#event-discussion/' + encodeURIComponent(event.id);
      actions.append(discussion);
    }
    const feedback = node('p', '');
    feedback.setAttribute('role', 'status');
    form.append(title, note, actions, feedback);
    form.addEventListener('submit', async submission => {
      submission.preventDefault();
      if (!name.value.trim()) return;
      submit.disabled = true;
      try {
        const body = { id: event.id, title: name.value.trim(), announcement: announcement.value.trim() };
        if (!demo) await request('/api/voyage/admin/workspace', { auth: true, body });
        summary.textContent = event.title = body.title;
        announcement.value = '';
        feedback.textContent = demo ? '示範活動已更新於本次預覽。' : '活動已更新至 Notion。';
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    card.append(summary, node('p', [event.date?.slice(0, 10), event.region].filter(Boolean).join('・')), form);
    list.append(card);
  }
}

function render() {
  workspace.hidden = false;
  const roles = [data.supervisor && '總管', data.captain && '小組長', data.events.length > 0 && !data.supervisor && '活動發起人'].filter(Boolean);
  document.querySelector('#admin-context').textContent = demo
    ? '示範工作區｜操作只保留在本次預覽。'
    : [data.name, ...roles].filter(Boolean).join('・');
  for (const link of navigation) {
    const hash = link.hash;
    link.hidden = (hash === '#series' && !data.supervisor) ||
      (hash === '#crews' && !data.supervisor && !data.captain) ||
      (hash === '#events' && !data.supervisor && !data.events.length);
  }
  seriesForm.hidden = true;
  drawSummary();
  drawSeries();
  drawCrews();
  drawEvents();
  pickSection();
}

async function loadWorkspace({ initial = false } = {}) {
  workspace.hidden = true;
  const next = await request('/api/voyage/admin/workspace', { auth: true });
  const canManageCrew = next.captain || next.supervisor;
  const [memberData, seriesData, roster] = await Promise.all([
    canManageCrew ? request('/api/me', { auth: true }) : {},
    next.supervisor ? request('/api/series/admin', { auth: true }) : {},
    canManageCrew ? request('/api/voyage/admin/crew', { auth: true }) : {},
  ]);
  if (initial && demo) return;
  data = next;
  crew = roster.members || [];
  pending = memberData.pending || [];
  series = seriesData.series || [];
  demo = false;
  render();
}

document.querySelector('#admin-login').addEventListener('click', async event => {
  const control = event.currentTarget;
  control.disabled = true;
  try {
    status.textContent = '正在驗證身分…';
    if (!await login()) return;
    await loadWorkspace();
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    control.disabled = false;
  }
});
document.querySelector('#admin-demo').addEventListener('click', () => {
  demo = true;
  data = {
    supervisor: true, captain: true, ownerEnabled: true,
    boats: [{ id: 'demo-boat', name: '恩典漂漂船' }],
    events: [{ id: 'demo-event', title: '週末小船交流', date: '2026-12-12', region: '北' }],
  };
  crew = [
    { id: 'demo-en', name: '小恩', boatId: 'demo-boat', status: '待船長聯繫', submissions: demoSubmissions },
    { id: 'demo-ho', name: '阿和', boatId: 'demo-boat' },
  ];
  pending = [{ id: 'demo-log', name: '小恩', quest: '團契出席' }];
  series = [{ id: 'demo-series', name: '在同行中學習彼此相愛', current: true,
    weeks: [{ date: '2026-12-09', topic: '聽見彼此的需要' }] }];
  status.textContent = '';
  render();
});
document.querySelector('#new-series').addEventListener('click', () => setSeries());
window.addEventListener('hashchange', pickSection);
loadWorkspace({ initial: true }).catch(() => {});

import { node } from './state.js';
import { regions } from './places.js';
import { login, request } from './api.js';
import { forgetSource, joinSource } from './source.js';

const account = document.querySelector('#boat-account-status');
const entry = document.querySelector('#boat-line-entry');
const progress = document.querySelector('#survey-progress');
const quizLink = document.querySelector('#take-boat-quiz');
const surveyForm = document.querySelector('#survey-form');
const surveyStatus = document.querySelector('#survey-status');
const surveyLogin = document.querySelector('#survey-login');
const fields = document.querySelector('#survey-fields');
const quiz = document.querySelector('#boat-quiz');
const result = document.querySelector('#boat-result');
const boatStatus = document.querySelector('#boat-status');
const boatNames = ['恩典漂漂船', '浪子返航號', '摩西分海號'];
const questions = [
  ['你和基督信仰的關係，比較像？', '剛開始認識，有點好奇', '已經認識信仰，想用自己的節奏參與', '信仰穩定，想一起參與服事'],
  ['現在的你，最需要的是？', '有人回答我的疑問', '一個可以彈性來去、被接納的地方', '學習怎麼陪伴別人'],
  ['上船之後，你希望…', '慢慢認識耶穌', '有空就參加，不被要求', '和夥伴一起承擔服事'],
];
let member;
let suggested;
let survey;
let routeRequest = 0;

async function loadMember() {
  member = await request('/api/me', { auth: true });
  const boat = member.boat?.name || member.member?.quiz || '';
  account.textContent = boat ? '所屬小船｜' + boat : '目前尚無分船資料。';
  entry.hidden = !boat || !member.entry?.url;
  if (!entry.hidden) entry.href = member.entry.url;
  quizLink.hidden = Boolean(member.member);
  progress.textContent = member.member ? ['small', 'big'].map((type, index) =>
    (index ? '大船問卷' : '小船問卷') + '｜' + (member.survey?.[type] ? '已填寫' : '未填寫')).join('　') : '';
  document.dispatchEvent(new CustomEvent('voyage-boat-loaded', { detail: boat || undefined }));
  return member;
}

async function withLogin(status, callback) {
  try {
    if (await login()) await callback();
  } catch (error) {
    status.textContent = error.message;
    if (error.code === 'NEED_FRIEND') {
      const link = node('a', '加官方帳號好友', 'button');
      link.href = error.addFriendUrl;
      link.target = '_blank';
      link.rel = 'noopener';
      status.append(document.createElement('br'), link);
    }
  }
}

document.querySelector('#boat-login').addEventListener('click', () => withLogin(account, loadMember));
surveyLogin.addEventListener('click', () => withLogin(surveyStatus, showRoute));

function renderQuestion(item) {
  const group = node('fieldset', '', 'survey-question');
  group.append(node('legend', item.q + (item.optional ? '（選填）' : '')));
  if (item.type === 'text') {
    const input = document.createElement(item.short ? 'input' : 'textarea');
    input.name = item.key;
    input.maxLength = 500;
    input.setAttribute('aria-label', item.q);
    input.required = !item.optional;
    group.append(input);
    return group;
  }
  const multiple = ['multi', 'pick'].includes(item.type);
  for (const option of item.options || ['1', '2', '3', '4', '5']) {
    const label = node('label', '', 'module-check');
    const input = document.createElement('input');
    input.type = multiple ? 'checkbox' : 'radio';
    input.name = item.key;
    input.value = option;
    input.required = !multiple && !item.optional;
    if (item.max) input.addEventListener('change', () => {
      if (group.querySelectorAll(':checked').length > item.max) input.checked = false;
    });
    label.append(input, option);
    group.append(label);
  }
  return group;
}

async function showRoute() {
  const route = location.hash;
  const serial = ++routeRequest;
  if (route === '#my-boat') {
    try { await loadMember(); } catch (error) { if (serial === routeRequest) account.textContent = error.message; }
    return;
  }
  if (!['#survey-small', '#survey-big'].includes(route)) return;
  const type = route === '#survey-small' ? 'small' : 'big';
  document.querySelector('#survey-title').textContent = type === 'small' ? '小船問卷' : '大船問卷';
  surveyStatus.textContent = '載入問卷中…';
  document.querySelector('#survey-intro').textContent = '';
  surveyForm.hidden = surveyLogin.hidden = true;
  try {
    const data = await loadMember();
    if (serial !== routeRequest) return;
    const { survey: definition } = await request('/api/survey?type=' + type, { auth: true });
    if (serial !== routeRequest) return;
    survey = { type, ...definition };
    document.querySelector('#survey-intro').textContent = survey.intro;
    fields.replaceChildren();
    for (const section of survey.sections) {
      fields.append(node('h2', section.title));
      if (section.note) fields.append(node('p', section.note));
      fields.append(...section.items.map(renderQuestion));
    }
    surveyStatus.textContent = data.survey?.[type] ? '這份問卷已填寫過，可以再次填寫。' : '';
    surveyForm.hidden = false;
  } catch (error) {
    if (serial !== routeRequest) return;
    surveyStatus.textContent = error.message;
    surveyLogin.hidden = error.status !== 401;
  }
}

surveyForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = surveyForm.querySelector('button');
  button.disabled = true;
  const values = new FormData(surveyForm);
  const answers = {};
  for (const item of survey.sections.flatMap(section => section.items)) {
    answers[item.key] = ['multi', 'pick'].includes(item.type) ? values.getAll(item.key) : values.get(item.key);
  }
  try {
    await request('/api/survey', { auth: true, body: { type: survey.type, answers } });
    document.dispatchEvent(new Event('voyage-official-task-updated'));
    surveyStatus.textContent = '問卷已送出。回到我的小船可查看分船及登船口。';
  } catch (error) {
    surveyStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});


const place = result.elements.place;
for (const name of regions) place.add(new Option(name, name));
place.addEventListener('change', () => {
  document.querySelector('#join-other').hidden = place.value !== '其他';
  result.elements.placeOther.required = place.value === '其他';
});
document.querySelector('#boat-questions').append(...questions.map(([q, ...options], index) =>
  renderQuestion({ q, key: String(index), type: 'single', options })));
quiz.addEventListener('submit', event => {
  event.preventDefault();
  const answers = [...new FormData(quiz).values()].map((answer, index) => questions[index].indexOf(answer) - 1);
  const counts = boatNames.map((_, index) => answers.filter(answer => answer === index).length);
  const max = Math.max(...counts);
  suggested = boatNames[counts[answers[0]] === max ? answers[0] : counts.indexOf(max)];
  document.querySelector('#boat-result-name').textContent = '分流結果｜' + suggested;
  result.hidden = false;
});
result.addEventListener('submit', async event => {
  event.preventDefault();
  const button = result.querySelector('button');
  button.disabled = true;
  try {
    await withLogin(boatStatus, async () => {
      await request('/api/join', { auth: true, body: { ...Object.fromEntries(new FormData(result)), boat: suggested, from: joinSource() } });
      forgetSource();
      location.hash = '#my-boat';
    });
  } finally { button.disabled = false; }
});

window.addEventListener('hashchange', showRoute);
showRoute();

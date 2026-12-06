import { node, read, write } from './state.js';

const key = 'joyjesus-voyage-events';
const samples = [
  { id: 'series-main', title: '聽見彼此的需要', date: '2026-12-09T20:00', place: '線上團契', notes: '路加福音 10:25–37' },
  { id: 'sample-local', title: '週末小船交流', date: '2026-12-12T15:00', place: '臺北市（示範聚會點）', notes: '和小船夥伴一起讀經、分享近況。' },
  { id: 'series-prayer', title: '一起為夥伴禱告', date: '2026-12-16T20:00', place: '線上團契', notes: '分享這週想一起禱告的事。' },
  { id: 'sample-reading', title: '從經文到生活', date: '2026-12-19T15:00', place: '臺北市（示範聚會點）', notes: '帶一段印象深刻的經文來交流。' },
  { id: 'series-recap', title: '回顧這個月的同行', date: '2026-12-23T20:00', place: '線上團契', notes: '分享本月學到的一個行動。' },
];
const form = document.querySelector('#event-form');
const status = document.querySelector('#event-status');
const list = document.querySelector('#event-list');
const meetingStatus = document.querySelector('#meeting-status');
const panel = document.querySelector('#event-discussion-panel');
const dialog = document.querySelector('#calendar-dialog');
const calendarLink = document.querySelector('#calendar-download');
const cancelJoin = document.querySelector('#calendar-cancel');
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });
let events = read(key, []);
let editing;
let reminder;
let calendarUrl;

function activityFor(event) {
  const joined = event.id === 'series-main' && read('voyage-meeting-rsvp', false);
  return read('voyage-event-participation-' + event.id, { joined, replies: [] });
}

function storeActivity(event, activity, feedback, message) {
  return write('voyage-event-participation-' + event.id, activity, feedback, message);
}

function calendarDate(date) {
  return date.toISOString().replace(/[-:]|\.\d{3}/g, '');
}

function calendarText(text) {
  return text.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[;,]/g, character => '\\' + character);
}

function showCalendar(event, joinButton, justJoined) {
  reminder = { event, joinButton };
  const start = new Date(event.date + ':00+08:00');
  document.querySelector('#calendar-message').textContent = event.title + '・' + dateFormat.format(start) + '（台灣時間）';
  cancelJoin.hidden = justJoined;
  const content = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JoyJesus//Voyage//ZH', 'BEGIN:VEVENT',
    'UID:' + event.id + '@joyjesus.com', 'DTSTAMP:' + calendarDate(new Date()),
    'DTSTART:' + calendarDate(start), 'SUMMARY:' + calendarText(event.title),
    'LOCATION:' + calendarText(event.place), 'DESCRIPTION:' + calendarText(event.notes),
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(foldCalendarLine).join('\r\n');
  if (calendarUrl) URL.revokeObjectURL(calendarUrl);
  calendarUrl = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
  calendarLink.href = calendarUrl;
  dialog.showModal();
}

function foldCalendarLine(line) {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

function updateJoinButton(button, joined) {
  button.textContent = joined ? '已參加' : '參加';
  button.setAttribute('aria-pressed', String(joined));
}

cancelJoin.addEventListener('click', () => {
  const { event, joinButton } = reminder;
  const next = { ...activityFor(event), joined: false };
  if (!storeActivity(event, next, meetingStatus, '已取消參加。')) return;
  updateJoinButton(joinButton, false);
  dialog.close();
});

function renderCards() {
  list.replaceChildren();
  const entries = [...events, ...samples].sort((first, second) => first.date.localeCompare(second.date));
  for (const event of entries) {
    const card = node('article', '', 'card gathering-card');
    const [, month, day] = event.date.slice(0, 10).split('-');
    const date = node('time', Number(month) + '/' + Number(day), 'gathering-date');
    date.dateTime = event.date;
    const content = node('div', '', 'gathering-content');
    const title = node('h2', event.title);
    const actions = node('div', '', 'gathering-actions');
    const discuss = node('a', '討論', 'button secondary');
    discuss.href = event.id === 'series-main' ? '#topic' : '#event-discussion/' + event.id;
    const join = node('button', '', 'button secondary');
    join.type = 'button';
    updateJoinButton(join, activityFor(event).joined);
    join.addEventListener('click', () => {
      const activity = activityFor(event);
      if (!activity.joined) {
        if (!storeActivity(event, { ...activity, joined: true }, meetingStatus, '已登記參加。')) return;
        updateJoinButton(join, true);
      }
      showCalendar(event, join, !activity.joined);
    });
    actions.append(discuss, join);
    content.append(title, actions);
    card.append(date, content);
    list.append(card);
  }
}

function startEdit(event) {
  editing = event;
  for (const key of ['title', 'date', 'place', 'notes']) form.elements[key].value = event[key];
  form.querySelector('button').textContent = '儲存活動修改';
  location.hash = '#start-event';
}

function renderDiscussion() {
  if (!location.hash.startsWith('#event-discussion/')) return;
  const id = location.hash.slice('#event-discussion/'.length);
  const event = [...events, ...samples].find(entry => entry.id === id);
  const heading = document.querySelector('#event-discussion-title');
  heading.textContent = event?.title ?? '活動討論';
  panel.replaceChildren();
  if (!event) {
    panel.append(node('p', '找不到這場聚會。'));
    return;
  }
  const card = node('article', '', 'card');
  card.append(node('p', event.place), node('p', event.notes, 'post-text'));
  if (events.includes(event)) {
    const edit = node('button', '編輯活動', 'button secondary');
    edit.type = 'button';
    edit.addEventListener('click', () => startEdit(event));
    card.append(edit);
  }
  const replies = node('div', '');
  function drawReplies() {
    replies.replaceChildren(...activityFor(event).replies.map(message => node('p', message, 'reply')));
  }
  drawReplies();
  const replyForm = node('form', '');
  const label = node('label', '活動留言');
  const input = document.createElement('input');
  input.required = true;
  input.maxLength = 500;
  label.append(input);
  const send = node('button', '留言', 'button secondary');
  send.type = 'submit';
  const feedback = node('p', '');
  feedback.setAttribute('role', 'status');
  replyForm.append(label, send, feedback);
  replyForm.addEventListener('submit', submission => {
    submission.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    const activity = activityFor(event);
    if (storeActivity(event, { ...activity, replies: [...activity.replies, message] }, feedback, '已儲存留言（本機）。')) {
      input.value = '';
      drawReplies();
    }
  });
  card.append(replies, replyForm);
  panel.append(card);
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
  if (Object.values(values).some(value => !value)) {
    status.textContent = '請填寫每項活動資料。';
    return;
  }
  const entry = { id: editing?.id ?? crypto.randomUUID(), ...values };
  const next = editing ? events.map(item => item.id === entry.id ? entry : item) : [entry, ...events];
  if (!write(key, next, status, '活動已儲存（本機）。')) return;
  events = next;
  editing = undefined;
  form.reset();
  form.querySelector('button').textContent = '儲存活動';
  renderCards();
  location.hash = '#event-discussion/' + entry.id;
});

window.addEventListener('hashchange', renderDiscussion);
renderCards();
renderDiscussion();

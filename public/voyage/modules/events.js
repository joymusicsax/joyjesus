import { node, read, write } from './state.js';

const key = 'joyjesus-voyage-events';
const seed = { id: 'sample-local', title: '週末小船交流', date: '', place: '臺北市（示範聚會點）', notes: '團契夥伴可一起讀經，也可以帶一道點心來分享。' };
const form = document.querySelector('#event-form');
const status = document.querySelector('#event-status');
const list = document.querySelector('#event-list');
const meeting = document.querySelector('#raise-hand');
const meetingStatus = document.querySelector('#meeting-status');
let events = read(key, []);
let participation = read('voyage-meeting-rsvp', false);
let editing;

function drawMeeting() {
  meeting.textContent = participation ? '取消舉手' : '舉手參與';
  meeting.setAttribute('aria-pressed', String(participation));
  meetingStatus.textContent = participation ? '已登記參與（本機）。' : '';
}

meeting.addEventListener('click', () => {
  if (write('voyage-meeting-rsvp', !participation, meetingStatus)) {
    participation = !participation;
    drawMeeting();
  }
});

function startEdit(event) {
  editing = event;
  for (const key of ['title', 'date', 'place', 'notes']) form.elements[key].value = event[key];
  form.querySelector('button').textContent = '儲存活動修改';
  location.hash = '#start-event';
}

function renderEvents(openId) {
  list.replaceChildren();
  const date = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
  for (const event of [...events, seed]) {
    const details = node('details', '', 'event-item');
    details.open = event.id === openId;
    details.append(node('summary', event.title), node('p', event.place), node('p', event.notes, 'post-text'));
    if (event.date) details.append(node('p', date.format(new Date(event.date))));
    else details.append(node('p', '日期由發起人發布。'));
    const feedback = node('p', '');
    feedback.setAttribute('role', 'status');
    const activityKey = 'voyage-event-participation-' + event.id;
    let activity = read(activityKey, { joined: false, replies: [] });
    const actions = node('div', '', 'actions');
    const join = node('button', activity.joined ? '取消報名' : '報名活動', 'button secondary');
    join.type = 'button';
    join.addEventListener('click', () => {
      const next = { ...activity, joined: !activity.joined };
      if (write(activityKey, next, feedback, next.joined ? '已報名（本機）。' : '已取消報名。')) {
        activity = next;
        join.textContent = activity.joined ? '取消報名' : '報名活動';
      }
    });
    actions.append(join);
    if (event.id !== seed.id) {
      const edit = node('button', '編輯活動', 'button secondary');
      edit.type = 'button';
      edit.addEventListener('click', () => startEdit(event));
      actions.append(edit);
    }
    details.append(actions);
    const replies = node('div', '');
    function drawReplies() {
      replies.replaceChildren(...activity.replies.map(message => node('p', message, 'reply')));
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
    replyForm.append(label, send);
    replyForm.addEventListener('submit', submission => {
      submission.preventDefault();
      const message = input.value.trim();
      if (!message) return;
      const next = { ...activity, replies: [...activity.replies, message] };
      if (write(activityKey, next, feedback, '已儲存留言（本機）。')) {
        activity = next;
        input.value = '';
        drawReplies();
      }
    });
    details.append(replies, replyForm, feedback);
    list.append(details);
  }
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
  renderEvents(entry.id);
  location.hash = '#gatherings';
});

drawMeeting();
renderEvents();

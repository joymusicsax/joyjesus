import { postActions } from './post-actions.js';
import { replyPanel } from './replies.js';
import { node, read, write } from './state.js';

import { login, request } from './api.js';
import { iconLink } from './icons.js';

const form = document.querySelector('#event-form');
const status = document.querySelector('#event-status');
const list = document.querySelector('#event-list');
const bulletin = document.querySelector('#bulletin-events');
const meetingStatus = document.querySelector('#meeting-status');
const panel = document.querySelector('#event-discussion-panel');
const dialog = document.querySelector('#calendar-dialog');
const calendarLink = document.querySelector('#calendar-download');
const cancelJoin = document.querySelector('#calendar-cancel');
const taipeiDayFormat = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Taipei' });
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Taipei' });
const reload = document.querySelector('#reload-events');
const advanced = document.querySelector('#event-advanced');
let events = [];
let upcomingSeries = [];
let eventsFailed = false;
let seriesFailed = false;
let discussionRequest = 0;
let reminder;
let calendarUrl;

function activityFor(event) {
  return read('voyage-event-participation-' + event.id, { joined: false, replies: [] });
}

// 把「參加」登記到伺服器（待船長確認出席）。失敗不影響本機的參加紀錄。
async function reportAttendance(event, on) {
  try { await request('/api/voyage/event-attend', { auth: true, body: { id: event.id, on } }); }
  catch (error) { meetingStatus.textContent = error.message; }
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
  const allDay = /^\d{4}-\d{2}-\d{2}$/.test(event.date);
  const start = allDay ? null : new Date(event.date);
  const date = allDay ? event.date : dateFormat.format(start) + '（台灣時間）';
  document.querySelector('#calendar-message').textContent = event.title + '・' + date;
  cancelJoin.hidden = justJoined;
  const content = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JoyJesus//Voyage//ZH', 'BEGIN:VEVENT',
    'UID:' + event.id + '@joyjesus.com', 'DTSTAMP:' + calendarDate(new Date()),
    (allDay ? 'DTSTART;VALUE=DATE:' + event.date.replace(/-/g, '') : 'DTSTART:' + calendarDate(start)), 'SUMMARY:' + calendarText(event.title),
    'LOCATION:' + calendarText(event.place || ''), 'DESCRIPTION:' + calendarText(event.note || ''),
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
  reportAttendance(event, false);
  dialog.close();
});

const dayFormat = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', weekday: 'narrow' });
const clockFormat = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false });

function dateLabel(value) {
  const day = dayFormat.format(new Date(value));
  return value.length === 10 ? day : day + ' ' + clockFormat.format(new Date(value));
}

function dateInTaipei(value) {
  return value.length === 10 ? value : taipeiDayFormat.format(new Date(value));
}

function seriesWeeks() {
  return upcomingSeries.flatMap(entry => entry.weeks.map(week => ({ entry, week })))
    .sort((first, second) => first.week.date.localeCompare(second.week.date));
}

function upcomingCard({ date, title, href, image }) {
  const card = document.createElement('a');
  card.className = 'upcoming-card';
  card.href = href;
  const picture = node('span', '', 'upcoming-image');
  const fallback = () => { picture.textContent = dayFormat.format(new Date(date)).split(/[（(]/)[0]; };
  if (image) {
    const img = document.createElement('img');
    img.src = image;
    img.alt = '';
    img.addEventListener('error', fallback);
    picture.append(img);
  } else fallback();
  card.append(picture, node('span', dayFormat.format(new Date(date)), 'upcoming-date'), node('strong', title));
  return card;
}

// 首頁「近期活動」：聚會與團契系列合在一起，由近到遠
function renderBulletin() {
  const items = [
    ...events.map(event => ({ date: event.date, title: event.title, href: '#event-discussion/' + event.id })),
    ...seriesWeeks().map(({ entry, week }) => ({ date: week.date, title: week.topic || entry.name, href: '#series-discussion/' + entry.id + '.' + week.n, image: entry.visual })),
  ].sort((first, second) => dateInTaipei(first.date).localeCompare(dateInTaipei(second.date))).slice(0, 8);
  if (items.length) bulletin.replaceChildren(...items.map(upcomingCard));
  else bulletin.replaceChildren(node('p', eventsFailed || seriesFailed ? '目前無法載入近期活動。' : '目前沒有近期活動。'));
  renderNextMeeting();
}

async function setAttendance(entry, week, on, button, feedback) {
  button.disabled = true;
  feedback.textContent = '';
  try {
    const result = await request('/api/series/report', { auth: true, body: { thread: entry.id + '.' + week.n, date: week.date, on } });
    const joined = result.on ?? Boolean(result.already);
    entry.attendance = { ...entry.attendance, [week.date]: joined ? (entry.attendance?.[week.date] === '已確認' ? '已確認' : '待確認') : undefined };
    renderNextMeeting();
    renderSeries();
  } catch (error) {
    feedback.textContent = error.message;
    button.disabled = false;
  }
}

function renderNextMeeting() {
  const next = seriesWeeks()[0];
  for (const bar of document.querySelectorAll('.next-meeting')) {
    bar.hidden = !next;
    if (!next) continue;
    const { entry, week } = next;
    const status = entry.attendance?.[week.date];
    const joined = ['待確認', '已確認'].includes(status);
    const toggle = node('button', '', 'switch');
    toggle.type = 'button';
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(joined));
    toggle.setAttribute('aria-label', '參加 ' + dayFormat.format(new Date(week.date)) + ' 的聚會');
    toggle.disabled = status === '已確認';
    const feedback = node('span', '', 'next-feedback');
    feedback.setAttribute('role', 'status');
    toggle.addEventListener('click', () => setAttendance(entry, week, !joined, toggle, feedback));
    bar.replaceChildren(node('span', '下場聚會你會參加嗎？', 'next-question'), node('span', dayFormat.format(new Date(week.date)), 'next-date'),
      node('span', '否', 'next-no'), toggle, node('span', '參加', 'next-yes'), feedback);
  }
}

function renderCards() {
  list.replaceChildren();
  for (const event of events) {
    const card = node('article', '', 'calendar-card');
    const top = node('div', '', 'calendar-top');
    top.append(node('time', dateLabel(event.date), 'calendar-date'),
      node('span', event.type || '聚會', 'type-tag' + (event.type === '團契活動' ? ' type-activity' : '')));
    const title = node('h3', '');
    const open = node('a', event.title);
    open.href = '#event-discussion/' + event.id;
    title.append(open);
    const note = node('p', event.note || '【地區：' + (event.region || '其他') + '】', 'calendar-note');
    const actions = node('div', '', 'gathering-actions');
    if (event.category === 'service') actions.append(node('span', '服務', 'event-region'));
    const join = node('button', '', 'button secondary');
    join.type = 'button';
    updateJoinButton(join, activityFor(event).joined);
    join.addEventListener('click', () => {
      const activity = activityFor(event);
      if (!activity.joined) {
        if (!storeActivity(event, { ...activity, joined: true }, meetingStatus, '已登記參加。')) return;
        updateJoinButton(join, true);
        reportAttendance(event, true);
      }
      showCalendar(event, join, !activity.joined);
    });
    actions.append(join);
    card.append(top, title, note, actions,
      postActions('event', event.id, replyPanel('event', event.id, [], event), eventShareOptions(event)));
    list.append(card);
  }
}

async function loadEvents(fresh = false) {
  reload.hidden = true;
  meetingStatus.textContent = '正在載入 Notion 聚會…';
  try {
    const data = await request('/api/public/events', { fresh });
    const today = taipeiDayFormat.format(new Date());
    events = data.events.filter(event => event.date && Number.isFinite(Date.parse(event.date)) && dateInTaipei(event.date) >= today);
    eventsFailed = false;
    renderCards();
    renderBulletin();
    const featured = events.find(event => event.featured) || events[0];
    if (featured) {
      const topic = iconLink('開啟場次內容：' + featured.title, 'discussion');
      topic.href = '#event-discussion/' + featured.id;
      document.querySelector('#topic-source').replaceChildren(node('h2', featured.title), topic,
        postActions('event', featured.id, replyPanel('event', featured.id, [], featured), eventShareOptions(featured)));
    }
    meetingStatus.textContent = events.length ? '' : '目前沒有已排定的聚會。';
  } catch (error) {
    meetingStatus.textContent = error.message;
    eventsFailed = true;
    renderBulletin();
    reload.hidden = false;
  }
}

function safeLink(value) {
  try {
    const url = new URL(value);
    if (['https:', 'http:'].includes(url.protocol)) return url.href;
  } catch {}
  return '';
}

function renderBlock(block) {
  if (block.type === 'divider') return document.createElement('hr');
  if (block.type === 'image' && safeLink(block.url)) {
    const img = document.createElement('img');
    img.src = safeLink(block.url);
    img.alt = '';
    img.className = 'event-image';
    return img;
  }
  const tag = block.type?.startsWith('heading_') ? 'h2' : (block.type === 'quote' ? 'blockquote' : 'p');
  const item = node(tag, block.text || '', 'post-text');
  if (safeLink(block.link) && block.text) {
    const link = iconLink('開啟連結：' + block.text, 'external');
    link.href = safeLink(block.link);
    item.append(' ', link);
  }
  return item;
}

function eventShareOptions(event) {
  const activity = event.type === '團契活動' || event.category === 'service';
  const when = event.startsAt || event.date || '';
  const date = when.length > 10 && Number.isFinite(Date.parse(when)) ? dateFormat.format(new Date(when)) : when;
  const note = (event.note || '').replace(/^【地區：[^】]+】/, '').trim();
  const excerpts = activity ? [] : (event.blocks || [])
    .filter(block => block.text && /經文|讀經|討論|提問|[？?]/.test(block.text))
    .map(block => block.text.trim()).filter(Boolean).slice(0, 3);
  return {
    shareKind: activity ? 'activity' : 'event',
    content: {
      label: activity ? '團契活動' : '聚會主題',
      title: event.title,
      meta: [date, event.region].filter(Boolean).join('・'),
      body: [note, ...excerpts].filter(Boolean).join('\n').slice(0, 1500),
    },
  };
}

const seriesList = document.querySelector('#gathering-series-list');
const seriesStatus = document.querySelector('#gathering-series-status');
let seriesLoading;
let seriesLoaded = false;

function seriesWeekCard(entry, week) {
  const thread = entry.id + '.' + week.n;
  const name = week.topic || '第 ' + week.n + ' 週';
  const card = node('article', '', 'series-card');
  const picture = node('span', '', 'series-image');
  const fallback = () => { picture.textContent = Number(week.date.slice(5, 7)) + '/' + Number(week.date.slice(8, 10)); };
  if (entry.visual) {
    const img = document.createElement('img');
    img.src = entry.visual;
    img.alt = '';
    img.addEventListener('error', fallback);
    picture.append(img);
  } else fallback();
  const content = node('div', '', 'gathering-content');
  const actions = node('div', '', 'gathering-actions');
  const discuss = node('a', '＋ 參與討論', 'discuss-link');
  discuss.href = '#series-discussion/' + thread;
  const join = node('button', '', 'button secondary');
  join.type = 'button';
  const feedback = node('p', '', 'post-date series-week-feedback');
  feedback.setAttribute('role', 'status');
  const attendance = entry.attendance?.[week.date];
  const joined = ['待確認', '已確認'].includes(attendance);
  updateJoinButton(join, joined);
  join.disabled = attendance === '已確認';
  join.addEventListener('click', () => setAttendance(entry, week, !joined, join, feedback));
  actions.append(discuss, join);
  content.append(node('h3', name), node('p', dayFormat.format(new Date(week.date)) + '・' + entry.name, 'post-date'), actions, feedback);
  card.append(picture, content);
  return card;
}

function renderSeries() {
  seriesList.replaceChildren(...upcomingSeries.map(entry => {
    const group = node('details', '', 'gathering-series-group');
    group.open = entry.current;
    const title = node('summary', entry.name);
    if (entry.current) title.append(' ', node('span', '目前系列', 'event-region'));
    group.append(title);
    if (entry.subtitle) group.append(node('p', entry.subtitle));
    group.append(...entry.weeks.map(week => seriesWeekCard(entry, week)));
    return group;
  }));
}

function loadSeries(fresh = false) {
  if ((seriesLoaded && !fresh) || seriesLoading) return;
  seriesStatus.textContent = '正在載入團契系列…';
  seriesLoading = request('/api/voyage/series', { auth: true, fresh }).then(({ series }) => {
    upcomingSeries = series;
    seriesFailed = false;
    renderBulletin();
    renderSeries();
    seriesStatus.textContent = series.length ? '' : '目前沒有近期團契聚會。';
    seriesLoaded = true;
  }).catch(error => {
    seriesFailed = true;
    seriesStatus.textContent = error.message;
    renderBulletin();
    reload.hidden = false;
  }).finally(() => { seriesLoading = null; });
}

async function renderDiscussion() {
  const serial = ++discussionRequest;
  if (!location.hash.startsWith('#event-discussion/')) return;
  const [id, section] = location.hash.slice('#event-discussion/'.length).split('/');
  const heading = document.querySelector('#event-discussion-title');
  heading.textContent = events.find(entry => entry.id === id)?.title || '活動討論';
  panel.replaceChildren(node('p', '載入團契內容中…'));
  let event;
  try {
    event = await request('/api/event?id=' + encodeURIComponent(id), { auth: true });
  } catch (error) {
    if (serial !== discussionRequest) return;
    panel.replaceChildren(node('p', error.message));
    if (error.status === 401) {
      const signIn = node('button', 'LINE 登入', 'button');
      signIn.addEventListener('click', async () => {
        try { if (await login()) renderDiscussion(); }
        catch (failure) { panel.append(node('p', failure.message)); }
      });
      panel.append(signIn);
    }
    return;
  }
  if (serial !== discussionRequest) return;
  heading.textContent = event.title;
  panel.replaceChildren();
  const card = node('article', '', 'card');
  card.append(node('p', (event.date || '') + '・' + (event.region || '其他'), 'eyebrow'));
  if (event.note) card.append(node('p', event.note.replace(/^【地區：[^】]+】/, ''), 'post-text'));
  if (event.speaker) card.append(node('p', '主講｜' + event.speaker));
  if (event.host) card.append(node('p', '主持｜' + event.host));
  if (safeLink(event.link)) {
    const link = iconLink('開啟聚會連結', 'external');
    link.href = safeLink(event.link);
    card.append(link);
  }
  if (event.cover) card.append(renderBlock({ type: 'image', url: event.cover }));
  card.append(...event.blocks.map(renderBlock));
  const options = eventShareOptions(event);
  const comments = replyPanel('event', event.id, activityFor(event).replies, { title: event.title, date: event.startsAt || event.date });
  if (options.shareKind === 'activity' && (event.startsAt || event.date)) {
    const join = node('button', '', 'button secondary');
    join.type = 'button';
    const calendarEvent = { ...event, date: event.startsAt || event.date };
    updateJoinButton(join, activityFor(event).joined);
    join.addEventListener('click', () => {
      const current = activityFor(event);
      if (!current.joined && !storeActivity(event, { ...current, joined: true }, meetingStatus, '已登記參加。')) return;
      updateJoinButton(join, true);
      if (!current.joined) reportAttendance(event, true);
      showCalendar(calendarEvent, join, !current.joined);
    });
    if (new URL(location.href).searchParams.get('action') === 'join') {
      card.append(node('p', '按下參加即可登記並加入行事曆。'));
    }
    card.append(join);
  }
  card.append(postActions('event', event.id, comments, options));
  panel.append(card);
  const action = new URL(location.href).searchParams;
  if (section === 'comments' || (action.get('event') === event.id && action.get('action') === 'comments')) comments.open = true;
  if (options.shareKind === 'activity' && action.get('event') === event.id && action.get('action') === 'join') {
    const join = [...card.querySelectorAll('button')].find(button => ['參加', '已參加'].includes(button.textContent));
    join?.focus();
  }
}

function updateService() {
  const service = location.hash === '#start-service';
  const fields = document.querySelector('#event-service');
  fields.hidden = fields.disabled = !service;
  form.elements.category.value = service ? 'service' : 'activity';
  document.querySelector('#new-event-title').textContent = service ? '發起服務' : '發起活動';
}
window.addEventListener('hashchange', updateService);
updateService();
function updateMode() {
  advanced.hidden = advanced.disabled = form.elements.mode.value !== 'advanced';
}
form.elements.mode.addEventListener('change', updateMode);
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  updateService();
  const values = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
  button.disabled = true;
  status.textContent = '正在發佈到 Notion…';
  try {
    try { sessionStorage.setItem('voyage-event-form', JSON.stringify(values)); } catch {}
    if (!await login()) return;
    const entry = await request('/api/voyage/events', { auth: true, body: values });
    status.textContent = '已發佈到 Notion。';
    try { sessionStorage.removeItem('voyage-event-form'); } catch {}
    form.reset();
    updateMode();
    location.hash = '#event-discussion/' + entry.id;
    await loadEvents(true);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

reload.addEventListener('click', () => {
  loadEvents(true);
  loadSeries(true);
});
window.addEventListener('hashchange', () => loadSeries());
window.addEventListener('hashchange', renderDiscussion);
try {
  const draft = JSON.parse(sessionStorage.getItem('voyage-event-form'));
  if (draft) for (const [name, value] of Object.entries(draft)) {
    if (name !== 'category' && form.elements[name]) form.elements[name].value = value;
  }
} catch {}
updateMode();
loadEvents();
loadSeries();
renderDiscussion();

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

function gatheringDate(value) {
  const taipeiDay = dateInTaipei(value);
  const [, month, day] = taipeiDay.split('-');
  const date = node('time', Number(month) + '/' + Number(day), 'gathering-date');
  date.dateTime = value;
  return date;
}

function dateInTaipei(value) {
  return value.length === 10 ? value : taipeiDayFormat.format(new Date(value));
}

function renderBulletin() {
  const physical = events.filter(event => event.kind === '實體');
  const series = upcomingSeries[0];
  const week = series?.weeks[0];
  const rows = [
    ['實體', 'discussion', physical.find(event => event.featured) || physical[0], eventsFailed],
    ['線上', 'discussion', week && {
      date: week.date, title: week.topic || series.name, href: '#series-discussion/' + series.id + '.' + week.n,
    }, seriesFailed],
  ].map(([kind, icon, event, failed]) => {
    if (!event) return node('p', failed ? '目前無法載入' + kind + '聚會。' : '目前沒有近期' + kind + '聚會。');
    const row = iconLink('開啟' + kind + '聚會：' + event.title, icon);
    row.classList.add('card', 'gathering-card', 'bulletin-event');
    row.href = event.href || '#event-discussion/' + event.id + '/comments';
    const content = node('div', '', 'bulletin-event-text');
    content.append(node('span', kind + '聚會', 'eyebrow'), node('strong', event.title));
    row.prepend(gatheringDate(event.date), content);
    return row;
  });
  bulletin.replaceChildren(...rows);
}

function renderCards() {
  list.replaceChildren();
  const entries = events;
  for (const event of entries) {
    const card = node('article', '', 'card gathering-card');
    const date = gatheringDate(event.date);
    const content = node('div', '', 'gathering-content');
    const title = node('h2', event.title);
    const header = node('div', '', 'gathering-card-heading');
    header.append(title, node('span', event.region || '其他', 'event-region'));
    if (event.category === 'service') header.append(node('span', '服務', 'event-region'));
    const actions = node('div', '', 'gathering-actions');
    const discuss = iconLink('留言：' + event.title, 'discussion');
    discuss.classList.add('button', 'secondary');
    discuss.href = '#event-discussion/' + event.id + '/comments';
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
    content.append(header, actions);
    card.append(date, content);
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
  const card = node('article', '', 'card gathering-card');
  const content = node('div', '', 'gathering-content');
  const actions = node('div', '', 'gathering-actions');
  const discuss = iconLink('留言：' + name, 'discussion');
  discuss.classList.add('button', 'secondary');
  discuss.href = '#series-discussion/' + thread;
  const join = node('button', '', 'button secondary');
  join.type = 'button';
  const feedback = node('p', '', 'post-date series-week-feedback');
  feedback.setAttribute('role', 'status');
  const attendance = entry.attendance?.[week.date];
  let joined = ['待確認', '已確認'].includes(attendance);
  updateJoinButton(join, joined);
  if (attendance === '已確認') join.disabled = true;
  join.addEventListener('click', async () => {
    join.disabled = true;
    try {
      const result = await request('/api/series/report', {
        auth: true, body: { thread, date: week.date, on: !joined },
      });
      joined = result.on ?? Boolean(result.already);
      updateJoinButton(join, joined);
      feedback.textContent = joined ? '已登記參加。' : '已取消參加。';
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      join.disabled = false;
    }
  });
  actions.append(discuss, join);
  content.append(node('strong', name), actions, feedback);
  card.append(gatheringDate(week.date), content);
  return card;
}

function loadSeries(fresh = false) {
  if ((seriesLoaded && !fresh) || seriesLoading) return;
  seriesStatus.textContent = '正在載入團契系列…';
  seriesLoading = request('/api/voyage/series', { auth: true, fresh }).then(({ series }) => {
    upcomingSeries = series;
    seriesFailed = false;
    renderBulletin();
    seriesList.replaceChildren(...series.map(entry => {
      const group = node('details', '', 'gathering-series-group');
      group.open = entry.current;
      const title = node('summary', entry.name);
      if (entry.current) title.append(' ', node('span', '目前系列', 'event-region'));
      group.append(title);
      if (entry.subtitle) group.append(node('p', entry.subtitle));
      group.append(...entry.weeks.map(week => seriesWeekCard(entry, week)));
      return group;
    }));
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
  if (location.hash.startsWith('#series-discussion/')) {
    const thread = location.hash.slice('#series-discussion/'.length);
    const heading = document.querySelector('#event-discussion-title');
    heading.textContent = '團契聚會討論';
    panel.replaceChildren(node('p', '正在載入團契聚會…'));
    try {
      const { week } = await request('/api/voyage/series?week=' + encodeURIComponent(thread), { auth: true });
      if (serial !== discussionRequest) return;
      heading.textContent = week.topic || '第 ' + week.n + ' 週';
      const card = node('article', '', 'card');
      const comments = replyPanel('series', thread, [], { title: heading.textContent, date: week.date });
      card.append(node('p', week.series + '・' + week.date, 'eyebrow'), comments);
      panel.replaceChildren(card);
      comments.open = true;
    } catch (error) {
      if (serial === discussionRequest) panel.replaceChildren(node('p', error.message));
    }
    return;
  }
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

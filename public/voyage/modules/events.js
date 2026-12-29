import { openPostShare, postActions } from './post-actions.js';
import { replyPanel } from './replies.js';
import { node, read, write } from './state.js';

import { login, request } from './api.js';
import { iconLink } from './icons.js';
import { resetCover, uploadCover } from './event-cover.js';
import { coverFrame } from './cover-edit.js';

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
  button.textContent = joined ? '已參加' : '我要參加';
  button.setAttribute('aria-pressed', String(joined));
}

cancelJoin.addEventListener('click', () => {
  const { event, joinButton } = reminder;
  const next = { ...activityFor(event), joined: false };
  if (!storeActivity(event, next, meetingStatus, '已取消參加。')) return;
  updateJoinButton(joinButton, false);
  reportAttendance(event, false);
  bumpCount(event.id, -1);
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
    ...events.map(event => ({ date: event.date, title: event.title, href: '#event-discussion/' + event.id, image: event.cover })),
    ...seriesWeeks().map(({ entry, week }) => ({ date: week.date, title: week.topic || entry.name, href: '#series-discussion/' + entry.id + '.' + week.n, image: week.cover || entry.visual })),
  ].sort((first, second) => dateInTaipei(first.date).localeCompare(dateInTaipei(second.date))).slice(0, 8);
  if (items.length) bulletin.replaceChildren(...items.map(upcomingCard));
  else bulletin.replaceChildren(node('p', eventsFailed || seriesFailed ? '目前無法載入近期活動。' : '目前沒有近期活動。'));
  renderNextMeeting();
}

const joinedWeek = (entry, week) => ['待確認', '已確認'].includes(entry.attendance?.[week.date]);

async function setAttendance(entry, week, button, feedback) {
  const on = !joinedWeek(entry, week);
  button.disabled = true;
  feedback.textContent = '';
  try {
    const result = await request('/api/series/report', { auth: true, body: { thread: entry.id + '.' + week.n, date: week.date, on } });
    const joined = result.on ?? Boolean(result.already);
    if (joined !== joinedWeek(entry, week)) bumpCount(entry.id + '.' + week.date, joined ? 1 : -1);
    entry.attendance = { ...entry.attendance, [week.date]: joined ? (entry.attendance?.[week.date] === '已確認' ? '已確認' : '待確認') : undefined };
    updateJoinButton(button, joined);
    button.disabled = entry.attendance[week.date] === '已確認';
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
    toggle.addEventListener('click', () => setAttendance(entry, week, toggle, feedback));
    bar.replaceChildren(node('span', '下場聚會你會參加嗎？', 'next-question'), node('span', dayFormat.format(new Date(week.date)), 'next-date'),
      node('span', '否', 'next-no'), toggle, node('span', '參加', 'next-yes'), feedback);
  }
}

// ---------- 活動卡片（橫向滑動）、人數、展開視窗 ----------
let counts = null;
const longDay = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const longTime = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const longDate = value => value.length === 10 ? longDay.format(new Date(value + 'T00:00:00+08:00')) : longTime.format(new Date(value));
const countText = key => counts ? (counts[key] ? counts[key] + ' 人要參加' : '還沒有人報名') : '';

function bumpCount(key, change) {
  if (!counts) return;
  counts[key] = Math.max(0, (counts[key] || 0) + change);
  for (const element of document.querySelectorAll('[data-count]')) if (element.dataset.count === key) element.textContent = countText(key);
}

async function loadCounts() {
  try {
    counts = (await request('/api/voyage/attend-counts', { auth: true })).counts;
    renderCards();
    renderSeries();
  } catch { /* 人數只是參考，讀不到就不顯示 */ }
}

function meetCard({ key, date, title, place, image, joined, locked, onJoin, onOpen, onShare }) {
  const card = node('article', '', 'meet-card');
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', '查看 ' + title + ' 的內容與討論');
  const picture = node('span', '', 'meet-cover');
  const fallback = () => { picture.querySelector('img')?.remove(); picture.prepend(node('span', dayFormat.format(new Date(dateInTaipei(date) + 'T00:00:00+08:00')).split(/[（(]/)[0])); };
  if (image) {
    const img = document.createElement('img');
    img.src = image;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', fallback);
    picture.append(img);
  } else fallback();
  if (onShare) {
    const share = node('button', '', 'meet-share');
    share.type = 'button';
    share.setAttribute('aria-label', '分享「' + title + '」');
    share.title = '分享到 LINE';
    share.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2"/></svg>';
    share.addEventListener('click', event => {
      event.stopPropagation();
      event.preventDefault();
      try {
        onShare();
      } catch (error) {
        console.error('Voyage share failed:', error);
        const note = card.querySelector('.meet-feedback');
        if (note) note.textContent = '無法開啟分享：' + (error?.message || error);
      }
    });
    picture.append(share);
  }
  const body = node('div', '', 'meet-body');
  const count = node('span', countText(key), 'meet-count');
  count.dataset.count = key;
  const join = node('button', '', 'meet-join');
  join.type = 'button';
  updateJoinButton(join, joined);
  join.disabled = Boolean(locked);
  const feedback = node('p', '', 'post-date meet-feedback');
  feedback.setAttribute('role', 'status');
  join.addEventListener('click', event => { event.stopPropagation(); onJoin(join, feedback); });
  body.append(node('span', longDate(date), 'meet-date'), node('strong', title, 'meet-title'), node('span', place || '', 'meet-place'), count, join, feedback);
  card.append(picture, body);
  card.addEventListener('click', event => { if (!event.target.closest('button')) onOpen(); });
  card.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target === card) onOpen(); });
  return card;
}

function renderCards() {
  list.replaceChildren(...events.map(event => meetCard({
    key: event.id, date: event.startsAt || event.date, title: event.title, image: event.cover,
    place: (event.note || '').replace(/^【地區：[^】]+】/, '').trim() || event.region || '',
    joined: activityFor(event).joined,
    onJoin: button => {
      const activity = activityFor(event);
      if (!activity.joined) {
        if (!storeActivity(event, { ...activity, joined: true }, meetingStatus, '已登記參加。')) return;
        updateJoinButton(button, true);
        reportAttendance(event, true);
        bumpCount(event.id, 1);
      }
      showCalendar(event, button, !activity.joined);
    },
    onOpen: () => { location.hash = '#event-discussion/' + event.id + '/comments'; },
    onShare: () => { const { shareKind, content } = eventShareOptions(event); openPostShare(shareKind, event.id, { content }); },
  })));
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
  if (block.type === 'callout') {
    item.classList.add('event-callout');
    if (block.icon) item.prepend(block.icon + '\n');
  }
  if (safeLink(block.link) && block.text) {
    const link = iconLink('開啟連結：' + block.text, 'external');
    link.href = safeLink(block.link);
    item.append(' ', link);
  }
  return item;
}

// 只有網站自己存的封面才放進 LINE 卡片（Notion 直接上傳的圖片網址一小時就失效）
const shareImage = url => typeof url === 'string' && url.startsWith(location.origin + '/api/voyage/cover?') ? url : '';

// 行事曆分享卡固定帶兩段：歡迎詞（頁面第一段文字）與主題內容（第一個引言框；
// 沒有引言框就接著取歡迎詞以外的內文）。太長就節錄，卡片才不會拉得太高
function shareBlocks(blocks = []) {
  const clip = (value, size) => value.length > size ? value.slice(0, size).trimEnd() + '…' : value;
  const tidy = value => value.split('\n').map(line => line.trim()).filter(Boolean).join('\n');
  const texts = blocks.filter(block => block.text?.trim());
  const welcome = texts.find(block => block.type === 'paragraph');
  const topic = texts.find(block => block.type === 'callout') || texts.find(block => block.type === 'quote');
  const rest = topic ? tidy(topic.text) : texts.filter(block => block !== welcome).map(block => tidy(block.text)).join('\n');
  return [
    welcome && { text: clip(tidy(welcome.text), 80) },
    rest && { text: clip(rest, 100), boxed: true },
  ].filter(Boolean);
}

// 近期行事曆的分享卡：標籤、封面、標題、日期・地點、內文兩段；有連結就多一顆加入線上聚會
function eventShareOptions(event) {
  const activity = event.type === '團契活動' || event.category === 'service';
  const when = event.startsAt || event.date || '';
  const date = when && Number.isFinite(Date.parse(when)) ? longDate(when) : when;
  const note = (event.note || '').replace(/^【地區：[^】]+】/, '').trim();
  const content = {
    label: '近期行事曆',
    title: event.title,
    image: shareImage(event.cover),
    meta: [date, event.region === '其他' ? '' : event.region].filter(Boolean).join('・'),
    body: note.slice(0, 120),
    blocks: shareBlocks(event.blocks),
    link: safeLink(event.link),
  };
  // 列表上的聚會沒有內文，按分享時才讀
  if (!event.blocks) {
    content.load = async () => eventShareOptions(await request('/api/event?id=' + encodeURIComponent(event.id), { auth: true })).content;
  }
  return { shareKind: activity ? 'activity' : 'event', content };
}

const seriesList = document.querySelector('#gathering-series-list');
const seriesStatus = document.querySelector('#gathering-series-status');
let seriesLoading;
let seriesLoaded = false;

function renderSeries() {
  seriesList.replaceChildren(...seriesWeeks().map(({ entry, week }) => meetCard({
    key: entry.id + '.' + week.date, date: week.date, title: week.topic || '第 ' + week.n + ' 週', place: entry.name, image: week.cover || entry.visual,
    joined: joinedWeek(entry, week), locked: entry.attendance?.[week.date] === '已確認',
    onJoin: (button, feedback) => setAttendance(entry, week, button, feedback),
    onOpen: () => { location.hash = '#series-discussion/' + entry.id + '.' + week.n; },
    onShare: () => openPostShare('series', entry.id + '.' + week.n, { content: {
      label: '線上團契主題討論', title: week.topic || '第 ' + week.n + ' 週',
      meta: longDate(week.date) + '・' + entry.name, body: entry.subtitle || '', image: shareImage(week.cover || entry.visual),
    } }),
  })));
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

// 讀活動內容；失敗時在 target 顯示原因（沒登入就給 LINE 登入鈕）。成功回傳活動，失敗回傳 null
async function fetchEvent(id, target, retry) {
  try {
    return await request('/api/event?id=' + encodeURIComponent(id), { auth: true });
  } catch (error) {
    target.replaceChildren(node('p', error.message));
    if (error.status === 401) {
      const signIn = node('button', 'LINE 登入', 'button');
      signIn.addEventListener('click', async () => {
        try { if (await login()) retry(); }
        catch (failure) { target.append(node('p', failure.message)); }
      });
      target.append(signIn);
    }
    return null;
  }
}

// 活動內容＋參加＋愛心留言。活動頁和聚會消息的展開視窗共用
function eventDetailCard(event, { alwaysJoin = false } = {}) {
  const card = node('article', '', 'card');
  const when = event.startsAt || event.date || '';
  card.append(node('p', (Number.isFinite(Date.parse(when)) ? longDate(when) : when) + '・' + (event.region || '其他'), 'eyebrow'));
  if (event.note) card.append(node('p', event.note.replace(/^【地區：[^】]+】/, ''), 'post-text'));
  if (event.speaker) card.append(node('p', '主講｜' + event.speaker));
  if (event.host) card.append(node('p', '主持｜' + event.host));
  if (safeLink(event.link)) {
    const link = node('a', '點擊加入線上聚會', 'button meeting-banner');
    link.href = safeLink(event.link);
    card.append(link);
  }
  if (event.cover || event.canEditCover) {
    card.append(coverFrame({
      src: event.cover && safeLink(event.cover),
      options: event.canEditCover ? [{ kind: 'event', id: event.id, hasCover: Boolean(event.cover), noun: '封面' }] : [],
      onDone: () => { loadEvents(true); renderDiscussion(); },
    }));
  }
  card.append(...event.blocks.map(renderBlock));
  const options = eventShareOptions(event);
  const comments = replyPanel('event', event.id, activityFor(event).replies, { title: event.title, date: event.startsAt || event.date });
  if ((alwaysJoin || options.shareKind === 'activity') && (event.startsAt || event.date)) {
    const join = node('button', '', 'button secondary');
    join.type = 'button';
    const calendarEvent = { ...event, date: event.startsAt || event.date };
    updateJoinButton(join, activityFor(event).joined);
    join.addEventListener('click', () => {
      const current = activityFor(event);
      if (!current.joined && !storeActivity(event, { ...current, joined: true }, meetingStatus, '已登記參加。')) return;
      updateJoinButton(join, true);
      if (!current.joined) { reportAttendance(event, true); bumpCount(event.id, 1); }
      showCalendar(calendarEvent, join, !current.joined);
    });
    if (new URL(location.href).searchParams.get('action') === 'join') {
      card.append(node('p', '按下參加即可登記並加入行事曆。'));
    }
    card.append(join);
  }
  card.append(postActions('event', event.id, comments, options));
  return { card, comments, options };
}

async function renderDiscussion() {
  const serial = ++discussionRequest;
  if (!location.hash.startsWith('#event-discussion/')) return;
  const [id, section] = location.hash.slice('#event-discussion/'.length).split('/');
  const heading = document.querySelector('#event-discussion-title');
  heading.textContent = events.find(entry => entry.id === id)?.title || '活動討論';
  panel.replaceChildren(node('p', '載入團契內容中…'));
  const event = await fetchEvent(id, panel, renderDiscussion);
  if (!event || serial !== discussionRequest) return;
  heading.textContent = event.title;
  const { card, comments, options } = eventDetailCard(event, { alwaysJoin: true });
  panel.replaceChildren(card);
  const action = new URL(location.href).searchParams;
  if (section === 'comments' || (action.get('event') === event.id && action.get('action') === 'comments')) comments.open = true;
  if (options.shareKind === 'activity' && action.get('event') === event.id && action.get('action') === 'join') {
    const join = [...card.querySelectorAll('button')].find(button => ['我要參加', '已參加'].includes(button.textContent));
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
  const buttons = document.querySelectorAll('#start-event [type=submit]');
  updateService();
  const draft = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
  const { day, time, ...values } = draft;
  values.date = day && time ? day + 'T' + time : '';
  buttons.forEach(button => { button.disabled = true; });
  status.textContent = '正在發佈到 Notion…';
  try {
    try { sessionStorage.setItem('voyage-event-form', JSON.stringify(draft)); } catch {}
    if (!await login()) return;
    const cover = await uploadCover();
    const entry = await request('/api/voyage/events', { auth: true, body: { ...values, ...(cover ? { cover } : {}) } });
    status.textContent = '已發佈到 Notion。';
    try { sessionStorage.removeItem('voyage-event-form'); } catch {}
    form.reset();
    resetCover();
    updateMode();
    location.hash = '#event-discussion/' + entry.id;
    await loadEvents(true);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
});

document.addEventListener('voyage-series-updated', () => loadSeries(true));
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
loadCounts();
renderDiscussion();

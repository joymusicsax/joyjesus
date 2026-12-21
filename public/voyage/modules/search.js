// 搜尋：找成員（暱稱、城市、小船）和聚會（名稱、地點、日期、時間）。資料都是已經會載入的內容，在手機上就地比對
import { request } from './api.js';
import { node } from './state.js';

const sheet = document.querySelector('#search-sheet');
const input = document.querySelector('#search-input');
const status = document.querySelector('#search-status');
const results = document.querySelector('#search-results');
const taipei = { timeZone: 'Asia/Taipei' };
const dayText = new Intl.DateTimeFormat('zh-TW', { ...taipei, year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
const timeText = new Intl.DateTimeFormat('zh-TW', { ...taipei, hour: 'numeric', minute: '2-digit', hour12: true });
const parts = new Intl.DateTimeFormat('en-CA', { ...taipei, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
const WEEK = { Mon: '一', Tue: '二', Wed: '三', Thu: '四', Fri: '五', Sat: '六', Sun: '日' };
const CACHE_MS = 90_000;
let loadedAt = 0;
let loading;
let people = [];
let meetings = [];
let memberNote = '';

const period = hour => hour < 6 ? '凌晨' : hour < 12 ? '上午 早上' : hour < 13 ? '中午 下午' : hour < 18 ? '下午' : '晚上';

// 一個日期（和時間）可能被搜成的各種寫法，全部放進比對用的文字
function dateWords(value, clock = '') {
  if (!value) return '';
  const day = value.slice(0, 10);
  const [year, month, date] = day.split('-').map(Number);
  const words = [day, `${year}/${month}/${date}`, `${month}/${date}`, `${String(month).padStart(2, '0')}/${String(date).padStart(2, '0')}`,
    `${month}月${date}日`, `${month}月${date}號`, `${month}月`, `${year}年${month}月${date}日`, `${year}年`];
  let hour = null;
  let minute = '00';
  if (value.length > 10) {
    const p = Object.fromEntries(parts.formatToParts(new Date(value)).map(item => [item.type, item.value]));
    hour = Number(p.hour);
    minute = p.minute;
    words.push(WEEK[p.weekday] ? '週' + WEEK[p.weekday] + ' 星期' + WEEK[p.weekday] + ' 禮拜' + WEEK[p.weekday] : '');
  } else {
    const weekday = parts.formatToParts(new Date(day + 'T12:00:00+08:00')).find(item => item.type === 'weekday')?.value;
    if (WEEK[weekday]) words.push('週' + WEEK[weekday], '星期' + WEEK[weekday], '禮拜' + WEEK[weekday]);
  }
  const range = /(\d{1,2}):(\d{2})/.exec(clock || '');
  if (hour === null && range) { hour = Number(range[1]); minute = range[2]; }
  if (hour !== null) words.push(`${String(hour).padStart(2, '0')}:${minute}`, `${hour}:${minute}`, `${hour}點`, period(hour));
  if (clock) words.push(clock);
  return words.filter(Boolean).join(' ');
}

const long = value => value.length === 10 ? dayText.format(new Date(value + 'T12:00:00+08:00')) : dayText.format(new Date(value)) + ' ' + timeText.format(new Date(value));

async function load() {
  if (loading) return loading;
  if (people.length + meetings.length && Date.now() - loadedAt < CACHE_MS) return;
  status.textContent = '正在載入…';
  loading = (async () => {
    const [intro, events, series] = await Promise.allSettled([
      request('/api/intro', { auth: true }),
      request('/api/public/events'),
      request('/api/voyage/series', { auth: true }),
    ]);
    people = intro.status === 'fulfilled' ? intro.value.intros.map(entry => ({
      id: entry.id, name: entry.name, city: entry.region || '', boat: entry.boat || '', mine: entry.mine,
      hay: [entry.name, entry.region, entry.boat].join(' ').toLowerCase(),
    })) : [];
    memberNote = intro.status === 'rejected' ? '登上小船之後，才能搜尋船員。' : '';
    meetings = [];
    if (events.status === 'fulfilled') {
      for (const event of events.value.events) {
        const place = (event.note || '').replace(/^【地區：[^】]+】/, '').trim();
        meetings.push({
          title: event.title, place: place || event.region || '', when: event.date,
          hash: '#event-discussion/' + event.id + '/comments',
          hay: [event.title, event.note, event.region, event.type, event.kind, dateWords(event.date, event.note)].join(' ').toLowerCase(),
        });
      }
    }
    if (series.status === 'fulfilled') {
      for (const entry of series.value.series) for (const week of entry.weeks) {
        meetings.push({
          title: week.topic || '第 ' + week.n + ' 週', place: entry.name + (entry.time ? '・' + entry.time : ''), when: week.date,
          hash: '#series-discussion/' + entry.id + '.' + week.n,
          hay: [week.topic, entry.name, entry.subtitle, entry.time, '線上 團契 主題討論', dateWords(week.date, entry.time)].join(' ').toLowerCase(),
        });
      }
    }
    meetings.sort((first, second) => first.when.localeCompare(second.when));
    loadedAt = Date.now();
  })().finally(() => { loading = undefined; });
  return loading;
}

function group(label, rows) {
  const section = node('section', '', 'search-group');
  section.append(node('h2', label + '（' + rows.length + '）'), ...rows);
  return section;
}

function show() {
  const terms = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  results.replaceChildren();
  if (!terms.length) {
    status.textContent = memberNote || '輸入暱稱、城市或聚會時間，例如：台中、1/5、週二、晚上。';
    return;
  }
  const hit = item => terms.every(term => item.hay.includes(term));
  const found = people.filter(hit).slice(0, 30).map(person => {
    const row = node('button', '', 'search-row');
    row.type = 'button';
    const avatar = node('span', person.name.slice(0, 1), 'avatar');
    avatar.setAttribute('aria-hidden', 'true');
    const text = node('span', '', 'search-text');
    text.append(node('strong', person.name + (person.mine ? '（我）' : '')), node('span', [person.city, person.boat].filter(Boolean).join('・') || '尚未填寫城市', 'post-date'));
    row.append(avatar, text);
    row.addEventListener('click', () => {
      sheet.close();
      document.dispatchEvent(new CustomEvent('voyage-open-profile', { detail: { id: person.id } }));
    });
    return row;
  });
  const meets = meetings.filter(hit).slice(0, 30).map(meeting => {
    const row = node('button', '', 'search-row');
    row.type = 'button';
    const text = node('span', '', 'search-text');
    text.append(node('strong', meeting.title), node('span', long(meeting.when), 'post-date'), node('span', meeting.place, 'post-date'));
    row.append(text);
    row.addEventListener('click', () => { sheet.close(); location.hash = meeting.hash; });
    return row;
  });
  status.textContent = found.length || meets.length ? memberNote : '找不到符合的成員或聚會。' + (memberNote ? ' ' + memberNote : '');
  results.append(...(found.length ? [group('成員', found)] : []), ...(meets.length ? [group('聚會', meets)] : []));
}

document.querySelector('#nav-search').addEventListener('click', async () => {
  sheet.showModal();
  input.focus();
  try { await load(); } catch { status.textContent = '目前無法載入搜尋資料，請稍後再試。'; return; }
  show();
});
sheet.querySelector('[data-close]').addEventListener('click', () => sheet.close());
input.addEventListener('input', show);
window.addEventListener('hashchange', () => { if (sheet.open) sheet.close(); });

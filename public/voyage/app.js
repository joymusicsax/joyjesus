const storageKey = 'joyjesus-voyage-demo-v1';
const views = [...document.querySelectorAll('main > section')];
const form = document.querySelector('#reflection-form');
const kind = document.querySelector('#kind');
const reflection = document.querySelector('#reflection');
const threads = document.querySelector('#threads');
const draftPreview = document.querySelector('#draft-preview');
const status = document.querySelector('#status');
const state = loadState();

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Array.isArray(saved.posts) && saved.draft) return { ...saved, posts: saved.posts.filter(post => !post.example) };
  } catch {
    // Private notes are optional when browser storage is unavailable.
  }
  return { draft: { kind: 'reflection', text: '' }, posts: [] };
}

function announce(message) {
  status.hidden = false;
  status.textContent = message;
}

function persist(message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    announce(message);
  } catch {
    announce('瀏覽器目前無法儲存。這次的變更只保留到頁面關閉或重新整理。');
  }
}

const memberActions = {
  '#start-challenge': '發起挑戰',
  '#join-team': '成為同工',
  '#giving': '參與奉獻資訊',
  '#feedback': '意見留言',
};
const actionForm = document.querySelector('#member-action-form');
const actionText = document.querySelector('#member-action-text');
const actionStatus = document.querySelector('#member-action-status');

actionForm.addEventListener('submit', event => {
  event.preventDefault();
  const text = actionText.value.trim();
  if (!text) return;
  try {
    localStorage.setItem('joyjesus-member-' + location.hash, text);
    actionStatus.textContent = '已在此瀏覽器儲存草稿。';
  } catch {
    actionStatus.textContent = '無法儲存草稿，內容已保留在編輯框。';
  }
});

function showView(moveFocus) {
  const action = memberActions[location.hash];
  const route = /^#event-discussion\//.test(location.hash) ? '#event-discussion' : /^#series-discussion\//.test(location.hash) ? '#series-topic' : ['#survey-small', '#survey-big'].includes(location.hash) ? '#survey' : location.hash === '#start-service' ? '#start-event' : location.hash === '#notifications' ? '#mailbox' : location.hash;
  const view = action ? document.querySelector('#member-action') :
    views.find(section => '#' + section.id === route) ?? views[0];
  if (action) {
    document.querySelector('#member-action-title').textContent = action;
    document.querySelector('#giving-info').hidden = location.hash !== '#giving';
    document.querySelector('#feedback-form').hidden = location.hash !== '#feedback';
    actionForm.hidden = ['#giving', '#feedback'].includes(location.hash);
    actionStatus.textContent = '';
    try {
      actionText.value = localStorage.getItem('joyjesus-member-' + location.hash) || '';
    } catch {
      actionText.value = '';
    }
  }
  for (const section of views) section.hidden = section !== view;
  const tab = { home: '#home', post: '#home', courses: '#courses', gatherings: '#gatherings', topic: '#gatherings', 'event-discussion': '#gatherings', 'series-topic': '#gatherings', devotion: '#gatherings', 'start-event': '#gatherings', gifts: '#gifts', crew: '#gifts', quests: '#gifts', 'xp-guide': '#gifts' }[view.id];
  for (const link of document.querySelectorAll('.nav a')) {
    if (link.hash === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  status.hidden = true;
  draftPreview.textContent = state.draft.text || '目前沒有草稿。';
  if (moveFocus) {
    const heading = view.querySelector('h1');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function renderThreads() {
  threads.replaceChildren();
  for (const post of state.posts) {
    const article = document.createElement('article');
    article.className = 'card';
    const label = document.createElement('p');
    label.className = 'eyebrow';
    const type = post.kind === 'question' ? '討論問題' : '預習反思';
    label.textContent = type;
    const text = document.createElement('p');
    text.className = 'post-text';
    text.textContent = post.text;
    article.append(label, text);
    for (const message of post.replies) {
      const reply = document.createElement('p');
      reply.className = 'reply';
      reply.textContent = message;
      article.append(reply);
    }
    const replyForm = document.createElement('form');
    const labelForReply = document.createElement('label');
    labelForReply.textContent = '回覆這則討論';
    const input = document.createElement('input');
    input.required = true;
    input.maxLength = 500;
    labelForReply.append(input);
    const send = document.createElement('button');
    send.className = 'button secondary';
    send.type = 'submit';
    send.textContent = '送出回覆';
    replyForm.append(labelForReply, send);
    replyForm.addEventListener('submit', event => {
      event.preventDefault();
      const message = input.value.trim();
      if (!message) return announce('請先輸入回覆。');
      post.replies.push(message);
      const reply = document.createElement('p');
      reply.className = 'reply';
      reply.textContent = message;
      article.insertBefore(reply, replyForm);
      input.value = '';
      persist('回覆已儲存在這個瀏覽器。');
    });
    article.append(replyForm);
    threads.append(article);
  }
}

kind.value = state.draft.kind;
reflection.value = state.draft.text;
document.querySelector('#save-draft').addEventListener('click', () => {
  state.draft = { kind: kind.value, text: reflection.value.trim() };
  persist(state.draft.text ? '草稿已儲存，可從我的日誌開啟。' : '草稿已清除。');
});

form.addEventListener('submit', event => {
  event.preventDefault();
  const text = reflection.value.trim();
  if (!text) return announce('請先輸入反思或問題。');
  state.posts.unshift({ kind: kind.value, text, replies: [] });
  if (state.draft.text === text && state.draft.kind === kind.value) {
    state.draft = { kind: 'reflection', text: '' };
  }
  reflection.value = '';
  renderThreads();
  persist('已儲存預習筆記，可在下方查看。');
});

window.addEventListener('hashchange', () => showView(true));
renderThreads();
showView(false);

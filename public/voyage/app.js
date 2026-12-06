const storageKey = 'joyjesus-voyage-demo-v1';
const views = [...document.querySelectorAll('main > section')];
const form = document.querySelector('#reflection-form');
const kind = document.querySelector('#kind');
const reflection = document.querySelector('#reflection');
const threads = document.querySelector('#threads');
const draftPreview = document.querySelector('#draft-preview');
const status = document.querySelector('#status');
const example = {
  kind: 'question',
  text: '如果我們看見有人需要幫助，卻不知道怎麼開口，可以先做什麼？',
  replies: ['我想先問對方現在最需要的是什麼。'],
  example: true,
};
const state = loadState();

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && Array.isArray(saved.posts) && saved.draft) return saved;
  } catch {
    // The demo also works for the current visit when storage is unavailable.
  }
  return { draft: { kind: 'reflection', text: '' }, posts: [example] };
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
  '#giving': '參與奉獻',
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
  const route = location.hash.startsWith('#event-discussion/') ? '#event-discussion' : ['#survey-small', '#survey-big'].includes(location.hash) ? '#survey' : location.hash;
  const view = action ? document.querySelector('#member-action') :
    views.find(section => '#' + section.id === route) ?? views[0];
  if (action) {
    document.querySelector('#member-action-title').textContent = action;
    document.querySelector('#giving-info').hidden = location.hash !== '#giving';
    actionForm.hidden = location.hash === '#giving';
    actionStatus.textContent = '';
    try {
      actionText.value = localStorage.getItem('joyjesus-member-' + location.hash) || '';
    } catch {
      actionText.value = '';
    }
  }
  for (const section of views) section.hidden = section !== view;
  for (const link of document.querySelectorAll('.nav a')) {
    const active = link.hash === '#' + view.id || (['topic', 'start-event', 'event-discussion'].includes(view.id) && link.hash === '#gatherings') ||
      (view.id === 'crew' && link.hash === '#gifts') ||
      (['light', 'courses', 'prayer-board', 'boat', 'survey', 'my-boat', 'mailbox', 'journal', 'interactions', 'prayers', 'member-action'].includes(view.id) && link.hash === '#member');
    if (active) link.setAttribute('aria-current', 'page');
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
    label.textContent = post.example ? '示範貼文・' + type : '我的貼文・' + type;
    const text = document.createElement('p');
    text.className = 'post-text';
    text.textContent = post.text;
    article.append(label, text);
    if (post.example) {
      const recap = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = '示範會後摘要';
      const description = document.createElement('p');
      description.textContent = '可以先聽對方說，也可以問一件具體的小事是否需要幫忙。歡迎接著分享你試過的方法。';
      recap.append(title, description);
      article.append(recap);
    }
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
  persist('已加入示範討論，可在下方查看。');
});

window.addEventListener('hashchange', () => showView(true));
renderThreads();
showView(false);

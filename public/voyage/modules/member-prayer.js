import { login, request } from './api.js';
import { node, read, write } from './state.js';

const load = document.querySelector('#member-prayer-load');
const list = document.querySelector('#member-prayer-list');
const status = document.querySelector('#member-prayer-status');

function renderPost(post) {
  const card = node('article', '', 'member-prayer-post');
  card.append(node('h3', post.name), node('p', post.text, 'post-text'));
  const feedback = node('p', '');
  feedback.setAttribute('role', 'status');
  const pray = node('button', '', 'button secondary');
  const key = 'voyage-member-prayer-' + post.id;
  pray.type = 'button';
  pray.disabled = read(key, false);
  pray.textContent = pray.disabled ? '已代禱' : '為你禱告';
  const form = node('form', '');
  const label = node('label', '匿名回應代禱');
  const input = document.createElement('textarea');
  input.rows = 2;
  input.maxLength = 1000;
  input.required = true;
  label.append(input);
  const submit = node('button', '送出回應', 'button secondary');
  form.append(label, submit);
  pray.addEventListener('click', async () => {
    pray.disabled = true;
    try {
      await request('/api/board/heart', { auth: true, body: { id: post.id } });
      write(key, true);
      pray.textContent = '已代禱';
      document.dispatchEvent(new Event('voyage-official-task-updated'));
    } catch (error) {
      feedback.textContent = error.message;
      pray.disabled = false;
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    submit.disabled = true;
    try {
      await request('/api/board/replies', { auth: true, body: { post: post.id, text, anon: true } });
      input.value = '';
      feedback.textContent = '已送出匿名回應。';
      document.dispatchEvent(new Event('voyage-official-task-updated'));
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  card.append(pray, form, feedback);
  return card;
}

load.addEventListener('click', async () => {
  load.disabled = true;
  status.textContent = '正在載入代禱事項…';
  try {
    if (!await login()) return;
    const { posts } = await request('/api/board?kind=pray', { auth: true });
    list.replaceChildren(...posts.map(renderPost));
    status.textContent = posts.length ? '' : '目前沒有團契代禱事項。';
  } catch (error) {
    status.textContent = error.message;
  } finally {
    load.disabled = false;
  }
});

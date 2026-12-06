import { read, write } from './state.js';

const key = 'joyjesus-voyage-profile';
const quiz = document.querySelector('#boat-quiz');
const result = document.querySelector('#boat-result');
const resultName = document.querySelector('#boat-result-name');
const membership = document.querySelector('#boat-membership');
const boarded = document.querySelector('#boarded-boat');
const status = document.querySelector('#boat-status');
let suggested;

function render() {
  const boat = read(key, {}).boat;
  membership.hidden = !boat || boat === '未登船';
  quiz.hidden = !membership.hidden;
  boarded.textContent = membership.hidden ? '' : '已登船｜' + boat;
}

quiz.addEventListener('submit', event => {
  event.preventDefault();
  suggested = quiz.elements.interest.value;
  if (!['晨光小船', '和平小船'].includes(suggested)) return;
  resultName.textContent = '建議加入 ' + suggested + '（示範分流）';
  result.hidden = false;
});

document.querySelector('#board-boat').addEventListener('click', () => {
  if (!suggested) return;
  if (!write(key, { ...read(key, {}), boat: suggested }, status, '已完成此瀏覽器的登船流程。')) return;
  result.hidden = true;
  render();
  document.dispatchEvent(new Event('voyage-profile-updated'));
});

render();

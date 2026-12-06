import { node, read, write } from './state.js';

const courses = [
  ['觀察經文', '讀路加福音 10:25–29。誰向耶穌提問？耶穌怎麼回應？'],
  ['連結生活', '讀路加福音 10:30–35。撒馬利亞人的做法讓你想起生活中哪一件事？'],
  ['帶著問題同行', '讀路加福音 10:36–37。寫下一個你想帶進團契討論的問題。'],
];
const levels = [
  ['初次登船', ['寫下你的自我介紹', '回應一則代禱訊息']],
  ['開始同行', ['完成小船探索問卷', '分享一則靈修亮光']],
  ['參與團契', ['預習本場經文並提出問題', '參與一場線上聚會']],
  ['操練恩賜', ['錄一段祝福禱告', '在團契中分享一段見證']],
  ['一起帶領', ['與同工共同帶領一個環節', '發起並完成一場同行活動']],
];

function checklist(key, progress, total, noun) {
  let completed = read(key, []);
  function summary() {
    progress.textContent = '已記錄 ' + completed.length + '／' + total + ' ' + noun + '（本機進度）';
  }
  summary();
  return (id, description) => {
    const label = node('label', '', 'module-check');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = completed.includes(id);
    check.addEventListener('change', () => {
      const next = check.checked ? [...completed, id] : completed.filter(item => item !== id);
      if (write(key, next, progress)) {
        completed = next;
        summary();
      } else check.checked = !check.checked;
    });
    label.append(check, description);
    return label;
  };
}

const courseList = document.querySelector('#course-list');
const courseProgress = node('p', '');
courseProgress.setAttribute('role', 'status');
courseList.append(courseProgress);
const unit = checklist('voyage-course-progress', courseProgress, courses.length, '個單元');
for (const [index, [title, prompt]] of courses.entries()) {
  const chapter = node('details', '', 'card');
  chapter.append(node('summary', '第 ' + (index + 1) + ' 章｜' + title), node('p', prompt), unit(index, '記錄為已完成'));
  courseList.append(chapter);
}

const taskList = document.querySelector('#task-list');
const task = checklist('voyage-task-progress', document.querySelector('#task-progress'),
  levels.reduce((sum, [, items]) => sum + items.length, 0), '個任務');
for (const [index, [title, items]] of levels.entries()) {
  const level = node('details', '');
  level.append(node('summary', '第 ' + (index + 1) + ' 關｜' + title));
  items.forEach((description, number) => level.append(task(index + '-' + number, description)));
  taskList.append(level);
}
const coach = document.querySelector('#coach-focus');
function writePrompt() {
  const index = ['observe', 'connect', 'ask'].indexOf(coach.value);
  document.querySelector('#coach-prompt').textContent = courses[index][1];
}
coach.addEventListener('change', writePrompt);
writePrompt();

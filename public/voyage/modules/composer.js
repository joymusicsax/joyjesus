// 全螢幕「建立貼文」：只負責開關畫面，發文邏輯在 community.js
const form = document.querySelector('#feed-form');
const closeButton = document.querySelector('#close-compose');
const show = () => document.body.classList.add('composing');
const hide = () => document.body.classList.remove('composing');

function open() {
  show();
  if (!form.elements['post-kind'].value) {
    const radio = form.querySelector('input[name="post-kind"][value="light"]');
    radio.checked = true;
    radio.dispatchEvent(new Event('change', { bubbles: true }));
  }
  form.querySelector('#feed-text').focus();
}

document.querySelector('#compose-open').addEventListener('click', open);
// 有打字或錄音時，交給原本的「要保留草稿嗎」流程
document.querySelector('#compose-back').addEventListener('click', () => {
  if (closeButton.hidden) hide();
  else closeButton.click();
});
document.querySelector('#resume-compose').addEventListener('click', show);
for (const link of document.querySelectorAll('[data-compose]')) link.addEventListener('click', show);
window.addEventListener('hashchange', () => { if (!['', '#home'].includes(location.hash)) hide(); });

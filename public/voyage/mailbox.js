(() => {
  const key = 'joyjesus-voyage-mail-v1';
  const identity = document.querySelector('#mail-identity');
  const friends = document.querySelector('#mail-friends');
  const recipient = document.querySelector('#mail-recipient');
  const form = document.querySelector('#mail-form');
  const subject = document.querySelector('#mail-subject');
  const body = document.querySelector('#mail-body');
  const status = document.querySelector('#mail-status');
  const date = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' });
  const people = [...identity.options].map(option => ({ id: option.value, name: option.textContent }));
  let state = readMailbox();

  function readMailbox() {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && Array.isArray(saved.invites) && Array.isArray(saved.letters)) return saved;
    } catch {
      // Storage can be blocked in some browser contexts.
    }
    return { invites: [], letters: [] };
  }

  function update(next, message) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      status.textContent = '無法儲存，請檢查瀏覽器儲存設定後再試。';
      return false;
    }
    state = next;
    render();
    status.textContent = message;
    return true;
  }

  function name(id) {
    return people.find(person => person.id === id)?.name ?? '成員';
  }

  function relationship(from, to) {
    return state.invites.find(invite =>
      (invite.from === from && invite.to === to) || (invite.from === to && invite.to === from));
  }

  function node(tag, text) {
    const element = document.createElement(tag);
    element.textContent = text;
    return element;
  }

  function action(label, click) {
    const button = node('button', label);
    button.type = 'button';
    button.className = 'button secondary';
    button.addEventListener('click', click);
    return button;
  }

  function renderFriends(current) {
    friends.replaceChildren();
    const selected = recipient.value;
    recipient.replaceChildren(new Option('請選擇好友', ''));
    for (const person of people.filter(person => person.id !== current)) {
      const rel = relationship(current, person.id);
      const row = node('li', '');
      row.append(node('span', person.name));
      if (rel?.accepted) {
        recipient.add(new Option(person.name, person.id));
        row.append(node('span', '已是好友'));
      } else if (rel?.from === current) {
        row.append(node('span', '已送出邀請'));
      } else if (rel) {
        row.append(action('接受 ' + person.name + ' 的邀請', () => {
          update({ ...state, invites: state.invites.map(entry => entry === rel ? { ...rel, accepted: true } : entry) },
            '已和 ' + person.name + ' 成為好友。');
        }));
      } else {
        row.append(action('加 ' + person.name + ' 為好友', () => {
          if (relationship(current, person.id)) return;
          const invite = { from: current, to: person.id, accepted: false };
          update({ ...state, invites: [...state.invites, invite] }, '已送出好友邀請。');
        }));
      }
      friends.append(row);
    }
    if ([...recipient.options].some(option => option.value === selected)) recipient.value = selected;
    form.querySelector('button').disabled = recipient.options.length === 1;
  }

  function renderLetters(id, predicate, prefix, otherPerson) {
    const list = document.querySelector(id);
    const entries = state.letters.filter(predicate).sort((a, b) => b.timestamp - a.timestamp);
    list.replaceChildren();
    if (!entries.length) list.append(node('p', '目前沒有信件。'));
    for (const letter of entries) {
      const item = node('details', '');
      const content = node('p', letter.body);
      content.className = 'post-text';
      item.append(node('summary', letter.subject),
        node('p', prefix + name(otherPerson(letter)) + '・' + date.format(letter.timestamp)), content);
      list.append(item);
    }
  }

  function render() {
    const current = identity.value;
    renderFriends(current);
    renderLetters('#mail-inbox', letter => letter.to === current, '寄件人｜', letter => letter.from);
    renderLetters('#mail-sent', letter => letter.from === current, '收件人｜', letter => letter.to);
  }

  identity.addEventListener('change', () => {
    recipient.value = '';
    subject.value = '';
    body.value = '';
    status.textContent = '';
    render();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const from = identity.value;
    const to = recipient.value;
    if (!relationship(from, to)?.accepted || !subject.value.trim() || !body.value.trim()) {
      status.textContent = '請選擇已互加的好友並填寫主旨及內容。';
      return;
    }
    const letter = { from, to, subject: subject.value.trim(), body: body.value.trim(), timestamp: Date.now() };
    if (update({ ...state, letters: [...state.letters, letter] }, '已寄送站內信。')) {
      subject.value = '';
      body.value = '';
    }
  });
  render();
})();

export function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function write(key, value, status, success) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    if (status) status.textContent = success;
    return true;
  } catch {
    if (status) status.textContent = '此瀏覽器無法儲存變更，請再試一次。';
    return false;
  }
}

export function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

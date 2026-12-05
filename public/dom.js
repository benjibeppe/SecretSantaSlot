export const $ = id => document.getElementById(id);

export function element(tag, classes, text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text) node.textContent = text;
  return node;
}

export function showFieldError(id, message) {
  const error = $(id);
  error.textContent = message;
  error.hidden = !message;
}

export const compareNames = new Intl.Collator('it', { sensitivity: 'accent' }).compare;

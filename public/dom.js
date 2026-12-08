export const $ = id => document.getElementById(id);

const siteBase = document.documentElement.dataset.siteBase || '';
export const sitePath = path => siteBase ? siteBase + (path === '/' ? '' : path) : path;
export const routePath = pathname => pathname.slice(siteBase.length) || '/';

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


let toastTimer;
export function showToast(message) {
  const toast = $('invite-toast');
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 2300);
}

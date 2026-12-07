import { $, element } from './dom.js?v=percorso-sito';

const monthFormat = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dateFormat = new Intl.DateTimeFormat('it-IT', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
});
const dayFormat = new Intl.DateTimeFormat('it-IT', { dateStyle: 'full', timeZone: 'UTC' });
const dateFrom = (year, month, day) => new Date(Date.UTC(year, month, day));
const iso = date => date.toISOString().slice(0, 10);
const mondayOffset = day => (day.getUTCDay() + 6) % 7;

export function setupGroupCalendar(input) {
  const toggle = $('group-date-toggle');
  const label = $('group-date-value');
  const panel = $('group-calendar');
  const monthLabel = $('group-calendar-month');
  const days = $('group-calendar-days');
  const clearButton = $('group-calendar-clear');
  let activeDate;

  function close() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }

  function choose(date) {
    input.value = date ? iso(date) : '';
    label.textContent = date ? dateFormat.format(date) : 'gg/mm/aaaa';
    clearButton.hidden = !date;
    close();
  }

  function render(focusDay = false) {
    const now = new Date();
    const today = iso(dateFrom(now.getFullYear(), now.getMonth(), now.getDate()));
    const year = activeDate.getUTCFullYear();
    const month = activeDate.getUTCMonth();
    const start = dateFrom(year, month, 1);
    const count = dateFrom(year, month + 1, 0).getUTCDate();
    monthLabel.textContent = monthFormat.format(activeDate);
    const buttons = Array.from({ length: count }, (_, index) => {
      const date = dateFrom(year, month, index + 1);
      const value = iso(date);
      const button = element('button', 'calendar-day', String(index + 1));
      button.type = 'button';
      button.dataset.date = value;
      button.tabIndex = index + 1 === activeDate.getUTCDate() ? 0 : -1;
      button.setAttribute('aria-label', dayFormat.format(date));
      button.setAttribute('aria-pressed', String(value === input.value));
      if (value === today) button.setAttribute('aria-current', 'date');
      return button;
    });
    buttons[0].style.gridColumnStart = mondayOffset(start) + 1;
    days.replaceChildren(...buttons);
    if (focusDay) buttons[activeDate.getUTCDate() - 1].focus({ preventScroll: true });
  }

  function moveMonth(step, focusDay = false) {
    const year = activeDate.getUTCFullYear();
    const month = activeDate.getUTCMonth() + step;
    const daysInMonth = dateFrom(year, month + 1, 0).getUTCDate();
    activeDate = dateFrom(year, month, Math.min(activeDate.getUTCDate(), daysInMonth));
    render(focusDay);
  }

  toggle.addEventListener('click', () => {
    if (!panel.hidden) {
      close();
      return;
    }
    const now = new Date();
    activeDate = input.value ? new Date(input.value + 'T00:00:00Z')
      : dateFrom(now.getFullYear(), now.getMonth(), now.getDate());
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    render(true);
  });
  $('group-calendar-prev').addEventListener('click', () => moveMonth(-1));
  $('group-calendar-next').addEventListener('click', () => moveMonth(1));
  clearButton.addEventListener('click', () => {
    choose(null);
    toggle.focus();
  });
  days.addEventListener('click', event => {
    const date = event.target.closest('button[data-date]')?.dataset.date;
    if (!date) return;
    choose(new Date(date + 'T00:00:00Z'));
    toggle.focus();
  });
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      toggle.focus();
    }
  });
  days.addEventListener('keydown', event => {
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      moveMonth(event.key === 'PageUp' ? -1 : 1, true);
      return;
    }
    const offset = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
      Home: -mondayOffset(activeDate), End: 6 - mondayOffset(activeDate),
    }[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    activeDate.setUTCDate(activeDate.getUTCDate() + offset);
    render(true);
  });

  return { close, clear: () => choose(null) };
}

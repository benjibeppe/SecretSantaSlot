export function bindChoiceMenu(trigger, panel, options, choose) {
  function setOpen(open, focus = false, fromEnd = false) {
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
    const above = rect.top - top - 12;
    const below = bottom - rect.bottom - 12;
    const opensUp = below < 160 && above > below;
    panel.classList.toggle('opens-up', opensUp);
    panel.style.setProperty('--player-choices-height', Math.max(50, opensUp ? above : below) + 'px');
    if (focus) {
      const current = options.querySelector('[aria-selected="true"]') ||
        (fromEnd ? options.lastElementChild : options.firstElementChild);
      if (current) {
        options.scrollTop = current.offsetTop - (options.clientHeight - current.offsetHeight) / 2;
        current.focus({ preventScroll: true });
      }
    }
  }

  trigger.addEventListener('click', () => setOpen(panel.hidden, true));
  trigger.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    setOpen(true, true, event.key === 'ArrowUp');
  });
  options.addEventListener('click', event => {
    const option = event.target.closest('button');
    if (!option) return;
    choose(option);
    setOpen(false);
    trigger.focus({ preventScroll: true });
  });
  options.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      trigger.focus({ preventScroll: true });
      return;
    }
    const items = [...options.children];
    const current = items.indexOf(document.activeElement);
    const next = {
      ArrowUp: (current - 1 + items.length) % items.length,
      ArrowDown: (current + 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus();
  });
  const wrap = trigger.parentElement;
  wrap.addEventListener('focusout', event => {
    if (!wrap.contains(event.relatedTarget)) setOpen(false);
  });
  document.addEventListener('click', event => {
    if (!panel.hidden && !wrap.contains(event.target)) setOpen(false);
  });
  return setOpen;
}

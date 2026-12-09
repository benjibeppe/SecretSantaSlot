import { $, element } from './dom.js?v=percorso-sito';
import { BONUS_SYMBOL } from './game.js?v=catalogo-mobile';

export function mountStartupReels(symbol) {
  const previews = [['bologna', 'birra', 'vino'], ['cola', 'tortellino', 'svapo'], ['rum', 'vino', 'bologna']];
  const belts = [
    ['startup-upper', ['bologna', 'canna', 'rum', 'cola', 'tortellino', 'birra']],
    ['startup-lower', ['vino', BONUS_SYMBOL, 'svapo', 'tortellino', 'iqos', 'rum']],
  ];
  for (const [id, icons] of belts) {
    $(id).replaceChildren(...Array.from({ length: 2 }, () => {
      const strip = element('div', 'startup-belt-strip');
      for (const cell of icons) {
        const icon = element('div', 'startup-belt-icon');
        icon.append(symbol(cell, 'base'));
        strip.append(icon);
      }
      return strip;
    }));
  }
  const startupReels = $('startup-reels');
  startupReels.setAttribute('aria-hidden', 'true');
  startupReels.replaceChildren(...previews.map((symbols, index) => {
    const reelWindow = element('div', 'startup-window');
    const strip = element('div', 'startup-strip');
    const steps = 12 + index * 2;
    const cells = Array.from({ length: steps }, (_, step) => symbols[step % symbols.length]);
    cells.push(BONUS_SYMBOL);
    strip.style.setProperty('--roll-start', 'calc(var(--loader-cell) * -' + steps + ')');
    for (const cell of cells.reverse()) {
      const item = element('div', 'startup-cell');
      item.append(symbol(cell, 'base'));
      strip.append(item);
    }
    reelWindow.append(strip);
    return reelWindow;
  }));
}

export async function animateStartup(loader, signal, load, motion) {
  const animations = [];
  const strips = motion.matches ? [] : [...$('startup-reels').querySelectorAll('.startup-strip')];
  const rolls = strips.map((strip, index) => {
    const height = strip.firstElementChild.getBoundingClientRect().height;
    const start = -(strip.childElementCount - 1) * height;
    const roll = strip.animate([
      { transform: 'translateY(' + start + 'px)' },
      { transform: 'translateY(' + (start + height * 3) + 'px)' },
    ], { duration: 540 - index * 75, iterations: Infinity });
    animations.push(roll);
    return roll;
  });
  let value = -1;
  function progress(next) {
    if (signal.aborted || value === next) return;
    value = next;
    $('startup-percent').textContent = value + '%';
    $('startup-progress').setAttribute('aria-valuenow', String(value));
    $('startup-fill').style.setProperty('--ready', String(value / 100));
  }
  function stopAnimation() {
    animations.forEach(animation => animation.cancel());
  }
  progress(0);
  signal.addEventListener('abort', stopAnimation, { once: true });
  try {
    const minimum = strips.length ? new Promise(resolve => setTimeout(resolve, 850)) : null;
    const ready = await load(progress);
    if (signal.aborted) return;
    if (!ready) {
      loader.hidden = true;
      return;
    }
    await minimum;
    if (signal.aborted) return;
    const settling = strips.map((strip, index) => {
      const current = getComputedStyle(strip).transform;
      rolls[index].cancel();
      const landing = strip.animate([
        { transform: current },
        { transform: 'translateY(0)' },
      ], { duration: 850 + index * 265, easing: 'cubic-bezier(.25,.12,.32,1)', fill: 'both' });
      animations.push(landing);
      return landing.finished.then(() => progress(94 + index * 2), () => {});
    });
    await Promise.all(settling);
    if (signal.aborted) return;
    loader.classList.add('landed');
    progress(100);
    loader.classList.add('ready');
    if (strips.length) await new Promise(resolve => setTimeout(resolve, 420));
    if (signal.aborted) return;
    loader.hidden = true;
  } finally {
    signal.removeEventListener('abort', stopAnimation);
    stopAnimation();
  }
}

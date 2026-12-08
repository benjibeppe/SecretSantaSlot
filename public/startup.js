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

export async function animateStartup(loader, signal, slot, motion) {
  const started = performance.now();
  const duration = 2500;
  const reveal = 420;
  const rollTime = duration - reveal;
  const reels = motion.matches ? [] : [...$('startup-reels').querySelectorAll('.startup-strip')].flatMap((strip, index) => {
    const travel = strip.getBoundingClientRect().height - strip.firstElementChild.getBoundingClientRect().height;
    const animation = strip.animate?.([
      { transform: 'translateY(' + -travel + 'px)' },
      { transform: 'translateY(0)' },
    ], { duration: rollTime - (2 - index) * 270, easing: 'cubic-bezier(.25,.12,.32,1)', fill: 'both' });
    return animation ? [animation] : [];
  });
  let frame;
  let value = -1;
  function progress(next) {
    if (value === next) return;
    value = next;
    $('startup-percent').textContent = value + '%';
    $('startup-progress').setAttribute('aria-valuenow', String(value));
    $('startup-fill').style.setProperty('--ready', String(value / 100));
  }
  function update(now) {
    progress(Math.min(99, Math.max(0, Math.floor(100 * (now - started) / rollTime))));
    if (value < 99) frame = requestAnimationFrame(update);
  }
  function stopAnimation() {
    cancelAnimationFrame(frame);
    reels.forEach(animation => animation.cancel());
  }
  progress(0);
  frame = requestAnimationFrame(update);
  signal.addEventListener('abort', stopAnimation, { once: true });
  try {
    if (reels.length) await Promise.all(reels.map(animation => animation.finished.catch(() => {})));
    else await new Promise(resolve => setTimeout(resolve, rollTime));
    if (signal.aborted) return;
    cancelAnimationFrame(frame);
    progress(100);
    loader.classList.add('landed');
    await slot;
    if (signal.aborted) return;
    loader.classList.add('ready');
    await new Promise(resolve => setTimeout(resolve, reveal));
    if (signal.aborted) return;
    loader.hidden = true;
  } finally {
    signal.removeEventListener('abort', stopAnimation);
    stopAnimation();
  }
}

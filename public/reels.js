import { BONUS_SYMBOL, randomInt } from './game.js?v=catalogo-mobile';

export function rollReel({ reel, track }, pool, phase, index, tile, tickSound) {
  const ordinary = phase === 'base' ? pool.filter(cell => cell !== BONUS_SYMBOL) : pool;
  const pick = options => options[randomInt(options.length)];
  let frame;
  let previous;
  let distance = 0;
  let rowIndex = 0;
  const rows = track.childElementCount;
  const parkedTiles = new Map();
  let parkedCount = 0;
  let bonusTiles = [...track.children].filter(node => node.dataset.cell === BONUS_SYMBOL).length;
  let speed = .003;
  let cruise = (rows === 1 ? .009 : .015) + index * .0007;
  let brake;

  function prepend(cell) {
    const key = cell ?? '';
    const stack = parkedTiles.get(key);
    const parked = stack?.pop();
    const next = parked || tile(cell, phase);
    if (parked) {
      parkedCount--;
      if (!stack.length) parkedTiles.delete(key);
    }
    next.classList.remove('matched', 'paid-tile');
    next.setAttribute('aria-hidden', 'true');
    if (key === BONUS_SYMBOL) bonusTiles++;
    track.prepend(next);
  }

  function nextRandom() {
    return pick(bonusTiles ? ordinary : pool);
  }

  function tick(now) {
    frame = undefined;
    const elapsed = Math.min(now - (previous ?? now), 32);
    previous = now;
    let progress = 0;
    if (brake) {
      progress = Math.min(1, (now - brake.start) / brake.duration);
      const t = progress;
      const eased = t * t * (3 - 2 * t) + brake.slope * t * (1 - t) ** 2;
      const next = progress === 1 ? brake.to : brake.from + (brake.to - brake.from) * eased;
      if (elapsed) speed = (next - distance) / elapsed;
      distance = next;
    } else {
      speed += (cruise - speed) * Math.min(elapsed / 105, 1);
      distance += speed * elapsed;
    }

    const crossedRow = rowIndex < Math.floor(distance);
    while (rowIndex < Math.floor(distance)) {
      const departed = track.lastElementChild;
      const key = departed.dataset.cell;
      departed.remove();
      if (key === BONUS_SYMBOL) bonusTiles--;
      if (parkedCount < 16) {
        const stack = parkedTiles.get(key);
        if (stack) stack.push(departed);
        else parkedTiles.set(key, [departed]);
        parkedCount++;
      }
      prepend(brake ? brake.queue.shift() : nextRandom());
      rowIndex++;
    }
    if (crossedRow && (index === 0 || cruise < .01)) tickSound();
    track.style.transform = `translate3d(0, ${(distance - rowIndex - 1) * 100 / (rows + 1)}%, 0)`;
    if (progress === 1) {
      const completed = brake;
      brake = undefined;
      completed.resolve();
    } else frame = requestAnimationFrame(tick);
  }

  track.setAttribute('aria-hidden', 'true');
  prepend(nextRandom());
  track.style.transform = `translate3d(0, ${-100 / (rows + 1)}%, 0)`;
  reel.classList.add('spinning');
  frame = requestAnimationFrame(tick);

  return {
    slow(waitingForResult = false) {
      cruise = waitingForResult ? .002 : rows === 1 ? .005 : .007;
      if (!waitingForResult) reel.classList.add('hesitating');
    },
    settle(cells, quick = false) {
      return new Promise(resolve => {
        brake?.resolve();
        // One hidden leading tile keeps the final symbols aligned when the strip stops.
        const queue = [...cells].reverse();
        queue.push(pick(ordinary));
        if (!quick) queue.unshift(...Array.from({ length: rows }, () => pick(ordinary)));
        const duration = quick ? 155 : reel.classList.contains('hesitating') ? (rows === 1 ? 690 : 1160) : (rows === 1 ? 495 : 670);
        const to = rowIndex + queue.length;
        brake = {
          start: performance.now(), from: distance, to, queue, duration,
          slope: Math.min(2.5, (speed * duration) / (to - distance)), resolve,
        };
        if (frame === undefined) frame = requestAnimationFrame(tick);
      });
    },
    stop() {
      cancelAnimationFrame(frame);
      brake?.resolve();
      brake = undefined;
      if (track.childElementCount > rows) track.firstElementChild.remove();
      track.style.removeProperty('transform');
      track.removeAttribute('aria-hidden');
      reel.classList.remove('spinning', 'hesitating');
    },
  };
}

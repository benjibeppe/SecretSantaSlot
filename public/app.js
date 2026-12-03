import {
  LIMIT, BONUS_SYMBOL, REELS, PAYOUT_LINES, symbols, randomInt, randomPlan, resultFor, reelGrid,
} from './game.js?v=menu';
import {
  audioEnabled, unlockAudio, startSound, endSpinSound, stopSound, tickSound, bonusChime, bonusOpeningSound, winSound,
  missSound, payoutSound, setMusicScene, bonusSuspenseSound, playSantaLaugh, slotEntrySound, playMusic,
} from './audio.js?v=aura-glory';

const $ = id => document.getElementById(id);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const delay = ms => new Promise(resolve => setTimeout(resolve, motion.matches ? 0 : ms));
const url = new URL(location.href);
let invite = url.pathname === '/gioca' ? url.hash.slice(1) : '';
const playerHeaders = () => invite ? { Authorization: 'Bearer ' + invite } : {};
// Tight artwork bounds in the 1200 × 800 sprite, including the optional details.
const artwork = [
  [85, 11, 240, 261], [313, 2, 590, 268], [677, 15, 822, 260],
  [940, 45, 1161, 249], [30, 275, 287, 527], [396, 275, 506, 521],
  [660, 285, 830, 520], [953, 275, 1146, 529], [58, 541, 252, 786],
  [370, 540, 531, 795],
];
const symbolMap = new Map(symbols.map(([id, name], index) => [id, { name, bounds: artwork[index] }]));

function element(tag, classes, text) {
  const node = document.createElement(tag);
  if (classes) node.className = classes;
  if (text) node.textContent = text;
  return node;
}

async function api(path, { data, post = Boolean(data), player = true, signal } = {}) {
  const headers = player ? playerHeaders() : {};
  if (data && !(data instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + path, {
    method: post ? 'POST' : 'GET',
    headers,
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
    signal,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

const mutedPreview = url.searchParams.get('anteprima-silenziosa') === '1';
audioEnabled(!mutedPreview, !mutedPreview);

const cabinet = $('cabinet');
cabinet.classList.toggle('sync-bonus', typeof globalThis.CSS?.registerProperty === 'function');
const play = $('play');
const idleArrowPeriod = 5500;
const arrowRotation = play.querySelector('.spin-arrows').animate?.([
  { transform: 'rotate(0turn)' },
  { transform: 'rotate(1turn)' },
], { duration: idleArrowPeriod, iterations: Infinity });

if (arrowRotation) {
  const respectMotionPreference = () => {
    if (motion.matches) arrowRotation.pause();
    else arrowRotation.play();
  };
  respectMotionPreference();
  motion.addEventListener('change', respectMotionPreference);
}
const reels = Array.from({ length: REELS }, () => {
  const reel = element('div', 'reel');
  const track = element('div', 'reel-track');
  reel.append(track);
  $('reels').append(reel);
  return { reel, track };
});
const initial = ['birra', 'tortellino', BONUS_SYMBOL];
const photoLoads = new Map();
let busy = false;
let requestQuickStop;
let game = { phase: 'loading', faces: [] };
let playerOptions;
let trial;

function beginTrial(name) {
  const identities = playerOptions.names.map((label, index) => ({
    id: 'tester-' + index, name: label, initials: label[0], hue: [340, 221, 155, 27, 269][index],
  }));
  const faces = identities.filter(face => face.name !== name);
  trial = { plan: randomPlan(), recipient: faces[randomInt(faces.length)].id, faces };
  game = { phase: 'base', name, baseCount: 0, bonusCount: 0, shots: 0, faces };
}

function trialSpin(phase, number) {
  const result = resultFor(phase, number, trial.plan, trial.faces, trial.recipient);
  const completed = phase === 'bonus' && number === trial.plan.winAt;
  const triggered = phase === 'base' && number === trial.plan.triggerAt;
  return {
    result,
    state: {
      ...game,
      phase: completed ? 'done' : triggered ? 'trigger' : phase,
      [phase === 'base' ? 'baseCount' : 'bonusCount']: number,
      last: result,
      shots: game.shots + (result.payouts?.length || 0),
      receipt: completed ? { id: trial.recipient } : null,
    },
  };
}

function updatePlayerOptions(options) {
  playerOptions = options;
  const placeholder = element('option', '', 'Scegli il tuo nome');
  placeholder.value = '';
  $('player-name').replaceChildren(placeholder, ...options.names.map(name => {
    const item = element('option', '', name);
    item.value = name;
    return item;
  }));
}


function loadPhoto(face, image) {
  if (!photoLoads.has(face.id)) {
    const pending = fetch(face.photo, {
      headers: playerHeaders(),
      cache: 'no-store',
    }).then(response => {
      if (!response.ok) throw new Error('Foto non disponibile');
      return response.blob();
    }).then(blob => URL.createObjectURL(blob)).catch(() => {
      photoLoads.delete(face.id);
      return null;
    });
    photoLoads.set(face.id, pending);
  }
  return photoLoads.get(face.id).then(source => {
    if (source && image) image.src = source;
  });
}

function preloadFaces() {
  for (const face of game.faces || []) if (face.photo) void loadPhoto(face);
}

const legacySymbols = { albero: 'canna', regalo: 'cola', festa: 'cola' };

function symbol(cell, phase, extra = '') {
  if (phase === 'base' && Object.hasOwn(legacySymbols, cell)) cell = legacySymbols[cell];
  const face = phase === 'bonus'
    ? game.faces?.find(candidate => candidate.id === cell)
    : symbolMap.get(cell);
  const node = element('div', ['symbol', cell === BONUS_SYMBOL ? 'bonus-symbol' : '', extra].filter(Boolean).join(' '));
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', face?.name || (cell === 'pillola' ? 'Pillola' : 'Fiocco di neve'));
  if (face?.photo) {
    const image = element('img');
    image.alt = '';
    image.decoding = 'async';
    node.append(image);
    void loadPhoto(face, image);
  } else if (face?.initials) {
    const avatar = element('span', 'trial-avatar', face.initials);
    avatar.style.setProperty('--avatar-hue', String(face.hue));
    node.append(avatar);
  } else if (cell === BONUS_SYMBOL) {
    const badge = element('span', 'bonus-badge', 'BONUS');
    badge.setAttribute('aria-hidden', 'true');
    node.append(element('span', 'illustration santa'), badge);
  } else {
    const bounds = symbolMap.get(cell)?.bounds;
    if (bounds) {
      const [left, top, right, bottom] = bounds;
      const width = right - left;
      const height = bottom - top;
      const illustration = element('span', 'illustration');
      illustration.style.setProperty('--sprite-ratio', String(width / height));
      illustration.style.backgroundSize = (120000 / width) + '% ' + (80000 / height) + '%';
      illustration.style.backgroundPosition = (left * 100 / (1200 - width)) + '% ' + (top * 100 / (800 - height)) + '%';
      node.append(illustration);
    } else {
      node.append(element('span', cell === 'pillola' ? 'legacy-pill' : 'snowflake', cell === 'pillola' ? '' : '✦'));
    }
  }
  return node;
}

function tile(cell, phase) {
  const node = element('div', 'slot-tile');
  node.dataset.cell = cell ?? '';
  node.dataset.phase = phase;
  node.append(symbol(cell, phase));
  return node;
}

function setReel({ track }, cells, phase, celebrate = false) {
  cells.forEach((cell, index) => {
    let node = track.children[index];
    // Keep settled symbols mounted as the reels stop and the win is revealed.
    if (node?.dataset.cell !== (cell ?? '') || node.dataset.phase !== phase) {
      const current = node;
      node = tile(cell, phase);
      if (current) current.replaceWith(node);
      else track.append(node);
    }
    node.removeAttribute('aria-hidden');
    node.classList.toggle('matched', celebrate && (phase === 'bonus' || cell === BONUS_SYMBOL));
  });
  while (track.childElementCount > cells.length) track.lastElementChild.remove();
}

function displayBoard(result, pool, count) {
  return result.phase === 'bonus' ? result.cells.map(cell => [cell]) : reelGrid(result, pool, count);
}

const bonusInstruction = 'Trova tre simboli Babbo Natale per sbloccare il Bonus.';
const labels = {
  identify: ['', ''],
  loading: ['Apertura della slot…', ''],
  waiting: ['L’estrazione non è ancora aperta.', 'AGGIORNA'],
  base: [bonusInstruction, 'SPIN'],
  trigger: ['Tre Babbi Natale! Hai sbloccato il Bonus.', 'ENTRA NEL BONUS'],
  bonus: ['Trova tre facce uguali per scoprire il tuo Secret Santa.', 'SPIN'],
  done: ['Tieni lo scontrino per te.', ''],
  failed: ['La slot non è disponibile.', 'RIPROVA'],
};

function showReceipt() {
  const receipt = $('receipt');
  const winner = game.faces.find(face => face.id === game.receipt?.id);
  receipt.hidden = !winner;
  if (!winner) return;
  const date = game.receipt.date &&
    new Intl.DateTimeFormat('it-IT', { dateStyle: 'long', timeZone: 'UTC' })
      .format(new Date(game.receipt.date + 'T12:00:00Z'));
  const identity = element('div', 'receipt-identity');
  identity.append(
    element('span', 'receipt-label', 'Il tuo regalo è per'),
    element('strong', 'receipt-name', winner.name),
  );
  const details = [game.receipt.budget, date].filter(Boolean);
  if (details.length) identity.append(element('div', 'receipt-details', details.join(' • ')));
  const portrait = element('div', 'receipt-portrait');
  portrait.setAttribute('aria-hidden', 'true');
  portrait.append(symbol(winner.id, 'bonus', 'receipt-image'));
  const recipient = element('div', 'receipt-recipient');
  recipient.append(portrait, identity);
  const count = game.shots || 0;
  const footer = element('div', 'receipt-shots');
  const sentence = element('p');
  sentence.append('Dovrai bere ', element('strong', '', shotLabel(count)), ' durante la cena.');
  const icon = element('span', 'shot-glass');
  icon.setAttribute('aria-hidden', 'true');
  footer.append(icon, sentence);
  receipt.replaceChildren(element('small', 'receipt-kicker', 'SCONTRINO DEL REGALO'), recipient, footer);
}

const shotLabel = count => count === 1 ? '1 shottino' : count + ' shottini';

function syncMusicScene() {
  const { phase } = game;
  if (!$('startup').hidden || phase === 'loading' || phase === 'identify') {
    setMusicScene('intro');
  } else {
    setMusicScene(phase === 'bonus' || phase === 'done' ? 'bonus' : 'base');
  }
}

function render() {
  const { phase, last, name, faces } = game;
  const bonus = phase === 'bonus' || phase === 'done';
  syncMusicScene();
  const [status, action] = labels[phase];
  const active = ['base', 'trigger', 'bonus', 'done'].includes(phase);
  cabinet.classList.toggle('bonus', bonus);
  cabinet.classList.toggle('trigger', phase === 'trigger');
  cabinet.classList.toggle('won', phase === 'done');
  $('reels').setAttribute('aria-label', bonus ? 'Una riga di tre simboli' : 'Tre rulli di tre simboli');
  const title = $('marquee-title');
  if (bonus) title.replaceChildren('CERCA IL TUO', element('br'), 'SECRET SANTA');
  else title.replaceChildren('SLOT DEL', element('br'), 'SECRET SANTA');
  $('status').textContent = status;
  $('identify').hidden = phase !== 'identify';
  $('identify-submit').disabled = busy;
  $('player-name').disabled = busy;
  $('play-label').textContent = action;
  play.classList.toggle('spin-button', action === 'SPIN');
  if (action === 'SPIN') play.setAttribute('aria-keyshortcuts', 'Space');
  else play.removeAttribute('aria-keyshortcuts');
  play.hidden = !action;
  play.disabled = busy;
  const change = $('change-player');
  change.hidden = !name;
  change.disabled = busy;
  if (name) change.textContent = name + ' · Cambia nome';
  $('reel-frame').hidden = !active;
  $('meter').hidden = !active;
  $('shots').textContent = game.shots || 0;
  $('turns').textContent = (bonus ? (game.bonusCount || 0) + ' / ' + LIMIT.bonus
    : (game.baseCount || 0) + ' / ' + LIMIT.base) + ' GIRI';
  const reelPhase = bonus ? 'bonus' : 'base';
  const pool = bonus ? faces.map(face => face.id) : [...symbolMap.keys()];
  const display = last?.phase === reelPhase ? last : {
    phase: reelPhase,
    cells: bonus ? [0, 1, 2].map(i => pool[i % pool.length]) : initial,
  };
  const board = displayBoard(display, pool, bonus ? game.bonusCount : game.baseCount);
  $('reels').parentElement.hidden = phase === 'done';
  reels.forEach((column, index) => {
    setReel(column, board[index], reelPhase, phase === 'done' || phase === 'trigger');
  });
  showPayout(reelPhase === 'base' && last?.phase === 'base' ? last.payouts || [] : []);
  if (phase === 'done') showReceipt();
  else $('receipt').hidden = true;
}

function showPayout(lines, animate = false) {
  const overlay = $('payout-lines');
  overlay.replaceChildren();
  overlay.classList.toggle('tracing', animate);
  for (const index of lines) {
    const rows = PAYOUT_LINES[index];
    rows.forEach((row, column) => reels[column].track.children[row].classList.add('paid-tile'));
    const y = x => 50 + 100 * rows[0] + (x - 50) * (rows[2] - rows[0]) / 2;
    const points = `12,${y(12)} 288,${y(288)}`;
    for (const style of ['payline-edge', 'payline-core']) {
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      line.setAttribute('points', points);
      line.setAttribute('class', style);
      overlay.append(line);
    }
  }
}

function showShotAward(count) {
  const award = $('shot-award');
  const glasses = element('div', 'award-glasses');
  for (let i = 0; i < count; i++) {
    const glass = element('span', 'shot-glass');
    glass.style.setProperty('--shot-index', String(i));
    glasses.append(glass);
  }
  const label = element('div', 'award-label');
  label.append(element('strong', '', '+' + count), element('span', '', count === 1 ? 'SHOTTINO' : 'SHOTTINI'));
  award.replaceChildren(glasses, label);
  award.hidden = false;
}

function celebration() {
  if (motion.matches) return;
  const container = $('confetti');
  for (let i = 0; i < 29; i++) {
    const star = element('span', '', i % 2 ? '✦' : '•');
    star.style.left = (3 + randomInt(95)) + '%';
    star.style.animationDelay = (randomInt(600) / 1000) + 's';
    container.append(star);
    star.addEventListener('animationend', () => star.remove(), { once: true });
  }
}

function revealBonus() {
  const sparks = $('burst-sparks');
  if (!motion.matches) {
    sparks.replaceChildren(...Array.from({ length: 42 }, (_, index) => {
      const spark = element('i', 'burst-spark');
      spark.style.setProperty('--angle', (index * 360 / 42 + randomInt(9)) + 'deg');
      spark.style.setProperty('--travel', (36 + randomInt(55)) + 'vmax');
      spark.style.setProperty('--delay', (randomInt(190) / 1000) + 's');
      return spark;
    }));
    $('bonus-burst').hidden = false;
  }
  cabinet.classList.add('bonus-celebrating');
  $('status').textContent = 'Bonus sbloccato!';
  bonusChime();
}

function rollReel({ reel, track }, pool, phase, index) {
  const ordinary = phase === 'base' ? pool.filter(cell => cell !== BONUS_SYMBOL) : pool;
  const pick = options => options[randomInt(options.length)];
  let frame;
  let previous;
  let distance = 0;
  let rowIndex = 0;
  const rows = track.childElementCount;
  let speed = .003;
  let cruise = (rows === 1 ? .009 : .015) + index * .0007;
  let brake;

  function append(cell) {
    const next = tile(cell, phase);
    next.setAttribute('aria-hidden', 'true');
    track.append(next);
  }

  function nextRandom() {
    return pick(track.querySelector('.bonus-symbol') ? ordinary : pool);
  }

  function tick(now) {
    const elapsed = Math.min(now - (previous ?? now), 32);
    previous = now;
    let progress = 0;
    if (brake) {
      progress = Math.min(1, (now - brake.start) / brake.duration);
      const t = progress;
      const eased = t * t * (3 - 2 * t) + brake.slope * t * (1 - t) ** 2;
      distance = progress === 1 ? brake.to : brake.from + (brake.to - brake.from) * eased;
    } else {
      speed += (cruise - speed) * Math.min(elapsed / 105, 1);
      distance += speed * elapsed;
    }

    while (rowIndex < Math.floor(distance)) {
      track.firstElementChild.remove();
      append(brake ? brake.queue.shift() : nextRandom());
      rowIndex++;
      if (index === 0 || cruise < .01) tickSound();
    }
    track.style.transform = `translate3d(0, ${(rowIndex - distance) * 100 / (rows + 1)}%, 0)`;
    if (progress === 1) brake.resolve();
    else frame = requestAnimationFrame(tick);
  }

  track.setAttribute('aria-hidden', 'true');
  append(nextRandom());
  reel.classList.add('spinning');
  frame = requestAnimationFrame(tick);

  return {
    slow() {
      cruise = rows === 1 ? .005 : .007;
      reel.classList.add('hesitating');
    },
    settle(cells) {
      return new Promise(resolve => {
        // Clear all visible cells before the final result enters the strip.
        const queue = [...Array.from({ length: rows }, () => pick(ordinary)), ...cells, pick(ordinary)];
        const duration = reel.classList.contains('hesitating') ? (rows === 1 ? 690 : 1160) : (rows === 1 ? 495 : 670);
        const to = rowIndex + queue.length;
        brake = {
          start: performance.now(), from: distance, to, queue, duration,
          slope: Math.min(2.5, (speed * duration) / (to - distance)), resolve,
        };
      });
    },
    stop() {
      cancelAnimationFrame(frame);
      brake?.resolve();
      brake = undefined;
      track.style.removeProperty('transform');
      track.removeAttribute('aria-hidden');
      reel.classList.remove('spinning', 'hesitating');
    },
  };
}

async function spin() {
  const { phase } = game;
  const number = (phase === 'base' ? game.baseCount : game.bonusCount) + 1;
  const pool = phase === 'bonus' ? game.faces.map(face => face.id) : [...symbolMap.keys()];
  const startedAt = performance.now();
  cabinet.classList.add('running');
  showPayout([]);
  $('reels').querySelectorAll('.paid-tile').forEach(tile => tile.classList.remove('paid-tile'));
  $('reels').setAttribute('aria-busy', 'true');
  $('status').textContent = 'I rulli stanno girando…';
  startSound();
  const rollers = motion.matches ? [] : reels.map((column, index) => rollReel(column, pool, phase, index));
  if (rollers.length) arrowRotation?.updatePlaybackRate(idleArrowPeriod / 850);
  let quick = false;
  const interrupted = new Promise(resolve => {
    if (!rollers.length) return;
    requestQuickStop = () => {
      if (quick) return;
      quick = true;
      play.disabled = true;
      $('status').textContent = 'Stop rapido…';
      resolve();
    };
  });
  if (rollers.length) {
    $('play-label').textContent = 'STOP';
    play.disabled = false;
  }
  const waitForReel = ms => quick ? Promise.resolve() : Promise.race([delay(ms), interrupted]);
  function lockSpinButton() {
    requestQuickStop = undefined;
    arrowRotation?.updatePlaybackRate(1);
    play.disabled = true;
    $('play-label').textContent = 'SPIN';
  }

  try {
    const response = trial ? trialSpin(phase, number) : await api('game/spin', { data: { phase, number } });
    const board = displayBoard(response.result, pool, number);
    const twoSantas = phase === 'base' && board.slice(0, 2).every(column => column.includes(BONUS_SYMBOL));
    const twoFaces = phase === 'bonus' && board[0].some((cell, row) => cell === board[1][row]);
    const payouts = response.result.payouts || [];
    const trigger = phase === 'base' && board.every(column => column.includes(BONUS_SYMBOL));
    const won = phase === 'bonus' && response.result.cells.every(cell => cell === response.result.cells[0]);
    await waitForReel(Math.max(0, 420 - (performance.now() - startedAt)));

    async function stopColumn(index, pause) {
      await waitForReel(pause);
      const column = reels[index];
      const roller = rollers[index];
      if (roller) {
        if (!quick) await Promise.race([roller.settle(board[index]), interrupted]);
        roller.stop();
      }
      setReel(column, board[index], phase);
      stopSound(index);
    }

    if (!quick && (twoSantas || twoFaces)) {
      await Promise.all([stopColumn(0, 0), stopColumn(1, 150)]);
      if (!quick) {
        $('status').textContent = twoSantas ? 'Due Babbi Natale… ne manca uno!' : 'Due facce uguali…';
        if (twoSantas) {
          cabinet.classList.add('bonus-suspense');
          bonusSuspenseSound();
        }
        rollers[2]?.slow();
      }
      await stopColumn(2, twoSantas ? 730 : 300);
      cabinet.classList.remove('bonus-suspense');
    } else {
      await Promise.all(reels.map((_, index) => stopColumn(index, 150 * index)));
    }
    lockSpinButton();
    endSpinSound();

    if (payouts.length) {
      showPayout(payouts, true);
      showShotAward(payouts.length);
      $('status').textContent = 'Vincita! +' + shotLabel(payouts.length) + '.';
      payoutSound();
      await delay(595);
      $('shots').textContent = response.state.shots;
      $('shot-meter').classList.add('paid');
      await delay(565);
      $('shot-award').hidden = true;
    }

    if (trigger || won) {
      reels.forEach((column, index) => setReel(column, board[index], phase, true));
      if (trigger) revealBonus();
      if (won) {
        winSound();
        celebration();
      }
      await delay(trigger ? 1920 : 390);
    } else if (!payouts.length) {
      $('status').textContent = 'Giro a vuoto!';
      await delay(missSound());
    }
    game = response.state;
    if (game.phase === 'trigger') preloadFaces();
  } finally {
    lockSpinButton();
    rollers.forEach(roller => roller.stop());
    endSpinSound();
    cabinet.classList.remove('running', 'bonus-celebrating', 'bonus-suspense');
    $('bonus-burst').hidden = true;
    $('burst-sparks').replaceChildren();
    $('shot-award').hidden = true;
    $('shot-meter').classList.remove('paid');
    $('reels').removeAttribute('aria-busy');
  }
}

async function enter() {
  const next = trial ? { ...game, phase: 'bonus' } : await api('game/enter', { post: true });
  const winners = reels.map(({ track }) => track.querySelector('.bonus-symbol'));
  if (motion.matches || !cabinet.animate || winners.some(winner => !winner)) {
    game = next;
    render();
    return;
  }

  const frame = $('reel-frame');
  const curtain = $('bonus-transition');
  const bounds = frame.getBoundingClientRect();
  const centerY = bounds.top + bounds.height / 2;
  const beats = [410, 600, 805];
  const grow = 730;
  const dissolve = { delay: grow, duration: 350, easing: 'ease-in-out' };
  const santas = winners.map((winner, column) => {
    const rect = winner.parentElement.getBoundingClientRect();
    const santa = element('div', 'transition-santa');
    santa.style.left = (rect.left + rect.width / 2 - bounds.left - frame.clientLeft) + 'px';
    santa.style.width = rect.width + 'px';
    santa.style.height = rect.height + 'px';
    santa.append(winner.cloneNode(true));
    return { santa, rect, offset: rect.top + rect.height / 2 - centerY, beat: beats[column] };
  });
  curtain.replaceChildren(...santas.map(({ santa }) => santa));
  curtain.hidden = false;
  frame.classList.add('folding-rows');
  showPayout([]);
  bonusOpeningSound(beats);

  try {
    santas.forEach(({ santa, offset, beat }, column) => {
      santa.animate([
        { transform: 'translate(-50%, calc(-50% + ' + offset + 'px))' },
        { transform: 'translate(-50%, -50%) scale(1.13)', offset: .86 },
        { transform: 'translate(-50%, -50%) scale(1.06)' },
      ], { duration: beat - column * 55, delay: column * 55, easing: 'cubic-bezier(.36,.03,.24,1)', fill: 'both' });
    });
    await delay(beats.at(-1));
    game = next;
    render();
    frame.classList.add('unveiling-faces');
    playSantaLaugh();
    const height = frame.getBoundingClientRect().height;
    const portraits = reels.map(({ track }) => {
      const tile = track.firstElementChild;
      return { rect: tile.getBoundingClientRect(), symbol: tile.firstElementChild };
    });
    const change = frame.animate([
      { height: bounds.height + 'px' },
      { height: height + 'px' },
    ], { duration: grow + dissolve.duration, easing: 'cubic-bezier(.22,.74,.28,1)' });
    santas.forEach(({ santa, rect }, column) => {
      const target = portraits[column];
      santa.animate([
        { width: rect.width + 'px', height: rect.height + 'px', transform: 'translate(-50%, -50%) scale(1.06)' },
        { width: target.rect.width + 'px', height: target.rect.height + 'px', transform: 'translate(-50%, -50%)' },
      ], { duration: grow, easing: 'cubic-bezier(.22,.74,.28,1)', fill: 'forwards' });
      santa.animate([{ opacity: 1 }, { opacity: 0 }], { ...dissolve, fill: 'both' });
      target.symbol.animate([{ opacity: 0 }, { opacity: 1 }], { ...dissolve, fill: 'backwards' });
    });
    await change.finished;
  } finally {
    frame.classList.remove('folding-rows', 'unveiling-faces');
    curtain.hidden = true;
    curtain.replaceChildren();
  }
}

async function loadGame(signal) {
  game = await api('game', { signal });
  if (['trigger', 'bonus', 'done'].includes(game.phase)) preloadFaces();
}

async function gameAction(work, message = '') {
  if (busy) return;
  busy = true;
  play.disabled = true;
  $('change-player').disabled = true;
  $('identify-submit').disabled = true;
  $('player-name').disabled = true;
  if (message) $('status').textContent = message;
  let feedback;
  try {
    await work();
  } catch (error) {
    feedback = error.message || 'Aggiornamento non riuscito. Riprova.';
    if (error.status === 401) {
      game = { phase: 'identify', faces: [] };
    } else if (error.status === 409 && ['base', 'bonus', 'trigger'].includes(game.phase)) {
      try { await loadGame(); } catch { /* Keep the last confirmed state. */ }
    }
  } finally {
    busy = false;
    render();
    if (feedback) $('status').textContent = feedback;
  }
}

play.addEventListener('click', () => {
  if (requestQuickStop) {
    requestQuickStop();
    return;
  }
  void gameAction(async () => {
    void unlockAudio();
    if (game.phase === 'failed') await prepareSlot();
    else if (game.phase === 'waiting') await loadGame();
    else if (game.phase === 'trigger') {
      cabinet.classList.add('lighting-bonus');
      try {
        await enter();
      } finally {
        cabinet.classList.remove('lighting-bonus');
      }
    }
    else await spin();
  });
});

document.addEventListener('keydown', event => {
  if (event.key !== ' ' || event.defaultPrevented || event.isComposing ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !play.classList.contains('spin-button') || !$('startup').hidden) return;
  const control = event.target instanceof Element &&
    event.target.closest('button, input, select, textarea, a[href], summary, [contenteditable], [role="button"]');
  if (control && control !== play) return;
  event.preventDefault();
  if (!event.repeat && !play.disabled) play.click();
});

async function revealSlotAfterIdentify() {
  if (motion.matches || !cabinet.animate || !['base', 'trigger', 'bonus'].includes(game.phase)) return;

  const inset = cabinet.querySelector('.cabinet-inset');
  const form = $('identify');
  const start = inset.getBoundingClientRect();
  const formBounds = form.getBoundingClientRect();
  const outgoing = form.cloneNode(true);
  outgoing.inert = true;
  outgoing.setAttribute('aria-hidden', 'true');
  outgoing.removeAttribute('id');
  outgoing.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
  outgoing.querySelector('select').value = $('player-name').value;
  outgoing.classList.add('slot-entry-form');
  outgoing.style.top = (formBounds.top - start.top - inset.clientTop) + 'px';
  outgoing.style.left = (formBounds.left - start.left - inset.clientLeft) + 'px';
  outgoing.style.width = formBounds.width + 'px';
  render();

  const endHeight = inset.getBoundingClientRect().height;
  const easing = 'cubic-bezier(.38,.02,.22,1)';
  inset.append(outgoing);
  cabinet.classList.add('joining-slot');
  try {
    slotEntrySound();
    const opening = inset.animate([
      { height: start.height + 'px' },
      { height: endHeight + 'px' },
    ], { duration: 700, easing, fill: 'backwards' });
    outgoing.animate([
      { opacity: 1, transform: 'translateY(0)' },
      { opacity: 0, transform: 'translateY(-14px)' },
    ], { duration: 250, easing: 'ease-out', fill: 'forwards' });
    $('reel-frame').animate([
      { opacity: 0, clipPath: 'inset(0 0 92% 0 round 14px)' },
      { opacity: 1, clipPath: 'inset(0 0 64% 0 round 14px)', offset: .36 },
      { opacity: 1, clipPath: 'inset(0 round 14px)' },
    ], { delay: 75, duration: 550, easing, fill: 'backwards' });
    for (const control of [cabinet.querySelector('.deck'), $('meter')]) {
      control.animate([
        { opacity: 0, transform: 'translateY(9px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { delay: 320, duration: 340, easing, fill: 'backwards' });
    }
    await opening.finished;
  } finally {
    cabinet.classList.remove('joining-slot');
    outgoing.remove();
  }
}

$('player-name').addEventListener('change', event => {
  event.currentTarget.removeAttribute('aria-invalid');
  $('player-name-error').hidden = true;
});

$('identify').addEventListener('submit', event => {
  event.preventDefault();
  const field = $('player-name');
  const name = field.value;
  if (!name) {
    $('player-name-error').hidden = false;
    field.setAttribute('aria-invalid', 'true');
    field.focus({ preventScroll: true });
    return;
  }
  void gameAction(async () => {
    void unlockAudio();
    if (playerOptions?.testing && playerOptions.names.includes(name)) beginTrial(name);
    else game = await api('game/identify', { data: { name }, player: false });
    if (invite) {
      invite = '';
      history.replaceState(null, '', '/');
    }
    if (['trigger', 'bonus', 'done'].includes(game.phase)) preloadFaces();
    await revealSlotAfterIdentify();
    field.value = '';
  });
});

$('change-player').addEventListener('click', () => gameAction(async () => {
  if (!trial) await api('game/leave', { post: true, player: false });
  trial = null;
  if (invite) {
    invite = '';
    history.replaceState(null, '', '/');
  }
  game = { phase: 'identify', faces: [] };
}));

async function prepareSlot() {
  const signal = AbortSignal.timeout?.(3300);
  const [choices, current] = await Promise.allSettled([
    api('game/options', { player: false, signal }),
    api('game', { signal }),
  ]);
  if (choices.status === 'rejected') throw choices.reason;
  updatePlayerOptions(choices.value);
  if (current.status === 'fulfilled') {
    game = current.value;
    if (['trigger', 'bonus', 'done'].includes(game.phase)) preloadFaces();
  } else if (choices.value.testing || current.reason.status === 401) {
    game = { phase: 'identify', faces: [] };
  } else {
    throw current.reason;
  }
}

async function startGame() {
  render();
  try {
    await prepareSlot();
    render();
  } catch (error) {
    game = { phase: 'failed', faces: [] };
    render();
    $('status').textContent = error.message;
  }
}

async function openSlot() {
  const loader = $('startup');
  const page = [document.querySelector('.top'), $('main')];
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
  startupReels.replaceChildren(...previews.map(([first, second, third]) => {
    const reelWindow = element('div', 'startup-window');
    const strip = element('div', 'startup-strip');
    for (const cell of [first, second, third, BONUS_SYMBOL, first]) {
      const item = element('div', 'startup-cell');
      item.append(symbol(cell, 'base'));
      strip.append(item);
    }
    reelWindow.append(strip);
    return reelWindow;
  }));
  loader.hidden = false;
  page.forEach(part => { part.inert = true; });
  if (!mutedPreview) void playMusic();
  const go = $('startup-go');
  await new Promise(resolve => {
    go.addEventListener('click', () => {
      if (!mutedPreview) void unlockAudio();
      resolve();
    }, { once: true });
  });
  go.hidden = true;
  $('startup-loading').hidden = false;
  void startGame();
  loader.classList.add('loading');

  const started = performance.now();
  const duration = 2500;
  const reveal = 420;
  let frame;
  let value = 0;
  function progress(next) {
    if (value === next) return;
    value = next;
    $('startup-percent').textContent = value + '%';
    $('startup-progress').setAttribute('aria-valuenow', String(value));
    $('startup-fill').style.setProperty('--ready', String(value / 100));
  }
  function update(now) {
    progress(Math.min(99, Math.max(0, Math.floor(100 * (now - started) / (duration - reveal)))));
    frame = requestAnimationFrame(update);
  }
  frame = requestAnimationFrame(update);
  await new Promise(resolve => setTimeout(resolve, duration - reveal));
  cancelAnimationFrame(frame);
  progress(100);
  loader.classList.add('ready');
  await new Promise(resolve => setTimeout(resolve, reveal));
  loader.hidden = true;
  page.forEach(part => { part.inert = false; });
  syncMusicScene();
}

function formField(caption, type, name, value = '') {
  const label = element('label', '', caption);
  const input = element('input');
  input.type = type;
  input.name = name;
  if (type === 'file') input.accept = 'image/jpeg,image/png,image/webp,image/avif';
  else {
    input.value = value;
    input.maxLength = 60;
    input.required = true;
  }
  label.append(input);
  return label;
}

async function participantData(form) {
  const data = new FormData(form);
  const photo = data.get('photo');
  if (!(photo instanceof File) || !photo.size) return data;
  if (photo.size > 20 * 1024 * 1024) throw new Error('Scegli una foto da massimo 20 MB.');
  let source;
  try {
    source = await createImageBitmap(photo);
    const scale = Math.min(1, 480 / Math.max(source.width, source.height));
    const canvas = element('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    const resized = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .86));
    if (resized?.size) data.set('photo', resized, 'ritratto.' + (resized.type.split('/')[1] || 'webp'));
  } catch {
    // The server can accept the original image when the browser can't resize it.
  } finally { source?.close(); }
  return data;
}

let adminBusy = false;
async function adminUpdate(path, data, message) {
  if (adminBusy) return false;
  adminBusy = true;
  $('admin-panel').setAttribute('aria-busy', 'true');
  $('admin-message').textContent = 'Salvataggio…';
  try {
    const body = data instanceof HTMLFormElement ? await participantData(data) : data;
    const updated = await api('organizer/' + path, { data: body, post: true, player: false });
    showAdmin(updated, message);
    return true;
  } catch (error) {
    $('admin-message').textContent = error.message;
    return false;
  } finally {
    adminBusy = false;
    $('admin-panel').removeAttribute('aria-busy');
  }
}

function participantRow(person, opened) {
  const row = element('div', 'participant');
  const header = element('div', 'participant-header');
  if (person.photo) {
    const image = element('img');
    image.src = person.photo;
    image.alt = '';
    image.loading = 'lazy';
    header.append(image);
  }
  header.append(element('strong', '', person.name));
  header.append(element('span', '', opened
    ? person.completed ? 'Completato' : 'Da giocare'
    : person.photo ? 'Foto pronta' : 'Foto mancante'));
  row.append(header);
  if (!opened) {
    const edit = element('details');
    edit.append(element('summary', '', 'Modifica'));
    const form = element('form', 'admin-form');
    const saveButton = element('button', 'button secondary', 'Salva');
    const remove = element('button', 'button secondary', 'Rimuovi');
    remove.type = 'button';
    form.append(formField('Nome', 'text', 'name', person.name), formField('Sostituisci foto', 'file', 'photo'), saveButton, remove);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void adminUpdate('participant/' + person.id, form, 'Partecipante aggiornato.');
    });
    remove.addEventListener('click', () => {
      if (confirm('Rimuovere ' + person.name + ' dalla lista?')) {
        void adminUpdate('remove/' + person.id, null, 'Partecipante rimosso.');
      }
    });
    edit.append(form);
    row.append(edit);
  }
  return row;
}

function showAdmin(data, message) {
  const { participants, opened, budget, date } = data;
  $('admin-panel').hidden = false;
  $('admin-message').textContent = [message, opened ? 'Estrazione aperta.' : 'Lista in preparazione.'].filter(Boolean).join(' ');
  const list = $('participant-list');
  list.replaceChildren(...participants.map(person => participantRow(person, opened)));
  if (!participants.length) list.append(element('p', '', 'La lista è ancora vuota.'));
  $('settings').elements.budget.value = budget;
  $('settings').elements.date.value = date;
  $('add-participant').hidden = opened;
  $('open-draw').hidden = opened;
  $('open-draw').disabled = participants.length < 2 || participants.some(person => !person.photo);
}

async function startAdmin() {
  $('game-layout').hidden = true;
  $('admin').hidden = false;
  $('copy-shared-link').addEventListener('click', async () => {
    const link = new URL('/', location.origin).href;
    try {
      await navigator.clipboard.writeText(link);
      $('admin-message').textContent = 'Link comune copiato.';
    } catch { window.prompt('Copia il link comune', link); }
  });
  $('add-participant').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await adminUpdate('participant', form, 'Partecipante aggiunto.')) form.reset();
  });
  $('settings').addEventListener('submit', event => {
    event.preventDefault();
    void adminUpdate('settings', Object.fromEntries(new FormData(event.currentTarget)), 'Scontrino aggiornato.');
  });
  $('open-draw').addEventListener('click', () => {
    if (confirm('Aprire l’estrazione? Da questo momento la lista dei partecipanti sarà bloccata.')) {
      void adminUpdate('open', null, 'Sorteggio completato.');
    }
  });
  try {
    showAdmin(await api('organizer', { player: false }));
  } catch (error) {
    $('admin-message').textContent = error.message;
    $('admin-signin').hidden = error.status !== 401;
  }
}

if (url.pathname === '/organizzatore') void startAdmin();
else void openSlot();

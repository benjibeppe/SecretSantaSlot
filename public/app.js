import {
  LIMIT, BONUS_SYMBOL, REELS, PAYOUT_LINES, symbols, normalizeName, randomInt, randomPlan, replaySpin, resultFor, reelGrid,
} from './game.js?v=conteggio-nomi';
import {
  audioEnabled, unlockAudio, startSound, endSpinSound, stopSound, tickSound, bonusChime, bonusOpeningSound, winSound,
  missSound, payoutSound, setMusicScene, bonusSuspenseSound, playSantaLaugh, slotEntrySound, playMusic,
} from './audio.js?v=aura-glory';

const $ = id => document.getElementById(id);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const delay = ms => new Promise(resolve => setTimeout(resolve, motion.matches ? 0 : ms));
const url = new URL(location.href);
let invite = url.pathname === '/gioca' ? url.hash.slice(1) : '';
let groupCode = '';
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

async function api(path, { data, post = Boolean(data), player = true, signal, group = groupCode } = {}) {
  const headers = player ? playerHeaders() : {};
  if (data && !(data instanceof FormData)) headers['Content-Type'] = 'application/json';
  const query = group && (path === 'game' || path.startsWith('game/')) ? '?gruppo=' + group : '';
  const response = await fetch('/api/' + path + query, {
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
const playerPicker = $('player-picker');
const playerChoicesPanel = $('player-choices-panel');
const playerChoices = $('player-choices');
cabinet.classList.toggle('sync-bonus', typeof globalThis.CSS?.registerProperty === 'function');
const play = $('play');
const replayPlay = $('replay-play');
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
let actionDone;
let requestQuickStop;
let game = { phase: 'loading', faces: [] };
let playerOptions;
let trial;
let replay;
let preparedSpin;

function spinNumber(state) {
  return (state.phase === 'base' ? state.baseCount : state.bonusCount) + 1;
}

function warmSpin(state) {
  if (trial || replay || !['base', 'bonus'].includes(state.phase)) return;
  if (preparedSpin?.state === state) return preparedSpin;
  const preparation = { state, pending: true };
  preparedSpin = preparation;
  void api('game/prepare', {
    data: { phase: state.phase, number: spinNumber(state) }, signal: AbortSignal.timeout?.(8000),
  }).then(({ result }) => {
    preparation.result = result;
  }).catch(() => {
    // SPIN can retry the same turn through the usual endpoint.
  }).finally(() => {
    preparation.pending = false;
    if (preparedSpin === preparation && game === state && !busy) play.disabled = false;
  });
  return preparation;
}

function beginTrial(name) {
  const identities = playerOptions.names.map((label, index) => ({
    id: 'tester-' + index, name: label, initials: label[0], hue: [340, 221, 155, 27, 269][index],
  }));
  const faces = identities.filter(face => face.name !== name);
  trial = { plan: randomPlan(), recipient: faces[randomInt(faces.length)].id, faces, rounds: { base: [], bonus: [] } };
  game = { phase: 'base', name, baseCount: 0, bonusCount: 0, shots: 0, faces };
}

function trialSpin(phase, number) {
  const result = resultFor(phase, number, trial.plan, trial.faces, trial.recipient);
  trial.rounds[phase][number - 1] = result;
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
  const changed = !playerOptions || options.names.length !== playerOptions.names.length ||
    options.names.some((name, index) => name !== playerOptions.names[index]);
  playerOptions = options;
  if (!changed) return;
  const field = $('player-name');
  const focused = playerChoices.contains(document.activeElement) ? document.activeElement.value : null;
  if (!options.names.includes(field.value)) field.value = '';
  playerChoices.replaceChildren(...options.names.map(name => {
    const item = element('button', 'player-choice', name);
    item.type = 'button';
    item.value = name;
    item.tabIndex = -1;
    item.setAttribute('role', 'option');
    return item;
  }));
  syncPlayerChoice();
  syncPlayerControls();
  if (focused && !playerChoicesPanel.hidden) {
    focusPlayerOption([...playerChoices.children].find(item => item.value === focused) || playerChoices.firstElementChild);
  }
}

function syncPlayerChoice() {
  const name = $('player-name').value;
  $('player-picker-label').textContent = name || (groupCode && playerOptions && !playerOptions.names.length
    ? 'Tutti i nomi sono già stati scelti' : 'Scegli il tuo nome');
  for (const option of playerChoices.children) {
    option.setAttribute('aria-selected', String(option.value === name));
  }
}

function togglePlayerChoices(open) {
  playerChoicesPanel.hidden = !open;
  playerPicker.setAttribute('aria-expanded', String(open));
  if (open) positionPlayerChoices();
}

function positionPlayerChoices() {
  if (playerChoicesPanel.hidden) return;
  const { top, bottom } = playerPicker.getBoundingClientRect();
  const viewportTop = window.visualViewport?.offsetTop ?? 0;
  const viewportHeight = window.visualViewport?.height ?? document.documentElement.clientHeight;
  const above = top - viewportTop - 18;
  const below = viewportTop + viewportHeight - bottom - 18;
  const opensUp = below < 138 && above > below;
  playerChoicesPanel.classList.toggle('opens-up', opensUp);
  playerChoicesPanel.style.setProperty('--player-choices-height', Math.max(42, opensUp ? above : below) + 'px');
}

function focusPlayerOption(option) {
  if (!option) return;
  option.focus({ preventScroll: true });
  const top = option.offsetTop;
  const bottom = top + option.offsetHeight;
  if (top < playerChoices.scrollTop) playerChoices.scrollTop = top;
  else if (bottom > playerChoices.scrollTop + playerChoices.clientHeight) {
    playerChoices.scrollTop = bottom - playerChoices.clientHeight;
  }
}

function syncPlayerControls() {
  const disabled = busy || Boolean(groupCode && !playerOptions?.names.length);
  $('identify-submit').disabled = disabled;
  playerPicker.disabled = disabled;
  if (disabled) togglePlayerChoices(false);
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
  syncPlayerControls();
  $('play-label').textContent = action;
  play.classList.toggle('spin-button', action === 'SPIN');
  if (action === 'SPIN') play.setAttribute('aria-keyshortcuts', 'Space');
  else play.removeAttribute('aria-keyshortcuts');
  play.hidden = !action;
  play.disabled = busy || Boolean(warmSpin(game)?.pending);
  replayPlay.hidden = phase !== 'done';
  replayPlay.disabled = busy;
  const change = $('change-player');
  change.hidden = !name || Boolean(groupCode);
  change.disabled = busy;
  if (name) change.textContent = name + ' · Cambia nome';
  $('return-to-menu').disabled = busy;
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

function playSpinSound(effect, ...args) {
  try { return effect(...args); } catch { return 0; }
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
  playSpinSound(bonusChime);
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
      if (index === 0 || cruise < .01) playSpinSound(tickSound);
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
    freeze() {
      cancelAnimationFrame(frame);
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
  const number = spinNumber(game);
  const pool = phase === 'bonus' ? game.faces.map(face => face.id) : [...symbolMap.keys()];
  $('reels').setAttribute('aria-busy', 'true');
  let rollers = [];
  let quick = false;
  const interrupted = new Promise(resolve => {
    requestQuickStop = () => {
      if (quick) return;
      quick = true;
      play.disabled = true;
      rollers.forEach(roller => roller.freeze());
      resolve();
      playSpinSound(endSpinSound);
      arrowRotation?.updatePlaybackRate(1);
      cabinet.classList.remove('bonus-suspense');
      $('status').textContent = 'Stop rapido…';
    };
  });
  $('play-label').textContent = 'STOP';
  play.disabled = false;
  const waitForReel = ms => quick ? Promise.resolve() : Promise.race([delay(ms), interrupted]);
  function lockSpinButton() {
    requestQuickStop = undefined;
    arrowRotation?.updatePlaybackRate(1);
    play.disabled = true;
    $('play-label').textContent = 'SPIN';
  }

  try {
    const recorded = replay ? replaySpin(game, replay) : trial ? trialSpin(phase, number) : null;
    const confirmation = recorded ? Promise.resolve(recorded) : api('game/spin', {
      data: { phase, number }, signal: AbortSignal.timeout?.(8000),
    }).then(response => {
      warmSpin(response.state);
      return response;
    }, error => ({ error }));
    let result = recorded?.result || (preparedSpin?.state === game ? preparedSpin.result : undefined);
    if (!result) {
      $('status').textContent = 'Preparazione del giro…';
      const { result: confirmed, error } = await confirmation;
      if (error) throw error;
      result = confirmed;
    }

    cabinet.classList.add('running');
    showPayout([]);
    $('reels').querySelectorAll('.paid-tile').forEach(tile => tile.classList.remove('paid-tile'));
    if (!quick) {
      $('status').textContent = 'I rulli stanno girando…';
      if (!motion.matches) {
        rollers = reels.map((column, index) => rollReel(column, pool, phase, index));
        arrowRotation?.updatePlaybackRate(idleArrowPeriod / 850);
      }
      playSpinSound(startSound);
    }
    const board = displayBoard(result, pool, number);
    const twoSantas = phase === 'base' && board.slice(0, 2).every(column => column.includes(BONUS_SYMBOL));
    const twoFaces = phase === 'bonus' && board[0].some((cell, row) => cell === board[1][row]);
    const payouts = result.payouts || [];
    const trigger = phase === 'base' && board.every(column => column.includes(BONUS_SYMBOL));
    const won = phase === 'bonus' && result.cells.every(cell => cell === result.cells[0]);
    await waitForReel(420);

    const remaining = new Set(reels.keys());
    function landColumn(index) {
      remaining.delete(index);
      rollers[index]?.stop();
      setReel(reels[index], board[index], phase);
      playSpinSound(stopSound, index);
    }

    async function stopColumn(index, pause) {
      await waitForReel(pause);
      if (quick) return;
      const roller = rollers[index];
      if (roller) await Promise.race([roller.settle(board[index]), interrupted]);
      if (!quick) landColumn(index);
    }

    if (!quick && (twoSantas || twoFaces)) {
      await Promise.all([stopColumn(0, 0), stopColumn(1, 150)]);
      if (!quick) {
        $('status').textContent = twoSantas ? 'Due Babbi Natale… ne manca uno!' : 'Due facce uguali…';
        if (twoSantas) {
          cabinet.classList.add('bonus-suspense');
          playSpinSound(bonusSuspenseSound);
        }
        rollers[2]?.slow();
      }
      await stopColumn(2, twoSantas ? 730 : 300);
      cabinet.classList.remove('bonus-suspense');
    } else if (!quick) {
      await Promise.all(reels.map((_, index) => stopColumn(index, 150 * index)));
    }
    if (quick) for (const index of remaining) landColumn(index);
    lockSpinButton();
    playSpinSound(endSpinSound);

    const response = await confirmation;
    if (response.error) throw response.error;

    if (payouts.length) {
      showPayout(payouts, true);
      showShotAward(payouts.length);
      $('status').textContent = 'Vincita! +' + shotLabel(payouts.length) + '.';
      playSpinSound(payoutSound);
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
        playSpinSound(winSound);
        celebration();
      }
      await delay(trigger ? 1920 : 390);
    } else if (!payouts.length) {
      $('status').textContent = 'Giro a vuoto!';
      if (quick) {
        game = response.state;
        return 'Giro a vuoto!';
      }
      await delay(playSpinSound(missSound));
    }
    game = response.state;
    if (game.phase === 'trigger') preloadFaces();
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Risultato in ritardo. Premi SPIN per riprovare.');
    throw error;
  } finally {
    lockSpinButton();
    rollers.forEach(roller => roller.stop());
    playSpinSound(endSpinSound);
    cabinet.classList.remove('running', 'bonus-celebrating', 'bonus-suspense');
    $('bonus-burst').hidden = true;
    $('burst-sparks').replaceChildren();
    $('shot-award').hidden = true;
    $('shot-meter').classList.remove('paid');
    $('reels').removeAttribute('aria-busy');
  }
}

async function enter() {
  const next = trial || replay ? { ...game, phase: 'bonus' } : await api('game/enter', { post: true });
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

async function gameAction(work, { message = '', allowStop = false } = {}) {
  if (busy) return;
  busy = true;
  let actionFinished;
  actionDone = new Promise(resolve => { actionFinished = resolve; });
  if (!allowStop) play.disabled = true;
  replayPlay.disabled = true;
  $('change-player').disabled = true;
  $('return-to-menu').disabled = true;
  syncPlayerControls();
  if (message) $('status').textContent = message;
  let feedback;
  try {
    feedback = await work();
  } catch (error) {
    feedback = error.message || 'Aggiornamento non riuscito. Riprova.';
    if (error.status === 401) {
      game = { phase: 'identify', faces: [] };
    } else if (error.status === 409 && ['base', 'bonus', 'trigger'].includes(game.phase)) {
      try { await loadGame(); } catch { /* Keep the last confirmed state. */ }
    }
  } finally {
    busy = false;
    actionFinished();
    render();
    if (feedback) $('status').textContent = feedback;
  }
}

function activatePlay() {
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
    else return spin();
  }, { allowStop: play.classList.contains('spin-button') });
}
play.addEventListener('click', activatePlay);

replayPlay.addEventListener('click', () => gameAction(async () => {
  void unlockAudio();
  replay ??= trial ? { ...trial.rounds, final: game } : await api('game/replay');
  game = { ...replay.final, phase: 'base', baseCount: 0, bonusCount: 0, shots: 0, last: null, receipt: null };
  requestAnimationFrame(() => play.focus({ preventScroll: true }));
}, { message: 'Caricamento della partita…' }));

document.addEventListener('keydown', event => {
  if ((event.key !== ' ' && event.code !== 'Space') || event.defaultPrevented || event.isComposing ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !play.classList.contains('spin-button') || !$('startup').hidden) return;
  if (requestQuickStop) {
    if (event.target instanceof Element && event.target.closest('input, select, textarea, [contenteditable]')) return;
    event.preventDefault();
    if (!event.repeat) activatePlay();
    return;
  }
  const control = event.target instanceof Element &&
    event.target.closest('button, input, select, textarea, a[href], summary, [contenteditable], [role="button"]');
  if (control && control !== play) return;
  event.preventDefault();
  if (!event.repeat && !play.disabled) activatePlay();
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

function openPlayerChoices(fromEnd = false) {
  if (playerPicker.disabled || !playerChoices.childElementCount) return;
  togglePlayerChoices(true);
  const selected = playerChoices.querySelector('[aria-selected="true"]');
  focusPlayerOption(selected || (fromEnd ? playerChoices.lastElementChild : playerChoices.firstElementChild));
}

playerPicker.addEventListener('click', () => {
  if (playerChoicesPanel.hidden) openPlayerChoices();
  else togglePlayerChoices(false);
});
playerChoices.addEventListener('click', event => {
  const choice = event.target.closest('.player-choice');
  if (!choice) return;
  $('player-name').value = choice.value;
  syncPlayerChoice();
  playerPicker.removeAttribute('aria-invalid');
  $('player-name-error').hidden = true;
  togglePlayerChoices(false);
  playerPicker.focus({ preventScroll: true });
});
const playerPickerWrap = $('player-picker-wrap');
playerPickerWrap.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !playerChoicesPanel.hidden) {
    event.preventDefault();
    togglePlayerChoices(false);
    playerPicker.focus({ preventScroll: true });
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    if (playerChoicesPanel.hidden) {
      openPlayerChoices(event.key === 'ArrowUp' || event.key === 'End');
      return;
    }
    const option = event.target.closest('.player-choice');
    const first = playerChoices.firstElementChild;
    const last = playerChoices.lastElementChild;
    const target = event.key === 'Home' ? first : event.key === 'End' ? last
      : event.key === 'ArrowDown' ? option?.nextElementSibling || first
      : option?.previousElementSibling || last;
    focusPlayerOption(target);
  }
});
playerPickerWrap.addEventListener('focusout', event => {
  if (event.relatedTarget && !playerPickerWrap.contains(event.relatedTarget)) togglePlayerChoices(false);
});
document.addEventListener('click', event => {
  if (!playerChoicesPanel.hidden && !playerPickerWrap.contains(event.target)) togglePlayerChoices(false);
});
window.addEventListener('resize', positionPlayerChoices);
window.visualViewport?.addEventListener('resize', positionPlayerChoices);

$('identify').addEventListener('submit', event => {
  event.preventDefault();
  const field = $('player-name');
  const name = field.value;
  if (!name) {
    $('player-name-error').textContent = 'Scegli il tuo nome per iniziare a giocare.';
    $('player-name-error').hidden = false;
    playerPicker.setAttribute('aria-invalid', 'true');
    playerPicker.focus({ preventScroll: true });
    return;
  }
  void gameAction(async () => {
    void unlockAudio();
    if (playerOptions?.testing && playerOptions.names.includes(name)) beginTrial(name);
    else {
      try {
        game = await api('game/identify', { data: { name }, player: false });
      } catch (error) {
        if (!groupCode || ![401, 409].includes(error.status)) throw error;
        try { await refreshGroupNames(); } catch { /* Il prossimo aggiornamento riprova. */ }
        $('player-name-error').textContent = error.message;
        $('player-name-error').hidden = false;
        return;
      }
    }
    if (invite && location.pathname === '/gioca') {
      invite = '';
      history.replaceState(history.state, '', startupUrl('/gioca'));
    }
    if (['trigger', 'bonus', 'done'].includes(game.phase)) preloadFaces();
    $('player-name-error').hidden = true;
    await revealSlotAfterIdentify();
    field.value = '';
    syncPlayerChoice();
  });
});

$('change-player').addEventListener('click', () => gameAction(async () => {
  if (!trial) await api('game/leave', { post: true, player: false });
  trial = null;
  replay = null;
  if (invite && location.pathname === '/gioca') {
    invite = '';
    history.replaceState(history.state, '', startupUrl('/gioca'));
  }
  $('player-name').value = '';
  syncPlayerChoice();
  playerPicker.removeAttribute('aria-invalid');
  $('player-name-error').hidden = true;
  game = { phase: 'identify', faces: [] };
  requestAnimationFrame(() => playerPicker.focus({ preventScroll: true }));
}));

async function prepareSlot(navigation) {
  const signal = AbortSignal.timeout?.(3300);
  const [choices, current] = await Promise.allSettled([
    api('game/options', { player: false, signal }),
    api('game', { signal }),
  ]);
  navigation?.throwIfAborted();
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

async function startGame(navigation) {
  render();
  try {
    await prepareSlot(navigation);
    render();
  } catch (error) {
    if (navigation.aborted) return;
    game = { phase: 'failed', faces: [] };
    render();
    $('status').textContent = error.message;
  }
}

function startupUrl(path, code = '', preview = mutedPreview) {
  const destination = new URL(path, location.origin);
  if (code) destination.searchParams.set('codice', code);
  if (preview) destination.searchParams.set('anteprima-silenziosa', '1');
  return destination.href;
}

function showGroupError(id, message) {
  const error = $(id);
  error.textContent = message;
  error.hidden = !message;
}

function setupGroupCreation() {
  const names = $('group-names');
  const count = $('group-participant-count');
  const duplicateSummary = $('group-duplicate-summary');
  const jump = $('group-first-duplicate');
  const copyStatus = $('group-copy-status');
  const fallback = $('group-copy-fallback');
  let nextRowId = 0;
  let toastTimer;
  let copyAttempt = 0;

  const participantLabel = size => size === 1 ? '1 partecipante' : size + ' partecipanti';

  function reviewNames() {
    const groups = new Map();
    const rows = [...names.children].map((row, index) => {
      const [number, field, remove, error] = row.children;
      const position = index + 1;
      number.textContent = position;
      field.setAttribute('aria-label', 'Nome alla riga ' + position);
      remove.setAttribute('aria-label', 'Rimuovi la riga ' + position);
      const value = field.value.trim();
      const key = normalizeName(value);
      if (key) {
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(position);
      }
      return { field, error, position, value, key };
    });
    const repeated = [];
    for (const { field, error, position, key } of rows) {
      const matches = groups.get(key);
      const duplicate = matches?.length > 1;
      if (duplicate) {
        repeated.push({ field, position });
        const others = matches.slice(0, 4).filter(other => other !== position).slice(0, 3);
        const extra = matches.length - 1 - others.length;
        const where = others.join(', ') + (extra ? '…' : '');
        error.textContent = others.length === 1 ? 'Nome ripetuto alla riga ' + where : 'Nome ripetuto alle righe ' + where;
        field.setAttribute('aria-invalid', 'true');
      } else {
        error.textContent = '';
        field.removeAttribute('aria-invalid');
      }
      error.hidden = !duplicate;
    }
    const total = participantLabel(groups.size);
    if (count.textContent !== total) count.textContent = total;
    duplicateSummary.hidden = !repeated.length;
    if (repeated.length) {
      $('group-duplicate-count').textContent = 'Correggi i nomi ripetuti in ' + repeated.length + ' righe.';
      jump.textContent = 'Vai alla riga ' + repeated[0].position;
    }
    return { names: rows.filter(row => row.key).map(row => row.value), firstDuplicate: repeated[0]?.field };
  }

  function focusDuplicate(field) {
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: 'center' });
  }
  async function copyInvitation(button, textId) {
    const attempt = ++copyAttempt;
    const value = $(textId).textContent;
    let copied = false;
    fallback.hidden = true;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      if (attempt !== copyAttempt || $('startup-create').hidden) return;
      fallback.value = value;
      fallback.hidden = false;
      fallback.classList.add('clipboard-buffer');
      fallback.focus({ preventScroll: true });
      fallback.select();
      try { copied = document.execCommand('copy'); } catch { /* Leave the value selected for manual copy. */ }
      fallback.classList.remove('clipboard-buffer');
      if (copied) {
        fallback.hidden = true;
        button.focus({ preventScroll: true });
      }
    }
    if (attempt !== copyAttempt || $('startup-create').hidden) return;
    clearTimeout(toastTimer);
    copyStatus.textContent = copied ? 'Copiato' : 'Copia il testo selezionato';
    toastTimer = setTimeout(() => { copyStatus.textContent = ''; }, 2300);
  }
  function addName() {
    const row = element('div', 'group-name-row');
    const number = element('span', 'group-row-number');
    number.setAttribute('aria-hidden', 'true');
    const field = element('input');
    field.name = 'name';
    field.maxLength = 60;
    field.autocomplete = 'off';
    field.placeholder = 'Nome';
    const remove = element('button', 'group-remove', '×');
    remove.type = 'button';
    const error = element('p', 'group-name-error');
    error.id = 'group-row-error-' + (++nextRowId);
    error.hidden = true;
    field.setAttribute('aria-describedby', error.id);
    remove.addEventListener('click', () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      reviewNames();
      showGroupError('group-create-error', '');
      (next?.querySelector('input') || $('add-group-name')).focus();
    });
    row.append(number, field, remove, error);
    names.append(row);
    return field;
  }
  function reset() {
    names.replaceChildren();
    addName();
    addName();
    reviewNames();
    $('create-group').hidden = false;
    $('group-created').hidden = true;
    showGroupError('group-create-error', '');
    copyAttempt++;
    clearTimeout(toastTimer);
    copyStatus.textContent = '';
    fallback.hidden = true;
  }
  reset();
  $('add-group-name').addEventListener('click', () => {
    const field = addName();
    reviewNames();
    field.focus();
  });
  $('create-group').addEventListener('input', () => {
    reviewNames();
    showGroupError('group-create-error', '');
  });
  jump.addEventListener('click', () => {
    const { firstDuplicate } = reviewNames();
    if (firstDuplicate) focusDuplicate(firstDuplicate);
  });
  $('create-group').addEventListener('submit', async event => {
    event.preventDefault();
    const submit = $('group-create-submit');
    if (submit.disabled) return;
    const { names: participantNames, firstDuplicate } = reviewNames();
    if (firstDuplicate) {
      focusDuplicate(firstDuplicate);
      return;
    }
    if (participantNames.length < 2) {
      showGroupError('group-create-error', 'Aggiungi almeno due partecipanti.');
      return;
    }
    submit.disabled = true;
    showGroupError('group-create-error', '');
    try {
      const { code } = await api('groups', { data: { names: participantNames }, player: false });
      $('group-created-count').textContent = participantLabel(participantNames.length);
      $('group-invite-code').textContent = code;
      $('group-invite-link').textContent = startupUrl('/partecipa', code, false);
      $('enter-created-group').href = startupUrl('/partecipa', code);
      $('create-group').hidden = true;
      $('group-created').hidden = false;
      $('copy-group-code').focus();
    } catch (error) {
      showGroupError('group-create-error', error.message || 'Impossibile creare la lista. Riprova.');
    } finally {
      submit.disabled = false;
    }
  });
  for (const kind of ['code', 'link']) {
    const button = $('copy-group-' + kind);
    button.addEventListener('click', () => copyInvitation(button, 'group-invite-' + kind));
  }
  return reset;
}

let namesRequest;
function refreshGroupNames() {
  const code = groupCode;
  namesRequest ??= api('game/options', { player: false, signal: AbortSignal.timeout?.(3300) })
    .then(options => { if (groupCode === code) updatePlayerOptions(options); })
    .finally(() => { namesRequest = null; });
  return namesRequest;
}

function mountStartupReels() {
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
}

async function finishStartup(loader, signal) {
  const slot = (async () => {
    await actionDone;
    if (signal.aborted) return;
    trial = null;
    replay = null;
    preparedSpin = null;
    game = { phase: 'loading', faces: [] };
    await startGame(signal);
  })();
  const started = performance.now();
  const duration = 2500;
  const reveal = 420;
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
    progress(Math.min(99, Math.max(0, Math.floor(100 * (now - started) / (duration - reveal)))));
    frame = requestAnimationFrame(update);
  }
  progress(0);
  frame = requestAnimationFrame(update);
  signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
  await new Promise(resolve => setTimeout(resolve, duration - reveal));
  cancelAnimationFrame(frame);
  await slot;
  if (signal.aborted) return;
  progress(100);
  loader.classList.add('ready');
  await new Promise(resolve => setTimeout(resolve, reveal));
  if (signal.aborted) return;
  loader.hidden = true;
  const header = document.querySelector('.top');
  header.inert = false;
  $('main').inert = false;
  syncMusicScene();
  if (game.phase === 'identify' && !playerPicker.disabled) playerPicker.focus({ preventScroll: true });
}

function openSlot() {
  const loader = $('startup');
  const header = document.querySelector('.top');
  const field = $('group-join-code');
  const joinSubmit = $('group-join-submit');
  const resetCreation = setupGroupCreation();
  let navigation;
  let validating;
  mountStartupReels();
  $('open-create').href = startupUrl('/crea');
  $('open-join').href = startupUrl('/partecipa');

  function codeError(message) {
    showGroupError('group-join-error', message);
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }

  function showRoute(animate = false) {
    navigation?.abort();
    validating?.abort();
    navigation = new AbortController();
    const current = new URL(location.href);
    const create = current.pathname === '/crea';
    const join = current.pathname === '/partecipa';
    const legacy = current.pathname === '/gioca';
    const loading = history.state?.slotStarted === true;
    const showGameEntry = loading || (!create && !join);
    groupCode = loading && join ? current.searchParams.get('codice') || '' : '';
    playerOptions = undefined;
    loader.hidden = false;
    loader.classList.remove('ready');
    loader.classList.toggle('loading', loading);
    $('startup-marquee').hidden = !showGameEntry;
    $('startup-console').hidden = !showGameEntry;
    $('startup-home').hidden = !showGameEntry || legacy || loading;
    $('startup-go').hidden = !legacy || loading;
    $('startup-create').hidden = !create || loading;
    $('startup-join').hidden = !join || loading;
    $('startup-loading').hidden = !loading;
    field.value = current.searchParams.get('codice') || '';
    field.readOnly = false;
    joinSubmit.disabled = false;
    codeError('');
    header.inert = true;
    $('main').inert = true;
    header.hidden = !loading;
    $('game-layout').hidden = !loading;
    syncMusicScene();
    loader.scrollTop = 0;
    if (loading) {
      void finishStartup(loader, navigation.signal);
    } else if (animate) {
      const panel = create ? $('startup-create') : join ? $('startup-join') : $('startup-marquee').parentElement;
      if (!motion.matches) panel.animate?.([
        { opacity: 0, transform: 'translateY(7px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 210, easing: 'ease-out' });
      if (create || join) panel.querySelector('h2').focus({ preventScroll: true });
      else $(legacy ? 'startup-go' : 'open-create').focus({ preventScroll: true });
    }
  }

  loader.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!mutedPreview) void playMusic();
    if (link.id === 'open-create' && !$('group-created').hidden) resetCreation();
    history.pushState(null, '', link.href);
    showRoute(true);
  });
  window.addEventListener('popstate', () => showRoute(true));
  function returnToMenu() {
    history.pushState(null, '', startupUrl('/'));
    showRoute(true);
  }
  for (const menu of document.querySelectorAll('.menu-link')) menu.addEventListener('click', returnToMenu);
  $('startup-go').addEventListener('click', () => {
    if (!mutedPreview) void unlockAudio();
    history.pushState({ slotStarted: true }, '', location.href);
    showRoute();
  });
  field.addEventListener('input', () => codeError(''));
  $('join-group').addEventListener('submit', async event => {
    event.preventDefault();
    if (joinSubmit.disabled) return;
    const code = field.value.toUpperCase().replace(/[-\s]/g, '');
    if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) {
      codeError('Inserisci un codice valido di 10 caratteri.');
      field.focus();
      return;
    }
    if (!mutedPreview) void unlockAudio();
    joinSubmit.disabled = true;
    field.readOnly = true;
    codeError('');
    validating = new AbortController();
    const { signal } = validating;
    try {
      const requestSignal = AbortSignal.any ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : signal;
      await api('game/options', { player: false, group: code, signal: requestSignal });
      if (signal.aborted) return;
      history.replaceState(null, '', startupUrl('/partecipa', code));
      history.pushState({ slotStarted: true }, '', location.href);
      showRoute();
    } catch (error) {
      if (signal.aborted) return;
      field.readOnly = false;
      joinSubmit.disabled = false;
      codeError(error.message || 'Impossibile aprire il gruppo. Riprova.');
      field.focus();
    }
  });
  window.setInterval(() => {
    if (groupCode && loader.hidden && game.phase === 'identify' && !busy && !document.hidden) {
      void refreshGroupNames().catch(() => { /* Keep the last available list until the next refresh. */ });
    }
  }, 3500);
  showRoute();
  if (!mutedPreview) void playMusic();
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
    const link = new URL('/gioca', location.origin).href;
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

if (url.pathname === '/organizzatore') {
  document.querySelector('.top').hidden = false;
  void startAdmin();
} else openSlot();

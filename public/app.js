import { $, compareNames, element, routePath, showFieldError, sitePath } from './dom.js?v=percorso-sito';
import { setupGroupCreation } from './group-creation.js?v=mirino-fotocamera';
import {
  CREDITS, creditBalance, BONUS_FILLER, BONUS_SYMBOL, REELS, PAYOUT_LINES, bonusPool, symbols, randomInt, randomPlan, replaySpin, resultFor, reelGrid,
} from './game.js?v=gruppi-da-tre';
import {
  setAudioMuted, unlockAudio, startSound, endSpinSound, stopSound, tickSound, bonusChime, bonusOpeningSound,
  missSound, payoutSound, giftVictorySound, bonusSuspenseSound, playSantaLaugh, slotEntrySound, playMusic, interruptEffects,
} from './audio.js?v=pausa-background';

const motion = matchMedia('(prefers-reduced-motion: reduce)');
const delay = ms => new Promise(resolve => setTimeout(resolve, motion.matches ? 0 : ms));
const url = new URL(location.href);
function timedSignal(ms, signal) {
  const timeout = AbortSignal.timeout?.(ms);
  if (!signal || !timeout) return signal || timeout;
  return AbortSignal.any?.([signal, timeout]) || timeout;
}

let groupCode = '';
function playerHeaders() {
  const key = routePath(location.pathname) === '/gioca' ? location.hash.slice(1) : '';
  return key ? { Authorization: 'Bearer ' + key } : {};
}
// Tight artwork bounds in the 1200 × 800 sprite, including the optional details.
const artwork = [
  [85, 11, 240, 261], [313, 2, 590, 268], [677, 15, 822, 260],
  [940, 45, 1161, 249], [30, 275, 287, 527], [396, 275, 506, 521],
  [660, 285, 830, 520], [953, 275, 1146, 529], [58, 541, 252, 786],
  [370, 540, 531, 795],
];
const symbolMap = new Map(symbols.map(([id, name], index) => [id, { name, bounds: artwork[index] }]));

async function api(path, { data, post = Boolean(data), player = true, signal, group = groupCode } = {}) {
  const headers = player ? playerHeaders() : {};
  const isForm = data instanceof FormData;
  if (data && !isForm) headers['Content-Type'] = 'application/json';
  const params = new URLSearchParams();
  if (group && (path === 'game' || path.startsWith('game/'))) params.set('gruppo', group);
  if (['game', 'game/identify', 'game/enter', 'game/spin'].includes(path)) params.set('anticipa', '1');
  const query = params.toString();
  const response = await fetch(sitePath('/api/' + path) + (query ? '?' + query : ''), {
    method: post ? 'POST' : 'GET',
    headers,
    body: isForm ? data : data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
    signal,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

const mutedPreview = url.searchParams.get('anteprima-silenziosa') === '1';
setAudioMuted(mutedPreview);

const cabinet = $('cabinet');
const giftImpact = 390;
let animateGift = false;
const gameLayout = $('game-layout');
const reelBoard = $('reel-board');
const gameHeader = document.querySelector('.top');
const snowman = $('snowman');
const snowcap = cabinet.querySelector('.cabinet-snowcap');
const snowmanStart = 21;
let snowmanPosition = snowmanStart;
let snowmanWalk;
const playerPicker = $('player-picker');
const playerChoicesPanel = $('player-choices-panel');
const playerChoices = $('player-choices');
cabinet.classList.toggle('sync-bonus', typeof globalThis.CSS?.registerProperty === 'function');
const play = $('play');
const replayPlay = $('replay-play');
const creditDisplay = $('credit-balance');
const formatCredits = new Intl.NumberFormat('it-IT');
$('credit-bet').textContent = formatCredits.format(CREDITS.bet);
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
const faceIndexes = new WeakMap();
let busy = false;
let actionDone;
let requestQuickStop;
let queueSpin;
let game = { phase: 'loading', faces: [] };
let playerOptions;
let trial;
let replay;
let preparedSpin;

function snowWalkLimits(width, footprint) {
  const edge = snowcap.offsetLeft + footprint / 2 + 8;
  return [
    Math.ceil(100 * edge / width),
    Math.floor(100 * (snowcap.offsetLeft + snowcap.offsetWidth - footprint / 2 - 8) / width),
  ];
}

function moveSnowman() {
  if (motion.matches || !snowman.animate) return;
  const width = snowman.parentElement.clientWidth;
  if (!width) return;
  const left = snowmanWalk ? getComputedStyle(snowman).left : '';
  const offset = Number.parseFloat(left);
  const current = Number.isFinite(offset)
    ? (left.endsWith('%') ? offset : 100 * offset / width) : snowmanPosition;
  const from = Math.round(current);
  const [leftEdge, rightEdge] = snowWalkLimits(width, snowman.offsetWidth);
  const minStep = 10;
  const firstRightStop = Math.max(leftEdge, from + minStep);
  const leftStops = Math.max(0, Math.min(rightEdge, from - minStep) - leftEdge + 1);
  const rightStops = Math.max(0, rightEdge - firstRightStop + 1);
  if (!leftStops && !rightStops) return;
  const pick = randomInt(leftStops + rightStops);
  const next = pick < leftStops ? leftEdge + pick : firstRightStop + pick - leftStops;
  const distance = Math.abs(next - current);
  snowmanWalk?.cancel();
  snowman.style.setProperty('--snowman-position', next + '%');
  snowman.classList.remove('quick-walk');
  snowman.classList.toggle('faces-left', next < current);
  snowman.classList.add('walking');
  const walk = snowman.animate([{ left: current + '%' }, { left: next + '%' }], {
    duration: 650 + distance * 19 + randomInt(210), easing: 'ease-in-out',
  });
  walk.onfinish = () => {
    if (snowmanWalk !== walk) return;
    snowmanWalk = null;
    snowman.classList.remove('walking', 'quick-walk');
  };
  snowmanWalk = walk;
  snowmanPosition = next;
}

function hurrySnowman() {
  if (!snowmanWalk) return;
  snowmanWalk.updatePlaybackRate(2.4);
  snowman.classList.add('quick-walk');
}

function cheerSnowman() {
  if (motion.matches) return;
  snowman.animate?.([
    { translate: '0 0' },
    { translate: '0 -7px' },
    { translate: '0 0' },
  ], { duration: 310, iterations: 2, easing: 'ease-out' });
}

function spinNumber(state) {
  return (state.phase === 'base' ? state.baseCount : state.bonusCount) + 1;
}

function warmSpin(state) {
  if (trial || replay || !['base', 'bonus'].includes(state.phase)) return;
  if (preparedSpin?.state === state) return preparedSpin;
  const next = state.nextSpin;
  if (next?.phase === state.phase && next.number === spinNumber(state)) {
    preparedSpin = { state, result: next.result };
    return preparedSpin;
  }
  const preparation = { state };
  preparedSpin = preparation;
  preparation.ready = api('game/prepare', {
    data: { phase: state.phase, number: spinNumber(state) }, signal: AbortSignal.timeout?.(8000),
  }).then(({ result }) => {
    preparation.result = result;
    return result;
  }, () => null);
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
  playerChoices.replaceChildren(...[...options.names].sort(compareNames).map(name => {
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
  const { photo } = face;
  if (!photoLoads.has(photo)) {
    const controller = new AbortController();
    const entry = { controller };
    const pending = fetch(sitePath(photo), {
      headers: playerHeaders(),
      cache: 'no-store',
      signal: controller.signal,
    }).then(response => {
      if (!response.ok) throw new Error('Foto non disponibile');
      return response.blob();
    }).then(blob => {
      if (!controller.signal.aborted) entry.source = URL.createObjectURL(blob);
      return entry.source;
    }).catch(() => {
      if (photoLoads.get(photo) === entry) photoLoads.delete(photo);
      return null;
    });
    entry.pending = pending;
    photoLoads.set(photo, entry);
  }
  const entry = photoLoads.get(photo);
  return entry.pending.then(source => {
    if (source && image && !entry.controller.signal.aborted) image.src = source;
  });
}

function retainPhotos(faces) {
  if (!photoLoads.size) return;
  const allowed = new Set(faces.map(face => face.photo));
  for (const [url, entry] of photoLoads) {
    if (allowed.has(url)) continue;
    entry.controller.abort();
    if (entry.source) URL.revokeObjectURL(entry.source);
    photoLoads.delete(url);
  }
}

function preloadFaces() {
  for (const face of game.faces?.slice(0, 6) || []) if (face.photo) void loadPhoto(face);
}

const legacySymbols = { albero: 'canna', regalo: 'cola', festa: 'cola' };

function findFace(id) {
  if (!game.faces) return;
  let index = faceIndexes.get(game.faces);
  if (!index) {
    index = new Map(game.faces.map(face => [face.id, face]));
    faceIndexes.set(game.faces, index);
  }
  return index.get(id);
}

function symbol(cell, phase, extra = '') {
  if (phase === 'base' && Object.hasOwn(legacySymbols, cell)) cell = legacySymbols[cell];
  const face = phase === 'bonus' ? findFace(cell) : symbolMap.get(cell);
  const node = element('div', ['symbol', cell === BONUS_SYMBOL ? 'bonus-symbol' : '', extra].filter(Boolean).join(' '));
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', face?.name || (cell === 'pillola' ? 'Pillola' : 'Fiocco di neve'));
  if (face?.initials || face?.photo) {
    const avatar = element('span', 'trial-avatar', face.initials || Array.from(face.name)[0]);
    avatar.style.setProperty('--avatar-hue', String(face.hue ?? 340));
    node.append(avatar);
    if (face.photo) {
      const image = element('img');
      image.alt = '';
      image.decoding = 'async';
      image.hidden = true;
      image.addEventListener('load', () => {
        image.hidden = false;
        avatar.hidden = true;
      }, { once: true });
      node.append(image);
      void loadPhoto(face, image);
    }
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
  node.dataset.photo = phase === 'bonus' ? findFace(cell)?.photo || '' : '';
  node.append(symbol(cell, phase));
  return node;
}

function setReel({ track }, cells, phase, celebrate = false) {
  cells.forEach((cell, index) => {
    let node = track.children[index];
    // Keep settled symbols mounted as the reels stop and the win is revealed.
    const photo = phase === 'bonus' ? findFace(cell)?.photo || '' : '';
    if (node?.dataset.cell !== (cell ?? '') || node.dataset.phase !== phase || node.dataset.photo !== photo) {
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
  done: ['Tieni il nome per te.', ''],
  failed: ['La slot non è disponibile.', 'RIPROVA'],
};

function showReceipt() {
  const receipt = $('receipt');
  const winner = findFace(game.receipt?.id);
  receipt.hidden = !winner;
  if (!winner) return;
  const celebrate = animateGift;
  animateGift = false;
  const animate = celebrate && !motion.matches;
  receipt.classList.toggle('gift-spotlight', animate);
  if (animate) receipt.style.setProperty('--gift-impact', giftImpact + 'ms');
  receipt.classList.toggle('has-portrait', Boolean(winner.photo));
  const date = game.receipt.date &&
    new Intl.DateTimeFormat('it-IT', { dateStyle: 'long', timeZone: 'UTC' })
      .format(new Date(game.receipt.date + 'T12:00:00Z'));
  const identity = element('div', 'gift-identity');
  identity.append(
    element('h2', 'gift-label', 'Il tuo regalo è per'),
    element('strong', 'gift-name', winner.name),
  );
  if (game.receipt.budget || date) {
    const details = element('div', 'gift-details');
    if (game.receipt.budget) details.append('Budget ', element('strong', '', game.receipt.budget));
    if (game.receipt.budget && date) details.append(' · ');
    if (date) details.append('Scambio ', element('strong', '', date));
    identity.append(details);
  }
  const portrait = element('div', 'gift-portrait');
  portrait.setAttribute('aria-hidden', 'true');
  const landedTile = reels[1].track.firstElementChild;
  const landedSymbol = animate && landedTile?.dataset.cell === winner.id ? landedTile.firstElementChild : null;
  const landedImage = landedSymbol?.querySelector('img:not([hidden])');
  const sourceBounds = landedSymbol?.querySelector('img:not([hidden]), .trial-avatar:not([hidden])')?.getBoundingClientRect();
  const portraitImage = landedImage
    ? landedSymbol.cloneNode(true)
    : symbol(winner.id, 'bonus');
  portraitImage.classList.add('gift-portrait-image');
  portrait.append(portraitImage);
  const recipient = element('div', 'gift-recipient');
  recipient.append(portrait, identity);
  const count = game.shots || 0;
  const sentence = element('p', 'gift-stats');
  sentence.append('Potrai distribuire ', element('strong', '', shotLabel(count)), ' durante la serata.');
  identity.append(sentence);
  receipt.replaceChildren(recipient);
  if (sourceBounds?.width && portrait.animate) {
    const target = portrait.getBoundingClientRect();
    const x = sourceBounds.left + (sourceBounds.width - target.width) / 2 - target.left;
    const y = sourceBounds.top + (sourceBounds.height - target.height) / 2 - target.top;
    portrait.animate([
      { transform: 'translate(' + x + 'px, ' + y + 'px) scale(' + sourceBounds.width / target.width + ')' },
      { transform: 'none' },
    ], { duration: 660, easing: 'cubic-bezier(.19,.82,.22,1)' });
  }
  if (animate) celebratePortrait(portrait, receipt);
  if (celebrate) playSpinSound(giftVictorySound, animate ? giftImpact / 1000 : 0);
}

function celebratePortrait(portrait, receipt) {
  const burst = element('div', 'gift-firework');
  for (let index = 0; index < 18; index++) {
    const spark = element('i');
    spark.style.setProperty('--spark-angle', (index * 20 + randomInt(9)) + 'deg');
    spark.style.setProperty('--spark-distance', (74 + randomInt(50)) + '%');
    burst.append(spark);
  }
  burst.addEventListener('animationend', event => {
    if (event.target !== burst) return;
    burst.remove();
    receipt.classList.remove('gift-spotlight');
  });
  portrait.prepend(burst);
}

const shotLabel = count => count === 1 ? '1 shottino' : count + ' shottini';

function setPlayLabel(action) {
  $('play-label').textContent = action;
  play.classList.toggle('is-stop', action === 'STOP');
}

function fitBaseCabinet() {
  if (gameLayout.hidden || $('reel-frame').hidden || cabinet.classList.contains('bonus')) return;

  const style = getComputedStyle(gameLayout);
  const margins = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
  const layout = gameLayout.getBoundingClientRect();
  const board = reelBoard.getBoundingClientRect();
  const controlsHeight = layout.height - board.height;
  const reelHeight = document.documentElement.clientHeight - gameHeader.getBoundingClientRect().height
    - margins - controlsHeight - 2;
  const ratio = parseFloat(style.getPropertyValue('--base-reel-ratio'));
  const gap = parseFloat(getComputedStyle($('reels')).columnGap);
  const width = Math.floor(reelHeight / ratio * reels.length + gap * (reels.length - 1) + layout.width - board.width);
  const limit = Math.max(300, width) + 'px';
  if (gameLayout.style.getPropertyValue('--base-width-limit') !== limit) {
    gameLayout.style.setProperty('--base-width-limit', limit);
  }
}

function render() {
  const { phase, last, name, faces } = game;
  retainPhotos(faces || []);
  const bonus = phase === 'bonus' || phase === 'done';
  const [status, action] = labels[phase];
  const active = ['base', 'trigger', 'bonus', 'done'].includes(phase);
  const modeChanged = cabinet.classList.contains('bonus') !== bonus;
  cabinet.classList.toggle('bonus', bonus);
  cabinet.classList.toggle('trigger', phase === 'trigger');
  cabinet.classList.toggle('won', phase === 'done');
  $('reels').setAttribute('aria-label', bonus ? 'Una riga di tre simboli' : 'Tre rulli di tre simboli');
  if (modeChanged) {
    $('marquee-title').replaceChildren(bonus ? 'CERCA IL TUO' : 'SLOT DEL', element('br'), 'SECRET SANTA');
  }
  $('status').classList.remove('action-error');
  $('status').textContent = status;
  $('identify').hidden = phase !== 'identify';
  syncPlayerControls();
  setPlayLabel(action);
  play.classList.toggle('spin-button', action === 'SPIN');
  if (action === 'SPIN') play.setAttribute('aria-keyshortcuts', 'Space');
  else play.removeAttribute('aria-keyshortcuts');
  play.hidden = !action;
  play.disabled = busy;
  warmSpin(game);
  replayPlay.hidden = phase !== 'done';
  replayPlay.disabled = busy;
  const change = $('change-player');
  change.hidden = !trial;
  change.disabled = busy;
  if (name) change.textContent = name + ' · Cambia nome';
  $('return-to-menu').disabled = busy;
  const frame = $('reel-frame');
  const layoutChanged = modeChanged || frame.hidden === active;
  frame.hidden = !active;
  $('meter').hidden = !active;
  $('shots').textContent = game.shots || 0;
  updateBalance(game);
  const reelPhase = bonus ? 'bonus' : 'base';
  const pool = bonus ? bonusPool(faces) : [...symbolMap.keys()];
  const display = last?.phase === reelPhase ? last : {
    phase: reelPhase,
    cells: bonus ? [0, 1, 2].map(i => pool[i % pool.length]) : initial,
  };
  const board = displayBoard(display, pool, bonus ? game.bonusCount : game.baseCount);
  if (phase === 'done') reelBoard.setAttribute('aria-hidden', 'true');
  else reelBoard.removeAttribute('aria-hidden');
  reels.forEach((column, index) => {
    setReel(column, board[index], reelPhase, phase === 'done' || phase === 'trigger');
  });
  showPayout(reelPhase === 'base' && last?.phase === 'base' ? last.payouts || [] : []);
  if (phase === 'done') showReceipt();
  else $('receipt').hidden = true;
  if (layoutChanged || typeof ResizeObserver !== 'function') fitBaseCabinet();
}

function updateBalance({ baseCount, bonusCount }, animate = false) {
  const value = formatCredits.format(creditBalance(baseCount, bonusCount));
  if (creditDisplay.textContent === value) return;
  creditDisplay.textContent = value;
  if (animate && !motion.matches) {
    creditDisplay.animate?.([{ opacity: .48 }, { opacity: 1 }], { duration: 230, easing: 'ease-out' });
  }
}

function showPayout(lines, animate = false) {
  const overlay = $('payout-lines');
  const key = lines.join(',');
  const redraw = animate || overlay.dataset.lines !== key;
  if (redraw) {
    $('reels').querySelectorAll('.paid-tile').forEach(tile => tile.classList.remove('paid-tile'));
    overlay.dataset.lines = key;
    overlay.replaceChildren();
    overlay.classList.toggle('tracing', animate);
  }
  for (const index of lines) {
    const rows = PAYOUT_LINES[index];
    rows.forEach((row, column) => reels[column].track.children[row].classList.add('paid-tile'));
    if (!redraw) continue;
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

let shotAwardTimer;

function clearShotAward() {
  clearTimeout(shotAwardTimer);
  $('shot-award').hidden = true;
  $('shot-meter').classList.remove('paid');
}

function showShotAward(count) {
  clearShotAward();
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
  $('shot-meter').classList.add('paid');
  shotAwardTimer = setTimeout(clearShotAward, 1160);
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
    if (crossedRow && (index === 0 || cruise < .01)) playSpinSound(tickSound);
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

async function spin() {
  const { phase } = game;
  const number = spinNumber(game);
  const pool = phase === 'bonus' ? bonusPool(game.faces) : [...symbolMap.keys()];
  playSpinSound(interruptEffects);
  clearShotAward();
  moveSnowman();
  $('reels').setAttribute('aria-busy', 'true');
  let rollers = [];
  let quick = false;
  let boardReady = false;
  let awarded = false;
  const interrupted = new Promise(resolve => {
    requestQuickStop = () => {
      if (quick) return;
      quick = true;
      play.disabled = true;
      arrowRotation?.updatePlaybackRate(1);
      resolve();
      playSpinSound(interruptEffects);
      if (!boardReady && phase === 'base') rollers.forEach(roller => roller.slow(true));
      hurrySnowman();
      cabinet.classList.remove('bonus-suspense');
      $('status').textContent = 'Stop rapido…';
    };
  });
  setPlayLabel('STOP');
  play.disabled = false;
  const waitForReel = ms => quick ? Promise.resolve() : Promise.race([delay(ms), interrupted]);
  function lockSpinButton() {
    if (!requestQuickStop) return;
    requestQuickStop = undefined;
    arrowRotation?.updatePlaybackRate(1);
    play.disabled = true;
    setPlayLabel('SPIN');
    playSpinSound(endSpinSound);
  }

  try {
    const startedAt = performance.now();
    cabinet.classList.add('running');
    showPayout([]);
    $('status').textContent = 'I rulli stanno girando…';
    if (!motion.matches) {
      rollers = reels.map((column, index) => rollReel(column, pool, phase, index));
      arrowRotation?.updatePlaybackRate(idleArrowPeriod / 850);
    }
    playSpinSound(startSound);

    const recorded = replay ? replaySpin(game, replay) : trial ? trialSpin(phase, number) : null;
    const preparation = recorded ? undefined : warmSpin(game);
    const confirmation = recorded ? Promise.resolve(recorded) : api('game/spin', {
      data: { phase, number }, signal: AbortSignal.timeout?.(8000),
    }).then(response => {
      warmSpin(response.state);
      return response;
    }, error => ({ error }));
    let result = recorded?.result || preparation?.result;
    if (!result) {
      // The prepared board is authoritative even while the server is committing the turn.
      const committed = confirmation.then(response => {
        if (response.error) throw response.error;
        return response.result;
      });
      result = preparation
        ? await Promise.race([preparation.ready.then(board => board || committed), committed])
        : await committed;
    }

    const board = displayBoard(result, pool, number);
    boardReady = true;
    const twoSantas = phase === 'base' && board.slice(0, 2).every(column => column.includes(BONUS_SYMBOL));
    const payouts = result.payouts || [];
    const trigger = phase === 'base' && board.every(column => column.includes(BONUS_SYMBOL));
    const won = phase === 'bonus' && result.cells[0] !== BONUS_FILLER && result.cells.every(cell => cell === result.cells[0]);
    await waitForReel(Math.max(0, 420 - (performance.now() - startedAt)));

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

    if (!quick && twoSantas) {
      await Promise.all([stopColumn(0, 0), stopColumn(1, 150)]);
      if (!quick) {
        $('status').textContent = 'Due Babbi Natale… ne manca uno!';
        cabinet.classList.add('bonus-suspense');
        playSpinSound(bonusSuspenseSound);
        rollers[2]?.slow();
      }
      await stopColumn(2, 730);
      cabinet.classList.remove('bonus-suspense');
    } else if (!quick) {
      await Promise.all(reels.map((_, index) => stopColumn(index, 150 * index)));
    }
    if (quick) {
      await Promise.all([...remaining].map(async index => {
        await rollers[index]?.settle(board[index], true);
        landColumn(index);
      }));
    }
    updateBalance({
      baseCount: phase === 'base' ? number : game.baseCount,
      bonusCount: phase === 'bonus' ? number : game.bonusCount,
    }, true);
    lockSpinButton();

    if (payouts.length) {
      awarded = true;
      showPayout(payouts, true);
      showShotAward(payouts.length);
      $('shots').textContent = game.shots + payouts.length;
      $('status').textContent = 'Vincita! +' + shotLabel(payouts.length) + '.';
      playSpinSound(payoutSound);
    }

    if (!trigger && !won) {
      queueSpin = { start: false, stop: false };
      play.disabled = false;
    }
    const response = await confirmation;
    if (response.error) throw response.error;

    if (awarded || trigger || won) cheerSnowman();

    if (trigger || won) {
      reels.forEach((column, index) => setReel(column, board[index], phase, true));
      if (trigger) {
        revealBonus();
        await delay(1920);
      } else {
        cabinet.classList.add('gift-locking');
        await delay(500);
        animateGift = response.state.phase === 'done';
      }
    } else if (!payouts.length) {
      $('status').textContent = 'Giro a vuoto!';
      if (!quick) playSpinSound(missSound);
    }
    game = response.state;
    if (game.phase === 'trigger') preloadFaces();
    if (!trigger && !won) return payouts.length ? 'Vincita! +' + shotLabel(payouts.length) + '.' : 'Giro a vuoto!';
  } catch (error) {
    if (awarded) {
      showPayout([]);
      clearShotAward();
      playSpinSound(interruptEffects);
    }
    if (error.name === 'TimeoutError') throw new Error('Risultato in ritardo. Premi SPIN per riprovare.');
    throw error;
  } finally {
    lockSpinButton();
    rollers.forEach(roller => roller.stop());
    cabinet.classList.remove('running', 'bonus-celebrating', 'bonus-suspense', 'gift-locking');
    $('bonus-burst').hidden = true;
    $('burst-sparks').replaceChildren();
    $('reels').removeAttribute('aria-busy');
  }
}

async function enter() {
  clearShotAward();
  const next = trial || replay ? { ...game, phase: 'bonus' } : await api('game/enter', { post: true });
  const winners = reels.map(({ track }) => track.querySelector('.bonus-symbol'));
  if (motion.matches || !cabinet.animate || winners.some(winner => !winner)) {
    game = next;
    render();
    void playSantaLaugh().catch(() => {});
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
    void playSantaLaugh().catch(() => {});
    const bonusBounds = frame.getBoundingClientRect();
    const portraits = reels.map(({ track }) => {
      const tile = track.firstElementChild;
      return { rect: tile.getBoundingClientRect(), symbol: tile.firstElementChild };
    });
    const change = frame.animate([
      { height: bounds.height + 'px' },
      { height: bonusBounds.height + 'px' },
    ], { duration: grow + dissolve.duration, easing: 'cubic-bezier(.22,.74,.28,1)' });
    santas.forEach(({ santa, rect }, column) => {
      const target = portraits[column];
      const targetCenter = target.rect.left + target.rect.width / 2 - bonusBounds.left - frame.clientLeft;
      santa.animate([
        { left: santa.style.left, width: rect.width + 'px', height: rect.height + 'px', transform: 'translate(-50%, -50%) scale(1.06)' },
        { left: targetCenter + 'px', width: target.rect.width + 'px', height: target.rect.height + 'px', transform: 'translate(-50%, -50%)' },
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
  $('status').classList.remove('action-error');
  if (message) $('status').textContent = message;
  let feedback;
  let failed = false;
  try {
    feedback = await work();
  } catch (error) {
    failed = true;
    feedback = error.message || 'Aggiornamento non riuscito. Riprova.';
    if (error.status === 401) {
      game = { phase: 'identify', faces: [] };
    } else if (error.status === 409 && ['base', 'bonus', 'trigger'].includes(game.phase)) {
      try { await loadGame(); } catch { /* Keep the last confirmed state. */ }
    }
  } finally {
    const queued = queueSpin;
    queueSpin = undefined;
    busy = false;
    actionFinished();
    render();
    if (feedback) {
      $('status').classList.toggle('action-error', failed);
      $('status').textContent = feedback;
    }
    if (!failed && queued?.start && ['base', 'bonus'].includes(game.phase)) {
      activatePlay();
      if (queued.stop) requestQuickStop?.();
    }
  }
}

function activatePlay() {
  if (requestQuickStop) {
    requestQuickStop();
    return;
  }
  if (busy && queueSpin) {
    if (queueSpin.start) {
      queueSpin.stop = true;
      play.disabled = true;
    } else {
      queueSpin.start = true;
      setPlayLabel('STOP');
    }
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
  playSpinSound(interruptEffects);
  replay ??= trial ? { ...trial.rounds, final: game } : await api('game/replay');
  game = { ...replay.final, phase: 'base', baseCount: 0, bonusCount: 0, shots: 0, last: null, receipt: null };
  requestAnimationFrame(() => play.focus({ preventScroll: true }));
}, { message: 'Caricamento della partita…' }));

document.addEventListener('keydown', event => {
  if ((event.key !== ' ' && event.code !== 'Space') || event.defaultPrevented || event.isComposing ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      play.hidden || !play.classList.contains('spin-button') || !$('startup').hidden) return;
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
    if (['trigger', 'bonus', 'done'].includes(game.phase)) preloadFaces();
    $('player-name-error').hidden = true;
    await revealSlotAfterIdentify();
    field.value = '';
    syncPlayerChoice();
  });
});

$('change-player').addEventListener('click', () => gameAction(async () => {
  trial = null;
  replay = null;
  $('player-name').value = '';
  syncPlayerChoice();
  playerPicker.removeAttribute('aria-invalid');
  $('player-name-error').hidden = true;
  game = { phase: 'identify', faces: [] };
  requestAnimationFrame(() => playerPicker.focus({ preventScroll: true }));
}));

async function prepareSlot(navigation) {
  const signal = timedSignal(3300, navigation);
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
  } else if (choices.value.testing || (groupCode && current.reason.status === 401)) {
    game = { phase: 'identify', faces: [] };
  } else if (!groupCode && current.reason.status === 401) {
    throw new Error('Apri il link personale ricevuto dall’organizzatore.');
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
  const destination = new URL(sitePath(path), location.origin);
  if (code) destination.searchParams.set('codice', code);
  if (preview) destination.searchParams.set('anteprima-silenziosa', '1');
  return destination.href;
}

let namesRequest;
function refreshGroupNames() {
  const code = groupCode;
  if (namesRequest?.code === code) return namesRequest.promise;
  const controller = new AbortController();
  const pending = { code, controller };
  namesRequest = pending;
  pending.promise = api('game/options', { player: false, signal: timedSignal(3300, controller.signal) })
    .then(options => { if (namesRequest === pending && groupCode === code) updatePlayerOptions(options); })
    .finally(() => { if (namesRequest === pending) namesRequest = null; });
  return pending.promise;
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
  const header = document.querySelector('.top');
  header.inert = false;
  $('main').inert = false;
  if (game.phase === 'identify' && !playerPicker.disabled) playerPicker.focus({ preventScroll: true });
}

function openSlot() {
  const loader = $('startup');
  const header = document.querySelector('.top');
  const field = $('group-join-code');
  const joinSubmit = $('group-join-submit');
  const resetCreation = setupGroupCreation({ api, inviteUrl: (code, preview) => startupUrl('/partecipa', code, preview) });
  let navigation;
  let validating;
  mountStartupReels();
  $('open-create').href = startupUrl('/crea');
  $('open-join').href = startupUrl('/partecipa');

  function codeError(message) {
    showFieldError('group-join-error', message);
    if (message) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }

  function showRoute(animate = false) {
    navigation?.abort();
    validating?.abort();
    namesRequest?.controller.abort();
    namesRequest = null;
    retainPhotos([]);
    clearShotAward();
    navigation = new AbortController();
    const current = new URL(location.href);
    const route = routePath(current.pathname);
    const create = route === '/crea';
    const join = route === '/partecipa';
    const legacy = route === '/gioca';
    const loading = history.state?.slotStarted === true;
    const showGameEntry = loading || (!create && !join);
    groupCode = loading && join ? current.searchParams.get('codice') || '' : '';
    playerOptions = undefined;
    loader.hidden = false;
    loader.classList.remove('landed', 'ready');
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
    if (!link || link.hasAttribute('data-privacy-link') || event.defaultPrevented || event.button !== 0 ||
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
      await api('game/options', { player: false, group: code, signal: timedSignal(6000, signal) });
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

if (routePath(url.pathname) === '/organizzatore') {
  document.querySelector('.top').hidden = false;
  void import('./organizer.js?v=percorso-sito')
    .then(({ startAdmin }) => startAdmin(api))
    .catch(() => {
      $('admin').hidden = false;
      $('admin-message').textContent = 'Impossibile aprire il pannello organizzatore. Ricarica la pagina per riprovare.';
    });
} else {
  openSlot();
  window.addEventListener('resize', fitBaseCabinet);
  if (typeof ResizeObserver === 'function') {
    const fitObserver = new ResizeObserver(() => requestAnimationFrame(fitBaseCabinet));
    fitObserver.observe(gameHeader);
    fitObserver.observe(gameLayout);
  }
}

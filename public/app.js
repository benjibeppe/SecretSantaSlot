import { $, compareNames, element, routePath, showFieldError, sitePath } from './dom.js?v=percorso-sito';
import { loadSlotArtwork, paintSymbol, symbolCatalog } from './symbol-catalog.js?v=fate';
import { mountStartupReels, animateStartup } from './startup.js';
import { rollReel } from './reels.js';
import {
  CREDITS, creditBalance, BONUS_FILLER, BONUS_SYMBOL, REELS, PAYOUT_LINES, bonusPool, classicSymbolIds, randomInt, randomPlan, replaySpin, resultFor, reelGrid,
} from './game.js?v=catalogo-mobile';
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
async function api(path, { data, post = Boolean(data), player = true, signal, key, group = groupCode } = {}) {
  const headers = player ? playerHeaders() : {};
  if (key) headers['idempotency-key'] = key;
  const isForm = data instanceof FormData;
  if (data && !isForm) headers['Content-Type'] = 'application/json';
  const params = new URLSearchParams();
  if (group && (path === 'game' || path.startsWith('game/') || path.startsWith('group-access/'))) params.set('gruppo', group);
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
    if (state.phase === 'bonus') void preparePhotos(state, next.result.cells);
    return preparedSpin;
  }
  const preparation = { state };
  preparedSpin = preparation;
  preparation.ready = api('game/prepare', {
    data: { phase: state.phase, number: spinNumber(state) }, signal: AbortSignal.timeout?.(8000),
  }).then(({ result }) => {
    preparation.result = result;
    if (preparedSpin === preparation && state.phase === 'bonus') void preparePhotos(state, result.cells);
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

function loadPhoto(face, priority) {
  const { photo } = face;
  if (!photoLoads.has(photo)) {
    const controller = new AbortController();
    const entry = { controller };
    const timer = setTimeout(() => controller.abort(), 6500);
    const pending = fetch(sitePath(photo), {
      headers: playerHeaders(),
      cache: 'no-store',
      priority,
      signal: controller.signal,
    }).then(response => {
      if (!response.ok) throw new Error('Foto non disponibile');
      return response.blob();
    }).then(async blob => {
      controller.signal.throwIfAborted();
      entry.url = URL.createObjectURL(blob);
      const preview = new Image();
      preview.src = entry.url;
      await preview.decode();
      controller.signal.throwIfAborted();
      entry.source = entry.url;
      return entry.source;
    }).catch(() => {
      if (entry.url) URL.revokeObjectURL(entry.url);
      if (photoLoads.get(photo) === entry) photoLoads.delete(photo);
      return null;
    }).finally(() => clearTimeout(timer));
    entry.pending = pending;
    photoLoads.set(photo, entry);
  }
  return photoLoads.get(photo).pending;
}

function retainPhotos(faces) {
  if (!photoLoads.size) return;
  const allowed = new Set(faces.map(face => face.photo));
  for (const [url, entry] of photoLoads) {
    if (allowed.has(url)) continue;
    entry.controller.abort();
    if (entry.url) URL.revokeObjectURL(entry.url);
    photoLoads.delete(url);
  }
}

function visiblePhotoIds(state) {
  if (state.receipt) return [...(state.last?.cells || []), state.receipt.id];
  return state.last?.phase === 'bonus' ? state.last.cells : initialBonusCells(state.faces || []);
}

function initialBonusCells(faces) {
  const pool = bonusPool(faces);
  return [0, 1, 2].map(index => pool[index % pool.length]);
}

function preparePhotos(state, ids = visiblePhotoIds(state), priority = 'high') {
  if (!state.faces?.length) return Promise.resolve([]);
  const index = faceIndex(state.faces);
  return Promise.all([...new Set(ids)].map(id => index.get(id))
    .filter(face => face?.photo).map(face => loadPhoto(face, priority)));
}

async function loadPlayerPhotos(state, navigation) {
  const priority = new Set(visiblePhotoIds(state));
  const portraits = (state.faces || []).filter(face => face.photo);
  const queue = [...portraits.filter(face => priority.has(face.id)), ...portraits.filter(face => !priority.has(face.id))];
  const signal = timedSignal(18000, navigation);
  for (let offset = 0; offset < queue.length && !signal?.aborted; offset += 8) {
    await Promise.all(queue.slice(offset, offset + 8).map(face => loadPhoto(face, 'high')));
  }
}

function prefetchBonus(state) {
  const faces = state.faces || [];
  if (!faces.length) return;
  const first = (state.bonusCount * 3) % faces.length;
  const extras = [...faces.slice(first), ...faces.slice(0, first)].slice(0, 3).map(face => face.id);
  void preparePhotos(state, [...visiblePhotoIds(state), ...(state.nextSpin?.result.cells || [])]);
  void preparePhotos(state, extras, 'low');
}

const legacySymbols = { albero: 'canna', regalo: 'cola', festa: 'cola' };

function faceIndex(faces) {
  let index = faceIndexes.get(faces);
  if (!index) {
    index = new Map(faces.map(face => [face.id, face]));
    faceIndexes.set(faces, index);
  }
  return index;
}

function findFace(id) {
  return game.faces && faceIndex(game.faces).get(id);
}

function photoSource(face) {
  return photoLoads.get(face?.photo)?.source || '';
}

function symbol(cell, phase, extra = '') {
  if (phase === 'base' && Object.hasOwn(legacySymbols, cell)) cell = legacySymbols[cell];
  const face = phase === 'bonus' ? findFace(cell) : symbolCatalog.get(cell);
  const node = element('div', ['symbol', cell === BONUS_SYMBOL ? 'bonus-symbol' : '', extra].filter(Boolean).join(' '));
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', face?.name || (cell === BONUS_SYMBOL ? 'Babbo Natale Bonus' : cell === 'pillola' ? 'Pillola' : 'Fiocco di neve'));
  if (face?.initials || face?.photo) {
    const avatar = element('span', 'trial-avatar', face.initials || Array.from(face.name)[0]);
    avatar.style.setProperty('--avatar-hue', String(face.hue ?? 340));
    const source = photoSource(face);
    if (source) {
      const image = element('img');
      image.alt = '';
      image.src = source;
      node.append(image);
    } else node.append(avatar);
  } else if (cell === BONUS_SYMBOL) {
    const badge = element('span', 'bonus-badge', 'BONUS');
    badge.setAttribute('aria-hidden', 'true');
    node.append(element('span', 'illustration santa'), badge);
  } else {
    const illustration = phase === 'base' && paintSymbol(cell);
    if (illustration) {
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
  node.dataset.photo = phase === 'bonus' ? photoSource(findFace(cell)) : '';
  node.append(symbol(cell, phase));
  return node;
}

function setReel({ track }, cells, phase, celebrate = false) {
  cells.forEach((cell, index) => {
    let node = track.children[index];
    // Keep settled symbols mounted as the reels stop and the win is revealed.
    const photo = phase === 'bonus' ? photoSource(findFace(cell)) : '';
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
  waiting: ['L’estrazione non è ancora aperta.', 'Aggiorna'],
  base: [bonusInstruction, 'SPIN'],
  trigger: ['Tre Babbi Natale! Hai sbloccato il Bonus.', 'Entra nel Bonus'],
  bonus: ['Trova tre facce uguali per scoprire il tuo Secret Santa.', 'SPIN'],
  done: ['Tieni il nome per te.', ''],
  failed: ['La slot non è disponibile.', 'Riprova'],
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
    const details = element('dl', 'gift-details');
    for (const [label, value] of [['Budget', game.receipt.budget], ['Scambio', date]]) {
      if (!value) continue;
      const row = element('div', 'gift-detail');
      row.append(element('dt', '', label), element('dd', '', value));
      details.append(row);
    }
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
  const ids = game.symbolIds || classicSymbolIds;
  const pool = bonus ? bonusPool(faces) : [...ids, BONUS_SYMBOL];
  const display = last?.phase === reelPhase ? last : {
    phase: reelPhase,
    cells: bonus ? initialBonusCells(faces) : ids.every((id, index) => id === classicSymbolIds[index])
      ? initial : [...ids.slice(0, 2), BONUS_SYMBOL],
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

async function spin() {
  const { phase } = game;
  const number = spinNumber(game);
  const isBonus = phase === 'bonus';
  const pool = isBonus ? bonusPool(game.faces) : [...(game.symbolIds || classicSymbolIds), BONUS_SYMBOL];
  playSpinSound(interruptEffects);
  clearShotAward();
  moveSnowman();
  $('reels').setAttribute('aria-busy', 'true');
  let rollers = [];
  let quick = false;
  let boardReady = false;
  let awarded = false;
  let photoFeedback;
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
    let startedAt;
    function startReels(rollingPool) {
      startedAt = performance.now();
      cabinet.classList.add('running');
      $('status').textContent = 'I rulli stanno girando…';
      if (!motion.matches) {
        rollers = reels.map((column, index) => rollReel(column, rollingPool, phase, index, tile, () => playSpinSound(tickSound)));
        if (!quick) arrowRotation?.updatePlaybackRate(idleArrowPeriod / 850);
      }
      if (!quick) playSpinSound(startSound);
    }

    showPayout([]);
    if (isBonus) {
      $('status').textContent = 'Caricamento delle foto…';
      photoFeedback = setTimeout(() => cabinet.classList.add('loading-portraits'), 180);
    } else startReels(pool);

    const recorded = replay ? replaySpin(game, replay) : trial ? trialSpin(phase, number) : null;
    const preparation = recorded ? undefined : warmSpin(game);
    const confirmation = recorded ? Promise.resolve(recorded) : api('game/spin', {
      data: { phase, number }, signal: AbortSignal.timeout?.(8000),
    }).then(response => {
      warmSpin(response.state);
      if (response.state.phase === 'trigger') prefetchBonus(response.state);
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

    if (isBonus) {
      await preparePhotos(game, result.cells);
      clearTimeout(photoFeedback);
      cabinet.classList.remove('loading-portraits');
      const ready = pool.filter(id => {
        const face = findFace(id);
        return !face?.photo || photoSource(face);
      });
      startReels(ready.length ? ready : [BONUS_FILLER]);
    }
    const board = displayBoard(result, pool, number);
    boardReady = true;
    const twoSantas = phase === 'base' && board.slice(0, 2).every(column => column.includes(BONUS_SYMBOL));
    const payouts = result.payouts || [];
    const trigger = phase === 'base' && board.every(column => column.includes(BONUS_SYMBOL));
    const won = phase === 'bonus' && result.cells[0] !== BONUS_FILLER && result.cells.every(cell => cell === result.cells[0]);
    if (startedAt !== undefined) await waitForReel(Math.max(0, 420 - (performance.now() - startedAt)));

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
    } else if (!trigger && !won) {
      $('status').textContent = 'Giro a vuoto!';
      if (!quick) playSpinSound(missSound);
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
    }
    game = response.state;
    if (game.phase === 'trigger' || game.phase === 'bonus') prefetchBonus(game);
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
    clearTimeout(photoFeedback);
    lockSpinButton();
    rollers.forEach(roller => roller.stop());
    cabinet.classList.remove('running', 'bonus-celebrating', 'bonus-suspense', 'gift-locking', 'loading-portraits');
    $('bonus-burst').hidden = true;
    $('burst-sparks').replaceChildren();
    $('reels').removeAttribute('aria-busy');
  }
}

async function enter() {
  clearShotAward();
  const next = trial || replay ? { ...game, phase: 'bonus' } : await api('game/enter', { post: true });
  const portraitsReady = preparePhotos(next);
  prefetchBonus(next);
  const winners = reels.map(({ track }) => track.querySelector('.bonus-symbol'));
  if (motion.matches || !cabinet.animate || winners.some(winner => !winner)) {
    await portraitsReady;
    game = next;
    render();
    void playSantaLaugh().catch(() => {});
    return;
  }

  const frame = $('reel-frame');
  const curtain = $('bonus-transition');
  const bounds = frame.getBoundingClientRect();
  const centerY = bounds.top + bounds.height / 2;
  const beats = [520, 670, 820];
  const grow = 840;
  const dissolve = { delay: grow * .63, duration: 490, easing: 'ease-in-out' };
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
  cabinet.classList.add('bonus-arrival');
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
    await Promise.all([delay(beats.at(-1)), portraitsReady]);
    const oldWidth = gameLayout.getBoundingClientRect().width;
    game = next;
    render();
    frame.classList.add('unveiling-faces');
    void playSantaLaugh().catch(() => {});
    const bonusBounds = frame.getBoundingClientRect();
    const portraits = reels.map(({ track }) => {
      const tile = track.firstElementChild;
      return { rect: tile.getBoundingClientRect(), symbol: tile.firstElementChild };
    });
    const newWidth = gameLayout.getBoundingClientRect().width;
    const morph = { duration: dissolve.delay + dissolve.duration, easing: 'cubic-bezier(.35,0,.2,1)' };
    if (Math.abs(oldWidth - newWidth) > 1) {
      gameLayout.animate([{ width: oldWidth + 'px' }, { width: newWidth + 'px' }], morph);
    }
    const change = frame.animate([
      { height: bounds.height + 'px' },
      { height: bonusBounds.height + 'px' },
    ], morph);
    santas.forEach(({ santa, rect }, column) => {
      const target = portraits[column];
      const targetCenter = target.rect.left + target.rect.width / 2 - bonusBounds.left - frame.clientLeft;
      santa.animate([
        { left: santa.style.left, width: rect.width + 'px', height: rect.height + 'px', transform: 'translate(-50%, -50%) scale(1.06)' },
        { left: targetCenter + 'px', width: target.rect.width + 'px', height: target.rect.height + 'px', transform: 'translate(-50%, -50%)' },
      ], { duration: grow, easing: 'cubic-bezier(.22,.74,.28,1)', fill: 'forwards' });
      for (let ray = 0; ray < 6; ray++) {
        const star = element('i', 'arrival-star');
        star.style.setProperty('--angle', (ray * 60 + column * 13) + 'deg');
        star.style.animationDelay = (dissolve.delay - 160 + column * 35) + 'ms';
        santa.append(star);
      }
      santa.animate([{ opacity: 1 }, { opacity: 0 }], { ...dissolve, fill: 'both' });
      target.symbol.animate([{ opacity: 0 }, { opacity: 1 }], { ...dissolve, fill: 'backwards' });
    });
    await change.finished;
  } finally {
    cabinet.classList.remove('bonus-arrival');
    frame.classList.remove('folding-rows', 'unveiling-faces');
    curtain.hidden = true;
    curtain.replaceChildren();
  }
}

async function loadGame(signal) {
  game = await api('game', { signal });
  await prepareGamePortraits();
}

async function prepareGamePortraits() {
  if (game.phase === 'trigger' || game.phase === 'bonus') prefetchBonus(game);
  if (game.phase === 'bonus' || game.phase === 'done') await preparePhotos(game);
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
    const submit = $('identify-submit');
    submit.textContent = 'Caricamento della slot…';
    try {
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
      await Promise.all([loadSlotArtwork(game.symbolIds), loadPlayerPhotos(game)]).catch(error => {
        game = { phase: 'failed', faces: [] };
        throw error;
      });
      $('player-name-error').hidden = true;
      submit.textContent = 'Inizia a giocare';
      await revealSlotAfterIdentify();
      field.value = '';
      syncPlayerChoice();
    } finally {
      submit.textContent = 'Inizia a giocare';
    }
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

let validatedOptions;
async function prepareSlot(navigation, report = () => {}) {
  const signal = timedSignal(12000, navigation);
  const cached = validatedOptions?.code === groupCode ? validatedOptions.options : null;
  validatedOptions = null;
  let artwork;
  const options = Promise.resolve(cached || api('game/options', { player: false, signal })).then(value => {
    if (!signal?.aborted && value.symbolIds) artwork = loadSlotArtwork(value.symbolIds).catch(error => error);
    return value;
  });
  const [choices, current] = await Promise.allSettled([options, api('game', { signal })]);
  navigation?.throwIfAborted();
  if (choices.status === 'rejected') throw choices.reason;
  report(25);
  updatePlayerOptions(choices.value);
  let next;
  if (current.status === 'fulfilled') {
    next = current.value;
  } else if (choices.value.testing || (groupCode && current.reason.status === 401)) {
    next = { phase: 'identify', faces: [] };
  } else if (!groupCode && current.reason.status === 401) {
    throw new Error('Apri il link personale ricevuto dall’organizzatore.');
  } else {
    throw current.reason;
  }
  let completed = 25;
  function advance(amount) { report(completed += amount); }
  await Promise.all([
    (artwork || loadSlotArtwork(next.symbolIds)).then(error => {
      if (error) throw error;
      advance(30);
    }),
    loadPlayerPhotos(next, navigation).then(() => advance(35)),
  ]);
  navigation?.throwIfAborted();
  game = next;
}

async function startGame(navigation, report) {
  render();
  try {
    await prepareSlot(navigation, report);
    render();
    return true;
  } catch (error) {
    if (navigation.aborted) return;
    game = { phase: 'failed', faces: [] };
    render();
    $('status').textContent = error.message;
    return false;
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

async function finishStartup(loader, signal) {
  await animateStartup(loader, signal, async report => {
    await actionDone;
    if (signal.aborted) return;
    trial = null;
    replay = null;
    preparedSpin = null;
    game = { phase: 'loading', faces: [] };
    return startGame(signal, report);
  }, motion);
  if (signal.aborted) return;
  const header = document.querySelector('.top');
  header.inert = false;
  $('main').inert = false;
  if (game.phase === 'identify' && !playerPicker.disabled) playerPicker.focus({ preventScroll: true });
}

const inviteRetryKeys = new Map();
function inviteRetryKey(code) {
  const storageKey = 'invite-retry-' + code;
  let key = inviteRetryKeys.get(code);
  try { key ||= sessionStorage.getItem(storageKey); } catch { /* Storage is optional. */ }
  if (!key || !/^[a-f0-9]{64}$/.test(key)) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  inviteRetryKeys.set(code, key);
  try { sessionStorage.setItem(storageKey, key); } catch { /* In-memory retries still work. */ }
  return key;
}

function openSlot() {
  const loader = $('startup');
  const header = document.querySelector('.top');
  const field = $('group-join-code');
  const joinSubmit = $('group-join-submit');
  let creation;
  let creationLoad;
  function loadCreation() {
    creationLoad ??= import('./group-creation.js?v=fate').then(({ setupGroupCreation }) => {
      creation = setupGroupCreation({ api, inviteUrl: (code, preview) => startupUrl('/partecipa', code, preview) });
      return creation;
    }).catch(error => { creationLoad = null; throw error; });
    return creationLoad;
  }
  let navigation;
  let validating;
  mountStartupReels(symbol);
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
    const managing = route === '/gestisci';
    const create = route === '/crea' || managing;
    if (create) {
      const currentNavigation = navigation;
      const panel = $('startup-create');
      panel.inert = true;
      $('create-title').textContent = managing ? 'Gestisci gli accessi' : 'Crea un Secret Santa';
      loadCreation().then(form => {
        if (currentNavigation.signal.aborted) return;
        if (managing) form.manage(current.searchParams.get('codice'), current.hash.slice(1));
      }).catch(() => {
        if (!currentNavigation.signal.aborted) showFieldError('group-create-error', 'Caricamento non riuscito. Ricarica la pagina.');
      }).finally(() => { if (!currentNavigation.signal.aborted) panel.inert = false; });
    }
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
    if (!link || (link.target && link.target !== '_self') || event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (!mutedPreview) void playMusic();
    if (link.id === 'open-create' && !$('group-created').hidden) creation?.reset();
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
      const ticket = new URLSearchParams(location.hash.slice(1)).get('invito');
      if (ticket && new URL(location.href).searchParams.get('codice') !== code) {
        throw new Error('Il codice deve corrispondere al tuo invito personale.');
      }
      if (ticket) {
        await api('group-access/redeem', { data: { ticket, retryKey: inviteRetryKey(code) }, group: code, signal: timedSignal(12000, signal) });
        if (signal.aborted) return;
      }
      if (ticket) history.replaceState(null, '', startupUrl('/partecipa', code));
      const options = await api('game/options', { player: false, group: code, signal: timedSignal(12000, signal) });
      if (signal.aborted) return;
      validatedOptions = { code, options };
      history.replaceState(null, '', startupUrl('/partecipa', code));
      history.pushState({ slotStarted: true }, '', location.href);
      showRoute();
    } catch (error) {
      if (signal.aborted) return;
      field.readOnly = false;
      joinSubmit.disabled = false;
      codeError(error.name === 'TimeoutError' || error instanceof TypeError
        ? 'La connessione è lenta o assente. Controllala e riprova.' : error.message);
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

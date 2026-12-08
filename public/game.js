export const LIMIT = { base: 20, bonus: 10 };
export const MIN_GROUP_SIZE = 3;
export const MAX_GROUP_SIZE = 200;
export const MAX_EXCLUSIONS = 1000;
export const CREDITS = { opening: 200, bet: 5 };
export function creditBalance(baseCount = 0, bonusCount = 0) {
  return CREDITS.opening - CREDITS.bet * (baseCount + bonusCount);
}
export const normalizeName = name => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('it-IT');
// Keep the stored symbol id so existing spins retain their result.
export const BONUS_SYMBOL = 'campanello';
export const BONUS_FILLER = 'fiocco';
export const REELS = 3;
export const PAYOUT_LINES = [[0, 0, 0], [1, 1, 1], [2, 2, 2], [0, 1, 2], [2, 1, 0]];
export const symbols = [
  ['birra', 'Birra'], ['rum', 'Pirata del rum'], ['vino', 'Vino rosso'], ['tortellino', 'Tortellino'],
  ['foglia', 'Foglia di cannabis'], ['svapo', 'Svapo'], ['iqos', 'IQOS'], ['bologna', 'Stemma Bologna FC'],
  ['canna', 'Canna'], ['cola', 'Coca-Cola'], [BONUS_SYMBOL, 'Babbo Natale Bonus'],
];

export const classicSymbolIds = symbols.filter(([id]) => id !== BONUS_SYMBOL).map(([id]) => id);

export function bonusPool(faces) {
  const ids = faces.map(face => face.id);
  if (ids.length === 1) ids.push(BONUS_FILLER);
  return ids;
}

// Each stored base symbol belongs to one column. Its row is cosmetic and stable.
export function reelGrid({ phase, cells, board }, pool, spin = 0) {
  if (board) return board;
  const base = phase === 'base';
  const fillers = base ? pool.filter(cell => cell !== BONUS_SYMBOL) : pool;
  let seed = 2166136261;
  for (const character of [phase, spin, ...cells].join('|')) {
    seed = Math.imul(seed ^ character.charCodeAt(0), 16777619);
  }
  const index = length => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2 ** 32 * length);
  };
  const grid = cells.map(cell => {
    const column = [fillers[index(fillers.length)], cell, fillers[index(fillers.length)]];
    if (base && cell === BONUS_SYMBOL) {
      const row = index(column.length);
      [column[1], column[row]] = [column[row], column[1]];
    }
    return column;
  });
  if (!base) {
    for (const row of [0, 2]) {
      if (!grid.every(column => column[row] === grid[0][row])) continue;
      const different = pool.filter(cell => cell !== grid[0][row]);
      if (different.length) grid[REELS - 1][row] = different[index(different.length)];
    }
  }
  return grid;
}

export function paidLines(board) {
  return PAYOUT_LINES.flatMap((rows, line) => {
    const first = board[0][rows[0]];
    return first && first !== BONUS_SYMBOL && rows.every((row, column) => board[column][row] === first)
      ? [line] : [];
  });
}

export function randomInt(max) {
  if (!Number.isSafeInteger(max) || max < 1 || max > 2 ** 32) {
    throw new RangeError('Limite casuale non valido.');
  }
  const values = new Uint32Array(1);
  const ceiling = 2 ** 32 - (2 ** 32 % max);
  do crypto.getRandomValues(values); while (values[0] >= ceiling);
  return values[0] % max;
}

function shuffled(values) {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function assignment(ids, exclusions = []) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) return null;
  if (!exclusions.length) return randomDerangement(ids);

  const indexById = new Map(ids.map((id, index) => [id, index]));
  // Sparse rules often admit one of the first few draws. Dense rules use matching.
  for (let attempt = 0; attempt < 4; attempt++) {
    const recipients = randomDerangement(ids);
    if (exclusions.every(([giver, recipient]) => recipients[indexById.get(giver)] !== recipient)) {
      return recipients;
    }
  }
  return matchAssignment(ids, exclusions, shuffled).matches;
}

function randomDerangement(ids) {
  let recipients;
  do {
    recipients = shuffled(ids);
  } while (recipients.some((id, index) => id === ids[index]));
  return recipients;
}

export function exclusionConflict(ids, exclusions) {
  if (ids.length < 2 || !exclusions.length) return null;
  return matchAssignment(ids, exclusions, values => values).conflict;
}

function matchAssignment(ids, exclusions, order) {
  const forbidden = new Map(ids.map(id => [id, new Set([id])]));
  for (const [giver, recipient] of exclusions) forbidden.get(giver)?.add(recipient);
  const choices = new Map();
  for (const [giver, blocked] of forbidden) {
    choices.set(giver, order(ids.filter(recipient => !blocked.has(recipient))));
  }
  const owner = new Map();
  const recipientOf = new Map();
  for (const giver of order(ids)) {
    const queue = [giver];
    const previous = new Map();
    let available;
    // Search for a free recipient, following existing matches that can be reassigned.
    for (let i = 0; i < queue.length && available === undefined; i++) {
      for (const recipient of choices.get(queue[i])) {
        if (previous.has(recipient)) continue;
        previous.set(recipient, queue[i]);
        if (!owner.has(recipient)) {
          available = recipient;
          break;
        }
        queue.push(owner.get(recipient));
      }
    }
    if (available === undefined) {
      return { matches: null, conflict: { givers: queue, recipients: [...previous.keys()] } };
    }
    while (available !== undefined) {
      const current = previous.get(available);
      owner.set(available, current);
      const oldRecipient = recipientOf.get(current);
      recipientOf.set(current, available);
      available = oldRecipient;
    }
  }
  return { matches: ids.map(id => recipientOf.get(id)), conflict: null };
}

export const randomPlan = () => ({
  triggerAt: 1 + randomInt(LIMIT.base),
  winAt: 1 + randomInt(LIMIT.bonus),
});

export function replaySpin(game, replay) {
  const { phase } = game;
  const counter = phase === 'base' ? 'baseCount' : 'bonusCount';
  const number = game[counter] + 1;
  const results = replay[phase];
  const result = results[number - 1];
  if (!result) throw new Error('Non trovo questo giro nella partita registrata.');
  const last = number === results.length;
  return {
    result,
    state: last && phase === 'bonus' ? replay.final : {
      ...game,
      phase: last ? 'trigger' : phase,
      [counter]: number,
      shots: game.shots + (result.payouts?.length || 0),
      last: result,
    },
  };
}

export function resultFor(phase, number, plan, faces, recipientId, symbolIds = classicSymbolIds) {
  const base = phase === 'base';
  const trigger = base && number === plan.triggerAt;
  const won = !base && number === plan.winAt;
  const pool = base ? symbolIds : bonusPool(faces);
  const pick = () => base && randomInt(5) === 0 ? BONUS_SYMBOL : pool[randomInt(pool.length)];
  const cells = trigger || won ? Array(REELS).fill(trigger ? BONUS_SYMBOL : recipientId) : Array.from({ length: REELS }, pick);
  if (!base && !won && randomInt(4) === 0) cells[1] = cells[0];
  if (!trigger && !won && cells.every(cell => cell === cells[0]) && (!base || cells[0] === BONUS_SYMBOL)) {
    const different = pool.filter(cell => cell !== cells[0]);
    cells[2] = different[randomInt(different.length)];
  }
  const result = { phase, cells };
  const board = reelGrid(result, pool, number);
  if (!base) {
    const winRow = won ? randomInt(REELS) : -1;
    if (won && winRow !== 1) {
      for (const column of board) [column[1], column[winRow]] = [column[winRow], column[1]];
    }
    for (let row = 0; row < REELS; row++) {
      if (row === winRow || !board.every(column => column[row] === board[0][row])) continue;
      const different = pool.filter(cell => cell !== board[0][row]);
      board[REELS - 1][row] = different[randomInt(different.length)];
    }
    return { ...result, board, winRow };
  }

  const payouts = paidLines(board);
  if (!trigger && !payouts.length && randomInt(4) === 0) {
    const eligible = PAYOUT_LINES.filter(rows => rows.every((row, column) => board[column][row] !== BONUS_SYMBOL));
    const rows = eligible[randomInt(eligible.length)];
    const symbol = board[0][rows[0]];
    rows.forEach((row, column) => { board[column][row] = symbol; });
    return { ...result, board, payouts: paidLines(board) };
  }
  return { ...result, board, payouts };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { exclusionConflict, CREDITS, creditBalance, paidLines, replaySpin, resultFor, BONUS_FILLER, BONUS_SYMBOL, LIMIT, reelGrid, symbols, classicSymbolIds } from '../public/game.js';
import { symbolPacks, symbolCatalog } from '../public/symbol-catalog.js';
import { localEnvironment } from '../server/local-env.mjs';

const { default: worker } = await import('../server/worker.js');
test('il saldo scala a ogni giro e passa dalla slot normale al Bonus', () => {
  assert.equal(creditBalance(), CREDITS.opening);
  assert.equal(creditBalance(1), CREDITS.opening - CREDITS.bet);
  assert.equal(creditBalance(6, 3), creditBalance(6) - 3 * CREDITS.bet);
  assert(creditBalance(LIMIT.base, LIMIT.bonus) > 0);
});

test('le esclusioni segnalano chi si contende gli stessi destinatari', () => {
  const people = ['Benji', 'Franco', 'Pes'];
  const exclusions = [['Benji', 'Franco']];
  assert.equal(exclusionConflict(people, exclusions), null);
  const conflict = exclusionConflict(people, [...exclusions, ['Franco', 'Benji']]);
  assert.deepEqual(new Set(conflict.givers), new Set(['Benji', 'Franco']));
  assert.deepEqual(conflict.recipients, ['Pes']);
  assert.deepEqual(exclusionConflict(people, [['Benji', 'Franco'], ['Benji', 'Pes']]),
    { givers: ['Benji'], recipients: [] });
});

test('la slot mostra il tris Bonus e i simboli vincenti soltanto ai giri assegnati', () => {
  const plan = { triggerAt: LIMIT.base, winAt: LIMIT.bonus };
  const faces = [{ id: 'fra' }, { id: 'vale' }];
  const winner = faces[0].id;
  for (let spin = 1; spin <= LIMIT.base; spin++) {
    const { cells, board, payouts } = resultFor('base', spin, plan, faces, winner);
    assert.equal(cells.every(cell => cell === BONUS_SYMBOL), spin === LIMIT.base);
    assert.deepEqual(payouts, paidLines(board));
    assert(board.every(column => column.filter(cell => cell === BONUS_SYMBOL).length <= 1));
  }
  for (let spin = 1; spin <= LIMIT.bonus; spin++) {
    const { cells, board, winRow } = resultFor('bonus', spin, plan, faces, winner);
    assert.equal(cells.every(cell => cell === cells[0]), spin === LIMIT.bonus);
    const matching = [0, 1, 2].filter(row => board.every(column => column[row] === board[0][row]));
    if (spin === LIMIT.bonus) {
      assert.deepEqual(matching, [winRow]);
      assert.deepEqual(board.map(column => column[winRow]), [winner, winner, winner]);
    } else {
      assert.deepEqual(matching, []);
      assert.equal(winRow, -1);
    }
  }
});

test('nel Bonus a due partecipanti il fiocco riempie i rulli senza anticipare il tris', () => {
  const faces = [{ id: 'destinatario' }];
  const plan = { triggerAt: 1, winAt: LIMIT.bonus };
  for (let run = 0; run < 40; run++) {
    for (let number = 1; number <= LIMIT.bonus; number++) {
      const { cells, board } = resultFor('bonus', number, plan, faces, 'destinatario');
      assert(cells.every(cell => cell === 'destinatario' || cell === BONUS_FILLER));
      assert(board.flat().every(cell => cell === 'destinatario' || cell === BONUS_FILLER));
      assert.equal(cells.every(cell => cell === 'destinatario'), number === LIMIT.bonus);
      if (number < LIMIT.bonus) assert(cells.includes(BONUS_FILLER));
    }
  }
});

test('ogni tris orizzontale o diagonale paga uno shottino e Babbo Natale sblocca solo il Bonus', () => {
  const all = Array.from({ length: 3 }, () => Array(3).fill('birra'));
  assert.deepEqual(paidLines(all), [0, 1, 2, 3, 4]);
  assert.deepEqual(paidLines([
    [BONUS_SYMBOL, 'rum', 'tortellino'],
    ['vino', BONUS_SYMBOL, 'cola'],
    ['birra', 'foglia', BONUS_SYMBOL],
  ]), []);
  assert.deepEqual(paidLines([
    ['birra', 'rum', 'cola'], ['rum', 'birra', 'vino'], ['cola', 'vino', 'birra'],
  ]), [3]);
});

test('il tris Bonus esce in qualunque riga, con al massimo un Babbo Natale per colonna', () => {
  const pool = symbols.map(([id]) => id);
  const trigger = { phase: 'base', cells: [BONUS_SYMBOL, BONUS_SYMBOL, BONUS_SYMBOL] };
  const variations = new Set();
  for (let spin = 1; spin <= LIMIT.base; spin++) {
    const grid = reelGrid(trigger, pool, spin);
    assert.equal(grid.length, 3);
    assert(grid.every(column => column.length === 3));
    assert(grid.every(column => column.filter(cell => cell === BONUS_SYMBOL).length === 1));
    variations.add(grid.map(column => column.indexOf(BONUS_SYMBOL)).join(','));
    assert.deepEqual(reelGrid(trigger, pool, spin), grid);
    const partial = reelGrid({ phase: 'base', cells: ['birra', BONUS_SYMBOL, 'canna'] }, pool, spin);
    assert.deepEqual(partial.map(column => column.filter(cell => cell === BONUS_SYMBOL).length), [0, 1, 0]);
  }
  assert([...variations].some(rows => new Set(rows.split(',')).size > 1));

  const saved = { phase: 'bonus', cells: ['a', 'a', 'a'] };
  const restored = reelGrid(saved, ['a', 'b'], 10);
  assert.deepEqual(restored.map(column => column[1]), ['a', 'a', 'a']);
});

test('inviti personali, permessi, sorteggio, doppio spin, riapertura e risultati', async () => {
  const { database, env } = localEnvironment();
  const origin = 'https://local.test';
  const admin = {
    'oai-authenticated-user-id': 'local-organizer',
    'oai-authenticated-user-email': env.ORGANIZER_EMAIL,
  };
  const call = (path, { headers, key, data, post = Boolean(data), allowedOrigin = origin } = {}) => {
    const outgoing = new Headers(headers);
    if (key) outgoing.set('Authorization', 'Bearer ' + key);
    if (post) outgoing.set('Origin', allowedOrigin);
    if (data && !(data instanceof FormData)) outgoing.set('Content-Type', 'application/json');
    const body = data instanceof FormData ? data : data ? JSON.stringify(data) : undefined;
    return worker.fetch(new Request(origin + '/api/' + path, { method: post ? 'POST' : 'GET', headers: outgoing, body }), env);
  };
  const photo = new File([new Uint8Array([0x52, 0x49, 0x46, 0x46])], 'test.webp', { type: 'image/webp' });
  const form = (name, image) => {
    const data = new FormData();
    data.set('name', name);
    if (image) data.set('photo', image);
    return data;
  };

  assert.equal((await call('organizer')).status, 401);
  const testOptions = await (await call('game/options')).json();
  assert.equal(testOptions.testing, true);
  assert.equal(new Set(testOptions.names).size, 5);
  assert.equal((await call('organizer', { headers: { ...admin, 'oai-authenticated-user-email': 'friend@local.test' } })).status, 403);
  assert.equal((await call('organizer/open', { headers: admin, post: true })).status, 400);
  assert.equal((await call('organizer/participant', { headers: admin, data: form('Fra', photo) })).status, 200);
  assert.equal((await call('organizer/participant', { headers: admin, data: form(' fRa ', photo) })).status, 409);
  assert.equal((await call('organizer/participant', { headers: admin, data: form('Vale') })).status, 200);
  const { participants: [fra, vale] } = await (await call('organizer', { headers: admin })).json();
  assert.equal((await call('organizer/open', { headers: admin, post: true })).status, 400);
  assert.equal((await call('organizer/participant/' + vale.id, { headers: admin, data: form('Vale', photo) })).status, 200);
  assert.equal((await call('organizer/settings', { headers: admin, data: { budget: '20 €', date: '2026-12-24' } })).status, 200);
  assert.equal((await call('game')).status, 401);
  assert.equal((await call('game/identify', { data: { name: 'Fra' } })).status, 409);
  assert.equal((await call('game', { key: 'a'.repeat(64) })).status, 401);
  assert.deepEqual(await (await call('game', { key: fra.key })).json(), { name: 'Fra', phase: 'waiting' });
  assert.equal((await call('photos/' + fra.id)).status, 401);
  assert.equal((await call('photos/' + fra.id, { key: vale.key })).status, 404);
  assert.equal((await call('game/enter', { key: fra.key, post: true })).status, 409);

  const opened = await Promise.all([0, 1].map(() => call('organizer/open', { headers: admin, post: true })));
  assert(opened.every(response => response.status === 200));
  assert.deepEqual(await (await call('game/options')).json(), { testing: false, names: [] });
  assert.equal((await call('game/identify', { data: { name: 'Fra' } })).status, 401);
  assert.equal((await call('game/identify', { key: fra.key, data: { name: 'Vale' } })).status, 403);
  const login = await call('game/identify', { key: fra.key, data: { name: '  fRa  ' } });
  assert.equal(login.status, 200);
  const session = login.headers.get('set-cookie');
  assert.match(session, /HttpOnly; SameSite=Lax; Secure/);
  const playerHeaders = { Cookie: session.split(';')[0] };
  const namedPlayer = await login.json();
  assert.equal(namedPlayer.name, 'Fra');
  assert(!JSON.stringify(namedPlayer).includes(fra.key));
  assert.equal((await (await call('game', { headers: playerHeaders })).json()).name, 'Fra');
  assert.equal((await call('photos/' + fra.id, { headers: playerHeaders })).status, 200);
  assert.match((await call('game/leave', { post: true, headers: playerHeaders })).headers.get('set-cookie'), /Max-Age=0/);
  assert.equal((await call('organizer/remove/' + vale.id, { headers: admin, post: true })).status, 409);
  assert.equal((await call('photos/' + fra.id, { key: vale.key })).headers.get('content-type'), 'image/webp');
  database.exec('UPDATE participants SET trigger_at=20, win_at=10');
  const play = (phase, number) => call('game/spin', { headers: playerHeaders, data: { phase, number } });
  assert.equal((await call('game/enter', { key: fra.key, post: true })).status, 409);
  assert.equal((await call('game/spin', { key: fra.key, data: { phase: 'base', number: 1 }, allowedOrigin: 'https://other.test' })).status, 403);
  assert.equal((await play('base', 3)).status, 409);
  const duplicate = await Promise.all([play('base', 1), play('base', 1)]);
  const duplicateBodies = await Promise.all(duplicate.map(response => response.json()));
  assert.deepEqual(duplicateBodies[0], duplicateBodies[1]);
  assert.equal(duplicateBodies[0].state.baseCount, 1);
  let shots = duplicateBodies[0].result.payouts.length;
  assert.equal(duplicateBodies[0].state.shots, shots);

  for (let spin = 2; spin <= 20; spin++) {
    const response = await (await play('base', spin)).json();
    assert.equal(response.result.cells.every(cell => cell === BONUS_SYMBOL), spin === 20);
    shots += response.result.payouts.length;
    assert.equal(response.state.shots, shots);
  }
  assert.equal((await (await call('game', { key: fra.key })).json()).phase, 'trigger');
  assert.equal((await play('bonus', 1)).status, 409);
  assert.equal((await (await call('game/enter', { key: fra.key, post: true })).json()).phase, 'bonus');
  for (let spin = 1; spin <= 10; spin++) {
    const response = await (await play('bonus', spin)).json();
    assert.equal(response.result.cells.every(cell => cell === vale.id), spin === 10);
    if (spin < 10) assert.equal(response.state.receipt, null);
  }
  const final = await (await call('game', { key: fra.key })).json();
  assert.deepEqual(final.receipt, { id: vale.id, budget: '20 €', date: '2026-12-24' });
  assert.equal(final.shots, shots);
  const resumed = await (await call('game/identify', { headers: playerHeaders, data: { name: 'Fra' } })).json();
  assert.deepEqual(resumed, final);
  assert.equal((await (await call('game', { key: vale.key })).json()).receipt, null);
  const retry = await (await play('base', 1)).json();
  assert.equal(retry.state.phase, 'done');
  assert.equal(retry.state.shots, shots);
  const report = await (await call('organizer', { headers: admin })).json();
  assert.deepEqual(report.participants.map(player => player.completed), [true, false]);
  assert(report.participants.every(player => !('receipt' in player) && !('recipientId' in player)));
  database.close();
});

test('su pesji.com la slot risponde solo sotto /secretsantaslot', async () => {
  for (const host of ['pesji.com', 'www.pesji.com']) {
    const origin = 'https://' + host;
    for (const path of ['/', '/crea', '/secretsantaslot-altro']) {
      const response = await worker.fetch(new Request(origin + path), {});
      assert.equal(response.status, 404);
    }
    const response = await worker.fetch(new Request(origin + '/secretsantaslot/demo'), {});
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/secretsantaslot');
  }
});

test('i vecchi URL della demo rimandano al link comune', async () => {
  const response = await worker.fetch(new Request('https://local.test/demo'), {});
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/');
});

test('gruppi con codice, nickname unici e prenotazione esclusiva tra browser', async t => {
  const { database, env } = localEnvironment();
  t.after(() => database.close());
  const origin = 'https://local.test';
  const call = (path, { code, cookie, data, preview = false } = {}) => {
    const url = new URL('/api/' + path, origin);
    if (code) url.searchParams.set('gruppo', code);
    if (preview) url.searchParams.set('anticipa', '1');
    const headers = new Headers();
    if (cookie) headers.set('Cookie', cookie);
    if (data) {
      headers.set('Origin', origin);
      headers.set('Content-Type', 'application/json');
    }
    return worker.fetch(new Request(url, {
      method: data ? 'POST' : 'GET',
      headers,
      body: data && JSON.stringify(data),
    }), env);
  };
  const create = names => call('groups', { data: { names } });
  const names = ['Giulia', 'Luca', 'Marta'];
  assert.equal((await create(['Giulia'])).status, 400);
  const pair = await create(['Giulia', 'Luca']);
  assert.equal(pair.status, 400);
  assert.match((await pair.json()).error, /almeno tre/);
  assert.equal((await create(['Giulia', '  ＧＩＵＬＩＡ  ', 'Marta'])).status, 409);
  const createWithDetails = details => call('groups', { data: { names, ...details } });
  assert.equal((await createWithDetails({ date: '2026-02-29' })).status, 400);
  assert.equal((await createWithDetails({ budget: 'x'.repeat(41) })).status, 400);
  const sports = symbolPacks.find(pack => pack.id === 'calcio').ids;
  for (const invalid of [sports.slice(1), [...sports, 'birra'], Array(10).fill(sports[0]),
    [...sports.slice(1), BONUS_SYMBOL], [...sports.slice(1), 'sconosciuto'], null]) {
    assert.equal((await createWithDetails({ symbolIds: invalid })).status, 400);
  }

  const createWithExclusions = (names, exclusions) => call('groups', { data: { names, exclusions } });
  assert.equal((await createWithExclusions(names, null)).status, 400);
  assert.equal((await createWithExclusions(names, [['Giulia', 'Sconosciuto']])).status, 400);
  assert.equal((await createWithExclusions(names, [['Giulia', ' GIULIA ']])).status, 400);
  const impossible = await createWithExclusions(names, [['Giulia', 'Luca'], ['Giulia', 'Marta']]);
  assert.equal(impossible.status, 409);
  assert.match((await impossible.json()).error, /sorteggio non è possibile/);
  assert.equal(database.prepare('SELECT count(*) AS total FROM secret_santa_groups').get().total, 0);

  const constrained = await createWithExclusions(['Giulia', 'Luca', 'Marta'], [[' giulia ', ' LUCA ']]);
  assert.equal(constrained.status, 201);
  const constrainedGroup = await constrained.json();
  const matches = database.prepare(`
    SELECT giver.name AS giver, recipient.name AS recipient
    FROM participants AS giver JOIN participants AS recipient ON recipient.id = giver.recipient_id
    WHERE giver.group_code = ? ORDER BY giver.name
  `).all(constrainedGroup.code).map(row => [row.giver, row.recipient]);
  assert.deepEqual(matches, [['Giulia', 'Marta'], ['Luca', 'Giulia'], ['Marta', 'Luca']]);

  const created = await createWithDetails({ budget: ' 20 € ', date: '2026-12-24' });
  assert.equal(created.status, 201);
  const { code } = await created.json();
  assert.match(code, /^[A-HJ-NP-Z2-9]{10}$/);
  const otherNames = ['Giulia', 'Marta', 'Nadia'];
  const other = await (await create(otherNames)).json();
  assert.notEqual(other.code, code);
  assert.deepEqual({ ...database.prepare('SELECT budget, exchange_date FROM secret_santa_groups WHERE code=?').get(other.code) },
    { budget: '', exchange_date: '' });
  // A row that predates the catalog carries no saved selection.
  database.prepare('UPDATE secret_santa_groups SET slot_symbols=NULL WHERE code=?').run(other.code);
  assert.deepEqual((await (await call('game/options', { code: other.code })).json()).names, otherNames);
  assert.equal((await call('game/options', { code: 'AAAAAAAAAA' })).status, 404);
  assert.equal((await call('game/options', { code: 'errore' })).status, 400);

  const browser = async () => {
    const options = await call('game/options', { code });
    assert.deepEqual((await options.json()).names, names);
    const cookie = options.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly; SameSite=Lax; Secure; Max-Age=/);
    return cookie.split(';')[0];
  };
  const browsers = await Promise.all([browser(), browser()]);
  assert.notEqual(...browsers);
  const claim = (cookie, name) => call('game/identify', { code, cookie, data: { name } });
  const attempts = await Promise.all(browsers.map(cookie => claim(cookie, 'Giulia')));
  assert.deepEqual(attempts.map(response => response.status).sort(), [200, 409]);
  const winningBrowser = attempts.findIndex(response => response.ok);
  const winner = browsers[winningBrowser];
  const otherBrowser = browsers[1 - winningBrowser];
  const state = await attempts[winningBrowser].json();
  assert.deepEqual(state.faces.map(face => face.name), ['Luca', 'Marta']);
  assert.equal(state.receipt, null);
  assert.equal((await call('game/replay', { code, cookie: winner })).status, 409);
  assert.deepEqual((await (await call('game/options', { code, cookie: otherBrowser })).json()).names, ['Luca', 'Marta']);
  assert.deepEqual(await (await claim(winner, ' giulia ')).json(), state);
  assert.equal((await claim(winner, 'Luca')).status, 409);
  assert.equal((await call('game', { code: other.code, cookie: winner })).status, 401);
  assert.equal((await claim(otherBrowser, 'Luca')).status, 200);
  const third = (await call('game/options', { code })).headers.get('set-cookie').split(';')[0];
  assert.equal((await claim(third, 'Marta')).status, 200);
  assert.deepEqual((await (await call('game/options', { code })).json()).names, []);
  database.prepare('UPDATE participants SET trigger_at=2, win_at=2 WHERE group_code=?').run(code);
  const ready = await (await call('game', { code, cookie: winner, preview: true })).json();
  assert.equal(ready.nextSpin.phase, 'base');
  assert.equal(ready.nextSpin.number, 1);
  const play = async (phase, number) => {
    const spin = await call('game/spin', { code, cookie: winner, data: { phase, number } });
    assert.equal(spin.status, 200);
    return spin.json();
  };
  const prepare = (phase, number, cookie = winner) => call('game/prepare', { code, cookie, data: { phase, number } });
  assert.equal((await prepare('base', 1, '')).status, 401);
  assert.equal((await prepare('base', 2)).status, 409);
  const previews = await Promise.all([prepare('base', 1), prepare('base', 1)]);
  assert(previews.every(response => response.status === 200));
  const [first, repeated] = await Promise.all(previews.map(response => response.json()));
  assert.deepEqual(first, repeated);
  assert.deepEqual(await (await call('game', { code, cookie: winner })).json(), state);
  const base = [await play('base', 1), await play('base', 2)];
  assert.deepEqual(base[0].result, first.result);
  assert.deepEqual(base[0].result, ready.nextSpin.result);
  const ahead = await (await call('game/spin', {
    code, cookie: winner, preview: true, data: { phase: 'base', number: 2 },
  })).json();
  assert.equal(ahead.state.nextSpin, undefined);
  assert.equal(base[1].state.phase, 'trigger');
  const entered = await call('game/enter', { code, cookie: winner, data: {}, preview: true });
  assert.equal(entered.status, 200);
  const readyBonus = (await entered.json()).nextSpin;
  assert.equal(readyBonus.phase, 'bonus');
  assert.equal(readyBonus.number, 1);
  const firstBonus = await play('bonus', 1);
  assert.deepEqual(firstBonus.result, readyBonus.result);
  const afterBonus = await (await call('game/spin', {
    code, cookie: winner, preview: true, data: { phase: 'bonus', number: 1 },
  })).json();
  assert.equal(afterBonus.state.nextSpin.number, 2);
  const lastBonusPreview = await (await prepare('bonus', 2)).json();
  assert.deepEqual(await (await call('game', { code, cookie: winner })).json(), firstBonus.state);
  const bonus = [firstBonus, await play('bonus', 2)];
  assert.deepEqual(bonus[1].result, lastBonusPreview.result);
  assert.deepEqual(bonus[1].result, afterBonus.state.nextSpin.result);
  const final = bonus[1].state;
  assert.equal(final.phase, 'done');
  assert.equal(final.receipt.budget, '20 €');
  assert.equal(final.receipt.date, '2026-12-24');
  assert.deepEqual((await (await call('game', { code, cookie: winner })).json()).receipt, final.receipt);
  assert.equal((await call('game/replay', { code })).status, 401);
  assert.equal((await call('game/replay', { code, cookie: otherBrowser })).status, 409);
  const recorded = await call('game/replay', { code, cookie: winner });
  assert.equal(recorded.status, 200);
  const replay = await recorded.json();
  assert.deepEqual(replay, {
    base: base.map(turn => turn.result),
    bonus: bonus.map(turn => turn.result),
    final,
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    let replayed = { ...final, phase: 'base', baseCount: 0, bonusCount: 0, shots: 0, last: null, receipt: null };
    for (const turn of [...base, ...bonus]) {
      if (replayed.phase === 'trigger') replayed = { ...replayed, phase: 'bonus' };
      const { result, state: next } = replaySpin(replayed, replay);
      assert.deepEqual(result, turn.result);
      assert.deepEqual(next, turn.state);
      replayed = next;
    }
  }
  assert.deepEqual(await (await call('game', { code, cookie: winner })).json(), final);
  const { id: giver } = database.prepare('SELECT id FROM participants WHERE group_code=? AND nickname_key=?')
    .get(code, 'giulia');
  const historical = { phase: 'bonus', cells: [giver, final.receipt.id, giver], board: [[giver], [final.receipt.id], [giver]] };
  database.prepare("UPDATE spin_results SET result=? WHERE participant_id=? AND phase='bonus' AND number=1")
    .run(JSON.stringify(historical), giver);
  const oldReplay = await (await call('game/replay', { code, cookie: winner })).json();
  assert.deepEqual(oldReplay.bonus[0].cells, [BONUS_FILLER, final.receipt.id, BONUS_FILLER]);
  assert.deepEqual(oldReplay.bonus[0].board, [[BONUS_FILLER], [final.receipt.id], [BONUS_FILLER]]);
  assert.deepEqual(oldReplay.final.receipt, final.receipt);
  assert.equal((await (await call('game/options')).json()).testing, true);

  const many = Array.from({ length: 120 }, (_, index) => 'Ospite ' + (index + 1));
  const large = await (await create(many)).json();
  assert.equal((await (await call('game/options', { code: large.code })).json()).names.length, many.length);
});

test('le foto ritagliate accompagnano il tris e sono private al gruppo', async t => {
  const { database, env } = localEnvironment();
  t.after(() => database.close());
  const origin = 'https://local.test';
  const call = (path, { data, code, cookie, headers: extra } = {}) => {
    const url = new URL('/api/' + path, origin);
    if (code) url.searchParams.set('gruppo', code);
    const headers = new Headers(extra);
    if (cookie) headers.set('Cookie', cookie);
    if (data) headers.set('Origin', origin);
    if (data && !(data instanceof FormData)) headers.set('Content-Type', 'application/json');
    return worker.fetch(new Request(url, { method: data ? 'POST' : 'GET', headers,
      body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined }), env);
  };
  const names = ['Giulia', 'Luca', 'Marta'];
  const jpeg = Uint8Array.of(255, 216, 255, 224, 255, 217);
  const webp = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAAAdQ1f7LJ/8PAA==', 'base64');
  const groupedSymbols = [...symbolPacks.find(pack => pack.id === 'natale').ids.slice(0, 9), 'rum'];
  const form = photoPermission => {
    const data = new FormData();
    data.set('group', JSON.stringify({ names, exclusions: [['Giulia', 'Marta']], photoPermission, budget: '15–20 €', symbolIds: groupedSymbols }));
    data.set('photo-1', new Blob([jpeg], { type: 'image/jpeg' }), 'ritratto.jpg');
    return data;
  };

  const oversized = await worker.fetch(new Request(origin + '/api/groups', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: new Uint8Array(1024 * 1024 + 1),
  }), env);
  assert.equal(oversized.status, 413);
  assert.equal((await call('groups', { data: form(false) })).status, 400);
  const bad = form(true);
  bad.set('photo-3', bad.get('photo-1'));
  assert.equal((await call('groups', { data: bad })).status, 400);
  const withWebp = form(true);
  withWebp.set('photo-2', new Blob([webp], { type: 'image/webp' }), 'ritratto.webp');
  const created = await call('groups', { data: withWebp });
  assert.equal(created.status, 201);
  const { code } = await created.json();
  const join = async (group, name) => {
    const options = await call('game/options', { code: group });
    const cookie = options.headers.get('set-cookie').split(';')[0];
    const identify = await call('game/identify', { code: group, cookie, data: { name } });
    assert.equal(identify.status, 200);
    return { cookie, game: await identify.json() };
  };
  const { cookie, game } = await join(code, 'Giulia');
  assert.deepEqual(game.symbolIds, groupedSymbols);
  assert.deepEqual(JSON.parse(database.prepare('SELECT slot_symbols FROM secret_santa_groups WHERE code=?').get(code).slot_symbols), groupedSymbols);
  const luca = game.faces.find(face => face.name === 'Luca');
  const photoPath = 'photos/' + luca.id;
  assert.equal(luca.photo, '/api/' + photoPath + '?gruppo=' + code);
  assert.equal(game.faces.find(face => face.name === 'Giulia'), undefined);
  assert.equal((await call(photoPath, { code })).status, 401);
  assert.equal((await call(photoPath, { cookie })).status, 401);

  assert.equal((await call(photoPath, { code, cookie })).status, 200);
  database.prepare('UPDATE participants SET trigger_at=1, win_at=1 WHERE group_code=?').run(code);
  const spin = phase => call('game/spin', { code, cookie, data: { phase, number: 1 } });
  const prepared = await call('game/prepare', { code, cookie, data: { phase: 'base', number: 1 } });
  assert.equal(prepared.status, 200);
  const preparedResult = (await prepared.json()).result;
  const { state: triggered, result: committed } = await (await spin('base')).json();
  assert.equal(triggered.phase, 'trigger');
  assert.deepEqual(committed, preparedResult);
  assert(committed.board.flat().every(id => id === BONUS_SYMBOL || groupedSymbols.includes(id)));
  const portraitUrl = triggered.faces.find(face => face.id === luca.id).photo;
  assert.equal(portraitUrl, '/api/' + photoPath + '?gruppo=' + code);
  assert.equal(triggered.faces.find(face => face.name === 'Giulia'), undefined);

  const response = await call(photoPath, { code, cookie });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/jpeg');
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), jpeg);
  const marta = triggered.faces.find(face => face.name === 'Marta');
  const compressed = await call('photos/' + marta.id, { code, cookie });
  assert.equal(compressed.status, 200);
  assert.equal(compressed.headers.get('content-type'), 'image/webp');
  assert.deepEqual(Buffer.from(await compressed.arrayBuffer()), webp);
  const self = await join(code, 'Luca');
  assert.equal((await call(photoPath, { code, cookie: self.cookie })).status, 404);
  const beforeBonus = await call('game/spin', { code, cookie: self.cookie, data: { phase: 'base', number: 1 } });
  const ownState = (await beforeBonus.json()).state;
  assert.equal(ownState.phase, 'trigger');
  assert.deepEqual(ownState.faces.map(face => face.name), ['Giulia', 'Marta']);
  assert.equal((await call(photoPath, { code, cookie: self.cookie })).status, 404);
  const other = await (await call('groups', { data: { names } })).json();
  const unclaimed = (await call('game/options', { code })).headers.get('set-cookie').split(';')[0];
  assert.equal((await call(photoPath, { code, cookie: unclaimed })).status, 401);
  const outside = await join(other.code, 'Giulia');
  assert.deepEqual(outside.game.symbolIds, classicSymbolIds);
  assert.equal((await call(photoPath, { code, cookie: outside.cookie })).status, 401);
  database.prepare('UPDATE participants SET trigger_at=1 WHERE group_code=?').run(other.code);
  const otherSpin = await call('game/spin', { code: other.code, cookie: outside.cookie, data: { phase: 'base', number: 1 } });
  assert.equal((await otherSpin.json()).state.phase, 'trigger');
  assert.equal((await call(photoPath, { code: other.code, cookie: outside.cookie })).status, 404);

  assert.equal((await call('game/enter', { code, cookie, data: {} })).status, 200);
  const won = await (await spin('bonus')).json();
  assert.deepEqual(won.result.cells, [luca.id, luca.id, luca.id]);
  assert.deepEqual(won.state.receipt, { id: luca.id, budget: '15–20 €', date: '' });
  const replay = await (await call('game/replay', { code, cookie })).json();
  assert.deepEqual(replay.final.symbolIds, groupedSymbols);
  assert.deepEqual(replay.base, [committed]);
  assert.equal(won.state.faces.find(face => face.id === luca.id).photo, portraitUrl);
  assert.equal((await call('game/photo/remove', { code, cookie, data: {} })).status, 404);
  const managementPath = 'organizer/privacy/photo/remove';
  assert.equal((await call(managementPath, { cookie, data: { code, name: 'Luca' } })).status, 401);
  const headers = { 'oai-authenticated-user-id': 'local-organizer', 'oai-authenticated-user-email': env.ORGANIZER_EMAIL };
  const deleted = await call(managementPath, { headers, data: { code, name: 'Luca' } });
  assert.deepEqual(await deleted.json(), { ok: true });
  assert.equal((await call(photoPath, { code, cookie })).status, 404);
  assert.equal(database.prepare('SELECT photo_key FROM participants WHERE id=?').get(luca.id).photo_key, null);
  const final = await (await call('game', { code, cookie })).json();
  assert.equal(final.receipt.id, luca.id);
  assert.equal(final.faces.find(face => face.id === luca.id).photo, undefined);
});

test('i ritratti si salvano in parallelo e una scrittura fallita ripulisce tutto il gruppo', async t => {
  const { database, env } = localEnvironment();
  t.after(() => database.close());
  const bucket = env.BUCKET;
  const saved = new Set();
  let active = 0;
  let peak = 0;
  let attempts = 0;
  let fail = false;
  env.BUCKET = {
    ...bucket,
    async put(key, bytes, metadata) {
      const number = ++attempts;
      peak = Math.max(peak, ++active);
      try {
        await new Promise(resolve => setImmediate(resolve));
        if (fail && number === 2) throw new Error('Archivio foto non disponibile nel test');
        await bucket.put(key, bytes, metadata);
        saved.add(key);
      } finally {
        active--;
      }
    },
    async delete(key) {
      assert.equal(active, 0);
      await bucket.delete(key);
      saved.delete(key);
    },
  };
  function create() {
    const data = new FormData();
    data.set('group', JSON.stringify({ names: ['Ana', 'Bruno', 'Carla'], photoPermission: true }));
    for (let index = 0; index < 3; index++) {
      const photo = new Blob([Uint8Array.of(255, 216, 255, 224, 255, 217)], { type: 'image/jpeg' });
      data.set('photo-' + index, photo, 'ritratto.jpg');
    }
    return worker.fetch(new Request('https://local.test/api/groups', {
      method: 'POST', headers: { Origin: 'https://local.test' }, body: data,
    }), env);
  }
  assert.equal((await create()).status, 201);
  assert.equal(peak, 3);
  assert.equal(saved.size, 3);
  const previous = new Set(saved);

  fail = true;
  attempts = 0;
  const log = t.mock.method(console, 'error', () => {});
  assert.equal((await create()).status, 500);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(saved, previous);
  assert.equal(database.prepare('SELECT count(*) AS total FROM secret_santa_groups').get().total, 1);
});

test('i nuovi gruppi scadono dopo 180 giorni, senza scadenza retroattiva', async t => {
  const { database, env } = localEnvironment();
  t.after(() => database.close());
  const origin = 'https://local.test';
  const create = new Request(origin + '/api/groups', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ names: ['Chiara', 'Nadia', 'Sofia'] }),
  });
  const start = Date.now();
  const response = await worker.fetch(create, env);
  assert.equal(response.status, 201);
  const { code } = await response.json();
  const expiry = database.prepare('SELECT expires_at FROM secret_santa_groups WHERE code=?').get(code).expires_at;
  assert.ok(expiry >= start + 180 * 86400000 && expiry <= Date.now() + 180 * 86400000);
  database.prepare('INSERT INTO secret_santa_groups (code) VALUES (?)').run('HHHHHHHHHH');
  const player = database.prepare('SELECT id FROM participants WHERE group_code=? LIMIT 1').get(code);
  const photoKey = 'ritratto-test';
  database.prepare('UPDATE participants SET photo_key=? WHERE id=?').run(photoKey, player.id);
  await env.BUCKET.put(photoKey, new Uint8Array([255, 216, 255]), { httpMetadata: { contentType: 'image/jpeg' } });
  database.prepare("INSERT INTO spin_results (participant_id,phase,number,result) VALUES (?,'base',1,'{}')").run(player.id);
  database.prepare('UPDATE secret_santa_groups SET expires_at=? WHERE code=?').run(start - 1, code);
  const options = await worker.fetch(new Request(origin + '/api/game/options?gruppo=' + code), env);
  assert.equal(options.status, 410);
  const photo = await worker.fetch(new Request(origin + '/api/photos/' + player.id + '?gruppo=' + code), env);
  assert.equal(photo.status, 410);
  await worker.scheduled({}, env);
  assert.equal(await env.BUCKET.get(photoKey), undefined);
  assert.equal(database.prepare('SELECT count(*) AS total FROM participants WHERE group_code=?').get(code).total, 0);
  assert.equal(database.prepare('SELECT count(*) AS total FROM spin_results WHERE participant_id=?').get(player.id).total, 0);
  assert.equal(database.prepare('SELECT code FROM secret_santa_groups WHERE code=?').get(code), undefined);
  assert.equal(database.prepare('SELECT expires_at FROM secret_santa_groups WHERE code=?').get('HHHHHHHHHH').expires_at, null);
});

test('ogni pacchetto contiene dieci simboli ordinari e produce rulli coerenti', () => {
  assert.equal(symbolPacks.length, 50);
  assert.equal(symbolCatalog.size, 500);
  const plan = { triggerAt: LIMIT.base, winAt: LIMIT.bonus };
  const faces = [{ id: 'franco' }, { id: 'marta' }];
  for (const { ids } of symbolPacks) {
    assert.equal(new Set(ids).size, 10);
    assert(ids.every(id => symbolCatalog.has(id) && id !== BONUS_SYMBOL));
    for (let number = 1; number <= LIMIT.base; number++) {
      const result = resultFor('base', number, plan, faces, 'franco', ids);
      assert(result.board.flat().every(id => ids.includes(id) || id === BONUS_SYMBOL));
      assert.equal(result.cells.every(id => id === BONUS_SYMBOL), number === LIMIT.base);
      assert.deepEqual(result.payouts, paidLines(result.board));
    }
    const result = resultFor('bonus', LIMIT.bonus, plan, faces, 'franco', ids);
    assert.deepEqual(result.cells, ['franco', 'franco', 'franco']);
  }
});

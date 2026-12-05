import { assignment, normalizeName, randomInt, randomPlan, resultFor } from '../public/game.js';

const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'",
};
const types = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', webp: 'image/webp', svg: 'image/svg+xml',
  woff2: 'font/woff2', mp3: 'audio/mpeg',
};
const photos = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const json = (body, status = 200) =>
  Response.json(body, { status, headers });

function binarySize(asset) {
  const padding = asset.endsWith('==') ? 2 : asset.endsWith('=') ? 1 : 0;
  return asset.length / 4 * 3 - padding;
}

function decodeBinary(asset, start = 0, end = binarySize(asset)) {
  // Four base64 characters encode three bytes.
  const source = atob(asset.slice(Math.floor(start / 3) * 4, Math.ceil(end / 3) * 4));
  const bytes = new Uint8Array(end - start);
  const offset = start % 3;
  for (let i = 0; i < bytes.length; i++) bytes[i] = source.charCodeAt(offset + i);
  return bytes;
}

function serveMusic(request, asset, responseHeaders) {
  const size = binarySize(asset);
  responseHeaders['accept-ranges'] = 'bytes';
  responseHeaders['content-length'] = String(size);
  if (request.method === 'HEAD') return new Response(null, { headers: responseHeaders });

  const ifRange = request.headers.get('if-range');
  const range = !ifRange || ifRange === responseHeaders.etag
    ? /^bytes=(\d*)-(\d*)$/i.exec(request.headers.get('range') || '') : null;
  if (!range || !(range[1] || range[2])) return new Response(decodeBinary(asset), { headers: responseHeaders });
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    responseHeaders['content-range'] = 'bytes */' + size;
    responseHeaders['content-length'] = '0';
    return new Response(null, { status: 416, headers: responseHeaders });
  }
  responseHeaders['content-range'] = `bytes ${start}-${end}/${size}`;
  responseHeaders['content-length'] = String(end - start + 1);
  return new Response(decodeBinary(asset, start, end + 1), { status: 206, headers: responseHeaders });
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireThat(condition, status, message) {
  if (!condition) throw new RequestError(status, message);
}
const sql = (env, query, ...args) => env.DB.prepare(query).bind(...args);
const selectEvent = env => sql(env, 'SELECT * FROM event WHERE id = 1').first();
const tokenPattern = /^[a-f0-9]{64}$/;
const playerCookie = 'secret_santa_player';
const groupAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const groupPattern = /^[A-HJ-NP-Z2-9]{10}$/;
const openedGroup = { opened: 1, budget: '', exchange_date: '' };
const testNames = ['Giulia', 'Matteo', 'Chiara', 'Lorenzo', 'Sofia'];
function token() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
const sessionCookie = code => code ? playerCookie + '_' + code : playerCookie;
function playerKey(request, code) {
  const bearer = !code && request.headers.get('authorization')?.replace(/^Bearer /, '');
  if (bearer) return bearer;
  const cookieName = sessionCookie(code) + '=';
  const cookie = (request.headers.get('cookie') || '').split(';')
    .map(entry => entry.trim()).find(entry => entry.startsWith(cookieName));
  return cookie?.slice(cookieName.length);
}
async function playerFor(request, env, code) {
  const key = playerKey(request, code);
  requireThat(tokenPattern.test(key || ''), 401, 'Inserisci il tuo nome per giocare.');
  const player = code
    ? await sql(env, 'SELECT * FROM participants WHERE group_code=? AND claim_key=?', code, key).first()
    : await sql(env, 'SELECT * FROM participants WHERE group_code IS NULL AND invite_key=?', key).first();
  requireThat(player, 401, 'Inserisci il tuo nome per giocare.');
  return player;
}
function nameSession(request, body, key = '', code) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const expiry = key ? (code ? '; Max-Age=31536000' : '') : '; Max-Age=0';
  return Response.json(body, {
    headers: { ...headers, 'set-cookie': sessionCookie(code) + '=' + key + '; Path=/; HttpOnly; SameSite=Lax' + secure + expiry },
  });
}
function requireOrganizer(request, env) {
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  requireThat(request.headers.has('oai-authenticated-user-id'), 401, 'Accedi con ChatGPT per aprire il pannello.');
  requireThat(email && email === env.ORGANIZER_EMAIL?.trim().toLowerCase(),
    403, 'Questo pannello è riservato all’organizzatore.');
}
const photoUrl = id => '/api/photos/' + id;
async function state(env, player, event) {
  const info = { name: player.name, phase: event.opened ? player.phase : 'waiting' };
  if (!event.opened) return info;
  const [{ results }, { shots }] = await Promise.all([
    sql(env, 'SELECT id, name FROM participants WHERE group_code IS ? ORDER BY name, id', player.group_code).all(),
    sql(env, `SELECT COALESCE(SUM(json_array_length(result,'$.payouts')), 0) AS shots
      FROM spin_results WHERE participant_id=? AND phase='base' AND number<=?`,
      player.id, player.base_count).first(),
  ]);
  return {
    ...info,
    baseCount: player.base_count,
    bonusCount: player.bonus_count,
    shots,
    last: player.last_result ? JSON.parse(player.last_result) : null,
    faces: results.map(({ id, name }, index) => player.group_code
      ? { id, name, initials: Array.from(name)[0].toLocaleUpperCase('it-IT'), hue: (index * 137 + 340) % 360 }
      : { id, name, photo: photoUrl(id) }),
    receipt: player.phase === 'done'
      ? { id: player.recipient_id, budget: event.budget, date: event.exchange_date }
      : null,
  };
}

async function createGroup(request, env) {
  const data = await request.json();
  requireThat(Array.isArray(data?.names) && data.names.length >= 2, 400, 'Aggiungi almeno due partecipanti.');
  requireThat(data.names.every(name => typeof name === 'string' && name.trim() && name.length <= 60),
    400, 'Ogni nome deve avere da 1 a 60 caratteri.');
  const names = data.names.map(name => name.trim().replace(/\s+/gu, ' '));
  requireThat(new Set(names.map(normalizeName)).size === names.length,
    409, 'Ogni partecipante deve avere un nome diverso. Cambia i nomi ripetuti.');
  const ids = names.map(() => crypto.randomUUID());
  const idByName = new Map(names.map((name, index) => [normalizeName(name), ids[index]]));
  const exclusions = data.exclusions === undefined ? [] : data.exclusions;
  requireThat(Array.isArray(exclusions) && exclusions.every(pair => Array.isArray(pair) && pair.length === 2
    && pair.every(name => typeof name === 'string' && name.length <= 60 && idByName.has(normalizeName(name)))
    && normalizeName(pair[0]) !== normalizeName(pair[1])),
  400, 'Ogni esclusione deve indicare due partecipanti diversi della lista.');
  const blocked = exclusions.map(pair => pair.map(name => idByName.get(normalizeName(name))));
  const recipients = assignment(ids, blocked);
  requireThat(recipients, 409, 'Con queste esclusioni il sorteggio non è possibile. Rimuovine almeno una e riprova.');
  const players = names.map((name, i) => ({
    id: ids[i], name, key: normalizeName(name), invite: token(), recipient: recipients[i], ...randomPlan(),
  }));
  const code = Array.from({ length: 10 }, () => groupAlphabet[randomInt(groupAlphabet.length)]).join('');
  await env.DB.batch([
    sql(env, 'INSERT INTO secret_santa_groups (code) VALUES (?)', code),
    sql(env, `INSERT INTO participants
      (id,name,nickname_key,invite_key,recipient_id,trigger_at,win_at,group_code)
      SELECT value->>'$.id',value->>'$.name',value->>'$.key',value->>'$.invite',
        value->>'$.recipient',value->>'$.triggerAt',value->>'$.winAt',? FROM json_each(?)`,
      code, JSON.stringify(players)),
  ]);
  return json({ code }, 201);
}

async function identify(request, env, code) {
  const { name } = await request.json();
  requireThat(typeof name === 'string' && name.trim().length > 0 && name.length <= 60,
    400, 'Scrivi il tuo nome come compare nella lista.');
  if (code) {
    const key = playerKey(request, code);
    requireThat(tokenPattern.test(key || ''), 401, 'Riapri il gruppo con il suo codice.');
    const nameKey = normalizeName(name);
    const claimed = await sql(env, `UPDATE participants SET claim_key=?
      WHERE group_code=? AND nickname_key=? AND claim_key IS NULL
      AND NOT EXISTS (SELECT 1 FROM participants WHERE group_code=? AND claim_key=?)
      RETURNING *`, key, code, nameKey, code, key).first();
    const player = claimed || await sql(env, 'SELECT * FROM participants WHERE group_code=? AND claim_key=?', code, key).first();
    requireThat(player && player.nickname_key === nameKey, 409,
      'Questo nome non è più disponibile. Scegline uno dalla lista aggiornata.');
    return json(await state(env, player, openedGroup));
  }
  const event = await selectEvent(env);
  requireThat(event.opened, 409, 'L’estrazione non è ancora aperta.');
  const { results } = await sql(env, 'SELECT * FROM participants WHERE group_code IS NULL').all();
  const normalized = normalizeName(name);
  const players = results.filter(player => normalizeName(player.name) === normalized);
  requireThat(players.length === 1, 404, 'Nome non trovato. Usa il nome esatto della lista.');
  const [player] = players;
  return nameSession(request, await state(env, player, event), player.invite_key);
}

async function playerOptions(request, env, code) {
  if (code) {
    requireThat(await sql(env, 'SELECT code FROM secret_santa_groups WHERE code=?', code).first(),
      404, 'Codice non trovato. Controlla il codice e riprova.');
    const { results } = await sql(env, 'SELECT name FROM participants WHERE group_code=? AND claim_key IS NULL ORDER BY name COLLATE NOCASE', code).all();
    const options = { testing: false, names: results.map(row => row.name) };
    return tokenPattern.test(playerKey(request, code) || '') ? json(options) : nameSession(request, options, token(), code);
  }
  const event = await selectEvent(env);
  if (!event.opened) return json({ testing: true, names: testNames });
  const { results } = await sql(env, 'SELECT name FROM participants WHERE group_code IS NULL ORDER BY name COLLATE NOCASE').all();
  return json({ testing: false, names: results.map(row => row.name) });
}

async function prepareSpinResult(env, player, phase, number, counter) {
  const stored = () => sql(env, 'SELECT result FROM spin_results WHERE participant_id=? AND phase=? AND number=?',
    player.id, phase, number).first();
  const existing = await stored();
  if (existing) return existing.result;
  const faces = phase === 'bonus'
    ? (await sql(env, 'SELECT id FROM participants WHERE group_code IS ?', player.group_code).all()).results
    : [];
  const plan = { triggerAt: player.trigger_at, winAt: player.win_at };
  const result = resultFor(phase, number, plan, faces, player.recipient_id);
  const prepared = await sql(env, `INSERT OR IGNORE INTO spin_results (participant_id, phase, number, result)
    SELECT id, ?, ?, ? FROM participants WHERE id=? AND phase=? AND ${counter}=?
    RETURNING result`, phase, number, JSON.stringify(result), player.id, phase, number - 1).first();
  const original = prepared || await stored();
  requireThat(original, 409, 'La partita è avanzata. Aggiorno i rulli.');
  return original.result;
}

async function game(request, env, action, code) {
  let player = await playerFor(request, env, code);
  const event = code ? openedGroup : await selectEvent(env);
  if (!action) return json(await state(env, player, event));
  requireThat(event.opened, 409, 'L’estrazione non è ancora aperta.');
  if (action === 'enter') {
    await sql(env, "UPDATE participants SET phase='bonus' WHERE id=? AND phase='trigger'", player.id).run();
    player = await sql(env, 'SELECT * FROM participants WHERE id=?', player.id).first();
    requireThat(['bonus', 'done'].includes(player.phase), 409, 'Aspetta il tris di Babbi Natale.');
    return json(await state(env, player, event));
  }

  const { phase, number } = await request.json();
  requireThat((phase === 'base' || phase === 'bonus') && Number.isInteger(number) && number > 0,
    400, 'Giro non valido.');
  const counter = phase === 'base' ? 'base_count' : 'bonus_count';
  const nextSpin = player.phase === phase && number === player[counter] + 1;
  if (action === 'prepare') {
    requireThat(nextSpin, 409, 'La partita è avanzata. Aggiorno i rulli.');
    return json({ result: JSON.parse(await prepareSpinResult(env, player, phase, number, counter)) });
  }
  if (nextSpin) {
    const result = await prepareSpinResult(env, player, phase, number, counter);
    const next = phase === 'base' && number === player.trigger_at ? 'trigger'
      : phase === 'bonus' && number === player.win_at ? 'done' : phase;
    await sql(env, `UPDATE participants SET phase=?, ${counter}=?, last_result=?
      WHERE id=? AND phase=? AND ${counter}=?`, next, number, result, player.id, phase, number - 1).run();
  }
  player = await sql(env, `SELECT p.*, s.result AS spin_result FROM spin_results AS s
    JOIN participants AS p ON p.id=s.participant_id
    WHERE s.participant_id=? AND s.phase=? AND s.number<=p.${counter} AND s.number=?`, player.id, phase, number).first();
  requireThat(player, 409, 'La partita è avanzata. Aggiorno i rulli.');
  return json({ state: await state(env, player, event), result: JSON.parse(player.spin_result) });
}

async function replayGame(request, env, code) {
  const player = await playerFor(request, env, code);
  const event = code ? openedGroup : await selectEvent(env);
  requireThat(event.opened && player.phase === 'done', 409, 'Completa la partita per rigiocarla.');
  const [final, { results }] = await Promise.all([
    state(env, player, event),
    sql(env, 'SELECT phase, number, result FROM spin_results WHERE participant_id=? ORDER BY phase, number', player.id).all(),
  ]);
  const rounds = { base: [], bonus: [] };
  for (const { phase, number, result } of results) {
    requireThat(number === rounds[phase].length + 1, 409, 'La registrazione della partita è incompleta.');
    rounds[phase].push(JSON.parse(result));
  }
  requireThat(rounds.base.length === final.baseCount && rounds.bonus.length === final.bonusCount,
    409, 'La registrazione della partita è incompleta.');
  return json({ ...rounds, final });
}

async function organizerState(env) {
  const event = await selectEvent(env);
  const { results } = await sql(env,
    'SELECT id, name, invite_key, photo_key, phase FROM participants WHERE group_code IS NULL ORDER BY name COLLATE NOCASE, id').all();
  return {
    opened: Boolean(event.opened), budget: event.budget, date: event.exchange_date,
    participants: results.map(row => ({
      id: row.id, name: row.name, key: row.invite_key,
      photo: row.photo_key ? photoUrl(row.id) : null, completed: row.phase === 'done',
    })),
  };
}

async function openDraw(env) {
  const event = await selectEvent(env);
  if (event.opened) return;
  const { results } = await sql(env, 'SELECT id, name, photo_key FROM participants WHERE group_code IS NULL ORDER BY id').all();
  requireThat(results.length >= 2 && results.every(row => row.photo_key), 400,
    'Servono almeno due partecipanti, ciascuno con una foto.');
  requireThat(new Set(results.map(row => normalizeName(row.name))).size === results.length,
    400, 'I nomi devono essere diversi. Usa un cognome o un soprannome per distinguere gli omonimi.');
  const ids = results.map(row => row.id);
  const recipients = assignment(ids);
  const operation = token();
  const updates = ids.map((id, i) => {
    const { triggerAt, winAt } = randomPlan();
    return sql(env, `UPDATE participants SET recipient_id=?, trigger_at=?, win_at=?
      WHERE id=? AND (SELECT opening_key FROM event WHERE id=1)=?`,
      recipients[i], triggerAt, winAt, id, operation);
  });
  const [opened] = await env.DB.batch([
    sql(env, 'UPDATE event SET opened=1, opening_key=? WHERE id=1 AND opened=0 AND revision=?',
      operation, event.revision),
    ...updates,
  ]);
  if (!opened.meta.changes) {
    requireThat((await selectEvent(env)).opened, 409, 'La lista è cambiata. Riprova ad aprire l’estrazione.');
  }
}

async function upload(env, file, id) {
  requireThat(photos.has(file.type) && file.size <= 5 * 1024 * 1024, 400,
    'Scegli una foto JPG, PNG, WebP o AVIF da massimo 5 MB.');
  const key = id + '/' + crypto.randomUUID();
  await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  return key;
}

async function changeParticipant(request, env, action, id) {
  const event = await selectEvent(env);
  requireThat(!event.opened, 409, 'La lista è bloccata. L’estrazione è già aperta.');
  const existing = id && await sql(env, 'SELECT * FROM participants WHERE id=? AND group_code IS NULL', id).first();
  requireThat(!id || existing, 404, 'Partecipante non trovato.');

  let statement;
  let newPhoto;
  if (action === 'remove') {
    statement = sql(env, 'DELETE FROM participants WHERE id=? AND photo_key IS ? AND (SELECT opened FROM event WHERE id=1)=0', id, existing.photo_key);
  } else {
    const form = await request.formData();
    const name = String(form.get('name') || '').trim();
    requireThat(name.length >= 1 && name.length <= 60, 400, 'Inserisci un nome da 1 a 60 caratteri.');
    const { results } = await sql(env, 'SELECT id, name FROM participants WHERE group_code IS NULL').all();
    requireThat(!results.some(row => row.id !== id && normalizeName(row.name) === normalizeName(name)),
      409, 'Questo nome è già nella lista. Aggiungi un cognome o un soprannome.');
    const photo = form.get('photo');
    const participantId = id || crypto.randomUUID();
    if (photo instanceof File && photo.size) newPhoto = await upload(env, photo, participantId);
    statement = id
      ? sql(env, `UPDATE participants SET name=?, photo_key=coalesce(?, photo_key)
          WHERE id=? AND (SELECT opened FROM event WHERE id=1)=0 AND photo_key IS ?`,
        name, newPhoto || null, id, existing.photo_key)
      : sql(env, `INSERT INTO participants (id, name, invite_key, photo_key)
          SELECT ?,?,?,? WHERE (SELECT opened FROM event WHERE id=1)=0 AND (SELECT count(*) FROM participants WHERE group_code IS NULL)<60`,
        participantId, name, token(), newPhoto || null);
  }

  let changed;
  try {
    [changed] = await env.DB.batch([
      statement,
      sql(env, 'UPDATE event SET revision=revision+1 WHERE id=1 AND changes()=1'),
    ]);
    requireThat(changed.meta.changes, 409,
      'La modifica non è stata salvata. Aggiorna il pannello. Sono ammessi fino a 60 partecipanti.');
  } catch (error) {
    if (newPhoto) await env.BUCKET.delete(newPhoto);
    throw error;
  }
  if (existing?.photo_key && (newPhoto || action === 'remove')) {
    try { await env.BUCKET.delete(existing.photo_key); }
    catch (error) { console.error('Eliminazione foto precedente:', error.name); }
  }
}

async function organizer(request, env, parts) {
  requireOrganizer(request, env);
  const [action, id] = parts;
  if (request.method === 'POST') {
    if (action === 'open') await openDraw(env);
    else if (action === 'settings') {
      const { budget, date } = await request.json();
      requireThat(typeof budget === 'string' && budget.length <= 40 &&
        typeof date === 'string' && (!date || (/^\d{4}-\d{2}-\d{2}$/.test(date) &&
          new Date(date + 'T12:00:00Z').toJSON()?.slice(0, 10) === date)),
        400, 'Controlla budget e data.');
      await sql(env, 'UPDATE event SET budget=?,exchange_date=? WHERE id=1', budget.trim(), date).run();
    } else if (action === 'participant' || (action === 'remove' && id)) {
      await changeParticipant(request, env, action, id);
    } else throw new RequestError(404, 'Operazione non trovata.');
  } else requireThat(!action, 404, 'Operazione non trovata.');
  return json(await organizerState(env));
}

async function photo(request, env, id) {
  if (playerKey(request)) {
    await playerFor(request, env);
    requireThat((await selectEvent(env)).opened, 404, 'Foto non disponibile.');
  } else requireOrganizer(request, env);
  const row = await sql(env, 'SELECT photo_key FROM participants WHERE id=?', id).first();
  requireThat(row?.photo_key, 404, 'Foto non disponibile.');
  const object = await env.BUCKET.get(row.photo_key);
  requireThat(object, 404, 'Foto non disponibile.');
  const type = object.httpMetadata?.contentType;
  requireThat(photos.has(type), 404, 'Formato non disponibile.');
  return new Response(object.body, { headers: { ...headers, 'content-type': type } });
}

function serveApi(request, env, url) {
  const path = url.pathname;
  requireThat(request.method === 'GET' || request.method === 'POST', 405, 'Metodo non supportato.');
  if (request.method === 'POST') {
    requireThat(request.headers.get('origin') === url.origin, 403, 'Origine della richiesta non valida.');
  }
  if (path === '/api/groups' && request.method === 'POST') return createGroup(request, env);
  const code = url.searchParams.get('gruppo');
  if (code !== null) requireThat(groupPattern.test(code), 400, 'Inserisci un codice valido di 10 caratteri.');
  if (path === '/api/game/options' && request.method === 'GET') return playerOptions(request, env, code);
  if (path === '/api/game/identify' && request.method === 'POST') return identify(request, env, code);
  if (path === '/api/game/leave' && request.method === 'POST' && !code) return nameSession(request, { ok: true });
  if (path === '/api/game' && request.method === 'GET') return game(request, env, undefined, code);
  if (path === '/api/game/replay' && request.method === 'GET') return replayGame(request, env, code);
  if (['/api/game/spin', '/api/game/enter', '/api/game/prepare'].includes(path) && request.method === 'POST') {
    return game(request, env, path.split('/').pop(), code);
  }
  if (path === '/api/organizer' || path.startsWith('/api/organizer/')) {
    return organizer(request, env, path.split('/').slice(3));
  }
  if (request.method === 'GET' && path.startsWith('/api/photos/')) return photo(request, env, path.slice(12));
  throw new RequestError(404, 'Pagina non trovata.');
}

function serveAsset(request, path) {
  requireThat(['GET', 'HEAD'].includes(request.method), 405, 'Metodo non supportato.');
  if (path === '/demo') return new Response(null, { status: 302, headers: { ...headers, location: '/' } });
  const page = ['/', '/crea', '/partecipa', '/gioca', '/organizzatore'].includes(path);
  const file = page ? 'index.html' : path.slice(1);
  const asset = Object.hasOwn(ASSETS, file) && ASSETS[file];
  requireThat(asset, 404, 'Pagina non trovata.');
  const type = file.split('.').pop();
  const responseHeaders = { ...headers, 'content-type': types[type], 'cache-control': page ? 'no-store' : 'public,max-age=0,must-revalidate' };
  if (!page) {
    const etag = ASSET_ETAGS[file];
    responseHeaders.etag = etag;
    const validators = request.headers.get('if-none-match')?.split(',') || [];
    if (validators.some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag)) {
      return new Response(null, { status: 304, headers: responseHeaders });
    }
  }
  if (type === 'mp3') return serveMusic(request, asset, responseHeaders);
  if (request.method === 'HEAD') return new Response(null, { headers: responseHeaders });
  return new Response(['webp', 'woff2'].includes(type) ? decodeBinary(asset) : asset, { headers: responseHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await serveApi(request, env, url);
      return serveAsset(request, url.pathname);
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      if (error instanceof SyntaxError) return json({ error: 'Dati della richiesta non validi.' }, 400);
      console.error(error);
      return json({ error: 'La slot è momentaneamente occupata. Riprova.' }, 500);
    }
  },
};

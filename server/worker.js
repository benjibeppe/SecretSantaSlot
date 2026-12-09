import { assignment, BONUS_FILLER, MAX_GROUP_SIZE, MAX_EXCLUSIONS, classicSymbolIds, MIN_GROUP_SIZE, normalizeName, randomInt, randomPlan, resultFor } from '../public/game.js';
import { validSymbolIds } from '../public/symbol-catalog.js';

const headers = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(self), microphone=()',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'",
};
const types = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', webp: 'image/webp', svg: 'image/svg+xml',
  woff2: 'font/woff2', mp3: 'audio/mpeg', jpg: 'image/jpeg', xml: 'application/xml; charset=utf-8',
};
const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const MiB = 1024 * 1024;
const groupPhotoLimit = 12 * MiB;
const groupPhotoBatchSize = 6;
const portraitPhases = new Set(['base', 'trigger', 'bonus', 'done']);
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
const groupRetentionDays = 180;
const secretSantaPath = '/secretsantaslot';
const retentionSweepInterval = 10 * 60 * 1000;
let nextRetentionSweep = 0;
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
function nameSession(request, body, key = '', code, expiresAt = null) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  const maxAge = expiresAt === null ? 31536000 : Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  const expiry = key ? (code ? '; Max-Age=' + maxAge : '') : '; Max-Age=0';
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
const photoUrl = (id, code) => '/api/photos/' + id + (code ? '?gruppo=' + code : '');
function visibleSpin(serialized, player) {
  const result = JSON.parse(serialized);
  if (result.phase !== 'bonus') return result;
  // Spins recorded before the player was excluded may still contain their symbol.
  const hideSelf = id => id === player.id ? BONUS_FILLER : id;
  result.cells = result.cells.map(hideSelf);
  if (result.board) result.board = result.board.map(column => column.map(hideSelf));
  return result;
}

async function state(env, player, event, preview = false) {
  const info = { name: player.name, phase: event.opened ? player.phase : 'waiting' };
  if (!event.opened) return info;
  const symbolIds = groupSymbolIds(event);
  const roster = sql(env, 'SELECT id, name, photo_key FROM participants WHERE group_code IS ? AND id<>? ORDER BY name, id',
    player.group_code, player.id).all();
  const [{ results }, { shots }, nextSpin] = await Promise.all([
    roster,
    sql(env, `SELECT COALESCE(SUM(json_array_length(result,'$.payouts')), 0) AS shots
      FROM spin_results WHERE participant_id=? AND phase='base' AND number<=?`,
      player.id, player.base_count).first(),
    preview ? previewNextSpin(env, player, roster, symbolIds) : undefined,
  ]);
  return {
    ...info,
    symbolIds,
    baseCount: player.base_count,
    bonusCount: player.bonus_count,
    shots,
    ...(nextSpin && { nextSpin }),
    last: player.last_result ? visibleSpin(player.last_result, player) : null,
    faces: results.map(({ id, name, photo_key }, index) => ({
      id, name, initials: Array.from(name)[0].toLocaleUpperCase('it-IT'), hue: (index * 137 + 340) % 360,
      ...(photo_key && (!player.group_code || portraitPhases.has(player.phase)) && {
        photo: photoUrl(id, player.group_code),
      }),
    })),
    receipt: player.phase === 'done'
      ? { id: player.recipient_id, budget: event.budget, date: event.exchange_date }
      : null,
  };
}

function validateExchangeDetails(budget, date) {
  requireThat(typeof budget === 'string' && budget.length <= 40, 400, 'Il budget può contenere al massimo 40 caratteri.');
  requireThat(typeof date === 'string' && (!date || (/^\d{4}-\d{2}-\d{2}$/.test(date) &&
    new Date(date + 'T12:00:00Z').toJSON()?.slice(0, 10) === date)), 400, 'Inserisci una data di scambio valida.');
}

async function secretHash(secret) {
  requireThat(typeof secret === 'string' && tokenPattern.test(secret), 400, 'Link privato non valido.');
  return sha256(secret);
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function registerCreationAttempt(env, request) {
  const hour = Math.floor(Date.now() / 3600000);
  const address = request.headers.get('cf-connecting-ip');
  if (address) {
    // Random hourly salt prevents linking network counters across windows.
    const { salt } = await sql(env, `INSERT INTO quota_salts(bucket,salt) VALUES (?,?)
      ON CONFLICT(bucket) DO UPDATE SET bucket=excluded.bucket RETURNING salt`, hour, token()).first();
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + address));
    const network = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const allowed = await sql(env, `INSERT INTO network_creation_quota(bucket,network,attempts) VALUES (?,?,1)
      ON CONFLICT(bucket,network) DO UPDATE SET attempts=attempts+1 WHERE attempts<30 RETURNING attempts`, hour, network).first();
    requireThat(allowed, 429, 'Hai creato molte liste da questa rete. Riprova tra un po’.');
  }
  const slot = await sql(env, `INSERT INTO creation_quota(bucket, attempts) VALUES (?, 1)
    ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<250 RETURNING attempts`, hour).first();
  requireThat(slot, 429, 'Sono state create molte liste. Riprova tra un po’.');
}

async function personalAccess(request, env, group, action) {
  const data = await request.json();
  if (action === 'redeem') {
    const hash = await secretHash(data.ticket);
    // A retry can reissue the same cookie only when it has the original request's random key.
    const retryKey = data.retryKey;
    if (retryKey !== undefined) requireThat(typeof retryKey === 'string' && tokenPattern.test(retryKey),
      400, 'Richiesta di accesso non valida.');
    const key = retryKey === undefined ? token() : await sha256('invite-session:' + data.ticket + ':' + retryKey);
    const player = await sql(env, `UPDATE participants SET claim_key=?, personal_hash=NULL
      WHERE group_code=? AND personal_hash=? RETURNING id`, key, group.code, hash).first();
    const retry = !player && retryKey !== undefined &&
      await sql(env, 'SELECT id FROM participants WHERE group_code=? AND claim_key=?', group.code, key).first();
    requireThat(player || retry, 409, 'Questo invito è già stato usato o sostituito. Chiedine uno nuovo.');
    return nameSession(request, { ok: true }, key, group.code, group.expires_at);
  }
  const manager = await secretHash(data.manager);
  const allowed = await sql(env, 'SELECT code FROM secret_santa_groups WHERE code=? AND manager_hash=?', group.code, manager).first();
  requireThat(allowed, 403, 'Serve il link privato di gestione della lista.');
  if (action === 'members') {
    const { results } = await sql(env, `SELECT id, name,
      CASE WHEN phase='done' THEN 'done' WHEN base_count>0 OR phase IN ('trigger','bonus') THEN 'playing' ELSE 'new' END AS progress,
      CASE WHEN claim_key IS NOT NULL THEN 'active' WHEN personal_hash IS NOT NULL THEN 'reserved' ELSE 'available' END AS access
      FROM participants WHERE group_code=? ORDER BY name COLLATE NOCASE`, group.code).all();
    return json({ members: results });
  }
  requireThat(typeof data.id === 'string', 400, 'Scegli un partecipante.');
  const ticket = token();
  const updated = await sql(env, `UPDATE participants SET personal_hash=?, claim_key=NULL
    WHERE group_code=? AND id=? AND (?=1 OR (claim_key IS NULL AND personal_hash IS NULL))
    RETURNING id`, await secretHash(ticket), group.code, data.id, data.replace === true ? 1 : 0).first();
  if (!updated) {
    const member = await sql(env, 'SELECT id FROM participants WHERE group_code=? AND id=?', group.code, data.id).first();
    requireThat(member, 404, 'Partecipante non trovato.');
    throw new RequestError(409, 'Questo nome ha già un accesso o un invito. Conferma la sostituzione.');
  }
  return json({ ticket });
}

async function createGroup(request, env) {
  const secret = request.headers.get('idempotency-key');
  const managerHash = secret === null ? null : await secretHash(secret);
  const previous = () => sql(env, 'SELECT code, expires_at FROM secret_santa_groups WHERE manager_hash=?', managerHash).first();
  const existing = managerHash && await previous();
  if (existing) {
    requireThat(existing.expires_at > Date.now(), 410, 'Il gruppo è scaduto.');
    return json({ code: existing.code });
  }
  const multipart = request.headers.get('content-type')?.startsWith('multipart/form-data;');
  let form;
  let data;
  try {
    const body = await readBoundedBody(request, multipart ? groupPhotoLimit + MiB : MiB);
    form = multipart ? await body.formData() : null;
    data = form ? JSON.parse(form.get('group')) : await body.json();
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'La lista non è valida.');
  }
  requireThat(Array.isArray(data?.names) && data.names.length >= MIN_GROUP_SIZE, 400, 'Aggiungi almeno tre partecipanti.');
  requireThat(data.names.length <= MAX_GROUP_SIZE, 400, 'Puoi aggiungere fino a ' + MAX_GROUP_SIZE + ' partecipanti.');
  const { budget = '', date = '' } = data;
  validateExchangeDetails(budget, date);
  const { symbolIds = classicSymbolIds } = data;
  requireThat(validSymbolIds(symbolIds), 400, 'Scegli 10 simboli diversi dal catalogo.');
  requireThat(data.names.every(name => typeof name === 'string' && name.trim() && name.length <= 60),
    400, 'Ogni nome deve avere da 1 a 60 caratteri.');
  const names = data.names.map(name => name.trim().replace(/\s+/gu, ' '));
  const keys = names.map(normalizeName);
  requireThat(new Set(keys).size === names.length,
    409, 'Ogni partecipante deve avere un nome diverso. Cambia i nomi ripetuti.');
  const ids = names.map(() => crypto.randomUUID());
  const idByName = new Map(keys.map((key, index) => [key, ids[index]]));
  const exclusions = data.exclusions === undefined ? [] : data.exclusions;
  requireThat(Array.isArray(exclusions) && exclusions.length <= MAX_EXCLUSIONS && exclusions.every(pair => Array.isArray(pair) && pair.length === 2
    && pair.every(name => typeof name === 'string' && name.length <= 60 && idByName.has(normalizeName(name)))
    && normalizeName(pair[0]) !== normalizeName(pair[1])),
  400, 'Ogni esclusione deve indicare due partecipanti diversi della lista.');
  const blocked = exclusions.map(pair => pair.map(name => idByName.get(normalizeName(name))));
  await registerCreationAttempt(env, request);
  const recipients = assignment(ids, blocked);
  requireThat(recipients, 409, 'Con queste esclusioni il sorteggio non è possibile. Rimuovine almeno una e riprova.');
  const players = names.map((name, i) => ({
    id: ids[i], name, key: keys[i], invite: token(), recipient: recipients[i], ...randomPlan(),
  }));
  const code = Array.from({ length: 10 }, () => groupAlphabet[randomInt(groupAlphabet.length)]).join('');
  const now = Date.now();
  const expiresAt = now + groupRetentionDays * 86400000;
  const uploads = [];
  if (form) {
    requireThat(form.getAll('group').length === 1, 400, 'La lista non è valida.');
    const uploadedFields = new Set();
    let total = 0;
    for (const [field, file] of form) {
      if (field === 'group') continue;
      const match = /^photo-(0|[1-9]\d*)$/.exec(field);
      const player = match && players[Number(match[1])];
      requireThat(player && !uploadedFields.has(field) && file instanceof File
        && ['image/jpeg', 'image/webp'].includes(file.type) && file.size > 3 && file.size <= 512 * 1024,
      400, 'Una foto non è valida. Riapri il ritaglio e confermala di nuovo.');
      const prefix = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      const valid = file.type === 'image/jpeg'
        ? prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255
        : new TextDecoder().decode(prefix.subarray(0, 4)) === 'RIFF'
          && ['WEBPVP8 ', 'WEBPVP8L', 'WEBPVP8X'].includes(new TextDecoder().decode(prefix.subarray(8)));
      requireThat(valid, 400, 'Riapri il ritaglio e conferma di nuovo la foto.');
      total += file.size;
      uploadedFields.add(field);
      uploads.push({ player, file });
    }
    requireThat(!uploads.length || data.photoPermission === true, 400, 'Conferma di poter condividere le foto.');
    requireThat(total <= groupPhotoLimit, 413, 'Le foto occupano troppo spazio. Prova a caricarne meno.');
  }
  const stored = [];
  try {
    for (let offset = 0; offset < uploads.length; offset += groupPhotoBatchSize) {
      const batch = uploads.slice(offset, offset + groupPhotoBatchSize);
      // Wait for all writes in the batch before deciding which objects to clean up.
      const results = await Promise.allSettled(batch.map(async ({ player, file }) => {
        player.photoKey = await upload(env, file, player.id);
        stored.push(player.photoKey);
      }));
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
    await env.DB.batch([
      sql(env, `INSERT INTO secret_santa_groups (code, expires_at, portrait_confirmed_at, budget, exchange_date, slot_symbols, manager_hash)
        VALUES (?, ?, ?, ?, ?, ?, ?)`, code, expiresAt, uploads.length ? now : null, budget.trim(), date, JSON.stringify(symbolIds), managerHash),
      sql(env, `INSERT INTO participants
        (id,name,nickname_key,invite_key,recipient_id,trigger_at,win_at,group_code,photo_key)
        SELECT value->>'$.id',value->>'$.name',value->>'$.key',value->>'$.invite',
          value->>'$.recipient',value->>'$.triggerAt',value->>'$.winAt',?,value->>'$.photoKey' FROM json_each(?)`,
        code, JSON.stringify(players)),
    ]);
  } catch (error) {
    await Promise.allSettled(stored.map(key => env.BUCKET.delete(key)));
    const concurrent = managerHash && await previous();
    if (concurrent) return json({ code: concurrent.code });
    throw error;
  }
  return json({ code }, 201);
}

async function readBoundedBody(request, limit) {
  const message = 'La lista o le foto occupano troppo spazio.';
  requireThat(Number(request.headers.get('content-length')) <= limit, 413, message);
  if (!request.body) return new Response();

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      total += chunk.value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new RequestError(413, message);
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(new Blob(chunks), {
    headers: { 'content-type': request.headers.get('content-type') || 'application/json' },
  });
}

async function purgeExpiredGroups(env, now = Date.now()) {
  const currentHour = Math.floor(now / 3600000);
  await env.DB.batch([
    sql(env, 'DELETE FROM creation_quota WHERE bucket<?', currentHour),
    sql(env, 'DELETE FROM network_creation_quota WHERE bucket<?', currentHour),
    sql(env, 'DELETE FROM quota_salts WHERE bucket<?', currentHour),
  ]);
  const queued = await sql(env, 'SELECT photo_key FROM photo_deletions LIMIT 100').all();
  for (const { photo_key } of queued.results) await finishPhotoDeletion(env, photo_key);
  const { results } = await sql(env, `SELECT code FROM secret_santa_groups
    WHERE expires_at<=? ORDER BY expires_at LIMIT 10`, now).all();
  for (const { code } of results) {
    const { results: portraits } = await sql(env, 'SELECT photo_key FROM participants WHERE group_code=? AND photo_key IS NOT NULL', code).all();
    await Promise.all(portraits.map(({ photo_key }) => env.BUCKET.delete(photo_key)));
    await env.DB.batch([
      sql(env, 'DELETE FROM spin_results WHERE participant_id IN (SELECT id FROM participants WHERE group_code=?)', code),
      sql(env, 'DELETE FROM participants WHERE group_code=?', code),
      sql(env, 'DELETE FROM secret_santa_groups WHERE code=?', code),
    ]);
  }
  return results.length;
}

function groupSymbolIds(group) {
  return group?.slot_symbols ? JSON.parse(group.slot_symbols) : classicSymbolIds;
}

async function requireCurrentGroup(env, code) {
  const group = await sql(env, 'SELECT code, expires_at, budget, exchange_date, slot_symbols, 1 AS opened FROM secret_santa_groups WHERE code=?', code).first();
  requireThat(group, 404, 'Codice non trovato. Controlla il codice e riprova.');
  requireThat(group.expires_at === null || group.expires_at > Date.now(), 410, 'Il gruppo è scaduto.');
  return group;
}

async function identify(request, env, group, preview) {
  const { name } = await request.json();
  requireThat(typeof name === 'string' && name.trim().length > 0 && name.length <= 60,
    400, 'Scrivi il tuo nome come compare nella lista.');
  if (group) {
    const { code } = group;
    const key = playerKey(request, code);
    requireThat(tokenPattern.test(key || ''), 401, 'Riapri il gruppo con il suo codice.');
    const nameKey = normalizeName(name);
    const claimed = await sql(env, `UPDATE participants SET claim_key=?
      WHERE group_code=? AND nickname_key=? AND claim_key IS NULL AND personal_hash IS NULL
      AND NOT EXISTS (SELECT 1 FROM participants WHERE group_code=? AND claim_key=?)
      RETURNING *`, key, code, nameKey, code, key).first();
    const player = claimed || await sql(env, 'SELECT * FROM participants WHERE group_code=? AND claim_key=?', code, key).first();
    requireThat(player && player.nickname_key === nameKey, 409,
      'Questo nome non è più disponibile. Scegline uno dalla lista aggiornata.');
    return json(await state(env, player, group, preview));
  }
  const event = await selectEvent(env);
  requireThat(event.opened, 409, 'L’estrazione non è ancora aperta.');
  const player = await playerFor(request, env);
  requireThat(normalizeName(player.name) === normalizeName(name), 403, 'Usa il tuo link personale.');
  return nameSession(request, await state(env, player, event, preview), player.invite_key);
}

async function playerOptions(request, env, group) {
  if (group) {
    const { code, expires_at: expiresAt } = group;
    const { results } = await sql(env, 'SELECT name FROM participants WHERE group_code=? AND claim_key IS NULL AND personal_hash IS NULL ORDER BY name COLLATE NOCASE', code).all();
    const options = { testing: false, names: results.map(row => row.name), symbolIds: groupSymbolIds(group) };
    return tokenPattern.test(playerKey(request, code) || '') ? json(options) : nameSession(request, options, token(), code, expiresAt);
  }
  const event = await selectEvent(env);
  if (!event.opened) return json({ testing: true, names: testNames });
  return json({ testing: false, names: [] });
}

async function prepareSpinResult(env, player, phase, number, counter, symbolIds, roster) {
  const stored = () => sql(env, 'SELECT result FROM spin_results WHERE participant_id=? AND phase=? AND number=?',
    player.id, phase, number).first();
  if (!roster) {
    const existing = await stored();
    if (existing) return existing.result;
  }
  const faces = phase === 'bonus'
    ? (await (roster || sql(env, 'SELECT id FROM participants WHERE group_code IS ? AND id<>?', player.group_code, player.id).all())).results
    : [];
  const plan = { triggerAt: player.trigger_at, winAt: player.win_at };
  const result = resultFor(phase, number, plan, faces, player.recipient_id, symbolIds);
  const prepared = await sql(env, `INSERT OR IGNORE INTO spin_results (participant_id, phase, number, result)
    SELECT id, ?, ?, ? FROM participants WHERE id=? AND phase=? AND ${counter}=?
    RETURNING result`, phase, number, JSON.stringify(result), player.id, phase, number - 1).first();
  const original = prepared || await stored();
  requireThat(original, 409, 'La partita è avanzata. Aggiorno i rulli.');
  return original.result;
}

async function previewNextSpin(env, player, roster, symbolIds) {
  const { phase } = player;
  if (phase !== 'base' && phase !== 'bonus') return;
  const counter = phase === 'base' ? 'base_count' : 'bonus_count';
  const number = player[counter] + 1;
  try {
    const result = await prepareSpinResult(env, player, phase, number, counter, symbolIds, roster);
    return { phase, number, result: visibleSpin(result, player) };
  } catch (error) {
    // The usual spin endpoint can recover if a second tab advanced the game.
    if (!(error instanceof RequestError) || error.status !== 409) console.error(error);
  }
}

async function game(request, env, action, group, preview) {
  let player = await playerFor(request, env, group?.code);
  const event = group || await selectEvent(env);
  if (!action) return json(await state(env, player, event, preview));
  requireThat(event.opened, 409, 'L’estrazione non è ancora aperta.');
  if (action === 'enter') {
    await sql(env, "UPDATE participants SET phase='bonus' WHERE id=? AND phase='trigger'", player.id).run();
    player = await sql(env, 'SELECT * FROM participants WHERE id=?', player.id).first();
    requireThat(['bonus', 'done'].includes(player.phase), 409, 'Aspetta il tris di Babbi Natale.');
    return json(await state(env, player, event, preview));
  }

  const { phase, number } = await request.json();
  requireThat((phase === 'base' || phase === 'bonus') && Number.isInteger(number) && number > 0,
    400, 'Giro non valido.');
  const counter = phase === 'base' ? 'base_count' : 'bonus_count';
  const nextSpin = player.phase === phase && number === player[counter] + 1;
  if (action === 'prepare') {
    requireThat(nextSpin, 409, 'La partita è avanzata. Aggiorno i rulli.');
    return json({ result: visibleSpin(await prepareSpinResult(env, player, phase, number, counter, groupSymbolIds(group)), player) });
  }
  if (nextSpin) {
    const result = await prepareSpinResult(env, player, phase, number, counter, groupSymbolIds(group));
    const next = phase === 'base' && number === player.trigger_at ? 'trigger'
      : phase === 'bonus' && number === player.win_at ? 'done' : phase;
    const updated = await sql(env, `UPDATE participants SET phase=?, ${counter}=?, last_result=?
      WHERE id=? AND phase=? AND ${counter}=? RETURNING *`, next, number, result, player.id, phase, number - 1).first();
    if (updated) return json({ state: await state(env, updated, event, preview), result: visibleSpin(result, player) });
  }
  player = await sql(env, `SELECT p.*, s.result AS spin_result FROM spin_results AS s
    JOIN participants AS p ON p.id=s.participant_id
    WHERE s.participant_id=? AND s.phase=? AND s.number<=p.${counter} AND s.number=?`, player.id, phase, number).first();
  requireThat(player, 409, 'La partita è avanzata. Aggiorno i rulli.');
  return json({ state: await state(env, player, event, preview), result: visibleSpin(player.spin_result, player) });
}

async function replayGame(request, env, group) {
  const player = await playerFor(request, env, group?.code);
  const event = group || await selectEvent(env);
  requireThat(event.opened && player.phase === 'done', 409, 'Completa la partita per rigiocarla.');
  const [final, { results }] = await Promise.all([
    state(env, player, event),
    sql(env, 'SELECT phase, number, result FROM spin_results WHERE participant_id=? ORDER BY phase, number', player.id).all(),
  ]);
  const rounds = { base: [], bonus: [] };
  for (const { phase, number, result } of results) {
    requireThat(number === rounds[phase].length + 1, 409, 'La registrazione della partita è incompleta.');
    rounds[phase].push(visibleSpin(result, player));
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
  requireThat(photoTypes.has(file.type) && file.size <= 5 * MiB, 400,
    'Scegli una foto JPG, PNG, WebP o AVIF da massimo 5 MB.');
  const key = id + '/' + crypto.randomUUID();
  await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  return key;
}

async function finishPhotoDeletion(env, key) {
  try {
    await env.BUCKET.delete(key);
    await sql(env, 'DELETE FROM photo_deletions WHERE photo_key=?', key).run();
  } catch (error) {
    console.error('Rimozione foto da ritentare:', error.name);
  }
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
    const form = await (await readBoundedBody(request, 5 * MiB + 8192)).formData();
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

  const oldPhoto = existing?.photo_key && (newPhoto || action === 'remove') ? existing.photo_key : null;
  let changed;
  try {
    [changed] = await env.DB.batch([
      statement,
      sql(env, 'UPDATE event SET revision=revision+1 WHERE id=1 AND changes()=1'),
      ...(oldPhoto ? [sql(env, 'INSERT OR IGNORE INTO photo_deletions SELECT ? WHERE changes()=1', oldPhoto)] : []),
    ]);
    requireThat(changed.meta.changes, 409,
      'La modifica non è stata salvata. Aggiorna il pannello. Sono ammessi fino a 60 partecipanti.');
  } catch (error) {
    if (newPhoto) await env.BUCKET.delete(newPhoto);
    throw error;
  }
  if (oldPhoto) await finishPhotoDeletion(env, oldPhoto);
}

async function organizer(request, env, parts) {
  requireOrganizer(request, env);
  const [action, id] = parts;
  if (request.method === 'POST') {
    if (action === 'open') await openDraw(env);
    else if (action === 'settings') {
      const { budget, date } = await request.json();
      validateExchangeDetails(budget, date);
      await sql(env, 'UPDATE event SET budget=?,exchange_date=? WHERE id=1', budget.trim(), date).run();
    } else if (action === 'participant' || (action === 'remove' && id)) {
      await changeParticipant(request, env, action, id);
    } else throw new RequestError(404, 'Operazione non trovata.');
  } else requireThat(!action, 404, 'Operazione non trovata.');
  return json(await organizerState(env));
}

async function removeGroupPortrait(request, env) {
  requireOrganizer(request, env);
  const { code, name } = await request.json();
  requireThat(typeof code === 'string' && groupPattern.test(code) && typeof name === 'string'
    && name.length <= 60 && normalizeName(name), 400, 'Indica codice del gruppo e nome.');
  const player = await sql(env, 'SELECT id, photo_key FROM participants WHERE group_code=? AND nickname_key=?',
    code, normalizeName(name)).first();
  requireThat(player, 404, 'Partecipante non trovato.');
  if (player.photo_key) {
    await env.BUCKET.delete(player.photo_key);
    await sql(env, 'UPDATE participants SET photo_key=NULL WHERE id=? AND group_code=? AND photo_key=?',
      player.id, code, player.photo_key).run();
  }
  return json({ ok: true });
}

async function photo(request, env, id, code) {
  let photoKey;
  if (code) {
    const key = playerKey(request, code);
    requireThat(tokenPattern.test(key || ''), 401, 'Inserisci il tuo nome per giocare.');
    const row = await sql(env, `SELECT player.phase, portrait.photo_key
      FROM participants AS player
      LEFT JOIN participants AS portrait
        ON portrait.id=? AND portrait.group_code=player.group_code AND portrait.id<>player.id
      WHERE player.group_code=? AND player.claim_key=?`, id, code, key).first();
    requireThat(row, 401, 'Inserisci il tuo nome per giocare.');
    requireThat(portraitPhases.has(row.phase), 404, 'Foto non disponibile.');
    photoKey = row.photo_key;
  } else {
    if (playerKey(request)) {
      await playerFor(request, env);
      requireThat((await selectEvent(env)).opened, 404, 'Foto non disponibile.');
    } else requireOrganizer(request, env);
    const row = await sql(env, 'SELECT photo_key FROM participants WHERE id=? AND group_code IS NULL', id).first();
    photoKey = row?.photo_key;
  }
  requireThat(photoKey, 404, 'Foto non disponibile.');
  const object = await env.BUCKET.get(photoKey);
  requireThat(object, 404, 'Foto non disponibile.');
  const type = object.httpMetadata?.contentType;
  requireThat(photoTypes.has(type), 404, 'Formato non disponibile.');
  return new Response(object.body, {
    headers: {
      ...headers,
      'cache-control': 'private, no-store',
      'cross-origin-resource-policy': 'same-origin',
      'content-type': type,
    },
  });
}

async function serveApi(request, env, url) {
  const path = url.pathname;
  requireThat(request.method === 'GET' || request.method === 'POST', 405, 'Metodo non supportato.');
  if (request.method === 'POST') {
    requireThat(request.headers.get('origin') === url.origin, 403, 'Origine della richiesta non valida.');
  }
  if (path === '/api/groups' && request.method === 'POST') return createGroup(request, env);
  const code = url.searchParams.get('gruppo');
  const preview = url.searchParams.get('anticipa') === '1';
  let group;
  if (code !== null) {
    requireThat(groupPattern.test(code), 400, 'Inserisci un codice valido di 10 caratteri.');
    if (path === '/api/game' || path.startsWith('/api/game/') || path.startsWith('/api/photos/')) {
      group = await requireCurrentGroup(env, code);
    }
  }
  const access = /^\/api\/group-access\/(members|issue|redeem)$/.exec(path);
  if (access && request.method === 'POST' && code) {
    return personalAccess(request, env, await requireCurrentGroup(env, code), access[1]);
  }
  if (path === '/api/game/options' && request.method === 'GET') return playerOptions(request, env, group);
  if (path === '/api/game/identify' && request.method === 'POST') return identify(request, env, group, preview);
  if (path === '/api/game/leave' && request.method === 'POST' && !code) return nameSession(request, { ok: true });
  if (path === '/api/game' && request.method === 'GET') return game(request, env, undefined, group, preview);
  if (path === '/api/game/replay' && request.method === 'GET') return replayGame(request, env, group);
  if (['/api/game/spin', '/api/game/enter', '/api/game/prepare'].includes(path) && request.method === 'POST') {
    return game(request, env, path.split('/').pop(), group, preview);
  }
  if (path === '/api/organizer/privacy/photo/remove' && request.method === 'POST') return removeGroupPortrait(request, env);
  if (path === '/api/organizer/privacy/purge' && request.method === 'POST') {
    requireOrganizer(request, env);
    return json({ groups: await purgeExpiredGroups(env) });
  }
  if (path === '/api/organizer' || path.startsWith('/api/organizer/')) {
    return organizer(request, env, path.split('/').slice(3));
  }
  if (request.method === 'GET' && path.startsWith('/api/photos/')) return photo(request, env, path.slice(12), code);
  throw new RequestError(404, 'Pagina non trovata.');
}

function renderPrivacy(env, page) {
  const values = {
    controller: env.PRIVACY_CONTROLLER,
    email: env.PRIVACY_EMAIL,
    basis: env.PRIVACY_BASIS,
    transfers: env.PRIVACY_TRANSFERS,
    retention: 'I nuovi gruppi scadono dopo ' + groupRetentionDays + ' giorni dalla creazione. Alla scadenza l’accesso si chiude. Ritratti, lista e partite scaduti vengono cancellati alla prima esecuzione utile della manutenzione del sito. Per la rimozione dei gruppi creati prima dell’introduzione della scadenza, scrivi al titolare.',
  };
  requireThat(Object.values(values).every(value => typeof value === 'string' && value.trim())
    && /^[^\s@<>":]+@[^\s@<>":]+\.[^\s@<>":]+$/.test(values.email),
  503, 'Informativa privacy non ancora configurata.');
  const escape = value => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  return page.replace(/{{(controller|email|basis|transfers|retention)}}/g, (_, key) => escape(values[key].trim()));
}

function serveAsset(request, path, env, siteBase) {
  requireThat(['GET', 'HEAD'].includes(request.method), 405, 'Metodo non supportato.');
  if (path === '/demo') return new Response(null, { status: 302, headers: { ...headers, location: siteBase || '/' } });
  const privacy = path === '/privacy' || path === '/privacy.html';
  const page = privacy || ['/', '/crea', '/gestisci', '/partecipa', '/gioca', '/organizzatore'].includes(path);
  const mediaName = path.startsWith('/media/') && Object.hasOwn(MEDIA_FILES, path.slice(7)) && MEDIA_FILES[path.slice(7)];
  const file = mediaName || (privacy ? 'privacy.html' : page ? 'index.html' : path.slice(1));
  const asset = Object.hasOwn(ASSETS, file) && ASSETS[file];
  requireThat(asset, 404, 'Pagina non trovata.');
  const type = file.split('.').pop();
  const responseHeaders = { ...headers, 'content-type': types[type], 'cache-control': page ? 'no-store' : 'public,max-age=0,must-revalidate' };
  if (page && !privacy && path !== '/') responseHeaders['x-robots-tag'] = 'noindex, follow';
  if (mediaName || (!page && new URL(request.url).searchParams.get('v') === BUILD_VERSION)) {
    responseHeaders['cache-control'] = 'public,max-age=31536000,immutable';
  }
  if (!page) {
    const etag = ASSET_ETAGS[file];
    responseHeaders.etag = etag;
    const validators = request.headers.get('if-none-match')?.split(',') || [];
    if (validators.some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag)) {
      return new Response(null, { status: 304, headers: responseHeaders });
    }
  }
  if (page) {
    const document = (privacy ? renderPrivacy(env, asset) : asset)
      .replaceAll('{{site_base}}', siteBase)
      .replaceAll('{{sign_in_return}}', encodeURIComponent(siteBase + '/organizzatore'));
    return new Response(request.method === 'HEAD' ? null : document, { headers: responseHeaders });
  }
  if (type === 'mp3') return serveMusic(request, asset, responseHeaders);
  if (request.method === 'HEAD') return new Response(null, { headers: responseHeaders });
  return new Response(['webp', 'woff2', 'jpg'].includes(type) ? decodeBinary(asset) : asset, { headers: responseHeaders });
}

export default {
  async scheduled(_event, env) {
    await purgeExpiredGroups(env);
  },
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const siteBase = url.pathname === secretSantaPath || url.pathname.startsWith(secretSantaPath + '/')
      ? secretSantaPath
      : '';
    if (!siteBase && (url.hostname === 'www.pesji.com' || url.hostname === 'pesji.com')) {
      return new Response(null, { status: 404, headers });
    }
    url.pathname = url.pathname.slice(siteBase.length) || '/';
    if (context?.waitUntil && request.method === 'GET' && url.pathname === '/') {
      const now = Date.now();
      if (now >= nextRetentionSweep) {
        nextRetentionSweep = now + retentionSweepInterval;
        context.waitUntil(purgeExpiredGroups(env, now).catch(error => {
          nextRetentionSweep = 0;
          console.error(error);
        }));
      }
    }
    try {
      if (url.pathname.startsWith('/api/')) return await serveApi(request, env, url);
      return serveAsset(request, url.pathname, env, siteBase);
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status);
      if (error instanceof SyntaxError) return json({ error: 'Dati della richiesta non validi.' }, 400);
      console.error(error);
      return json({ error: 'La slot è momentaneamente occupata. Riprova.' }, 500);
    }
  },
};

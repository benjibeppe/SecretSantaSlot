import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/worker.js';
import { localEnvironment } from '../server/local-env.mjs';
import { MAX_GROUP_SIZE } from '../public/game.js';

function setup(t) {
  const { database, env } = localEnvironment();
  t.after(() => database.close());
  const origin = 'https://test.local';
  const request = (path, data, headers = {}) => worker.fetch(new Request(origin + '/api/' + path, {
    method: data ? 'POST' : 'GET', headers: { origin, 'content-type': 'application/json', ...headers },
    body: data && JSON.stringify(data),
  }), env);
  return { database, env, request };
}
const names = ['Maria', 'Pietro', 'Giulia'];

test('due invii concorrenti restituiscono lo stesso gruppo e sorteggio', async t => {
  const { database, request } = setup(t);
  const headers = { 'idempotency-key': 'a'.repeat(64) };
  const submit = () => request('groups', { names }, headers).then(r => r.json());
  const [a, b] = await Promise.all([submit(), submit()]);
  assert.ok(a.code);
  assert.deepEqual(a, b);
  assert.deepEqual(await submit(), a);
  assert.equal(database.prepare('SELECT count(*) n FROM participants').get().n, 3);
});

test('solo il creatore può riservare e recuperare un nome senza cambiare il regalo', async t => {
  const { request } = setup(t);
  const manager = 'a'.repeat(64);
  const { code } = await (await request('groups', { names }, { 'idempotency-key': manager })).json();
  const api = (path, data, headers) => request(path + '?gruppo=' + code, data, headers);
  const members = await (await api('group-access/members', { manager })).json();
  const { id, name } = members.members[0];
  const issue = async () => (await (await api('group-access/issue', { manager, id })).json()).ticket;
  assert.equal((await api('group-access/issue', { manager: 'b'.repeat(64), id })).status, 403);
  const ticket = await issue();
  const opts = await api('game/options');
  assert.ok(!(await opts.json()).names.includes(name));
  const cookie = opts.headers.get('set-cookie').split(';')[0];
  assert.equal((await api('game/identify', { name }, { cookie })).status, 409);
  const redeem = async ticket => (await api('group-access/redeem', { ticket })).headers.get('set-cookie').split(';')[0];
  const original = await redeem(ticket);
  assert.equal((await api('group-access/redeem', { ticket })).status, 409);
  await api('game/spin', { phase: 'base', number: 1 }, { cookie: original });
  const second = await issue();
  assert.equal((await api('game', null, { cookie: original })).status, 401);
  const restored = await redeem(second);
  const state = await (await api('game', null, { cookie: restored })).json();
  assert.equal(state.name, name);
  assert.equal(state.baseCount, 1);
});

test('limiti di creazione controllati sul server', async t => {
  const { request, database } = setup(t);
  assert.equal((await request('groups', { names: Array.from({length: MAX_GROUP_SIZE + 1}, (_, i) => String(i)) })).status, 400);
  database.prepare('INSERT INTO creation_quota VALUES (?,250)').run(Math.floor(Date.now()/3600000));
  assert.equal((await request('groups', { names })).status, 429);
});

test('una cancellazione foto interrotta resta in coda fino al successivo passaggio', async t => {
  const { env, database } = setup(t);
  database.prepare('INSERT INTO photo_deletions VALUES (?)').run('old');
  await env.BUCKET.put('old', new Uint8Array([0]), { httpMetadata: {} });
  await worker.scheduled(null, env);
  assert.equal(await env.BUCKET.get('old'), undefined);
  assert.equal(database.prepare('SELECT count(*) n FROM photo_deletions').get().n, 0);
});

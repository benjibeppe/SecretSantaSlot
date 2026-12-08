// Run with CHROME_BIN set on platforms where Chrome is installed at a different path.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import './build.mjs';
const { default: worker } = await import('../dist/server/index.js');
import { localEnvironment } from '../server/local-env.mjs';

const { env, database } = localEnvironment();
let release;
let droppedInvite = false;
const received = [];
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + req.headers.host);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const response = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body }), env);
  if (url.pathname.endsWith('/game/spin')) {
    received.push(JSON.parse(body));
    if (received.length === 1) await new Promise(resolve => { release = resolve; });
  }
  if (url.pathname.endsWith('/group-access/redeem') && response.ok && !droppedInvite) {
    droppedInvite = true;
    // A proxy failure after committing the request must not deliver the session cookie.
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Connessione interrotta. Riprova.' }));
    return;
  }
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const profile = await mkdtemp(join(tmpdir(), 'santa-spin-browser-'));
const chrome = spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--mute-audio', '--no-first-run', '--disable-background-networking',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
], { stdio: 'ignore' });
let socket;
async function until(check, label) {
  for (let i = 0; i < 160; i++) {
    const value = await check();
    if (value) return value;
    await delay(50);
  }
  throw new Error('Tempo scaduto — ' + label);
}
try {
  const port = await until(async () => (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0], 'Chrome');
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
  let id = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
  };
  async function send(method, params) {
    const number = ++id;
    const pending = new Promise(resolve => waiting.set(number, resolve));
    socket.send(JSON.stringify({ id: number, method, params }));
    const response = await pending;
    if (response.error) throw Error(response.error.message);
    return response.result;
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  }
  const created = await fetch(origin + '/api/groups', {method: 'POST', headers: {origin}, body: JSON.stringify({names: ['Ada','Luigi','Lia']})});
  const { code } = await created.json();
  const key = 'f'.repeat(64);
  const player = database.prepare('SELECT id FROM participants WHERE group_code=? LIMIT 1').get(code);
  database.prepare('UPDATE participants SET claim_key=?, trigger_at=20, win_at=10 WHERE id=?').run(key, player.id);
  const board = [['rum','birra','vino'], ['cola','birra','svapo'], ['vino','birra','rum']];
  database.prepare('INSERT INTO spin_results VALUES (?,?,?,?)').run(player.id,'base',1,JSON.stringify({phase:'base',board,cells:['birra','birra','birra'],payouts:[1]}));
  await send('Network.setCookie', {url:origin, name:'secret_santa_player_'+code, value:key});
  const count = phase => database.prepare('SELECT base_count, bonus_count FROM participants WHERE id=?').get(player.id)[phase+'_count'];
  async function enter() {
    await send('Page.navigate', {url:origin+'/partecipa?anteprima-silenziosa=1&codice='+code});
    await until(() => evaluate("document.querySelector('#join-group') && !document.querySelector('#startup-join').hidden"), 'ingresso');
    await evaluate("document.querySelector('#group-join-submit').click()");
    await until(() => evaluate("document.querySelector('#startup').hidden && !document.querySelector('#play').disabled"), 'slot pronta');
  }
  const spinStop = "document.querySelector('#play').click(); document.querySelector('#play').click()";
  await enter();
  await evaluate(spinStop);
  await until(() => evaluate("document.querySelectorAll('.paid-tile').length===3 && document.querySelector('#payout-lines').childElementCount>0"), 'linea prima della conferma');
  assert.equal(count('base'),1);
  assert.equal(await evaluate("document.querySelector('#credit-balance').textContent"), '195');
  await evaluate(spinStop);
  release();
  await until(() => received.length===2 && count('base')===2, 'giro successivo in coda');
  await until(() => evaluate("!document.querySelector('#play').disabled && !document.querySelector('#reels').hasAttribute('aria-busy')"), 'arresto secondo giro');
  assert.equal(await evaluate("document.querySelector('#credit-balance').textContent"), '190');
  const trigger = {phase:'base', cells:Array(3).fill('campanello'),
    board:[['campanello','vino','rum'],['vino','campanello','birra'],['rum','cola','campanello']], payouts:[]};
  database.prepare("UPDATE participants SET phase='trigger', last_result=? WHERE id=?").run(JSON.stringify(trigger), player.id);
  await enter();
  await evaluate("document.querySelector('#play').click()");
  await until(() => evaluate("document.querySelectorAll('.transition-santa').length===3"), 'tre Babbi in transizione');
  await until(() => evaluate("document.querySelector('.cabinet.bonus') && !document.querySelector('#play').disabled && document.querySelector('#bonus-transition').hidden"), 'bonus pronto');
  await evaluate(spinStop);
  await until(() => count('bonus')===1 && evaluate("!document.querySelector('#reels').hasAttribute('aria-busy')"), 'stop bonus');
  assert.deepEqual(received, [{phase:'base',number:1},{phase:'base',number:2},{phase:'bonus',number:1}]);
  assert.equal(await evaluate("document.querySelector('#credit-balance').textContent"), '185');
  await send('Page.navigate', {url: origin + '/crea?anteprima-silenziosa=1'});
  await until(() => evaluate("document.querySelector('#group-names input') && !document.querySelector('#startup-create').inert"), 'creazione lista');
  for (const name of ['Anna', 'Bea', 'Carlo']) {
    await evaluate(`(() => {
      const field = [...document.querySelectorAll('#group-names input')].at(-1);
      field.value = ${JSON.stringify(name)};
      field.dispatchEvent(new Event('input', {bubbles:true}));
    })()`);
  }
  await evaluate("document.querySelector('#group-create-submit').click()");
  await until(() => evaluate("!document.querySelector('#group-created').hidden"), 'creazione con Classico');
  const management = await evaluate("document.querySelector('#manager-url').textContent");
  const publicInvite = await evaluate("document.querySelector('#group-invite-link').textContent");
  assert.equal(await evaluate("document.querySelector('#copy-group-link span').textContent"), 'Invito per il gruppo');
  assert.equal(await evaluate("document.querySelector('#copy-manager span').textContent"), 'Gestione del gruppo · Solo per te');
  assert.equal(await evaluate("document.querySelector('#group-invite-link').hidden && document.querySelector('#manager-url').hidden"), true);
  await evaluate("Object.defineProperty(navigator, 'clipboard', {value:{writeText: async text => {window.copiedInvite=text}}}); document.querySelector('#copy-group-link').click()");
  await until(() => evaluate("!!window.copiedInvite"), 'copia dal campo invito');
  assert.equal(await evaluate('window.copiedInvite'), publicInvite);
  await evaluate("window.copiedInvite = ''; document.querySelector('#enter-created-group').click()");
  await until(() => evaluate("document.querySelector('#invite-toast').textContent === 'Link d’invito copiato' && document.querySelector('#join-copy-note').hidden"), 'copia al clic su Partecipa');
  assert.equal(await evaluate('window.copiedInvite'), publicInvite);
  await until(() => evaluate("!document.querySelector('#invite-toast').textContent"), 'chiusura automatica del toast');
  assert.ok(management.includes('/gestisci?codice='));
  await send('Page.navigate', { url: management });
  await until(() => evaluate("document.querySelector('#create-title').textContent === 'Gestisci gli accessi' && !document.querySelector('#startup-create').inert"), 'gestione privata');
  assert.equal(await evaluate("document.querySelector('#private-invites').open"), false);
  assert.equal(await evaluate("document.querySelector('#group-progress').open"), false);
  await until(() => evaluate("document.querySelector('#group-created-count').textContent === '3 partecipanti'"), 'conteggio prima di aprire le sezioni');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
  const palette = await evaluate(`Array.from(document.querySelectorAll('#group-created .group-copy-field.startup-secondary'), button => {
    const {backgroundColor, borderTopColor, color} = getComputedStyle(button);
    return [backgroundColor, borderTopColor, color].join(' ');
  })`);
  assert.equal(palette.length, 2);
  assert.equal(new Set(palette).size, 1, 'Palette comune ai due link di copia');
  const corners = await evaluate(`Array.from(document.querySelectorAll('.management-section'), panel => {
    const frame = getComputedStyle(panel);
    return [frame.borderTopLeftRadius, frame.borderBottomRightRadius, getComputedStyle(panel.querySelector('summary')).backgroundColor];
  })`);
  assert.deepEqual(corners, Array.from({length: 2}, () => ['12px', '12px', 'rgba(0, 0, 0, 0)']));
  assert.equal(await evaluate("document.querySelector('#copy-manager').classList.contains('group-copy-field')"), true);
  await evaluate("Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText: async url => {window.copiedManager=url}}}); document.querySelector('#copy-manager').click()");
  await until(() => evaluate("document.querySelector('#invite-toast').textContent === 'Link di gestione copiato'"), 'toast gestione');
  assert.equal(await evaluate('window.copiedManager'), management);
  await evaluate("document.querySelector('#group-progress summary').click()");
  await until(() => evaluate("document.querySelectorAll('#group-progress-list [data-progress=new]').length===3 && !document.querySelector('#refresh-members').disabled"), 'avanzamento separato');
  assert.equal(await evaluate("document.querySelector('#private-invites').open"), false);
  await evaluate("document.querySelector('#refresh-members').click()");
  await until(() => evaluate("!document.querySelector('#refresh-members').disabled"), 'aggiorna avanzamento');
  await evaluate("document.querySelector('#group-progress summary').click(); document.querySelector('#private-invites summary').click()");
  await until(() => evaluate("!document.querySelector('#access-member').disabled"), 'accessi aperti');
  await evaluate("document.querySelector('#access-member').click()");
  assert.equal(await evaluate("document.querySelector('#access-member').getAttribute('aria-expanded')"), 'true');
  await evaluate("document.querySelectorAll('#access-options button')[1].click()");
  assert.equal(await evaluate("document.querySelector('#access-name').textContent"), 'Bea');
  assert.equal(await evaluate("document.querySelector('#access-panel').hidden"), true);
  await evaluate(`Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{
    write: async ([item]) => { window.copiedTicket = await (await item.getType('text/plain')).text(); }
  }}); document.querySelector('#issue-ticket').click()`);
  await until(() => evaluate("document.querySelector('#invite-toast').textContent === 'Invito personale copiato' && !document.querySelector('#issue-ticket').disabled"), 'copia automatica');
  const copied = await evaluate('window.copiedTicket');
  assert.match(copied, /#invito=[a-f0-9]{64}$/);
  assert.equal(await evaluate("document.querySelector('#ticket-url').hidden"), true);
  await evaluate(`navigator.clipboard.write = async () => { throw Error('Copia bloccata'); };
    document.querySelector('#issue-ticket').click()`);
  await until(() => evaluate("!document.querySelector('#ticket-url').hidden"), 'copia manuale');
  const ticket = await evaluate("document.querySelector('#ticket-url').value");
  assert.notEqual(ticket, copied);
  await send('Page.navigate', { url: ticket });
  await until(() => evaluate("document.querySelector('#startup-join') && !document.querySelector('#startup-join').hidden"), 'invito aperto');
  await evaluate("document.querySelector('#group-join-submit').click()");
  await until(() => evaluate("!document.querySelector('#group-join-error').hidden"), 'risposta riscatto persa');
  assert.equal(droppedInvite, true);
  await evaluate("document.querySelector('#group-join-submit').click()");
  await until(() => evaluate("document.querySelector('#startup').hidden && !document.querySelector('#play').disabled && !document.querySelector('#play').hidden"), 'accesso personale');
  console.log('OK: Spin/Stop, conteggio iniziale, rigenerazione diretta e riscatto dopo risposta persa.');
} finally {
  release?.();
  socket?.close();
  chrome.kill();
  server.closeAllConnections();
  server.close();
  database.close();
  await delay(300);
  await rm(profile, {recursive:true,force:true,maxRetries:4});
}

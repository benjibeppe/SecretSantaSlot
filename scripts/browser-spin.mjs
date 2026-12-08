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
  await evaluate("Object.defineProperty(navigator, 'clipboard', {value:{writeText: async text => {window.copiedInvite=text}}}); document.querySelector('#enter-created-group').click()");
  await until(() => evaluate("document.querySelector('#invite-toast').textContent === 'Link d’invito copiato' && document.querySelector('#join-copy-note').hidden"), 'copia al clic su Partecipa');
  assert.equal(await evaluate('window.copiedInvite'), publicInvite);
  await until(() => evaluate("!document.querySelector('#invite-toast').textContent"), 'chiusura automatica del toast');
  assert.ok(management.includes('/gestisci?codice='));
  await send('Page.navigate', { url: management });
  await until(() => evaluate("document.querySelectorAll('#access-options [role=option]').length===3"), 'gestione privata');
  await evaluate("document.querySelector('#access-member').click()");
  assert.equal(await evaluate("document.querySelector('#access-member').getAttribute('aria-expanded')"), 'true');
  await evaluate("document.querySelectorAll('#access-options button')[1].click()");
  assert.equal(await evaluate("document.querySelector('#access-name').textContent"), 'Bea');
  assert.equal(await evaluate("document.querySelector('#access-panel').hidden"), true);
  await evaluate("document.querySelector('#issue-ticket').click()");
  await until(() => evaluate("!document.querySelector('#copy-ticket').hidden"), 'invito personale');
  const ticket = await evaluate("document.querySelector('#ticket-url').textContent");
  await send('Page.navigate', { url: ticket });
  await until(() => evaluate("document.querySelector('#startup-join') && !document.querySelector('#startup-join').hidden"), 'invito aperto');
  await evaluate("document.querySelector('#group-join-submit').click()");
  await until(() => evaluate("document.querySelector('#startup').hidden && !document.querySelector('#play').disabled && !document.querySelector('#play').hidden"), 'accesso personale');
  console.log('OK: Spin/Stop normale e bonus, linea con conferma ritardata e nuovo giro in coda.');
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

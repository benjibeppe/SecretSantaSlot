import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { localEnvironment } from '../server/local-env.mjs';

await import('./build.mjs');
const { default: worker } = await import('../dist/server/index.js');
const { env } = localEnvironment('.local');
const port = Number(process.env.PRATELLO_PORT || 4173);
const hostname = '127.0.0.1';
createServer(async (req, res) => {
  const requestUrl = 'http://' + (req.headers.host || hostname) + req.url;
  const headers = new Headers(req.headers);
  headers.delete('oai-authenticated-user-id');
  headers.delete('oai-authenticated-user-email');
  if (process.env.PRATELLO_LOCAL_ADMIN === '1') {
    headers.set('oai-authenticated-user-id', 'local-organizer');
    headers.set('oai-authenticated-user-email', env.ORGANIZER_EMAIL);
  }
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
  const request = new Request(requestUrl, { method: req.method, headers, body, duplex: 'half' });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) Readable.fromWeb(response.body).pipe(res);
  else res.end();
}).listen(port, hostname, () => console.log('Anteprima locale su http://' + hostname + ':' + port));

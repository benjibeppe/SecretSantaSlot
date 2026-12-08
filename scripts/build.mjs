import { readFile, readdir, writeFile, mkdir, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const assets = {};
const etags = {};
for (const name of await readdir('public')) {
  const bytes = await readFile('public/' + name);
  assets[name] = bytes.toString(/\.(webp|woff2|mp3)$/.test(name) ? 'base64' : 'utf8');
  etags[name] = '"' + createHash('sha256').update(bytes).digest('hex') + '"';
}
const withoutImports = source => source.replace(/^import .*\n/gm, '');
const worker = withoutImports(await readFile('server/worker.js', 'utf8'));
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true });
await writeFile('dist/server/index.js',
  'const ASSETS = ' + JSON.stringify(assets) + ';\n' +
  'const ASSET_ETAGS = ' + JSON.stringify(etags) + ';\n' +
  assets['game.js'] + '\n' + withoutImports(assets['symbol-catalog.js']) + '\n' + worker);

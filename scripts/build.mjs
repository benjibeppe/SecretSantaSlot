import { readFile, readdir, writeFile, mkdir, cp } from 'node:fs/promises';

const assets = {};
for (const name of await readdir('public')) {
  const bytes = await readFile('public/' + name);
  assets[name] = bytes.toString(/\.(webp|woff2|mp3)$/.test(name) ? 'base64' : 'utf8');
}
const worker = (await readFile('server/worker.js', 'utf8')).replace(/^import .*\n/, '');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true });
await writeFile('dist/server/index.js', 'const ASSETS = ' + JSON.stringify(assets) + ';\n' + assets['game.js'] + '\n' + worker);

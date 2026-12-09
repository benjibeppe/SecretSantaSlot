import { readFile, readdir, writeFile, mkdir, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const assets = {};
const etags = {};
const media = {};
const directory = 'dist/client/secretsantaslot/media';
await mkdir(directory, { recursive: true });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
for (const name of await readdir('public')) {
  const bytes = await readFile('public/' + name);
  if (/\.(webp|woff2|mp3|svg)$/.test(name)) {
    const versioned = name.replace(/(\.[^.]+)$/, '.' + hash(bytes).slice(0, 16) + '$1');
    media[name] = versioned;
    await writeFile(directory + '/' + versioned, bytes);
  }
  assets[name] = bytes.toString(/\.(webp|woff2|mp3|jpg)$/.test(name) ? 'base64' : 'utf8');
}
await writeFile(directory + '/manifest.json', JSON.stringify(media));
const mediaPath = name => '/secretsantaslot/media/' + media[name];
for (const name of ['style.css', 'audio.js', 'symbol-catalog.js']) {
  assets[name] = assets[name].replace(/\.\/([\w-]+\.(?:webp|mp3|svg))(?:\?v=[\w-]+)?/g, (_, file) => mediaPath(file));
}
const sheets = Object.fromEntries(Object.keys(media).filter(name => name.startsWith('pacchetto-'))
  .map(name => [name.slice(10,-5), mediaPath(name)]));
assets['symbol-catalog.js'] = assets['symbol-catalog.js'].replace(
  "'./pacchetto-' + sheet + '.webp?v=ricerca-simboli'", 'sheetUrls[sheet]',
) + '\nconst sheetUrls = ' + JSON.stringify(sheets) + ';\n';

// Version the import graph too, so old tabs never cache new code under old URLs.
const version = hash(Object.entries(assets).filter(([name]) => /\.(js|css)$/.test(name))
  .map(([, source]) => source).join('\n')).slice(0, 16);
for (const [file, source] of Object.entries(assets)) {
  if (/\.(html|js)$/.test(file)) {
    assets[file] = source.replace(/((?:\.\/|\{\{site_base\}\}\/)[\w-]+\.(?:js|css))(?:\?v=[\w-]+)?/g, '$1?v=' + version);
  }
  etags[file] = '"' + hash(assets[file]) + '"';
}
const withoutImports = source => source.replace(/^import .*\n/gm, '');
const worker = withoutImports(await readFile('server/worker.js', 'utf8'));
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true });
await writeFile('dist/server/index.js',
  'const ASSETS = ' + JSON.stringify(assets) + ';\n' +
  'const MEDIA_FILES = ' + JSON.stringify(Object.fromEntries(Object.entries(media).map(([name, path]) => [path, name]))) + ';\n' +
  'const BUILD_VERSION = ' + JSON.stringify(version) + ';\n' +
  'const ASSET_ETAGS = ' + JSON.stringify(etags) + ';\n' +
  assets['game.js'] + '\n' + withoutImports(assets['symbol-catalog.js']) + '\n' + worker);

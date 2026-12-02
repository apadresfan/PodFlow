// Guard against the stale-version bugs fixed in 4.0.28:
// - the on-page badge in index.html is the single source of truth for the app version;
// - the package.json files must agree with it;
// - app.js must derive its version (APP_VERSION) and find its shell cache dynamically,
//   never hardcode a version number or cache name again.
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = name => readFile(path.join(root, name), 'utf8');
const fail = msg => { console.error('check-versions: ' + msg); process.exitCode = 1; };

const html = await read('index.html');
const badge = html.match(/aria-label="Version ([0-9]+\.[0-9]+\.[0-9]+)"/)?.[1];
if (!badge) fail('could not find the version badge in index.html');
else {
  for (const name of ['package.json', 'native/package.json']) {
    const pkg = JSON.parse(await read(name));
    if (pkg.version !== badge) fail(`${name} version ${pkg.version} does not match the index.html badge ${badge}`);
  }
}

const app = await read('app.js');
if (/Detection engine: [0-9]/.test(app)) fail('app.js hardcodes a diagnostics version; use APP_VERSION');
if (/podflow-shell-v[0-9]+/.test(app)) fail('app.js hardcodes a shell cache name; find the podflow-shell-* cache dynamically');
if (/app\.js\?v=[0-9]+/.test(app)) fail('app.js hardcodes a versioned app.js URL; read the loaded script URL from the document');
if (!app.includes('APP_VERSION')) fail('app.js no longer defines APP_VERSION from the badge');

const sw = await read('sw.js');
if (!/podflow-shell-v[0-9]+/.test(sw)) fail('sw.js is missing its podflow-shell-v<N> cache name');

if (!process.exitCode) console.log(`check-versions: all version references agree on ${badge}`);

// Page caching and on-demand loading (0.94): browsers keep CORE's code until the next build, pages
// are never kept, an open page from an older build reloads rather than mix builds, and each module's
// screens load when they are opened.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildIdOf, splitVersioned, versionPage, importMapOf, importMapHash, etagOf, notModified, YEAR } from '../server/static-cache.js';
import { compareVersions } from '../shared/versions.js';
import { compareVersions as fromDevlog } from '../shared/devlog.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ----- A real server on a free port -----
const children = [];
after(() => children.forEach((c) => c.kill()));
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
let server;
async function start() {
  if (server) return server;
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ltdc-cache-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DB_FILE: path.join(dir, 'db.json'), RATE_LIMITS: 'off', OPEN_BROWSER: '' }, stdio: 'ignore' });
  children.push(child);
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/auth/status`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  server = { port, url: `http://127.0.0.1:${port}` };
  return server;
}
function raw(port, p, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}
const buildOf = (html) => /src="\/v\/([0-9a-f]+)\/js\/app\.js"/.exec(html)?.[1];

test('the page names this build\'s code, with an import map its policy allows, and is never kept', async () => {
  const s = await start();
  const page = await raw(s.port, '/');
  assert.equal(page.status, 200);
  assert.equal(page.headers['cache-control'], 'no-store');
  const build = buildOf(page.body);
  assert.match(build || '', /^[0-9a-f]{12}$/);
  assert.equal(build, buildIdOf(ROOT));
  assert.match(page.body, new RegExp(`href="/v/${build}/css/styles\\.css"`));
  const map = /<script type="importmap">([^<]+)<\/script>/.exec(page.body)?.[1];
  assert.deepEqual(JSON.parse(map), { imports: { '/js/': `/v/${build}/js/`, '/shared/': `/v/${build}/shared/` } });
  // The map comes before the first module script, and the page's policy allows it by its hash.
  assert.ok(page.body.indexOf('type="importmap"') < page.body.indexOf('type="module"'));
  const hash = `'sha256-${createHash('sha256').update(map).digest('base64')}'`;
  assert.ok(page.headers['content-security-policy'].includes(hash));
  // The other pages too.
  for (const p of ['/help/', '/support', '/event/sample', '/chat/']) {
    const other = await raw(s.port, p);
    assert.equal(other.status, 200, p);
    assert.equal(other.headers['cache-control'], 'no-store', p);
    assert.ok(!/src="\/js\//.test(other.body), `${p} names an unversioned script`);
    assert.ok(other.headers['content-security-policy'].includes(hash), p);
  }
  assert.equal((await raw(s.port, '/api/build')).body, JSON.stringify({ build }));
});

test('this build\'s code is kept a year; plain addresses are checked and answer 304 when unchanged', async () => {
  const s = await start();
  const build = buildOf((await raw(s.port, '/')).body);
  for (const p of ['/js/app.js', '/js/views/crm.js', '/css/styles.css', '/shared/versions.js', '/fonts/DMSans-Regular.ttf']) {
    const r = await raw(s.port, `/v/${build}${p}`);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['cache-control'], YEAR, p);
    if (p.endsWith('.js')) assert.equal(r.body, read(p.startsWith('/shared/') ? p.slice(1) : `public${p}`), p);
  }
  const plain = await raw(s.port, '/js/app.js');
  assert.equal(plain.status, 200);
  assert.equal(plain.headers['cache-control'], 'no-cache');
  assert.ok(plain.headers.etag);
  const again = await raw(s.port, '/js/app.js', { 'If-None-Match': plain.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body, '');
  // A compressing proxy may hand the browser a weak or suffixed tag: still the same file.
  assert.equal((await raw(s.port, '/js/app.js', { 'If-None-Match': `W/${plain.headers.etag.replace(/"$/, '-gzip"')}` })).status, 304);
  assert.equal((await raw(s.port, '/js/app.js', { 'If-None-Match': '"something-else"' })).status, 200);
  // The API is never kept.
  assert.equal((await raw(s.port, '/api/auth/status')).headers['cache-control'], 'no-store');
});

test('an older build\'s code is refused (the open page reloads), its fonts are not; no way out of the folders', async () => {
  const s = await start();
  const build = buildOf((await raw(s.port, '/')).body);
  const other = build === '000000000000' ? '111111111111' : '000000000000';
  for (const p of ['/js/app.js', '/css/styles.css', '/shared/versions.js']) assert.equal((await raw(s.port, `/v/${other}${p}`)).status, 404, p);
  const font = await raw(s.port, `/v/${other}/fonts/DMSans-Regular.ttf`);
  assert.equal(font.status, 200);
  assert.equal(font.headers['cache-control'], 'no-cache');
  // Only files: never a page, nothing outside public/ and shared/.
  for (const p of [`/v/${build}/index.html`, `/v/${build}/private/x.html`, `/v/${build}/js/nope.js`, `/v/${build}/server.js`, `/v/${build}/data/db.json`]) {
    assert.equal((await raw(s.port, p)).status, 404, p);
  }
  for (const p of [`/v/${build}/js/%2e%2e/%2e%2e/server.js`, `/v/${build}/shared/..%2f..%2fserver.js`, `/v/${build}/js/%2e%2e/%2e%2e/data/db.json`]) {
    const r = await raw(s.port, p);
    assert.ok(!r.body.includes('createServer') && !r.body.includes('"users"'), p);
  }
});

test('the helpers: build id, addresses, the page rewrite, tags', () => {
  assert.equal(buildIdOf(ROOT), buildIdOf(ROOT));
  // The id follows the files: a copy with one changed script has another id.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ltdc-build-'));
  fs.mkdirSync(path.join(tmp, 'public', 'js'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'shared'));
  fs.writeFileSync(path.join(tmp, 'public', 'js', 'a.js'), 'export const a = 1;');
  const first = buildIdOf(tmp);
  fs.writeFileSync(path.join(tmp, 'public', 'js', 'a.js'), 'export const a = 2;');
  assert.notEqual(buildIdOf(tmp), first);
  // The unlisted private pages are not part of it (they change without a deploy).
  const before = buildIdOf(tmp);
  fs.mkdirSync(path.join(tmp, 'public', 'private'));
  fs.writeFileSync(path.join(tmp, 'public', 'private', 'core-rd-abcdefgh.html'), '<p>x</p>');
  assert.equal(buildIdOf(tmp), before);

  assert.deepEqual(splitVersioned('/v/abc123def456/js/app.js'), { build: 'abc123def456', pathname: '/js/app.js' });
  assert.equal(splitVersioned('/js/app.js'), null);
  assert.equal(splitVersioned('/v/zz/js/app.js'), null);

  const html = '<link rel="stylesheet" href="/css/styles.css" />\n<script src="/js/theme-early.js"></script>\n  <script type="module" src="/js/app.js"></script><img src="/img/x.png">';
  const out = versionPage(html, 'abc123def456');
  assert.match(out, /href="\/v\/abc123def456\/css\/styles\.css"/);
  assert.match(out, /<script src="\/v\/abc123def456\/js\/theme-early\.js">/);
  assert.match(out, /<script type="importmap">\{[^<]+\}<\/script>\n {2}<script type="module" src="\/v\/abc123def456\/js\/app\.js">/);
  assert.match(out, /src="\/img\/x\.png"/, 'pictures keep their plain address');
  assert.equal(versionPage(out, 'abc123def456').match(/importmap/g).length, 1);
  assert.equal(versionPage('<p>no scripts</p>', 'abc123def456'), '<p>no scripts</p>');
  assert.equal(importMapHash('abc123def456'), `'sha256-${createHash('sha256').update(importMapOf('abc123def456')).digest('base64')}'`);

  const tag = etagOf(Buffer.from('x'));
  assert.ok(notModified(tag, tag));
  assert.ok(notModified(`"a", ${tag}`, tag));
  assert.ok(notModified('*', tag));
  assert.ok(!notModified('', tag));
  assert.ok(!notModified('"b"', tag));
});

test('the Dev log count reads the versions only, not the whole log', async () => {
  // The badges, the CORE home and the Admin panel use devlog-seen.js, which never loads shared/devlog.js.
  const seen = read('public/js/devlog-seen.js');
  assert.match(seen, /api\.get\('\/api\/devlog\/versions'\)/);
  assert.doesNotMatch(seen, /shared\/devlog\.js|'\/api\/devlog'\)/);
  for (const f of ['public/js/views/launcher.js', 'public/js/views/admin/dashboard.js', 'public/js/app.js']) {
    assert.match(read(f), /import \{ unseenCount \} from '[./]+devlog-seen\.js';/, f);
    assert.doesNotMatch(read(f), /from '[./]*(views\/)?devlog\.js'/, f);
  }
  // The comparison moved, and is the same.
  assert.equal(fromDevlog, compareVersions);
  assert.ok(compareVersions('0.10.0-alpha', '0.9.9') > 0);
  assert.equal(compareVersions('0.94.0-alpha', '0.94.0'), 0);
  // The server answers the versions, newest first, with the Dev log's permission.
  const api = read('server/devlog.js');
  assert.match(api, /route\('GET', '\/api\/devlog\/versions', 'devlog\.view', \(\) => \(\{ versions: \[\.\.\.log\(\)\.entries\]\.sort\(newestFirst\)\.map\(\(e\) => e\.version\) \}\)\);/);
});

test('each module\'s screens load when opened, not with the first page', () => {
  const app = read('public/js/app.js');
  // No screen is imported up front.
  assert.doesNotMatch(app, /^import .* from '\.\/views\//m);
  const lazy = [...app.matchAll(/^const (load_[\w]+) = \(\) => import\('\.\/views\/([\w/-]+)\.js'\);$/gm)];
  assert.ok(lazy.length >= 40, `${lazy.length} screen modules`);
  for (const [, , mod] of lazy) assert.ok(fs.existsSync(path.join(ROOT, 'public', 'js', 'views', `${mod}.js`)), mod);
  // Every screen named in the routes is a later() of a module that exports it.
  for (const [, name, load, exported] of app.matchAll(/^const (\w+) = later\((load_\w+), '(\w+)'\);$/gm)) {
    const mod = lazy.find((l) => l[1] === load)?.[2];
    assert.ok(mod, `${name}: ${load}`);
    assert.match(read(`public/js/views/${mod}.js`), new RegExp(`export (async )?(function|const) ${exported}\\b`), `${mod}.js exports ${exported}`);
  }
  // A screen that does not load: the page reloads after an update, once; otherwise the page's error.
  assert.match(app, /const later = \(load, name\) => \(\.\.\.args\) => loadView\(load\)\.then\(\(m\) => m\[name\]\(\.\.\.args\)\);/);
  assert.match(app, /if \(BUILD && current && current !== BUILD && tried !== current\) \{/);
  assert.match(app, /sessionStorage\.setItem\(RELOADED, current\);[\s\S]{0,40}location\.reload\(\);/);
  // The server answers its build to anyone (it is a hash of the public files).
  assert.match(read('server.js'), /if \(url\.pathname === '\/api\/build' && req\.method === 'GET'\) return send\(res, 200, \{ build: BUILD \}\);/);
});

test('bug hunt: a screen left before its code arrived never replaces the open page\'s clean-up', () => {
  const app = read('public/js/app.js');
  const at = app.indexOf('const done = await match.view(el, params, query);');
  assert.ok(at > 0, 'the view\'s result is held before it is kept');
  assert.doesNotMatch(app, /cleanup = await match\.view\(/);
  assert.match(app.slice(at, at + 400), /if \(!el\.isConnected\) \{\s+if \(typeof done === 'function'\) done\(\);\s+return;\s+\}\s+cleanup = done;/);
});

test('bug hunt: a sign-in screen that cannot be fetched says so, with Try again', () => {
  const app = read('public/js/app.js');
  const start = app.indexOf('function showAuth(view) {');
  const body = app.slice(start, app.indexOf('\n}\n', start));
  assert.match(body, /Promise\.resolve\(view\(box, \{ onSignedIn: \(\) => boot\(\{ fresh: true \}\), onSignOut: signOut \}\)\)\.catch\(\(err\) => \{/);
  assert.match(body, /CORE didn't load/);
  assert.match(body, /data-auth-retry[\s\S]*location\.reload\(\)/);
});

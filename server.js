import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { createHash } from 'node:crypto';
import { openDb } from './server/db.js';
import { createApi, clientIp } from './server/api.js';
import { installProcessGuards, processCheck } from './server/process-guard.js';
import { baseHeaders, pagePolicy, API_POLICY, crossSite } from './server/security.js';
import { PUBLIC_BODY_BYTES, MAX_FILES as HELPDESK_MAX_FILES } from './server/helpdesk.js';
import { MAX_ATTACHMENT_BYTES } from './shared/leave.js';
import { PDF_LIMITS } from './shared/pdf-studio.js';
import { DIRECT_UPLOAD_BYTES } from './server/tools-pdf.js';
import { DOCS_CHUNK_BYTES } from './server/documents.js';
import { CHAT_FILE_BODY } from './server/chat.js';
import { FileReply, Redirect, errorBody } from './server/util.js';
import { testAuthorityFrom } from './server/sso-accounts.js';
import { buildIdOf, splitVersioned, versionPage, importMapHash, etagOf, notModified, YEAR, CHECK } from './server/static-cache.js';

// CORE_APP_DIR: where public/ and shared/ live (the single .exe unpacks them there).
const ROOT = process.env.CORE_APP_DIR || path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1'; // only reachable from this computer
const LOCAL_ONLY = ['127.0.0.1', 'localhost', '::1'].includes(HOST);
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS || '').split(',').filter(Boolean);
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');

const db = openDb(DB_FILE);
// Rate limits are on; RATE_LIMITS=off only for scripted runs such as the guide screenshots.
// SSO_TEST_AUTHORITY: a fake identity provider on this computer (http://127.0.0.1:… or localhost), for
// the browser checks only (scripts/journeys.mjs, test/support/fake-oidc.js): a Keycloak Issuer URL may
// then be at that one plain-HTTP address. Used only with NODE_ENV=test and never with COOKIE_SECURE=1
// (server/sso-accounts.js testAuthorityFrom); otherwise ignored.
const testAuthority = testAuthorityFrom(process.env);
const api = createApi(db, { rateLimits: process.env.RATE_LIMITS !== 'off', ...(testAuthority ? { keycloak: { allowHttpOrigin: testAuthority } } : {}) });
// This build's id (0.94, page caching: server/static-cache.js): in the addresses of the code a page
// loads, so browsers keep it until the next build.
const BUILD = buildIdOf(ROOT);
// The Content-Security-Policy for CORE's pages, with the hashes of their small inline scripts and of
// the import map each page is given.
const PAGE_POLICY = pagePolicy(ROOT).replace("script-src 'self'", `script-src 'self' ${importMapHash(BUILD)}`);
// The sample guest page alone may be framed, and only by CORE itself (Generate QR, 0.85).
const SAMPLE_POLICY = PAGE_POLICY.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
// HTTPS directly, or through the HTTPS proxy on this computer (Caddy): then browsers are told to stay on HTTPS.
const viaHttps = (req) => Boolean(req.socket?.encrypted) || (/^(127\.|::1$|::ffff:127\.)/.test(req.socket?.remoteAddress || '') && req.headers['x-forwarded-proto'] === 'https');

const STATIC_DIRS = { '/shared/': path.join(ROOT, 'shared'), '/': path.join(ROOT, 'public') };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };

function send(res, status, body, type = 'application/json', headers = {}) {
  const textual = /^text\/|json|javascript|svg/.test(type);
  // Every answer carries the security headers; CORE's pages get the page policy, data the strictest.
  const policy = type === 'text/html' ? (headers['X-Robots-Tag'] ? {} : { 'Content-Security-Policy': PAGE_POLICY }) : type === 'application/json' ? { 'Content-Security-Policy': API_POLICY } : {};
  res.writeHead(status, { ...baseHeaders({ https: res.viaHttps }), ...policy, 'Content-Type': textual ? `${type}; charset=utf-8` : type, 'Cache-Control': 'no-store', ...headers });
  const payload = type === 'application/json' ? JSON.stringify(body) : body;
  res.coreType = type;
  res.coreBytes = Buffer.isBuffer(payload) ? payload.length : Buffer.byteLength(String(payload ?? ''));
  res.end(payload);
}

function sendFile(res, file, headers = {}) {
  const done = () => { if (file.remove) fs.rm(file.path, { force: true }, () => {}); };
  let size = file.size;
  try {
    size = fs.statSync(file.path).size;
  } catch {
    done();
    return send(res, 500, { error: 'Something went wrong.' });
  }
  res.writeHead(200, { ...baseHeaders({ https: res.viaHttps }), 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', ...headers, 'Content-Length': size });
  res.coreType = headers['Content-Type'] || 'application/octet-stream';
  res.coreBytes = size;
  const stream = fs.createReadStream(file.path);
  stream.on('error', () => res.destroy());
  res.on('close', done);
  stream.pipe(res);
}

// Admin panel → Security monitor (0.34): each answer, once sent, is counted: its route template
// (never the address with its ids or query), status, time, size and whether it was refused. The
// health check is left out, as uptime checkers call it all day.
function observe(req, res, startedAt) {
  try {
    const p = (req.url || '').split('?')[0];
    if (p === '/api/public/health') return;
    const isApi = p.startsWith('/api/');
    api.monitor.observe({
      method: req.method, route: req.coreRoute, path: p,
      kind: isApi ? 'api' : res.coreType === 'text/html' ? 'page' : 'file',
      status: res.statusCode, ms: Number(process.hrtime.bigint() - startedAt) / 1e6, out: res.coreBytes || 0,
      https: res.viaHttps, userId: req.coreUser, ip: clientIp(req), signal: res.coreSignal,
      held: req.coreRoute === '/api/me/chat/wait', // a request that waits on purpose (chat, 0.77): not counted as slow
    });
  } catch (err) {
    console.error('Security monitor:', err.message);
  }
}

// How much of a request is read (uploads arrive as base64 inside the JSON). Signed in (VAPT 0.33:
// by route, so nobody can make the server hold 50 MB at a time with any request): a backup or
// settings file 50 MB; a service desk ticket or reply with up to 5 files of 5 MB, what those need;
// anything else (one file at a time) 12 MB. Not signed in: 1 MB, or what the public support form
// can need with its files.
const MB = 1024 * 1024;
// An event guest page check is a surname and four digits or an email: about 1 KB is plenty.
const EVENT_VERIFY_BYTES = 1024;
const HELPDESK_BODY_BYTES = HELPDESK_MAX_FILES * Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4 + MB;
function bodyLimit(req, url) {
  const p = url.pathname;
  // A file sent in through a document upload link comes in pieces of 4 MB, like any other.
  if (!api.signedIn(req) && /^\/api\/public\/share\/[^/]+\/uploads\/[^/]+$/.test(p)) return Math.ceil(DOCS_CHUNK_BYTES / 3) * 4 + 64 * 1024;
  if (!api.signedIn(req)) return p.startsWith('/api/public/') ? PUBLIC_BODY_BYTES : MB;
  if (p === '/api/admin/import' || p.startsWith('/api/admin/config/import')) return 50 * MB;
  if (p.startsWith('/api/helpdesk/')) return HELPDESK_BODY_BYTES;
  // PDF Studio (0.64): one file of up to 25 MB, as base64 inside the JSON; larger files (0.66) in
  // pieces of PDF_LIMITS.chunkBytes, one request each.
  if (p === '/api/tools/pdf/sources' || p === '/api/tools/pdf/verify') return Math.ceil(DIRECT_UPLOAD_BYTES / 3) * 4 + MB;
  if (/^\/api\/tools\/pdf\/uploads\/[^/]+$/.test(p)) return Math.ceil(PDF_LIMITS.chunkBytes / 3) * 4 + 64 * 1024;
  // Documents (0.67): pieces of 4 MB.
  if (/^\/api\/docs\/uploads\/[^/]+$/.test(p)) return Math.ceil(DOCS_CHUNK_BYTES / 3) * 4 + 64 * 1024;
  // Chat (0.77): one file of up to 10 MB, as base64 inside the JSON.
  if (/^\/api\/me\/chat\/[^/]+\/files$/.test(p)) return CHAT_FILE_BODY;
  // The export carries the page editor's pictures and signatures (2 MB each at most).
  if (p === '/api/tools/pdf/export') return 30 * MB;
  return 12 * MB;
}

// A request that says it is too large is refused before any of it is read; one that turns out
// too large is refused at that point, and the rest is never read.
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => reject(Object.assign(new Error('Request too large.'), { status: 413 }));
    if (Number(req.headers['content-length']) > limit) return tooLarge();
    const chunks = [];
    let size = 0;
    const onData = (chunk) => {
      size += chunk.length;
      if (size <= limit) return chunks.push(chunk);
      req.off('data', onData);
      req.pause();
      tooLarge();
    };
    req.on('data', onData);
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        // Keys no request field is called, which would change how a value turns into text (an object
        // whose toString is not a function cannot be shown at all): dropped (VAPT 0.39, D3-1).
        const body = raw ? JSON.parse(raw, (k, v) => (k === 'toString' || k === 'valueOf' || k === '__proto__' ? undefined : v)) : {};
        // Every endpoint takes a JSON object; null, a number or a string is a bad request.
        if (body === null || typeof body !== 'object') return reject(Object.assign(new Error('Send a JSON object.'), { status: 400, signal: 'bad-json' }));
        resolve(body);
      } catch {
        reject(Object.assign(new Error('Invalid JSON.'), { status: 400, signal: 'bad-json' }));
      }
    });
    req.on('error', reject);
  });
}

// Unlisted pages (public/private/<slug>.html) are served at /<slug>, linked from nowhere and
// kept out of search engines. Only slugs that look like core-rd-<random> are matched.
const NO_INDEX = { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' };
// VAPT 0.39 (B3-2): they get a Content-Security-Policy of their own, as strict as their content
// allows (their inline scripts by hash; Google Fonts for the pages that use it; no framing), and an
// address that looks like one but is not answers 404, so a guess cannot be told from a miss by headers.
const privatePolicy = new Map();
function policyFor(file, body) {
  const stamp = fs.statSync(file).mtimeMs;
  const known = privatePolicy.get(file);
  if (known?.stamp === stamp) return known.policy;
  const hashes = [...body.toString('utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const policy = [
    "default-src 'self'", `script-src 'self' ${hashes.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: https:", "media-src 'self' https:", "connect-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  privatePolicy.set(file, { stamp, policy });
  return policy;
}
function servePrivate(url, res) {
  const slug = url.pathname.match(/^\/(core-rd-[a-z0-9]{8,})\/?$/)?.[1];
  if (!slug) return false;
  const file = path.join(ROOT, 'public', 'private', `${slug}.html`);
  if (!fs.existsSync(file)) {
    send(res, 404, 'Not found', 'text/plain', NO_INDEX);
    return true;
  }
  const body = fs.readFileSync(file);
  send(res, 200, body, 'text/html', { ...NO_INDEX, 'Content-Security-Policy': policyFor(file, body) });
  return true;
}

// A file, kept by the browser: a year at this build's address, otherwise checked each time (an
// unchanged one answers 304 without its bytes). Pages are never kept: they name this build's files.
function sendStatic(req, res, file, versioned) {
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  const body = fs.readFileSync(file);
  if (type === 'text/html') return send(res, 200, versionPage(body.toString('utf8'), BUILD), type);
  if (versioned === BUILD) return send(res, 200, body, type, { 'Cache-Control': YEAR });
  const etag = etagOf(body);
  if (notModified(req.headers['if-none-match'], etag)) {
    res.writeHead(304, { ...baseHeaders({ https: res.viaHttps }), ETag: etag, 'Cache-Control': CHECK });
    return res.end();
  }
  return send(res, 200, body, type, { ETag: etag, 'Cache-Control': CHECK });
}

function serveStatic(url, res, req = { headers: {} }) {
  if (url.pathname.startsWith('/private/')) return send(res, 404, 'Not found', 'text/plain');
  // /v/<build>/…: a file at a build's address. Only files, never a page. An older build's code (from
  // a page left open across an update) is refused, so the page reloads rather than mix old and new
  // code (public/js/app.js loadView); its fonts and pictures are the files as they are now.
  const v = splitVersioned(url.pathname);
  if (v) {
    const code = /^\/(js|css|shared)\//.test(v.pathname);
    if (!code && !/^\/(fonts|img)\//.test(v.pathname)) return send(res, 404, 'Not found', 'text/plain');
    if (code && v.build !== BUILD) return send(res, 404, 'Not found', 'text/plain');
    url = new URL(v.pathname, url);
  }
  // A task's link (0.52): /t/LEA-12 opens task LEA-12 in the app (after signing in).
  const taskKey = url.pathname.match(/^\/t\/([A-Za-z0-9-]{3,40})\/?$/)?.[1];
  if (taskKey) return send(res, 302, '', 'text/plain', { Location: `/#/t/${taskKey.toUpperCase()}` });
  if (servePrivate(url, res)) return;
  for (const [prefix, dir] of Object.entries(STATIC_DIRS)) {
    if (!url.pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
    } catch {
      // A path that is not valid percent-encoding, e.g. /% or /%zz.
      return send(res, 400, 'Bad request', 'text/plain');
    }
    const file = path.join(dir, rel);
    if (!file.startsWith(dir + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return sendStatic(req, res, file, v?.build);
    if (v) return send(res, 404, 'Not found', 'text/plain');
    // A folder with its own page, e.g. /help/ (Help & guides).
    const index = path.join(file, 'index.html');
    if (rel.endsWith('/') && fs.existsSync(index)) return send(res, 200, versionPage(fs.readFileSync(index, 'utf8'), BUILD), 'text/html');
    if (fs.existsSync(index) && !rel.endsWith('/')) return send(res, 302, '', 'text/plain', { Location: `${url.pathname}/${url.search}` });
    // /support and /support/t/<token> are the public helpdesk form; everything else is the app.
    // /share/<token>: a document link for someone outside the company (0.67), a page of its own.
    // /event/<code>: an event's guest page (CUSTOM APP, 0.72), standalone, kept out of search engines.
    const eventPage = /^\/event\/[a-z0-9-]{3,60}\/?$/.test(url.pathname);
    const page = url.pathname === '/support' || url.pathname.startsWith('/support/') ? 'support.html' : /^\/share\/[A-Za-z0-9_-]{43}\/?$/.test(url.pathname) ? 'share.html' : eventPage ? 'event.html' : 'index.html';
    // /event/sample (0.85): the guest page with made-up answers (js/event-sample.js runs first and
    // answers its requests in the browser), shown in a frame on Generate QR: CORE's own pages only.
    if (prefix === '/' && /^\/event\/sample\/?$/.test(url.pathname)) {
      const html = fs.readFileSync(path.join(dir, 'event.html'), 'utf8').replace('<script type="module" src="/js/event.js">', '<script type="module" src="/js/event-sample.js"></script>\n  <script type="module" src="/js/event.js">');
      return send(res, 200, versionPage(html, BUILD), 'text/html', { ...NO_INDEX, 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': SAMPLE_POLICY });
    }
    if (prefix === '/') return send(res, 200, versionPage(fs.readFileSync(path.join(dir, page), 'utf8'), BUILD), 'text/html', eventPage ? { ...NO_INDEX, 'Content-Security-Policy': PAGE_POLICY } : {});
    return send(res, 404, 'Not found', 'text/plain');
  }
}

const server = http.createServer(async (req, res) => {
  const startedAt = process.hrtime.bigint();
  res.once('finish', () => observe(req, res, startedAt));
  res.viaHttps = viaHttps(req);
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    return send(res, 400, { error: 'Bad request.' });
  }
  if (!url.pathname.startsWith('/api/')) {
    // Whatever goes wrong while serving a page or a file is an error answer, never a crash.
    try {
      return serveStatic(url, res, req);
    } catch (err) {
      console.error(err);
      if (res.headersSent) return res.destroy();
      return send(res, 500, 'Something went wrong.', 'text/plain');
    }
  }
  // Block other websites from calling this API (DNS rebinding / CSRF): only accept
  // requests addressed to localhost or a plain IP address (e.g. 192.168.1.20 on the office network).
  const hostname = (req.headers.host || '').replace(/:\d+$/, '');
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[');
  if (hostname !== 'localhost' && !isIp && !ALLOWED_HOSTS.includes(hostname)) {
    res.coreSignal = 'wrong-host';
    return send(res, 403, { error: 'Forbidden host.' });
  }
  // The build this server is running (0.94): an open page compares it with its own when part of CORE
  // does not load, and reloads after an update. Public: it is a hash of CORE's public files.
  if (url.pathname === '/api/build' && req.method === 'GET') return send(res, 200, { build: BUILD });
  // An event's guest page check (CUSTOM APP, 0.72): whatever is wrong with the request (not JSON,
  // larger than 1 KB, not readable) gets the same answer as any other failed check, from the API.
  const eventVerify = req.method === 'POST' && /^\/api\/public\/event\/[^/]+\/verify$/.test(url.pathname);
  const isJson = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() === 'application/json';
  // Exactly application/json (with parameters such as charset), not anything that starts with it.
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !isJson && !eventVerify) {
    return send(res, 415, { error: 'Requests must be JSON.' });
  }
  // A change must come from CORE's own pages, never from another site (cross-site request forgery).
  if (req.method !== 'GET' && req.method !== 'HEAD' && crossSite(req)) {
    res.coreSignal = 'cross-site';
    return send(res, 403, { error: 'This request came from another site and was refused.' });
  }
  try {
    let body = {};
    if (eventVerify) {
      body = await readBody(req, EVENT_VERIFY_BYTES).then((b) => (isJson ? b : { __malformed: true }), (err) => {
        if (err.status === 413) res.once('finish', () => req.destroy());
        return { __malformed: true };
      });
    } else if (['POST', 'PUT', 'PATCH'].includes(req.method)) body = await readBody(req, bodyLimit(req, url));
    const { data, headers } = await api(req, url, body);
    // Single sign-on (Keycloak): to the provider's sign-in page, or back into CORE.
    if (data instanceof Redirect) return send(res, 302, '', 'text/plain', { ...headers, Location: data.location });
    // A file on disk (a large PDF export) is streamed from there.
    if (data instanceof FileReply) return sendFile(res, data, headers);
    // A file to download (project attachments) is sent as bytes; everything else as JSON.
    send(res, 200, data, Buffer.isBuffer(data) ? 'application/octet-stream' : 'application/json', headers);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (err.signal) res.coreSignal = err.signal;
    // Too large: answer, then close the connection so the rest of the upload is not received.
    if (status === 413) res.once('finish', () => req.destroy());
    send(res, status, errorBody(err), 'application/json', status === 413 ? { Connection: 'close' } : err.headers || {});
  }
});
// A connection that sends its headers or its request too slowly is closed. Two minutes leaves
// room for the largest uploads on a slow line.
server.headersTimeout = 30 * 1000;
server.requestTimeout = 120 * 1000;

// Errors nobody caught (0.71): a stray promise rejection is logged and CORE keeps serving; an uncaught
// exception is logged, the monitor's minute saved, and CORE exits for systemd to restart it.
const processErrors = installProcessGuards({ beforeExit: () => api.monitor.stop() });
api.monitor.check('process-errors', processCheck(processErrors));

// On Ctrl+C or a service stop, the monitor's last minute is saved before CORE exits.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    api.monitor.stop();
    process.exit(0);
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use. The app may already be running: open http://localhost:${PORT}`);
    console.error('  Or start it on another port, e.g. PORT=3001 (see README).\n');
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`\n  CORE · ERP by Lancaster is running at http://localhost:${PORT}`);
  if (!LOCAL_ONLY) {
    console.log('  Other computers on your network can open it using this computer\'s IP address.');
    // No HTTPS here: COOKIE_SECURE=1 says an HTTPS proxy stands in front (deploy/aws/EC2.md).
    if (process.env.COOKIE_SECURE !== '1') {
      console.warn('\n  WARNING: this connection is plain http, not encrypted. Passwords and sign-in cookies');
      console.warn('  travel unencrypted on the network, where others on it can read them. Use this only on');
      console.warn('  a trusted office network; for anything beyond that, use the HTTPS set-up (deploy/aws/EC2.md).\n');
    }
  }
  console.log(`  Data file: ${DB_FILE}`);
  if (testAuthority) console.warn(`  TEST ONLY: a Keycloak Issuer URL may be the fake identity provider at ${testAuthority} (SSO_TEST_AUTHORITY).`);
  else if (process.env.SSO_TEST_AUTHORITY) console.warn('  SSO_TEST_AUTHORITY is ignored: it is only for the browser checks (NODE_ENV=test, without COOKIE_SECURE=1).');
  console.log('  Press Ctrl+C to stop.\n');
  if (process.env.OPEN_BROWSER) {
    const url = `http://localhost:${PORT}`;
    const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(cmd, () => {});
  }
});

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { exec } from 'node:child_process';
import { openDb } from './server/db.js';
import { loadPasswordKeys } from './server/auth.js';
import { createApi } from './server/api.js';
import { clientIp } from './server/ratelimit.js';
import { etagMatches } from './server/util.js';
import { FileReply } from './server/tools-pdf.js';
import { safeReviver } from './server/validate.js';

// The school's day is Philippine time (Asia/Manila), whatever zone the machine is set to: "today", a wait's
// age and a due date are read on it. A TZ set for the service is kept.
process.env.TZ ||= 'Asia/Manila';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3100; // the ERP uses 3000, so both can run at once
const HOST = process.env.HOST || '127.0.0.1'; // only reachable from this computer
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS || '').split(',').filter(Boolean);
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'db.json');

// The key that encrypts the password hashes: PASSWORD_KEY, or password.key beside the data file.
loadPasswordKeys(path.dirname(DB_FILE));
let db;
try {
  db = openDb(DB_FILE);
} catch (err) {
  if (err.code !== 'DATA_FILE_DAMAGED') throw err;
  console.error(`  ${err.message}`);
  process.exit(1);
}
const api = createApi(db, { sealAtStart: false });

const PUBLIC = path.join(ROOT, 'public');
const STATIC_DIRS = { '/shared/': path.join(ROOT, 'shared'), '/': PUBLIC };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.jpg': 'image/jpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };
// The pages' small inline scripts (the dark-mode switch before first paint) are allowed by their
// exact hash; nothing else inline runs. Frames: ATLAS's own files (PDF previews), YouTube links in
// classes and the clock-in map. Styles stay 'unsafe-inline' for style="" attributes.
const inlineHashes = [...new Set(fs.readdirSync(PUBLIC, { recursive: true }).filter((f) => f.endsWith('.html'))
  .flatMap((f) => [...fs.readFileSync(path.join(PUBLIC, f), 'utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1])))]
  .map((code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${inlineHashes.join(' ')}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self' blob: https://www.youtube-nocookie.com https://www.openstreetmap.org",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN', // ATLAS frames its own PDFs; no other site may frame ATLAS
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': CSP,
  'Permissions-Policy': 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)', // clock-in uses the location
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// An answer the visitor stops reading is dropped after this long without progress, so a slow or
// stalled reader cannot keep a large file (and its memory) on the server.
const RESPONSE_IDLE_MS = Number(process.env.RESPONSE_IDLE_MS) || 60 * 1000;
const dropWhenIdle = (res) => res.setTimeout(RESPONSE_IDLE_MS, () => res.destroy());

function send(res, status, body, type = 'application/json', headers = {}) {
  dropWhenIdle(res);
  const textual = /^text\/|json|javascript|svg/.test(type);
  res.writeHead(status, { 'Content-Type': textual && !headers['Content-Disposition'] ? `${type}; charset=utf-8` : type, 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  const payload = type === 'application/json' ? JSON.stringify(body) : body;
  res.atlasType = type;
  res.atlasBytes = Buffer.isBuffer(payload) ? payload.length : Buffer.byteLength(String(payload ?? ''));
  res.end(payload);
}

// A large file made for the person (a PDF Studio export written to disk): streamed from there, then
// deleted, so it is never held whole in memory.
function sendFileReply(res, file, type = 'application/octet-stream', headers = {}) {
  const size = file.size || fs.statSync(file.path).size;
  dropWhenIdle(res);
  res.writeHead(200, { 'Cache-Control': 'no-store', ...SECURITY_HEADERS, 'Content-Type': type, ...headers, 'Content-Length': size });
  res.atlasType = type;
  res.atlasBytes = size;
  const stream = fs.createReadStream(file.path);
  const done = () => file.remove && fs.rm(file.path, { force: true }, () => {});
  stream.on('error', () => res.destroy());
  res.once('close', done);
  stream.pipe(res);
}

// System → Security monitor: each answer, once sent, is counted: its route template (never the
// address with its ids or query), status, time, size and whether it was refused. The health check
// is left out, as uptime checkers call it all day.
const HELD_ROUTES = new Set(['/api/me/chat/wait']);
function observe(req, res, startedAt) {
  try {
    const p = (req.url || '').split('?')[0];
    if (p === '/healthz') return;
    const isApi = p.startsWith('/api/');
    api.monitor.observe({
      method: req.method, route: req.atlasRoute, path: p,
      kind: isApi ? 'api' : res.atlasType === 'text/html' ? 'page' : 'file',
      status: res.statusCode, ms: Number(process.hrtime.bigint() - startedAt) / 1e6, out: res.atlasBytes || 0,
      held: HELD_ROUTES.has(req.atlasRoute), // a request that waits on purpose (chat): not counted as slow
      https: Boolean(req.socket?.encrypted) || (['127.0.0.1', '::1'].includes(String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '')) && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'),
      userId: req.atlasUser, ip: clientIp(req), signal: res.atlasSignal,
    });
  } catch (err) {
    console.error('  Security monitor:', err.message);
  }
}

// The JSON body: at most 20 MB for someone signed in (uploads come as base64 in JSON), 256 KB for
// anyone else (api.prepare decides, before a byte is read). Bytes are joined before decoding, so a
// letter split across two network packets is not broken; past the limit the upload is stopped
// instead of being read to the end.
function readBody(req, MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const stop = (err) => {
      if (done) return;
      done = true;
      reject(err);
    };
    if (Number(req.headers['content-length']) > MAX_BODY) return stop(Object.assign(new Error('Request too large.'), { status: 413, close: true }));
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY) return stop(Object.assign(new Error('Request too large.'), { status: 413, close: true }));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      let body;
      try {
        body = raw ? JSON.parse(raw, safeReviver) : {}; // keys that could reach a prototype are left out (server/validate.js)
      } catch {
        return reject(Object.assign(new Error('Invalid JSON.'), { status: 400, signal: 'bad-json' }));
      }
      if (body === null || typeof body !== 'object') return reject(Object.assign(new Error('The request body must be a JSON object.'), { status: 400, signal: 'bad-json' }));
      resolve(body);
    });
    req.on('error', stop);
  });
}

// Static files: the browser keeps a copy and asks "changed?" each time (ETag → 304 Not Modified),
// so a new version shows at once but unchanged files are not downloaded again. Fonts never change
// and images rarely do, so those are kept for a while without asking.
function sendFile(req, res, file, extra = {}) {
  const stat = fs.statSync(file);
  const ext = path.extname(file);
  const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const cache = ['.ttf', '.woff2'].includes(ext) ? 'public, max-age=2592000' : ['.png', '.svg', '.ico'].includes(ext) ? 'public, max-age=86400' : 'no-cache';
  const headers = { ETag: etag, 'Cache-Control': cache, ...extra };
  if (etagMatches(req.headers['if-none-match'], etag)) { // also after Cloudflare or Caddy compressed it (server/util.js)
    res.writeHead(304, { ...headers, ...SECURITY_HEADERS });
    return res.end();
  }
  return send(res, 200, fs.readFileSync(file), TYPES[ext] || 'application/octet-stream', headers);
}

function serveStatic(req, url, res) {
  // The single-page apps: the ATLAS home page (/), ATLAS Learn (/lms/), its admin panel (/admin), ATLAS People (/hris/), ATLAS Academic (/academic/), ATLAS Finance (/finance/), ATLAS Tools (/tools/), ATLAS Documents (/documents/), Help (/help/) and Chat (/chat/).
  if (url.pathname === '/admin' || url.pathname === '/admin/') return sendFile(req, res, path.join(PUBLIC, 'admin', 'index.html'));
  if (url.pathname === '/lms') return send(res, 302, '', 'text/plain', { Location: '/lms/' });
  if (url.pathname === '/lms/') return sendFile(req, res, path.join(PUBLIC, 'lms', 'index.html'));
  if (url.pathname === '/hris') return send(res, 302, '', 'text/plain', { Location: '/hris/' });
  if (url.pathname === '/hris/') return sendFile(req, res, path.join(PUBLIC, 'hris', 'index.html'));
  if (url.pathname === '/academic') return send(res, 302, '', 'text/plain', { Location: '/academic/' });
  if (url.pathname === '/academic/') return sendFile(req, res, path.join(PUBLIC, 'academic', 'index.html'));
  if (url.pathname === '/finance') return send(res, 302, '', 'text/plain', { Location: '/finance/' });
  if (url.pathname === '/tools') return send(res, 302, '', 'text/plain', { Location: '/tools/' });
  if (url.pathname === '/tools/') return sendFile(req, res, path.join(PUBLIC, 'tools', 'index.html'));
  if (url.pathname === '/finance/') return sendFile(req, res, path.join(PUBLIC, 'finance', 'index.html'));
  // ATLAS Control was folded into System → Users & Access (in every system's sidebar).
  if (url.pathname === '/control' || url.pathname === '/control/') return send(res, 302, '', 'text/plain', { Location: '/admin#/system/users' });
  if (url.pathname === '/documents') return send(res, 302, '', 'text/plain', { Location: '/documents/' });
  if (url.pathname === '/documents/') return sendFile(req, res, path.join(PUBLIC, 'documents', 'index.html'));
  // A link to documents for someone outside the school (ATLAS Documents): the page reads the token from its address.
  if (url.pathname.startsWith('/share/')) return sendFile(req, res, path.join(PUBLIC, 'share.html'), { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' });
  if (url.pathname === '/help') return send(res, 302, '', 'text/plain', { Location: '/help/' });
  if (url.pathname === '/chat') return send(res, 302, '', 'text/plain', { Location: '/chat/' });
  if (url.pathname === '/chat/') return sendFile(req, res, path.join(PUBLIC, 'chat', 'index.html'));
  if (url.pathname === '/help/') return sendFile(req, res, path.join(PUBLIC, 'help', 'index.html'));
  if (/^\/verify\/[A-Za-z0-9-]{4,40}$/.test(url.pathname)) return sendFile(req, res, path.join(PUBLIC, 'verify.html')); // a document's verification page
  for (const [prefix, dir] of Object.entries(STATIC_DIRS)) {
    if (!url.pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
    } catch {
      return send(res, 400, 'Bad request', 'text/plain');
    }
    if (rel.includes('\0')) return send(res, 400, 'Bad request', 'text/plain');
    const file = path.join(dir, rel);
    if (!file.startsWith(dir + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return sendFile(req, res, file);
    if (prefix === '/' && !path.extname(rel)) return sendFile(req, res, path.join(dir, 'index.html'));
    return send(res, 404, 'Not found', 'text/plain');
  }
}

const server = http.createServer(async (req, res) => {
  const startedAt = process.hrtime.bigint();
  res.once('finish', () => observe(req, res, startedAt));
  // A malformed address or Host header is answered with 400, never allowed to stop the server.
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    return send(res, 400, { error: 'Bad request.' });
  }
  if (url.pathname === '/healthz') { // for uptime checks: 503 while the data cannot be saved
    const health = api.health();
    return send(res, health.ok ? 200 : 503, health);
  }
  if (!url.pathname.startsWith('/api/')) {
    try {
      return serveStatic(req, url, res);
    } catch (err) {
      console.error(err);
      return send(res, 500, 'Something went wrong.', 'text/plain');
    }
  }
  // Block other websites from calling this API (DNS rebinding / CSRF): only accept
  // requests addressed to localhost, a plain IP address, or a name in ALLOWED_HOSTS.
  const hostname = (req.headers.host || '').replace(/:\d+$/, '');
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[');
  if (hostname !== 'localhost' && !isIp && !ALLOWED_HOSTS.includes(hostname)) {
    res.atlasSignal = 'wrong-host';
    return send(res, 403, { error: 'Forbidden host.' });
  }
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && !(req.headers['content-type'] || '').startsWith('application/json')) {
    return send(res, 415, { error: 'Requests must be JSON.' });
  }
  try {
    // Rate limits and the body's size limit come first: a flood or an oversized body from someone
    // who is not signed in is refused before the server spends any time reading it.
    const { maxBody } = api.prepare(req);
    const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req, maxBody) : {};
    const out = await api(req, url, body);
    // A stored file's download holds a place until its answer is finished or the connection closes.
    if (typeof out.release === 'function') res.once('close', out.release);
    if (out.raw instanceof FileReply) return sendFileReply(res, out.raw, out.type, out.headers);
    if (out.raw != null) return send(res, out.status || 200, out.raw, out.type, out.headers);
    send(res, 200, out.data, 'application/json', out.headers);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (err.signal) res.atlasSignal = err.signal;
    if (res.headersSent) return res.destroy();
    send(res, status, { error: status === 500 ? 'Something went wrong. Check the terminal for details.' : err.message }, 'application/json', { ...(err.headers || {}), ...(err.close ? { Connection: 'close' } : {}) });
    if (err.close) res.on('finish', () => req.socket?.destroy()); // stop receiving an upload that is too large
  }
});
// Slow clients: the headers must arrive within 20 seconds (a "slowloris" cannot hold connections
// open by trickling them); a whole request, uploads included, within 5 minutes; an answer that makes
// no progress for RESPONSE_IDLE_MS is dropped (dropWhenIdle).
server.headersTimeout = 20 * 1000;
server.requestTimeout = 5 * 60 * 1000;
// Anything that still slips through is logged, and the server keeps serving everyone else.
process.on('uncaughtException', (err) => console.error('Unexpected error (ATLAS keeps running):', err));
// On Ctrl+C or a service stop, the Security monitor's last minute is saved before ATLAS exits, and so
// is a change that was waiting a few seconds to be saved (sign-in times, notifications read: db.saveSoon).
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    api.monitor.stop();
    api.audit.settleRefusals(Infinity);
    try {
      db.flush();
    } catch (err) {
      console.error('  Could not save the data file:', err.message);
    }
    process.exit(0);
  });
}
process.on('unhandledRejection', (err) => console.error('Unexpected error (ATLAS keeps running):', err));

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    // Double-clicked the launcher while the LMS is already running: just show it again.
    if (process.env.OPEN_BROWSER) {
      console.log(`\n  Lancaster ATLAS is already running. Opening http://localhost:${PORT} in your browser.`);
      console.log('  You can close this window; ATLAS keeps running in its first window.\n');
      openBrowser(`http://localhost:${PORT}/`);
      return setTimeout(() => process.exit(0), 1500);
    }
    console.error(`\n  Port ${PORT} is already in use. ATLAS may already be running: open http://localhost:${PORT}`);
    console.error('  Or start it on another port, e.g. PORT=3101 npm start\n');
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`\n  Lancaster ATLAS is running.`);
  console.log(`  ATLAS home (everyone signs in here): http://localhost:${PORT}`);
  console.log(`  ATLAS Learn: http://localhost:${PORT}/lms/   ·   Learn admin panel: http://localhost:${PORT}/admin   ·   ATLAS People: http://localhost:${PORT}/hris/   ·   ATLAS Academic: http://localhost:${PORT}/academic/   ·   ATLAS Finance: http://localhost:${PORT}/finance/   ·   ATLAS Tools: http://localhost:${PORT}/tools/   ·   ATLAS Documents: http://localhost:${PORT}/documents/`);
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') console.log('  Other computers on your network can open it using this computer\'s IP address.');
  console.log(`  Data file: ${DB_FILE}`);
  // An old Node.js still runs ATLAS, but no longer gets security fixes.
  if (Number(process.versions.node.split('.')[0]) < 20) console.warn(`  Node.js ${process.versions.node} no longer gets security updates. Install Node.js 22 (on the AWS server: sudo bash /opt/ltdc-lms/deploy/aws/upgrade-server.sh).`);
  console.log('  Press Ctrl+C to stop.\n');
  if (process.env.OPEN_BROWSER) openBrowser(`http://localhost:${PORT}/`);
  // Encrypt any password hashes not yet under the current key, once this version has run for two
  // minutes (an update that fails to start is rolled back sooner, and the old version must still read them).
  setTimeout(() => {
    const { sealed } = api.sealPasswords();
    if (sealed) console.log(`  Encrypted ${sealed} password hash(es) with the password key.`);
  }, Number(process.env.PASSWORD_SEAL_DELAY_MS ?? 120000)).unref();
});

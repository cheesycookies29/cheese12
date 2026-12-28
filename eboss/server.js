import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './server/db.js';
import { createApi } from './server/api.js';
import { seedDemo } from './server/demo.js';
import { safeReviver } from './server/util.js';
import { cookie, parseCookies, gateToken, sameText } from './server/auth.js';
import { createRateLimiter, clientIp } from './server/ratelimit.js';

process.env.TZ ||= 'Asia/Manila'; // working days and due dates are Philippine days
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3200; // CORE uses 3000 and ATLAS 3100, so all can run at once
const HOST = process.env.HOST || '127.0.0.1';
const ALLOWED_HOSTS = (process.env.ALLOWED_HOSTS || '').split(',').filter(Boolean);
const SECURE = process.env.COOKIE_SECURE === '1';
const ACCESS_CODE = process.env.ACCESS_CODE || ''; // online: visitors type this code once before they see anything
if (HOST !== '127.0.0.1' && HOST !== 'localhost' && !ACCESS_CODE) console.warn('  Warning: open to the network without an ACCESS_CODE. The demo passwords are public.');

const db = openDb(process.env.DB_FILE || path.join(ROOT, 'data', 'db.json'));
if (!db.data.users.length) { await seedDemo(db); db.flush(); }
const api = createApi(db, { secure: SECURE });
const gateLimit = createRateLimiter({ gate: { limit: 10, windowMs: 300e3 } });

const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(self), microphone=(), payment=(), usb=(), geolocation=(self)', // the inspector's photo and location
  'Cross-Origin-Opener-Policy': 'same-origin',
};
function send(res, status, body, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...HEADERS, 'Content-Type': type, ...headers });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('Too large.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}
function serveFile(req, res, file) {
  const stat = fs.statSync(file);
  const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const headers = { ETag: etag, 'Cache-Control': file.endsWith('.ttf') ? 'public, max-age=2592000' : 'no-cache' };
  if (String(req.headers['if-none-match'] || '').replace(/^W\//, '') === etag) { res.writeHead(304, { ...HEADERS, ...headers }); return res.end(); }
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  return send(res, 200, fs.readFileSync(file), /text|svg/.test(type) ? `${type}; charset=utf-8` : type, headers);
}
function serveStatic(req, res, pathname) {
  if (pathname === '/') return serveFile(req, res, path.join(PUBLIC, 'index.html'));
  if (pathname === '/staff') return send(res, 302, '', 'text/plain', { Location: '/staff/' });
  if (pathname === '/staff/') return serveFile(req, res, path.join(PUBLIC, 'staff', 'index.html'));
  if (pathname === '/verify' || /^\/verify\/[A-Za-z0-9-]{1,40}$/.test(pathname)) return serveFile(req, res, path.join(PUBLIC, 'verify.html'));
  for (const [prefix, dir] of [['/shared/', path.join(ROOT, 'shared')], ['/', PUBLIC]]) {
    if (!pathname.startsWith(prefix)) continue;
    const file = path.join(dir, pathname.slice(prefix.length));
    if (!file.startsWith(dir + path.sep) || pathname.includes('\0')) break;
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return serveFile(req, res, file);
    if (prefix === '/shared/') break;
  }
  return send(res, 404, 'Not found', 'text/plain');
}

// The gate: with an ACCESS_CODE set, nothing is shown until the code is typed. The page styles stay open.
async function gate(req, res, pathname) {
  let wrong = false;
  if (!ACCESS_CODE) return false;
  if (sameText(parseCookies(req.headers.cookie).eboss_gate || '', gateToken(ACCESS_CODE))) return false;
  if (/^\/(css|fonts|img)\//.test(pathname)) return false;
  if (req.method === 'POST' && pathname === '/access') {
    gateLimit.hit('gate', clientIp(req), 'Too many tries.');
    const code = new URLSearchParams(await readBody(req, 2000)).get('code') || '';
    if (sameText(code.trim(), ACCESS_CODE)) { send(res, 303, '', 'text/plain', { Location: '/', 'Set-Cookie': cookie('eboss_gate', gateToken(ACCESS_CODE), { secure: SECURE, maxAge: 30 * 86400 }) }); return true; }
    wrong = true;
  }
  if (pathname.startsWith('/api/')) send(res, 401, { error: 'Enter the access code first.' });
  else {
    const page = fs.readFileSync(path.join(PUBLIC, 'access.html'), 'utf8');
    send(res, 401, wrong ? page.replace(' role="alert" hidden', ' role="alert"') : page, 'text/html; charset=utf-8'); // after a wrong code, say so
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  try {
    let url;
    let pathname;
    try { url = new URL(req.url, 'http://localhost'); pathname = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'Bad request.' }); }
    if (pathname === '/healthz') return send(res, 200, { ok: true });
    // Only this site's own addresses (DNS rebinding), and changes only as JSON from this site (CSRF).
    const host = (req.headers.host || '').replace(/:\d+$/, '');
    if (host !== 'localhost' && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && !ALLOWED_HOSTS.includes(host)) return send(res, 403, { error: 'Forbidden host.' });
    if (await gate(req, res, pathname)) return undefined;
    if (!pathname.startsWith('/api/')) return ['GET', 'HEAD'].includes(req.method) ? serveStatic(req, res, pathname) : send(res, 405, 'Not allowed', 'text/plain');
    let body = {};
    if (req.method !== 'GET') {
      if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: 'Requests must be JSON.' });
      const raw = await readBody(req, api.signedIn(req) ? 8 * 1024 * 1024 : 64 * 1024);
      try { body = raw ? JSON.parse(raw, safeReviver) : {}; } catch { return send(res, 400, { error: 'Invalid JSON.' }); }
    }
    const out = await api(req, url, body);
    return out.bytes ? send(res, 200, out.bytes, out.type, out.headers) : send(res, 200, out.data, undefined, out.headers);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong.' : err.message }, undefined, err.headers || {});
    return undefined;
  }
});
server.headersTimeout = 20e3;
server.requestTimeout = 120e3;
for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { db.flush(); process.exit(0); });
server.listen(PORT, HOST, () => console.log(`\n  eBOSS prototype: http://localhost:${PORT}\n  Staff workspace: http://localhost:${PORT}/staff/\n`));

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
async function start(env, port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eboss-'));
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: port, DB_FILE: path.join(dir, 'db.json'), ...env }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 400; i += 1) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { await new Promise((r) => { setTimeout(r, 100); }); } }
  return { base, stop: () => new Promise((r) => { p.once('exit', () => { fs.rmSync(dir, { recursive: true, force: true }); r(); }); p.kill(); }) };
}
const rawGet = (port, target, headers = {}) => new Promise((ok, no) => { http.get({ host: '127.0.0.1', port, path: target, headers }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ status: r.statusCode, body: b })); }).on('error', no); });

test('pages, headers, sign-in and the limits around them', async () => {
  const s = await start({}, 3291);
  try {
    const home = await fetch(s.base);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(home.headers.get('x-robots-tag'), /noindex/);
    for (const p of ['/staff/', '/verify/BP-2026-00001', '/js/ui.js', '/shared/lgu.js']) assert.equal((await fetch(s.base + p)).status, 200, p);
    for (const p of ['/data/db.json', '/server.js', '/shared/../server.js', '/..%2fserver.js', '/shared/..%2fserver%2fapi.js']) assert.notEqual((await rawGet(3291, p)).status, 200, p);
    assert.equal((await rawGet(3291, '/', { Host: 'evil.example' })).status, 403);
    assert.equal((await fetch(`${s.base}/api/auth/login`, { method: 'POST', body: 'username=owner' })).status, 415);
    const login = (username, password) => fetch(`${s.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const ok = await login('owner', 'demo1234');
    assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
    assert.ok(!/password|s2\$/.test(await ok.text()));
    for (let i = 0; i < 5; i += 1) assert.equal((await login('admin', 'wrong')).status, 401);
    assert.equal((await login('admin', 'demo1234')).status, 429);
  } finally { await s.stop(); }
});
test('with an access code nothing is shown until it is typed', async () => {
  const s = await start({ ACCESS_CODE: 'open-sesame' }, 3292);
  try {
    const closed = await fetch(s.base);
    assert.equal(closed.status, 401);
    const page = await closed.text();
    assert.match(page, /Access code/);
    assert.match(page, /hidden>That code is not right/); // said only after a wrong code
    assert.equal((await fetch(`${s.base}/api/public/config`)).status, 401);
    assert.equal((await fetch(`${s.base}/js/staff.js`)).status, 401);
    const send = (code) => fetch(`${s.base}/access`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ code }) });
    const no = await send('nope');
    assert.equal(no.status, 401);
    assert.match(await no.text(), /role="alert">That code is not right/);
    const r = await send('open-sesame');
    assert.equal(r.status, 303);
    assert.equal((await fetch(s.base, { headers: { Cookie: r.headers.get('set-cookie').split(';')[0] } })).status, 200);
  } finally { await s.stop(); }
});

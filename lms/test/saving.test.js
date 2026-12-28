// What happens when the server cannot save (its disk is full), when the data file is damaged, and when a
// backup of a real school is restored: nothing refused is kept, nothing personal reaches the server's log,
// and a restore can be undone, files included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setup, seed, tempDir } from './support.js';
import { openDb } from '../server/db.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const onDisk = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'));
// As a full disk does: the data file cannot be written (a folder stands where its temporary file goes).
const block = (dir) => fs.mkdirSync(path.join(dir, 'db.json.tmp', 'x'), { recursive: true });
const unblock = (dir) => fs.rmSync(path.join(dir, 'db.json.tmp'), { recursive: true, force: true });

async function school(prefix) {
  const dir = tempDir(prefix);
  const env = setup({ db: openDb(path.join(dir, 'db.json'), { retryMs: 0 }) });
  return { dir, env, f: await seed(env) };
}

test('a change that cannot be saved is not kept: not shown, and not saved later', async () => {
  const { dir, env, f } = await school('atlas-save-');
  await f.admin.post('/api/admin/news', { title: 'Before', body: 'Saved' });
  const reader = env.client();
  block(dir);
  for (let i = 0; i < 2; i++) {
    await assert.rejects(f.admin.post('/api/admin/news', { title: `Refused ${i}`, body: 'x' }), (e) => e.status === 503 && /could not save/i.test(e.message) && /Nothing was changed/.test(e.message));
  }
  assert.deepEqual(env.db.data.news.map((n) => n.title), ['Before'], 'the refused items are not in memory');
  assert.ok(env.db.failing, 'ATLAS knows that it cannot save');
  assert.ok(await reader.get('/api/auth/status'), 'pages still open');
  // Signing in still works, so people can read and an administrator can look.
  const again = env.client();
  assert.ok(await again.post('/api/admin/auth/login', { username: 'admin', password: 'password123' }));
  unblock(dir);
  await f.admin.post('/api/admin/news', { title: 'After', body: 'Saved' });
  assert.equal(env.db.failing, null);
  assert.deepEqual(onDisk(dir).news.map((n) => n.title).sort(), ['After', 'Before']);
});

test('the Security monitor and /healthz say that ATLAS cannot save, until it can', async () => {
  const { dir, env, f } = await school('atlas-save-fin-');
  block(dir);
  await assert.rejects(f.admin.put('/api/admin/settings', { currentTermId: f.past.id }), (e) => e.status === 503);
  assert.notEqual(env.db.data.settings.currentTermId, f.past.id);
  const m = await f.admin.get('/api/system/monitor');
  const check = JSON.stringify(m).match(/\{[^{}]*"label":"Saving changes"[^{}]*\}/)?.[0] || '';
  assert.match(check, /"state":"bad"/);
  assert.deepEqual(env.api.health(), { ok: false, saving: false });
  unblock(dir);
  await f.admin.put('/api/admin/settings', { currentTermId: f.past.id });
  assert.deepEqual(env.api.health(), { ok: true, saving: true });
});

test('a damaged data file stops ATLAS with one line that names the file and the newest copy, and none of its data', () => {
  const dir = tempDir('atlas-damaged-');
  const file = path.join(dir, 'db.json');
  fs.writeFileSync(file, `{"users":[{"name":"Maria Santos","passwordHash":"v1:secret-hash"}],"news":[{"title":"cut sho`);
  fs.mkdirSync(path.join(dir, 'backups'));
  fs.writeFileSync(path.join(dir, 'backups', 'db-2026-12-01.json'), '{}');
  fs.utimesSync(path.join(dir, 'backups', 'db-2026-12-01.json'), 1, 1);
  fs.writeFileSync(path.join(dir, 'backups', 'db-2026-12-02.json'), '{}');
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const r = spawnSync(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, DB_FILE: file, PORT: '39871', OPEN_BROWSER: '' }, encoding: 'utf8', timeout: 20000 });
  const out = r.stdout + r.stderr;
  assert.equal(r.status, 1);
  assert.doesNotMatch(out, /Maria|secret-hash|cut sho/);
  assert.ok(out.trim().split('\n').length <= 3, out);
  assert.match(out, /db\.json is damaged/);
  assert.match(out, /backups[/\\]db-2026-12-02\.json/);
  assert.equal(fs.readFileSync(file, 'utf8').slice(0, 9), '{"users":', 'the damaged file is left as it is');
});

// ----- Restoring -----
const upload = async (admin, text, pieceBytes = 100000) => {
  const buf = Buffer.from(text);
  const up = await admin.post('/api/admin/restore/uploads', { name: 'atlas-backup.json', size: buf.length });
  for (let at = 0; at < buf.length; at += pieceBytes) await admin.put(`/api/admin/restore/uploads/${up.id}`, { at, data: buf.subarray(at, at + pieceBytes).toString('base64') });
  return up.id;
};

test('a backup is restored from pieces, whatever its size, and its file does not stay on the server', async () => {
  const { dir, env, f } = await school('atlas-restore-up-');
  const backup = await f.admin.get('/api/admin/backup');
  // More records than one request may hold (server/validate.js: 200,000 parts).
  backup.timeEntries = Array.from({ length: 210000 }, (_, i) => ({ id: `t${i}`, employeeId: 'e1', date: '2026-08-10', type: 'work' }));
  const id = await upload(f.admin, JSON.stringify(backup), 4 * 1024 * 1024);
  const r = await f.admin.post('/api/admin/restore', { upload: id });
  assert.equal(r.ok, true);
  assert.equal(env.db.data.timeEntries.length, 210000);
  assert.deepEqual(fs.readdirSync(dir).filter((x) => /restore/.test(x)), []);
  await assert.rejects(f.admin.post('/api/admin/restore', { upload: id }), /Choose the file again/);
});

test('an upload to restore: pieces in order, a file that is not a backup, and another person\'s upload', async () => {
  const { dir, env, f } = await school('atlas-restore-bad-');
  const before = JSON.stringify(env.db.data.users.map((u) => u.id));
  const up = await f.admin.post('/api/admin/restore/uploads', { name: 'x.json', size: 10 });
  await assert.rejects(f.admin.put(`/api/admin/restore/uploads/${up.id}`, { at: 5, data: 'AAAA' }), (e) => e.status === 409);
  await assert.rejects(f.admin.post('/api/admin/restore', { upload: up.id }), /not finished/);
  await assert.rejects(f.admin.put(`/api/admin/restore/uploads/${up.id}`, { at: 0, data: Buffer.alloc(20).toString('base64') }), /larger than/);
  // A piece sent again because its answer was lost on the way is taken once.
  const twice = await f.admin.post('/api/admin/restore/uploads', { name: 'x.json', size: 6 });
  const piece = { at: 0, data: Buffer.from('abc').toString('base64') };
  await f.admin.put(`/api/admin/restore/uploads/${twice.id}`, piece);
  assert.equal((await f.admin.put(`/api/admin/restore/uploads/${twice.id}`, piece)).got, 3);
  const notJson = await upload(f.admin, '{"users":[{"name":"Maria Santos"');
  await assert.rejects(f.admin.post('/api/admin/restore', { upload: notJson }), (e) => /not an ATLAS backup/.test(e.message) && !/Maria/.test(e.message));
  const proto = await upload(f.admin, `{"__proto__":{"polluted":1},"users":[{"constructor":{"x":1}}],"enrollments":[]}`);
  await assert.rejects(f.admin.post('/api/admin/restore', { upload: proto }), /no active administrator/);
  assert.equal({}.polluted, undefined);
  const teacher = await f.login('teach1');
  await assert.rejects(teacher.post('/api/admin/restore/uploads', { name: 'x', size: 1 }), (e) => e.status === 403 || e.status === 401);
  assert.equal(JSON.stringify(env.db.data.users.map((u) => u.id)), before);
  assert.deepEqual(fs.readdirSync(dir).filter((x) => /^restore-/.test(x)), [], 'refused files are deleted');
});

test('the copies on the server are listed and restored by name only', async () => {
  const { dir, env, f } = await school('atlas-restore-copy-');
  await f.admin.post('/api/admin/news', { title: 'In the copy', body: 'x' });
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  fs.copyFileSync(path.join(dir, 'db.json'), path.join(dir, 'backups', 'db-2026-12-01.json'));
  fs.writeFileSync(path.join(dir, 'backups', 'audit-log-2026-12-01.jsonl'), '');
  await f.admin.post('/api/admin/news', { title: 'Later', body: 'x' });
  const { copies } = await f.admin.get('/api/admin/restore/copies');
  assert.deepEqual(copies.map((c) => [c.name, c.kind]), [['db-2026-12-01.json', 'nightly']]);
  assert.ok(copies[0].size > 100 && copies[0].at);
  for (const bad of ['../db.json', 'db-../../x.json', 'audit-log-2026-12-01.jsonl', 'db-1999-01-01.json']) await assert.rejects(f.admin.post('/api/admin/restore', { copy: bad }), (e) => e.status === 404, bad);
  const r = await f.admin.post('/api/admin/restore', { copy: 'db-2026-12-01.json' });
  assert.deepEqual(env.db.data.news.map((n) => n.title), ['In the copy']);
  assert.ok(fs.existsSync(path.join(dir, 'backups', 'db-2026-12-01.json')), 'the copy stays');
  // The data it replaced is a copy too: putting it back undoes the restore.
  await f.admin.post('/api/admin/restore', { copy: r.keptCopy.replace('backups/', '') });
  assert.deepEqual(env.db.data.news.map((n) => n.title).sort(), ['In the copy', 'Later']);
});

test('chat files and pictures come back when a restore is undone', async () => {
  const { dir, env, f } = await school('atlas-restore-files-');
  const older = await f.admin.get('/api/admin/backup');
  const teacher = env.client();
  await teacher.post('/api/auth/login', { username: 'teach1', password: 'password123' });
  await teacher.put('/api/me/avatar', { file: { name: 'me.png', data: PNG } });
  const other = env.db.data.users.find((u) => u.username === 'teach2').id;
  const th = await teacher.post('/api/me/chat', { to: other });
  const { demoPdf } = await import('../server/demo.js');
  const up = await teacher.post(`/api/me/chat/${th.id}/files`, { name: 'a.pdf', data: Buffer.from(demoPdf('A')).toString('base64') });
  await teacher.post(`/api/me/chat/${th.id}/messages`, { text: 'With a file', files: [up.id] });
  const count = (d) => (fs.existsSync(path.join(dir, d)) ? fs.readdirSync(path.join(dir, d), { recursive: true }).filter((x) => fs.statSync(path.join(dir, d, x)).isFile()).length : 0);
  const r = await f.admin.post('/api/admin/restore', older);
  assert.equal(count('chat-files'), 0);
  assert.equal(count('avatars'), 0);
  env.api.chatFiles.sweep();
  await f.admin.post('/api/admin/restore', { copy: r.keptCopy.replace('backups/', '') });
  assert.equal(count('chat-files'), 1, 'the file is back');
  assert.equal(count('avatars'), 1, 'the picture is back');
  assert.ok(env.db.data.users.find((u) => u.username === 'teach1').avatar);
  await teacher.post('/api/auth/login', { username: 'teach1', password: 'password123' });
  const msgs = (await teacher.get(`/api/me/chat/${th.id}`)).messages;
  assert.equal(msgs[0].files.length, 1);
  assert.ok((await teacher.get(msgs[0].files[0].url)).raw);
});

test('files set aside at a restore are deleted after 30 days', async () => {
  const { setAside, takeBack, sweepAside } = await import('../server/set-aside.js');
  const dir = tempDir('atlas-aside-');
  const from = path.join(dir, 'a');
  fs.writeFileSync(from, 'x');
  fs.utimesSync(from, 1, 1); // an old file: the 30 days count from when it was set aside
  setAside(path.join(dir, 'aside'), 'a', from);
  assert.equal(sweepAside(path.join(dir, 'aside')), 0);
  assert.equal(takeBack(path.join(dir, 'aside'), 'a', from), true);
  assert.equal(takeBack(path.join(dir, 'aside'), 'a', from), false);
  setAside(path.join(dir, 'aside'), 'a', from);
  assert.equal(sweepAside(path.join(dir, 'aside'), Date.now() + 31 * 86400000), 1);
  assert.equal(fs.existsSync(from), false);
});

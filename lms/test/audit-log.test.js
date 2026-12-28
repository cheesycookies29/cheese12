// The audit log's own file: an entry cut short by a full disk or a power cut, entries taken off the end,
// a log written over, one person's repeated refusals, and a log too large to read in one go.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setup, seed, tempDir } from './support.js';
import { openDb } from '../server/db.js';
import { createAudit } from '../server/audit.js';

function log(prefix, options) {
  const dir = tempDir(prefix);
  const db = openDb(path.join(dir, 'db.json'));
  return { dir, db, file: path.join(dir, 'audit-log.jsonl'), audit: createAudit(db, options) };
}
const again = (x, options) => {
  x.db.save();
  const db = openDb(path.join(x.dir, 'db.json'));
  return { ...x, db, audit: createAudit(db, options) };
};
const add = (audit, n, text = 'Entry') => {
  for (let i = 0; i < n; i++) audit.record({ action: `${text} ${i + 1}` });
};
const lines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

test('an entry cut short is taken off at the next start, and the log says so instead of being broken for good', () => {
  let x = log('atlas-torn-');
  add(x.audit, 3);
  fs.appendFileSync(x.file, '{"seq":4,"id":"cut-sho');
  x = again(x);
  assert.equal(x.audit.verify().ok, true);
  const last = lines(x.file).at(-1);
  assert.match(last.action, /cut short/);
  assert.equal(last.seq, 4);
  add(x.audit, 1);
  assert.equal(again(x).audit.verify().ok, true);
});

test('while the log cannot be written nothing fails; the entries are written when it can, with no half line between', () => {
  const x = log('atlas-full-');
  add(x.audit, 2);
  // The disk is full: the file cannot be written, and the last try left half a line in it.
  const good = fs.readFileSync(x.file);
  fs.rmSync(x.file);
  fs.mkdirSync(x.file);
  add(x.audit, 2, 'Waiting');
  assert.equal(x.audit.flush(), false);
  fs.rmdirSync(x.file);
  fs.writeFileSync(x.file, Buffer.concat([good, Buffer.from('{"seq":3,"id":"ha')]));
  add(x.audit, 1, 'After');
  assert.equal(x.audit.flush(), true);
  assert.deepEqual(lines(x.file).map((e) => e.action), ['Entry 1', 'Entry 2', 'Waiting 1', 'Waiting 2', 'After 1']);
  assert.equal(x.audit.verify().ok, true);
});

test('entries taken off the end are noticed, while ATLAS runs and after a restart, and stay noticed', () => {
  let x = log('atlas-tail-');
  add(x.audit, 7);
  const cut = () => fs.writeFileSync(x.file, `${fs.readFileSync(x.file, 'utf8').trim().split('\n').slice(0, 4).join('\n')}\n`);
  cut();
  assert.deepEqual(((v) => [v.ok, v.count, v.missing])(x.audit.verify()), [false, 4, 3]);
  // After a restart: the data file remembers where the log ended.
  let y = again(x);
  assert.deepEqual(((v) => [v.ok, v.brokenAt, v.missing])(y.audit.verify()), [false, 5, 3]);
  add(y.audit, 3);
  assert.equal(y.audit.verify().ok, false, 'new entries do not cover it');
  y = again(y);
  assert.equal(y.audit.verify().ok, false);
  assert.ok(lines(y.file).some((e) => /missing from the end/.test(e.action)), 'and the log itself says it');
  assert.equal(lines(y.file).filter((e) => /missing from the end/.test(e.action)).length, 1, 'once');
});

test('a log deleted, or written over with a chain that fits, is noticed after a restart', () => {
  const gone = log('atlas-gone-');
  add(gone.audit, 3);
  gone.db.save();
  fs.rmSync(gone.file);
  assert.deepEqual(((v) => [v.ok, v.missing])(again(gone).audit.verify()), [false, 3]);

  const x = log('atlas-over-');
  add(x.audit, 3);
  x.db.save();
  let prev = '';
  const forged = lines(x.file).map(({ hash, ...e }) => {
    const n = { ...e, action: e.action.replace('Entry 2', 'Nothing here'), prev };
    n.hash = prev = createHash('sha256').update(`${prev}\n${JSON.stringify(n)}`).digest('hex');
    return JSON.stringify(n);
  });
  fs.writeFileSync(x.file, `${forged.join('\n')}\n`);
  const v = again(x).audit.verify();
  assert.equal(v.ok, false);
  assert.equal(v.rewritten, true);
});

test('where the log ends is this server\'s own: not taken from a restored backup', async () => {
  const dir = tempDir('atlas-seal-');
  const env = setup({ db: openDb(path.join(dir, 'db.json')) });
  const f = await seed(env);
  const backup = await f.admin.get('/api/admin/backup');
  await f.admin.post('/api/admin/restore', { ...backup, auditSeal: { seq: 9999, hash: 'x' } });
  const trail = await f.admin.get('/api/system/audit?source=trail&system=admin');
  assert.ok(!JSON.stringify(trail.entries.find((e) => /^Restored a backup/.test(e.action)).changes).includes('auditSeal'));
  env.db.save();
  const { audit } = setup({ db: openDb(path.join(dir, 'db.json')) }).api;
  assert.equal(audit.verify().ok, true);
});

test('one person\'s repeated refusals are counted, not written one by one; another person\'s are not mixed in', async () => {
  const env = setup({ options: { rateLimits: 'off' } });
  const f = await seed(env);
  const [t1, t2] = [await f.login('teach1'), await f.login('teach2')];
  const refused = () => env.api.audit.entries().filter((e) => e.kind === 'refused');
  for (let i = 0; i < 40; i++) await assert.rejects(t1.get('/api/hris/employees'), (e) => e.status === 403);
  await assert.rejects(t2.get('/api/hris/employees'), (e) => e.status === 403);
  assert.equal(refused().filter((e) => e.actor === 'teach1').length, 5, 'the first five in full');
  assert.equal(refused().filter((e) => e.actor === 'teach2').length, 1);
  env.api.audit.settleRefusals(Date.now() + 6 * 60000);
  const sum = refused().filter((e) => e.actor === 'teach1').at(-1);
  assert.match(sum.action, /35 more refused requests/);
  assert.match(sum.detail, /Opened · employees: 35/);
  assert.equal(refused().filter((e) => e.actor === 'teach2').length, 1, 'nothing more to say about them');
  // Different pages one after the other: written up to thirty, then counted.
  const audit = createAudit(env.db);
  for (let i = 0; i < 100; i++) audit.refused({ action: `Refused: Opened · page ${i}`, actor: { id: 'p1', name: 'P' } });
  assert.equal(audit.entries().length, 30);
});

test('a large log is read in pieces; the newest entries are kept to hand and the whole file is checked', () => {
  let x = log('atlas-large-');
  add(x.audit, 500, 'Año · 入力');
  x = again(x, { pieceBytes: 97, memoryMax: 100 }); // letters of two and three bytes fall across the pieces
  assert.equal(x.audit.entries().length <= 110, true);
  assert.equal(x.audit.entries().at(-1).action, 'Año · 入力 500');
  assert.deepEqual(((v) => [v.ok, v.count])(x.audit.verify()), [true, 500]);
  add(x.audit, 300);
  assert.equal(x.audit.entries().length <= 110, true, 'and it does not grow while ATLAS runs');
  assert.equal(x.audit.verify().count, 800);
  assert.equal(x.audit.older() + x.audit.entries().length, 800);
});

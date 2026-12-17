// Speed with a school year of records: the data file written one collection at a time (and read back
// exactly), the backup download streamed from a file, saves that can wait a few seconds coalesced
// (sign-in times, notifications read), lookups indexed while a page is read, long Finance lists shown
// by their first rows with how many there are in all, and the home page's counts without whole dashboards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, tempDir } from './support.js';
import { openDb, writeJsonFile, readJsonFile, emptyData } from '../server/db.js';
import { readPass, changePass, rowsWith, findById, appendIndex } from '../server/util.js';
import { userCan } from '../shared/roles.js';

const PW = 'password123';
const tmpDir = () => tempDir('atlas-speed-');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ----- The data file -----
test('a saved store reads back exactly: compact JSON, written one collection at a time, unicode and large collections included', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'db.json');
  const data = {
    ...emptyData(),
    users: [{ id: 'u1', name: 'Ñiño Dela Cruz – “Tess” 😀', note: 'line\nbreak\ttab   \u0000 "quoted" \\ back', n: 1.5, ok: true, none: null, list: [1, 'two', { three: 3 }] }],
    // Larger than one piece written at once (a megabyte), and many small rows after it.
    attempts: Array.from({ length: 6000 }, (_, i) => ({ id: `a${i}`, text: `Sagot ${i}: ${'é'.repeat(200)}`, score: i % 7 })),
    settings: { ...emptyData().settings, schoolName: 'Paaralang Ñ — 学校' },
    gone: undefined, // left out, as JSON.stringify does
  };
  writeJsonFile(file, data);
  const text = fs.readFileSync(file, 'utf8');
  assert.equal(text, JSON.stringify(data), 'the same text as JSON.stringify: any ATLAS reads it');
  assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(data)));
  // Through openDb and save(): what is saved is what is read again.
  const db = openDb(file);
  db.replace({ ...db.data, users: [...db.data.users, ...data.users], attempts: data.attempts, settings: { ...db.data.settings, schoolName: data.settings.schoolName } }); // saved
  db.save();
  assert.ok(!fs.existsSync(`${file}.tmp`), 'written to a temporary file, then renamed over the data file');
  assert.deepEqual(JSON.parse(JSON.stringify(openDb(file).data)), JSON.parse(JSON.stringify(db.data)));
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(db.data), 'compact: no indentation');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o007, 0, 'not readable by other accounts');
  // A data file from before (indented) still opens.
  fs.writeFileSync(file, JSON.stringify(db.data, null, 2));
  assert.deepEqual(JSON.parse(JSON.stringify(openDb(file).data)), JSON.parse(JSON.stringify(db.data)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('saveSoon: many calls make one save a moment later; a full save or flush covers a waiting one', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'db.json');
  const db = openDb(file, { soonMs: 40 });
  let saves = 0;
  const save = db.save;
  db.save = () => {
    saves++;
    save();
  };
  db.data.settings.schoolName = 'First';
  for (let i = 0; i < 20; i++) db.saveSoon();
  assert.equal(saves, 0, 'not at once');
  await wait(120);
  assert.equal(saves, 1, 'twenty calls, one save');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).settings.schoolName, 'First');
  // A full save meanwhile writes it: the waiting one is dropped.
  db.saveSoon();
  db.save();
  await wait(120);
  assert.equal(saves, 2);
  // flush (when ATLAS stops): the waiting save is made now; with none waiting, nothing is written.
  db.data.settings.schoolName = 'Second';
  db.saveSoon();
  db.flush();
  assert.equal(saves, 3);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).settings.schoolName, 'Second');
  db.flush();
  await wait(120);
  assert.equal(saves, 3);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a sign-in and marking notifications read do not each rewrite the data file; the sign-in time is saved a moment later', async () => {
  const dir = tmpDir();
  const db = openDb(path.join(dir, 'db.json'), { soonMs: 40 });
  const env = setup({ db, options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const t = await admin.post('/api/admin/users', { role: 'teacher', username: 'teach', name: 'Tina Teacher', password: PW, mustChangePassword: false });
  await wait(120);
  let saves = 0;
  const save = db.save;
  db.save = () => {
    saves++;
    save();
  };
  const signIn = async () => {
    const c = env.client();
    await c.post('/api/hub/login', { username: 'teach', password: PW });
    return c;
  };
  const c = await signIn();
  await signIn();
  await signIn();
  assert.equal(saves, 0, 'three sign-ins, no save yet');
  await wait(120);
  assert.equal(saves, 1, 'one save for all three');
  assert.ok(openDb(path.join(dir, 'db.json')).data.users.find((u) => u.id === t.id).lastLoginAt, 'the sign-in time is in the file');
  // The bell: a notification marked read is saved the same way.
  db.data.notifications.push({ id: 'n-1', userId: t.id, system: 'lms', kind: 'x', title: 'Hello', body: '', link: '/lms/#/home', actorId: null, at: new Date().toISOString(), readAt: null });
  saves = 0;
  const r = await c.put('/api/me/notifications/read', { all: true });
  assert.ok(r.marked >= 1);
  assert.equal(saves, 0);
  await wait(120);
  assert.equal(saves, 1);
  assert.ok(openDb(path.join(dir, 'db.json')).data.notifications.find((n) => n.id === 'n-1').readAt);
  env.api.monitor?.stop?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the backup download is the store as written to a file of its own, sent and then deleted', async () => {
  const dir = tmpDir();
  const db = openDb(path.join(dir, 'db.json'));
  const env = setup({ db, options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.put('/api/admin/settings', { schoolName: 'Paaralang Ñ — 学校' });
  // As the server sends it: a file, as JSON, to save.
  const cookie = await (async () => {
    const res = await env.api({ method: 'POST', headers: {} }, new URL('http://localhost/api/admin/auth/login'), { username: 'admin', password: PW });
    return [res.headers['Set-Cookie']].flat().map((c) => c.split(';')[0]).join('; ');
  })();
  const res = await env.api({ method: 'GET', headers: { cookie } }, new URL('http://localhost/api/admin/backup'), {});
  assert.equal(res.type, 'application/json');
  assert.match(res.headers['Content-Disposition'], /attachment; filename="atlas-backup-\d{4}-\d{2}-\d{2}\.json"/);
  assert.equal(res.raw.remove, true, 'deleted once sent');
  assert.equal(path.dirname(res.raw.path), dir, 'beside the data');
  if (process.platform !== 'win32') assert.equal(fs.statSync(res.raw.path).mode & 0o077, 0, 'readable by ATLAS only');
  assert.equal(fs.readFileSync(res.raw.path, 'utf8'), JSON.stringify(db.data));
  fs.rmSync(res.raw.path);
  // Through the test client (as the browser reads it): the same records, and no file left behind.
  const backup = await admin.get('/api/admin/backup');
  assert.equal(backup.settings.schoolName, 'Paaralang Ñ — 学校');
  assert.deepEqual(backup, JSON.parse(JSON.stringify(db.data)));
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('backup-')), []);
  env.api.monitor?.stop?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a data file too large for one string is read one collection at a time, to the same records', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'db.json');
  const data = {
    version: 1, flag: true, none: null, n: -12.5e3, empty: {}, list: [],
    users: [{ id: 'u1', name: 'Ñiño “Tess” 😀 学校', note: 'braces } ] { [ and "quotes" and \\ back\\slashes \\" too', nested: [[{ a: '}' }]] }],
    ['__proto__']: { kept: 'as a field, as JSON.parse keeps it' },
    'key with "quotes"': [1, 2, 3],
  };
  const text = JSON.stringify(data);
  for (const written of [text, JSON.stringify(JSON.parse(text), null, 2), ` \n${text}\n `]) {
    fs.writeFileSync(file, written);
    const whole = JSON.parse(written);
    const piecewise = readJsonFile(file, { wholeMax: 0 }); // as if the file were too large for one string
    assert.deepEqual(piecewise, whole);
    assert.equal(JSON.stringify(piecewise), JSON.stringify(whole));
    assert.equal(Object.getPrototypeOf(piecewise), Object.prototype);
  }
  for (const broken of ['[1,2]', '{"a":1', '{"a":1,}', '{"a" 1}', '{"a":1} x']) {
    fs.writeFileSync(file, broken);
    assert.throws(() => readJsonFile(file, { wholeMax: 0 }), SyntaxError, broken);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

// ----- Lookups while a page is read -----
test('lookups are indexed only while a page is read; a change ends that, so nothing stale is ever returned', () => {
  const list = [{ id: 'a', k: 1 }, { id: 'b', k: 2 }, { id: 'c', k: 1 }];
  // Outside a read: plain searches.
  assert.deepEqual(rowsWith(list, 'k', 1).map((x) => x.id), ['a', 'c']);
  assert.equal(findById(list, 'b'), list[1]);
  assert.equal(findById(list, 'zzz'), undefined);
  assert.deepEqual(rowsWith(null, 'k', 1), []);
  const seen = [];
  const page = readPass(() => {
    for (let i = 0; i < 10; i++) seen.push(rowsWith(list, 'k', 1).map((x) => x.id).join());
    list.push({ id: 'd', k: 1 }); // a new row: the index is made again
    seen.push(rowsWith(list, 'k', 1).map((x) => x.id).join());
    seen.push(findById(list, 'd')?.id);
    // A change in the middle of a read (a route that calls another that writes): searched afresh after it.
    changePass(() => {
      list[0].k = 2;
    })();
    seen.push(rowsWith(list, 'k', 1).map((x) => x.id).join());
    return 'done';
  });
  assert.equal(page(), 'done');
  assert.deepEqual(seen, [...Array(10).fill('a,c'), 'a,c,d', 'd', 'c,d']);
  // After the read, an in-place change is seen at once.
  list[1].k = 1;
  assert.deepEqual(rowsWith(list, 'k', 1).map((x) => x.id), ['b', 'c', 'd']);
});

test('an index kept between requests follows rows added at the end, and is made again when a row goes', () => {
  const of = appendIndex('assignmentId');
  const list = [{ id: 1, assignmentId: 'x' }, { id: 2, assignmentId: 'y' }, { id: 3, assignmentId: 'x' }];
  const ids = (l, v) => of(l, v).map((r) => r.id);
  assert.deepEqual(ids(list, 'x'), [1, 3]);
  list.push({ id: 4, assignmentId: 'x' }); // a new attempt
  assert.deepEqual(ids(list, 'x'), [1, 3, 4]);
  list.splice(0, 1); // a row removed (a draft submission with nothing handed in)
  list.push({ id: 5, assignmentId: 'y' });
  assert.deepEqual(ids(list, 'x'), [3, 4]);
  assert.deepEqual(ids(list, 'y'), [2, 5]);
  list.splice(1, 1); // removed before the end, same length after a push
  list.push({ id: 6, assignmentId: 'z' });
  assert.deepEqual([ids(list, 'x'), ids(list, 'y'), ids(list, 'z')], [[4], [2, 5], [6]]);
  const replaced = list.filter((r) => r.id !== 4); // a collection replaced (an activity deleted)
  assert.deepEqual(ids(replaced, 'x'), []);
  const rows = of(replaced, 'y');
  rows.length = 0; // the caller gets its own array
  assert.deepEqual(ids(replaced, 'y'), [2, 5]);
  // The bell's count follows new notifications and pruning the same way.
  assert.deepEqual(of(null, 'x'), []);
});

// ----- Finance lists and the home page -----
async function demoSchool() {
  const env = setup({ today: '2026-12-16', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo', {});
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  // The answer with its headers (the client gives the body only).
  const raw = async (username, url) => {
    const res = await env.api({ method: 'POST', headers: {} }, new URL('http://localhost/api/hub/login'), { username, password: 'demo1234' });
    const cookie = [res.headers['Set-Cookie']].flat().map((c) => c.split(';')[0]).join('; ');
    return env.api({ method: 'GET', headers: { cookie } }, new URL(`http://localhost${url}`), {});
  };
  return { env, admin, signIn, raw };
}

test('long Finance lists: the first 300 rows, with how many match in all; a search reaches the rest; the voucher picker gets them all', async () => {
  const { env, signIn, raw } = await demoSchool();
  const d = env.db.data;
  // 400 more vouchers, older than the demo's.
  const model = d.finDvs.find((x) => x.status === 'paid');
  for (let i = 0; i < 400; i++) d.finDvs.push({ ...structuredClone(model), id: `old-dv-${i}`, no: `OLD-${String(i).padStart(4, '0')}`, status: 'paid', createdAt: `2025-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z` });
  const all = d.finDvs.length;
  const res = await raw('accountant.demo', '/api/finance/dvs?status=');
  assert.equal(res.data.length, 300);
  assert.equal(res.headers['X-Total-Count'], String(all));
  const shown = new Set(res.data.map((x) => x.id));
  const oldestShown = res.data.at(-1).createdAt;
  assert.ok(d.finDvs.filter((x) => !shown.has(x.id)).every((x) => x.createdAt <= oldestShown), 'the newest first');
  const acc = await signIn('accountant.demo');
  assert.equal((await acc.get('/api/finance/dvs?status=&limit=10000')).length, all, 'a screen may ask for all (the LDDAP and voucher pickers do)');
  assert.deepEqual((await acc.get('/api/finance/dvs?status=&q=OLD-0399')).map((x) => x.no), ['OLD-0399'], 'a search finds an older one');
  // The same for obligations, purchase orders and journal entries (?limit= the number to show).
  for (const url of ['/api/finance/obligations?status=', '/api/finance/pos', '/api/finance/journals']) {
    const one = await raw('accountant.demo', `${url}${url.includes('?') ? '&' : '?'}limit=1`);
    assert.equal(one.data.length, 1, url);
    assert.ok(Number(one.headers['X-Total-Count']) > 1, url);
  }
  const po = d.finPos[0];
  assert.ok((await acc.get(`/api/finance/pos?q=${encodeURIComponent(po.no)}`)).some((x) => x.id === po.id), 'purchase orders can be searched');
  // Document tracking: the rows held longest, with the total; the CSV asks for all.
  const tracking = await acc.get('/api/finance/tracking?all=1&limit=2');
  assert.equal(tracking.rows.length, 2);
  assert.ok(tracking.total > 2);
  assert.equal((await acc.get('/api/finance/tracking?all=1&limit=10000')).rows.length, tracking.total);
});

test('the statement of cash flows sends a line\'s entries when that line is asked for', async () => {
  const { signIn } = await demoSchool();
  const acc = await signIn('accountant.demo');
  const sf = await acc.get('/api/finance/statements/cash-flows?fy=2026');
  assert.deepEqual(sf.current.details, {});
  const line = sf.current.sections.flatMap((s) => [...s.inflows, ...s.outflows])[0];
  const one = await acc.get(`/api/finance/statements/cash-flows?fy=2026&item=${line.id}`);
  assert.deepEqual(Object.keys(one.current.details), [line.id]);
  const sumOf = one.current.details[line.id].reduce((s, x) => s + Math.round(x.amount * 100), 0) / 100;
  assert.equal(Math.abs(sumOf), Math.abs(line.amount), 'the entries add up to the line');
});

test('the home page\'s Finance and Academic counts are the dashboards\' own', async () => {
  const { signIn, env } = await demoSchool();
  const d = env.db.data;
  // Some work waiting, so the counts are not all zero.
  for (const x of d.finDvs.slice(0, 3)) Object.assign(x, { status: 'draft', submitted: true });
  const may = (u, p) => userCan(u, p);
  const acc = await signIn('accountant.demo');
  const accUser = d.users.find((u) => u.username === 'accountant.demo');
  const q = (await acc.get('/api/finance/dashboard')).queue;
  const dv = (may(accUser, 'finance.accounts') ? q.dvToCertify : 0) + (may(accUser, 'finance.approve') ? q.dvToApprove : 0) + (may(accUser, 'finance.disburse') ? q.dvToPay : 0);
  assert.ok(dv > 0);
  assert.equal((await acc.get('/api/hub/figures')).wait.find((x) => x.id === 'vouchers')?.count, dv);
  const reg = await signIn('registrar.demo');
  const regUser = d.users.find((u) => u.username === 'registrar.demo');
  const a = await reg.get('/api/academic/dashboard');
  const figures = await reg.get('/api/hub/figures');
  const sheets = (may(regUser, 'grades.approve') ? a.queue.submitted : 0) + (may(regUser, 'academic.records') ? a.queue.approved : 0);
  const n = (id) => figures.wait.find((x) => x.id === id)?.count || 0;
  assert.equal(n('sheets-approve') + n('sheets-post'), sheets);
  // Open document requests: the registrar's to work on, and those waiting for the student's payment.
  if (may(regUser, 'academic.records')) assert.equal(n('requests') + (figures.passed.find((x) => x.id === 'requests-unpaid')?.count || 0), a.requestsOpen);
});

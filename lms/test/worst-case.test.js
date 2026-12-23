// Awkward but real names, titles and amounts (scripts/fixtures/worst-case.mjs) through ATLAS's own forms: what is
// typed is what comes back. How the pages look with them: `npm run test:browser` (scripts/worst-case-check.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { NAMES, PEOPLE, TITLES, COMPANIES, EMAIL, PARAGRAPH, makeAwkward } from '../scripts/fixtures/worst-case.mjs';
import { initials, html, toCsv, money } from '../public/js/ui.js';

const PW = 'password123';

test('people, courses, classes and posts keep what was typed', async () => {
  const { client } = setup({ options: { rateLimits: 'off' } });
  const a = client();
  await a.post('/api/admin/auth/setup', { name: NAMES[0], username: 'admin', password: PW });
  const term = await a.post('/api/admin/terms', { name: '1st Semester', startDate: '2026-08-01', endDate: '2026-12-15', enrollStart: '2026-07-01', enrollEnd: '2026-08-15' });
  for (const [i, name] of NAMES.entries()) {
    const u = await a.post('/api/admin/users', { role: 'student', name, username: `student${i}`, password: PW, email: EMAIL });
    assert.deepEqual([u.name, u.email], [name, EMAIL]);
  }
  for (const [i, title] of TITLES.entries()) {
    const c = await a.post('/api/admin/courses', { code: `C${i}`, title, units: 3, description: PARAGRAPH });
    assert.equal(c.title, title);
    await a.post('/api/admin/sections', { courseId: c.id, termId: term.id, name: 'A', capacity: 40, meetings: [] });
    const post = await a.post('/api/admin/news', { title, body: PARAGRAPH });
    assert.deepEqual([post.title, post.body], [title, PARAGRAPH]);
  }
  const found = await a.get(`/api/admin/users?role=student&q=${encodeURIComponent('dimaculangan')}`);
  assert.ok(JSON.stringify(found).includes(NAMES[0]));
});

test('suppliers and very large and very small amounts', async () => {
  const { client } = setup({ options: { rateLimits: 'off' } });
  const a = client();
  await a.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await a.post('/api/finance/users', { role: 'accountant', username: 'acct', name: NAMES[2], password: PW, mustChangePassword: false });
  const f = client();
  await f.post('/api/hub/login', { username: 'acct', password: PW });
  for (const name of COMPANIES) assert.equal((await f.post('/api/finance/cards', { kind: 'supplier', name, vat: 'vat', taxType: 'corporation', nature: 'goods' })).name, name);
  for (const amount of [1205600000, 0.01, 0.1 + 0.2]) {
    const j = await f.post('/api/finance/journals', { date: '2026-08-10', fund: '05', journal: 'GJ', particulars: TITLES[2], lines: [{ code: '10102020', debit: amount }, { code: '30101010', credit: amount }], post: true });
    assert.equal(j.lines[0].debit, Math.round(amount * 100) / 100);
  }
  assert.equal(money(1205600000), '₱1,205,600,000.00');
});

test('initials: whole characters, whatever the name', () => {
  assert.deepEqual(NAMES.map(initials), ['MC', 'JU', 'MJ', 'ĐT', '秀王', 'نا', 'CA', 'WO', '🦊F', 'DC']);
  assert.deepEqual([initials('  Sam   Lee '), initials(''), initials(null), initials('J')], ['SL', '', '', 'J']);
});

test('typed markup is shown as text, and an export cell never starts a formula', () => {
  assert.ok(!String(html`${TITLES[2]}`).includes('<'));
  assert.match(toCsv([['=1+1', PEOPLE[2][1]]]), /^"'=1\+1"/);
});

test('makeAwkward fits the demo school: usernames, balanced journals and counts stay', async () => {
  const { client, db } = setup({ today: '2026-12-16', options: { rateLimits: 'off' } });
  const a = client();
  await a.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await a.post('/api/admin/demo');
  const before = [db.data.users.map((u) => u.username), db.data.finJournals.length];
  makeAwkward(db.data);
  assert.deepEqual([db.data.users.map((u) => u.username), db.data.finJournals.length], before);
  for (const j of db.data.finJournals) assert.ok(Math.abs(j.lines.reduce((s, l) => s + (l.debit || 0) - (l.credit || 0), 0)) < 0.05, j.no);
  assert.ok(db.data.users.some((u) => u.name === NAMES[0]) && db.data.finCards.some((c) => c.name === COMPANIES[0]));
});

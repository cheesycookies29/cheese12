// Two people with the same record open: the second save is refused, not quietly put over the first one's
// (the employee record, Settings). And a list a form depends on must load, or the form does not open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { lookups } from '../public/js/admin/common.js';

const person = { firstName: 'Ana', lastName: 'Reyes', hireDate: '2024-06-01', payType: 'monthly', rate: 30000, phone: '0917', bankAccount: '111' };

test('an employee record changed since the form was opened is not saved over', async () => {
  const f = await seed(setup());
  const { id } = await f.admin.post('/api/hris/employees', person);
  const url = `/api/hris/employees/${id}`;
  const hr = await f.admin.get(url);
  const other = await f.admin.get(url);
  assert.ok(hr.rev, 'the record comes with its version');
  await f.admin.put(url, { bankAccount: '222', rev: hr.rev });
  await assert.rejects(f.admin.put(url, { ...person, phone: '0999', rev: other.rev }), (e) => e.status === 409 && /changed since you opened it/.test(e.message));
  let now = await f.admin.get(url);
  assert.equal(now.bankAccount, '222');
  assert.equal(now.phone, '0917');
  // Opened again: the change goes in beside the first one.
  await f.admin.put(url, { phone: '0999', rev: now.rev });
  now = await f.admin.get(url);
  assert.deepEqual([now.bankAccount, now.phone], ['222', '0999']);
  assert.equal(now.rev === hr.rev, false);
});

test('an employee record saved without a change in between is saved, and the version is not stored on it', async () => {
  const env = setup();
  const f = await seed(env);
  const { id } = await f.admin.post('/api/hris/employees', person);
  const url = `/api/hris/employees/${id}`;
  const a = await f.admin.get(url);
  assert.ok(a.rev);
  const saved = await f.admin.put(url, { ...a, phone: '0999', rev: a.rev });
  assert.equal(saved.rev, (await f.admin.get(url)).rev, 'the answer carries the new version');
  assert.equal('rev' in env.db.data.employees.find((e) => e.id === id), false);
});

test('settings changed since the page was opened are not saved over; the sign-in rules on their own screen do not count', async () => {
  const f = await seed(setup());
  const first = await f.admin.get('/api/admin/settings');
  const second = await f.admin.get('/api/admin/settings');
  assert.ok(first.rev);
  await f.admin.put('/api/admin/settings', { branding: { theme: first.branding.theme, tagline: 'Learning for all' }, rev: first.rev });
  await assert.rejects(f.admin.put('/api/admin/settings', { passingGrade: 60, branding: { theme: second.branding.theme, tagline: '' }, rev: second.rev }), (e) => e.status === 409 && /changed since you opened/.test(e.message));
  const now = await f.admin.get('/api/admin/settings');
  assert.equal(now.branding.tagline, 'Learning for all');
  assert.equal(now.passingGrade, first.passingGrade);
  await f.admin.put('/api/admin/settings', { security: { idleHours: 5 } });
  await f.admin.put('/api/admin/settings', { passingGrade: 60, rev: now.rev });
  assert.equal((await f.admin.get('/api/admin/settings')).passingGrade, 60);
});

test('a list that does not load stops the form that needs it, with the reason', async (t) => {
  const real = globalThis.fetch;
  t.after(() => (globalThis.fetch = real));
  let status = 500;
  globalThis.fetch = async (url) => (String(url).includes('programs')
    ? new Response(JSON.stringify({ error: 'Try again in a moment.' }), { status, headers: { 'Content-Type': 'application/json' } })
    : new Response('[{"id":"t1"}]', { status: 200, headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(lookups('terms', 'programs'), /Try again in a moment/);
  assert.deepEqual(await lookups('terms'), { terms: [{ id: 't1' }] });
  // A list the account may not see is told apart: the form says so and keeps what is stored.
  status = 403;
  const { programs } = await lookups('programs');
  assert.deepEqual([...programs], []);
  assert.equal(programs.notAllowed, true);
});

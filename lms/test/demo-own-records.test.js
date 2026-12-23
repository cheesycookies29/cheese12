// The demo school next to the school's own work (Admin panel → Demo data & backup): what the school set in
// Finance while it was loaded stays, and its own records inside the demo are never taken out unasked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { withoutDemo } from '../server/finance-demo.js';

const PW = 'password123';
async function school() {
  const env = setup({ today: '2026-12-16', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/system/users', { role: 'accountant', name: 'Juana Reyes', username: 'juana', password: PW, campusIds: [env.db.data.campuses[0].id], mustChangePassword: false });
  const acct = env.client();
  await acct.post('/api/hub/login', { username: 'juana', password: PW });
  return { env, admin, acct, data: env.db.data };
}
const names = (list) => list.map((x) => x.name);

test('Finance settings: what the school typed while the demo was loaded stays; the demo\'s own values go', async () => {
  const s = await school();
  const before = structuredClone(s.data.finSettings);
  await s.admin.post('/api/admin/demo');
  await s.admin.del('/api/admin/demo');
  assert.deepEqual(s.data.finSettings, before, 'nothing changed by hand: exactly as before the demo');

  await s.admin.post('/api/admin/demo');
  const now = await s.acct.get('/api/finance/settings');
  await s.acct.put('/api/finance/settings', {
    entity: { ...now.entity, name: 'Our State University', tin: '111-222-333-000' },
    signatories: { ...now.signatories, accountant: { name: 'Juana Reyes, CPA', title: 'Chief Accountant' } },
    bankAccounts: [...now.bankAccounts, { name: 'Our bank', number: '77-1', fund: '05', code: '10102020' }],
  });
  // Refresh: the demo is made again, and a real voucher still prints the school's own names.
  await s.admin.post('/api/admin/demo');
  let f = s.data.finSettings;
  assert.deepEqual([f.entity.name, f.entity.tin, f.signatories.accountant.name], ['Our State University', '111-222-333-000', 'Juana Reyes, CPA']);
  assert.ok(names(f.bankAccounts).includes('Our bank') && f.bankAccounts.length > 1);
  assert.ok(f.signatories.head.name, 'the demo fills in the rest while it is loaded');
  await s.admin.del('/api/admin/demo');
  f = s.data.finSettings;
  assert.deepEqual([f.entity.name, f.signatories.accountant.name, f.signatories.head.name, names(f.bankAccounts), f.offices], ['Our State University', 'Juana Reyes, CPA', '', ['Our bank'], []]);
});

test('a demo loaded before ATLAS kept what it wrote: the school\'s changes stay all the same', async () => {
  const s = await school();
  await s.admin.post('/api/admin/demo');
  delete s.data.finDemoBackup.wrote;
  s.data.finSettings.signatories.cashier = { name: 'Our Cashier', title: 'Cashier III' };
  s.data.finSettings.offices.push({ code: 'HRMO', name: 'Human Resources', head: '' });
  await s.admin.del('/api/admin/demo');
  const f = s.data.finSettings;
  assert.deepEqual([f.signatories.cashier.name, f.signatories.accountant.name, f.entity.tin, names(f.offices), f.bankAccounts], ['Our Cashier', '', '', ['Human Resources'], []]);
});

test('the demo is added to a school that already uses Finance: its offices, names and entries stay', async () => {
  const s = await school();
  await s.acct.put('/api/finance/settings', { offices: [{ code: 'HRMO', name: 'Human Resources', head: 'H. R.' }], paps: [{ code: '310100100001000', name: 'Higher Education' }], bankAccounts: [{ name: 'Our bank', number: '77-1', fund: '05', code: '10102020' }], signatories: { accountant: { name: 'Juana Reyes, CPA', title: 'Chief Accountant' } } });
  await s.acct.post('/api/finance/cards', { kind: 'employee', name: 'Real Person', office: 'HRMO' });
  await s.acct.post('/api/finance/journals', { date: '2026-12-01', fund: '05', journal: 'GJ', particulars: 'Opening', lines: [{ code: '10102020', debit: 100 }, { code: '30101010', credit: 100 }], post: true });
  const before = structuredClone(s.data.finSettings);
  await s.admin.post('/api/admin/demo');
  assert.equal(s.data.finSettings.signatories.accountant.name, 'Juana Reyes, CPA');
  assert.ok(s.data.finSettings.offices.some((o) => o.code === 'HRMO'));
  await s.admin.del('/api/admin/demo');
  const { offices, signatories, entity } = s.data.finSettings;
  assert.deepEqual([offices, signatories, entity], [before.offices, before.signatories, before.entity]);
  assert.ok(names(s.data.finSettings.bankAccounts).includes('Our bank'));
  assert.deepEqual([s.data.finJournals.length, s.data.finCards.length], [1, 1]);
});

test('withoutDemo: a list entry the demo added goes unless it was changed or a real record uses it; a deleted one stays deleted', () => {
  const a = { id: 'a', name: 'Before' };
  const wrote = [a, { id: 'b', name: 'Demo' }, { id: 'c', name: 'Demo, used' }, { id: 'd', name: 'Demo, edited' }];
  const now = [a, wrote[1], wrote[2], { id: 'd', name: 'Ours' }, { id: 'e', name: 'New' }];
  assert.deepEqual(withoutDemo([a], wrote, now, (x) => x.id === 'c').map((x) => x.id), ['a', 'c', 'd', 'e']);
  assert.deepEqual(withoutDemo([a], wrote, now.slice(1)).map((x) => x.id), ['d', 'e']);
  assert.deepEqual(withoutDemo({ x: 1, days: { t: 30 } }, { x: 2, days: { t: 20 } }, { x: 2, days: { t: 45 } }), { x: 1, days: { t: 45 } });
});

test('the school\'s own student in a demo class and own class in a demo term: refused and named; removed only when asked', async () => {
  const s = await school();
  await s.admin.post('/api/admin/demo');
  const { data } = s;
  assert.deepEqual((await s.admin.get('/api/admin/demo')).inDemo, []);
  const term = data.terms.find((t) => t.demoKey === 'current');
  const ann = await s.admin.post('/api/admin/users', { role: 'student', name: 'Ann Real', username: 'ann', password: PW, programId: data.programs[0].id, mustChangePassword: false });
  const section = data.sections.find((x) => x.demo && x.termId === term.id && x.campusId === data.campuses[0].id && data.enrollments.filter((e) => e.sectionId === x.id).length < x.capacity - 2);
  await s.admin.post('/api/admin/enrollments', { studentId: ann.id, sectionId: section.id, force: true, override: true });
  const own = await s.admin.post('/api/admin/sections', { courseId: section.courseId, termId: term.id, name: 'OURS', capacity: 40, meetings: [] });
  const count = () => ['users', 'sections', 'enrollments', 'registrations', 'assessments'].map((k) => data[k].length);
  const before = count();
  const status = await s.admin.get('/api/admin/demo');
  assert.match(status.inDemo[0], /^1 enrollment of your own student in a demo class \(Ann Real in /);
  assert.match(status.inDemo[1], /^1 class of your own in a demo term or of a demo course \(.* OURS\)$/);
  for (const call of [() => s.admin.del('/api/admin/demo'), () => s.admin.post('/api/admin/demo')]) {
    await assert.rejects(call(), (err) => err.status === 409 && /Your own records are inside the demo school.*Ann Real in .*OURS/.test(err.message));
  }
  assert.deepEqual(count(), before, 'nothing was touched');
  assert.ok(data.users.some((u) => u.username === 'registrar.demo' && u.status === 'active'));
  await s.admin.del('/api/admin/demo?withMine=1');
  assert.deepEqual([data.sections.some((x) => x.id === own.id), data.enrollments.length, data.registrations.length], [false, 0, 0]);
  assert.ok(data.users.some((u) => u.id === ann.id), 'the student stays');
});

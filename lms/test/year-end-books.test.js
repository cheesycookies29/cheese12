// Finance at the year's end: a check cancelled after its month was closed leaves that month's budget reports as
// they were; an obligation is never increased from a lapsed allotment; nothing is obligated in a closed month
// or on a day still to come.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';
async function office(at) {
  let today = at;
  const env = setup({ clock: () => new Date(`${today}T10:00:00`), options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const clients = {};
  const signIn = async () => {
    for (const u of ['acct', 'budget', 'cash', 'head']) await (clients[u] ||= env.client()).post('/api/hub/login', { username: u, password: PW });
  };
  for (const [role, username, name] of [['accountant', 'acct', 'Alma Accountant'], ['budget', 'budget', 'Ben Budget'], ['cashier', 'cash', 'Cora Cashier'], ['approver', 'head', 'Hector Head']]) await admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await signIn();
  const { acct, budget, cash, head } = clients;
  await acct.put('/api/finance/settings', {
    fiscalYear: 2026, offices: [{ code: 'ADM', name: 'Administrative Services' }], paps: [{ code: '310100100001000', name: 'Higher Education Program' }],
    bankAccounts: [{ name: 'DBP – MDS', number: 'MDS-1', fund: '01', code: '10104040', kind: 'mds' }],
    signatories: { cashier: { name: 'Cora Cashier', title: 'Cashier III' }, accountant: { name: 'Alma Accountant', title: 'Chief Accountant' }, head: { name: 'Hector Head', title: 'University President' } },
  });
  const payee = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const ap = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  await budget.post('/api/finance/ncas', { no: 'NCA-26-0001', date: `${at.slice(0, 7)}-01`, amount: 800000 });
  const obligate = async (amount, date) => {
    const o = await budget.post('/api/finance/obligations', { fund: '01', payeeId: payee.id, office: 'ADM', particulars: 'Janitorial services', lines: [{ allotmentId: al.id, code: '50212020', amount }] });
    return budget.post(`/api/finance/obligations/${o.id}/obligate`, { date });
  };
  const voucher = async (o, gross, date) => {
    const dv = await cash.post('/api/finance/dvs', { fund: '01', payeeId: payee.id, orsId: o.id, gross, nature: 'services', mode: 'check', office: 'ADM', particulars: 'Janitorial services', date, submit: true });
    await acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'With the paper voucher', date });
    await head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return dv;
  };
  const saaodb = async (fy) => (await budget.get(`/api/finance/budget/saaodb?fund=01&fy=${fy}`));
  const aging = async (asOf) => (await budget.get(`/api/finance/budget/aging?asOf=${asOf}&fund=01`)).total;
  const raod = (fy) => budget.get(`/api/finance/budget/raod?fund=01&cls=MOOE&fy=${fy}`);
  return { env, acct, budget, cash, payee, obligate, voucher, saaodb, aging, raod, go: async (d) => { today = d; await signIn(); } };
}

test('a December check cancelled and paid again in January: the closed year keeps its figures, January nets to nothing', async () => {
  const f = await office('2026-12-15');
  const o = await f.obligate(30000, '2026-12-15');
  const dv = await f.voucher(o, 10000, '2026-12-15');
  await f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: '000101', date: '2026-12-15' });
  await f.go('2027-01-08');
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-12' });
  const mooe = async () => (await f.saaodb(2026)).rows.find((r) => r.cls === 'MOOE');
  const before = [(await mooe()).disbursements, await f.aging('2026-12-31')];
  assert.deepEqual(before, [[0, 0, 0, 10000], 20000]);
  await f.acct.post(`/api/finance/dvs/${dv.id}/void-payment`, { reason: 'Stale', date: '2027-01-08' });
  assert.deepEqual([(await mooe()).disbursements, await f.aging('2026-12-31')], before, 'the closed year is as it was reported');
  assert.equal(await f.aging('2027-01-08'), 30000, 'owed again from the day it was cancelled');
  assert.deepEqual((await f.saaodb(2027)).prior.map((r) => r.disbursements), [[-10000, 0, 0, 0]]);
  assert.deepEqual((await f.raod(2027)).prior.map((r) => [r.date, r.particulars, r.disbursement]), [['2027-01-08', 'Check 000101 cancelled: CleanPro Services', -10000]]);
  assert.equal((await f.raod(2026)).totals.disbursements, 10000);
  await f.budget.post('/api/finance/ncas', { no: 'NCA-27-0001', date: '2027-01-05', amount: 100000 });
  await f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: '000102', date: '2027-01-08' });
  assert.deepEqual((await f.saaodb(2027)).prior.map((r) => r.total), [0], 'as FAR No. 4: cancelled and paid again');
  assert.equal(await f.aging('2027-01-08'), 20000);
  assert.deepEqual([(await mooe()).disbursements, await f.aging('2026-12-31')], before);
  // Entries made before the charges were kept with a cancelled check read the voucher's own.
  delete f.env.db.data.finDvs[0].voided[0].charges;
  assert.deepEqual((await mooe()).disbursements, before[0]);
});

test('a lapsed allotment takes no increase; a decrease and a new year\'s request still work as they did', async () => {
  const f = await office('2026-12-15');
  const o = await f.obligate(30000, '2026-12-15');
  await f.go('2027-01-08');
  const adjust = (amount, date) => f.budget.post(`/api/finance/obligations/${o.id}/adjust`, { line: 0, amount, reason: 'Actual bill', date });
  await assert.rejects(adjust(5000, '2027-01-08'), /GARO-2026-001 is for 2026, so nothing more can be obligated from it on 2027-01-08/);
  await assert.rejects(adjust(5000, '2027-02-01'), /cannot be dated in the future/);
  assert.equal(f.env.db.data.finObligations[0].lines[0].adjusted || 0, 0);
  await adjust(2000, '2026-12-31'); // December is still open: dated in the allotment's year
  await adjust(-7000, '2027-01-08');
  assert.equal((await f.raod(2027)).prior[0].adjustment, -7000);
});

test('Box B: not in a closed month, not on a day still to come', async () => {
  const f = await office('2026-10-05');
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-09' });
  await assert.rejects(f.obligate(1000, '2026-09-15'), /The books are closed through September 2026/);
  await assert.rejects(f.obligate(1000, '2026-10-06'), /An obligation cannot be dated in the future/);
  assert.ok(f.env.db.data.finObligations.every((o) => o.status === 'draft' && !o.no));
  assert.match((await f.obligate(1000, '2026-10-05')).no, /^01-2026-10-0001$/);
});

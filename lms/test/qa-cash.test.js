// QA (December 2026) of Finance cash, accounting and document flow: regression tests for what the
// review found. Cash reports are certified only for a period that is over; a check cancelled with a
// date inside a period already advised to the bank still goes on the next ACIC; an allotment's share
// for an office never takes what offices with no share have already obligated; official receipts are
// dated in the order of their numbers (the RAAF's serial ranges depend on it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('approver', 'head', 'Hector Head');
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, head] = await Promise.all(['acct', 'budget', 'cash', 'head'].map(signIn));
  const s = await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Services', head: 'Mr. Ramon Dela Paz' }, { code: 'ACCT', name: 'Accounting Office', head: 'Alma Accountant, CPA' }],
    paps: [{ code: '310100100001000', name: 'Higher Education Program' }],
    bankAccounts: [{ name: 'DBP Naga – MDS', number: 'MDS-2001-77', fund: '01', code: '10104040', kind: 'mds' }, { name: 'Land Bank', number: '0000-1111-22', fund: '05', code: '10102020' }],
    signatories: { cashier: { name: 'Cora Cashier', title: 'Cashier III' }, accountant: { name: 'Alma Accountant', title: 'Chief Accountant' }, head: { name: 'Hector Head', title: 'University President' } },
    notedByOffice: 'ADM',
  });
  const janitor = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const ap = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  await budget.post('/api/finance/ncas', { no: 'NCA-BMB-26-0001', date: '2026-01-10', amount: 800000 });
  const mds = s.bankAccounts.find((b) => b.kind === 'mds');
  const obligate = async (amount, date, officeCode = 'ADM') => {
    const ors = await budget.post('/api/finance/obligations', { fund: '01', payeeId: janitor.id, office: officeCode, particulars: `Services ${amount}`, lines: [{ allotmentId: al.id, code: '50212020', amount }] });
    await budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date });
    return ors;
  };
  const check = async (amount, date, checkNo) => {
    const ors = await obligate(amount, date);
    const dv = await cash.post('/api/finance/dvs', { fund: '01', payeeId: janitor.id, orsId: ors.id, gross: amount, nature: 'services', mode: 'check', office: 'ADM', particulars: `Payment ${amount}`, date, submit: true });
    await acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date });
    await head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo, date });
  };
  return { admin, acct, budget, cash, head, mds, al, obligate, check };
}

test('QA cash: a cash report is certified only once its period is over (never a month still running, never a future one)', async () => {
  const env = setup(); // today: 2026-08-10
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000101');
  const month = { account: f.mds.id, period: 'month', month: '2026-08' };
  const r = await f.cash.get(`/api/finance/cash-reports/rci?${new URLSearchParams(month)}`);
  assert.equal(r.notOver, true, 'the screen hides Certify and says why');
  await assert.rejects(f.cash.post('/api/finance/cash-reports/rci/certify', month), /August 2026 is not over yet: certify the RCI on or after August 31, 2026/);
  await assert.rejects(f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'month', month: '2027-03' }), /not over yet/);
  await assert.rejects(f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'year', year: '2026' }), /not over yet/);
  await assert.rejects(f.acct.post('/api/finance/cash-reports/far4/certify', { fund: '01', month: '2026-08' }), /not over yet/);
  await assert.rejects(f.cash.post('/api/finance/cash-reports/acic/certify', { account: f.mds.id, period: 'day', date: '2026-08-11' }), /not over yet/);
  // The days so far (a range ending today), or a day that is over: certified.
  const range = { account: f.mds.id, period: 'range', from: '2026-08-01', to: '2026-08-10' };
  assert.equal((await f.cash.get(`/api/finance/cash-reports/rci?${new URLSearchParams(range)}`)).notOver, false);
  const v = await f.cash.post('/api/finance/cash-reports/rci/certify', range);
  assert.equal(v.version, 1);
  assert.equal(v.total, 9500);
});

test('QA cash: a check cancelled after it was advised goes on the next ACIC; the cancellation is never dated inside the period already advised', async () => {
  const env = setup();
  const f = await office(env);
  const dv = await f.check(10000, '2026-08-03', '000501');
  const a1 = await f.cash.post('/api/finance/cash-reports/acic/certify', { account: f.mds.id, period: 'range', from: '2026-08-01', to: '2026-08-05' });
  assert.deepEqual(a1.doc.tables[0].rows.map((r) => r.cells[0]), ['000501']);
  // The Chief Accountant voids it on the 10th: dating the cancellation the 4th (inside the ACIC sent) is refused.
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv.id}/void-payment`, { reason: 'Spoiled, found on the 10th', date: '2026-08-04' }), new RegExp(`The ACIC ${a1.no} for DBP Naga – MDS · MDS-2001-77, August 1, 2026 to August 5, 2026, is certified, and this would change it`));
  await f.acct.post(`/api/finance/dvs/${dv.id}/void-payment`, { reason: 'Spoiled, found on the 10th', date: '2026-08-10' });
  const d = await f.cash.get(`/api/finance/cash-reports/acic?account=${f.mds.id}&period=day&date=2026-08-10`);
  assert.deepEqual(d.doc.tables[0].rows.map((r) => [r.cells[0], r.cancelled, r.cells[5]]), [['000501', true, 'Cancelled August 10, 2026']]);
  const a2 = await f.cash.post('/api/finance/cash-reports/acic/certify', { account: f.mds.id, period: 'day', date: '2026-08-10' });
  assert.equal(a2.no, '2026-08-0002');
  // Advised once: not again on a later ACIC.
  await assert.rejects(f.cash.post('/api/finance/cash-reports/acic/certify', { account: f.mds.id, period: 'range', from: '2026-08-01', to: '2026-08-10' }), /No checks to advise/);
  // A cancellation of a check never advised as issued, dated before the period, does not come in.
  const dv2 = await f.check(5000, '2026-08-06', '000502');
  await f.acct.post(`/api/finance/dvs/${dv2.id}/void-payment`, { reason: 'Spoiled', date: '2026-08-06' });
  assert.equal((await f.cash.get(`/api/finance/cash-reports/acic?account=${f.mds.id}&period=day&date=2026-08-09`)).doc.tables[0].rows.length, 0);
});

test('QA cash: an office\'s allocation never takes what offices with no share have already obligated', async () => {
  const env = setup();
  const f = await office(env);
  // ADM obligates 10,000 before the allotment is distributed.
  await f.obligate(10000, '2026-02-01', 'ADM');
  await assert.rejects(f.budget.post('/api/finance/allocations', { allotmentId: f.al.id, to: 'ACCT', amount: 600000, date: '2026-02-02', ref: 'FRA 1' }), /Only ₱590,000.00 of GARO-2026-001 .* is free to allocate: ₱600,000.00 is not yet allocated, and ₱10,000.00 of it is already obligated by offices with no allocation/);
  const a = await f.budget.post('/api/finance/allocations', { allotmentId: f.al.id, to: 'ACCT', amount: 590000, date: '2026-02-02', ref: 'FRA 1' });
  assert.equal(a.notAllocated.balance, 0);
  // ADM's first share takes its own obligations along.
  const b = await f.budget.post('/api/finance/allocations', { allotmentId: f.al.id, to: 'ADM', amount: 10000, date: '2026-02-02', ref: 'FRA 2' });
  assert.deepEqual(b.offices.map((o) => [o.office, o.allocated, o.obligated, o.balance]), [['ACCT', 590000, 0, 590000], ['ADM', 10000, 10000, 0]]);
  assert.deepEqual(b.notAllocated, { allocated: 0, obligated: 0, balance: 0 });
  // The FRA's balances add up to what the allotment has left.
  const fra = await f.budget.get('/api/finance/budget/fra?fy=2026');
  assert.equal(fra.totals.balance, 590000);
});

test('QA cash: official receipts are dated in the order of their numbers, never before the booklet was issued', async () => {
  const env = setup();
  const f = await office(env);
  const users = (await f.admin.get('/api/finance/users')).users;
  const cash = users.find((u) => u.username === 'cash');
  await f.cash.post('/api/finance/booklets', { form: '51', from: 2001, to: 2050, fund: '05', collectorId: cash.id, date: '2026-07-10' });
  const line = [{ code: '40202010', amount: 100 }];
  await assert.rejects(f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: '2026-07-09', lines: line }), /issued on 2026-07-10: a receipt from it cannot be dated before that/);
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: '2026-08-05', lines: line });
  await assert.rejects(f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Late entry', date: '2026-08-03', lines: line }), /O.R. 0002001 is dated 2026-08-05: the next receipt \(O.R. 0002002\) cannot be dated before it/);
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: '2026-08-05', lines: line });
});

test('QA cash: the demo\'s RAAF serial ranges match its quantities', async () => {
  const env = setup({ today: '2026-12-16' });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo', {});
  const cash = env.client();
  await cash.post('/api/hub/login', { username: 'cashier.demo', password: 'demo1234' });
  const count = (qty, from, to) => (qty === '' ? from === '' && to === '' : Number(to) - Number(from) + 1 === qty);
  let rows = 0;
  for (const month of ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
    const r = await cash.get(`/api/finance/cash-reports/raaf?month=${month}`);
    for (const { cells } of r.doc.tables[0].rows) {
      rows++;
      for (const at of [1, 4, 7, 10]) assert.ok(count(cells[at], cells[at + 1], cells[at + 2]), `${month}, ${cells[0]}: ${cells.slice(at, at + 3).join(' ')}`);
    }
  }
  assert.ok(rows >= 5);
});

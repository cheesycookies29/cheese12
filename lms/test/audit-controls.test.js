// The controls an auditor tests in Finance: a payable is paid once, whichever way the voucher is made; an
// obligation is cancelled on a date, with a reason; whoever prepared an order does not approve it; stock is
// issued only after it arrived; a year closed again closes to nothing; an order's obligation covers what is
// delivered on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { financeOffice } from './finance-office.js';

const AP = '20101010';
const payable = (f, amount, more = {}) => ({ payeeId: f.supplier.id, gross: amount, debits: [{ code: AP, amount }], ...more });

test('a delivery paid through its voucher is not paid again by a voucher without an obligation', async () => {
  const f = await financeOffice();
  const po = await f.order([{ qty: 100, unitCost: 100 }]);
  const iar = await f.deliver(po, 100);
  // Before it is paid: the delivery is owed, and it is paid through its own obligation.
  await assert.rejects(f.voucher(payable(f, 10000), 'draft'), /Bicol Office Depot.*₱10,000\.00.*accepted deliver.*through/i);
  await f.voucher({ payeeId: f.supplier.id, orsId: po.orsId, iarId: iar.id, gross: 10000 });
  assert.equal(f.balance(AP, f.supplier.id), 0);
  await assert.rejects(f.voucher(payable(f, 10000), 'draft'), /only ₱0\.00/i);
  await assert.rejects(f.voucher({ ...payable(f, 500), payeeId: f.janitor.id }, 'draft'), /CleanPro Services.*only ₱0\.00/i, 'nor is anyone paid who is owed nothing');
  assert.equal(f.d.finDvs.length, 1);
});

test('a payable from last year is paid without an obligation, once, and the entry names the payee', async () => {
  const f = await financeOffice();
  await f.acct.post('/api/finance/journals', { date: '2026-08-01', fund: '01', journal: 'GJ', particulars: 'Payables brought forward', post: true, lines: [{ code: '30101010', debit: 8000 }, { code: AP, credit: 8000, cardId: f.supplier.id }] });
  await assert.rejects(f.voucher(payable(f, 8000.01), 'draft'), /only ₱8,000\.00/);
  const first = await f.voucher(payable(f, 5000), 'draft');
  assert.equal(first.debits[0].cardId, f.supplier.id, 'the subsidiary is filled in');
  await assert.rejects(f.voucher(payable(f, 5000), 'draft'), /only ₱3,000\.00/, 'less what is already on a voucher');
  await assert.rejects(f.voucher(payable(f, 1000, { debits: [{ code: AP, amount: 1000, cardId: f.janitor.id }] }), 'draft'), /CleanPro Services/, 'nor out of what another card is owed');
  await f.certify(first);
  await f.head.post(`/api/finance/dvs/${first.id}/approve`);
  // Settled another way after the approval: checked again when it is paid.
  const j = await f.acct.post('/api/finance/journals', { date: '2026-08-10', fund: '01', journal: 'GJ', particulars: 'Goods returned', post: true, lines: [{ code: AP, debit: 8000, cardId: f.supplier.id }, { code: '30101010', credit: 8000 }] });
  await assert.rejects(f.pay(first), /only ₱0\.00/);
  await f.acct.post(`/api/finance/journals/${j.id}/reverse`, { reason: 'Wrong supplier', date: '2026-08-10' });
  await f.pay(first);
  assert.equal(f.balance(AP, f.supplier.id), -3000);
  // A payable booked with no payee named: who is owed it is said on the books first.
  await f.acct.post('/api/finance/journals', { date: '2026-08-10', fund: '01', journal: 'GJ', particulars: 'Opening payables', post: true, lines: [{ code: '30101010', debit: 700 }, { code: AP, credit: 700 }] });
  await assert.rejects(f.voucher({ ...payable(f, 700), payeeId: f.janitor.id }, 'draft'), /₱700\.00 .*no payee named/);
});

test('an obligation cancelled after its month was closed counts on the day it is cancelled, with the reason', async () => {
  const f = await financeOffice('2026-08-10');
  const o = await f.obligate(10000, '2026-08-10');
  await f.obligate(20000, '2026-08-10');
  await f.go('2026-10-05');
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-09' });
  const cancel = (body) => f.budget.post(`/api/finance/obligations/${o.id}/cancel`, body);
  await assert.rejects(cancel({}), /Give the reason/);
  await assert.rejects(cancel({ reason: 'Not pursued', date: '2026-09-20' }), /books are closed through September 2026/);
  await assert.rejects(cancel({ reason: 'Not pursued', date: '2026-10-06' }), /future/);
  assert.equal(f.d.finObligations[0].status, 'obligated');
  await cancel({ reason: 'Not pursued' });
  const mooe = (await f.saaodb(2026)).rows.find((r) => r.cls === 'MOOE');
  assert.deepEqual(mooe.obligations, [0, 0, 30000, -10000]);
  assert.equal(await f.aging('2026-09-30'), 30000);
  assert.equal(await f.aging('2026-10-05'), 20000);
  const rows = (await f.raod(2026)).rows.filter((r) => r.ref === o.no).map((r) => [r.date, r.obligation, r.particulars]);
  assert.deepEqual(rows.map((r) => r.slice(0, 2)), [['2026-08-10', 10000], ['2026-10-05', -10000]]);
  assert.match(rows[1][2], /Cancelled: Not pursued/);
  // The allotment is free again, and the request says what it is.
  assert.equal((await f.budget.get('/api/finance/allotments?fund=01&fy=2026'))[0].obligated, 20000);
  const view = await f.budget.get(`/api/finance/obligations/${o.id}`);
  assert.deepEqual([view.status, view.cancelReason, view.cancelledOn, view.obligatedAmount, view.unpaid], ['cancelled', 'Not pursued', '2026-10-05', 0, 0]);
  assert.equal(view.total, 10000, 'the request still says what it was for');
  await assert.rejects(cancel({ reason: 'Again' }), /Already cancelled/);
  // Never obligated: cancelled as before, with no trace in the reports.
  const draft = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, office: 'ADM', particulars: 'Draft', lines: [{ allotmentId: f.al.id, code: '50212020', amount: 500 }] });
  await f.budget.post(`/api/finance/obligations/${draft.id}/cancel`, {});
  assert.equal((await f.saaodb(2026)).totals.totalObligations, 20000);
});

test('an earlier year\'s obligation cancelled this year: last year keeps its figures, this year shows the adjustment', async () => {
  const f = await financeOffice('2026-12-15');
  const o = await f.obligate(10000, '2026-12-15');
  await f.go('2027-01-08');
  await f.budget.post(`/api/finance/obligations/${o.id}/cancel`, { reason: 'Supplier withdrew' });
  assert.equal((await f.saaodb(2026)).totals.totalObligations, 10000);
  assert.deepEqual((await f.saaodb(2027)).prior.map((r) => r.adjustments), [-10000]);
  assert.deepEqual((await f.raod(2027)).prior.map((r) => r.adjustment), [-10000]);
});

test('whoever prepared a purchase order does not approve it, an administrator included', async () => {
  const f = await financeOffice();
  const own = await f.order([{ qty: 10, unitCost: 100 }], { by: f.admin, to: 'obligated' });
  await assert.rejects(f.admin.post(`/api/finance/pos/${own.id}/approve`), (e) => e.status === 403 && /someone other than/i.test(e.message));
  const inSheet = async (who) => JSON.stringify(await who.get('/api/finance/dashboard')).includes(own.no);
  assert.equal(await inSheet(f.head), true);
  assert.equal((await f.head.post(`/api/finance/pos/${own.id}/approve`)).status, 'approved');
});

test('supplies are issued only from what had arrived by the day of issue', async () => {
  const f = await financeOffice('2026-07-20');
  const early = await f.order([{ qty: 5, unitCost: 90 }]);
  await f.deliver(early, 5);
  await f.go('2026-08-10');
  const po = await f.order([{ qty: 100, unitCost: 100 }]);
  await f.deliver(po, 100);
  const ris = await f.admin.post('/api/finance/ris', { office: 'ADM', purpose: 'Enrollment', items: [{ itemId: f.item.id, qty: 10 }] });
  const issue = (date) => f.supply.post(`/api/finance/ris/${ris.id}/issue`, { date });
  await assert.rejects(issue('2026-07-31'), /Only 5 ream of Paper.*2026-07-31/);
  assert.equal(f.d.finStock.length, 2, 'nothing moved');
  await issue('2026-08-10');
  assert.deepEqual(f.d.finStock.slice(2).map((m) => [m.qty, m.unitCost]), [[-5, 90], [-5, 100]]);
});

test('a year closed again after its closing was reversed closes to nothing', async () => {
  const f = await financeOffice('2026-12-15');
  const entry = (lines) => f.acct.post('/api/finance/journals', { date: '2026-12-15', fund: '05', journal: 'GJ', particulars: 'Entry', post: true, lines });
  await entry([{ code: '10102020', debit: 1000 }, { code: '40202010', credit: 1000 }]);
  await f.go('2027-01-08');
  const close = () => f.acct.post('/api/finance/closing', { year: 2026, fund: '05' });
  const first = await close();
  const undone = await f.acct.post(`/api/finance/journals/${first.id}/reverse`, { reason: 'Late entry', date: '2027-01-08' });
  assert.equal(undone.date, '2026-12-31', 'the reversal belongs to the year it reopens');
  await close();
  const tb = await f.acct.get('/api/finance/trial-balance?fund=05&asOf=2026-12-31');
  const rows = tb.rows.filter((r) => r.debit || r.credit).map((r) => [r.code, r.debit, r.credit]);
  assert.deepEqual(rows, [['10102020', 1000, 0], ['30101010', 0, 1000]]);
  // Closed books: the reversal waits until December is reopened.
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-12' });
  const again = f.d.finJournals.find((j) => j.source?.kind === 'closing' && !j.reversedBy);
  await assert.rejects(f.acct.post(`/api/finance/journals/${again.id}/reverse`, { reason: 'Late entry' }), /books are closed through December 2026/);
});

test('an order\'s obligation is not reduced below what was delivered, nor taken away while nothing is delivered', async () => {
  const f = await financeOffice();
  const po = await f.order([{ qty: 100, unitCost: 100 }]);
  const adjust = (amount, id = po.orsId) => f.budget.post(`/api/finance/obligations/${id}/adjust`, { line: 0, amount, reason: 'Savings' });
  await assert.rejects(adjust(-1000), /PO .* cancel the order/i);
  await f.deliver(po, 60);
  await assert.rejects(adjust(-4000.01), /₱6,000\.00.*deliver/i);
  await adjust(-3000); // the supplier will deliver only 10 more
  await assert.rejects(f.deliver(po, 40), /obligation/i);
  await f.deliver(po, 10);
  assert.equal(f.balance(AP), -7000);
});

test('an order delivered in fractions adds up to the order, and an exact reduction to what was paid is taken', async () => {
  const f = await financeOffice();
  const po = await f.order([{ qty: 3, unitCost: 33.33 }]);
  const a = await f.deliver(po, 1.5);
  const b = await f.deliver(po, 1.5);
  assert.equal(Math.round((a.total + b.total) * 100), 9999);
  for (const [amount, paid] of [[8990.9, 5530.81], [2000.1, 1000.35], [7123.47, 2222.29]]) {
    const o = await f.obligate(amount, '2026-08-10');
    await f.voucher({ payeeId: f.janitor.id, orsId: o.id, gross: paid }, 'draft');
    const v = await f.budget.post(`/api/finance/obligations/${o.id}/adjust`, { line: 0, amount: Math.round((paid - amount) * 100) / 100, reason: 'Actual bill' });
    assert.equal(v.obligatedAmount, paid);
  }
});

// More of the controls an auditor tests in Finance: an advance is liquidated only for what was not already
// paid out of it; stock issued is charged to the fund that bought it; who changes a payee's tax details; no
// payment to a blacklisted payee; dates that follow the order of the papers; and a delivery, NCA, collection
// report or liquidation recorded by mistake is cancelled where it was recorded, with a reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { financeOffice } from './finance-office.js';

const AP = '20101010';
const MDS = '10104040';
const SDO = '19901030';
const COLLECTING = '10101010';
const SUPPLIES = '10404010';
const WHY = { reason: 'Recorded by mistake' };

// The cashier's advance of 20,000 (as special disbursing officer), paid.
async function withAdvance() {
  const f = await financeOffice();
  const ors = await f.obligate(20000, '2026-08-10', f.officer);
  const adv = await f.voucher({ payeeId: f.officer.id, orsId: ors.id, gross: 20000, kind: 'advance', advanceType: 'sdo' });
  f.liquidate = (amount, more = {}) => f.acct.post('/api/finance/liquidations', { dvId: adv.id, lines: [{ code: '50212020', amount }], ...more });
  f.advance = async () => (await f.acct.get('/api/finance/advances?all=1')).find((a) => a.id === adv.id);
  return { f, adv };
}
async function payOutCash(f, amount) {
  const ors = await f.obligate(amount, '2026-08-10');
  const dv = await f.voucher({ payeeId: f.janitor.id, orsId: ors.id, gross: amount, mode: 'cash', officerId: f.officer.id }, 'approved');
  await f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { date: '2026-08-10' });
  return dv;
}

test('what was paid out of an advance on vouchers is not liquidated again', async () => {
  const { f, adv } = await withAdvance();
  await payOutCash(f, 3000);
  const a = await f.advance();
  assert.deepEqual([a.paidOut, a.outstanding], [3000, 17000]);
  await assert.rejects(f.liquidate(20000), /Only ₱17,000\.00.*₱3,000\.00.*paid out/i);
  await f.liquidate(17000);
  assert.equal(f.balance(SDO, f.officer.id), 0);
  assert.equal((await f.advance()).outstanding, 0);
  await assert.rejects(f.acct.post(`/api/finance/dvs/${adv.id}/void-payment`, WHY), /liquidated|paid out/i);
});

test('an advance paid out in full on vouchers is settled, and a payout counts against the advance of its time', async () => {
  const { f, adv } = await withAdvance();
  await payOutCash(f, 20000);
  assert.equal((await f.advance()).outstanding, 0);
  await assert.rejects(f.acct.post(`/api/finance/dvs/${adv.id}/void-payment`, WHY), /paid out/i);
  await f.go('2026-08-20');
  const ors = await f.obligate(5000, '2026-08-20', f.officer);
  const next = await f.voucher({ payeeId: f.officer.id, orsId: ors.id, gross: 5000, kind: 'advance', advanceType: 'sdo' });
  assert.equal((await f.acct.get('/api/finance/advances')).find((a) => a.id === next.id).outstanding, 5000);
});

test('supplies issued are charged to the fund that bought them', async () => {
  const f = await financeOffice();
  await f.deliver(await f.order([{ qty: 10, unitCost: 100 }]), 10);
  const ris = await f.admin.post('/api/finance/ris', { office: 'ADM', purpose: 'Office use', items: [{ itemId: f.item.id, qty: 10 }] });
  await f.supply.post(`/api/finance/ris/${ris.id}/approve`);
  await f.supply.post(`/api/finance/ris/${ris.id}/issue`, { receivedBy: 'Rey Receiver' });
  const report = await f.supply.get('/api/finance/rsmi?month=2026-08');
  assert.deepEqual([report.rows[0].fund, report.unpostedFunds], ['01', ['01']]);
  await assert.rejects(f.supply.post('/api/finance/rsmi', { month: '2026-08', fund: '05' }), /fund 05.*fund 01/i);
  const j = await f.supply.post('/api/finance/rsmi', { month: '2026-08' });
  assert.deepEqual([j.fund, j.total, j.jevNos.length], ['01', 1000, 1]);
  assert.equal(f.balance(SUPPLIES), 0);
});

test('a shortage found in a count is charged to the fund that bought the item', async () => {
  const f = await financeOffice();
  await f.deliver(await f.order([{ qty: 10, unitCost: 100 }]), 10);
  await f.supply.post('/api/finance/inventory-count', { asOf: '2026-08-10', fund: '05', counts: { [f.item.id]: 8 } });
  const j = f.d.finJournals.at(-1);
  assert.deepEqual([j.source.kind, j.fund, j.total], ['count', '01', 200]);
});

test("a payee's TIN and tax treatment are changed by the Chief Accountant, and the history says from what to what", async () => {
  const f = await financeOffice();
  const put = (who, body) => who.put(`/api/finance/cards/${f.supplier.id}`, body);
  for (const body of [{ tin: '999-999-999-000' }, { vat: 'nonvat' }, { taxType: 'individual' }, { nature: 'goods' }]) await assert.rejects(put(f.cash, body), (e) => e.status === 403 && /tax/i.test(e.message), JSON.stringify(body));
  await put(f.cash, { phone: '054 123 4567' });
  await put(f.acct, { tin: '999-999-999-000', vat: 'nonvat' });
  const line = f.d.finAudit.at(-1);
  assert.match(line.text || line.action || JSON.stringify(line), /TIN 123-456-789-000 → 999-999-999-000.*tax status .* → /);
});

test('a payee blacklisted after approval is not paid, by check or on an LDDAP-ADA', async () => {
  const f = await financeOffice();
  const ors = await f.obligate(9000, '2026-08-10', f.supplier);
  const byCheck = await f.voucher({ payeeId: f.supplier.id, orsId: ors.id, gross: 4000 }, 'approved');
  const byAda = await f.voucher({ payeeId: f.supplier.id, orsId: ors.id, gross: 3000, mode: 'ada' }, 'approved');
  const waiting = await f.voucher({ payeeId: f.supplier.id, orsId: ors.id, gross: 2000 }, 'certified');
  await f.acct.put(`/api/finance/cards/${f.supplier.id}`, { status: 'blacklisted' });
  await assert.rejects(f.pay(byCheck), /Bicol Office Depot.*blacklisted/);
  await assert.rejects(f.cash.post('/api/finance/lddaps', { dvIds: [byAda.id] }), /Bicol Office Depot.*blacklisted/);
  await assert.rejects(f.head.post(`/api/finance/dvs/${waiting.id}/approve`), /Bicol Office Depot.*blacklisted/);
  assert.equal(f.d.finLddaps.length, 0);
  await f.acct.put(`/api/finance/cards/${f.supplier.id}`, { status: 'active' });
  await f.pay(byCheck);
});

test('Box C, the payment and the receipt are dated in the order they happen', async () => {
  const f = await financeOffice();
  const ors = await f.obligate(5000, '2026-08-10');
  const dv = await f.voucher({ payeeId: f.janitor.id, orsId: ors.id, gross: 5000 }, 'draft');
  await assert.rejects(f.certify(dv, '2026-09-01'), /future/);
  await assert.rejects(f.certify(dv, '2026-08-09'), /before the voucher/);
  await f.go('2026-08-12');
  await f.certify(dv, '2026-08-12');
  await f.go('2026-08-14');
  const sign = (date) => f.head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
  await assert.rejects(sign('2026-08-11'), /Box C is dated 2026-08-12/);
  await assert.rejects(sign('2026-08-15'), /future/);
  await sign('2026-08-14');
  await assert.rejects(f.pay(dv, '2026-08-11'), /approved.*2026-08-14/i);
  await assert.rejects(f.pay(dv, '2026-08-13'), /approved.*2026-08-14/i);
  await f.pay(dv, '2026-08-14');
  const receipt = (date) => f.cash.post(`/api/finance/dvs/${dv.id}/receipt`, { date });
  await assert.rejects(receipt('2026-08-13'), /paid on 2026-08-14/i);
  await assert.rejects(receipt('2026-08-15'), /future/);
  await receipt('2026-08-14');
});

test('a voucher is not certified into a month that is closed', async () => {
  const f = await financeOffice();
  const ors = await f.obligate(5000, '2026-08-10');
  const dv = await f.voucher({ payeeId: f.janitor.id, orsId: ors.id, gross: 5000 }, 'draft');
  await f.go('2026-09-05');
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-08' });
  await assert.rejects(f.certify(dv, '2026-08-20'), /closed through/);
  await f.certify(dv, '2026-09-05');
});

// The janitor's or officer's official receipt from the cashier.
async function receipt(f, lines, more = {}) {
  if (!f.d.finBooklets.length) await f.cash.post('/api/finance/booklets', { form: '51', from: 1, to: 50, fund: '01', collectorId: f.users.cash.id, date: '2026-08-01' });
  return f.cash.post('/api/finance/receipts', { bookletId: f.d.finBooklets[0].id, fund: '01', payorCardId: f.officer.id, payorName: 'Cora Cashier', mode: 'cash', date: '2026-08-10', lines, ...more });
}

test('a refund is dated on or after the advance, not in the future and not in a closed month', async () => {
  const { f } = await withAdvance();
  const r = await receipt(f, [{ code: SDO, amount: 20000 }]);
  const refund = (date) => f.acct.post('/api/finance/liquidations', { dvId: f.d.finDvs[0].id, receiptId: r.id, date });
  await assert.rejects(refund('2026-08-09'), /paid on 2026-08-10/);
  await assert.rejects(refund('2026-08-11'), /future/);
  await f.go('2026-09-05');
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-08' });
  await assert.rejects(refund('2026-08-20'), /closed through/);
  await refund('2026-09-05');
});

test('property is not registered or disposed of with a future date', async () => {
  const f = await financeOffice();
  await assert.rejects(f.supply.post('/api/finance/property', { type: 'ppe', code: '10605030', cost: 60000, acquired: '2026-08-11', description: 'Laptop', fund: '01' }), /future/);
  const p = await f.supply.post('/api/finance/property', { type: 'ppe', code: '10605030', cost: 60000, acquired: '2026-08-10', description: 'Laptop', fund: '01' });
  await assert.rejects(f.supply.post(`/api/finance/property/${p.id}/dispose`, { date: '2026-08-11', mode: 'Sale', inspectedBy: 'Ina Inspector' }), /future/);
});

test('a delivery accepted by mistake is cancelled: stock, order and payable are as before', async () => {
  const f = await financeOffice();
  const po = await f.order([{ qty: 100, unitCost: 100 }]);
  const iar = await f.deliver(po, 100);
  const cancel = (who, body = WHY) => who.post(`/api/finance/iars/${iar.id}/cancel`, body);
  await assert.rejects(cancel(f.supply), (e) => e.status === 403, 'not by the one who accepted it');
  await assert.rejects(cancel(f.acct, {}), /reason/i);
  await f.go('2026-08-12');
  const done = await cancel(f.acct);
  assert.deepEqual([done.cancelled.reason, done.cancelled.on], [WHY.reason, '2026-08-12']);
  assert.equal(f.balance(AP, f.supplier.id), 0);
  assert.equal(f.balance(SUPPLIES), 0);
  assert.equal((await f.supply.get('/api/finance/items')).find((i) => i.id === f.item.id).onHand, 0);
  const order = await f.supply.get(`/api/finance/pos/${po.id}`);
  assert.deepEqual([order.status, order.items[0].delivered], ['approved', 0]);
  await assert.rejects(cancel(f.acct), /already cancelled/i);
  await assert.rejects(f.voucher({ payeeId: f.supplier.id, orsId: po.orsId, iarId: iar.id, gross: 10000 }, 'draft'), /cancelled/);
  // The right quantity is then accepted, and the last of it completes the order.
  const right = await f.deliver(po, 60);
  await f.deliver(po, 40);
  assert.equal((await f.supply.get(`/api/finance/pos/${po.id}`)).status, 'delivered');
  assert.equal(right.total, 6000);
  assert.equal(f.balance(AP, f.supplier.id), -10000);
});

test('a delivery that was used or is on a voucher is not cancelled', async () => {
  const f = await financeOffice();
  const po = await f.order([{ qty: 100, unitCost: 100 }]);
  const one = await f.deliver(po, 50);
  const two = await f.deliver(po, 50);
  await f.voucher({ payeeId: f.supplier.id, orsId: po.orsId, iarId: two.id, gross: 5000 }, 'draft');
  await assert.rejects(f.acct.post(`/api/finance/iars/${two.id}/cancel`, WHY), /voucher/i);
  const ris = await f.admin.post('/api/finance/ris', { office: 'ADM', purpose: 'Office use', items: [{ itemId: f.item.id, qty: 10 }] });
  await f.supply.post(`/api/finance/ris/${ris.id}/approve`);
  await f.supply.post(`/api/finance/ris/${ris.id}/issue`, { receivedBy: 'Rey Receiver' });
  await assert.rejects(f.acct.post(`/api/finance/iars/${one.id}/cancel`, WHY), /Paper.*issued/i);
  assert.equal(f.balance(AP, f.supplier.id), -10000, 'nothing changed');
});

test('property received on a cancelled delivery leaves the register, unless it was issued', async () => {
  const f = await financeOffice();
  const po = await f.order([{ qty: 3, unitCost: 1000 }], { as: { category: 'semi', code: '10405030' } });
  const wrong = await f.deliver(po, 2);
  assert.equal(f.d.finProperty.length, 2);
  await f.acct.post(`/api/finance/iars/${wrong.id}/cancel`, WHY);
  assert.equal(f.d.finProperty.length, 0);
  assert.equal(f.d.finIars[0].cancelled.property.length, 2, 'kept on the cancelled delivery');
  const right = await f.deliver(po, 1);
  await f.supply.post(`/api/finance/property/${f.d.finProperty[0].id}/issue`, { custodianId: f.officer.id });
  await assert.rejects(f.acct.post(`/api/finance/iars/${right.id}/cancel`, WHY), /already issued/);
});

test('an NCA recorded by mistake is cancelled, unless the cash was already used', async () => {
  const f = await financeOffice();
  const wrong = await f.budget.post('/api/finance/ncas', { no: 'NCA-2', date: '2026-08-05', amount: 1000000 });
  await assert.rejects(f.budget.post(`/api/finance/ncas/${wrong.id}/cancel`, WHY), (e) => e.status === 403);
  await f.acct.post(`/api/finance/ncas/${wrong.id}/cancel`, WHY);
  assert.equal(f.balance(MDS), 800000);
  const list = await f.budget.get('/api/finance/ncas');
  assert.equal(list.received, 800000);
  assert.ok(list.list.find((n) => n.id === wrong.id).cancelled, 'still listed, as cancelled');
  await f.budget.post('/api/finance/ncas', { no: 'NCA-2', date: '2026-08-05', amount: 100000 });
  await assert.rejects(f.acct.post(`/api/finance/ncas/${wrong.id}/cancel`, WHY), /already cancelled/i);
  // What is left of the year's NCAs: neither the wrong one nor its reversal counts.
  await f.go('2026-12-20');
  const ors = await f.obligate(500000, '2026-12-20');
  await f.voucher({ payeeId: f.janitor.id, orsId: ors.id, gross: 500000 });
  const again = f.d.finNcas.find((n) => n.no === 'NCA-1');
  await f.go('2027-01-05');
  await assert.rejects(f.acct.post(`/api/finance/ncas/${f.nca.id}/cancel`, WHY), /already used/);
  assert.ok(!again.cancelled);
});

test('a collection report is cancelled before its deposit, and its receipts are reported again', async () => {
  const f = await financeOffice();
  await receipt(f, [{ code: '40202010', amount: 700 }]);
  const rcd = await f.cash.post('/api/finance/rcds', { fund: '01', date: '2026-08-10' });
  await assert.rejects(f.cash.post(`/api/finance/rcds/${rcd.id}/cancel`, WHY), (e) => e.status === 403);
  await f.acct.post(`/api/finance/rcds/${rcd.id}/cancel`, WHY);
  assert.equal(f.balance(COLLECTING), 0);
  assert.equal(f.d.finReceipts[0].rcdId, null);
  await assert.rejects(f.cash.post(`/api/finance/rcds/${rcd.id}/deposit`, { bankId: f.d.finance?.settings?.bankAccounts?.[0]?.id, slipNo: '1' }), /cancelled/);
  const again = await f.cash.post('/api/finance/rcds', { fund: '01', date: '2026-08-10' });
  assert.equal(again.total, 700);
  const seen = await f.cash.get(`/api/finance/rcds/${rcd.id}`);
  assert.deepEqual([seen.receipts.length, seen.cancelled.reason], [1, WHY.reason], 'the cancelled report still shows its receipts');
  const bank = (await f.acct.get('/api/finance/settings')).bankAccounts.find((b) => b.fund === '01');
  await f.cash.post(`/api/finance/rcds/${again.id}/deposit`, { bankId: bank.id, slipNo: 'DS-1', date: '2026-08-10' });
  await assert.rejects(f.acct.post(`/api/finance/rcds/${again.id}/cancel`, WHY), /deposited/i);
});

test('a liquidation is cancelled: the advance is outstanding again and its receipt can be used', async () => {
  const { f, adv } = await withAdvance();
  const r = await receipt(f, [{ code: SDO, amount: 2000 }]);
  const liq = await f.liquidate(18000, { receiptId: r.id });
  assert.equal((await f.advance()).outstanding, 0);
  await assert.rejects(f.cash.post(`/api/finance/liquidations/${liq.id}/cancel`, WHY), (e) => e.status === 403);
  await f.acct.post(`/api/finance/liquidations/${liq.id}/cancel`, WHY);
  assert.equal(f.balance(SDO, f.officer.id), 20000);
  assert.equal((await f.advance()).outstanding, 20000);
  await f.liquidate(18000, { receiptId: r.id });
  assert.equal((await f.advance()).outstanding, 0);
  assert.equal((await f.acct.get(`/api/finance/liquidations?dvId=${adv.id}`)).length, 2);
});

test('reversing the entry of a module says where it is undone', async () => {
  const f = await financeOffice();
  await assert.rejects(f.acct.post(`/api/finance/journals/${f.nca.journalId}/reverse`, WHY), /Budget & allotments/);
});

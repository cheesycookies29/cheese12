import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';

// Every Finance page of the demo school has records at their usual stages (server/finance-demo-more.js and the
// additions to finance-demo.js, finance-planning-demo.js and fees-demo.js), and removing the demo removes them all.
test('demo: each Finance page has records at their stages; all removed with the demo', async () => {
  const env = setup({ today: '2026-12-17' });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };

  // Taxes withheld: last month remitted on the 10th; this month's withholdings still to remit.
  assert.ok(['01', '05'].every((fund) => d.finRemittances.some((r) => r.month === '2026-11' && r.fund === fund && r.date === '2026-12-10')));
  assert.ok(!d.finRemittances.some((r) => r.month === '2026-12'));
  assert.ok(d.finDvs.some((x) => x.status === 'paid' && x.paidDate?.startsWith('2026-12') && x.taxTotal > 0), 'tax withheld in December');

  // Cash advances: travel advances settled (liquidated, refunds received); others outstanding.
  const travel = d.finDvs.filter((x) => x.kind === 'advance' && x.advanceType === 'travel');
  const settled = travel.filter((dv) => d.finLiquidations.some((l) => l.dvId === dv.id));
  assert.ok(settled.length >= 5 && settled.length < travel.length, 'travel advances settled, and some not yet');
  const open = d.finDvs.filter((x) => x.kind === 'advance' && x.status === 'paid' && !d.finLiquidations.some((l) => l.dvId === x.id));
  assert.ok(open.length >= 3);
  assert.ok(open.some((x) => x.fund === '05'), 'a payroll advance from fund 05');

  // Vouchers, obligations and LDDAP at each stage.
  for (const s of ['draft', 'cancelled', 'certified', 'paid']) assert.ok(d.finDvs.some((x) => x.status === s), `DV ${s}`);
  for (const s of ['draft', 'cancelled', 'obligated']) assert.ok(d.finObligations.some((x) => x.status === s), `ORS ${s}`);
  assert.ok(d.finLddaps.length >= 3);

  // A trust fund (07): receipts, their report of collections and deposit.
  const trust = d.finReceipts.filter((r) => r.fund === '07');
  assert.equal(trust.length, 3);
  assert.ok(d.finRcds.some((r) => r.fund === '07' && r.deposit));

  // Procurement: requests and RFQs at each stage, the HR, payroll and dean's offices in it.
  for (const s of ['draft', 'submitted', 'approved', 'ordered']) assert.ok(d.finPrs.some((x) => x.status === s), `PR ${s}`);
  assert.deepEqual(d.finRfqs.map((x) => x.status).sort(), ['awarded', 'cancelled', 'draft', 'issued']);
  assert.ok(d.finPpmps.some((p) => p.office === 'ACCT' && p.status === 'approved'));
  for (const office of ['CCS', 'ADM', 'ACCT']) assert.ok(d.finRis.some((r) => r.office === office && r.status === 'issued' && r.date.startsWith('2026-12')), `RIS ${office}`);
  assert.ok(d.finIirusps.some((x) => x.status === 'approved'));

  // My accountabilities for the requesting offices: property, an advance or a receipt.
  for (const u of ['dean.demo', 'hr.demo', 'payroll.demo']) {
    const my = await (await as(u)).get('/api/finance/my');
    assert.ok(my.card && my.property.length >= 1 && my.receipts.length >= 1, u);
  }
  assert.equal((await (await as('payroll.demo')).get('/api/finance/my')).advances.length, 1);

  // Student holds from the accounting office: one active, one lifted.
  const acct = (d.studentHolds || []).filter((h) => h.office === 'Accounting');
  assert.deepEqual(acct.map((h) => h.status).sort(), ['active', 'lifted']);

  // Removing the demo removes them.
  await admin.del('/api/admin/demo');
  const e = env.db.data;
  for (const k of ['finDvs', 'finObligations', 'finLddaps', 'finLiquidations', 'finRemittances', 'finReceipts', 'finRcds', 'finPrs', 'finRfqs', 'finPpmps', 'finRis', 'finIirusps', 'finProperty']) {
    assert.equal(e[k].length, 0, k);
  }
  assert.equal((e.studentHolds || []).length, 0);
  assert.ok(!e.finCards.some((c) => c.demo));
});

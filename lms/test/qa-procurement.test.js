// QA of procurement (December 2026): the plan binds what is ordered, not only what is requested.
// - A PO made from a PR orders the PR's lines (no other item, no more than requested per line).
// - A PO made without a PR is held to what is left of its APP line, and counts against the PPMP line.
// - Property issues, transfers and returns are dated in order on the property card (the RegSPI reads it).
// - Plan vs budget flags a class planned with no allocation once that class is distributed to offices.
// - A purchase request line has an estimated unit cost above zero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';
const HE = '310100100001000';

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  await admin.post('/api/admin/users', { role: 'teacher', username: 'teach', name: 'Tina Teacher', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, supply, head, teach] = await Promise.all(['acct', 'budget', 'supply', 'head', 'teach'].map(signIn));
  await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Office' }, { code: 'CCS', name: 'College of Computing Studies' }],
    paps: [{ code: HE, name: 'Higher Education Program' }],
  });
  const supplier = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods' });
  const custodian = await acct.post('/api/finance/cards', { kind: 'employee', name: 'Juan Dela Cruz' });
  return { acct, budget, supply, head, teach, supplier, custodian };
}
const line = (description, qty, unitCost, extra = {}) => ({ description, unit: 'ream', qty, unitCost, mode: 'Small Value Procurement', quarter: 1, fund: '01', code: '50203010', ...extra });
async function plan(f, items) {
  const p = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', items, submit: true });
  return f.head.post(`/api/finance/ppmps/${p.id}/approve`);
}
const service = (description, qty, unitCost, extra = {}) => ({ description, unit: 'ream', qty, unitCost, category: 'service', code: '50203010', ...extra });

test('a PO made from a PR orders the PR\'s lines: no other item, no more than requested per line', async () => {
  const f = await office(setup());
  const v1 = await plan(f, [line('Ballpen, black', 50, 180, { unit: 'box' }), line('Bond paper, A4', 100, 250)]);
  const [pen, paper] = v1.items.map((i) => i.key);
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', date: '2026-08-03', purpose: 'Office supplies', appRef: 'APP 2026, item 1', submit: true, items: [{ ppmpKey: pen, qty: 10 }, { ppmpKey: paper, qty: 20 }] });
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  const po = (items) => f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, date: '2026-08-05', deliveryDate: '2026-08-20', items });
  // Something else bought under the request (within its total) is refused.
  await assert.rejects(po([service('Gaming console', 1, 1800)]), /line 1 of purchase request .* is Ballpen, black.*orders what the request asks for/);
  // More than the request asks for on a line, even with the total within the PR.
  await assert.rejects(po([service('Ballpen, black', 30, 50), service('Bond paper, A4', 1, 100)]), /Ballpen, black: purchase request .* asks for 10 box; the PO cannot order more/);
  await assert.rejects(po([service('Ballpen, black', 10, 400)]), /more than the request's estimate for this line/);
  // A line added to the PO form (no PR line) is not a line of the request.
  await assert.rejects(po([service('Ballpen, black', 10, 170, { prLine: 0 }), service('Stapler', 1, 100, { prLine: '' })]), /Stapler: not a line of purchase request/);
  await assert.rejects(po([service('Ballpen, black', 10, 170, { prLine: 5 })]), /not a line of purchase request/);
  // The request's lines, at the supplier's prices, a description with more detail, or fewer than requested: accepted.
  const ok = await po([service('Bond paper, A4, 80gsm, white', 20, 245, { prLine: 1 }), service('Ballpen, black', 8, 175, { prLine: 0 })]);
  assert.deepEqual(ok.items.map((i) => i.prLine), [1, 0]);
  assert.equal(ok.total, 6300);
});

test('a PO made from a PR is held to the request\'s exact quantity, to 4 decimals (not rounded to 2)', async () => {
  const f = await office(setup());
  const v1 = await plan(f, [line('Reagent, analytical grade', 0.5, 40000, { unit: 'kg' })]);
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', date: '2026-08-03', purpose: 'Laboratory reagent', appRef: 'APP 2026, item 1', submit: true, items: [{ ppmpKey: v1.items[0].key, qty: 0.0625 }] });
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  const po = (items) => f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, date: '2026-08-05', deliveryDate: '2026-08-20', items });
  const reagent = (qty, extra = {}) => service('Reagent, analytical grade', qty, 30000, { unit: 'kg', ...extra });
  // 0.064 kg rounds to 0.06 at 2 decimals, which is under 0.0625: it is more than the request all the same.
  await assert.rejects(po([reagent(0.064)]), /Reagent, analytical grade: purchase request .* asks for 0\.0625 kg; the PO cannot order more/);
  // Two lines of the same request line are added up exactly: 0.03 + 0.0326 = 0.0626.
  await assert.rejects(po([reagent(0.03, { prLine: 0 }), reagent(0.0326, { prLine: 0 })]), /asks for 0\.0625 kg; the PO cannot order more/);
  // Exactly what is asked, in two parts, is accepted: 0.03 + 0.0325 = 0.0625.
  const ok = await po([reagent(0.03, { prLine: 0 }), reagent(0.0325, { prLine: 0 })]);
  assert.deepEqual(ok.items.map((i) => [i.qty, i.prLine]), [[0.03, 0], [0.0325, 0]]);
});

test('a PO made without a PR cannot go over its APP line, and counts against the PPMP line', async () => {
  const f = await office(setup());
  const v1 = await plan(f, [line('Repair of air-conditioners', 1, 50000, { unit: 'lot', code: '50213050' }), line('Bond paper, A4', 100, 250)]);
  const [repair, paper] = v1.items.map((i) => i.key);
  let app = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'final' });
  app = await f.head.post(`/api/finance/apps/${app.id}/approve`);
  const ref = app.lines.find((l) => l.key === repair).ref;
  const paperRef = app.lines.find((l) => l.key === paper).ref;
  const po = (appRef, amount) => f.supply.post('/api/finance/pos', { supplierId: f.supplier.id, date: '2026-08-05', deliveryDate: '2026-08-20', appRef, items: [service('Repair', 1, amount, { unit: 'lot', code: '50213050' })] });
  await assert.rejects(po(paperRef, 900000), /over the plan\. College of Computing Studies has ₱25,000\.00 left on this line; this order is ₱900,000\.00/);
  const first = await po(ref, 30000);
  // Two orders cannot each spend the whole line.
  await assert.rejects(po(ref, 30000), /has ₱20,000\.00 left on this line/);
  // A purchase request for the line sees what the order took.
  await assert.rejects(f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', date: '2026-08-06', purpose: 'Repair', submit: true, items: [{ ppmpKey: repair, qty: 1, unitCost: 25000 }] }), /over the PPMP.*₱20,000\.00 left/);
  // Nor can the office amend the line below what the order took.
  const amend = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'amended', reason: 'Smaller repair', items: [{ ...v1.items[0], unitCost: 20000 }, v1.items[1]] });
  await assert.rejects(f.teach.post(`/api/finance/ppmps/${amend.id}/submit`), /already use .*₱30,000\.00.*cannot go below/);
  // A cancelled order gives the line back.
  await f.supply.post(`/api/finance/pos/${first.id}/cancel`, { reason: 'Wrong supplier' });
  assert.equal((await po(ref, 50000)).total, 50000);
  // Plan vs budget counts purchase requests only under "Requested".
  const view = await f.budget.get('/api/finance/planning/budget?fy=2026&office=CCS');
  assert.equal(view.offices[0].requested, 0);
});

test('property issues, transfers and returns are dated in order on the property card', async () => {
  const f = await office(setup());
  const p = await f.supply.post('/api/finance/property', { type: 'semi', code: '10405030', description: 'Laser printer', cost: 18000, acquired: '2026-03-10', fund: '01', expensed: true });
  const act = (action, date, extra = {}) => f.supply.post(`/api/finance/property/${p.id}/${action}`, { custodianId: f.custodian.id, office: 'CCS', condition: 'Serviceable', date, ...extra });
  await assert.rejects(act('issue', '2026-03-01'), /acquired on 2026-03-10: the date cannot be earlier/);
  await assert.rejects(act('issue', '2099-01-01'), /cannot be in the future/);
  await act('issue', '2026-04-01');
  await assert.rejects(act('return', '2026-03-20'), /last entry on the property card .* is dated 2026-04-01/);
  await act('return', '2026-05-02');
  await assert.rejects(act('issue', '2026-05-01'), /dated 2026-05-02/);
  await act('issue', '2026-05-02'); // the same day is in order
  const reg = await f.supply.get('/api/finance/regspi?fund=01&from=2026-01-01&to=2026-12-31');
  assert.deepEqual(reg.rows.map((r) => [r.date, r.event, r.balance]), [['2026-04-01', 'issue', 1], ['2026-05-02', 'return', 0], ['2026-05-02', 'reissue', 1]]);
  assert.match(reg.rows[1].reference, /^RRSP 2026-05-/);
});

test('plan vs budget: a class planned with no allocation is over by the whole plan once that class is distributed', async () => {
  const f = await office(setup());
  await plan(f, [line('Bond paper, A4', 100, 250), line('Laptop', 1, 60000, { unit: 'unit', code: '10605030' })]);
  const view = async () => (await f.budget.get('/api/finance/planning/budget?fy=2026&office=CCS')).offices[0];
  // Nothing distributed yet: nothing is flagged.
  assert.deepEqual((await view()).over, []);
  const mooe = await f.budget.post('/api/finance/allotments', { fund: '01', pap: HE, cls: 'MOOE', kind: 'Board approval (IGF/STF)', ref: 'BOR 1', amount: 100000, date: '2026-01-05' });
  const co = await f.budget.post('/api/finance/allotments', { fund: '01', pap: HE, cls: 'CO', kind: 'Board approval (IGF/STF)', ref: 'BOR 2', amount: 100000, date: '2026-01-05' });
  await f.budget.post('/api/finance/allocations', { allotmentId: mooe.id, to: 'CCS', amount: 50000, date: '2026-01-10' });
  // MOOE is distributed (CCS has 50,000 for a 25,000 plan); CO is not distributed to anyone yet.
  assert.deepEqual((await view()).over, []);
  await f.budget.post('/api/finance/allocations', { allotmentId: co.id, to: 'ADM', amount: 40000, date: '2026-01-10' });
  // CO is now distributed, and CCS has none of it for a 60,000 plan.
  assert.deepEqual((await view()).over, [{ fund: '01', cls: 'CO', amount: 60000 }]);
});

test('a purchase request line needs an estimated unit cost above zero; a cancelled request is not "already submitted"', async () => {
  const f = await office(setup());
  const v1 = await plan(f, [line('Bond paper, A4', 100, 250)]);
  const body = { office: 'CCS', fund: '01', date: '2026-08-03', purpose: 'Paper', appRef: 'APP 2026, item 1' };
  await assert.rejects(f.teach.post('/api/finance/prs', { ...body, submit: true, items: [{ ppmpKey: v1.items[0].key, qty: 1, unitCost: 0 }] }), /give the estimated unit cost \(more than zero\)/);
  await assert.rejects(f.teach.post('/api/finance/prs', { ...body, office: '', submit: true, items: [{ ppmpKey: v1.items[0].key, qty: 1 }] }), /Pick the office this purchase is for/);
  await assert.rejects(f.teach.post('/api/finance/prs', { ...body, submit: true, items: [{ ppmpKey: v1.items[0].key, qty: 101 }] }), /over the PPMP\. The 2026 plan of College of Computing Studies has 100 ream/);
  const pr = await f.teach.post('/api/finance/prs', { ...body, items: [{ ppmpKey: v1.items[0].key, qty: 1 }] });
  await f.teach.post(`/api/finance/prs/${pr.id}/cancel`, { reason: 'Not needed' });
  await assert.rejects(f.teach.post(`/api/finance/prs/${pr.id}/submit`), /was cancelled\. Make a new request/);
});

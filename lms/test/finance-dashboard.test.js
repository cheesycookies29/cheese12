// ATLAS Finance: the dashboard's day sheet (server/finance-dashboard.js). One sheet per person, built from
// the offices their permissions give them: lines only for work the person may act on, grouped by time
// (late, today, waiting), the approver's 3-day limit, side sheets whose actions call the existing
// endpoints, the empty state, several offices on one sheet, and the words (ages, due dates).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './support.js';
import { ageWords, dueWords, dayWord, plural, officesOf } from '../server/finance-dashboard.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  await admin.post('/api/admin/users', { role: 'teacher', username: 'teach', name: 'Tina Teacher', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, supply, head, teach] = await Promise.all(['acct', 'budget', 'cash', 'supply', 'head', 'teach'].map(signIn));
  await acct.put('/api/finance/settings', { fiscalYear: 2026, offices: [{ code: 'CCS', name: 'College of Computing Studies' }], paps: [{ code: '310100100001000', name: 'Higher Education Program' }] });
  const supplier = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods', bankAccount: '1234567890', bankName: 'Land Bank' });
  const ap = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  const item = await supply.post('/api/finance/items', { stockNo: 'OS-001', description: 'Bond paper, A4', unit: 'ream', code: '10404010' });
  const plan = await supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', submit: true, items: [{ description: 'Bond paper, A4', unit: 'ream', qty: 100, unitCost: 250, mode: 'Small Value Procurement', quarter: 3, fund: '01', code: '50203010' }] });
  return { admin, acct, budget, cash, supply, head, teach, supplier, al, item, plan };
}
const dayOf = async (c) => (await c.get('/api/finance/dashboard')).day;

test('words: ages, due dates and days are said in words', () => {
  assert.equal(ageWords(0.5), 'under an hour');
  assert.equal(ageWords(17), '17 hours');
  assert.equal(ageWords(24 * 25 + 3), '25 days');
  assert.equal(dueWords(-15), '15 days late');
  assert.equal(dueWords(0), 'today');
  assert.equal(dueWords(14), 'in 14 days');
  assert.equal(dayWord('2026-08-09', TODAY), 'yesterday');
  assert.equal(dayWord('2026-12-02', TODAY), '2 December');
  assert.equal(plural(1, 'order'), '1 order');
  assert.equal(plural(1200, 'receipt'), '1,200 receipts');
  assert.deepEqual(officesOf({ role: 'approver', permissions: ['finance.view', 'finance.approve'] }).includes('cash'), false);
});

test('approver: only documents to approve, the 3-day limit, an approval from the side sheet, then the empty state', async () => {
  let now = new Date(`${TODAY}T09:00:00`);
  const env = setup({ clock: () => now });
  const f = await office(env);
  // Stored times are the server's real clock; the test's clock is fixed: the plan was sent at 9:00 on TODAY.
  env.db.data.finPpmps.find((p) => p.id === f.plan.id).submittedAt = new Date(`${TODAY}T09:00:00`).toISOString();

  let day = await dayOf(f.head);
  assert.deepEqual(day.offices, ['approve']);
  assert.equal(day.sheet.title, 'Waiting for your approval');
  const line = day.sheet.items.find((i) => i.kind === 'approve-ppmp');
  assert.ok(line, 'the submitted PPMP waits for the head');
  assert.equal(line.bucket, 'waiting');
  assert.equal(day.sheet.caps.waiting, 'Within the limit');
  assert.ok(day.sheet.items.every((i) => i.office === 'approve'), 'nothing of another office on the approver\'s sheet');
  // Every line opens a side sheet, and its actions are the existing endpoints.
  const panel = day.panels.find((p) => p.id === line.panel);
  assert.ok(panel);
  assert.deepEqual(panel.actions.map((a) => a.post), [`/api/finance/ppmps/${f.plan.id}/approve`, `/api/finance/ppmps/${f.plan.id}/return`]);
  assert.equal(panel.actions[1].ask.name, 'reason', 'returning asks for the note the endpoint requires');
  assert.equal(panel.actions.filter((a) => a.primary).length, 1, 'one primary action');

  // Five days on, the plan is past the limit: the late group, red, the limit said once.
  now = new Date('2026-08-15T09:00:00');
  day = await dayOf(f.head);
  const late = day.sheet.items.find((i) => i.kind === 'approve-ppmp');
  assert.equal(late.bucket, 'late');
  assert.equal(late.tone, 'late');
  assert.equal(late.when, '5 days');
  assert.equal(late.whenNote, 'limit: 3 days');
  assert.equal(day.sheet.caps.late, 'Past the 3-day limit');
  assert.ok(day.panels.find((p) => p.id === late.panel).whyLate, 'the side sheet says why it is late');

  // The cashier sees none of it, and may not approve.
  const cashDay = await dayOf(f.cash);
  assert.deepEqual(cashDay.offices, ['cash']);
  assert.ok(!cashDay.sheet.items.some((i) => i.kind.startsWith('approve-')));
  assert.ok(!cashDay.panels.some((p) => p.actions.some((a) => a.post?.includes('/approve'))));
  await assert.rejects(f.cash.post(panel.actions[0].post, {}), status(403));
  await assert.rejects(f.teach.get('/api/finance/dashboard'), status(403));

  // The approval from the side sheet goes through the endpoint's own check, and the sheet is empty after.
  await f.head.post(panel.actions[0].post, panel.actions[0].body);
  day = await dayOf(f.head);
  assert.equal(day.sheet.items.length, 0);
  assert.equal(day.sheet.empty.title, 'Nothing waits for your approval.');
  assert.ok(day.sheet.empty.text.length > 0, 'the empty state names what comes next');
});

test('budget: Box B with its coverage in the side sheet; a person with every office gets one sheet, grouped by time', async () => {
  const env = setup({ clock: () => new Date(`${TODAY}T10:00:00`) });
  const f = await office(env);
  const paperKey = (await f.head.post(`/api/finance/ppmps/${f.plan.id}/approve`)).items[0].key;
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Paper for the office', appRef: 'APP 2026, item 3', items: [{ ppmpKey: paperKey, itemId: f.item.id, qty: 10, unitCost: 250 }] });
  await f.teach.post(`/api/finance/prs/${pr.id}/submit`, {});
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  let po = await f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, date: TODAY, deliveryDate: '2026-08-20', items: [{ itemId: f.item.id, category: 'supply', qty: 10, unitCost: 240, description: 'Bond paper, A4', unit: 'ream', code: '10404010' }] });
  po = await f.supply.post(`/api/finance/pos/${po.id}/ors`, { allotments: { MOOE: f.al.id } });

  const day = await dayOf(f.budget);
  assert.deepEqual(day.offices, ['budget']);
  const ors = day.sheet.items.find((i) => i.kind === 'obligate');
  assert.ok(ors, 'the obligation request waits for Box B');
  assert.equal(ors.amount, 2400);
  assert.equal(ors.when, 'covered');
  assert.equal(day.sheet.caps.waiting, 'To certify');
  const panel = day.panels.find((p) => p.id === ors.panel);
  assert.equal(panel.actions.find((a) => a.primary).post, `/api/finance/obligations/${po.ors.id}/obligate`);
  // The rail is at most three blocks.
  assert.ok(day.rail.length <= 3);

  // The supply officer does not get the budget's line, nor its action.
  const supplyDay = await dayOf(f.supply);
  assert.ok(!supplyDay.sheet.items.some((i) => i.kind === 'obligate'));
  assert.ok(!supplyDay.panels.some((p) => p.actions.some((a) => a.post?.includes('/obligate'))));

  // The administrator has every office's permissions: one sheet, the office named on each line, in time groups.
  const all = await dayOf(f.admin);
  assert.deepEqual(all.offices, ['cash', 'accounts', 'budget', 'supply', 'approve']);
  assert.ok(all.sheet.items.length > 0);
  assert.ok(all.sheet.items.every((i) => i.where), 'each line says which office it is for');
  const order = { late: 0, today: 1, waiting: 2, plans: 3, close: 4 };
  const buckets = all.sheet.items.map((i) => order[i.bucket]);
  assert.deepEqual(buckets, [...buckets].sort((a, b) => a - b), 'grouped by time, not by office');
  assert.ok(all.rail.length <= 3);
  // A document on the sheet is not said again as work passed on.
  const ids = new Set(all.sheet.items.map((i) => i.id.slice(-36)));
  assert.ok(all.sheet.passed.every((p) => p.lines.every((l) => !ids.has(l.id.slice(-36)))));
});

// ATLAS Finance: the dashboard's day sheet (server/finance-dashboard.js). One sheet per person, built from
// the offices their permissions give them: lines only for work the person may act on, grouped by time
// (late, today, waiting), the approver's 3-day limit, side sheets whose actions call the existing
// endpoints, the empty state, several offices on one sheet, and the words (ages, due dates).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './support.js';
import { ageWords, dueWords, dayWord, plural, officesOf, depositDue, dueTone } from '../server/finance-dashboard.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  const cashUser = await mk('cashier', 'cash', 'Cora Cashier');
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
  return { admin, acct, budget, cash, supply, head, teach, supplier, al, item, plan, cashUser };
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

test('one rule for due dates: past its date is late, due today or within 7 days soon, later plain (as dash.js dueTone)', () => {
  assert.equal(dueTone(-3), 'late');
  assert.equal(dueTone(0), 'soon', 'due today is not late');
  assert.equal(dueTone(1), 'soon');
  assert.equal(dueTone(7), 'soon');
  assert.equal(dueTone(8), '');
  assert.equal(dueTone(24), '');
  assert.equal(dueTone(null), '');
});

test('deposit rule: a collection report due today is due, not late; the day after, late, in words (the ATLAS home uses the same rule)', () => {
  const today = '2026-12-17';
  assert.deepEqual(depositDue('2026-12-16', 1, today), { due: '2026-12-17', left: 0, late: false, when: 'due today', whenNote: '', tone: 'soon' });
  const late = depositDue('2026-12-14', 1, today);
  assert.equal(late.late, true);
  assert.equal(late.when, '2 days late');
  assert.equal(late.whenNote, 'due 15 December');
  const soon = depositDue('2026-12-17', 1, today);
  assert.equal(soon.late, false);
  assert.equal(soon.when, 'due tomorrow');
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
  // A button that opens a question ends with "…"; the question with a note has its own title, words and button.
  assert.equal(panel.actions[1].label, 'Return with a note…');
  assert.ok(panel.actions[1].ask.title && panel.actions[1].ask.ok && panel.actions[1].ask.text);
  // What the sheet says once it is done names the document and the amount.
  assert.equal(panel.actions[0].done, `Approved ${f.plan.no} of the College of Computing Studies · ₱25,000.00. The office can now raise purchase requests against it.`);
  assert.match(panel.actions[1].done, /^Returned PPMP-\S+ · back to .+ as a draft, with your note\.$/);
  assert.equal(panel.actions.filter((a) => a.primary).length, 1, 'one primary action');
  // Approving changes the record at once: the button asks first, naming the plan and its amount.
  assert.ok(panel.actions[0].label.endsWith('…'));
  assert.match(panel.actions[0].confirm.text, /₱25,000\.00/);
  assert.ok(!panel.actions[1].confirm, 'returning asks for its note instead');
  assert.equal(line.whenNote, '', 'under a day: the hours say it');

  // Five days on, the plan is past the limit: the late group, red, the limit said once.
  now = new Date('2026-08-15T09:00:00');
  day = await dayOf(f.head);
  const late = day.sheet.items.find((i) => i.kind === 'approve-ppmp');
  assert.equal(late.bucket, 'late');
  assert.equal(late.tone, 'late');
  assert.equal(late.when, '5 days', 'the caption says late: the age is not "5 days late"');
  assert.equal(late.whenNote, 'since 10 August', 'an age names the day it counts from');
  assert.equal(day.sheet.caps.late, 'Past the 3-day limit');
  const latePanel = day.panels.find((p) => p.id === late.panel);
  assert.ok(latePanel.whyLate, 'the side sheet says why it is late');
  assert.match(latePanel.why, /^With you for 5 days, since 10 August; the limit is 3 days\./, 'the side sheet repeats the line\'s figure and note');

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
  // The age first (under a day, in hours, with no note); whether the allotment covers it is said in the detail.
  assert.equal(ors.when, 'under an hour');
  assert.equal(ors.whenNote, '');
  assert.equal(ors.tone, '');
  assert.match(ors.detail, /has ₱[\d,.]+ free$/);
  assert.equal(day.sheet.caps.waiting, 'To certify');
  const panel = day.panels.find((p) => p.id === ors.panel);
  const certify = panel.actions.find((a) => a.primary);
  assert.equal(certify.post, `/api/finance/obligations/${po.ors.id}/obligate`);
  // The result line names the document by the number the endpoint gives it once obligated (convention: "<Verb> <item> · <figure>.").
  assert.equal(certify.done, 'Certified and obligated {form} {no} · ₱2,400.00.');
  assert.equal(certify.doneElse, 'Certified and obligated the request for Bicol Office Depot, Inc. · ₱2,400.00.');
  const obligated = await f.budget.post(certify.post, certify.body);
  assert.ok(obligated.form && obligated.no, 'the endpoint answers with the form and its new number');
  // The rail is at most three blocks.
  assert.ok(day.rail.length <= 3);

  // The supply officer does not get the budget's line, nor its action.
  const supplyDay = await dayOf(f.supply);
  assert.ok(!supplyDay.sheet.items.some((i) => i.kind === 'obligate'));
  // Sent up, not yet approved: the age first, the day it counts from, and where it is now in the detail.
  const up = supplyDay.sheet.passed.flatMap((p) => p.lines).find((l) => l.title === `PO ${po.no}`);
  assert.ok(up, 'the obligated order waits for the head');
  assert.doesNotMatch(up.when, /^with /);
  assert.match(up.detail, / · with the /);
  assert.ok(!supplyDay.panels.some((p) => p.actions.some((a) => a.post?.includes('/obligate'))));
  // Amber only for a date due within 7 days: nothing on any office's sheet, desk or side sheets is amber otherwise.
  for (const who of [f.acct, f.budget, f.supply, f.head, f.cash, f.admin]) {
    const d = await dayOf(who);
    const soon = JSON.stringify({ items: d.sheet.items.filter((i) => i.tone === 'soon'), rail: d.rail, below: d.below, panels: d.panels }).match(/"tone":"soon"/g) || [];
    assert.equal(soon.length, 0, `${d.offices}: no amber but for a due date`);
  }
  // A delivery due in 10 days is plain on "Coming up": gold only within the 7 days of the one rule for due dates.
  const coming = supplyDay.rail.find((b) => b.id === 'supply-dates')?.parts[0].dates.find((x) => x.title.includes(po.no));
  assert.ok(coming, 'the delivery date is on the supply officer\'s Coming up');
  assert.equal(coming.soon, false);
  assert.match(coming.detail, /in 10 days$/);

  // The administrator has every office's permissions: one sheet, the office named on each line, in time groups.
  const all = await dayOf(f.admin);
  assert.deepEqual(all.offices, ['cash', 'accounts', 'budget', 'supply', 'approve']);
  assert.ok(all.sheet.items.length > 0);
  assert.ok(all.sheet.items.every((i) => i.where), 'each line says which office it is for');
  const order = { late: 0, today: 1, waiting: 2, plans: 3, close: 4 };
  const buckets = all.sheet.items.map((i) => order[i.bucket]);
  assert.deepEqual(buckets, [...buckets].sort((a, b) => a - b), 'grouped by time, not by office');
  assert.equal(all.sheet.caps.late, 'Late');
  // The sheet stays short: at most five lines, two from an office; "All N in <office>" for every office with more.
  const shown = all.sheet.items.filter((i) => !i.folded);
  assert.ok(shown.length <= 5);
  for (const o of all.offices) assert.ok(shown.filter((i) => i.office === o).length <= 2, o);
  for (const o of all.offices) {
    const m = all.sheet.more.find((x) => x.office === o);
    const n = all.sheet.items.filter((i) => i.office === o).length;
    if (all.sheet.items.some((i) => i.office === o && i.folded)) assert.equal(m?.n, n, `All ${n} in ${o}`);
    else assert.ok(!m);
  }
  assert.ok(all.rail.length <= 3);
  // A document on the sheet is not said again as work passed on.
  const ids = new Set(all.sheet.items.map((i) => i.id.slice(-36)));
  assert.ok(all.sheet.passed.every((p) => p.lines.every((l) => !ids.has(l.id.slice(-36)))));
});

test('several collectors: "Collected today" is the office\'s total, with the person\'s own share under it; amounts of a million widen the margin', async () => {
  const env = setup({ clock: () => new Date(`${TODAY}T10:00:00`) });
  const f = await office(env);
  await f.cash.post('/api/finance/booklets', { from: 2001, to: 2050, fund: '05', collectorId: f.cashUser.id, date: TODAY });
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: TODAY, lines: [{ code: '40202010', amount: 150 }] });
  const block = (day) => day.rail.find((b) => b.id === 'collected');
  const mine = block(await dayOf(f.cash));
  assert.equal(mine.parts[0].val.value, '₱150.00');
  // "All N": the day's receipts, as Official receipts lists them for the date.
  assert.deepEqual(mine.link, { href: `#/receipts?date=${TODAY}`, label: 'All 1' });
  assert.ok(!mine.parts.some((p) => p.say?.text.startsWith('By you')), 'the only collector: no share to say');
  const admin = block(await dayOf(f.admin));
  assert.equal(admin.parts[0].val.value, '₱150.00', 'the office\'s total, not the administrator\'s own receipts');
  assert.ok(admin.parts.some((p) => p.say?.text === 'By you: none yet.'));

  // A plan of a million pesos: the approver's sheet takes the wide margin column.
  assert.equal((await dayOf(f.head)).sheet.wide, false);
  const stored = env.db.data.finPpmps.find((p) => p.id === f.plan.id);
  Object.assign(stored.items[0], { qty: 5000, amount: 1250000 }); // a plan of 5,000 reams: ₱1,250,000.00
  stored.total = 1250000;
  assert.equal((await dayOf(f.head)).sheet.wide, true);
});

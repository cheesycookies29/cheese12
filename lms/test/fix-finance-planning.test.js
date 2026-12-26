// Finance planning and budget rules: who may authorize a realignment (no GAA appropriation is realigned;
// a DBM approval or a Board resolution is recorded where one is needed); purchases keep to the plan's mode of
// procurement and are not split under a ceiling, and an RFQ above the posting threshold is posted on PhilGEPS
// first; fractional quantities are counted exactly against the plan; an office's first allocation covers what
// it already obligated; plan vs budget keeps fund clusters apart; plans and realignments keep their own
// history; and a fund 01 payment never uses cash from an NCA that has expired.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';
const HE = '310100100001000';
const GA = '100000100001000';

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('approver', 'head', 'Hector Head');
  await admin.post('/api/admin/users', { role: 'teacher', username: 'teach', name: 'Tina Teacher', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, supply, cash, head, teach] = await Promise.all(['acct', 'budget', 'supply', 'cash', 'head', 'teach'].map(signIn));
  const s = await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Office' }, { code: 'CCS', name: 'College of Computing Studies' }],
    paps: [{ code: HE, name: 'Higher Education Program' }, { code: GA, name: 'General Administration and Support' }],
    bankAccounts: [{ name: 'MDS account', number: 'MDS-2001-77', fund: '01', code: '10104040', kind: 'mds' }],
  });
  const supplier = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods' });
  return { admin, acct, budget, supply, cash, head, teach, supplier, settings: s };
}
const line = (description, qty, unitCost, extra = {}) => ({ description, unit: 'piece', qty, unitCost, mode: 'Small Value Procurement', quarter: 1, fund: '01', code: '50203010', ...extra });
async function plan(f, items, officeCode = 'CCS') {
  const p = await f.supply.post('/api/finance/ppmps', { office: officeCode, fy: 2026, type: 'final', items, submit: true });
  return f.head.post(`/api/finance/ppmps/${p.id}/approve`);
}
async function approvedPr(f, items, purpose = 'Supplies') {
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', date: '2026-07-01', purpose, appRef: 'APP 2026, item 1', submit: true, items });
  return f.head.post(`/api/finance/prs/${pr.id}/approve`);
}

test('realignments: no GAA appropriation is realigned; fund 01 moves across class, PAP or PS need a recorded DBM approval; income funds need a Board resolution', async () => {
  const env = setup();
  const f = await office(env);
  const B = f.budget;
  const appr = (fund, pap, cls, kind, amount) => B.post('/api/finance/appropriations', { fund, pap, cls, kind, ref: `${fund} ${pap.slice(0, 3)} ${cls}`, amount });
  const allot = (fund, pap, cls, kind, amount, appropriationId) => B.post('/api/finance/allotments', { fund, pap, cls, kind, ref: `AL ${fund} ${pap.slice(0, 3)} ${cls}`, amount, appropriationId, date: '2026-01-05' });
  const apMooe = await appr('01', HE, 'MOOE', 'GAA – New appropriations', 1000000);
  const apCo = await appr('01', HE, 'CO', 'GAA – New appropriations', 500000);
  const apPs = await appr('01', HE, 'PS', 'GAA – New appropriations', 2000000);
  const mooe = await allot('01', HE, 'MOOE', 'GARO / ABM (comprehensive release)', 800000, apMooe.id);
  const co = await allot('01', HE, 'CO', 'SARO', 300000, apCo.id);
  const ps = await allot('01', HE, 'PS', 'GARO / ABM (comprehensive release)', 1500000, apPs.id);
  const mooe2 = await allot('01', HE, 'MOOE', 'SARO', 50000, apMooe.id);
  const realign = (body) => B.post('/api/finance/realignments', { level: 'allotment', date: '2026-08-01', reason: 'Laboratory equipment', amount: 10000, ...body });

  // The rule for two lines, as the form asks for it.
  const basis = (q) => B.get(`/api/finance/realignments/basis?${new URLSearchParams(q)}`);
  assert.equal((await basis({ level: 'allotment', fromId: mooe.id, toId: co.id })).rule.needs, 'dbm');
  assert.equal((await basis({ level: 'allotment', fromId: mooe.id, toId: mooe2.id })).rule.id, 'agency');
  assert.ok((await basis({ level: 'appropriation', fromId: apMooe.id, toId: apCo.id })).rule.refused);

  // A GAA appropriation is made by Congress: never realigned by the school.
  await assert.rejects(B.post('/api/finance/realignments', { level: 'appropriation', fromId: apMooe.id, toId: apCo.id, amount: 10000, reason: 'x', authority: 'DBM letter' }), /made by Congress and is not realigned/);
  // Another class (MOOE to CO), or Personnel Services involved: a DBM approval with its reference and date, dated first.
  await assert.rejects(realign({ fromId: mooe.id, toId: co.id, authority: 'Memorandum No. 1' }), /needs the DBM's approval\. Give the reference number of the DBM approval/);
  await assert.rejects(realign({ fromId: mooe.id, toId: co.id, dbmApproval: { ref: 'DBM-1' } }), /date of the DBM approval is required/);
  await assert.rejects(realign({ fromId: mooe.id, toId: co.id, dbmApproval: { ref: 'DBM-1', date: '2026-08-02' } }), /after the realignment \(2026-08-01\): the approval comes first/);
  await assert.rejects(realign({ fromId: ps.id, toId: mooe.id, authority: 'Memorandum No. 2' }), /needs the DBM's approval/);
  // The form's flat fields do the same.
  const toCo = await realign({ fromId: mooe.id, toId: co.id, approvalRef: 'DBM-RO5-2026-0091', approvalDate: '2026-07-28' });
  assert.deepEqual([toCo.basis.rule, toCo.dbmApproval], ['dbm', { ref: 'DBM-RO5-2026-0091', date: '2026-07-28' }]);
  // The approving officer approves, never the preparer; the GAA appropriations do not move.
  await assert.rejects(f.budget.post(`/api/finance/realignments/${toCo.id}/approve`), (e) => e.status === 403);
  const done = await f.head.post(`/api/finance/realignments/${toCo.id}/approve`);
  assert.deepEqual([done.status, done.after, done.appropriations], ['approved', { from: 790000, to: 310000 }, undefined]);
  // Within one class and PAP, not PS: the school's own authority, cited.
  const own = await realign({ fromId: mooe.id, toId: mooe2.id, authority: 'Memorandum No. 7, s. 2026' });
  assert.equal(own.basis.rule, 'agency');
  // A realignment waiting from before the approval was recorded is not approved: it is prepared again with it.
  const pending = await realign({ fromId: mooe.id, toId: co.id, dbmApproval: { ref: 'DBM-2', date: '2026-07-30' } });
  delete env.db.data.finRealignments.find((x) => x.id === pending.id).dbmApproval;
  await assert.rejects(f.head.post(`/api/finance/realignments/${pending.id}/approve`), /Record the DBM approval/);

  // Income funds (fund 05): a Board of Regents resolution, for allotments and for the Board's own appropriations,
  // and the Board-approved appropriations move with their allotments.
  const ap05a = await appr('05', GA, 'MOOE', 'Board-approved budget (IGF/STF)', 300000);
  const ap05b = await appr('05', HE, 'MOOE', 'Board-approved budget (IGF/STF)', 200000);
  const s05a = await allot('05', GA, 'MOOE', 'Board approval (IGF/STF)', 300000, ap05a.id);
  const s05b = await allot('05', HE, 'MOOE', 'Board approval (IGF/STF)', 200000, ap05b.id);
  await assert.rejects(realign({ fromId: s05a.id, toId: s05b.id, authority: 'Memorandum' }), /needs a Board of Regents resolution/);
  const bor = await realign({ fromId: s05a.id, toId: s05b.id, borResolution: { no: 'BOR Resolution No. 45, s. 2026', date: '2026-07-15' } });
  assert.deepEqual([bor.basisLabel, bor.borResolution], ['Approved by the Board of Regents', { ref: 'BOR Resolution No. 45, s. 2026', date: '2026-07-15' }]);
  const borDone = await f.head.post(`/api/finance/realignments/${bor.id}/approve`);
  assert.deepEqual(borDone.appropriations.after, { from: 290000, to: 210000 });
  const ap05c = await appr('05', GA, 'CO', 'Board-approved budget (IGF/STF)', 100000);
  const apBor = await B.post('/api/finance/realignments', { level: 'appropriation', fromId: ap05c.id, toId: ap05a.id, amount: 5000, date: '2026-08-01', reason: 'Repairs', approvalRef: 'BOR Resolution No. 46, s. 2026', approvalDate: '2026-07-20' });
  assert.equal(apBor.basis.rule, 'bor');

  // The history stays on the document even when the audit log has moved on.
  env.db.data.finAudit.length = 0;
  const kept = await B.get(`/api/finance/realignments/${toCo.id}`);
  assert.deepEqual(kept.history.map((h) => h.action.split(':')[0]), ['Prepared realignment 2026-0001 (Modification approved by the DBM)', 'Approved realignment 2026-0001 (Modification approved by the DBM)']);
});

test('PPMP and APP keep their history on the record; a superseded version says what replaced it', async () => {
  const env = setup();
  const f = await office(env);
  const v1 = await plan(f, [line('Paper', 10, 250)]);
  const app = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'final' });
  await f.head.post(`/api/finance/apps/${app.id}/approve`);
  const v2p = await f.supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'amended', reason: 'More paper', items: [{ ...v1.items[0], qty: 20 }], submit: true });
  await f.head.post(`/api/finance/ppmps/${v2p.id}/approve`);
  env.db.data.finAudit.length = 0; // the audit log trimmed
  const old = await f.supply.get(`/api/finance/ppmps/${v1.id}`);
  assert.deepEqual(old.history.map((h) => h.action), ['Started PPMP-2026-CCS-v1 (Final) for College of Computing Studies', 'Submitted PPMP-2026-CCS-v1 for approval: ₱2,500.00', 'Approved PPMP-2026-CCS-v1 (Final): ₱2,500.00', 'Superseded by PPMP-2026-CCS-v2']);
  const a = await f.supply.get(`/api/finance/apps/${app.id}`);
  assert.deepEqual(a.history.map((h) => h.action.split(':')[0]), ['Consolidated APP-2026-v1 (Final) from 1 PPMP', 'Approved APP-2026-v1 (Final)']);
  // Lists do not carry the history.
  assert.equal((await f.supply.get('/api/finance/ppmps?fy=2026'))[0].history, undefined);
});

test('fractional quantities are counted exactly against the PPMP; more than 4 decimals is refused', async () => {
  const env = setup();
  const f = await office(env);
  // 0.1875 kg planned: three requests of 0.0625 kg use it up exactly (rounding each to 0.06 left 0.01 free before).
  const p = await plan(f, [line('Saffron', 0.1875, 100, { unit: 'kg' })]);
  const key = p.items[0].key;
  const pr = (qty) => f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', date: '2026-07-01', purpose: 'Laboratory reagent', appRef: 'APP 2026, item 1', submit: true, items: [{ ppmpKey: key, qty, unitCost: 50 }] });
  for (let i = 0; i < 3; i += 1) await pr(0.0625);
  await assert.rejects(pr(0.005), /over the PPMP\. .* has 0 kg/);
  await assert.rejects(pr(0.00001), /at most 4 decimals/);
  await assert.rejects(f.supply.post('/api/finance/ppmps', { office: 'ADM', fy: 2026, type: 'final', items: [line('Salt', 1.00001, 10)] }), /at most 4 decimals/);
  const cur = await f.teach.get('/api/finance/ppmps/current?office=CCS&fy=2026');
  assert.equal(cur.items[0].leftQty, 0);
});

test('an office\'s first allocation covers what it obligated before it had one; realignment takes only what is free', async () => {
  const env = setup();
  const f = await office(env);
  const ap = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: HE, cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 2000000 });
  const al = await f.budget.post('/api/finance/allotments', { fund: '01', pap: HE, cls: 'MOOE', ref: 'GARO-2026-001', amount: 1000000, appropriationId: ap.id, date: '2026-01-05' });
  const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.supplier.id, office: 'ADM', date: '2026-02-01', particulars: 'Supplies', lines: [{ allotmentId: al.id, code: '50203010', amount: 600000 }] });
  await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: '2026-02-01' });
  const alloc = (to, amount) => f.budget.post('/api/finance/allocations', { allotmentId: al.id, to, amount, date: '2026-03-01' });
  // A share smaller than what ADM already obligated would leave it below zero and count spent money as free.
  await assert.rejects(alloc('ADM', 100000), /already obligated ₱600,000\.00 .* Its first allocation must be at least that/);
  await alloc('ADM', 600000);
  await assert.rejects(alloc('CCS', 400001), /Only ₱400,000\.00 of GARO-2026-001/);
  await alloc('CCS', 300000);
  const view = await f.budget.get('/api/finance/allocations?fy=2026');
  assert.deepEqual(view.allotments[0].notAllocated, { allocated: 100000, obligated: 0, balance: 100000 });
  const g = await f.budget.get('/api/finance/realignments?fy=2026');
  assert.equal(g.allotments.find((a) => a.id === al.id).available, 100000);
});

test('plan vs budget keeps fund clusters apart: a fund 05 line is not set against fund 01 allocations', async () => {
  const env = setup();
  const f = await office(env);
  const ap = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: HE, cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 100000 });
  const al = await f.budget.post('/api/finance/allotments', { fund: '01', pap: HE, cls: 'MOOE', ref: 'GARO-2026-001', amount: 100000, appropriationId: ap.id, date: '2026-01-05' });
  const stf = await f.budget.post('/api/finance/allotments', { fund: '05', pap: GA, cls: 'MOOE', kind: 'Board approval (IGF/STF)', ref: 'BOR 1', amount: 100000, date: '2026-01-05' });
  await f.budget.post('/api/finance/allocations', { allotmentId: al.id, to: 'CCS', amount: 20000, date: '2026-01-10' });
  await plan(f, [line('Paper', 40, 250), line('Diploma jackets', 100, 300, { fund: '05' })]);
  const view = async () => (await f.budget.get('/api/finance/planning/budget?fy=2026&office=CCS'));
  let v = await view();
  const ccs = v.offices[0];
  assert.deepEqual(ccs.classes.map((c) => [c.fund, c.cls, c.planned, c.allocated, c.planOverAllocation]), [['01', 'MOOE', 10000, 20000, -10000], ['05', 'MOOE', 30000, 0, 0]]);
  assert.deepEqual(ccs.over, []); // all in one row it was ₱40,000 planned against ₱20,000: "over" by ₱20,000
  assert.deepEqual(v.funds.map((x) => [x.fund, x.totals.planned, x.totals.allocated]), [['01', 10000, 20000], ['05', 30000, 0]]);
  assert.deepEqual(ccs.codes.map((c) => [c.fund, c.code, c.planned]), [['01', '50203010', 10000], ['05', '50203010', 30000]]);
  // Once fund 05's MOOE is distributed (to another office), CCS's fund 05 plan with no share is over by all of it.
  await f.budget.post('/api/finance/allocations', { allotmentId: stf.id, to: 'ADM', amount: 50000, date: '2026-01-10' });
  v = await view();
  assert.deepEqual(v.offices[0].over, [{ fund: '05', cls: 'MOOE', amount: 30000 }]);
});

test('purchases keep to the plan\'s mode of procurement, or a recorded change of mode', async () => {
  const env = setup();
  const f = await office(env);
  const p = await plan(f, [line('Internet subscription', 12, 4000, { unit: 'month', mode: 'Direct Contracting' }), line('Chair', 20, 1500)]);
  const [net, chair] = p.items.map((i) => i.key);
  const pr = await approvedPr(f, [{ ppmpKey: net, qty: 12 }], 'Internet');
  const rfq = (body) => f.supply.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-10', mode: 'Small Value Procurement', ...body });
  await assert.rejects(rfq({}), /the plan \(PPMP-2026-CCS-v1\) gives Direct Contracting as its mode of procurement, and this rfq uses Small Value Procurement/);
  await assert.rejects(rfq({ modeChangeRef: 'BAC Resolution No. 12, s. 2026', modeChangeDate: '2026-07-05' }), /change is approved first/);
  const r = await rfq({ modeChangeRef: 'BAC Resolution No. 12, s. 2026', modeChangeDate: '2026-07-02' });
  assert.deepEqual(r.modeChange, { ref: 'BAC Resolution No. 12, s. 2026', date: '2026-07-02', from: ['Direct Contracting'], to: 'Small Value Procurement' });
  assert.equal((await rfq({ mode: 'Direct Contracting', lines: [] }).catch((e) => e.message)), 'Pick at least one item of the purchase request.');
  // A PO made from a request without an RFQ: the same rule.
  const pr2 = await approvedPr(f, [{ ppmpKey: chair, qty: 2 }], 'Chairs');
  const po = (body) => f.supply.post('/api/finance/pos', { prId: pr2.id, supplierId: f.supplier.id, date: '2026-07-05', deliveryDate: '2026-07-20', fund: '01', office: 'CCS', items: [{ description: 'Chair', unit: 'piece', qty: 2, unitCost: 1500, category: 'service', code: '50203010', prLine: 0 }], ...body });
  await assert.rejects(po({ mode: 'Direct Acquisition' }), /gives Small Value Procurement .* this order uses Direct Acquisition/);
  const ok = await po({ mode: 'Small Value Procurement' });
  assert.equal(ok.modeChange, null);
});

test('splitting: what one plan line buys by a mode in a year stays within that mode\'s ceiling', async () => {
  const env = setup();
  const f = await office(env);
  await f.acct.put('/api/finance/settings', { svpLimit: 100000 });
  const p = await plan(f, [line('Steel cabinet', 150, 1000)]); // ₱150,000 planned as Small Value Procurement
  const key = p.items[0].key;
  const pr1 = await approvedPr(f, [{ ppmpKey: key, qty: 80 }]);
  const pr2 = await approvedPr(f, [{ ppmpKey: key, qty: 40 }]);
  const rfq = (pr) => f.supply.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-10', mode: 'Small Value Procurement', posting: 'PhilGEPS 123' });
  const r1 = await rfq(pr1);
  await assert.rejects(rfq(pr2), /₱80,000\.00 of it was already bought by Small Value Procurement this year, and this rfq adds ₱40,000\.00: ₱120,000\.00, above the ₱100,000\.00 ceiling/);
  // A PO made without an RFQ counts the same way.
  await assert.rejects(f.supply.post('/api/finance/pos', { prId: pr2.id, supplierId: f.supplier.id, mode: 'Small Value Procurement', date: '2026-07-05', deliveryDate: '2026-07-20', fund: '01', office: 'CCS', items: [{ description: 'Steel cabinet', unit: 'piece', qty: 40, unitCost: 1000, category: 'service', code: '50203010', prLine: 0 }] }), /not split into smaller purchases/);
  // A cancelled RFQ no longer counts.
  await f.supply.post(`/api/finance/rfqs/${r1.id}/cancel`, { reason: 'Re-canvass' });
  assert.ok((await rfq(pr2)).id);
});

test('an RFQ by Small Value Procurement above the posting threshold is posted on PhilGEPS before it is issued', async () => {
  const env = setup();
  const f = await office(env);
  const p = await plan(f, [line('Projector', 5, 20000), line('Mouse', 10, 500)]);
  const big = await approvedPr(f, [{ ppmpKey: p.items[0].key, qty: 4 }]); // ABC ₱80,000
  const small = await approvedPr(f, [{ ppmpKey: p.items[1].key, qty: 10 }]); // ABC ₱5,000
  const mk = (pr, body = {}) => f.supply.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-10', mode: 'Small Value Procurement', ...body });
  const r = await mk(big);
  assert.deepEqual([r.postingRequired, r.postingThreshold], [true, 50000]);
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/issue`), /above ₱50,000: post it on PhilGEPS first/);
  await f.supply.put(`/api/finance/rfqs/${r.id}`, { posting: 'PhilGEPS ref. 26071234' });
  assert.equal((await f.supply.post(`/api/finance/rfqs/${r.id}/issue`)).status, 'issued');
  // Below the threshold, no posting is needed; the threshold is a setting.
  const s = await mk(small);
  assert.equal((await f.supply.post(`/api/finance/rfqs/${s.id}/issue`)).status, 'issued');
  await assert.rejects(f.acct.put('/api/finance/settings', { svpPostingThreshold: -1 }), /posting threshold must be between/);
  await f.acct.put('/api/finance/settings', { svpPostingThreshold: 100000 });
  const big2 = await approvedPr(f, [{ ppmpKey: p.items[0].key, qty: 1 }]);
  assert.equal((await mk(big2)).postingRequired, false);
});

test('a fund 01 payment from the MDS account never uses the unused cash of an NCA that has expired', async () => {
  const env = setup(); // today: 2026-08-10
  const f = await office(env);
  const ap = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: HE, cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await f.budget.post('/api/finance/allotments', { fund: '01', pap: HE, cls: 'MOOE', ref: 'GARO-2026-001', amount: 800000, appropriationId: ap.id, date: '2026-01-05' });
  await f.budget.post('/api/finance/ncas', { no: 'NCA-26-0001', date: '2026-01-10', amount: 300000, validUntil: '2026-06-30' });
  const janitor = await f.acct.post('/api/finance/cards', { kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const voucher = async (amount, date) => {
    const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: janitor.id, office: 'ADM', particulars: `Services ${amount}`, lines: [{ allotmentId: al.id, code: '50212020', amount }] });
    await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date });
    const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: janitor.id, orsId: ors.id, gross: amount, nature: 'services', mode: 'check', office: 'ADM', particulars: `Payment ${amount}`, date, submit: true });
    await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date });
    await f.head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return dv;
  };
  const pay = (dv, date, checkNo) => f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo, date });
  // While the NCA is valid it pays.
  await pay(await voucher(100000, '2026-06-10'), '2026-06-15', '000101');
  // After its validity, what was not used lapsed (₱300,000 less the ₱95,000 paid net of tax): the ledger still shows MDS cash, but it is not paid out.
  const late = await voucher(10000, '2026-07-01');
  await assert.rejects(pay(late, '2026-07-05', '000102'), /NCA NCA-26-0001 \(valid until 2026-06-30, ₱205,000\.00 unused\) expired/);
  // A new NCA valid to the end of the year covers payments up to its amount.
  await f.budget.post('/api/finance/ncas', { no: 'NCA-26-0702', date: '2026-07-02', amount: 50000 });
  assert.equal((await pay(late, '2026-07-05', '000102')).status, 'paid');
  const big = await voucher(60000, '2026-07-06');
  await assert.rejects(pay(big, '2026-07-06', '000103'), /Not enough valid cash allocation/);
});

// Finance controls: a failed Finance change never erases what others saved meanwhile, and the copy it is
// put back from stays cheap; the modules' controls never switch themselves off; a used bank account keeps
// its ledger account, fund and kind; a cash payment comes out of the chosen officer's own advance; a
// certified cash report's period is closed; dates of record are Manila dates; a payroll voucher is made
// once; the procurement plans are the finance offices' (an employee sees their own); whoever had a hand in
// a PPMP, an APP or a canvass does not approve it; routing Received is said only where it was sent; and
// smaller rules (ACIC counts as numbers, no future allocations, a disposition changed with a reason, a
// quotation late by the hour).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './support.js';
import { finSnapshot } from '../server/api.js';
import { manilaDate } from '../shared/finance.js';
import { readZip } from '../server/pdf/office-core.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  for (const [u, n] of [['teach', 'Tina Teacher'], ['dean', 'Dan Dean']]) await admin.post('/api/admin/users', { role: 'teacher', username: u, name: n, password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, supply, head, teach, dean] = await Promise.all(['acct', 'budget', 'cash', 'supply', 'head', 'teach', 'dean'].map(signIn));
  const s = await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Services', head: 'Mr. Ramon Dela Paz' }, { code: 'CCS', name: 'College of Computing Studies' }],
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
  const obligate = async (amount, date) => {
    const ors = await budget.post('/api/finance/obligations', { fund: '01', payeeId: janitor.id, office: 'ADM', particulars: `Services ${amount}`, lines: [{ allotmentId: al.id, code: '50212020', amount }] });
    await budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date });
    return ors;
  };
  // A voucher approved for payment (Box D), paid by check.
  const approved = async (amount, date, extra = {}) => {
    const ors = await obligate(amount, date);
    const dv = await cash.post('/api/finance/dvs', { fund: '01', payeeId: janitor.id, orsId: ors.id, gross: amount, nature: 'services', mode: 'check', office: 'ADM', particulars: `Payment ${amount}`, date, submit: true, ...extra });
    await acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date });
    await head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return dv;
  };
  const check = async (amount, date, checkNo) => cash.post(`/api/finance/dvs/${(await approved(amount, date)).id}/pay`, { checkNo, date });
  return { admin, acct, budget, cash, supply, head, teach, dean, settings: s, mds, janitor, al, obligate, approved, check };
}

// ----- A failed Finance change, and the copy it is put back from -----

test('a Finance change that fails after waiting never erases what someone else saved meanwhile', async () => {
  const env = setup();
  const f = await office(env);
  // Two administrators create the same account at once (each waits for its password hash); meanwhile the
  // supply office adds a price. The second account is refused, and the price and the first account stay.
  const make = () => f.admin.post('/api/finance/users', { role: 'cashier', username: 'twin', name: 'Twin Cashier', password: PW, mustChangePassword: false });
  const first = make();
  const second = make();
  const price = f.supply.post('/api/finance/price-list', { fy: 2026, code: 'P-1', description: 'Paper, A4', unit: 'ream', price: 250 });
  const results = await Promise.allSettled([first, second, price]);
  // Whichever password hash finishes first wins; the other is refused.
  const made = results.slice(0, 2).filter((r) => r.status === 'fulfilled');
  const refused = results.slice(0, 2).filter((r) => r.status === 'rejected');
  assert.equal(made.length, 1);
  assert.equal(refused.length, 1);
  assert.match(refused[0].reason.message, /username|taken|already/i);
  assert.equal(results[2].status, 'fulfilled');
  assert.ok(JSON.stringify(await f.supply.get('/api/finance/price-list?fy=2026')).includes('P-1'), 'the price added meanwhile is kept');
  assert.ok((await f.acct.get('/api/finance/audit')).some((a) => /Created .* account twin/.test(a.action)), 'the first account\'s audit entry is kept');
  assert.equal(env.db.data.users.filter((u) => u.username === 'twin').length, 1);
});

test('no Finance change waits partway, except the ones marked as doing every check first', () => {
  const env = setup();
  const finance = env.api.routes().filter((r) => r.method !== 'GET' && r.pattern.startsWith('/api/finance/'));
  assert.ok(finance.length > 50);
  for (const r of finance) assert.ok(r.awaits || !r.waits, `${r.method} ${r.pattern} waits partway without being marked`);
  assert.deepEqual(finance.filter((r) => r.awaits).map((r) => `${r.method} ${r.pattern}`).sort(), ['POST /api/finance/auth/change-password', 'POST /api/finance/users', 'PUT /api/finance/users/:id']);
});

test('the copy a failed Finance change is put back from: lists never changed are copied as lists, everything else whole', () => {
  const entry = { at: '2026-08-10', action: 'x' };
  const journal = { id: 'j1', lines: [{ code: '10104040', debit: 1 }] };
  const report = { id: 'r1', supersededBy: null, doc: { rows: [1] } };
  const data = { users: [{ id: 'u' }], finAudit: [entry], finRouting: [entry], finJournals: [journal], finCashReports: [report], finSettings: { fiscalYear: 2026 } };
  const snap = finSnapshot(data);
  assert.deepEqual(Object.keys(snap).sort(), ['finAudit', 'finCashReports', 'finJournals', 'finRouting', 'finSettings']);
  assert.notEqual(snap.finAudit, data.finAudit, 'a new list');
  assert.equal(snap.finAudit[0], entry, 'of the same entries');
  assert.notEqual(snap.finJournals[0], journal);
  assert.deepEqual(snap.finJournals[0], journal);
  assert.notEqual(snap.finJournals[0].lines, journal.lines);
  assert.notEqual(snap.finCashReports[0], report, 'a report is copied one level deep');
  data.finCashReports[0].supersededBy = 'r2';
  assert.equal(snap.finCashReports[0].supersededBy, null);
  assert.notEqual(snap.finSettings, data.finSettings);
});

test('the modules\' controls are called without a fallback, and a missing module stops start-up', () => {
  const files = fs.readdirSync(SERVER).filter((n) => /^finance.*\.js$/.test(n));
  for (const n of files) {
    const src = fs.readFileSync(path.join(SERVER, n), 'utf8');
    assert.doesNotMatch(src, /fx\.(plan|routing|semi|supply|cashReports|rfqForPo|realigned|createObligation|obligationView)\?\./, `${n} calls a module's control only if it is there`);
    assert.doesNotMatch(src, /&& fx\.semi\b/, n);
  }
  const main = fs.readFileSync(path.join(SERVER, 'finance.js'), 'utf8');
  assert.match(main, /Finance module not registered/);
});

// ----- Bank accounts, cash available, certified periods -----

test('a bank account already used keeps its ledger account, fund and kind; an unused one may still change', async () => {
  const env = setup();
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000101');
  const accounts = (change) => f.settings.bankAccounts.map((b) => change(b) || b);
  await assert.rejects(f.acct.put('/api/finance/settings', { bankAccounts: accounts((b) => b.id === f.mds.id && { ...b, kind: 'commercial' }) }), /DBP Naga – MDS \(MDS-2001-77\) is already used by payments or reports, so its kind \(MDS or commercial\) cannot change\. Add a new bank account instead/);
  await assert.rejects(f.acct.put('/api/finance/settings', { bankAccounts: accounts((b) => b.id === f.mds.id && { ...b, fund: '07' }) }), /so its fund cannot change/);
  assert.equal((await f.acct.get('/api/finance/settings')).bankAccounts.find((b) => b.id === f.mds.id).kind, 'mds', 'nothing changed');
  // Its name may change; the Land Bank account, never used, may move to another fund.
  const s = await f.acct.put('/api/finance/settings', { bankAccounts: accounts((b) => (b.id === f.mds.id ? { ...b, name: 'DBP Naga Branch – MDS' } : { ...b, fund: '07' })) });
  assert.deepEqual(s.bankAccounts.map((b) => [b.name, b.fund]), [['DBP Naga Branch – MDS', '01'], ['Land Bank', '07']]);
});

test('a voucher paid in cash is certified only against the chosen officer\'s own advance', async () => {
  const env = setup();
  const f = await office(env);
  const officer = (name) => f.acct.post('/api/finance/cards', { kind: 'officer', name, bond: { amount: 100000, expires: '2027-12-31' } });
  const ana = await officer('Ana Disbursing');
  const ben = await officer('Ben Disbursing');
  // Ana holds a ₱20,000 advance; Ben holds none.
  await f.acct.post('/api/finance/journals', { date: '2026-08-01', fund: '01', journal: 'GJ', particulars: 'Cash advance to Ana Disbursing', post: true, lines: [{ code: '19901030', debit: 20000, cardId: ana.id }, { code: '10104040', credit: 20000 }] });
  const cashDv = async (officerId) => {
    const ors = await f.obligate(5000, '2026-08-05');
    return f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: 5000, nature: 'services', mode: 'cash', officerId, office: 'ADM', particulars: 'Cash payment', date: '2026-08-05', submit: true });
  };
  const byBen = await cashDv(ben.id);
  await assert.rejects(f.acct.post(`/api/finance/dvs/${byBen.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date: '2026-08-05' }), /Not enough cash: .* of Ben Disbursing has ₱0\.00 available/);
  const byAna = await cashDv(ana.id);
  const ok = await f.acct.post(`/api/finance/dvs/${byAna.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date: '2026-08-05' });
  assert.equal(ok.status, 'certified');
});

test('a payment dated inside a certified cash report\'s period is refused; dated after it, it goes through', async () => {
  const env = setup(); // today: 2026-08-10
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000101');
  await f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'range', from: '2026-08-01', to: '2026-08-05' });
  const dv = await f.approved(4000, '2026-08-03');
  await assert.rejects(f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: '000102', date: '2026-08-04' }), /The RCI for DBP Naga – MDS · MDS-2001-77, August 1, 2026 to August 5, 2026, is certified, and this would change it\. A certified period is closed: date this after August 5, 2026/);
  assert.equal((await f.cash.get(`/api/finance/dvs/${dv.id}`)).status, 'approved', 'nothing was paid');
  const paid = await f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: '000102', date: '2026-08-06' });
  assert.equal(paid.status, 'paid');
});

test('the date a report was certified is the date in Manila, also for a time before 08:00 there', async () => {
  assert.equal(manilaDate('2026-08-09T23:30:00.000Z'), '2026-08-10');
  assert.equal(manilaDate('2026-08-09T15:59:00.000Z'), '2026-08-09');
  assert.equal(manilaDate(''), '');
  const env = setup();
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000101');
  const v = await f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'range', from: '2026-08-01', to: '2026-08-05' });
  // A report certified at 07:30 in Manila on the 10th (23:30 on the 9th, universal time), recorded before
  // the date of record was kept.
  const rec = env.db.data.finCashReports.find((r) => r.id === v.id);
  rec.certifiedBy = { id: rec.certifiedBy.id, name: rec.certifiedBy.name, at: '2026-08-09T23:30:00.000Z' };
  assert.match((await f.cash.get(`/api/finance/cash-report-versions/${v.id}`)).doc.status, /Certified by Cora Cashier on August 10, 2026/);
});

test('the ACIC\'s counts of checks are numbers in Excel', async () => {
  const env = setup();
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000301');
  await f.check(20000, '2026-08-03', '000302');
  const a1 = await f.cash.post('/api/finance/cash-reports/acic/certify', { account: f.mds.id, period: 'day', date: '2026-08-03' });
  const file = await f.cash.get(`/api/finance/cash-report-versions/${a1.id}/xlsx`);
  const sheet = readZip(file.raw).read('xl/worksheets/sheet1.xml').toString('utf8');
  assert.match(sheet, /Total, checks issued<\/t><\/is><\/c><c r="B\d+"[^>]*><v>2<\/v><\/c>/);
  assert.match(sheet, /Total, checks cancelled<\/t><\/is><\/c><c r="B\d+"[^>]*><v>0<\/v><\/c>/);
  // The ACIC as issued is still what ATLAS has now (nothing shows as changed), and an ACIC issued when the
  // counts were text keeps its fingerprint.
  const now = await f.cash.get(`/api/finance/cash-reports/acic?account=${f.mds.id}&period=day&date=2026-08-03`);
  assert.equal(now.changed, false);
  const rec = env.db.data.finCashReports.find((r) => r.id === a1.id);
  const asText = rec.doc.tables.map((t) => [t.rows.map((r) => r.cells), (t.foot || []).map((r) => r.cells.map((c, i) => (i === 1 ? String(c) : c)))]);
  assert.equal(createHash('sha256').update(JSON.stringify(asText)).digest('hex').slice(0, 20), rec.fingerprint);
});

test('an allocation to an office is dated on the day it is made, never in the future', async () => {
  const env = setup(); // today: 2026-08-10
  const f = await office(env);
  await assert.rejects(f.budget.post('/api/finance/allocations', { allotmentId: f.al.id, to: 'ADM', amount: 1000, date: '2026-08-11', ref: 'FRA 1' }), /cannot be dated in the future/);
  await f.budget.post('/api/finance/allocations', { allotmentId: f.al.id, to: 'ADM', amount: 1000, date: '2026-08-10', ref: 'FRA 1' });
});

// ----- Payroll -----

test('asking again for a payroll run\'s voucher never makes a second one', async () => {
  const env = setup({ today: '2026-11-07' });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  const [payroll, budget] = await Promise.all(['payroll.demo', 'budget.demo'].map(as));
  const run = (await payroll.get('/api/hris/payroll-runs')).find((r) => r.kind === 'regular' && r.status === 'finalized' && r.periodEnd.endsWith('-31'));
  const plan = await payroll.get(`/api/hris/payroll-runs/${run.id}/finance`);
  const ps = plan.allotments.find((a) => a.cls === 'PS');
  const mooe = plan.allotments.find((a) => a.cls === 'MOOE');
  const officeCode = mooe.offices.find((o) => o.balance > 100000).office;
  let st = await payroll.post(`/api/hris/payroll-runs/${run.id}/finance/ors`, { allotments: { PS: ps.id, MOOE: mooe.id }, office: officeCode });
  await budget.post(`/api/finance/obligations/${st.ors.id}/obligate`, {});
  st = await payroll.post(`/api/hris/payroll-runs/${run.id}/finance/dv`, {});
  const first = st.dv.id;
  // The voucher was made, but the run did not record it (the answer was lost): asking again finds it.
  env.db.data.payrollRuns.find((r) => r.id === run.id).finance.dvId = null;
  st = await payroll.post(`/api/hris/payroll-runs/${run.id}/finance/dv`, {});
  assert.equal(st.dv.id, first);
  assert.equal(env.db.data.finDvs.filter((d) => d.orsId === st.ors.id && d.status !== 'cancelled').length, 1);
  await assert.rejects(payroll.post(`/api/hris/payroll-runs/${run.id}/finance/dv`, {}), /already has a voucher/);
});

// ----- Procurement planning and the canvass -----

const line = (description, qty, unitCost) => ({ description, unit: 'ream', qty, unitCost, mode: 'Small Value Procurement', quarter: 1, fund: '01', code: '50203010' });

test('the plans are the finance offices\': an employee reads the plans they had a hand in and the office\'s current plan for a request', async () => {
  const env = setup();
  const f = await office(env);
  const p = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', items: [line('Bond paper', 10, 250)], submit: true });
  await f.head.post(`/api/finance/ppmps/${p.id}/approve`);
  // Who prepared it reads it; another employee does not, nor any office's list or the APP.
  assert.equal((await f.teach.get(`/api/finance/ppmps/${p.id}`)).status, 'approved');
  await assert.rejects(f.dean.get(`/api/finance/ppmps/${p.id}`), status(404));
  const list = await f.dean.get('/api/finance/ppmps?fy=2026');
  assert.ok(!JSON.stringify(list).includes(p.id), 'not in another employee\'s list');
  await assert.rejects(f.dean.get('/api/finance/apps?fy=2026'), status(403));
  // A purchase request is still made from the office's current plan, and the price list is open to read.
  const cur = await f.dean.get('/api/finance/ppmps/current?office=CCS&fy=2026');
  assert.ok(JSON.stringify(cur).includes('Bond paper'));
  await f.dean.get('/api/finance/price-list?fy=2026');
  // The finance offices read every plan.
  assert.equal((await f.acct.get(`/api/finance/ppmps/${p.id}`)).id, p.id);
});

test('whoever changed a PPMP or consolidated an APP does not approve it', async () => {
  const env = setup();
  const f = await office(env);
  // The administrator (who can approve) changes the teacher's draft: they may not approve it.
  const p = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', items: [line('Bond paper', 10, 250)] });
  await f.admin.put(`/api/finance/ppmps/${p.id}`, { items: [line('Bond paper', 12, 250)] });
  await f.teach.post(`/api/finance/ppmps/${p.id}/submit`);
  await assert.rejects(f.admin.post(`/api/finance/ppmps/${p.id}/approve`), /You cannot approve a PPMP you prepared, changed or submitted/);
  assert.equal((await f.head.post(`/api/finance/ppmps/${p.id}/approve`)).status, 'approved');
  // The administrator consolidates the APP, then the supply office consolidates it again: the administrator
  // still may not approve it.
  const a = await f.admin.post('/api/finance/apps', { fy: 2026, type: 'final' });
  await f.supply.post(`/api/finance/apps/${a.id}/consolidate`);
  await assert.rejects(f.admin.post(`/api/finance/apps/${a.id}/approve`), /You cannot approve an APP you consolidated/);
  assert.equal((await f.head.post(`/api/finance/apps/${a.id}/approve`)).status, 'approved');
});

async function canvass(env) {
  const f = await office(env);
  const sp = {};
  for (const [k, n] of [['depot', 'Bicol Office Depot, Inc.'], ['tech', 'Naga Tech Solutions Corp.'], ['trade', 'Metro Naga Trading']]) sp[k] = await f.acct.post('/api/finance/cards', { kind: 'supplier', name: n, vat: 'vat', taxType: 'corporation', nature: 'goods' });
  const plan = await f.supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', submit: true, items: [{ ...line('Office table', 100, 5000), unit: 'piece' }] });
  const key = (await f.head.post(`/api/finance/ppmps/${plan.id}/approve`)).items[0].key;
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', date: '2026-07-01', purpose: 'Tables', appRef: 'APP 2026', submit: true, items: [{ ppmpKey: key, description: 'Office table', unit: 'piece', qty: 2, unitCost: 5000 }] });
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  const r = await f.supply.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-10', deadlineTime: '09:00', mode: 'Small Value Procurement' });
  await f.supply.post(`/api/finance/rfqs/${r.id}/issue`);
  await f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [sp.depot.id, sp.tech.id, sp.trade.id], date: '2026-07-03' });
  return { ...f, sp, rfq: r };
}

test('whoever recorded a quotation does not approve the award', async () => {
  const env = setup();
  const f = await canvass(env);
  await f.admin.post(`/api/finance/rfqs/${f.rfq.id}/quotes`, { supplierId: f.sp.depot.id, date: '2026-07-05', prices: [4800] });
  await f.supply.post(`/api/finance/rfqs/${f.rfq.id}/quotes`, { supplierId: f.sp.tech.id, date: '2026-07-06', prices: [4900] });
  const a = await f.supply.post(`/api/finance/rfqs/${f.rfq.id}/abstract`, { date: '2026-07-11', basis: 'lot' });
  await assert.rejects(f.admin.post(`/api/finance/abstracts/${a.id}/award`, { date: '2026-07-12' }), /You took part in this canvass/);
  assert.equal((await f.head.post(`/api/finance/abstracts/${a.id}/award`, { date: '2026-07-12' })).status, 'awarded');
});

test('a quotation received on the deadline day after the deadline\'s time is late; its time received is recorded', async () => {
  const env = setup({ today: '2026-07-10' }); // 10:00 on the deadline day (deadline 09:00)
  const f = await canvass(env);
  const quote = (s, body) => f.supply.post(`/api/finance/rfqs/${f.rfq.id}/quotes`, { supplierId: s.id, date: '2026-07-10', prices: [4800], ...body });
  await assert.rejects(quote(f.sp.depot, { time: '9am' }), /HH:MM/);
  await assert.rejects(quote(f.sp.depot, { time: '11:00' }), /still to come/);
  await quote(f.sp.depot, { time: '08:45' });
  await quote(f.sp.tech, { time: '09:30' });
  const x = await quote(f.sp.trade, {}); // no time given: now
  const q = Object.fromEntries(x.quotes.map((v) => [v.supplierId, v]));
  assert.deepEqual([q[f.sp.depot.id].late, q[f.sp.tech.id].late, q[f.sp.trade.id].late], [false, true, true]);
  assert.equal(q[f.sp.trade.id].time, '10:00');
});

// ----- Routing, property -----

test('routing: Received is said only where the document was sent, and at a requesting office by the finance offices', async () => {
  const env = setup();
  const f = await office(env);
  const plan = await f.supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', submit: true, items: [line('Bond paper', 100, 250)] });
  const key = (await f.head.post(`/api/finance/ppmps/${plan.id}/approve`)).items[0].key;
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Paper', appRef: 'APP 2026', items: [{ ppmpKey: key, description: 'Bond paper', unit: 'ream', qty: 10, unitCost: 250 }] });
  const at = (who, action, body) => who.post(`/api/finance/folder/pr/${pr.id}/${action}`, body);
  await at(f.teach, 'forward', { from: 'CCS', to: 'HEAD' });
  // Sent to the head's office: the supply office cannot say it arrived there.
  await assert.rejects(at(f.supply, 'receive', { office: 'SUPPLY' }), /It was sent to the Office of the Head of Agency, not the .*: the Office of the Head of Agency says Received/);
  await at(f.head, 'receive', { office: 'HEAD' });
  await at(f.head, 'forward', { to: 'CCS' });
  // Back at the college: an employee there (who can see the request) does not record its receipt; the
  // finance offices do, unless the routing settings name who does.
  await assert.rejects(at(f.teach, 'receive', { office: 'CCS' }), (e) => e.status === 403 && /recorded by the finance offices/.test(e.message));
  const fo = await f.teach.get(`/api/finance/folder/pr/${pr.id}`);
  assert.equal(fo.canReceive, false);
  await at(f.acct, 'receive', { office: 'CCS' });
  const s = await f.admin.put('/api/finance/routing/settings', { requestingPermission: 'finance.procure' });
  assert.equal(s.requestingPermission ?? s.settings?.requestingPermission, 'finance.procure');
  await assert.rejects(f.admin.put('/api/finance/routing/settings', { requestingPermission: 'anything' }), /Pick who says Received/);
});

test('a disposition already recorded is changed only with a reason, and the earlier one is kept', async () => {
  const env = setup({ today: '2026-09-20' });
  const f = await office(env);
  const chair = await f.supply.post('/api/finance/property', { type: 'semi', code: '10406010', description: 'Office chair', cost: 4500, acquired: '2026-02-10', fund: '01', expensed: false });
  const r = await f.supply.post('/api/finance/iirusps', { date: '2026-09-10', inspectedBy: 'Inspection Committee', inspectedOn: '2026-09-09', reason: 'Unserviceable', items: [{ propertyId: chair.id, mode: 'destruction' }] });
  await f.head.post(`/api/finance/iirusps/${r.id}/approve`, { date: '2026-09-12' });
  await f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15', witness: 'COA Auditor' });
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-16', witness: 'Inspection Committee' }), /already recorded\. Give the reason for changing it/);
  const x = await f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-16', witness: 'Inspection Committee', reason: 'Wrong date and witness typed' });
  assert.deepEqual([x.disposition.date, x.disposition.witness], ['2026-09-16', 'Inspection Committee']);
  assert.deepEqual(x.dispositionHistory.map((h) => [h.date, h.witness, h.reason]), [['2026-09-15', 'COA Auditor', 'Wrong date and witness typed']]);
  assert.ok((await f.acct.get('/api/finance/audit')).some((a) => /disposition changed .*was 2026-09-15, witnessed by COA Auditor/.test(a.action)));
});

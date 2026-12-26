// Finance accounting corrections: FAR No. 4 counts each peso once and ties to the cash ledgers; the
// Statement of Financial Performance and the SCNA/E leave out a closing entry and its reversal alike;
// Box C never prints "documents complete" when a required attachment is missing; the notes show Land
// and the full property reconciliation and wait for equity entries to be tagged; payments charge the
// obligation line of what was delivered; disposal entries follow the GAM.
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
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, supply, head] = await Promise.all(['acct', 'budget', 'cash', 'supply', 'head'].map(signIn));
  const s = await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Services' }, { code: 'CCS', name: 'College of Computing Studies' }],
    paps: [{ code: '310100100001000', name: 'Higher Education Program' }],
    bankAccounts: [{ name: 'DBP Naga – MDS', number: 'MDS-2001-77', fund: '01', code: '10104040', kind: 'mds' }, { name: 'Land Bank', number: '0000-1111-22', fund: '05', code: '10102020' }],
    signatories: { cashier: { name: 'Cora Cashier', title: 'Cashier III' }, accountant: { name: 'Alma Accountant', title: 'Chief Accountant' }, head: { name: 'Hector Head', title: 'University President' } },
  });
  const users = (await admin.get('/api/finance/users')).users;
  const card = (body) => acct.post('/api/finance/cards', body);
  const supplier = await card({ kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods', bankAccount: '1234567890', bankName: 'Land Bank' });
  const janitor = await card({ kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const officer = await card({ kind: 'officer', name: 'Cora Cashier', userId: users.find((u) => u.username === 'cash').id, bond: { amount: 100000, expires: '2027-12-31' } });
  const ap = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  const apCo = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'CO', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 500000 });
  const alCo = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'CO', ref: 'SARO-2026-010', amount: 500000, appropriationId: apCo.id, date: '2026-01-05' });
  await budget.post('/api/finance/ncas', { no: 'NCA-BMB-26-0001', date: '2026-01-10', amount: 800000 });
  // An obligation, and a voucher on it certified and approved: ready to pay.
  const obligate = async (payee, lines, date) => {
    const ors = await budget.post('/api/finance/obligations', { fund: '01', payeeId: payee.id, office: 'ADM', particulars: 'Test obligation', lines });
    return budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date });
  };
  const approved = async (payee, amount, date, { mode = 'check', nature = 'services', code = '50212020', kind, advanceType, officerId, ors } = {}) => {
    ors ||= await obligate(payee, [{ allotmentId: al.id, code, amount }], date);
    const dv = await cash.post('/api/finance/dvs', { fund: '01', payeeId: payee.id, orsId: ors.id, gross: amount, nature, mode, kind, advanceType, officerId, office: 'ADM', particulars: `Payment ${amount}`, date, submit: true });
    await acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date });
    await head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return { dv, ors };
  };
  return { env, admin, acct, budget, cash, supply, head, settings: s, supplier, janitor, officer, al, alCo, obligate, approved };
}

test('FAR No. 4 counts each peso once, with one total that agrees with the cash ledgers', async () => {
  const env = setup({ today: '2026-09-02' });
  const f = await office(env);
  // The special disbursing officer's advance, paid by MDS check: counted once, here.
  const ca = await f.approved(f.officer, 20000, '2026-08-03', { kind: 'advance', advanceType: 'sdo', code: '50202010' });
  await f.cash.post(`/api/finance/dvs/${ca.dv.id}/pay`, { checkNo: '000501', date: '2026-08-03' });
  // The officer pays a supplier in cash out of that advance: not a second disbursement.
  const cashPaid = await f.approved(f.janitor, 5000, '2026-08-04', { mode: 'cash', officerId: f.officer.id });
  await f.cash.post(`/api/finance/dvs/${cashPaid.dv.id}/pay`, { date: '2026-08-04' });
  // A service paid by check: ₱10,000 gross, ₱500 withheld, ₱9,500 paid.
  const svc = await f.approved(f.janitor, 10000, '2026-08-05');
  await f.cash.post(`/api/finance/dvs/${svc.dv.id}/pay`, { checkNo: '000502', date: '2026-08-05' });
  // An obligation of last year paid this month: a prior year's account payable.
  const old = await f.approved(f.janitor, 3000, '2026-08-06');
  env.db.data.finObligations.find((o) => o.id === old.ors.id).obligatedDate = '2025-12-15';
  await f.cash.post(`/api/finance/dvs/${old.dv.id}/pay`, { checkNo: '000503', date: '2026-08-06' });
  // The taxes withheld in August, remitted by Tax Remittance Advice.
  const remit = await f.cash.post('/api/finance/remittances', { month: '2026-08', fund: '01', ref: 'TRA-2026-08-01', date: '2026-08-10' });

  const r = await f.acct.get('/api/finance/cash-reports/far4?fund=01&period=month&month=2026-08');
  const rows = Object.fromEntries(r.doc.tables[0].rows.map((x) => [x.cells[0].split(' · ')[0], x.cells.slice(1)]));
  const oldNet = 3000 - 150;
  // MDS checks, commercial bank, ADA, Tax Remittance Advice, total.
  // The taxes withheld on the cash payment (₱250) are remitted by TRA: that remittance is a disbursement.
  assert.deepEqual(rows.MOOE, [20000 + 9500, 0, 0, 500 + 250, 30250], 'the advance and the service; their taxes when remitted');
  assert.deepEqual(rows["Prior years' obligations (accounts payable)"], [oldNet, 0, 0, 150, 3000]);
  assert.equal(remit.amount, 900);
  assert.ok(!r.doc.tables[2].rows.some((x) => x.ref.id === cashPaid.dv.id), 'cash paid out of the advance is not counted again');
  const total = 20000 + 9500 + oldNet + 900;
  const h = Object.fromEntries(r.doc.header);
  assert.equal(r.doc.total, total);
  assert.equal(h['Total disbursements this month'], total, 'the header and the table give the same total');
  assert.equal(r.doc.tables[0].foot[0].cells.at(-1), total);
  assert.equal(h['Per the cash ledgers (credits for these payments and remittances)'], total);
  assert.deepEqual([r.doc.ledger.agrees, r.doc.ledger.difference], [true, 0]);
  assert.match(r.doc.notes[0], /Agrees with the books/);
  // The NCA: what was paid through the MDS this year, and what is left of it.
  assert.equal(h['Paid through the MDS (checks and ADA), year to date'], 20000 + 9500 + oldNet);
  assert.equal(h['NCA not yet used, year to date'], 800000 - (20000 + 9500 + oldNet));
});

test('a reversed closing entry is left out of the Statement of Financial Performance and the SCNA/E alike', async () => {
  const env = setup({ today: '2027-01-10' });
  const f = await office(env);
  const fund = '05';
  await f.acct.post('/api/finance/journals', { date: '2026-06-01', fund, particulars: 'Fees collected', lines: [{ code: '10102020', debit: 1000 }, { code: '40202010', credit: 1000 }], post: true });
  const close = await f.acct.post('/api/finance/closing', { year: 2026, fund });
  await f.acct.post(`/api/finance/journals/${close.id}/reverse`, { reason: 'A late entry to add', date: '2026-12-31' });
  const perf = await f.acct.get(`/api/finance/statements/performance?fund=${fund}&from=2026-01-01&to=2026-12-31`);
  const chg = await f.acct.get(`/api/finance/statements/changes?fund=${fund}&fy=2026`);
  assert.equal(perf.totals.surplus, 1000);
  assert.equal(chg.current.surplus.surplus, perf.totals.surplus, 'the two statements give the same surplus');
  // Closed again, then reversed in the next year: the next year's statement does not count it, and the
  // year can be closed once more on its own figures.
  const again = await f.acct.post('/api/finance/closing', { year: 2026, fund });
  await f.acct.post(`/api/finance/journals/${again.id}/reverse`, { reason: 'Another late entry', date: '2027-01-05' });
  const next = await f.acct.get(`/api/finance/statements/performance?fund=${fund}&from=2027-01-01&to=2027-12-31`);
  assert.equal(next.totals.surplus, 0);
  const third = await f.acct.post('/api/finance/closing', { year: 2026, fund });
  assert.equal(third.lines.find((l) => l.code === '40202010').debit, 1000);
});

test('Box C asks for the reason by default, keeps the voucher marked incomplete, and counts ATLAS\'s own RFQ and awarded abstract', async () => {
  const env = setup({ today: '2026-09-02' });
  const f = await office(env);
  const ors = await f.obligate(f.supplier, [{ allotmentId: f.al.id, code: '50203010', amount: 11200 }], '2026-08-04');
  const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: ors.id, gross: 11200, nature: 'goods', mode: 'check', office: 'ADM', particulars: 'Office supplies', date: '2026-08-04', submit: true });
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, date: '2026-08-04' }), /Required attachments are missing: .*Attach them, or give the reason/);

  // The voucher pays a PO made from an abstract awarded in ATLAS, on an RFQ with three quotations.
  const d = env.db.data;
  d.finRfqs.push({ id: 'rfq-1', no: '2026-07-0001', status: 'awarded', quotes: [{}, {}, {}], lines: [], sentTo: [] });
  d.finAbstracts.push({ id: 'aoq-1', no: 'AOQ-2026-07-0001', rfqId: 'rfq-1', status: 'awarded', awardDate: '2026-07-20', lines: [] });
  d.finPos.push({ id: 'po-1', no: '2026-07-0009', status: 'delivered', abstractId: 'aoq-1', rfqId: 'rfq-1', prId: null, supplierId: f.supplier.id, items: [], total: 11200, date: '2026-07-21' });
  d.finObligations.find((o) => o.id === ors.id).source = { kind: 'po', id: 'po-1' };
  d.finIars.push({ id: 'iar-1', no: '2026-08-0001', poId: 'po-1', total: 11200, date: '2026-08-03', items: [] });
  d.finDvs.find((x) => x.id === dv.id).iarId = 'iar-1';
  const c = (await f.acct.get(`/api/finance/folder/dv/${dv.id}`)).checklist;
  const item = (id) => c.items.find((i) => i.id === id);
  assert.deepEqual([item('rfq').met, item('rfq').ref], [true, 'RFQ 2026-07-0001, 3 quotations']);
  assert.deepEqual([item('abstract').met, item('abstract').ref], [true, 'Abstract of quotations AOQ-2026-07-0001, award approved 2026-07-20']);
  assert.ok(!c.missing.some((m) => /Abstract/.test(m)), 'the abstract in ATLAS meets the requirement');
  assert.ok(c.missing.includes('Sales invoice or official receipt'));

  // Certified with the reason: the voucher is kept as certified with documents lacking, never "complete".
  const cert = await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'The invoice is with the paper voucher', date: '2026-08-04' });
  assert.equal(cert.status, 'certified');
  assert.equal(cert.docsComplete, false);
  assert.equal(cert.boxCCheck.incomplete, true);
  assert.equal(cert.boxCCheck.reason, 'The invoice is with the paper voucher');
  assert.ok(cert.boxCCheck.missing.includes('Sales invoice or official receipt'));
});

const jev = (f, date, fund, particulars, lines) => f.acct.post('/api/finance/journals', { date, fund, journal: 'GJ', particulars, post: true, lines: lines.map(([code, debit, credit]) => ({ code, debit: debit || 0, credit: credit || 0 })) });

test('the property note shows Land and the full reconciliation; the notes wait until entries to Accumulated Surplus are tagged', async () => {
  const env = setup({ today: '2027-02-10' });
  const f = await office(env);
  await jev(f, '2025-12-31', '05', 'Beginning balances', [['10601010', 2000000], ['10604010', 1000000], ['10604011', 0, 300000], ['10102020', 500000], ['30101010', 0, 3200000]]);
  await jev(f, '2026-12-31', '05', 'Depreciation of buildings', [['50501040', 30000], ['10604011', 0, 30000]]);
  const fix = await jev(f, '2026-06-01', '05', 'Unrecorded 2025 expense paid', [['30101010', 1500], ['10102020', 0, 1500]]);

  const n = await f.acct.get('/api/finance/statements/notes?fy=2026&fund=05');
  const ppe = n.sections.find((s) => s.key === 'ppe').figures[0];
  assert.deepEqual(ppe.columns.slice(5, 8), ['Accumulated depreciation, January 1', 'Depreciation for the year', 'Accumulated depreciation of disposals']);
  const row = (label) => ppe.rows.find((r) => r.label === label)?.values;
  assert.deepEqual(row('Land'), [2000000, 0, 0, 2000000, 0, 0, 0, 0, 2000000], 'Land is in the note, not depreciated');
  assert.deepEqual(row('Buildings'), [1000000, 0, 0, 1000000, 300000, 30000, 0, 330000, 670000]);

  // A journal entry to Accumulated Surplus is not assumed to be a prior-period error.
  const ce = await f.acct.get('/api/finance/statements/changes?fy=2026&fund=05');
  assert.equal(ce.current.entries.find((e) => e.journalId === fix.id).tag, 'untagged');
  assert.equal(ce.current.error.surplus, 0);
  assert.equal(ce.current.untagged.surplus, -1500);
  assert.equal(ce.current.difference, 0);

  const v = await f.acct.put('/api/finance/statements/notes', { fy: 2026, sections: n.sections.map((s) => ({ key: s.key, title: s.title, text: s.text })) });
  assert.equal(v.version, 1);
  await assert.rejects(f.acct.post('/api/finance/statements/notes/finalize', { fy: 2026 }), new RegExp(`Tag the entry to Accumulated Surplus/\\(Deficit\\) first .*JEV ${fix.jevNo}`));
  await f.acct.put(`/api/finance/statements/entry-tags/${fix.id}`, { tag: 'error' });
  const fin = await f.acct.post('/api/finance/statements/notes/finalize', { fy: 2026, fund: '05' });
  assert.equal(fin.status, 'final');
  const eq = fin.sections.find((s) => s.key === 'equity').figures.rows;
  assert.equal(eq.find((r) => r.label === 'Prior-period errors').values[0], -1500);
});

test('the cash flow statement shows Tax Remittance Advices gross and ties to the subsidy and the surplus', async () => {
  const env = setup({ today: '2026-09-02' });
  const f = await office(env);
  // ₱10,000 of services paid by check, ₱500 withheld; the ₱500 remitted by Tax Remittance Advice.
  const svc = await f.approved(f.janitor, 10000, '2026-08-05');
  await f.cash.post(`/api/finance/dvs/${svc.dv.id}/pay`, { checkNo: '000601', date: '2026-08-05' });
  await f.cash.post('/api/finance/remittances', { month: '2026-08', fund: '01', ref: 'TRA-2026-08-02', date: '2026-08-10' });
  let sf = (await f.acct.get('/api/finance/statements/cash-flows?fy=2026&fund=01')).current;
  const item = (id) => sf.sections.flatMap((s) => [...s.inflows, ...s.outflows]).find((x) => x.id === id)?.amount || 0;
  assert.deepEqual([item('nca'), item('tra'), item('expenses'), item('remit')], [800000, 500, 9500, 500]);
  assert.equal(sf.tras, 1);
  assert.deepEqual([sf.checks.subsidy.income, sf.checks.subsidy.cash, sf.checks.subsidy.difference], [800500, 800500, 0]);
  const op = sf.checks.operating;
  assert.deepEqual([op.surplus, op.perStatement, op.reconciled, op.difference], [790500, 790500, 790500, 0]);
  assert.equal(sf.ending.difference, 0);

  // Property bought on account is not an operating cash flow: the reconciliation names it, while the
  // cash per the statement still agrees with the ledger.
  await jev(f, '2026-08-20', '01', 'Laptop delivered, not yet paid', [['10605030', 50000], ['20101010', 0, 50000]]);
  sf = (await f.acct.get('/api/finance/statements/cash-flows?fy=2026&fund=01')).current;
  assert.equal(sf.ending.difference, 0);
  assert.equal(sf.checks.operating.difference, -50000);
});

test('a payment on a delivery is charged to the obligation line of what was delivered, not the first line', async () => {
  const env = setup({ today: '2026-09-02' });
  const f = await office(env);
  // A PO for a laptop (capital outlay, first) and supplies (MOOE): only the supplies are delivered.
  const ors = await f.obligate(f.supplier, [{ allotmentId: f.alCo.id, code: '10605030', amount: 50000 }, { allotmentId: f.al.id, code: '50203010', amount: 20000 }], '2026-08-03');
  const d = env.db.data;
  d.finPos.push({ id: 'po-2', no: '2026-08-0002', status: 'partial', prId: null, supplierId: f.supplier.id, total: 70000, date: '2026-08-01', items: [{ category: 'ppe', code: '10605030', description: 'Laptop', qty: 1, unitCost: 50000, amount: 50000, delivered: 0 }, { category: 'service', code: '50203010', description: 'Office supplies', qty: 1, unitCost: 20000, amount: 20000, delivered: 1 }] });
  d.finObligations.find((o) => o.id === ors.id).source = { kind: 'po', id: 'po-2' };
  d.finIars.push({ id: 'iar-2', no: '2026-08-0002', poId: 'po-2', total: 20000, date: '2026-08-04', lines: [{ line: 1, qty: 1, amount: 20000 }] });
  const half = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: ors.id, iarId: 'iar-2', gross: 8000, nature: 'goods', mode: 'check', office: 'ADM', particulars: 'Supplies, first part', date: '2026-08-05' });
  assert.deepEqual(half.charges, [{ line: 1, amount: 8000 }], 'the supplies line, not the laptop');
  const rest = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: ors.id, iarId: 'iar-2', gross: 12000, nature: 'goods', mode: 'check', office: 'ADM', particulars: 'Supplies, the rest', date: '2026-08-05' });
  assert.deepEqual(rest.charges, [{ line: 1, amount: 12000 }]);
});

test('disposal entries: unserviceable property is an impairment loss whatever the mode, a transfer to another agency goes against Accumulated Surplus', async () => {
  const env = setup({ today: '2026-09-20' });
  const f = await office(env);
  const ppe = (description, cost) => f.supply.post('/api/finance/property', { type: 'ppe', code: '10605030', description, cost, acquired: '2026-09-01', fund: '01' });
  const sold = await ppe('Desktop computer, unserviceable', 60000);
  const given = await ppe('Server, for another agency', 90000);
  const clock = await f.supply.post('/api/finance/property', { type: 'semi', code: '10405020', description: 'Wall clock (never issued)', cost: 850, acquired: '2026-02-10', fund: '01', expensed: false });
  const dispose = async (p, mode) => {
    await f.supply.post(`/api/finance/property/${p.id}/dispose`, { mode, inspectedBy: 'Inspection Committee', appraised: 5000, date: '2026-09-15' });
    await f.head.post(`/api/finance/property/${p.id}/disposal/approve`, { date: '2026-09-15' });
    const j = env.db.data.finJournals.filter((x) => x.particulars.includes(p.propertyNo)).at(-1);
    return Object.fromEntries(j.lines.map((l) => [l.code, l.debit || -l.credit]));
  };
  // Sold at auction: the carrying amount is an impairment loss; the proceeds are income when the O.R. is issued.
  assert.deepEqual(await dispose(sold, 'Sale at public auction'), { 50503090: 60000, 10605030: -60000 });
  // Transferred without cost to another government agency: not a loss.
  assert.deepEqual(await dispose(given, 'Transfer without cost to another agency'), { 30101010: 90000, 10605030: -90000 });
  // Semi-expendable property never issued: an impairment loss on inventories.
  assert.deepEqual(await dispose(clock, 'Destruction (beyond repair)'), { 50503070: 850, 10405020: -850 });
  // The transfer is shown as another change in net assets/equity, not a prior-period error.
  const ce = await f.acct.get('/api/finance/statements/changes?fy=2026&fund=01');
  assert.equal(ce.current.entries.find((e) => e.particulars.includes(given.propertyNo)).tag, 'other');
});

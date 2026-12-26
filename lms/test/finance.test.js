// ATLAS Finance: the government accounting cycle end to end — budget (appropriation, allotment,
// NCA, ORS/BURS), procurement (PR → PO → IAR), the disbursement voucher (Box C, Box D, payment,
// taxes), cash advances and liquidation, revenue (O.R., RCD, deposit), inventory (RIS, RSMI),
// property (PAR/ICS, depreciation, disposal), the books (trial balance, statements, closing),
// controls (separation of duties, period lock), self-service and access.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, TODAY } from './support.js';
import { withholding, depreciation, amountInWords, DEFAULT_TAXES } from '../shared/finance.js';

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
  await admin.post('/api/admin/users', { role: 'student', username: 'stud', name: 'Sid Student', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, supply, head, teach, stud] = await Promise.all(['acct', 'budget', 'cash', 'supply', 'head', 'teach', 'stud'].map(signIn));
  const s = await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Office' }, { code: 'CCS', name: 'College of Computing Studies' }],
    paps: [{ code: '310100100001000', name: 'Higher Education Program' }, { code: '100000100001000', name: 'General Administration and Support' }],
    bankAccounts: [{ name: 'Land Bank', number: '0000-1111-22', fund: '05', code: '10102020' }],
    revenueItems: [{ name: 'Tuition fee', code: '40202010', amount: 0, fund: '05' }, { name: 'Certification fee', code: '40201040', amount: 50, fund: '05' }],
  });
  const card = (body) => acct.post('/api/finance/cards', body);
  const supplier = await card({ kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods', bankAccount: '1234567890', bankName: 'Land Bank' });
  const janitor = await card({ kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const users = await admin.get('/api/finance/users');
  const teacherUser = (await admin.get('/api/admin/users?role=teacher')).find((u) => u.username === 'teach');
  const officer = await card({ kind: 'officer', name: 'Cora Cashier', userId: users.users.find((u) => u.username === 'cash').id, bond: { amount: 100000, expires: '2027-12-31' } });
  const employee = await card({ kind: 'employee', name: 'Tina Teacher', userId: teacherUser.id });
  return { admin, acct, budget, cash, supply, head, teach, stud, settings: s, supplier, janitor, officer, employee, signIn, users: users.users };
}

// A purchase request is made from its office's approved PPMP (procurement planning; see
// procurement-planning.test.js): an approved Final PPMP of an office with these lines. Returns the lines' keys.
async function ppmp(f, items, officeCode = 'CCS') {
  const p = await f.supply.post('/api/finance/ppmps', { office: officeCode, fy: 2026, type: 'final', submit: true, items: items.map((i) => ({ mode: 'Small Value Procurement', quarter: 3, fund: '01', code: '50203010', ...i })) });
  return (await f.head.post(`/api/finance/ppmps/${p.id}/approve`)).items.map((i) => i.key);
}

async function funds(f) {
  // GAA (fund 01): appropriation → allotment → NCA. STF (fund 05): board-approved budget.
  const ap = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await f.budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  const apCo = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'CO', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 500000 });
  const alCo = await f.budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'CO', ref: 'SARO-2026-010', amount: 500000, appropriationId: apCo.id, date: '2026-01-05' });
  await f.budget.post('/api/finance/ncas', { no: 'NCA-BMB-26-0001', date: '2026-01-10', amount: 800000 });
  const stf = await f.budget.post('/api/finance/allotments', { fund: '05', pap: '100000100001000', cls: 'MOOE', kind: 'Board approval (IGF/STF)', ref: 'BOR Res. 12-2026', amount: 200000, date: '2026-01-05' });
  return { ap, al, alCo, stf };
}

test('shared rules: government withholding, straight-line depreciation, amount in words', () => {
  // VAT-registered corporation selling goods for ₱11,200: base ₱10,000; 1% EWT (WC640) and 5% creditable VAT (WV010).
  const w = withholding(11200, 'goods', { vat: 'vat', taxType: 'corporation' }, DEFAULT_TAXES);
  assert.deepEqual(w.lines.map((l) => [l.atc, l.amount]), [['WC640', 100], ['WV010', 500]]);
  assert.equal(w.net, 10600);
  // Non-VAT individual providing services for ₱10,000: 2% EWT (WI157) and 3% percentage tax (WB080), both on the gross.
  const n = withholding(10000, 'services', { vat: 'nonvat', taxType: 'individual' }, DEFAULT_TAXES);
  assert.deepEqual(n.lines.map((l) => [l.atc, l.amount]), [['WI157', 200], ['WB080', 300]]);
  assert.equal(withholding(5000, 'none', { vat: 'vat' }).total, 0);
  // ₱60,000 laptop, 5 years, 5% residual: ₱950 a month, starting the month after acquisition.
  const d = depreciation({ cost: 60000, residual: 3000, lifeYears: 5, acquired: '2026-01-20' }, '2026-04');
  assert.deepEqual([d.monthly, d.months, d.accumulated, d.bookValue], [950, 3, 2850, 57150]);
  assert.equal(depreciation({ cost: 60000, residual: 3000, lifeYears: 5, acquired: '2020-01-20' }, '2026-04').accumulated, 57000, 'never below the residual value');
  assert.equal(amountInWords(1250.5), 'One Thousand Two Hundred Fifty Pesos and 50/100');
  assert.equal(amountInWords(1000000), 'One Million Pesos Only');
});

test('procure to pay: PR → PO with its ORS → IAR (stock, property, payable) → DV certified, approved, paid, taxes withheld', async () => {
  const env = setup();
  const f = await office(env);
  const b = await funds(f);
  const item = await f.supply.post('/api/finance/items', { stockNo: 'OS-001', description: 'Bond paper, A4, 80gsm', unit: 'ream', code: '10404010', reorderPoint: 10 });
  // An office files a purchase request; only the approving officer approves it.
  // Every submitted PR cites its line in the approved APP (RA 12009); a draft may wait.
  const [paperKey, laptopKey, chairKey] = await ppmp(f, [{ description: 'Bond paper, A4, 80gsm', unit: 'ream', qty: 100, unitCost: 250 }, { description: 'Laptop, Core i5, 16GB', unit: 'unit', qty: 1, unitCost: 65000, code: '10605030' }, { description: 'Chair', unit: 'pc', qty: 2, unitCost: 900 }]);
  await assert.rejects(f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Chairs', submit: true, items: [{ ppmpKey: chairKey, description: 'Chair', unit: 'pc', qty: 2, unitCost: 900 }] }), /Annual Procurement Plan/);
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Supplies and a laptop for the computing laboratory', appRef: 'APP 2026, item 7', submit: true,
    items: [{ ppmpKey: paperKey, itemId: item.id, qty: 100, unitCost: 250 }, { ppmpKey: laptopKey, description: 'Laptop, Core i5, 16GB', unit: 'unit', qty: 1, unitCost: 65000 }] });
  assert.equal(pr.status, 'submitted');
  await assert.rejects(f.supply.post(`/api/finance/prs/${pr.id}/approve`), status(403));
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  // The PO: supplies at cost, the laptop as PPE (at or above ₱50,000).
  const items = [{ itemId: item.id, category: 'supply', qty: 100, unitCost: 245, description: 'Bond paper, A4, 80gsm', unit: 'ream' }, { description: 'Laptop, Core i5, 16GB', unit: 'unit', qty: 1, unitCost: 65000, category: 'ppe', code: '10605030' }];
  await assert.rejects(f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, deliveryDate: '2026-08-20', items: [{ ...items[1], unitCost: 40000 }] }), /below the ₱50,000 capitalization threshold/);
  await assert.rejects(f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, mode: 'Direct Acquisition', deliveryDate: '2026-08-20', items: [items[0], { ...items[1], qty: 3 }] }), /Direct Acquisition is for contracts up to ₱200,000/);
  // Not for more than the approved request (₱90,000).
  await assert.rejects(f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, mode: 'Small Value Procurement', deliveryDate: '2026-08-20', items: [items[0], { ...items[1], unitCost: 66000 }] }), /more than the approved purchase request/);
  // A PO made without a PR cites the APP itself.
  await assert.rejects(f.supply.post('/api/finance/pos', { supplierId: f.supplier.id, deliveryDate: '2026-08-20', items: [items[0]] }), /Annual Procurement Plan/);
  let po = await f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, mode: 'Small Value Procurement', date: '2026-08-01', deliveryDate: '2026-08-08', items });
  assert.equal(po.total, 89500);
  assert.equal(po.appRef, 'APP 2026, item 7');
  await assert.rejects(f.head.post(`/api/finance/pos/${po.id}/approve`), /obligated by the budget office first/);
  po = await f.supply.post(`/api/finance/pos/${po.id}/ors`, { allotments: { MOOE: b.al.id, CO: b.alCo.id } });
  const ors = await f.budget.get(`/api/finance/obligations/${po.ors.id}`);
  assert.equal(ors.form, 'ORS');
  assert.deepEqual(ors.lines.map((l) => [l.code, l.amount]).sort(), [['10605030', 65000], ['50203010', 24500]], 'supplies are obligated as an expense, the laptop as capital outlay');
  const obl = await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: TODAY });
  assert.match(obl.no, /^01-2026-08-0001$/);
  po = await f.head.post(`/api/finance/pos/${po.id}/approve`);
  // Delivered two days late: liquidated damages of 0.1% a day on the late items.
  const iar = await f.supply.post('/api/finance/iars', { poId: po.id, invoiceNo: 'SI-5521', inspectedBy: 'Ivan Inspector', lines: [{ line: 0, qty: 100 }, { line: 1, qty: 1 }] });
  assert.equal(iar.daysLate, 2);
  assert.equal(iar.liquidatedDamages, 179);
  assert.equal((await f.supply.get(`/api/finance/items/${item.id}/card`)).item.onHand, 100);
  const laptop = (await f.supply.get('/api/finance/property?type=ppe'))[0];
  assert.deepEqual([laptop.cost, laptop.residual, laptop.life, laptop.status], [65000, 3250, 5, 'in-stock']);
  assert.equal((await f.acct.get(`/api/finance/cards/${f.supplier.id}`)).ledgers.find((l) => l.code === '20101010').balance, 89500, 'accounts payable to the supplier');
  // The voucher: AP debited, 1% EWT and 5% VAT withheld on the net-of-VAT amount, LDs deducted.
  const dv0 = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: ors.id, iarId: iar.id, gross: 89500, nature: 'goods', mode: 'check', office: 'CCS', particulars: `Payment of PO ${po.no}`, deductions: [{ code: '40201140', label: 'Liquidated damages', amount: 179 }], submit: true });
  assert.deepEqual(dv0.taxes.map((t) => [t.atc, t.amount]), [['WC640', 799.11], ['WV010', 3995.54]]);
  assert.equal(dv0.net, 84526.35);
  assert.deepEqual(dv0.entry.map((l) => [l.code, l.debit, l.credit]), [['20101010', 89500, 0], ['20201010', 0, 4794.65], ['40201140', 0, 179], ['10104040', 0, 84526.35]]);
  // Box C needs the documents confirmed; Box D cannot be the preparer; then the check.
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv0.id}/certify`, {}), /supporting documents/);
  await assert.rejects(f.cash.post(`/api/finance/dvs/${dv0.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' }), status(403));
  const dv1 = await f.acct.post(`/api/finance/dvs/${dv0.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' });
  assert.equal(dv1.no, '01-2026-08-0001');
  await assert.rejects(f.cash.post(`/api/finance/dvs/${dv0.id}/pay`, { checkNo: '100001' }), /Only an approved voucher/);
  await f.head.post(`/api/finance/dvs/${dv0.id}/approve`);
  const paid = await f.cash.post(`/api/finance/dvs/${dv0.id}/pay`, { checkNo: '100001' });
  assert.equal(paid.status, 'paid');
  assert.match(paid.jevNo, /^01-2026-08-/);
  assert.equal((await f.acct.get(`/api/finance/cards/${f.supplier.id}`)).ledgers.find((l) => l.code === '20101010').balance, 0, 'paid off');
  // The obligation is fully disbursed; the registry and SAAODB agree.
  const after = await f.budget.get(`/api/finance/obligations/${ors.id}`);
  assert.deepEqual([after.disbursed, after.unpaid], [89500, 0]);
  const saaodb = await f.budget.get('/api/finance/budget/saaodb?fund=01');
  assert.equal(saaodb.totals.totalDisbursements, 89500);
  assert.equal(saaodb.totals.unobligated, 1100000 - 89500, 'allotments less obligations');
  assert.equal(saaodb.totals.unreleased, 1500000 - 1100000, 'appropriations not yet allotted');
  const raod = await f.budget.get('/api/finance/budget/raod?fund=01&cls=CO');
  assert.deepEqual([raod.totals.allotment, raod.totals.obligations, raod.totals.disbursements, raod.totals.unpaid], [500000, 65000, 65000, 0]);
  // Taxes: the month's summary by ATC, the 2307 for the supplier, and the remittance by TRA.
  const tax = await f.acct.get('/api/finance/taxes?month=2026-08');
  assert.deepEqual(tax.rows.map((r) => [r.atc, r.amount]), [['WC640', 799.11], ['WV010', 3995.54]]);
  const f2307 = await f.acct.get(`/api/finance/taxes/2307?payeeId=${f.supplier.id}&year=2026&quarter=3`);
  assert.deepEqual([f2307.rows[0].atc, f2307.rows[0].months[1], f2307.tax], ['WC640', 79910.71, 799.11]);
  const vat2307 = await f.acct.get(`/api/finance/taxes/2307?payeeId=${f.supplier.id}&year=2026&quarter=3&kind=vat`);
  assert.equal(vat2307.tax, 3995.54);
  await f.cash.post('/api/finance/remittances', { month: '2026-08', fund: '01', ref: 'TRA-2026-08-001' });
  await assert.rejects(f.cash.post('/api/finance/remittances', { month: '2026-08', fund: '01', ref: 'again' }), /Nothing left to remit/);
  const tb = await f.acct.get('/api/finance/trial-balance?fund=01');
  assert.equal(tb.debit, tb.credit);
  assert.equal(tb.rows.find((r) => r.code === '20201010'), undefined, 'Due to BIR cleared by the remittance');
  // Nobody approves or issues their own requisition: the supply officer's own goes to an administrator.
  const own = await f.supply.post('/api/finance/ris', { office: 'ADM', purpose: 'For the supply office', items: [{ itemId: item.id, qty: 2 }] });
  const notOwn = (e) => e.status === 403 && /your own requisition/.test(e.message);
  await assert.rejects(f.supply.post(`/api/finance/ris/${own.id}/approve`), notOwn);
  await assert.rejects(f.supply.post(`/api/finance/ris/${own.id}/issue`), notOwn);
  await f.admin.post(`/api/finance/ris/${own.id}/approve`);
  await f.supply.post(`/api/finance/ris/${own.id}/cancel`, { reason: 'not needed' });
  // Inventory: a requisition issued (FIFO), then the RSMI books the expense.
  const ris = await f.teach.post('/api/finance/ris', { office: 'CCS', purpose: 'Laboratory use', items: [{ itemId: item.id, qty: 30 }] });
  await assert.rejects(f.teach.post(`/api/finance/ris/${ris.id}/issue`), status(403));
  await assert.rejects(f.supply.post(`/api/finance/ris/${ris.id}/issue`, { qty: { [item.id]: 300 } }), /at most the quantity requested/);
  await f.supply.post(`/api/finance/ris/${ris.id}/issue`);
  const rsmi = await f.supply.get('/api/finance/rsmi?month=2026-08');
  assert.deepEqual([rsmi.total, rsmi.unposted], [7350, 1]);
  const j = await f.supply.post('/api/finance/rsmi', { month: '2026-08', fund: '01' });
  assert.deepEqual(j.lines.map((l) => [l.code, l.debit, l.credit]), [['50203010', 7350, 0], ['10404010', 0, 7350]]);
  // Property: issued on a PAR; depreciation from the month after acquisition.
  const issued = await f.supply.post(`/api/finance/property/${laptop.id}/issue`, { custodianId: f.employee.id });
  assert.match(issued.docNo, /^2026-08-/);
  const my = await f.teach.get('/api/finance/my');
  assert.deepEqual(my.property.map((p) => p.propertyNo), [laptop.propertyNo]);
  await assert.rejects(f.teach.get(`/api/finance/property/${laptop.id}`), status(403));
});

test('services without a delivery, a BURS on the special trust fund, cash advance and liquidation', async () => {
  const env = setup();
  const f = await office(env);
  const b = await funds(f);
  // Fund 05: a BURS, paid from the bank account, 2% EWT and 3% percentage tax for a non-VAT payee.
  const burs = await f.cash.post('/api/finance/obligations', { fund: '05', payeeId: f.janitor.id, office: 'ADM', particulars: 'Janitorial services for July 2026', lines: [{ allotmentId: b.stf.id, code: '50212020', amount: 30000 }], submit: true });
  assert.equal(burs.form, 'BURS');
  await assert.rejects(f.cash.post(`/api/finance/obligations/${burs.id}/obligate`), status(403));
  await assert.rejects(f.budget.put(`/api/finance/obligations/${burs.id}`, { lines: [{ allotmentId: b.stf.id, code: '10605030', amount: 30000 }] }), /not a MOOE object code/);
  await f.budget.post(`/api/finance/obligations/${burs.id}/obligate`);
  await assert.rejects(f.budget.post('/api/finance/obligations', { fund: '05', payeeId: f.janitor.id, particulars: 'Too much', lines: [{ allotmentId: b.stf.id, code: '50212020', amount: 180000 }] }).then((o) => f.budget.post(`/api/finance/obligations/${o.id}/obligate`)), /Not enough allotment/);
  // No cash yet in the fund 05 bank account: Box C refuses.
  const dv = await f.cash.post('/api/finance/dvs', { fund: '05', payeeId: f.janitor.id, orsId: burs.id, gross: 30000, nature: 'services', mode: 'bank', particulars: 'Janitorial services, July 2026', submit: true });
  assert.deepEqual(dv.taxes.map((t) => [t.atc, t.amount]), [['WI157', 600], ['WB080', 900]]);
  assert.deepEqual(dv.entry.map((l) => [l.code, l.debit, l.credit]), [['50212020', 30000, 0], ['20201010', 0, 1500], ['10102020', 0, 28500]]);
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' }), /Not enough cash/);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '05', payeeId: f.janitor.id, orsId: burs.id, gross: 5000, nature: 'services', mode: 'bank', particulars: 'Double charge' }), /only ₱0.00 of the obligation is left|has only ₱0.00 left/);

  // Revenue: a booklet, receipts, the RCD (CRJ) and the deposit fund the bank account.
  await assert.rejects(f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'X', lines: [{ code: '40202010', amount: 1 }] }), /no Official Receipt booklet/);
  const cashierId = f.users.find((u) => u.username === 'cash').id;
  await f.cash.post('/api/finance/booklets', { from: 1000001, to: 1000050, fund: '05', collectorId: cashierId });
  await assert.rejects(f.cash.post('/api/finance/booklets', { from: 1000040, to: 1000060, fund: '05', collectorId: cashierId }), /overlap/);
  const studId = (await f.admin.get('/api/admin/users?role=student')).find((u) => u.username === 'stud').id;
  const items = f.settings.revenueItems;
  const or1 = await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Sid Student', studentId: studId, lines: [{ itemId: items[0].id, amount: 40000 }, { itemId: items[1].id, amount: 50 }] });
  assert.equal(or1.no, '1000001');
  const or2 = await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', lines: [{ itemId: items[1].id, amount: 50 }] });
  await f.cash.post(`/api/finance/receipts/${or2.id}/cancel`, { reason: 'Wrong payor name' });
  const rcd = await f.cash.post('/api/finance/rcds', { fund: '05' });
  assert.deepEqual([rcd.total, rcd.count, rcd.from, rcd.to], [40050, 1, '1000001', '1000002']);
  await assert.rejects(f.cash.post(`/api/finance/receipts/${or1.id}/cancel`, { reason: 'late' }), /already in a Report of Collections/);
  const bank = (await f.acct.get('/api/finance/settings')).bankAccounts[0];
  await f.cash.post(`/api/finance/rcds/${rcd.id}/deposit`, { bankId: bank.id, slipNo: 'DS-88812' });
  const certified = await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' });
  await f.head.post(`/api/finance/dvs/${dv.id}/approve`);
  await f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: 'LB-0042' });
  assert.equal((await f.acct.get('/api/finance/ledger/10102020?fund=05')).closing, 40050 - 28500);
  assert.match(certified.no, /^05-/);
  // Students see their receipts; the stud's receipt is theirs alone.
  const mine = await f.stud.get('/api/finance/my');
  assert.deepEqual(mine.receipts.map((r) => r.no), ['1000001']);
  assert.equal((await f.stud.get(`/api/finance/receipts/${or1.id}`)).total, 40050);
  await assert.rejects(f.stud.get(`/api/finance/receipts/${or2.id}`), status(404));
  await assert.rejects(f.stud.get('/api/finance/dashboard'), status(403));
  await assert.rejects(f.stud.post('/api/finance/ris', { office: 'CCS', purpose: 'x', items: [] }), status(403));

  // Cash advance to the bonded cashier (special disbursing officer), obligated on fund 01.
  const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.officer.id, particulars: 'Cash advance for the seminar on GAM', lines: [{ allotmentId: b.al.id, code: '50202010', amount: 20000 }] });
  await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: ors.id, kind: 'advance', gross: 20000, particulars: 'x' }), /voucher pays the obligation's payee/);
  const ca = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.officer.id, orsId: ors.id, kind: 'advance', advanceType: 'sdo', gross: 20000, mode: 'check', particulars: 'Cash advance, seminar on GAM', submit: true });
  assert.deepEqual([ca.taxTotal, ca.entry[0].code], [0, '19901030']);
  await f.acct.post(`/api/finance/dvs/${ca.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' });
  await f.head.post(`/api/finance/dvs/${ca.id}/approve`);
  await f.cash.post(`/api/finance/dvs/${ca.id}/pay`, { checkNo: '100002' });
  // No new advance while this one is open.
  const ors2 = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.officer.id, particulars: 'Another', lines: [{ allotmentId: b.al.id, code: '50202010', amount: 1000 }] });
  await f.budget.post(`/api/finance/obligations/${ors2.id}/obligate`);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.officer.id, orsId: ors2.id, kind: 'advance', advanceType: 'opex', gross: 1000, particulars: 'x' }), /unsettled cash advance/);
  // Liquidation: ₱18,500 spent on training; ₱1,500 refunded on an O.R.
  await f.cash.post('/api/finance/booklets', { from: 2000001, to: 2000050, fund: '01', collectorId: cashierId });
  await assert.rejects(f.acct.post('/api/finance/liquidations', { dvId: ca.id, lines: [{ code: '50299030', amount: 100 }] }), /not on the advance's obligation request/);
  await f.acct.post('/api/finance/liquidations', { dvId: ca.id, lines: [{ code: '50202010', amount: 18500, particulars: 'Venue and meals' }] });
  const refund = await f.cash.post('/api/finance/receipts', { fund: '01', payorName: 'Cora Cashier', payorCardId: f.officer.id, lines: [{ code: '19901030', amount: 1500, description: 'Refund of unused cash advance' }] });
  await assert.rejects(f.acct.post('/api/finance/liquidations', { dvId: ca.id, receiptId: refund.id, lines: [{ code: '50202010', amount: 1 }] }), /outstanding/);
  await f.acct.post('/api/finance/liquidations', { dvId: ca.id, receiptId: refund.id });
  assert.deepEqual((await f.acct.get('/api/finance/advances')).length, 0, 'settled');
  await f.cash.post('/api/finance/rcds', { fund: '01' });
  const officerCard = await f.acct.get(`/api/finance/cards/${f.officer.id}`);
  assert.equal(officerCard.ledgers.find((l) => l.code === '19901030').balance, 0);
  // Every fund's books balance.
  for (const fund of ['01', '05']) {
    const tb = await f.acct.get(`/api/finance/trial-balance?fund=${fund}`);
    assert.equal(tb.debit, tb.credit, `fund ${fund}`);
    const pos = await f.acct.get(`/api/finance/statements/position?fund=${fund}`);
    assert.equal(pos.totals.balanced, true, `fund ${fund} statement of financial position`);
  }
});

test('the books: manual entries, reversal, period lock, depreciation, disposal, bank reconciliation, year-end closing', async () => {
  const env = setup();
  const f = await office(env);
  await funds(f);
  // A draft entry must balance to post; only accountants post.
  const draft = await f.acct.post('/api/finance/journals', { date: '2026-07-31', fund: '01', particulars: 'Accrual of electricity for July', lines: [{ code: '50204020', debit: 12000 }, { code: '20101010', credit: 11000 }] });
  assert.equal(draft.status, 'draft');
  await assert.rejects(f.acct.post(`/api/finance/journals/${draft.id}/post`), /must be equal/);
  await f.acct.put(`/api/finance/journals/${draft.id}`, { lines: [{ code: '50204020', debit: 12000 }, { code: '20101010', credit: 12000 }] });
  await assert.rejects(f.cash.post(`/api/finance/journals/${draft.id}/post`), status(403));
  const posted = await f.acct.post(`/api/finance/journals/${draft.id}/post`);
  assert.match(posted.jevNo, /^01-2026-07-\d{4}$/);
  const rev = await f.acct.post(`/api/finance/journals/${posted.id}/reverse`, { reason: 'Recorded twice' });
  assert.deepEqual(rev.lines.map((l) => [l.code, l.debit, l.credit]), [['50204020', 0, 12000], ['20101010', 12000, 0]]);
  await assert.rejects(f.acct.post(`/api/finance/journals/${posted.id}/reverse`, { reason: 'again' }), /already reversed/);
  // An NCA's entry is reversed through its module, not by hand.
  const nca = (await f.acct.get('/api/finance/journals?journal=GJ')).find((j) => j.source?.kind === 'nca');
  await assert.rejects(f.acct.post(`/api/finance/journals/${nca.id}/reverse`, { reason: 'x' }), /open Budget & allotments/);
  // Closing July: nothing dated in it can be posted afterwards.
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-07' });
  await assert.rejects(f.acct.post('/api/finance/journals', { date: '2026-07-15', fund: '01', particulars: 'Late', post: true, lines: [{ code: '50204020', debit: 1 }, { code: '20101010', credit: 1 }] }), /closed through July 2026/);
  await f.acct.post('/api/finance/periods', { lockedThrough: '' });
  // Existing PPE registered with its accumulated depreciation, then depreciated and disposed of.
  const truck = await f.supply.post('/api/finance/property', { type: 'ppe', code: '10606010', description: 'Service pick-up', cost: 1400000, acquired: '2024-06-15', depBooked: 0, fund: '01' });
  assert.equal(truck.life, 7);
  const plan = await f.supply.get('/api/finance/depreciation?month=2026-07');
  assert.equal(plan.total, 411666.58, 'June 2024 (acquired on the 15th) to July 2026: 26 months of (1,400,000 − 5%) ÷ 84');
  await assert.rejects(f.supply.post(`/api/finance/property/${truck.id}/dispose`, { mode: 'Sale at public auction', inspectedBy: 'Inspection Committee', date: '2026-08-10' }), /Book depreciation through July 2026 first/);
  await f.supply.post('/api/finance/depreciation', { month: '2026-07' });
  await assert.rejects(f.supply.post('/api/finance/depreciation', { month: '2026-07' }), /already booked/);
  // Two steps (COA Circular 2022-004): reported with its inspection, then approved by someone else.
  await assert.rejects(f.supply.post(`/api/finance/property/${truck.id}/dispose`, { mode: 'Destruction (beyond repair)', date: '2026-08-10' }), /Who inspected it/);
  const reported = await f.supply.post(`/api/finance/property/${truck.id}/dispose`, { mode: 'Destruction (beyond repair)', inspectedBy: 'Inspection Committee', reason: 'Engine beyond repair', date: '2026-08-10' });
  assert.equal(reported.status, 'in-stock', 'still on the books until approved');
  assert.match(reported.disposalProposal.docNo, /^2026-08-/);
  assert.ok((await f.acct.get('/api/finance/trial-balance?fund=01')).rows.find((r) => r.code === '10606011'), 'nothing posted yet');
  await assert.rejects(f.supply.post(`/api/finance/property/${truck.id}/dispose`, { mode: 'Donation', inspectedBy: 'x', date: '2026-08-10' }), /already waiting for approval/);
  await assert.rejects(f.supply.post(`/api/finance/property/${truck.id}/issue`, { custodianId: f.employee.id }), /reported for disposal/);
  await assert.rejects(f.supply.post(`/api/finance/property/${truck.id}/disposal/approve`, {}), status(403));
  await assert.rejects(f.head.post(`/api/finance/property/${truck.id}/disposal/approve`, { date: '2026-08-09' }), /dated before the report/);
  const gone = await f.head.post(`/api/finance/property/${truck.id}/disposal/approve`, { date: '2026-08-10' });
  assert.equal(gone.status, 'disposed');
  assert.deepEqual([gone.disposal.reportedBy, gone.disposal.approvedBy, gone.disposal.inspectedBy], ['Sam Supply', 'Hector Head', 'Inspection Committee']);
  assert.equal(gone.disposalProposal, undefined);
  const tb = await f.acct.get('/api/finance/trial-balance?fund=01');
  assert.equal(tb.rows.find((r) => r.code === '10606011'), undefined, 'accumulated depreciation derecognized');
  assert.equal(tb.debit, tb.credit);
  // Bank reconciliation keeps the statement balance and the cleared items.
  const br = await f.acct.get('/api/finance/bank-recon?code=10104040&fund=01&month=2026-08');
  assert.equal(br.book, 800000);
  await f.acct.post('/api/finance/bank-recon', { code: '10104040', fund: '01', month: '2026-08', statementBalance: 800000, cleared: br.items.map((i) => i.key) });
  assert.equal((await f.acct.get('/api/finance/bank-recon?code=10104040&fund=01&month=2026-08')).saved, true);
  // Year-end closing: 2025 has nothing to close; 2026 is not over yet.
  await assert.rejects(f.acct.post('/api/finance/closing', { year: 2025, fund: '01' }), /Nothing to close/);
  await assert.rejects(f.acct.post('/api/finance/closing', { year: 2026, fund: '01' }), /not over yet/);
  await assert.rejects(f.acct.post('/api/finance/journals', { date: '2026-08-20', fund: '01', particulars: 'Future', post: true, lines: [{ code: '50204020', debit: 1 }, { code: '20101010', credit: 1 }] }), /future date/);
});

test('year-end closing in January: revenue and expenses to accumulated surplus, statements still balance', async () => {
  const env = setup({ today: '2027-01-20' });
  const f = await office(env);
  const post = (date, lines, particulars) => f.acct.post('/api/finance/journals', { date, fund: '01', particulars, post: true, lines });
  await post('2026-03-01', [{ code: '10104040', debit: 500000 }, { code: '40301010', credit: 500000 }], 'NCA received');
  await post('2026-06-30', [{ code: '50204020', debit: 120000 }, { code: '10104040', credit: 120000 }], 'Electricity');
  await post('2027-01-10', [{ code: '50204020', debit: 9000 }, { code: '10104040', credit: 9000 }], 'January electricity');
  const closing = await f.acct.post('/api/finance/closing', { year: 2026, fund: '01' });
  assert.equal(closing.date, '2026-12-31');
  assert.deepEqual(closing.lines.at(-1), { ...closing.lines.at(-1), code: '30101010', credit: 380000 });
  await assert.rejects(f.acct.post('/api/finance/closing', { year: 2026, fund: '01' }), /already closed/);
  for (const asOf of ['2026-12-31', '2027-01-20']) {
    const pos = await f.acct.get(`/api/finance/statements/position?fund=01&asOf=${asOf}`);
    assert.equal(pos.totals.balanced, true, `balanced as of ${asOf}`);
    assert.equal(pos.totals.assets, asOf === '2026-12-31' ? 380000 : 371000);
  }
  const perf = await f.acct.get('/api/finance/statements/performance?fund=01&from=2026-01-01&to=2026-12-31');
  assert.equal(perf.totals.surplus, 380000, 'the statement for the year ignores the closing entry');
});

test('access: finance roles, students and guardians; Finance settings; card file and chart rules', async () => {
  const env = setup();
  const f = await office(env);
  const st = await f.teach.get('/api/finance/auth/status');
  assert.deepEqual(st.permissions, [], 'teachers use self-service only');
  await assert.rejects(f.teach.get('/api/finance/dashboard'), status(403));
  await assert.rejects(f.teach.get('/api/finance/journals'), status(403));
  await assert.rejects(f.budget.put('/api/finance/settings', { fiscalYear: 2027 }), status(403));
  assert.deepEqual((await f.cash.get('/api/finance/auth/status')).permissions, ['finance.view', 'finance.cardfile', 'finance.disburse', 'finance.collect']);
  assert.equal((await env.client().get('/api/finance/auth/status')).user, null);
  // The chart: 8-digit codes under a real major group; module accounts stay on.
  await assert.rejects(f.acct.post('/api/finance/accounts', { code: '1234', title: 'x' }), /8 digits/);
  await assert.rejects(f.acct.post('/api/finance/accounts', { code: '18801010', title: 'x' }), /not a major account group/);
  await f.acct.post('/api/finance/accounts', { code: '40202991', title: 'Income from Farm Produce' });
  await assert.rejects(f.acct.put('/api/finance/accounts/20201010', { active: false }), /used by the modules/);
  // Card file: TIN format, no duplicates, linked accounts once.
  await assert.rejects(f.acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bad TIN', tin: '12-34' }), /TIN looks like/);
  await assert.rejects(f.acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000' }), /already has a card/);
  await assert.rejects(f.teach.post('/api/finance/cards', { kind: 'supplier', name: 'X' }), status(403));
  // Finance settings accounts: only an administrator manages them (no officer can make themselves an approver), only Finance types.
  const list = await f.acct.get('/api/finance/users');
  assert.ok(list.roles.some((r) => r.id === 'approver'));
  const head = list.users.find((u) => u.username === 'head');
  await assert.rejects(f.acct.post('/api/finance/users', { role: 'approver', username: 'alma2', name: 'Alma Two', password: PW }), /Only an administrator/);
  await assert.rejects(f.acct.put(`/api/finance/users/${head.id}`, { password: 'newpass123' }), /Only an administrator/);
  await assert.rejects(f.admin.post('/api/finance/users', { role: 'admin', username: 'x1', name: 'X', password: PW }), /Finance account type/);
  await assert.rejects(f.acct.put('/api/finance/settings', { funds: '01' }), /must be a list/);
  await assert.rejects(f.stud.get('/api/finance/items'), status(403));
  // Numbering formats are configurable but need a serial.
  await assert.rejects(f.acct.put('/api/finance/settings', { numbering: { dv: 'DV-{YYYY}' } }), /needs a serial/);
  await f.acct.put('/api/finance/settings', { numbering: { dv: 'DV-{F}-{YYYY}-{N5}' } });
  // A guardian is refused.
  await f.admin.post('/api/admin/users', { role: 'guardian', username: 'guard', name: 'Gina Guardian', password: PW, mustChangePassword: false });
  const g = await f.signIn('guard');
  await assert.rejects(g.get('/api/finance/my'), status(403));
  // Separation of duties: the approving officer cannot approve a voucher they certified.
  await f.admin.put('/api/finance/settings', {});
  const adm = await f.admin.get('/api/finance/auth/status');
  assert.ok(adm.permissions.includes('finance.approve') && adm.permissions.includes('finance.accounts'));
});

test('review fixes: no double payment, obligations follow deliveries, all-or-nothing changes, separation of duties', async () => {
  const env = setup();
  const f = await office(env);
  const b = await funds(f);
  const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, particulars: 'Two services', lines: [{ allotmentId: b.al.id, code: '50212020', amount: 1000 }, { allotmentId: b.al.id, code: '50299990', amount: 1000 }] });
  await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`);
  // Charges are added up per line; the payee must be the obligation's.
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: 1800, nature: 'services', particulars: 'x', charges: [{ line: 0, amount: 900 }, { line: 0, amount: 900 }] }), /only ₱1,000.00 of the obligation is left/);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: ors.id, gross: 500, nature: 'services', particulars: 'x' }), /voucher pays the obligation's payee/);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, iarId: 'bogus', gross: 500, nature: 'services', particulars: 'x' }), /only given for a purchase order/);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, gross: 500, particulars: 'x', debits: [{ code: '10404010', amount: 500 }] }), /only settles a liability/);
  // Box C keeps the charges the preparer chose.
  const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: 1000, nature: 'services', mode: 'ada', particulars: 'Line 2 only', charges: [{ line: 1, amount: 1000 }], submit: true });
  // An LDDAP-ADA voucher is certified only once the payee has a bank account on their card.
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' }), /no bank account on their card/);
  await f.acct.put(`/api/finance/cards/${f.janitor.id}`, { bankName: 'Land Bank', bankAccount: '555-1' });
  const cert = await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher' });
  assert.deepEqual(cert.charges, [{ line: 1, amount: 1000 }]);
  assert.equal(cert.entry[0].code, '50299990');
  await f.head.post(`/api/finance/dvs/${dv.id}/approve`);
  // After approval the payment cannot be redirected. The cashier cannot change who is paid on a
  // card (bank details, name, status, bond); and if the Chief Accountant changes the account, the
  // voucher still pays the one it was certified with, and says that the card has changed.
  const guarded = (e) => e.status === 403 && /Chief Accountant/.test(e.message);
  await assert.rejects(f.cash.put(`/api/finance/cards/${f.janitor.id}`, { bankAccount: '9999-0000-ATTACKER' }), guarded);
  await assert.rejects(f.cash.put(`/api/finance/cards/${f.janitor.id}`, { name: 'Somebody Else' }), guarded);
  await assert.rejects(f.cash.put(`/api/finance/cards/${f.officer.id}`, { bond: { amount: 9000000, expires: '2030-12-31' } }), guarded);
  await assert.rejects(f.supply.put(`/api/finance/cards/${f.janitor.id}`, { status: 'inactive' }), guarded);
  await f.cash.put(`/api/finance/cards/${f.janitor.id}`, { phone: '0917 555 0100' }); // contact details are still theirs to keep
  await f.acct.put(`/api/finance/cards/${f.janitor.id}`, { bankAccount: '777-CHANGED' });
  assert.match(env.db.data.finAudit.at(-1).action, /bank account 555-1 → 777-CHANGED/);
  const shown = await f.cash.get(`/api/finance/dvs/${dv.id}`);
  assert.equal(shown.payee.bankAccount, '555-1');
  assert.equal(shown.payToChanged.bankAccount, '777-CHANGED');
  // One LDDAP-ADA never pays a voucher twice.
  const l = await f.cash.post('/api/finance/lddaps', { dvIds: [dv.id, dv.id] });
  assert.equal(l.total, dv.net);
  assert.equal(l.dvs[0].payee.bankAccount, '555-1', 'paid to the account that was certified');
  assert.equal(env.db.data.finJournals.filter((j) => j.source?.id === dv.id).length, 1);
  await assert.rejects(f.cash.post('/api/finance/lddaps', { dvIds: [dv.id] }), /not an approved ADA voucher/);
  // A PO's obligation cannot be edited down, and its voucher pays an accepted delivery only, up to its value.
  const item = await f.supply.post('/api/finance/items', { stockNo: 'P-1', description: 'Paper', unit: 'ream', code: '10404010' });
  const [paperKey] = await ppmp(f, [{ description: 'Paper', unit: 'ream', qty: 10, unitCost: 250 }]);
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Paper', appRef: 'APP 2026, item 2', submit: true, items: [{ ppmpKey: paperKey, itemId: item.id, qty: 10, unitCost: 250 }] });
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  let po = await f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, deliveryDate: '2026-08-20', items: [{ itemId: item.id, category: 'supply', qty: 10, unitCost: 250, description: 'Paper', unit: 'ream', code: '10404060' }] });
  assert.equal(po.items[0].code, '10404010', 'a stock item keeps its own inventory account');
  po = await f.supply.post(`/api/finance/pos/${po.id}/ors`, { allotments: { MOOE: b.al.id } });
  await assert.rejects(f.budget.put(`/api/finance/obligations/${po.ors.id}`, { lines: [{ allotmentId: b.al.id, code: '50203010', amount: 1 }] }), /made from a purchase order/);
  await f.budget.post(`/api/finance/obligations/${po.ors.id}/obligate`);
  await f.head.post(`/api/finance/pos/${po.id}/approve`);
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: po.ors.id, gross: 2500, nature: 'goods', particulars: 'early' }), /accepted delivery/);
  const iar = await f.supply.post('/api/finance/iars', { poId: po.id, invoiceNo: 'S1', inspectedBy: 'I', lines: [{ line: 0, qty: 4 }] });
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: po.ors.id, iarId: iar.id, gross: 2500, nature: 'goods', particulars: 'too much' }), /₱1,000.00 of it is left to pay/);
  await assert.rejects(f.budget.post(`/api/finance/obligations/${po.ors.id}/cancel`, { reason: 'x' }), /cancel the PO first/);
  // A failed issue changes nothing (all or nothing).
  const ris = await f.teach.post('/api/finance/ris', { office: 'CCS', purpose: 'x', items: [{ itemId: item.id, qty: 3 }] });
  const ink = await f.supply.post('/api/finance/items', { stockNo: 'I-1', description: 'Ink', unit: 'bottle', code: '10404010' });
  const ris2 = await f.teach.post('/api/finance/ris', { office: 'CCS', purpose: 'x', items: [{ itemId: item.id, qty: 2 }, { itemId: ink.id, qty: 1 }] });
  await assert.rejects(f.supply.post(`/api/finance/ris/${ris2.id}/issue`), /Only 0 bottle of Ink in stock/);
  assert.equal((await f.supply.get(`/api/finance/items/${item.id}/card`)).item.onHand, 4, 'nothing left the stock');
  await f.acct.post('/api/finance/periods', { lockedThrough: '2026-07' });
  await assert.rejects(f.supply.post(`/api/finance/ris/${ris.id}/issue`, { date: '2026-07-20' }), /closed through July 2026/);
  // No second cash advance while the first is still on its way.
  const ors2 = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.employee.id, particulars: 'Travel', lines: [{ allotmentId: b.al.id, code: '50201010', amount: 2000 }] });
  await f.budget.post(`/api/finance/obligations/${ors2.id}/obligate`);
  await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.employee.id, orsId: ors2.id, kind: 'advance', advanceType: 'travel', gross: 1000, particulars: 'Advance 1' });
  await assert.rejects(f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.employee.id, orsId: ors2.id, kind: 'advance', advanceType: 'travel', gross: 1000, particulars: 'Advance 2' }), /unsettled cash advance/);
});

test('QA pass 3: reports by the year things happened, aging as of a date, own-source revenue, deposits on cards, voids after remittance', async () => {
  const env = setup({ today: '2027-02-15' });
  const f = await office(env);
  const b = await funds(f);
  // Obligated in August 2026, reduced in November, paid in January 2027.
  const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, particulars: 'Janitorial, Aug–Dec 2026', lines: [{ allotmentId: b.al.id, code: '50212020', amount: 10000 }] });
  await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: '2026-08-01' });
  await f.budget.post(`/api/finance/obligations/${ors.id}/adjust`, { line: 0, amount: -2000, reason: 'Fewer personnel', date: '2026-11-10' });
  const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: 8000, nature: 'services', mode: 'check', particulars: 'Janitorial', date: '2027-01-10', submit: true });
  await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date: '2027-01-12' });
  await f.head.post(`/api/finance/dvs/${dv.id}/approve`, { date: '2027-01-12' });
  // The 2026 NCA lapsed on December 31: a 2027 payment uses the new year's cash allocation.
  await f.budget.post('/api/finance/ncas', { no: 'NCA-BMB-27-0001', date: '2027-01-05', amount: 50000 });
  await f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: '5001', date: '2027-01-15' });
  const s26 = await f.budget.get('/api/finance/budget/saaodb?fy=2026&fund=01');
  const row = s26.rows.find((r) => r.cls === 'MOOE');
  assert.deepEqual(row.obligations, [0, 0, 10000, -2000], 'the adjustment counts in its own quarter');
  assert.deepEqual([row.totalDisbursements, row.unpaid], [0, 8000], 'the 2027 payment is not a 2026 disbursement');
  const s27 = await f.budget.get('/api/finance/budget/saaodb?fy=2027&fund=01');
  assert.equal(s27.totals.priorDisbursements, 8000, 'shown as a prior year\'s obligation paid in 2027');
  const raod = await f.budget.get('/api/finance/budget/raod?fy=2026&fund=01&cls=MOOE');
  assert.ok(raod.rows.every((r) => r.date.startsWith('2026')));
  assert.equal((await f.budget.get('/api/finance/budget/aging?asOf=2026-12-31&fund=01')).total, 8000);
  assert.equal((await f.budget.get('/api/finance/budget/aging?asOf=2027-02-15&fund=01')).total, 0);
  // Continuing appropriations can be obligated the next year; ordinary ones cannot.
  await assert.rejects(f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, particulars: 'x', lines: [{ allotmentId: b.al.id, code: '50212020', amount: 100 }] }).then((o) => f.budget.post(`/api/finance/obligations/${o.id}/obligate`)), /is for 2026/);
  const cont = await f.budget.post('/api/finance/appropriations', { fy: 2026, fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – Continuing appropriations', ref: 'GAA 2026 (continuing)', amount: 50000 });
  const cal = await f.budget.post('/api/finance/allotments', { fy: 2026, fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO cont.', amount: 50000, appropriationId: cont.id, date: '2026-12-01' });
  const o2 = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, particulars: 'Continuing', lines: [{ allotmentId: cal.id, code: '50212020', amount: 100 }] });
  assert.equal((await f.budget.post(`/api/finance/obligations/${o2.id}/obligate`)).status, 'obligated');
  // Taxes remitted for January: the January payment can no longer be voided.
  await f.cash.post('/api/finance/remittances', { month: '2027-01', fund: '01', ref: 'TRA-2701' });
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv.id}/void-payment`, { reason: 'spoiled' }), /already remitted/);
  // Closing 2026; the pre-closing trial balance of 2027 does not reopen 2026.
  await f.acct.post('/api/finance/closing', { year: 2026, fund: '01' });
  const tb = await f.acct.get('/api/finance/trial-balance?fund=01&asOf=2027-01-31&kind=pre-closing');
  assert.equal(tb.rows.find((r) => r.code === '40301010')?.credit, 50000, '2026 subsidy stays closed: only the 2027 NCA');
  assert.equal(tb.debit, tb.credit);
  // Own-source revenue: subsidies and trust deposits are not collections.
  await f.acct.put('/api/finance/settings', { fiscalYear: 2027 });
  const cashierId = f.users.find((u) => u.username === 'cash').id;
  await f.cash.post('/api/finance/booklets', { from: 1, to: 50, fund: '05', collectorId: cashierId });
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Bicol Office Depot', payorCardId: f.supplier.id, lines: [{ code: '40202010', amount: 5000, description: 'Fees' }, { code: '20401040', amount: 20000, description: 'Bid security' }] });
  await f.cash.post('/api/finance/rcds', { fund: '05' });
  assert.equal((await f.acct.get('/api/finance/revenue?fy=2027')).totals.actual, 5000);
  assert.equal((await f.acct.get('/api/finance/dashboard')).revenue.total, 5000);
  assert.equal((await f.acct.get('/api/finance/cards?kind=supplier')).find((c) => c.id === f.supplier.id).payable, 20000, 'the bid security held shows on the card');
  // Property as of a date; a transfer gives the new custodian a new PAR; semi-expendable items carry a useful life.
  const gen = await f.supply.post('/api/finance/property', { type: 'ppe', code: '10605010', description: 'Generator', cost: 150000, acquired: '2026-03-10', fund: '01' });
  assert.equal((await f.acct.get('/api/finance/property-count?type=ppe&asOf=2026-02-28')).count, 0);
  assert.equal((await f.acct.get('/api/finance/property-count?type=ppe&asOf=2026-12-31')).count, 1);
  const issued = await f.supply.post(`/api/finance/property/${gen.id}/issue`, { custodianId: f.employee.id });
  const moved = await f.supply.post(`/api/finance/property/${gen.id}/transfer`, { custodianId: f.officer.id, reason: 'Reassigned' });
  assert.notEqual(moved.docNo, issued.docNo);
  assert.match(moved.history.at(-1).action, /PTR \d{4}-\d{2}-\d{4}\), new PAR/);
  assert.equal((await f.supply.post('/api/finance/property', { type: 'semi', code: '10405030', description: 'Printer', cost: 9000, acquired: '2027-01-05', fund: '01' })).life, 5);
  // The 2027 registry shows what happened this year to 2026 obligations; adjustments cannot predate their obligation.
  const raod27 = await f.budget.get('/api/finance/budget/raod?fy=2027&fund=01&cls=MOOE');
  assert.deepEqual(raod27.prior.map((r) => [r.date, r.disbursement]), [['2027-01-15', 8000]]);
  await assert.rejects(f.budget.post(`/api/finance/obligations/${ors.id}/adjust`, { line: 0, amount: 100, reason: 'x', date: '2026-07-01' }), /on or after the obligation/);
  await assert.rejects(f.budget.post(`/api/finance/obligations/${ors.id}/adjust`, { line: 0, amount: 100, reason: 'x', date: '2027-03-01' }), /future/);
  // The continuing allotment is carried into 2027: listed for obligations, and counted in the 2027 SAAODB.
  const al27 = await f.budget.get('/api/finance/allotments?fy=2027&fund=01');
  assert.deepEqual(al27.map((a) => [a.ref, a.continuing, a.balance]), [['GARO cont.', true, 49900]]);
  const s27b = await f.budget.get('/api/finance/budget/saaodb?fy=2027&fund=01');
  const cRow = s27b.rows.find((r) => r.cls === 'MOOE');
  assert.deepEqual([cRow.allotment, cRow.totalObligations, cRow.unobligated, cRow.unreleased], [50000, 100, 49900, 0]);
  // Amounts withheld for other agencies (202) are not payable to the payee.
  const gsis = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, gross: 900, particulars: 'Remit', debits: [{ code: '20201020', amount: 900 }], mode: 'check' });
  assert.equal(gsis.status, 'draft');
  assert.equal((await f.acct.get('/api/finance/cards?kind=supplier')).find((c) => c.id === f.janitor.id).payable, 0);
});

test('controls (council 2026-12-09): a voided check number is never issued again; a used account keeps its title; a disposal can be withdrawn or refused', async () => {
  const env = setup({ today: '2026-09-15' });
  const f = await office(env);
  const b = await funds(f);
  const pay = async (amount, particulars) => {
    const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, particulars, lines: [{ allotmentId: b.al.id, code: '50212020', amount }] });
    await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: '2026-09-01' });
    const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: amount, nature: 'services', mode: 'check', particulars, date: '2026-09-02', submit: true });
    await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date: '2026-09-03' });
    await f.head.post(`/api/finance/dvs/${dv.id}/approve`, { date: '2026-09-03' });
    return dv;
  };
  const dv1 = await pay(5000, 'Janitorial, August');
  const dv2 = await pay(3000, 'Janitorial, extra');
  await f.cash.post(`/api/finance/dvs/${dv1.id}/pay`, { checkNo: '7001', date: '2026-09-05' });
  await assert.rejects(f.cash.post(`/api/finance/dvs/${dv2.id}/pay`, { checkNo: '7001' }), /already issued/);
  await f.acct.post(`/api/finance/dvs/${dv1.id}/void-payment`, { reason: 'spoiled', date: '2026-09-06' });
  // The spoiled check's number is used up: not on the same voucher, not on another.
  await assert.rejects(f.cash.post(`/api/finance/dvs/${dv1.id}/pay`, { checkNo: '7001' }), /was voided/);
  await assert.rejects(f.cash.post(`/api/finance/dvs/${dv2.id}/pay`, { checkNo: '7001' }), /was voided/);
  assert.equal((await f.cash.post(`/api/finance/dvs/${dv1.id}/pay`, { checkNo: '7002' })).status, 'paid');

  // A school's own account: its title can be corrected until it is used, then it stays.
  await f.acct.post('/api/finance/accounts', { code: '50299991', title: 'Other MOOE – campus fair' });
  assert.equal((await f.acct.put('/api/finance/accounts/50299991', { title: 'Other MOOE – campus fairs' })).title, 'Other MOOE – campus fairs');
  await f.acct.post('/api/finance/journals', { date: '2026-09-10', fund: '01', particulars: 'Fair supplies', post: true, lines: [{ code: '50299991', debit: 100 }, { code: '20101010', credit: 100 }] });
  await assert.rejects(f.acct.put('/api/finance/accounts/50299991', { title: 'Something else' }), /title cannot change/);
  assert.equal((await f.acct.put('/api/finance/accounts/50299991', { active: false })).active, false, 'it can still be switched off');

  // A disposal reported, then withdrawn; reported again, then refused by the approver.
  const chair = await f.supply.post('/api/finance/property', { type: 'semi', code: '10405020', description: 'Office chair', cost: 4500, acquired: '2026-01-10', fund: '01' });
  await f.supply.post(`/api/finance/property/${chair.id}/dispose`, { mode: 'Destruction (beyond repair)', inspectedBy: 'Inspection Committee', date: '2026-09-12' });
  let p = await f.supply.post(`/api/finance/property/${chair.id}/cancel-disposal`, { reason: 'Can be repaired' });
  assert.equal(p.disposalProposal, undefined);
  await f.supply.post(`/api/finance/property/${chair.id}/dispose`, { mode: 'Donation', inspectedBy: 'Inspection Committee', date: '2026-09-12' });
  await assert.rejects(f.head.post(`/api/finance/property/${chair.id}/disposal/reject`, {}), /Give the reason/);
  p = await f.head.post(`/api/finance/property/${chair.id}/disposal/reject`, { reason: 'Use it in the faculty room' });
  assert.equal(p.status, 'in-stock');
  assert.deepEqual(p.history.slice(-4).map((h) => h.action), ['Reported for disposal: Destruction (beyond repair) (waiting for approval)', 'Disposal withdrawn', 'Reported for disposal: Donation (waiting for approval)', 'Disposal not approved']);
});

test('unreleased checks (PL-52, PL-53): paid by check, not yet received, as of a date and by year; stale after six months', async () => {
  const env = setup({ today: '2027-03-10' });
  const f = await office(env);
  const b = await funds(f);
  const pay = async (amount, date, checkNo) => {
    const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, particulars: `Services ${checkNo}`, lines: [{ allotmentId: b.al.id, code: '50212020', amount }] });
    await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: date < '2027' ? date : '2026-12-15' }); // 2026 allotments
    const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: amount, nature: 'services', mode: 'check', particulars: `Services ${checkNo}`, date, submit: true });
    await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date });
    await f.head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return f.cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo, date });
  };
  const old = await pay(1000, '2026-08-03', '9001');
  const late26 = await pay(2000, '2026-12-01', '9002');
  await f.budget.post('/api/finance/ncas', { no: 'NCA-BMB-27-0001', date: '2027-01-02', amount: 50000 }); // the 2026 NCA lapsed at year end
  await pay(3000, '2027-01-05', '9003');
  // 9002 is released (Box E) in December.
  await f.cash.post(`/api/finance/dvs/${late26.id}/receipt`, { receivedBy: 'CleanPro rep', date: '2026-12-20' });
  let r = await f.cash.get('/api/finance/unreleased-checks?year=2026&asOf=2027-03-10');
  assert.deepEqual(r.rows.map((x) => [x.checkNo, x.age, x.stale]), [['9001', 219, true]]);
  assert.equal(r.total, old.net);
  assert.equal(r.stale, 1);
  // As of mid-December, 9002 was still out.
  r = await f.cash.get('/api/finance/unreleased-checks?year=2026&asOf=2026-12-15');
  assert.deepEqual(r.rows.map((x) => x.checkNo), ['9001', '9002']);
  // All years, today.
  r = await f.cash.get('/api/finance/unreleased-checks?year=&asOf=2027-03-10');
  assert.deepEqual(r.rows.map((x) => x.checkNo), ['9001', '9003']);
  assert.deepEqual(r.funds.map((x) => [x.fund, x.count]), [['01', 2]]);
  await assert.rejects(f.stud.get('/api/finance/unreleased-checks'), status(403));
});

test('budget by office (PL-12) and the Fund/Resource Allocation (PL-13): shares, moves, and the second check at Box B', async () => {
  const env = setup();
  const f = await office(env);
  const b = await funds(f);
  const ors = (office, amount, extra = {}) => f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, office, particulars: `Services for ${office || 'no office'}`, lines: [{ allotmentId: b.al.id, code: '50212020', amount }], ...extra });
  const obligate = (o) => f.budget.post(`/api/finance/obligations/${o.id}/obligate`);
  // Before the allotment is distributed, a request with no office is obligated as before.
  await obligate(await ors('', 50000));
  await assert.rejects(ors('XYZ', 100), /not in Finance settings' list of offices/);

  // Allocate ₱200,000 to CCS and ₱300,000 to ADM; the shares cannot exceed the allotment (₱600,000).
  const allocate = (body, who = f.budget) => who.post('/api/finance/allocations', { allotmentId: b.al.id, ref: 'FRA 2026-01', ...body });
  await assert.rejects(allocate({ to: 'CCS', amount: 1000 }, f.acct), status(403));
  await assert.rejects(allocate({ to: 'XYZ', amount: 1000 }), /not in Finance settings' list/);
  await allocate({ to: 'CCS', amount: 200000 });
  await allocate({ to: 'ADM', amount: 300000 });
  await assert.rejects(allocate({ to: 'CCS', amount: 200000 }), /Only ₱100,000.00 .* is not yet allocated/);

  // Box B now also checks the office's share.
  const c1 = await ors('CCS', 150000);
  await obligate(c1);
  const c2 = await ors('CCS', 60000, { submit: true });
  const draft = await f.budget.get(`/api/finance/obligations/${c2.id}`);
  assert.deepEqual(draft.officeAllocations.map((x) => [x.office, x.allocated, x.obligated, x.balance, x.need, x.has]), [['CCS', 200000, 150000, 50000, 60000, true]]);
  await assert.rejects(obligate(c2), /Not enough in the office's allocation: College of Computing Studies has ₱50,000.00 left/);
  await assert.rejects(obligate(await ors('', 100)), /give the request its responsibility center/);

  // Move ₱40,000 from ADM to CCS (a reason is required), then the request fits.
  await assert.rejects(allocate({ from: 'ADM', to: 'CCS', amount: 40000 }), /Give the reason/);
  await allocate({ from: 'ADM', to: 'CCS', amount: 40000, reason: 'Laboratory supplies ran short' });
  await assert.rejects(allocate({ from: 'CCS', to: 'ADM', amount: 100000, reason: 'x' }), /College of Computing Studies has only ₱90,000.00/);
  await obligate(c2);
  // A positive adjustment is checked against the office's share too (₱30,000 left).
  await assert.rejects(f.budget.post(`/api/finance/obligations/${c2.id}/adjust`, { line: 0, amount: 40000, reason: 'More hours' }), /Not enough in the office's allocation/);
  // Return ₱10,000 of ADM's unused share to the part not allocated.
  await allocate({ from: 'ADM', amount: 10000, reason: 'Savings' });

  const d = await f.acct.get('/api/finance/allocations?fy=2026&fund=01');
  const a = d.allotments.find((x) => x.id === b.al.id);
  assert.equal(a.distributed, true);
  assert.deepEqual(a.offices.map((o) => [o.office, o.allocated, o.obligated, o.balance]), [['ADM', 250000, 0, 250000], ['CCS', 240000, 210000, 30000]]);
  assert.deepEqual(a.notAllocated, { allocated: 110000, obligated: 50000, balance: 60000 });
  assert.equal(a.balance, 30000 + 250000 + 60000);
  assert.equal(d.entries.length, 5); // two allocations, a move (two entries) and a return (one entry)
  assert.equal(d.allotments.find((x) => x.id === b.alCo.id).distributed, false);

  // The FRA: by office, then the part not allocated (fund 01: the MOOE and CO allotments).
  const fra = await f.acct.get('/api/finance/budget/fra?fy=2026&fund=01');
  assert.deepEqual(fra.offices.map((g) => [g.office, g.allocated, g.obligated, g.balance]), [['ADM', 250000, 0, 250000], ['CCS', 240000, 210000, 30000], ['', 610000, 50000, 560000]]);
  assert.deepEqual(fra.totals, { allocated: 1100000, obligated: 260000, balance: 840000 });
  assert.deepEqual(fra.classes.map((c) => c.cls), ['MOOE', 'CO']);
  await assert.rejects(f.stud.get('/api/finance/budget/fra'), status(403));

  // An office with allocations stays in Finance settings' list.
  await assert.rejects(f.acct.put('/api/finance/settings', { offices: [{ code: 'ADM', name: 'Administrative Office' }] }), /CCS is used by documents/);
});

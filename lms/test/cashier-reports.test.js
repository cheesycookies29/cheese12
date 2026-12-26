// Finance → Cash reports: the Report of Checks Issued (PL-36), the Report of ADA Issued (PL-39/41), the
// ACIC per MDS account with its locked layout switches (PL-47–PL-51), FAR No. 4 (PL-54) and the RAAF
// (PL-46); "Noted by" the head of office, frozen at certification (PL-37, PL-41, PL-46); new versions
// only with a reason; the .xlsx writer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { xlsx, colName } from '../server/xlsx.js';
import { readZip } from '../server/pdf/office-core.js';
import { docRows, docCsvRows } from '../shared/report-doc.js';

const PW = 'password123';

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('cashier', 'cash2', 'Carl Collector');
  await mk('approver', 'head', 'Hector Head');
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, cash2, head] = await Promise.all(['acct', 'budget', 'cash', 'cash2', 'head'].map(signIn));
  const s = await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Services', head: 'Mr. Ramon Dela Paz' }, { code: 'ACCT', name: 'Accounting Office', head: 'Alma Accountant, CPA' }],
    paps: [{ code: '310100100001000', name: 'Higher Education Program' }],
    bankAccounts: [{ name: 'DBP Naga – MDS', number: 'MDS-2001-77', fund: '01', code: '10104040', kind: 'mds' }, { name: 'Land Bank', number: '0000-1111-22', fund: '05', code: '10102020' }],
    signatories: { cashier: { name: 'Cora Cashier', title: 'Cashier III' }, accountant: { name: 'Alma Accountant', title: 'Chief Accountant' }, head: { name: 'Hector Head', title: 'University President' } },
    notedByOffice: 'ADM',
  });
  const card = (body) => acct.post('/api/finance/cards', body);
  const supplier = await card({ kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods', bankAccount: '1234567890', bankName: 'Land Bank' });
  const janitor = await card({ kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const ap = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  await budget.post('/api/finance/ncas', { no: 'NCA-BMB-26-0001', date: '2026-01-10', amount: 800000 });
  await budget.post('/api/finance/ncas', { no: 'NCA-BMB-26-0815', date: '2026-08-01', amount: 100000 });
  const mds = s.bankAccounts.find((b) => b.kind === 'mds');
  const lbp = s.bankAccounts.find((b) => b.fund === '05');
  // A voucher for a payee, obligated, certified and approved: ready to pay on `date`.
  const approved = async (payee, amount, date, { mode = 'check', nature = 'services', code = '50212020' } = {}) => {
    const ors = await budget.post('/api/finance/obligations', { fund: '01', payeeId: payee.id, office: 'ADM', particulars: `Services ${amount}`, lines: [{ allotmentId: al.id, code, amount }] });
    await budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date });
    const dv = await cash.post('/api/finance/dvs', { fund: '01', payeeId: payee.id, orsId: ors.id, gross: amount, nature, mode, office: 'ADM', particulars: `Payment ${amount}`, date, submit: true });
    await acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Signed originals with the paper voucher', date });
    await head.post(`/api/finance/dvs/${dv.id}/approve`, { date });
    return dv;
  };
  const check = async (amount, date, checkNo) => {
    const dv = await approved(janitor, amount, date);
    return cash.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo, date });
  };
  return { admin, acct, budget, cash, cash2, head, settings: s, supplier, janitor, al, mds, lbp, approved, check };
}

test('the .xlsx writer: a valid workbook, text never a formula, money as numbers', () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(25), 'Z');
  assert.equal(colName(26), 'AA');
  const buf = xlsx([{ name: 'Checks: issued/cancelled', rows: [[{ v: 'Report', title: true }], ['=HYPERLINK("x")', 12.5, { v: 1234.5, money: true }], [], ['a & <b>', null, { v: 'Total', bold: true }]] }]);
  const zip = readZip(buf);
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(zip.has(part), part);
  const sheet = zip.read('xl/worksheets/sheet1.xml').toString('utf8');
  assert.match(sheet, /<c r="A2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\)<\/t><\/is><\/c>/, 'text that looks like a formula stays text');
  assert.doesNotMatch(sheet, /<f>/);
  assert.match(sheet, /<c r="B2"><v>12.5<\/v><\/c><c r="C2" s="2"><v>1234.5<\/v><\/c>/);
  assert.match(sheet, /a &amp; &lt;b&gt;/);
  assert.match(zip.read('xl/workbook.xml').toString('utf8'), /<sheet name="Checks  issued cancelled"/, 'a sheet name without : / ? * [ ]');
  // The same document gives the CSV and the Excel rows.
  const doc = { title: 'T', header: [['Fund', '01'], ['Total', 5]], tables: [{ columns: [{ label: 'No.' }, { label: 'Amount', money: true }], rows: [{ cells: ['1', 5] }], foot: [{ cells: ['Total', 5] }] }], certs: [{ label: 'Certified correct:', name: 'X', title: 'Y' }] };
  assert.deepEqual(docRows(doc).find((r) => r[0]?.v === 'Total' && r.length === 2)[1], { v: 5, money: true });
  assert.deepEqual(docCsvRows(doc).at(-1), ['Certified correct:', 'X', 'Y']);
});

test('PL-51: each bank account is an MDS sub-account or a commercial one; an MDS account posts to Cash – MDS', async () => {
  const env = setup();
  const f = await office(env);
  assert.equal(f.mds.kind, 'mds');
  assert.equal(f.lbp.kind, 'commercial', 'no kind given: from the ledger account');
  await assert.rejects(f.acct.put('/api/finance/settings', { bankAccounts: [...f.settings.bankAccounts, { name: 'Wrong', number: '1', fund: '05', code: '10102020', kind: 'mds' }] }), /MDS sub-account posts to a Cash – MDS ledger account/);
  // The office signing "Noted by" must be on the list, and cannot be removed while it is picked.
  await assert.rejects(f.acct.put('/api/finance/settings', { notedByOffice: 'XYZ' }), /not in the list of offices/);
  await assert.rejects(f.acct.put('/api/finance/settings', { offices: [{ code: 'ACCT', name: 'Accounting Office' }] }), /signs "Noted by"/);
  // The ACIC lists only MDS accounts, and refuses a commercial one.
  const acic = await f.cash.get('/api/finance/cash-reports/acic?period=day&date=2026-08-10');
  assert.deepEqual(acic.accounts.map((a) => a.id), [f.mds.id]);
  await assert.rejects(f.cash.get(`/api/finance/cash-reports/acic?account=${f.lbp.id}`), /MDS sub-accounts only/);
});

test('PL-36/37: the Report of Checks Issued by day, month and year; cancelled checks marked; certified with "Noted by", frozen; a new version needs a reason', async () => {
  const env = setup({ today: '2026-09-02' }); // the month is over: it can be certified
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000101');
  const dv2 = await f.check(20000, '2026-08-04', '000102');
  await f.check(5000, '2026-07-30', '000099');
  await f.acct.post(`/api/finance/dvs/${dv2.id}/void-payment`, { reason: 'spoiled', date: '2026-08-05' });
  await f.cash.post(`/api/finance/dvs/${dv2.id}/pay`, { checkNo: '000103', date: '2026-08-06' });

  const q = `account=${f.mds.id}&period=month&month=2026-08`;
  const r = await f.cash.get(`/api/finance/cash-reports/rci?${q}`);
  const rows = r.doc.tables[0].rows;
  assert.deepEqual(rows.map((x) => [x.cells[1], x.cancelled]), [['000101', false], ['000102', true], ['000103', false]]);
  assert.match(rows[1].cells[5], /^CANCELLED/);
  assert.equal(rows[1].cells[8], 0);
  // Net of 2% EWT and 3% percentage tax: 9,500 + 19,000.
  assert.equal(r.doc.total, 28500);
  assert.equal(r.doc.tables[0].foot[0].cells[8], 28500);
  assert.deepEqual(r.doc.tables[1].rows.map((x) => x.cells[0]), ['5021202000']);
  assert.equal(r.doc.status, 'DRAFT – not certified');
  assert.deepEqual(r.doc.certs.slice(0, 2).map((c) => [c.label, c.name, c.title]), [['Certified correct:', 'Cora Cashier', 'Cashier III'], ['Noted by:', 'Mr. Ramon Dela Paz', 'Head, Administrative Services']]);
  assert.equal(r.current, null);
  // By day and by year.
  assert.deepEqual((await f.cash.get(`/api/finance/cash-reports/rci?account=${f.mds.id}&period=day&date=2026-08-03`)).doc.tables[0].rows.map((x) => x.cells[1]), ['000101']);
  assert.equal((await f.cash.get(`/api/finance/cash-reports/rci?account=${f.mds.id}&period=year&year=2026`)).doc.tables[0].rows.length, 4);
  await assert.rejects(f.cash.get(`/api/finance/cash-reports/rci?account=${f.mds.id}&period=range&from=2025-01-01&to=2026-08-01`), /at most a year/);
  await assert.rejects(f.cash.get('/api/finance/cash-reports/rci?account=nope'), /Pick a bank account/);

  // Certified by the cashier (the disbursing officer): the Chief Accountant cannot certify the cashier's report.
  await assert.rejects(f.acct.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'month', month: '2026-08' }), (e) => e.status === 403);
  const v1 = await f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'month', month: '2026-08' });
  assert.equal(v1.version, 1);
  assert.match(v1.doc.status, /^Certified by Cora Cashier/);
  assert.deepEqual(v1.doc.certs.slice(0, 2).map((c) => c.name), ['Cora Cashier', 'Mr. Ramon Dela Paz']);

  // The head of office changes, and the cashier's title: the certified copy still shows who signed then.
  await f.acct.put('/api/finance/settings', { offices: [{ code: 'ADM', name: 'Administrative Services', head: 'Ms. Nora Villa' }, { code: 'ACCT', name: 'Accounting Office', head: 'Alma Accountant, CPA' }], signatories: { cashier: { name: 'Cora Cashier', title: 'Cashier IV' } } });
  const again = await f.cash.get(`/api/finance/cash-reports/rci?${q}`);
  assert.equal(again.current.id, v1.id);
  assert.equal(again.changed, false);
  assert.deepEqual(again.current.doc.certs.slice(0, 2).map((c) => [c.name, c.title]), [['Cora Cashier', 'Cashier III'], ['Mr. Ramon Dela Paz', 'Head, Administrative Services']]);
  assert.equal(again.doc.certs[1].name, 'Ms. Nora Villa', 'the draft shows today\'s head');
  assert.deepEqual((await f.cash.get(`/api/finance/cash-report-versions/${v1.id}`)).doc.certs[1].name, 'Mr. Ramon Dela Paz');

  // The certified month is closed: a cancellation dated into it is refused; dated after it, it is recorded
  // and the certified month stays as signed.
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv2.id}/void-payment`, { reason: 'stale', date: '2026-08-08' }), /The RCI for DBP Naga – MDS · MDS-2001-77, August 2026, is certified, and this would change it\. A certified period is closed: date this after August 31, 2026/);
  await f.acct.post(`/api/finance/dvs/${dv2.id}/void-payment`, { reason: 'stale', date: '2026-09-01' });
  assert.equal((await f.cash.get(`/api/finance/cash-reports/rci?${q}`)).changed, false);
  // What the report prints changes another way (the payee's name on its card): the screen says so; certifying
  // again needs a reason and keeps version 1.
  await f.acct.put(`/api/finance/cards/${f.janitor.id}`, { name: 'CleanPro Services Co.' });
  assert.equal((await f.cash.get(`/api/finance/cash-reports/rci?${q}`)).changed, true);
  await assert.rejects(f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'month', month: '2026-08' }), /give the reason/);
  const v2 = await f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'month', month: '2026-08', reason: 'Payee name corrected on the card' });
  assert.equal(v2.version, 2);
  assert.equal(v2.doc.certs[1].name, 'Ms. Nora Villa');
  const listed = (await f.cash.get(`/api/finance/cash-reports/rci?${q}`)).versions;
  assert.deepEqual(listed.map((x) => [x.version, Boolean(x.supersededBy)]), [[2, false], [1, true]]);
  assert.equal(listed[0].reason, 'Payee name corrected on the card');
  assert.match((await f.cash.get(`/api/finance/cash-report-versions/${v1.id}`)).doc.status, /REPLACED/);
  assert.ok((await f.acct.get('/api/finance/audit?q=Report of Checks Issued')).some((a) => /version 2, replaces version 1: Payee name corrected/.test(a.action)));

  // Excel: the certified version as signed, and the draft.
  const file = await f.cash.get(`/api/finance/cash-report-versions/${v1.id}/xlsx`);
  assert.equal(file.headers['Content-Type'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(file.headers['Content-Disposition'], /attachment; filename="RCI-fund-01-2026-08-01-to-2026-08-31\.xlsx"/);
  const sheet = readZip(file.raw).read('xl/worksheets/sheet1.xml').toString('utf8');
  assert.match(sheet, /Report of Checks Issued/);
  assert.match(sheet, /Mr\. Ramon Dela Paz/);
  assert.match(sheet, /000102/);
  const draft = await f.cash.get(`/api/finance/cash-reports/rci/xlsx?${q}`);
  assert.match(readZip(draft.raw).read('xl/worksheets/sheet1.xml').toString('utf8'), /DRAFT/);
});

test('PL-37: the head of office notes, never certifies in the officer\'s place, and never the same person', async () => {
  const env = setup();
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000201');
  await f.acct.put('/api/finance/settings', { offices: [{ code: 'ADM', name: 'Administrative Services', head: 'Ms. Cora B. Cashier' }, { code: 'ACCT', name: 'Accounting Office', head: '' }] });
  await assert.rejects(f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'day', date: '2026-08-03' }), /would sign twice/);
  await f.acct.put('/api/finance/settings', { notedByOffice: 'ACCT' });
  await assert.rejects(f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'day', date: '2026-08-03' }), /has no head/);
  // No office picked: no "Noted by" line at all.
  await f.acct.put('/api/finance/settings', { notedByOffice: '' });
  const v = await f.cash.post('/api/finance/cash-reports/rci/certify', { account: f.mds.id, period: 'day', date: '2026-08-03' });
  assert.deepEqual(v.doc.certs.map((c) => c.label), ['Certified correct:', 'Received by (Accounting):']);
});

test('PL-39/41: the Report of ADA Issued from the LDDAP-ADAs, per account, with "Noted by"', async () => {
  const env = setup({ today: '2026-09-02' }); // the month is over: it can be certified
  const f = await office(env);
  const dv = await f.approved(f.supplier, 11200, '2026-08-04', { mode: 'ada', nature: 'goods', code: '50203010' });
  const l = await f.cash.post('/api/finance/lddaps', { dvIds: [dv.id], date: '2026-08-05' });
  const r = await f.cash.get('/api/finance/cash-reports/radai?period=month&month=2026-08');
  assert.equal(r.params.account, f.mds.id, 'fund 01 ADAs debit the MDS account');
  assert.deepEqual(r.doc.tables[0].rows.map((x) => [x.cells[1], x.cells[5], x.cells[8]]), [[l.no, 'Bicol Office Depot, Inc.', 10600]]);
  assert.equal(r.doc.certs[1].label, 'Noted by:');
  const v = await f.cash.post('/api/finance/cash-reports/radai/certify', { account: f.mds.id, period: 'month', month: '2026-08' });
  assert.equal(v.doc.total, 10600);
});

test('PL-47–PL-50: the ACIC per MDS account, filled in, numbered when issued; a field is left off only under the COA auditor\'s and the bank\'s written agreement', async () => {
  const env = setup();
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000301');
  const dv = await f.check(20000, '2026-08-03', '000302');
  const q = { account: f.mds.id, period: 'day', date: '2026-08-03' };
  const d = await f.cash.get(`/api/finance/cash-reports/acic?${new URLSearchParams(q)}`);
  const h = Object.fromEntries(d.doc.header);
  assert.equal(h['ACIC no.'], '(given when issued)');
  assert.equal(h['MDS sub-account no.'], 'MDS-2001-77');
  assert.equal(h['NCA / allocation no.'], 'NCA-BMB-26-0001, NCA-BMB-26-0815');
  assert.deepEqual(d.doc.tables[0].columns.map((c) => c.label), ['Check no.', 'Date of issue', 'Payee', 'UACS object code', 'Amount', 'Remarks']);
  assert.deepEqual(d.doc.certs.map((c) => c.label), ['Certified correct:', 'Approved:', 'Received by (MDS-GSB):', 'Verified by (MDS-GSB):', 'Posted by (MDS-GSB):']);
  // Issued: numbered from the ACIC series; the same checks are not advised twice.
  const a1 = await f.cash.post('/api/finance/cash-reports/acic/certify', q);
  assert.equal(a1.no, '2026-08-0001');
  assert.equal(Object.fromEntries(a1.doc.header)['ACIC no.'], '2026-08-0001');
  assert.equal(a1.doc.total, 28500);
  await assert.rejects(f.cash.post('/api/finance/cash-reports/acic/certify', { ...q, period: 'range', from: '2026-08-01', to: '2026-08-04' }), /No checks to advise/);
  // A check voided later goes on the next ACIC as cancelled.
  await f.acct.post(`/api/finance/dvs/${dv.id}/void-payment`, { reason: 'spoiled', date: '2026-08-06' });
  const a2 = await f.cash.post('/api/finance/cash-reports/acic/certify', { ...q, date: '2026-08-06' });
  assert.equal(a2.no, '2026-08-0002');
  assert.deepEqual(a2.doc.tables[0].rows.map((r) => [r.cells[0], r.cells[5]]), [['000302', 'Cancelled August 6, 2026']]);

  // The switches are locked: no agreement, no hiding; only the Chief Accountant records one, with both references.
  await assert.rejects(f.acct.put('/api/finance/acic/layout', { field: 'objectCode', hide: true }), (e) => e.status === 403 && /written agreement of the COA auditor and the bank/.test(e.message));
  await assert.rejects(f.cash.post('/api/finance/acic/agreements', { fields: ['objectCode'], coaRef: 'x', coaDate: '2026-08-01', bankRef: 'y', bankDate: '2026-08-01' }), (e) => e.status === 403);
  await assert.rejects(f.acct.post('/api/finance/acic/agreements', { fields: ['objectCode'], coaRef: 'AOM 2026-01', coaDate: '2026-08-01' }), /bank's written agreement/);
  await assert.rejects(f.acct.post('/api/finance/acic/agreements', { fields: ['objectCode'], coaRef: 'AOM 2026-01', coaDate: '2026-09-01', bankRef: 'DBP-L-77', bankDate: '2026-08-01' }), /future/);
  const ag = await f.acct.post('/api/finance/acic/agreements', { fields: ['objectCode', 'bankLines'], coaRef: 'Letter 2026-014', coaDate: '2026-08-07', coaAuditor: 'Audit Team Leader', bankRef: 'DBP-NGA-2026-33', bankDate: '2026-08-08', bankName: 'DBP Naga' });
  await assert.rejects(f.acct.put('/api/finance/acic/layout', { field: 'acicNo', hide: true }), /record the agreement first/, 'the agreement covers only the fields it names');
  await assert.rejects(f.cash.put('/api/finance/acic/layout', { field: 'objectCode', hide: true }), (e) => e.status === 403);
  await f.acct.put('/api/finance/acic/layout', { field: 'objectCode', hide: true, agreementId: ag.id });
  const lay = await f.cash.get('/api/finance/acic/agreements');
  assert.deepEqual(lay.fields.filter((x) => x.hidden).map((x) => [x.key, x.agreementId]), [['objectCode', ag.id]]);
  assert.equal(lay.canEdit, false);
  // A new ACIC leaves the column off and says on what agreement; the ACICs already issued do not change.
  await f.check(7000, '2026-08-07', '000303');
  const a3 = await f.cash.post('/api/finance/cash-reports/acic/certify', { ...q, date: '2026-08-07' });
  assert.deepEqual(a3.doc.tables[0].columns.map((c) => c.label), ['Check no.', 'Date of issue', 'Payee', 'Amount', 'Remarks']);
  assert.ok(a3.doc.notes.some((n) => /UACS object code column\) under the written agreement of COA auditor: Letter 2026-014/.test(n)));
  assert.ok(a3.doc.certs.some((c) => c.role === 'bank'), 'the bank\'s lines stay: their switch is not on');
  assert.equal((await f.cash.get(`/api/finance/cash-report-versions/${a1.id}`)).doc.tables[0].columns.length, 6);
  // Withdrawn: the field prints again.
  await assert.rejects(f.acct.post(`/api/finance/acic/agreements/${ag.id}/revoke`, {}), /reason/);
  await f.acct.post(`/api/finance/acic/agreements/${ag.id}/revoke`, { reason: 'COA asked for the full form again' });
  assert.equal((await f.cash.get('/api/finance/acic/agreements')).fields.filter((x) => x.hidden).length, 0);
  const audit = (await f.acct.get('/api/finance/audit?q=ACIC')).map((a) => a.action).join('\n');
  assert.match(audit, /Recorded a written agreement to leave off the ACIC/);
  assert.match(audit, /ACIC: left off the UACS object code column \(PL-50\)/);
  assert.match(audit, /Withdrew the ACIC agreement Letter 2026-014/);
  assert.match(audit, /Issued ACIC 2026-08-0001/);
});

test('PL-54: FAR No. 4 per fund and month, by allotment class and mode, with taxes remitted', async () => {
  const env = setup({ today: '2026-09-02' }); // the month is over: it can be certified
  const f = await office(env);
  await f.check(10000, '2026-08-03', '000401');
  const dv = await f.approved(f.supplier, 11200, '2026-08-04', { mode: 'ada', nature: 'goods', code: '50203010' });
  await f.cash.post('/api/finance/lddaps', { dvIds: [dv.id], date: '2026-08-05' });
  await f.cash.post('/api/finance/remittances', { month: '2026-08', fund: '01', ref: 'TRA-2026-08-01', date: '2026-08-09' });
  const r = await f.acct.get('/api/finance/cash-reports/far4?fund=01&period=month&month=2026-08');
  const [mooe] = r.doc.tables[0].rows;
  // MDS checks, commercial bank, ADA, Tax Remittance Advice, total: the taxes count once, when remitted.
  assert.deepEqual(mooe.cells, ['MOOE · Maintenance and Other Operating Expenses', 9500, 0, 10600, 1100, 21200]);
  const h = Object.fromEntries(r.doc.header);
  assert.equal(h['NCA received this month'], 100000);
  assert.equal(r.doc.tables[1].rows[0].cells[5], 1100);
  assert.equal(r.doc.total, 9500 + 10600 + 1100);
  assert.equal(h['Total disbursements this month'], r.doc.total);
  assert.equal(r.doc.tables[0].foot[0].cells.at(-1), r.doc.total);
  assert.equal(r.doc.ledger.agrees, true);
  assert.equal(r.doc.tables[2].rows.length, 2);
  await assert.rejects(f.cash.post('/api/finance/cash-reports/far4/certify', { fund: '01', month: '2026-08' }), (e) => e.status === 403);
  const v = await f.acct.post('/api/finance/cash-reports/far4/certify', { fund: '01', month: '2026-08' });
  assert.deepEqual(v.doc.certs.map((c) => [c.label, c.name]), [['Certified correct:', 'Alma Accountant'], ['Approved:', 'Hector Head']]);
});

test('PL-46: the monthly RAAF of O.R. booklets, certified by the officer, noted by the head', async () => {
  const env = setup({ today: '2026-09-02' }); // the month is over: it can be certified
  const f = await office(env);
  const users = (await f.admin.get('/api/finance/users')).users;
  const cash = users.find((u) => u.username === 'cash');
  await f.cash.post('/api/finance/booklets', { form: '51', from: 1001, to: 1050, fund: '05', collectorId: cash.id, date: '2026-07-01' });
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: '2026-07-20', lines: [{ code: '40202010', amount: 100 }] });
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: '2026-08-02', lines: [{ code: '40202010', amount: 100 }] });
  await f.cash.post('/api/finance/receipts', { fund: '05', payorName: 'Walk-in', date: '2026-08-03', lines: [{ code: '40202010', amount: 100 }] });
  const r = await f.cash.get(`/api/finance/cash-reports/raaf?collectorId=${cash.id}&month=2026-08`);
  assert.deepEqual(r.doc.tables[0].rows[0].cells.slice(1), [49, '0001002', '0001050', '', '', '', 2, '0001002', '0001003', 47, '0001004', '0001050']);
  await assert.rejects(f.cash2.post('/api/finance/cash-reports/raaf/certify', { collectorId: cash.id, month: '2026-08' }), /Only Cora Cashier certifies their own RAAF/);
  const v = await f.cash.post('/api/finance/cash-reports/raaf/certify', { collectorId: cash.id, month: '2026-08' });
  assert.deepEqual(v.doc.certs.map((c) => [c.label, c.name, c.title]), [['Certified correct:', 'Cora Cashier', 'Collecting Officer'], ['Noted by:', 'Mr. Ramon Dela Paz', 'Head, Administrative Services']]);
});

test('Cash reports: the demo has an MDS account and the reports show its checks, ADAs and collections', async () => {
  const env = setup({ today: '2026-11-20' });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo', {});
  const cash = env.client();
  await cash.post('/api/hub/login', { username: 'cashier.demo', password: 'demo1234' });
  const s = await cash.get('/api/finance/settings');
  const mds = s.bankAccounts.find((b) => b.kind === 'mds');
  assert.ok(mds && mds.fund === '01');
  assert.ok(s.notedByOffice);
  const rci = await cash.get(`/api/finance/cash-reports/rci?account=${mds.id}&period=year&year=2026`);
  assert.ok(rci.doc.tables[0].rows.length >= 3, 'the demo\'s MDS checks');
  const radai = await cash.get(`/api/finance/cash-reports/radai?account=${mds.id}&period=year&year=2026`);
  assert.ok(radai.doc.tables[0].rows.length >= 1, 'the demo\'s LDDAP-ADA');
  assert.ok((await cash.get('/api/finance/cash-reports?kind=rci')).length >= 1, 'one RCI is certified in the demo');
  assert.ok((await cash.get('/api/finance/cash-reports?kind=acic')).length >= 1, 'one ACIC is issued in the demo');
});

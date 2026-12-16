// ATLAS Finance, procurement planning: the CSE price list (PL-26), the PPMP in versions (PL-22),
// the APP consolidated from the approved PPMPs (PL-24, PL-25), purchase requests made from the PPMP
// and blocked when they go over it (PL-28, PL-119), the plan beside the budget, and realignments
// recorded as documents (PL-04).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;
const HE = '310100100001000';
const GA = '100000100001000';

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  for (const [u, n] of [['teach', 'Tina Teacher'], ['dean', 'Dan Dean']]) await admin.post('/api/admin/users', { role: 'teacher', username: u, name: n, password: PW, mustChangePassword: false });
  await admin.post('/api/admin/users', { role: 'student', username: 'stud', name: 'Sid Student', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, supply, head, teach, dean, stud] = await Promise.all(['acct', 'budget', 'supply', 'head', 'teach', 'dean', 'stud'].map(signIn));
  await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'ADM', name: 'Administrative Office' }, { code: 'CCS', name: 'College of Computing Studies', head: 'Dr. Dan Dean' }],
    paps: [{ code: HE, name: 'Higher Education Program' }, { code: GA, name: 'General Administration and Support' }],
  });
  const supplier = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods' });
  return { admin, acct, budget, supply, head, teach, dean, stud, supplier };
}
const line = (description, qty, unitCost, extra = {}) => ({ description, unit: 'ream', qty, unitCost, mode: 'Small Value Procurement', quarter: 1, fund: '01', code: '50203010', ...extra });
// An approved PPMP of an office: prepared by `by`, approved by the head.
async function ppmp(f, { by = f.teach, officeCode = 'CCS', fy = 2026, type = 'final', items, reason } = {}) {
  const p = await by.post('/api/finance/ppmps', { office: officeCode, fy, type, items, reason, submit: true });
  return f.head.post(`/api/finance/ppmps/${p.id}/approve`);
}

test('CSE price list: one list a year, loaded from a CSV file with a preview and error lines, then edited', async () => {
  const f = await office(setup());
  // Only the supply office keeps it; every employee reads it; students do not.
  await assert.rejects(f.teach.post('/api/finance/price-list', { fy: 2026, code: 'P-1', description: 'Paper', unit: 'ream', price: 250 }), status(403));
  await assert.rejects(f.stud.get('/api/finance/price-list'), status(403));
  const csv = [
    'Item Code,Description,Unit,Price',
    '13111203-CF-P01,"Paper, multicopy, A4, 80gsm",ream,"1,245.50"',
    '44121706-PE-M01,Pencil with eraser,box,62.40',
    ',No code,box,10', // error: no item code
    '44121706-PE-M01,Pencil again,box,70', // error: twice in the file
    '14111525-EN-D01,Envelope,box,abc', // error: not a price
    '14111525-EN-D02,Envelope mailing,,12', // error: no unit
  ].join('\r\n');
  const preview = await f.supply.post('/api/finance/price-list/import', { fy: 2026, csv, dryRun: true });
  assert.deepEqual(preview.counts, { add: 2, update: 0, same: 0, errors: 4 });
  assert.deepEqual(preview.errors.map((e) => e.line), [4, 5, 6, 7]);
  assert.match(preview.errors[1].message, /twice/);
  assert.equal(preview.rows[0].price, 1245.5); // "1,245.50" with its thousands comma
  assert.equal((await f.supply.get('/api/finance/price-list?fy=2026')).rows.length, 0); // a preview loads nothing
  await assert.rejects(f.supply.post('/api/finance/price-list/import', { fy: 2026, csv: 'Code,Description\nA,B', dryRun: true }), /Not found: Unit, Price/);
  await assert.rejects(f.supply.post('/api/finance/price-list/import', { fy: 2026, csv: '' }), /Choose the CSV file/);
  const done = await f.supply.post('/api/finance/price-list/import', { fy: 2026, csv, source: 'PS-DBM price list, January 2026' });
  assert.equal(done.counts.add, 2);
  let list = await f.teach.get('/api/finance/price-list?fy=2026');
  assert.deepEqual(list.rows.map((r) => [r.code, r.price]), [['13111203-CF-P01', 1245.5], ['44121706-PE-M01', 62.4]]);
  // The same file with a new price: one changed, one the same; nothing doubled.
  const again = await f.supply.post('/api/finance/price-list/import', { fy: 2026, csv: 'code;description;unit;price\n13111203-CF-P01;"Paper, multicopy, A4, 80gsm";ream;1300\n44121706-PE-M01;Pencil with eraser;box;62.40', dryRun: true });
  assert.deepEqual(again.counts, { add: 0, update: 1, same: 1, errors: 0 });
  assert.equal(again.rows[0].oldPrice, 1245.5);
  // Edited one by one; a code is not used twice in a year; an item is switched off, never deleted.
  const pencil = list.rows[1];
  await assert.rejects(f.supply.put(`/api/finance/price-list/${pencil.id}`, { code: '13111203-CF-P01' }), /already on the 2026 price list/);
  assert.equal((await f.supply.put(`/api/finance/price-list/${pencil.id}`, { price: 65 })).price, 65);
  await f.supply.put(`/api/finance/price-list/${pencil.id}`, { active: false });
  list = await f.teach.get('/api/finance/price-list?fy=2026');
  assert.equal(list.rows.length, 1);
  assert.equal((await f.supply.get('/api/finance/price-list?fy=2026&all=1')).rows.length, 2);
  // Next year starts from this year's list (items in use only), once.
  assert.equal((await f.supply.post('/api/finance/price-list/copy', { from: 2026, to: 2027 })).count, 1);
  await assert.rejects(f.supply.post('/api/finance/price-list/copy', { from: 2026, to: 2027 }), /already has items/);
  assert.deepEqual((await f.teach.get('/api/finance/price-list?fy=2027')).years, [2027, 2026]);
  const audit = await f.acct.get('/api/finance/audit');
  assert.ok(JSON.stringify(audit).includes('Loaded the 2026 CSE price list from a file'));
});

test('PPMP: draft, submit, approve by someone else; versions supersede and an approved one is never edited', async () => {
  const f = await office(setup());
  await f.supply.post('/api/finance/price-list', { fy: 2026, code: 'CSE-PAPER', description: 'Paper, multicopy, A4', unit: 'ream', price: 250 });
  await assert.rejects(f.stud.get('/api/finance/ppmps'), status(403));
  await assert.rejects(f.teach.post('/api/finance/ppmps', { office: 'NOPE', fy: 2026 }), /offices list/);
  await assert.rejects(f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'amended' }), /Indicative or Final/);
  // A draft; its lines are checked. A CSE line takes its unit and price from the year's price list.
  let p = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'indicative' });
  assert.equal(p.no, 'PPMP-2026-CCS-v1');
  assert.equal(p.status, 'draft');
  await assert.rejects(f.teach.post(`/api/finance/ppmps/${p.id}/submit`), /at least one line/);
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [line('Paper', 10, 250, { code: '10101010' })] }), /object code/);
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [line('Paper', 10, 250, { quarter: 7 })] }), /quarter/);
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [line('Paper', 0, 250)] }), /quantity/);
  // A line names a mode of procurement from the list; one without (or with another) is refused, never taken as Small Value Procurement.
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [{ description: 'Paper', qty: 10, unitCost: 250, quarter: 1, code: '50203010' }] }), /pick the mode of procurement/);
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [line('Paper', 10, 250, { mode: 'Shopping' })] }), /"Shopping" is not one of the modes/);
  p = await f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [{ cseCode: 'cse-paper', description: 'Paper, multicopy, A4', qty: 100, unitCost: '', mode: 'Small Value Procurement', quarter: 1, code: '50203010' }, line('Laptop computer', 2, 60000, { unit: 'unit', quarter: 2, code: '10605030' })] });
  assert.deepEqual(p.items.map((i) => [i.unit, i.unitCost, i.amount, i.cls]), [['ream', 250, 25000, 'MOOE'], ['unit', 60000, 120000, 'CO']]);
  assert.equal(p.total, 145000);
  // Another employee does not see or change someone's draft; the supply office and the head see it.
  await assert.rejects(f.dean.get(`/api/finance/ppmps/${p.id}`), status(404));
  await assert.rejects(f.dean.post(`/api/finance/ppmps/${p.id}/submit`), status(404));
  assert.equal((await f.supply.get(`/api/finance/ppmps/${p.id}`)).id, p.id);
  // One open version per office and year.
  await assert.rejects(f.dean.post('/api/finance/ppmps', { office: 'CCS', fy: 2026 }), /already has a PPMP for 2026 that is a draft/);
  await assert.rejects(f.head.post(`/api/finance/ppmps/${p.id}/approve`), /Only a submitted PPMP/);
  p = await f.teach.post(`/api/finance/ppmps/${p.id}/submit`);
  assert.equal(p.status, 'submitted');
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [] }), /Only a draft/);
  // Approval: the approving officer only, and never the preparer.
  await assert.rejects(f.supply.post(`/api/finance/ppmps/${p.id}/approve`), status(403));
  await assert.rejects(f.teach.post(`/api/finance/ppmps/${p.id}/approve`), status(403));
  // Returned with a reason, corrected, submitted again.
  await assert.rejects(f.head.post(`/api/finance/ppmps/${p.id}/return`), /what is to be corrected/);
  p = await f.head.post(`/api/finance/ppmps/${p.id}/return`, { reason: 'Add the printer' });
  assert.equal(p.status, 'draft');
  assert.equal(p.returned.reason, 'Add the printer');
  await f.teach.post(`/api/finance/ppmps/${p.id}/submit`);
  p = await f.head.post(`/api/finance/ppmps/${p.id}/approve`);
  assert.equal(p.status, 'approved');
  assert.equal(p.approvedBy.name, 'Hector Head');
  assert.ok(p.history.some((h) => /Approved PPMP-2026-CCS-v1/.test(h.action)));
  // Approved: never edited, never cancelled. Its preparer and the finance offices read it; another employee
  // does not (an office's plan is the finance offices' to read, beyond the lines a purchase request takes).
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${p.id}`, { items: [] }), /never edited/);
  await assert.rejects(f.teach.post(`/api/finance/ppmps/${p.id}/cancel`, { reason: 'x' }), /not cancelled/);
  assert.equal((await f.teach.get(`/api/finance/ppmps/${p.id}`)).status, 'approved');
  await assert.rejects(f.dean.get(`/api/finance/ppmps/${p.id}`), status(404));

  // The next version: Final after Indicative, with a reason, starting as a copy with the same line keys.
  await assert.rejects(f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'indicative', reason: 'x' }), /Final or Amended or Supplemental/);
  await assert.rejects(f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final' }), /Say why/);
  let v2 = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', reason: 'Budget approved (GAA 2026)' });
  assert.equal(v2.no, 'PPMP-2026-CCS-v2');
  assert.deepEqual(v2.items.map((i) => i.key), p.items.map((i) => i.key));
  v2 = await f.teach.put(`/api/finance/ppmps/${v2.id}`, { items: [{ ...v2.items[0], qty: 120 }, v2.items[1], line('Laser printer', 1, 18500, { unit: 'unit', code: '50203210' })] });
  assert.deepEqual([v2.changes.added.length, v2.changes.changed.length, v2.changes.removed.length], [1, 1, 0]);
  assert.deepEqual(v2.changes.changed[0].fields, ['qty']);
  assert.equal(v2.items[0].key, p.items[0].key); // the line keeps its key
  await f.teach.post(`/api/finance/ppmps/${v2.id}/submit`);
  // Until v2 is approved, v1 is still the current plan.
  assert.equal((await f.teach.get('/api/finance/ppmps/current?office=CCS&fy=2026')).ppmp.no, 'PPMP-2026-CCS-v1');
  v2 = await f.head.post(`/api/finance/ppmps/${v2.id}/approve`);
  // Exactly one current approved version per office and year.
  const all = await f.supply.get('/api/finance/ppmps?fy=2026&office=CCS');
  assert.deepEqual(all.map((x) => [x.version, x.status]), [[2, 'approved'], [1, 'superseded']]);
  assert.equal((await f.supply.get('/api/finance/ppmps?status=current')).length, 1);
  assert.deepEqual(v2.versions.map((v) => [v.no, v.typeLabel, v.status]), [['PPMP-2026-CCS-v2', 'Final', 'approved'], ['PPMP-2026-CCS-v1', 'Indicative', 'superseded']]);
  // After Final: Amended or Supplemental only. A Supplemental only adds or raises.
  await assert.rejects(f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', reason: 'again' }), /Amended or Supplemental/);
  let v3 = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'supplemental', reason: 'New laboratory' });
  await f.teach.put(`/api/finance/ppmps/${v3.id}`, { items: [{ ...v3.items[0], qty: 50 }, v3.items[1], v3.items[2]] });
  await assert.rejects(f.teach.post(`/api/finance/ppmps/${v3.id}/submit`), /Supplemental PPMP only adds/);
  // A draft is cancelled with a reason, and its version number is not used again.
  await assert.rejects(f.teach.post(`/api/finance/ppmps/${v3.id}/cancel`), /reason/);
  v3 = await f.teach.post(`/api/finance/ppmps/${v3.id}/cancel`, { reason: 'Not needed' });
  assert.equal(v3.status, 'cancelled');
  const v4 = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'amended', reason: 'Fewer reams' });
  assert.equal(v4.no, 'PPMP-2026-CCS-v4');
  // Another office and another year have their own plans.
  assert.equal((await f.dean.post('/api/finance/ppmps', { office: 'ADM', fy: 2026 })).no, 'PPMP-2026-ADM-v1');
  assert.equal((await f.dean.post('/api/finance/ppmps', { office: 'CCS', fy: 2027 })).type, 'indicative');
});

test('APP: consolidated from the approved PPMPs, in versions; line references stay; a changed PPMP means an amendment', async () => {
  const f = await office(setup());
  await assert.rejects(f.supply.post('/api/finance/apps', { fy: 2026 }), /No office has an approved PPMP/);
  const ccs = await ppmp(f, { type: 'indicative', items: [line('Paper', 100, 250), line('Laptop computer', 2, 60000, { unit: 'unit', code: '10605030', mode: 'Competitive Bidding', quarter: 2 })] });
  await assert.rejects(f.teach.post('/api/finance/apps', { fy: 2026 }), status(403)); // the supply office consolidates
  // Indicative APP from the indicative PPMPs.
  let a1 = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'indicative' });
  assert.equal(a1.no, 'APP-2026-v1');
  assert.deepEqual(a1.lines.map((l) => [l.ref, l.office, l.description, l.amount]), [['APP-2026-0001', 'CCS', 'Paper', 25000], ['APP-2026-0002', 'CCS', 'Laptop computer', 120000]]);
  assert.equal(a1.total, 145000);
  await assert.rejects(f.supply.post('/api/finance/apps', { fy: 2026 }), /still a draft/);
  // Approved by the approving officer, never by the one who consolidated it.
  await assert.rejects(f.supply.post(`/api/finance/apps/${a1.id}/approve`), status(403));
  await assert.rejects(f.teach.post(`/api/finance/apps/${a1.id}/approve`), status(403));
  a1 = await f.head.post(`/api/finance/apps/${a1.id}/approve`, { resolutionNo: 'BAC Res. 2026-01' });
  assert.equal(a1.status, 'approved');
  assert.equal(a1.resolutionNo, 'BAC Res. 2026-01');
  await assert.rejects(f.supply.post(`/api/finance/apps/${a1.id}/consolidate`), /never changed/);
  await assert.rejects(f.supply.post(`/api/finance/apps/${a1.id}/cancel`, { reason: 'x' }), /not cancelled/);
  // A Final APP needs Final PPMPs (an indicative PPMP goes into an Indicative APP only).
  await assert.rejects(f.supply.post('/api/finance/apps', { fy: 2026, type: 'final', reason: 'GAA approved' }), /No office has an approved Final PPMP/);
  await assert.rejects(f.supply.post('/api/finance/apps', { fy: 2026, type: 'indicative', reason: 'x' }), /Final or Amended or Supplemental/);
  const ccs2 = await ppmp(f, { type: 'final', reason: 'GAA approved', items: [{ ...ccs.items[0], qty: 80 }, ccs.items[1], line('Ink', 20, 400, { unit: 'bottle' })] });
  const adm = await ppmp(f, { by: f.dean, officeCode: 'ADM', items: [line('Janitorial supplies', 10, 1500, { unit: 'lot', fund: '01' })] });
  // The APP list says which offices changed since the current APP.
  let list = await f.supply.get('/api/finance/apps?fy=2026');
  assert.deepEqual(list.pending.map((x) => [x.office, x.no, x.was]), [['ADM', 'PPMP-2026-ADM-v1', ''], ['CCS', 'PPMP-2026-CCS-v2', 'PPMP-2026-CCS-v1']]);
  await assert.rejects(f.supply.post('/api/finance/apps', { fy: 2026, type: 'final' }), /Say why/);
  let a2 = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'final', reason: 'GAA approved; Final PPMPs' });
  // Offices in code order; a line that was in v1 keeps its reference; new lines take the next numbers.
  assert.deepEqual(a2.lines.map((l) => [l.ref, l.office, l.description, l.qty]), [['APP-2026-0003', 'ADM', 'Janitorial supplies', 10], ['APP-2026-0001', 'CCS', 'Paper', 80], ['APP-2026-0002', 'CCS', 'Laptop computer', 2], ['APP-2026-0004', 'CCS', 'Ink', 20]]);
  assert.deepEqual([a2.changes.added.length, a2.changes.changed.length, a2.changes.removed.length], [2, 1, 0]);
  assert.equal(a2.byQuarter[0].amount, 20000 + 8000 + 15000);
  // A PPMP approved after the draft was consolidated: the draft must be consolidated again before approval.
  await ppmp(f, { by: f.dean, officeCode: 'ADM', type: 'amended', reason: 'More supplies', items: [{ ...adm.items[0], qty: 12 }] });
  await assert.rejects(f.head.post(`/api/finance/apps/${a2.id}/approve`), /Consolidate again/);
  a2 = await f.supply.post(`/api/finance/apps/${a2.id}/consolidate`);
  assert.deepEqual([a2.lines[0].ref, a2.lines[0].qty, a2.ppmps[0].no], ['APP-2026-0003', 12, 'PPMP-2026-ADM-v2']);
  assert.equal(a2.pending.length, 0);
  a2 = await f.head.post(`/api/finance/apps/${a2.id}/approve`);
  await assert.rejects(f.teach.get('/api/finance/apps?fy=2026'), status(403)); // the APP is the finance offices'
  list = await f.supply.get('/api/finance/apps?fy=2026');
  assert.deepEqual(list.list.map((x) => [x.no, x.typeLabel, x.status]), [['APP-2026-v2', 'Final', 'approved'], ['APP-2026-v1', 'Indicative', 'superseded']]);
  assert.equal(list.currentId, a2.id);
  assert.equal(list.pending.length, 0);
  assert.deepEqual(a2.versions.map((v) => v.no), ['APP-2026-v2', 'APP-2026-v1']);
  assert.equal(ccs2.id, a2.ppmps.find((x) => x.office === 'CCS').ppmpId);
  // A draft APP is cancelled with a reason; employees see no APP.
  const a3 = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'amended', reason: 'Test' });
  await assert.rejects(f.teach.get(`/api/finance/apps/${a3.id}`), status(403));
  assert.equal((await f.supply.post(`/api/finance/apps/${a3.id}/cancel`, { reason: 'Nothing changed' })).status, 'cancelled');
  assert.equal((await f.supply.post('/api/finance/apps', { fy: 2026, type: 'amended', reason: 'Again' })).no, 'APP-2026-v4');
});

test('a purchase request comes from the office\'s PPMP and is blocked when it goes over it (PL-28, PL-119)', async () => {
  const f = await office(setup());
  const pr = (by, items, extra = {}) => by.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Supplies', date: '2026-08-10', appRef: 'APP 2026, item 3', submit: true, items, ...extra });
  // No approved PPMP: no purchase request (a draft can be kept).
  await assert.rejects(pr(f.teach, [{ description: 'Paper', unit: 'ream', qty: 10, unitCost: 250 }]), /has no approved PPMP for 2026.*Prepare the office's PPMP/);
  await assert.rejects(pr(f.teach, [{ description: 'Paper', unit: 'ream', qty: 10, unitCost: 250 }], { office: '' }), /Pick the office/);
  await assert.rejects(pr(f.teach, [{ description: 'Paper', unit: 'ream', qty: 10, unitCost: 250 }], { office: 'XX' }), /not in the Finance offices list/);
  // An Indicative PPMP is a forecast: purchases start from the Final PPMP.
  await f.supply.post('/api/finance/price-list', { fy: 2026, code: 'CSE-INK', description: 'Ink, black', unit: 'bottle', price: 410 });
  const v1 = await ppmp(f, { type: 'indicative', items: [line('Paper', 100, 250), { cseCode: 'CSE-INK', description: 'Ink, black', qty: 20, unitCost: 400, mode: 'Small Value Procurement', quarter: 1, code: '50203010' }] });
  const [paper, ink] = v1.items.map((i) => i.key);
  await assert.rejects(pr(f.teach, [{ ppmpKey: paper, qty: 10 }]), /still Indicative/);
  await ppmp(f, { type: 'final', reason: 'Budget approved', items: v1.items });
  // Every line is from the PPMP.
  await assert.rejects(pr(f.teach, [{ description: 'Chair', unit: 'pc', qty: 2, unitCost: 900 }]), /not from the current approved PPMP/);
  await assert.rejects(pr(f.teach, [{ ppmpKey: 'nope', qty: 2 }]), /not in the office's current approved PPMP/);
  // The line fills from the plan; a CSE line takes this year's price.
  const p1 = await pr(f.teach, [{ ppmpKey: paper, qty: 60 }, { ppmpKey: ink, qty: 5 }]);
  assert.deepEqual(p1.items.map((i) => [i.description, i.unit, i.unitCost, i.amount]), [['Paper', 'ream', 250, 15000], ['Ink, black', 'bottle', 410, 2050]]);
  assert.equal(p1.appRef, 'APP 2026, item 3'); // no APP for the year yet: the typed reference stays
  await assert.rejects(pr(f.teach, [{ ppmpKey: paper, qty: 1 }], { appRef: '' }), /Annual Procurement Plan/);
  let cur = await f.teach.get('/api/finance/ppmps/current?office=CCS&fy=2026');
  assert.deepEqual(cur.items.map((i) => [i.usedQty, i.leftQty, i.leftAmount, i.price]), [[60, 40, 10000, 250], [5, 15, 5950, 410]]);
  // Over the quantity: blocked. Over the amount (within the quantity): blocked. Two lines of one request add up.
  await assert.rejects(pr(f.dean, [{ ppmpKey: paper, qty: 41 }]), /Paper: over the PPMP.*has 40 ream and ₱10,000.00 left.*asks for 41 ream.*amend its PPMP/);
  await assert.rejects(pr(f.dean, [{ ppmpKey: paper, qty: 40, unitCost: 300 }]), /over the PPMP/);
  await assert.rejects(pr(f.dean, [{ ppmpKey: paper, qty: 25 }, { ppmpKey: paper, qty: 25 }]), /over the PPMP/);
  // A draft holds nothing; it is checked when it is submitted.
  const draft = await pr(f.dean, [{ ppmpKey: paper, qty: 40 }], { submit: false });
  const p2 = await pr(f.dean, [{ ppmpKey: paper, qty: 30 }]);
  await assert.rejects(f.dean.post(`/api/finance/prs/${draft.id}/submit`), /over the PPMP/);
  // The plan cannot be amended below what requests already use, and a line in use cannot be removed.
  await assert.rejects((async () => {
    const a = await f.teach.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'amended', reason: 'Fewer reams', items: [{ ...v1.items[0], qty: 80 }, v1.items[1]] });
    return f.teach.post(`/api/finance/ppmps/${a.id}/submit`);
  })(), /purchase requests already use 90 ream.*cannot go below/);
  const open = (await f.supply.get('/api/finance/ppmps?status=draft'))[0];
  await assert.rejects(f.teach.put(`/api/finance/ppmps/${open.id}`, { items: [v1.items[1]] }).then(() => f.teach.post(`/api/finance/ppmps/${open.id}/submit`)), /already use this line.*cannot be removed/);
  await f.teach.post(`/api/finance/ppmps/${open.id}/cancel`, { reason: 'Not this way' });
  // A cancelled request gives its part of the plan back.
  await f.dean.post(`/api/finance/prs/${p2.id}/cancel`, { reason: 'Later' });
  cur = await f.teach.get('/api/finance/ppmps/current?office=CCS&fy=2026');
  assert.equal(cur.items[0].leftQty, 40); // released
  await f.dean.post(`/api/finance/prs/${draft.id}/submit`); // now it fits: 60 + 40 = 100
  await assert.rejects(pr(f.teach, [{ ppmpKey: paper, qty: 1 }]), /has 0 ream and ₱0.00 left/);
  await f.head.post(`/api/finance/prs/${p1.id}/approve`);
  await f.head.post(`/api/finance/prs/${draft.id}/approve`);
  // The way out: an approved amendment. Then the request goes through.
  const v3 = await ppmp(f, { type: 'supplemental', reason: 'Second semester needs', items: [{ ...v1.items[0], qty: 130 }, v1.items[1]] });
  assert.equal(v3.items[0].leftQty, 30);
  const p3 = await pr(f.teach, [{ ppmpKey: paper, qty: 30 }]);
  assert.equal(p3.status, 'submitted');
  // Another office's plan is its own; another year has no plan.
  await assert.rejects(pr(f.teach, [{ ppmpKey: paper, qty: 1 }], { office: 'ADM' }), /Administrative Office has no approved PPMP for 2026/);
  await assert.rejects(pr(f.teach, [{ ppmpKey: paper, qty: 1 }], { date: '2027-01-05' }), /no approved PPMP for 2027/);

  // Once the year has an approved APP, the request's APP reference is its lines' APP numbers, and a line must be in the APP.
  let app = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'final' });
  app = await f.head.post(`/api/finance/apps/${app.id}/approve`);
  await f.teach.post(`/api/finance/prs/${p3.id}/cancel`, { reason: 'Refile under the APP' });
  const p4 = await pr(f.teach, [{ ppmpKey: paper, qty: 10 }, { ppmpKey: ink, qty: 5 }], { appRef: '' });
  assert.equal(p4.appRef, 'APP-2026-0001, APP-2026-0002');
  assert.deepEqual(p4.items.map((i) => i.appRef), ['APP-2026-0001', 'APP-2026-0002']);
  // A PPMP amendment approved after the APP: the new line waits for the APP amendment, and a raised line stays at the APP's figure.
  const v4 = await ppmp(f, { type: 'amended', reason: 'A projector', items: [{ ...v3.items[0], qty: 200 }, v3.items[1], line('Projector', 1, 25000, { unit: 'unit', code: '50203210' })] });
  const projector = v4.items[2].key;
  await assert.rejects(pr(f.teach, [{ ppmpKey: projector, qty: 1 }]), /not yet in the approved APP \(APP-2026-v1\).*amendment of the APP/);
  await assert.rejects(pr(f.teach, [{ ppmpKey: paper, qty: 30 }]), /over the PPMP.*has 20 ream/); // 130 in the APP − 110 used
  assert.equal((await f.supply.get('/api/finance/apps?fy=2026')).pending[0].no, 'PPMP-2026-CCS-v5');
  let app2 = await f.supply.post('/api/finance/apps', { fy: 2026, type: 'amended', reason: 'CCS amended its PPMP' });
  app2 = await f.head.post(`/api/finance/apps/${app2.id}/approve`);
  assert.equal(app2.lines.find((l) => l.key === projector).ref, 'APP-2026-0003');
  const p5 = await pr(f.teach, [{ ppmpKey: projector, qty: 1 }, { ppmpKey: paper, qty: 30 }]);
  assert.equal(p5.appRef, 'APP-2026-0001, APP-2026-0003');
  // A purchase order without a request must cite a real line of the APP.
  const po = (appRef) => f.supply.post('/api/finance/pos', { supplierId: f.supplier.id, deliveryDate: '2026-08-20', date: '2026-08-10', appRef, items: [{ description: 'Service', unit: 'lot', qty: 1, unitCost: 1000, category: 'service', code: '50203010' }] });
  await assert.rejects(po(''), /Annual Procurement Plan/);
  await assert.rejects(po('APP 2026, item 9'), /is not a line of the approved APP \(APP-2026-v2\)/);
  await assert.rejects(po('app-2026-0003'), /over the plan.*₱0\.00 left on this line/); // the projector line is all requested (QA 2026-12)
  assert.equal((await po('app-2026-0001')).appRef, 'APP-2026-0001');
  // The request shows on the plan: what each line has used and has left.
  const detail = await f.teach.get(`/api/finance/ppmps/${v4.id}`);
  assert.deepEqual(detail.items.map((i) => [i.usedQty, i.leftQty, i.appRef]), [[140, 60, 'APP-2026-0001'], [10, 10, 'APP-2026-0002'], [1, 0, 'APP-2026-0003']]);
});

test('approval of a purchase request checks the plan again; a request with no PPMP line goes nowhere', async () => {
  const env = setup();
  const f = await office(env);
  const v1 = await ppmp(f, { items: [line('Paper', 100, 250)] });
  const key = v1.items[0].key;
  const body = { office: 'CCS', fund: '01', purpose: 'Paper', date: '2026-08-10', appRef: 'APP 2026, item 1' };
  const pr = await f.teach.post('/api/finance/prs', { ...body, submit: true, items: [{ ppmpKey: key, qty: 100 }] });
  // A draft may be kept without a PPMP line, but it cannot be submitted.
  const loose = await f.dean.post('/api/finance/prs', { ...body, items: [{ description: 'Chair', unit: 'pc', qty: 1, unitCost: 900 }] });
  await assert.rejects(f.dean.post(`/api/finance/prs/${loose.id}/submit`), /not from the current approved PPMP/);
  // A request that was waiting when the rule came in (submitted, with no PPMP line) cannot be approved either.
  const old = await f.dean.post('/api/finance/prs', { ...body, items: [{ description: 'Chair', unit: 'pc', qty: 1, unitCost: 900 }] });
  env.db.data.finPrs.find((x) => x.id === old.id).status = 'submitted';
  await assert.rejects(f.head.post(`/api/finance/prs/${old.id}/approve`), /not from the current approved PPMP/);
  // A request that fit when it was submitted, and no longer does when the head opens it: refused at approval.
  const stored = env.db.data.finPrs.find((x) => x.id === pr.id);
  stored.items[0].qty = 120;
  stored.items[0].amount = 30000;
  await assert.rejects(f.head.post(`/api/finance/prs/${pr.id}/approve`), /over the PPMP/);
  Object.assign(env.db.data.finPrs.find((x) => x.id === pr.id).items[0], { qty: 100, amount: 25000 }); // (a refused request leaves Finance's data as it was: find the record again)
  await assert.rejects(f.teach.post(`/api/finance/prs/${pr.id}/approve`), status(403));
  assert.equal((await f.head.post(`/api/finance/prs/${pr.id}/approve`)).status, 'approved');
  // After an amendment that takes the line out (the request was cancelled first), a new request for it is refused.
  await f.teach.post(`/api/finance/prs/${pr.id}/cancel`, { reason: 'Refile' });
  const pr2 = await f.teach.post('/api/finance/prs', { ...body, items: [{ ppmpKey: key, qty: 100 }] });
  await ppmp(f, { type: 'amended', reason: 'Paper bought by the supply office instead', items: [line('Toner', 5, 3900, { unit: 'piece' })] });
  await assert.rejects(f.teach.post(`/api/finance/prs/${pr2.id}/submit`), /not from the current approved PPMP of College of Computing Studies \(PPMP-2026-CCS-v2\)/);
});

test('the plan beside the budget (PL-04), and realignments as documents, never edits', async () => {
  const f = await office(setup());
  const ap = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: HE, cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026 HE', amount: 1000000 });
  const apGa = await f.budget.post('/api/finance/appropriations', { fund: '01', pap: GA, cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026 GA', amount: 400000 });
  const al = await f.budget.post('/api/finance/allotments', { fund: '01', pap: HE, cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  const alGa = await f.budget.post('/api/finance/allotments', { fund: '01', pap: GA, cls: 'MOOE', ref: 'GARO-2026-002', amount: 300000, appropriationId: apGa.id, date: '2026-01-05' });
  const stf = await f.budget.post('/api/finance/allotments', { fund: '05', pap: GA, cls: 'MOOE', kind: 'Board approval (IGF/STF)', ref: 'BOR Res. 12-2026', amount: 200000, date: '2026-01-05' });
  await f.budget.post('/api/finance/allocations', { allotmentId: al.id, to: 'CCS', amount: 100000, date: '2026-01-10' });
  const v1 = await ppmp(f, { items: [line('Paper', 400, 250), line('Laptop computer', 2, 60000, { unit: 'unit', code: '10605030' })] });
  await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Paper', date: '2026-08-10', appRef: 'APP 2026, item 1', submit: true, items: [{ ppmpKey: v1.items[0].key, qty: 100 }] });
  const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.supplier.id, office: 'CCS', date: '2026-08-10', particulars: 'Paper', lines: [{ allotmentId: al.id, code: '50203010', amount: 20000 }], submit: true });
  await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: '2026-08-10' });
  await assert.rejects(f.teach.get('/api/finance/planning/budget?fy=2026'), status(403));
  const view = await f.budget.get('/api/finance/planning/budget?fy=2026');
  const ccs = view.offices.find((o) => o.office === 'CCS');
  assert.equal(ccs.ppmp.no, 'PPMP-2026-CCS-v1');
  assert.deepEqual(ccs.classes.map((c) => [c.cls, c.planned, c.requested, c.allocated, c.obligated, c.planOverAllocation]), [['MOOE', 100000, 25000, 100000, 20000, 0], ['CO', 120000, 0, 0, 0, 0]]);
  assert.deepEqual(ccs.codes.map((c) => [c.code, c.planned, c.obligated]), [['10605030', 120000, 0], ['50203010', 100000, 20000]]);
  assert.equal(view.offices.find((o) => o.office === 'ADM').ppmp, null);
  assert.deepEqual(view.totals, { planned: 220000, requested: 25000, allocated: 100000, obligated: 20000 });
  // A plan above the office's allocation is flagged.
  await ppmp(f, { type: 'amended', reason: 'More paper', items: [{ ...v1.items[0], qty: 500 }, v1.items[1]] });
  assert.deepEqual((await f.budget.get('/api/finance/planning/budget?fy=2026&office=CCS')).offices[0].over, [{ fund: '01', cls: 'MOOE', amount: 25000 }]);

  // ----- Realignment -----
  // An appropriation in use is no longer edited in place.
  await assert.rejects(f.budget.put(`/api/finance/appropriations/${ap.id}`, { amount: 1200000 }), /its amount is not edited\. Record a realignment/);
  assert.equal((await f.budget.put(`/api/finance/appropriations/${ap.id}`, { particulars: 'SUC item' })).amount, 1000000); // its text can be corrected
  // Two fund 01 allotments of different PAPs: a modification the DBM approves, recorded with its reference and date.
  const dbmApproval = { ref: 'DBM-RO5 Modification Approval No. 21, s. 2026', date: '2026-08-05' };
  const r = (body) => f.budget.post('/api/finance/realignments', { level: 'allotment', date: '2026-08-10', reason: 'Internet subscription moved to General Administration', dbmApproval, ...body });
  await assert.rejects(f.supply.post('/api/finance/realignments', { level: 'allotment', fromId: al.id, toId: alGa.id, amount: 1000, reason: 'x', dbmApproval }), status(403));
  await assert.rejects(r({ fromId: al.id, toId: alGa.id, amount: 50000, dbmApproval: undefined, authority: 'BOR Resolution No. 21, s. 2026' }), /needs the DBM's approval/);
  await assert.rejects(r({ fromId: al.id, toId: alGa.id, amount: 50000, reason: '' }), /reason/);
  await assert.rejects(r({ fromId: al.id, toId: al.id, amount: 50000 }), /two different/);
  await assert.rejects(r({ fromId: al.id, toId: stf.id, amount: 50000 }), /one fund cluster/);
  // What is obligated or allocated to an office cannot be taken: 600,000 − 100,000 allocated = 500,000.
  await assert.rejects(r({ fromId: al.id, toId: alGa.id, amount: 500001 }), /can give ₱500,000.00 at most/);
  let doc = await r({ fromId: al.id, toId: alGa.id, amount: 50000 });
  assert.equal(doc.status, 'submitted');
  assert.match(doc.no, /^2026-0001$/);
  assert.deepEqual([doc.basisLabel, doc.dbmApproval, doc.authority], ['Modification approved by the DBM', dbmApproval, 'DBM-RO5 Modification Approval No. 21, s. 2026, 2026-08-05']);
  // Nothing moves until it is approved, by the approving officer and not by the preparer.
  assert.equal((await f.budget.get('/api/finance/allotments?fy=2026')).find((a) => a.id === al.id).amount, 600000);
  await assert.rejects(f.budget.post(`/api/finance/realignments/${doc.id}/approve`), status(403));
  doc = await f.head.post(`/api/finance/realignments/${doc.id}/approve`);
  assert.deepEqual([doc.status, doc.before, doc.after], ['approved', { from: 600000, to: 300000 }, { from: 550000, to: 350000 }]);
  // The GAA appropriations do not move with them: the receiving allotment fits in what is unreleased on its own.
  assert.equal(doc.appropriations, undefined);
  const als = await f.budget.get('/api/finance/allotments?fy=2026');
  assert.deepEqual([als.find((a) => a.id === al.id).amount, als.find((a) => a.id === alGa.id).amount], [550000, 350000]);
  const aps = await f.budget.get('/api/finance/appropriations?fy=2026');
  assert.deepEqual([aps.find((a) => a.id === ap.id).amount, aps.find((a) => a.id === apGa.id).amount], [1000000, 400000]);
  await assert.rejects(r({ fromId: al.id, toId: alGa.id, amount: 60000 }), /appropriation made by law with only ₱50,000.00 unreleased/);
  // The lines keep their original amounts; the budget statement shows the move as an adjustment, not as the original budget.
  const list = await f.budget.get('/api/finance/realignments?fy=2026');
  assert.deepEqual(list.allotments.find((a) => a.id === al.id), { ...list.allotments.find((a) => a.id === al.id), amount: 550000, original: 600000, available: 450000 });
  assert.equal((await f.budget.get('/api/finance/budget/scbaa?fy=2026&fund=01')).rows.find((x) => x.cls === 'MOOE').original, 1400000);
  // An approved realignment is not cancelled or approved twice; a waiting one is cancelled with a reason.
  await assert.rejects(f.head.post(`/api/finance/realignments/${doc.id}/approve`), /waiting for approval/);
  await assert.rejects(f.budget.post(`/api/finance/realignments/${doc.id}/cancel`, { reason: 'x' }), /reversed by another realignment/);
  const doc2 = await r({ fromId: alGa.id, toId: al.id, amount: 10000, reason: 'Part returned' });
  assert.equal((await f.budget.post(`/api/finance/realignments/${doc2.id}/cancel`, { reason: 'Entered twice' })).status, 'cancelled');
  // A GAA appropriation is not realigned by the school.
  await assert.rejects(f.budget.post('/api/finance/realignments', { level: 'appropriation', fromId: ap.id, toId: apGa.id, amount: 100000, reason: 'Utilities', authority: 'DBM approval dated 2026-08-01' }), /made by Congress and is not realigned/);
  // Within one class and PAP of fund 01: the school's own authority, cited.
  const spare = await f.budget.post('/api/finance/allotments', { fund: '01', pap: GA, cls: 'MOOE', ref: 'SARO-2026-009', amount: 1000, date: '2026-01-05' });
  const own = (body) => f.budget.post('/api/finance/realignments', { level: 'allotment', date: '2026-08-10', reason: 'Utilities', fromId: alGa.id, toId: spare.id, amount: 500, ...body });
  await assert.rejects(own({ authority: '' }), /Cite the authority/);
  const doc4 = await own({ authority: 'Memorandum No. 14, s. 2026' });
  assert.equal(doc4.basisLabel, 'Within one class and PAP: the school\'s own authority');
  // A line named by a realignment stays on record.
  await assert.rejects(f.budget.del(`/api/finance/allotments/${spare.id}`), /realignment names this allotment/);
  await f.head.post(`/api/finance/realignments/${doc4.id}/approve`);
  const audit = JSON.stringify(await f.acct.get('/api/finance/audit'));
  assert.match(audit, /Approved realignment 2026-0001 \(Modification approved by the DBM\)/);
});

test('the demo school has approved PPMPs, an APP consolidated from them, a CSE price list, and its purchases flow', async () => {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  const fy = d.finSettings.fiscalYear;
  assert.ok(d.finPriceList.length >= 10 && d.finPriceList.every((p) => p.demo && [fy, fy + 1].includes(p.fy)));
  const current = d.finPpmps.filter((p) => p.status === 'approved');
  assert.ok(current.length >= 4);
  assert.equal(new Set(current.map((p) => `${p.office}|${p.fy}`)).size, current.length); // one current plan per office and year
  assert.ok(d.finPpmps.some((p) => p.status === 'superseded') && d.finPpmps.some((p) => p.type === 'amended' || p.type === 'supplemental'));
  for (const p of d.finPpmps) assert.notEqual(p.preparedBy.userId, p.approvedBy?.userId);
  const app = d.finApps.find((a) => a.status === 'approved');
  assert.ok(app && app.type !== 'indicative');
  assert.equal(app.total, current.reduce((s, p) => s + p.total, 0));
  // Every demo purchase request is made from a PPMP line and cites its APP lines.
  assert.ok(d.finPrs.length >= 4);
  for (const pr of d.finPrs) {
    assert.ok(pr.items.every((i) => i.ppmpKey && current.some((p) => p.office === pr.office && p.items.some((x) => x.key === i.ppmpKey))), `PR ${pr.no}`);
    assert.match(pr.appRef, /^APP-\d{4}-\d{4}/);
  }
  assert.ok(d.finPos.length >= 3 && d.finPos.every((o) => /^APP-/.test(o.appRef)));
  assert.ok(d.finRealignments.some((r) => r.status === 'approved') && d.finRealignments.every((r) => r.demo));
  // Removing the demo removes them.
  await admin.del('/api/admin/demo');
  for (const k of ['finPriceList', 'finPpmps', 'finApps', 'finRealignments']) assert.equal(env.db.data[k].length, 0, k);
});

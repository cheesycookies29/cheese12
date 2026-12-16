// ATLAS Finance: document routing (PL-55) and attachments (PL-117). The routing log (received by the
// receiving office only, never by the sender; forwarded; filed; the tracking report with the time at
// each office), files on PR, PO, IAR, ORS, DV and liquidations (type and size checks, encrypted on
// disk and never in db.json, a permission check on every download, removed only from a draft by
// whoever added it, superseded afterwards), a voucher showing its earlier documents' files, and the
// required attachments at Box C.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, TODAY } from './support.js';
import { openDb } from '../server/db.js';
import { demoPdf } from '../server/demo.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;
const pdf = (title, name = `${title}.pdf`) => ({ name, data: demoPdf(title, ['A line']).toString('base64') });

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('budget', 'budget', 'Ben Budget');
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  for (const [u, n] of [['teach', 'Tina Teacher'], ['teach2', 'Ted Teacher']]) await admin.post('/api/admin/users', { role: 'teacher', username: u, name: n, password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, budget, cash, supply, head, teach, teach2] = await Promise.all(['acct', 'budget', 'cash', 'supply', 'head', 'teach', 'teach2'].map(signIn));
  await acct.put('/api/finance/settings', { fiscalYear: 2026, offices: [{ code: 'CCS', name: 'College of Computing Studies' }], paps: [{ code: '310100100001000', name: 'Higher Education Program' }] });
  const supplier = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'Bicol Office Depot, Inc.', tin: '123-456-789-000', vat: 'vat', taxType: 'corporation', nature: 'goods', bankAccount: '1234567890', bankName: 'Land Bank' });
  const janitor = await acct.post('/api/finance/cards', { kind: 'supplier', name: 'CleanPro Services', tin: '222-333-444-000', vat: 'nonvat', taxType: 'individual', nature: 'services' });
  const ap = await budget.post('/api/finance/appropriations', { fund: '01', pap: '310100100001000', cls: 'MOOE', kind: 'GAA – New appropriations', ref: 'GAA 2026', amount: 1000000 });
  const al = await budget.post('/api/finance/allotments', { fund: '01', pap: '310100100001000', cls: 'MOOE', ref: 'GARO-2026-001', amount: 600000, appropriationId: ap.id, date: '2026-01-05' });
  await budget.post('/api/finance/ncas', { no: 'NCA-1', date: '2026-01-10', amount: 800000 });
  // Cash in the MDS for the vouchers' Box C check.
  await acct.post('/api/finance/journals', { date: '2026-01-10', fund: '01', journal: 'GJ', particulars: 'NCA received', lines: [{ code: '10104040', debit: 800000 }, { code: '40301010', credit: 800000 }] });
  return { admin, acct, budget, cash, supply, head, teach, teach2, supplier, janitor, al };
}

// PR (by the teacher) → PO → ORS → IAR → DV for the delivery.
async function procure(f) {
  const item = await f.supply.post('/api/finance/items', { stockNo: 'OS-001', description: 'Bond paper, A4', unit: 'ream', code: '10404010' });
  // A purchase request is made from the office's approved PPMP (procurement planning, PL-119).
  const plan = await f.supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', submit: true, items: [{ description: 'Bond paper, A4', unit: 'ream', qty: 100, unitCost: 250, mode: 'Small Value Procurement', quarter: 3, fund: '01', code: '50203010' }] });
  const paperKey = (await f.head.post(`/api/finance/ppmps/${plan.id}/approve`)).items[0].key;
  const pr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Paper for the office', appRef: 'APP 2026, item 3', items: [{ ppmpKey: paperKey, itemId: item.id, qty: 10, unitCost: 250 }] });
  return { item, pr, paperKey };
}
async function orderAndDeliver(f, item, pr) {
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  let po = await f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.supplier.id, date: TODAY, deliveryDate: '2026-08-20', items: [{ itemId: item.id, category: 'supply', qty: 10, unitCost: 240, description: 'Bond paper, A4', unit: 'ream', code: '10404010' }] });
  po = await f.supply.post(`/api/finance/pos/${po.id}/ors`, { allotments: { MOOE: f.al.id } });
  await f.budget.post(`/api/finance/obligations/${po.ors.id}/obligate`, { date: TODAY });
  await f.head.post(`/api/finance/pos/${po.id}/approve`);
  const iar = await f.supply.post('/api/finance/iars', { poId: po.id, date: TODAY, invoiceNo: 'SI-1', inspectedBy: 'Inspector', lines: [{ line: 0, qty: 10 }] });
  const dv = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.supplier.id, orsId: po.ors.id, iarId: iar.id, gross: iar.total, nature: 'goods', mode: 'check', office: 'CCS', date: TODAY, particulars: 'Payment for paper', boxA: { name: 'Dean', title: 'Dean' } });
  return { po, iar, dv };
}

test('routing log (PL-55): received by the receiving office only, forwarded, filed; the tracking report and the time at each office', async () => {
  let now = new Date(`${TODAY}T08:00:00`);
  const env = setup({ clock: () => now });
  const f = await office(env);
  const { pr } = await procure(f);
  const at = (hhmm, day = TODAY) => {
    now = new Date(`${day}T${hhmm}:00`);
  };
  const folder = (who = f.acct) => who.get(`/api/finance/folder/pr/${pr.id}`);

  // The requester sends the PR from their office to the head's office.
  at('09:00');
  let fo = await f.teach.post(`/api/finance/folder/pr/${pr.id}/forward`, { from: 'CCS', to: 'HEAD', remarks: 'For approval' });
  assert.equal(fo.where.state, 'transit');
  assert.equal(fo.where.officeName, 'Office of the Head of Agency');
  // Only the receiving office's people say Received, never the sender, and not another office.
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'HEAD' }), status(403));
  await assert.rejects(f.cash.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'HEAD' }), status(403));
  // Someone who cannot see the document gets nothing.
  await assert.rejects(f.teach2.get(`/api/finance/folder/pr/${pr.id}`), status(404));
  await assert.rejects(f.teach2.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'CCS' }), status(404));
  at('10:30');
  fo = await f.head.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'HEAD', remarks: 'Complete' });
  assert.equal(fo.where.state, 'with');
  assert.equal(fo.entries.at(-1).at, new Date(`${TODAY}T10:30:00`).toISOString(), 'the server\'s time, not one sent by the browser');
  assert.equal(fo.entries.at(-1).by, 'Hector Head');
  await assert.rejects(f.head.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'HEAD' }), /already has it/);
  // Only the office holding it sends it on, or files it.
  await assert.rejects(f.supply.post(`/api/finance/folder/pr/${pr.id}/forward`, { to: 'SUPPLY' }), status(403));
  await assert.rejects(f.head.post(`/api/finance/folder/pr/${pr.id}/forward`, { to: 'HEAD' }), /with the Office of the Head of Agency already/);
  at('14:00', '2026-08-11');
  await f.head.post(`/api/finance/folder/pr/${pr.id}/forward`, { to: 'SUPPLY', remarks: 'Approved' });
  at('09:00', '2026-08-12');
  await f.supply.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'SUPPLY' });
  fo = await folder();
  assert.deepEqual(fo.entries.map((e) => [e.action, e.office, e.to]), [['forwarded', 'CCS', 'HEAD'], ['received', 'HEAD', ''], ['forwarded', 'HEAD', 'SUPPLY'], ['received', 'SUPPLY', '']]);
  // The head's office had it from 10:30 on the 10th to 14:00 on the 11th: 27 h 30 min.
  assert.deepEqual(fo.stops.map((s) => [s.office, Math.round(s.hours * 10) / 10]), [['HEAD', 27.5], ['SUPPLY', 0]]);
  // The requester sees the routing of their own request.
  assert.equal((await folder(f.teach)).entries.length, 4);

  // Tracking: where it is now, how long; waiting too long after the setting (3 days by default).
  at('10:00', '2026-08-16');
  let tr = await f.acct.get('/api/finance/tracking');
  const row = tr.rows.find((r) => r.id === pr.id);
  assert.equal(row.where.office, 'SUPPLY');
  assert.equal(row.where.overdue, true);
  assert.equal(row.where.held, '4 d 1 h');
  assert.deepEqual(row.stops.map((s) => [s.office, s.held]), [['HEAD', '1 d 3 h'], ['SUPPLY', '4 d 1 h']]);
  assert.equal(tr.summary.find((s) => s.code === 'HEAD').average, '1 d 3 h');
  assert.equal((await f.acct.get('/api/finance/tracking?overdue=1&kind=pr&office=SUPPLY')).rows.length, 1);
  assert.equal((await f.acct.get('/api/finance/tracking?kind=dv')).rows.length, 0);
  assert.equal((await f.acct.get('/api/finance/tracking?from=2026-08-13')).rows.length, 0, 'it reached the supply office on the 12th');
  await f.acct.put('/api/finance/routing/settings', { overdueDays: 7 });
  assert.equal((await f.acct.get('/api/finance/tracking?overdue=1')).rows.length, 0);
  await assert.rejects(f.teach.get('/api/finance/tracking'), status(403));

  // The cashier's inbox: documents on their way to an office this person receives for.
  at('11:00', '2026-08-16');
  await f.supply.post(`/api/finance/folder/pr/${pr.id}/forward`, { to: 'CASHIER' });
  tr = await f.cash.get('/api/finance/tracking');
  assert.deepEqual(tr.toReceive.map((r) => r.id), [pr.id]);
  assert.deepEqual((await f.acct.get('/api/finance/tracking')).toReceive, []);
  // The sender may send it elsewhere while it is on its way.
  await f.supply.post(`/api/finance/folder/pr/${pr.id}/forward`, { to: 'BUDGET', remarks: 'Wrong office' });
  await f.budget.post(`/api/finance/folder/pr/${pr.id}/receive`, { office: 'BUDGET' });
  // Filed: the end of the route, out of the report unless asked for.
  await assert.rejects(f.acct.post(`/api/finance/folder/pr/${pr.id}/file`, {}), status(403));
  await f.budget.post(`/api/finance/folder/pr/${pr.id}/file`, { remarks: 'Done' });
  assert.equal((await f.acct.get('/api/finance/tracking')).rows.length, 0);
  assert.equal((await f.acct.get('/api/finance/tracking?all=1')).rows[0].where.state, 'filed');

  // Every step is in Finance's audit trail; the routing offices are a setting, and a used one stays.
  const audit = env.db.data.finAudit.filter((e) => e.kind === 'routing').map((e) => e.action);
  assert.ok(audit.includes(`Received PR ${pr.no} at the Office of the Head of Agency: Complete`));
  await assert.rejects(f.acct.put('/api/finance/routing/settings', { offices: [{ code: 'SUPPLY', name: 'Supply', permission: 'finance.procure' }] }), /in the routing log and cannot be removed/);
  await assert.rejects(f.acct.put('/api/finance/routing/settings', { offices: [{ code: 'CCS', name: 'X', permission: 'finance.procure' }] }), /responsibility center's code already/);
  await assert.rejects(f.cash.put('/api/finance/routing/settings', { overdueDays: 2 }), status(403));
});

test('attachments (PL-117): checked, encrypted outside db.json, downloaded only by those who see the document, removed only from a draft, superseded after', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-finfiles-'));
  const env = setup({ db: openDb(path.join(dir, 'db.json')) });
  const f = await office(env);
  const { item, pr } = await procure(f);

  // The requester attaches to their own (draft) PR; a colleague cannot see it or its files.
  let fo = await f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Technical specifications', file: pdf('Specifications') });
  const spec = fo.files[0];
  assert.equal(spec.name, 'Specifications.pdf');
  const got = await f.teach.get(spec.url);
  assert.ok(got.raw.subarray(0, 5).equals(Buffer.from('%PDF-')));
  assert.match(got.headers['Content-Disposition'], /^attachment/);
  assert.match(got.headers['Content-Security-Policy'], /sandbox/);
  await assert.rejects(f.teach2.get(spec.url), status(404));
  await assert.rejects(f.teach2.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'X', file: pdf('X') }), status(404));
  // Kept encrypted in data/finance-files; only the details are in db.json.
  const stored = fs.readdirSync(path.join(dir, 'finance-files'), { recursive: true }).filter((p) => /^[0-9a-f]{2}[\\/][0-9a-f]{32}$/.test(p));
  assert.equal(stored.length, 1);
  assert.ok(!fs.readFileSync(path.join(dir, 'finance-files', stored[0])).includes('%PDF'), 'encrypted at rest');
  const json = fs.readFileSync(path.join(dir, 'db.json'), 'utf8');
  assert.ok(json.includes('"finAttachments"') && !json.includes(pdf('Specifications').data.slice(0, 40)), 'only the file\'s details are in db.json');

  // Checks: the content decides (a program named .pdf, a web page, an empty file), and the size limit.
  const exe = { name: 'invoice.pdf', data: Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)]).toString('base64') };
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Invoice', file: exe }), /never accepted|could not tell|is called \.pdf/);
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Page', file: { name: 'page.html', data: Buffer.from('<html><script>alert(1)</script></html>').toString('base64') } }), /never accepted/);
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Empty', file: { name: 'a.pdf', data: '' } }), /Choose a file|empty/);
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Same', file: pdf('Specifications') }), /attached to PR .* already/);
  await f.acct.put('/api/finance/routing/settings', { maxUploadMb: 1 });
  const big = { name: 'scan.pdf', data: Buffer.concat([demoPdf('Big'), Buffer.alloc(1.2 * 1024 * 1024)]).toString('base64') };
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Scan', file: big }), /at most 1 MB/);
  const txt = await f.teach.post(`/api/finance/folder/pr/${pr.id}/attachments`, { label: 'Quotation notes', file: { name: 'notes.txt', data: Buffer.from('Three suppliers canvassed').toString('base64') } });
  const notes = txt.files.find((x) => x.name === 'notes.txt');

  // Removed only by whoever added it, while the document is a draft.
  await assert.rejects(f.supply.del(notes.url), status(403));
  fo = await f.teach.del(notes.url);
  assert.deepEqual(fo.files.map((x) => x.label), ['Technical specifications']);
  await assert.rejects(f.teach.get(notes.url), status(404));
  // Submitted: the file stays; it can only be marked superseded, with a reason, and is still there.
  await f.teach.post(`/api/finance/prs/${pr.id}/submit`, {});
  await assert.rejects(f.teach.del(spec.url), /past its draft/);
  await assert.rejects(f.teach.post(`${spec.url}/supersede`, {}), /Give the reason/);
  await assert.rejects(f.supply.post(`${spec.url}/supersede`, { reason: 'x' }), status(403));
  fo = await f.teach.post(`${spec.url}/supersede`, { reason: 'Replaced by the signed copy' });
  assert.equal(fo.files[0].superseded.reason, 'Replaced by the signed copy');
  assert.equal((await f.teach.get(spec.url)).raw.subarray(0, 4).toString(), '%PDF', 'a superseded file can still be opened');
  await assert.rejects(f.teach.post(`${spec.url}/supersede`, { reason: 'again' }), /already/);

  // Later documents show the earlier ones' files, read-only and grouped; the requester does not see the voucher.
  const { po, iar, dv } = await orderAndDeliver(f, item, pr);
  await f.supply.post(`/api/finance/folder/po/${po.id}/attachments`, { label: 'Abstract of quotations', reqId: 'abstract', file: pdf('Abstract') });
  await f.supply.post(`/api/finance/folder/iar/${iar.id}/attachments`, { label: 'Sales invoice', reqId: 'invoice', file: pdf('Invoice SI-1') });
  fo = await f.cash.get(`/api/finance/folder/dv/${dv.id}`);
  assert.deepEqual(fo.earlier.map((g) => [g.kind, g.files.length]), [['ors', 0], ['po', 1], ['pr', 1], ['iar', 1]]);
  assert.equal(fo.earlier.find((g) => g.kind === 'pr').files[0].canRemove, false);
  const invoice = fo.earlier.find((g) => g.kind === 'iar').files[0];
  assert.equal((await f.head.get(invoice.url)).raw.subarray(0, 4).toString(), '%PDF', 'any finance office that sees the voucher opens its papers');
  await assert.rejects(f.teach.get(`/api/finance/folder/dv/${dv.id}`), status(404));
  await assert.rejects(f.teach.get(invoice.url), status(404));
  assert.deepEqual((await f.teach.get(`/api/finance/folder/pr/${pr.id}`)).later, [], 'the requester sees no further than their request');

  // The voucher's own files: removable in draft by whoever added them; after Box C a new one needs a note.
  fo = await f.cash.post(`/api/finance/folder/dv/${dv.id}/attachments`, { label: 'Photo of the delivery', file: { name: 'delivery.png', data: Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4f40000000049454e44ae426082', 'hex').toString('base64') } });
  const photo = fo.files[0];
  assert.equal(photo.ext, 'png');
  const view = await f.cash.get(`${photo.url}?view=1`);
  assert.match(view.headers['Content-Disposition'], /^inline/);
  await f.cash.put(`/api/finance/dvs/${dv.id}`, { submit: true });
  await assert.rejects(f.cash.del(photo.url), /past its draft/);
  await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'Paper originals with the voucher' });
  await assert.rejects(f.cash.post(`/api/finance/folder/dv/${dv.id}/attachments`, { label: 'Official receipt', file: pdf('OR') }), /certified \(Box C\): say why/);
  fo = await f.cash.post(`/api/finance/folder/dv/${dv.id}/attachments`, { label: 'Official receipt', note: 'The supplier\'s receipt after payment', file: pdf('OR') });
  assert.equal(fo.files.at(-1).note, 'The supplier\'s receipt after payment');

  // A cancelled document takes no more files; a view-only reader cannot add.
  const other = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Pens', items: [{ ppmpKey: (await f.supply.get('/api/finance/ppmps/current?office=CCS&fy=2026')).items[0].key, itemId: item.id, qty: 1, unitCost: 10 }] });
  await f.teach.post(`/api/finance/prs/${other.id}/cancel`, { reason: 'Not needed' });
  await assert.rejects(f.teach.post(`/api/finance/folder/pr/${other.id}/attachments`, { label: 'X', file: pdf('X') }), /cancelled/);
  // Each step is in Finance's audit trail.
  const actions = env.db.data.finAudit.filter((e) => e.kind === 'attachment').map((e) => e.action);
  assert.ok(actions.some((a) => a.startsWith('Removed Quotation notes (notes.txt) from draft PR')));
  assert.ok(actions.some((a) => a.includes('superseded: Replaced by the signed copy')));
});

test('required attachments at Box C: shown met or missing; a missing one needs a reason (on by default), kept on the voucher', async () => {
  const env = setup();
  const f = await office(env);
  const { item, pr } = await procure(f);
  await f.teach.post(`/api/finance/prs/${pr.id}/submit`, {});
  const { po, iar, dv } = await orderAndDeliver(f, item, pr);
  await f.cash.put(`/api/finance/dvs/${dv.id}`, { submit: true });

  // Goods: the ORS, PR, PO and IAR are records in ATLAS; the abstract and the invoice are files.
  let fo = await f.acct.get(`/api/finance/folder/dv/${dv.id}`);
  assert.equal(fo.checklist.type, 'goods');
  const met = (c) => Object.fromEntries(c.items.map((i) => [i.id, i.met]));
  assert.deepEqual(met(fo.checklist), { ors: true, pr: true, rfq: false, abstract: false, po: true, invoice: false, delivery: false, iar: true });
  assert.deepEqual(fo.checklist.missing, ['Abstract of quotations or canvass (or the BAC resolution and notice of award)', 'Sales invoice or official receipt']);
  assert.equal(fo.checklist.askReason, true, 'asking for the reason is on unless the Chief Accountant turns it off');
  // A file on an earlier document meets a requirement, by its pick or by its name.
  await f.supply.post(`/api/finance/folder/po/${po.id}/attachments`, { label: 'Abstract', reqId: 'abstract', file: pdf('Abstract') });
  await f.supply.post(`/api/finance/folder/iar/${iar.id}/attachments`, { label: 'Sales invoice or official receipt', file: pdf('Invoice') });
  fo = await f.acct.get(`/api/finance/folder/dv/${dv.id}`);
  assert.deepEqual(fo.checklist.missing, []);
  assert.equal(fo.checklist.items.find((i) => i.id === 'invoice').files[0].from, `IAR ${iar.no}`);

  // The Chief Accountant edits the list (the check stays on).
  const s = await f.acct.get('/api/finance/routing/settings');
  const goods = [...s.checklists.goods, { label: 'Warranty certificate', required: true }];
  const saved = await f.acct.put('/api/finance/routing/settings', { checkAtBoxC: true, checklists: { goods } });
  assert.equal(saved.checklists.goods.at(-1).id, 'warranty-certificate');
  assert.equal(saved.reviewed.by, 'Alma Accountant');
  await assert.rejects(f.acct.put('/api/finance/routing/settings', { checklists: { goods: [{ label: '' }] } }), /needs a name/);
  await assert.rejects(f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true }), /Required attachments are missing: Warranty certificate\. Attach them, or give the reason/);
  // Not blocked: with the reason, it is certified and the reason is kept.
  const d = await f.acct.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: 'The warranty is on the paper voucher' });
  assert.equal(d.status, 'certified');
  assert.deepEqual([d.boxCCheck.missing, d.boxCCheck.reason, d.boxCCheck.by], [['Warranty certificate'], 'The warranty is on the paper voucher', 'Alma Accountant']);
  assert.ok(env.db.data.finAudit.some((e) => e.action === 'Box C with required attachments missing (Warranty certificate). Reason: The warranty is on the paper voucher'));

  // A services voucher with every paper attached needs no reason.
  const ors = await f.budget.post('/api/finance/obligations', { fund: '01', payeeId: f.janitor.id, office: 'CCS', particulars: 'Janitorial services', lines: [{ allotmentId: f.al.id, code: '50212020', amount: 10000 }] });
  await f.budget.post(`/api/finance/obligations/${ors.id}/obligate`, { date: TODAY });
  const svc = await f.cash.post('/api/finance/dvs', { fund: '01', payeeId: f.janitor.id, orsId: ors.id, gross: 10000, nature: 'services', mode: 'check', office: 'CCS', date: TODAY, particulars: 'Janitorial services', submit: true });
  fo = await f.acct.get(`/api/finance/folder/dv/${svc.id}`);
  assert.equal(fo.checklist.type, 'services');
  for (const [reqId, label] of [['contract', 'Job order'], ['billing', 'Billing'], ['accomplishment', 'Certificate of service']]) await f.cash.post(`/api/finance/folder/dv/${svc.id}/attachments`, { label, reqId, file: pdf(label) });
  const c = await f.acct.post(`/api/finance/dvs/${svc.id}/certify`, { docsComplete: true });
  assert.deepEqual(c.boxCCheck.missing, []);
});

test('demo: files on the demo documents, routing on the vouchers, and the cashier\'s side', async () => {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  assert.ok(d.finAttachments.length >= 8 && d.finAttachments.every((a) => a.demo));
  assert.ok(d.finRouting.length >= 15 && d.finRouting.every((e) => e.demo));
  const acct = env.client();
  await acct.post('/api/hub/login', { username: 'accountant.demo', password: 'demo1234' });
  const tr = await acct.get('/api/finance/tracking');
  assert.ok(tr.rows.some((r) => r.kind === 'dv' && r.where.office === 'HEAD' && r.where.overdue), 'the certified voucher waits at the head\'s office too long');
  const boxC = d.finDvs.find((x) => x.status === 'draft' && x.submitted && x.nature === 'services');
  const fo = await acct.get(`/api/finance/folder/dv/${boxC.id}`);
  assert.equal(fo.checklist.askReason, true, 'the reason at Box C is asked for by default');
  assert.deepEqual(fo.checklist.missing, ['Certificate of services rendered or accomplishment report']);
  const paid = d.finRouting.find((e) => e.action === 'received' && e.office === 'CASHIER');
  const cash = env.client();
  await cash.post('/api/hub/login', { username: 'cashier.demo', password: 'demo1234' });
  const folder = await cash.get(`/api/finance/folder/dv/${paid.docId}`);
  assert.ok(folder.entries.some((e) => e.action === 'received' && e.officeName === 'Cashier\'s Office'));
  const file = folder.earlier.flatMap((g) => g.files).find((x) => !x.superseded);
  assert.equal((await cash.get(file.url)).raw.subarray(0, 4).toString(), '%PDF');
  // The demo goes, and its files with it.
  await admin.del('/api/admin/demo');
  assert.equal(env.db.data.finAttachments.length, 0);
  assert.equal(env.db.data.finRouting.length, 0);
});

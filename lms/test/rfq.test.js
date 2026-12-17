// ATLAS Finance: the Request for Quotation (PL-29) and the abstract of quotations (PL-05, RFQ part):
// an RFQ from an approved PR names no supplier, records who it was sent to and the quotations received;
// the abstract compares them (lowest calculated responsive quotation per item or for the lot, nothing
// above the ABC), the approving officer (never the preparer) approves the award, and the PO is made
// from the award with its supplier, items and prices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  await admin.post('/api/admin/users', { role: 'teacher', username: 'teach', name: 'Tina Teacher', password: PW, mustChangePassword: false });
  await admin.post('/api/admin/users', { role: 'student', username: 'stud', name: 'Sid Student', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, supply, head, teach, stud] = await Promise.all(['acct', 'supply', 'head', 'teach', 'stud'].map(signIn));
  await acct.put('/api/finance/settings', {
    fiscalYear: 2026,
    offices: [{ code: 'CCS', name: 'College of Computing Studies' }],
    signatories: { bacChair: { name: 'Engr. Bea Chua', title: 'BAC Chairperson' }, bacMember1: { name: 'Mr. Dan Uy', title: 'BAC Member' } },
    // These canvasses (ABC ₱62,500) stay under the PhilGEPS posting threshold, so a posting is optional here
    // (the posting rule itself is tested in fix-finance-planning.test.js).
    svpPostingThreshold: 100000,
  });
  const card = (body) => acct.post('/api/finance/cards', { vat: 'vat', taxType: 'corporation', nature: 'goods', ...body });
  const sp = {
    depot: await card({ kind: 'supplier', name: 'Bicol Office Depot, Inc.' }),
    tech: await card({ kind: 'supplier', name: 'Naga Tech Solutions Corp.' }),
    trade: await card({ kind: 'supplier', name: 'Metro Naga Trading' }),
    bad: await card({ kind: 'supplier', name: 'Pili Printing Press', status: 'blacklisted' }),
  };
  // A purchase request is made from the office's approved PPMP (procurement planning, PL-119): a Final PPMP of
  // the College of Computing Studies with every line the tests request, in quantities that never run out.
  const lines = [['Uninterruptible power supply, 650VA', 'unit', 3200], ['Keyboard and mouse set, USB', 'set', 850], ['USB flash drive, 64GB', 'piece', 450], ['Ream of paper', 'ream', 250], ['Office table', 'piece', 5000], ['Steel cabinet', 'piece', 9000], ['Whiteboard', 'piece', 3000], ['Chair', 'piece', 1000]];
  const plan = await supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', submit: true, items: lines.map(([description, unit, unitCost]) => ({ description, unit, qty: 1000, unitCost, mode: 'Small Value Procurement', quarter: 3, fund: '01', code: '50203210' })) });
  const keys = Object.fromEntries((await head.post(`/api/finance/ppmps/${plan.id}/approve`)).items.map((i) => [i.description, i.key]));
  const planned = (items) => items.map((i) => ({ ppmpKey: keys[i.description], ...i }));
  return { admin, acct, supply, head, teach, stud, sp, planned };
}

// An approved PR: UPS 10 × 3,200; keyboard sets 20 × 850; flash drives 30 × 450 (ABC ₱62,500).
async function approvedPr(f, items) {
  const pr = await f.teach.post('/api/finance/prs', {
    office: 'CCS', fund: '01', date: '2026-07-01', purpose: 'Computer peripherals for the faculty room', appRef: 'APP 2026, item 9', submit: true,
    items: f.planned(items || [{ description: 'Uninterruptible power supply, 650VA', unit: 'unit', qty: 10, unitCost: 3200 }, { description: 'Keyboard and mouse set, USB', unit: 'set', qty: 20, unitCost: 850 }, { description: 'USB flash drive, 64GB', unit: 'piece', qty: 30, unitCost: 450 }]),
  });
  await f.head.post(`/api/finance/prs/${pr.id}/approve`);
  return pr;
}
const poLine = (l) => ({ description: l.description, unit: l.unit, qty: l.qty, unitCost: l.unitPrice, rfqLine: l.rfqLine, category: 'semi', code: '10405030' });

test('RFQ (PL-29): made from an approved PR with no supplier, sent to many, quotations recorded; the canvass is protected', async () => {
  const env = setup();
  const f = await office(env);
  const pr = await approvedPr(f);
  const rfq = (body, who = f.supply) => who.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-10', mode: 'Small Value Procurement', place: 'Supply Office', deliveryTerm: 'Within 15 calendar days from receipt of the PO', paymentTerm: 'Upon complete delivery and acceptance', ...body });

  // Who may prepare it, and the rules on the document.
  await assert.rejects(rfq({}, f.teach), status(403));
  await assert.rejects(rfq({}, f.head), status(403));
  await assert.rejects(f.stud.get('/api/finance/rfqs'), status(403));
  await assert.rejects(rfq({ mode: 'Competitive Bidding' }), /bidding documents/);
  await assert.rejects(rfq({ deadline: '2026-07-01' }), /deadline for quotations is before/);
  await assert.rejects(rfq({ deadlineTime: '5pm' }), /HH:MM/);
  await f.acct.put('/api/finance/settings', { directAcquisitionLimit: 50000 });
  await assert.rejects(rfq({ mode: 'Direct Acquisition' }), /Direct Acquisition is for contracts up to ₱50,000; the ABC here is ₱62,500/);
  const draftPr = await f.teach.post('/api/finance/prs', { office: 'CCS', fund: '01', purpose: 'Not yet approved', items: f.planned([{ description: 'Chair', unit: 'piece', qty: 1, unitCost: 1000 }]) });
  await assert.rejects(f.supply.post('/api/finance/rfqs', { prId: draftPr.id, deadline: '2026-07-10' }), /made from an approved request/);

  // Two of the PR's three lines; the third cannot be on a second RFQ at the same time as the first two.
  const r = await rfq({ lines: [0, 1] });
  assert.equal(r.no, '2026-07-0001');
  assert.equal(r.status, 'draft');
  assert.equal(r.supplierId, undefined, 'the RFQ names no supplier');
  assert.deepEqual(r.lines.map((l) => [l.prLine, l.qty, l.abcUnit, l.abcAmount]), [[0, 10, 3200, 32000], [1, 20, 850, 17000]]);
  assert.equal(r.abcTotal, 49000);
  await assert.rejects(rfq({ lines: [1, 2] }), /already on RFQ 2026-07-0001/);
  // Edit the draft: all three lines.
  const all = await f.supply.put(`/api/finance/rfqs/${r.id}`, { lines: [0, 1, 2], validity: '30 days from the deadline' });
  assert.equal(all.abcTotal, 62500);

  // While the PR is being canvassed, a PO is not made from the PR directly.
  await assert.rejects(f.supply.post('/api/finance/pos', { prId: pr.id, supplierId: f.sp.depot.id, deliveryDate: '2026-08-01', items: [poLine({ description: 'x', unit: 'unit', qty: 1, unitPrice: 1 })] }), /canvassed on RFQ 2026-07-0001: make the PO from its abstract/);

  // Quotations only on an issued RFQ; the list of suppliers once it is out.
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: f.sp.depot.id, date: '2026-07-05', prices: [3000, 800, 400] }), /issued RFQ/);
  const issued = await f.supply.post(`/api/finance/rfqs/${r.id}/issue`);
  assert.equal(issued.status, 'issued');
  assert.deepEqual(issued.signedBy, { name: 'Engr. Bea Chua', title: 'BAC Chairperson' });
  await assert.rejects(f.supply.put(`/api/finance/rfqs/${r.id}`, { deadline: '2026-07-20' }), /Only a draft RFQ/);
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [f.sp.bad.id], date: '2026-07-03' }), /blacklisted/);
  let x = await f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [f.sp.depot.id, f.sp.tech.id], date: '2026-07-03', how: 'By email' });
  assert.equal(x.sentCount, 2);
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [f.sp.depot.id], date: '2026-07-03' }), /already recorded as sent/);
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [f.sp.trade.id], date: '2026-07-01' }), /before the RFQ date/);

  // A quotation from a supplier the RFQ did not reach is refused (no posting recorded).
  const quote = (supplierId, date, prices, extra = {}) => f.supply.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId, date, prices, ...extra });
  await assert.rejects(quote(f.sp.trade.id, '2026-07-06', [3100, 800, 420]), /not recorded as sent to Metro Naga Trading/);
  await assert.rejects(quote(f.sp.depot.id, '2026-07-06', [3150, 790]), /one unit price per item/);
  await assert.rejects(quote(f.sp.depot.id, '2026-07-06', ['', '', '']), /at least one unit price/);
  await assert.rejects(quote(f.sp.depot.id, '2026-07-01', [3150, 790, 430]), /dated before the RFQ/);
  await quote(f.sp.depot.id, '2026-07-06', [3150, 790, 430], { ref: 'Q-1182' });
  await assert.rejects(quote(f.sp.depot.id, '2026-07-07', [3000, 790, 430]), /has a quotation on this RFQ already/);
  // The flash drives above their ABC (₱450) are flagged.
  x = await quote(f.sp.tech.id, '2026-07-08', [3050, 820, 470]);
  assert.deepEqual(x.quotes.find((q) => q.supplierId === f.sp.tech.id).aboveAbc, [false, false, true]);
  // Strike out a wrong entry (with a reason), not once the supplier has quoted; then record the trader by hand.
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/sent/${x.sentTo[0].id}/void`, { reason: 'wrong' }), /has quoted/);
  x = await f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [f.sp.trade.id], date: '2026-07-04', how: 'By hand' });
  assert.equal(x.sentCount, 3);
  // Late: received after the deadline (it can be recorded, and cannot win).
  x = await quote(f.sp.trade.id, '2026-07-11', [2900, 700, 400]);
  assert.equal(x.quotes.find((q) => q.supplierId === f.sp.trade.id).late, true);
  // A change to a quotation needs a reason, which the audit trail keeps.
  const qid = x.quotes.find((q) => q.supplierId === f.sp.depot.id).id;
  await assert.rejects(f.supply.put(`/api/finance/rfqs/${r.id}/quotes/${qid}`, { date: '2026-07-06', prices: [3150, 790, 430] }), /Give the reason/);
  await f.supply.put(`/api/finance/rfqs/${r.id}/quotes/${qid}`, { date: '2026-07-06', prices: [3150, 790, 430], reason: 'Typing error on the keyboard set' });
  const audit = await f.acct.get('/api/finance/audit');
  const actions = (audit.rows || audit).map((a) => a.action).join('\n');
  assert.match(actions, /Prepared RFQ 2026-07-0001/);
  assert.match(actions, /RFQ 2026-07-0001 sent to Bicol Office Depot, Inc., Naga Tech Solutions Corp. \(by email, 2026-07-03\)/);
  assert.match(actions, /Changed Bicol Office Depot, Inc.'s quotation on RFQ 2026-07-0001: .*Typing error/);

  // The comparison: per lot, the lowest responsive total within the ABC (the late trader is out).
  const lot = await f.supply.get(`/api/finance/rfqs/${r.id}/comparison?basis=lot`);
  assert.deepEqual(lot.quotes.map((q) => [q.name, q.total, q.responsive, q.rank]), [['Bicol Office Depot, Inc.', 60200, true, 1], ['Naga Tech Solutions Corp.', 61000, true, 2], ['Metro Naga Trading', 55000, false, null]]);
  assert.deepEqual(lot.recommended, [f.sp.depot.id]);
  // Per item: the tech's flash drives are above the ABC, so the depot wins them; the tech wins the UPS.
  const item = await f.supply.get(`/api/finance/rfqs/${r.id}/comparison?basis=item`);
  assert.deepEqual(item.lines.map((l) => [l.award.supplierId === f.sp.tech.id ? 'tech' : 'depot', l.award.unitPrice]), [['tech', 3050], ['depot', 790], ['depot', 430]]);

  // Find a document finds the RFQ.
  const found = await f.acct.get('/api/finance/find?q=2026-07-0001');
  assert.ok(found.some((d) => d.kind === 'Request for quotation' && d.href === `/rfqs/${r.id}`));
});

test('abstract of quotations (PL-05): prepared after the deadline, awarded by someone else, then the PO from the award', async () => {
  const env = setup();
  const f = await office(env);
  const pr = await approvedPr(f);
  const r = await f.supply.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-10', mode: 'Small Value Procurement' });
  await f.supply.post(`/api/finance/rfqs/${r.id}/issue`);
  await f.supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [f.sp.depot.id, f.sp.tech.id, f.sp.trade.id], date: '2026-07-03' });
  const quote = (s, date, prices) => f.supply.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: s.id, date, prices });
  await quote(f.sp.depot, '2026-07-06', [3150, 790, 430]);
  await quote(f.sp.tech, '2026-07-08', [3050, 820, 470]);
  let x = await quote(f.sp.trade, '2026-07-09', [3400, 900, 420]); // ₱64,600: above the ABC of ₱62,500
  // The BAC finds the depot's quotation not responsive, then reverses itself (both with reasons).
  const depotQ = x.quotes.find((q) => q.supplierId === f.sp.depot.id).id;
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/quotes/${depotQ}/disqualify`, {}), /Give the reason/);
  await f.supply.post(`/api/finance/rfqs/${r.id}/quotes/${depotQ}/disqualify`, { reason: 'No technical specifications attached' });
  let lot = await f.supply.get(`/api/finance/rfqs/${r.id}/comparison?basis=lot`);
  assert.deepEqual(lot.recommended, [f.sp.tech.id]);
  assert.equal(lot.quotes.find((q) => q.supplierId === f.sp.trade.id).aboveAbc, true);
  await f.supply.post(`/api/finance/rfqs/${r.id}/quotes/${depotQ}/reinstate`, { reason: 'Specifications were in the sealed envelope' });

  // Not before the deadline; then prepared per lot. The RFQ closes for quotations.
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-09', basis: 'lot' }), /after the deadline/);
  await assert.rejects(f.head.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-11', basis: 'lot' }), status(403));
  const a = await f.supply.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-11', basis: 'lot', remarks: 'Opened in the presence of the BAC.' });
  assert.equal(a.no, '2026-07-0001');
  assert.equal(a.status, 'draft');
  assert.deepEqual(a.recommendedNames, ['Bicol Office Depot, Inc.']);
  assert.equal(a.awardTotal, 60200);
  assert.equal(a.fewSuppliers, false);
  assert.deepEqual(a.bac.map((m) => m.name), ['Engr. Bea Chua', 'Mr. Dan Uy']);
  assert.equal((await f.supply.get(`/api/finance/rfqs/${r.id}`)).status, 'closed');
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: f.sp.depot.id, date: '2026-07-11', prices: [1, 1, 1] }), /quotations are closed/);
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-11' }), /already has an abstract/);

  // No PO before the award; the award is the approving officer's, never the preparer's.
  const po = (body, who = f.supply) => who.post('/api/finance/pos', { abstractId: a.id, date: '2026-07-14', deliveryDate: '2026-07-30', ...body });
  await assert.rejects(po({ items: [] }), /not awarded yet/);
  await assert.rejects(f.supply.post(`/api/finance/abstracts/${a.id}/award`), status(403));
  await assert.rejects(f.head.post(`/api/finance/abstracts/${a.id}/award`, { date: '2026-07-10' }), /dated before the abstract/);
  const awarded = await f.head.post(`/api/finance/abstracts/${a.id}/award`, { date: '2026-07-12' });
  assert.equal(awarded.status, 'awarded');
  assert.equal(awarded.awardedBy.name, 'Hector Head');
  assert.equal((await f.supply.get(`/api/finance/rfqs/${r.id}`)).status, 'awarded');
  assert.equal(awarded.toOrder.length, 1);
  const lines = awarded.toOrder[0].lines;
  assert.deepEqual(lines.map((l) => [l.rfqLine, l.qty, l.unitPrice]), [[0, 10, 3150], [1, 20, 790], [2, 30, 430]]);

  // The PO must follow the award: the supplier, the price, the quantity, only awarded lines.
  await assert.rejects(po({ supplierId: f.sp.tech.id, items: lines.map(poLine) }), /award on abstract 2026-07-0001 went to Bicol Office Depot/);
  await assert.rejects(po({ items: [{ ...poLine(lines[0]), unitCost: 3200 }] }), /awarded unit price is ₱3,150/);
  await assert.rejects(po({ items: [{ ...poLine(lines[0]), qty: 11 }] }), /10 unit left to order/);
  await assert.rejects(po({ items: [{ ...poLine(lines[0]), qty: 1 }, { ...poLine(lines[0]), qty: 1, rfqLine: '' }] }), /not a line awarded/);
  await assert.rejects(po({ items: [{ ...poLine(lines[0]), qty: 1 }, { ...poLine(lines[0]), qty: 1 }] }), /on the PO twice/);
  await assert.rejects(po({ items: lines.map(poLine) }, f.head), status(403));
  // A first PO for the UPS only, then the rest.
  const p1 = await po({ items: [poLine(lines[0])], mode: 'Direct Contracting' });
  assert.equal(p1.supplierId, f.sp.depot.id);
  assert.equal(p1.mode, 'Small Value Procurement', 'the mode comes from the RFQ');
  assert.equal(p1.rfqId, r.id);
  assert.equal(p1.abstractId, a.id);
  assert.equal(p1.prId, pr.id);
  assert.equal(p1.appRef, 'APP 2026, item 9');
  assert.equal((await f.supply.get(`/api/finance/prs/${pr.id}`)).status, 'ordered');
  let left = (await f.supply.get(`/api/finance/abstracts/${a.id}`)).toOrder[0].lines;
  assert.deepEqual(left.map((l) => l.rfqLine), [1, 2]);
  await assert.rejects(po({ items: [poLine(lines[0])] }), /0 unit left to order/);
  const p2 = await po({ items: left.map(poLine) });
  assert.equal(p2.total, 15800 + 12900);
  assert.deepEqual((await f.supply.get(`/api/finance/abstracts/${a.id}`)).toOrder, []);
  const rv = await f.supply.get(`/api/finance/rfqs/${r.id}`);
  assert.deepEqual(rv.pos.map((o) => o.no).sort(), [p1.no, p2.no].sort());

  // An award with a PO stands; cancel the POs first, then the approving officer cancels the award.
  await assert.rejects(f.head.post(`/api/finance/abstracts/${a.id}/cancel`, { reason: 'Supplier withdrew' }), /Cancel the PO first/);
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r.id}/cancel`, { reason: 'x' }), /award on this RFQ stands/);
  await f.supply.post(`/api/finance/pos/${p1.id}/cancel`, { reason: 'Supplier withdrew' });
  await f.supply.post(`/api/finance/pos/${p2.id}/cancel`, { reason: 'Supplier withdrew' });
  assert.equal((await f.supply.get(`/api/finance/prs/${pr.id}`)).status, 'approved');
  await assert.rejects(f.supply.post(`/api/finance/abstracts/${a.id}/cancel`, { reason: 'Supplier withdrew' }), status(403));
  await assert.rejects(f.head.post(`/api/finance/abstracts/${a.id}/cancel`, {}), /Give the reason/);
  await f.head.post(`/api/finance/abstracts/${a.id}/cancel`, { reason: 'Supplier withdrew its offer' });
  assert.equal((await f.supply.get(`/api/finance/rfqs/${r.id}`)).status, 'issued');
  // Per item now, without the depot (withdrew): the tech gets the UPS and keyboards, the trader the flash drives.
  x = await f.supply.post(`/api/finance/rfqs/${r.id}/quotes/${depotQ}/disqualify`, { reason: 'Withdrew its offer' });
  const b = await f.supply.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-15', basis: 'item' });
  assert.equal(b.no, '2026-07-0002', 'a cancelled abstract keeps its number');
  assert.deepEqual(b.lines.map((l) => l.award?.name), ['Naga Tech Solutions Corp.', 'Naga Tech Solutions Corp.', 'Metro Naga Trading']);
  await f.head.post(`/api/finance/abstracts/${b.id}/award`, { date: '2026-07-15' });
  const bv = await f.supply.get(`/api/finance/abstracts/${b.id}`);
  assert.equal(bv.toOrder.length, 2);
  for (const t of bv.toOrder) await f.supply.post('/api/finance/pos', { abstractId: b.id, supplierId: t.supplierId, date: '2026-07-16', deliveryDate: '2026-07-30', items: t.lines.map(poLine) });
  assert.equal((await f.supply.get(`/api/finance/rfqs/${r.id}`)).pos.filter((o) => o.status === 'draft').length, 2);

  // Find a document finds the abstract; the PR without an RFQ still goes straight to a PO.
  const found = await f.acct.get('/api/finance/find?q=2026-07-0002');
  assert.ok(found.some((d) => d.kind === 'Abstract of quotations' && d.href === `/abstracts/${b.id}`));
  const pr2 = await approvedPr(f, [{ description: 'Ream of paper', unit: 'ream', qty: 2, unitCost: 250 }]);
  const direct = await f.supply.post('/api/finance/pos', { prId: pr2.id, supplierId: f.sp.depot.id, deliveryDate: '2026-08-15', items: [{ description: 'Ream of paper', unit: 'ream', qty: 2, unitCost: 240, category: 'service', code: '50203010' }] });
  assert.equal(direct.rfqId, undefined);
});

test('abstract: ties are broken by the BAC, separation of duties, a failed canvass, fewer than three suppliers', async () => {
  const env = setup();
  const f = await office(env);
  const pr = await approvedPr(f, [{ description: 'Office table', unit: 'piece', qty: 2, unitCost: 5000 }]);
  // The administrator prepares this canvass and so cannot approve its award.
  const r = await f.admin.post('/api/finance/rfqs', { prId: pr.id, date: '2026-07-03', deadline: '2026-07-06', posting: 'PhilGEPS ref. 11002233' });
  await f.admin.post(`/api/finance/rfqs/${r.id}/issue`);
  // Posted on PhilGEPS: a supplier who answered the posting may quote and is added to the list.
  let x = await f.admin.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: f.sp.depot.id, date: '2026-07-05', prices: [4800] });
  assert.equal(x.sentTo[0].how, 'Responded to the posting');
  x = await f.admin.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: f.sp.tech.id, date: '2026-07-05', prices: [4800] });
  assert.equal(x.sentCount, 2);
  await assert.rejects(f.admin.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-07' }), /quoted the same lowest price for item 1 .*Break the tie/);
  const a = await f.admin.post(`/api/finance/rfqs/${r.id}/abstract`, { date: '2026-07-07', tieBreak: { 0: f.sp.tech.id }, remarks: 'Tie broken by drawing lots.' });
  assert.deepEqual(a.recommendedNames, ['Naga Tech Solutions Corp.']);
  assert.equal(a.fewSuppliers, true);
  await assert.rejects(f.admin.post(`/api/finance/abstracts/${a.id}/award`), /someone else/);
  await f.head.post(`/api/finance/abstracts/${a.id}/award`);

  // A failed canvass: every quotation above the ABC. Cancel the RFQ (a reason is required); a new RFQ can follow.
  const pr2 = await approvedPr(f, [{ description: 'Steel cabinet', unit: 'piece', qty: 1, unitCost: 9000 }]);
  const r2 = await f.supply.post('/api/finance/rfqs', { prId: pr2.id, date: '2026-07-03', deadline: '2026-07-06' });
  await f.supply.post(`/api/finance/rfqs/${r2.id}/issue`);
  await f.supply.post(`/api/finance/rfqs/${r2.id}/sent`, { supplierIds: [f.sp.depot.id], date: '2026-07-03' });
  await f.supply.post(`/api/finance/rfqs/${r2.id}/quotes`, { supplierId: f.sp.depot.id, date: '2026-07-05', prices: [9500] });
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r2.id}/abstract`, { date: '2026-07-07' }), /No responsive quotation within the ABC/);
  await assert.rejects(f.teach.post(`/api/finance/rfqs/${r2.id}/cancel`, { reason: 'x' }), status(403));
  await assert.rejects(f.supply.post(`/api/finance/rfqs/${r2.id}/cancel`, {}), /Give the reason/);
  const c = await f.supply.post(`/api/finance/rfqs/${r2.id}/cancel`, { reason: 'Failure of the canvass: the only quotation is above the ABC' });
  assert.equal(c.status, 'cancelled');
  const again = await f.supply.post('/api/finance/rfqs', { prId: pr2.id, date: '2026-07-08', deadline: '2026-07-12' });
  assert.equal(again.lines.length, 1);
  // The dashboard tells the approving officer of an abstract waiting for award.
  const pr3 = await approvedPr(f, [{ description: 'Whiteboard', unit: 'piece', qty: 1, unitCost: 3000 }]);
  const r3 = await f.supply.post('/api/finance/rfqs', { prId: pr3.id, date: '2026-07-03', deadline: '2026-07-06' });
  await f.supply.post(`/api/finance/rfqs/${r3.id}/issue`);
  await f.supply.post(`/api/finance/rfqs/${r3.id}/sent`, { supplierIds: [f.sp.depot.id, f.sp.tech.id, f.sp.trade.id], date: '2026-07-03' });
  await f.supply.post(`/api/finance/rfqs/${r3.id}/quotes`, { supplierId: f.sp.trade.id, date: '2026-07-04', prices: [2950] });
  assert.equal((await f.supply.get('/api/finance/dashboard')).queue.rfqsToCompare, 1);
  await f.supply.post(`/api/finance/rfqs/${r3.id}/abstract`, { date: '2026-07-07' });
  assert.equal((await f.head.get('/api/finance/dashboard')).queue.abstractsToApprove, 1);
  assert.equal((await f.supply.get('/api/finance/dashboard')).queue.abstractsToApprove, 0);
});

test('demo: one RFQ with three quotations, an abstract awarded and a PO from it; all removed with the demo', async () => {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  // One RFQ awarded; the others at their stages (out for quotations, a draft, one cancelled).
  assert.deepEqual(d.finRfqs.map((x) => x.status).sort(), ['awarded', 'cancelled', 'draft', 'issued']);
  assert.ok(d.finRfqs.every((x) => x.demo));
  const r = d.finRfqs.find((x) => x.status === 'awarded');
  assert.equal(r.quotes.length, 3);
  assert.equal(r.sentTo.length, 4);
  const [a] = d.finAbstracts;
  assert.equal(a.status, 'awarded');
  assert.equal(a.preparedBy, 'Edgar Manalo');
  assert.equal(a.awardedBy.name, 'Alicia Bautista');
  const po = d.finPos.find((o) => o.abstractId === a.id);
  assert.equal(po.status, 'draft');
  assert.equal(d.finCards.find((c) => c.id === po.supplierId).name, 'Bicol Office Depot, Inc.');
  assert.equal(po.total, 60200);
  assert.ok([r, a, po].every((x) => x.demo));
  // The other demo purchase orders are still made.
  assert.equal(d.finPos.filter((o) => !o.abstractId).length, 3);
  await admin.del('/api/admin/demo');
  assert.equal(env.db.data.finRfqs.length, 0);
  assert.equal(env.db.data.finAbstracts.length, 0);
});

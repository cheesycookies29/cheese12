// Semi-expendable property reports (COA Circular 2022-004, FMIS PL-109, PL-110, PL-111): the IIRUSP
// (several unserviceable items on one numbered report, inspected, then approved by someone else), the
// RegSPI (issues, returns on an RRSP, re-issues and disposals with each item's running balance) and the
// RSPI (the month's ICS issues and the entry they made, tied to the ledger).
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
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, supply, head, teach] = await Promise.all(['acct', 'supply', 'head', 'teach'].map(signIn));
  await acct.put('/api/finance/settings', { fiscalYear: 2026, offices: [{ code: 'ADM', name: 'Administrative Office' }, { code: 'CCS', name: 'College of Computing Studies' }] });
  const tina = await acct.post('/api/finance/cards', { kind: 'employee', name: 'Tina Teacher', office: 'CCS' });
  const omar = await acct.post('/api/finance/cards', { kind: 'employee', name: 'Omar Ocampo', office: 'ADM' });
  return { admin, acct, supply, head, teach, tina, omar };
}

test('IIRUSP, RegSPI and RSPI: several items on one report, two people, the registry with its balances, the monthly report tied to the ledger', async () => {
  const env = setup({ today: '2026-09-20' });
  const f = await office(env);
  const semi = (description, code, cost, extra = {}) => f.supply.post('/api/finance/property', { type: 'semi', code, description, cost, acquired: '2026-02-10', fund: '01', expensed: false, ...extra });
  const chair = await semi('Office chair, mesh back', '10406010', 4500);
  const printer = await semi('Laser printer, monochrome', '10405030', 17950);
  const cabinet = await semi('Steel filing cabinet, 4 drawers', '10406010', 12500, { expensed: true });
  const fan = await semi('Stand fan, 18"', '10405020', 2200);
  const spare = await semi('Wall clock (never issued)', '10405020', 850);
  const stf = await semi('Projector screen (STF)', '10405030', 6500, { fund: '05' });
  const truck = await f.supply.post('/api/finance/property', { type: 'ppe', code: '10606010', description: 'Service pick-up', cost: 1400000, acquired: '2026-01-05', fund: '01' });

  // ICS issues in September: two charge their cost to expense, the cabinet was expensed before ATLAS.
  const issue = (p, to, date, office = 'CCS') => f.supply.post(`/api/finance/property/${p.id}/issue`, { custodianId: to.id, date, office });
  await issue(chair, f.tina, '2026-09-01');
  await issue(printer, f.tina, '2026-09-01');
  await issue(cabinet, f.tina, '2026-09-02');
  await issue(fan, f.omar, '2026-09-02', 'ADM');

  // Returns get a Receipt of Returned Semi-expendable Property number; an issue after a return is a re-issue.
  const back = await f.supply.post(`/api/finance/property/${chair.id}/return`, { condition: 'Unserviceable', reason: 'Broken base', date: '2026-09-05' });
  const rrsp = back.history.at(-1);
  assert.equal(rrsp.docKind, 'RRSP');
  assert.match(rrsp.docNo, /^2026-09-\d{4}$/);
  await f.supply.post(`/api/finance/property/${cabinet.id}/return`, { condition: 'Serviceable', date: '2026-09-06' });
  const again = await issue(cabinet, f.omar, '2026-09-07', 'ADM');
  assert.equal(again.history.at(-1).action, 'Re-issued (ICS)');
  await f.supply.post(`/api/finance/property/${printer.id}/return`, { condition: 'Unserviceable', date: '2026-09-08' });
  await f.supply.post(`/api/finance/property/${fan.id}/return`, { condition: 'Unserviceable', date: '2026-09-08' });

  // What can go on a report: semi-expendable property in the supply office, not yet reported.
  const eligible = (await f.supply.get('/api/finance/iirusps/eligible')).map((p) => p.propertyNo);
  assert.ok([chair, printer, fan, spare, stf].every((p) => eligible.includes(p.propertyNo)));
  assert.ok(!eligible.includes(cabinet.propertyNo) && !eligible.includes(truck.propertyNo));

  // The report's checks.
  const base = { date: '2026-09-10', inspectedBy: 'Inspection Committee', inspectedOn: '2026-09-09', reason: 'Unserviceable after inspection' };
  const item = (p, mode = 'destruction', extra = {}) => ({ propertyId: p.id, mode, ...extra });
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [item(truck)] }), /property, plant and equipment/);
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [item(cabinet)] }), /return it to the supply office first/);
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [item(chair), item(stf)] }), /one fund cluster/);
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [item(chair), item(chair)] }), /listed twice/);
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [item(chair, 'other')] }), /Others: say how/);
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, inspectedBy: '', items: [item(chair)] }), /Who inspected it/);
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [] }), /at least one item/);
  await assert.rejects(f.head.post('/api/finance/iirusps', { ...base, items: [item(chair)] }), status(403));

  // Four items on one report, one number; each item points to it and stays on the books.
  const r = await f.supply.post('/api/finance/iirusps', { ...base, items: [item(chair), item(printer, 'sale-auction', { appraised: 1500 }), item(fan, 'other', { modeOther: 'Donation to a barangay day care center' }), item(spare, 'transfer')] });
  assert.match(r.no, /^2026-09-\d{4}$/);
  assert.equal(r.status, 'reported');
  assert.deepEqual(r.items.map((i) => [i.mode, i.column]), [['destruction', 'destruction'], ['sale-auction', 'sale'], ['other', 'other'], ['transfer', 'transfer']]);
  assert.equal(r.items[2].modeLabel, 'Donation to a barangay day care center');
  assert.equal(r.totalCost, 4500 + 17950 + 2200 + 850);
  for (const p of [chair, printer, fan, spare]) {
    const x = await f.supply.get(`/api/finance/property/${p.id}`);
    assert.equal(x.disposalProposal.docNo, r.no);
    assert.equal(x.disposalProposal.iiruspId, r.id);
    assert.notEqual(x.status, 'disposed');
  }
  await assert.rejects(f.supply.post('/api/finance/iirusps', { ...base, items: [item(chair)] }), new RegExp(`already reported for disposal \\(IIRUSP ${r.no}\\)`));
  await assert.rejects(f.supply.post(`/api/finance/property/${chair.id}/issue`, { custodianId: f.tina.id }), /reported for disposal/);

  // One item is taken off the report (with the reason); it stays listed as withdrawn, never deleted.
  await assert.rejects(f.supply.post(`/api/finance/iirusps/${r.id}/withdraw`, { propertyId: fan.id }), /Give the reason/);
  let w = await f.supply.post(`/api/finance/iirusps/${r.id}/withdraw`, { propertyId: fan.id, reason: 'Can be repaired' });
  assert.equal(w.status, 'reported');
  assert.deepEqual(w.items.map((i) => i.status), ['reported', 'reported', 'withdrawn', 'reported']);
  assert.equal(w.count, 3);
  assert.equal((await f.supply.get(`/api/finance/property/${fan.id}`)).disposalProposal, undefined);

  // Step 2: someone else approves the whole report. Not the reporter, not from one item of several.
  await assert.rejects(f.supply.post(`/api/finance/iirusps/${r.id}/approve`, {}), status(403));
  await assert.rejects(f.head.post(`/api/finance/property/${chair.id}/disposal/approve`, { date: '2026-09-12' }), /one of 3 on IIRUSP/);
  await assert.rejects(f.head.post(`/api/finance/iirusps/${r.id}/approve`, { date: '2026-09-09' }), /dated before the report/);
  await assert.rejects(f.head.post(`/api/finance/iirusps/${r.id}/approve`, { date: '2026-09-25' }), /future/);
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { witness: 'COA' }), /after the disposal is approved/);
  const ok = await f.head.post(`/api/finance/iirusps/${r.id}/approve`, { date: '2026-09-12' });
  assert.equal(ok.status, 'approved');
  assert.equal(ok.decision.by, 'Hector Head');
  assert.deepEqual(ok.items.map((i) => i.status), ['disposed', 'disposed', 'withdrawn', 'disposed']);
  await assert.rejects(f.head.post(`/api/finance/iirusps/${r.id}/reject`, { reason: 'x' }), /already decided/);
  const gone = await f.supply.get(`/api/finance/property/${printer.id}`);
  assert.equal(gone.status, 'disposed');
  assert.deepEqual([gone.disposal.docNo, gone.disposal.iiruspId, gone.disposal.reportedBy, gone.disposal.approvedBy], [r.no, r.id, 'Sam Supply', 'Hector Head']);
  assert.equal(gone.history.at(-1).docKind, 'IIRUSP');
  // Issued items were expensed on issue and post nothing; the clock never issued is still inventory: a loss.
  const journals = await f.acct.get('/api/finance/journals?journal=GJ');
  const loss = journals.filter((j) => j.source?.kind === 'iirusp');
  assert.equal(loss.length, 1);
  assert.match(loss[0].particulars, new RegExp(`Wall clock.*IIRUSP ${r.no}`));

  // How it was carried out: the witness, and the O.R. of what was sold.
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15', witness: 'COA Auditor', sales: { [chair.id]: { orNo: '1', amount: 10 } } }), /was not sold/);
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15', witness: 'COA Auditor', sales: { [printer.id]: { amount: 1600 } } }), /official receipt number/);
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15' }), /witnessed/);
  assert.ok((await f.supply.get(`/api/finance/find?q=${r.no}`)).some((x) => x.href === `/iirusps/${r.id}`), 'Find a document finds the IIRUSP');
  // The sale's O.R. is one issued in ATLAS, for the fund, coded to Sale of Unserviceable Property.
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15', witness: 'COA Auditor', sales: { [printer.id]: { orNo: '8812345', amount: 1600 } } }), /O\.R\. 8812345 is not an official receipt issued in ATLAS/);
  env.db.data.finReceipts.push({ id: 'or-sale', no: '8812345', fund: '01', date: '2026-09-15', status: 'issued', lines: [{ code: '40601020', amount: 1600 }], total: 1600 });
  await assert.rejects(f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15', witness: 'COA Auditor', sales: { [printer.id]: { orNo: '8812345', amount: 1700 } } }), /add up to ₱1,700/);
  const done = await f.supply.put(`/api/finance/iirusps/${r.id}/disposition`, { date: '2026-09-15', witness: 'COA Auditor', sales: { [printer.id]: { orNo: '8812345', amount: 1600 } } });
  assert.deepEqual([done.disposition.witness, done.items[1].orNo, done.totalSales], ['COA Auditor', '8812345', 1600]);

  // A one-item report from the property page (the IIRUP button for semi-expendable property) is an IIRUSP.
  await f.supply.post(`/api/finance/property/${fan.id}/dispose`, { mode: 'Destruction (beyond repair)', inspectedBy: 'Inspection Committee', date: '2026-09-16' });
  const one = (await f.supply.get('/api/finance/iirusps?status=reported'))[0];
  assert.equal(one.items.length, 1);
  assert.notEqual(one.no, r.no, 'each report has its own number');
  assert.equal(one.items[0].modeLabel, 'Destruction (beyond repair)');
  // The approver's dashboard counts the report, not its items.
  assert.equal((await f.head.get('/api/finance/dashboard')).queue.iiruspsToApprove, 1);
  const fanGone = await f.head.post(`/api/finance/property/${fan.id}/disposal/approve`, { date: '2026-09-16' });
  assert.equal(fanGone.status, 'disposed');
  assert.equal((await f.supply.get(`/api/finance/iirusps/${one.id}`)).status, 'approved');

  // RegSPI, September, fund 01: every issue, return, re-issue and disposal with the item's balance.
  const reg = await f.supply.get('/api/finance/regspi?fund=01&from=2026-09-01&to=2026-09-30');
  const rows = (p) => reg.rows.filter((x) => x.propertyId === p.id);
  assert.deepEqual(rows(cabinet).map((x) => [x.event, x.balance]), [['issue', 1], ['return', 0], ['reissue', 1]]);
  assert.deepEqual(rows(chair).map((x) => [x.event, x.balance]), [['issue', 1], ['return', 0], ['dispose', 0]]);
  assert.equal(rows(chair)[1].reference, `RRSP ${rrsp.docNo}`);
  assert.match(rows(chair)[2].reference, new RegExp(`IIRUSP ${r.no}`));
  assert.equal(rows(cabinet)[2].reissued.to, 'ADM · Omar Ocampo');
  assert.equal(rows(cabinet)[1].returned.from, 'CCS · Tina Teacher');
  assert.equal(rows(spare).length, 0, 'never issued: not on the registry');
  assert.deepEqual(reg.totals, { issued: 4, returned: 4, reissued: 1, disposed: 3, balance: 1, amount: 12500 });
  // By value class (high value from ₱5,000), and a period after the events carries the balance.
  const high = await f.supply.get('/api/finance/regspi?fund=01&from=2026-09-01&to=2026-09-30&valueClass=high');
  assert.deepEqual([...new Set(high.rows.map((x) => x.propertyNo))].sort(), [printer.propertyNo, cabinet.propertyNo].sort());
  const later = await f.supply.get('/api/finance/regspi?fund=01&from=2026-09-18&to=2026-09-20');
  assert.deepEqual([later.rows.length, later.totals.balance, later.totals.amount], [0, 1, 12500]);
  await assert.rejects(f.supply.get('/api/finance/regspi?fund=01&from=2026-09-30&to=2026-09-01'), /ends before it starts/);

  // RSPI, September, fund 01: the ICS issues, the entry they made, and the tie to the ledger.
  const rs = await f.supply.get('/api/finance/rspi?fund=01&month=2026-09');
  assert.equal(rs.serialNo, '01-2026-09');
  assert.deepEqual(rs.rows.map((x) => [x.propertyNo, x.event, Boolean(x.jevNo)]), [[chair.propertyNo, 'issue', true], [printer.propertyNo, 'issue', true], [cabinet.propertyNo, 'issue', false], [fan.propertyNo, 'issue', true], [cabinet.propertyNo, 'reissue', false]]);
  assert.match(rs.rows.find((x) => x.propertyNo === cabinet.propertyNo && x.event === 'issue').remark, /expensed/i);
  assert.deepEqual(rs.recap.map((x) => [x.expense, x.code, x.amount]), [['50203210', '10405020', 2200], ['50203210', '10405030', 17950], ['50203220', '10406010', 4500]]);
  assert.equal(rs.total, 24650);
  assert.deepEqual(rs.ledger, { issues: 24650, other: 850, agrees: true }, 'the clock written off is a credit too, but not an issue');
  assert.equal((await f.supply.get('/api/finance/rspi?fund=05&month=2026-09')).rows.length, 0);

  // Read access is for the finance offices only; every change is in the audit trail.
  await assert.rejects(f.teach.get('/api/finance/regspi'), status(403));
  await assert.rejects(f.teach.get('/api/finance/rspi'), status(403));
  await assert.rejects(f.teach.get(`/api/finance/iirusps/${r.id}`), status(403));
  const audit = (await f.acct.get('/api/finance/audit')).map((a) => a.action).join('\n');
  assert.match(audit, new RegExp(`Reported IIRUSP ${r.no}: 4 unserviceable items`));
  assert.match(audit, new RegExp(`IIRUSP ${r.no} approved`));
  assert.match(audit, /disposition recorded/);
});

test('IIRUSP: not approved with a reason, or withdrawn whole; the items go back to the supply office', async () => {
  const env = setup({ today: '2026-09-20' });
  const f = await office(env);
  const semi = (description) => f.supply.post('/api/finance/property', { type: 'semi', code: '10406010', description, cost: 3000, acquired: '2026-02-10', fund: '01' });
  const a = await semi('Monobloc chair A');
  const b = await semi('Monobloc chair B');
  const r = await f.supply.post('/api/finance/iirusps', { date: '2026-09-10', inspectedBy: 'Inspection Committee', items: [{ propertyId: a.id, mode: 'destruction' }, { propertyId: b.id, mode: 'sale-negotiated' }] });
  await assert.rejects(f.head.post(`/api/finance/iirusps/${r.id}/reject`, {}), /Give the reason/);
  const no = await f.head.post(`/api/finance/iirusps/${r.id}/reject`, { reason: 'Have them repaired first' });
  assert.equal(no.status, 'not-approved');
  assert.deepEqual(no.items.map((i) => i.status), ['not-approved', 'not-approved']);
  const pa = await f.supply.get(`/api/finance/property/${a.id}`);
  assert.equal(pa.status, 'in-stock');
  assert.equal(pa.disposalProposal, undefined);
  assert.equal(pa.history.at(-1).action, 'Disposal not approved');
  // Reported again (a new number), then withdrawn whole.
  const r2 = await f.supply.post('/api/finance/iirusps', { date: '2026-09-11', inspectedBy: 'Inspection Committee', items: [{ propertyId: a.id, mode: 'destruction' }, { propertyId: b.id, mode: 'destruction' }] });
  assert.notEqual(r2.no, r.no);
  const w = await f.supply.post(`/api/finance/iirusps/${r2.id}/withdraw`, { reason: 'Wrong items' });
  assert.equal(w.status, 'withdrawn');
  await assert.rejects(f.head.post(`/api/finance/iirusps/${r2.id}/approve`, {}), /already decided/);
  assert.equal((await f.supply.get('/api/finance/iirusps')).length, 2, 'both reports are kept');
  // Someone who may both report and approve (the administrator) still cannot approve their own report.
  const own = await f.admin.post('/api/finance/iirusps', { date: '2026-09-12', inspectedBy: 'Inspection Committee', items: [{ propertyId: a.id, mode: 'destruction' }] });
  await assert.rejects(f.admin.post(`/api/finance/iirusps/${own.id}/approve`, { date: '2026-09-12' }), (e) => e.status === 403 && /someone other than the one who reported it/.test(e.message));
  assert.equal((await f.head.post(`/api/finance/iirusps/${own.id}/approve`, { date: '2026-09-12' })).status, 'approved');
});

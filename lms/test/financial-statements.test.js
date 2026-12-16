// ATLAS Finance: the full set of financial statements (PL-92, PL-94): the Statement of Changes in
// Net Assets/Equity, the Statement of Cash Flows (direct method) with its activity map, and the
// Notes to the Financial Statements (versions, finalize, reopen). The cash flow case is checked by
// hand; a non-cash entry and a transfer between cash accounts must not appear.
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
  await mk('cashier', 'cash', 'Cora Cashier');
  await mk('approver', 'head', 'Hector Head');
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, cash, head] = await Promise.all(['acct', 'cash', 'head'].map(signIn));
  await acct.put('/api/finance/settings', { fiscalYear: 2026, signatories: { accountant: { name: 'Alma Accountant', title: 'Chief Accountant' }, head: { name: 'Hector Head', title: 'University President' } } });
  // A manual entry, posted: [[code, debit, credit], ...]
  const jev = (date, fund, particulars, lines) => acct.post('/api/finance/journals', { date, fund, journal: 'GJ', particulars, post: true, lines: lines.map(([code, debit, credit]) => ({ code, debit: debit || 0, credit: credit || 0 })) });
  return { admin, acct, cash, head, jev };
}

const item = (sf, id) => sf.current.sections.flatMap((s) => [...s.inflows, ...s.outflows]).find((x) => x.id === id)?.amount || 0;
const section = (sf, activity) => sf.current.sections.find((s) => s.activity === activity);

test('cash flows by the direct method: a hand-checked case reconciles; non-cash entries and transfers stay out', async () => {
  const env = setup(); // today: 2026-08-10
  const f = await office(env);
  // Fund 05. Beginning balances, tagged as the opening entry.
  const open = await f.jev('2026-01-01', '05', 'Beginning balance of cash in bank', [['10102020', 500000], ['30101010', 0, 500000]]);
  await assert.rejects(f.cash.put(`/api/finance/statements/entry-tags/${open.id}`, { tag: 'opening' }), status(403));
  await f.acct.put(`/api/finance/statements/entry-tags/${open.id}`, { tag: 'opening' });
  // Fund 01: the NCA, through the budget office's route.
  await f.jev('2026-01-10', '01', 'Receipt of NCA', [['10104040', 800000], ['40301010', 0, 800000]]);
  // A receivable (no cash), then its collection with other fees, then the deposit (a transfer).
  await f.jev('2026-01-20', '05', 'Tuition billed to CHED (accrual)', [['10301010', 2000], ['40202010', 0, 2000]]);
  await f.jev('2026-02-01', '05', 'Collections', [['10101010', 12000], ['40202010', 0, 10000], ['10301010', 0, 2000]]);
  const deposit = await f.jev('2026-02-02', '05', 'Deposit of collections', [['10102020', 12000], ['10101010', 0, 12000]]);
  // A payment split between an expense and equipment, with tax withheld: ₱64,350 paid in proportion 5,000 : 60,000.
  await f.jev('2026-03-01', '05', 'Supplies and an air conditioner', [['50203010', 5000], ['10605020', 60000], ['20201010', 0, 650], ['10102020', 0, 64350]]);
  await f.jev('2026-04-10', '05', 'Remittance of the tax withheld', [['20201010', 650], ['10102020', 0, 650]]);
  // Non-cash: depreciation, and an accrued expense.
  const dep = await f.jev('2026-04-30', '05', 'Depreciation for April', [['50501050', 1000], ['10605021', 0, 1000]]);
  await f.jev('2026-05-05', '05', 'Electricity accrued', [['50204020', 4000], ['20101010', 0, 4000]]);
  // A payment and its reversal: no flow left.
  const wrong = await f.jev('2026-05-10', '05', 'Payment entered twice', [['50299990', 3000], ['10102020', 0, 3000]]);
  await f.acct.post(`/api/finance/journals/${wrong.id}/reverse`, { reason: 'Entered twice', date: '2026-05-11' });
  // A correction of a prior year's error, paid in cash, straight to Accumulated Surplus/(Deficit).
  const fix = await f.jev('2026-06-01', '05', 'Unrecorded 2025 expense paid', [['30101010', 1500], ['10102020', 0, 1500]]);

  const sf = await f.acct.get('/api/finance/statements/cash-flows?fy=2026&fund=05');
  assert.equal(sf.to, '2026-08-10'); // this year: to date
  assert.deepEqual([item(sf, 'income'), item(sf, 'receivables'), section(sf, 'operating').totalIn], [10000, 2000, 12000]);
  assert.deepEqual([item(sf, 'expenses'), item(sf, 'remit'), item(sf, 'adjOut'), section(sf, 'operating').totalOut], [4950, 650, 1500, 7100]);
  assert.equal(section(sf, 'operating').net, 4900);
  assert.deepEqual([item(sf, 'ppe'), section(sf, 'investing').net, section(sf, 'financing').net], [59400, -59400, 0]);
  assert.equal(sf.current.netChange, -54500);
  assert.deepEqual(sf.current.beginning, { books: 0, opening: 500000, total: 500000 });
  assert.deepEqual(sf.current.ending, { computed: 445500, books: 445500, difference: 0 });
  assert.equal(sf.current.transfers, 1); // the deposit
  // The entries behind a line come when that line is asked for (?item=), not with the statement.
  assert.deepEqual(sf.current.details, {});
  const details = {};
  for (const { id } of sf.current.sections.flatMap((s) => [...s.inflows, ...s.outflows])) Object.assign(details, (await f.acct.get(`/api/finance/statements/cash-flows?fy=2026&fund=05&item=${id}`)).current.details);
  // The non-cash entries and the deposit are nowhere in the statement; the reversal nets to nothing.
  const jevs = Object.values(details).flat();
  assert.ok(!jevs.some((d) => d.journalId === dep.id || d.code === '50501050' || d.code === '50204020'), 'a non-cash entry appears');
  assert.ok(!jevs.some((d) => d.journalId === deposit.id), 'a transfer between cash accounts appears');
  assert.deepEqual(details.expenses.map((d) => d.amount).sort((a, b) => a - b), [-3000, 3000, 4950]);
  assert.equal(sf.previous, null); // no books before 2026

  // Consolidated: fund 01's NCA too; each fund reconciles.
  const all = await f.acct.get('/api/finance/statements/cash-flows?fy=2026');
  assert.equal(item(all, 'nca'), 800000);
  assert.equal(all.current.netChange, 745500);
  assert.deepEqual(all.current.ending, { computed: 1245500, books: 1245500, difference: 0 });
  assert.deepEqual(all.funds.map((x) => [x.fund, x.netChange, x.difference]), [['01', 800000, 0], ['05', -54500, 0], ['07', 0, 0]]);
  // Year to date as of a month.
  const march = await f.acct.get('/api/finance/statements/cash-flows?fy=2026&fund=05&month=2026-03');
  assert.deepEqual([march.to, march.current.netChange, march.current.ending.difference], ['2026-03-31', -52350, 0]);
  await assert.rejects(f.acct.get('/api/finance/statements/cash-flows?fy=2026&month=2025-03'), /same year/);

  // The activity map: the accountant changes an account's line item; it is in the audit trail.
  const map = await f.cash.get('/api/finance/statements/cash-flow-map');
  assert.deepEqual(map.accounts.find((a) => a.code === '10605020').default, { in: 'ppeSale', out: 'ppe' });
  assert.ok(!map.accounts.some((a) => a.code.startsWith('101')), 'cash accounts are not mapped');
  await assert.rejects(f.cash.put('/api/finance/statements/cash-flow-map/50203010', { in: 'otherIn', out: 'inventory' }), status(403));
  await assert.rejects(f.acct.put('/api/finance/statements/cash-flow-map/50203010', { in: 'inventory', out: 'inventory' }), /line item for cash received/);
  await assert.rejects(f.acct.put('/api/finance/statements/cash-flow-map/10102020', { in: 'otherIn', out: 'otherOut' }), /cash itself/);
  await f.acct.put('/api/finance/statements/cash-flow-map/50203010', { in: 'otherIn', out: 'inventory' });
  const sf2 = await f.acct.get('/api/finance/statements/cash-flows?fy=2026&fund=05');
  assert.deepEqual([item(sf2, 'expenses'), item(sf2, 'inventory'), sf2.current.ending.difference], [0, 4950, 0]);
  const audit = await f.acct.get('/api/finance/audit?kind=statements');
  assert.match(audit[0].action, /Cash flow map: 50203010 Office Supplies Expenses changed from \[in: Other receipts \(operating\); out: Payment of expenses \(operating\)\] to \[.*Purchase of inventories/);
  await f.acct.put('/api/finance/statements/cash-flow-map/50203010', { reset: true });
  assert.equal(env.db.data.finCashFlowMap.length, 0);

  // The Statement of Changes in Net Assets/Equity for the same fund.
  const ce = await f.acct.get('/api/finance/statements/changes?fy=2026&fund=05');
  const t = (x) => x.surplus + x.capital + x.revaluation;
  const c = ce.current;
  assert.deepEqual([t(c.beforeOpening), t(c.opening), t(c.beginning)], [0, 500000, 500000]);
  // A journal entry to Accumulated Surplus/(Deficit) is not assumed to be an error: it waits to be tagged.
  assert.deepEqual([t(c.error), t(c.untagged), t(c.restated), t(c.surplus), t(c.other), t(c.ending), t(c.books), c.difference], [0, -1500, 500000, 2000, 0, 500500, 500500, 0]);
  // The surplus agrees with the Statement of Financial Performance; the ending with the Statement of Financial Position.
  const perf = await f.acct.get('/api/finance/statements/performance?fund=05&from=2026-01-01&to=2026-08-10');
  const pos = await f.acct.get('/api/finance/statements/position?fund=05&asOf=2026-08-10');
  assert.equal(perf.totals.surplus, t(c.surplus));
  assert.equal(pos.totals.equity, t(c.ending));
  assert.deepEqual(c.entries.map((e) => [e.jevNo, e.tag, e.amount]).sort(), [[open.jevNo, 'opening', 500000], [fix.jevNo, 'untagged', -1500]].sort());
  // The accountant retags the correction; it moves to the other changes and the trail says so.
  await assert.rejects(f.acct.put(`/api/finance/statements/entry-tags/${dep.id}`, { tag: 'error' }), /does not post to a net assets\/equity/);
  await f.acct.put(`/api/finance/statements/entry-tags/${fix.id}`, { tag: 'other' });
  const ce2 = await f.acct.get('/api/finance/statements/changes?fy=2026&fund=05');
  assert.deepEqual([t(ce2.current.error), t(ce2.current.other), t(ce2.current.ending)], [0, -1500, 500500]);
  assert.match((await f.acct.get('/api/finance/audit?kind=statements'))[0].action, new RegExp(`JEV ${fix.jevNo} tagged as "Other change`));
  // Consolidated, with a summary per fund.
  const ceAll = await f.acct.get('/api/finance/statements/changes?fy=2026');
  assert.deepEqual(ceAll.funds.map((x) => [x.fund, x.beginning, x.surplus, x.ending]), [['01', 0, 800000, 800000], ['05', 500000, 2000, 500500], ['07', 0, 0, 0]]);
  assert.equal(ceAll.current.difference, 0);
  await assert.rejects(f.cash.put(`/api/finance/statements/entry-tags/${fix.id}`, { tag: 'error' }), status(403));
});

test('notes to the financial statements: figures from the books, versions, finalize (frozen) and reopen with a reason; closing and the prior year', async () => {
  const env = setup({ today: '2027-02-10' });
  const f = await office(env);
  await f.jev('2025-12-31', '05', 'Beginning balance', [['10102020', 100000], ['30101010', 0, 100000]]);
  await f.jev('2026-03-01', '05', 'Collections', [['10102020', 40000], ['40202010', 0, 40000]]);
  await f.jev('2026-04-01', '05', 'Janitorial services', [['50212020', 15000], ['10102020', 0, 15000]]);
  await f.jev('2026-05-01', '05', 'Equipment bought', [['10605030', 60000], ['10102020', 0, 60000]]);
  await f.jev('2026-12-31', '05', 'Depreciation', [['50501050', 6000], ['10605031', 0, 6000]]);
  // Year-end closing of 2026: not a change in net assets/equity, and not a cash flow.
  await f.acct.post('/api/finance/closing', { year: 2026, fund: '05' });
  await f.jev('2027-01-15', '05', 'Collections', [['10102020', 5000], ['40202010', 0, 5000]]);

  const ce = await f.acct.get('/api/finance/statements/changes?fy=2026&fund=05');
  const t = (x) => x.surplus + x.capital + x.revaluation;
  assert.deepEqual([t(ce.current.beginning), t(ce.current.surplus), t(ce.current.ending), ce.current.difference], [100000, 19000, 119000, 0]);
  assert.ok(ce.previous, 'the prior year (2025) has books');
  assert.deepEqual([t(ce.previous.beginning), t(ce.previous.other), t(ce.previous.untagged), t(ce.previous.ending)], [0, 0, 100000, 100000]);
  const ce27 = await f.acct.get('/api/finance/statements/changes?fy=2027&fund=05');
  assert.deepEqual([t(ce27.current.beginning), t(ce27.current.surplus), t(ce27.current.ending), ce27.current.difference], [119000, 5000, 124000, 0]);
  await assert.rejects(f.acct.put(`/api/finance/statements/entry-tags/${env.db.data.finJournals.find((j) => j.source?.kind === 'closing').id}`, { tag: 'other' }), /closing entry/);

  const sf = await f.acct.get('/api/finance/statements/cash-flows?fy=2027&fund=05');
  assert.deepEqual([sf.current.beginning.total, sf.current.netChange, sf.current.ending.difference], [65000, 5000, 0]);
  assert.ok(sf.previous, 'a comparative column for 2026');
  assert.deepEqual([sf.previous.sections[0].net, sf.previous.sections[1].net, sf.previous.netChange, sf.previous.ending.books], [25000, -60000, -35000, 65000]);

  // The notes: the template, with figures from the books.
  const n0 = await f.acct.get('/api/finance/statements/notes?fy=2026&fund=05');
  assert.equal(n0.status, 'new');
  assert.equal(n0.sections.length, 14);
  const cash = n0.sections.find((s) => s.key === 'cash');
  assert.deepEqual(cash.figures.rows, [{ label: '10102020 Cash in Bank-Local Currency, Current Account', values: [65000, 100000] }]);
  const ppe = n0.sections.find((s) => s.key === 'ppe').figures;
  // Cost Jan 1, additions, disposals, cost Dec 31, accumulated depreciation Jan 1, depreciation, on disposals, Dec 31, carrying amount.
  assert.deepEqual(ppe[0].rows[0].values, [0, 60000, 0, 60000, 0, 6000, 0, 6000, 54000]);
  assert.deepEqual(ppe[1].rows[0].values, [0, 0, 60000, -60000]); // no property records: the difference shows
  assert.deepEqual(n0.sections.find((s) => s.key === 'revenue').figures.rows, [{ label: 'Service and Business Income', values: [40000, 0] }]);
  assert.match(n0.sections.find((s) => s.key === 'compliance').text, /Philippine Public Sector Accounting Standards/);

  const edit = (n, changes) => n.sections.map((s) => ({ key: s.key, title: s.title, text: changes[s.key] ?? s.text }));
  await assert.rejects(f.cash.put('/api/finance/statements/notes', { fy: 2026, sections: edit(n0, {}) }), status(403));
  await assert.rejects(f.acct.put('/api/finance/statements/notes', { fy: 2026, sections: edit(n0, {}).filter((s) => s.key !== 'events') }), /cannot be removed/);
  const v1 = await f.acct.put('/api/finance/statements/notes', { fy: 2026, fund: '05', sections: edit(n0, { general: 'Lancaster State University, a chartered state university.' }) });
  assert.deepEqual([v1.status, v1.version], ['draft', 1]);
  assert.equal((await f.acct.put('/api/finance/statements/notes', { fy: 2026, sections: edit(v1, {}) })).version, 1); // nothing changed: no new version
  const custom = [...edit(v1, { events: 'None.' }), { key: 'custom-grants', title: 'Grants received', text: 'From CHED.' }];
  const v2 = await f.acct.put('/api/finance/statements/notes', { fy: 2026, sections: custom });
  assert.deepEqual([v2.version, v2.sections.length, v2.sections.at(-1).title, v2.versions.length], [2, 15, 'Grants received', 2]);
  const old = await f.acct.get('/api/finance/statements/notes?fy=2026&version=1');
  assert.equal(old.sections.find((s) => s.key === 'events').text.startsWith('[Describe'), true);

  // Finalize: locked, figures frozen; a later entry in 2026 shows as a change, not in the notes.
  await assert.rejects(f.acct.post('/api/finance/statements/notes/finalize', { fy: 2027 }), /not over yet/);
  const fin = await f.acct.post('/api/finance/statements/notes/finalize', { fy: 2026, fund: '05' });
  assert.deepEqual([fin.status, fin.figuresFrozen, fin.changedSinceFinal], ['final', true, false]);
  await assert.rejects(f.acct.put('/api/finance/statements/notes', { fy: 2026, sections: custom }), /are final/);
  await f.jev('2026-12-30', '05', 'Late collection', [['10102020', 1000], ['40202010', 0, 1000]]);
  const after = await f.acct.get('/api/finance/statements/notes?fy=2026&fund=05');
  assert.equal(after.changedSinceFinal, true);
  assert.deepEqual(after.sections.find((s) => s.key === 'cash').figures.rows[0].values, [65000, 100000]); // as finalized
  // Reopen: a reason is required; the history keeps it.
  await assert.rejects(f.acct.post('/api/finance/statements/notes/reopen', { fy: 2026 }), /reason/);
  const re = await f.acct.post('/api/finance/statements/notes/reopen', { fy: 2026, fund: '05', reason: 'Late collection booked' });
  assert.deepEqual([re.status, re.figuresFrozen], ['draft', false]);
  assert.deepEqual(re.history.map((h) => h.action), ['Reopened', 'Finalized (version 2)', 'Saved version 2', 'Saved version 1']);
  assert.equal(re.history[0].reason, 'Late collection booked');
  assert.ok((await f.acct.get('/api/finance/audit?kind=statements')).some((a) => /Reopened the Notes .* 2026: Late collection booked/.test(a.action)));
  // Read-only for other finance staff.
  assert.equal((await f.cash.get('/api/finance/statements/notes?fy=2026')).version, 2);
});

test('the demo school\'s statements: the cash flow statement reconciles, property bought is investing, the beginning balances are the opening', async () => {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const acct = env.client();
  await acct.post('/api/hub/login', { username: 'accountant.demo', password: 'demo1234' });
  const fy = env.db.data.finSettings.fiscalYear;
  const sf = await acct.get(`/api/finance/statements/cash-flows?fy=${fy}`);
  assert.equal(sf.current.ending.difference, 0);
  assert.ok(sf.funds.every((x) => x.difference === 0), 'every fund reconciles');
  assert.ok(sf.current.beginning.opening > 0, 'the demo\'s beginning balances are the opening');
  assert.ok(item(sf, 'nca') > 0 && item(sf, 'income') > 0 && item(sf, 'ppe') > 0, 'NCA, collections and property bought');
  assert.ok(sf.current.traced > 0, 'a payment on a delivery is traced to what was delivered');
  const ce = await acct.get(`/api/finance/statements/changes?fy=${fy}`);
  assert.equal(ce.current.difference, 0);
  assert.ok(ce.current.beginning.surplus > 0);
  const notes = await acct.get(`/api/finance/statements/notes?fy=${fy}`);
  const ppeNote = notes.sections.find((s) => s.key === 'ppe').figures;
  assert.ok(ppeNote[0].rows.length > 0);
  // The demo's beginning balances of property are the balance at January 1, not additions.
  const buildings = ppeNote[0].rows.find((r) => r.label === 'Buildings');
  assert.deepEqual(buildings.values.slice(0, 2), [18500000, 0]);
  assert.ok(ppeNote[1].rows.every((r) => r.values[3] === 0), 'the property records agree with the books');
  // Removing the demo removes its tags and map with it.
  await admin.del('/api/admin/demo');
  assert.equal(env.db.data.finJournals.length, 0);
});

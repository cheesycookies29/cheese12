// The financial statements (PPSAS 1 and 2, GAM for NGAs), one picker for all of them: the Statement
// of Financial Position and the Statement of Financial Performance (accounts.js shows them side by
// side), the Statement of Changes in Net Assets/Equity, the Statement of Cash Flows (direct method),
// the Notes to the Financial Statements, and the full set to print. Also the cash flow map that the
// Finance settings shows (Finance settings → Cash flow map).
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, downloadFile, toCsv, badge, confirmDialog } from '../../ui.js';
import { fin, can, num, fy, fundOptions } from '../state.js';

export const STATEMENT_TABS = [
  ['main', 'Position & performance', 'Statement of Financial Position and Statement of Financial Performance'],
  ['changes', 'Changes in net assets/equity', 'Statement of Changes in Net Assets/Equity'],
  ['cashflows', 'Cash flows', 'Statement of Cash Flows (direct method)'],
  ['notes', 'Notes', 'Notes to the Financial Statements'],
  ['set', 'Full set', 'All the statements and the notes, to print'],
];
export const statementTabs = (st, query = {}) => {
  const keep = new URLSearchParams(Object.fromEntries(['fund', 'fy', 'month'].filter((k) => query[k] !== undefined && query[k] !== '').map((k) => [k, query[k]])));
  return html`<nav class="tabs no-print" aria-label="Statements">${STATEMENT_TABS.map(([k, l, t]) => html`<a href="#/statements?st=${k}${keep.toString() ? `&${keep}` : ''}" class="${k === st ? 'active' : ''}" title="${t}">${l}</a>`)}</nav>`;
};
const sig = () => fin.settings.signatories;
export const signRow = (cls = '') => html`<div class="fs-sign ${cls}"><div><span>Certified correct:</span><strong>${sig().accountant.name || ' '}</strong><small>${sig().accountant.title}</small></div><div><span>Approved:</span><strong>${sig().head.name || ' '}</strong><small>${sig().head.title}</small></div></div>`;
const stHead = (title, fundLabel, when) => html`<header class="st-head"><strong>${fin.settings.entity.name}</strong><span class="st-title">${title}</span><span>${fundLabel}</span><span>${when}</span></header>`;
const periodLabel = (d) => (d.to.endsWith('-12-31') ? `For the year ended ${d.toLabel}` : `For the period ${d.fromLabel} to ${d.toLabel}`);
const neg = (n) => (Number(n) < 0 ? `(${num(-n)})` : num(n));
const params = (query) => {
  const year = Number(query.fy) || fy();
  return { fund: query.fund ?? '', year, month: query.month || '' };
};
// The period picker the new statements share: fund, year, and optionally "year to date as of" a month.
const periodForm = ({ fund, year, month }, { months = true } = {}) => html`<form class="toolbar no-print" id="f">
  <select name="fund" aria-label="Fund cluster">${fundOptions(fund, { all: true })}</select>
  <label>Year <input type="number" name="fy" value="${year}" min="2000" max="2100" style="width:96px" /></label>
  ${months ? html`<label>Year to date as of <input type="month" name="month" value="${month}" /></label>` : ''}
  <button class="btn">Show</button></form>`;
const wirePeriod = (el, st) => {
  el.querySelector('#f')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formData(e.target);
    if (v.month && v.month.slice(0, 4) !== String(v.fy)) {
      toast('Pick a month of the same year, or leave it blank for the whole year.', 'error');
      return;
    }
    location.hash = `#/statements?${new URLSearchParams({ st, ...Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== '' || k === 'fund')) })}`;
  });
};
const printButton = () => html`<button class="btn" id="print" type="button">${icon('file', 16)} Print</button>`;
const csvButton = () => html`<button class="btn" id="csv" type="button">${icon('download', 16)} CSV</button>`;
const wirePrint = (el) => el.querySelector('#print')?.addEventListener('click', () => window.print());

// ----- Statement of Financial Position and Statement of Financial Performance (shared markup) -----
const groupRows = (gs) => gs.map((g) => html`<tr class="term-row"><td>${g.title}</td><td class="num">${num(g.amount)}</td></tr>${g.accounts.map((a) => html`<tr><td class="indent">${a.title}</td><td class="num">${num(a.amount)}</td></tr>`)}`);
export const positionTable = (pos) => html`<table class="table compact no-stack"><tbody>
  <tr class="st-section"><td colspan="2">ASSETS</td></tr>
  <tr class="st-sub"><td colspan="2">Current assets</td></tr>${groupRows(pos.current)}<tr class="st-total"><td>Total current assets</td><td class="num">${num(pos.totals.current)}</td></tr>
  <tr class="st-sub"><td colspan="2">Non-current assets</td></tr>${groupRows(pos.nonCurrent)}<tr class="st-total"><td>Total non-current assets</td><td class="num">${num(pos.totals.nonCurrent)}</td></tr>
  <tr class="st-grand"><td>TOTAL ASSETS</td><td class="num">${num(pos.totals.assets)}</td></tr>
  <tr class="st-section"><td colspan="2">LIABILITIES</td></tr>${groupRows(pos.liabilities)}<tr class="st-total"><td>Total liabilities</td><td class="num">${num(pos.totals.liabilities)}</td></tr>
  <tr class="st-section"><td colspan="2">NET ASSETS/EQUITY</td></tr>${groupRows(pos.equity)}
  <tr><td class="indent">Surplus/(deficit) not yet closed</td><td class="num">${num(pos.surplusThisYear)}</td></tr>
  <tr class="st-total"><td>Total net assets/equity</td><td class="num">${num(pos.totals.equity)}</td></tr>
  <tr class="st-grand"><td>TOTAL LIABILITIES AND NET ASSETS/EQUITY</td><td class="num">${num(pos.totals.liabilities + pos.totals.equity)}</td></tr>
</tbody></table>${pos.totals.balanced ? '' : html`<p class="notice bad">Assets do not equal liabilities and equity: check the trial balance.</p>`}`;
export const performanceTable = (perf) => html`<table class="table compact no-stack"><tbody>
  <tr class="st-section"><td colspan="2">REVENUE</td></tr>${groupRows(perf.revenue)}<tr class="st-total"><td>Total revenue</td><td class="num">${num(perf.totals.revenue)}</td></tr>
  <tr class="st-section"><td colspan="2">LESS: CURRENT OPERATING EXPENSES</td></tr>${groupRows(perf.expenses)}<tr class="st-total"><td>Total expenses</td><td class="num">${num(perf.totals.expenses)}</td></tr>
  <tr class="st-grand"><td>SURPLUS/(DEFICIT) FOR THE PERIOD</td><td class="num">${num(perf.totals.surplus)}</td></tr>
</tbody></table>`;
const groupCsv = (gs) => gs.flatMap((g) => [[g.title, '', g.amount], ...g.accounts.map((a) => ['', `${a.code} ${a.title}`, a.amount])]);
export const positionCsv = (pos) => [['Statement of Financial Position', pos.fundName, `As of ${pos.asOf}`], [], ['Group', 'Account', 'Amount'], ['Current assets'], ...groupCsv(pos.current), ['Total current assets', '', pos.totals.current], ['Non-current assets'], ...groupCsv(pos.nonCurrent), ['Total non-current assets', '', pos.totals.nonCurrent], ['Total assets', '', pos.totals.assets], ['Liabilities'], ...groupCsv(pos.liabilities), ['Total liabilities', '', pos.totals.liabilities], ['Net assets/equity'], ...groupCsv(pos.equity), ['Surplus/(deficit) not yet closed', '', pos.surplusThisYear], ['Total net assets/equity', '', pos.totals.equity]];
export const performanceCsv = (perf) => [['Statement of Financial Performance', perf.fundName, `${perf.from} to ${perf.to}`], [], ['Group', 'Account', 'Amount'], ['Revenue'], ...groupCsv(perf.revenue), ['Total revenue', '', perf.totals.revenue], ['Expenses'], ...groupCsv(perf.expenses), ['Total expenses', '', perf.totals.expenses], ['Surplus/(deficit) for the period', '', perf.totals.surplus]];

// ----- Statement of Changes in Net Assets/Equity -----
const tot = (x) => Math.round((x.surplus + x.capital + x.revaluation) * 100) / 100;
function changesRows(c, comps) {
  const cells = (x) => html`${comps.map(([k]) => html`<td class="num">${neg(x[k])}</td>`)}<td class="num">${neg(tot(x))}</td>`;
  const y = c.from.slice(0, 4);
  const toText = new Date(`${c.to}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
  return html`
    <tr class="st-total"><td>Balance at January 1, ${y}</td>${cells(c.beginning)}</tr>
    ${tot(c.opening) ? html`<tr><td class="indent"><small>Of which, beginning balances entered during the year (opening entries)</small></td>${cells(c.opening)}</tr>` : ''}
    <tr class="st-sub"><td colspan="${comps.length + 2}">Add/(Deduct):</td></tr>
    <tr><td class="indent">Changes in accounting policy</td>${cells(c.policy)}</tr>
    <tr><td class="indent">Prior-period errors</td>${cells(c.error)}</tr>
    <tr class="st-total"><td>Restated balance</td>${cells(c.restated)}</tr>
    <tr class="st-sub"><td colspan="${comps.length + 2}">Add/(Deduct): Changes in net assets/equity for the period</td></tr>
    <tr><td class="indent">Adjustment of net revenue recognized directly in net assets/equity</td>${cells(c.direct)}</tr>
    <tr><td class="indent">Surplus/(deficit) for the period</td>${cells(c.surplus)}</tr>
    <tr><td class="indent">Others</td>${cells(c.other)}</tr>
    ${c.untagged && (tot(c.untagged) || c.entries.some((e) => e.tag === 'untagged')) ? html`<tr class="route-warn"><td class="indent">Entries to Accumulated Surplus/(Deficit) not yet tagged</td>${cells(c.untagged)}</tr>` : ''}
    <tr class="st-total"><td>Total changes in net assets/equity for the period</td>${cells(c.changes)}</tr>
    <tr class="st-grand"><td>Balance at ${toText}</td>${cells(c.ending)}</tr>`;
}
const changesTable = (d) => html`<div class="table-scroll"><table class="table compact no-stack st-cols"><thead><tr><th></th>${d.components.map(([, l]) => html`<th class="num">${l}</th>`)}<th class="num">Total</th></tr></thead>
  <tbody>${changesRows(d.current, d.components)}
  ${d.previous ? html`<tr class="st-section"><td colspan="${d.components.length + 2}">Previous year (${d.previous.from.slice(0, 4)})</td></tr>${changesRows(d.previous, d.components)}` : ''}</tbody></table></div>
  ${[d.current, d.previous].filter(Boolean).map((c) => (c.difference ? html`<p class="notice bad">The balance at the end per this statement differs from the books (net assets/equity per the trial balance: ${num(tot(c.books))}) by <strong>${num(c.difference)}</strong> for ${c.from.slice(0, 4)}. Check the entries below.</p>` : ''))}`;
const changesCsv = (d) => {
  const rows = (c) => {
    const r = (label, x) => [label, ...d.components.map(([k]) => x[k]), tot(x)];
    return [r(`Balance at January 1, ${c.from.slice(0, 4)}`, c.beginning), r('Changes in accounting policy', c.policy), r('Prior-period errors', c.error), r('Restated balance', c.restated), r('Adjustment of net revenue recognized directly in net assets/equity', c.direct), r('Surplus/(deficit) for the period', c.surplus), r('Others', c.other), ...(c.untagged && tot(c.untagged) ? [r('Not yet tagged', c.untagged)] : []), r('Total changes for the period', c.changes), r(`Balance at ${c.to}`, c.ending), r('Per the books', c.books), ['Difference', ...d.components.map(() => ''), c.difference]];
  };
  return [['Statement of Changes in Net Assets/Equity', d.fundName, `${d.from} to ${d.to}`], [], ['', ...d.components.map(([, l]) => l), 'Total'], ...rows(d.current), ...(d.previous ? [[], [`Previous year (${d.previous.from.slice(0, 4)})`], ...rows(d.previous)] : [])];
};

export async function changesView(el, query) {
  const p = params(query);
  const d = await api.get(`/api/finance/statements/changes?${new URLSearchParams({ fund: p.fund, fy: p.year, ...(p.month ? { month: p.month } : {}) })}`);
  const edit = can('finance.accounts');
  const tagLabel = (k) => d.tags.find(([x]) => x === k)?.[1] || k;
  mount(el, html`
    ${pageHead('Financial statements', `${d.fundName} · Statement of Changes in Net Assets/Equity (PPSAS 1)`, html`${csvButton()}${printButton()}`)}
    ${statementTabs('changes', query)}
    ${periodForm(p)}
    <section class="card statement">
      ${stHead('Statement of Changes in Net Assets/Equity', d.fundName, periodLabel(d))}
      ${changesTable(d)}
      ${signRow('print-only')}
    </section>
    ${d.funds.length ? html`<section class="card no-print"><h2>By fund cluster</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>Fund cluster</th><th class="num">Beginning</th><th class="num">Prior-period adjustments</th><th class="num">Surplus/(deficit)</th><th class="num">Other changes</th><th class="num">Ending</th></tr></thead>
      <tbody>${d.funds.map((x) => html`<tr><td><a href="#/statements?st=changes&fund=${x.fund}&fy=${d.fy}${d.month ? `&month=${d.month}` : ''}">${x.fund} · ${x.name}</a></td><td class="num">${neg(x.beginning)}</td><td class="num">${neg(x.adjustments)}</td><td class="num">${neg(x.surplus)}</td><td class="num">${neg(x.other)}</td><td class="num">${neg(x.ending)}</td></tr>`)}</tbody></table></div></section>` : ''}
    <section class="card no-print"><h2>Entries that changed net assets/equity directly</h2>
      <p class="muted small">Entries of the period that post to a net assets/equity account (3…), other than the year-end closing. Each is shown on the line its tag says. An entry made in Journal entries to Accumulated Surplus/(Deficit) shows as <em>not yet tagged</em> until you say what it is (a prior-period error, a change in policy, a transfer…); the notes for the year cannot be finalized until every one is tagged. Tag the entry that brought in the beginning balances as <em>Beginning balances (opening entry)</em>, so it is the balance at the start, not a change.</p>
      ${d.current.entries.length ? html`<div class="table-scroll"><table class="table compact"><thead><tr><th>JEV</th><th>Date</th><th>Particulars</th><th class="num">Amount</th><th>Shown as</th></tr></thead>
        <tbody>${d.current.entries.map((e) => html`<tr><td class="nowrap"><a href="#/journals/${e.journalId}">${e.jevNo}</a><small>Fund ${e.fund}</small></td><td class="nowrap">${fmtDate(e.date)}</td><td>${e.particulars}</td><td class="num">${neg(e.amount)}</td>
          <td>${edit ? html`<select data-tag="${e.journalId}" aria-label="Shown as">${e.tag === 'untagged' ? option('', 'Not yet tagged: choose', true) : ''}${d.tags.filter(([k]) => k !== 'opening' || e.manual || e.tag === 'opening').map(([k, l]) => option(k, l, k === e.tag))}</select>${e.tagSet ? '' : e.tag === 'untagged' ? html`<small class="route-warn">Not yet tagged</small>` : html`<small>The default</small>`}` : e.tag === 'untagged' ? 'Not yet tagged' : tagLabel(e.tag)}</td></tr>`)}</tbody></table></div>`
        : html`<p class="muted">None in this period.</p>`}
    </section>`);
  wirePeriod(el, 'changes');
  wirePrint(el);
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`changes-in-net-assets-${d.fund || 'all'}-${d.to}.csv`, toCsv(changesCsv(d))));
  el.querySelectorAll('select[data-tag]').forEach((s) => s.addEventListener('change', async () => {
    try {
      await api.put(`/api/finance/statements/entry-tags/${s.dataset.tag}`, { tag: s.value });
      toast('Saved. The statement is updated.');
      changesView(el, query);
    } catch (err) {
      toast(err.message, 'error');
    }
  }));
}

// ----- Statement of Cash Flows -----
function cashRows(d) {
  const cur = d.current;
  const prev = d.previous;
  const two = Boolean(prev);
  const cell = (v) => html`<td class="num">${neg(v)}</td>`;
  const both = (a, b) => html`${cell(a)}${two ? cell(b) : ''}`;
  const span = two ? 3 : 2;
  const rows = cur.sections.map((s, i) => {
    const ps = prev?.sections[i];
    const ids = (dir) => {
      const list = [...s[dir], ...(ps ? ps[dir] : [])];
      return [...new Map(list.map((x) => [x.id, x.label])).entries()];
    };
    const val = (sec, dir, id) => sec?.[dir].find((x) => x.id === id)?.amount || 0;
    const lines = (dir) => ids(dir).map(([id, label]) => html`<tr><td class="indent"><button type="button" class="link" data-item="${id}">${label}</button></td>${both(val(s, dir, id), val(ps, dir, id))}</tr>`);
    return html`<tr class="st-section"><td colspan="${span}">${s.title.toUpperCase()}</td></tr>
      <tr class="st-sub"><td colspan="${span}">Cash inflows</td></tr>${lines('inflows')}<tr class="st-total"><td>Total cash inflows</td>${both(s.totalIn, ps?.totalIn)}</tr>
      <tr class="st-sub"><td colspan="${span}">Cash outflows</td></tr>${lines('outflows')}<tr class="st-total"><td>Total cash outflows</td>${both(s.totalOut, ps?.totalOut)}</tr>
      <tr class="st-total"><td>Net cash provided by/(used in) ${s.activity} activities</td>${both(s.net, ps?.net)}</tr>`;
  });
  const y = d.from.slice(0, 4);
  return html`${rows}
    <tr class="st-grand"><td>TOTAL CASH PROVIDED BY/(USED IN) OPERATING, INVESTING AND FINANCING ACTIVITIES</td>${both(cur.netChange, prev?.netChange)}</tr>
    <tr><td>Increase/(decrease) in cash and cash equivalents</td>${both(cur.netChange, prev?.netChange)}</tr>
    <tr><td>Cash and cash equivalents, January 1</td>${both(cur.beginning.total, prev?.beginning.total)}</tr>
    ${cur.beginning.opening || prev?.beginning.opening ? html`<tr><td class="indent"><small>Of which, beginning balances entered during the year (opening entries)</small></td>${both(cur.beginning.opening, prev?.beginning.opening)}</tr>` : ''}
    <tr class="st-grand"><td>Cash and cash equivalents, ${d.to.endsWith('-12-31') ? `December 31, ${y}` : d.toLabel}</td>${both(cur.ending.computed, prev?.ending.computed)}</tr>`;
}
const cashCsv = (d) => {
  const cur = d.current;
  const prev = d.previous;
  const out = [['Statement of Cash Flows (direct method)', d.fundName, `${d.from} to ${d.to}`], [], ['', d.from.slice(0, 4), ...(prev ? [prev.from.slice(0, 4)] : [])]];
  cur.sections.forEach((s, i) => {
    const ps = prev?.sections[i];
    out.push([s.title]);
    for (const dir of ['inflows', 'outflows']) {
      out.push([dir === 'inflows' ? 'Cash inflows' : 'Cash outflows']);
      const ids = [...new Map([...s[dir], ...(ps ? ps[dir] : [])].map((x) => [x.id, x.label])).entries()];
      for (const [id, label] of ids) out.push([label, s[dir].find((x) => x.id === id)?.amount || 0, ...(prev ? [ps[dir].find((x) => x.id === id)?.amount || 0] : [])]);
      out.push([`Total cash ${dir}`, dir === 'inflows' ? s.totalIn : s.totalOut, ...(prev ? [dir === 'inflows' ? ps.totalIn : ps.totalOut] : [])]);
    }
    out.push([`Net cash provided by/(used in) ${s.activity} activities`, s.net, ...(prev ? [ps.net] : [])]);
  });
  const r = (label, a, b) => out.push([label, a, ...(prev ? [b] : [])]);
  r('Increase/(decrease) in cash and cash equivalents', cur.netChange, prev?.netChange);
  r('Cash and cash equivalents, beginning', cur.beginning.total, prev?.beginning.total);
  r('Of which, opening entries', cur.beginning.opening, prev?.beginning.opening);
  r('Cash and cash equivalents, end (this statement)', cur.ending.computed, prev?.ending.computed);
  r('Cash and cash equivalents, end (trial balance)', cur.ending.books, prev?.ending.books);
  r('Difference', cur.ending.difference, prev?.ending.difference);
  return out;
};
// The ties that test the classification: the NCA and TRA received against the subsidy income, and the
// net cash from operating activities reconciled to the surplus/(deficit) (PPSAS 2).
const cashChecks = (k) => {
  const o = k.operating;
  const flag = (x) => (x ? badge(`Difference ${num(x)}`, 'amber') : badge('Ties', 'green'));
  return html`<h3 class="sub-h">Subsidy from the national government</h3>
    <table class="table compact recon-sum"><tbody>
      <tr><td>NCA and Tax Remittance Advices received, less NCA reverted (this statement)</td><td class="num">${num(k.subsidy.cash)}</td></tr>
      <tr><td>Subsidy income (Statement of Financial Performance)</td><td class="num">${num(k.subsidy.income)}</td></tr>
      <tr class="st-grand"><td>Difference</td><td class="num">${flag(k.subsidy.difference)}</td></tr></tbody></table>
    <h3 class="sub-h">Net cash from operating activities and the surplus/(deficit)</h3>
    <table class="table compact recon-sum"><tbody>
      <tr><td>Surplus/(deficit) for the period</td><td class="num">${neg(o.surplus)}</td></tr>
      <tr><td>Non-cash expenses (depreciation, impairment, losses)</td><td class="num">${neg(o.nonCash)}</td></tr>
      ${o.workingCapital.map((x) => html`<tr><td>${x.label}</td><td class="num">${neg(x.amount)}</td></tr>`)}
      <tr><td>Cash received or paid straight to net assets/equity</td><td class="num">${neg(o.equityCash)}</td></tr>
      <tr class="st-total"><td>Net cash from operating activities, reconciled</td><td class="num">${neg(o.reconciled)}</td></tr>
      <tr><td>Net cash from operating activities, this statement</td><td class="num">${neg(o.perStatement)}</td></tr>
      <tr class="st-grand"><td>To explain</td><td class="num">${flag(o.difference)}</td></tr></tbody></table>
    ${o.difference ? html`<p class="muted small">A difference here comes from items that are not operating cash: property bought on account, a gain on a disposal shown under investing, or a flow on the wrong line of the cash flow map. Explain it in the notes or correct the map.</p>` : ''}`;
};
const cashRecon = (d) => {
  const c = d.current;
  return html`<h2>Agreement with the books</h2>
    <div class="table-scroll"><table class="table compact"><thead><tr><th>Cash account</th><th class="num">Beginning</th><th class="num">Ending</th></tr></thead>
    <tbody>${c.accounts.map((a) => html`<tr><td><a href="#/ledger/${a.code}?${new URLSearchParams({ fund: d.fund, from: d.from, to: d.to })}">${a.code}</a> ${a.title}</td><td class="num">${num(a.beginning)}</td><td class="num">${num(a.ending)}</td></tr>`)}</tbody>
    <tfoot><tr><td>Per the trial balance</td><td class="num">${num(c.beginning.books)}</td><td class="num">${num(c.ending.books)}</td></tr></tfoot></table></div>
    <table class="table compact recon-sum"><tbody>
      <tr><td>Cash at the end per this statement</td><td class="num">${num(c.ending.computed)}</td></tr>
      <tr><td>Cash at the end per the trial balance</td><td class="num">${num(c.ending.books)}</td></tr>
      <tr class="st-grand"><td>Difference</td><td class="num">${num(c.ending.difference)} ${c.ending.difference ? badge('Does not agree', 'red') : badge('Agrees', 'green')}</td></tr>
    </tbody></table>
    ${c.ending.difference ? html`<p class="notice bad">The statement does not agree with the trial balance by <strong>${num(c.ending.difference)}</strong>. Look for entries in the cash ledgers that are not in the statement.</p>` : ''}
    <p class="muted small">This is an arithmetic check: it holds whenever every cash line is in the statement. It does not show whether a flow is on the right line; the two ties below test that.</p>
    ${c.checks ? cashChecks(c.checks) : ''}
    <p class="muted small">${c.transfers} ${c.transfers === 1 ? 'entry' : 'entries'} only moved cash between cash accounts (deposits of collections, transfers): not cash flows. ${c.tras ? `${c.tras} Tax Remittance Advice${c.tras === 1 ? ' is' : 's are'} shown gross: the subsidy received under <em>Receipt of Tax Remittance Advices</em> and the taxes under remittances. ` : ''} ${c.traced ? `${c.traced} payment${c.traced === 1 ? '' : 's'} of accounts payable on a delivery (IAR) ${c.traced === 1 ? 'is' : 'are'} shown by what was delivered (property under investing). ` : ''}Entries with no cash (depreciation, deliveries, issues of supplies) are never in this statement.</p>`;
};

export async function cashFlowView(el, query) {
  const p = params(query);
  const d = await api.get(`/api/finance/statements/cash-flows?${new URLSearchParams({ fund: p.fund, fy: p.year, ...(p.month ? { month: p.month } : {}) })}`);
  const two = Boolean(d.previous);
  mount(el, html`
    ${pageHead('Financial statements', `${d.fundName} · Statement of Cash Flows, direct method (PPSAS 2)`, html`${can('finance.accounts') || can('finance.settings') ? html`<a class="btn" href="#/control?tab=cashflow">${icon('settings', 16)} Cash flow map</a>` : ''}${csvButton()}${printButton()}`)}
    ${statementTabs('cashflows', query)}
    ${periodForm(p)}
    ${d.current.ending.difference ? html`<p class="notice bad no-print">This statement does not agree with the trial balance: a difference of <strong>${num(d.current.ending.difference)}</strong>. See <em>Agreement with the books</em> below.</p>` : ''}
    <section class="card statement">
      ${stHead('Statement of Cash Flows', d.fundName, periodLabel(d))}
      <div class="table-scroll"><table class="table compact no-stack st-cols"><thead><tr><th></th><th class="num">${d.month ? `${d.from.slice(0, 4)} to date` : d.from.slice(0, 4)}</th>${two ? html`<th class="num">${d.previous.from.slice(0, 4)}</th>` : ''}</tr></thead>
      <tbody>${cashRows(d)}</tbody></table></div>
      ${signRow('print-only')}
    </section>
    <section class="card no-print">${cashRecon(d)}</section>
    ${d.funds.length ? html`<section class="card no-print"><h2>By fund cluster</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>Fund cluster</th><th class="num">Operating</th><th class="num">Investing</th><th class="num">Financing</th><th class="num">Net change</th><th class="num">Beginning</th><th class="num">Ending (books)</th><th>Agrees</th></tr></thead>
      <tbody>${d.funds.map((x) => html`<tr><td><a href="#/statements?st=cashflows&fund=${x.fund}&fy=${d.fy}${d.month ? `&month=${d.month}` : ''}">${x.fund} · ${x.name}</a></td><td class="num">${neg(x.operating)}</td><td class="num">${neg(x.investing)}</td><td class="num">${neg(x.financing)}</td><td class="num">${neg(x.netChange)}</td><td class="num">${num(x.beginning)}</td><td class="num">${num(x.ending)}</td><td>${x.difference ? badge(`Off by ${num(x.difference)}`, 'red') : badge('Yes', 'green')}</td></tr>`)}</tbody></table></div>
      <p class="muted small">Transfers between fund clusters show as a release in one and a receipt in the other.</p></section>` : ''}`);
  wirePeriod(el, 'cashflows');
  wirePrint(el);
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`cash-flows-${d.fund || 'all'}-${d.to}.csv`, toCsv(cashCsv(d))));
  el.querySelectorAll('[data-item]').forEach((b) => b.addEventListener('click', async () => {
    // The entries behind the line are fetched when it is clicked (a year's entries are too many to send with the statement).
    const one = await api.get(`/api/finance/statements/cash-flows?${new URLSearchParams({ fund: p.fund, fy: p.year, ...(p.month ? { month: p.month } : {}), item: b.dataset.item })}`);
    const list = one.current.details[b.dataset.item] || [];
    const { form } = modal({
      title: b.textContent, subtitle: `${d.fundName} · ${fmtDate(d.from)} to ${fmtDate(d.to)} · the entries behind this line`, submitLabel: null, wide: true,
      body: list.length ? html`<div class="actions end"><button type="button" class="btn sm" id="item-csv">${icon('download', 14)} CSV</button></div><div class="table-scroll"><table class="table compact"><thead><tr><th>JEV</th><th>Date</th><th>Particulars</th><th>Account</th><th class="num">Amount</th></tr></thead>
        <tbody>${list.map((x) => html`<tr><td class="nowrap"><a href="#/journals/${x.journalId}">${x.jevNo}</a><small>Fund ${x.fund}</small></td><td class="nowrap">${fmtDate(x.date)}</td><td>${x.particulars}</td><td>${x.code} ${x.title}${x.traced ? html`<small>Traced through ${x.traced}</small>` : ''}</td><td class="num">${neg(x.amount)}</td></tr>`)}</tbody></table></div>`
        : html`<p class="muted">No entries in this period${two ? ' (the amount is from the previous year)' : ''}.</p>`,
    });
    form.querySelector('#item-csv')?.addEventListener('click', () => downloadFile(`cash-flows-${b.dataset.item}-${d.to}.csv`, toCsv([['JEV', 'Date', 'Fund', 'Particulars', 'Account', 'Amount'], ...list.map((x) => [x.jevNo, x.date, x.fund, x.particulars, `${x.code} ${x.title}`, x.amount])])));
    form.querySelectorAll('a[href^="#/journals/"]').forEach((a) => a.addEventListener('click', () => form.closest('.modal-backdrop')?.remove()));
  }));
}

// ----- Notes to the Financial Statements -----
const paragraphs = (t) => String(t || '').split(/\n{2,}/).filter((x) => x.trim()).map((x) => html`<p>${x.split('\n').map((line, i) => html`${i ? html`<br />` : ''}${line}`)}</p>`);
const figureTable = (fg) => {
  if (Array.isArray(fg)) return fg.map((t) => html`${t.caption ? html`<p class="small muted note-caption">${t.caption}</p>` : ''}${figureTable(t)}`);
  if (!fg || !fg.rows.length) return fg ? html`<p class="muted small">No balances.</p>` : '';
  const count = (h) => /^Items/.test(h);
  return html`<div class="table-scroll"><table class="table compact no-stack note-figures"><thead><tr>${fg.columns.map((c, i) => html`<th class="${i ? 'num' : ''}">${c}</th>`)}</tr></thead>
    <tbody>${fg.rows.map((r) => html`<tr><td>${r.label}</td>${r.values.map((v, i) => html`<td class="num">${count(fg.columns[i + 1]) ? v : neg(v)}</td>`)}</tr>`)}</tbody>
    ${fg.total ? html`<tfoot><tr><td>Total</td>${fg.total.map((v, i) => html`<td class="num">${count(fg.columns[i + 1]) ? v : neg(v)}</td>`)}</tr></tfoot>` : ''}</table></div>`;
};
export const notesBody = (n) => n.sections.map((s) => html`<section class="note"><h3>Note ${s.no}. ${s.title}</h3>${paragraphs(s.text)}${figureTable(s.figures)}</section>`);
const notesStatus = (n) => (n.status === 'final' ? badge('Final', 'green') : n.status === 'draft' ? badge(`Draft · version ${n.latest}`, 'amber') : badge('Not saved yet', 'gray'));

export async function notesView(el, query) {
  const p = params(query);
  const version = Number(query.version) || 0;
  const n = await api.get(`/api/finance/statements/notes?${new URLSearchParams({ fund: p.fund, fy: p.year, ...(version ? { version } : {}) })}`);
  const reading = version && version !== n.latest;
  const edit = can('finance.accounts') && n.status !== 'final' && !reading;
  const sections = n.sections.map((s) => ({ ...s }));
  const reload = (q = query) => notesView(el, q);
  const sectionCard = (s, i) => html`<section class="card note" data-i="${i}">
    ${s.builtIn ? html`<h2>Note ${i + 1}. ${s.title}</h2>` : html`<div class="note-title"><span>Note ${i + 1}.</span><input name="title" value="${s.title}" aria-label="Title of note ${i + 1}" maxlength="160" required /><button type="button" class="btn sm danger ghost" data-remove="${i}">Remove</button></div>`}
    <label class="field"><span class="sr-only">Text of note ${i + 1}</span><textarea name="text" rows="${Math.min(16, Math.max(4, String(s.text).split('\n').reduce((t, l) => t + Math.max(1, Math.ceil(l.length / 100)), 0) + 1))}" maxlength="20000">${s.text}</textarea></label>
    ${s.figures ? html`<p class="muted small">Figures from the books${n.figuresFrozen ? ' (as finalized)' : ''} · ${n.fundName}</p>${figureTable(s.figures)}` : ''}
  </section>`;
  mount(el, html`
    ${pageHead('Financial statements', `${n.fundName} · Notes to the Financial Statements for ${n.fy}`, html`
      ${edit ? html`<button class="btn" id="add" type="button">${icon('plus', 16)} Add a note</button><button class="btn primary" id="save" type="button">Save</button>` : ''}
      ${can('finance.accounts') && n.status === 'draft' && !reading ? html`<button class="btn" id="final" type="button">Finalize</button>` : ''}
      ${can('finance.accounts') && n.status === 'final' ? html`<button class="btn" id="reopen" type="button">Reopen…</button>` : ''}
      ${printButton()}`)}
    ${statementTabs('notes', query)}
    ${periodForm(p, { months: false })}
    <p class="no-print fs-status">${notesStatus(n)}${n.savedBy ? html` <span class="muted small">Version ${n.version} saved by ${n.savedBy}, ${fmtDate(n.savedAt.slice(0, 10))}</span>` : ''}</p>
    ${reading ? html`<p class="notice info no-print">You are reading version ${n.version}, saved by ${n.savedBy} on ${fmtDate(n.savedAt.slice(0, 10))}. <a href="#/statements?st=notes&fy=${n.fy}&fund=${p.fund}">Go to the latest (version ${n.latest})</a>.</p>` : ''}
    ${n.status === 'final' ? html`<p class="notice ok no-print">The notes for ${n.fy} are final: they and their figures are locked. ${can('finance.accounts') ? 'Choose Reopen… (with the reason) to change them.' : ''}</p>` : ''}
    ${n.changedSinceFinal ? html`<p class="notice bad no-print">The books for ${n.fy} have changed since the notes were finalized: the figures below are as finalized, and differ from the books now. Reopen the notes to update them.</p>` : ''}
    ${!n.yearOver && can('finance.accounts') && !reading ? html`<p class="muted small no-print">${n.fy} is not over yet: write and save the notes now; finalize them in January ${n.fy + 1} or later. The figures are as of December 31 (so far, the books to date).</p>` : ''}
    <div class="statement print-only">${stHead('Notes to the Financial Statements', n.fundName, `For the year ended December 31, ${n.fy}`)}</div>
    ${edit ? html`<form id="notes">${sections.map(sectionCard)}</form>` : html`<div class="card">${notesBody(n)}</div>`}
    <div class="print-only">${signRow()}</div>
    <section class="card no-print"><h2>Versions and history</h2>
      ${n.versions.length ? html`<form class="toolbar" id="ver"><select name="version" aria-label="Version">${n.versions.map((v) => option(v.n, `Version ${v.n} · ${v.by} · ${fmtDate(v.at.slice(0, 10))}`, v.n === n.version))}</select><button class="btn">Read</button></form>` : html`<p class="muted">Not saved yet: what you see is the template, with the figures from the books.</p>`}
      ${n.history.length ? html`<ul class="fs-history">${n.history.map((h) => html`<li>${fmtDate(h.at.slice(0, 10))} · <strong>${h.action}</strong> by ${h.by}${h.reason ? html` · <em>${h.reason}</em>` : ''}</li>`)}</ul>` : ''}
    </section>`);
  wirePeriod(el, 'notes');
  wirePrint(el);
  const read = () => [...el.querySelectorAll('#notes section.note')].map((sec) => {
    const s = sections[Number(sec.dataset.i)];
    return { key: s.key, title: sec.querySelector('input[name=title]')?.value ?? s.title, text: sec.querySelector('textarea').value };
  });
  const save = async () => {
    try {
      await api.put('/api/finance/statements/notes', { fy: n.fy, fund: p.fund, sections: read() });
      toast('Notes saved.');
      reload({ ...query, version: '' });
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  el.querySelector('#save')?.addEventListener('click', save);
  el.querySelector('#add')?.addEventListener('click', () => {
    const now = read();
    sections.splice(0, sections.length, ...now.map((x, i) => ({ ...sections[i], ...x })));
    sections.push({ key: `custom-${Date.now().toString(36)}`, title: 'New note', text: '', builtIn: false, figures: null });
    const form = el.querySelector('#notes');
    mount(form, html`${sections.map(sectionCard)}`);
    form.querySelector('section.note:last-child input[name=title]')?.select();
  });
  el.querySelector('#notes')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const now = read();
    sections.splice(0, sections.length, ...now.map((x, i) => ({ ...sections[i], ...x })));
    sections.splice(Number(b.dataset.remove), 1);
    mount(el.querySelector('#notes'), html`${sections.map(sectionCard)}`);
  });
  el.querySelector('#final')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Finalize the notes for ${n.fy}? Save your changes first. The notes and their figures are locked; changing them later needs a reason.`, { confirmLabel: 'Finalize', danger: false, title: 'Finalize the notes' }))) return;
    try {
      await api.post('/api/finance/statements/notes/finalize', { fy: n.fy, fund: p.fund });
      toast(`The notes for ${n.fy} are final.`);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  el.querySelector('#reopen')?.addEventListener('click', () => modal({
    title: `Reopen the notes for ${n.fy}`, submitLabel: 'Reopen',
    body: html`<p class="muted">The notes become a draft again and the figures follow the books. The reason is kept in the history and the audit trail.</p><label class="field"><span>Reason</span><input name="reason" required maxlength="300" /></label>`,
    async onSubmit(form) {
      await api.post('/api/finance/statements/notes/reopen', { fy: n.fy, fund: p.fund, reason: formData(form).reason });
      toast('Reopened.');
      reload();
    },
  }));
  el.querySelector('#ver')?.addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/statements?${new URLSearchParams({ st: 'notes', fy: n.fy, fund: p.fund, version: formData(e.target).version })}`;
  });
}

// ----- The full set, to print -----
export async function fullSetView(el, query) {
  const p = params(query);
  const q = new URLSearchParams({ fund: p.fund, fy: p.year, ...(p.month ? { month: p.month } : {}) });
  const [changes, flows, notes] = await Promise.all([
    api.get(`/api/finance/statements/changes?${q}`),
    api.get(`/api/finance/statements/cash-flows?${q}`),
    api.get(`/api/finance/statements/notes?${new URLSearchParams({ fund: p.fund, fy: p.year })}`),
  ]);
  const [pos, perf] = await Promise.all([
    api.get(`/api/finance/statements/position?${new URLSearchParams({ fund: p.fund, asOf: flows.to })}`),
    api.get(`/api/finance/statements/performance?${new URLSearchParams({ fund: p.fund, from: flows.from, to: flows.to })}`),
  ]);
  const when = periodLabel(flows);
  const asOf = `As of ${flows.toLabel}`;
  const page = (title, sub, body) => html`<section class="card statement fs-page">${stHead(title, flows.fundName, sub)}${body}${signRow()}</section>`;
  mount(el, html`
    <div class="no-print">${pageHead('Financial statements', `${flows.fundName} · the full set for ${p.year}: position, performance, changes in net assets/equity, cash flows and the notes`, printButton())}</div>
    ${statementTabs('set', query)}
    ${periodForm(p)}
    ${notes.status !== 'final' ? html`<p class="notice info no-print">The notes for ${p.year} are ${notes.status === 'new' ? 'not saved yet (the template is printed)' : `a draft (version ${notes.latest})`}. Finalize them under <a href="#/statements?st=notes&fy=${p.year}&fund=${p.fund}">Notes</a> before the set is issued.</p>` : ''}
    ${flows.current.ending.difference || changes.current.difference || !pos.totals.balanced ? html`<p class="notice bad no-print">A statement does not agree with the books: see its tab.</p>` : ''}
    <div class="fs-set">
      ${page('Statement of Financial Position', asOf, positionTable(pos))}
      ${page('Statement of Financial Performance', when, performanceTable(perf))}
      ${page('Statement of Changes in Net Assets/Equity', when, changesTable(changes))}
      ${page('Statement of Cash Flows', when, html`<div class="table-scroll"><table class="table compact no-stack st-cols"><thead><tr><th></th><th class="num">${flows.from.slice(0, 4)}</th>${flows.previous ? html`<th class="num">${flows.previous.from.slice(0, 4)}</th>` : ''}</tr></thead><tbody>${cashRows(flows)}</tbody></table></div>`)}
      ${page('Notes to the Financial Statements', `For the year ended December 31, ${p.year}`, notesBody(notes))}
    </div>`);
  wirePeriod(el, 'set');
  wirePrint(el);
  el.querySelectorAll('[data-item]').forEach((b) => b.replaceWith(document.createTextNode(b.textContent)));
}

// ----- Finance settings → Cash flow map -----
export async function cashFlowMapTab(query) {
  const m = await api.get('/api/finance/statements/cash-flow-map');
  const edit = can('finance.accounts');
  const q = String(query.q || '').toLowerCase();
  const onlyChanged = query.changed === '1';
  const list = m.accounts.filter((a) => (!q || `${a.code} ${a.title}`.toLowerCase().includes(q)) && (!onlyChanged || a.changed));
  const label = (id) => m.items.find((i) => i.id === id);
  const activity = (id) => m.activities.find(([k]) => k === label(id)?.activity)?.[0] || '';
  const pick = (a, dir) => html`<select data-code="${a.code}" data-dir="${dir}" aria-label="${a.code} cash ${dir === 'in' ? 'received' : 'paid'}">${m.activities.map(([act, title]) => html`<optgroup label="${title.replace('Cash flows from ', '').replace(/^./, (c) => c.toUpperCase())}">${m.items.filter((i) => i.activity === act && i.dir === dir).map((i) => option(i.id, i.label, i.id === a[dir]))}</optgroup>`)}</select>`;
  const body = html`<section class="card"><h2>Cash flow map</h2>
    <p class="muted small">The Statement of Cash Flows (direct method) puts each cash receipt and payment on a line by the account on the other side of the entry. These are the defaults from the Revised Chart of Accounts; change an account's line when the school's practice differs (COA's view prevails). A payment of accounts payable on a delivery (IAR) follows what was delivered. Every change is in the audit trail.</p>
    <form class="toolbar" id="mapf"><input type="search" name="q" value="${query.q || ''}" placeholder="Account code or title" aria-label="Find an account" /><label class="check-row inline"><input type="checkbox" name="changed" value="1" ${onlyChanged ? 'checked' : ''} /> <span>Only the ones changed</span></label><button class="btn">${icon('search', 16)} Find</button></form>
    <div class="table-scroll"><table class="table compact cf-map"><thead><tr><th>Account</th><th>Cash received (inflow)</th><th>Cash paid (outflow)</th><th></th></tr></thead>
    <tbody>${list.map((a) => html`<tr class="${a.active ? '' : 'muted'}"><td><strong>${a.code}</strong> ${a.title}${a.changed ? html`<small>Changed by ${a.changed.by}, ${fmtDate(a.changed.at.slice(0, 10))}</small>` : ''}</td>
      <td>${edit ? pick(a, 'in') : html`${label(a.in)?.label}<small>${activity(a.in)}</small>`}</td>
      <td>${edit ? pick(a, 'out') : html`${label(a.out)?.label}<small>${activity(a.out)}</small>`}</td>
      <td class="row-actions">${edit && a.changed ? html`<button class="btn sm" type="button" data-reset="${a.code}">Back to the default</button>` : a.changed ? badge('Changed', 'blue') : ''}</td></tr>`)}</tbody></table></div>
    ${list.length ? '' : html`<p class="muted">No account matches.</p>`}
  </section>`;
  const wire = (el, reload) => {
    el.querySelector('#mapf')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formData(e.target);
      location.hash = `#/control?${new URLSearchParams({ tab: 'cashflow', ...(v.q ? { q: v.q } : {}), ...(v.changed ? { changed: '1' } : {}) })}`;
    });
    const put = async (code, body) => {
      try {
        await api.put(`/api/finance/statements/cash-flow-map/${code}`, body);
        toast('Saved. It is in the audit trail.');
        reload();
      } catch (err) {
        toast(err.message, 'error');
        reload();
      }
    };
    el.querySelectorAll('.cf-map select[data-code]').forEach((s) => s.addEventListener('change', () => {
      const row = s.closest('tr');
      put(s.dataset.code, { in: row.querySelector('select[data-dir=in]').value, out: row.querySelector('select[data-dir=out]').value });
    }));
    el.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => put(b.dataset.reset, { reset: true })));
  };
  return { body, wire };
}

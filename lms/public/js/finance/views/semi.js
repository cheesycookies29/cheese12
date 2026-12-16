// Semi-expendable property (COA Circular 2022-004): the IIRUSP (unserviceable items reported on one
// numbered report, inspected, then approved by someone else), and two Property reports tabs: the RegSPI
// (Registry of Semi-expendable Property Issued) and the RSPI (Report of Semi-expendable Property Issued).
import { api } from '../../api.js';
import { pageHead, ctx } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, badge, downloadFile, toCsv } from '../../ui.js';
import { today as localDate } from '../../ui.js';
import { IIRUSP_MODES, SEMI_ANNEX } from '/shared/finance.js';
import { fin, can, money, num, monthName, fundOptions, clickableRows, amt, infoGrid, printLink } from '../state.js';

const today = () => localDate();
const STATUS = { reported: ['Waiting for approval', 'amber'], approved: ['Approved', 'green'], 'not-approved': ['Not approved', 'red'], withdrawn: ['Withdrawn', 'gray'] };
const ITEM_STATUS = { reported: ['Reported', 'amber'], disposed: ['Disposed', 'gray'], withdrawn: ['Withdrawn', 'gray'], 'not-approved': ['Not approved', 'red'] };
const statusBadge = (s, map = STATUS) => badge(...(map[s] || [s, '']));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ----- IIRUSP: the list -----
export async function iiruspListView(el, _p, query) {
  const status = query.status || '';
  const list = await api.get(`/api/finance/iirusps?${new URLSearchParams({ status })}`);
  const edit = can('finance.property');
  mount(el, html`
    ${pageHead('Disposals (IIRUSP)', 'Inventory and Inspection Reports of Unserviceable Semi-expendable Property (COA Circular 2022-004): several items on one report with one number, inspected, then approved by someone other than the one who reported them. PPE is reported on an IIRUP from its property page.', edit ? html`<button class="btn primary" id="new">${icon('plus', 16)} New IIRUSP</button>` : '')}
    <nav class="tabs">${[['', 'All'], ['reported', 'Waiting for approval'], ['approved', 'Approved'], ['not-approved', 'Not approved'], ['withdrawn', 'Withdrawn']].map(([v, l]) => html`<a href="#/iirusps?status=${v}" class="${v === status ? 'active' : ''}">${l}</a>`)}</nav>
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>IIRUSP no.</th><th>Fund</th><th>Items</th><th class="num">Total cost</th><th class="num">Appraised</th><th>Reported by</th><th>Status</th></tr></thead>
      <tbody>${list.map((r) => html`<tr data-href="/iirusps/${r.id}"><td class="nowrap"><a href="#/iirusps/${r.id}"><strong>${r.no}</strong></a><small>${fmtDate(r.date)}</small></td><td>${r.fund}</td><td>${plural(r.count, 'item')}<small>${r.items.filter((i) => i.status !== 'withdrawn').slice(0, 2).map((i) => i.description).join(', ')}${r.count > 2 ? '…' : ''}</small></td>${amt(r.totalCost)}${amt(r.totalAppraised)}<td>${r.reportedBy}</td><td>${statusBadge(r.status)}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('trash', 40)}<h2>No reports${status ? ' here' : ''}</h2><p>Unserviceable semi-expendable property is returned to the supply office (Property → the item → Return), then reported here.</p></div>`}`);
  clickableRows(el);
  el.querySelector('#new')?.addEventListener('click', () => newIirusp());
  if (edit && query.new) newIirusp(query.new);
}

async function newIirusp(preselect = '') {
  const items = await api.get('/api/finance/iirusps/eligible');
  if (!items.length) return toast('No semi-expendable property is in the supply office. Return unserviceable items first (Property → the item → Return).', 'error');
  const sig = fin.settings.signatories;
  const pre = items.find((p) => p.id === preselect);
  const { form } = modal({
    title: 'New IIRUSP', wide: true, submitLabel: 'Report for disposal',
    subtitle: 'Inventory and Inspection Report of Unserviceable Semi-expendable Property',
    body: html`<p class="muted small">Tick the unserviceable items, all of one fund cluster, and pick how each is to be disposed of. They come off the books only when someone else (the approving officer) approves the report.</p>
      <div class="table-scroll"><table class="table compact" id="iirusp-items"><thead><tr><th>Report</th><th>Item</th><th>Fund</th><th class="num">Cost</th><th>Mode of disposal</th><th>Appraised value</th><th>Remarks</th></tr></thead>
      <tbody>${items.map((p) => html`<tr data-fund="${p.fund}"><td><input type="checkbox" name="inc_${p.id}" aria-label="Report ${p.propertyNo}" ${p.id === preselect ? 'checked' : ''} /></td>
        <td class="desc"><strong>${p.propertyNo}</strong><small>${p.description}${p.condition ? ` · returned ${p.condition.toLowerCase()}` : ''}</small></td><td>${p.fund}</td>${amt(p.cost)}
        <td><select name="mode_${p.id}" aria-label="Mode of disposal of ${p.propertyNo}">${IIRUSP_MODES.map((m) => option(m.code, m.label))}</select><input name="other_${p.id}" placeholder="Others: specify (e.g. donation)" aria-label="Other mode of disposal of ${p.propertyNo}" hidden /></td>
        <td><input type="number" step="0.01" min="0" name="app_${p.id}" aria-label="Appraised value of ${p.propertyNo}" /></td><td><input name="rem_${p.id}" aria-label="Remarks on ${p.propertyNo}" /></td></tr>`)}</tbody></table></div>
      <div class="grid two">
        <label class="field"><span>Inspected by</span><input name="inspectedBy" required value="${sig.inspector?.name || ''}" placeholder="Inspection officer or committee" /></label>
        <label class="field"><span>Date inspected</span><input type="date" name="inspectedOn" value="${today()}" /></label>
        <label class="field"><span>Accountable officer</span><input name="officerName" value="${sig.supply?.name || ''}" /></label>
        <label class="field"><span>Designation</span><input name="officerTitle" value="${sig.supply?.title || ''}" /></label>
        <label class="field"><span>Station</span><input name="station" value="Supply and Property Office" /></label>
        <label class="field"><span>Date of the report</span><input type="date" name="date" value="${today()}" /></label>
        <label class="field span-2"><span>Remarks for all items (optional)</span><input name="reason" placeholder="${pre ? '' : 'e.g. Unserviceable after the annual inspection'}" /></label>
      </div>`,
    async onSubmit(f) {
      const v = formData(f);
      const picked = items.filter((p) => v[`inc_${p.id}`]);
      if (!picked.length) throw new Error('Tick at least one item.');
      const r = await api.post('/api/finance/iirusps', {
        date: v.date, inspectedBy: v.inspectedBy, inspectedOn: v.inspectedOn, reason: v.reason, officerName: v.officerName, officerTitle: v.officerTitle, station: v.station,
        items: picked.map((p) => ({ propertyId: p.id, mode: v[`mode_${p.id}`], modeOther: v[`other_${p.id}`], appraised: v[`app_${p.id}`] || 0, remarks: v[`rem_${p.id}`] })),
      });
      toast(`IIRUSP ${r.no} reported. The approving officer is told.`);
      location.hash = `#/iirusps/${r.id}`;
    },
  });
  form.querySelectorAll('select[name^="mode_"]').forEach((s) => s.addEventListener('change', () => {
    const other = form.querySelector(`[name="other_${s.name.slice(5)}"]`);
    other.hidden = s.value !== 'other';
    if (!other.hidden) other.focus();
  }));
}

// ----- IIRUSP: one report -----
export async function iiruspView(el, params) {
  const r = await api.get(`/api/finance/iirusps/${params.id}`);
  const reload = () => iiruspView(el, params);
  const mine = r.reportedById === ctx.user?.id;
  const open = r.status === 'reported';
  const decide = open && can('finance.approve') && !mine;
  const edit = can('finance.property');
  const live = r.items.filter((i) => i.status !== 'withdrawn');
  const modeOf = (i) => (i.mode === 'other' ? `Others: ${i.modeLabel}` : i.modeLabel);
  const post = (path, title, body, submitLabel, done = 'Done.') => modal({
    title, submitLabel, body,
    async onSubmit(form) {
      await api.post(`/api/finance/iirusps/${r.id}/${path}`, formData(form));
      toast(done);
      reload();
    },
  });
  const sold = live.filter((i) => i.column === 'sale' && i.status === 'disposed');
  mount(el, html`
    ${pageHead(html`IIRUSP ${r.no} ${statusBadge(r.status)}`, `${plural(r.count, 'item')} · fund ${r.fund} · reported ${fmtDate(r.date)} by ${r.reportedBy}`, html`
      ${printLink('iirusp', r.id, 'Print IIRUSP')}
      ${decide ? html`<button class="btn primary" id="approve">Approve disposal</button><button class="btn" id="reject">Do not approve</button>` : ''}
      ${open && edit ? html`<button class="btn ghost" id="withdraw">Withdraw report</button>` : ''}
      ${r.status === 'approved' && edit ? html`<button class="btn" id="disposition">${r.disposition ? 'Change the disposition' : 'Record the disposition'}</button>` : ''}`, ['/iirusps', 'Disposals (IIRUSP)'])}
    ${open ? html`<div class="notice">${icon('clock')}<p><strong>Waiting for approval.</strong> ${mine ? 'You reported it, so someone else (the approving officer) approves it.' : 'It is approved by someone other than the one who reported it.'} Nothing comes off the books until then.</p></div>` : ''}
    ${r.status === 'approved' ? html`<div class="notice ok">${icon('checkCircle')}<p><strong>Approved by ${r.decision.by} on ${fmtDate(r.decision.date)}.</strong> The items are off the books${r.disposition ? `; disposed of on ${fmtDate(r.disposition.date)}, witnessed by ${r.disposition.witness}` : '. Record the disposition (the witness, and the official receipt of what was sold) once it is carried out'}.</p></div>` : ''}
    ${r.dispositionHistory?.length ? html`<details class="card"><summary>Earlier dispositions (${r.dispositionHistory.length})</summary><ul>${r.dispositionHistory.map((h) => html`<li>${fmtDate(h.date)}, witnessed by ${h.witness} (recorded by ${h.by}) · replaced by ${h.replacedBy}: <em>${h.reason}</em></li>`)}</ul></details>` : ''}
    ${r.status === 'not-approved' ? html`<div class="notice bad">${icon('alert')}<p><strong>Not approved by ${r.decision.by} on ${fmtDate(r.decision.date)}.</strong> ${r.decision.reason}. The items stay on the books.</p></div>` : ''}
    ${r.status === 'withdrawn' ? html`<div class="notice">${icon('x')}<p><strong>Withdrawn by ${r.withdrawn?.by || ''}.</strong> ${r.withdrawn?.reason || ''}</p></div>` : ''}
    <section class="card">${infoGrid([
      ['Accountable officer', [r.officer.name, r.officer.title].filter(Boolean).join(', ') || '—'], ['Station', r.officer.station], ['Inspected by', r.inspectedBy], ['Date inspected', fmtDate(r.inspectedOn)],
      r.reason && ['Remarks', r.reason], ['Total cost', money(r.totalCost)], ['Appraised value', money(r.totalAppraised)], r.totalSales && ['Sales', money(r.totalSales)],
    ])}</section>
    <section class="card"><h2>Items</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>Property no.</th><th>Description</th><th>Acquired</th><th class="num">Cost</th><th>Mode of disposal</th><th class="num">Appraised</th><th>Sale (O.R.)</th><th>Remarks</th><th>Status</th>${open && edit ? html`<th></th>` : ''}</tr></thead>
      <tbody>${r.items.map((i) => html`<tr class="${i.status === 'withdrawn' ? 'muted' : ''}"><td><a href="#/property/${i.propertyId}"><strong>${i.propertyNo}</strong></a></td><td class="desc">${i.description}</td><td class="nowrap">${fmtDate(i.acquired)}</td>${amt(i.cost)}<td>${modeOf(i)}</td>${amt(i.appraised, { blankZero: true })}
        <td>${i.orNo ? `${i.orNo} · ${num(i.saleAmount)}` : ''}</td><td>${i.remarks || ''}${i.withdrawn ? html`<small>Withdrawn: ${i.withdrawn.reason}</small>` : ''}</td><td>${statusBadge(i.status, ITEM_STATUS)}</td>
        ${open && edit ? html`<td>${i.status === 'reported' && live.length > 1 ? html`<button class="btn ghost sm" data-withdraw="${i.propertyId}">Take off</button>` : ''}</td>` : ''}</tr>`)}</tbody>
      <tfoot><tr><td colspan="3">${plural(r.count, 'item')}</td>${amt(r.totalCost, { strong: true })}<td></td>${amt(r.totalAppraised, { strong: true })}<td colspan="${open && edit ? 4 : 3}"></td></tr></tfoot></table></div></section>`);

  el.querySelector('#approve')?.addEventListener('click', () => post('approve', `Approve IIRUSP ${r.no}`, html`<p class="muted small">The ${plural(r.count, 'item')} come off the books. Items already issued were expensed when issued and post nothing; an item never issued is written off as a loss.</p><label class="field"><span>Date</span><input type="date" name="date" value="${today()}" /></label>`, 'Approve disposal', `IIRUSP ${r.no} approved.`));
  el.querySelector('#reject')?.addEventListener('click', () => post('reject', `Do not approve IIRUSP ${r.no}`, html`<label class="field"><span>Reason</span><input name="reason" required /></label>`, 'Do not approve'));
  el.querySelector('#withdraw')?.addEventListener('click', () => post('withdraw', `Withdraw IIRUSP ${r.no}`, html`<p class="muted small">The items go back to the supply office's list. The report and its number are kept, marked withdrawn.</p><label class="field"><span>Reason</span><input name="reason" required /></label>`, 'Withdraw'));
  el.querySelectorAll('[data-withdraw]').forEach((b) => b.addEventListener('click', () => {
    const i = r.items.find((x) => x.propertyId === b.dataset.withdraw);
    post('withdraw', `Take ${i.propertyNo} off IIRUSP ${r.no}`, html`<input type="hidden" name="propertyId" value="${i.propertyId}" /><p class="muted small">${i.description}. It stays on the report, marked withdrawn.</p><label class="field"><span>Reason</span><input name="reason" required placeholder="e.g. Can be repaired" /></label>`, 'Take off');
  }));
  el.querySelector('#disposition')?.addEventListener('click', () => modal({
    title: `Disposition of IIRUSP ${r.no}`, submitLabel: 'Save',
    body: html`<p class="muted small">How the disposal was carried out: printed on the IIRUSP's certificate of the witness and its record of sales.</p>
      <label class="field"><span>Date of disposition</span><input type="date" name="date" value="${r.disposition?.date || today()}" /></label>
      <label class="field"><span>Witnessed by</span><input name="witness" required value="${r.disposition?.witness || ''}" /></label>
      ${sold.map((i) => html`<fieldset class="grid two"><legend>${i.propertyNo} · ${i.description} (sold)</legend><label class="field"><span>O.R. no.</span><input name="or_${i.propertyId}" value="${i.orNo || ''}" /></label><label class="field"><span>Amount</span><input type="number" step="0.01" min="0" name="amt_${i.propertyId}" value="${i.saleAmount || ''}" /></label></fieldset>`)}
      ${r.disposition ? html`<label class="field"><span>Reason for the change</span><input name="reason" required minlength="5" maxlength="300" /><span class="hint">The disposition recorded on ${fmtDate(r.disposition.date)} (witnessed by ${r.disposition.witness}) is kept with this reason.</span></label>` : ''}`,
    async onSubmit(form) {
      const v = formData(form);
      await api.put(`/api/finance/iirusps/${r.id}/disposition`, { date: v.date, witness: v.witness, reason: v.reason || '', sales: Object.fromEntries(sold.map((i) => [i.propertyId, { orNo: v[`or_${i.propertyId}`], amount: v[`amt_${i.propertyId}`] }])) });
      toast('Saved.');
      reload();
    },
  }));
}

// ----- Property reports: RegSPI and RSPI tabs -----
const tabs = (type) => html`<nav class="tabs">${[['ppe', 'PPE'], ['semi', 'Semi-expendable'], ['regspi', 'RegSPI'], ['rspi', 'RSPI']].map(([k, l]) => html`<a href="#/property-reports?type=${k}" class="${k === type ? 'active' : ''}">${l}</a>`)}</nav>`;
const reportButtons = html`<button class="btn" id="csv">${icon('download', 16)} CSV</button><button class="btn" id="print">${icon('file', 16)} Print</button>`;
const wire = (el, type, csv) => {
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/property-reports?${new URLSearchParams({ type, ...formData(e.target) })}`;
  };
  el.querySelector('#print').addEventListener('click', () => window.print());
  el.querySelector('#csv').addEventListener('click', csv);
};
export const propertyReportTabs = tabs;

export async function regspiView(el, query) {
  const fund = query.fund || fin.settings.funds[0];
  const year = today().slice(0, 4);
  const from = query.from || `${year}-01-01`;
  const to = query.to || today();
  const d = await api.get(`/api/finance/regspi?${new URLSearchParams({ fund, from, to, valueClass: query.valueClass || '', code: query.code || '' })}`);
  const chart = await fin.chart();
  const semiCodes = fin.settings.semiClasses.map((c) => c.code);
  const classLabel = { high: `High-valued (₱${num(d.highValue).replace(/\.00$/, '')} or more)`, low: `Low-valued (below ₱${num(d.highValue).replace(/\.00$/, '')})` }[d.valueClass] || 'High- and low-valued';
  const qty = (x, k) => (x ? html`<td class="num">${x.qty}</td><td>${x[k] || ''}</td>` : html`<td></td><td></td>`);
  mount(el, html`
    ${pageHead('Property reports', `RegSPI: Registry of Semi-expendable Property Issued (COA Circular 2022-004, Annex ${SEMI_ANNEX.regspi}): every ICS issue, return, re-issue and disposal, with each item's balance.`, reportButtons)}
    ${tabs('regspi')}
    <form class="toolbar" id="f"><select name="fund" aria-label="Fund cluster">${fundOptions(fund)}</select>
      <select name="valueClass" aria-label="Value class">${[['', 'High and low value'], ['high', 'High value'], ['low', 'Low value']].map(([v, l]) => option(v, l, v === d.valueClass))}</select>
      <select name="code" aria-label="Account"><option value="">All semi-expendable accounts</option>${chart.filter((a) => semiCodes.includes(a.code)).map((a) => option(a.code, `${a.code} · ${a.title}`, a.code === d.code))}</select>
      <span class="range"><label>From <input type="date" name="from" value="${from}" /></label><label>To <input type="date" name="to" value="${to}" /></label></span><button class="btn">Show</button></form>
    <div class="card"><div class="print-head"><strong>${fin.settings.entity.name}</strong><span>Registry of Semi-expendable Property Issued (Annex ${SEMI_ANNEX.regspi})</span><span>Fund cluster ${d.fund} · ${d.code ? `${d.code} ${d.codeTitle}` : 'All semi-expendable property'} · ${classLabel}</span><span>${fmtDate(d.from)} to ${fmtDate(d.to)}</span></div>
      ${d.rows.length ? html`<div class="table-scroll"><table class="table compact regspi"><thead>
        <tr><th rowspan="2">Date</th><th rowspan="2">Reference</th><th rowspan="2">Semi-expendable property no.</th><th rowspan="2">Item description</th><th rowspan="2">Useful life</th><th colspan="2">Issued</th><th colspan="2">Returned</th><th colspan="2">Re-issued</th><th rowspan="2" class="num">Disposed</th><th colspan="2">Balance</th><th rowspan="2">Remarks</th></tr>
        <tr><th class="num">Qty</th><th>Office / officer</th><th class="num">Qty</th><th>Office / officer</th><th class="num">Qty</th><th>Office / officer</th><th class="num">Qty</th><th class="num">Amount</th></tr></thead>
        <tbody>${d.rows.map((x) => html`<tr><td class="nowrap">${fmtDate(x.date)}</td><td class="nowrap">${x.reference}</td><td><a href="#/property/${x.propertyId}">${x.propertyNo}</a></td><td class="desc">${x.description}</td><td>${x.life ? `${x.life} yrs` : ''}</td>
          ${qty(x.issued, 'to')}${qty(x.returned, 'from')}${qty(x.reissued, 'to')}<td class="num">${x.disposed ? x.disposed.qty : ''}</td><td class="num">${x.balance}</td>${amt(x.amount)}<td>${x.remarks}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="5">Totals for the period · balance with end users at the end of it</td><td class="num">${d.totals.issued}</td><td></td><td class="num">${d.totals.returned}</td><td></td><td class="num">${d.totals.reissued}</td><td></td><td class="num">${d.totals.disposed}</td><td class="num">${d.totals.balance}</td>${amt(d.totals.amount, { strong: true })}<td></td></tr></tfoot></table></div>`
        : html`<p class="muted">Nothing was issued, returned, re-issued or disposed of in this period. ${d.totals.balance ? `${plural(d.totals.balance, 'item')} (${money(d.totals.amount)}) stay with end users.` : ''}</p>`}
      <p class="muted small">One row per unit: ATLAS keeps property one record per unit. A transfer between end users (ITR) is a return and a re-issue on one row. Property is returned (RRSP) before it is reported unserviceable, so a disposal does not change the balance.</p>
      <div class="sign-row print-only"><div>Prepared by:<br /><br /><strong>${fin.settings.signatories.supply?.name || ''}</strong><br />${fin.settings.signatories.supply?.title || 'Supply and Property Officer'}</div></div></div>`);
  wire(el, 'regspi', () => downloadFile(`regspi-${d.fund}-${d.from}-${d.to}.csv`, toCsv([
    ['Date', 'Reference', 'Semi-expendable property no.', 'Item description', 'Useful life (years)', 'Issued qty', 'Issued to', 'Returned qty', 'Returned from', 'Re-issued qty', 'Re-issued to', 'Disposed qty', 'Balance qty', 'Amount', 'Remarks'],
    ...d.rows.map((x) => [x.date, x.reference, x.propertyNo, x.description, x.life, x.issued?.qty || '', x.issued?.to || '', x.returned?.qty || '', x.returned?.from || '', x.reissued?.qty || '', x.reissued?.to || '', x.disposed?.qty || '', x.balance, x.amount, x.remarks]),
  ])));
}

export async function rspiView(el, query) {
  const fund = query.fund || fin.settings.funds[0];
  const month = query.month || today().slice(0, 7);
  const d = await api.get(`/api/finance/rspi?${new URLSearchParams({ fund, month })}`);
  const sig = fin.settings.signatories;
  mount(el, html`
    ${pageHead('Property reports', `RSPI: Report of Semi-expendable Property Issued (COA Circular 2022-004, Annex ${SEMI_ANNEX.rspi}): the month's ICS issues and the entry they made, the basis of Accounting's entry.`, reportButtons)}
    ${tabs('rspi')}
    <form class="toolbar" id="f"><select name="fund" aria-label="Fund cluster">${fundOptions(fund)}</select><label>Month <input type="month" name="month" value="${month}" /></label><button class="btn">Show</button></form>
    ${d.rows.length ? (d.ledger.agrees ? html`<div class="notice ok">${icon('checkCircle')}<p>Agrees with the ledger: the issues credited ${money(d.ledger.issues)} to the semi-expendable inventory accounts this month${d.ledger.other ? ` (other credits to them: ${money(d.ledger.other)}, from write-offs of property never issued or corrections)` : ''}.</p></div>`
      : html`<div class="notice bad">${icon('alert')}<p>The ledger shows ${money(d.ledger.issues)} credited by ICS issues this month, the report ${money(d.total)}. Check the journal entries of the issues (a reversed or changed entry).</p></div>`) : ''}
    <div class="card"><div class="print-head"><strong>${fin.settings.entity.name}</strong><span>Report of Semi-expendable Property Issued (Annex ${SEMI_ANNEX.rspi})</span><span>Fund cluster ${d.fund} · Serial no. ${d.serialNo} · ${monthName(d.month)}</span></div>
      <h2 class="f-sub">To be filled up by the supply and/or property unit</h2>
      ${d.rows.length ? html`<div class="table-scroll"><table class="table compact"><thead><tr><th>ICS no.</th><th>Responsibility center code</th><th>Semi-expendable property no.</th><th>Item description</th><th>Unit</th><th class="num">Qty issued</th><th class="num">Unit cost</th><th class="num">Amount</th><th>JEV / remarks</th></tr></thead>
        <tbody>${d.rows.map((x) => html`<tr><td class="nowrap">${x.icsNo}<small>${fmtDate(x.date)}</small></td><td>${x.office}</td><td><a href="#/property/${x.propertyId}">${x.propertyNo}</a></td><td class="desc">${x.description}<small>${x.custodian}</small></td><td>${x.unit}</td><td class="num">${x.qty}</td>${amt(x.unitCost)}${amt(x.amount)}<td>${x.jevNo ? html`<a href="#/journals/${x.journalId}">${x.jevNo}</a>${x.reversed ? ' (reversed)' : ''}` : html`<small>${x.remark}</small>`}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="5">${plural(d.rows.length, 'issue')}</td><td class="num">${d.rows.length}</td><td></td>${amt(d.rowsTotal, { strong: true })}<td></td></tr></tfoot></table></div>`
        : html`<p class="muted">No semi-expendable property was issued on an ICS in ${monthName(d.month)} (fund ${d.fund}).</p>`}
      <h2 class="f-sub">To be filled up by the accounting unit: recapitulation</h2>
      ${d.recap.length ? html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Debit: expense account</th><th>Credit: inventory account</th><th class="num">Qty</th><th class="num">Amount</th></tr></thead>
        <tbody>${d.recap.map((x) => html`<tr><td>${x.expense} ${x.expenseTitle}</td><td>${x.code} ${x.title}</td><td class="num">${x.qty}</td>${amt(x.amount)}</tr>`)}</tbody>
        <tfoot><tr><td colspan="3">Total (JEV ${d.jevNos.join(', ') || '—'})</td>${amt(d.total, { strong: true })}</tr></tfoot></table></div>`
        : html`<p class="muted">No entry: nothing issued this month was charged to expense (re-issues and property expensed before were expensed already).</p>`}
      <div class="sign-row print-only"><div>I hereby certify to the correctness of the above information.<br /><br /><strong>${sig.supply?.name || ''}</strong><br />${sig.supply?.title || 'Supply and Property Officer'}</div><div>Posted by:<br /><br />Designated accounting staff<br />Date: ____________</div></div></div>`);
  wire(el, 'rspi', () => downloadFile(`rspi-${d.serialNo}.csv`, toCsv([
    ['Date', 'ICS no.', 'Responsibility center code', 'Semi-expendable property no.', 'Item description', 'Unit', 'Qty issued', 'Unit cost', 'Amount', 'Inventory account', 'Expense account', 'JEV no.', 'Remarks'],
    ...d.rows.map((x) => [x.date, x.icsNo, x.office, x.propertyNo, x.description, x.unit, x.qty, x.unitCost, x.amount, x.code, x.expense, x.jevNo, x.remark]),
  ])));
}

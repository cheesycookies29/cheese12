// Procurement planning: the CSE price list, the offices' PPMPs in their versions, the Annual
// Procurement Plan consolidated from them, the plan beside the budget, and budget realignments
// recorded as documents (server/finance-planning.js).
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, fmtDateTime, badge, downloadFile, toCsv } from '../../ui.js';
import { today as localDate } from '../../ui.js';
import { fundName, manilaDate } from '/shared/finance.js';
import { fin, can, isStaff, money, num, fy, fundOptions, officeOptions, linesTable, wireLines, readLines, clickableRows, amt, infoGrid, trackChanges, busy } from '../state.js';
import { prForm } from './inventory.js';

const today = () => localDate();
const STATUS = { draft: ['Draft', 'gray'], submitted: ['For approval', 'amber'], approved: ['Approved · current', 'green'], superseded: ['Superseded', 'gray'], cancelled: ['Cancelled', 'gray'] };
const planBadge = (s) => badge(STATUS[s]?.[0] || s, STATUS[s]?.[1] || '');
const typeBadge = (d) => badge(d.typeLabel, d.type === 'indicative' ? '' : 'blue');
const qty = (n) => Number(n).toLocaleString('en-PH', { maximumFractionDigits: 4 });
const yearField = (year) => html`<input type="number" name="fy" value="${year}" min="2000" max="2100" aria-label="Fiscal year" style="width:110px" />`;
const printHead = (title, sub) => html`<div class="print-head"><strong>${fin.settings.entity.name}</strong><span>${title}</span><span>${sub}</span></div>`;
const signRow = (...who) => html`<div class="sign-row print-only">${who.map(([label, name, title]) => html`<div>${label}<br /><br /><strong>${name || ''}</strong><br />${title || ''}</div>`)}</div>`;
const historyCard = (rows) => (rows?.length ? html`<section class="card no-print"><h2>History</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
  <tbody>${rows.map((h) => html`<tr><td class="nowrap">${fmtDateTime(h.at)}</td><td>${h.by}</td><td>${h.action}</td></tr>`)}</tbody></table></div></section>` : '');
const changesCard = (c, { before, after, what }) => (c ? html`<section class="card"><h2>What changed from ${what}</h2>
  <p class="muted small">${c.added.length} added · ${c.changed.length} changed · ${c.removed.length} removed${before != null ? html` · total ${money(before)} → <strong>${money(after)}</strong>` : ''}</p>
  ${c.added.length + c.changed.length + c.removed.length ? html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Change</th><th>Line</th><th class="num">Before</th><th class="num">After</th></tr></thead><tbody>
    ${c.added.map((x) => html`<tr><td>${badge('Added', 'green')}</td><td>${x.description}</td><td class="num">—</td>${amt(x.amount)}</tr>`)}
    ${c.changed.map((x) => html`<tr><td>${badge('Changed', 'amber')}</td><td>${x.description}<small>${x.fields.map((f) => FIELD[f] || f).join(', ')}</small></td>${amt(x.from)}${amt(x.to)}</tr>`)}
    ${c.removed.map((x) => html`<tr><td>${badge('Removed', 'red')}</td><td>${x.description}</td>${amt(x.amount)}<td class="num">—</td></tr>`)}</tbody></table></div>` : html`<p class="muted">The lines are the same.</p>`}</section>` : '');
const FIELD = { description: 'description', unit: 'unit', qty: 'quantity', unitCost: 'unit cost', mode: 'mode of procurement', quarter: 'quarter', fund: 'fund', code: 'object code' };
const act = async (fn, done) => {
  try {
    await fn();
    ctx.refreshBadges?.();
    done?.();
  } catch (err) {
    toast(err.message, 'error');
  }
};

// ===== CSE price list =====
export async function priceListView(el, _p, query) {
  const year = Number(query.fy) || fy();
  const d = await api.get(`/api/finance/price-list?${new URLSearchParams({ fy: year, q: query.q || '', ...(query.all ? { all: 1 } : {}) })}`);
  const edit = can('finance.procure');
  const reload = () => priceListView(el, _p, query);
  mount(el, html`
    ${pageHead('CSE price list', `Common-use supplies and equipment: one price list a year, kept by the supply office. It gives the unit cost when an office plans (PPMP) and when it requests a purchase.`, edit ? html`<button class="btn" id="copy">${icon('plus', 16)} Start ${year + 1} from this list</button><button class="btn" id="import">${icon('download', 16)} Load a CSV file</button><button class="btn primary" id="add">${icon('plus', 16)} New item</button>` : '')}
    <form class="toolbar" id="f"><select name="fy" aria-label="Year">${[...new Set([year, ...d.years])].sort((a, b) => b - a).map((y) => option(y, `Price list ${y}`, y === year))}</select><input type="search" name="q" value="${query.q || ''}" placeholder="Item code or description" aria-label="Search by item code or description" />${edit ? html`<label class="check-row inline"><input type="checkbox" name="all" ${query.all ? 'checked' : ''} /> Show items switched off</label>` : ''}<button class="btn">Show</button></form>
    ${d.rows.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>Item code</th><th>Description</th><th>Unit</th><th class="num">Price ${year}</th><th>Source</th>${edit ? html`<th></th>` : ''}</tr></thead>
      <tbody>${d.rows.map((r) => html`<tr><td class="nowrap"><strong>${r.code}</strong></td><td>${r.description}${r.active === false ? html` <span class="badge gray">Off</span>` : ''}</td><td>${r.unit}</td>${amt(r.price)}<td><small>${r.source || '—'}</small></td>${edit ? html`<td class="row-actions"><button class="btn sm" data-edit="${r.id}">Edit</button></td>` : ''}</tr>`)}</tbody></table></div>
      <p class="muted small">${d.rows.length} item${d.rows.length === 1 ? '' : 's'} shown of ${d.count} on the ${year} list.</p></div>`
      : html`<div class="card empty">${icon('table', 40)}<h2>${d.count ? 'No item matches' : `No price list for ${year} yet`}</h2><p>${d.count ? 'Try another word.' : edit ? 'Load the year\'s list from a CSV file (Item code, Description, Unit, Price), or start it from last year\'s list.' : 'The supply office loads the list each year.'}</p></div>`}`);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    const v = formData(e.target);
    location.hash = `#/price-list?${new URLSearchParams({ fy: v.fy, q: v.q, ...(v.all ? { all: 1 } : {}) })}`;
  };
  const form = (it) => modal({
    title: it ? `Edit ${it.code}` : `New item on the ${year} price list`, submitLabel: it ? 'Save' : 'Add',
    body: html`<div class="grid two"><label class="field"><span>Item code</span><input name="code" value="${it?.code || ''}" required maxlength="30" /></label><label class="field"><span>Unit</span><input name="unit" value="${it?.unit || ''}" placeholder="ream, box, piece" required maxlength="20" /></label>
      <label class="field span-2"><span>Description</span><input name="description" value="${it?.description || ''}" required maxlength="300" /></label>
      <label class="field"><span>Price for ${year}</span><input type="number" step="0.01" min="0" name="price" value="${it?.price ?? ''}" required /></label>
      ${it ? html`<label class="field check"><input type="checkbox" name="active" ${it.active === false ? '' : 'checked'} /> <span>In use</span></label>` : html`<label class="field"><span>Source (optional)</span><input name="source" maxlength="120" placeholder="e.g. PS-DBM price list, January ${year}" /></label>`}</div>`,
    async onSubmit(f) {
      const v = formData(f);
      if (it) await api.put(`/api/finance/price-list/${it.id}`, { ...v, active: Boolean(v.active) });
      else await api.post('/api/finance/price-list', { ...v, fy: year });
      toast('Saved.');
      reload();
    },
  });
  el.querySelector('#add')?.addEventListener('click', () => form(null));
  el.querySelector('#copy')?.addEventListener('click', () => modal({
    title: `Start the ${year + 1} price list`, submitLabel: `Copy to ${year + 1}`,
    body: html`<p>Copies the ${d.count} item${d.count === 1 ? '' : 's'} in use on the ${year} list to ${year + 1}, at the same prices. Then update the prices, by a file or one by one. The ${year} list stays as it is.</p>`,
    async onSubmit() {
      const r = await api.post('/api/finance/price-list/copy', { from: year, to: year + 1 });
      toast(`${r.count} items copied to ${r.fy}.`);
      location.hash = `#/price-list?fy=${r.fy}`;
    },
  }));
  el.querySelector('#import')?.addEventListener('click', () => importModal(year, reload));
  el.onclick = (e) => {
    const b = e.target.closest('[data-edit]');
    if (b) form(d.rows.find((r) => r.id === b.dataset.edit));
  };
}
// Step 1: choose the file. Step 2: the preview (what would be added and changed, and the lines with errors), then load.
function importModal(year, done) {
  modal({
    title: `Load the ${year} price list from a file`, submitLabel: 'Check the file',
    body: html`<p class="muted small">A CSV file (saved from Excel or Google Sheets as CSV) with a first line naming the columns: <strong>Item code, Description, Unit, Price</strong>. An item already on the ${year} list gets the new price; the others are added. Nothing is loaded until you have seen the check.</p>
      <label class="field"><span>CSV file</span><input type="file" name="file" accept=".csv,text/csv" required /></label>
      <label class="field"><span>Source (optional)</span><input name="source" maxlength="120" placeholder="e.g. PS-DBM price list, January ${year}" /></label>`,
    async onSubmit(f) {
      const file = f.querySelector('[name=file]').files[0];
      if (!file) throw new Error('Choose the CSV file.');
      if (file.size > 600_000) throw new Error('The file is too large (the limit is about 600 KB). Split it into two files.');
      const csv = await file.text();
      const source = formData(f).source;
      const p = await api.post('/api/finance/price-list/import', { fy: year, csv, dryRun: true });
      const n = p.counts.add + p.counts.update;
      setTimeout(() => modal({
        title: `Check: ${file.name}`, wide: true, submitLabel: n ? `Load ${n} item${n === 1 ? '' : 's'}` : null,
        body: html`<div class="stats"><div class="card"><small>New items</small><strong>${p.counts.add}</strong></div><div class="card"><small>Price or details changed</small><strong>${p.counts.update}</strong></div><div class="card"><small>Already the same</small><strong>${p.counts.same}</strong></div><div class="card ${p.counts.errors ? 'warn' : ''}"><small>Lines with errors</small><strong>${p.counts.errors}</strong></div></div>
          ${p.errors.length ? html`<h3 class="sub-h">Lines with errors (left out)</h3><div class="table-scroll"><table class="table compact"><thead><tr><th>Line</th><th>Item code</th><th>What is wrong</th></tr></thead><tbody>${p.errors.map((x) => html`<tr><td>${x.line}</td><td>${x.code || '—'}</td><td>${x.message}</td></tr>`)}</tbody></table></div>
            <p class="muted small">Correct these lines in the file and load it again later; the good lines can be loaded now.</p>` : ''}
          ${p.rows.length ? html`<h3 class="sub-h">Lines to load${p.rows.length < n + p.counts.same ? ` (the first ${p.rows.length})` : ''}</h3><div class="table-scroll"><table class="table compact"><thead><tr><th>Line</th><th>Item code</th><th>Description</th><th>Unit</th><th class="num">Price</th><th></th></tr></thead>
            <tbody>${p.rows.map((x) => html`<tr><td>${x.line}</td><td class="nowrap">${x.code}</td><td>${x.description}</td><td>${x.unit}</td>${amt(x.price)}<td>${x.action === 'add' ? badge('New', 'green') : x.action === 'update' ? html`${badge('Changed', 'amber')}${x.oldPrice != null && x.oldPrice !== x.price ? html`<small>was ${num(x.oldPrice)}</small>` : ''}` : badge('Same', 'gray')}</td></tr>`)}</tbody></table></div>` : ''}`,
        async onSubmit() {
          const r = await api.post('/api/finance/price-list/import', { fy: year, csv, source });
          toast(`${r.counts.add} added, ${r.counts.update} changed${r.counts.errors ? `, ${r.counts.errors} left out` : ''}.`);
          done();
        },
      }), 0);
    },
  });
}

// ===== PPMP =====
export async function ppmpListView(el, _p, query) {
  const year = Number(query.fy) || fy();
  const tab = query.status ?? 'current';
  const list = await api.get(`/api/finance/ppmps?${new URLSearchParams({ fy: year, ...(tab ? { status: tab } : {}) })}`);
  const offices = fin.settings.offices || [];
  mount(el, html`
    ${pageHead('PPMP', `Project Procurement Management Plans for ${year}: what each office plans to buy in the year. One plan per office; a change is a new version (Final, Amended, Supplemental) that supersedes the last, never an edit. Purchase requests are made from the approved plan.`, html`${isStaff() ? '' : html`<a class="btn" href="#/price-list?fy=${year}">${icon('table', 16)} CSE price list</a>`}<button class="btn primary" id="add">${icon('plus', 16)} New PPMP</button>`)}
    <nav class="tabs">${[['current', 'Current'], ['submitted', 'For approval'], ['draft', 'Drafts'], ['', 'All versions']].map(([v, l]) => html`<a href="#/ppmp?status=${v}&fy=${year}" class="${v === tab ? 'active' : ''}">${l}</a>`)}</nav>
    <form class="toolbar" id="f"><input type="hidden" name="status" value="${tab}" />${yearField(year)}<button class="btn">Show</button></form>
    ${offices.length ? '' : html`<p class="notice bad">The offices are not set up yet. The accounting office adds them in Finance settings (Offices / responsibility centers); a PPMP belongs to one of them.</p>`}
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>PPMP</th><th>Office</th><th>Version</th><th>Status</th><th class="num">Lines</th><th class="num">Total</th><th>Prepared by</th></tr></thead>
      <tbody>${list.map((p) => html`<tr data-href="/ppmp/${p.id}"><td><a href="#/ppmp/${p.id}"><strong>${p.no}</strong></a></td><td>${p.office}<small>${p.officeName}</small></td><td>${typeBadge(p)}</td><td>${planBadge(p.status)}</td><td class="num">${p.lines}</td>${amt(p.total)}<td>${p.preparedBy?.name || ''}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('clipboard', 40)}<h2>${tab === 'current' ? `No approved PPMP for ${year} yet` : 'Nothing here'}</h2><p>${tab === 'current' ? 'An office prepares its PPMP, submits it, and the approving officer approves it. Until then the office cannot request a purchase.' : 'Look under another tab.'}</p></div>`}`);
  clickableRows(el);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/ppmp?${new URLSearchParams(formData(e.target))}`;
  };
  el.querySelector('#add').addEventListener('click', () => modal({
    title: 'New PPMP', submitLabel: 'Start the draft',
    body: html`<p class="muted small">The first plan of an office for a year is <strong>Indicative</strong> (made with the budget proposal, a forecast) or <strong>Final</strong> (after the budget is approved; purchases are made from it). To change an approved plan, open it and choose <strong>Amend</strong>.</p>
      <div class="grid two"><label class="field span-2"><span>Office</span><select name="office" required>${officeOptions('', { blank: '' })}</select></label>
      <label class="field"><span>Fiscal year</span><input type="number" name="fy" value="${year}" min="2000" max="2100" required /></label>
      <label class="field"><span>Version</span><select name="type">${option('final', 'Final')}${option('indicative', 'Indicative')}</select></label>
      <label class="field span-2"><span>Your position</span><input name="preparerTitle" maxlength="120" placeholder="e.g. Dean, College of Computing Studies" /></label></div>`,
    async onSubmit(f) {
      const p = await api.post('/api/finance/ppmps', formData(f));
      toast(`${p.no} started.`);
      location.hash = `#/ppmp/${p.id}`;
    },
  }));
}

export async function ppmpView(el, params) {
  const [p, opts] = await Promise.all([api.get(`/api/finance/ppmps/${params.id}`), api.get('/api/finance/ppmps/options')]);
  const prices = p.status === 'draft' ? (await api.get(`/api/finance/price-list?fy=${p.fy}`)).rows : [];
  const reload = () => ppmpView(el, params);
  const mine = p.preparedBy?.userId === ctx.user.id;
  const edit = p.status === 'draft' && (mine || can('finance.procure'));
  const approver = can('finance.approve') && !mine && p.submittedBy?.userId !== ctx.user.id && !(p.contributors || []).includes(ctx.user.id);
  const code = (c) => `${c.code} · ${c.title}`;
  const cols = [
    { key: 'key', label: '', type: 'hidden' },
    { key: 'cseCode', label: 'CSE item (optional)', type: 'select', options: (v) => html`<option value="">Not on the CSE list</option>${prices.map((r) => option(r.code, `${r.description} (${r.unit}) · ${num(r.price)}`, r.code === v))}`, width: '16%' },
    { key: 'description', label: 'Description', type: 'text' },
    { key: 'unit', label: 'Unit', type: 'text', width: '70px' },
    { key: 'qty', label: 'Qty', type: 'number', step: 'any', width: '80px' },
    { key: 'unitCost', label: 'Est. unit cost', type: 'number', width: '110px' },
    { key: 'mode', label: 'Mode of procurement', type: 'select', options: (v) => html`${opts.modes.map((m) => option(m, m, m === v))}` },
    { key: 'quarter', label: 'Quarter', type: 'select', options: (v) => html`${opts.quarters.map((q) => option(q, `Q${q}`, String(q) === String(v ?? 1)))}`, width: '74px' },
    { key: 'fund', label: 'Fund', type: 'select', options: (v) => html`${opts.funds.map((f) => option(f, f, f === v))}`, width: '70px' },
    { key: 'code', label: 'Object code', type: 'select', options: (v) => html`<option value="">Pick…</option>${opts.objectCodes.map((c) => option(c.code, code(c), c.code === v))}`, width: '16%' },
  ];
  const showBalance = p.status === 'approved';
  const head = fin.settings.signatories.head || {};
  mount(el, html`
    ${pageHead(html`${p.no} ${typeBadge(p)} ${planBadge(p.status)}`, `${p.officeName} · Fiscal year ${p.fy} · ${p.lines} line${p.lines === 1 ? '' : 's'} · ${money(p.total)}`, html`
      ${p.status !== 'draft' ? html`<button class="btn" id="print">${icon('file', 16)} Print</button>` : ''}
      ${edit ? html`<button class="btn primary" data-a="submit">Submit for approval</button>` : ''}
      ${p.status === 'submitted' && approver ? html`<button class="btn" data-a="return">Return</button><button class="btn primary" data-a="approve">Approve</button>` : ''}
      ${p.status === 'approved' ? html`<button class="btn" data-a="amend">${icon('plus', 16)} Amend</button>${p.type !== 'indicative' ? html`<button class="btn primary" data-a="pr">${icon('cart', 16)} Purchase request</button>` : ''}` : ''}
      ${['draft', 'submitted'].includes(p.status) && (mine || can('finance.procure') || can('finance.approve')) ? html`<button class="btn danger ghost" data-a="cancel">Cancel</button>` : ''}`, ['/ppmp', 'PPMP'])}
    ${p.returned && p.status === 'draft' ? html`<p class="notice bad">Returned by ${p.returned.by}: ${p.returned.reason}</p>` : ''}
    ${p.status === 'submitted' && can('finance.approve') && !approver ? html`<p class="notice info">You prepared, changed or submitted this PPMP, so another approving officer approves it.</p>` : ''}
    ${p.status === 'approved' && p.type === 'indicative' ? html`<p class="notice info">An Indicative PPMP is a forecast made with the budget proposal. Purchases start from the <strong>Final</strong> PPMP: choose Amend once the budget is approved.</p>` : ''}
    ${p.status === 'approved' && p.app && !p.app.includes ? html`<p class="notice info">The approved APP (${p.app.no}) was consolidated before this version. Lines that are new or raised here can be requested once the supply office consolidates an APP amendment and it is approved.</p>` : ''}
    ${p.status === 'superseded' ? html`<p class="notice info">This version was superseded. It is kept as it was approved.</p>` : ''}
    <section class="card">${printHead(`Project Procurement Management Plan (${p.typeLabel})`, `${p.officeName} · Fiscal year ${p.fy} · ${p.no}`)}
      ${infoGrid([['Office', `${p.office} · ${p.officeName}`], ['Version', `${p.typeLabel}, version ${p.version}`], p.supersedesNo && ['Supersedes', p.supersedesNo], p.reason && ['Reason for the change', p.reason],
        ['Prepared by', `${p.preparedBy?.name || ''}${p.preparedBy?.title ? `, ${p.preparedBy.title}` : ''}`], ['Approved by', p.approvedBy ? `${p.approvedBy.name}, ${fmtDate(manilaDate(p.approvedBy.at))}` : '—'], p.cancelReason && ['Cancelled', p.cancelReason]])}</section>
    ${edit ? html`<form class="card" id="lines-form"><h2>Lines</h2>
        <p class="muted small">One line for each thing the office plans to buy this year. Pick a CSE item to take its description, unit and this year's price; describe anything else yourself. The object code is the expense (MOOE) or capital outlay account it is charged to.</p>
        ${linesTable('ppmp-lines', cols, p.items, { total: true, addLabel: 'Add line' })}
        <div class="form-actions"><button class="btn primary" type="submit">Save the lines</button></div></form>`
      : html`<section class="card"><div class="table-scroll"><table class="table compact report"><thead><tr><th>Description</th><th>Unit</th><th class="num">Qty</th><th class="num">Est. unit cost</th><th class="num">Est. budget</th><th>Mode</th><th>Qtr</th><th>Fund</th><th>Object code</th>${showBalance ? html`<th class="num no-print">Requested</th><th class="num no-print">Left</th><th class="no-print">APP line</th>` : ''}</tr></thead>
        <tbody>${p.items.map((i) => html`<tr><td class="desc">${i.description}${i.cseCode ? html`<small>CSE ${i.cseCode}</small>` : ''}</td><td>${i.unit}</td><td class="num">${qty(i.qty)}</td>${amt(i.unitCost)}${amt(i.amount)}<td><small>${i.mode}</small></td><td>Q${i.quarter}</td><td>${i.fund}</td><td>${i.code}<small>${i.accountTitle}</small></td>
          ${showBalance ? html`<td class="num no-print">${i.usedQty ? html`${qty(i.usedQty)}<small>${num(i.usedAmount)}</small>` : '—'}</td><td class="num no-print"><strong>${qty(Math.max(0, i.leftQty))}</strong><small>${num(Math.max(0, i.leftAmount))}</small></td><td class="no-print">${i.appRef || (i.inApp === false ? badge('Not in the APP yet', 'amber') : '—')}</td>` : ''}</tr>`)}</tbody>
        <tfoot><tr><td colspan="4">Total</td>${amt(p.total, { strong: true })}<td colspan="${showBalance ? 4 : 4}"></td>${showBalance ? html`<td colspan="3" class="no-print"></td>` : ''}</tr></tfoot></table></div>
        ${signRow(['Prepared by:', p.preparedBy?.name, p.preparedBy?.title || 'End user / head of office'], ['Approved by:', p.approvedBy?.name || head.name, p.approvedBy?.title || head.title])}</section>`}
    ${changesCard(p.changes, { before: p.previousTotal, after: p.total, what: p.supersedesNo })}
    ${p.versions.length > 1 ? html`<section class="card no-print"><h2>Versions of this plan</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>PPMP</th><th>Version</th><th>Status</th><th class="num">Total</th><th>Reason</th><th>Approved</th></tr></thead>
      <tbody>${p.versions.map((v) => html`<tr data-href="/ppmp/${v.id}"><td><a href="#/ppmp/${v.id}">${v.id === p.id ? html`<strong>${v.no}</strong>` : v.no}</a></td><td>${v.typeLabel}</td><td>${planBadge(v.status)}</td>${amt(v.total)}<td>${v.reason || '—'}</td><td>${v.approvedBy ? `${v.approvedBy}, ${fmtDate(manilaDate(v.approvedAt))}` : '—'}</td></tr>`)}</tbody></table></div></section>` : ''}
    ${historyCard(p.history)}`);
  clickableRows(el);
  el.querySelector('#print')?.addEventListener('click', () => window.print());
  const form = el.querySelector('#lines-form');
  const saveLines = () => api.put(`/api/finance/ppmps/${p.id}`, { items: readLines(form, 'ppmp-lines') });
  if (form) {
    const total = (rows) => `Total ${money(rows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.unitCost) || 0), 0))}`;
    const update = wireLines(form, 'ppmp-lines', total);
    const track = trackChanges(form);
    // Picking a CSE item fills the line from the year's price list.
    form.addEventListener('change', (e) => {
      if (e.target.dataset.k !== 'cseCode') return;
      const r = prices.find((x) => x.code === e.target.value);
      if (!r) return;
      const tr = e.target.closest('tr');
      const set = (k, v) => (tr.querySelector(`[data-k="${k}"]`).value = v);
      set('description', r.description);
      set('unit', r.unit);
      set('unitCost', r.price);
      update();
    });
    form.onsubmit = (e) => {
      e.preventDefault();
      busy(form, () => act(async () => {
        await saveLines();
        track.saved();
        toast('Lines saved.');
      }, reload));
    };
  }
  el.onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return undefined;
    const post = (a, body = {}) => api.post(`/api/finance/ppmps/${p.id}/${a}`, body);
    const a = b.dataset.a;
    if (a === 'submit') return act(async () => {
      await saveLines(); // what is on the screen is what is submitted
      ctx.dirty = null;
      await post('submit');
      toast('Submitted for approval.');
    }, reload);
    if (a === 'approve') return modal({ title: `Approve ${p.no}`, submitLabel: 'Approve', body: html`<p>${p.typeLabel} PPMP of ${p.officeName} for ${p.fy}: ${p.lines} line${p.lines === 1 ? '' : 's'}, ${money(p.total)}.${p.supersedesNo ? ` It supersedes ${p.supersedesNo}, which is kept as it was.` : ''}</p><p class="muted small">Once approved it cannot be edited; a later change is a new version.</p>`, async onSubmit() { await post('approve'); toast('Approved.'); ctx.refreshBadges?.(); reload(); } });
    if (a === 'return') return modal({ title: `Return ${p.no}`, submitLabel: 'Return to the preparer', body: html`<label class="field"><span>What is to be corrected</span><input name="reason" required maxlength="300" /></label>`, async onSubmit(f) { await post('return', formData(f)); toast('Returned.'); ctx.refreshBadges?.(); reload(); } });
    if (a === 'cancel') return modal({ title: `Cancel ${p.no}`, submitLabel: 'Cancel this version', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" required maxlength="300" /></label><p class="muted small">The version is kept on record as cancelled; its number is not used again.</p>`, async onSubmit(f) { await post('cancel', formData(f)); toast('Cancelled.'); ctx.refreshBadges?.(); reload(); } });
    if (a === 'pr') return prForm({ office: p.office });
    if (a === 'amend') {
      const types = p.type === 'indicative' ? [['final', 'Final (the budget is approved)'], ['amended', 'Amended'], ['supplemental', 'Supplemental']] : [['amended', 'Amended (change, lower or remove lines)'], ['supplemental', 'Supplemental (only add or raise lines)']];
      return modal({
        title: `Amend ${p.no}`, submitLabel: 'Start the new version',
        body: html`<p class="muted small">Starts a new version as a copy of this one. This version stays the current plan until the new one is approved; then it is kept as superseded.</p>
          <label class="field"><span>The new version is</span><select name="type">${types.map(([v, l]) => option(v, l))}</select></label>
          <label class="field"><span>Reason for the change</span><input name="reason" required maxlength="500" placeholder="e.g. Two printers for the new laboratory" /></label>`,
        async onSubmit(f) {
          const n = await api.post('/api/finance/ppmps', { office: p.office, fy: p.fy, ...formData(f) });
          toast(`${n.no} started.`);
          location.hash = `#/ppmp/${n.id}`;
        },
      });
    }
    return undefined;
  };
}

// ===== Annual Procurement Plan =====
export async function appListView(el, _p, query) {
  const year = Number(query.fy) || fy();
  const d = await api.get(`/api/finance/apps?fy=${year}`);
  const cur = d.list.find((a) => a.id === d.currentId);
  const open = d.list.find((a) => a.id === d.openId);
  const edit = can('finance.procure');
  const missing = d.offices.filter((o) => !o.ppmp);
  mount(el, html`
    ${pageHead('Annual procurement plan', `The APP for ${year}, consolidated from the offices' approved PPMPs. It is never retyped: when a PPMP changes, a new version of the APP (an amendment) takes it in.`, edit && !open ? html`<button class="btn primary" id="add">${icon('plus', 16)} Consolidate ${cur ? 'an amendment' : 'the APP'}</button>` : '')}
    <form class="toolbar" id="f">${yearField(year)}<button class="btn">Show</button></form>
    ${cur ? html`<div class="stats"><a class="card accent" href="#/app-plan/${cur.id}"><small>Current APP</small><strong>${cur.no}</strong><span class="muted small">${cur.typeLabel} · approved ${fmtDate(manilaDate(cur.approvedBy.at))}</span></a><div class="card"><small>Total</small><strong>${money(cur.total)}</strong><span class="muted small">${cur.lineCount} lines</span></div><div class="card"><small>Offices in it</small><strong>${cur.offices}</strong><span class="muted small">of ${d.offices.length}</span></div></div>` : ''}
    ${open ? html`<p class="notice info"><span>${open.no} (${open.typeLabel}) is a draft waiting for the approving officer. <a href="#/app-plan/${open.id}">Open it</a>.</span></p>` : ''}
    ${cur && d.pending.length && !open ? html`<div class="notice bad"><p><strong>The APP needs an amendment.</strong> ${d.pending.length === 1 ? 'An office\'s approved PPMP has' : `${d.pending.length} offices' approved PPMPs have`} changed since ${cur.no}: ${d.pending.map((x) => (x.no ? `${x.office} (${x.no}${x.was ? `, was ${x.was}` : ', new'})` : `${x.office} (no longer in the plan)`)).join('; ')}. Their new or raised lines cannot be requested until an amendment is consolidated and approved.</p></div>` : ''}
    ${d.list.length ? html`<section class="card"><h2>Versions</h2><div class="table-scroll"><table class="table"><thead><tr><th>APP</th><th>Version</th><th>Status</th><th class="num">Offices</th><th class="num">Lines</th><th class="num">Total</th><th>Reason</th></tr></thead>
      <tbody>${d.list.map((a) => html`<tr data-href="/app-plan/${a.id}"><td><a href="#/app-plan/${a.id}"><strong>${a.no}</strong></a>${a.resolutionNo ? html`<small>${a.resolutionNo}</small>` : ''}</td><td>${typeBadge(a)}</td><td>${planBadge(a.status)}</td><td class="num">${a.offices}</td><td class="num">${a.lineCount}</td>${amt(a.total)}<td>${a.reason || '—'}</td></tr>`)}</tbody></table></div></section>`
      : html`<div class="card empty">${icon('clipboard', 40)}<h2>No APP for ${year} yet</h2><p>${edit ? 'When the offices\' PPMPs are approved, choose Consolidate the APP.' : 'The supply office consolidates it from the approved PPMPs.'}</p></div>`}
    <section class="card"><h2>The offices' PPMPs for ${year}</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>Office</th><th>Current approved PPMP</th><th class="num">Total</th></tr></thead>
      <tbody>${d.offices.map((o) => html`<tr><td><strong>${o.office}</strong><small>${o.officeName}</small></td><td>${o.ppmp ? html`<a href="#/ppmp/${o.ppmp.id}">${o.ppmp.no}</a> <small>${o.ppmp.typeLabel}</small>` : html`<span class="muted">None yet</span>`}</td>${o.ppmp ? amt(o.ppmp.total) : html`<td class="num">—</td>`}</tr>`)}</tbody></table></div>
      ${missing.length ? html`<p class="muted small">${missing.length} office${missing.length === 1 ? ' has' : 's have'} no approved PPMP for ${year}; they cannot request purchases until they do.</p>` : ''}</section>`);
  clickableRows(el);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/app-plan?${new URLSearchParams(formData(e.target))}`;
  };
  el.querySelector('#add')?.addEventListener('click', () => modal({
    title: cur ? `Amend the ${year} APP` : `Consolidate the ${year} APP`, submitLabel: 'Consolidate',
    body: html`<p class="muted small">Takes every office's current approved PPMP and makes the APP's lines from them. Each line keeps its reference number from version to version. The approving officer then approves it${cur ? `; until then ${cur.no} stays the current APP` : ''}.</p>
      <label class="field"><span>Version</span><select name="type">${d.nextTypes.map((t) => option(t.id, t.label, cur ? t.id === 'amended' : t.id === 'final'))}</select><span class="hint">An Indicative APP takes in indicative PPMPs; the others take in Final and later PPMPs only.</span></label>
      ${cur ? html`<label class="field"><span>Reason for the amendment</span><input name="reason" required maxlength="500" /></label>` : ''}
      <label class="field"><span>BAC resolution (optional)</span><input name="resolutionNo" maxlength="80" placeholder="e.g. BAC Resolution No. 07, s. ${year}" /></label>`,
    async onSubmit(f) {
      const a = await api.post('/api/finance/apps', { fy: year, ...formData(f) });
      toast(`${a.no} consolidated.`);
      ctx.refreshBadges?.();
      location.hash = `#/app-plan/${a.id}`;
    },
  }));
}

export async function appView(el, params) {
  const a = await api.get(`/api/finance/apps/${params.id}`);
  const reload = () => appView(el, params);
  const mineDraft = a.preparedBy?.userId === ctx.user.id || (a.contributors || []).includes(ctx.user.id);
  const head = fin.settings.signatories.head || {};
  const sup = fin.settings.signatories.supply || {};
  const offices = a.ppmps.map((x) => ({ ...x, lines: a.lines.filter((l) => l.office === x.office) }));
  mount(el, html`
    ${pageHead(html`${a.no} ${typeBadge(a)} ${planBadge(a.status)}`, `Annual Procurement Plan · Fiscal year ${a.fy} · ${a.lines.length} lines from ${a.ppmps.length} office${a.ppmps.length === 1 ? '' : 's'} · ${money(a.total)}`, html`
      <button class="btn" id="csv">${icon('download', 16)} CSV</button><button class="btn" id="print">${icon('file', 16)} Print</button>
      ${a.status === 'draft' && can('finance.procure') ? html`<button class="btn" data-a="consolidate">Consolidate again</button>` : ''}
      ${a.status === 'draft' && can('finance.approve') && !mineDraft ? html`<button class="btn primary" data-a="approve">Approve</button>` : ''}
      ${a.status === 'draft' && (can('finance.procure') || can('finance.approve')) ? html`<button class="btn danger ghost" data-a="cancel">Cancel</button>` : ''}`, ['/app-plan', 'Annual procurement plan'])}
    ${a.pending.length ? html`<p class="notice bad">${a.status === 'draft' ? 'The approved PPMPs changed since this draft was consolidated' : 'Approved PPMPs changed since this APP'}: ${a.pending.map((x) => `${x.office}${x.no ? ` (${x.no})` : ''}`).join(', ')}. ${a.status === 'draft' ? 'Choose Consolidate again before it is approved.' : 'The supply office consolidates an amendment.'}</p>` : ''}
    ${a.status === 'draft' && can('finance.approve') && mineDraft ? html`<p class="notice info">You consolidated this APP, so another approving officer approves it.</p>` : ''}
    <section class="card no-print">${infoGrid([['Version', `${a.typeLabel}, version ${a.version}`], a.supersedesNo && ['Supersedes', a.supersedesNo], a.reason && ['Reason for the change', a.reason], ['BAC resolution', a.resolutionNo || '—'], ['Consolidated by', `${a.preparedBy?.name || ''}, ${fmtDateTime(a.consolidatedAt)}`], ['Approved by', a.approvedBy ? `${a.approvedBy.name}, ${fmtDate(manilaDate(a.approvedBy.at))}` : '—'], a.cancelReason && ['Cancelled', a.cancelReason]])}</section>
    <section class="card">${printHead(`Annual Procurement Plan (${a.typeLabel})`, `Fiscal year ${a.fy} · ${a.no}${a.resolutionNo ? ` · ${a.resolutionNo}` : ''}`)}
      <div class="table-scroll"><table class="table compact report"><thead><tr><th>Reference</th><th>Description</th><th>Unit</th><th class="num">Qty</th><th class="num">Est. unit cost</th><th class="num">Est. budget</th><th>Mode</th><th>Qtr</th><th>Fund</th><th>Object code</th></tr></thead>
      ${offices.map((o) => html`<tbody><tr class="group"><th colspan="10">${o.office} · ${o.officeName} <small>${o.no} (${o.typeLabel})</small></th></tr>
        ${o.lines.map((l) => html`<tr><td class="nowrap">${l.ref}</td><td class="desc">${l.description}${l.cseCode ? html`<small>CSE ${l.cseCode}</small>` : ''}</td><td>${l.unit}</td><td class="num">${qty(l.qty)}</td>${amt(l.unitCost)}${amt(l.amount)}<td><small>${l.mode}</small></td><td>Q${l.quarter}</td><td>${l.fund}</td><td>${l.code}<small>${l.accountTitle}</small></td></tr>`)}
        <tr class="subtotal"><td colspan="5">Total, ${o.office}</td>${amt(o.lines.reduce((s, l) => s + l.amount, 0), { strong: true })}<td colspan="4"></td></tr></tbody>`)}
      <tfoot><tr><td colspan="5">Total</td>${amt(a.total, { strong: true })}<td colspan="4"></td></tr></tfoot></table></div>
      <div class="grid two plan-sums"><div><h2 class="sub-h">By mode of procurement</h2><table class="table compact"><tbody>${a.byMode.map((m) => html`<tr><td>${m.mode}</td>${amt(m.amount)}</tr>`)}</tbody></table></div>
        <div><h2 class="sub-h">By quarter</h2><table class="table compact"><tbody>${a.byQuarter.map((q) => html`<tr><td>Quarter ${q.quarter}</td>${amt(q.amount)}</tr>`)}</tbody></table></div></div>
      ${signRow(['Prepared by:', sup.name || a.preparedBy?.name, sup.title || 'Supply Officer / BAC Secretariat'], ['Approved by:', a.approvedBy?.name || head.name, a.approvedBy?.title || head.title])}</section>
    ${changesCard(a.changes, { before: a.previousTotal, after: a.total, what: a.supersedesNo })}
    ${a.versions.length > 1 ? html`<section class="card no-print"><h2>Versions of the ${a.fy} APP</h2><div class="table-scroll"><table class="table compact"><thead><tr><th>APP</th><th>Version</th><th>Status</th><th class="num">Total</th><th>Reason</th><th>Approved</th></tr></thead>
      <tbody>${a.versions.map((v) => html`<tr data-href="/app-plan/${v.id}"><td><a href="#/app-plan/${v.id}">${v.id === a.id ? html`<strong>${v.no}</strong>` : v.no}</a></td><td>${v.typeLabel}</td><td>${planBadge(v.status)}</td>${amt(v.total)}<td>${v.reason || '—'}</td><td>${v.approvedBy ? `${v.approvedBy}, ${fmtDate(manilaDate(v.approvedAt))}` : '—'}</td></tr>`)}</tbody></table></div></section>` : ''}
    ${historyCard(a.history)}`);
  clickableRows(el);
  el.querySelector('#print').addEventListener('click', () => window.print());
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`${a.no}.csv`, toCsv([['Reference', 'Office', 'Description', 'Unit', 'Quantity', 'Estimated unit cost', 'Estimated budget', 'Mode of procurement', 'Quarter', 'Fund', 'Object code', 'CSE code'], ...a.lines.map((l) => [l.ref, l.office, l.description, l.unit, l.qty, l.unitCost, l.amount, l.mode, `Q${l.quarter}`, l.fund, l.code, l.cseCode])])));
  el.onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return undefined;
    const post = (x, body = {}) => api.post(`/api/finance/apps/${a.id}/${x}`, body);
    if (b.dataset.a === 'consolidate') return act(async () => { await post('consolidate'); toast('Consolidated again from the approved PPMPs.'); }, reload);
    if (b.dataset.a === 'approve') return modal({ title: `Approve ${a.no}`, submitLabel: 'Approve', body: html`<p>${a.typeLabel} APP for ${a.fy}: ${a.lines.length} lines, ${money(a.total)}.${a.supersedesNo ? ` It supersedes ${a.supersedesNo}.` : ''}</p><label class="field"><span>BAC resolution (optional)</span><input name="resolutionNo" maxlength="80" value="${a.resolutionNo || ''}" /></label>`, async onSubmit(f) { await post('approve', formData(f)); toast('Approved.'); ctx.refreshBadges?.(); reload(); } });
    if (b.dataset.a === 'cancel') return modal({ title: `Cancel ${a.no}`, submitLabel: 'Cancel this draft', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" required maxlength="300" /></label>`, async onSubmit(f) { await post('cancel', formData(f)); toast('Cancelled.'); ctx.refreshBadges?.(); location.hash = `#/app-plan?fy=${a.fy}`; } });
    return undefined;
  };
}

// ===== The plan beside the budget =====
// One table per fund cluster: each office's rows in that fund (a line paid from STF is never set against fund 01).
function fundTable(f, offices) {
  const rows = offices.map((o) => ({ o, classes: o.classes.filter((c) => c.fund === f.fund), codes: o.codes.filter((c) => c.fund === f.fund) })).filter((x) => x.classes.length);
  const t = (list, k) => list.reduce((s, c) => s + c[k], 0);
  return html`<div class="card">${printHead(`Fund ${f.fund} · ${f.fundName}`, 'PPMP, allocation and obligations by office')}<h2 class="no-print">Fund ${f.fund} · ${f.fundName}</h2>
    <div class="table-scroll"><table class="table compact report"><thead><tr><th>Office</th><th>Class</th><th class="num">Planned (PPMP)</th><th class="num">Allocation</th><th class="num">Plan over allocation</th><th class="num">Requested (PR)</th><th class="num">Obligated</th><th class="num">Allocation left</th></tr></thead>
    ${rows.map(({ o, classes, codes }) => html`<tbody><tr class="group"><th colspan="8">${o.office} · ${o.officeName} ${o.ppmp ? html`<small><a href="#/ppmp/${o.ppmp.id}">${o.ppmp.no}</a> (${o.ppmp.typeLabel})</small>` : html`<small>No approved PPMP</small>`}</th></tr>
      ${classes.map((c) => html`<tr><td></td><td class="desc">${c.cls}<small>${c.label}</small></td>${amt(c.planned)}${amt(c.allocated)}<td class="num">${c.planOverAllocation > 0 ? html`<strong class="over">${num(c.planOverAllocation)}</strong>` : '—'}</td>${amt(c.requested, { blankZero: true })}${amt(c.obligated, { blankZero: true })}${amt(c.balance)}</tr>`)}
      ${codes.length ? html`<tr class="no-print"><td></td><td colspan="7"><details class="plan-codes"><summary>By object code</summary><table class="table compact"><thead><tr><th>Object code</th><th>Class</th><th class="num">Planned</th><th class="num">Requested</th><th class="num">Obligated</th></tr></thead><tbody>${codes.map((c) => html`<tr><td>${c.code} · ${c.title}</td><td>${c.cls}</td>${amt(c.planned, { blankZero: true })}${amt(c.requested, { blankZero: true })}${amt(c.obligated, { blankZero: true })}</tr>`)}</tbody></table></details></td></tr>` : ''}
      <tr class="subtotal"><td colspan="2">Total, ${o.office}</td>${amt(t(classes, 'planned'), { strong: true })}${amt(t(classes, 'allocated'), { strong: true })}<td></td>${amt(t(classes, 'requested'), { strong: true })}${amt(t(classes, 'obligated'), { strong: true })}${amt(t(classes, 'allocated') - t(classes, 'obligated'), { strong: true })}</tr></tbody>`)}
    <tfoot><tr><td colspan="2">Total, fund ${f.fund}</td>${amt(f.totals.planned, { strong: true })}${amt(f.totals.allocated, { strong: true })}<td></td>${amt(f.totals.requested, { strong: true })}${amt(f.totals.obligated, { strong: true })}${amt(f.totals.allocated - f.totals.obligated, { strong: true })}</tr></tfoot></table></div></div>`;
}
export async function planBudgetView(el, _p, query) {
  const year = Number(query.fy) || fy();
  const d = await api.get(`/api/finance/planning/budget?${new URLSearchParams({ fy: year, office: query.office || '' })}`);
  const shown = d.offices.filter((o) => o.ppmp || o.allocated || o.obligated);
  const quiet = d.offices.length - shown.length;
  mount(el, html`<div class="f-landscape">
    ${pageHead('Plan vs budget', `Fiscal year ${year}. Each office's approved PPMP beside its allocation and what it has obligated, by allotment class and by object code.`, html`<a class="btn" href="#/realignments?fy=${year}">${icon('wallet', 16)} Realignments</a><button class="btn" id="csv">${icon('download', 16)} CSV</button><button class="btn" id="print">${icon('file', 16)} Print</button>`)}
    <form class="toolbar" id="f">${yearField(year)}<select name="office" aria-label="Office">${officeOptions(query.office || '', { blank: 'All offices' })}</select><button class="btn">Show</button></form>
    ${d.distributed ? '' : html`<p class="notice info no-print">No allotment for ${year} is distributed to the offices yet, so the allocations show as zero. Distribute them on Budget → Budget &amp; allotments → By office.</p>`}
    <div class="stats"><div class="card"><small>Planned (approved PPMPs)</small><strong>${money(d.totals.planned)}</strong></div><div class="card"><small>Allocated to the offices</small><strong>${money(d.totals.allocated)}</strong></div><div class="card"><small>Requested (purchase requests)</small><strong>${money(d.totals.requested)}</strong></div><div class="card accent"><small>Obligated</small><strong>${money(d.totals.obligated)}</strong></div></div>
    ${d.funds.length ? d.funds.map((f) => fundTable(f, shown)) : html`<div class="card"><p class="muted">No office has an approved PPMP, an allocation or an obligation for ${year}.</p></div>`}
    <div class="card">
      ${quiet > 0 ? html`<p class="muted small no-print">${quiet} office${quiet === 1 ? '' : 's'} with no approved PPMP, allocation or obligation ${quiet === 1 ? 'is' : 'are'} not shown.</p>` : ''}
      <p class="muted small">Each fund cluster has its own table: a PPMP line is compared only with the allocations and obligations of the fund it is paid from.</p>
      <p class="muted small"><strong>Plan over allocation</strong>: the office plans to buy more in that class than the budget office has allocated to it. The office amends its PPMP, or the budget office allocates more (Budget &amp; allotments → By office) or realigns the budget (Realignments).</p>
      ${signRow(['Prepared by:', fin.settings.signatories.budget?.name, fin.settings.signatories.budget?.title || 'Budget Officer'], ['Noted by:', fin.settings.signatories.head?.name, fin.settings.signatories.head?.title])}</div></div>`);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/plan-budget?${new URLSearchParams(formData(e.target))}`;
  };
  el.querySelector('#print').addEventListener('click', () => window.print());
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`plan-vs-budget-${year}.csv`, toCsv([['Fund', 'Office', 'Office name', 'PPMP', 'Class', 'Object code', 'Planned', 'Allocation', 'Requested', 'Obligated'],
    ...d.offices.flatMap((o) => [...o.classes.map((c) => [c.fund, o.office, o.officeName, o.ppmp?.no || '', c.cls, '', c.planned, c.allocated, c.requested, c.obligated]), ...o.codes.map((c) => [c.fund, o.office, o.officeName, o.ppmp?.no || '', c.cls, c.code, c.planned, '', c.requested, c.obligated])])])));
}

// ===== Realignments =====
const R_STATUS = { submitted: ['For approval', 'amber'], approved: ['Approved', 'green'], cancelled: ['Cancelled', 'gray'] };
const rBadge = (s) => badge(R_STATUS[s]?.[0] || s, R_STATUS[s]?.[1] || '');
const lineLabel = (l) => `${l.ref} · ${l.cls} · ${l.pap}${l.papName ? ` ${l.papName}` : ''}`;
export async function realignmentsView(el, _p, query) {
  const year = Number(query.fy) || fy();
  const d = await api.get(`/api/finance/realignments?fy=${year}`);
  const edit = can('finance.budget');
  const reload = () => realignmentsView(el, _p, query);
  mount(el, html`
    ${pageHead('Realignments', `Fiscal year ${year}. A realignment moves an amount from one appropriation or allotment to another. It is a document with its reason, its authority and an approval; the amounts change only when the approving officer approves it.`, html`<a class="btn" href="#/plan-budget?fy=${year}">${icon('chart', 16)} Plan vs budget</a>${edit ? html`<button class="btn primary" id="add">${icon('plus', 16)} New realignment</button>` : ''}`)}
    <form class="toolbar" id="f">${yearField(year)}<button class="btn">Show</button></form>
    ${d.list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>No.</th><th>From</th><th>To</th><th class="num">Amount</th><th>Reason and authority</th><th>Status</th></tr></thead>
      <tbody>${d.list.map((r) => html`<tr data-href="/realignments/${r.id}"><td><a href="#/realignments/${r.id}"><strong>${r.no}</strong></a><small>${fmtDate(r.date)} · ${r.levelLabel}</small></td><td>${r.from.ref}<small>${r.from.cls} · ${r.from.pap}</small></td><td>${r.to.ref}<small>${r.to.cls} · ${r.to.pap}</small></td>${amt(r.amount)}<td>${r.reason}<small>${r.basisLabel ? `${r.basisLabel} · ` : ''}${r.authority}</small></td><td>${rBadge(r.status)}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('wallet', 40)}<h2>No realignments for ${year}</h2><p>When the budget must move from one line to another, record it here. The amounts of appropriations and allotments are not edited.</p></div>`}`);
  clickableRows(el);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/realignments?${new URLSearchParams(formData(e.target))}`;
  };
  el.querySelector('#add')?.addEventListener('click', () => {
    const opts = (level, pick) => (level === 'appropriation' ? d.appropriations : d.allotments).map((l) => option(l.id, `${lineLabel(l)} · fund ${l.fund} · ${num(l.amount)}${pick === 'from' ? ` (can give ${num(Math.max(0, l.available))})` : ''}`));
    const m = modal({
      title: 'New realignment', wide: true, submitLabel: 'Send for approval',
      body: html`<p class="muted small">Within one fund cluster and fiscal year. An appropriation of fund 01 (GAA) is not realigned. A line can give what is not yet used: an appropriation, what is not released as allotments; an allotment, what is neither obligated nor allocated to an office (take it back from the office first, on By office).</p>
        <div class="grid two"><label class="field"><span>Realign</span><select name="level">${option('allotment', 'Allotments')}${option('appropriation', 'Appropriations')}</select></label>
        <label class="field"><span>Date</span><input type="date" name="date" value="${today()}" required /></label>
        <label class="field span-2"><span>From</span><select name="fromId" required>${opts('allotment', 'from')}</select></label>
        <label class="field span-2"><span>To</span><select name="toId" required>${opts('allotment', 'to')}</select></label>
        <label class="field"><span>Amount</span><input type="number" step="0.01" min="0" name="amount" required /></label>
        <div class="span-2" id="basis"></div>
        <label class="field span-2"><span>Reason</span><input name="reason" required maxlength="500" /></label></div>
        <details class="muted small"><summary>Who approves which realignment</summary><ul>${d.rules.map((x) => html`<li><strong>${x.when}</strong>: ${x.label}</li>`)}</ul><p>To be confirmed each year against the DBM's budget execution circular.</p></details>`,
      async onSubmit(f) {
        const r = await api.post('/api/finance/realignments', formData(f));
        toast(`Realignment ${r.no} sent for approval.`);
        ctx.refreshBadges?.();
        location.hash = `#/realignments/${r.id}`;
      },
    });
    // The approval the two lines need (the server's rule table), asked for before the document is sent.
    const basis = async () => {
      const v = formData(m.form);
      const box = m.form.querySelector('#basis');
      const { rule, problem } = await api.get(`/api/finance/realignments/basis?${new URLSearchParams({ level: v.level, fromId: v.fromId, toId: v.toId })}`);
      if (!rule) return mount(box, problem ? html`<p class="notice bad">${problem}</p>` : html``);
      if (rule.refused) return mount(box, html`<p class="notice bad">${rule.refused}</p>`);
      if (!rule.needs) return mount(box, html`<p class="muted small">${rule.label}.</p><label class="field"><span>Authority</span><input name="authority" required maxlength="200" placeholder="e.g. Memorandum No. 14, s. ${year}" /><span class="hint">The memorandum or order that allows it, with its number and date.</span></label>`);
      const dbm = rule.needs === 'dbm';
      return mount(box, html`<p class="notice info">${rule.why}</p><div class="grid two"><label class="field"><span>${dbm ? 'DBM approval: reference' : 'Board of Regents resolution no.'}</span><input name="approvalRef" required maxlength="80" placeholder="${dbm ? 'e.g. the DBM letter or approval number' : `e.g. BOR Resolution No. 21, s. ${year}`}" /></label><label class="field"><span>Date of the ${dbm ? 'approval' : 'resolution'}</span><input type="date" name="approvalDate" required /></label></div>`);
    };
    m.form.querySelector('[name=level]').addEventListener('change', (e) => {
      for (const k of ['from', 'to']) mount(m.form.querySelector(`[name=${k}Id]`), html`${opts(e.target.value, k)}`);
      basis();
    });
    for (const k of ['fromId', 'toId']) m.form.querySelector(`[name=${k}]`).addEventListener('change', basis);
    basis();
  });
  return reload;
}
export async function realignmentView(el, params) {
  const r = await api.get(`/api/finance/realignments/${params.id}`);
  const reload = () => realignmentView(el, params);
  const mine = r.preparedBy?.userId === ctx.user.id;
  const head = fin.settings.signatories.head || {};
  const row = (label, l, before, after) => html`<tr><td>${label}</td><td>${l.ref}<small>${l.kind}</small></td><td>${l.fund} · ${fundName(l.fund)}</td><td>${l.pap}<small>${l.papName}</small></td><td>${l.cls}</td>${before != null ? html`${amt(before)}${amt(after, { strong: true })}` : html`<td class="num">—</td><td class="num">—</td>`}</tr>`;
  mount(el, html`
    ${pageHead(html`Realignment ${r.no} ${rBadge(r.status)}`, `${r.levelLabel} realignment · ${fmtDate(r.date)} · Fiscal year ${r.fy} · ${money(r.amount)}`, html`
      <button class="btn" id="print">${icon('file', 16)} Print</button>
      ${r.status === 'submitted' && can('finance.approve') && !mine ? html`<button class="btn primary" data-a="approve">Approve</button>` : ''}
      ${r.status === 'submitted' && (can('finance.budget') || can('finance.approve')) ? html`<button class="btn danger ghost" data-a="cancel">Cancel</button>` : ''}`, ['/realignments', 'Realignments'])}
    ${r.status === 'submitted' ? html`<p class="notice info no-print">Waiting for the approving officer. Nothing has moved yet: the amounts change when it is approved.</p>` : ''}
    <section class="card">${printHead(`Budget Realignment (${r.levelLabel.toLowerCase()} modification)`, `No. ${r.no} · ${fmtDate(r.date)} · Fiscal year ${r.fy}`)}
      ${infoGrid([['Amount', money(r.amount)], ['Reason', r.reason], r.basisLabel && ['Type', r.basisLabel], ['Authority', r.authority],
        r.dbmApproval && ['DBM approval', `${r.dbmApproval.ref}, ${fmtDate(r.dbmApproval.date)}`], r.borResolution && ['Board of Regents resolution', `${r.borResolution.ref}, ${fmtDate(r.borResolution.date)}`], ['Prepared by', `${r.preparedBy?.name || ''}${r.preparedBy?.title ? `, ${r.preparedBy.title}` : ''}`], ['Approved by', r.approvedBy ? `${r.approvedBy.name}, ${fmtDate(manilaDate(r.approvedBy.at))}` : '—'], r.cancelReason && ['Cancelled', r.cancelReason]])}
      <div class="table-scroll"><table class="table compact report"><thead><tr><th></th><th>${r.levelLabel}</th><th>Fund</th><th>PAP</th><th>Class</th><th class="num">Before</th><th class="num">After</th></tr></thead>
        <tbody>${row('From', r.from, r.before?.from, r.after?.from)}${row('To', r.to, r.before?.to, r.after?.to)}
        ${r.appropriations ? html`<tr class="group"><th colspan="7">Their appropriations moved with them</th></tr>${row('From', r.appropriations.from, r.appropriations.before.from, r.appropriations.after.from)}${row('To', r.appropriations.to, r.appropriations.before.to, r.appropriations.after.to)}` : ''}</tbody></table></div>
      ${signRow(['Prepared by:', r.preparedBy?.name, r.preparedBy?.title || 'Budget Officer'], ['Approved by:', r.approvedBy?.name || head.name, r.approvedBy?.title || head.title])}</section>
    ${historyCard(r.history)}`);
  el.querySelector('#print').addEventListener('click', () => window.print());
  el.onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return undefined;
    if (b.dataset.a === 'approve') return modal({ title: `Approve realignment ${r.no}`, submitLabel: 'Approve', body: html`<p>Moves ${money(r.amount)} from <strong>${lineLabel(r.from)}</strong> to <strong>${lineLabel(r.to)}</strong>.</p><p class="muted small">${r.basisLabel ? `${r.basisLabel}: ` : ''}${r.authority}. Check the approval it cites before you approve. Once approved it is not cancelled; it is reversed only by another realignment.</p>`, async onSubmit() { await api.post(`/api/finance/realignments/${r.id}/approve`); toast('Approved. The amounts have moved.'); ctx.refreshBadges?.(); reload(); } });
    if (b.dataset.a === 'cancel') return modal({ title: `Cancel realignment ${r.no}`, submitLabel: 'Cancel it', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" required maxlength="300" /></label>`, async onSubmit(f) { await api.post(`/api/finance/realignments/${r.id}/cancel`, formData(f)); toast('Cancelled.'); ctx.refreshBadges?.(); reload(); } });
    return undefined;
  };
}

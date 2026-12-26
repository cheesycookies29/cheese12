// Inventory: stock items and stock cards; purchase requests (PR), purchase orders (PO) with their
// obligation request and deliveries (IAR); requisitions (RIS); the RSMI and the physical count (RPCI).
import { api } from '../../api.js';
import { docFolder } from './routing.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, downloadFile, toCsv } from '../../ui.js';
import { today as localDate } from '../../ui.js';
import { formLink } from '../../forms.js';
import { classOf } from '/shared/finance.js';
import { fin, can, money, num, thisMonth, monthName, fundOptions, officeOptions, accountOptions, cardOptions, linesTable, wireLines, readLines, clickableRows, prBadge, poBadge, risBadge, amt, infoGrid, printLink, cancelRecord, cancelledNote, trackChanges, busy, shownNote } from '../state.js';

const today = () => localDate(); // the browser's own date, not UTC
const supplyAccounts = () => fin.settings.supplyClasses.map((c) => c.code);

// ----- Stock items -----
export async function itemListView(el, _p, query) {
  const [list, chart] = await Promise.all([api.get(`/api/finance/items?${new URLSearchParams({ q: query.q || '', ...(query.all ? { all: 1 } : {}) })}`), fin.chart()]);
  const shown = query.low ? list.filter((i) => i.low) : list;
  const edit = can('finance.inventory');
  const reload = () => itemListView(el, _p, query);
  mount(el, html`
    ${pageHead('Stock', 'Supplies and materials kept in the supply office: stock cards with FIFO cost, reorder points.', html`<a class="btn" href="#/inventory-reports">${icon('chart', 16)} RSMI and physical count</a>${edit ? html`<button class="btn primary" id="add">${icon('plus', 16)} New item</button>` : ''}`)}
    <form class="toolbar" id="f"><input type="search" name="q" value="${query.q || ''}" placeholder="Stock no. or description" aria-label="Search by stock no. or description" /><label class="check-row inline"><input type="checkbox" name="low" ${query.low ? 'checked' : ''} /> Low stock only</label><button class="btn">Show</button></form>
    ${shown.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>Stock no.</th><th>Description</th><th>Account</th><th class="num">On hand</th><th class="num">Value</th><th class="num">Reorder at</th>${edit ? html`<th></th>` : ''}</tr></thead>
      <tbody>${shown.map((i) => html`<tr data-href="/items/${i.id}"><td><a href="#/items/${i.id}"><strong>${i.stockNo}</strong></a></td><td>${i.description}${i.active ? '' : html` <span class="badge gray">Off</span>`}</td><td><small>${i.code} · ${i.accountTitle}</small></td>
        <td class="num">${num(i.onHand).replace(/\.00$/, '')} ${i.unit} ${i.low ? html`<span class="badge amber">Low</span>` : ''}</td>${amt(i.value)}<td class="num">${i.reorderPoint || ''}</td>${edit ? html`<td class="row-actions"><button class="btn sm" data-edit="${i.id}">Edit</button></td>` : ''}</tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('box', 40)}<h2>No stock items</h2><p>Add the supplies the school keeps, then receive them through purchase orders.</p></div>`}`);
  clickableRows(el);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    const v = formData(e.target);
    location.hash = `#/items?${new URLSearchParams({ q: v.q, ...(v.low ? { low: 1 } : {}) })}`;
  };
  const form = (it) => modal({
    title: it ? `Edit ${it.stockNo}` : 'New stock item', submitLabel: it ? 'Save' : 'Add',
    body: html`<div class="grid two"><label class="field"><span>Stock number</span><input name="stockNo" value="${it?.stockNo || ''}" required /></label><label class="field"><span>Unit</span><input name="unit" value="${it?.unit || ''}" placeholder="ream, box, piece" required /></label>
      <label class="field span-2"><span>Description</span><input name="description" value="${it?.description || ''}" required /></label>
      <label class="field span-2"><span>Inventory account</span><select name="code">${accountOptions(chart, it?.code || '10404010', (a) => supplyAccounts().includes(a.code))}</select></label>
      <label class="field"><span>Reorder point</span><input type="number" min="0" name="reorderPoint" value="${it?.reorderPoint || ''}" /></label>
      <label class="field check"><input type="checkbox" name="active" ${it?.active === false ? '' : 'checked'} /> <span>In use</span></label></div>`,
    async onSubmit(f) {
      const body = { ...formData(f), active: Boolean(formData(f).active) };
      if (it) await api.put(`/api/finance/items/${it.id}`, body);
      else await api.post('/api/finance/items', body);
      toast('Saved.');
      reload();
    },
  });
  el.querySelector('#add')?.addEventListener('click', () => form(null));
  el.onclick = (e) => {
    const b = e.target.closest('[data-edit]');
    if (b) form(list.find((i) => i.id === b.dataset.edit));
  };
}

export async function stockCardView(el, params) {
  const d = await api.get(`/api/finance/items/${params.id}/card`);
  const i = d.item;
  mount(el, html`
    ${pageHead(`${i.stockNo} · ${i.description}`, `Stock card (GAM Appendix 58) and supplies ledger card (Appendix 57) · ${i.code} ${i.accountTitle}`, html`<button class="btn" data-window-print>${icon('file', 16)} Print</button>`)}
    <div class="stats"><div class="card"><small>On hand</small><strong>${num(i.onHand).replace(/\.00$/, '')} ${i.unit}</strong></div><div class="card accent"><small>Value (FIFO)</small><strong>${money(i.value)}</strong></div><div class="card"><small>Reorder point</small><strong>${i.reorderPoint || '—'}</strong></div></div>
    <div class="card"><div class="print-head"><strong>${fin.settings.entity.name}</strong><span>Stock Card · ${i.stockNo} ${i.description} (${i.unit})</span></div>
    <div class="table-scroll"><table class="table compact"><thead><tr><th>Date</th><th>Reference</th><th>Office</th><th class="num">Receipt</th><th class="num">Issue</th><th class="num">Unit cost</th><th class="num">Amount</th><th class="num">Balance qty</th><th class="num">Balance value</th></tr></thead>
    <tbody>${d.rows.map((r) => html`<tr><td class="nowrap">${fmtDate(r.date)}</td><td>${r.ref ? `${r.ref.kind.toUpperCase()} ${r.ref.no}` : r.kind}</td><td>${r.office}</td><td class="num">${r.in || ''}</td><td class="num">${r.out || ''}</td>${amt(r.unitCost)}${amt(Math.abs(r.total))}<td class="num">${r.balance}</td>${amt(r.value)}</tr>`)}</tbody></table></div></div>`);
}

// ----- Purchase requests -----
export async function prListView(el, _p, query) {
  const status = query.status || '';
  const list = await api.get(`/api/finance/prs${status ? `?status=${status}` : ''}`);
  mount(el, html`
    ${pageHead('Purchase requests', 'Requests from the school\'s offices (GAM Appendix 60), approved by the head of agency, then ordered.', html`<button class="btn primary" id="add">${icon('plus', 16)} New request</button>`)}
    <nav class="tabs">${[['', 'All'], ['submitted', 'For approval'], ['approved', 'Approved'], ['ordered', 'Ordered'], ['draft', 'Drafts'], ['cancelled', 'Cancelled']].map(([v, l]) => html`<a href="#/prs?status=${v}" class="${v === status ? 'active' : ''}">${l}</a>`)}</nav>
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>PR no.</th><th>Office</th><th>Purpose</th><th>Requested by</th><th class="num">Estimate</th><th>Status</th></tr></thead>
      <tbody>${list.map((p) => html`<tr data-href="/prs/${p.id}"><td><a href="#/prs/${p.id}"><strong>${p.no}</strong></a><small>${fmtDate(p.date)}</small></td><td>${p.officeName}</td><td>${p.purpose}</td><td>${p.requestedBy.name}</td>${amt(p.total)}<td>${prBadge(p.status)}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('cart', 40)}<h2>No purchase requests</h2></div>`}`);
  clickableRows(el);
  el.querySelector('#add').addEventListener('click', () => prForm());
}

// A purchase request is made from the office's current approved PPMP: every line is picked from the plan, and
// the server refuses a request that goes over what is left of a line (procurement planning, PL-28 and PL-119).
export async function prForm({ office = '' } = {}) {
  let plan = null; // the office's current approved PPMP for the year of the request, with what is left of each line
  const cols = () => [
    { key: 'ppmpKey', label: 'Line of the PPMP', type: 'select', options: (v) => html`<option value="">Pick a line…</option>${(plan?.items || []).map((i) => option(i.key, `${i.description} · ${Math.max(0, i.leftQty)} ${i.unit} left (${money(Math.max(0, i.leftAmount))})`, i.key === v))}`, width: '56%' },
    { key: 'qty', label: 'Qty', type: 'number', step: 'any', width: '90px' },
    { key: 'unitCost', label: 'Est. unit cost', type: 'number' },
  ];
  const m = modal({
    title: 'New purchase request', wide: true, submitLabel: 'Submit',
    body: html`<div class="grid"><label class="field"><span>Office</span><select name="office" required>${officeOptions(office, { blank: 'Pick the office…' })}</select></label><label class="field"><span>Fund cluster</span><select name="fund">${fundOptions(fin.settings.funds[0])}</select></label><label class="field"><span>Date</span><input type="date" name="date" value="${today()}" /></label>
      <label class="field span-3"><span>Purpose</span><input name="purpose" required /></label><label class="field"><span>Your position</span><input name="requesterTitle" /></label>
      <label class="field span-2" id="pr-app-field" hidden><span>APP reference</span><input name="appRef" id="pr-app" maxlength="120" placeholder="e.g. APP 2027, item 14" /><span class="hint">The year has no approved APP in ATLAS yet, so type the line of the approved Annual Procurement Plan this purchase is under. Ask the supply office if you do not know it.</span></label></div>
      <div id="pr-plan"></div>
      ${formLink('T-32', { lead: 'The procurement forms (PPMP, PR, RFQ…):', block: true })}`,
    async onSubmit(form) {
      const body = { ...formData(form), submit: true, items: readLines(form, 'pr-lines').filter((l) => l.ppmpKey) };
      if (!plan?.usable) throw new Error('This office has no approved PPMP to request from yet.');
      if (!body.items.length) throw new Error('Pick at least one line of the PPMP.');
      const p = await api.post('/api/finance/prs', body);
      toast(`PR ${p.no} submitted.`);
      location.hash = `#/prs/${p.id}`;
    },
  });
  const box = m.form.querySelector('#pr-plan');
  const appField = m.form.querySelector('#pr-app-field');
  // The lines to pick from follow the office and the year of the request.
  async function load() {
    const v = formData(m.form);
    const year = (v.date || today()).slice(0, 4);
    plan = v.office ? await api.get(`/api/finance/ppmps/current?office=${encodeURIComponent(v.office)}&fy=${year}`) : null;
    appField.hidden = !plan?.usable || Boolean(plan.app);
    m.form.querySelector('#pr-app').required = !appField.hidden;
    if (!plan) return mount(box, html`<p class="notice info">Pick the office. Its approved PPMP gives the lines you can request.</p>`);
    if (!plan.ppmp) return mount(box, html`<div class="notice bad"><p><strong>${plan.officeName} has no approved PPMP for ${year}.</strong> A purchase is requested from the office's plan, so it cannot be requested yet. ${plan.open ? html`Its PPMP ${plan.open.no} is ${plan.open.status === 'draft' ? 'still a draft' : 'waiting for approval'}.` : html`Prepare the office's PPMP first.`} <a href="#/ppmp" data-close-modal>Open PPMP</a></p></div>`);
    if (!plan.usable) return mount(box, html`<div class="notice bad"><p><strong>The PPMP of ${plan.officeName} for ${year} is still Indicative.</strong> Purchases start from the Final PPMP. <a href="#/ppmp/${plan.ppmp.id}" data-close-modal>Open ${plan.ppmp.no}</a> and choose Amend.</p></div>`);
    mount(box, html`<h2 class="sub-h">Items, from ${plan.ppmp.no} (${plan.ppmp.typeLabel})</h2>
      <p class="muted small">Pick each item from the office's plan. A request cannot ask for more than is left of a line, in quantity or in amount; to buy more, or something that is not in the plan, the office amends its PPMP first.${plan.app ? ` The APP reference comes from the lines (${plan.app.no}).` : ''}</p>
      ${linesTable('pr-lines', cols(), [], { total: true })}`);
    wireLines(m.form, 'pr-lines', (rows) => `Estimated total ${money(rows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.unitCost) || 0), 0))}`);
    return undefined;
  }
  m.form.addEventListener('change', (e) => {
    if (['office', 'date'].includes(e.target.name)) return load();
    if (e.target.dataset.k !== 'ppmpKey') return undefined;
    // Picking a line fills its estimated unit cost: this year's CSE price, or the plan's estimate.
    const item = plan?.items.find((i) => i.key === e.target.value);
    const tr = e.target.closest('tr');
    if (item) tr.querySelector('[data-k="unitCost"]').value = item.price;
    tr.querySelector('[data-k="qty"]').max = item ? Math.max(0, item.leftQty) : '';
    tr.querySelector('[data-k="unitCost"]').dispatchEvent(new Event('input', { bubbles: true }));
    return undefined;
  });
  m.form.addEventListener('click', (e) => e.target.closest('[data-close-modal]') && m.close());
  await load();
}

export async function prView(el, params) {
  const p = await api.get(`/api/finance/prs/${params.id}`);
  const rfqs = can('finance.view') ? (await api.get(`/api/finance/rfqs?prId=${p.id}`)).filter((r) => r.status !== 'cancelled') : []; // being canvassed (views/rfq.js)
  const reload = () => prView(el, params);
  const act = async (a, body = {}) => {
    try {
      await api.post(`/api/finance/prs/${p.id}/${a}`, body);
      toast('Done.');
      ctx.refreshBadges?.();
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const mine = p.requestedBy.userId === ctx.user.id;
  mount(el, html`
    ${pageHead(html`PR ${p.no} ${prBadge(p.status)}`, `${p.officeName || 'No office'} · ${fmtDate(p.date)} · Fund ${p.fund}`, html`
      ${printLink('pr', p.id)}
      ${p.status === 'draft' && (mine || can('finance.procure')) ? html`<button class="btn primary" data-a="submit">Submit</button>` : ''}
      ${p.status === 'submitted' && can('finance.approve') && !mine ? html`<button class="btn primary" data-a="approve">Approve</button>` : ''}
      ${p.status === 'approved' && can('finance.procure') ? html`<a class="btn ${rfqs.length ? '' : 'primary'}" href="#/rfqs/new?prId=${p.id}">${icon('mail', 16)} Prepare RFQ</a>` : ''}
      ${p.status === 'approved' && can('finance.procure') && !rfqs.length ? html`<a class="btn" href="#/pos/new?prId=${p.id}">${icon('truck', 16)} Prepare PO</a>` : ''}
      ${['draft', 'submitted', 'approved'].includes(p.status) && (mine || can('finance.procure') || can('finance.approve')) ? html`<button class="btn danger ghost" data-a="cancel">Cancel</button>` : ''}`, can('finance.view') ? ['/prs', 'Purchase requests'] : ['/me/requests', 'Supply & purchase requests'])}
    <section class="card">${infoGrid([['Purpose', p.purpose], ['APP reference', p.appRef || html`<span class="muted">Not given yet (needed to submit)</span>`], ['Requested by', `${p.requestedBy.name}${p.requestedBy.title ? `, ${p.requestedBy.title}` : ''}`], ['Approved by', p.approvedBy ? `${p.approvedBy.name}, ${p.approvedBy.title}` : '—'], rfqs.length && ['Requests for quotation', html`${rfqs.map((r) => html`<a href="#/rfqs/${r.id}">RFQ ${r.no}</a> `)}`], p.poNos.length && ['Purchase orders', html`${p.poNos.map((o) => html`<a href="#/pos/${o.id}">PO ${o.no}</a> `)}`], p.cancelReason && ['Cancelled', p.cancelReason]])}</section>
    <section class="card"><table class="table compact"><thead><tr><th>Unit</th><th>Description</th><th class="num">Qty</th><th class="num">Est. unit cost</th><th class="num">Est. cost</th></tr></thead>
      <tbody>${p.items.map((i) => html`<tr><td>${i.unit}</td><td>${i.description}${i.appRef ? html`<small>${i.appRef}</small>` : i.ppmpKey ? '' : html`<small>Not from a PPMP line</small>`}</td><td class="num">${i.qty}</td>${amt(i.unitCost)}${amt(i.amount)}</tr>`)}</tbody><tfoot><tr><td colspan="4">Total</td>${amt(p.total, { strong: true })}</tr></tfoot></table>
      ${p.items.every((i) => i.ppmpKey) ? html`<p class="muted small">Every line is from the office's PPMP. A request that goes over what is left of a line is refused when it is submitted and when it is approved.</p>` : html`<p class="muted small">This request has lines that are not from the office's PPMP, so it cannot be submitted or approved. Cancel it and make a new request from the PPMP.</p>`}</section>`);
  el.onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'submit' && !p.appRef) return modal({ title: `Submit PR ${p.no}`, submitLabel: 'Submit', body: html`<label class="field"><span>APP reference</span><input name="appRef" required maxlength="120" placeholder="e.g. APP 2027, item 14" /><span class="hint">The line of the approved Annual Procurement Plan this purchase is under (RA 12009).</span></label>`, async onSubmit(f) { await api.post(`/api/finance/prs/${p.id}/submit`, formData(f)); toast('Submitted.'); ctx.refreshBadges?.(); reload(); } });
    if (b.dataset.a === 'cancel') return modal({ title: `Cancel PR ${p.no}`, submitLabel: 'Cancel request', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" /></label>`, onSubmit: (f) => act('cancel', formData(f)) });
    act(b.dataset.a);
  };
  docFolder(el, 'pr', p.id); // routing and attachments (server/finance-routing.js)
}

// ----- Purchase orders -----
export async function poListView(el, _p, query) {
  const status = query.status || '';
  const { items: list, total } = await api.list(`/api/finance/pos?${new URLSearchParams({ status, q: query.q || '' })}`);
  mount(el, html`
    ${pageHead('Purchase orders', 'Orders to suppliers (GAM Appendix 61) under the New Government Procurement Act (RA 12009), each obligated before it is approved.', can('finance.procure') ? html`<a class="btn primary" href="#/pos/new">${icon('plus', 16)} New PO</a>` : '')}
    <nav class="tabs">${[['', 'All'], ['draft', 'Drafts'], ['open', 'Waiting for delivery'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled']].map(([v, l]) => html`<a href="#/pos?status=${v}" class="${v === status ? 'active' : ''}">${l}</a>`)}</nav>
    <form class="toolbar" id="f"><input type="search" name="q" value="${query.q || ''}" placeholder="PO no. or supplier" aria-label="Search" /><button class="btn">Show</button></form>
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>PO no.</th><th>Supplier</th><th>Mode</th><th>Deliver by</th><th class="num">Total</th><th>ORS</th><th>Status</th></tr></thead>
      <tbody>${list.map((o) => html`<tr data-href="/pos/${o.id}"><td><a href="#/pos/${o.id}"><strong>${o.no}</strong></a><small>${fmtDate(o.date)}${o.prNo ? ` · PR ${o.prNo}` : ''}</small></td><td>${o.supplierName}</td><td><small>${o.mode}</small></td><td class="nowrap">${fmtDate(o.deliveryDate)}</td>${amt(o.total)}<td>${o.ors ? `${o.ors.no || 'draft'}` : '—'}</td><td>${poBadge(o.status)}</td></tr>`)}</tbody></table></div>${shownNote(list.length, total, 'purchase orders')}</div>`
      : html`<div class="card empty">${icon('truck', 40)}<h2>No purchase orders</h2>${query.q ? html`<p>Nothing matches the search — clear it to see all.</p>` : ''}</div>`}`);
  clickableRows(el);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/pos?${new URLSearchParams({ status, q: formData(e.target).q })}`;
  };
}

export async function poFormView(el, _p, query) {
  // From an awarded abstract of quotations (views/rfq.js): the supplier, the awarded lines and prices are set.
  const aoq = query.abstractId ? await api.get(`/api/finance/abstracts/${query.abstractId}`) : null;
  const award = aoq && (aoq.toOrder.find((t) => t.supplierId === query.supplierId) || aoq.toOrder[0]);
  if (aoq && !award) throw new Error(`Everything awarded on abstract ${aoq.no} is ordered.`);
  const prId = query.prId || aoq?.pr.id;
  const [chart, cards, items, pr] = await Promise.all([fin.chart(), fin.cardList(), api.get('/api/finance/items'), prId ? api.get(`/api/finance/prs/${prId}`) : null]);
  const s = fin.settings;
  const accountsFor = (a) => [...s.supplyClasses.map((c) => c.code), ...s.semiClasses.map((c) => c.code), ...s.ppeClasses.map((c) => c.code)].includes(a.code) || classOf(a.code) === 'MOOE';
  const guessCat = (i) => (i.itemId ? 'supply' : i.unitCost >= s.capitalization ? 'ppe' : 'semi');
  const cols = [
    { key: 'itemId', label: 'Stock item', type: 'select', options: (v) => html`<option value="">—</option>${items.map((i) => option(i.id, `${i.stockNo} · ${i.description}`, i.id === v))}`, width: '20%' },
    { key: 'description', label: 'Description', type: 'text' },
    { key: 'category', label: 'Kind', type: 'select', options: (v) => html`${[['supply', 'Supply'], ['semi', 'Semi-expendable'], ['ppe', 'PPE'], ['service', 'Service']].map(([k, l]) => option(k, l, k === v))}` },
    { key: 'code', label: 'Account', type: 'select', options: (v) => accountOptions(chart, v, accountsFor) },
    { key: 'unit', label: 'Unit', type: 'text', width: '70px' },
    { key: 'qty', label: 'Qty', type: 'number', step: '1', width: '70px' },
    { key: 'unitCost', label: 'Unit cost', type: 'number' },
  ];
  if (award) cols.push({ key: 'rfqLine', type: 'hidden' });
  else if (pr) cols.push({ key: 'prLine', type: 'hidden' }); // each line of a PO made from a PR is one of the PR's lines
  const rows = (award ? award.lines.map((l) => ({ ...l, unitCost: l.unitPrice })) : (pr?.items || []).map((i, n) => ({ ...i, prLine: n }))).map((i) => ({ ...i, category: guessCat(i), code: i.itemId ? items.find((x) => x.id === i.itemId)?.code : '' }));
  mount(el, html`
    ${pageHead(award ? `Purchase order from abstract ${aoq.no}` : pr ? `Purchase order for PR ${pr.no}` : 'New purchase order', `Small Value Procurement up to ${money(s.svpLimit)}; Direct Acquisition up to ${money(s.directAcquisitionLimit)}. PPE: unit cost of ${money(s.capitalization)} or more.`, '', ['/pos', 'Purchase orders'])}
    <form class="card" id="po">
      <div class="grid">
        ${award ? html`<div class="field span-2"><span>Supplier</span><p><strong>${award.name}</strong> (awarded on abstract <a href="#/abstracts/${aoq.id}">${aoq.no}</a>, RFQ ${aoq.rfq.no})</p><input type="hidden" name="supplierId" value="${award.supplierId}" /><input type="hidden" name="abstractId" value="${aoq.id}" /></div>
        <div class="field"><span>Mode of procurement</span><p>${aoq.rfq.mode}</p></div>` : html`<label class="field span-2"><span>Supplier</span><select name="supplierId" required>${cardOptions(cards.filter((c) => c.status === 'active'), '', ['supplier', 'agency', 'individual'])}</select></label>
        <label class="field"><span>Mode of procurement</span><select name="mode">${s.procurementModes.map((m) => option(m, m))}</select></label>
        <label class="field"><span>Change of mode (if any)</span><input name="modeChangeRef" maxlength="120" placeholder="BAC resolution no." /><span class="hint">Only when the mode is not the one the APP gives: the approved BAC resolution.</span></label><label class="field"><span>Date of the change</span><input type="date" name="modeChangeDate" /></label>`}
        <label class="field"><span>PO date</span><input type="date" name="date" value="${today()}" /></label>
        <label class="field"><span>Deliver by</span><input type="date" name="deliveryDate" required /></label>
        <label class="field"><span>Fund cluster</span><select name="fund">${fundOptions(pr?.fund || s.funds[0])}</select></label>
        <label class="field"><span>Office</span><select name="office">${officeOptions(pr?.office)}</select></label>
        <label class="field"><span>Place of delivery</span><input name="place" value="${aoq?.rfq.place || 'Supply Office'}" /></label>
        <label class="field"><span>Payment term</span><input name="paymentTerm" value="${aoq?.rfq.paymentTerm || 'Upon complete delivery and acceptance'}" /></label>
        ${pr?.appRef ? html`<div class="field span-2"><span>APP reference</span><p class="muted">${pr.appRef} (from the PR)</p></div>` : html`<label class="field span-2"><span>APP reference</span><input name="appRef" id="po-app" required maxlength="120" placeholder="e.g. APP 2027, item 14" /><span class="hint">The line of the approved Annual Procurement Plan this order is under (RA 12009).</span></label>`}
      </div>
      <h2 class="sub-h">Items</h2>
      ${linesTable('po-lines', cols, rows, { total: true })}
      ${award ? html`<p class="muted small">The quantities and unit prices are the award's. Remove a line to order it later.</p>` : html`${pr ? html`<p class="muted small">The lines are the purchase request's: a line can order less, never more than the request asks for, in quantity or in amount.</p>` : ''}<details class="quotes"><summary>Abstract of quotations (optional)</summary>
        ${linesTable('quotes', [{ key: 'supplierId', label: 'Supplier', type: 'select', options: (v) => cardOptions(cards, v, ['supplier']) }, { key: 'amount', label: 'Quoted total', type: 'number' }], [], { min: 1, addLabel: 'Add quotation' })}
      </details>`}
      <input type="hidden" name="prId" value="${pr?.id || ''}" />
      <div class="actions end"><button class="btn primary">Save PO</button></div>
    </form>`);
  wireLines(el, 'po-lines', (r) => `Total ${money(r.reduce((t, x) => t + (Number(x.qty) || 0) * (Number(x.unitCost) || 0), 0))}`);
  if (!award) wireLines(el, 'quotes');
  el.querySelector('#po-lines').addEventListener('change', (e) => {
    const sel = e.target.closest('select[data-k=itemId]');
    if (!sel || !sel.value) return;
    const it = items.find((i) => i.id === sel.value);
    const tr = sel.closest('tr');
    tr.querySelector('[data-k=description]').value = it.description;
    tr.querySelector('[data-k=unit]').value = it.unit;
    tr.querySelector('[data-k=category]').value = 'supply';
  });
  const changes = trackChanges(el.querySelector('#po'));
  el.querySelector('#po').onsubmit = async (e) => {
    e.preventDefault();
    await busy(e.target, async () => {
    try {
      const o = await api.post('/api/finance/pos', { ...formData(e.target), items: readLines(el, 'po-lines').map((l) => ({ ...l, code: l.code || items.find((i) => i.id === l.itemId)?.code })), quotes: award ? [] : readLines(el, 'quotes') });
      toast(`PO ${o.no} saved. Next: its obligation request.`);
      changes.saved();
      location.hash = `#/pos/${o.id}`;
    } catch (err) {
      toast(err.message, 'error');
    }
    });
  };
}

export async function poView(el, params) {
  const o = await api.get(`/api/finance/pos/${params.id}`);
  const reload = () => poView(el, params);
  const late = o.status !== 'delivered' && o.status !== 'cancelled' && today() > o.deliveryDate;
  mount(el, html`
    ${pageHead(html`PO ${o.no} ${poBadge(o.status)} ${late ? html`<span class="badge red">Late</span>` : ''}`, `${o.supplierName} · ${o.mode} · deliver by ${fmtDate(o.deliveryDate)}`, html`
      ${printLink('po', o.id)}
      ${o.status === 'draft' && (!o.ors || o.ors.status === 'cancelled') && can('finance.procure') ? html`<button class="btn primary" id="ors">${icon('clipboard', 16)} Request obligation</button>` : ''}
      ${o.status === 'draft' && o.ors?.status === 'obligated' && can('finance.approve') && !o.own ? html`<button class="btn primary" id="approve">Approve PO</button>` : ''}
      ${['approved', 'partial'].includes(o.status) && can('finance.inventory') ? html`<button class="btn primary" id="iar">${icon('check', 16)} Inspect and accept delivery</button>` : ''}
      ${['draft', 'approved'].includes(o.status) && !o.iars.some((i) => !i.cancelled) && can('finance.procure') ? html`<button class="btn danger ghost" id="cancel">Cancel</button>` : ''}`, ['/pos', 'Purchase orders'])}
    <section class="card">${infoGrid([
      ['Supplier', html`<a href="#/cards/${o.supplierId}">${o.supplierName}</a>`], ['Purchase request', o.prNo ? html`<a href="#/prs/${o.prId}">PR ${o.prNo}</a>` : '—'], o.abstractId && ['Quotations', html`<a href="#/rfqs/${o.rfqId}">RFQ</a> · <a href="#/abstracts/${o.abstractId}">abstract of quotations</a>`], ['APP reference', o.appRef || '—'], ['Fund', o.fund],
      ['Obligation', o.ors ? html`<a href="#/obligations/${o.ors.id}">${o.ors.form} ${o.ors.no || '(waiting for Box B)'}</a> · ${o.ors.status}` : 'Not yet requested'],
      ['Place of delivery', o.place], ['Payment term', o.paymentTerm], o.approvedBy && ['Approved by', `${o.approvedBy.name}, ${o.approvedBy.title}`],
    ])}</section>
    <section class="card"><table class="table compact"><thead><tr><th>Description</th><th>Kind / account</th><th class="num">Qty</th><th class="num">Delivered</th><th class="num">Unit cost</th><th class="num">Amount</th></tr></thead>
      <tbody>${o.items.map((i) => html`<tr><td>${i.description}</td><td><small>${i.category} · ${i.code} ${i.accountTitle} · object ${i.objectCode}</small></td><td class="num">${i.qty} ${i.unit}</td><td class="num">${i.delivered} ${i.unit}</td>${amt(i.unitCost)}${amt(i.amount)}</tr>`)}</tbody>
      <tfoot><tr><td colspan="5">Total</td>${amt(o.total, { strong: true })}</tr></tfoot></table>
      ${o.quotes.length ? html`<p class="muted small">Quotations: ${o.quotes.map((q) => `${fin.cards?.find((c) => c.id === q.supplierId)?.name || 'supplier'} ${num(q.amount)}`).join(' · ')}</p>` : ''}</section>
    ${o.iars.length ? html`<section class="card"><h2>Deliveries (IAR)</h2><table class="table compact"><thead><tr><th>IAR no.</th><th>Date</th><th class="num">Accepted</th><th class="num">Liquidated damages</th><th></th></tr></thead>
      <tbody>${o.iars.map((i) => html`<tr class="${i.cancelled ? 'muted' : ''}"><td>${i.no}${cancelledNote(i.cancelled)}</td><td class="nowrap">${fmtDate(i.date)}</td>${amt(i.total)}${amt(i.liquidatedDamages, { blankZero: true })}<td class="row-actions"><a class="btn sm" href="#/print/iar/${i.id}">${icon('file', 14)} IAR</a>${!i.cancelled && can('finance.disburse') && o.ors?.status === 'obligated' ? html`<a class="btn sm primary" href="#/dvs/new?orsId=${o.ors.id}&iarId=${i.id}">Voucher</a>` : ''}${!i.cancelled && can('finance.accounts') ? html`<button class="btn sm danger ghost" data-cancel-iar="${i.id}">Cancel…</button>` : ''}</td></tr>`)}</tbody></table></section>` : ''}`);
  el.querySelectorAll('[data-cancel-iar]').forEach((b) => b.addEventListener('click', () => {
    const i = o.iars.find((x) => x.id === b.dataset.cancelIar);
    cancelRecord(`/api/finance/iars/${i.id}/cancel`, `IAR ${i.no}`, 'What was received leaves the stock and the property register, and the order waits for the delivery again. Not possible once any of it was issued or put on a voucher.', reload);
  }));
  el.querySelector('#ors')?.addEventListener('click', async () => {
    const als = (await api.get(`/api/finance/allotments?fund=${o.fund}`)).filter((a) => a.balance > 0);
    const classes = [...new Set(o.items.map((i) => classOf(i.objectCode)))];
    const missing = classes.filter((c) => !als.some((a) => a.cls === c));
    modal({
      title: `Obligation request for PO ${o.no}`, submitLabel: missing.length ? null : 'Send to the budget office',
      body: missing.length
        ? html`<div class="notice bad">${icon('flag')}<p>Fund ${o.fund} has no ${missing.join(' or ')} allotment with a balance for this order. The budget office records one first (Budget → Budget & allotments), or the PO is charged to another fund.</p></div>`
        : html`<p class="muted small">The PO's object codes are grouped and charged to the allotments you pick; the budget office certifies Box B.</p>${classes.map((c) => html`<label class="field"><span>${c} allotment</span><select name="${c}" required>${als.filter((a) => a.cls === c).map((a) => option(a.id, `${a.ref}${a.continuing && a.fy !== fin.settings.fiscalYear ? ` (continuing, ${a.fy})` : ''} · ${a.pap} · ${num(a.balance)} left`))}</select></label>`)}`,
      async onSubmit(form) {
        await api.post(`/api/finance/pos/${o.id}/ors`, { allotments: formData(form) });
        toast('Sent to the budget office.');
        reload();
      },
    });
  });
  el.querySelector('#approve')?.addEventListener('click', async () => {
    try {
      await api.post(`/api/finance/pos/${o.id}/approve`);
      toast('PO approved; serve it to the supplier.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  el.querySelector('#cancel')?.addEventListener('click', () => modal({ title: `Cancel PO ${o.no}`, submitLabel: 'Cancel PO', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" /></label>`, async onSubmit(f) {
    await api.post(`/api/finance/pos/${o.id}/cancel`, formData(f));
    reload();
  } }));
  el.querySelector('#iar')?.addEventListener('click', () => modal({
    title: `Inspection and acceptance: PO ${o.no}`, wide: true, submitLabel: 'Accept delivery',
    body: html`<div class="grid two"><label class="field"><span>Date accepted</span><input type="date" name="date" value="${today()}" /></label><label class="field"><span>Supplier's invoice no.</span><input name="invoiceNo" required /></label>
      <label class="field"><span>Invoice date</span><input type="date" name="invoiceDate" value="${today()}" /></label><label class="field"><span>Inspected by</span><input name="inspectedBy" value="${fin.settings.signatories.inspector.name}" required /></label></div>
      <table class="table compact"><thead><tr><th>Item</th><th class="num">Undelivered</th><th class="num">Delivered now</th></tr></thead>
      <tbody>${o.items.map((i, n) => html`<tr><td>${i.description}<small>${i.category}</small></td><td class="num">${i.qty - i.delivered} ${i.unit}</td><td class="num"><input type="number" min="0" max="${i.qty - i.delivered}" step="${i.category === 'supply' ? 'any' : '1'}" name="q${n}" value="${i.qty - i.delivered}" aria-label="Delivered now: ${i.description}" /></td></tr>`)}</tbody></table>
      ${late ? html`<p class="notice bad">Delivered after ${fmtDate(o.deliveryDate)}: liquidated damages of 1/10 of 1% a day of the late items are computed (up to 10% of the contract).</p>` : ''}`,
    async onSubmit(form) {
      const v = formData(form);
      const r = await api.post('/api/finance/iars', { ...v, poId: o.id, lines: o.items.map((_, n) => ({ line: n, qty: Number(v[`q${n}`]) || 0 })) });
      toast(`IAR ${r.no}: ${money(r.total)} accepted${r.liquidatedDamages ? `, ${money(r.liquidatedDamages)} liquidated damages` : ''}.`);
      reload();
    },
  }));
  docFolder(el, 'po', o.id); // routing and attachments (server/finance-routing.js)
}

// ----- Requisitions -----
export async function risListView(el, _p, query) {
  const status = query.status || '';
  const list = await api.get(`/api/finance/ris${status ? `?status=${status}` : ''}`);
  mount(el, html`
    ${pageHead('Requisitions', 'Supplies requested by the offices and issued from stock (GAM Appendix 63).', html`<button class="btn primary" id="add">${icon('plus', 16)} New requisition</button>`)}
    <nav class="tabs">${[['', 'All'], ['open', 'To issue'], ['issued', 'Issued'], ['cancelled', 'Cancelled']].map(([v, l]) => html`<a href="#/ris?status=${v}" class="${v === status ? 'active' : ''}">${l}</a>`)}</nav>
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>RIS no.</th><th>Office</th><th>Purpose</th><th>Requested by</th><th>Items</th><th>Status</th></tr></thead>
      <tbody>${list.map((r) => html`<tr data-href="/ris/${r.id}"><td><a href="#/ris/${r.id}"><strong>${r.no}</strong></a><small>${fmtDate(r.date)}</small></td><td>${r.officeName}</td><td>${r.purpose}</td><td>${r.requestedBy.name}</td><td>${r.items.length}</td><td>${risBadge(r.status)}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('inbox', 40)}<h2>No requisitions</h2></div>`}`);
  clickableRows(el);
  el.querySelector('#add').addEventListener('click', () => risForm());
}

export async function risForm() {
  const items = await api.get('/api/finance/items');
  const cols = [
    { key: 'itemId', label: 'Item', type: 'select', options: (v) => html`<option value="">Pick an item…</option>${items.map((i) => option(i.id, `${i.stockNo} · ${i.description} (${i.unit}) · ${i.onHand} in stock`, i.id === v))}`, width: '70%' },
    { key: 'qty', label: 'Quantity', type: 'number', step: '1' },
  ];
  const m = modal({
    title: 'Request supplies', wide: true, submitLabel: 'Request',
    body: html`<div class="grid two"><label class="field"><span>Office</span><select name="office">${officeOptions('', { blank: '' })}</select></label><label class="field"><span>Purpose</span><input name="purpose" required /></label></div>${linesTable('ris-lines', cols, [])}
      ${formLink('T-36', { lead: 'The RIS\'s paper layout:', block: true })}`,
    async onSubmit(form) {
      const r = await api.post('/api/finance/ris', { ...formData(form), items: readLines(form, 'ris-lines') });
      toast(`RIS ${r.no} sent to the supply office.`);
      location.hash = `#/ris/${r.id}`;
    },
  });
  wireLines(m.form, 'ris-lines');
}

export async function risView(el, params) {
  const r = await api.get(`/api/finance/ris/${params.id}`);
  const reload = () => risView(el, params);
  const act = async (a, body = {}) => {
    try {
      await api.post(`/api/finance/ris/${r.id}/${a}`, body);
      toast('Done.');
      ctx.refreshBadges?.();
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const open = ['requested', 'approved'].includes(r.status);
  const ownRis = r.requestedBy.userId === ctx.user.id && ctx.user.role !== 'admin';
  mount(el, html`
    ${pageHead(html`RIS ${r.no} ${risBadge(r.status)}`, `${r.officeName || 'No office'} · ${fmtDate(r.date)} · ${r.purpose}`, html`
      ${printLink('ris', r.id)}
      ${r.status === 'requested' && can('finance.inventory') && !ownRis ? html`<button class="btn" data-a="approve">Approve</button>` : ''}
      ${open && can('finance.inventory') && !ownRis ? html`<button class="btn primary" data-a="issue">Issue</button>` : ''}
      ${open && can('finance.inventory') && ownRis ? html`<span class="muted small">Your own requisition: another supply officer or an administrator approves and issues it.</span>` : ''}
      ${open && (can('finance.inventory') || r.requestedBy.userId === ctx.user.id) ? html`<button class="btn danger ghost" data-a="cancel">Cancel</button>` : ''}`, can('finance.view') ? ['/ris', 'Requisitions'] : ['/me/requests', 'Supply & purchase requests'])}
    <section class="card">${infoGrid([['Requested by', r.requestedBy.name], ['Approved by', r.approvedBy || '—'], ['Issued by', r.issuedBy ? `${r.issuedBy}, ${fmtDate(r.issuedDate)}` : '—'], ['Received by', r.receivedBy || '—']])}
      <table class="table compact"><thead><tr><th>Stock no.</th><th>Description</th><th>Unit</th><th class="num">Requested</th><th class="num">In stock</th><th class="num">Issued</th></tr></thead>
      <tbody>${r.items.map((i) => html`<tr><td>${i.stockNo}</td><td>${i.description}</td><td>${i.unit}</td><td class="num">${i.qty}</td><td class="num">${i.onHand}</td><td class="num">${r.status === 'issued' ? i.issued : ''}</td></tr>`)}</tbody></table></section>`);
  el.onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'issue') {
      return modal({
        title: `Issue RIS ${r.no}`, submitLabel: 'Issue',
        body: html`<table class="table compact"><thead><tr><th>Item</th><th class="num">Requested</th><th class="num">Issue</th></tr></thead><tbody>${r.items.map((i) => html`<tr><td>${i.description}</td><td class="num">${i.qty}</td><td class="num"><input type="number" min="0" max="${Math.min(i.qty, i.onHand)}" name="${i.itemId}" value="${Math.min(i.qty, i.onHand)}" aria-label="Quantity to issue: ${i.description}" /></td></tr>`)}</tbody></table>
          <label class="field"><span>Received by</span><input name="receivedBy" value="${r.requestedBy.name}" /></label>`,
        onSubmit: (f) => {
          const v = formData(f);
          return act('issue', { receivedBy: v.receivedBy, qty: Object.fromEntries(r.items.map((i) => [i.itemId, Number(v[i.itemId]) || 0])) });
        },
      });
    }
    if (b.dataset.a === 'cancel') return modal({ title: `Cancel RIS ${r.no}`, submitLabel: 'Cancel', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" /></label>`, onSubmit: (f) => act('cancel', formData(f)) });
    act(b.dataset.a);
  };
}

// ----- RSMI and physical count -----
export async function inventoryReportsView(el, _p, query) {
  const tab = query.tab || 'rsmi';
  const month = query.month || thisMonth();
  const asOf = query.asOf || today();
  const d = tab === 'rsmi' ? await api.get(`/api/finance/rsmi?month=${month}`) : await api.get(`/api/finance/inventory-count?asOf=${asOf}`);
  const reload = () => inventoryReportsView(el, _p, query);
  mount(el, html`
    ${pageHead('Inventory reports', tab === 'rsmi' ? 'Report of Supplies and Materials Issued (Appendix 64): the month\'s issues, and the entry that charges them to expense.' : 'Report on the Physical Count of Inventories (Appendix 66): count, then book shortages and overages.', html`<button class="btn" id="csv">${icon('download', 16)} CSV</button><button class="btn" data-window-print>${icon('file', 16)} Print</button>`)}
    <nav class="tabs">${[['rsmi', 'RSMI'], ['count', 'Physical count (RPCI)']].map(([k, l]) => html`<a href="#/inventory-reports?tab=${k}" class="${k === tab ? 'active' : ''}">${l}</a>`)}</nav>
    ${tab === 'rsmi' ? html`
      <form class="toolbar" id="f"><input type="hidden" name="tab" value="rsmi" /><label>Month <input type="month" name="month" value="${month}" /></label><button class="btn">Show</button>
        ${d.unposted && can('finance.inventory') ? html`<span class="grow"></span><button type="button" class="btn primary" id="post">Book ${d.unposted} issue${d.unposted === 1 ? '' : 's'} (${d.unpostedFunds.length === 1 ? `JEV, fund ${d.unpostedFunds[0]}` : `JEVs, funds ${d.unpostedFunds.join(' and ')}`})</button>` : ''}</form>
      <div class="card"><div class="print-head"><strong>${fin.settings.entity.name}</strong><span>Report of Supplies and Materials Issued · ${monthName(month)}</span></div>
        <div class="table-scroll"><table class="table compact"><thead><tr><th>RIS no.</th><th>Office</th><th>Fund</th><th>Stock no.</th><th>Item</th><th>Unit</th><th class="num">Qty issued</th><th class="num">Unit cost</th><th class="num">Amount</th><th></th></tr></thead>
        <tbody>${d.rows.map((r) => html`<tr><td>${r.risNo}</td><td>${r.office}</td><td>${r.fund}</td><td>${r.stockNo}</td><td>${r.description}</td><td>${r.unit}</td><td class="num">${r.qty}</td>${amt(r.unitCost)}${amt(r.amount)}<td>${r.posted ? html`<span class="badge green">Booked</span>` : ''}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="8">Total</td>${amt(d.total, { strong: true })}<td></td></tr></tfoot></table></div>
        ${d.recap.length ? html`<h2 class="sub-h">Recapitulation</h2><table class="table compact"><thead><tr><th>Expense (debit)</th><th>Inventory (credit)</th><th class="num">Amount</th></tr></thead><tbody>${d.recap.map((r) => html`<tr><td>${r.expense} ${r.expenseTitle}</td><td>${r.code} ${r.title}</td>${amt(r.amount)}</tr>`)}</tbody></table>` : ''}
        ${d.jevNos.length ? html`<p class="muted small">Booked in JEV ${d.jevNos.join(', ')}.</p>` : ''}</div>`
    : html`
      <form class="toolbar" id="f"><input type="hidden" name="tab" value="count" /><label>As of <input type="date" name="asOf" value="${asOf}" /></label><button class="btn">Show</button></form>
      <form class="card" id="count"><div class="print-head"><strong>${fin.settings.entity.name}</strong><span>Report on the Physical Count of Inventories · as of ${fmtDate(asOf)}</span></div>
        <div class="table-scroll"><table class="table compact"><thead><tr><th>Account</th><th>Stock no.</th><th>Article</th><th>Unit</th><th class="num">Unit value</th><th class="num">Per stock card</th><th class="num">Per count</th><th class="num">Difference</th><th class="num">Value per card</th></tr></thead>
        <tbody>${d.rows.map((r) => html`<tr data-qty="${r.qty}" data-unit-value="${r.unitValue}"><td><small>${r.code}</small></td><td>${r.stockNo}</td><td>${r.description}</td><td>${r.unit}</td>${amt(r.unitValue)}<td class="num">${r.qty}</td><td class="num">${can('finance.inventory') ? html`<input type="number" min="0" step="any" name="${r.id}" class="count-in" aria-label="Counted quantity of ${r.description}" />` : ''}</td><td class="num diff"></td>${amt(r.value)}</tr>`)}</tbody></table></div>
        ${can('finance.inventory') ? html`<p class="muted small no-print">Enter what was counted; items left blank are taken as matching the stock card. Differences are booked to the fund that bought the item.</p><div class="actions end"><button class="btn primary" id="book-count">Record the count</button></div>` : ''}
        ${d.counts.length ? html`<h2 class="sub-h">Earlier counts</h2><ul class="tight">${d.counts.map((c) => html`<li>${fmtDate(c.asOf)} by ${c.by}: ${c.diffs.length ? c.diffs.map((x) => `${x.description} ${x.diff > 0 ? '+' : ''}${x.diff}`).join(', ') : 'no differences'}</li>`)}</ul>` : ''}
        <div class="sign-row print-only"><div>Certified correct by:<br /><br />Inventory committee</div><div>Approved by:<br /><br /><strong>${fin.settings.signatories.head.name}</strong></div><div>Verified by:<br /><br />COA representative</div></div></form>`}`);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/inventory-reports?${new URLSearchParams(formData(e.target))}`;
  };
  el.querySelector('#post')?.addEventListener('click', async () => {
    try {
      const j = await api.post('/api/finance/rsmi', { month });
      toast(`Booked in JEV ${j.jevNos.join(', ')}.`);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  const countForm = el.querySelector('#count');
  // Without the inventory permission the sheet is read-only (blank columns for a printed count).
  if (countForm && can('finance.inventory')) {
    // Live differences; the button says how many will be booked.
    const showDiffs = () => {
      let n = 0;
      let entered = 0;
      for (const tr of countForm.querySelectorAll('tr[data-qty]')) {
        const input = tr.querySelector('.count-in');
        const cell = tr.querySelector('.diff');
        if (!input || input.value === '') {
          cell.textContent = '';
          continue;
        }
        entered++;
        const diff = Math.round((Number(input.value) - Number(tr.dataset.qty)) * 100) / 100;
        cell.innerHTML = diff ? `<span class="badge ${diff < 0 ? 'red' : 'amber'}">${diff > 0 ? '+' : ''}${diff} · ${num(diff * Number(tr.dataset.unitValue))}</span>` : '<span class="muted">0</span>';
        if (diff) n++;
      }
      // Nothing counted yet: nothing to record (a blank sheet must not pass for a count).
      const btn = countForm.querySelector('#book-count');
      btn.disabled = !entered;
      btn.textContent = !entered ? 'Enter the counted quantities' : n ? `Record the count and book ${n} difference${n === 1 ? '' : 's'}` : 'Record the count (no differences)';
    };
    countForm.addEventListener('input', showDiffs);
    showDiffs();
    countForm.onsubmit = async (e) => {
      e.preventDefault();
      const v = formData(countForm);
      // Only the items actually counted are sent; a blank count means "as per the stock card".
      const counts = Object.fromEntries(Object.entries(v).filter(([k, x]) => k !== 'fund' && x !== ''));
      try {
        const r = await api.post('/api/finance/inventory-count', { asOf, fund: v.fund, counts });
        toast(r.diffs.length ? `${r.diffs.length} difference${r.diffs.length === 1 ? '' : 's'} booked.` : 'Count recorded: no differences.');
        reload();
      } catch (err) {
        toast(err.message, 'error');
      }
    };
  }
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`${tab}.csv`, toCsv(tab === 'rsmi' ? [['RIS', 'Office', 'Stock no.', 'Item', 'Unit', 'Qty', 'Unit cost', 'Amount'], ...d.rows.map((r) => [r.risNo, r.office, r.stockNo, r.description, r.unit, r.qty, r.unitCost, r.amount])] : [['Account', 'Stock no.', 'Article', 'Unit', 'Unit value', 'Balance per card', 'Value'], ...d.rows.map((r) => [r.code, r.stockNo, r.description, r.unit, r.unitValue, r.qty, r.value])])));
}

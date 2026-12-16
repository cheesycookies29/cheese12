// Requests for quotation (RFQ, PL-29) and abstracts of quotations (PL-05): an RFQ from an approved PR,
// with no supplier on it, the record of who it was sent to, the quotations received, the abstract that
// compares them, the award (approving officer) and the PO from the award. Prints: RFQ_FORMS.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, badge } from '../../ui.js';
import { today as localDate } from '../../ui.js';
import { fin, can, money, num, clickableRows, amt, infoGrid, printLink, trackChanges, busy, cardOptions } from '../state.js';
import { amountInWords } from '/shared/finance.js';

const today = () => localDate();
const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const x = new Date(y, m - 1, d + n);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const MIN = 3; // suppliers an RFQ should reach (server: MIN_SUPPLIERS)
const RFQ_STATUS = { draft: ['Draft', 'gray'], issued: ['Open for quotations', 'amber'], closed: ['For award', 'blue'], awarded: ['Awarded', 'green'], cancelled: ['Cancelled', 'gray'] };
const AOQ_STATUS = { draft: ['Waiting for award', 'amber'], awarded: ['Awarded', 'green'], cancelled: ['Cancelled', 'gray'] };
export const rfqBadge = (r) => {
  const [l, k] = RFQ_STATUS[r.status] || [r.status, ''];
  return r.status === 'issued' && r.deadline < today() ? badge('Deadline passed', 'blue') : badge(l, k);
};
const aoqBadge = (s) => badge(...(AOQ_STATUS[s] || [s, '']));
const SEND_HOW = ['By hand', 'By email', 'By courier', 'Posted on PhilGEPS', 'Posted at the school'];
const ok = async (fn, msg) => {
  try {
    await fn();
    if (msg) toast(msg);
    ctx.refreshBadges?.();
    return true;
  } catch (err) {
    toast(err.message, 'error');
    return false;
  }
};

// ----- The list -----
export async function rfqListView(el, _p, query) {
  const status = query.status || '';
  const list = await api.get(`/api/finance/rfqs${status ? `?status=${status}` : ''}`);
  mount(el, html`
    ${pageHead('Quotations (RFQ)', 'Requests for quotation sent to suppliers, the quotations received and the abstract of quotations (RA 12009). An RFQ is made from an approved purchase request.', can('finance.procure') ? html`<a class="btn primary" href="#/prs?status=approved">${icon('plus', 16)} From a purchase request</a>` : '')}
    <nav class="tabs">${[['', 'All'], ['draft', 'Drafts'], ['issued', 'Open'], ['closed', 'For award'], ['awarded', 'Awarded'], ['cancelled', 'Cancelled']].map(([v, l]) => html`<a href="#/rfqs?status=${v}" class="${v === status ? 'active' : ''}">${l}</a>`)}</nav>
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>RFQ no.</th><th>Purchase request</th><th>Mode</th><th>Quotations due</th><th class="num">Sent to</th><th class="num">Quotations</th><th class="num">ABC</th><th>Status</th></tr></thead>
      <tbody>${list.map((r) => html`<tr data-href="/rfqs/${r.id}"><td><a href="#/rfqs/${r.id}"><strong>${r.no}</strong></a><small>${fmtDate(r.date)}</small></td><td>PR ${r.pr?.no}<small>${r.pr?.purpose || ''}</small></td><td><small>${r.mode}</small></td><td class="nowrap">${fmtDate(r.deadline)}</td><td class="num">${r.sentCount}</td><td class="num">${r.quotes.length}</td>${amt(r.abcTotal)}<td>${rfqBadge(r)}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('mail', 40)}<h2>No requests for quotation</h2><p>Open an approved purchase request and choose <strong>Prepare RFQ</strong>.</p></div>`}`);
  clickableRows(el);
}

// ----- New or edit (a draft) -----
export async function rfqFormView(el, _p, query) {
  const r = query.id ? await api.get(`/api/finance/rfqs/${query.id}`) : null;
  const pr = await api.get(`/api/finance/prs/${r ? r.prId : query.prId}`);
  const s = fin.settings;
  const picked = new Set(r ? r.lines.map((l) => l.prLine) : pr.items.map((_, i) => i));
  const modes = s.procurementModes.filter((m) => m !== 'Competitive Bidding');
  const d0 = r?.date || today();
  mount(el, html`
    ${pageHead(r ? `Edit RFQ ${r.no}` : `Request for quotation for PR ${pr.no}`, `${pr.purpose} · ${pr.officeName || 'No office'}. The RFQ names no supplier: it is sent to many, and each quotation names its own.`, '', r ? [['/rfqs', 'Quotations (RFQ)'], [`/rfqs/${r.id}`, `RFQ ${r.no}`]] : [['/prs', 'Purchase requests'], [`/prs/${pr.id}`, `PR ${pr.no}`]])}
    <form class="card" id="rfq">
      <h3 class="sub-h">Items to canvass</h3>
      <p class="muted small">The approved budget for the contract (ABC) is the PR's estimated cost. Leave out an item that is bought another way or on another RFQ.</p>
      <div class="table-scroll"><table class="table compact"><thead><tr><th></th><th>Description</th><th class="num">Qty</th><th>Unit</th><th class="num">ABC per unit</th><th class="num">ABC</th></tr></thead>
        <tbody>${pr.items.map((i, k) => html`<tr><td><input type="checkbox" name="line" value="${k}" aria-label="Include ${i.description}" ${picked.has(k) ? 'checked' : ''} /></td><td>${i.description}</td><td class="num">${i.qty}</td><td>${i.unit}</td>${amt(i.unitCost)}${amt(i.amount)}</tr>`)}</tbody></table></div>
      <div class="grid">
        <label class="field"><span>RFQ date</span><input type="date" name="date" value="${d0}" required /></label>
        <label class="field"><span>Quotations due</span><input type="date" name="deadline" value="${r?.deadline || addDays(d0, 7)}" required /></label>
        <label class="field"><span>Time</span><input type="time" name="deadlineTime" value="${r?.deadlineTime || '17:00'}" required /></label>
        <label class="field"><span>Mode of procurement</span><select name="mode">${modes.map((m) => option(m, m, m === (r?.mode || 'Small Value Procurement')))}</select></label>
        <label class="field span-2"><span>Place of delivery</span><input name="place" value="${r?.place || 'Supply Office'}" maxlength="200" /></label>
        <label class="field"><span>Delivery term</span><input name="deliveryTerm" value="${r?.deliveryTerm ?? 'Within 15 calendar days from receipt of the PO'}" maxlength="160" /></label>
        <label class="field"><span>Payment term</span><input name="paymentTerm" value="${r?.paymentTerm ?? 'Upon complete delivery and acceptance'}" maxlength="160" /></label>
        <label class="field"><span>Price validity</span><input name="validity" value="${r?.validity ?? '30 calendar days from the deadline'}" maxlength="120" /></label>
        <label class="field span-2"><span>PhilGEPS posting reference</span><input name="posting" value="${r?.posting || ''}" maxlength="120" placeholder="If the RFQ is posted" /><span class="hint">Required before the RFQ is issued when it is by Small Value Procurement and the ABC is above ${money(s.svpPostingThreshold ?? 50000)}. With a posting, a supplier who answers it may quote without being on your list.</span></label>
        <label class="field span-2"><span>Change of mode (if any)</span><input name="modeChangeRef" value="${r?.modeChange?.ref || ''}" maxlength="120" placeholder="e.g. BAC Resolution No. 12, s. ${d0.slice(0, 4)}" /><span class="hint">Only when the mode above is not the one the APP gives these items: the BAC resolution approved by the head that changed it.</span></label>
        <label class="field"><span>Date of the change</span><input type="date" name="modeChangeDate" value="${r?.modeChange?.date || ''}" /></label>
        <label class="field span-3"><span>Other terms and conditions</span><textarea name="terms" rows="3" maxlength="2000">${r?.terms || ''}</textarea></label>
      </div>
      <div class="actions end"><button class="btn primary">${r ? 'Save' : 'Save RFQ'}</button></div>
    </form>`);
  const form = el.querySelector('#rfq');
  const changes = trackChanges(form);
  form.onsubmit = async (e) => {
    e.preventDefault();
    await busy(form, async () => {
      const v = formData(form);
      const body = { ...v, lines: [...form.querySelectorAll('[name=line]:checked')].map((c) => Number(c.value)) };
      delete body.line;
      await ok(async () => {
        const x = r ? await api.put(`/api/finance/rfqs/${r.id}`, body) : await api.post('/api/finance/rfqs', { ...body, prId: pr.id });
        changes.saved();
        toast(r ? 'Saved.' : `RFQ ${x.no} saved as a draft. Print it, then issue it.`);
        location.hash = `#/rfqs/${x.id}`;
      });
    });
  };
}

// ----- One RFQ -----
export async function rfqView(el, params) {
  const [r, cards] = await Promise.all([api.get(`/api/finance/rfqs/${params.id}`), fin.cardList()]);
  const reload = () => rfqView(el, params);
  const procure = can('finance.procure');
  const open = r.status === 'issued';
  const sent = r.sentTo.filter((s) => !s.voided);
  const suppliers = cards.filter((c) => c.status === 'active' && ['supplier', 'agency', 'individual'].includes(c.kind));
  const few = sent.length < MIN && !r.posting;
  mount(el, html`
    ${pageHead(html`RFQ ${r.no} ${rfqBadge(r)}`, `${r.mode} · quotations due ${fmtDate(r.deadline)} ${r.deadlineTime} · ABC ${money(r.abcTotal)}`, html`
      ${printLink('rfq', r.id, 'Print RFQ')}
      ${r.status === 'draft' && procure ? html`<a class="btn" href="#/rfqs/new?id=${r.id}">${icon('edit', 16)} Edit</a><button class="btn primary" id="issue">Issue</button>` : ''}
      ${open && procure ? html`<button class="btn" id="sent">${icon('mail', 16)} Record sent to</button><button class="btn" id="quote">${icon('plus', 16)} Record quotation</button>` : ''}
      ${open && procure && r.quotes.length ? html`<button class="btn primary" id="abstract">${icon('table', 16)} Prepare abstract</button>` : ''}
      ${['draft', 'issued', 'closed'].includes(r.status) && (procure || can('finance.approve')) ? html`<button class="btn danger ghost" id="cancel">Cancel</button>` : ''}`, [['/rfqs', 'Quotations (RFQ)']])}
    <section class="card">${infoGrid([
      ['Purchase request', html`<a href="#/prs/${r.prId}">PR ${r.pr.no}</a> · ${r.pr.purpose}`], ['Office', r.pr.officeName || '—'], ['Fund', r.fund], ['APP reference', r.pr.appRef || '—'],
      ['Place of delivery', r.place], ['Delivery term', r.deliveryTerm || '—'], ['Payment term', r.paymentTerm || '—'], ['Price validity', r.validity || '—'],
      ['PhilGEPS posting', r.posting || (r.postingRequired ? html`<strong class="over">Required before it is issued</strong>` : '—')], r.modeChange && ['Change of mode', `${r.modeChange.from.join(', ')} to ${r.modeChange.to}: ${r.modeChange.ref}, ${fmtDate(r.modeChange.date)}`], ['Signed by', r.signedBy ? `${r.signedBy.name}, ${r.signedBy.title}` : 'When issued: the BAC Chairperson (Finance settings → Signatories)'],
      ['Prepared by', `${r.createdBy} · ${fmtDate(r.createdAt.slice(0, 10))}`], r.cancelReason && ['Cancelled', `${r.cancelReason} (${r.cancelledBy})`],
    ])}${r.terms ? html`<p class="muted small">${r.terms}</p>` : ''}</section>
    ${r.status === 'draft' ? html`<div class="notice info">${icon('flag')}<p>Print the RFQ (it has no supplier's name: one form for every supplier), then choose <strong>Issue</strong>. After that, record who it was sent to and the quotations as they come in.</p></div>` : ''}
    ${r.status !== 'draft' ? html`<section class="card"><div class="card-head"><h2>Sent to</h2><span class="muted small">${sent.length} supplier${sent.length === 1 ? '' : 's'}</span></div>
      ${few && open ? html`<div class="notice bad">${icon('flag')}<p>The RFQ is recorded as sent to ${sent.length} supplier${sent.length === 1 ? '' : 's'}. Small value procurement asks for at least ${MIN}; record the others, or the PhilGEPS posting.</p></div>` : ''}
      ${r.sentTo.length ? html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Supplier</th><th>Date</th><th>How</th><th>Recorded by</th><th></th></tr></thead>
        <tbody>${r.sentTo.map((s) => html`<tr class="${s.voided ? 'muted' : ''}"><td>${s.voided ? html`<s>${s.name}</s> <small>Struck out: ${s.voided}</small>` : html`<a href="#/cards/${s.supplierId}">${s.name}</a>`}</td><td class="nowrap">${fmtDate(s.date)}</td><td>${s.how}</td><td>${s.by}</td>
          <td class="row-actions">${open && procure && !s.voided && !r.quotes.some((q) => q.supplierId === s.supplierId) ? html`<button class="btn sm ghost" data-void="${s.id}">Strike out</button>` : ''}</td></tr>`)}</tbody></table></div>`
        : html`<p class="muted">Not recorded yet.</p>`}</section>` : ''}
    <section class="card"><div class="card-head"><h2>Items and quotations</h2>${r.quotes.length ? html`<span class="muted small">Unit prices; <span class="badge red">Above ABC</span> cannot win</span>` : ''}</div>
      <div class="table-scroll"><table class="table compact"><thead><tr><th>#</th><th>Description</th><th class="num">Qty</th><th class="num">ABC per unit</th>${r.quotes.map((q) => html`<th class="num">${q.name}</th>`)}</tr></thead>
        <tbody>${r.lines.map((l, i) => html`<tr><td>${i + 1}</td><td>${l.description}</td><td class="num">${l.qty} ${l.unit}</td>${amt(l.abcUnit)}${r.quotes.map((q) => html`<td class="num">${q.prices[i] == null ? html`<span class="muted">—</span>` : html`${num(q.prices[i])}${q.aboveAbc[i] ? html` <span class="badge red">Above ABC</span>` : ''}`}</td>`)}</tr>`)}</tbody>
        <tfoot><tr><td colspan="3">Total</td>${amt(r.abcTotal, { strong: true })}${r.quotes.map((q) => html`<td class="num"><strong>${num(q.total)}</strong>${q.total > r.abcTotal ? html` <span class="badge red">Above ABC</span>` : ''}</td>`)}</tr>
        ${r.quotes.length ? html`<tr><td colspan="4">Received</td>${r.quotes.map((q) => html`<td class="num"><small>${fmtDate(q.date)}${q.time ? ` ${q.time}` : ''}${q.ref ? ` · ${q.ref}` : ''}</small>${q.late ? html` <span class="badge amber">Late</span>` : ''}${q.disqualified ? html` <span class="badge gray" title="${q.disqualified}">Not responsive</span>` : ''}</td>`)}</tr>` : ''}
        ${open && procure && r.quotes.length ? html`<tr><td colspan="4"></td>${r.quotes.map((q) => html`<td class="num row-actions"><button class="btn sm" data-edit="${q.id}">Change</button>${q.disqualified ? html`<button class="btn sm ghost" data-reinstate="${q.id}">Reinstate</button>` : html`<button class="btn sm ghost" data-disq="${q.id}">Not responsive</button>`}</td>`)}</tr>` : ''}</tfoot></table></div>
      ${r.quotes.some((q) => q.disqualified || q.remarks) ? html`<ul class="muted small">${r.quotes.filter((q) => q.disqualified || q.remarks).map((q) => html`<li><strong>${q.name}:</strong> ${q.disqualified ? `Not responsive: ${q.disqualified}. ` : ''}${q.remarks}</li>`)}</ul>` : ''}
      ${!r.quotes.length && r.status !== 'draft' ? html`<p class="muted">No quotation recorded yet.</p>` : ''}</section>
    ${r.abstracts.length || r.pos.length ? html`<section class="card"><h2>Abstract and orders</h2><div class="list">
      ${r.abstracts.map((a) => html`<a class="list-item" href="#/abstracts/${a.id}"><span class="item-ic">${icon('table', 16)}</span><span class="grow"><strong>Abstract of quotations ${a.no}</strong><small>${fmtDate(a.date)} · ${a.basis === 'lot' ? 'per lot' : 'per item'}</small></span>${aoqBadge(a.status)}</a>`)}
      ${r.pos.map((o) => html`<a class="list-item" href="#/pos/${o.id}"><span class="item-ic">${icon('truck', 16)}</span><span class="grow"><strong>PO ${o.no}</strong><small>${o.supplierName} · ${money(o.total)}</small></span>${badge(o.status, o.status === 'cancelled' ? 'gray' : 'green')}</a>`)}</div></section>` : ''}`);

  const post = (path, body, msg) => ok(() => api.post(`/api/finance/rfqs/${r.id}${path}`, body), msg).then((done) => done && reload());
  el.querySelector('#issue')?.addEventListener('click', () => modal({
    title: `Issue RFQ ${r.no}`, submitLabel: 'Issue',
    body: html`<p>Issue the RFQ once it is printed and signed. It can no longer be changed; quotations are due ${fmtDate(r.deadline)} at ${r.deadlineTime}.</p>`,
    async onSubmit() {
      await api.post(`/api/finance/rfqs/${r.id}/issue`);
      toast('Issued. Record who it was sent to.');
      reload();
    },
  }));
  el.querySelector('#sent')?.addEventListener('click', () => modal({
    title: 'Record where the RFQ was sent', submitLabel: 'Record',
    body: html`<div class="grid two"><label class="field"><span>Date sent</span><input type="date" name="date" value="${today() > r.deadline ? r.date : today()}" required /></label><label class="field"><span>How</span><select name="how">${SEND_HOW.map((h) => option(h, h))}</select></label></div>
      <fieldset class="field plain"><legend>Suppliers</legend><div>${suppliers.filter((c) => !sent.some((s) => s.supplierId === c.id)).map((c) => html`<label class="check-row"><input type="checkbox" name="s" value="${c.id}" /> ${c.name}</label>`)}</div></fieldset>
      <p class="muted small">Blacklisted suppliers are not listed. Add a new supplier in the <a href="#/cards">Card file</a> first.</p>`,
    async onSubmit(f) {
      const ids = [...f.querySelectorAll('[name=s]:checked')].map((c) => c.value);
      await api.post(`/api/finance/rfqs/${r.id}/sent`, { ...formData(f), supplierIds: ids });
      toast('Recorded.');
      reload();
    },
  }));
  const quoteForm = (q) => {
    const m = modal({
      title: q ? `Change ${q.name}'s quotation` : 'Record a quotation', submitLabel: q ? 'Save' : 'Record', wide: true,
      body: html`<div class="grid">${q ? html`<div class="field"><span>Supplier</span><p>${q.name}</p></div>` : html`<label class="field span-2"><span>Supplier</span><select name="supplierId" required>${cardOptions(suppliers.filter((c) => !r.quotes.some((x) => x.supplierId === c.id)), '', ['supplier', 'agency', 'individual'])}</select></label>`}
        <label class="field"><span>Date received</span><input type="date" name="date" value="${q?.date || today()}" required /></label><label class="field"><span>Time received</span><input type="time" name="time" value="${q ? q.time || '' : new Date().toTimeString().slice(0, 5)}" /><span class="hint">Late after ${r.deadlineTime} on ${fmtDate(r.deadline)}.</span></label><label class="field"><span>Quotation no.</span><input name="ref" value="${q?.ref || ''}" maxlength="60" /></label></div>
        <div class="table-scroll"><table class="table compact"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">ABC per unit</th><th class="num">Unit price quoted</th></tr></thead>
          <tbody>${r.lines.map((l, i) => html`<tr><td>${l.description}</td><td class="num">${l.qty} ${l.unit}</td>${amt(l.abcUnit)}<td class="num"><input type="number" step="0.01" min="0" inputmode="decimal" data-price="${i}" value="${q?.prices[i] ?? ''}" aria-label="Unit price for ${l.description}" /></td></tr>`)}</tbody>
          <tfoot><tr><td colspan="4" class="num" id="q-total"></td></tr></tfoot></table></div>
        <p class="muted small">Leave an item blank if the supplier did not quote it. A price above the ABC is recorded and flagged; it cannot win.</p>
        <label class="field"><span>Remarks</span><input name="remarks" value="${q?.remarks || ''}" maxlength="500" /></label>
        ${q ? html`<label class="field"><span>Reason for the change</span><input name="reason" required maxlength="300" /></label>` : ''}`,
      async onSubmit(f) {
        const body = { ...formData(f), prices: r.lines.map((_, i) => f.querySelector(`[data-price="${i}"]`).value) };
        if (q) await api.put(`/api/finance/rfqs/${r.id}/quotes/${q.id}`, body);
        else await api.post(`/api/finance/rfqs/${r.id}/quotes`, body);
        toast('Saved.');
        reload();
      },
    });
    const total = () => {
      const t = r.lines.reduce((s, l, i) => s + (Number(m.form.querySelector(`[data-price="${i}"]`).value) || 0) * l.qty, 0);
      m.form.querySelector('#q-total').textContent = `Total ${money(t)}${t > r.abcTotal ? ' — above the ABC' : ''}`;
    };
    m.form.addEventListener('input', total);
    total();
  };
  el.querySelector('#quote')?.addEventListener('click', () => quoteForm(null));
  el.querySelector('#abstract')?.addEventListener('click', () => abstractForm(r, reload));
  el.querySelector('#cancel')?.addEventListener('click', () => modal({
    title: `Cancel RFQ ${r.no}`, submitLabel: 'Cancel RFQ', cancelLabel: 'Keep it',
    body: html`<label class="field"><span>Reason</span><input name="reason" required maxlength="300" placeholder="e.g. Failure of the canvass: no responsive quotation" /></label><p class="muted small">The RFQ and its number are kept, marked cancelled. The PR's items can then go on a new RFQ.</p>`,
    async onSubmit(f) {
      await api.post(`/api/finance/rfqs/${r.id}/cancel`, formData(f));
      toast('Cancelled.');
      reload();
    },
  }));
  el.onclick = (e) => {
    const b = e.target.closest('[data-void],[data-edit],[data-disq],[data-reinstate]');
    if (!b) return;
    if (b.dataset.edit) return quoteForm(r.quotes.find((q) => q.id === b.dataset.edit));
    const reasonModal = (title, label, path) => modal({ title, submitLabel: 'Save', body: html`<label class="field"><span>${label}</span><input name="reason" required maxlength="300" /></label>`, onSubmit: (f) => post(path, formData(f), 'Saved.') });
    if (b.dataset.void) return reasonModal('Strike out this entry', 'Why is it wrong?', `/sent/${b.dataset.void}/void`);
    if (b.dataset.disq) return reasonModal('Not responsive', 'The BAC\'s reason (e.g. specifications not met)', `/quotes/${b.dataset.disq}/disqualify`);
    if (b.dataset.reinstate) return reasonModal('Reinstate the quotation', 'Reason', `/quotes/${b.dataset.reinstate}/reinstate`);
  };
}

// Prepare the abstract: pick per item or per lot, see who wins, break any tie.
async function abstractForm(r, reload) {
  let basis = 'item';
  const m = modal({
    title: `Abstract of quotations for RFQ ${r.no}`, submitLabel: 'Prepare abstract', wide: true,
    body: html`<div class="grid"><label class="field"><span>Date</span><input type="date" name="date" value="${today() < r.deadline ? r.deadline : today()}" required /></label>
      <label class="field"><span>Award</span><select name="basis"><option value="item">Per item (lowest per item)</option><option value="lot">Per lot (lowest total for all items)</option></select></label></div>
      <div id="cmp"></div>
      <label class="field"><span>Remarks</span><textarea name="remarks" rows="2" maxlength="1000"></textarea></label>
      <p class="muted small">The approving officer approves the award. The BAC members' names come from Finance settings (Signatories).</p>`,
    async onSubmit(f) {
      const v = formData(f);
      const tieBreak = Object.fromEntries([...f.querySelectorAll('[data-tie]')].filter((s) => s.value).map((s) => [s.dataset.tie, s.value]));
      const a = await api.post(`/api/finance/rfqs/${r.id}/abstract`, { date: v.date, basis: v.basis, remarks: v.remarks, tieBreak });
      toast(`Abstract ${a.no} prepared; the approving officer approves the award.`);
      location.hash = `#/abstracts/${a.id}`;
    },
  });
  const show = async () => {
    const c = await api.get(`/api/finance/rfqs/${r.id}/comparison?basis=${basis}`);
    const nm = (id) => r.quotes.find((q) => q.supplierId === id)?.name || '';
    const tie = (key, ids) => html`<select data-tie="${key}" aria-label="Winner by drawing lots"><option value="">Tie: pick the winner (drawing of lots)…</option>${ids.map((id) => option(id, nm(id)))}</select>`;
    m.form.querySelector('#cmp').innerHTML = String(html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Item</th><th class="num">ABC</th><th>Lowest responsive</th><th class="num">Amount</th></tr></thead>
      <tbody>${c.lines.map((l) => html`<tr><td>${l.description}</td>${amt(l.abcAmount)}<td>${l.award ? `${nm(l.award.supplierId)} at ${num(l.award.unitPrice)}` : l.tie.length && basis === 'item' ? tie(String(l.line), l.tie) : basis === 'lot' ? '' : html`<span class="badge gray">No responsive quotation</span>`}</td>${l.award ? amt(l.award.amount) : html`<td></td>`}</tr>`)}</tbody>
      <tfoot><tr><td>Total</td>${amt(c.abcTotal)}<td>${basis === 'lot' ? (c.recommended.length ? nm(c.recommended[0]) : c.lotTie.length ? tie('lot', c.lotTie) : html`<span class="badge gray">No responsive quotation for the lot</span>`) : ''}</td>${amt(c.awardTotal, { strong: true })}</tr></tfoot></table></div>`);
  };
  m.form.querySelector('[name=basis]').addEventListener('change', (e) => {
    basis = e.target.value;
    show();
  });
  await show();
}

// ----- The abstract -----
export async function abstractView(el, params) {
  const a = await api.get(`/api/finance/abstracts/${params.id}`);
  const reload = () => abstractView(el, params);
  const mine = (a.participants || [a.preparedById]).includes(ctx.user.id); // prepared the RFQ or the abstract, or recorded a quotation
  const q = a.quotes;
  const perItem = a.basis === 'item'; // per lot, the winner's column is in bold
  mount(el, html`
    ${pageHead(html`Abstract of quotations ${a.no} ${aoqBadge(a.status)}`, `RFQ ${a.rfq.no} · ${a.rfq.mode} · ${a.basis === 'lot' ? 'award per lot' : 'award per item'} · ${fmtDate(a.date)}`, html`
      ${printLink('aoq', a.id)}
      ${a.status === 'draft' && can('finance.approve') && !mine ? html`<button class="btn primary" id="award">${icon('check', 16)} Approve award</button>` : ''}
      ${a.status === 'awarded' && can('finance.procure') ? a.toOrder.map((t) => html`<a class="btn primary" href="#/pos/new?abstractId=${a.id}&supplierId=${t.supplierId}">${icon('truck', 16)} Prepare PO${a.toOrder.length > 1 ? `: ${t.name}` : ''}</a>`) : ''}
      ${(a.status === 'draft' && (can('finance.procure') || can('finance.approve'))) || (a.status === 'awarded' && can('finance.approve') && !a.pos.some((o) => o.status !== 'cancelled')) ? html`<button class="btn danger ghost" id="cancel">${a.status === 'awarded' ? 'Cancel award' : 'Cancel'}</button>` : ''}`, [['/rfqs', 'Quotations (RFQ)'], [`/rfqs/${a.rfqId}`, `RFQ ${a.rfq.no}`]])}
    ${a.status === 'draft' && mine && can('finance.approve') ? html`<div class="notice info">${icon('flag')}<p>You took part in this canvass (the RFQ, a quotation or the abstract), so someone else approves the award.</p></div>` : ''}
    <section class="card">${infoGrid([
      ['Recommended', html`<strong>${a.recommendedNames.join(', ') || '—'}</strong>`], ['Award', money(a.awardTotal)], ['ABC', money(a.abcTotal)],
      ['Purchase request', html`<a href="#/prs/${a.pr.id}">PR ${a.pr.no}</a> · ${a.pr.purpose}`], ['Sent to', `${a.sentCount} supplier${a.sentCount === 1 ? '' : 's'}${a.rfq.posting ? `, posted (${a.rfq.posting})` : ''}`],
      ['Prepared by', a.preparedBy], a.awardedBy && ['Award approved by', `${a.awardedBy.name} · ${fmtDate(a.awardDate)}`], a.cancelReason && ['Cancelled', `${a.cancelReason} (${a.cancelledBy})`],
    ])}${a.remarks ? html`<p class="muted small">${a.remarks}</p>` : ''}</section>
    ${a.fewSuppliers ? html`<div class="notice bad">${icon('flag')}<p>The RFQ was recorded as sent to fewer than ${MIN} suppliers.</p></div>` : ''}
    <section class="card"><h2>Comparison</h2>
      <div class="table-scroll"><table class="table compact"><thead><tr><th>#</th><th>Description</th><th class="num">Qty</th><th class="num">ABC</th>${q.map((x) => html`<th class="num">${x.name}</th>`)}${perItem ? html`<th>Lowest responsive</th>` : ''}</tr></thead>
        <tbody>${a.lines.map((l, i) => html`<tr><td>${i + 1}</td><td>${l.description}</td><td class="num">${l.qty} ${l.unit}</td>${amt(l.abcAmount)}${q.map((x) => {
          const o = l.offers.find((y) => y.quoteId === x.quoteId);
          const win = l.award?.quoteId === x.quoteId;
          return html`<td class="num">${o ? html`${win ? html`<strong>${num(o.amount)}</strong>` : num(o.amount)}<small>@ ${num(o.unitPrice)}</small>${o.aboveAbc ? html`<span class="badge red">Above ABC</span>` : ''}` : html`<span class="muted">—</span>`}</td>`;
        })}${perItem ? html`<td>${l.award ? l.award.name : html`<span class="badge gray">None</span>`}</td>` : ''}</tr>`)}</tbody>
        <tfoot><tr><td colspan="3">Total</td>${amt(a.abcTotal, { strong: true })}${q.map((x) => html`<td class="num"><strong>${num(x.total)}</strong>${x.rank ? html`<small>Rank ${x.rank}</small>` : ''}${x.aboveAbc ? html`<span class="badge red">Above ABC</span>` : ''}${x.late ? html`<span class="badge amber">Late</span>` : ''}${x.disqualified ? html`<span class="badge gray">Not responsive</span>` : ''}${!x.complete && a.basis === 'lot' ? html`<small>Not every item</small>` : ''}</td>`)}${perItem ? html`<td>${money(a.awardTotal)}</td>` : ''}</tr></tfoot></table></div>
      ${q.some((x) => x.disqualified) ? html`<ul class="muted small">${q.filter((x) => x.disqualified).map((x) => html`<li><strong>${x.name}:</strong> not responsive: ${x.disqualified}</li>`)}</ul>` : ''}</section>
    ${a.pos.length ? html`<section class="card"><h2>Purchase orders</h2><div class="list">${a.pos.map((o) => html`<a class="list-item" href="#/pos/${o.id}"><span class="item-ic">${icon('truck', 16)}</span><span class="grow"><strong>PO ${o.no}</strong><small>${o.supplierName} · ${money(o.total)}</small></span>${badge(o.status, o.status === 'cancelled' ? 'gray' : 'green')}</a>`)}</div></section>` : ''}`);
  el.querySelector('#award')?.addEventListener('click', () => modal({
    title: `Approve the award on abstract ${a.no}`, submitLabel: 'Approve award',
    body: html`<p>Award to <strong>${a.recommendedNames.join(', ')}</strong> for ${money(a.awardTotal)} (ABC ${money(a.abcTotal)}), the lowest calculated responsive quotation${a.basis === 'lot' ? ' for the lot' : 's per item'}.</p><label class="field"><span>Date</span><input type="date" name="date" value="${today()}" required /></label>`,
    async onSubmit(f) {
      await api.post(`/api/finance/abstracts/${a.id}/award`, formData(f));
      toast('Award approved. The supply office prepares the PO.');
      ctx.refreshBadges?.();
      reload();
    },
  }));
  el.querySelector('#cancel')?.addEventListener('click', () => modal({
    title: a.status === 'awarded' ? `Cancel the award on ${a.no}` : `Cancel abstract ${a.no}`, submitLabel: 'Cancel it', cancelLabel: 'Keep it',
    body: html`<label class="field"><span>Reason</span><input name="reason" required maxlength="300" /></label><p class="muted small">The abstract is kept, marked cancelled. The RFQ opens again: correct the quotations and prepare a new abstract, or cancel the RFQ.</p>`,
    async onSubmit(f) {
      await api.post(`/api/finance/abstracts/${a.id}/cancel`, formData(f));
      toast('Cancelled.');
      reload();
    },
  }));
}

// ----- Prints (views/print.js) -----
const long = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
const sig = (k) => fin.settings.signatories[k] || { name: '', title: '' };
const signBox = (label, who = {}, extra = '') => html`<div class="f-sign"><span class="f-label">${label}</span><span class="f-line">${who.name || ''}</span><span class="f-cap">${who.title || 'Printed name and position'}</span>${extra}</div>`;
const head = (title, { no, date, extra = '' }) => html`
  <header class="f-head"><h1>${title}</h1><div class="f-entity"><span>Entity name: <strong>${fin.settings.entity.name}</strong></span></div>
  <div class="f-meta"><span>No.: <strong>${no}</strong></span><span>Date: <strong>${long(date)}</strong></span>${extra}</div></header>`;
export const RFQ_FORMS = {
  async rfq(id) {
    const r = await api.get(`/api/finance/rfqs/${id}`);
    const by = r.signedBy || (sig('bacChair').name ? sig('bacChair') : sig('supply'));
    return html`${head('Request for Quotation', { no: r.no, date: r.date, extra: html`<span>PR no.: <strong>${r.pr.no}</strong></span><span>Mode of procurement: <strong>${r.mode}</strong></span>` })}
      <table class="f-table f-kv"><tbody><tr><th>Company name</th><td></td></tr><tr><th>Address</th><td></td></tr><tr><th>TIN</th><td></td></tr><tr><th>PhilGEPS registration no.</th><td></td></tr></tbody></table>
      <p class="f-small">Please quote your lowest price on the item/s listed below, subject to the terms and conditions stated herein, and submit your quotation duly signed by you or your duly authorized representative not later than <strong>${r.deadlineTime} on ${long(r.deadline)}</strong>${r.place ? html` at the ${r.place}` : ''}.${r.posting ? ` PhilGEPS reference: ${r.posting}.` : ''}</p>
      <table class="f-table"><thead><tr><th>Item no.</th><th>Item and description</th><th class="num">Quantity</th><th>Unit</th><th class="num">ABC per unit</th><th class="num">ABC</th><th class="num">Unit price</th><th class="num">Total price</th></tr></thead>
      <tbody>${r.lines.map((l, i) => html`<tr><td>${i + 1}</td><td>${l.description}</td><td class="num">${l.qty}</td><td>${l.unit}</td><td class="num">${num(l.abcUnit)}</td><td class="num">${num(l.abcAmount)}</td><td></td><td></td></tr>`)}</tbody>
      <tfoot><tr><td colspan="5">Approved budget for the contract (ABC): ${amountInWords(r.abcTotal)}</td><td class="num">${num(r.abcTotal)}</td><td>Total</td><td></td></tr></tfoot></table>
      <table class="f-table f-kv"><tbody><tr><th>Place of delivery</th><td>${r.place}</td></tr><tr><th>Delivery term</th><td>${r.deliveryTerm}</td></tr><tr><th>Payment term</th><td>${r.paymentTerm}</td></tr><tr><th>Price validity</th><td>${r.validity}</td></tr>${r.terms ? html`<tr><th>Other terms</th><td>${r.terms}</td></tr>` : ''}</tbody></table>
      <p class="f-small">Quotations above the approved budget for the contract (ABC), in total or for an item, are not considered. The award is to the lowest calculated responsive quotation (RA 12009 and its IRR).</p>
      <div class="f-signs">${signBox('', by)}<div></div></div>
      <div class="f-box"><p class="f-small">After having carefully read and accepted the terms and conditions, I/we submit our quotation for the item/s at the prices noted above.</p>
        <div class="f-signs">${signBox('', { title: 'Signature over printed name of the supplier or authorized representative' })}${signBox('', { title: 'Date · contact no. · email' })}</div></div>`;
  },
  async aoq(id) {
    const a = await api.get(`/api/finance/abstracts/${id}`);
    const q = a.quotes;
    const bac = a.bac.length ? a.bac : [{ name: '', title: 'BAC Chairperson' }];
    return html`${head('Abstract of Quotations', { no: a.no, date: a.date, extra: html`<span>RFQ no.: <strong>${a.rfq.no}</strong></span><span>PR no.: <strong>${a.pr.no}</strong></span><span>Mode: <strong>${a.rfq.mode}</strong></span>` })}
      <p class="f-small">Purpose: ${a.pr.purpose}. Quotations due ${long(a.rfq.deadline)} ${a.rfq.deadlineTime}. RFQ sent to ${a.sentCount} supplier${a.sentCount === 1 ? '' : 's'}${a.rfq.posting ? `; posted on PhilGEPS (${a.rfq.posting})` : ''}. Award ${a.basis === 'lot' ? 'per lot' : 'per item'}.</p>
      <table class="f-table"><thead><tr><th>Item</th><th class="num">Qty</th><th>Unit</th><th>Description</th><th class="num">ABC</th>${q.map((x) => html`<th class="num">${x.name}</th>`)}</tr></thead>
      <tbody>${a.lines.map((l, i) => html`<tr><td>${i + 1}</td><td class="num">${l.qty}</td><td>${l.unit}</td><td>${l.description}</td><td class="num">${num(l.abcAmount)}</td>${q.map((x) => {
        const o = l.offers.find((y) => y.quoteId === x.quoteId);
        return html`<td class="num">${o ? html`${num(o.amount)}<br /><span class="f-small">@ ${num(o.unitPrice)}${o.aboveAbc ? ' (above ABC)' : ''}${l.award?.quoteId === x.quoteId ? ' ★' : ''}</span>` : '—'}</td>`;
      })}</tr>`)}</tbody>
      <tfoot><tr><td colspan="4">Total</td><td class="num">${num(a.abcTotal)}</td>${q.map((x) => html`<td class="num">${num(x.total)}</td>`)}</tr>
      <tr><td colspan="5">Remarks</td>${q.map((x) => html`<td class="f-small">${[x.rank && `Rank ${x.rank}`, x.late && 'Late', x.disqualified && `Not responsive: ${x.disqualified}`, x.aboveAbc && 'Above the ABC'].filter(Boolean).join('; ')}</td>`)}</tr></tfoot></table>
      <p class="f-small">★ lowest calculated responsive quotation${a.basis === 'lot' ? ' for the lot' : ' for the item'}.</p>
      <p><strong>Recommendation:</strong> award to ${a.lines.every((l) => l.award) && a.recommended.length === 1 ? html`<strong>${a.recommendedNames[0]}</strong>` : html`${a.recommended.map((id, k) => html`<strong>${a.recommendedNames[k]}</strong> (item${a.lines.filter((l) => l.award?.supplierId === id).length > 1 ? 's' : ''} ${a.lines.filter((l) => l.award?.supplierId === id).map((l) => l.line + 1).join(', ')})${k < a.recommended.length - 1 ? '; ' : ''}`)}`} for a total of ₱${num(a.awardTotal)} (${amountInWords(a.awardTotal)}).${a.failed?.length ? ` No responsive quotation for item${a.failed.length > 1 ? 's' : ''} ${a.failed.map((n) => n + 1).join(', ')}.` : ''}</p>
      ${a.remarks ? html`<p class="f-small">${a.remarks}</p>` : ''}
      <div class="f-signs ${bac.length > 2 ? 'four' : ''}">${bac.map((m) => signBox('', m))}</div>
      <div class="f-signs">${signBox('Prepared by:', { name: a.preparedBy, title: 'BAC Secretariat' })}${signBox('Approved:', a.awardedBy || sig('head'), a.awardDate ? html`<span class="f-cap">Date: ${long(a.awardDate)}</span>` : '')}</div>`;
  },
};
export const RFQ_BACK = { rfq: (id) => [`/rfqs/${id}`, 'Request for quotation'], aoq: (id) => [`/abstracts/${id}`, 'Abstract of quotations'] };

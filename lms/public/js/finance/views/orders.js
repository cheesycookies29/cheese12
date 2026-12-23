// Orders of payment (server/fees.js): the registrar makes one from a student's assessment; it waits
// here, by campus, until the cashier receives the payment and issues the official receipt from it
// (Finance's own receipt, from the cashier's booklet, posted to each fee line's revenue item). The
// payment goes back to Academic, where it can make the registration officially enrolled.
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, badge, downloadFile, toCsv } from '../../ui.js';
import { today as localDate } from '../../ui.js';
import { ORDER_STATUS, ORDER_KIND, peso, otherFundText } from '/shared/fees.js';
import { can, clickableRows, infoGrid } from '../state.js';

const orderBadge = (s) => badge(ORDER_STATUS[s] || s, ORDER_KIND[s] || 'gray');
const TABS = [['open', 'To be paid'], ['paid', 'Paid'], ['cancelled', 'Cancelled'], ['all', 'All']];

export async function ordersView(el, _p, query) {
  const status = TABS.some(([k]) => k === query.status) ? query.status : 'open';
  const d = await api.get(`/api/finance/orders-of-payment?${new URLSearchParams({ status, q: query.q || '' })}`);
  mount(el, html`
    ${pageHead('Orders of payment', `${d.campusName} · from students' assessments and document requests in Academic. Receive the payment and issue the official receipt here.`, html`<button class="btn" id="csv">${icon('download', 16)} CSV</button>`)}
    <nav class="tabs">${TABS.map(([k, l]) => html`<a href="#/orders?status=${k}" class="${k === status ? 'active' : ''}">${l}</a>`)}</nav>
    <form class="toolbar" id="f"><input type="hidden" name="status" value="${status}" /><input type="search" name="q" value="${query.q || ''}" placeholder="Order no., student name or number" aria-label="Search by order no., student name or number" /><button class="btn">Show</button></form>
    ${d.rows.length ? html`<div class="card" id="list"><div class="table-scroll"><table class="table clickable"><thead><tr><th>Order of payment</th><th>Student</th><th>For</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th>${can('finance.collect') ? html`<th></th>` : ''}</tr></thead>
      <tbody>${d.rows.map((o) => html`<tr data-href="/orders/${o.id}"><td><strong>${o.no}</strong><small>${fmtDate(o.createdAt.slice(0, 10))}</small></td><td>${o.student.name}<small>${o.student.studentNo} · ${o.student.program} ${o.student.yearLevel}</small></td><td>${o.kind === 'document' ? html`Document request<small>${o.requestRef}</small>` : html`Assessment<small>${o.termName}</small>`}</td>
        <td class="num">${peso(o.total)}</td><td class="num">${peso(o.paid)}</td><td class="num"><strong>${peso(o.balance)}</strong></td><td>${orderBadge(o.status)}</td>
        ${can('finance.collect') ? html`<td>${['open', 'partial'].includes(o.status) ? html`<button class="btn sm primary" data-pay="${o.id}">Receive payment</button>` : ''}</td>` : ''}</tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('receipt', 40)}<h2>${status === 'open' ? 'Nothing to be paid' : 'None'}</h2><p>The registrar makes an order of payment from a student's assessment, and each document request with a fee gets one; it appears here for the cashier.</p></div>`}
    ${!can('finance.collect') ? html`<p class="muted small">Only a collecting officer (the cashier) receives payments.</p>` : ''}`);
  el.querySelector('#list') && clickableRows(el.querySelector('#list'));
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/orders?${new URLSearchParams(formData(e.target))}`;
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-pay]');
    if (b) receivePayment(d.rows.find((o) => o.id === b.dataset.pay), () => ordersView(el, _p, query));
  };
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`orders-of-payment-${status}.csv`, toCsv([['Order of payment', 'Date', 'Student No', 'Name', 'Program', 'Year', 'For', 'Amount', 'Paid', 'Balance', 'Status', 'Official receipts'],
    ...d.rows.map((o) => [o.no, o.createdAt.slice(0, 10), o.student.studentNo, o.student.name, o.student.program, o.student.yearLevel, o.kind === 'document' ? `Document request ${o.requestRef}` : `Assessment, ${o.termName}`, o.total.toFixed(2), o.paid.toFixed(2), o.balance.toFixed(2), ORDER_STATUS[o.status], o.payments.map((p) => p.no).join(' ')])])));
}

export async function orderView(el, params) {
  const o = await api.get(`/api/finance/orders-of-payment/${params.id}`);
  mount(el, html`
    ${pageHead(html`${o.no} ${orderBadge(o.status)}`, `${o.student.name} · ${o.student.studentNo} · ${o.kind === 'document' ? `Document request ${o.requestRef}` : o.termName}`, html`${can('finance.collect') && ['open', 'partial'].includes(o.status) ? html`<button class="btn primary" id="pay">${icon('receipt', 16)} Receive payment</button>` : ''}<button class="btn" data-window-print>${icon('file', 16)} Print</button>`, ['/orders', 'Orders of payment'])}
    <section class="card">${infoGrid([['Student', `${o.student.name} (${o.student.studentNo})`], ['Program', `${o.student.program} ${o.student.yearLevel}`], o.kind === 'document' ? ['For', `Document request ${o.requestRef}: it is paid once the O.R. is issued, and the registrar prepares it`] : ['Term', o.termName], ['Campus', o.campusName], ['Made', `${fmtDate(o.createdAt.slice(0, 10))} · ${o.createdBy}`], o.cancelledAt && ['Cancelled', `${fmtDate(o.cancelledAt.slice(0, 10))} · ${o.cancelledBy}: ${o.cancelReason}`]])}</section>
    <section class="card"><div class="card-head"><h2>${icon('table')} Particulars</h2><span class="muted small">${o.kind === 'document' ? 'The document fee' : 'Fees net of free higher education and scholarships'}</span></div>
      <div class="table-scroll"><table class="table compact"><thead><tr><th>Fee</th><th>Account</th><th>Fund</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead>
        <tbody>${o.lines.map((l) => html`<tr><td>${l.label}</td><td>${l.code}</td><td>${l.fund}</td><td class="num">${peso(l.amount)}</td><td class="num">${peso(l.paid)}</td><td class="num">${peso(l.balance)}</td></tr>`)}</tbody>
        <tfoot><tr><td colspan="3"><strong>Amount due</strong></td><td class="num"><strong>${peso(o.total)}</strong></td><td class="num">${peso(o.paid)}</td><td class="num"><strong>${peso(o.balance)}</strong></td></tr></tfoot></table></div>
      ${o.otherFund?.length ? html`<p class="small">${otherFundText(o.otherFund)}. It is counted here so the student does not pay twice; the accounting office transfers it between the funds.</p>` : ''}</section>
    <section class="card"><div class="card-head"><h2>${icon('receipt')} Official receipts</h2></div>
      ${o.payments.length ? html`<table class="table compact"><thead><tr><th>O.R. no.</th><th>Date</th><th>By</th><th class="num">Amount</th><th>Status</th><th></th></tr></thead>
        <tbody>${o.payments.map((p) => html`<tr><td><strong>${p.no}</strong></td><td>${fmtDate(p.date)}</td><td>${p.by}</td><td class="num">${peso(p.amount)}</td><td>${p.status === 'issued' ? badge('Issued', 'green') : badge('Cancelled', 'gray')}</td><td><a class="btn sm" href="#/print/or/${p.receiptId}">${icon('file', 14)} Print</a></td></tr>`)}</tbody></table>` : html`<p class="muted">None yet.</p>`}
      <p class="muted small">A receipt is cancelled under Official receipts, as any other; the payment then no longer counts.</p></section>`);
  el.querySelector('#pay')?.addEventListener('click', () => receivePayment(o, () => orderView(el, params)));
}

function receivePayment(o, done) {
  const funds = [...new Set(o.lines.filter((l) => l.balance > 0).map((l) => l.fund || '05'))];
  const dueIn = (fund) => o.lines.filter((l) => (l.fund || '05') === fund).reduce((a, l) => a + Math.round(l.balance * 100), 0) / 100;
  const m = modal({
    title: `Receive payment: ${o.no}`, subtitle: `${o.student.name} · balance ${peso(o.balance)}`, submitLabel: 'Issue O.R.',
    body: html`<div class="grid two">
      ${funds.length > 1 ? html`<label class="field span-2"><span>Fund cluster (one receipt per fund)</span><select name="fund">${funds.map((f) => option(f, `Fund ${f} · ${peso(dueIn(f))} due`))}</select></label>` : html`<input type="hidden" name="fund" value="${funds[0] || '05'}" />`}
      <label class="field"><span>Amount received</span><input type="number" name="amount" min="0.01" step="0.01" value="${dueIn(funds[0] || '05')}" required /></label>
      <label class="field"><span>Date</span><input type="date" name="date" value="${localDate()}" max="${localDate()}" /></label>
      <label class="field"><span>Mode</span><select name="mode">${option('cash', 'Cash')}${option('check', 'Check')}${option('online', 'Online / bank transfer')}</select></label>
      <label class="field check-only" hidden><span>Check no.</span><input name="checkNo" /></label><label class="field check-only" hidden><span>Bank</span><input name="bank" /></label>
      <label class="field span-2"><span>Payor name (as printed)</span><input name="payorName" value="${o.student.name}" /></label>
    </div><p class="muted small">The receipt comes from your O.R. booklet for the fund. Its lines are the order's fees, credited to their revenue items; a smaller amount pays the lines in order.</p>`,
    async onSubmit(form) {
      const r = await api.post(`/api/finance/orders-of-payment/${o.id}/receipt`, formData(form));
      toast(`O.R. ${r.receipt.no} issued: ${peso(r.receipt.total)}.`);
      location.hash = `#/print/or/${r.receipt.id}`;
      done?.();
    },
  });
  m.form.mode.addEventListener('change', () => m.form.querySelectorAll('.check-only').forEach((x) => (x.hidden = m.form.mode.value !== 'check')));
  m.form.fund.addEventListener('change', () => (m.form.amount.value = dueIn(m.form.fund.value)));
}

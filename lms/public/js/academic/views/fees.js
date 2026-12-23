// Fees in Academic (server/fees.js): a student's registration for a term (the record's Fees tab:
// assessment, free higher education, scholarships, orders of payment, officially enrolled), the
// Assessments list of the campus, and Scholarships with the import of UniFAST's validation file.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, toast, modal, option, formData, badge, fmtDate, timeAgo, confirmDialog, downloadFile, toCsv } from '../../ui.js';
import { FEE_KINDS, REGISTRATION_STATUS, REGISTRATION_KIND, ORDER_STATUS, ORDER_KIND, UNIFAST_COLUMNS, UNIFAST_RESULT, UNIFAST_LIMITS, peso, otherFundText } from '/shared/fees.js';
import { yearLabel } from '/shared/academic.js';
import { can, clickableRows } from '../state.js';

export const registrationBadge = (status, quiet = false) => (quiet
  ? html`<span class="badge quiet ${REGISTRATION_KIND[status] || 'gray'}" title="Registration for the term">${REGISTRATION_STATUS[status] || status}</span>`
  : badge(REGISTRATION_STATUS[status] || status, REGISTRATION_KIND[status] || 'gray'));
export const orderBadge = (status) => badge(ORDER_STATUS[status] || status, ORDER_KIND[status] || 'gray');
const RESULT = { pass: ['Met', 'green'], fail: ['Not met', 'red'], unknown: ['Not known', 'amber'] };
const unifastBadge = (u) => (u ? badge(`UniFAST: ${UNIFAST_RESULT[u.result || u] || u.result || u}`, (u.result || u) === 'validated' ? 'green' : (u.result || u) === 'not-validated' ? 'red' : 'amber') : '');

// The assessment: each fee line, then the deductions in order and the net payable.
export function assessmentTable(a, { paid = null, balance = null } = {}) {
  if (!a) return '';
  // Two columns (the basis under each fee), so it reads the same on a phone: no stacked cards.
  return html`<table class="table compact assessment no-stack">
    <thead><tr><th>Fee</th><th class="num">Amount</th></tr></thead>
    <tbody>${a.lines.map((l) => html`<tr><td>${l.label}${l.fhe ? html` <span class="badge green" title="Covered by free higher education">FHE</span>` : ''}<small>${l.basis}</small></td><td class="num">${peso(l.amount)}</td></tr>`)}</tbody>
    <tfoot>
      <tr class="total"><td><strong>Total assessment</strong></td><td class="num"><strong>${peso(a.gross)}</strong></td></tr>
      <tr class="less"><td>Less: Free Higher Education (RA 10931)</td><td class="num">${a.fhe.amount ? `(${peso(a.fhe.amount)})` : peso(0)}</td></tr>
      ${a.grants.map((g) => html`<tr class="less"><td>Less: ${g.label}</td><td class="num">(${peso(g.amount)})</td></tr>`)}
      <tr class="net"><td><strong>Net payable</strong></td><td class="num"><strong>${peso(a.net)}</strong></td></tr>
      ${paid != null && a.net > 0 ? html`<tr><td>Paid</td><td class="num">${peso(paid)}</td></tr><tr><td><strong>Balance</strong></td><td class="num"><strong>${peso(balance)}</strong></td></tr>` : ''}
    </tfoot></table>`;
}

export function ordersTable(orders, { cancel = false } = {}) {
  if (!orders.length) return html`<p class="muted">No order of payment.</p>`;
  return html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Order of payment</th><th class="num">Amount</th><th class="num">Paid</th><th>Status</th><th>Official receipts</th>${cancel ? html`<th></th>` : ''}</tr></thead>
    <tbody>${orders.map((o) => html`<tr><td><strong>${o.no}</strong><small>${fmtDate(o.createdAt.slice(0, 10))} · ${o.createdBy}</small></td><td class="num">${peso(o.total)}</td><td class="num">${peso(o.paid)}</td>
      <td>${orderBadge(o.status)}${o.cancelReason ? html`<small>${o.cancelReason}</small>` : ''}${cancel && o.otherFund?.length ? html`<small>${otherFundText(o.otherFund)}</small>` : ''}</td>
      <td>${o.payments.length ? o.payments.map((p) => html`<div>O.R. ${p.no} · ${fmtDate(p.date)} · ${peso(p.amount)}${p.status !== 'issued' ? html` ${badge('Cancelled', 'gray')}` : ''}</div>`) : html`<span class="muted">—</span>`}</td>
      ${cancel ? html`<td>${['open'].includes(o.status) ? html`<button class="btn sm danger ghost" data-cancel-order="${o.id}">Cancel</button>` : ''}</td>` : ''}</tr>`)}</tbody></table></div>`;
}

// ----- The student record's Fees tab -----
export async function feesTab(body, studentId, query, reload) {
  const termId = query.termId || ctx.info.currentTermId || '';
  let f;
  try {
    f = await api.get(`/api/academic/students/${studentId}/fees?termId=${encodeURIComponent(termId)}`);
  } catch (err) {
    return mount(body, html`<div class="notice warn">${icon('flag')}<p>${err.message}</p></div>`);
  }
  const edit = can('academic.records');
  const a = f.assessment;
  const fhe = f.fhe;
  const open = f.orders.find((o) => ['open', 'partial'].includes(o.status));
  const call = async (method, path, payload, msg) => {
    try {
      await api[method](path, { termId: f.termId, ...payload });
      toast(msg);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  mount(body, html`
    <div class="toolbar"><label class="inline">Term <select id="fee-term">${f.terms.map((t) => option(t.id, t.name, t.id === f.termId))}</select></label><span class="spacer"></span>
      ${edit ? html`<button class="btn ${a && !f.stale ? '' : 'primary'}" id="assess" ${f.load.subjects.length ? '' : 'disabled'}>${icon('coins', 16)} ${a ? 'Re-assess' : 'Assess'}</button>
        ${a && a.net > 0 && !open && !f.stale && f.balance > 0 ? html`<button class="btn primary" id="order" ${f.orderBlocked ? 'disabled title="Free higher education is not decided yet"' : ''}>${icon('receipt', 16)} Order of payment</button>` : ''}
        ${a && f.status !== 'enrolled' ? html`<button class="btn" id="official">Officially enroll…</button>` : ''}` : ''}
    </div>
    <div class="stats small">
      <div><small>Registration</small><strong>${registrationBadge(f.status)}</strong>${f.official ? html`<span class="muted small">${f.official.viaLabel} · ${fmtDate(f.official.at.slice(0, 10))}</span>` : ''}</div>
      <div><small>Load</small><strong>${f.load.units} units</strong><span class="muted small">${f.load.lecUnits} lecture · ${f.load.labUnits} laboratory</span></div>
      <div><small>Net payable</small><strong>${a ? peso(a.net) : '—'}</strong><span class="muted small">${a ? `assessment ${a.seq}, ${fmtDate(a.createdAt.slice(0, 10))}` : 'not assessed'}</span></div>
      <div><small>Paid</small><strong>${peso(f.paid)}</strong><span class="muted small">${f.balance ? `balance ${peso(f.balance)}` : a ? 'nothing due' : ''}</span></div>
    </div>
    ${f.official?.reason ? html`<div class="notice info">${icon('check')}<p><strong>Officially enrolled by the registrar before payment:</strong> ${f.official.reason} (${f.official.by})</p></div>` : ''}
    ${f.orderBlocked && a && a.net > 0 && !open ? html`<div class="notice warn">${icon('cap')}<p><strong>No order of payment yet:</strong> ${f.orderBlocked}</p></div>` : ''}
    ${!f.student.program ? html`<div class="notice warn">${icon('flag')}<p><strong>No program:</strong> set it under <a href="#/students/${studentId}?tab=profile">Profile → Program</a> before assessing; the fee schedule and free higher education depend on it.</p></div>` : ''}
    ${f.stale ? html`<div class="notice warn">${icon('flag')}<p><strong>The assessment is out of date:</strong> the subjects, the fee schedule, free higher education or the scholarships changed since. Re-assess to update it (the old one is kept).</p></div>` : ''}
    ${!f.schedule && f.load.subjects.length ? html`<div class="notice warn">${icon('table')}<p><strong>No approved fee schedule fits</strong> ${f.student.program || 'this student'}, ${yearLabel(f.student.yearLevel).toLowerCase()}, in ${f.termName}. <a href="#/fees">Fee schedules</a></p></div>` : ''}
    ${!f.load.subjects.length ? html`<div class="notice">${icon('calendar')}<p>Not enlisted in ${f.termName}: no enrolled subjects. Enroll the student in sections first (Admin panel → Enrollment).</p></div>` : ''}
    <div class="cols">
      <section class="card">
        <div class="card-head"><h2>${icon('coins')} Assessment</h2>${f.schedule ? html`<a href="#/fees/${f.schedule.id}" class="small">${f.schedule.scope}${f.schedule.version > 1 ? ` · v${f.schedule.version}` : ''}</a>` : ''}</div>
        ${a ? assessmentTable(a, { paid: f.paid, balance: f.balance }) : html`<p class="muted">Not assessed yet. ${f.load.subjects.length ? 'Assess computes the fees from the subjects and the approved fee schedule, and keeps them as they are.' : ''}</p>`}
        ${f.load.subjects.length ? html`<h3 class="sub-h">Subjects</h3><table class="table compact"><thead><tr><th>Subject</th><th class="num">Lecture</th><th class="num">Laboratory</th></tr></thead>
          <tbody>${f.load.subjects.map((s) => html`<tr><td><strong>${s.code}</strong><small>${s.title}</small></td><td class="num">${s.lecUnits}</td><td class="num">${s.labUnits || ''}</td></tr>`)}</tbody></table>` : ''}
      </section>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${icon('cap')} Free higher education</h2>${badge(fhe.eligible ? 'Eligible' : fhe.basis === 'review' ? 'Needs review' : 'Not eligible', fhe.eligible ? 'green' : fhe.basis === 'review' ? 'amber' : 'gray')}</div>
          <p class="small"><strong>${fhe.basisLabel}</strong>${fhe.by ? html` · ${fhe.by}, ${timeAgo(fhe.at)}` : ''}${fhe.reason ? html`<br /><em>${fhe.reason}</em>` : ''} ${unifastBadge(fhe.unifast)}</p>
          <table class="table compact"><tbody>${fhe.evaluation.rules.map((r) => html`<tr><td>${r.label}<small>${r.detail}</small></td><td>${badge(...RESULT[r.result])}</td></tr>`)}</tbody></table>
          <p class="muted small">The rules are defaults, to confirm against RA 10931 and the school's policy (Fee schedules → Rules). A change here needs a re-assessment.</p>
          ${edit ? html`<div class="actions">
            ${fhe.evaluation.eligible != null && fhe.basis !== 'confirmed' ? html`<button class="btn sm primary" id="fhe-confirm">Confirm</button>` : ''}
            <button class="btn sm" id="fhe-decide">Decide…</button>
            ${fhe.decision ? html`<button class="btn sm ghost" id="fhe-clear">Back to the rules</button>` : ''}
            ${f.settings.disqualifications.length ? html`<button class="btn sm ghost" id="fhe-disq">Disqualification…</button>` : ''}
          </div>` : ''}
        </section>
        <section class="card">
          <div class="card-head"><h2>${icon('sparkle')} Scholarships and grants</h2>${edit ? html`<button class="btn sm" id="grant">${icon('plus', 14)} Add</button>` : ''}</div>
          ${f.grants.length ? html`<div class="list">${f.grants.map((g) => html`<div class="list-item"><span class="grow"><strong>${g.typeLabel}</strong>${g.status !== 'active' ? html` ${badge('Removed', 'gray')}` : ''} ${unifastBadge(g.unifast)}
            <small>${g.mode === 'percent' ? `${g.value}%` : peso(g.value)} of ${g.covers.length ? g.covers.map((k) => FEE_KINDS.find((x) => x.id === k)?.short.toLowerCase()).join(', ') : 'every fee'}, after free higher education${g.sponsor ? ` · ${g.sponsor}` : ''}${g.reference ? ` · ${g.reference}` : ''}${g.removeReason ? ` · removed: ${g.removeReason}` : ''}</small></span>
            ${edit && g.status === 'active' ? html`<button class="btn sm danger ghost" data-remove-grant="${g.id}">Remove</button>` : ''}</div>`)}</div>` : html`<p class="muted">None this term.</p>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>${icon('receipt')} Orders of payment</h2></div>
          ${ordersTable(f.orders, { cancel: edit })}
          <p class="muted small">The cashier receives the payment (Finance → Orders of payment) and issues the official receipt; ${f.rule.enrollRule === 'downpayment' ? `a down payment of ${f.rule.downPaymentPercent}%` : 'payment in full'} makes the registration officially enrolled.</p>
        </section>
      </div>
    </div>
    ${f.history.length > 1 || f.registrationHistory.length ? html`<section class="card"><div class="card-head"><h2>${icon('clock')} History</h2></div>
      ${f.history.length > 1 ? html`<table class="table compact"><thead><tr><th>Assessment</th><th>Schedule</th><th class="num">Total</th><th class="num">FHE</th><th class="num">Grants</th><th class="num">Net</th><th>Status</th></tr></thead>
        <tbody>${f.history.map((h) => html`<tr><td>${h.seq}<small>${new Date(h.createdAt).toLocaleString('en-PH')} · ${h.createdBy}</small></td><td>${h.schedule.scope}${h.schedule.version > 1 ? ` v${h.schedule.version}` : ''}</td><td class="num">${peso(h.gross)}</td><td class="num">${peso(h.fhe)}</td><td class="num">${peso(h.grants)}</td><td class="num">${peso(h.net)}</td><td>${h.status === 'current' ? badge('Current', 'green') : badge('Superseded', 'gray')}</td></tr>`)}</tbody></table>` : ''}
      ${f.registrationHistory.length ? html`<div class="list">${[...f.registrationHistory].reverse().map((h) => html`<div class="list-item"><span class="item-ic">${icon('edit', 16)}</span><span class="grow"><strong>${h.note}</strong><small>${h.by} · ${new Date(h.at).toLocaleString('en-PH')}</small></span></div>`)}</div>` : ''}
    </section>` : ''}`);

  body.querySelector('#fee-term').addEventListener('change', (e) => (location.hash = `#/students/${studentId}?tab=fees&termId=${e.target.value}`));
  body.querySelector('#assess')?.addEventListener('click', () => call('post', `/api/academic/students/${studentId}/assess`, {}, a ? 'Re-assessed. The earlier assessment is kept.' : 'Assessed.'));
  body.querySelector('#order')?.addEventListener('click', async () => {
    if (await confirmDialog(`Make an order of payment for ${peso(f.balance)}? The student pays it at the cashier.`, { confirmLabel: 'Make it', danger: false, title: 'Order of payment' })) call('post', `/api/academic/students/${studentId}/orders`, {}, 'Order of payment made. It is in the cashier\'s queue.');
  });
  body.querySelector('#official')?.addEventListener('click', () => modal({
    title: 'Officially enroll before payment', submitLabel: 'Officially enroll',
    body: html`<p class="muted small">An exception to the rule (${f.rule.enrollRule === 'downpayment' ? `a down payment of ${f.rule.downPaymentPercent}%` : 'paid in full'}): the reason is kept on the record.</p><label class="field"><span>Reason</span><textarea name="reason" rows="3" required placeholder="e.g. Promissory note approved by the Vice President for Academic Affairs"></textarea></label>`,
    onSubmit: (form) => call('post', `/api/academic/students/${studentId}/official`, formData(form), 'Officially enrolled.'),
  }));
  body.querySelector('#fhe-confirm')?.addEventListener('click', () => call('put', `/api/academic/students/${studentId}/fhe`, { action: 'confirm' }, 'Confirmed.'));
  body.querySelector('#fhe-clear')?.addEventListener('click', () => call('put', `/api/academic/students/${studentId}/fhe`, { action: 'clear' }, 'ATLAS decides from the rules again.'));
  body.querySelector('#fhe-decide')?.addEventListener('click', () => modal({
    title: 'Free higher education: your decision', submitLabel: 'Save the decision',
    body: html`<label class="field"><span>Decision</span><select name="eligible">${option('true', 'Eligible', !fhe.eligible)}${option('false', 'Not eligible', fhe.eligible)}</select></label>
      <label class="field"><span>Reason</span><textarea name="reason" rows="3" required placeholder="e.g. PSA birth certificate shows Filipino citizenship; the record had none"></textarea><span class="hint">Kept on the record with your name. To confirm ATLAS's own result, use Confirm instead.</span></label>`,
    onSubmit: (form) => call('put', `/api/academic/students/${studentId}/fhe`, { action: 'override', ...formData(form) }, 'Decision saved.'),
  }));
  body.querySelector('#fhe-disq')?.addEventListener('click', () => modal({
    title: 'Disqualification', submitLabel: 'Save',
    body: html`<p class="muted small">Mark what applies to this student this term (the rule "Not disqualified").</p>${f.settings.disqualifications.map((d, i) => html`<label class="check-row"><input type="checkbox" name="d${i}" ${fhe.disqualifications.includes(d) ? 'checked' : ''} /><span>${d}</span></label>`)}`,
    onSubmit: (form) => call('put', `/api/academic/students/${studentId}/fhe`, { disqualifications: f.settings.disqualifications.filter((_, i) => form[`d${i}`].checked) }, 'Saved.'),
  }));
  body.querySelector('#grant')?.addEventListener('click', () => modal({
    title: 'Add a scholarship or grant', submitLabel: 'Add',
    body: html`<div class="grid two">
      <label class="field span-2"><span>Kind</span><select name="type">${f.settings.grantTypes.map((t) => option(t.id, t.label))}</select></label>
      <label class="field"><span>Sponsor (optional)</span><input name="sponsor" placeholder="e.g. CHED-UniFAST, Municipality of Pili" /></label>
      <label class="field"><span>Reference no. (optional)</span><input name="reference" /></label>
      <label class="field"><span>It gives</span><select name="mode">${option('amount', 'An amount (₱)')}${option('percent', 'A percentage')}</select></label>
      <label class="field"><span>Amount or percentage</span><input name="value" type="number" min="0.01" step="0.01" required /></label>
    </div>
    <fieldset class="field"><legend>Fee lines it covers (none ticked: every line)</legend>${FEE_KINDS.map((k) => html`<label class="check-row"><input type="checkbox" name="cover-${k.id}" /><span>${k.short}</span></label>`)}</fieldset>
    <p class="muted small">Applied after free higher education, in the order added; it never takes the net payable below zero. Re-assess afterwards.</p>`,
    onSubmit: (form) => {
      const v = formData(form);
      return call('post', `/api/academic/students/${studentId}/grants`, { type: v.type, sponsor: v.sponsor, reference: v.reference, mode: v.mode, value: v.value, covers: FEE_KINDS.filter((k) => form[`cover-${k.id}`].checked).map((k) => k.id) }, 'Added. Re-assess to apply it.');
    },
  }));
  body.onclick = (e) => {
    const g = e.target.closest('[data-remove-grant]');
    const o = e.target.closest('[data-cancel-order]');
    if (g) {
      modal({ title: 'Remove the scholarship', submitLabel: 'Remove', body: html`<label class="field"><span>Reason</span><input name="reason" required /></label>`, onSubmit: (form) => call('post', `/api/academic/grants/${g.dataset.removeGrant}/remove`, formData(form), 'Removed. Re-assess to update the assessment.') });
    }
    if (o) {
      modal({ title: 'Cancel the order of payment', submitLabel: 'Cancel it', cancelLabel: 'Keep it', body: html`<label class="field"><span>Reason</span><input name="reason" required /></label>`, onSubmit: (form) => call('post', `/api/academic/orders/${o.dataset.cancelOrder}/cancel`, formData(form), 'Cancelled.') });
    }
  };
}

// ----- Assessments: every student of the campus with their registration for the term -----
const VIEWS = [['', 'All'], ['enlisted', 'Not assessed'], ['assessed', 'Assessed'], ['enrolled', 'Officially enrolled'], ['stale', 'Out of date'], ['fhe-review', 'FHE to review'], ['balance', 'With a balance']];
export async function assessmentsView(el, _params, query) {
  const programs = await api.get('/api/academic/programs');
  const terms = (await api.get('/api/academic/grade-sheets')).terms;
  const state = { termId: query.termId || ctx.info.currentTermId || '', status: query.status || '', programId: query.programId || '', q: query.q || '' };
  const d = await api.get(`/api/academic/assessments?${new URLSearchParams(Object.entries(state).filter(([, v]) => v))}`);
  const go = (extra) => (location.hash = `#/assessments?${new URLSearchParams(Object.entries({ ...state, ...extra }).filter(([, v]) => v))}`);
  const c = d.counts;
  mount(el, html`
    ${pageHead('Assessments', `${ctx.info.campusName || ''} · ${d.termName}: enlisted → assessed → officially enrolled.`, html`${can('academic.records') ? html`<button class="btn primary" id="bulk" ${c.enlisted + c.stale ? '' : 'disabled'}>${icon('coins', 16)} Assess all not yet assessed (${c.enlisted + c.stale})</button><button class="btn" id="bulk-orders" ${c.toBill ? '' : 'disabled'}>${icon('receipt', 16)} Orders of payment (${c.toBill || 0})</button>` : ''}<button class="btn" id="csv">${icon('download', 16)} CSV</button>`)}
    <div id="bulk-report"></div>
    <div class="stats small">
      <div><small>Not assessed</small><strong>${c.enlisted}</strong></div><div><small>Assessed</small><strong>${c.assessed}</strong></div>
      <div><small>Officially enrolled</small><strong>${c.enrolled}</strong></div><div><small>Out of date</small><strong>${c.stale}</strong></div><div><small>FHE to review</small><strong>${c.review}</strong></div>
    </div>
    ${!d.schedules ? html`<div class="notice warn">${icon('table')}<p>No approved fee schedule for ${d.termName} at this campus yet: assessments need one. <a href="#/fees">Fee schedules</a></p></div>` : ''}
    <div class="toolbar">
      <label class="inline">Term <select id="f-term">${terms.map((t) => option(t.id, t.name, t.id === state.termId))}</select></label>
      <select id="f-status" aria-label="Show">${VIEWS.map(([v, l]) => option(v, l, v === state.status))}</select>
      <select id="f-program" aria-label="Program">${option('', 'All programs')}${programs.map((p) => option(p.id, p.code, p.id === state.programId))}</select>
      <input type="search" id="f-q" aria-label="Search name or student no." placeholder="Name or student no." value="${state.q}" />
    </div>
    <div class="card" id="list">${d.rows.length ? html`<div class="table-scroll"><table class="table clickable compact">
      <thead><tr><th>Student</th><th>Program</th><th>Registration</th><th>Free higher education</th><th class="num">Total</th><th class="num">Net payable</th><th class="num">Paid</th><th>Order of payment</th></tr></thead>
      <tbody>${d.rows.map((r) => html`<tr data-href="#/students/${r.studentId}?tab=fees&termId=${d.termId}">
        <td><strong>${r.name}</strong><small>${r.studentNo}</small></td><td>${r.program}<small>${yearLabel(r.yearLevel)}</small></td>
        <td>${registrationBadge(r.status)}${r.stale ? html`<small class="warn-text">Out of date</small>` : ''}</td>
        <td>${!r.fheDecided ? badge('To review', 'amber') : r.fheEligible ? badge('Eligible', 'green') : badge('Not eligible', 'gray')}</td>
        <td class="num">${r.gross != null ? peso(r.gross) : '—'}</td><td class="num">${r.net != null ? html`<strong>${peso(r.net)}</strong>` : '—'}</td><td class="num">${r.paid ? peso(r.paid) : '—'}</td>
        <td>${r.order ? html`${r.order.no}<small>${ORDER_STATUS[r.order.status]}</small>` : html`<span class="muted">—</span>`}</td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">No students match.</p>`}</div>`);
  clickableRows(el.querySelector('#list'));
  el.querySelector('#f-term').addEventListener('change', (e) => go({ termId: e.target.value }));
  el.querySelector('#f-status').addEventListener('change', (e) => go({ status: e.target.value }));
  el.querySelector('#f-program').addEventListener('change', (e) => go({ programId: e.target.value }));
  let timer;
  el.querySelector('#f-q').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => go({ q: e.target.value.trim() }), 400); });
  // What a bulk step left out, with each student's reason (free higher education first).
  const report = (title, r) => {
    if (!r.skippedCount) return;
    mount(el.querySelector('#bulk-report'), html`<section class="card notice-card"><div class="card-head"><h2>${icon('flag')} ${title}</h2><button class="btn sm ghost" id="close-report">Close</button></div>
      <p class="small">${r.fheSkipped ? html`<strong>${r.fheSkipped} with free higher education not decided:</strong> open each, then <strong>Confirm</strong> or <strong>Decide…</strong> under Free higher education. ` : ''}${r.skippedCount > r.skipped.length ? `The first ${r.skipped.length} are listed.` : ''}</p>
      <div class="table-scroll"><table class="table compact clickable"><thead><tr><th>Student</th><th>Why</th></tr></thead>
        <tbody>${r.skipped.map((x) => html`<tr data-href="#/students/${x.id}?tab=fees&termId=${d.termId}"><td><strong>${x.name}</strong></td><td class="small">${x.reason}</td></tr>`)}</tbody></table></div></section>`);
    clickableRows(el.querySelector('#bulk-report'));
    el.querySelector('#close-report').addEventListener('click', () => mount(el.querySelector('#bulk-report'), ''));
  };
  el.querySelector('#bulk')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Assess the ${c.enlisted + c.stale} students not yet assessed or out of date in ${d.termName}? Each gets the approved fee schedule that fits; earlier assessments are kept. Students whose free higher education is not decided are left out and listed.`, { confirmLabel: 'Assess them', danger: false, title: 'Assess all' }))) return;
    try {
      const r = await api.post('/api/academic/assessments/bulk', { termId: d.termId });
      toast(`${r.assessed} assessed${r.skippedCount ? `; ${r.skippedCount} left out (listed above the table)` : ''}.`, r.skippedCount ? 'error' : 'ok');
      await assessmentsView(el, _params, query);
      report(`${r.skippedCount} not assessed`, r);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  el.querySelector('#bulk-orders')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Make an order of payment for each of the ${c.toBill} assessed students with a balance and no open order in ${d.termName}? They pay at the cashier. Students whose free higher education is not decided are left out and listed.`, { confirmLabel: 'Make them', danger: false, title: 'Orders of payment' }))) return;
    try {
      const r = await api.post('/api/academic/orders/bulk', { termId: d.termId });
      toast(`${r.made} order${r.made === 1 ? '' : 's'} of payment made${r.skippedCount ? `; ${r.skippedCount} left out (listed above the table)` : ''}.`, r.skippedCount ? 'error' : 'ok');
      await assessmentsView(el, _params, query);
      report(`${r.skippedCount} without an order of payment`, r);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`assessments-${d.termName}.csv`, toCsv([
    ['Student No', 'Name', 'Program', 'Year', 'Registration', 'FHE eligible', 'Lecture units', 'Laboratory units', 'Total assessment', 'Less FHE', 'Less grants', 'Net payable', 'Paid', 'Balance', 'Order of payment'],
    ...d.rows.map((r) => [r.studentNo, r.name, r.program, r.yearLevel, REGISTRATION_STATUS[r.status], r.fheEligible ? 'Yes' : 'No', r.lecUnits ?? '', r.labUnits ?? '', r.gross ?? '', r.fhe ?? '', r.grants ?? '', r.net ?? '', r.paid, r.balance ?? '', r.order?.no || '']),
  ])));
}

// ----- Scholarships and UniFAST's validation file -----
export async function scholarshipsView(el, _params, query) {
  const terms = (await api.get('/api/academic/grade-sheets')).terms;
  const termId = query.termId || ctx.info.currentTermId || '';
  const d = await api.get(`/api/academic/grants?${new URLSearchParams({ termId, type: query.type || '' })}`);
  mount(el, html`
    ${pageHead('Scholarships', `${ctx.info.campusName || ''} · ${d.termName}: scholarships and grants, applied after free higher education.`, html`${can('academic.records') ? html`<button class="btn primary" id="import">${icon('upload', 16)} Import UniFAST file</button>` : ''}<button class="btn" id="csv">${icon('download', 16)} CSV</button>`)}
    <div class="toolbar">
      <label class="inline">Term <select id="f-term">${terms.map((t) => option(t.id, t.name, t.id === termId))}</select></label>
      <select id="f-type" aria-label="Kind">${option('', 'Every kind')}${d.types.map((t) => option(t.id, t.label, t.id === query.type))}</select>
      <span class="muted small">Add one on the student's record (Students → the student → Fees).</span>
    </div>
    <div class="card" id="list">${d.rows.length ? html`<div class="table-scroll"><table class="table clickable compact"><thead><tr><th>Student</th><th>Kind</th><th>Gives</th><th class="num">Applied</th><th>UniFAST</th></tr></thead>
      <tbody>${d.rows.map((g) => html`<tr data-href="#/students/${g.student.id}?tab=fees&termId=${termId}"><td><strong>${g.student.name}</strong><small>${g.student.studentNo} · ${g.student.program} ${g.student.yearLevel}</small></td>
        <td>${g.typeLabel}${g.sponsor ? html`<small>${g.sponsor}${g.reference ? ` · ${g.reference}` : ''}</small>` : ''}</td>
        <td>${g.mode === 'percent' ? `${g.value}%` : peso(g.value)}<small>${g.covers.length ? g.covers.join(', ') : 'every fee'}</small></td>
        <td class="num">${g.applied != null ? peso(g.applied) : html`<span class="muted">not assessed</span>`}</td>
        <td>${g.unifast ? unifastBadge(g.unifast) : html`<span class="muted">—</span>`}</td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">No scholarships or grants recorded for this term.</p>`}</div>
    <section class="card"><div class="card-head"><h2>${icon('upload')} UniFAST validation files</h2></div>
      ${d.imports.length ? html`<table class="table compact"><thead><tr><th>Imported</th><th>For</th><th class="num">Validated</th><th class="num">Not validated</th><th class="num">Not found</th><th class="num">Rows not matched</th><th></th></tr></thead>
        <tbody>${d.imports.map((i) => html`<tr><td>${new Date(i.at).toLocaleString('en-PH')}<small>${i.by}${i.fileName ? ` · ${i.fileName}` : ''}</small></td><td>${i.targetLabel}</td><td class="num">${i.counts.validated}</td><td class="num">${i.counts.notValidated}</td><td class="num">${i.counts.notFound}</td><td class="num">${i.counts.unmatched}</td><td><button class="btn sm" data-report="${i.id}">Report</button></td></tr>`)}</tbody></table>`
        : html`<p class="muted">None yet. When UniFAST sends its validation result, import the file: ATLAS marks each student validated, not validated or not found. The exact layout of the file is to confirm with a sample; you match its columns when you import it.</p>`}
    </section>`);
  clickableRows(el.querySelector('#list'));
  const go = (extra) => (location.hash = `#/scholarships?${new URLSearchParams(Object.entries({ termId, type: query.type || '', ...extra }).filter(([, v]) => v))}`);
  el.querySelector('#f-term').addEventListener('change', (e) => go({ termId: e.target.value }));
  el.querySelector('#f-type').addEventListener('change', (e) => go({ type: e.target.value }));
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`scholarships-${d.termName}.csv`, toCsv([
    ['Student No', 'Name', 'Program', 'Year', 'Kind', 'Sponsor', 'Reference', 'Mode', 'Value', 'Covers', 'Applied', 'UniFAST'],
    ...d.rows.map((g) => [g.student.studentNo, g.student.name, g.student.program, g.student.yearLevel, g.typeLabel, g.sponsor, g.reference, g.mode, g.value, g.covers.join(' '), g.applied ?? '', g.unifast ? UNIFAST_RESULT[g.unifast.result] : '']),
  ])));
  el.onclick = async (e) => {
    const b = e.target.closest('[data-report]');
    if (!b) return;
    const r = await api.get(`/api/academic/unifast/imports/${b.dataset.report}`);
    modal({
      title: `UniFAST validation: ${r.targetLabel}`, subtitle: `${r.termName} · ${new Date(r.at).toLocaleString('en-PH')} · ${r.by}`, submitLabel: null, wide: true,
      body: html`<div class="table-scroll" style="max-height:60vh"><table class="table compact"><thead><tr><th>Student</th><th>Result</th></tr></thead>
        <tbody>${r.results.map((x) => html`<tr><td>${x.name}<small>${x.studentNo}</small></td><td>${unifastBadge(x.result)}</td></tr>`)}</tbody></table></div>`,
      onSubmit: () => {},
    });
  };
  el.querySelector('#import')?.addEventListener('click', () => unifastImport(termId, d.types, () => scholarshipsView(el, _params, query)));
}

function unifastImport(termId, types, done) {
  let csv = '';
  let fileName = '';
  let preview = null;
  const m = modal({
    title: 'Import UniFAST\'s validation file', wide: true, submitLabel: 'Preview',
    body: html`<div class="grid two">
      <label class="field span-2"><span>The CSV file (at most ${UNIFAST_LIMITS.bytes / 1024 / 1024} MB, ${UNIFAST_LIMITS.rows.toLocaleString()} rows)</span><input type="file" name="file" accept=".csv,text/csv" required /></label>
      <label class="field"><span>UniFAST validated</span><select name="target">${option('fhe', 'Free higher education')}${types.map((t) => option(t.id, t.label, t.id === 'tes'))}</select></label>
      <label class="field"><span>Values that mean "validated"</span><input name="validValues" placeholder="validated, yes" /><span class="hint">Blank: the ones in the rules.</span></label>
      <label class="field check span-2" id="add-missing-row"><input type="checkbox" name="addMissing" /> <span><strong>Add missing grants from the file.</strong> A validated row for a student with no grant of this kind this term gets one: the file's amount (its amount column), or the amount below. Off: such rows are only noted. Each grant added is kept in the audit.</span></label>
      <label class="field" id="missing-amount-row"><span>Amount for grants added from the file (₱)</span><input type="number" name="missingAmount" min="0.01" step="0.01" placeholder="When the file has no amount" /></label>
    </div><div id="unifast-preview"></div>`,
    async onSubmit(form) {
      const v = formData(form);
      const mapping = Object.fromEntries(UNIFAST_COLUMNS.map((c) => [c.id, form[`map-${c.id}`]?.value ?? '']).filter(([, x]) => x !== ''));
      const payload = { csv, fileName, termId, target: v.target, validValues: v.validValues, mapping, ...(v.target !== 'fhe' && v.addMissing ? { addMissing: true, missingAmount: v.missingAmount } : {}) };
      if (preview && form.dataset.ready === '1') {
        const r = await api.post('/api/academic/unifast/import', payload);
        toast(`Imported: ${r.counts.added ? `${r.counts.added} grants added, ` : ''}${r.counts.validated} validated, ${r.counts.notValidated} not validated, ${r.counts.notFound} not found.`);
        done();
        return;
      }
      preview = await api.post('/api/academic/unifast/preview', payload);
      const p = preview;
      mount(form.querySelector('#unifast-preview'), html`
        <h3 class="sub-h">The file's columns</h3>
        <div class="grid two">${UNIFAST_COLUMNS.map((c) => html`<label class="field"><span>${c.label}${c.required ? '' : ' (optional)'}</span><select name="map-${c.id}">${option('', '— not in the file —', p.mapping[c.id] === undefined)}${p.headers.map((h, i) => option(String(i), h || `Column ${i + 1}`, p.mapping[c.id] === i))}</select></label>`)}</div>
        ${p.missing.length ? html`<div class="notice warn">${icon('flag')}<p>Pick the column for: ${p.missing.join(', ')}. Then choose Preview again.</p></div>` : html`
          <div class="stats small">${p.addMissing ? html`<div><small>Grants to add</small><strong>${p.counts.added}</strong></div>` : ''}<div><small>Validated</small><strong>${p.counts.validated}</strong></div><div><small>Not validated</small><strong>${p.counts.notValidated}</strong></div><div><small>Not found in the file</small><strong>${p.counts.notFound}</strong></div><div><small>Rows not matched</small><strong>${p.counts.unmatched}</strong></div><div><small>Skipped</small><strong>${p.counts.skipped}</strong></div></div>
          <div class="table-scroll" style="max-height:40vh"><table class="table compact"><thead><tr><th>Row</th><th>Student no.</th><th>Name</th><th>In the file</th><th>Result</th></tr></thead>
            <tbody>${p.rows.map((r) => html`<tr><td>${r.row}</td><td>${r.studentNo}</td><td>${r.name}</td><td>${r.value}</td><td>${r.result === 'unmatched' ? badge('Not matched', 'red') : unifastBadge(r.result)}${r.note ? html`<small>${r.note}</small>` : ''}</td></tr>`)}
              ${p.notFound.map((r) => html`<tr><td>—</td><td>${r.studentNo}</td><td>${r.name}</td><td class="muted">not in the file</td><td>${unifastBadge('not-found')}</td></tr>`)}</tbody></table></div>
          <p class="muted small">Nothing is saved until you choose Import. Only who was matched and the result are kept, not the file.</p>`}`);
      form.dataset.ready = p.missing.length ? '' : '1';
      m.form.querySelector('button[type=submit]').textContent = p.missing.length ? 'Preview' : 'Import';
      form.querySelectorAll('[name^=map-]').forEach((s) => s.addEventListener('change', () => {
        form.dataset.ready = '';
        m.form.querySelector('button[type=submit]').textContent = 'Preview';
      }));
      // Stay open for the import (a thrown error keeps a dialog open; this one says nothing).
      setTimeout(() => (form.querySelector('.form-error').hidden = true));
      throw new Error('');
    },
  });
  // "Add missing grants" is for a kind of grant, not for free higher education.
  const toggleAdd = () => {
    const fhe = m.form.target.value === 'fhe';
    m.form.querySelector('#add-missing-row').hidden = fhe;
    m.form.querySelector('#missing-amount-row').hidden = fhe || !m.form.addMissing.checked;
  };
  m.form.target.addEventListener('change', toggleAdd);
  m.form.addMissing.addEventListener('change', () => {
    toggleAdd();
    m.form.dataset.ready = '';
    m.form.querySelector('button[type=submit]').textContent = 'Preview';
  });
  toggleAdd();
  m.form.file.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > UNIFAST_LIMITS.bytes) {
      toast(`The file is larger than ${UNIFAST_LIMITS.bytes / 1024 / 1024} MB.`, 'error');
      e.target.value = '';
      return;
    }
    csv = await file.text();
    fileName = file.name;
    preview = null;
    m.form.dataset.ready = '';
  });
}

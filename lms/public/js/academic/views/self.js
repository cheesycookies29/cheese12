// Students' own Academic pages: the evaluation against their curriculum (what is done, what is
// next), grades by term, the Certificate of Registration they print themselves, and requests
// for official documents from the registrar.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, toast, modal, option, formData, fmtDate, confirmDialog } from '../../ui.js';
import { DOCUMENT_TYPES, yearLabel, studentTypeLabel } from '/shared/academic.js';
import { ac, requestBadge } from '../state.js';
import { evaluationSummary, evaluationTable, recordTerms, currentTerm } from './parts.js';
import { assessmentTable, ordersTable, registrationBadge } from './fees.js';
import { peso } from '/shared/fees.js';
import { formLink } from '../../forms.js';

// A student's holds: which office to see, and why (and whether grades are hidden meanwhile).
const holdsNotice = (rec) => (rec.holds?.length ? html`<div class="notice bad">${icon('lock')}<p><strong>${rec.holds.length === 1 ? 'A hold is' : `${rec.holds.length} holds are`} on your record.</strong> ${rec.holds.map((h) => html`See the <strong>${h.office}</strong> office: ${h.reason}. `)}Until ${rec.holds.length === 1 ? 'it is' : 'they are'} lifted, the registrar does not release your documents${rec.gradesHidden ? ' and your grades are hidden' : ''}.</p></div>` : '');

const sub = (rec) => `${rec.student.studentNo || ''}${rec.student.program ? ` · ${rec.student.program.code}` : ''} · ${yearLabel(rec.student.yearLevel)} · ${studentTypeLabel(rec.profile.studentType)}`;

export async function myEvaluationView(el) {
  const rec = await api.get('/api/academic/my/record');
  const ev = rec.evaluation;
  const missing = rec.requirements.filter((r) => !r.submitted);
  mount(el, html`
    ${pageHead(`Hello, ${ctx.user.name.split(' ')[0]}`, sub(rec), ev.curriculum ? html`<button class="btn" id="print">${icon('file', 16)} Print</button>` : '')}
    ${holdsNotice(rec)}
    ${missing.length ? html`<div class="notice">${icon('inbox')}<p><strong>The registrar is still waiting for:</strong> ${missing.map((r) => r.name).join('; ')}. ${formLink('T-49', { lead: 'Enrollment form:' })}</p></div>` : ''}
    ${evaluationSummary(ev)}
    ${ev.curriculum ? html`<section class="card">
      <div class="card-head"><h2>${icon('flag')} What you can take next</h2></div>
      ${ev.allowed.length ? html`<p class="muted small">Subjects of your curriculum whose prerequisites you have passed. Request them under Enrollment in Learn when enrollment opens.</p>
        <div class="chips">${ev.allowed.slice(0, 16).map((s) => html`<span class="chip ${s.back ? 'back' : ''}" title="${s.title}"><strong>${s.code}</strong> ${s.units}u${s.back ? ' · back subject' : ''}</span>`)}</div>`
        : html`<p class="muted">Nothing open right now: you are taking what remains, or the next subjects wait for prerequisites.</p>`}
    </section>` : ''}
    ${evaluationTable(ev)}`);
  el.querySelector('#print')?.addEventListener('click', () => window.print());
}

export async function myGradesView(el) {
  const rec = await api.get('/api/academic/my/record');
  mount(el, html`
    ${pageHead('My grades', html`General weighted average: <strong>${rec.evaluation.gwa == null ? '—' : rec.evaluation.gwa.toFixed(4).replace(/0{1,2}$/, '')}</strong> · posted grades only`)}
    ${holdsNotice(rec)}
    ${rec.gradesHidden ? html`<div class="card empty">${icon('lock', 40)}<h2>Your grades are hidden while a hold is on your record</h2><p>See the office named above; your grades show again once the hold is lifted.</p></div>` : recordTerms(rec.terms)}
    <p class="muted small">Grades still in your teacher's gradebook are in Learn until the registrar posts them. For an official copy, request a Certificate of Grades or a Transcript of Records.</p>`);
}

export async function myRegistrationView(el) {
  const rec = await api.get('/api/academic/my/record');
  const enrolled = rec.current.classes.some((c) => c.status !== 'pending');
  const reg = rec.current.registration;
  mount(el, html`
    ${pageHead('My registration', html`${rec.current.termName || ''}${reg && reg !== 'none' ? html` · ${registrationBadge(reg)}` : ''}`, enrolled ? html`<button class="btn primary" id="cor">${icon('file', 16)} Print my COR</button>` : '')}
    ${enrolled && reg === 'enrolled' ? html`<div class="notice info">${icon('checkCircle')}<p>You are officially enrolled. Your Certificate of Registration (COR) lists your subjects and your assessment, with a code anyone can check online.</p></div>`
      : enrolled ? html`<div class="notice">${icon('coins')}<p>${reg === 'assessed' ? 'You are assessed, not yet officially enrolled: pay your order of payment at the cashier (see My assessment).' : 'Your subjects are enlisted; the registrar assesses your fees next.'} Your COR shows your subjects and assessment meanwhile.</p></div>`
      : html`<div class="notice">${icon('flag')}<p>You are not officially enrolled in ${rec.current.termName || 'the current term'} yet. Request your sections under Enrollment in Learn; your COR is ready once the registrar enrolls you.</p></div>`}
    <section class="card"><div class="card-head"><h2>${icon('calendar')} Subjects</h2><span class="muted">${rec.current.units} units</span></div>${currentTerm(rec.current)}</section>`);
  el.querySelector('#cor')?.addEventListener('click', async () => {
    try {
      const doc = await api.post('/api/academic/my/cor');
      location.hash = `#/print/${doc.code}`;
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export async function myRequestsView(el) {
  const [list, mine] = await Promise.all([api.get('/api/academic/my/requests'), api.get('/api/academic/my/holds')]);
  const official = DOCUMENT_TYPES.filter((d) => d.official);
  const reload = () => myRequestsView(el);
  mount(el, html`
    ${pageHead('Document requests', 'Request official documents from the registrar and follow each one until you pick it up.', html`<button class="btn primary" id="new">${icon('plus', 16)} Request a document</button>`)}
    ${holdsNotice(mine)}
    ${list.length ? html`<div class="card"><table class="table">
      <thead><tr><th>Ref.</th><th>Document</th><th>Purpose</th><th class="num">Fee</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((r) => html`<tr><td><strong>${r.refNo}</strong><small>${fmtDate(r.createdAt.slice(0, 10))}</small></td><td>${r.typeLabel}<small>${r.copies} cop${r.copies === 1 ? 'y' : 'ies'}</small></td><td>${r.purpose}</td><td class="num">₱${r.fee}${r.orNo ? html`<small>O.R. ${r.orNo}</small>` : ''}</td>
        <td>${requestBadge(r.status)}<small>${{ requested: r.order && ['open', 'partial'].includes(r.order.status) ? `Pay at the cashier with order of payment ${r.order.no}; then the registrar prepares it.` : 'The registrar gives you an order of payment to pay at the cashier.', paid: 'Paid. The registrar prepares it.', processing: 'Being prepared.', ready: 'Ready: bring your ID to the registrar.', released: `Released${r.releasedTo ? ` to ${r.releasedTo}` : ''}.`, cancelled: r.cancelReason || 'Cancelled.' }[r.status]}</small></td>
        <td>${r.status === 'requested' ? html`<button class="btn sm danger ghost" data-cancel="${r.id}">Withdraw</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<div class="card empty">${icon('file', 40)}<h2>No requests yet</h2><p>Request a Transcript of Records, a Certificate of Grades, of Enrollment, of Good Moral Character, or Honorable Dismissal.</p></div>`}`);
  el.querySelector('#new').addEventListener('click', () => modal({
    title: 'Request a document', submitLabel: 'Send request',
    body: html`<div class="grid two">
      <label class="field span-2"><span>Document</span><select name="type">${official.map((d) => option(d.id, `${d.label} · ₱${ac.settings.fees[d.id]} a copy`))}</select></label>
      <label class="field"><span>Copies</span><input type="number" name="copies" min="1" max="10" value="1" /></label>
      <label class="field"><span>Purpose</span><input name="purpose" required placeholder="e.g. Employment, scholarship" /></label>
    </div><p class="muted small">A document with a fee gets an order of payment: pay it at the cashier with its number, and the request moves on by itself. Your Certificate of Registration you print yourself, under My registration.</p>
    ${formLink('T-60', { lead: 'Asking at the window instead? The paper request:', block: true })}`,
    async onSubmit(form) {
      const r = await api.post('/api/academic/my/requests', formData(form));
      toast(`Request ${r.refNo} sent.`);
      reload();
    },
  }));
  el.onclick = async (e) => { // assigned, not added: the view redraws itself into the same element
    const id = e.target.dataset.cancel;
    if (!id || !(await confirmDialog('Withdraw this request?', { confirmLabel: 'Withdraw' }))) return;
    await api.post(`/api/academic/my/requests/${id}/cancel`);
    reload();
  };
}

// My assessment: the fees for a term, free higher education, scholarships, what is left to pay,
// the order of payment to bring to the cashier, and the payments made.
export async function myAssessmentView(el, _params, query) {
  const f = await api.get(`/api/academic/my/assessment${query.termId ? `?termId=${encodeURIComponent(query.termId)}` : ''}`);
  const a = f.assessment;
  const open = (f.orders || []).find((o) => ['open', 'partial'].includes(o.status));
  const payments = (f.orders || []).flatMap((o) => o.payments.filter((p) => p.status === 'issued').map((p) => ({ ...p, order: o.no })));
  mount(el, html`
    ${pageHead('My assessment', html`${f.termName || ''}${f.status && f.status !== 'none' ? html` · ${registrationBadge(f.status)}` : ''}`, a ? html`<button class="btn" id="print">${icon('file', 16)} Print</button>` : '')}
    ${(f.terms || []).length > 1 ? html`<div class="toolbar no-print"><label class="inline">Term <select id="term">${f.terms.map((t) => option(t.id, t.name, t.id === f.termId))}</select></label></div>` : ''}
    ${!a ? html`<div class="card empty">${icon('coins', 40)}<h2>Not assessed yet</h2><p>${f.status === 'enlisted' ? 'Your subjects are enlisted. The registrar assesses your fees next; they appear here.' : 'Enlist in your subjects first (Enrollment in Learn). Your fees appear here once the registrar assesses them.'}</p></div>` : html`
      ${f.status === 'enrolled' ? html`<div class="notice ok">${icon('checkCircle')}<p><strong>You are officially enrolled.</strong> ${a.net > 0 ? (f.balance > 0 ? `Balance: ${peso(f.balance)}.` : 'Paid in full.') : `Nothing to pay: free higher education${a.grantsTotal ? ' and your scholarships cover' : ' covers'} your fees.`}</p></div>`
        : open ? html`<div class="notice">${icon('receipt')}<p><strong>Pay ${peso(open.balance)} at the cashier</strong> with order of payment <strong>${open.no}</strong>. You are officially enrolled once it is paid${f.rule.enrollRule === 'downpayment' ? ` (or ${f.rule.downPaymentPercent}% of it)` : ''}.</p></div>`
        : html`<div class="notice">${icon('coins')}<p>The registrar gives you an order of payment for ${peso(f.balance)}; you pay it at the cashier.</p></div>`}
      <div class="stats small">
        <div><small>Total assessment</small><strong>${peso(a.gross)}</strong></div>
        <div><small>Free higher education</small><strong>${peso(a.fhe.amount)}</strong><span class="muted small">${f.fhe.basisLabel}</span></div>
        <div><small>Scholarships</small><strong>${peso(a.grantsTotal)}</strong></div>
        <div><small>Net payable</small><strong>${peso(a.net)}</strong></div>
        <div><small>Paid</small><strong>${peso(f.paid)}</strong>${f.balance ? html`<span class="muted small">balance ${peso(f.balance)}</span>` : ''}</div>
      </div>
      <div class="cols">
        <section class="card"><div class="card-head"><h2>${icon('coins')} Assessment</h2><span class="muted small">${fmtDate(a.createdAt.slice(0, 10))}</span></div>${assessmentTable(a, { paid: f.paid, balance: f.balance })}
          <p class="muted small">${a.load.units} units: ${a.load.lecUnits} lecture, ${a.load.labUnits} laboratory. Free Higher Education (RA 10931) covers the fees marked FHE.</p></section>
        <div class="stack">
          <section class="card"><div class="card-head"><h2>${icon('receipt')} Order of payment</h2></div>${ordersTable(f.orders.filter((o) => o.status !== 'cancelled'))}</section>
          <section class="card"><div class="card-head"><h2>${icon('wallet')} Payments</h2></div>
            ${payments.length ? html`<table class="table compact"><thead><tr><th>Official receipt</th><th>Date</th><th class="num">Amount</th></tr></thead><tbody>${payments.map((p) => html`<tr><td>O.R. ${p.no}<small>for ${p.order}</small></td><td>${fmtDate(p.date)}</td><td class="num">${peso(p.amount)}</td></tr>`)}</tbody></table>` : html`<p class="muted">None yet.</p>`}
            <p class="muted small">Your receipts are also in Finance → My payments.</p></section>
          ${f.grants.length ? html`<section class="card"><div class="card-head"><h2>${icon('sparkle')} Scholarships and grants</h2></div><div class="list">${f.grants.map((g) => html`<div class="list-item"><span class="grow"><strong>${g.typeLabel}</strong><small>${g.sponsor || ''}${g.unifast ? ` · UniFAST: ${g.unifast.result === 'validated' ? 'validated' : g.unifast.result === 'not-validated' ? 'not validated' : 'not found'}` : ''}</small></span></div>`)}</div></section>` : ''}
        </div>
      </div>`}`);
  el.querySelector('#term')?.addEventListener('change', (e) => (location.hash = `#/me/assessment?termId=${e.target.value}`));
  el.querySelector('#print')?.addEventListener('click', () => window.print());
}

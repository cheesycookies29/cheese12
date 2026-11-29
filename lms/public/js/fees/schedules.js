// Fee schedules (server/fees.js), the same screens in ATLAS Academic (the registrar prepares and
// submits them: Fee schedules) and ATLAS Finance (the accountant approves them: Revenue → Fee
// schedules): the list, one schedule with its lines, and the rules (each to confirm against RA 10931 and the school's policy).
import { api } from '../api.js';
import { ctx, pageHead } from '../shell.js';
import { icon } from '../icons.js';
import { html, mount, toast, modal, option, formData, badge, fmtDate, timeAgo, confirmDialog, downloadFile, toCsv } from '../ui.js';
import { FEE_KINDS, SCHEDULE_STATUS, peso, fheDefault, feeKind } from '/shared/fees.js';
import { yearLabel } from '/shared/academic.js';

const can = (p) => Boolean(ctx.info?.permissions?.includes(p));
// Links stay in the app they are opened from.
const inFinance = () => location.pathname.startsWith('/finance');
const base = () => (inFinance() ? '/fee-schedules' : '/fees');
const STATUS_KIND = { draft: 'gray', submitted: 'amber', approved: 'green', returned: 'red', superseded: 'gray' };
export const scheduleBadge = (s) => badge(SCHEDULE_STATUS[s] || s, STATUS_KIND[s]);
const perText = (l, labBasis) => ({ tuition: 'per lecture unit', lab: labBasis === 'subject' ? 'per subject with a laboratory' : 'per laboratory unit', misc: 'once', other: 'once', subject: 'per student taking the subject' })[l.kind] || '';
const TO_CONFIRM = html`<span class="badge amber" title="A default: to confirm against RA 10931 and the school's policy">To confirm</span>`;

function tabs(active) {
  return html`<nav class="tabs"><a href="#${base()}" class="${active === 'list' ? 'active' : ''}">${icon('table', 16)} Schedules</a><a href="#${base()}?tab=rules" class="${active === 'rules' ? 'active' : ''}">${icon('settings', 16)} Rules</a></nav>`;
}

export async function feeSchedulesView(el, _params, query) {
  if (query.tab === 'rules') return feeRulesView(el);
  const opts = await api.get('/api/fees/options');
  const termId = query.termId ?? (opts.terms.some((t) => t.id === opts.currentTermId) ? opts.currentTermId : 'all');
  const status = query.status ?? 'current';
  const list = await api.get(`/api/fees/schedules?${new URLSearchParams({ termId: termId || 'all', status: status === 'all' ? '' : status })}`);
  const waiting = can('academic.fees.approve') ? list.filter((s) => s.status === 'submitted').length : 0;
  const go = (extra) => (location.hash = `#${base()}?${new URLSearchParams({ termId, status, ...extra })}`);
  mount(el, html`
    ${pageHead('Fee schedules', `${opts.campusName} · tuition, laboratory, miscellaneous and other school fees, by term, program and year level.`, can('academic.fees') ? html`<button class="btn primary" id="new">${icon('plus', 16)} New schedule</button>` : '')}
    ${tabs('list')}
    <div class="toolbar">
      <label class="inline">Term <select id="f-term">${option('all', 'All terms', termId === 'all')}${opts.terms.map((t) => option(t.id, t.name, t.id === termId))}</select></label>
      <select id="f-status" aria-label="Show">${[['current', 'In use and in preparation'], ['submitted', 'Waiting for approval'], ['approved', 'Approved'], ['all', 'All, with replaced versions']].map(([v, l]) => option(v, l, v === status))}</select>
    </div>
    ${waiting ? html`<div class="notice">${icon('inbox')}<p><strong>${waiting} schedule${waiting === 1 ? ' is' : 's are'} waiting for your approval.</strong> Open one to check its lines, then approve it (it is locked once approved) or return it with a note.</p></div>` : ''}
    ${list.length ? html`<div class="card"><div class="table-scroll"><table class="table clickable">
      <thead><tr><th>Applies to</th><th>Name</th><th>Term</th><th class="num">Lines</th><th>Status</th><th>Approved</th></tr></thead>
      <tbody>${list.map((s) => html`<tr data-href="#${base()}/${s.id}">
        <td><strong>${s.scope}</strong>${s.version > 1 ? html`<small>Version ${s.version}</small>` : ''}</td>
        <td>${s.name || html`<span class="muted">—</span>`}${s.demo ? html` ${badge('Demo', 'gray')}` : ''}</td>
        <td>${s.termName}</td>
        <td class="num">${s.lines}</td>
        <td>${scheduleBadge(s.status)}${s.status === 'returned' && s.note ? html`<small>${s.note}</small>` : ''}</td>
        <td>${s.approvedAt ? html`${fmtDate(s.approvedAt.slice(0, 10))}<small>${s.approvedBy}</small>` : html`<span class="muted">—</span>`}</td>
      </tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('table', 40)}<h2>No fee schedules${termId !== 'all' ? ' for this term' : ''}</h2><p>${can('academic.fees') ? 'Make one for all programs and year levels first; add more specific ones only where the fees differ.' : 'The registrar prepares them.'}</p></div>`}
    <p class="muted small">The most specific approved schedule applies to a student: program and year level, then program, then year level, then all programs and year levels. A schedule is used for assessments only once it is approved, and it is locked then: a change is a new version, approved again.</p>`);
  el.onclick = (e) => {
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a, button')) location.hash = tr.dataset.href;
  };
  el.querySelector('#f-term').addEventListener('change', (e) => go({ termId: e.target.value }));
  el.querySelector('#f-status').addEventListener('change', (e) => go({ status: e.target.value }));
  el.querySelector('#new')?.addEventListener('click', async () => {
    const all = await api.get('/api/fees/schedules?termId=all&status=current');
    modal({
      title: 'New fee schedule', submitLabel: 'Create',
      body: html`<div class="grid two">
        <label class="field span-2"><span>Term</span><select name="termId" required>${opts.terms.map((t) => option(t.id, t.name, t.id === (termId === 'all' ? opts.currentTermId : termId)))}</select></label>
        <label class="field"><span>Program</span><select name="programId">${option('', 'All programs')}${opts.programs.map((p) => option(p.id, `${p.code} · ${p.name}`))}</select></label>
        <label class="field"><span>Year level</span><select name="yearLevel">${option('', 'All year levels')}${[1, 2, 3, 4, 5, 6].map((y) => option(String(y), yearLabel(y)))}</select></label>
        <label class="field span-2"><span>Name (optional)</span><input name="name" placeholder="e.g. Undergraduate fees, first semester" /></label>
        <label class="field span-2"><span>Start from</span><select name="copyFrom">${option('', 'An empty schedule')}${all.map((s) => option(s.id, `A copy of ${s.scope} · ${s.termName}${s.name ? ` · ${s.name}` : ''}`))}</select></label>
      </div><p class="muted small">At ${opts.campusName}. You add the lines next, then submit it for approval.</p>`,
      async onSubmit(form) {
        const s = await api.post('/api/fees/schedules', formData(form));
        toast('Schedule created.');
        location.hash = `#${base()}/${s.id}`;
      },
    });
  });
}

export async function feeScheduleView(el, params) {
  const [s, opts] = await Promise.all([api.get(`/api/fees/schedules/${params.id}`), api.get('/api/fees/options')]);
  const editable = can('academic.fees') && ['draft', 'returned'].includes(s.status);
  const reload = () => feeScheduleView(el, params);
  const act = async (path, body, msg) => {
    try {
      const r = await api.post(`/api/fees/schedules/${s.id}${path}`, body);
      toast(msg);
      if (r?.id && r.id !== s.id) location.hash = `#${base()}/${r.id}`;
      else reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const itemOptions = (v) => html`${option('', 'Pick a revenue item…', !v)}${opts.revenueItems.map((r) => option(r.id, `${r.name} · ${r.code} · fund ${r.fund}`, r.id === v))}`;
  const courseOptions = (v) => html`${option('', 'Pick the subject…', !v)}${opts.courses.map((c) => option(c.id, `${c.code} · ${c.title}`, c.id === v))}`;
  const labBasis = s.labBasis || opts.settings.labFeeBasis;
  const lineRow = (l, i) => html`<tr data-line="${i}">
    <td><select data-k="kind" aria-label="Kind">${FEE_KINDS.map((k) => option(k.id, k.short, k.id === l.kind))}</select><input type="hidden" data-k="id" value="${l.id || ''}" /></td>
    <td><input data-k="label" value="${l.label || ''}" aria-label="Fee" placeholder="e.g. Library fee" /><select data-k="courseId" aria-label="Subject" ${l.kind === 'subject' ? '' : 'hidden'}>${courseOptions(l.courseId)}</select></td>
    <td class="num"><input type="number" data-k="amount" min="0" step="0.01" value="${l.amount ?? ''}" aria-label="Amount" /><small data-per>${perText(l, labBasis)}</small></td>
    <td><select data-k="itemId" aria-label="Revenue item">${itemOptions(l.itemId)}</select></td>
    <td class="center"><input type="checkbox" data-k="fhe" ${l.fhe ? 'checked' : ''} aria-label="Covered by free higher education" /></td>
    <td><button type="button" class="icon-btn danger" data-remove="${i}" aria-label="Remove the line">${icon('x', 14)}</button></td>
  </tr>`;
  const actions = html`
    ${editable ? html`<button class="btn primary" id="submit">${icon('check', 16)} Submit for approval</button>` : ''}
    ${can('academic.fees.approve') && s.status === 'submitted' ? html`<button class="btn primary" id="approve">${icon('check', 16)} Approve</button><button class="btn" id="return">Return</button>` : ''}
    ${can('academic.fees') && s.status === 'approved' ? html`<button class="btn" id="version">${icon('edit', 16)} New version</button>` : ''}
    ${can('academic.fees') ? html`<button class="btn" id="copy">${icon('layers', 16)} Copy to another term</button>` : ''}
    <button class="btn" id="csv">${icon('download', 16)} CSV</button>
    ${editable ? html`<button class="btn danger ghost" id="delete">Delete</button>` : ''}`;
  mount(el, html`
    ${pageHead(html`${s.scope} ${scheduleBadge(s.status)}`, `${s.termName} · ${s.campusName}${s.name ? ` · ${s.name}` : ''}${s.version > 1 ? ` · version ${s.version}` : ''}`, actions, [base(), 'Fee schedules'])}
    ${s.status === 'returned' && s.note ? html`<div class="notice warn">${icon('flag')}<p><strong>Returned:</strong> ${s.note}</p></div>` : ''}
    ${s.status === 'submitted' ? html`<div class="notice info">${icon('clock')}<p>Submitted by ${s.submittedBy} ${timeAgo(s.submittedAt)}. ${can('academic.fees.approve') ? 'Check each line and its revenue item, then approve it or return it with a note.' : 'Waiting for the accountant\'s approval; it cannot be changed meanwhile.'}</p></div>` : ''}
    ${s.status === 'superseded' ? html`<div class="notice">${icon('layers')}<p>Replaced by a newer version${s.supersededBy ? html`: <a href="#${base()}/${s.supersededBy}">open it</a>` : ''}. Assessments made with this version keep it.</p></div>` : ''}
    ${editable && s.problems.length ? html`<div class="notice warn">${icon('flag')}<p><strong>Before submitting:</strong> ${s.problems.join(' ')}</p></div>` : ''}
    ${s.warnings?.length ? html`<div class="notice warn">${icon('flag')}<p><strong>It takes the place of a general schedule for these students:</strong> ${s.warnings.join(' ')} Add the missing fees, or make sure they are left out on purpose.</p></div>` : ''}
    <section class="card"><dl class="info-grid">
      <div class="info"><dt>Term</dt><dd>${s.termName}</dd></div>
      <div class="info"><dt>Applies to</dt><dd>${s.scope}</dd></div>
      <div class="info"><dt>Laboratory fee</dt><dd>${labBasis === 'subject' ? 'Per subject with a laboratory' : 'Per laboratory unit'}${s.labBasis ? '' : html`<small class="muted"> (the rule now; kept when approved)</small>`}</dd></div>
      <div class="info"><dt>Approved</dt><dd>${s.approvedAt ? `${fmtDate(s.approvedAt.slice(0, 10))} · ${s.approvedBy}` : '—'}</dd></div>
      <div class="info"><dt>Assessments made with it</dt><dd>${s.assessments}</dd></div>
    </dl></section>
    ${editable ? html`<form class="card" id="lines">
      <div class="card-head"><h2>${icon('table')} Fee lines</h2><span class="muted small">Amounts in pesos, at most 2 decimals</span></div>
      ${s.version === 1 && !s.supersedes ? html`<div class="grid three">
        <label class="field"><span>Program</span><select name="programId">${option('', 'All programs', !s.programId)}${opts.programs.map((p) => option(p.id, `${p.code} · ${p.name}`, p.id === s.programId))}</select></label>
        <label class="field"><span>Year level</span><select name="yearLevel">${option('', 'All year levels', !s.yearLevel)}${[1, 2, 3, 4, 5, 6].map((y) => option(String(y), yearLabel(y), y === s.yearLevel))}</select></label>
        <label class="field"><span>Name</span><input name="name" value="${s.name}" /></label></div>` : html`<input type="hidden" name="name" value="${s.name}" />`}
      <div class="table-scroll"><table class="table compact fee-lines"><thead><tr><th>Kind</th><th>Fee</th><th class="num">Amount (₱)</th><th>Revenue item (Finance)</th><th class="center">FHE ${TO_CONFIRM}</th><th></th></tr></thead>
        <tbody>${s.lines.map(lineRow)}</tbody></table></div>
      <p class="muted small">FHE: covered by free higher education under RA 10931. A new line is ticked for tuition, laboratory fees and the fees the law names (library, computer, school ID, athletic, admission, development, guidance, handbook, entrance, registration, medical and dental, cultural); to confirm against RA 10931 and the school's policy. Each line is collected under a revenue item of Finance's fee list, so the cashier's receipt posts to its account.</p>
      <div class="actions"><button type="button" class="btn sm" id="add-line">${icon('plus', 14)} Add a line</button><span class="spacer"></span><button class="btn primary" type="submit">Save lines</button></div>
    </form>` : html`<section class="card">
      <div class="card-head"><h2>${icon('table')} Fee lines</h2>${s.status === 'approved' ? html`<span class="badge green">${icon('lock', 12)} Locked</span>` : ''}</div>
      <div class="table-scroll"><table class="table compact"><thead><tr><th>Fee</th><th>Kind</th><th class="num">Amount</th><th>Revenue item</th><th>FHE ${TO_CONFIRM}</th></tr></thead>
        <tbody>${s.lines.map((l) => html`<tr><td><strong>${l.label}</strong>${l.kind === 'subject' ? html`<small>${s.courses[l.courseId] || ''}</small>` : ''}</td><td>${feeKind(l.kind)?.short || l.kind}</td><td class="num">${peso(l.amount)}<small>${perText(l, labBasis)}</small></td>
          <td>${l.itemName ? html`${l.itemName}<small>${l.code} · fund ${l.fund}</small>` : l.itemMissing ? badge('Revenue item removed', 'red') : html`<span class="muted">—</span>`}</td>
          <td>${l.fhe ? badge('Covered', 'green') : badge('Not covered', 'gray')}</td></tr>`)}</tbody></table></div>
    </section>`}
    <section class="card"><div class="card-head"><h2>${icon('clock')} History</h2></div>
      ${s.trail.length ? html`<div class="list">${[...s.trail].reverse().map((t) => html`<div class="list-item"><span class="item-ic">${icon('edit', 16)}</span><span class="grow"><strong>${t.action}</strong>${t.note ? html`<small>${t.note}</small>` : ''}<small>${t.by} · ${new Date(t.at).toLocaleString('en-PH')}</small></span></div>`)}</div>` : html`<p class="muted">Nothing yet.</p>`}
    </section>`);

  const form = el.querySelector('#lines');
  if (form) {
    const tbody = form.querySelector('tbody');
    const readLines = () => [...tbody.querySelectorAll('tr[data-line]')].map((tr) => {
      const v = (k) => tr.querySelector(`[data-k=${k}]`);
      return { id: v('id').value, kind: v('kind').value, label: v('label').value, amount: v('amount').value, itemId: v('itemId').value, courseId: v('kind').value === 'subject' ? v('courseId').value : null, fhe: v('fhe').checked };
    });
    const redraw = (lines) => mount(tbody, html`${lines.map(lineRow)}`);
    tbody.addEventListener('change', (e) => {
      const tr = e.target.closest('tr[data-line]');
      if (!tr) return;
      const kind = tr.querySelector('[data-k=kind]');
      // A new kind, or the name of a new line: the FHE default follows it (the registrar can still change it).
      if (e.target === kind || (e.target.dataset.k === 'label' && !tr.querySelector('[data-k=id]').value)) {
        if (e.target === kind) tr.querySelector('[data-k=courseId]').hidden = kind.value !== 'subject';
        tr.querySelector('[data-k=fhe]').checked = fheDefault(kind.value, tr.querySelector('[data-k=label]').value);
        tr.querySelector('[data-per]').textContent = perText({ kind: kind.value }, labBasis);
      }
    });
    form.querySelector('#add-line').addEventListener('click', () => redraw([...readLines(), { kind: 'misc', label: '', amount: '', fhe: false }]));
    tbody.addEventListener('click', (e) => {
      const b = e.target.closest('[data-remove]');
      if (!b) return;
      const lines = readLines();
      lines.splice(Number(b.dataset.remove), 1);
      redraw(lines);
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formData(form);
      try {
        await api.put(`/api/fees/schedules/${s.id}`, { lines: readLines(), name: v.name, ...(s.version === 1 && !s.supersedes ? { programId: v.programId || null, yearLevel: v.yearLevel || null } : {}) });
        toast('Lines saved.');
        reload();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
  el.querySelector('#submit')?.addEventListener('click', async () => {
    if ((form || s.warnings?.length) && !(await confirmDialog(`${s.warnings?.length ? `${s.warnings.join(' ')} ` : ''}Submit this schedule for approval? Save your changes first: it cannot be changed while it waits.`, { confirmLabel: 'Submit', danger: false, title: 'Submit for approval' }))) return;
    act('/submit', {}, 'Submitted for approval.');
  });
  el.querySelector('#approve')?.addEventListener('click', async () => {
    if (await confirmDialog(`${s.warnings?.length ? `${s.warnings.join(' ')} ` : ''}Approve this fee schedule? It is locked once approved, and assessments use it from now on.`, { confirmLabel: 'Approve', danger: false, title: 'Approve the schedule' })) act('/approve', {}, 'Approved.');
  });
  el.querySelector('#return')?.addEventListener('click', () => modal({
    title: 'Return the schedule', submitLabel: 'Return',
    body: html`<label class="field"><span>What to fix</span><textarea name="note" rows="3" required></textarea></label>`,
    onSubmit: (f) => act('/return', formData(f), 'Returned to the registrar.'),
  }));
  el.querySelector('#version')?.addEventListener('click', async () => {
    if (await confirmDialog('Make a new version to change this schedule? This one stays in use until the new version is approved.', { confirmLabel: 'New version', danger: false, title: 'New version' })) act('/version', {}, 'New version started.');
  });
  el.querySelector('#copy')?.addEventListener('click', () => modal({
    title: 'Copy to another term', submitLabel: 'Copy',
    body: html`<label class="field"><span>Term</span><select name="termId">${opts.terms.filter((t) => t.id !== s.termId).map((t) => option(t.id, t.name))}</select></label><p class="muted small">A draft with the same lines and scope: change what differs, then submit it.</p>`,
    onSubmit: (f) => act('/copy', formData(f), 'Copied as a draft.'),
  }));
  el.querySelector('#delete')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Delete this draft schedule?'))) return;
    await api.del(`/api/fees/schedules/${s.id}`);
    toast('Deleted.');
    location.hash = `#${base()}`;
  });
  el.querySelector('#csv').addEventListener('click', () => downloadFile(`fee-schedule-${s.termName}-${s.scope}.csv`.replace(/[^\w.-]+/g, '-'), toCsv([
    ['Term', 'Campus', 'Applies to', 'Version', 'Status', 'Fee', 'Kind', 'Subject', 'Amount', 'Per', 'Revenue item', 'Account', 'Fund', 'Covered by FHE (to confirm)'],
    ...s.lines.map((l) => [s.termName, s.campusName, s.scope, s.version, SCHEDULE_STATUS[s.status], l.label, feeKind(l.kind)?.short || l.kind, l.kind === 'subject' ? s.courses[l.courseId] || '' : '', Number(l.amount).toFixed(2), perText(l, labBasis), l.itemName, l.code, l.fund, l.fhe ? 'Yes' : 'No']),
  ])));
}

// The rules: each one a default to confirm against RA 10931 and the school's policy.
export async function feeRulesView(el) {
  const s = await api.get('/api/fees/settings');
  const edit = can('academic.fees');
  const dis = edit ? '' : 'disabled';
  mount(el, html`
    ${pageHead('Fee schedules', 'The rules for assessments, free higher education and scholarships. Each one is a default: to confirm against RA 10931 and the school\'s policy.')}
    ${tabs('rules')}
    ${!edit ? html`<div class="notice info">${icon('lock')}<p>The registrar and the accountant change these rules.</p></div>` : ''}
    <form class="cols" id="rules">
      <section class="card">
        <div class="card-head"><h2>${icon('coins')} Assessment and enrollment</h2>${TO_CONFIRM}</div>
        <label class="field"><span>Laboratory fee</span><select name="labFeeBasis" ${dis}>${option('unit', 'Per laboratory unit', s.labFeeBasis === 'unit')}${option('subject', 'Per subject with a laboratory', s.labFeeBasis === 'subject')}</select><span class="hint">A schedule keeps the basis it was approved with.</span></label>
        <label class="field"><span>Officially enrolled when</span><select name="enrollRule" ${dis}>${option('full', 'Paid in full, or nothing to pay', s.enrollRule === 'full')}${option('downpayment', 'A down payment is made', s.enrollRule === 'downpayment')}</select><span class="hint">Nothing to pay (free higher education and grants cover everything) always counts. The registrar can also enroll a student before payment, with the reason.</span></label>
        <label class="field"><span>Down payment (% of the net payable)</span><input type="number" name="downPaymentPercent" min="1" max="100" value="${s.downPaymentPercent}" ${dis} /></label>
        <label class="check-row"><input type="checkbox" name="orderAfterFhe" ${s.orderAfterFhe !== false ? 'checked' : ''} ${dis} /><span><strong>Order of payment only after the FHE decision.</strong> No order of payment while free higher education needs the registrar's review (confirm or decide it first); Assess all and the bulk orders skip those students and list them.</span></label>
        <label class="field"><span>UniFAST: results that mean "validated"</span><input name="unifastValidValues" value="${s.unifastValidValues.join(', ')}" ${dis} /><span class="hint">Comma-separated; anything else in the file's result column is "not validated". To confirm with a sample file.</span></label>
      </section>
      <section class="card">
        <div class="card-head"><h2>${icon('cap')} Free higher education (RA 10931)</h2>${TO_CONFIRM}</div>
        <p class="muted small">ATLAS checks each rule from the student's record; the registrar confirms, or decides otherwise with a reason.</p>
        <label class="check-row"><input type="checkbox" name="citizen" ${s.fhe.citizen ? 'checked' : ''} ${dis} /><span>Filipino citizens only (the citizenship on the record)</span></label>
        <label class="check-row"><input type="checkbox" name="firstDegree" ${s.fhe.firstDegree ? 'checked' : ''} ${dis} /><span>First undergraduate degree only (no earlier bachelor's degree on the record)</span></label>
        <label class="check-row"><input type="checkbox" name="residency" ${s.fhe.residency ? 'checked' : ''} ${dis} /><span>Within the maximum residency</span></label>
        <div class="grid two">
          <label class="field"><span>Years allowed beyond the program length</span><input type="number" name="extraYears" min="0" max="5" value="${s.fhe.extraYears}" ${dis} /></label>
          <label class="field"><span>Program length without a curriculum (years)</span><input type="number" name="programYears" min="1" max="8" value="${s.fhe.programYears}" ${dis} /></label>
        </div>
        <label class="check-row"><input type="checkbox" name="notDisqualified" ${s.fhe.notDisqualified ? 'checked' : ''} ${dis} /><span>Not disqualified (none of the reasons below marked)</span></label>
        <label class="field"><span>Reasons for disqualification (one per line)</span><textarea name="disqualifications" rows="4" ${dis}>${s.fhe.disqualifications.join('\n')}</textarea></label>
      </section>
      <section class="card">
        <div class="card-head"><h2>${icon('sparkle')} Scholarship and grant types</h2></div>
        <label class="field"><span>One per line</span><textarea name="grantTypes" rows="6" ${dis}>${s.grantTypes.map((g) => g.label).join('\n')}</textarea><span class="hint">A type used by a scholarship on record cannot be removed.</span></label>
        ${edit ? html`<div class="actions end"><button class="btn primary" type="submit">Save the rules</button></div>` : ''}
      </section>
    </form>`);
  el.querySelector('#rules').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const v = formData(f);
    const lines = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);
    const types = lines(v.grantTypes).map((label) => ({ id: s.grantTypes.find((g) => g.label === label)?.id || '', label }));
    try {
      await api.put('/api/fees/settings', {
        labFeeBasis: v.labFeeBasis, enrollRule: v.enrollRule, downPaymentPercent: v.downPaymentPercent, unifastValidValues: v.unifastValidValues, orderAfterFhe: f.orderAfterFhe.checked,
        fhe: { citizen: f.citizen.checked, firstDegree: f.firstDegree.checked, residency: f.residency.checked, notDisqualified: f.notDisqualified.checked, extraYears: v.extraYears, programYears: v.programYears, disqualifications: lines(v.disqualifications) },
        grantTypes: types,
      });
      toast('Rules saved.');
      feeRulesView(el);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

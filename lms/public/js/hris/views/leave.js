// Leave & approvals: requests, leave balances and credits, one employee's leave, leave types.
// From the Lancaster ERP (public/js/views/leave.js there).
import { api } from '../../api.js';
import { pageHead, badgesChanged } from '../../shell.js';
import { icon } from '../../icons.js';
import { REQUEST_STATUS, LEAVE_GENDERS, statusLabel } from '/shared/leave.js';
import { entryLabel, mergeReminders } from '/shared/merf.js';
import { html, mount, fmtDate, fmtTime, badge, toast, modal, confirmDialog, today } from '../../ui.js';
import { hr, can } from '../state.js';
import { viewAttachment } from '../attachments.js';

const STATUS_BADGE = { pending: 'amber', approved: 'green', rejected: 'gray', cancelled: 'gray', returned: 'blue' };
// statusBadge(request) (or a status alone, for older callers).
export const statusBadge = (r) => (typeof r === 'string' ? badge(REQUEST_STATUS[r] || r, STATUS_BADGE[r]) : badge(statusLabel(r), STATUS_BADGE[r.status]));
export const kindBadge = (r) => (r.kind === 'remote' ? badge('Remote work', 'blue') : r.kind === 'merf' ? badge('MERF', 'amber') : badge(r.typeName, 'brand'));
// A MERF's missing entries and the times asked for: "Lunch in 12:58 · Time out 17:05".
export const merfEntries = (r) => (r.missing || []).map((k) => `${entryLabel(k)} ${fmtTime(r.entries?.[k])}`).join(' · ');
// What the request is, in the lists: the kind, and for a MERF its number and entries.
export const requestCell = (r) => (r.kind === 'merf'
  ? html`${kindBadge(r)} <strong class="merf-no">${r.no}</strong><small>Missing time entries: ${merfEntries(r)}</small>`
  : kindBadge(r));
// How long a pending request has waited, and whether ATLAS reminded the approvers or told the HR managers.
export const waitingCell = (r) => {
  const w = r.waiting;
  if (!w) return '';
  if (!w.days && !w.remindedAt && !w.escalatedAt) return '';
  return html`<small class="waiting">${w.days ? `Waiting ${w.days} day${w.days === 1 ? '' : 's'}` : ''}${w.escalatedAt ? html` ${badge('Escalated', 'red')}` : w.remindedAt ? html` ${badge('Reminder sent', 'amber')}` : ''}</small>`;
};
// Medical certificate on a request: a link to open it, or a warning if one is required and missing.
export const certificateCell = (r, url) => r.attachment?.withheld
  ? html`<small class="muted">${icon('paperclip', 14)} Certificate on file (HR)</small>`
  : r.attachment
  ? html`<small><button type="button" class="link cert-link" data-cert="${r.id}" data-cert-url="${url}">${icon('paperclip', 14)} Medical certificate</button></small>`
  : r.certificateRequired && ['pending', 'approved'].includes(r.status) ? html`<small>${badge('Certificate missing', 'amber')}</small>` : '';
export const dateRange = (r) => (r.kind === 'merf' ? fmtDate(r.date) : r.startDate === r.endDate ? fmtDate(r.startDate) : `${fmtDate(r.startDate, { month: 'short', day: 'numeric' })} – ${fmtDate(r.endDate)}`);

const TABS = [
  ['requests', 'Requests'],
  ['balances', 'Leave balances'],
  ['employee', 'Employee leave', 'leave.adjust'],
  ['types', 'Leave types'],
];

export async function leaveView(el, _params, query) {
  const tabs = TABS.filter(([, , perm]) => !perm || can(perm));
  const tab = tabs.some(([k]) => k === query.tab) ? query.tab : 'requests';
  mount(el, html`
    ${pageHead('Leave & approvals', can('leave.approve') ? 'Approve leave, remote-work and missing time entries (MERF) requests from employees at this campus, and manage leave credits.' : 'Review requests and leave credits. HR managers and administrators approve requests.')}
    <nav class="tabs">${tabs.map(([k, label]) => html`<a href="#/leave?tab=${k}" class="${k === tab ? 'active' : ''}">${label}</a>`)}</nav>
    <div id="tab-body"></div>`);
  const body = el.querySelector('#tab-body');
  if (tab === 'requests') return requestsTab(body, query);
  if (tab === 'balances') return balancesTab(body, query);
  if (tab === 'employee') return employeeLeaveTab(body, query);
  return typesTab(body);
}

// ---------- Requests ----------

async function requestsTab(el, query) {
  const state = { status: query.status ?? 'pending' };

  const reminders = mergeReminders(hr.settings?.requestReminders);
  async function load() {
    const list = await api.get(`/api/hris/requests${state.status ? `?status=${state.status}` : ''}`);
    mount(el, html`
      <div class="toolbar">
        <select id="f-status" aria-label="Status">
          ${[['pending', 'Pending'], ['returned', 'Returned (MERF)'], ['approved', 'Approved'], ['rejected', 'Rejected or disapproved'], ['cancelled', 'Cancelled'], ['', 'All']].map(([v, l]) => html`<option value="${v}" ${v === state.status ? 'selected' : ''}>${l}</option>`)}
        </select>
        <span class="muted small">${list.length} request${list.length === 1 ? '' : 's'}</span>
      </div>
      <section class="card">
        <div class="notice info never-auto">${icon('bell', 18)}<div>Requests are never approved automatically. A request waiting ${reminders.remindDays} days reminds its approvers once; at ${reminders.escalateDays} days the HR managers are told and it shows as <strong>Escalated</strong>.${can('hris.settings') ? html` Change the days under <a href="#/settings?section=requests">HR settings</a>.` : ''}</div></div>
        ${list.length
          ? html`<div class="table-scroll"><table class="table">
              <thead><tr><th>Employee</th><th>Request</th><th>Dates</th><th class="num">Days</th><th>Reason</th><th>Status</th><th></th></tr></thead>
              <tbody>${list.map((r) => html`<tr>
                <td><strong>${r.employeeName}</strong><small>${r.employeeNo}${r.department ? ` · ${r.department}` : ''}</small></td>
                <td>${requestCell(r)}${certificateCell(r, `/api/hris/requests/${r.id}/attachment`)}</td>
                <td>${dateRange(r)}<small>Filed ${fmtDate(r.filedAt.slice(0, 10))}</small>${waitingCell(r)}</td>
                <td class="num">${r.kind === 'merf' ? '—' : r.days}</td>
                <td class="notes">${r.detailsWithheld ? html`<span class="muted">Shown to HR only</span>` : r.reason}</td>
                <td>${statusBadge(r)}${r.decidedByName ? html`<small>by ${r.decidedByName}${r.decisionNote ? html`: “${r.decisionNote}”` : ''}</small>` : ''}${r.cancelledByName ? html`<small>cancelled by ${r.cancelledByName}</small>` : ''}</td>
                <td class="row-actions">${can('leave.approve')
                  ? r.status === 'pending'
                    ? r.kind === 'merf'
                      ? html`<button class="btn primary sm" data-approve="${r.id}" aria-label="Approve the request of ${r.employeeName}, ${dateRange(r)}">Approve</button> <button class="btn sm" data-return="${r.id}" aria-label="Return the request of ${r.employeeName}, ${dateRange(r)}">Return</button> <button class="btn sm" data-reject="${r.id}" aria-label="Disapprove the request of ${r.employeeName}, ${dateRange(r)}">Disapprove</button>`
                      : html`<button class="btn primary sm" data-approve="${r.id}" aria-label="Approve the request of ${r.employeeName}, ${dateRange(r)}">Approve</button> <button class="btn sm" data-reject="${r.id}" aria-label="Reject the request of ${r.employeeName}, ${dateRange(r)}">Reject</button>`
                    : r.status === 'approved' && r.kind !== 'merf' ? html`<button class="link danger" data-cancel="${r.id}" aria-label="Cancel the request of ${r.employeeName}, ${dateRange(r)}">Cancel</button>` : ''
                  : ''}</td>
              </tr>`)}</tbody>
            </table></div>`
          : html`<p class="muted" style="margin-top:12px">${state.status === 'pending' ? 'No requests waiting for approval.' : 'No requests.'}</p>`}
      </section>`);

    el.querySelector('#f-status').addEventListener('change', (e) => {
      state.status = e.target.value;
      load();
    });
    el.querySelector('tbody')?.addEventListener('click', (e) => {
      const t = e.target;
      const cert = t.closest('[data-cert-url]');
      if (cert) return viewAttachment(cert.dataset.certUrl).catch((err) => toast(err.message, 'error'));
      const r = list.find((x) => x.id === (t.dataset.approve || t.dataset.reject || t.dataset.cancel || t.dataset.return));
      if (!r) return;
      const action = t.dataset.approve ? 'approve' : t.dataset.reject ? 'reject' : t.dataset.return ? 'return' : 'cancel';
      const merf = r.kind === 'merf';
      const what = merf ? `${r.employeeName}: ${r.no}, ${fmtDate(r.date)}` : `${r.employeeName}: ${r.typeName}, ${dateRange(r)} (${r.days} day${r.days === 1 ? '' : 's'})`;
      const { form } = modal({
        title: { approve: merf ? 'Approve MERF' : 'Approve request', reject: merf ? 'Disapprove MERF' : 'Reject request', return: 'Return MERF to the employee', cancel: 'Cancel approved request' }[action],
        submitLabel: { approve: 'Approve', reject: merf ? 'Disapprove' : 'Reject', return: 'Return with this note', cancel: 'Cancel request' }[action],
        body: html`<p><strong>${what}</strong></p>
          ${merf ? html`<p>Missing time entries: <strong>${merfEntries(r)}</strong></p>` : ''}
          ${r.reason ? html`<p class="muted">“${r.reason}”</p>` : ''}
          ${r.attachment ? html`<p><button type="button" class="link" data-open-cert>${icon('paperclip', 14)} Open the ${merf ? 'attachment' : 'medical certificate'}</button></p>` : r.certificateRequired && action === 'approve' ? html`<div class="notice"><p>No medical certificate is attached. This request can't be approved until the employee attaches one under Leave &amp; requests.</p></div>` : ''}
          <p class="muted small">${{
            approve: merf ? 'The times are written into the employee\'s DTR for that day, and the day keeps this MERF\'s number, who approved it and when. HR can still edit the day under Attendance (DTR).' : r.kind === 'remote' ? 'Each work day in the range is marked as remote work in the DTR and counts as a full day.' : 'Each work day in the range is recorded as leave in the DTR and deducted from the balance.',
            reject: merf ? 'Nothing is written into the DTR. The employee sees the disapproval and your note.' : 'The employee will see the rejection and your note.',
            return: 'The MERF goes back to the employee with your note. They correct it and resubmit it, or withdraw it.',
            cancel: 'The leave or remote-work days this request added to the DTR are removed, and leave credits are returned.',
          }[action]}</p>
          <label class="field"><span>${action === 'return' ? 'What to correct (required)' : 'Note to the employee (optional)'}</span><input name="note" maxlength="500" ${action === 'return' ? 'required' : ''} /></label>`,
        onSubmit: async (f) => {
          // the times shown here: refused when the employee has corrected them since (hris-leave.js checkSeen)
          const saved = await api.post(`/api/hris/requests/${r.id}/${action}`, { note: new FormData(f).get('note'), ...(merf && action === 'approve' ? { expect: { status: 'pending', startDate: r.startDate || r.date, entries: r.entries } } : {}) });
          const done = { approve: merf ? 'MERF approved: the times are in the DTR.' : 'Request approved.', reject: merf ? 'MERF disapproved.' : 'Request rejected.', return: 'MERF returned to the employee.', cancel: 'Request cancelled.' }[action];
          toast(saved.warning ? `${done} ${saved.warning}` : done);
          badgesChanged();
          load();
        },
      });
      if (action !== 'approve') form.querySelector('[type=submit]').classList.add('danger');
      form.querySelector('[data-open-cert]')?.addEventListener('click', () => viewAttachment(`/api/hris/requests/${r.id}/attachment`).catch((err) => toast(err.message, 'error')));
    });
  }
  await load();
}

// ---------- Balances ----------

async function balancesTab(el, query) {
  const thisYear = new Date().getFullYear();
  const state = { year: Number(query.year) || thisYear };
  // Balances are counted by calendar year.

  async function load() {
    const rows = await api.get(`/api/hris/leave-balances?year=${state.year}`);
    // Show leave types that have a limit for someone this year, plus all tracked active ones.
    const types = hr.leaveTypes.filter((t) => t.active && (t.annualCredits != null || rows.some((r) => r.balances.find((b) => b.leaveTypeId === t.id)?.overridden)));
    mount(el, html`
      <div class="toolbar">
        <label class="inline">Year <select id="f-year">${[thisYear - 1, thisYear, thisYear + 1].map((y) => html`<option ${y === state.year ? 'selected' : ''}>${y}</option>`)}</select></label>
        <span class="muted small">Remaining of credits. Click a cell to change an employee's credits for the year.</span>
      </div>
      <section class="card scroll-x">
        ${rows.length
          ? html`<table class="table balances">
              <thead><tr><th>Employee</th>${types.map((t) => html`<th class="center" title="${t.name}" data-label="${t.name}">${t.code}<small>${t.annualCredits ?? '—'} / yr</small></th>`)}</tr></thead>
              <tbody>${rows.map((r) => html`<tr>
                <td><strong>${r.name}</strong><small>${r.employeeNo}</small></td>
                ${types.map((t) => {
                  const b = r.balances.find((x) => x.leaveTypeId === t.id);
                  if (!b.offered) return html`<td class="center"><span class="muted small" title="Not offered to this employee">n/a</span></td>`;
                  const low = b.remaining !== null && b.remaining <= 0;
                  const inner = html`<strong>${b.remaining ?? '∞'}</strong><span>/ ${b.credits == null ? '—' : b.credits + b.adjusted}</span>
                    ${b.used || b.pending ? html`<small>${b.used} used${b.pending ? `, ${b.pending} pending` : ''}</small>` : ''}`;
                  // Only HR managers and administrators change credits; others see them.
                  return can('leave.adjust')
                    ? html`<td class="center"><button class="cell-btn ${low ? 'low' : ''} ${b.overridden ? 'override' : ''}" data-emp="${r.employeeId}" data-type="${t.id}">${inner}</button></td>`
                    : html`<td class="center"><span class="cell-btn readonly ${low ? 'low' : ''}">${inner}</span></td>`;
                })}
              </tr>`)}</tbody>
            </table>
            <p class="muted small pad">Used days are counted from leave recorded in the DTR. A gold outline means the credits were changed for that employee; "n/a" means the leave type isn't offered to them.${can('leave.adjust') ? html` To change one person's leave in detail, use <a href="#/leave?tab=employee">Employee leave</a>.` : ''}</p>`
          : html`<p class="muted pad">No active employees at this campus.</p>`}
      </section>`);

    el.querySelector('#f-year').addEventListener('change', (e) => {
      state.year = Number(e.target.value);
      load();
    });
    el.querySelector('tbody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-emp]');
      if (!btn) return;
      const row = rows.find((r) => r.employeeId === btn.dataset.emp);
      const b = row.balances.find((x) => x.leaveTypeId === btn.dataset.type);
      const type = hr.leaveTypes.find((t) => t.id === b.leaveTypeId);
      modal({
        title: `${b.name}: ${row.name}`,
        submitLabel: 'Save credits',
        body: html`<p class="muted small">${state.year} · used ${b.used} · pending ${b.pending}${b.adjusted ? ` · adjusted ${b.adjusted > 0 ? '+' : ''}${b.adjusted}` : ''} · default ${type.annualCredits ?? 'no limit'}</p>
          <label class="field"><span>Credits for ${state.year} (days)</span><input type="number" name="credits" min="0" max="366" step="0.5" value="${b.overridden ? b.credits : ''}" placeholder="${type.annualCredits ?? 'No limit'}" />
          <small class="muted">Leave blank to use the default for ${b.name}. Use this for carry-over, prorated new hires or adjustments.</small></label>`,
        onSubmit: async (f) => {
          const v = new FormData(f).get('credits');
          await api.put('/api/hris/leave-credits', { employeeId: row.employeeId, year: state.year, leaveTypeId: b.leaveTypeId, credits: v === '' ? null : Number(v) });
          toast('Leave credits updated.');
          load();
        },
      });
    });
  }
  await load();
}

// ---------- One employee (administrators) ----------

const SOURCE = { request: ['Approved request', 'green'], admin: ['Recorded by admin', 'blue'], attendance: ['Entered in DTR', 'gray'] };
const signed = (n) => `${n > 0 ? '+' : ''}${n}`;

async function employeeLeaveTab(el, query) {
  const thisYear = new Date().getFullYear();
  const employees = (await api.get('/api/hris/employees')).sort((a, b) => a.lastName.localeCompare(b.lastName));
  if (!employees.length) return mount(el, html`<div class="card empty"><h2>No employees yet</h2><p>Add employee records first, under Employees.</p></div>`);
  const state = { employeeId: employees.some((e) => e.id === query.employee) ? query.employee : employees.find((e) => e.status === 'Active')?.id || employees[0].id, year: Number(query.year) || thisYear };
  let data;

  const typeOptions = (selected, filter = () => true) => data.balances.filter(filter).map((b) => html`<option value="${b.leaveTypeId}" ${b.leaveTypeId === selected ? 'selected' : ''}>${b.name}</option>`);
  const done = (msg) => (result) => {
    data = result;
    render();
    toast(result.warning ? `${msg} ${result.warning}` : msg, result.warning ? 'error' : 'ok');
  };

  function openCredits(b) {
    const type = hr.leaveTypes.find((t) => t.id === b.leaveTypeId);
    modal({
      title: `${b.name} credits: ${data.employee.name}`,
      submitLabel: 'Save credits',
      body: html`<label class="field"><span>Credits for ${state.year} (days)</span><input type="number" name="credits" min="0" max="366" step="0.5" value="${b.overridden ? b.credits : ''}" placeholder="${type?.annualCredits ?? 'No limit'}" />
        <small class="muted">The yearly allowance for this person. Leave blank to use the school default (${type?.annualCredits ?? 'no limit'}). For one-off changes like carry-over, use Adjust instead, so there is a reason on record.</small></label>`,
      onSubmit: async (f) => {
        const v = new FormData(f).get('credits');
        await api.put('/api/hris/leave-credits', { employeeId: state.employeeId, year: state.year, leaveTypeId: b.leaveTypeId, credits: v === '' ? null : Number(v) });
        done('Credits saved.')(await api.get(`/api/hris/employees/${state.employeeId}/leave?year=${state.year}`));
      },
    });
  }

  function openAdjust(b) {
    modal({
      title: `Adjust leave: ${data.employee.name}`,
      submitLabel: 'Save adjustment',
      body: html`<div class="grid two">
        <label class="field"><span>Leave type</span><select name="leaveTypeId">${typeOptions(b?.leaveTypeId, (x) => x.offered && x.credits != null)}</select></label>
        <label class="field"><span>Days (use minus to take away)</span><input type="number" name="days" step="0.5" min="-366" max="366" required placeholder="e.g. 2 or -1" /></label>
        <label class="field span-2"><span>Reason</span><input name="reason" maxlength="300" required placeholder="e.g. Carry-over from ${state.year - 1}, offset for weekend work, correction" /></label>
      </div><p class="muted small">Applies to ${state.year}. Each adjustment is kept on record with your name.</p>`,
      onSubmit: async (f) => done('Adjustment saved.')(await api.post(`/api/hris/employees/${state.employeeId}/leave-adjustments`, { ...Object.fromEntries(new FormData(f)), year: state.year })),
    });
  }

  function openRecord(b) {
    const start = state.year === thisYear ? today() : `${state.year}-01-01`;
    modal({
      title: `Record leave: ${data.employee.name}`,
      submitLabel: 'Record leave',
      body: html`<div class="grid two">
        <label class="field span-2"><span>Leave type</span><select name="leaveTypeId">${typeOptions(b?.leaveTypeId, (x) => x.offered && x.active)}</select></label>
        <label class="field"><span>From</span><input type="date" name="startDate" value="${start}" required /></label>
        <label class="field"><span>To</span><input type="date" name="endDate" value="${start}" required /></label>
        <label class="field span-2"><span>Note (optional)</span><input name="note" maxlength="200" placeholder="e.g. Filed on paper, approved by the manager" /></label>
        <label class="field check span-2"><input type="checkbox" name="allowOverdraw" /> <span>Allow going over the balance</span></label>
      </div><p class="muted small">Adds one leave day to the DTR for each scheduled work day in the range. Use this for leave taken outside the system. Days that already have attendance are not overwritten.</p>`,
      onSubmit: async (f) => {
        const fd = new FormData(f);
        const result = await api.post(`/api/hris/employees/${state.employeeId}/leave-days`, { leaveTypeId: fd.get('leaveTypeId'), startDate: fd.get('startDate'), endDate: fd.get('endDate'), note: fd.get('note'), allowOverdraw: fd.has('allowOverdraw') });
        done(`${result.recorded} leave day${result.recorded === 1 ? '' : 's'} recorded.`)(result);
      },
    });
  }

  function render() {
    const e = data.employee;
    const offeredTypes = data.balances.filter((b) => b.offered);
    mount(el, html`
      <div class="toolbar">
        <label class="inline">Employee <select id="f-emp">${employees.map((x) => html`<option value="${x.id}" ${x.id === state.employeeId ? 'selected' : ''}>${x.lastName}, ${x.firstName} (${x.employeeNo})${x.status === 'Active' ? '' : ` · ${x.status}`}</option>`)}</select></label>
        <label class="inline">Year <select id="f-year">${[thisYear - 1, thisYear, thisYear + 1].map((y) => html`<option ${y === state.year ? 'selected' : ''}>${y}</option>`)}</select></label>
        <span class="spacer"></span>
        <button class="btn" id="adjust">Adjust balance</button>
        <button class="btn primary" id="record">${icon('plus', 16)} Record leave</button>
      </div>
      <p class="muted small toolbar-note">${e.name} · ${e.employeeNo}${e.department ? ` · ${e.department}` : ''}${e.hireDate ? ` · hired ${fmtDate(e.hireDate)}` : ''} · ${offeredTypes.length} of ${data.balances.length} leave types offered</p>

      <section class="card scroll-x">
        <h2 class="pad">Leave types and balances, ${state.year}</h2>
        <table class="table emp-leave">
          <thead><tr><th>Leave type</th><th>Gets it?</th><th class="num">Credits</th><th class="num">Adjusted</th><th class="num">Used</th><th class="num">Pending</th><th class="num">Remaining</th><th></th></tr></thead>
          <tbody>${data.balances.map((b) => {
            const type = hr.leaveTypes.find((t) => t.id === b.leaveTypeId) || {};
            const byDefault = type.appliesTo !== 'selected';
            const custom = b.offered !== byDefault;
            if (b.eligible === false) {
              return html`<tr class="not-offered">
                <td><strong>${b.name}</strong><small>${b.code} · ${b.paid ? 'paid' : 'unpaid'}${b.active ? '' : ' · inactive'}</small></td>
                <td><label class="switch"><input type="checkbox" disabled /><span class="track"></span><span>No</span></label><small>${LEAVE_GENDERS[b.gender]}</small></td>
                <td colspan="6" class="muted small" data-label="Details">${LEAVE_GENDERS[b.gender]}; ${e.gender ? `${e.name.split(' ')[0]}'s record says ${e.gender}` : html`no gender on ${e.name.split(' ')[0]}'s record. <a href="#/employees/${e.id}/edit">Set it</a>`}${b.used ? ` · ${b.used} day(s) already recorded this year` : ''}</td>
              </tr>`;
            }
            return html`<tr class="${b.offered ? '' : 'not-offered'}">
              <td><strong>${b.name}</strong><small>${b.code} · ${b.paid ? 'paid' : 'unpaid'}${b.active ? '' : ' · inactive'}</small></td>
              <td><label class="switch"><input type="checkbox" data-access="${b.leaveTypeId}" ${b.offered ? 'checked' : ''} /><span class="track"></span><span>${b.offered ? 'Yes' : 'No'}</span></label>
                <small>${custom ? html`set for ${e.name.split(' ')[0]} · <button type="button" class="link" data-reset="${b.leaveTypeId}">use default</button>` : byDefault ? (b.gender ? LEAVE_GENDERS[b.gender].toLowerCase() : 'everyone gets it') : 'selected employees only'}</small></td>
              ${b.offered
                ? html`<td class="num"><button type="button" class="link" data-credits="${b.leaveTypeId}" title="Change credits">${b.credits ?? 'No limit'}</button>${b.overridden ? html`<small>custom</small>` : ''}</td>
                  <td class="num">${b.adjusted ? signed(b.adjusted) : html`<span class="muted">—</span>`}</td>
                  <td class="num">${b.used}</td><td class="num">${b.pending || html`<span class="muted">—</span>`}</td>
                  <td class="num"><strong class="${b.remaining !== null && b.remaining < 0 ? 'negative' : ''}">${b.remaining ?? '∞'}</strong></td>
                  <td class="row-actions">${b.credits != null ? html`<button class="link" data-adjust="${b.leaveTypeId}">Adjust</button>` : ''}${b.active ? html`<button class="link" data-record="${b.leaveTypeId}">Record</button>` : ''}</td>`
                : html`<td colspan="6" class="muted small" data-label="Details">Not offered to ${e.name.split(' ')[0]}${b.used ? ` · ${b.used} day(s) already recorded this year` : ''}</td>`}
            </tr>`;
          })}</tbody>
        </table>
        <p class="muted small pad">Remaining = credits + adjustments − used − pending. Turning a leave type off stops ${e.name.split(' ')[0]} from filing it; days already taken stay in the DTR.</p>
      </section>

      <div class="cols">
        <section class="card">
          <h2>Adjustments in ${state.year}</h2>
          ${data.adjustments.length
            ? html`<div class="scroll-x"><table class="table compact"><thead><tr><th>Date</th><th>Leave</th><th class="num">Days</th><th>Reason</th><th></th></tr></thead>
                <tbody>${data.adjustments.map((a) => html`<tr><td>${fmtDate(a.at.slice(0, 10))}<small>by ${a.by}</small></td><td>${a.typeName}</td>
                  <td class="num"><strong class="${a.days < 0 ? 'negative' : ''}">${signed(a.days)}</strong></td><td>${a.reason}</td>
                  <td class="row-actions"><button class="link danger" data-del-adj="${a.id}">Remove</button></td></tr>`)}</tbody></table></div>`
            : html`<p class="muted">No adjustments. Use <strong>Adjust balance</strong> for carry-over, offsets or corrections.</p>`}
        </section>
        <section class="card">
          <h2>Leave taken in ${state.year}</h2>
          ${data.leaveDays.length
            ? html`<div class="scroll-x"><table class="table compact"><thead><tr><th>Date</th><th>Leave</th><th>From</th><th></th></tr></thead>
                <tbody>${data.leaveDays.map((d) => html`<tr><td>${fmtDate(d.date)}</td><td>${d.typeName}${d.paid ? '' : html` <small>unpaid</small>`}</td>
                  <td>${badge(...SOURCE[d.source])}</td>
                  <td class="row-actions">${d.source === 'request' ? html`<a class="link" href="#/leave?tab=requests&status=approved">Cancel via request</a>` : html`<button class="link danger" data-del-day="${d.id}">Remove</button>`}</td></tr>`)}</tbody></table></div>`
            : html`<p class="muted">No leave recorded this year.</p>`}
        </section>
      </div>`);

    el.querySelector('#f-emp').addEventListener('change', (ev) => load(ev.target.value, state.year));
    el.querySelector('#f-year').addEventListener('change', (ev) => load(state.employeeId, Number(ev.target.value)));
    el.querySelector('#adjust').addEventListener('click', () => openAdjust());
    el.querySelector('#record').addEventListener('click', () => openRecord());
  }

  el.addEventListener('change', async (ev) => {
    const id = ev.target.dataset?.access;
    if (!id) return;
    const type = hr.leaveTypes.find((t) => t.id === id) || {};
    const want = ev.target.checked;
    // Back to the default when the choice matches it, so a later change to the type applies to this person too.
    const offered = want === (type.appliesTo !== 'selected') ? null : want;
    try {
      done(want ? `${type.name} is now offered to ${data.employee.name}.` : `${type.name} removed for ${data.employee.name}.`)(
        await api.put(`/api/hris/employees/${state.employeeId}/leave-access`, { leaveTypeId: id, offered, year: state.year }));
    } catch (err) {
      toast(err.message, 'error');
      render();
    }
  });
  el.addEventListener('click', async (ev) => {
    const t = ev.target.closest('[data-reset],[data-credits],[data-adjust],[data-record],[data-del-adj],[data-del-day]');
    if (!t) return;
    const b = (id) => data.balances.find((x) => x.leaveTypeId === id);
    try {
      await act(t, b);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  async function act(t, b) {
    if (t.dataset.reset) return done('Back to the default for this leave type.')(await api.put(`/api/hris/employees/${state.employeeId}/leave-access`, { leaveTypeId: t.dataset.reset, offered: null, year: state.year }));
    if (t.dataset.credits) return openCredits(b(t.dataset.credits));
    if (t.dataset.adjust) return openAdjust(b(t.dataset.adjust));
    if (t.dataset.record) return openRecord(b(t.dataset.record));
    if (t.dataset.delAdj) {
      if (!(await confirmDialog('Remove this adjustment? The balance changes back.', { confirmLabel: 'Remove' }))) return;
      return done('Adjustment removed.')(await api.del(`/api/hris/employees/${state.employeeId}/leave-adjustments/${t.dataset.delAdj}`));
    }
    if (t.dataset.delDay) {
      const d = data.leaveDays.find((x) => x.id === t.dataset.delDay);
      if (!(await confirmDialog(`Remove ${d.typeName} on ${fmtDate(d.date)}? The day is taken out of the DTR and the credit is returned.`, { confirmLabel: 'Remove' }))) return;
      return done('Leave day removed.')(await api.del(`/api/hris/employees/${state.employeeId}/leave-days/${d.id}`));
    }
  }

  async function load(employeeId, year) {
    Object.assign(state, { employeeId, year });
    history.replaceState(null, '', `#/leave?tab=employee&employee=${employeeId}&year=${year}`);
    data = await api.get(`/api/hris/employees/${employeeId}/leave?year=${year}`);
    render();
  }
  await hr.refreshLeaveTypes();
  await load(state.employeeId, state.year);
}

// ---------- Types ----------

function typeForm(t = {}) {
  return html`<div class="grid two">
    <label class="field"><span>Code</span><input name="code" value="${t.code || ''}" maxlength="8" placeholder="e.g. BL" required /></label>
    <label class="field"><span>Name</span><input name="name" value="${t.name || ''}" placeholder="e.g. Birthday Leave" required /></label>
    <label class="field"><span>Annual credits (days)</span><input type="number" name="annualCredits" min="0" max="366" step="0.5" value="${t.annualCredits ?? ''}" /><small class="muted">Blank = no limit (not tracked).</small></label>
    <div class="field"><span>Pay</span>
      <label class="check"><input type="checkbox" name="paid" ${t.paid === false ? '' : 'checked'} /> Paid leave</label>
      <small class="muted">Unpaid leave is deducted like an absence.</small></div>
    <label class="field span-2"><span>Who gets it</span>
      <select name="appliesTo">
        <option value="all" ${t.appliesTo !== 'selected' ? 'selected' : ''}>Every employee (you can remove it for someone)</option>
        <option value="selected" ${t.appliesTo === 'selected' ? 'selected' : ''}>Only employees you add, under Employee leave</option>
      </select></label>
    <label class="field"><span>Limited to</span>
      <select name="gender">
        <option value="" ${t.gender ? '' : 'selected'}>Any gender</option>
        ${Object.entries(LEAVE_GENDERS).map(([k, v]) => html`<option value="${k}" ${t.gender === k ? 'selected' : ''}>${v}</option>`)}
      </select><small class="muted">Uses the gender on the employee record, e.g. maternity or paternity leave.</small></label>
    <label class="field"><span>Medical certificate needed when longer than (days)</span>
      <input type="number" name="certificateAfterDays" min="0" max="365" step="1" value="${t.certificateAfterDays ?? ''}" placeholder="Never" />
      <small class="muted">Blank = never. 3 = required for 4 or more work days; 0 = always.</small></label>
    <label class="field check span-2"><input type="checkbox" name="active" ${t.active === false ? '' : 'checked'} /> <span>Active (employees can file it)</span></label>
  </div>`;
}

async function typesTab(el) {
  async function load() {
    await hr.refreshLeaveTypes();
    const types = hr.leaveTypes;
    mount(el, html`
      <div class="toolbar"><span class="muted small">Leave types are the same at every campus.</span><span class="spacer"></span>${can('leave.adjust') ? html`<button class="btn primary" id="add-type">${icon('plus', 16)} Add leave type</button>` : ''}</div>
      <section class="card">
        <div class="scroll-x"><table class="table">
          <thead><tr><th>Code</th><th>Name</th><th>Pay</th><th class="num">Annual credits</th><th>Who gets it</th><th>Rules</th><th>Status</th><th></th></tr></thead>
          <tbody>${types.map((t) => html`<tr>
            <td><strong>${t.code}</strong></td><td>${t.name}</td>
            <td>${t.paid ? badge('Paid', 'green') : badge('Unpaid', 'gray')}</td>
            <td class="num">${t.annualCredits ?? 'No limit'}</td>
            <td>${t.appliesTo === 'selected' ? badge('Selected employees', 'blue') : 'Everyone'}${t.gender ? html`<small>${LEAVE_GENDERS[t.gender]}</small>` : ''}</td>
            <td>${t.certificateAfterDays != null ? html`<span class="small">Medical certificate ${t.certificateAfterDays === 0 ? 'always' : `over ${t.certificateAfterDays} day${t.certificateAfterDays === 1 ? '' : 's'}`}</span>` : html`<span class="muted">—</span>`}</td>
            <td>${t.active ? badge('Active', 'green') : badge('Inactive', 'gray')}</td>
            <td class="row-actions">${can('leave.adjust') ? html`<button class="link" data-edit="${t.id}">Edit</button><button class="link danger" data-delete="${t.id}">Delete</button>` : ''}</td>
          </tr>`)}</tbody>
        </table></div>
        <p class="muted small">Defaults follow common Philippine practice (Service Incentive Leave is at least 5 days under the Labor Code; maternity, paternity and solo parent leave follow RA 11210, RA 8187 and RA 11861). Adjust to school policy (for example, teachers' proportional vacation pay under DepEd and CHED rules).</p>
      </section>`);

    const read = (f) => {
      const fd = new FormData(f);
      return {
        code: fd.get('code'), name: fd.get('name'), annualCredits: fd.get('annualCredits'), paid: fd.has('paid'), active: fd.has('active'),
        appliesTo: fd.get('appliesTo'), gender: fd.get('gender'), certificateAfterDays: fd.get('certificateAfterDays'),
      };
    };
    el.querySelector('#add-type')?.addEventListener('click', () =>
      modal({ title: 'Add leave type', body: typeForm(), submitLabel: 'Add', onSubmit: async (f) => { await api.post('/api/hris/leave-types', read(f)); toast('Leave type added.'); load(); } }),
    );
    el.querySelector('tbody').addEventListener('click', async (e) => {
      const t = types.find((x) => x.id === (e.target.dataset.edit || e.target.dataset.delete));
      if (!t) return;
      if (e.target.dataset.edit) {
        modal({ title: `Edit ${t.name}`, body: typeForm(t), onSubmit: async (f) => { await api.put(`/api/hris/leave-types/${t.id}`, read(f)); toast('Leave type saved.'); load(); } });
      } else if (await confirmDialog(`Delete ${t.name}? Types that were already used can only be made inactive.`)) {
        try {
          await api.del(`/api/hris/leave-types/${t.id}`);
          toast('Leave type deleted.');
          load();
        } catch (err) {
          toast(err.message, 'error');
        }
      }
    });
  }
  await load();
}

// HR settings: the employer details printed on payslips, the default work schedule for new employee
// records, job applicants' accounts, the pool of applicants and sign-up fields, the recruitment
// stages, the assessment templates (position categories, criteria and weights, how the selection
// board's ratings are combined), the applicant documents (upload policy, default checklists), and the
// appointment papers (signatories, wording with merge fields; PL-025), the alerts and due dates (PL-053),
// and attendance and requests: the lunch break, the MERF window, reminders and escalation (PL-040, PL-041).
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { html, mount, toast, WEEKDAYS } from '../../ui.js';
import { icon } from '../../icons.js';
import { hr } from '../state.js';
import { mergeReminders, MERF_PERIODS_BACK_MAX, REMINDER_LIMITS } from '/shared/merf.js';
import { ROLES, HRIS_PERMISSION_LABELS } from '/shared/roles.js';
import { recruitmentSettingsCard, recruitmentStagesCard, signupFieldsCard, signupFieldsFrom } from './recruitment.js';
import { assessmentTemplatesCard } from './assess.js';
import { applicantDocsCard } from './documents.js';
import { appointmentPapersCard } from './appointment.js';
import { dueSettingsCard } from './due-dates.js';

// Which account types may do what in People (as on the ERP's Users & access page).
function accessMatrix() {
  const has = (role, p) => role.permissions.includes('*') || role.permissions.includes(p);
  const roles = Object.entries(ROLES).filter(([, r]) => HRIS_PERMISSION_LABELS.some(([p]) => has(r, p)));
  return html`<section class="card">
    <h2>Who can do what</h2>
    <p class="muted small">Account types with HR powers. Everyone with an employee record also has self-service (their own clock, attendance, requests and payslips). Accounts are created on an employee's record or by an administrator.</p>
    <div class="table-scroll"><table class="table compact matrix">
      <thead><tr><th>Permission</th>${roles.map(([, r]) => html`<th class="center">${r.label}</th>`)}</tr></thead>
      <tbody>${HRIS_PERMISSION_LABELS.map(([p, label]) => html`<tr><td>${label}</td>${roles.map(([, r]) => html`<td class="center">${has(r, p) ? html`${icon('check', 16)}<span class="sr-only">yes</span>` : html`<span class="sr-only">no</span>`}</td>`)}</tr>`)}</tbody>
    </table></div>
  </section>`;
}

export async function hrSettingsView(el, _params = {}, query = {}) {
  const [, people] = await Promise.all([hr.refreshSettings(), api.get('/api/hris/recruitment/settings')]);
  const s = hr.settings;
  mount(el, html`
    ${pageHead('HR settings', 'Used at every campus. Pay rules, contributions and tax tables are under Payroll setup.')}
    <form id="hr-form" class="stack" novalidate>
      <section class="card">
        <h2>Employer on payslips</h2>
        <div class="grid">
          <label class="field"><span>Employer name</span><input value="${s.employerName}" disabled /><span class="hint">The school name, set by an administrator in the Learn admin panel.</span></label>
          <label class="field span-2"><span>Address</span><input name="employerAddress" value="${s.employerAddress}" maxlength="300" placeholder="e.g. San Jose, Pili, Camarines Sur 4418" /></label>
          <label class="field"><span>Employer TIN</span><input name="employerTin" value="${s.employerTin}" maxlength="40" /></label>
        </div>
      </section>
      <section class="card">
        <h2>Default work schedule</h2>
        <p class="muted small">Filled in on new employee records; each record can have its own.</p>
        <div class="grid">
          <label class="field"><span>Shift start</span><input type="time" name="shiftStart" value="${s.schedule.shiftStart}" required /></label>
          <label class="field"><span>Shift end</span><input type="time" name="shiftEnd" value="${s.schedule.shiftEnd}" required /></label>
          <label class="field"><span>Unpaid break (minutes)</span><input type="number" name="breakMinutes" min="0" max="240" step="5" value="${s.schedule.breakMinutes}" /></label>
          <div class="field span-3"><span>Work days</span>
            <div class="days">${WEEKDAYS.map((d, i) => html`<label><input type="checkbox" name="workDays" value="${i}" ${s.schedule.workDays.includes(i) ? 'checked' : ''} /> ${d}</label>`)}</div>
          </div>
        </div>
      </section>
      <section class="card" id="attendance-requests">
        <h2>Attendance and requests</h2>
        <p class="muted small">How the DTR records a day, how far back a MERF (missing time entries) may go, and when waiting requests are followed up. The defaults are to confirm with HR.</p>
        <label class="field check"><input type="checkbox" name="recordLunch" ${s.recordLunch ? 'checked' : ''} /> <span class="stack-text"><strong>Record the lunch break (four entries a day)</strong><small class="hint muted">Time in, lunch out, lunch in and time out, as on CS Form 48. With both lunch entries, the break actually taken is deducted, and a break longer than the schedule's counts as late. Off: one time in and out a day, with the schedule's fixed break.</small></span></label>
        <label class="field"><span>Deductions for faculty</span><select name="facultyDeductions">
          <option value="proportional" ${s.facultyDeductions !== 'staff' ? 'selected' : ''}>Proportional to the teaching load</option>
          <option value="staff" ${s.facultyDeductions === 'staff' ? 'selected' : ''}>Like other staff (the work schedule)</option>
        </select><span class="hint">Proportional: a teacher with a teaching load on record (employee record → Teaching load) is charged only for the scheduled minutes missed, late, undertime or absent, at the daily rate ÷ 480 a minute, not a whole day for a missed class. To confirm with HR.</span></label>
        <div class="grid">
          <label class="field"><span>MERF: pay periods back</span><input type="number" name="merfPeriodsBack" min="0" max="${MERF_PERIODS_BACK_MAX}" step="1" value="${s.merfPeriodsBack ?? 1}" /><span class="hint">1: the current and the previous pay period. Never for a day in a finalized payroll.</span></label>
          <label class="field"><span>Remind the approvers after (days)</span><input type="number" name="remindDays" min="1" max="${REMINDER_LIMITS.remindMax}" step="1" value="${mergeReminders(s.requestReminders).remindDays}" /></label>
          <label class="field"><span>Escalate to the HR managers after (days)</span><input type="number" name="escalateDays" min="2" max="${REMINDER_LIMITS.escalateMax}" step="1" value="${mergeReminders(s.requestReminders).escalateDays}" /></label>
        </div>
        <div class="notice info">${icon('bell', 18)}<p>Requests are never approved automatically, however long they wait: unreviewed time would go into payroll. A MERF, leave or remote-work request waiting this long reminds its approvers once, then tells the HR managers once and shows as <strong>Escalated</strong>.</p></div>
      </section>
      ${recruitmentSettingsCard(people)}
      ${signupFieldsCard(people)}
      ${s.updatedAt ? html`<p class="muted small">Last changed by ${s.updatedBy} on ${new Date(s.updatedAt).toLocaleString('en-PH')}.</p>` : ''}
      <p class="form-error" hidden></p>
      <div class="actions end"><button class="btn primary" type="submit">Save HR settings</button></div>
    </form>
    <div id="stages-card"></div>
    <div id="assessment-card"></div>
    <div id="applicant-docs-card"></div>
    <div id="appointment-papers-card"></div>
    <div id="due-dates-card"></div>
    ${accessMatrix()}`);
  // Recruitment stages: a list with its own Save (HR settings → Recruitment stages; Settings center link).
  await Promise.all([recruitmentStagesCard(el.querySelector('#stages-card')), assessmentTemplatesCard(el.querySelector('#assessment-card')), applicantDocsCard(el.querySelector('#applicant-docs-card')), appointmentPapersCard(el.querySelector('#appointment-papers-card')), dueSettingsCard(el.querySelector('#due-dates-card'))]);
  const section = { stages: '#recruitment-stages', 'signup-fields': '#signup-fields', assessment: '#assessment-templates', pool: '#job-applicants', documents: '#applicant-documents', 'appointment-papers': '#appointment-papers', 'due-dates': '#due-dates', requests: '#attendance-requests' }[query.section];
  if (section) el.querySelector(section)?.scrollIntoView({ block: 'start' });
  const form = el.querySelector('#hr-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const errEl = form.querySelector('.form-error');
    try {
      await api.put('/api/hris/settings', {
        employerAddress: fd.get('employerAddress'), employerTin: fd.get('employerTin'),
        schedule: { shiftStart: fd.get('shiftStart'), shiftEnd: fd.get('shiftEnd'), breakMinutes: fd.get('breakMinutes'), workDays: fd.getAll('workDays').map(Number) },
        recordLunch: fd.has('recordLunch'), merfPeriodsBack: Number(fd.get('merfPeriodsBack')), facultyDeductions: fd.get('facultyDeductions'),
        requestReminders: { remindDays: Number(fd.get('remindDays')), escalateDays: Number(fd.get('escalateDays')) },
      });
      await hr.refreshSettings();
      await api.put('/api/hris/recruitment/settings', {
        ...Object.fromEntries(['applicantAccountDays', 'applicantWarnDays', 'applicantPurgeDays', 'applicantPoolMonths'].map((k) => [k, Number(fd.get(k))])),
        signupFields: signupFieldsFrom(fd),
      });
      errEl.hidden = true;
      toast('HR settings saved.');
      hrSettingsView(el, _params, query);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  });
}

// Employees: the list, the record form and the profile, with the employee's sign-in
// account. From the Lancaster ERP (public/js/views/employees.js there); for the school,
// records belong to a campus, are teaching or non-teaching, and link to the person's
// LMS account (teachers, registrars) or an HRIS account (staff, HR, payroll).
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, raw, mount, money, fmtDate, fullName, badge, toast, modal, confirmDialog, downloadFile, toCsv, WEEKDAYS, today, initials, timeAgo, formData } from '../../ui.js';
import { hr, can, clickableRows } from '../state.js';
import { APPOINTMENTS, DEDUCTION_TYPES, deductionType, salaryFor, stepsIn, isJobOrder } from '/shared/gov-pay.js';
import { brandHome } from '../../brand.js';
import { workExperienceCard } from '../work-experience.js';
import { employeeAppointmentsCard } from './appointment.js';
import { RECORD_DATE_FIELDS } from '/shared/due-dates.js';
import { performanceCard } from './performance.js';
import { clearanceCard } from './clearance.js';

// What the Due dates list uses when a date field is blank (from the appointment history), if anything.
function derivedHint(emp, k) {
  const b = emp.dueBasis || {};
  if (k === 'originalAppointmentDate' && !emp[k] && b.originalAppointmentDate?.from === 'history') return ` Now: ${fmtDate(b.originalAppointmentDate.value)}, from the appointment history.`;
  if (k === 'lastStepIncrementDate' && b.stepBase?.value && b.stepBase.from === 'history') return ` Now counted from ${fmtDate(b.stepBase.value)}, the last appointment.`;
  return '';
}

const isGov = () => hr.settings.payrollSystem === 'government';
const sgLabel = (e) => (e.salaryGrade ? `SG ${e.salaryGrade}-${e.step || 1}` : '');

const CSV_COLUMNS = [
  ['Employee No', 'employeeNo'], ['Last Name', 'lastName'], ['First Name', 'firstName'], ['Middle Name', 'middleName'],
  ['Category', 'category'], ['Position', 'position'], ['Department', 'department'], ['Employment Status', 'employmentStatus'], ['Status', 'status'],
  ['Hire Date', 'hireDate'], ['Pay Type', 'payType'], ['Rate', 'rate'], ['Allowance', 'allowance'], ['Email', 'email'],
  ['Phone', 'phone'], ['Birth Date', 'birthDate'], ['TIN', 'tin'], ['SSS', 'sssNo'], ['PhilHealth', 'philhealthNo'],
  ['Pag-IBIG', 'pagibigNo'], ['Bank', 'bankName'], ['Account No', 'bankAccount'],
  ['Salary Grade', 'salaryGrade'], ['Step', 'step'], ['Plantilla Item', 'plantillaItem'], ['GSIS BP No', 'gsisNo'],
];
const CATEGORY = { teaching: 'Teaching', 'non-teaching': 'Non-teaching' };
const accountBadge = (a) => (a ? badge(a.roleLabel, a.status === 'active' ? 'green' : 'gray') : badge('No account', 'amber'));

export async function employeeListView(el, _params, query) {
  const employees = await api.get('/api/hris/employees');
  const state = { q: query.q || '', dept: '', status: 'Active', category: '' };
  const departments = [...new Set(employees.map((e) => e.department).filter(Boolean))].sort();

  function rows() {
    const q = state.q.toLowerCase();
    return employees
      .filter((e) => (!state.status || e.status === state.status) && (!state.dept || e.department === state.dept) && (!state.category || e.category === state.category))
      .filter((e) => !q || [e.employeeNo, e.firstName, e.lastName, e.position, e.email, e.account?.username].join(' ').toLowerCase().includes(q))
      .sort((a, b) => a.lastName.localeCompare(b.lastName));
  }

  function renderTable() {
    const list = rows();
    mount(el.querySelector('#emp-table'), list.length
      ? html`<table class="table clickable">
          <thead><tr><th>Employee</th><th>Position</th><th>Department</th><th>Status</th><th>Sign-in</th><th>Hired</th>${can('payroll.view') || can('employees.edit') ? html`<th class="num">Rate</th>` : ''}</tr></thead>
          <tbody>${list.map((e) => html`
            <tr data-href="#/employees/${e.id}">
              <td><div class="person"><span class="avatar">${initials(`${e.firstName} ${e.lastName}`)}</span><div><strong>${e.lastName}, ${e.firstName}</strong><small>${e.employeeNo} · ${CATEGORY[e.category] || ''}${e.flexTime ? html` · <span class="flex-tag">FLEX</span>` : ''}</small></div></div></td>
              <td>${e.position}</td>
              <td>${e.department}</td>
              <td>${badge(e.employmentStatus || '—')} ${e.status === 'Inactive' ? badge('Inactive', 'gray') : ''}</td>
              <td>${accountBadge(e.account)}${e.account ? html`<small>${e.account.username}</small>` : ''}</td>
              <td>${fmtDate(e.hireDate)}</td>
              ${can('payroll.view') || can('employees.edit') ? html`<td class="num">${money(e.rate)}<small>/${e.payType === 'daily' ? 'day' : 'month'}</small></td>` : ''}
            </tr>`)}</tbody>
        </table>`
      : html`<p class="muted" style="margin:16px 20px">No employees match.</p>`);
    el.querySelector('#emp-count').textContent = `${list.length} of ${employees.length} at ${ctx.info.campusName || 'this campus'}`;
  }

  mount(el, html`
    ${pageHead('Employees', html`<span id="emp-count"></span>`, html`
      <button class="btn" id="export">${icon('download', 16)} Export CSV</button>
      ${can('employees.edit') ? html`<a class="btn primary" href="#/employees/new">${icon('userPlus', 16)} Add employee</a>` : ''}`)}
    ${employees.length === 0
      ? html`<div class="card empty">${icon('users', 40)}<h2>No employees at this campus yet</h2><p>Add the first employee record. Teachers and registrars can be linked to their Learn account, so they use the same sign-in.</p></div>`
      : html`
          <div class="toolbar">
            <input type="search" id="q" aria-label="Search name, number, position" placeholder="Search name, number, position…" value="${state.q}" />
            <select id="category" aria-label="Category"><option value="">Teaching and non-teaching</option><option value="teaching">Teaching</option><option value="non-teaching">Non-teaching</option></select>
            <select id="dept" aria-label="Department"><option value="">All departments</option>${departments.map((d) => html`<option>${d}</option>`)}</select>
            <select id="status" aria-label="Status"><option value="Active">Active</option><option value="Inactive">Inactive</option><option value="">All</option></select>
          </div>
          <div id="emp-table" class="card scroll-x"></div>`}`);

  if (!employees.length) return;
  renderTable();
  el.querySelector('#q').addEventListener('input', (e) => ((state.q = e.target.value), renderTable()));
  el.querySelector('#category').addEventListener('change', (e) => ((state.category = e.target.value), renderTable()));
  el.querySelector('#dept').addEventListener('change', (e) => ((state.dept = e.target.value), renderTable()));
  el.querySelector('#status').addEventListener('change', (e) => ((state.status = e.target.value), renderTable()));
  clickableRows(el.querySelector('#emp-table'));
  el.querySelector('#export').addEventListener('click', () => {
    const data = [CSV_COLUMNS.map((c) => c[0]), ...rows().map((e) => CSV_COLUMNS.map(([, k]) => e[k]))];
    downloadFile(`employees-${today()}.csv`, toCsv(data));
  });
}

function field(label, name, value, { type = 'text', required = false, options, attrs = '', span = 1, hint } = {}) {
  const input = options
    ? html`<select name="${name}" ${required ? 'required' : ''}>${options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o, o];
        return html`<option value="${v}" ${String(value ?? '') === String(v) ? 'selected' : ''}>${l}</option>`;
      })}</select>`
    : html`<input type="${type}" name="${name}" value="${value ?? ''}" ${required ? 'required' : ''} ${raw(attrs)} />`;
  return html`<label class="field span-${span}"><span>${label}${required ? html`<em>*</em>` : ''}</span>${input}${hint ? html`<span class="hint">${hint}</span>` : ''}</label>`;
}

// The plantilla item, from the register (People → Plantilla): vacant items and the one held now.
// Without the Plantilla permission it is shown, not changed. Picking an item never changes the
// appointment status.
function plantillaField(emp, items) {
  const held = emp.plantilla;
  const typed = emp.plantillaTyped ? html` Typed before the register: <strong>${emp.plantillaTyped}</strong> (to review in Plantilla).` : '';
  if (!can('hris.plantilla')) {
    return html`<div class="field"><span>Plantilla item</span><output class="sg-out">${held ? `${held.itemNo} · ${held.positionTitle}` : 'None'}</output><span class="hint">HR links items in People → Plantilla.${typed}</span></div>`;
  }
  return html`<label class="field"><span>Plantilla item</span><select name="plantillaItemId">
      <option value="">None${held ? '' : ' (not on the plantilla)'}</option>
      ${items.map((i) => html`<option value="${i.id}" ${held?.id === i.id ? 'selected' : ''}>${i.itemNo} · ${i.positionTitle || 'to review'}${i.salaryGrade ? ` · SG ${i.salaryGrade}` : ''}${i.id === held?.id ? '' : ' (vacant)'}</option>`)}
    </select><span class="hint">Vacant items from the register. Job orders and contracts of service are not on the plantilla. The appointment status above stays as you set it.${typed}</span></label>`;
}

function nextEmployeeNo(employees) {
  const max = employees.reduce((m, e) => Math.max(m, Number((String(e.employeeNo).match(/(\d+)$/) || [])[1]) || 0), 0);
  return `EMP-${String(max + 1).padStart(4, '0')}`;
}

export async function employeeFormView(el, { id }) {
  const isNew = !id;
  const s = hr.settings;
  const [emp, linkable, items] = await Promise.all([
    isNew ? api.get('/api/hris/employees').then((list) => ({ employeeNo: nextEmployeeNo(list), status: 'Active', employmentStatus: 'Probationary', category: 'non-teaching', payType: 'monthly', hireDate: today(), allowance: 0, schedule: s.schedule }))
      : api.get(`/api/hris/employees/${id}`),
    isNew && can('hris.accounts') ? api.get('/api/hris/accounts/linkable') : [],
    // The plantilla item: picked from the register (vacant items, and the one held now).
    isGov() && can('hris.plantilla') ? api.get(`/api/hris/plantilla/choices${id ? `?employeeId=${id}` : ''}`) : [],
  ]);
  const sched = { ...s.schedule, ...(emp.schedule || {}) };
  const campuses = ctx.info.campuses || [];
  const back = isNew ? ['/employees', 'Employees'] : [['/employees', 'Employees'], [`/employees/${id}`, fullName(emp)]];

  mount(el, html`
    ${pageHead(isNew ? 'New employee' : `Edit ${fullName(emp)}`, isNew ? `At ${ctx.info.campusName || 'this campus'}.` : '', '', back)}
    <form id="emp-form" class="stack" novalidate>
      ${isNew && linkable.length ? html`<section class="card">
        <h2>${icon('link')} Already has an account?</h2>
        <p class="muted small">Teachers and registrars already sign in to Learn. Pick their account to fill in what it knows and link it, so they use the same sign-in here.</p>
        <label class="field"><span>Link to an account</span><select name="linkUserId"><option value="">No, or add the account later</option>${linkable.map((u) => html`<option value="${u.id}">${u.name} · ${u.roleLabel} · ${u.username}</option>`)}</select></label>
      </section>` : ''}
      <section class="card">
        <h2>Personal information</h2>
        <div class="grid">
          ${field('First name', 'firstName', emp.firstName, { required: true })}
          ${field('Middle name', 'middleName', emp.middleName)}
          ${field('Last name', 'lastName', emp.lastName, { required: true })}
          ${field('Birth date', 'birthDate', emp.birthDate, { type: 'date' })}
          ${field('Gender', 'gender', emp.gender, { options: [['', '—'], 'Female', 'Male', 'Other'], hint: 'Used for maternity and paternity leave.' })}
          ${field('Civil status', 'civilStatus', emp.civilStatus, { options: [['', '—'], 'Single', 'Married', 'Widowed', 'Separated'] })}
          ${field('Email', 'email', emp.email, { type: 'email' })}
          ${field('Mobile number', 'phone', emp.phone, { type: 'tel' })}
          ${field('Address', 'address', emp.address, { span: 3 })}
          ${field('Emergency contact', 'emergencyContactName', emp.emergencyContactName)}
          ${field('Emergency contact no.', 'emergencyContactPhone', emp.emergencyContactPhone, { type: 'tel' })}
        </div>
      </section>
      <section class="card">
        <h2>Employment</h2>
        <div class="grid">
          ${field('Employee no.', 'employeeNo', emp.employeeNo, { required: true })}
          ${field('Category', 'category', emp.category, { options: Object.entries(CATEGORY) })}
          ${field('Position', 'position', emp.position, { hint: 'e.g. Instructor I, Assistant Professor II, Librarian' })}
          ${field('Department / office', 'department', emp.department)}
          ${isGov()
            ? field('Appointment status', 'employmentStatus', emp.appointment || emp.employmentStatus, { options: APPOINTMENTS, hint: 'Job order and contract of service workers have no GSIS, PERA or bonuses.' })
            : field('Employment status', 'employmentStatus', emp.employmentStatus, { options: ['Probationary', 'Regular', 'Contractual', 'Part-time', 'Job order'] })}
          ${isGov() ? plantillaField(emp, items) : ''}
          ${field('Date hired', 'hireDate', emp.hireDate, { type: 'date', required: true })}
          ${campuses.length > 1 ? field('Campus', 'campusId', emp.campusId || ctx.info.activeCampusId, { options: campuses.map((c) => [c.id, c.name]) }) : ''}
          ${field('Record status', 'status', emp.status, { options: ['Active', 'Inactive'], hint: 'Inactive employees are left out of new payroll runs.' })}
          ${field('Date separated', 'separationDate', emp.separationDate, { type: 'date', hint: 'Resigned, retired or contract ended. Bonuses look at service on their cut-off date.' })}
        </div>
      </section>
      <section class="card" id="due-fields">
        <h2>Dates for due-date alerts</h2>
        <p class="muted small">People → Due dates works out renewals, probation evaluations, step increments and retirements from these dates and the birth date. Leave a date blank when it does not apply.</p>
        <div class="grid">
          ${RECORD_DATE_FIELDS.map(([k, label, hint]) => field(label, k, emp[k], { type: 'date', hint: `${hint}${derivedHint(emp, k)}` }))}
        </div>
      </section>
      <section class="card">
        <h2>Compensation</h2>
        ${isGov() ? html`<p class="muted small">The monthly salary comes from the salary grade and step (EO 64, s. 2024 schedule, updated each tranche). Leave the grade blank only for someone without a plantilla position, e.g. a job order paid a daily rate.</p>` : ''}
        <div class="grid">
          ${isGov() ? html`
            ${field('Salary grade', 'salaryGrade', emp.salaryGrade ?? '', { options: [['', 'None (fixed rate)'], ...Array.from({ length: 33 }, (_, i) => [i + 1, `SG ${i + 1}`])] })}
            ${field('Step', 'step', emp.step || 1, { options: Array.from({ length: 8 }, (_, i) => [i + 1, `Step ${i + 1}`]) })}
            <div class="field sg-salary"><span>Monthly salary</span><output id="sg-salary" class="sg-out"></output></div>` : ''}
          <div class="grid-row ${isGov() && emp.salaryGrade ? 'hidden-rate' : ''}" id="rate-fields" style="display:contents">
            ${field('Pay type', 'payType', emp.payType, { options: [['monthly', 'Monthly-rated'], ['daily', 'Daily-rated']] })}
            ${field('Rate (₱)', 'rate', emp.rate, { type: 'number', required: !(isGov() && emp.salaryGrade), attrs: 'min="0" step="0.01"', hint: 'Monthly salary or daily rate, depending on pay type.' })}
          </div>
          ${isGov() ? html`
            <label class="field check span-3"><input type="checkbox" name="pera" ${emp.pera !== false ? 'checked' : ''} /> <span>PERA (Personnel Economic Relief Allowance, ₱${Number(hr.settings.gov.pera).toLocaleString()} a month)</span></label>
            ${field('RATA: representation (₱/month)', 'rataRepresentation', emp.rataRepresentation || '', { type: 'number', attrs: 'min="0" step="0.01"', hint: 'Officials only (president, VPs, deans, directors), at the GAA rate for the position.' })}
            ${field('RATA: transportation (₱/month)', 'rataTransportation', emp.rataTransportation || '', { type: 'number', attrs: 'min="0" step="0.01"', hint: 'Not granted while using a government vehicle.' })}` : ''}
          ${field(isGov() ? 'Other allowance (₱/month)' : 'Monthly allowance (₱)', 'allowance', emp.allowance, { type: 'number', attrs: 'min="0" step="0.01"', hint: 'Non-taxable (de minimis). Split across pay periods.' })}
          <label class="field check span-3"><input type="checkbox" name="minimumWageEarner" ${emp.minimumWageEarner ? 'checked' : ''} /> <span>Minimum wage earner (exempt from withholding tax)</span></label>
          <label class="field check span-3"><input type="checkbox" name="flexTime" ${emp.flexTime ? 'checked' : ''} /> <span>Flexible time (FLEX): clock-in and clock-out times do not affect pay. No late or undertime deductions; absences and approved overtime still count.</span></label>
        </div>
      </section>
      <section class="card">
        <h2>Work schedule</h2>
        <div class="grid">
          ${field('Shift start', 'shiftStart', sched.shiftStart, { type: 'time', required: true })}
          ${field('Shift end', 'shiftEnd', sched.shiftEnd, { type: 'time', required: true })}
          ${field('Unpaid break (minutes)', 'breakMinutes', sched.breakMinutes, { type: 'number', attrs: 'min="0" step="5"' })}
          <div class="field span-3"><span>Work days</span>
            <div class="days">${WEEKDAYS.map((d, i) => html`<label><input type="checkbox" name="workDays" value="${i}" ${sched.workDays.includes(i) ? 'checked' : ''} /> ${d}</label>`)}</div>
          </div>
        </div>
      </section>
      <section class="card">
        <h2>Government IDs &amp; bank</h2>
        <div class="grid">
          ${field('TIN', 'tin', emp.tin)}
          ${isGov() ? field('GSIS BP no.', 'gsisNo', emp.gsisNo) : field('SSS no.', 'sssNo', emp.sssNo)}
          ${field('PhilHealth no.', 'philhealthNo', emp.philhealthNo)}
          ${field('Pag-IBIG MID no.', 'pagibigNo', emp.pagibigNo)}
          ${field('Bank', 'bankName', emp.bankName)}
          ${field('Account no.', 'bankAccount', emp.bankAccount)}
        </div>
      </section>
      <p role="alert" class="form-error" hidden></p>
      <div class="actions end">
        <a class="btn" href="${isNew ? '#/employees' : `#/employees/${id}`}">Cancel</a>
        <button class="btn primary" type="submit">${isNew ? 'Create employee' : 'Save changes'}</button>
      </div>
    </form>`);

  const form = el.querySelector('#emp-form');
  // Salary grade and step: show the monthly salary from the schedule, and hide the fixed rate.
  if (isGov()) {
    const showSalary = () => {
      const sg = form.salaryGrade.value;
      const stepSel = form.step;
      const max = sg ? stepsIn(sg) : 8;
      [...stepSel.options].forEach((o) => (o.hidden = o.disabled = Number(o.value) > max));
      if (Number(stepSel.value) > max) stepSel.value = String(max);
      stepSel.closest('.field').hidden = !sg;
      form.querySelector('.sg-salary').hidden = !sg;
      form.querySelector('#sg-salary').textContent = sg ? `${money(salaryFor(sg, stepSel.value, today()))} a month` : '';
      for (const n of ['payType', 'rate']) {
        form[n].closest('.field').hidden = Boolean(sg);
        form[n].required = n === 'rate' && !sg;
      }
    };
    form.salaryGrade.addEventListener('change', showSalary);
    form.step.addEventListener('change', showSalary);
    showSalary();
  }
  // Picking an account fills in what it knows.
  form.linkUserId?.addEventListener('change', () => {
    const u = linkable.find((x) => x.id === form.linkUserId.value);
    if (!u) return;
    const [first, ...rest] = u.name.split(' ');
    if (!form.firstName.value) form.firstName.value = rest.length ? first : u.name;
    if (!form.lastName.value) form.lastName.value = rest.join(' ');
    if (!form.email.value) form.email.value = u.email;
    if (u.department && !form.department.value) form.department.value = u.department;
    if (u.role === 'teacher') form.category.value = 'teaching';
    if (u.employeeNo) form.employeeNo.value = u.employeeNo;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = Object.fromEntries([...fd.entries()].filter(([k]) => !['workDays', 'shiftStart', 'shiftEnd', 'breakMinutes', 'minimumWageEarner', 'flexTime', 'pera'].includes(k)));
    if (isGov()) {
      body.pera = fd.has('pera');
      body.appointment = body.employmentStatus;
      if (body.salaryGrade) delete body.rate;
    }
    if (!isNew) body.rev = emp.rev; // refused when someone else saved this record meanwhile
    body.minimumWageEarner = fd.has('minimumWageEarner');
    body.flexTime = fd.has('flexTime');
    body.schedule = { shiftStart: fd.get('shiftStart'), shiftEnd: fd.get('shiftEnd'), breakMinutes: fd.get('breakMinutes'), workDays: fd.getAll('workDays').map(Number) };
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      const saved = isNew ? await api.post('/api/hris/employees', body) : await api.put(`/api/hris/employees/${id}`, body);
      toast(isNew ? 'Employee created.' : 'Changes saved.');
      if (saved.campusId !== ctx.info.activeCampusId) {
        toast(`Saved. ${fullName(saved)} is now at ${saved.campusName}.`);
        location.hash = '#/employees';
      } else location.hash = `#/employees/${saved.id}`;
    } catch (err) {
      btn.disabled = false;
      const errEl = form.querySelector('.form-error');
      errEl.textContent = err.message;
      errEl.hidden = false;
      errEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}

const info = (label, value) => html`<div class="info"><dt>${label}</dt><dd>${value || html`<span class="muted">—</span>`}</dd></div>`;

// The sign-in account card on the profile.
function accountCard(emp) {
  const a = emp.account;
  const manage = can('hris.accounts');
  if (!a) {
    return html`<section class="card">
      <h2>${icon('key')} Sign-in account</h2>
      <p class="muted">${emp.firstName} has no account linked, so no self-service (time clock, leave requests, payslips) yet.</p>
      ${manage ? html`<div class="actions"><button class="btn primary" id="acct-create">${icon('userPlus', 16)} Create a sign-in account</button><button class="btn" id="acct-link">${icon('link', 16)} Link an existing account</button></div>
        <p class="hint-line">Teachers and registrars: link their Learn account. Non-teaching staff: create a sign-in account.</p>` : ''}
    </section>`;
  }
  return html`<section class="card">
    <h2>${icon('key')} Sign-in account</h2>
    <dl class="info-grid">
      ${info('Username', a.username)}${info('Account type', a.roleLabel)}
      ${info('Status', a.status === 'active' ? badge('Active', 'green') : badge('Disabled', 'gray'))}${info('Last sign-in', a.lastLoginAt ? timeAgo(a.lastLoginAt) : 'Never')}
    </dl>
    <p class="hint-line">${a.hrisOnly ? `A staff account: signs in on the ${brandHome()} page and opens People.` : `Their ${a.roleLabel.toLowerCase()} account in Learn; the same sign-in opens self-service here. Password and status are managed in the Learn admin panel.`}</p>
    ${manage ? html`<div class="actions" style="margin-top:12px">
      ${a.hrisOnly && FINANCE_OFFICE.includes(a.role) && ctx.user?.role !== 'admin' ? html`<span class="muted small">Only an administrator changes Finance office accounts.</span>` : ''}
      ${a.hrisOnly && (!FINANCE_OFFICE.includes(a.role) || ctx.user?.role === 'admin') ? html`<button class="btn" id="acct-edit">${icon('settings', 16)} Change type or status</button><button class="btn" id="acct-reset">${icon('key', 16)} Reset password</button>` : ''}
      <button class="btn danger ghost" id="acct-unlink">Unlink</button>
    </div>` : ''}
  </section>`;
}

const ALL_ACCOUNT_TYPES = [['staff', 'Staff: self-service only'], ['hr', 'HR Manager: employees, attendance, leave approvals'], ['payroll', 'Payroll Officer: payroll runs and setup'], ['accountant', 'Chief Accountant (Finance)'], ['budget', 'Budget Officer (Finance)'], ['cashier', 'Cashier (Finance)'], ['supply', 'Supply & Property Officer (Finance)'], ['approver', 'Approving Officer (Finance)']];
// Finance office accounts are made and changed by an administrator only (separation of duties).
const FINANCE_OFFICE = ['accountant', 'budget', 'cashier', 'supply', 'approver'];
const accountTypes = () => ALL_ACCOUNT_TYPES.filter(([v]) => ctx.user?.role === 'admin' || !FINANCE_OFFICE.includes(v));

function wireAccount(el, emp, reload) {
  const done = (msg) => () => {
    toast(msg);
    reload();
  };
  el.querySelector('#acct-create')?.addEventListener('click', () => {
    const suggested = `${emp.firstName}.${emp.lastName}`.toLowerCase().replace(/[^a-z0-9.]/g, '');
    modal({
      title: `Sign-in account for ${fullName(emp)}`,
      submitLabel: 'Create account',
      body: html`<div class="stack tight">
        <label class="field"><span>Account type</span><select name="role">${accountTypes().map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></label>
        <label class="field"><span>Username</span><input name="username" value="${suggested}" required /><span class="hint">3–40 lowercase letters, numbers, dots, dashes or underscores.</span></label>
        <label class="field"><span>Temporary password (at least 8 characters)</span><input name="password" type="text" required autocomplete="off" /><span class="hint">They are asked to choose their own when they first sign in.</span></label>
      </div>`,
      async onSubmit(form) {
        await api.post(`/api/hris/employees/${emp.id}/account`, formData(form));
        done('Account created. Give them the username and temporary password.')();
      },
    });
  });
  el.querySelector('#acct-link')?.addEventListener('click', async () => {
    const list = await api.get('/api/hris/accounts/linkable');
    modal({
      title: `Link an account to ${fullName(emp)}`,
      submitLabel: 'Link',
      body: list.length
        ? html`<label class="field"><span>Account at ${ctx.info.campusName}</span><select name="userId">${list.map((u) => html`<option value="${u.id}" ${u.name.toLowerCase() === `${emp.firstName} ${emp.lastName}`.toLowerCase() ? 'selected' : ''}>${u.name} · ${u.roleLabel} · ${u.username}</option>`)}</select></label>`
        : html`<p class="muted">Every teacher, registrar, dean and staff account at this campus is already linked to an employee record.</p>`,
      async onSubmit(form) {
        if (!list.length) return;
        await api.post(`/api/hris/employees/${emp.id}/account`, formData(form));
        done('Account linked.')();
      },
    });
  });
  el.querySelector('#acct-edit')?.addEventListener('click', () => modal({
    title: `${emp.account.username}: type and status`,
    body: html`<div class="stack tight">
      <label class="field"><span>Account type</span><select name="role">${accountTypes().map(([v, l]) => html`<option value="${v}" ${emp.account.role === v ? 'selected' : ''}>${l}</option>`)}</select></label>
      <label class="field"><span>Status</span><select name="status"><option value="active" ${emp.account.status === 'active' ? 'selected' : ''}>Active: can sign in</option><option value="disabled" ${emp.account.status === 'disabled' ? 'selected' : ''}>Disabled: cannot sign in</option></select></label>
    </div>`,
    async onSubmit(form) {
      await api.put(`/api/hris/employees/${emp.id}/account`, formData(form));
      done('Account updated.')();
    },
  }));
  el.querySelector('#acct-reset')?.addEventListener('click', () => modal({
    title: `New password for ${emp.account.username}`,
    submitLabel: 'Set password',
    body: html`<label class="field"><span>Temporary password (at least 8 characters)</span><input name="password" type="text" required autocomplete="off" /><span class="hint">They are signed out everywhere and choose their own at the next sign-in.</span></label>`,
    async onSubmit(form) {
      await api.put(`/api/hris/employees/${emp.id}/account`, formData(form));
      done('Password reset.')();
    },
  }));
  el.querySelector('#acct-unlink')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Unlink ${emp.account.username} from ${fullName(emp)}? The account stays, but loses self-service until it is linked again.`, { confirmLabel: 'Unlink' }))) return;
    await api.del(`/api/hris/employees/${emp.id}/account`);
    done('Account unlinked.')();
  });
}

export async function employeeProfileView(el, { id }) {
  const [emp, runs] = await Promise.all([api.get(`/api/hris/employees/${id}`), can('payroll.view') ? api.get('/api/hris/payroll-runs') : []]);
  const sched = { ...hr.settings.schedule, ...(emp.schedule || {}) };
  const relevantRuns = runs.filter((r) => r.employeeIds.includes(id)).slice(0, 6);

  mount(el, html`
    <nav class="crumbs" aria-label="Breadcrumb"><a href="#/employees">Employees</a>${icon('chevronRight', 14)}<span class="cur">${fullName(emp)}</span></nav>
    <div class="page-head">
      <div class="person big"><span class="avatar">${initials(`${emp.firstName} ${emp.lastName}`)}</span>
        <div><h1>${emp.firstName} ${emp.middleName ? emp.middleName + ' ' : ''}${emp.lastName}</h1>
        <p class="muted">${emp.position || 'No position'} · ${emp.department || 'No department'} · ${emp.employeeNo} ${emp.status === 'Inactive' ? badge('Inactive', 'gray') : badge(emp.employmentStatus || 'Employee', 'brand')} ${badge(CATEGORY[emp.category] || 'Non-teaching', 'gray')}</p></div>
      </div>
      <div class="actions">
        ${can('attendance.view') ? html`<a class="btn" href="#/dtr?employeeId=${emp.id}">${icon('clock', 16)} Attendance</a>` : ''}
        ${can('leave.adjust') ? html`<a class="btn" href="#/leave?tab=employee&employee=${emp.id}">${icon('inbox', 16)} Leave</a>` : ''}
        ${can('employees.edit') ? html`<a class="btn primary" href="#/employees/${emp.id}/edit">${icon('edit', 16)} Edit</a>` : ''}
      </div>
    </div>
    <div class="cols">
      <section class="card">
        <h2>Personal</h2>
        <dl class="info-grid">
          ${info('Birth date', fmtDate(emp.birthDate))}${info('Gender', emp.gender)}${info('Civil status', emp.civilStatus)}
          ${info('Email', emp.email)}${info('Mobile', emp.phone)}${info('Address', emp.address)}
          ${info('Emergency contact', [emp.emergencyContactName, emp.emergencyContactPhone].filter(Boolean).join(' · '))}
        </dl>
      </section>
      <section class="card">
        <h2>Employment &amp; pay</h2>
        <dl class="info-grid">
          ${info('Campus', emp.campusName)}${info('Date hired', fmtDate(emp.hireDate))}${info(isGov() ? 'Appointment' : 'Employment status', emp.appointment || emp.employmentStatus)}
          ${emp.dueBasis?.appointmentEndDate?.value ? info('Appointment ends on', fmtDate(emp.dueBasis.appointmentEndDate.value)) : ''}
          ${emp.dueBasis?.originalAppointmentDate?.value ? info('Date of original appointment', html`${fmtDate(emp.dueBasis.originalAppointmentDate.value)}${emp.dueBasis.originalAppointmentDate.from === 'history' ? html` <small class="muted">from the appointment history</small>` : ''}`) : ''}
          ${emp.lastStepIncrementDate ? info('Last step increment', fmtDate(emp.lastStepIncrementDate)) : ''}
          ${isGov() && emp.salaryGrade
            ? html`${info('Salary grade', sgLabel(emp))}${info('Monthly salary', `${money(salaryFor(emp.salaryGrade, emp.step, today()))}`)}`
            : html`${info('Pay type', emp.payType === 'daily' ? 'Daily-rated' : 'Monthly-rated')}${info('Rate', `${money(emp.rate)} / ${emp.payType === 'daily' ? 'day' : 'month'}`)}`}
          ${isGov() ? info('Plantilla item', emp.plantilla ? html`<a href="#/plantilla/${emp.plantilla.id}">${emp.plantilla.itemNo}</a> · ${emp.plantilla.positionTitle}${emp.plantilla.salaryGrade ? ` (SG ${emp.plantilla.salaryGrade})` : ''}` : emp.plantillaTyped ? html`${emp.plantillaTyped} ${badge('To review', 'red')}` : isJobOrder(emp) ? 'Not on the plantilla' : '') : ''}
          ${isGov() && !isJobOrder(emp) ? info('PERA and RATA', [emp.pera !== false ? `PERA ${money(hr.settings.gov.pera)}` : 'No PERA', emp.rataRepresentation || emp.rataTransportation ? `RATA ${money(emp.rataRepresentation)} + ${money(emp.rataTransportation)}` : ''].filter(Boolean).join(' · ')) : ''}
          ${info(isGov() ? 'Other allowance' : 'Allowance', `${money(emp.allowance)} / month`)}
          ${info('Tax', emp.minimumWageEarner ? 'Minimum wage earner (exempt)' : 'Regular withholding')}
          ${info('Schedule', emp.category === 'teaching' && emp.teachingLoad?.blocks?.length && hr.settings.facultyDeductions !== 'staff' ? 'The teaching load (below): deductions are proportional to it' : `${sched.shiftStart}–${sched.shiftEnd}, ${sched.workDays.map((d) => WEEKDAYS[d]).join(', ')}`)}
          ${info('Time', emp.flexTime ? html`${badge('FLEX', 'blue')} Flexible time: no late or undertime deductions` : 'Fixed schedule')}
        </dl>
      </section>
      ${emp.category === 'teaching' ? html`<section class="card span-all" id="teaching-load"></section>` : ''}
      ${accountCard(emp)}
      <section class="card">
        <h2>Government IDs &amp; bank</h2>
        <dl class="info-grid">
          ${info('TIN', emp.tin)}${isGov() ? info('GSIS BP no.', emp.gsisNo) : info('SSS', emp.sssNo)}${info('PhilHealth', emp.philhealthNo)}${info('Pag-IBIG', emp.pagibigNo)}
          ${info('Bank', emp.bankName)}${info('Account no.', emp.bankAccount)}
        </dl>
      </section>
      ${isGov() && can('payroll.view') ? html`<section class="card span-all" id="loans"></section>` : ''}
      ${can('payroll.view') ? html`<section class="card">
        <h2>Recent payslips</h2>
        ${relevantRuns.length
          ? html`<ul class="link-list">${relevantRuns.map((r) => html`<li><a href="#/payroll/${r.id}/payslip/${emp.id}">${r.name || `${fmtDate(r.periodStart)} – ${fmtDate(r.periodEnd)}`}</a> ${r.status === 'draft' ? badge('Draft', 'amber') : ''}</li>`)}</ul>`
          : html`<p class="muted">No payroll runs include this employee yet.</p>`}
      </section>` : ''}
      <section class="card span-all" id="wx"></section>
      <section class="card span-all" id="appointments"></section>
      ${can('hris.performance') ? html`<section class="card span-all" id="performance"></section>` : ''}
      <section class="card span-all" id="clearance"></section>
    </div>
    ${can('employees.edit') ? html`<div class="danger-zone">
      ${emp.archivedAt && emp.status === 'Inactive'
        ? html`<span class="muted small">Separated on ${fmtDate(emp.separationDate)} (${emp.separationReason || 'no reason given'}) and archived by ${emp.archivedBy}. The record and its documents are kept.</span>`
        : html`<button class="btn danger ghost" id="separate">${icon('box', 16)} Separate and archive</button>`}
      ${emp.history?.length
        ? html`<span class="muted small">This record has ${emp.history.length > 1 ? `${emp.history.slice(0, -1).join(', ')} and ${emp.history.at(-1)}` : emp.history[0]}, so it is kept for good: it cannot be deleted.</span>`
        : html`<button class="btn danger ghost" id="delete">${icon('trash', 16)} Delete (made in error)</button>
          <span class="muted small">Nothing is attached to this record yet, so it can still be deleted.</span>`}
    </div>` : ''}`);

  wireAccount(el, emp, () => employeeProfileView(el, { id }));
  if (el.querySelector('#loans')) loansCard(el.querySelector('#loans'), emp);
  if (el.querySelector('#teaching-load')) teachingLoadCard(el.querySelector('#teaching-load'), emp);
  workExperienceCard(el.querySelector('#wx'), { base: `/api/hris/employees/${emp.id}/work-experience`, sheetHref: `/employees/${emp.id}/sheet`, importable: true });
  employeeAppointmentsCard(el.querySelector('#appointments'), emp);
  if (el.querySelector('#performance')) performanceCard(el.querySelector('#performance'), emp);
  clearanceCard(el.querySelector('#clearance'), emp);
  el.querySelector('#separate')?.addEventListener('click', () => modal({
    title: `Separate and archive ${fullName(emp)}`,
    body: html`<p class="muted small">The record becomes Inactive and is kept with everything on it: attendance, leave, payroll, documents and history. ${emp.account ? html`The sign-in account <strong>${emp.account.username}</strong> is disabled.` : ''} For a separation that needs every office's clearance, or one still to come, use Separation &amp; clearance instead.</p>
      <div class="grid two">
        <label class="field"><span>Date of separation</span><input type="date" name="separationDate" value="${today()}" max="${today()}" required /></label>
        <label class="field"><span>Reason</span><input name="reason" maxlength="300" required placeholder="e.g. resigned, retired, end of contract" /></label>
      </div>`,
    submitLabel: 'Separate and archive',
    onSubmit: async (f) => {
      const r = await api.post(`/api/hris/employees/${id}/separate`, formData(f));
      toast(r.warning || 'Separated and archived. The record is kept.');
      employeeProfileView(el, { id });
    },
  }));
  el.querySelector('#delete')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Delete ${fullName(emp)}? Use this only for a record made in error: nothing is attached to it yet. The deletion is recorded in the audit trail.`))) return;
    await api.del(`/api/hris/employees/${id}`);
    toast('Employee record deleted.');
    location.hash = '#/employees';
  });
}

// ----- Teaching load (PL-047): the weekly blocks a faculty member's deductions are measured against -----
const minutesOf = (b) => {
  const [sh, sm] = b.start.split(':').map(Number);
  const [eh, em] = b.end.split(':').map(Number);
  return Math.max(0, eh * 60 + em - (sh * 60 + sm));
};
const hoursText = (m) => `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
async function teachingLoadCard(box, emp) {
  const v = await api.get(`/api/hris/employees/${emp.id}/teaching-load`);
  const blocks = v.load?.blocks || [];
  const editable = can('employees.edit');
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => blocks.some((b) => b.day === d));
  mount(box, html`
    <div class="card-head"><h2>${icon('calendar')} Teaching load</h2>${editable ? html`<button class="btn sm" id="tl-edit">${icon('edit', 14)} ${blocks.length ? 'Change' : 'Set the teaching load'}</button>` : ''}</div>
    <p class="muted small">${v.rule === 'staff'
      ? 'HR settings: deductions for faculty are like other staff (the work schedule). The teaching load is kept, but not used for pay.'
      : 'Lateness, undertime and absences are counted only against these blocks: a missed class costs its minutes at the per-minute rate (daily rate ÷ 480), not a whole day; a class day with no class taught is an absence of its minutes. Weekdays without classes stay regular work days with nothing charged. HR settings → Attendance and requests.'}</p>
    ${blocks.length ? html`<div class="table-scroll"><table class="table compact">
      <thead><tr><th>Day</th><th>Time</th><th>Class or duty</th><th class="num">Minutes</th></tr></thead>
      <tbody>${days.flatMap((d) => blocks.filter((b) => b.day === d).map((b) => html`<tr><td>${WEEKDAYS[d]}</td><td class="nowrap">${b.start}–${b.end}</td><td>${b.label || '—'}</td><td class="num">${minutesOf(b)}</td></tr>`))}</tbody>
      <tfoot><tr><td colspan="3">A week (overlaps counted once)</td><td class="num">${hoursText(v.weeklyMinutes)}</td></tr></tfoot>
    </table></div>
    <p class="muted small">${v.load.source === 'academic' ? `Loaded from Academic${v.load.termName ? ` (${v.load.termName})` : ''}` : 'Entered by hand'} · ${v.load.updatedBy || ''} · ${fmtDate(v.load.updatedAt?.slice(0, 10))}</p>`
      : html`<div class="notice">${icon('alert', 18)}<p>No teaching load on record: this teacher is paid against the work schedule like other staff. ${v.teacher ? 'Load it from Academic, then add consultation hours.' : 'Link their teacher account first (Sign-in account card) to load it from Academic, or enter it by hand.'}</p></div>`}`);
  box.querySelector('#tl-edit')?.addEventListener('click', () => {
    let rows = blocks.map((b) => ({ ...b }));
    let source = v.load?.source || 'manual';
    const rowHtml = (b, i) => html`<tr data-i="${i}">
      <td><select name="day" aria-label="Day">${[1, 2, 3, 4, 5, 6, 0].map((d) => html`<option value="${d}" ${Number(b.day) === d ? 'selected' : ''}>${WEEKDAYS[d]}</option>`)}</select></td>
      <td><input type="time" name="start" value="${b.start || ''}" aria-label="Start" required /></td>
      <td><input type="time" name="end" value="${b.end || ''}" aria-label="End" required /></td>
      <td><input name="label" value="${b.label || ''}" maxlength="80" placeholder="e.g. Consultation" aria-label="Class or duty" /></td>
      <td><button type="button" class="icon-btn" data-drop="${i}" aria-label="Remove this block">${icon('x', 16)}</button></td></tr>`;
    const { form } = modal({
      title: `Teaching load: ${fullName(emp)}`, wide: true,
      subtitle: 'The classes from Academic, plus consultation or office hours that count as official time. Overlapping blocks are counted once. Reload it when a new term starts.',
      body: html`<p><button type="button" class="btn sm" id="tl-academic" ${v.academic.teacher ? '' : 'disabled'}>${icon('download', 14)} Load from Academic${v.academic.term ? ` (${v.academic.term.name})` : ''}</button>
          <span class="muted small">${v.academic.teacher ? `${v.academic.blocks.length} class meeting${v.academic.blocks.length === 1 ? '' : 's'} for ${v.academic.teacher.name} this term. Replaces the list below.` : 'No teacher account is linked to this employee.'}</span></p>
        <div class="table-scroll"><table class="table compact"><thead><tr><th>Day</th><th>Start</th><th>End</th><th>Class or duty</th><th></th></tr></thead><tbody id="tl-rows"></tbody></table></div>
        <p><button type="button" class="btn sm" id="tl-add">${icon('plus', 14)} Add a block</button></p>`,
      submitLabel: 'Save the teaching load',
      onSubmit: async () => {
        read();
        await api.put(`/api/hris/employees/${emp.id}/teaching-load`, { blocks: rows, source });
        toast(rows.length ? 'Teaching load saved.' : 'Teaching load removed: paid against the work schedule.');
        teachingLoadCard(box, emp);
      },
    });
    const tbody = form.querySelector('#tl-rows');
    const read = () => {
      rows = [...tbody.querySelectorAll('tr')].map((tr) => ({ day: Number(tr.querySelector('[name=day]').value), start: tr.querySelector('[name=start]').value, end: tr.querySelector('[name=end]').value, label: tr.querySelector('[name=label]').value.trim() }));
    };
    const draw = () => mount(tbody, rows.length ? rows.map(rowHtml) : html`<tr><td colspan="5" class="muted">No blocks. Saving an empty list removes the teaching load.</td></tr>`);
    draw();
    form.querySelector('#tl-add').addEventListener('click', () => {
      read();
      rows.push({ day: 1, start: '', end: '', label: '' });
      source = 'manual';
      draw();
      tbody.querySelector('tr:last-child [name=start]')?.focus();
    });
    form.querySelector('#tl-academic').addEventListener('click', () => {
      rows = v.academic.blocks.map((b) => ({ ...b }));
      source = 'academic';
      draw();
      toast(rows.length ? `${rows.length} class meeting${rows.length === 1 ? '' : 's'} loaded. Add consultation hours if they count, then save.` : 'Academic has no classes for this teacher this term.');
    });
    tbody.addEventListener('click', (e) => {
      const i = e.target.closest('[data-drop]')?.dataset.drop;
      if (i == null) return;
      read();
      rows.splice(Number(i), 1);
      source = 'manual';
      draw();
    });
  });
}

// ----- Loans and other recurring deductions (government payroll) -----
async function loansCard(box, emp) {
  const list = await api.get(`/api/hris/employees/${emp.id}/deductions`);
  const edit = can('payroll.edit');
  const now = today();
  const state = (d) => (d.total && d.balance === 0 ? badge('Paid', 'green') : d.endDate && d.endDate < now ? badge('Ended', 'gray') : d.startDate > now ? badge('Starts later', 'blue') : badge('Active', 'brand'));
  mount(box, html`
    <div class="card-head"><h2>${icon('wallet')} Loans and deductions</h2>${edit ? html`<button class="btn sm" id="add-ded">${icon('plus', 14)} Add</button>` : ''}</div>
    <p class="muted small">Taken from every payroll in order: GSIS loans first, then Pag-IBIG, then the rest. A deduction that would bring net pay below ₱${Number(hr.settings.gov.netPayFloor).toLocaleString()} a month is not taken that time (GAA).</p>
    ${list.length ? html`<div class="table-scroll"><table class="table compact">
      <thead><tr><th>Deduction</th><th>Remit to</th><th class="num">A month</th><th>From</th><th>To</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((d) => html`<tr><td><strong>${d.name}</strong>${d.reference ? html`<small>${d.reference}</small>` : ''}</td><td>${deductionType(d.type).remit}</td>
        <td class="num">${money(d.monthly)}</td><td class="nowrap">${fmtDate(d.startDate)}</td><td class="nowrap">${d.endDate ? fmtDate(d.endDate) : '—'}</td>
        <td class="num">${d.total ? money(d.total) : '—'}</td><td class="num">${money(d.paid)}</td><td class="num">${d.balance != null ? money(d.balance) : '—'}</td><td>${state(d)}</td>
        <td class="row-actions">${edit ? html`<button class="link" data-edit="${d.id}">Edit</button>` : ''}</td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">No loans or other deductions.</p>`}`);
  const open = (d = {}) => {
    const { form, close } = modal({
      title: d.id ? 'Edit deduction' : 'Add a loan or deduction',
      subtitle: `${fullName(emp)} · amounts per month; semi-monthly payroll takes half each time`,
      submitLabel: d.id ? 'Save' : 'Add',
      body: html`<div class="grid two">
        <label class="field span-2"><span>Kind</span><select name="type" required>${DEDUCTION_TYPES.map((t) => html`<option value="${t.code}" ${t.code === d.type ? 'selected' : ''}>${t.name} (${t.remit})</option>`)}</select></label>
        <label class="field"><span>Loan / account no.</span><input name="reference" value="${d.reference || ''}" maxlength="60" /></label>
        <label class="field"><span>Amount a month (₱)</span><input type="number" name="monthly" min="0.01" step="0.01" value="${d.monthly || ''}" required /></label>
        <label class="field"><span>First month</span><input type="date" name="startDate" value="${d.startDate || now}" required /></label>
        <label class="field"><span>Last month</span><input type="date" name="endDate" value="${d.endDate || ''}" /><span class="hint">Blank: until the total is paid, or until stopped.</span></label>
        <label class="field span-2"><span>Total to pay (₱)</span><input type="number" name="total" min="0" step="0.01" value="${d.total ?? ''}" /><span class="hint">For a loan: the amount on the amortization schedule. Deductions stop once it is reached. Blank for dues and savings.</span></label>
        <label class="field span-2"><span>Notes</span><input name="notes" value="${d.notes || ''}" maxlength="300" /></label>
      </div>
      ${d.id && !d.paid ? html`<button type="button" class="btn danger ghost sm" id="del-ded">${icon('trash', 14)} Delete</button>` : ''}`,
      onSubmit: async (f) => {
        const body = formData(f);
        if (d.id) await api.put(`/api/hris/employees/${emp.id}/deductions/${d.id}`, body);
        else await api.post(`/api/hris/employees/${emp.id}/deductions`, body);
        toast(d.id ? 'Deduction saved. Recompute draft payroll runs to apply it.' : 'Deduction added. It is taken from the next payroll run.');
        loansCard(box, emp);
      },
    });
    form.querySelector('#del-ded')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Delete ${d.name}?`))) return;
      await api.del(`/api/hris/employees/${emp.id}/deductions/${d.id}`);
      close();
      toast('Deduction deleted.');
      loansCard(box, emp);
    });
  };
  box.querySelector('#add-ded')?.addEventListener('click', () => open());
  box.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => open(list.find((x) => x.id === b.dataset.edit))));
}

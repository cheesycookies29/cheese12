// HRIS: employee records and their sign-in accounts, attendance (DTR) and the time
// clock, payroll, HR dashboard and employee self-service. Ported from the Lancaster
// ERP's HR & Payroll module (server/api.js there): the time, pay, contribution and tax
// rules are the ERP's, unchanged (shared/calc.js, shared/leave.js).
//
// For the school:
//  - every employee belongs to a campus; HR and payroll work on the campus they are
//    looking at (switch campus to see another), and payroll runs are per campus;
//  - teachers and registrars are employees too: HR links their LMS account to their
//    employee record, and they use the same sign-in for HRIS self-service;
//  - non-teaching staff, HR managers and payroll officers get HRIS-only accounts.
import { randomUUID } from 'node:crypto';
import { HttpError, localDate, localTime, text, revOf, sameRev } from './util.js';
import { computePayslip, computeEntry, currentPeriod, facultyMinutesOn, toMinutes, scheduleFor, dayOfWeek, dayBlocks, TEACHING_BLOCKS_MAX, DEFAULT_SETTINGS as HR_DEFAULTS, DEFAULT_RATES } from '../shared/calc.js';
import { ROLES, HRIS_ROLES, userCan } from '../shared/roles.js';
import { nextNumber } from './numbering.js';
import { newPasswordHash } from './auth.js';
import { campusesFor, campusName } from './campus.js';
import { validateUserFields } from './admin.js';
import { t } from './validate.js';
import { registerLeaveRoutes, findLeaveType, leaveBalances, entriesByEmployee, notOwnRecord } from './hris-leave.js';
import { accountOfEmployee, fmtRange, fmtDay } from './notifications.js';
import { clockInLocation, forViewer, locationSettings, purgeOldLocations, registerGeoRoutes } from './hris-geo.js';
import { registerPayrollFinanceRoutes } from './hris-finance.js';
import { computeGovPayslip, computeGovBonus, DEFAULT_GOV, BONUS_KINDS, APPOINTMENTS, DEDUCTION_TYPES, monthlySalary, salaryFor, stepsIn, isJobOrder } from '../shared/gov-pay.js';
import { itemOf, itemSummary, linkIncumbent, unlinkIncumbent, reconcileEmployee, vacateFor, makeLog, plantillaItems } from './plantilla.js';
import { offPlantilla } from '../shared/plantilla.js';
import { forgetLdEmployees } from './hris-ld.js';
import { forgetPerfEmployees } from './hris-perf.js';
import { forgetClearanceEmployees, openClearanceOf } from './hris-clearance.js';
import { RECORD_DATE_FIELDS, RECORD_DATE_KEYS, isDate } from '../shared/due-dates.js';
import { recordDatesView, dueSummary } from './due-dates.js';
import { hrWork, plantillaAt, payrollDashboard, myDay } from './hris-dashboard.js';
import { entryOrderProblem, mergeReminders, MERF_PERIODS_BACK_MAX, REMINDER_LIMITS } from '../shared/merf.js';
import { HOLIDAY_TYPES, HOLIDAY_NAME_MAX, holidaysAt, regularHolidays } from '../shared/holidays.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// HR settings with every field present (older or partial data gets the defaults).
export function mergeHrSettings(s = {}) {
  return {
    ...structuredClone(HR_DEFAULTS),
    ...s,
    schedule: { ...HR_DEFAULTS.schedule, ...(s.schedule || {}) },
    // Government (GSIS, salary grades, PERA/RATA) or private-sector (SSS) payroll; a state school is government.
    payrollSystem: s.payrollSystem === 'private' ? 'private' : 'government',
    gov: { ...DEFAULT_GOV, ...(s.gov || {}) },
    // Attendance and requests (PL-040, PL-041; shared/merf.js): off, the current and previous pay period, 3 and 5 days.
    recordLunch: s.recordLunch === true,
    merfPeriodsBack: Number.isInteger(s.merfPeriodsBack) && s.merfPeriodsBack >= 0 && s.merfPeriodsBack <= MERF_PERIODS_BACK_MAX ? s.merfPeriodsBack : HR_DEFAULTS.merfPeriodsBack,
    requestReminders: mergeReminders(s.requestReminders),
    facultyDeductions: s.facultyDeductions === 'staff' ? 'staff' : 'proportional', // PL-047
    contributions: { gsis: true, ...HR_DEFAULTS.contributions, ...(s.contributions || {}) },
    // Each group is merged on its own, so an older or partial group still gets every field.
    rates: {
      sss: { ...DEFAULT_RATES.sss, ...(s.rates?.sss || {}) },
      philhealth: { ...DEFAULT_RATES.philhealth, ...(s.rates?.philhealth || {}) },
      pagibig: { ...DEFAULT_RATES.pagibig, ...(s.rates?.pagibig || {}) },
      tax: { ...structuredClone(DEFAULT_RATES.tax), ...(s.rates?.tax || {}) },
    },
  };
}

// ----- Validation (from the ERP) -----
const EMPLOYEE_FIELDS = [
  'employeeNo', 'firstName', 'middleName', 'lastName', 'email', 'phone', 'birthDate', 'gender', 'civilStatus',
  'address', 'position', 'department', 'employmentStatus', 'hireDate', 'status', 'payType', 'rate', 'allowance',
  'minimumWageEarner', 'flexTime', 'tin', 'sssNo', 'philhealthNo', 'pagibigNo', 'bankName', 'bankAccount',
  'emergencyContactName', 'emergencyContactPhone', 'schedule', 'category',
  // Government service: plantilla item, salary grade and step, appointment, GSIS, PERA and RATA.
  // The plantilla item is picked from the register (server/plantilla.js), which keeps plantillaItem
  // as the item's number; a number typed through the API is matched to the register, or recorded
  // there as a draft to review.
  'salaryGrade', 'step', 'plantillaItem', 'appointment', 'gsisNo', 'pera', 'rataRepresentation', 'rataTransportation', 'separationDate',
  // Due dates (PL-053; shared/due-dates.js): the appointment's end, the original appointment and the last
  // step increment. Blank stays blank: the Due dates list then works from the appointment history, if any.
  ...RECORD_DATE_KEYS,
];
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]]));
function trimStrings(obj) {
  for (const [k, v] of Object.entries(obj)) if (typeof v === 'string') obj[k] = v.trim().slice(0, k === 'address' ? 300 : 120);
  return obj;
}
export const CATEGORIES = { teaching: 'Teaching', 'non-teaching': 'Non-teaching' };

function validateSchedule(s) {
  if (!TIME_RE.test(s?.shiftStart || '') || !TIME_RE.test(s?.shiftEnd || '')) fail('Shift start and end must be HH:MM.');
  const workDays = (s.workDays || []).map(Number).filter((d) => d >= 0 && d <= 6);
  if (!workDays.length) fail('Pick at least one work day.');
  return { shiftStart: s.shiftStart, shiftEnd: s.shiftEnd, breakMinutes: Math.min(240, Math.max(0, Number(s.breakMinutes) || 0)), workDays: [...new Set(workDays)].sort() };
}

export function nextEmployeeNo(data) {
  return nextNumber(data, 'employeeNo');
}

export function validateEmployee(input, data, existingId) {
  const e = trimStrings(pick(input, EMPLOYEE_FIELDS));
  if (!e.employeeNo && !existingId) e.employeeNo = nextEmployeeNo(data);
  for (const [f, label] of [['employeeNo', 'Employee number'], ['firstName', 'First name'], ['lastName', 'Last name'], ['hireDate', 'Date hired']]) {
    if (!e[f]) fail(`${label} is required.`);
  }
  if (!DATE_RE.test(e.hireDate)) fail('Date hired must be YYYY-MM-DD.');
  if (e.birthDate && !DATE_RE.test(e.birthDate)) fail('Birth date must be YYYY-MM-DD.');
  if (e.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.email)) fail('That email address does not look right.');
  if (!['monthly', 'daily'].includes(e.payType)) fail('Pay type must be monthly or daily.');
  // Salary grade and step (government): the monthly rate comes from the salary schedule.
  // Private-school payroll has no salary grades: the rate entered is the rate.
  if (data.hrSettings.payrollSystem !== 'government') e.salaryGrade = null;
  e.salaryGrade = e.salaryGrade === '' || e.salaryGrade == null ? null : Math.round(Number(e.salaryGrade));
  if (e.salaryGrade != null) {
    if (!(e.salaryGrade >= 1 && e.salaryGrade <= 33)) fail('Salary grade must be 1 to 33.');
    e.step = Math.round(Number(e.step) || 1);
    if (!(e.step >= 1 && e.step <= stepsIn(e.salaryGrade))) fail(`Salary grade ${e.salaryGrade} has steps 1 to ${stepsIn(e.salaryGrade)}.`);
    e.payType = 'monthly';
    e.rate = salaryFor(e.salaryGrade, e.step, localDate());
  } else e.step = null;
  e.appointment = APPOINTMENTS.includes(e.appointment) ? e.appointment : '';
  // Date of separation (resignation, retirement, end of contract): bonuses look at service on their cut-off date.
  e.separationDate = e.separationDate || null;
  if (e.separationDate && (!DATE_RE.test(e.separationDate) || e.separationDate < e.hireDate)) fail('Date separated must be a date after the date hired.');
  // The due-date fields: a real date, or blank (left as it was when not sent).
  for (const [k, label] of RECORD_DATE_FIELDS) {
    if (!(k in e)) continue;
    e[k] = e[k] == null ? '' : String(e[k]).trim();
    if (e[k] && !isDate(e[k])) fail(`${label}: pick a real date, or leave it blank.`);
  }
  if (e.appointmentEndDate && e.appointmentEndDate < e.hireDate) fail('Appointment ends on: a date after the date hired.');
  e.pera = e.pera !== false && e.pera !== 'false';
  for (const k of ['rataRepresentation', 'rataTransportation']) {
    e[k] = Math.max(0, Number(e[k]) || 0);
    if (e[k] > 100000) fail('RATA must be at most ₱100,000 a month each.');
  }
  e.rate = Number(e.rate);
  if (!(e.rate > 0)) fail('Rate must be greater than zero.');
  e.allowance = Math.max(0, Number(e.allowance) || 0);
  e.minimumWageEarner = Boolean(e.minimumWageEarner);
  e.flexTime = Boolean(e.flexTime);
  e.status = e.status === 'Inactive' ? 'Inactive' : 'Active';
  e.category = CATEGORIES[e.category] ? e.category : 'non-teaching';
  e.schedule = validateSchedule(e.schedule || data.hrSettings.schedule);
  const dup = data.employees.find((x) => x.employeeNo.toLowerCase() === e.employeeNo.toLowerCase() && x.id !== existingId);
  if (dup) fail(`Employee number ${e.employeeNo} is already used.`);
  return e;
}

function validateEntry(input, data, existingId) {
  const e = {
    employeeId: input.employeeId,
    date: input.date,
    type: input.type === 'leave' ? 'leave' : 'work',
    timeIn: input.timeIn || null,
    timeOut: input.timeOut || null,
    // Lunch out and in (HR settings → Record the lunch break): kept on any work day that has them.
    lunchOut: input.lunchOut || null,
    lunchIn: input.lunchIn || null,
    otApproved: Boolean(input.otApproved),
    remote: input.type !== 'leave' && Boolean(input.remote),
    leaveTypeId: null,
    paid: null,
    notes: String(input.notes || '').trim().slice(0, 300),
  };
  if (!DATE_RE.test(e.date || '')) fail('Date must be YYYY-MM-DD.');
  if (e.type === 'leave') {
    e.timeIn = e.timeOut = e.lunchOut = e.lunchIn = null;
    e.otApproved = false;
    // A leave day has a type, so it comes off that leave's credits (a day without one was paid leave from nowhere).
    if (!input.leaveTypeId) fail('Pick the leave type.');
    const type = findLeaveType(data, input.leaveTypeId);
    Object.assign(e, { leaveTypeId: type.id, paid: type.paid });
  } else if (e.remote && !e.timeIn) {
    // A remote-work day without clock times counts as a full scheduled day.
    if (e.timeOut || e.lunchOut || e.lunchIn) fail('Enter a time in, or leave the times blank for a full remote day.');
  } else {
    if (!TIME_RE.test(e.timeIn || '')) fail('Time in must be HH:MM.');
    if (e.timeOut && !TIME_RE.test(e.timeOut)) fail('Time out must be HH:MM.');
    if (e.lunchOut && !TIME_RE.test(e.lunchOut)) fail('Lunch out must be HH:MM.');
    if (e.lunchIn && !TIME_RE.test(e.lunchIn)) fail('Lunch in must be HH:MM.');
    if (e.timeOut && toMinutes(e.timeOut) === toMinutes(e.timeIn)) fail('Time out must differ from time in.');
    const order = entryOrderProblem(e);
    if (order) fail(order);
  }
  const dup = data.timeEntries.find((x) => x.employeeId === e.employeeId && x.date === e.date && x.id !== existingId);
  if (dup) fail('This employee already has a record on that date. Edit it instead.');
  return e;
}

export function summarizeRun(run) {
  const sum = (f) => Math.round(run.payslips.reduce((a, p) => a + f(p), 0) * 100) / 100;
  run.totals = {
    employees: run.payslips.length,
    grossPay: sum((p) => p.grossPay),
    totalDeductions: sum((p) => p.totalDeductions),
    netPay: sum((p) => p.netPay),
    employerContributions: sum((p) => Object.values(p.employerShare || {}).reduce((a, v) => a + (Number(v) || 0), 0)),
  };
  return run;
}

// What each recurring deduction has had taken in finalized runs (other than `exceptRunId`).
export function deductionsPaid(data, exceptRunId = null) {
  const paid = {};
  for (const r of data.payrollRuns) {
    if (r.status !== 'finalized' || r.id === exceptRunId) continue;
    for (const p of r.payslips) for (const d of p.deductions?.items || []) paid[d.id] = Math.round(((paid[d.id] || 0) + d.amount) * 100) / 100;
  }
  return paid;
}

// Bonuses already paid this year that count toward the P90,000 exemption, per employee.
function benefitsThisYear(data, year, exceptRunId) {
  const used = {};
  for (const r of data.payrollRuns) {
    if (r.status !== 'finalized' || r.id === exceptRunId || r.kind === 'regular' || !r.kind || !String(r.payDate).startsWith(String(year))) continue;
    for (const p of r.payslips) used[p.employeeId] = (used[p.employeeId] || 0) + (p.benefitsCounted || 0);
  }
  return used;
}

// The employee as a run pays them: with the position and salary they held on that date, when an appointment that
// takes effect after it has been confirmed since (the record then has the new pay; appointmentHistory's row keeps
// what it was before: server/appointment.js). A December payroll computed in January pays December's salary.
export function payAsOf(employee, date) {
  const later = (employee.appointmentHistory || []).filter((r) => r.before && r.from > date).sort((a, b) => a.from.localeCompare(b.from))[0];
  return later ? { ...employee, ...later.before } : employee;
}

// asOf: today, so days still to come are not absences (shared/gov-pay.js). Left out for the demo's finished periods.
export function computeRun(data, run, asOf = '') {
  const { hrSettings, employees } = data;
  const entriesOf = entriesByEmployee(data);
  const previous = new Map(run.payslips.map((p) => [p.employeeId, p.adjustments]));
  const people = employees.filter((e) => run.employeeIds.includes(e.id)).map((e) => payAsOf(e, run.kind && run.kind !== 'regular' ? run.payDate : run.periodEnd));
  // The run's campus's holidays (HR settings → Holidays): not absences.
  const holidays = holidaysAt(data.holidays, run.campusId);
  if (run.system === 'government' && run.kind && run.kind !== 'regular') {
    // A bonus or allowance run: eligibility, the P90,000 exemption so far this year, tax on any excess.
    const year = Number(run.year);
    const used = benefitsThisYear(data, year, run.id);
    const g = hrSettings.gov;
    run.payslips = people.map((employee) => {
      const m = monthlySalary(employee, run.payDate) || 0;
      const monthlyTaxable = Math.max(0, m - m * g.gsisPersonal - Math.min(m, hrSettings.rates.philhealth.ceiling) * hrSettings.rates.philhealth.rate / 2 - Math.min(m, hrSettings.rates.pagibig.maxFundSalary) * hrSettings.rates.pagibig.eeRate);
      return computeGovBonus({ employee, kind: run.kind, year, payDate: run.payDate, settings: hrSettings, ytdExempt: used[employee.id] || 0, monthlyTaxable, adjustments: previous.get(employee.id) });
    }).sort((a, b) => a.employee.name.localeCompare(b.employee.name));
  } else if (run.system === 'government') {
    const paid = deductionsPaid(data, run.id);
    const year = Number(run.periodEnd.slice(0, 4));
    const vlId = hrSettings.gov.vacationLeaveId;
    run.payslips = people.map((employee) => {
      const vl = leaveBalances(data, employee.id, year, entriesOf(employee.id)).find((b) => b.leaveTypeId === vlId);
      return computeGovPayslip({
        employee, entries: entriesOf(employee.id), periodStart: run.periodStart, periodEnd: run.periodEnd, settings: hrSettings, adjustments: previous.get(employee.id),
        deductions: (data.payrollDeductions || []).filter((d) => d.employeeId === employee.id), paidSoFar: paid, vlRemaining: vl?.remaining ?? 0, holidays, asOf,
      });
    }).sort((a, b) => a.employee.name.localeCompare(b.employee.name));
  } else {
    run.payslips = people
      .map((employee) => computePayslip({ employee, entries: entriesOf(employee.id), periodStart: run.periodStart, periodEnd: run.periodEnd, settings: hrSettings, adjustments: previous.get(employee.id), holidays, asOf }))
      .sort((a, b) => a.employee.name.localeCompare(b.employee.name));
  }
  run.payFrequency = hrSettings.payFrequency;
  run.updatedAt = new Date().toISOString();
  return summarizeRun(run);
}

const assertDraft = (run) => run.status === 'draft' || fail('This payroll run is finalized and can no longer be changed.');

function num(value, label, min, max) {
  const n = Number(value);
  if (value === '' || value == null || !Number.isFinite(n) || n < min || n > max) fail(`${label} must be between ${min} and ${max}.`);
  return n;
}

function validateTaxTable(rows, label) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 15) fail(`${label} tax table needs 1 to 15 brackets.`);
  const out = rows
    .map((r, i) => ({
      over: num(r.over, `${label} bracket ${i + 1} "over"`, 0, 1e9),
      base: num(r.base, `${label} bracket ${i + 1} base tax`, 0, 1e9),
      rate: num(r.rate, `${label} bracket ${i + 1} rate`, 0, 1),
    }))
    .sort((a, b) => a.over - b.over);
  if (out[0].over !== 0) fail(`${label} tax table must start at 0.`);
  if (new Set(out.map((r) => r.over)).size !== out.length) fail(`${label} tax table has two brackets with the same starting amount.`);
  return out;
}

function validatePayrollConfig(s, data, prev) {
  s.payFrequency = s.payFrequency === 'monthly' ? 'monthly' : 'semi-monthly';
  s.workDaysPerYear = num(s.workDaysPerYear, 'Work days per year', 200, 366);
  s.gracePeriodMinutes = num(s.gracePeriodMinutes, 'Grace period', 0, 120);
  s.minimumOvertimeMinutes = num(s.minimumOvertimeMinutes, 'Minimum overtime', 0, 480);
  s.overtimeMultiplier = num(s.overtimeMultiplier, 'Overtime rate', 1, 5);
  s.restDayMultiplier = num(s.restDayMultiplier, 'Rest day rate', 1, 5);
  s.contributions = Object.fromEntries(['gsis', 'sss', 'philhealth', 'pagibig', 'withholdingTax'].map((k) => [k, Boolean(s.contributions[k])]));
  s.payrollSystem = s.payrollSystem === 'private' ? 'private' : 'government';
  const g = s.gov;
  s.gov = {
    gsisPersonal: num(g.gsisPersonal, 'GSIS personal share', 0, 1), gsisGovernment: num(g.gsisGovernment, 'GSIS government share', 0, 1), ecc: num(g.ecc, 'Employees\' Compensation', 0, 10000),
    pera: num(g.pera, 'PERA', 0, 100000), peraTaxable: Boolean(g.peraTaxable),
    workingDaysPerMonth: num(g.workingDaysPerMonth, 'Working days a month', 15, 31),
    netPayFloor: num(g.netPayFloor, 'Minimum net pay', 0, 1e6),
    overtime: g.overtime === 'pay' ? 'pay' : 'cto',
    overtimeRegular: num(g.overtimeRegular, 'Overtime rate (work days)', 1, 5), overtimeRestDay: num(g.overtimeRestDay, 'Overtime rate (rest days)', 1, 5),
    overtimeCapPercent: num(g.overtimeCapPercent, 'Overtime cap', 0, 100),
    tardiness: g.tardiness === 'salary' ? 'salary' : 'leave',
    vacationLeaveId: (data?.leaveTypes || []).some((t) => t.id === g.vacationLeaveId) || !data?.leaveTypes?.length ? String(g.vacationLeaveId || 'vl').slice(0, 40) : fail('Pick the leave type that tardiness and undertime are charged to.'),
    benefitsExemptCeiling: num(g.benefitsExemptCeiling, '13th-month and other benefits exemption', 0, 1e7),
    cashGift: num(g.cashGift, 'Cash gift', 0, 1e6), pei: num(g.pei, 'PEI', 0, 1e6),
    clothingAllowance: num(g.clothingAllowance, 'Clothing allowance', 0, 1e6), clothingExemptCeiling: num(g.clothingExemptCeiling, 'Clothing de minimis ceiling', 0, 1e6),
    clothingMinMonths: num(g.clothingMinMonths, 'Months of service for the clothing allowance', 0, 24),
    jobOrderEwt: num(g.jobOrderEwt, 'Job order withholding tax', 0, 1), jobOrderPercentageTax: num(g.jobOrderPercentageTax, 'Job order percentage tax', 0, 1),
    payrollFund: /^\d{2}$/.test(String(g.payrollFund || '')) ? String(g.payrollFund) : '01',
  };
  // The fund cluster payroll is charged to must be one Finance uses.
  const funds = data?.finSettings?.funds;
  if (Array.isArray(funds) && funds.length && !funds.includes(s.gov.payrollFund)) fail(`Fund ${s.gov.payrollFund} is not one of the fund clusters switched on in Finance (${funds.join(', ')}).`);
  // Draft runs were computed under the old rules: changing how pay is computed under them would mix the two.
  if (prev && data && (prev.payrollSystem !== s.payrollSystem || prev.payFrequency !== s.payFrequency)) {
    const drafts = data.payrollRuns.filter((r) => r.status === 'draft').length;
    if (drafts) fail(`Finalize or delete the ${drafts} draft payroll run${drafts === 1 ? '' : 's'} before changing the payroll system or pay frequency.`);
  }
  const { sss, philhealth, pagibig } = s.rates;
  s.rates.sss = {
    eeRate: num(sss.eeRate, 'SSS employee rate', 0, 1), erRate: num(sss.erRate, 'SSS employer rate', 0, 1),
    minMsc: num(sss.minMsc, 'SSS minimum salary credit', 0, 1e7), maxMsc: num(sss.maxMsc, 'SSS maximum salary credit', 0, 1e7),
    mscStep: num(sss.mscStep, 'SSS salary credit step', 1, 1e6),
    ecLow: num(sss.ecLow, 'SSS EC (low)', 0, 1e5), ecHigh: num(sss.ecHigh, 'SSS EC (high)', 0, 1e5), ecThreshold: num(sss.ecThreshold, 'SSS EC threshold', 0, 1e7),
  };
  if (s.rates.sss.minMsc >= s.rates.sss.maxMsc) fail('SSS minimum salary credit must be below the maximum.');
  s.rates.philhealth = { rate: num(philhealth.rate, 'PhilHealth rate', 0, 1), floor: num(philhealth.floor, 'PhilHealth floor', 0, 1e7), ceiling: num(philhealth.ceiling, 'PhilHealth ceiling', 0, 1e7) };
  if (s.rates.philhealth.floor > s.rates.philhealth.ceiling) fail('PhilHealth floor must not exceed the ceiling.');
  s.rates.pagibig = {
    eeRate: num(pagibig.eeRate, 'Pag-IBIG employee rate', 0, 1), eeLowRate: num(pagibig.eeLowRate, 'Pag-IBIG low-income rate', 0, 1),
    lowThreshold: num(pagibig.lowThreshold, 'Pag-IBIG low-income threshold', 0, 1e7), erRate: num(pagibig.erRate, 'Pag-IBIG employer rate', 0, 1),
    maxFundSalary: num(pagibig.maxFundSalary, 'Pag-IBIG maximum fund salary', 0, 1e7),
  };
  s.rates.tax = { 'semi-monthly': validateTaxTable(s.rates.tax['semi-monthly'], 'Semi-monthly'), monthly: validateTaxTable(s.rates.tax.monthly, 'Monthly') };
  return s;
}

// What an employee record already has on file (its 201 file): attendance, requests, payroll, loans,
// leave taken or adjusted, appointments, clearances, training, ratings and awards, work experience.
// A record with any of these is kept for good: the employee is separated and the record archived,
// never deleted. Returns the names of what is there (empty: a record made in error, nothing attached).
export function employeeHistory(data, id) {
  const has = (k, test = (x) => x.employeeId === id) => (data[k] || []).some(test);
  return [
    [has('timeEntries'), 'attendance (DTR)'],
    [has('requests'), 'leave or other requests'],
    [has('leaveAdjustments'), 'leave adjustments'],
    [has('payrollRuns', (r) => (r.employeeIds || []).includes(id)), 'payroll'],
    [has('payrollDeductions'), 'loans or deductions'],
    [has('appointments', (a) => a.employeeId === id || a.confirmed?.employeeId === id), 'appointments'],
    [has('clearances'), 'a clearance'],
    [['ldIdps', 'ldApplications', 'ldRecords'].some((k) => has(k)), 'learning and development'],
    [['perfRatings', 'rewards'].some((k) => has(k)), 'performance ratings or awards'],
    [has('workExperience', (w) => w.ownerKind === 'employee' && w.ownerId === id), 'work experience'],
  ].filter(([yes]) => yes).map(([, what]) => what);
}

// Everything removed with an employee record (attendance, requests, credits), and accounts unlinked.
// Only for records with no history (employeeHistory) and the demo school's.
export function deleteEmployees(data, ids, removeFile = () => {}) {
  const gone = new Set(ids);
  vacateFor(data, gone); // their plantilla items become vacant
  forgetLdEmployees(data, gone, removeFile); // their IDPs, training applications and records, with the certificates (server/hris-ld.js)
  forgetPerfEmployees(data, gone, removeFile); // their IPCR ratings and awards, with the files (server/hris-perf.js)
  forgetClearanceEmployees(data, gone, removeFile); // their clearances, with the files (server/hris-clearance.js)
  data.workExperience = (data.workExperience || []).filter((e) => !(e.ownerKind === 'employee' && gone.has(e.ownerId))); // their work experience entries
  data.timeEntries = data.timeEntries.filter((e) => !gone.has(e.employeeId));
  for (const r of data.requests) if (gone.has(r.employeeId) && r.attachment) removeFile(r.attachment.id);
  data.requests = data.requests.filter((r) => !gone.has(r.employeeId));
  for (const k of ['leaveCredits', 'leaveAccess', 'leaveAdjustments', 'payrollDeductions']) data[k] = (data[k] || []).filter((c) => !gone.has(c.employeeId));
  for (const u of data.users) if (gone.has(u.employeeId)) u.employeeId = null;
  data.employees = data.employees.filter((e) => !gone.has(e.id));
}

// Finance office accounts (Chief Accountant, Budget Officer, Cashier, Supply, Approving Officer)
// are made and changed by an administrator only, as in Finance's own settings: otherwise an
// HR manager could give an account they control the power to approve payments (separation of duties).
const FINANCE_OFFICE = HRIS_ROLES.filter((r) => (ROLES[r].permissions || []).some((p) => p.startsWith('finance.')));
// The account types a user may give an employee's sign-in account (Employees → Account, and
// Confirm the appointment): none without hris.accounts; Finance office types by an administrator only.
export const assignableRoles = (caller) => (!userCan(caller, 'hris.accounts') ? [] : caller.role === 'admin' ? HRIS_ROLES : HRIS_ROLES.filter((r) => !FINANCE_OFFICE.includes(r)));

export function registerHrisRoutes(route, ctx) {
  const { db } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const today = () => ctx.today();

  // ----- Scope -----
  const campusEmployees = (campusId) => data().employees.filter((e) => e.campusId === campusId);
  const employeeIn = (campusId, id) => data().employees.find((e) => e.id === id && e.campusId === campusId) || fail('Employee not found at this campus.', 404);
  const findRun = (id, campusId) => data().payrollRuns.find((r) => r.id === id && r.campusId === campusId) || fail('Payroll run not found.', 404);
  // Finalized regular runs that paid this employee for any of the dates (whatever campus they were at then), and
  // what is said when such a day changes: the payslip does not.
  const paidOn = (employeeId, dates) => data().payrollRuns.filter((r) => r.status === 'finalized' && (!r.kind || r.kind === 'regular') && dates.some((d) => d >= r.periodStart && d <= r.periodEnd) && r.payslips.some((p) => p.employeeId === employeeId));
  const paidWarning = (runs) => (runs.length ? `Payroll for ${runs.map((r) => `${r.periodStart} to ${r.periodEnd}`).join(', ')} is already finalized, so those payslips are unchanged. If the pay is affected, correct it in the next run with Adjust.` : null);
  const finalizedOn = (campusId, dates) => data().payrollRuns.filter((r) => r.campusId === campusId && r.status === 'finalized' && dates.some((d) => d >= r.periodStart && d <= r.periodEnd));
  function linkedEmployee(user) {
    const emp = user.employeeId && data().employees.find((e) => e.id === user.employeeId);
    if (!emp) fail('Your account is not linked to an employee record yet. Ask HR to link it.');
    return emp;
  }
  // The linked account, for the employee screens.
  const accountOf = (emp) => {
    const u = data().users.find((x) => x.employeeId === emp.id);
    return u ? { id: u.id, name: u.name, username: u.username, role: u.role, roleLabel: ROLES[u.role]?.label || u.role, status: u.status, hrisOnly: HRIS_ROLES.includes(u.role), lastLoginAt: u.lastLoginAt || null } : null;
  };
  // With the plantilla item the employee holds (server/plantilla.js), and a number typed on the
  // record before the register that could not be linked (it is on the item's "to review" notes).
  // What the employee form edits: its version is checked when the form is saved.
  const formOf = (emp) => [EMPLOYEE_FIELDS.map((k) => emp[k] ?? null), emp.campusId, itemOf(data(), emp.id)?.id || ''];
  const employeeView = (emp) => {
    const plantilla = itemSummary(data(), emp.id);
    return { ...emp, rev: revOf(formOf(emp)), campusName: campusName(data(), emp.campusId), account: accountOf(emp), plantilla, plantillaTyped: !plantilla && emp.plantillaItem ? emp.plantillaItem : '', dueBasis: recordDatesView(data(), emp) };
  };
  // The plantilla item picked on the employee form (plantillaItemId: an item's id, or '' for none).
  // Undefined: no change. Checked before anything is saved; linking never changes the appointment.
  function itemChoice(user, emp, body, merged) {
    if (!('plantillaItemId' in body)) return { change: false };
    const want = String(body.plantillaItemId || '');
    const current = emp ? itemOf(data(), emp.id) : null;
    if (want === (current?.id || '')) return { change: false };
    if (!userCan(user, 'hris.plantilla')) fail('Your account cannot change plantilla items. Ask HR (People → Plantilla).', 403);
    if (!want) return { change: true, item: null, current };
    const ids = new Set(campusesFor(data(), user).map((c) => c.id));
    const item = plantillaItems(data()).find((i) => i.id === want && ids.has(i.campusId)) || fail('Plantilla item not found at your campuses.', 404);
    if (item.status !== 'vacant') fail(`Item ${item.itemNo} is not vacant.`);
    if (offPlantilla(merged)) fail('Job orders and contracts of service are not on the plantilla: leave the plantilla item empty.');
    return { change: true, item, current };
  }
  function applyItem(choice, emp, log) {
    if (choice.change) {
      if (choice.current) unlinkIncumbent(data(), choice.current, log, 'From the employee record');
      if (choice.item) linkIncumbent(data(), choice.item, emp, log, 'From the employee record');
    }
    reconcileEmployee(data(), emp, log); // a number typed through the API, if any
  }
  // Each campus has its own clock-in location; the screens get the one for the campus they are on.
  const hrSettingsView = (campusId) => {
    const { locations: _all, ...s } = data().hrSettings;
    return {
      ...s, employerName: data().settings.schoolName, location: locationSettings(data(), campusId),
      // For Payroll setup's choices: the leave types tardiness can be charged to, and Finance's fund clusters.
      leaveTypeChoices: data().leaveTypes.filter((t) => t.active !== false && t.paid !== false).map((t) => ({ id: t.id, code: t.code, name: t.name })),
      fundChoices: data().finSettings?.funds || ['01'],
      // The holidays at this campus (the leave form leaves them out of its day count).
      holidays: holidaysAt(data().holidays, campusId).map((h) => ({ date: h.date, name: h.name, type: h.type })).sort((a, b) => a.date.localeCompare(b.date)),
    };
  };
  // Clock-in locations past each campus's retention period are removed at start-up and while the server runs.
  if (purgeOldLocations(data(), ctx.now())) save();
  setInterval(() => purgeOldLocations(data(), ctx.now()) && save(), 6 * 60 * 60 * 1000).unref();

  // ----- Settings -----
  route('GET', '/api/hris/settings', 'hris', ({ campusId }) => hrSettingsView(campusId));
  // Employer details on payslips and the default work schedule (HR).
  route('PUT', '/api/hris/settings', 'hris:hris.settings', ({ body, user, campusId }) => {
    const s = data().hrSettings;
    if ('employerAddress' in body) s.employerAddress = text(body.employerAddress, 300);
    if ('employerTin' in body) s.employerTin = text(body.employerTin, 40);
    if (body.schedule) s.schedule = validateSchedule(body.schedule);
    // Attendance and requests (PL-040, PL-041): the lunch break, the MERF window, the reminders.
    if ('recordLunch' in body) {
      const on = body.recordLunch === true || body.recordLunch === 'true' || body.recordLunch === 'on';
      if (on !== s.recordLunch) delete s.recordLunchByDemo; // HR's choice now: removing the demo leaves it as it is
      s.recordLunch = on;
    }
    if ('merfPeriodsBack' in body) {
      const n = Number(body.merfPeriodsBack);
      if (!Number.isInteger(n) || n < 0 || n > MERF_PERIODS_BACK_MAX) fail(`A MERF may go back 0 to ${MERF_PERIODS_BACK_MAX} pay periods before the current one.`);
      s.merfPeriodsBack = n;
    }
    // Faculty (PL-047): proportional to the teaching load, or like other staff.
    if ('facultyDeductions' in body) {
      if (!['proportional', 'staff'].includes(body.facultyDeductions)) fail('Deductions for faculty: proportional to the teaching load, or like other staff.');
      s.facultyDeductions = body.facultyDeductions;
    }
    if (body.requestReminders) {
      const r = { ...mergeReminders(s.requestReminders), ...body.requestReminders };
      const remind = Number(r.remindDays);
      const escalate = Number(r.escalateDays);
      if (!Number.isInteger(remind) || remind < 1 || remind > REMINDER_LIMITS.remindMax) fail(`Remind the approvers after 1 to ${REMINDER_LIMITS.remindMax} days.`);
      if (!Number.isInteger(escalate) || escalate <= remind || escalate > REMINDER_LIMITS.escalateMax) fail(`Escalate after more days than the reminder (${remind}), and at most ${REMINDER_LIMITS.escalateMax}.`);
      s.requestReminders = { remindDays: remind, escalateDays: escalate };
    }
    s.updatedAt = new Date().toISOString();
    s.updatedBy = user.name;
    save();
    return hrSettingsView(campusId);
  });
  // Payroll setup: pay rules, deductions, government rates and tax tables (payroll, administrators).
  route('PUT', '/api/hris/payroll-config', 'hris:payroll.config', ({ body, user, campusId }) => {
    const next = mergeHrSettings({ ...data().hrSettings, ...pick(body, ['payFrequency', 'workDaysPerYear', 'gracePeriodMinutes', 'minimumOvertimeMinutes', 'overtimeMultiplier', 'restDayMultiplier', 'contributions', 'rates', 'payrollSystem']), gov: { ...data().hrSettings.gov, ...(body.gov || {}) } });
    data().hrSettings = { ...validatePayrollConfig(next, data(), data().hrSettings), payrollConfigUpdatedAt: new Date().toISOString(), payrollConfigUpdatedBy: user.name };
    save();
    return hrSettingsView(campusId);
  });

  // ----- Holidays (HR settings → Holidays): days that are not absences and not charged as leave -----
  // Each is for every campus (campusId null) or one campus (a local holiday). Payslips already
  // finalized keep what they paid; draft runs take a change when they are recomputed.
  const holidayRows = () => (data().holidays ||= []);
  const myCampusIds = (user) => new Set(campusesFor(data(), user).map((c) => c.id));
  const holidayView = (h) => ({ ...h, typeLabel: HOLIDAY_TYPES[h.type] || h.type, campusName: h.campusId ? campusName(data(), h.campusId) : 'All campuses' });
  const holidayFor = (user, id) => {
    const h = holidayRows().find((x) => x.id === id);
    if (!h || (h.campusId && !myCampusIds(user).has(h.campusId))) fail('Holiday not found.', 404);
    return h;
  };
  function validateHoliday(user, body, id = null) {
    const date = String(body.date || '');
    if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) fail('Pick the date of the holiday.');
    const name = text(body.name, HOLIDAY_NAME_MAX) || fail('Name the holiday.');
    const type = HOLIDAY_TYPES[body.type] ? body.type : fail('Pick the kind: regular holiday or special non-working day.');
    const campusId = body.campusId ? String(body.campusId) : null;
    if (campusId && !myCampusIds(user).has(campusId)) fail('You can only add holidays for your own campuses.', 403);
    const same = holidayRows().find((h) => h.id !== id && h.date === date && (h.campusId || null) === campusId);
    if (same) fail(`${date} is already on the list as ${same.name}${campusId ? ` for ${campusName(data(), campusId)}` : ''}.`);
    return { date, name, type, campusId };
  }
  // Draft regular runs whose period has the date: to recompute.
  const draftsOn = (date, campusId) => data().payrollRuns.filter((r) => r.status === 'draft' && (!r.kind || r.kind === 'regular') && (!campusId || r.campusId === campusId) && r.periodStart <= date && date <= r.periodEnd);
  const holidayWarning = (date, campusId) => {
    const finalized = data().payrollRuns.filter((r) => r.status === 'finalized' && (!r.kind || r.kind === 'regular') && (!campusId || r.campusId === campusId) && r.periodStart <= date && date <= r.periodEnd);
    const drafts = draftsOn(date, campusId);
    return [finalized.length ? `Payroll for ${date} is already finalized, so those payslips are unchanged.` : '', drafts.length ? `Recompute the draft payroll run${drafts.length === 1 ? '' : 's'} for that period to apply it.` : ''].filter(Boolean).join(' ') || null;
  };
  route('GET', '/api/hris/holidays', 'hris', ({ user, query }) => {
    const mine = myCampusIds(user);
    return holidayRows()
      .filter((h) => h && DATE_RE.test(String(h.date)) && (!h.campusId || mine.has(h.campusId)) && (!query.year || h.date.startsWith(String(query.year))))
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.name).localeCompare(String(b.name)))
      .map(holidayView);
  });
  route('POST', '/api/hris/holidays', 'hris:hris.settings', ({ user, body }) => {
    const h = { id: randomUUID(), ...validateHoliday(user, body), createdAt: new Date().toISOString(), createdBy: user.name };
    holidayRows().push(h);
    save();
    return { ...holidayView(h), warning: holidayWarning(h.date, h.campusId) };
  }, { body: { date: t.str(10), name: t.str(HOLIDAY_NAME_MAX * 2), type: t.str(20), campusId: t.str(64) } });
  route('PUT', '/api/hris/holidays/:id', 'hris:hris.settings', ({ user, params, body }) => {
    const h = holidayFor(user, params.id);
    const before = h.date;
    Object.assign(h, validateHoliday(user, { ...h, ...body, campusId: 'campusId' in body ? body.campusId : h.campusId }, h.id), { updatedAt: new Date().toISOString(), updatedBy: user.name });
    save();
    return { ...holidayView(h), warning: holidayWarning(h.date, h.campusId) || (before !== h.date ? holidayWarning(before, h.campusId) : null) };
  }, { body: { date: t.str(10), name: t.str(HOLIDAY_NAME_MAX * 2), type: t.str(20), campusId: t.str(64) } });
  route('DELETE', '/api/hris/holidays/:id', 'hris:hris.settings', ({ user, params }) => {
    const h = holidayFor(user, params.id);
    data().holidays = holidayRows().filter((x) => x.id !== h.id);
    save();
    return { ok: true, warning: holidayWarning(h.date, h.campusId) };
  });
  // The regular holidays a year has by law, for every campus (dates already on the list are skipped).
  // Eid'l Fitr, Eid'l Adha and the special non-working days are proclaimed each year: HR adds them.
  route('POST', '/api/hris/holidays/regular', 'hris:hris.settings', ({ user, body }) => {
    const list = regularHolidays(body.year);
    if (!list.length) fail('Pick a year from 2000 to 2100.');
    const at = new Date().toISOString();
    const added = list.filter((x) => !holidayRows().some((h) => !h.campusId && h.date === x.date))
      .map((x) => ({ id: randomUUID(), ...x, campusId: null, createdAt: at, createdBy: user.name }));
    holidayRows().push(...added);
    save();
    return { added: added.length, holidays: added.map(holidayView) };
  }, { body: { year: t.int(2000, 2100) } });

  // ----- Dashboard -----
  route('GET', '/api/hris/dashboard', 'hris:hris.dashboard', ({ campusId, user }) => {
    const date = today();
    const all = campusEmployees(campusId);
    const active = all.filter((e) => e.status === 'Active');
    const ids = new Set(active.map((e) => e.id));
    const todays = data().timeEntries.filter((e) => e.date === date && ids.has(e.employeeId));
    const s = data().hrSettings;
    // Faculty paid by their teaching load are expected only on days with classes.
    const holidayToday = holidaysAt(data().holidays, campusId).some((h) => h.date === date);
    const expectedOn = (e) => {
      const sc = scheduleFor(e, s);
      return !holidayToday && sc.workDays.includes(new Date(`${date}T00:00`).getDay()) && (!sc.faculty || facultyMinutesOn(sc, date) > 0);
    };
    const scheduledToday = active.filter((e) => expectedOn(e) && e.hireDate <= date);
    const byId = new Map(active.map((e) => [e.id, e]));
    // Late today: clocked in after the shift start plus the grace period, on a scheduled work
    // day (rest-day work is never late) and not on flexible time.
    const lateBy = (t) => {
      const sched = scheduleFor(byId.get(t.employeeId), s);
      if (t.type !== 'work' || !t.timeIn || sched.flex || !sched.workDays.includes(dayOfWeek(t.date))) return 0;
      // Faculty: the class time missed before the time in, exactly as the DTR and payroll count it.
      if (sched.faculty) {
        const c = computeEntry({ ...t, timeOut: t.timeOut || '23:59' }, sched, s);
        return c.lateMinutes - c.lunchLateMinutes;
      }
      const mins = toMinutes(t.timeIn) - toMinutes(sched.shiftStart);
      return mins > (Number(s.gracePeriodMinutes) || 0) ? mins : 0;
    };
    const late = todays.filter((t) => lateBy(t) > 0);
    // Everyone scheduled today or with a record today, with their status (as on the ERP dashboard).
    const rowOf = (emp) => {
      const t = todays.find((x) => x.employeeId === emp.id);
      const status = !t ? 'not-in' : t.type === 'leave' ? 'leave' : t.remote && !t.timeIn ? 'remote' : t.timeIn && !t.timeOut ? 'in' : 'done';
      return {
        id: emp.id, name: `${emp.lastName}, ${emp.firstName}`, position: emp.position || '', department: emp.department || '',
        status, timeIn: t?.timeIn || '', timeOut: t?.timeOut || '', remote: Boolean(t?.remote), lateMinutes: t ? lateBy(t) : 0,
        shiftStart: scheduleFor(emp, s).shiftStart, flex: Boolean(emp.flexTime),
      };
    };
    const rowIds = new Set([...scheduledToday.map((e) => e.id), ...todays.map((t) => t.employeeId)]);
    const order = { in: 0, done: 1, remote: 2, leave: 3, 'not-in': 4 };
    const rows = active.filter((e) => rowIds.has(e.id)).map(rowOf).sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
    const count = (list, key) => Object.entries(list.reduce((m, e) => ((m[e[key] || '—'] = (m[e[key] || '—'] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
    const month = date.slice(5, 7);
    const pending = data().requests.filter((r) => r.status === 'pending' && ids.has(r.employeeId));
    const upcoming = data().requests
      .filter((r) => r.status === 'approved' && r.kind !== 'merf' && ids.has(r.employeeId) && r.endDate >= date && r.startDate <= localDate(new Date(new Date(`${date}T00:00`).getTime() + 14 * 86400000)))
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
      .slice(0, 8)
      // Who is away and when, never which leave: a leave type (sick, maternity, solo parent…) says something about
      // a person's health or family that everyone who opens the dashboard need not know.
      .map((r) => ({ id: r.id, kind: r.kind, startDate: r.startDate, endDate: r.endDate, days: r.days, name: `${byId.get(r.employeeId).firstName} ${byId.get(r.employeeId).lastName}` }));
    // The latest regular payroll (bonus runs are not "the payroll").
    const runs = userCan(user, 'payroll.view') ? data().payrollRuns.filter((r) => r.campusId === campusId && (!r.kind || r.kind === 'regular')).sort((a, b) => b.periodStart.localeCompare(a.periodStart)) : [];
    return {
      date,
      headcount: active.length,
      inactive: all.length - active.length,
      teaching: active.filter((e) => e.category === 'teaching').length,
      byStatus: count(active, 'employmentStatus'),
      byDepartment: count(active, 'department'),
      today: {
        scheduled: scheduledToday.length,
        present: todays.filter((t) => t.type === 'work' && (t.timeIn || t.remote)).length,
        clockedIn: todays.filter((t) => t.type === 'work' && t.timeIn && !t.timeOut).length,
        late: late.length,
        onLeave: todays.filter((t) => t.type === 'leave').length,
        remote: todays.filter((t) => t.remote).length,
        notIn: scheduledToday.filter((e) => !todays.some((t) => t.employeeId === e.id)).map((e) => ({ id: e.id, name: `${e.lastName}, ${e.firstName}`, position: e.position || '' })),
        rows,
      },
      pendingRequests: pending.length,
      upcoming,
      birthdays: active.filter((e) => e.birthDate?.slice(5, 7) === month).sort((a, b) => a.birthDate.slice(8).localeCompare(b.birthDate.slice(8))).map((e) => ({ id: e.id, name: `${e.firstName} ${e.lastName}`, day: e.birthDate.slice(5) })),
      unlinked: active.filter((e) => !data().users.some((u) => u.employeeId === e.id)).length,
      // People → Due dates: overdue, and due in the next 30 days, at this campus (PL-053).
      due: userCan(user, 'hris.due') ? dueSummary(data(), date, all) : null,
      latestRun: runs[0] ? { id: runs[0].id, periodStart: runs[0].periodStart, periodEnd: runs[0].periodEnd, payDate: runs[0].payDate, status: runs[0].status, totals: runs[0].totals } : null,
      // The day sheet (server/hris-dashboard.js): the work waiting for this reader, by person and age, each part
      // only with the permission that acts on it; who is not in yet and how long past their start.
      asOf: localTime(ctx.now()),
      work: hrWork(data(), { campusId, today: date, nowTime: localTime(ctx.now()), can: (p) => userCan(user, p), employees: all }),
      lateToday: late.map((t) => ({ id: t.employeeId, name: `${byId.get(t.employeeId).firstName} ${byId.get(t.employeeId).lastName}`, position: byId.get(t.employeeId).position || '', timeIn: t.timeIn, lateMinutes: lateBy(t) })).sort((a, b) => b.lateMinutes - a.lateMinutes),
      unlinkedSetup: userCan(user, 'hris.accounts'),
      plantilla: userCan(user, 'hris.plantilla') || userCan(user, 'employees.view') ? plantillaAt(data(), campusId) : null,
      hiredSince: active.filter((e) => e.hireDate && e.hireDate > localDate(new Date(new Date(`${date}T00:00`).getTime() - 30 * 86400000))).map((e) => ({ name: `${e.firstName} ${e.lastName}`, hireDate: e.hireDate })),
    };
  });

  // The payroll dashboard: the runs and remittances that wait, the open period, the latest payroll's checks.
  route('GET', '/api/hris/payroll/dashboard', 'hris:payroll.view', ({ campusId, user }) => ({
    ...payrollDashboard(data(), { campusId, today: today(), employees: campusEmployees(campusId) }),
    asOf: localTime(ctx.now()), canEdit: userCan(user, 'payroll.edit'),
  }), { audit: false });

  // ----- Employees -----
  route('GET', '/api/hris/employees', 'hris:employees.view', ({ campusId }) => campusEmployees(campusId).map(employeeView));
  // With what the record has on file: a record with any history is separated and archived, never deleted.
  route('GET', '/api/hris/employees/:id', 'hris:employees.view', ({ params, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    return { ...employeeView(emp), history: employeeHistory(data(), emp.id) };
  });

  // ----- Teaching load (PL-047): the weekly blocks a faculty member's deductions are measured against -----
  // The teacher account linked to the employee record, if any.
  const teacherOf = (emp) => data().users.find((u) => u.employeeId === emp.id && u.role === 'teacher' && u.status === 'active') || null;
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function validateBlocks(list) {
    if (!Array.isArray(list)) fail('Send the teaching load as a list of blocks.');
    if (list.length > TEACHING_BLOCKS_MAX) fail(`A teaching load has at most ${TEACHING_BLOCKS_MAX} blocks.`);
    const out = list.map((b, i) => {
      const day = Number(b?.day);
      const start = String(b?.start || '');
      const end = String(b?.end || '');
      if (!Number.isInteger(day) || day < 0 || day > 6) fail(`Block ${i + 1}: pick a day.`);
      if (!TIME_RE.test(start) || !TIME_RE.test(end)) fail(`Block ${i + 1}: start and end as HH:MM.`);
      if (toMinutes(end) <= toMinutes(start)) fail(`Block ${i + 1} (${DAY_NAMES[day]} ${start}–${end}): it must end after it starts, on the same day.`);
      return { day, start, end, label: text(b?.label || '', 80) };
    });
    return out.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  }
  // What Academic says this teacher teaches in the current term, at every campus (faculty teach at
  // several; another campus's classes are named with it).
  function loadFromAcademic(emp) {
    const teacher = teacherOf(emp);
    if (!teacher) return { teacher: null, term: null, blocks: [] };
    const termId = data().settings.currentTermId;
    const term = data().terms.find((t) => t.id === termId) || null;
    const blocks = [];
    for (const sec of data().sections.filter((x) => x.teacherId === teacher.id && x.termId === termId && x.status !== 'cancelled')) {
      const course = data().courses.find((c) => c.id === sec.courseId);
      const where = sec.campusId && sec.campusId !== emp.campusId ? ` · ${campusName(data(), sec.campusId)}` : '';
      for (const m of sec.meetings || []) {
        if (!TIME_RE.test(m.start || '') || !TIME_RE.test(m.end || '') || toMinutes(m.end) <= toMinutes(m.start)) continue;
        blocks.push({ day: Number(m.day), start: m.start, end: m.end, label: `${course?.code || 'Class'} ${sec.name}${sec.room ? ` · ${sec.room}` : ''}${where}`.slice(0, 80) });
      }
    }
    return { teacher: { id: teacher.id, name: teacher.name }, term: term && { id: term.id, name: term.name }, blocks: blocks.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start)) };
  }
  const loadView = (emp) => {
    const tl = emp.teachingLoad || null;
    const minutes = [0, 1, 2, 3, 4, 5, 6].reduce((n, d) => n + dayBlocks(tl?.blocks || [], d).reduce((m, [a, b]) => m + (b - a), 0), 0);
    return {
      category: emp.category, rule: data().hrSettings.facultyDeductions === 'staff' ? 'staff' : 'proportional',
      load: tl, weeklyMinutes: minutes, teacher: teacherOf(emp) ? { id: teacherOf(emp).id, name: teacherOf(emp).name } : null,
    };
  };
  route('GET', '/api/hris/employees/:id/teaching-load', 'hris:employees.view', ({ params, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    return { ...loadView(emp), academic: loadFromAcademic(emp) };
  });
  route('PUT', '/api/hris/employees/:id/teaching-load', 'hris:employees.edit', ({ params, body, user, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'change the teaching load pay is measured against');
    if (emp.category !== 'teaching') fail('Only teaching employees have a teaching load. Set the category to Teaching first.');
    const blocks = validateBlocks(body.blocks || []);
    const fromAcademic = body.source === 'academic' ? loadFromAcademic(emp) : null;
    emp.teachingLoad = blocks.length ? {
      blocks,
      source: fromAcademic ? 'academic' : 'manual',
      termId: fromAcademic?.term?.id || emp.teachingLoad?.termId || null,
      termName: fromAcademic?.term?.name || emp.teachingLoad?.termName || '',
      updatedAt: new Date().toISOString(), updatedBy: user.name,
    } : null;
    emp.updatedAt = new Date().toISOString();
    save();
    return loadView(emp);
  }, { body: { blocks: t.arr(t.obj({ day: t.int(0, 6), start: t.str(5), end: t.str(5), label: t.str(160) }), TEACHING_BLOCKS_MAX), source: t.oneOf('academic', 'manual') } });
  route('POST', '/api/hris/employees', 'hris:employees.edit', ({ body, user, campusId, ip, agent }) => {
    const emp = { id: randomUUID(), ...validateEmployee(body, data()), campusId: targetCampus(user, body.campusId, campusId), createdAt: new Date().toISOString() };
    const linkTo = body.linkUserId ? linkable(user, emp, body.linkUserId) : null;
    const choice = itemChoice(user, null, body, emp);
    if (choice.change) emp.plantillaItem = '';
    data().employees.push(emp);
    if (linkTo) linkTo.employeeId = emp.id;
    applyItem(choice, emp, makeLog(ctx, { user, ip, agent }));
    save();
    return employeeView(emp);
  });
  route('PUT', '/api/hris/employees/:id', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'change pay, position or other HR details');
    sameRev(body.rev, formOf(emp), `${emp.firstName} ${emp.lastName}'s record`);
    const fields = validateEmployee({ ...emp, ...body }, data(), emp.id);
    // An open clearance (PL-060) closes the record: complete it (or cancel it) rather than set Inactive here.
    if (fields.status === 'Inactive' && emp.status !== 'Inactive' && openClearanceOf(data(), emp.id)) fail(`${emp.firstName} ${emp.lastName} has an open clearance: complete it (every office cleared, the signed clearance attached) to close the record, or cancel it. Separation & clearance, on the employee record.`);
    // Holding a plantilla item: the record shows its number, and it cannot become a job order.
    const choice = itemChoice(user, emp, body, fields);
    const holds = choice.change ? choice.item : itemOf(data(), emp.id);
    if (holds) fields.plantillaItem = holds.itemNo;
    else if (choice.change) fields.plantillaItem = '';
    if (holds && offPlantilla(fields)) fail(`${emp.firstName} ${emp.lastName} holds plantilla item ${holds.itemNo}: unlink it first (People → Plantilla). Job orders and contracts of service are not on the plantilla.`);
    const moveTo = body.campusId ? targetCampus(user, body.campusId, campusId) : emp.campusId;
    if (moveTo !== emp.campusId && data().payrollRuns.some((r) => r.status === 'draft' && r.employeeIds.includes(emp.id))) {
      fail('This employee is in a draft payroll run at this campus. Finalize or delete it before moving them.');
    }
    Object.assign(emp, fields, { campusId: moveTo, updatedAt: new Date().toISOString() });
    applyItem(choice, emp, makeLog(ctx, { user, ip, agent }));
    // The account follows the employee to the new campus.
    const acct = data().users.find((u) => u.employeeId === emp.id);
    if (acct && HRIS_ROLES.includes(acct.role) && !acct.campusIds?.includes(moveTo)) acct.campusIds = [moveTo];
    save();
    return employeeView(emp);
  });
  // Separate and archive: the record, its attendance, payroll, leave, documents and history are all kept
  // (CSC and the National Archives keep the 201 file long after separation); the record becomes Inactive
  // with the date and reason, and the linked sign-in account is disabled.
  route('POST', '/api/hris/employees/:id/separate', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'separate or archive');
    if (emp.archivedAt && emp.status === 'Inactive') fail(`${emp.firstName} ${emp.lastName} is already separated and archived (${emp.separationDate}).`);
    if (openClearanceOf(data(), emp.id)) fail(`${emp.firstName} ${emp.lastName} has an open clearance: complete it (it closes the record on the date of separation) or cancel it first. Separation & clearance, on the employee record.`);
    const date = String(body.separationDate || today());
    if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) fail('Pick the date of separation.');
    if (date > today()) fail('The date of separation cannot be in the future. For a separation still to come, open a clearance (Separation & clearance).');
    if (date < emp.hireDate) fail(`The date of separation cannot be before the date hired (${emp.hireDate}).`);
    const reason = text(body.reason, 300) || fail('Give the reason (for example: resigned, retired, end of contract).');
    const before = { status: emp.status, separationDate: emp.separationDate || '' };
    const at = new Date().toISOString();
    Object.assign(emp, { status: 'Inactive', separationDate: date, separationReason: reason, archivedAt: at, archivedBy: user.name, archivedById: user.id, updatedAt: at });
    // The sign-in account: disabled and signed out. An administrator's, or a Finance office account (made
    // and changed by an administrator only), is left for an administrator.
    let accountNote = '';
    const acct = data().users.find((u) => u.employeeId === emp.id);
    if (acct && acct.status === 'active') {
      if (user.role !== 'admin' && (acct.role === 'admin' || FINANCE_OFFICE.includes(acct.role))) accountNote = `The sign-in account ${acct.username} is still active: only an administrator disables ${acct.role === 'admin' ? 'an administrator' : 'a Finance office'} account.`;
      else {
        acct.status = 'disabled';
        acct.updatedAt = at;
        ctx.signOutEverywhere(acct.id);
      }
    }
    ctx.audit?.({
      kind: 'change', system: 'people', action: 'Separated and archived an employee record', actor: user, target: { id: emp.id, name: `${emp.lastName}, ${emp.firstName} (${emp.employeeNo})` }, ip, agent,
      detail: `Reason: ${reason}${acct ? ` · account ${acct.username} ${acct.status}` : ''}`,
      changes: [{ field: 'Status', from: before.status, to: 'Inactive' }, { field: 'Date of separation', from: before.separationDate, to: date }],
    });
    save();
    return { ...employeeView(emp), warning: accountNote || null };
  }, { audit: false, body: { separationDate: t.str(10), reason: t.str(600) } });
  // Delete: only a record made in error, with nothing attached (employeeHistory). Anything else is
  // separated and archived above. Recorded by name in the audit trail.
  route('DELETE', '/api/hris/employees/:id', 'hris:employees.edit', ({ params, campusId, user, ip, agent }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'delete');
    const history = employeeHistory(data(), emp.id);
    if (history.length) fail(`${emp.firstName} ${emp.lastName}'s record has ${history.length > 1 ? `${history.slice(0, -1).join(', ')} and ${history.at(-1)}` : history[0]}, so it is kept: use Separate and archive instead. Only a record made in error, with nothing attached, can be deleted.`);
    const held = itemOf(data(), emp.id);
    if (held) unlinkIncumbent(data(), held, makeLog(ctx, { user, ip, agent }), `The employee record of ${emp.firstName} ${emp.lastName} (${emp.employeeNo}) was deleted`);
    const acct = data().users.find((u) => u.employeeId === emp.id);
    deleteEmployees(data(), [emp.id], (id) => ctx.files.remove(id));
    ctx.audit?.({
      kind: 'change', system: 'people', action: 'Deleted an employee record made in error', actor: user, target: { id: emp.id, name: `${emp.lastName}, ${emp.firstName} (${emp.employeeNo})` }, ip, agent,
      detail: `Nothing attached. Campus: ${campusName(data(), emp.campusId)}${acct ? ` · account ${acct.username} unlinked` : ''}`.slice(0, 400),
    });
    save();
    return { ok: true };
  }, { audit: false });

  // The campus a new or moved employee goes to: the caller's current one, or another they work at.
  function targetCampus(user, requested, current) {
    if (!requested || requested === current) return current;
    if (!campusesFor(data(), user).some((c) => c.id === requested)) fail('You can only place employees at your own campuses.', 403);
    return requested;
  }

  // ----- Sign-in accounts for employees -----
  // Accounts at this campus that an employee record can be linked to: teachers and
  // registrars (their LMS account), and HRIS accounts. Students never; administrators
  // only by an administrator.
  const notFinanceOffice = (caller, role, what) => {
    if (caller.role !== 'admin' && FINANCE_OFFICE.includes(role)) fail(`Only an administrator ${what} Finance office accounts.`, 403);
  };
  const linkableRoles = (caller) => ['teacher', 'registrar', 'dean', ...assignableRoles(caller), ...(caller.role === 'admin' ? ['admin'] : [])];
  // Nobody but an administrator links, unlinks or changes their own sign-in account or their own
  // employee record: unlinking would lift the "not on your own record" rule for them. Another HR
  // officer or an administrator does it.
  const notOwnAccount = (caller, emp, account = null) => {
    if (caller.role === 'admin') return;
    if ((caller.employeeId && caller.employeeId === emp?.id) || (account && account.id === caller.id)) fail('You cannot link, unlink or change your own sign-in account or employee record. Ask another HR officer or an administrator.', 403);
  };
  function linkable(caller, emp, userId) {
    if (!userCan(caller, 'hris.accounts')) fail('Your account cannot link sign-in accounts.', 403);
    const u = data().users.find((x) => x.id === userId);
    if (!u || !linkableRoles(caller).includes(u.role) || (u.role !== 'admin' && !(u.campusIds || []).includes(emp.campusId))) fail('Account not found at this campus.', 404);
    notOwnAccount(caller, emp, u);
    const other = u.employeeId && data().employees.find((e) => e.id === u.employeeId && e.id !== emp.id);
    if (other) fail(`${u.name}'s account is already linked to ${other.firstName} ${other.lastName} (${other.employeeNo}).`);
    const current = data().users.find((x) => x.employeeId === emp.id && x.id !== u.id);
    if (current) fail(`This employee is already linked to the account ${current.username}. Unlink it first.`);
    return u;
  }
  route('GET', '/api/hris/accounts/linkable', 'hris:hris.accounts', ({ user, campusId }) => {
    const roles = linkableRoles(user);
    return data().users
      .filter((u) => roles.includes(u.role) && u.status === 'active' && (u.role === 'admin' || (u.campusIds || []).includes(campusId)))
      .filter((u) => user.role === 'admin' || u.id !== user.id) // never their own (another officer links it)
      .filter((u) => !u.employeeId || !data().employees.some((e) => e.id === u.employeeId))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((u) => ({ id: u.id, name: u.name, username: u.username, role: u.role, roleLabel: ROLES[u.role].label, email: u.email || '', department: u.department || '', employeeNo: u.employeeNo || '' }));
  });
  // Link an existing account, or create an HRIS account (Staff, HR Manager, Payroll Officer).
  route('POST', '/api/hris/employees/:id/account', 'hris:hris.accounts', async ({ params, body, user, campusId }) => {
    employeeIn(campusId, params.id);
    // A new account's password is hashed first (the only pause); everything else runs after it at once.
    const passwordHash = body.userId ? null : await newPasswordHash(body.password, data().settings.security);
    const emp = employeeIn(campusId, params.id);
    if (body.userId) {
      linkable(user, emp, body.userId).employeeId = emp.id;
      save();
      return employeeView(emp);
    }
    notOwnAccount(user, emp);
    if (data().users.some((x) => x.employeeId === emp.id)) fail('This employee already has an account. Unlink it first.');
    const role = HRIS_ROLES.includes(body.role) ? body.role : fail('Pick an account type (Staff, HR, payroll or a Finance office).');
    notFinanceOffice(user, role, 'creates');
    const fields = validateUserFields({ role, name: `${emp.firstName} ${emp.lastName}`, username: body.username, email: emp.email }, data());
    data().users.push({
      id: randomUUID(), ...fields, campusIds: [emp.campusId], employeeId: emp.id, status: 'active',
      mustChangePassword: Boolean(data().settings.security?.forcePasswordChange) || body.mustChangePassword !== false, passwordHash, createdAt: new Date().toISOString(),
    });
    save();
    return employeeView(emp);
  });
  // Change an HRIS account: type, active/disabled, or a new temporary password.
  route('PUT', '/api/hris/employees/:id/account', 'hris:hris.accounts', async ({ params, body, user, campusId }) => {
    employeeIn(campusId, params.id);
    const passwordHash = body.password ? await newPasswordHash(body.password, data().settings.security) : null;
    const emp = employeeIn(campusId, params.id);
    const u = data().users.find((x) => x.employeeId === emp.id) || fail('This employee has no account.', 404);
    notOwnAccount(user, emp, u);
    if (!HRIS_ROLES.includes(u.role)) fail(`${u.name} signs in with their ${ROLES[u.role].label.toLowerCase()} account; change it in the Learn admin panel.`);
    notFinanceOffice(user, u.role, 'changes');
    if (body.role) notFinanceOffice(user, body.role, 'creates');
    if (body.role && body.role !== u.role) {
      if (!HRIS_ROLES.includes(body.role)) fail('Pick an account type (Staff, HR, payroll or a Finance office).');
      if (u.id === user.id) fail('You cannot change your own account type.');
      u.role = body.role;
      ctx.signOutEverywhere(u.id);
    }
    if (body.status && body.status !== u.status) {
      if (!['active', 'disabled'].includes(body.status)) fail('Status must be active or disabled.');
      if (u.id === user.id) fail('You cannot disable your own account.');
      u.status = body.status;
      if (u.status === 'disabled') ctx.signOutEverywhere(u.id);
    }
    if (passwordHash) {
      u.passwordHash = passwordHash;
      u.mustChangePassword = true;
      ctx.signOutEverywhere(u.id);
    }
    save();
    return employeeView(emp);
  });
  // Unlink: the account stays (it may be a teacher's LMS account); it just no longer has HRIS self-service.
  route('DELETE', '/api/hris/employees/:id/account', 'hris:hris.accounts', ({ params, campusId, user }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnAccount(user, emp);
    for (const u of data().users) if (u.employeeId === emp.id) notOwnAccount(user, emp, u);
    for (const u of data().users) if (u.employeeId === emp.id) notFinanceOffice(user, u.role, 'unlinks');
    for (const u of data().users) if (u.employeeId === emp.id) u.employeeId = null;
    save();
    return employeeView(emp);
  });

  // ----- Attendance (DTR) -----
  // Clock-in locations are only ever sent to HR managers and administrators (hris-geo.js).
  route('GET', '/api/hris/time-entries', 'hris:attendance.view', ({ query, campusId, user }) => {
    const ids = new Set(campusEmployees(campusId).map((e) => e.id));
    const { employeeId, from, to } = query;
    return data().timeEntries
      .filter((e) => ids.has(e.employeeId) && (!employeeId || e.employeeId === employeeId) && (!from || e.date >= from) && (!to || e.date <= to))
      .sort((a, b) => b.date.localeCompare(a.date) || (a.timeIn || '').localeCompare(b.timeIn || ''))
      .map((e) => forViewer(user, e));
  });
  // A day already paid changes only with a reason, kept in the audit log. 428: the page asks for it, then sends
  // the change again. Returns the warning to show, or null when none of the dates is paid.
  function changePaidDay(what, { emp, dates, reason, user, ip, agent }) {
    const runs = paidOn(emp.id, dates);
    if (!runs.length) return null;
    const why = text(reason, 300) || fail(`Payroll for ${runs.map((r) => `${r.periodStart} to ${r.periodEnd}`).join(', ')} is already finalized, and its payslip will not change. Give the reason for changing a day already paid.`, 428);
    ctx.audit?.({ kind: 'change', system: 'people', action: `${what} attendance on a day already paid`, actor: user, target: { id: emp.id, name: `${emp.firstName} ${emp.lastName}` }, ip, agent, detail: `${[...new Set(dates)].join(' to ')} · Reason: ${why}` });
    return paidWarning(runs);
  }
  route('POST', '/api/hris/time-entries', 'hris:attendance.edit', ({ body, campusId, user, ip, agent }) => {
    const emp = employeeIn(campusId, body.employeeId);
    notOwnRecord(user, body.employeeId, 'add attendance or leave');
    const entry = { id: randomUUID(), ...validateEntry(body, data()) };
    const warning = changePaidDay('Added', { emp, dates: [entry.date], reason: body.reason, user, ip, agent });
    data().timeEntries.push(entry);
    save();
    return { ...forViewer(user, entry), warning };
  });
  const entryIn = (campusId, id) => {
    const entry = data().timeEntries.find((e) => e.id === id) || fail('Attendance record not found.', 404);
    employeeIn(campusId, entry.employeeId);
    return entry;
  };
  // Editing a record keeps the location recorded when the employee clocked in.
  route('PUT', '/api/hris/time-entries/:id', 'hris:attendance.edit', ({ params, body, campusId, user, ip, agent }) => {
    const entry = entryIn(campusId, params.id);
    notOwnRecord(user, entry.employeeId, 'change attendance');
    // Lunch entries not sent (a form without them, the lunch break not recorded) stay as they were.
    const next = validateEntry({ lunchOut: entry.lunchOut, lunchIn: entry.lunchIn, ...body, employeeId: entry.employeeId }, data(), entry.id);
    const warning = changePaidDay('Changed', { emp: employeeIn(campusId, entry.employeeId), dates: [entry.date, next.date], reason: body.reason, user, ip, agent });
    Object.assign(entry, next);
    save();
    return { ...forViewer(user, entry), warning };
  });
  route('DELETE', '/api/hris/time-entries/:id', 'hris:attendance.edit', ({ params, query, campusId, user, ip, agent }) => {
    const entry = entryIn(campusId, params.id);
    notOwnRecord(user, entry.employeeId, 'remove attendance');
    const warning = changePaidDay('Removed', { emp: employeeIn(campusId, entry.employeeId), dates: [entry.date], reason: query.reason, user, ip, agent });
    data().timeEntries = data().timeEntries.filter((e) => e.id !== entry.id);
    save();
    return { ok: true, warning };
  });

  // Clock in / out at the current date and time. Clocking in also records where (hris-geo.js);
  // a missing location never stops anyone from clocking in.
  function clock(emp, action, body = {}, source = 'self') {
    if (emp.status !== 'Active') fail('This employee record is inactive.');
    const now = ctx.now();
    const date = localDate(now);
    const time = localTime(now);
    const open = data().timeEntries.find((e) => e.employeeId === emp.id && e.type === 'work' && e.timeIn && !e.timeOut);
    if (action === 'in') {
      if (open) fail(`Already clocked in since ${open.date} ${open.timeIn}.`);
      // An approved remote day can still be clocked, to record actual hours.
      const remoteDay = data().timeEntries.find((e) => e.employeeId === emp.id && e.date === date && e.remote && !e.timeIn);
      if (remoteDay) {
        remoteDay.timeIn = time;
        remoteDay.clockInLocation = clockInLocation(locationSettings(data(), emp.campusId), body, source, now);
        save();
        return { message: `${emp.firstName} clocked in at ${time} (remote work).`, entry: remoteDay };
      }
      const entry = { id: randomUUID(), ...validateEntry({ employeeId: emp.id, date, type: 'work', timeIn: time }, data()), clockedIn: true, clockInLocation: clockInLocation(locationSettings(data(), emp.campusId), body, source, now) };
      data().timeEntries.push(entry);
      save();
      return { message: `${emp.firstName} clocked in at ${time}.`, entry };
    }
    if (action === 'out') {
      if (!open) fail('Not clocked in.');
      if (time === open.timeIn && open.date === date) fail('Clock out must be at least a minute after clock in.');
      if (open.date === date && [open.lunchOut, open.lunchIn].includes(time)) fail('Clock out must be at least a minute after the last entry.');
      open.timeOut = time;
      save();
      return { message: `${emp.firstName} clocked out at ${time}.`, entry: open };
    }
    // Lunch out and in (HR settings → Record the lunch break), between clocking in and out. A missing
    // lunch out does not stop lunch in: the missing entry is filed as a MERF.
    if (action === 'lunchOut' || action === 'lunchIn') {
      if (!data().hrSettings.recordLunch) fail('This school does not record the lunch break. Clock in and out only.');
      if (!open) fail('Not clocked in.');
      const label = action === 'lunchOut' ? 'Lunch out' : 'Lunch in';
      if (open[action]) fail(`${label} was already recorded at ${open[action]}.`);
      if (action === 'lunchOut' && open.lunchIn) fail(`Lunch in was already recorded at ${open.lunchIn}.`);
      if (open.date === date && [open.timeIn, open.lunchOut].includes(time)) fail(`${label} must be at least a minute after the last entry.`);
      open[action] = time;
      save();
      return { message: `${emp.firstName}: ${label.toLowerCase()} at ${time}.`, entry: open };
    }
    fail('Action must be "in", "lunchOut", "lunchIn" or "out".');
  }

  // ----- Time clock (one shared computer at the campus; from the ERP) -----
  // Who can clock in here, and where each person is today: no other employee details.
  route('GET', '/api/hris/clock', 'hris:clock.kiosk', ({ campusId, user }) => {
    const date = today();
    const people = campusEmployees(campusId).filter((e) => e.status === 'Active').sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
    const ids = new Set(people.map((e) => e.id));
    const open = data().timeEntries.filter((e) => ids.has(e.employeeId) && e.type === 'work' && e.timeIn && !e.timeOut);
    const todays = data().timeEntries.filter((e) => ids.has(e.employeeId) && e.date === date);
    return {
      date,
      people: people.map((e) => ({ id: e.id, name: `${e.lastName}, ${e.firstName}`, firstName: e.firstName, employeeNo: e.employeeNo })),
      // Open entries from earlier days too (someone who forgot to clock out).
      entries: [...new Map([...todays, ...open].map((e) => [e.id, e])).values()].map((e) => forViewer(user, e)),
    };
  });
  route('POST', '/api/hris/clock', 'hris:clock.kiosk', ({ body, campusId, user }) => {
    const res = clock(employeeIn(campusId, String(body.employeeId || '')), body.action, body, 'kiosk');
    return { ...res, entry: forViewer(user, res.entry) };
  });
  registerGeoRoutes(route, { data, save, campusEmployees, now: () => ctx.now() });

  // ----- Payroll -----
  route('GET', '/api/hris/payroll-runs', 'hris:payroll.view', ({ campusId }) =>
    data().payrollRuns.filter((r) => r.campusId === campusId).map(({ payslips, ...run }) => run).sort((a, b) => b.periodStart.localeCompare(a.periodStart)));
  // Runs made before the campus was kept on them get its current name.
  const withCampus = (run) => ({ ...run, campusName: run.campusName || campusName(data(), run.campusId) });
  // With the agency's name and Finance's signatories, for the General Payroll (GAM Appendix 33).
  const payrollForms = () => {
    const f = data().finSettings || {};
    const sig = (k) => ({ name: f.signatories?.[k]?.name || '', title: f.signatories?.[k]?.title || '' });
    return { entity: f.entity?.name || data().settings.schoolName, head: sig('head'), accountant: sig('accountant'), cashier: sig('cashier') };
  };
  route('GET', '/api/hris/payroll-runs/:id', 'hris:payroll.view', ({ params, campusId }) => ({ ...withCampus(findRun(params.id, campusId)), forms: payrollForms() }));
  // Runs elsewhere (another campus) that already pay an employee for this period or bonus:
  // someone who moved campus is not paid twice.
  const otherRuns = (run, employeeId) => data().payrollRuns.filter((r) => r.id !== run.id && r.employeeIds.includes(employeeId)
    && r.payslips.some((p) => p.employeeId === employeeId && p.grossPay > 0)
    && (run.kind && run.kind !== 'regular' ? r.kind === run.kind && Number(r.year) === Number(run.year) : (!r.kind || r.kind === 'regular') && r.periodStart <= run.periodEnd && run.periodStart <= r.periodEnd));
  const notPaidElsewhere = (run) => (id) => !otherRuns(run, id).length;
  route('POST', '/api/hris/payroll-runs', 'hris:payroll.edit', ({ body, campusId }) => {
    const system = data().hrSettings.payrollSystem;
    const kind = BONUS_KINDS[body.kind] ? body.kind : 'regular';
    if (kind !== 'regular') {
      // A bonus or allowance run (government payroll): one of each kind a year per campus.
      if (system !== 'government') fail('Bonus runs are part of government payroll (Payroll setup).');
      const year = Math.round(Number(body.year));
      if (!(year >= 2000 && year <= 2100)) fail('Pick the year.');
      if (!DATE_RE.test(body.payDate || '') || !String(body.payDate).startsWith(String(year))) fail(`Pick a pay date in ${year}.`);
      const dup = data().payrollRuns.find((r) => r.campusId === campusId && r.kind === kind && Number(r.year) === year);
      if (dup) fail(`There is already a ${BONUS_KINDS[kind].name.toLowerCase()} run for ${year} at this campus (${dup.status}). Open it instead, or delete it first.`);
      // Everyone in service on the cut-off date (someone who left after it is still listed).
      const cutoff = BONUS_KINDS[kind].cutoff ? `${year}-${BONUS_KINDS[kind].cutoff}` : body.payDate;
      const probe = { id: '', kind, year };
      const employeeIds = campusEmployees(campusId)
        .filter((e) => e.hireDate <= body.payDate && (e.status === 'Active' || (e.separationDate && e.separationDate >= cutoff)))
        .map((e) => e.id).filter(notPaidElsewhere(probe));
      if (!employeeIds.length) fail('There are no employees at this campus for this bonus (or they were paid it at another campus).');
      const run = {
        id: randomUUID(), campusId, campusName: campusName(data(), campusId), system, kind, year, name: `${BONUS_KINDS[kind].name} ${year}`,
        periodStart: body.payDate, periodEnd: body.payDate, payDate: body.payDate, status: 'draft', employeeIds, payslips: [], createdAt: new Date().toISOString(),
      };
      computeRun(data(), run, today());
      data().payrollRuns.push(run);
      save();
      return run;
    }
    const { periodStart, periodEnd, payDate } = body;
    if (!DATE_RE.test(periodStart || '') || !DATE_RE.test(periodEnd || '')) fail('Pick a valid pay period.');
    if (periodEnd < periodStart) fail('Period end must be on or after period start.');
    const clash = data().payrollRuns.find((r) => r.campusId === campusId && (!r.kind || r.kind === 'regular') && r.periodStart <= periodEnd && periodStart <= r.periodEnd);
    if (clash) fail(`There is already a payroll run for ${clash.periodStart} to ${clash.periodEnd} at this campus (${clash.status}). Open it instead, or delete it first.`);
    // A regular run pays one whole pay period's salary, so it must cover exactly one pay period
    // (the 1st to the 15th and the 16th to the month's end, or the whole month): a period split into
    // two runs would pay the salary twice, and a month run under semi-monthly pay only half.
    const frequency = data().hrSettings.payFrequency === 'monthly' ? 'monthly' : 'semi-monthly';
    const whole = currentPeriod(periodStart, frequency);
    if (periodStart !== whole.start || periodEnd !== whole.end) {
      fail(`Payroll is ${frequency}, so a regular run covers ${frequency === 'monthly' ? 'a whole month' : 'the 1st to the 15th, or the 16th to the end of the month'}: for this start date, ${whole.start} to ${whole.end}. To pay someone for part of a period (for example a correction), use Adjust on their payslip in the next run.`);
    }
    // Everyone in service in the period: also someone who left during it (paid up to their last day of service).
    const employeeIds = campusEmployees(campusId).filter((e) => e.hireDate <= periodEnd && (e.status === 'Active' || (e.separationDate && e.separationDate >= periodStart))).map((e) => e.id)
      .filter(notPaidElsewhere({ id: '', kind: 'regular', periodStart, periodEnd }));
    if (!employeeIds.length) fail('There are no employees at this campus for this period (or they were paid for it at another campus).');
    const run = {
      // The campus is kept on the run: payslips show it even after the campus is renamed or an employee moves.
      id: randomUUID(), campusId, campusName: campusName(data(), campusId), system, kind: 'regular', periodStart, periodEnd, payDate: DATE_RE.test(payDate || '') ? payDate : periodEnd,
      status: 'draft', employeeIds, payslips: [], createdAt: new Date().toISOString(),
    };
    computeRun(data(), run, today());
    data().payrollRuns.push(run);
    save();
    return run;
  });
  route('POST', '/api/hris/payroll-runs/:id/recompute', 'hris:payroll.edit', ({ params, campusId }) => {
    const run = findRun(params.id, campusId);
    assertDraft(run);
    computeRun(data(), run, today());
    save();
    return run;
  });
  route('PUT', '/api/hris/payroll-runs/:id/payslips/:employeeId', 'hris:payroll.edit', ({ params, body, user, campusId }) => {
    notOwnRecord(user, params.employeeId, 'adjust a payslip');
    const run = findRun(params.id, campusId);
    assertDraft(run);
    const slip = run.payslips.find((p) => p.employeeId === params.employeeId) || fail('Payslip not found.', 404);
    const was = { adjustments: slip.adjustments, net: slip.netPay };
    slip.adjustments = {
      otherEarnings: Math.min(1e7, Math.max(0, Number(body.otherEarnings) || 0)),
      otherDeductions: Math.min(1e7, Math.max(0, Number(body.otherDeductions) || 0)),
      remarks: text(body.remarks, 300),
      // Government payroll: leave someone out of this run (e.g. not entitled to a bonus), with the reason in the remarks.
      excluded: run.system === 'government' && (body.excluded === true || body.excluded === 'on' || body.excluded === 'true'),
    };
    computeRun(data(), run, today());
    // Nobody is paid less than nothing. (A change that brings a payslip already below zero back up is taken.)
    const now = run.payslips.find((p) => p.employeeId === params.employeeId);
    if (now?.netPay < 0 && now.netPay < was.net) {
      now.adjustments = was.adjustments;
      const { name } = now.employee;
      const net = now.netPay;
      computeRun(data(), run, today());
      fail(`This would bring ${name}'s net pay below zero (${net.toLocaleString('en-PH', { minimumFractionDigits: 2 })}). Deduct at most what is left of the pay, and the rest in the next runs.`);
    }
    save();
    return run;
  });
  route('POST', '/api/hris/payroll-runs/:id/finalize', 'hris:payroll.edit', ({ params, body, user, campusId, ip, agent }) => {
    const run = findRun(params.id, campusId);
    assertDraft(run);
    // Before the period ends its last days have no attendance yet: they are paid as worked, and an absence or
    // tardiness on them is never deducted by this run. So it needs a reason, kept on the run and in the audit trail.
    const early = (!run.kind || run.kind === 'regular') && run.periodEnd >= today();
    const reason = text(body.reason, 300);
    if (early && !reason) fail(`The period ends on ${fmtDay(run.periodEnd)}: finalize it after that day, when its attendance is complete. To pay it earlier, give the reason.`);
    computeRun(data(), run, today());
    const twice = run.payslips.filter((p) => p.grossPay > 0 && otherRuns(run, p.employeeId).some((r) => r.status === 'finalized'));
    if (twice.length) fail(`Already paid for this ${run.kind && run.kind !== 'regular' ? 'bonus' : 'period'} in another run: ${twice.map((p) => p.employee.name).join(', ')}. Use Adjust → leave out, then finalize.`);
    const below = run.payslips.filter((p) => p.netPay < 0);
    if (below.length) fail(`Net pay is below zero: ${below.map((p) => `${p.employee.name} (${p.netPay.toLocaleString('en-PH', { minimumFractionDigits: 2 })})`).join('; ')}. Lower their other deductions with Adjust${run.system === 'government' ? ', or leave them out of this run' : ', or turn off the contributions on the employee\'s record if none are due for this period'}. Then finalize.`);
    Object.assign(run, { status: 'finalized', campusName: campusName(data(), run.campusId), finalizedAt: new Date().toISOString(), finalizedBy: user.name, ...(early ? { finalizedEarly: { on: today(), reason } } : {}) });
    // Tardiness and undertime charged to vacation leave come off the credits now (CSC rules).
    const vlId = data().hrSettings.gov.vacationLeaveId;
    for (const p of run.payslips) {
      const days = p.leave?.chargedToLeaveDays;
      if (!days) continue;
      data().leaveAdjustments.push({ id: randomUUID(), employeeId: p.employeeId, leaveTypeId: vlId, year: Number(run.periodEnd.slice(0, 4)), days: -days, reason: `Tardiness and undertime, ${run.periodStart} to ${run.periodEnd} (${p.leave.tardinessMinutes} min)`, at: new Date().toISOString(), by: user.name, runId: run.id });
    }
    // The bell: each employee in the run with an account hears their payslip is out (the payslips
    // My payslips lists; never the amounts). The officer is not told of their own.
    const bonus = run.kind && run.kind !== 'regular';
    const paid = run.payslips.filter((p) => p.grossPay || !bonus).map((p) => accountOfEmployee(data(), p.employeeId)?.id);
    ctx.notify?.(paid, {
      system: 'hris', kind: 'payslip.ready', title: bonus ? `Your ${run.name || 'bonus'} payslip is ready` : `Your payslip for ${fmtRange(run.periodStart, run.periodEnd)} is ready`,
      body: `Pay date ${fmtDay(run.payDate)} · Open it under My payslips`, link: `/hris/#/me/payslips/${run.id}`,
    }, { actorId: user.id });
    ctx.audit?.({
      kind: 'change', system: 'people', action: early ? 'Finalized a payroll run before its period ended' : 'Finalized a payroll run', actor: user, target: { id: run.id, name: run.name || `Payroll ${fmtRange(run.periodStart, run.periodEnd)}` }, ip, agent,
      detail: `${run.payslips.length} employee${run.payslips.length === 1 ? '' : 's'}${early ? ` · Reason: ${reason}` : ''}`,
    });
    save();
    return run;
  }, { audit: false, body: { reason: t.str(600) } });
  route('DELETE', '/api/hris/payroll-runs/:id', 'hris:payroll.edit', ({ params, campusId, user }) => {
    const run = findRun(params.id, campusId);
    // A finalized run is the record of what was paid: payslips, loan payments and leave charged.
    // The payroll officer corrects it in the next run; only an administrator removes it.
    if (run.status === 'finalized' && user.role !== 'admin') fail('This payroll is finalized: it is the record of what was paid. Correct it in the next run with Adjust, or ask an administrator to delete it.', 403);
    // Once Finance has its obligation request, the run is the record behind it.
    const ors = run.finance?.orsId && data().finObligations?.find((o) => o.id === run.finance.orsId);
    if (ors && ors.status !== 'cancelled') fail(`This run is on ${ors.form} ${ors.no || '(being obligated)'} in Finance. Cancel that request first.`);
    const remit = (run.finance?.remittances || []).map((r) => data().finDvs?.find((d) => d.id === r.dvId)).find((d) => d && d.status !== 'cancelled');
    if (remit) fail(`This run has a remittance voucher in Finance${remit.no ? ` (DV ${remit.no})` : ''}. Cancel it first.`);
    data().payrollRuns = data().payrollRuns.filter((r) => r.id !== run.id);
    // Leave charged by the run goes back; loan balances follow the remaining finalized runs.
    data().leaveAdjustments = data().leaveAdjustments.filter((a) => a.runId !== run.id);
    save();
    return { ok: true };
  });

  registerPayrollFinanceRoutes(route, ctx, { data, save, findRun });

  // ----- Loans and other recurring deductions (government payroll) -----
  const deductionView = (d, paid) => {
    const paidAmount = paid[d.id] || 0;
    return { ...d, paid: paidAmount, balance: d.total ? Math.max(0, Math.round((d.total - paidAmount) * 100) / 100) : null };
  };
  function validateDeduction(input) {
    const type = DEDUCTION_TYPES.find((t) => t.code === input.type) || fail('Pick the kind of deduction.');
    const d = {
      type: type.code,
      name: text(input.name, 80) || type.name,
      reference: text(input.reference, 60),
      monthly: Math.round(Number(input.monthly) * 100) / 100,
      total: input.total === '' || input.total == null ? null : Math.round(Number(input.total) * 100) / 100,
      startDate: input.startDate,
      endDate: input.endDate || null,
      notes: text(input.notes, 300),
    };
    if (!(d.monthly > 0 && d.monthly <= 1e6)) fail('Enter the amount deducted a month.');
    if (d.total != null && !(d.total >= d.monthly)) fail('The total to pay must be at least one month\'s deduction.');
    if (!DATE_RE.test(d.startDate || '')) fail('Pick the first month of the deduction.');
    if (d.endDate && (!DATE_RE.test(d.endDate) || d.endDate < d.startDate)) fail('The last month must be after the first.');
    return d;
  }
  route('GET', '/api/hris/employees/:id/deductions', 'hris:payroll.view', ({ params, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    const paid = deductionsPaid(data());
    return data().payrollDeductions.filter((d) => d.employeeId === emp.id).map((d) => deductionView(d, paid)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  });
  route('POST', '/api/hris/employees/:id/deductions', 'hris:payroll.edit', ({ params, body, campusId, user }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'add a loan or deduction');
    const d = { id: randomUUID(), employeeId: emp.id, ...validateDeduction(body), createdAt: new Date().toISOString(), createdBy: user.name };
    data().payrollDeductions.push(d);
    save();
    return deductionView(d, {});
  });
  const deductionIn = (campusId, empId, id) => {
    const emp = employeeIn(campusId, empId);
    return data().payrollDeductions.find((d) => d.id === id && d.employeeId === emp.id) || fail('Deduction not found.', 404);
  };
  route('PUT', '/api/hris/employees/:id/deductions/:dedId', 'hris:payroll.edit', ({ params, body, campusId, user }) => {
    const d = deductionIn(campusId, params.id, params.dedId);
    notOwnRecord(user, d.employeeId, 'change a loan or deduction');
    Object.assign(d, validateDeduction({ ...d, ...body }), { updatedAt: new Date().toISOString(), updatedBy: user.name });
    save();
    return deductionView(d, deductionsPaid(data()));
  });
  // A deduction already taken in a finalized payroll is ended instead (its history stays).
  route('DELETE', '/api/hris/employees/:id/deductions/:dedId', 'hris:payroll.edit', ({ params, campusId, user }) => {
    const d = deductionIn(campusId, params.id, params.dedId);
    notOwnRecord(user, d.employeeId, 'remove a loan or deduction');
    if (deductionsPaid(data())[d.id]) fail('This deduction has been taken in a finalized payroll. Set its last month instead, so the record stays.');
    data().payrollDeductions = data().payrollDeductions.filter((x) => x.id !== d.id);
    save();
    return { ok: true };
  });

  // ----- Employee self-service -----
  route('GET', '/api/hris/me/profile', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return { ...emp, campusName: campusName(data(), emp.campusId) };
  });
  route('GET', '/api/hris/me/time-entries', 'hris', ({ user, query }) => {
    const emp = linkedEmployee(user);
    return data().timeEntries
      .filter((e) => e.employeeId === emp.id && (!query.from || e.date >= query.from) && (!query.to || e.date <= query.to))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => forViewer(user, e));
  });
  // My day: the employee's own day sheet (server/hris-dashboard.js); their own records only.
  route('GET', '/api/hris/me/day', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    const now = ctx.now();
    return myDay(data(), { emp, today: today(), now: now.getHours() * 60 + now.getMinutes(), settings: data().hrSettings });
  }, { audit: false });
  route('POST', '/api/hris/me/clock', 'hris', ({ user, body }) => {
    const res = clock(linkedEmployee(user), body.action, body, 'self');
    return { ...res, entry: forViewer(user, res.entry) };
  });
  route('GET', '/api/hris/me/payslips', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return data().payrollRuns
      .filter((r) => r.status === 'finalized')
      .flatMap((r) => r.payslips.filter((p) => p.employeeId === emp.id && (p.grossPay || !r.kind || r.kind === 'regular')).map((p) => ({ runId: r.id, name: r.name || '', kind: r.kind || 'regular', periodStart: r.periodStart, periodEnd: r.periodEnd, payDate: r.payDate, grossPay: p.grossPay, totalDeductions: p.totalDeductions, netPay: p.netPay })))
      .sort((a, b) => b.periodStart.localeCompare(a.periodStart));
  });
  route('GET', '/api/hris/me/payslips/:runId', 'hris', ({ user, params }) => {
    const emp = linkedEmployee(user);
    const run = data().payrollRuns.find((r) => r.id === params.runId && r.status === 'finalized');
    const payslip = run?.payslips.find((p) => p.employeeId === emp.id) || fail('Payslip not found.', 404);
    // Only what the payslip shows (as CORE 0.78.1): the run's totals, headcount, other employees and who
    // finalized or voided it (and why) are payroll's, not the employee's.
    const { id, name, kind, year, system, periodStart, periodEnd, payDate, payFrequency, status, campusName: campus } = withCampus(run);
    return { run: { id, name: name || '', kind: kind || 'regular', year: year ?? null, system: system || '', periodStart, periodEnd, payDate, payFrequency, status, campusName: campus }, payslip };
  });

  const leave = registerLeaveRoutes(route, ctx, { linkedEmployee, employeeIn, campusEmployees, finalizedOn, paidWarning: (employeeId, dates) => paidWarning(paidOn(employeeId, dates)) });

  // Summary for the HRIS start-up: the employee record linked to this account (if any).
  return {
    employeeSummary(user) {
      const emp = user?.employeeId && data().employees.find((e) => e.id === user.employeeId);
      return emp ? { id: emp.id, name: `${emp.firstName} ${emp.lastName}`, firstName: emp.firstName, employeeNo: emp.employeeNo, position: emp.position || '', department: emp.department || '', campusId: emp.campusId, campusName: campusName(data(), emp.campusId), status: emp.status } : null;
    },
    leaveBalances: (employeeId, year) => leaveBalances(data(), employeeId, year),
    certificates: leave.certificates,
    // PL-041: reminders and escalation of requests waiting for a decision (server/hris-merf.js).
    sweepReminders: leave.sweepReminders,
  };
}

// What the People dashboards add to their one request each (the day sheet, public/js/dash.js):
//  - HR (GET /api/hris/dashboard): the work waiting for HR, by person, with its age; who is not in yet and
//    who came in late, by name; what is coming up; the plantilla. Each part only for those who may act on it.
//  - Payroll (GET /api/hris/payroll/dashboard): runs and remittances with the pesos that are stuck, where each
//    run stands on its way to Finance, what HR still owes for the open period, and the latest payroll's checks.
//  - My day (GET /api/hris/me/day): the employee's own day: the clock state, a work day with no record and what
//    it cost, the latest payslip against the one before, what went to vacation leave, today's teaching load.
// Everything is computed from stored records; nothing here changes a record.
import { scheduleFor, facultyMinutesOn, dayOfWeek, dayBlocks, eachDate, computeEntry, currentPeriod, toMinutes } from '../shared/calc.js';
import { holidaysAt } from '../shared/holidays.js';
import { BONUS_KINDS } from '../shared/gov-pay.js';
import { waitingOf } from '../shared/merf.js';
import { progressOf } from '../shared/clearance.js';
import { mergeRecruitmentStages, stageLabel } from '../shared/recruitment.js';
import { leaveBalances } from './hris-leave.js';
import { dueRows } from './due-dates.js';

const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const DAY = 86400000;
export const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysFrom = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const plainName = (e) => (e ? `${e.firstName} ${e.lastName}` : 'An employee');
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Whether an employee is expected at work on a date: a work day of their schedule (a teacher paid by the
// teaching load: a day with classes), not a holiday at their campus, and on or after their hire date.
export function expectedOn(emp, date, settings, holidays) {
  const sc = scheduleFor(emp, settings);
  if (holidays.has(date) || (emp.hireDate && emp.hireDate > date)) return false;
  return sc.workDays.includes(dayOfWeek(date)) && (!sc.faculty || facultyMinutesOn(sc, date) > 0);
}
// When an employee is due in today: the shift start, a teacher's first class, or null for flexible time.
export function startOn(emp, date, settings) {
  const sc = scheduleFor(emp, settings);
  if (sc.flex) return { time: null, why: 'flex' };
  if (sc.faculty) {
    const first = dayBlocks(sc.blocks, dayOfWeek(date))[0];
    return first ? { time: hm(first[0]), why: 'class' } : { time: null, why: 'none' };
  }
  return { time: sc.shiftStart, why: 'shift' };
}
const holidaySet = (data, campusId) => new Set(holidaysAt(data.holidays, campusId).map((h) => h.date));

// ---------- HR ----------
// can(permission) is the reader's own check; each part is there only when they may act on it.
export function hrWork(data, { campusId, today, nowTime, can, employees }) {
  const active = employees.filter((e) => e.status === 'Active');
  const ids = new Set(active.map((e) => e.id));
  const byId = new Map(employees.map((e) => [e.id, e]));
  const s = data.hrSettings;
  const holidays = holidaySet(data, campusId);
  const out = {};

  // Requests to decide (leave.approve): one line each, with what the side sheet needs to decide.
  if (can('leave.approve')) {
    const year = Number(today.slice(0, 4));
    out.requests = data.requests
      .filter((r) => r.status === 'pending' && ids.has(r.employeeId))
      .map((r) => {
        const emp = byId.get(r.employeeId);
        const start = r.startDate || r.date;
        const end = r.endDate || r.date;
        const type = r.leaveTypeId && data.leaveTypes.find((t) => t.id === r.leaveTypeId);
        const bal = r.kind === 'leave' && r.leaveTypeId ? leaveBalances(data, r.employeeId, Number(String(start).slice(0, 4)) || year).find((b) => b.leaveTypeId === r.leaveTypeId) : null;
        // Others at the campus away (approved leave or remote work) on any of those days, and whether in the same office.
        // On leave or working remotely, never which leave: only this request's own type is for the one deciding it.
        const away = data.requests
          .filter((o) => o.id !== r.id && o.status === 'approved' && o.kind !== 'merf' && ids.has(o.employeeId) && o.startDate <= end && start <= o.endDate)
          .map((o) => ({ name: plainName(byId.get(o.employeeId)), office: byId.get(o.employeeId)?.department || '', sameOffice: byId.get(o.employeeId)?.department === emp.department, startDate: o.startDate, endDate: o.endDate, kind: o.kind === 'remote' ? 'remote' : 'leave' }));
        const colleagues = active.filter((e) => e.id !== emp.id && e.department && e.department === emp.department).length;
        return {
          id: r.id, kind: r.kind, typeName: r.kind === 'remote' ? 'Remote work' : r.kind === 'merf' ? 'Attendance correction (MERF)' : type?.name || 'Leave',
          employeeId: r.employeeId, name: plainName(emp), firstName: emp?.firstName || '', office: emp?.department || '', position: emp?.position || '',
          startDate: start, endDate: end, days: r.days ?? null, reason: r.reason || '', no: r.no || '',
          ...(r.kind === 'merf' ? { missing: r.missing || [], entries: r.entries || {} } : {}), // the times an approval writes into the DTR
          attachment: r.attachment ? { name: r.attachment.name } : null, certificateRequired: Boolean(type && r.days >= (type.certificateAfterDays ?? Infinity)),
          waitingDays: waitingOf(r, today)?.days ?? 0, filedOn: String(r.submittedAt || r.filedAt || '').slice(0, 10), remindedAt: r.remindedAt || null, escalatedAt: r.escalatedAt || null,
          balance: bal && bal.credits != null ? { credits: bal.credits + bal.adjusted, remaining: bal.remaining, paid: bal.paid !== false } : null,
          away, colleagues,
        };
      })
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }
  // Due dates already past (hris.due): each is a line; the next 30 days go to Coming up.
  if (can('hris.due')) {
    const rows = dueRows(data, today, { employees, days: 30 });
    const person = (id) => {
      const e = byId.get(id);
      return { id, name: plainName(e), position: e?.position || '', office: e?.department || '' };
    };
    out.overdue = rows.filter((r) => r.daysLeft < 0).map((r) => ({ key: r.key, kind: r.kind, ruleName: r.rule.name, due: r.due, daysLeft: r.daysLeft, detail: r.detail, employee: person(r.employeeId) }));
    out.dueSoon = rows.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 30).map((r) => ({ key: r.key, kind: r.kind, ruleName: r.rule.name, due: r.due, daysLeft: r.daysLeft, detail: r.detail, employee: person(r.employeeId) }));
  }
  // Open clearances at the campus (employees.view sees them; HR records each office's part).
  if (can('employees.view')) {
    out.clearances = (data.clearances || [])
      .filter((c) => c.status === 'open' && byId.get(c.employeeId)?.campusId === campusId)
      .map((c) => ({ id: c.id, employeeId: c.employeeId, name: plainName(byId.get(c.employeeId)), position: byId.get(c.employeeId)?.position || '', reason: c.reason || '', separationDate: c.separationDate, ...progressOf(c), files: (c.files || []).length }))
      .sort((a, b) => a.separationDate.localeCompare(b.separationDate));
  }
  // Applicants still in progress on the campus's open openings (hris.recruitment).
  if (can('hris.recruitment')) {
    const cfg = mergeRecruitmentStages(data.settings?.recruitmentStages);
    const apps = data.jobApplications || [];
    out.recruitment = (data.jobOpenings || [])
      .filter((o) => o.campusId === campusId && o.status === 'open')
      .map((o) => {
        const live = apps.filter((a) => a.openingId === o.id && a.status === 'in-progress');
        const byStage = {};
        for (const a of live) {
          const label = stageLabel(cfg, a.stage) || a.stage;
          byStage[label] = (byStage[label] || 0) + 1;
        }
        return { id: o.id, title: o.title, closingDate: o.closingDate || '', inProgress: live.length, byStage };
      })
      .filter((o) => o.inProgress)
      .sort((a, b) => (a.closingDate || '9999').localeCompare(b.closingDate || '9999'));
  }
  // Learning and development waiting for HR (hris.ld): the sidebar badge's counts.
  if (can('hris.ld')) {
    const idps = (data.ldIdps || []).filter((i) => ids.has(i.employeeId) && i.status === 'submitted').length;
    const applications = (data.ldApplications || []).filter((a) => ids.has(a.employeeId) && a.status === 'pending').length;
    const records = (data.ldRecords || []).filter((r) => ids.has(r.employeeId) && !r.verified).length;
    out.ld = { idps, applications, records, total: idps + applications + records };
  }

  // Not in yet, and who came in late, by name (attendance: the dashboard already shows the counts).
  const todays = data.timeEntries.filter((t) => t.date === today && ids.has(t.employeeId));
  const scheduled = active.filter((e) => expectedOn(e, today, s, holidays));
  const now = toMinutes(nowTime);
  out.notIn = scheduled
    .filter((e) => !todays.some((t) => t.employeeId === e.id))
    .map((e) => {
      const st = startOn(e, today, s);
      const past = st.time && now != null ? now - toMinutes(st.time) : null;
      return { id: e.id, name: plainName(e), position: e.position || '', start: st.time, why: st.why, minutesPast: past != null && past > 0 ? past : 0 };
    })
    .sort((a, b) => b.minutesPast - a.minutesPast || a.name.localeCompare(b.name));
  return out;
}

// The plantilla items at the campus: filled, vacant (and whether an opening is posted for it), unfunded.
export function plantillaAt(data, campusId) {
  const items = (data.plantillaItems || []).filter((i) => i.campusId === campusId && i.status !== 'abolished' && !i.draft);
  if (!items.length) return null;
  const openings = (data.jobOpenings || []).filter((o) => o.status === 'open' && o.plantillaItemId);
  const vacant = items.filter((i) => i.status === 'vacant');
  return {
    items: items.length,
    filled: items.filter((i) => i.status === 'filled' || i.incumbentId).length,
    vacant: vacant.length,
    unfunded: items.filter((i) => i.status === 'unfunded').length,
    vacancies: vacant.map((i) => ({ itemNo: i.itemNo, title: i.positionTitle, posted: openings.some((o) => o.plantillaItemId === i.id) })),
  };
}

// ---------- Payroll ----------
// The payslip's reason for a held deduction, in a clerk's words: the law's acronym ("(GAA)", the General
// Appropriations Act that sets the net-pay floor) is left out on the dashboard.
const plainReason = (reason = '') => String(reason || '').replace(/\s*\(GAA\)/g, '');

// What a run remits, by agency: the same lines as the run's Remittances tab (payroll-gov.js remittanceGroups).
export function remitByAgency(run) {
  const by = {};
  const add = (agency, amt) => {
    if (amt) by[agency] = r2((by[agency] || 0) + amt);
  };
  for (const p of run.payslips || []) {
    const d = p.deductions || {};
    const er = p.employerShare || {};
    add('GSIS', d.gsis);
    add('GSIS', er.gsis);
    add('GSIS', er.ecc);
    add('PhilHealth', d.philhealth);
    add('PhilHealth', er.philhealth);
    add('Pag-IBIG', d.pagibig);
    add('Pag-IBIG', er.pagibig);
    add('BIR', d.withholdingTax);
    add('BIR', d.percentageTax);
    for (const x of d.items || []) add(x.remit || 'Other', x.amount);
  }
  return Object.entries(by).map(([agency, total]) => ({ agency, total })).sort((a, b) => b.total - a.total);
}
// Contributions and taxes are due on the 10th of the month after the run's period (the Remittances tab's rule).
export const remitDue = (run) => {
  const [y, m] = run.periodEnd.split('-').map(Number);
  return m === 12 ? `${y + 1}-01-10` : `${y}-${String(m + 1).padStart(2, '0')}-10`;
};
export const isBonus = (run) => Boolean(run.kind && run.kind !== 'regular');
export const runName = (run) => run.name || (isBonus(run) ? `${BONUS_KINDS[run.kind]?.name || 'Bonus'} ${run.year || ''}`.trim() : '');

// Where a run stands on its way to Finance: Computed → Finalized → Obligation request → Voucher → Paid.
export function runSteps(data, run) {
  const f = run.finance || {};
  const ors = f.orsId && (data.finObligations || []).find((o) => o.id === f.orsId && o.status !== 'cancelled');
  const dv = f.dvId && (data.finDvs || []).find((d) => d.id === f.dvId && d.status !== 'cancelled');
  const rem = (f.remittances || []).map((r) => (data.finDvs || []).find((d) => d.id === r.dvId && d.status !== 'cancelled')).filter(Boolean);
  const gov = run.system === 'government';
  return {
    computed: { done: true, at: String(run.createdAt || '').slice(0, 10) },
    finalized: { done: run.status === 'finalized', at: String(run.finalizedAt || '').slice(0, 10), by: run.finalizedBy || '' },
    ors: gov ? { done: Boolean(ors), no: ors?.no || '', status: ors?.status || '' } : null,
    voucher: gov ? { done: Boolean(dv), no: dv?.no || '', status: dv?.status || '' } : null,
    paid: gov ? { done: dv?.status === 'paid' } : null,
    remitted: gov ? { done: rem.length > 0 && rem.every((d) => d.status === 'paid'), started: rem.length > 0 } : null,
  };
}

// The checks a run's payslips call for (the run's notice, counted).
export function runChecks(run) {
  const slips = (run.payslips || []).filter((p) => !p.adjustments?.excluded);
  const sum = (f) => slips.reduce((a, p) => a + (Number(f(p)) || 0), 0);
  const absent = slips.filter((p) => p.attendance?.absentDays);
  const ot = slips.filter((p) => p.attendance?.unapprovedOvertimeMinutes);
  const noBank = slips.filter((p) => p.grossPay > 0 && !p.employee?.bankAccount);
  return {
    absentDays: r2(sum((p) => p.attendance?.absentDays)), absentEmployees: absent.length,
    unapprovedOvertimeMinutes: sum((p) => p.attendance?.unapprovedOvertimeMinutes), overtimeEmployees: ot.length,
    noBankAccount: noBank.map((p) => ({ name: p.employee.name, appointment: p.employee.appointment || '' })),
    nothingDue: slips.filter((p) => !p.grossPay).length,
    held: slips.filter((p) => (p.skippedDeductions || []).length).flatMap((p) => p.skippedDeductions.map((d) => ({ employeeId: p.employeeId, name: p.employee.name, deduction: d.name, amount: d.amount || 0, reason: plainReason(d.reason) }))),
    chargedToLeave: { employees: slips.filter((p) => p.leave?.chargedToLeaveDays).length, days: r2(sum((p) => p.leave?.chargedToLeaveDays)) },
  };
}

export function payrollDashboard(data, { campusId, today, employees }) {
  const s = data.hrSettings;
  const runs = (data.payrollRuns || []).filter((r) => r.campusId === campusId && r.status !== 'void');
  const view = (r) => ({
    id: r.id, kind: r.kind || 'regular', name: runName(r), system: r.system || '', periodStart: r.periodStart, periodEnd: r.periodEnd, payDate: r.payDate, status: r.status,
    finalizedAt: String(r.finalizedAt || '').slice(0, 10), totals: r.totals, steps: runSteps(data, r),
  });
  const regular = runs.filter((r) => !isBonus(r)).sort((a, b) => b.periodStart.localeCompare(a.periodStart));
  const latest = regular.find((r) => r.status === 'finalized') || null;
  const previous = latest ? regular.find((r) => r.status === 'finalized' && r.periodStart < latest.periodStart) || null : null;

  // Remittances not yet paid through Finance, from finalized runs, grouped by their due date.
  const remit = runs
    .filter((r) => r.status === 'finalized')
    .map((r) => ({ run: r, agencies: remitByAgency(r), due: remitDue(r), steps: runSteps(data, r) }))
    .filter((x) => x.agencies.length && !x.steps.remitted?.done)
    .map((x) => ({ runId: x.run.id, name: runName(x.run), periodStart: x.run.periodStart, periodEnd: x.run.periodEnd, due: x.due, daysLeft: daysFrom(today, x.due), agencies: x.agencies, total: r2(x.agencies.reduce((a, g) => a + g.total, 0)), started: Boolean(x.steps.remitted?.started), paid: Boolean(x.steps.paid?.done) }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.periodStart.localeCompare(b.periodStart));

  // The open period: work days so far, and what HR still owes before it can be computed.
  const period = currentPeriod(today, s.payFrequency);
  const holidays = holidaySet(data, campusId);
  const periodHolidays = holidaysAt(data.holidays, campusId).filter((h) => h.date >= period.start && h.date <= period.end).sort((a, b) => a.date.localeCompare(b.date)).map((h) => ({ date: h.date, name: h.name }));
  const days = eachDate(period.start, period.end);
  const base = { ...s.schedule };
  const workDays = days.filter((d) => (base.workDays || []).includes(dayOfWeek(d)) && !holidays.has(d));
  const active = employees.filter((e) => e.status === 'Active');
  const ids = new Set(active.map((e) => e.id));
  const pendingInPeriod = data.requests
    .filter((r) => r.status === 'pending' && ids.has(r.employeeId) && (r.startDate || r.date) <= period.end && period.start <= (r.endDate || r.date))
    .map((r) => ({ id: r.id, kind: r.kind, name: plainName(active.find((e) => e.id === r.employeeId)), startDate: r.startDate || r.date, endDate: r.endDate || r.date, filedOn: String(r.submittedAt || r.filedAt || '').slice(0, 10) }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = days.filter((d) => d < today);
  const entries = data.timeEntries.filter((t) => ids.has(t.employeeId) && t.date >= period.start && t.date < today);
  const noRecord = [];
  for (const e of active) for (const d of past) if (expectedOn(e, d, s, holidays) && !entries.some((t) => t.employeeId === e.id && t.date === d)) noRecord.push({ employeeId: e.id, name: plainName(e), date: d });
  const open = entries.filter((t) => t.type === 'work' && t.timeIn && !t.timeOut);
  const openEntries = open.length;
  // The oldest day still clocked in: the line's age counts from it ("2 days · since 15 December").
  const openSince = open.map((t) => t.date).sort()[0] || null;
  const runForPeriod = runs.find((r) => !isBonus(r) && r.periodStart === period.start && r.periodEnd === period.end) || null;

  const ytdYear = today.slice(0, 4);
  return {
    date: today,
    payFrequency: s.payFrequency,
    runs: runs.slice().sort((a, b) => b.payDate.localeCompare(a.payDate)).map(view),
    // Every run on the Payroll list (void ones too): the "All N" link's N.
    runCount: (data.payrollRuns || []).filter((r) => r.campusId === campusId).length,
    drafts: runs.filter((r) => r.status === 'draft').map((r) => ({ ...view(r), daysPast: Math.max(0, daysFrom(r.payDate, today)), checks: runChecks(r) })).sort((a, b) => a.payDate.localeCompare(b.payDate)),
    // Finalized but not yet sent to Finance, so nobody is paid from it yet: late once its pay date has passed, as a
    // draft is (daysPast, the dashboards' one rule for dates: due today or past is late).
    notSent: runs.filter((r) => r.status === 'finalized' && r.system === 'government' && !runSteps(data, r).ors?.done).map((r) => ({ ...view(r), daysSince: r.finalizedAt ? Math.max(0, daysFrom(String(r.finalizedAt).slice(0, 10), today)) : null, daysPast: Math.max(0, daysFrom(r.payDate, today)) })).sort((a, b) => a.payDate.localeCompare(b.payDate)),
    remit,
    latest: latest ? { ...view(latest), checks: runChecks(latest), employees: latest.totals?.employees ?? 0 } : null,
    previous: previous ? { ...view(previous), checks: runChecks(previous) } : null,
    period: {
      start: period.start, end: period.end, payDate: period.end, workDays: workDays.length, workDayNo: workDays.filter((d) => d <= today).length,
      holidays: periodHolidays, run: runForPeriod ? { id: runForPeriod.id, status: runForPeriod.status } : null,
      pendingRequests: pendingInPeriod, noRecord, openEntries, openSince,
    },
    ytd: { year: ytdYear, finalized: r2(runs.filter((r) => r.status === 'finalized' && r.payDate.startsWith(ytdYear)).reduce((a, r) => a + (r.totals?.netPay || 0), 0)) },
  };
}

// ---------- My day ----------
export function myDay(data, { emp, today, now, settings, assessor = null }) {
  const s = settings;
  const sc = scheduleFor(emp, s);
  const holidays = holidaySet(data, emp.campusId);
  const mine = data.timeEntries.filter((t) => t.employeeId === emp.id);
  const open = mine.find((t) => t.type === 'work' && t.timeIn && !t.timeOut) || null;
  const todays = mine.find((t) => t.date === today) || null;
  const dow = dayOfWeek(today);
  const blocks = (b) => (b || []).filter((x) => Number(x.day) === dow).map((x) => ({ start: x.start, end: x.end, label: x.label || '' })).sort((a, b) => a.start.localeCompare(b.start));
  const tomorrow = (() => {
    if (!sc.faculty) return null;
    for (let i = 1; i <= 7; i++) {
      const d = addDays(today, i);
      const list = (sc.blocks || []).filter((x) => Number(x.day) === dayOfWeek(d)).sort((a, b) => a.start.localeCompare(b.start));
      if (list.length && !holidays.has(d)) return { date: d, start: list[0].start, label: list[0].label || '' };
    }
    return null;
  })();
  const yesterday = mine.filter((t) => t.date < today && t.type === 'work' && t.timeIn).sort((a, b) => b.date.localeCompare(a.date))[0] || null;

  // Finalized payslips (as My payslips lists them), the latest regular one and the one before.
  const slips = (data.payrollRuns || [])
    .filter((r) => r.status === 'finalized' && !isBonus(r))
    .map((r) => ({ run: r, p: r.payslips.find((x) => x.employeeId === emp.id) }))
    .filter((x) => x.p)
    .sort((a, b) => b.run.periodStart.localeCompare(a.run.periodStart));
  // released: whether the pay went out. A government school's run is paid through Finance (its voucher paid); until
  // then the pay date alone does not make it paid. A run with no Finance step (null) is paid on its pay date.
  const slipView = (x) => x && ({
    runId: x.run.id, periodStart: x.run.periodStart, periodEnd: x.run.periodEnd, payDate: x.run.payDate, released: runSteps(data, x.run).paid?.done ?? null, netPay: x.p.netPay, grossPay: x.p.grossPay, totalDeductions: x.p.totalDeductions,
    absentDays: x.p.attendance?.absentDays || 0, scheduledDays: x.p.attendance?.scheduledDays ?? null, daysPresent: x.p.attendance?.daysPresent ?? null,
    absenceDeduction: x.p.earnings?.absenceDeduction || 0, daily: x.p.rates?.daily || 0,
    chargedToLeaveDays: x.p.leave?.chargedToLeaveDays || 0, tardinessMinutes: x.p.leave?.tardinessMinutes || 0,
  });
  const latest = slipView(slips[0]);
  const before = slipView(slips[1]);

  // Work days with no record in the latest payslip's period and since: each one cost a day's pay (or will).
  const from = latest?.periodStart || currentPeriod(today, s.payFrequency).start;
  const noRecord = eachDate(from, addDays(today, -1))
    .filter((d) => expectedOn(emp, d, s, holidays) && !mine.some((t) => t.date === d))
    .map((d) => {
      const slip = slips.find((x) => d >= x.run.periodStart && d <= x.run.periodEnd);
      const filed = data.requests.some((r) => r.employeeId === emp.id && ['pending', 'approved'].includes(r.status) && ((r.startDate && r.startDate <= d && d <= r.endDate) || r.date === d));
      return { date: d, daysAgo: daysFrom(d, today), filed, payslip: slip ? { runId: slip.run.id, periodStart: slip.run.periodStart, periodEnd: slip.run.periodEnd, payDate: slip.run.payDate, deducted: slip.p.rates?.daily || 0 } : null };
    })
    .filter((x) => !x.filed);

  // Late and undertime in the latest payslip's period (what was charged to vacation leave), by day.
  const shortDays = latest ? mine.filter((t) => t.type === 'work' && t.date >= latest.periodStart && t.date <= latest.periodEnd && t.timeIn && t.timeOut).map((t) => {
    const c = computeEntry(t, sc, s);
    return { date: t.date, late: c.lateMinutes || 0, undertime: c.undertimeMinutes || 0 };
  }).filter((x) => x.late || x.undertime) : [];

  // This pay period so far.
  const period = currentPeriod(today, s.payFrequency);
  const periodDays = eachDate(period.start, period.end).filter((d) => expectedOn(emp, d, s, holidays));
  const periodEntries = mine.filter((t) => t.date >= period.start && t.date <= period.end && t.type === 'work');
  let worked = 0;
  let late = 0;
  let missed = 0;
  for (const t of periodEntries) {
    if (!t.timeIn && !t.remote) continue;
    // Still clocked in: count today up to now (at least a minute, so a time out equal to the time in is not read
    // as a 24-hour shift); a day left open earlier counts its lateness but no hours.
    const inM = t.timeIn ? toMinutes(t.timeIn) : null;
    const open = !t.timeOut && inM != null;
    const outM = open ? Math.min(1439, t.date === today ? Math.max(now, inM + 1) : inM + 1) : null;
    const c = computeEntry(open ? { ...t, timeOut: hm(outM) } : t, sc, s);
    if (!open || t.date === today) worked += c.workedMinutes || 0;
    late += c.lateMinutes || 0;
    if (t.timeOut) missed += (c.undertimeMinutes || 0);
  }

  const requests = data.requests.filter((r) => r.employeeId === emp.id).sort((a, b) => String(b.filedAt || b.submittedAt || b.createdAt || '').localeCompare(String(a.filedAt || a.submittedAt || a.createdAt || '')));
  const reqView = (r) => r && ({
    id: r.id, kind: r.kind, status: r.status, typeName: r.kind === 'remote' ? 'Remote work' : r.kind === 'merf' ? 'Missing time entries' : data.leaveTypes.find((t) => t.id === r.leaveTypeId)?.name || 'Leave',
    startDate: r.startDate || r.date, endDate: r.endDate || r.date, days: r.days ?? null, filedOn: String(r.submittedAt || r.filedAt || '').slice(0, 10),
    decidedOn: String(r.decidedAt || '').slice(0, 10), decidedByName: r.decidedByName || '', waitingDays: waitingOf(r, today)?.days ?? null, no: r.no || '',
  });

  return {
    date: today,
    now: hm(now),
    schedule: { faculty: Boolean(sc.faculty), flex: Boolean(sc.flex), shiftStart: sc.shiftStart, shiftEnd: sc.shiftEnd, breakMinutes: Number(sc.breakMinutes) || 0, workDays: sc.workDays, workDay: sc.workDays.includes(dow) && !holidays.has(today), holiday: holidaysAt(data.holidays, emp.campusId).find((h) => h.date === today)?.name || '' },
    today: { blocks: sc.faculty ? blocks(sc.blocks) : [], start: startOn(emp, today, s), tomorrow, yesterday: yesterday ? { date: yesterday.date, timeIn: yesterday.timeIn, timeOut: yesterday.timeOut || '' } : null },
    clock: { open: open ? { date: open.date, timeIn: open.timeIn, lunchOut: open.lunchOut || '', lunchIn: open.lunchIn || '', remote: Boolean(open.remote) } : null, todays: todays ? { type: todays.type, timeIn: todays.timeIn || '', timeOut: todays.timeOut || '', remote: Boolean(todays.remote), leaveTypeId: todays.leaveTypeId || null, paid: todays.paid } : null, recordLunch: Boolean(s.recordLunch) },
    noRecord,
    latest, before,
    shortDays,
    period: { start: period.start, end: period.end, payDate: period.end, workDays: periodDays.length, daysDone: periodDays.filter((d) => d <= today && periodEntries.some((t) => t.date === d && (t.timeIn || t.remote))).length, workedMinutes: worked, lateMinutes: late, undertimeMinutes: missed },
    balances: leaveBalances(data, emp.id, Number(today.slice(0, 4))).filter((b) => b.active && b.offered && b.credits != null).map((b) => ({ leaveTypeId: b.leaveTypeId, name: b.name, credits: b.credits + b.adjusted, remaining: b.remaining, used: b.used, pending: b.pending })),
    pending: requests.filter((r) => r.status === 'pending' || r.status === 'returned').map(reqView),
    latestRequest: reqView(requests[0]),
    assessor,
  };
}

// ---------- The day sheets' lines (for the ATLAS home, server/home-wait.js) ----------
// The HR and payroll dashboards' "Waiting for you" lines, worked out from the same response each dashboard reads
// (GET /api/hris/dashboard, GET /api/hris/payroll/dashboard), with the rules and words of
// public/js/hris/views/dashboard.js and payroll-dashboard.js, so the home takes the module's lines instead of a
// second copy of its rules. A line: { id, bucket: 'late' | 'waiting' | 'passed', fig, count, title, where, detail,
// when, whenNote, tone, href ('#/…' in People), opens (the dashboard's side sheet, or '') }.
// count is the decisions in the line (a leave request is one, whatever its days; the figure says the days).
const SHEET_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const sPlural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-PH')} ${n === 1 ? one : many}`;
const sDm = (ymd) => (ymd ? `${Number(String(ymd).slice(8, 10))} ${SHEET_MONTHS[Number(String(ymd).slice(5, 7)) - 1]}` : '');
const sRange = (a, b) => (!b || a === b ? sDm(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} to ${sDm(b)}` : `${sDm(a)} to ${sDm(b)}`);
const sAge = (d) => (d <= 0 ? 'today' : sPlural(d, 'day'));
const sDue = (d) => (d < 0 ? `${sPlural(-d, 'day')} late` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${sPlural(d, 'day')}`);
const sTone = (d) => (d == null || Number.isNaN(d) ? '' : d < 0 ? 'late' : d <= 7 ? 'soon' : '');
const sList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const S_MON3 = SHEET_MONTHS.map((m) => m.slice(0, 3));
const sUkDates = (text = '') => String(text).replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})\b/g, (_, m, d, y) => `${Number(d)} ${SHEET_MONTHS[S_MON3.indexOf(m)]} ${y}`);
const sMoney = (n) => `₱${(Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The HR dashboard's lines. employeeId: the reader's own employee record, whose own requests are left out (another
// person decides them: the approval refuses one's own).
export function hrSheet(d, { employeeId = null } = {}) {
  const w = d?.work || {};
  const today = d.date;
  const out = [];
  for (const x of w.overdue || []) {
    out.push({ id: `due-${x.key}`, bucket: 'late', fig: '1', count: 1, title: `${x.ruleName} to prepare`, where: 'Due dates', detail: `${x.employee?.name || ''} · ${sUkDates(x.detail)}`.replace(/^ · /, ''), when: sPlural(-x.daysLeft, 'day'), whenNote: `due ${sDm(x.due)}`, tone: 'late', href: '#/due-dates', opens: '' });
  }
  for (const r of (w.requests || []).filter((x) => !employeeId || x.employeeId !== employeeId)) {
    const startsIn = daysFrom(today, r.startDate);
    // The leave type (sick, maternity, …) is said only in the side sheet of the request being decided, as in People.
    const what = r.kind === 'remote' ? 'remote work' : 'leave';
    out.push({
      id: `req-${r.id}`, bucket: r.kind !== 'merf' && startsIn < 0 ? 'late' : 'waiting', fig: r.kind === 'merf' ? '1' : String(r.days ?? ''), count: 1,
      title: r.kind === 'merf' ? `Attendance correction for ${r.name}` : `${r.days === 1 ? 'Day' : 'Days'} of ${what} for ${r.name}`, where: 'Leave & approvals',
      detail: [r.office, r.kind === 'merf' ? `${r.no ? `${r.no}, ` : ''}${sDm(r.startDate)}` : sRange(r.startDate, r.endDate), r.attachment ? 'medical certificate attached' : r.certificateRequired ? 'no medical certificate yet' : ''].filter(Boolean).join(' · '),
      when: r.kind === 'merf' ? (r.waitingDays ? sAge(r.waitingDays) : 'today') : startsIn < 0 ? `began ${sDm(r.startDate)}` : startsIn === 0 ? 'starts today' : startsIn === 1 ? 'starts tomorrow' : sDue(startsIn),
      whenNote: r.filedOn && r.filedOn < today ? `filed ${sDm(r.filedOn)}` : 'filed today',
      tone: r.kind === 'merf' ? (r.escalatedAt ? 'late' : '') : sTone(startsIn), href: '#/leave', opens: `req-${r.id}`,
    });
  }
  for (const c of w.clearances || []) {
    const left = daysFrom(today, c.separationDate);
    out.push({
      id: `clearance-${c.id}`, bucket: left < 0 ? 'late' : 'waiting', fig: '1', count: 1, title: `Clearance to complete for ${c.name}`, where: 'Clearances',
      detail: `${c.reason ? `${c.reason.toLowerCase()} on ${sDm(c.separationDate)}` : `leaving on ${sDm(c.separationDate)}`} · ${c.cleared} of ${c.total} offices have cleared${c.files ? '' : ' · no signed clearance attached'}`,
      when: left < 0 ? sAge(-left) : sDue(left), whenNote: `last day ${sDm(c.separationDate)}`, tone: sTone(left), href: '#/clearances', opens: '',
    });
  }
  const recruit = w.recruitment || [];
  const inProgress = recruit.reduce((a, o) => a + o.inProgress, 0);
  if (inProgress) {
    const closing = recruit[0].closingDate;
    out.push({
      id: 'recruitment', bucket: 'waiting', fig: String(inProgress), count: inProgress, title: `${inProgress === 1 ? 'Applicant' : 'Applicants'} to move forward`, where: 'Recruitment',
      detail: recruit.map((o) => `${o.inProgress} for ${o.title}${Object.keys(o.byStage).length === 1 ? ` (${Object.keys(o.byStage)[0].toLowerCase()})` : ''}`).join(' · '),
      when: closing ? sDue(daysFrom(today, closing)) : 'no closing date', whenNote: closing ? `closes ${sDm(closing)}` : '', tone: closing ? sTone(daysFrom(today, closing)) : '', href: '#/recruitment', opens: '',
    });
  }
  if (w.ld?.total) {
    const ld = w.ld;
    out.push({
      id: 'ld', bucket: 'waiting', fig: String(ld.total), count: ld.total, title: 'Learning and development to review', where: 'Learning & development',
      detail: [ld.applications && sPlural(ld.applications, 'training application'), ld.idps && sPlural(ld.idps, 'development plan'), ld.records && `${sPlural(ld.records, 'training record')} to verify`].filter(Boolean).join(', '),
      when: 'no deadline', whenNote: '', tone: '', href: '#/ld', opens: '',
    });
  }
  return out;
}

// The payroll desk (public/js/hris/views/payroll-dashboard.js isPayrollDesk): prepares payroll and does not run HR;
// People's dashboard is the payroll dashboard for it.
export const isPayrollDesk = (can) => can('payroll.edit') && !can('leave.approve') && !can('employees.edit');

// The payroll dashboard's lines: runs nobody is paid from yet (late from their pay date), remittances due within 7
// days, and, passed on (with HR), what HR still owes for the open period.
export function payrollSheet(d) {
  const today = d.date;
  const out = [];
  const bonus = (r) => r.kind && r.kind !== 'regular';
  const runTitle = (r) => (bonus(r) ? r.name : sRange(r.periodStart, r.periodEnd));
  const payDate = (r) => {
    const left = daysFrom(today, r.payDate);
    return { late: left < 0, when: left < 0 ? sAge(-left) : sDue(left), whenNote: `pay date ${sDm(r.payDate)}`, tone: sTone(left) };
  };
  for (const r of d.drafts || []) {
    const due = payDate(r);
    out.push({ id: `run-${r.id}`, bucket: due.late ? 'late' : 'waiting', fig: sMoney(r.totals?.netPay), count: 1, title: `${runTitle(r)}${due.late ? ', still a draft' : ' to finalize'}`, where: '', detail: `${sPlural(r.totals?.employees ?? 0, 'employee')}, net · check its notice, then finalize it`, when: due.when, whenNote: due.whenNote, tone: due.tone, href: `#/payroll/${r.id}`, opens: `run-${r.id}` });
  }
  for (const x of (d.remit || []).filter((g) => g.daysLeft <= 7)) {
    const title = x.name ? `${x.name} ${x.agencies.length === 1 && x.agencies[0].agency === 'BIR' ? 'tax' : 'contributions and taxes'} to remit` : `${SHEET_MONTHS[Number(x.periodEnd.slice(5, 7)) - 1]} contributions and taxes to remit`;
    out.push({ id: `remit-${x.runId}`, bucket: x.daysLeft < 0 ? 'late' : 'waiting', fig: sMoney(x.total), count: 1, title, where: '', detail: `${x.name ? `To ${sList(x.agencies.map((g) => g.agency))}` : `From ${sRange(x.periodStart, x.periodEnd)}`}${x.paid ? '' : ', once the run has gone through Finance'}`, when: x.daysLeft < 0 ? sAge(-x.daysLeft) : sDue(x.daysLeft), whenNote: `due ${sDm(x.due)}`, tone: sTone(x.daysLeft), href: `#/payroll/${x.runId}`, opens: `remit-${x.runId}` });
  }
  for (const r of d.notSent || []) {
    const due = payDate(r);
    out.push({ id: `sent-${r.id}`, bucket: due.late ? 'late' : 'waiting', fig: sMoney(r.totals?.netPay), count: 1, title: `${bonus(r) ? r.name : `${runTitle(r)} payroll`}${due.late ? ', not sent to Finance' : ' to send to Finance'}`, where: '', detail: `Finalized${r.finalizedAt ? ` on ${sDm(r.finalizedAt)}` : ''} · next: prepare the obligation request`, when: due.when, whenNote: due.whenNote, tone: due.tone, href: `#/payroll/${r.id}`, opens: `run-${r.id}` });
  }
  // With HR (the dashboard's lines under the rule): what HR still owes before the open period can be paid.
  const p = d.period || {};
  const oldest = (dates) => dates.filter(Boolean).sort()[0] || '';
  const aged = (from, word) => (from ? { when: sAge(daysFrom(from, today)), whenNote: `${word} ${sDm(from)}` } : { when: '', whenNote: '' });
  const filed = oldest((p.pendingRequests || []).map((x) => x.filedOn));
  if (p.pendingRequests?.length) out.push({ id: 'hr-leave', bucket: 'passed', fig: sPlural(p.pendingRequests.length, 'request'), count: p.pendingRequests.length, title: 'Leave inside the period, not decided', where: '', detail: `With HR · ${p.pendingRequests.map((x) => `${x.name}, ${sRange(x.startDate, x.endDate)}`).join(' · ')}`, ...(filed && filed >= today ? { when: 'today', whenNote: 'filed today' } : aged(filed, 'filed')), tone: '', href: '#/leave', opens: '' });
  if (p.noRecord?.length) out.push({ id: 'hr-norecord', bucket: 'passed', fig: sPlural(p.noRecord.length, 'day'), count: p.noRecord.length, title: 'Scheduled days with no record', where: '', detail: `With HR · ${[...p.noRecord.reduce((m, x) => m.set(x.date, [...(m.get(x.date) || []), x.name]), new Map())].sort(([a], [b]) => a.localeCompare(b)).map(([day, ns]) => `${sList(ns)}, ${sDm(day)}`).join(' · ')} · unpaid unless corrected`, ...aged(oldest(p.noRecord.map((x) => x.date)), 'since'), tone: '', href: `#/dtr?from=${p.start}&to=${today}`, opens: '' });
  if (p.openEntries) out.push({ id: 'hr-open', bucket: 'passed', fig: sPlural(p.openEntries, 'day'), count: p.openEntries, title: 'Days still clocked in, with no clock out', where: '', detail: 'With HR · counted once the time out is recorded', ...aged(p.openSince, 'since'), tone: '', href: `#/dtr?from=${p.start}&to=${today}`, opens: '' });
  return out;
}

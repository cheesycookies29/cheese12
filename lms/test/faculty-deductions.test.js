// HRIS PL-047: proportional deductions for faculty. A teacher with a teaching load is charged only for
// the scheduled minutes of that load they missed (late, undertime, a lunch over a class, or a day with
// no record), at the daily rate ÷ 480 a minute, never a whole day for a missed class. Every expected
// figure below is worked out by hand from the rule (docs/council/2026-11-cbsua-requests/analysis/
// 2026-12-01-hris-pl047-pl054-pl055.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeEntry, scheduleFor, dayBlocks, byTeachingLoad } from '../shared/calc.js';
import { computeGovPayslip } from '../shared/gov-pay.js';
import { mergeHrSettings } from '../server/hris.js';
import { setup, seed } from './support.js';

// Monthly ₱44,000: daily = 44,000 ÷ 22 = ₱2,000; per minute = 2,000 ÷ 480 = ₱4.1666…
// Teaching load: Mon 08:00–09:30 and 10:00–11:30 (180 min), Wed 13:00–16:00 (180 min).
const LOAD = [
  { day: 1, start: '08:00', end: '09:30', label: 'IT101 A' },
  { day: 1, start: '10:00', end: '11:30', label: 'IT102 B' },
  { day: 3, start: '13:00', end: '16:00', label: 'IT201 Lab' },
];
const faculty = (extra = {}) => ({ id: 'f1', firstName: 'Fe', lastName: 'Cruz', employeeNo: 'T-1', category: 'teaching', payType: 'monthly', rate: 44000, hireDate: '2020-01-01', appointment: 'Permanent', teachingLoad: { blocks: LOAD }, ...extra });
const settings = (over = {}) => {
  const s = mergeHrSettings({});
  s.gov = { ...s.gov, tardiness: 'salary' };
  return { ...s, ...over };
};
// Mondays in the 1–15 November 2026 half: the 2nd and the 9th; Wednesdays: the 4th and the 11th.
const work = (date, timeIn, timeOut, extra = {}) => ({ id: `${date}-${timeIn}`, employeeId: 'f1', date, type: 'work', timeIn, timeOut, ...extra });
const day = (entry, s = settings(), emp = faculty()) => computeEntry(entry, scheduleFor(emp, s), s);
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.006, `${a} ≠ ${b}`);

test('the teaching load: merged blocks, work days, and when it applies', () => {
  assert.deepEqual(dayBlocks([{ day: 5, start: '08:00', end: '10:00' }, { day: 5, start: '09:00', end: '11:00' }, { day: 5, start: '13:00', end: '14:00' }], 5), [[480, 660], [780, 840]]);
  const s = settings();
  // Work days stay the schedule's (Mon–Fri): a weekday without classes is a regular day; the class days are loadDays.
  assert.deepEqual(scheduleFor(faculty(), s).workDays, [1, 2, 3, 4, 5]);
  assert.deepEqual(scheduleFor(faculty(), s).loadDays, [1, 3]);
  // Saturday classes add Saturday as a work day.
  assert.deepEqual(scheduleFor(faculty({ teachingLoad: { blocks: [...LOAD, { day: 6, start: '08:00', end: '11:00' }] } }), s).workDays, [1, 2, 3, 4, 5, 6]);
  // Private-sector payroll keeps the work schedule; a block on day 7 is not a block.
  assert.equal(byTeachingLoad(faculty(), settings({ payrollSystem: 'private' })), false);
  assert.equal(byTeachingLoad(faculty({ teachingLoad: { blocks: [{ day: 7, start: '08:00', end: '09:00' }] } }), s), false);
  assert.equal(byTeachingLoad(faculty(), s), true);
  assert.equal(byTeachingLoad(faculty({ category: 'non-teaching' }), s), false, 'non-teaching staff never');
  assert.equal(byTeachingLoad(faculty({ teachingLoad: null }), s), false, 'no load on record: the work schedule');
  assert.equal(byTeachingLoad(faculty(), settings({ facultyDeductions: 'staff' })), false, 'HR chose "like other staff"');
});

test('a faculty day: only the minutes of the load count', () => {
  // Present for every block (early in, late out, the gap between classes free): nothing missed.
  let c = day(work('2026-11-02', '07:50', '12:00'));
  assert.deepEqual([c.lateMinutes, c.undertimeMinutes, c.overtimeMinutes, c.facultyMinutes], [0, 0, 0, 180]);
  // 20 min late to the first class.
  c = day(work('2026-11-02', '08:20', '11:30'));
  assert.deepEqual([c.lateMinutes, c.undertimeMinutes], [20, 0]);
  // Arriving during the gap (09:45): the first class (90 min) is missed, the gap is not.
  c = day(work('2026-11-02', '09:45', '11:30'));
  assert.deepEqual([c.lateMinutes, c.undertimeMinutes], [90, 0]);
  // Leaving at 11:00: 30 min of the second class; leaving at 09:30: the whole second class (90).
  assert.equal(day(work('2026-11-02', '08:00', '11:00')).undertimeMinutes, 30);
  assert.equal(day(work('2026-11-02', '08:00', '09:30')).undertimeMinutes, 90);
  // The grace period covers the first class only: 10 min late is forgiven with 15 min of grace, 20 is not (all 20 count).
  assert.equal(day(work('2026-11-02', '08:10', '11:30'), settings({ gracePeriodMinutes: 15 })).lateMinutes, 0);
  assert.equal(day(work('2026-11-02', '08:20', '11:30'), settings({ gracePeriodMinutes: 15 })).lateMinutes, 20);
  // A lunch out over a class (Wed 13:00–16:00): 14:00 to 14:45 away = 45 min late from lunch.
  c = day(work('2026-11-04', '12:55', '16:05', { lunchOut: '14:00', lunchIn: '14:45' }));
  assert.deepEqual([c.lunchLateMinutes, c.lateMinutes, c.undertimeMinutes], [45, 45, 0]);
  // A weekday without classes (Tuesday) is a regular day: nothing late or under, no overtime, not a rest day.
  c = day(work('2026-11-03', '10:00', '11:00'));
  assert.deepEqual([c.restDay, c.lateMinutes, c.undertimeMinutes, c.overtimeMinutes], [false, 0, 0, 0]);
  // Sunday is a rest day.
  assert.equal(day(work('2026-11-01', '09:00', '12:00')).restDay, true);
  // The grace period never covers more than the first class: a 10-minute first class missed with 15 min of grace is 10 late.
  const short = faculty({ teachingLoad: { blocks: [{ day: 1, start: '08:00', end: '08:10' }, { day: 1, start: '09:00', end: '10:00' }] } });
  assert.equal(day(work('2026-11-02', '08:12', '10:00'), settings({ gracePeriodMinutes: 15 }), short).lateMinutes, 10);
  // Remote work without clock times counts the day's load as worked.
  assert.equal(day({ ...work('2026-11-04', null, null), remote: true }).workedMinutes, 180);
  // Staff rule switched on: the same day is measured against 08:00–17:00 (20 late, 330 undertime).
  c = day(work('2026-11-02', '08:20', '11:30'), settings({ facultyDeductions: 'staff' }));
  assert.deepEqual([c.lateMinutes, c.undertimeMinutes], [20, 330]);
});

test('the payslip: a missed day costs its scheduled minutes, not a whole day; lateness at ÷480; PERA', () => {
  // 2 Nov full; 4 Nov no record (180 min of load); 9 Nov 20 min late; 11 Nov full.
  const entries = [work('2026-11-02', '07:55', '11:35'), work('2026-11-09', '08:20', '11:30'), work('2026-11-11', '12:50', '16:10')];
  const p = computeGovPayslip({ employee: faculty(), entries, periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: settings() });
  const a = p.attendance;
  // 10 weekdays in 1–15 Nov are work days; 4 of them have classes.
  assert.deepEqual([a.faculty, a.scheduledDays, a.loadDays, a.absentDays, a.absentMinutes, a.scheduledMinutes, a.missedMinutes], [true, 10, 4, 1, 180, 720, 20]);
  assert.equal(p.earnings.basePay, 22000);
  // Absent: 180 × 2,000 ÷ 480 = 750.00 (a whole day would be 2,000.00).
  assert.equal(p.earnings.absenceDeduction, 750);
  // Late: 20 × 2,000 ÷ 480 = 83.33.
  assert.equal(p.earnings.tardinessDeduction, 83.33);
  assert.equal(p.earnings.basicPay, 21166.67);
  // PERA: 2,000 ÷ 2 less 2,000 ÷ 22 for the one day with no record = 1,000 − 90.91 = 909.09.
  assert.equal(p.earnings.pera, 909.09);
  // The same month as staff (08:00–17:00, Mon–Fri): every weekday without a record is a whole day.
  const staff = computeGovPayslip({ employee: faculty(), entries, periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: settings({ facultyDeductions: 'staff' }) });
  assert.equal(staff.attendance.faculty, false);
  assert.ok(staff.earnings.absenceDeduction > 10000, 'staff rule: 8 weekdays with no record');
});

test('the payslip: leave days, vacation leave first, unpaid leave, and nothing worked at all', () => {
  const s = settings();
  // Unpaid leave on 4 Nov is a whole day (2,000), unlike a missed class.
  const unpaid = [work('2026-11-02', '08:00', '11:30'), { id: 'l', employeeId: 'f1', date: '2026-11-04', type: 'leave', paid: false }, work('2026-11-09', '08:00', '11:30'), work('2026-11-11', '13:00', '16:00')];
  let p = computeGovPayslip({ employee: faculty(), entries: unpaid, periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: s });
  assert.deepEqual([p.attendance.unpaidLeaveDays, p.earnings.absenceDeduction, p.earnings.tardinessDeduction], [1, 2000, 0]);
  // Vacation leave first: 20 min = 0.042 day charged to leave, nothing from pay.
  const late = [work('2026-11-02', '08:20', '11:30'), work('2026-11-04', '13:00', '16:00'), work('2026-11-09', '08:00', '11:30'), work('2026-11-11', '13:00', '16:00')];
  p = computeGovPayslip({ employee: faculty(), entries: late, periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: { ...s, gov: { ...s.gov, tardiness: 'leave' } }, vlRemaining: 5 });
  assert.deepEqual([p.leave.tardinessMinutes, p.leave.chargedToLeaveDays, p.leave.salaryMinutes, p.earnings.tardinessDeduction], [20, 0.042, 0, 0]);
  // No record at all in the period: the four class days cost their minutes, 720 × 2,000 ÷ 480 = 3,000 (not the whole half-month).
  p = computeGovPayslip({ employee: faculty(), entries: [], periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: s });
  assert.deepEqual([p.earnings.absenceDeduction, p.earnings.basicPay], [3000, 19000]);
  // PERA: 4 days without pay: 1,000 − 4 × 90.909 = 636.36.
  assert.equal(p.earnings.pera, 636.36);
  // Missed minutes never take more than the period's basic pay.
  const huge = faculty({ teachingLoad: { blocks: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, start: '00:00', end: '23:59' })) } });
  p = computeGovPayslip({ employee: huge, entries: [work('2026-11-02', '08:00', '09:00')], periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: s });
  assert.ok(p.earnings.basicPay >= 0 && p.earnings.absenceDeduction + p.earnings.tardinessDeduction <= p.earnings.basePay + 0.005);
});

test('HR sets the teaching load: loaded from Academic, checked, only for teaching employees, never on one\'s own record', async () => {
  const env = setup();
  const s = await seed(env);
  const admin = s.admin;
  const emp = await admin.post('/api/hris/employees', { firstName: 'Tess', lastName: 'Teacher', gender: 'Female', hireDate: '2020-06-01', payType: 'monthly', rate: 44000, position: 'Instructor I', department: 'IT', category: 'teaching', employmentStatus: 'Permanent' });
  env.db.data.users.find((u) => u.id === s.teachers.t1.id).employeeId = emp.id;
  const v = await admin.get(`/api/hris/employees/${emp.id}/teaching-load`);
  assert.equal(v.teacher.id, s.teachers.t1.id);
  assert.ok(v.academic.blocks.length >= 1, 'the classes of teach1 this term');
  const saved = await admin.put(`/api/hris/employees/${emp.id}/teaching-load`, { blocks: [...v.academic.blocks, { day: 2, start: '13:00', end: '15:00', label: 'Consultation' }], source: 'academic' });
  assert.equal(saved.load.source, 'academic');
  assert.ok(saved.weeklyMinutes >= 120);
  await assert.rejects(admin.put(`/api/hris/employees/${emp.id}/teaching-load`, { blocks: [{ day: 1, start: '10:00', end: '09:00' }] }), (e) => e.status === 400);
  await assert.rejects(admin.put(`/api/hris/employees/${emp.id}/teaching-load`, { blocks: [{ day: 9, start: '08:00', end: '09:00' }] }), (e) => e.status === 400);
  const staffEmp = await admin.post('/api/hris/employees', { firstName: 'Sam', lastName: 'Staff', gender: 'Male', hireDate: '2020-06-01', payType: 'monthly', rate: 30000, position: 'Clerk', department: 'Registrar', category: 'non-teaching', employmentStatus: 'Permanent' });
  await assert.rejects(admin.put(`/api/hris/employees/${staffEmp.id}/teaching-load`, { blocks: [{ day: 1, start: '08:00', end: '09:00' }] }), (e) => e.status === 400);
  // An empty list removes it.
  assert.equal((await admin.put(`/api/hris/employees/${emp.id}/teaching-load`, { blocks: [] })).load, null);
  // The HR setting, and the Settings center knows it.
  await admin.put('/api/hris/settings', { facultyDeductions: 'staff' });
  assert.equal(env.db.data.hrSettings.facultyDeductions, 'staff');
  await assert.rejects(admin.put('/api/hris/settings', { facultyDeductions: 'half' }), (e) => e.status === 400);
});

test('QA fixes: a day with every class missed is an absence; a mid-period hire; vacation leave in whole minutes; leave counts working days', async () => {
  const s = settings();
  // Clocked in on 2 Nov after both classes (12:00–13:00): no class taught, so an absence of 180 min (750), not lateness; PERA loses a day.
  const entries = [work('2026-11-02', '12:00', '13:00'), work('2026-11-04', '13:00', '16:00'), work('2026-11-09', '08:00', '11:30'), work('2026-11-11', '13:00', '16:00')];
  let p = computeGovPayslip({ employee: faculty(), entries, periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: s });
  assert.deepEqual([p.attendance.absentDays, p.attendance.absentMinutes, p.leave.tardinessMinutes, p.earnings.absenceDeduction, p.earnings.pera], [1, 180, 0, 750, 909.09]);
  // Hired 9 Nov: in service for the 5 weekdays 9–13 Nov, so paid 5 × 2,000 = 10,000, PERA 1,000 × 5/11 = 454.55.
  p = computeGovPayslip({ employee: faculty({ hireDate: '2026-11-09' }), entries: [work('2026-11-09', '08:00', '11:30'), work('2026-11-11', '13:00', '16:00')], periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: s });
  assert.deepEqual([p.earnings.basePay, p.earnings.basicPay, p.earnings.pera], [10000, 10000, 454.55]);
  // Vacation leave first, in whole minutes: 0.01 day of credit covers 4 minutes (4.8 rounds down); 16 of 20 come from pay.
  const late = [work('2026-11-02', '08:20', '11:30'), work('2026-11-04', '13:00', '16:00'), work('2026-11-09', '08:00', '11:30'), work('2026-11-11', '13:00', '16:00')];
  p = computeGovPayslip({ employee: faculty(), entries: late, periodStart: '2026-11-01', periodEnd: '2026-11-15', settings: { ...s, gov: { ...s.gov, tardiness: 'leave' } }, vlRemaining: 0.01 });
  assert.deepEqual([p.leave.salaryMinutes, p.leave.chargedToLeaveDays, p.earnings.tardinessDeduction], [16, 0.008, 66.67]);
  // Leave days are working days, as for staff: a week of vacation leave is 5 days, not just the 2 class days.
  const { workDates } = await import('../shared/leave.js');
  assert.equal(workDates(faculty(), s, '2026-12-07', '2026-12-11').length, 5);
});

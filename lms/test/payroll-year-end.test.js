// Payroll around the end of a period: someone who leaves during it gets their last pay, a run made before the
// period ends does not count days still to come as absences and needs a reason to be finalized, an appointment
// changes pay only from its effective date, and a time correction is approved with the times that were shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { computeGovPayslip } from '../shared/gov-pay.js';
import { computePayslip, lastServiceDay, leavesEarly, DEFAULT_SETTINGS, eachDate, dayOfWeek } from '../shared/calc.js';

const PW = 'password123';
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF').toString('base64')}`;
const status = (code) => (err) => err.status === code;
const slipOf = (run, id) => run.payslips.find((p) => p.employeeId === id);
const workDays = (a, b, skip = []) => eachDate(a, b).filter((d) => ![0, 6].includes(dayOfWeek(d)) && !skip.includes(d));

async function school(at = '2026-12-22T10:00:00') {
  let now = Date.parse(at);
  const env = setup({ clock: () => new Date(now), options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const employee = (x = {}) => admin.post('/api/hris/employees', { firstName: 'Nora', lastName: 'Staff', gender: 'Female', hireDate: '2020-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar', appointment: 'Permanent', employmentStatus: 'Permanent', salaryGrade: 11, step: 1, ...x });
  const account = async (e, role, username) => {
    await admin.post(`/api/hris/employees/${e.id}/account`, { role, username, password: PW, mustChangePassword: false });
    return signIn(username);
  };
  const hr = await account(await employee({ firstName: 'Hana', lastName: 'Reyes' }), 'hr', 'hana');
  const pay = await account(await employee({ firstName: 'Paolo', lastName: 'Pay' }), 'payroll', 'paolo');
  const data = env.db.data;
  const dtr = (e, a, b, skip = []) => workDays(a, b, skip).forEach((d) => data.timeEntries.push({ id: `t${e.id}${d}`, employeeId: e.id, date: d, type: 'work', timeIn: '08:00', timeOut: '17:00' }));
  const run = (client = pay) => client.post('/api/hris/payroll-runs', { periodStart: '2026-12-16', periodEnd: '2026-12-31', payDate: '2026-12-31' });
  return { env, data, admin, hr, pay, employee, account, dtr, run, record: (e) => data.employees.find((x) => x.id === e.id), set: (s) => (now = Date.parse(s)) };
}
async function clear(s, e, separationDate) {
  let c = await s.hr.post(`/api/hris/employees/${e.id}/clearance`, { separationDate, reason: 'Compulsory retirement', offices: ['Library'] });
  c = await s.hr.post(`/api/hris/clearances/${c.id}/offices/${c.offices[0].id}`, { status: 'cleared', signedBy: 'X Y', date: '2026-12-22' });
  await s.hr.post(`/api/hris/clearances/${c.id}/files`, { file: { name: 'c.pdf', data: PDF } });
  return s.hr.post(`/api/hris/clearances/${c.id}/complete`, {});
}

test('a last day of 31 December is served and paid: in the run made in January, with the record closed the day after', async () => {
  const s = await school();
  const lea = await s.employee({ firstName: 'Lea', lastName: 'Retiree' });
  const stays = await s.employee({ firstName: 'Stan', lastName: 'Stays' });
  const me = await s.account(lea, 'staff', 'lea');
  s.dtr(lea, '2026-12-16', '2026-12-30');
  s.dtr(stays, '2026-12-16', '2026-12-31');
  await clear(s, lea, '2026-12-31');
  assert.equal(s.record(lea).status, 'Active');
  s.set('2026-12-31T07:50:00');
  await s.hr.get('/api/hris/clearances');
  assert.equal(s.record(lea).status, 'Active', 'still in service on the last day');
  await me.post('/api/hris/me/clock', { action: 'in' });
  s.set('2026-12-31T17:00:00');
  await me.post('/api/hris/me/clock', { action: 'out' });
  s.set('2027-01-04T10:00:00');
  await s.hr.get('/api/hris/clearances');
  assert.equal(s.record(lea).status, 'Inactive');
  const run = await s.run();
  const [a, b] = [slipOf(run, lea.id), slipOf(run, stays.id)];
  assert.equal(a.lastDay, '2026-12-31');
  assert.deepEqual([a.grossPay, a.deductions.gsis, a.attendance.absentDays], [b.grossPay, b.deductions.gsis, 0], 'the whole period: paid as everyone else');
  const done = await s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, {});
  assert.equal(done.finalizedEarly, undefined);
});

test('someone who left mid-period is paid the scheduled days up to the last one, with no absences after it; the next run leaves them out', async () => {
  const s = await school('2026-12-18T17:30:00');
  const e = await s.employee({ firstName: 'Mid', lastName: 'Leaver', rataRepresentation: 0 });
  s.dtr(e, '2026-12-16', '2026-12-18');
  await s.hr.post(`/api/hris/employees/${e.id}/separate`, { separationDate: '2026-12-18', reason: 'Resigned' });
  s.set('2027-01-04T10:00:00');
  const p = slipOf(await s.run(), e.id);
  assert.deepEqual([p.lastDay, p.attendance.scheduledDays, p.attendance.absentDays], ['2026-12-18', 3, 0]);
  assert.equal(p.earnings.basicPay, Math.round((p.rates.monthly / 22) * 3 * 100) / 100);
  assert.ok(p.netPay > 0 && p.deductions.gsis > 0 && p.deductions.gsis < p.rates.monthly * 0.045, 'contributions for that share of the period');
  s.set('2027-01-16T10:00:00');
  const next = await s.pay.post('/api/hris/payroll-runs', { periodStart: '2027-01-01', periodEnd: '2027-01-15' });
  assert.equal(slipOf(next, e.id), undefined);
});

test('the last day of service: the rules, in both payroll systems', () => {
  const [from, to] = ['2026-12-16', '2026-12-31'];
  assert.equal(lastServiceDay({ status: 'Active' }, from, to), to);
  assert.equal(lastServiceDay({ status: 'Inactive', separationDate: '2026-12-18' }, from, to), '2026-12-18');
  assert.equal(lastServiceDay({ status: 'Active', separationDate: '2025-06-30' }, from, to), to, 'came back: in service for all of it');
  assert.equal(leavesEarly('2027-01-29', '2027-01-31', [1, 2, 3, 4, 5]), false, 'only a weekend is left: the whole period');
  assert.equal(leavesEarly('2027-01-28', '2027-01-31', [1, 2, 3, 4, 5]), true);
  const settings = { ...structuredClone(DEFAULT_SETTINGS), payFrequency: 'semi-monthly', contributions: {} };
  const employee = { id: 'e', employeeNo: 'E', firstName: 'A', lastName: 'B', status: 'Inactive', separationDate: '2026-12-18', payType: 'monthly', rate: 26100, hireDate: '2020-01-01', schedule: settings.schedule };
  const entries = workDays(from, '2026-12-18').map((date) => ({ employeeId: 'e', date, type: 'work', timeIn: '08:00', timeOut: '17:00' }));
  const args = { employee, entries, periodStart: from, periodEnd: to, settings };
  const p = computePayslip(args);
  assert.deepEqual([p.attendance.scheduledDays, p.attendance.absentDays, p.earnings.basicPay], [3, 0, Math.round(p.rates.daily * 3 * 100) / 100]);
  // RATA: in the last run of one who leaves before the month's end, for the days worked.
  const rata = (last) => computeGovPayslip({ ...args, settings: { ...settings, gov: {} }, employee: { ...employee, salaryGrade: 24, step: 1, rataRepresentation: 5000, rataTransportation: 5000, separationDate: last }, periodStart: '2026-12-01', periodEnd: '2026-12-15', entries: workDays('2026-12-01', last).map((date) => ({ employeeId: 'e', date, type: 'work', timeIn: '08:00', timeOut: '17:00' })) }).earnings;
  assert.equal(rata('2026-12-10').rataDays, 8);
  assert.ok(rata('2026-12-10').representation > 0);
});

test('a run made before the period ends: days still to come are paid, not absences; finalizing it needs a reason, which stays on the run and in the audit trail', async () => {
  const s = await school('2026-12-22T10:00:00');
  const e = await s.employee({ firstName: 'Early', lastName: 'Run' });
  const daily = await s.employee({ firstName: 'Dan', lastName: 'Daily', appointment: 'Job Order', employmentStatus: 'Job Order', salaryGrade: null, step: null, payType: 'daily', rate: 700 });
  s.dtr(e, '2026-12-16', '2026-12-21', ['2026-12-17']);
  s.dtr(daily, '2026-12-16', '2026-12-21');
  const run = await s.run();
  const p = slipOf(run, e.id);
  assert.deepEqual([p.attendance.scheduledDays, p.attendance.daysPresent, p.attendance.absentDays, p.attendance.daysAhead], [12, 3, 1, 8]);
  assert.equal(p.earnings.absenceDeduction, p.rates.daily, 'only the absence already past');
  assert.equal(slipOf(run, daily.id).earnings.basicPay, 2800, 'daily-paid: the days worked only');
  await assert.rejects(s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, {}), /The period ends on Dec 31, 2026: finalize it after that day.*give the reason/);
  assert.equal(s.data.payrollRuns[0].status, 'draft');
  const done = await s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, { reason: 'Released before the holidays' });
  assert.deepEqual([done.status, done.finalizedEarly], ['finalized', { on: '2026-12-22', reason: 'Released before the holidays' }]);
  const row = s.env.api.audit.entries().find((x) => x.action === 'Finalized a payroll run before its period ended');
  assert.match(row.detail, /Reason: Released before the holidays/);
});

test('once the period has ended, a day with no record is an absence again, and no reason is asked', async () => {
  const s = await school('2026-12-22T10:00:00');
  const e = await s.employee({ firstName: 'Early', lastName: 'Run' });
  s.dtr(e, '2026-12-16', '2026-12-29');
  const run = await s.run();
  s.set('2027-01-04T10:00:00');
  const done = await s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, {});
  assert.deepEqual([slipOf(done, e.id).attendance.absentDays, slipOf(done, e.id).attendance.daysAhead, done.finalizedEarly], [2, 0, undefined]);
});

test('a promotion from January: confirmed from its date, and December\'s payroll made after it still pays December\'s salary', async () => {
  const s = await school('2026-12-01T10:00:00');
  await s.hr.put('/api/hris/appointment-papers/settings', { signatories: { appointingOfficer: { name: 'Dr. Rosa Bautista', title: 'University President' }, hrmo: { name: 'Hana Reyes', title: 'HRMO III' } }, place: 'Pili' });
  const eli = await s.employee({ firstName: 'Eli', lastName: 'Cruz' });
  const same = await s.employee({ firstName: 'Same', lastName: 'Grade' });
  const me = await s.account(eli, 'staff', 'eli');
  for (const e of [eli, same]) s.dtr(e, '2026-12-16', '2027-01-15');
  const item = await s.hr.post('/api/hris/plantilla', { itemNo: 'ADAS3-001', positionTitle: 'Administrative Assistant III', salaryGrade: 15, office: 'Accounting Office', fundCluster: '01' });
  const o = await s.hr.post('/api/hris/recruitment/openings', { title: 'Administrative Assistant III', plantillaItemId: item.id, salaryGrade: 15, office: 'Accounting Office', education: 'x', training: 'None required', experience: 'None required', eligibility: 'CS', vacancies: 1, closingDate: '2026-12-10', audience: 'all', status: 'open' });
  const app = await me.post(`/api/hris/jobs/${o.id}/apply`, { note: '' });
  await s.hr.put(`/api/hris/recruitment/applications/${app.id}`, { stage: 'selected', note: 'ok' });
  s.set('2026-12-18T10:00:00');
  const v = await s.hr.get(`/api/hris/recruitment/applications/${app.id}/appointment`);
  const appt = await s.hr.post(`/api/hris/recruitment/applications/${app.id}/appointment`, { ...v.draft, status: 'Permanent', effectiveDate: '2027-01-04' });
  await s.hr.post(`/api/hris/appointments/${appt.id}/issue`, { kinds: ['appointment'] });
  await assert.rejects(s.hr.post(`/api/hris/appointments/${appt.id}/confirm`, {}), /takes effect on 4 January 2027\. Confirm it on or after that day/);
  s.set('2027-01-04T10:00:00');
  await s.hr.post(`/api/hris/appointments/${appt.id}/confirm`, {});
  assert.equal(s.record(eli).salaryGrade, 15);
  const december = await s.run();
  assert.equal(slipOf(december, eli.id).grossPay, slipOf(december, same.id).grossPay);
  assert.equal(slipOf(december, eli.id).employee.position, 'Clerk');
  s.set('2027-01-16T10:00:00');
  const january = await s.pay.post('/api/hris/payroll-runs', { periodStart: '2027-01-01', periodEnd: '2027-01-15' });
  assert.equal(slipOf(january, eli.id).employee.salaryGrade, 15);
  assert.ok(slipOf(january, eli.id).grossPay > slipOf(january, same.id).grossPay);
});

test('a time correction on the HR dashboard shows its times, and is refused when the employee has changed them since', async () => {
  const s = await school();
  const me = await s.account(await s.employee({ firstName: 'Mer', lastName: 'Fee' }), 'staff', 'mer');
  const r = await me.post('/api/hris/me/requests', { kind: 'merf', date: '2026-12-21', entries: { timeIn: '08:00', timeOut: '17:00' }, reason: 'forgot' });
  const seen = (await s.hr.get('/api/hris/dashboard')).work.requests.find((x) => x.id === r.id);
  assert.deepEqual([seen.missing, seen.entries], [['timeIn', 'timeOut'], { timeIn: '08:00', timeOut: '17:00' }]);
  await s.hr.post(`/api/hris/requests/${r.id}/return`, { note: 'The guard\'s log shows 13:00' });
  await me.post(`/api/hris/me/requests/${r.id}/resubmit`, { entries: { timeIn: '06:00', timeOut: '21:00' }, reason: 'forgot' });
  const expect = (entries) => ({ expect: { status: 'pending', startDate: seen.startDate, endDate: seen.endDate, days: seen.days, entries } });
  await assert.rejects(s.hr.post(`/api/hris/requests/${r.id}/approve`, expect(seen.entries)), (err) => err.status === 409 && /it is now for time in 06:00 and time out 21:00/.test(err.message));
  assert.equal(s.data.timeEntries.length, 0);
  await s.hr.post(`/api/hris/requests/${r.id}/approve`, expect({ timeIn: '06:00', timeOut: '21:00' }));
  assert.equal(s.data.timeEntries[0].timeIn, '06:00');
  await assert.rejects(s.pay.post(`/api/hris/requests/${r.id}/approve`, {}), status(403));
});

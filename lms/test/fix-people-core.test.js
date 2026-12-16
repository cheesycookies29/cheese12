// People core rules: nobody unlinks their own record to edit it, a parent shared by two campuses is
// managed only by someone who covers both, holidays are not absences, a regular payroll run is one
// whole pay period, an employee record with history is separated and archived (never deleted), and a
// restore keeps a copy of what it replaces, with a sealed entry in the audit trail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, seed } from './support.js';
import { openDb } from '../server/db.js';
import { regularHolidays } from '../shared/holidays.js';
import { workDates } from '../shared/leave.js';
import { computePayslip, DEFAULT_SETTINGS } from '../shared/calc.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

// An admin, a second campus, an HR officer linked to her own employee record, and a way to add employees.
async function hrisSchool(opts = {}) {
  const env = setup({ today: '2026-12-16', ...opts });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const main = (await admin.get('/api/admin/campuses'))[0];
  const other = await admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const newEmployee = (client, extra = {}) => client.post('/api/hris/employees', {
    firstName: 'Nora', lastName: 'Staff', gender: 'Female', hireDate: '2025-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar', ...extra,
  });
  const hrEmp = await newEmployee(admin, { firstName: 'Hana', lastName: 'Reyes' });
  await admin.post(`/api/hris/employees/${hrEmp.id}/account`, { role: 'hr', username: 'hana', password: PW, mustChangePassword: false });
  const hr = await signIn('hana');
  const userOf = (username) => env.db.data.users.find((u) => u.username === username);
  return { env, admin, hr, main, other, signIn, newEmployee, hrEmp, userOf };
}

test('an HR officer cannot unlink, relink or change their own sign-in account to get around the own-record rule', async () => {
  const s = await hrisSchool();
  // The rule itself: no edits on their own record.
  await assert.rejects(s.hr.put(`/api/hris/employees/${s.hrEmp.id}`, { step: 8 }), status(403));
  // Unlinking their own account is refused, and the link stays.
  await assert.rejects(s.hr.del(`/api/hris/employees/${s.hrEmp.id}/account`), status(403));
  assert.equal(s.userOf('hana').employeeId, s.hrEmp.id);
  await assert.rejects(s.hr.put(`/api/hris/employees/${s.hrEmp.id}`, { rate: 99999 }), status(403));
  // Nor can they change their own account through the employee screen.
  await assert.rejects(s.hr.put(`/api/hris/employees/${s.hrEmp.id}/account`, { password: 'another-pass-123' }), status(403));
  // Their own account is never offered for linking, and linking it is refused.
  const other = await s.newEmployee(s.admin, { firstName: 'Olga', lastName: 'Other' });
  assert.ok(!(await s.hr.get('/api/hris/accounts/linkable')).some((u) => u.username === 'hana'));
  // A second HR officer may unlink Hana's account; Hana cannot then link it again herself.
  const hr2Emp = await s.newEmployee(s.admin, { firstName: 'Hugo', lastName: 'Second' });
  await s.admin.post(`/api/hris/employees/${hr2Emp.id}/account`, { role: 'hr', username: 'hugo', password: PW, mustChangePassword: false });
  const hugo = await s.signIn('hugo');
  await hugo.del(`/api/hris/employees/${s.hrEmp.id}/account`);
  assert.equal(s.userOf('hana').employeeId, null);
  await assert.rejects(s.hr.post(`/api/hris/employees/${other.id}/account`, { userId: s.userOf('hana').id }), status(403));
  await assert.rejects(s.hr.post(`/api/hris/employees/${s.hrEmp.id}/account`, { userId: s.userOf('hana').id }), status(403));
  // Another officer links it back; an administrator may always.
  await hugo.post(`/api/hris/employees/${s.hrEmp.id}/account`, { userId: s.userOf('hana').id });
  assert.equal(s.userOf('hana').employeeId, s.hrEmp.id);
});

test('a parent linked to students at two campuses is changed only by someone who covers both; others see their own campus\'s child only', async () => {
  const env = setup();
  const f = await seed(env);
  const main = (await f.admin.get('/api/admin/campuses'))[0];
  const north = await f.admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  const kidNorth = await f.admin.post('/api/admin/users', { role: 'student', username: 'northkid', name: 'North Kid', password: PW, mustChangePassword: false, programId: f.program.id, campusIds: [north.id] });
  await f.admin.post('/api/admin/users', { role: 'registrar', username: 'regnorth', name: 'Reg North', password: PW, mustChangePassword: false, campusIds: [north.id] });
  await f.admin.post('/api/admin/users', { role: 'registrar', username: 'regboth', name: 'Reg Both', password: PW, mustChangePassword: false, campusIds: [main.id, north.id] });
  const parent = await f.admin.post('/api/admin/guardians', { name: 'Pia Parent', username: 'pia', password: PW, mustChangePassword: false, studentId: f.students.s1.id, relationship: 'Mother' });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const regNorth = await signIn('regnorth');
  const regBoth = await signIn('regboth');
  // A registrar of both campuses links the parent to a North student too (a family with children at two campuses).
  const link = await regBoth.post('/api/admin/guardian-links', { guardianId: parent.id, studentId: kidNorth.id, relationship: 'Mother' });
  const seen = await regNorth.get(`/api/admin/guardians/${parent.id}`);
  assert.deepEqual(seen.children.map((c) => c.student.name), ['North Kid'], 'the Main Campus child is not shown');
  assert.equal(seen.otherCampusChildren, 1);
  assert.equal(seen.manageable, false);
  assert.ok(!JSON.stringify(seen).includes(f.students.s1.id));
  // The account itself: no password reset, edit or delete from one campus.
  await assert.rejects(regNorth.post(`/api/admin/users/${parent.id}/reset-password`, { password: 'takeover12345' }), status(403));
  await assert.rejects(regNorth.put(`/api/admin/users/${parent.id}`, { name: 'Pia Parent', username: 'pia', email: 'x@example.com' }), status(403));
  await assert.rejects(regNorth.del(`/api/admin/users/${parent.id}`), status(403));
  assert.ok(env.db.data.users.some((u) => u.id === parent.id && u.status === 'active'));
  // A registrar of both campuses, or an administrator, may.
  assert.equal((await regBoth.get(`/api/admin/guardians/${parent.id}`)).manageable, true);
  await regBoth.post(`/api/admin/users/${parent.id}/reset-password`, { password: 'newpass12345' });
  await f.admin.post(`/api/admin/users/${parent.id}/reset-password`, { password: 'newpass67890' });
  // The North registrar still unlinks their own student; then the parent is Main Campus only.
  await regNorth.del(`/api/admin/guardian-links/${link.id}`);
  await assert.rejects(regNorth.get(`/api/admin/guardians/${parent.id}`), status(404));
});

test('holidays on the HR settings list are not absences in payroll and are not counted as leave', async () => {
  const s = await hrisSchool();
  const emp = await s.newEmployee(s.admin, { firstName: 'Gina', lastName: 'Gov', salaryGrade: 11, step: 1, appointment: 'Permanent', hireDate: '2026-01-05' });
  // Works every working day of Dec 16-31 except the holidays (24, 25, 30 and 31 December).
  const off = ['2026-12-24', '2026-12-25', '2026-12-30', '2026-12-31'];
  const days = workDates(emp, s.env.db.data.hrSettings, '2026-12-16', '2026-12-31').filter((d) => !off.includes(d));
  for (const date of days) await s.admin.post('/api/hris/time-entries', { employeeId: emp.id, date, type: 'work', timeIn: '08:00', timeOut: '17:00' });
  const before = (await s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-12-16', periodEnd: '2026-12-31' })).payslips.find((p) => p.employeeId === emp.id);
  assert.equal(before.attendance.absentDays, 4, 'with no holiday list, the four days are absences');
  // HR loads the year's regular holidays (Christmas Day and Rizal Day) and adds the two special days.
  const staffEmp = await s.newEmployee(s.admin, { firstName: 'Sam', lastName: 'Staff' });
  await s.admin.post(`/api/hris/employees/${staffEmp.id}/account`, { role: 'staff', username: 'sam', password: PW, mustChangePassword: false });
  await assert.rejects((await s.signIn('sam')).post('/api/hris/holidays/regular', { year: 2026 }), status(403), 'HR settings permission is needed');
  const loaded = await s.admin.post('/api/hris/holidays/regular', { year: 2026 });
  assert.equal(loaded.added, regularHolidays(2026).length);
  assert.equal((await s.admin.post('/api/hris/holidays/regular', { year: 2026 })).added, 0, 'loading again adds nothing');
  await s.admin.post('/api/hris/holidays', { date: '2026-12-24', name: 'Christmas Eve', type: 'special' });
  const lastDay = await s.admin.post('/api/hris/holidays', { date: '2026-12-31', name: 'Last Day of the Year', type: 'special' });
  assert.match(lastDay.warning, /Recompute the draft payroll run/);
  await assert.rejects(s.admin.post('/api/hris/holidays', { date: '2026-12-31', name: 'Again', type: 'special' }), /already on the list/);
  const run = (await s.env.db.data.payrollRuns)[0];
  const after = (await s.admin.post(`/api/hris/payroll-runs/${run.id}/recompute`, {})).payslips.find((p) => p.employeeId === emp.id);
  assert.equal(after.attendance.absentDays, 0);
  assert.equal(after.attendance.holidayDays, 4);
  assert.equal(after.earnings.absenceDeduction, 0);
  assert.equal(after.earnings.basicPay, after.earnings.basePay);
  assert.ok(after.earnings.pera > before.earnings.pera, 'PERA is not cut for holidays');
  // Leave over Christmas: only the working days are counted.
  const leave = await s.admin.post(`/api/hris/employees/${staffEmp.id}/leave-days`, { leaveTypeId: 'vl', startDate: '2026-12-21', endDate: '2026-12-29' });
  assert.equal(leave.recorded, 5, 'Dec 21, 22, 23, 28 and 29: not the 24th and 25th');
  // The settings view lists them for the leave form, and the dashboard expects nobody on a holiday.
  assert.ok((await s.hr.get('/api/hris/settings')).holidays.some((h) => h.date === '2026-12-25'));
});

test('a holiday for one campus applies to that campus only; the day counts work without the server too', async () => {
  const s = await hrisSchool();
  await s.admin.post('/api/hris/holidays', { date: '2026-12-21', name: 'Town fiesta', type: 'special', campusId: s.other.id });
  await assert.rejects(s.hr.post('/api/hris/holidays', { date: '2026-12-22', name: 'Not mine', type: 'special', campusId: s.other.id }), status(403));
  assert.ok(!(await s.hr.get('/api/hris/settings')).holidays.some((h) => h.date === '2026-12-21'), 'the main campus has no fiesta');
  const emp = { id: 'e1', employeeNo: 'E1', firstName: 'A', lastName: 'B', payType: 'monthly', rate: 30000, hireDate: '2020-01-01' };
  const settings = { ...DEFAULT_SETTINGS };
  assert.equal(workDates(emp, settings, '2026-12-21', '2026-12-25', ['2026-12-24', '2026-12-25']).length, 3);
  // Private payroll: a holiday with no record is not an absence, and work on it is never late.
  const entries = [{ employeeId: 'e1', date: '2026-12-23', type: 'work', timeIn: '10:00', timeOut: '12:00' }];
  const slip = computePayslip({ employee: emp, entries, periodStart: '2026-12-21', periodEnd: '2026-12-23', settings, holidays: [{ date: '2026-12-21', name: 'Fiesta' }, { date: '2026-12-22', name: 'Holiday' }, { date: '2026-12-23', name: 'Holiday' }] });
  assert.equal(slip.attendance.absentDays, 0);
  assert.equal(slip.attendance.holidayDays, 2);
  assert.equal(slip.attendance.lateMinutes + slip.attendance.undertimeMinutes, 0);
  assert.equal(slip.earnings.absenceDeduction + slip.earnings.tardinessDeduction, 0);
});

test('a regular payroll run covers exactly one pay period, so a split period is not paid twice', async () => {
  const s = await hrisSchool();
  await s.newEmployee(s.admin, { firstName: 'Bea', lastName: 'Bautista' });
  await assert.rejects(s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-16', periodEnd: '2026-11-20' }), /16th to the end of the month: for this start date, 2026-11-16 to 2026-11-30/);
  await assert.rejects(s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-21', periodEnd: '2026-11-30' }), /2026-11-16 to 2026-11-30/);
  await assert.rejects(s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-01', periodEnd: '2026-11-30' }), /semi-monthly/, 'a whole month under semi-monthly pay');
  const run = await s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-16', periodEnd: '2026-11-30' });
  assert.equal(run.status, 'draft');
  // Monthly pay: the whole month only.
  await s.admin.del(`/api/hris/payroll-runs/${run.id}`);
  await s.admin.put('/api/hris/payroll-config', { ...(await s.admin.get('/api/hris/settings')), payFrequency: 'monthly' });
  await assert.rejects(s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-01', periodEnd: '2026-11-15' }), /a whole month/);
  await s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-01', periodEnd: '2026-11-30' });
});

test('an employee record with history is separated and archived, never deleted; only a record made in error is deleted, by name in the audit trail', async () => {
  const s = await hrisSchool();
  const emp = await s.newEmployee(s.admin, { firstName: 'Maria', lastName: 'Santos' });
  await s.admin.post(`/api/hris/employees/${emp.id}/account`, { role: 'staff', username: 'maria', password: PW, mustChangePassword: false });
  await s.hr.post('/api/hris/time-entries', { employeeId: emp.id, date: '2026-12-15', type: 'work', timeIn: '08:00', timeOut: '17:00' });
  const view = await s.hr.get(`/api/hris/employees/${emp.id}`);
  assert.deepEqual(view.history, ['attendance (DTR)']);
  // Delete is refused, for HR and an administrator alike; nothing is removed.
  await assert.rejects(s.hr.del(`/api/hris/employees/${emp.id}`), /Separate and archive/);
  await assert.rejects(s.admin.del(`/api/hris/employees/${emp.id}`), /Separate and archive/);
  assert.equal(s.env.db.data.timeEntries.filter((e) => e.employeeId === emp.id).length, 1);
  // Nobody separates or deletes their own record.
  await assert.rejects(s.hr.post(`/api/hris/employees/${s.hrEmp.id}/separate`, { reason: 'Resigned' }), status(403));
  await assert.rejects(s.hr.del(`/api/hris/employees/${s.hrEmp.id}`), status(403));
  // Separate and archive: Inactive, the date and reason kept, everything else kept, the account disabled.
  await assert.rejects(s.hr.post(`/api/hris/employees/${emp.id}/separate`, { separationDate: '2026-12-20', reason: 'Resigned' }), /future/);
  await assert.rejects(s.hr.post(`/api/hris/employees/${emp.id}/separate`, { separationDate: '2026-12-15' }), /reason/);
  const maria = await s.signIn('maria');
  const out = await s.hr.post(`/api/hris/employees/${emp.id}/separate`, { separationDate: '2026-12-15', reason: 'Resigned' });
  assert.equal(out.status, 'Inactive');
  assert.equal(out.separationDate, '2026-12-15');
  assert.equal(out.archivedBy, 'Hana Reyes');
  assert.equal(s.userOf('maria').status, 'disabled');
  await assert.rejects(maria.get('/api/hris/me/profile'), (e) => e.status === 401 || e.status === 403);
  assert.ok(s.env.db.data.employees.some((e) => e.id === emp.id));
  assert.equal(s.env.db.data.timeEntries.filter((e) => e.employeeId === emp.id).length, 1);
  assert.equal(s.userOf('maria').employeeId, emp.id, 'the account stays linked to the kept record');
  await assert.rejects(s.hr.post(`/api/hris/employees/${emp.id}/separate`, { reason: 'Again' }), /already separated/);
  // A record made in error, with nothing attached: deleted, and named in the audit trail.
  const typo = await s.newEmployee(s.hr, { firstName: 'Typo', lastName: 'Dupe' });
  assert.deepEqual((await s.hr.get(`/api/hris/employees/${typo.id}`)).history, []);
  await s.hr.del(`/api/hris/employees/${typo.id}`);
  assert.ok(!s.env.db.data.employees.some((e) => e.id === typo.id));
  const trail = await s.admin.get('/api/system/audit?source=trail&system=people');
  const deleted = trail.entries.find((e) => e.action === 'Deleted an employee record made in error');
  assert.match(deleted.target, /Dupe, Typo/);
  const separated = trail.entries.find((e) => e.action === 'Separated and archived an employee record');
  assert.match(separated.target, /Santos, Maria/);
  assert.match(separated.detail, /Resigned/);
});

test('a restore keeps a copy of the data it replaces, records both fingerprints, and never takes the page-leave log switch from the file; downloads are recorded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-restore-'));
  try {
    const env = setup({ db: openDb(path.join(dir, 'db.json')) });
    const f = await seed(env);
    const backup = await f.admin.get('/api/admin/backup');
    const trailAfterDownload = await f.admin.get('/api/system/audit?source=trail&system=admin');
    const download = trailAfterDownload.entries.find((e) => e.action === 'Downloaded a full backup of the data');
    assert.ok(download, 'the download is in the audit trail');
    const downloadedSha = download.detail.match(/SHA-256 ([0-9a-f]{64})/)[1];
    // Someone edits the file: switches the page-leave log on with no DPO approval, and adds a course.
    const edited = structuredClone(backup);
    edited.settings.examIntegrity = { pageLeaveLog: true, dpoReference: '', dpoName: '', retentionDays: 730 };
    edited.courses.push({ ...edited.courses[0], id: 'added-in-file', code: 'ADDED' });
    const r = await f.admin.post('/api/admin/restore', edited);
    assert.match(r.keptCopy, /^backups\/db-before-restore-.*\.json$/);
    const copy = JSON.parse(fs.readFileSync(path.join(dir, r.keptCopy), 'utf8'));
    assert.ok(!copy.courses.some((c) => c.id === 'added-in-file'), 'the copy is the data before the restore');
    assert.equal(env.db.data.settings.examIntegrity.pageLeaveLog, false, 'the switch stays as it was on the server');
    assert.ok(env.db.data.courses.some((c) => c.id === 'added-in-file'));
    const trail = await f.admin.get('/api/system/audit?source=trail&system=admin');
    const entry = trail.entries.find((e) => e.action === 'Restored a backup: all data replaced');
    assert.ok(entry, 'the restore has its own entry in the sealed trail');
    const sha = entry.changes.find((c) => c.field === 'Data (SHA-256)');
    assert.equal(sha.from, downloadedSha, 'the outgoing data is the data that was downloaded');
    assert.notEqual(sha.to, downloadedSha, 'the restored file was changed after the download');
    assert.match(entry.detail, /kept as backups\/db-before-restore-/);
    assert.ok(entry.changes.some((c) => c.field === 'Other collections changed' && /courses/.test(c.to)));
    assert.ok(!trail.entries.some((e) => e.action === 'Added · restore'), 'no second, nameless entry');
    // The unchanged file restores with the same fingerprint as its download.
    const again = await f.admin.post('/api/admin/restore', backup);
    assert.equal(again.sha256, downloadedSha);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

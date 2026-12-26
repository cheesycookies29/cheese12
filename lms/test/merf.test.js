// The MERF in ATLAS People (HRIS request PL-040): a request for missing time entries, filed by the employee
// and approved into the DTR with a trail; the lunch break as four entries a day (an HR setting, off by
// default), with late and undertime from the actual break and payroll in both modes; and PL-041's
// alternative to auto-approval: reminders and escalation, sent once each, across a restart, and never
// an approval. Also: return and disapprove, who sees what, the Settings center, the number series and
// the demo school.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { createApi } from '../server/api.js';
import { mergeHrSettings } from '../server/hris.js';
import { computeEntry, computePayslip, scheduleFor } from '../shared/calc.js';
import { computeGovPayslip } from '../shared/gov-pay.js';
import { statusLabel } from '../shared/leave.js';
import { entryFields, merfWindowStart, entryOrderProblem, waitingOf } from '../shared/merf.js';

const PW = 'password123';
const DAY = 86400000;
const status = (code, re = null) => (err) => err.status === code && (!re || re.test(err.message));

// 30 November 2026, a Monday, 10:00: the current pay period is Nov 16 to 30, the previous Nov 1 to 15.
async function school({ at = '2026-11-30T10:00:00' } = {}) {
  let now = Date.parse(at);
  const clockFn = () => new Date(now);
  const env = setup({ clock: clockFn, options: { rateLimits: 'off' } });
  const clock = { add: (ms) => (now += ms), days: (n) => (now += n * DAY), set: (local) => (now = Date.parse(local)), fn: clockFn };
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const main = (await admin.get('/api/admin/campuses'))[0];
  const other = await admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const employee = (extra = {}) => admin.post('/api/hris/employees', { firstName: 'Nora', lastName: 'Staff', gender: 'Female', hireDate: '2025-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar', ...extra });
  const account = async (emp, role, username) => {
    await admin.post(`/api/hris/employees/${emp.id}/account`, { role, username, password: PW, mustChangePassword: false });
    return signIn(username);
  };
  const hrEmp = await employee({ firstName: 'Hana', lastName: 'Reyes', position: 'HRMO III', department: 'Human Resources' });
  const hr = await account(hrEmp, 'hr', 'hana');
  const noraEmp = await employee();
  const nora = await account(noraEmp, 'staff', 'nora');
  const benEmp = await employee({ firstName: 'Ben', lastName: 'Cruz' });
  const ben = await account(benEmp, 'staff', 'ben');
  // HR at the other campus: made here, then moved there (the account follows).
  const nilsEmp = await employee({ firstName: 'Nils', lastName: 'North' });
  await admin.post(`/api/hris/employees/${nilsEmp.id}/account`, { role: 'hr', username: 'nils', password: PW, mustChangePassword: false });
  await admin.put(`/api/hris/employees/${nilsEmp.id}`, { campusId: other.id });
  const nils = await signIn('nils');
  const data = env.db.data;
  const user = (username) => data.users.find((u) => u.username === username);
  const bell = (username, kind = null) => data.notifications.filter((n) => n.userId === user(username).id && (!kind || n.kind === kind));
  // HR records a day in Nora's DTR.
  const dtr = (date, times, emp = noraEmp) => hr.post('/api/hris/time-entries', { employeeId: emp.id, date, type: 'work', ...times });
  const dayOf = (date, emp = noraEmp) => data.timeEntries.find((e) => e.employeeId === emp.id && e.date === date);
  const file = (c, body) => c.post('/api/hris/me/requests', { kind: 'merf', reason: 'Forgot to punch: I was at the faculty meeting.', ...body });
  const sweep = () => env.api.requestReminders.sweep();
  const trail = (re) => env.api.audit.entries().filter((e) => re.test(e.action));
  return { env, clock, admin, main, other, hr, nora, ben, nils, hrEmp, noraEmp, benEmp, data, user, bell, dtr, dayOf, file, sweep, trail, signIn };
}

test('filing a MERF: the day, the window, one per day, never a paid day, only the entries of the DTR mode', async () => {
  const s = await school();
  const e24 = await s.dtr('2026-11-24', { timeIn: '08:00', timeOut: '17:00' });
  const filing = (body) => s.file(s.nora, body);
  await assert.rejects(filing({ date: '2026-12-01', entries: { timeIn: '08:00' } }), /not a future day/);
  await assert.rejects(filing({ date: '2024-12-02', entries: { timeIn: '08:00' } }), /before your date hired/);
  await assert.rejects(filing({ date: '2026-10-30', entries: { timeIn: '08:00', timeOut: '17:00' } }), /filed for Nov 1, 2026 onward \(the current pay period and the previous one\)\. For an earlier day, ask HR/);
  // Two entries a day (the default): lunch out and in are not asked for.
  assert.deepEqual(entryFields(s.data.hrSettings).map(([k]) => k), ['timeIn', 'timeOut']);
  await assert.rejects(filing({ date: '2026-11-24', entries: { lunchIn: '13:00' } }), /Lunch in is not recorded here: the DTR has time in, time out/);
  await assert.rejects(filing({ date: '2026-11-24', entries: { timeIn: '08:05' } }), /Your DTR already has time in 08:00 on Nov 24, 2026\. A MERF is for missing entries; ask HR to correct a wrong one/);
  await assert.rejects(filing({ date: '2026-11-25', entries: {} }), /Tick at least one missing entry/);
  await assert.rejects(filing({ date: '2026-11-25', entries: { timeOut: '17:00' } }), /There is no time in on Nov 25, 2026 in your DTR: include the time in/);
  await assert.rejects(filing({ date: '2026-11-25', entries: { timeIn: '8am' } }), /Time in: give the time as HH:MM/);
  await assert.rejects(filing({ date: '2026-11-25', entries: { timeIn: '08:00' }, reason: '  ' }), /Say why the entries are missing/);
  await assert.rejects(filing({ date: '2026-11-30', entries: { timeIn: '11:00' } }), /Time in \(11:00\) is later than now/);
  const m = await filing({ date: '2026-11-25', entries: { timeIn: '08:00', timeOut: '17:00' } });
  assert.deepEqual([m.status, m.no, m.kind, m.typeName, m.missing, m.date], ['pending', 'MERF2026-0001', 'merf', 'Missing time entries (MERF)', ['timeIn', 'timeOut'], '2026-11-25']);
  // One per day: a pending MERF for the same day blocks another.
  await assert.rejects(filing({ date: '2026-11-25', entries: { timeIn: '08:00', timeOut: '17:00' } }), /You already have a MERF waiting for approval for Nov 25, 2026 \(MERF2026-0001\)\. Withdraw it first/);
  // A MERF never clashes with leave: a leave request for another day is filed as usual.
  await s.nora.post('/api/hris/me/requests', { kind: 'leave', leaveTypeId: 'vl', startDate: '2026-12-07', endDate: '2026-12-07' });
  // A leave day has no time entries.
  await s.hr.post('/api/hris/time-entries', { employeeId: s.noraEmp.id, date: '2026-11-23', type: 'leave', leaveTypeId: 'sl' });
  await assert.rejects(filing({ date: '2026-11-23', entries: { timeIn: '08:00' } }), /Nov 23, 2026 is recorded as leave in your DTR/);
  // A day in a finalized payroll run: refused, with HR's adjustment as the way.
  const run = await s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-01', periodEnd: '2026-11-15' });
  await s.admin.post(`/api/hris/payroll-runs/${run.id}/finalize`);
  await assert.rejects(filing({ date: '2026-11-10', entries: { timeIn: '08:00', timeOut: '17:00' } }), /Payroll for Nov 1, 2026 to Nov 15, 2026 is already finalized, so a MERF can no longer change Nov 10, 2026\. Ask HR for an adjustment/);
  // The window is HR's: 0 pay periods back is the current one only.
  await s.hr.put('/api/hris/settings', { merfPeriodsBack: 0 });
  await assert.rejects(filing({ date: '2026-11-13', entries: { timeIn: '08:00' } }), /filed for Nov 16, 2026 onward \(the current pay period\)/);
  assert.equal(merfWindowStart('2026-11-30', 'semi-monthly', 2), '2026-10-16');
  assert.equal(merfWindowStart('2026-11-30', 'monthly', 1), '2026-10-01');
  assert.equal(merfWindowStart('2027-01-04', 'semi-monthly', 1), '2026-12-16');
  // Four entries a day: lunch out and in can be asked for, in order.
  await s.hr.put('/api/hris/settings', { recordLunch: true, merfPeriodsBack: 1 });
  await s.hr.put(`/api/hris/time-entries/${e24.id}`, { date: '2026-11-24', type: 'work', timeIn: '08:00', lunchOut: '12:00', timeOut: '17:00' });
  await assert.rejects(filing({ date: '2026-11-24', entries: { lunchIn: '11:30' } }), /Lunch in \(11:30\) must be after lunch out \(12:00\)/);
  const lunch = await filing({ date: '2026-11-24', entries: { lunchIn: '13:00' } });
  assert.deepEqual([lunch.no, lunch.missing, lunch.entries], ['MERF2026-0002', ['lunchIn'], { lunchIn: '13:00' }]);
  // Back to two entries: a lunch MERF is refused again (it waits as it was).
  await s.hr.put('/api/hris/settings', { recordLunch: false });
  await assert.rejects(filing({ date: '2026-11-26', entries: { timeIn: '08:00', lunchOut: '12:00' } }), /Lunch out is not recorded here/);
  // Inactive employees file nothing.
  await s.admin.put(`/api/hris/employees/${s.noraEmp.id}`, { status: 'Inactive' });
  await assert.rejects(filing({ date: '2026-11-26', entries: { timeIn: '08:00' } }), /Inactive employees cannot file requests/);
});

test('approval writes the times into the DTR, and the day keeps the trail: MERF number, who and when; HR still edits the day', async () => {
  const s = await school();
  await s.hr.put('/api/hris/settings', { recordLunch: true });
  await s.dtr('2026-11-24', { timeIn: '08:00', lunchOut: '12:00', timeOut: '17:00' });
  const m = await s.file(s.nora, { date: '2026-11-24', entries: { lunchIn: '13:00' } });
  // The approvers hear of it (never the reason); the employee is not told of their own filing.
  const filed = s.bell('hana', 'request.filed');
  assert.equal(filed.length, 1);
  assert.equal(filed[0].title, 'Nora Staff asked for missing time entries on Nov 24, 2026');
  assert.equal(filed[0].body, 'MERF2026-0001 · Lunch in 13:00 · Waiting for your approval');
  assert.equal(s.bell('nora').length, 0);
  // HR sees it on the approvals screen, with the reason.
  const listed = (await s.hr.get('/api/hris/requests?status=pending')).find((r) => r.id === m.id);
  assert.deepEqual([listed.no, listed.reason, listed.employeeName, listed.waiting.days], ['MERF2026-0001', 'Forgot to punch: I was at the faculty meeting.', 'Staff, Nora', 0]);
  const a = await s.hr.post(`/api/hris/requests/${m.id}/approve`, { note: 'Checked the faculty room logbook.' });
  assert.deepEqual([a.status, a.decidedByName, a.decisionNote], ['approved', 'Hana Reyes', 'Checked the faculty room logbook.']);
  const day = s.dayOf('2026-11-24');
  assert.deepEqual([day.timeIn, day.lunchOut, day.lunchIn, day.timeOut], ['08:00', '12:00', '13:00', '17:00']);
  assert.equal(day.corrections.length, 1);
  const c = day.corrections[0];
  assert.deepEqual([c.no, c.requestId, c.newRecord, c.fields, c.approvedByName, c.filedByName], ['MERF2026-0001', m.id, false, [{ field: 'lunchIn', label: 'Lunch in', from: null, to: '13:00' }], 'Hana Reyes', 'Nora Staff']);
  assert.equal(c.approvedAt, new Date('2026-11-30T10:00:00').toISOString(), 'at the server\'s time');
  // The employee hears of it, and sees the mark in My attendance.
  const told = s.bell('nora', 'request.approved');
  assert.equal(told.length, 1);
  assert.equal(told[0].title, 'Hana Reyes approved your request for missing time entries on Nov 24, 2026');
  assert.match(told[0].body, /^MERF2026-0001 · Lunch in 13:00 · The times are in your attendance · Remarks: Checked/);
  const mine = (await s.nora.get('/api/hris/me/time-entries?from=2026-11-24&to=2026-11-24'))[0];
  assert.equal(mine.corrections[0].no, 'MERF2026-0001');
  assert.equal((await s.nora.get('/api/hris/me/requests')).find((r) => r.id === m.id).status, 'approved');
  // Every step is audited, with the MERF number.
  assert.deepEqual(s.trail(/^MERF /).map((e) => [e.action, e.target, e.actor]), [
    ['MERF filed', 'MERF2026-0001 · Nora Staff', 'Nora Staff'],
    ['MERF approved: the times are written into the DTR', 'MERF2026-0001 · Nora Staff', 'Hana Reyes'],
  ]);
  assert.match(s.trail(/^MERF approved/)[0].detail, /Nov 24, 2026: lunch in 13:00 · Remarks: Checked/);
  // A day with no record at all: approval makes it, marked as new.
  const whole = await s.file(s.nora, { date: '2026-11-25', entries: { timeIn: '07:55', lunchOut: '12:00', lunchIn: '12:58', timeOut: '17:02' } });
  await s.hr.post(`/api/hris/requests/${whole.id}/approve`, {});
  const d25 = s.dayOf('2026-11-25');
  assert.deepEqual([d25.type, d25.timeIn, d25.lunchOut, d25.lunchIn, d25.timeOut, d25.corrections[0].newRecord], ['work', '07:55', '12:00', '12:58', '17:02', true]);
  // HR still edits the DTR directly; the trail stays.
  const edited = await s.hr.put(`/api/hris/time-entries/${day.id}`, { date: '2026-11-24', type: 'work', timeIn: '08:00', lunchOut: '12:00', lunchIn: '13:10', timeOut: '17:00' });
  assert.deepEqual([edited.lunchIn, edited.corrections.length], ['13:10', 1]);
  // An edit without the lunch fields (a form without them) keeps them.
  await s.hr.put(`/api/hris/time-entries/${day.id}`, { date: '2026-11-24', type: 'work', timeIn: '08:00', timeOut: '17:00', otApproved: true });
  assert.deepEqual([s.dayOf('2026-11-24').lunchOut, s.dayOf('2026-11-24').lunchIn], ['12:00', '13:10']);
  // An approved MERF is not cancelled: its times are in the DTR, which HR corrects.
  await assert.rejects(s.hr.post(`/api/hris/requests/${m.id}/cancel`, {}), /MERF MERF2026-0001 is approved and its times are in the DTR\. To change them, edit the day under Attendance/);
  // The DTR changed after filing (HR recorded the entry): approval is refused, nothing written twice.
  await s.dtr('2026-11-26', { timeIn: '08:00', lunchOut: '12:00', timeOut: '17:00' });
  const late = await s.file(s.nora, { date: '2026-11-26', entries: { lunchIn: '13:00' } });
  await s.hr.put(`/api/hris/time-entries/${s.dayOf('2026-11-26').id}`, { date: '2026-11-26', type: 'work', timeIn: '08:00', lunchOut: '12:00', lunchIn: '12:55', timeOut: '17:00' });
  await assert.rejects(s.hr.post(`/api/hris/requests/${late.id}/approve`, {}), /Nora's DTR already has lunch in 12:55 on Nov 26, 2026\. A MERF is for missing entries \(it may have been corrected since\): return or disapprove this MERF/);
  assert.equal(s.data.requests.find((r) => r.id === late.id).status, 'pending');
  // A payroll finalized after filing: approval refused too.
  await s.dtr('2026-11-27', { timeIn: '08:00', lunchOut: '12:00', timeOut: '17:00' });
  const paid = await s.file(s.nora, { date: '2026-11-27', entries: { lunchIn: '13:00' } });
  const run = await s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-16', periodEnd: '2026-11-30' });
  // Those with almost no attendance in this test would be paid less than nothing: left out, as ATLAS asks.
  for (const p of run.payslips.filter((x) => x.netPay < 0)) await s.admin.put(`/api/hris/payroll-runs/${run.id}/payslips/${p.employeeId}`, { excluded: true, remarks: 'No pay in this period' });
  await s.admin.post(`/api/hris/payroll-runs/${run.id}/finalize`, { reason: 'Paid before the holiday' });
  await assert.rejects(s.hr.post(`/api/hris/requests/${paid.id}/approve`, {}), /already finalized: approving would change a paid day\. Disapprove or return this MERF, and correct the payroll with an adjustment/);
  assert.equal(s.dayOf('2026-11-27').lunchIn, null);
});

test('return with a note, correct and resubmit, disapprove, withdraw', async () => {
  const s = await school();
  const m = await s.file(s.nora, { date: '2026-11-26', entries: { timeIn: '08:00', timeOut: '17:00' } });
  await assert.rejects(s.hr.post(`/api/hris/requests/${m.id}/return`, { note: ' ' }), /Say what the employee should correct/);
  const r = await s.hr.post(`/api/hris/requests/${m.id}/return`, { note: 'The guard log shows 08:20.' });
  assert.deepEqual([r.status, r.decisionNote, r.returnedByName], ['returned', 'The guard log shows 08:20.', 'Hana Reyes']);
  const told = s.bell('nora', 'request.returned');
  assert.equal(told.length, 1);
  assert.equal(told[0].title, 'Hana Reyes returned your request for missing time entries on Nov 26, 2026');
  assert.match(told[0].body, /Correct it and resubmit, or withdraw it · Note: The guard log shows 08:20\./);
  // With the employee: not decided meanwhile, and no second MERF for that day.
  await assert.rejects(s.hr.post(`/api/hris/requests/${m.id}/approve`, {}), /with the employee \(returned\)/);
  await assert.rejects(s.hr.post(`/api/hris/requests/${m.id}/reject`, {}), /with the employee \(returned\)/);
  await assert.rejects(s.file(s.nora, { date: '2026-11-26', entries: { timeIn: '08:20', timeOut: '17:00' } }), /Your MERF MERF2026-0001 for Nov 26, 2026 was returned to you: correct and resubmit it, or withdraw it/);
  // Corrected and resubmitted: pending again; the approvers hear of it.
  await assert.rejects(s.nora.post(`/api/hris/me/requests/${m.id}/resubmit`, { entries: { timeIn: '08:20', lunchIn: '13:00' }, reason: 'x' }), /Lunch in is not recorded here/);
  const again = await s.nora.post(`/api/hris/me/requests/${m.id}/resubmit`, { entries: { timeIn: '08:20', timeOut: '17:00' }, reason: 'Corrected to the guard log.' });
  assert.deepEqual([again.status, again.entries.timeIn, again.reason, again.no], ['pending', '08:20', 'Corrected to the guard log.', 'MERF2026-0001']);
  assert.deepEqual(again.history.map((h) => h.action), ['filed', 'returned', 'resubmitted']);
  assert.deepEqual([again.history[1].note, again.decisionNote, again.decidedByName], ['The guard log shows 08:20.', '', ''], 'the note is kept in the history');
  assert.equal(s.bell('hana', 'request.resubmitted').length, 1);
  await assert.rejects(s.nora.post(`/api/hris/me/requests/${m.id}/resubmit`, { entries: { timeIn: '08:20' }, reason: 'x' }), /already waiting for approval/);
  // Disapprove: closed, nothing written into the DTR.
  const no = await s.hr.post(`/api/hris/requests/${m.id}/reject`, { note: 'You were on official travel that day.' });
  assert.deepEqual([no.status, statusLabel(no)], ['rejected', 'Disapproved']);
  assert.equal(s.dayOf('2026-11-26'), undefined);
  assert.equal(s.bell('nora', 'request.rejected')[0].title, 'Hana Reyes disapproved your request for missing time entries on Nov 26, 2026');
  // The day is free again: a new MERF can be filed for it.
  const next = await s.file(s.nora, { date: '2026-11-26', entries: { timeIn: '08:20', timeOut: '17:00' } });
  // Withdrawn while returned: no bell to the approvers (it was not waiting for them).
  await s.hr.post(`/api/hris/requests/${next.id}/return`, { note: 'Attach the logbook page.' });
  const filedBefore = s.bell('hana').length;
  const w = await s.nora.post(`/api/hris/me/requests/${next.id}/cancel`, {});
  assert.equal(w.status, 'cancelled');
  assert.equal(s.bell('hana').length, filedBefore);
  // Only a MERF is returned.
  const leave = await s.nora.post('/api/hris/me/requests', { kind: 'leave', leaveTypeId: 'vl', startDate: '2026-12-07', endDate: '2026-12-07' });
  await assert.rejects(s.hr.post(`/api/hris/requests/${leave.id}/return`, { note: 'x' }), /Only a MERF can be returned/);
  assert.deepEqual(s.trail(/^MERF /).map((e) => e.action), ['MERF filed', 'MERF returned to the employee', 'MERF corrected and resubmitted', 'MERF disapproved', 'MERF filed', 'MERF returned to the employee', 'MERF withdrawn by the employee']);
});

test('who sees what: the employee only their own; approvers only their campus; nobody approves their own', async () => {
  const s = await school();
  const m = await s.file(s.nora, { date: '2026-11-25', entries: { timeIn: '08:00', timeOut: '17:00' } });
  assert.deepEqual((await s.ben.get('/api/hris/me/requests')).map((r) => r.id), []);
  await assert.rejects(s.ben.post(`/api/hris/me/requests/${m.id}/resubmit`, { entries: { timeIn: '08:00' }, reason: 'x' }), status(404));
  await assert.rejects(s.ben.post(`/api/hris/me/requests/${m.id}/cancel`, {}), status(404));
  await assert.rejects(s.ben.get(`/api/hris/me/requests/${m.id}/attachment`), status(404));
  // Staff do not see the approvals screen, nor decide.
  await assert.rejects(s.nora.get('/api/hris/requests'), status(403));
  await assert.rejects(s.ben.post(`/api/hris/requests/${m.id}/approve`, {}), status(403));
  await assert.rejects(s.ben.post(`/api/hris/requests/${m.id}/return`, { note: 'x' }), status(403));
  // HR at another campus neither sees nor decides it (not told of it either).
  assert.deepEqual((await s.nils.get('/api/hris/requests')).filter((r) => r.kind === 'merf'), []);
  await assert.rejects(s.nils.post(`/api/hris/requests/${m.id}/approve`, {}), status(404));
  await assert.rejects(s.nils.post(`/api/hris/requests/${m.id}/return`, { note: 'x' }), status(404));
  assert.equal(s.bell('nils').length, 0);
  // An approver's own MERF is decided by someone else.
  const own = await s.file(s.hr, { date: '2026-11-25', entries: { timeIn: '08:00', timeOut: '17:00' } });
  await assert.rejects(s.hr.post(`/api/hris/requests/${own.id}/approve`, {}), status(403, /cannot approve your own/));
  await assert.rejects(s.hr.post(`/api/hris/requests/${own.id}/return`, { note: 'x' }), status(403));
  assert.equal((await s.admin.post(`/api/hris/requests/${own.id}/approve`, {})).status, 'approved');
  // An attachment follows the medical-certificate rules (PDF or a photo).
  await assert.rejects(s.file(s.nora, { date: '2026-11-26', entries: { timeIn: '08:00' }, attachment: { name: 'x.txt', data: Buffer.from('hello').toString('base64') } }), /Attach a PDF or a photo/);
  const pdf = Buffer.from('%PDF-1.4\n%demo\n').toString('base64');
  const withFile = await s.file(s.nora, { date: '2026-11-26', entries: { timeIn: '08:00' }, attachment: { name: 'Logbook.pdf', data: pdf } });
  assert.equal(withFile.attachment.name, 'Logbook.pdf');
  assert.equal((await s.nora.get(`/api/hris/me/requests/${withFile.id}/attachment`)).name, 'Logbook.pdf');
  assert.equal((await s.hr.get(`/api/hris/requests/${withFile.id}/attachment`)).name, 'Logbook.pdf');
});

test('reminders and escalation: once each, across a restart, for MERFs, leave and remote work; never an approval', async () => {
  const s = await school();
  const m = await s.file(s.nora, { date: '2026-11-27', entries: { timeIn: '08:00', timeOut: '17:00' } });
  const leave = await s.nora.post('/api/hris/me/requests', { kind: 'leave', leaveTypeId: 'vl', startDate: '2026-12-07', endDate: '2026-12-07', reason: 'Errand' });
  const remote = await s.ben.post('/api/hris/me/requests', { kind: 'remote', startDate: '2026-12-08', endDate: '2026-12-08' });
  const count = (kind) => s.bell('hana', kind).length;
  s.sweep();
  s.clock.days(2); // Dec 2: 2 days
  s.sweep();
  assert.equal(count('request.reminder'), 0);
  s.clock.days(1); // Dec 3: 3 days: the approvers are reminded, once
  s.sweep();
  assert.equal(count('request.reminder'), 3);
  const r = s.bell('hana', 'request.reminder').find((n) => /MERF/.test(n.title));
  assert.equal(r.title, 'Reminder: Nora Staff\'s request for missing time entries on Nov 27, 2026 (MERF2026-0001) has waited 3 days');
  assert.equal(r.body, 'MERF2026-0001 · Time in 08:00 and time out 17:00 · Waiting for your decision · Requests are never approved automatically');
  assert.ok(s.bell('hana', 'request.reminder').some((n) => n.title === 'Reminder: Nora Staff\'s request for 1 day of Vacation Leave has waited 3 days'));
  s.sweep();
  // A restart sends nothing again (what was sent is kept on the request).
  createApi(s.env.db, { clock: s.clock.fn, rateLimits: 'off' });
  assert.deepEqual([count('request.reminder'), count('request.escalated')], [3, 0]);
  const listed = (await s.hr.get('/api/hris/requests')).find((x) => x.id === m.id);
  assert.equal(listed.waiting.days, 3);
  assert.ok(listed.waiting.remindedAt && !listed.waiting.escalatedAt);
  // The employee does not see the reminders as theirs, but sees how long it waited.
  assert.equal((await s.nora.get('/api/hris/me/requests')).find((x) => x.id === m.id).waiting.days, 3);
  s.clock.days(2); // Dec 5: 5 days: the HR managers are told, once, and it shows Escalated
  s.sweep();
  assert.equal(count('request.escalated'), 3);
  const esc = s.bell('hana', 'request.escalated').find((n) => /MERF/.test(n.title));
  assert.equal(esc.title, 'Escalated: Nora Staff\'s request for missing time entries on Nov 27, 2026 (MERF2026-0001) has waited 5 days');
  assert.match(esc.body, /No approver has decided it\. See that it is decided: it is never approved automatically/);
  const api2 = createApi(s.env.db, { clock: s.clock.fn, rateLimits: 'off' });
  api2.requestReminders.sweep();
  s.sweep();
  assert.deepEqual([count('request.reminder'), count('request.escalated')], [3, 3]);
  assert.ok((await s.hr.get('/api/hris/requests')).find((x) => x.id === m.id).waiting.escalatedAt);
  // In the audit trail.
  assert.equal(s.trail(/^Request reminder sent to the approvers$/).length, 3);
  assert.equal(s.trail(/^Request escalated to the HR managers$/).length, 3);
  // Never approved automatically, however long it waits.
  s.clock.days(60);
  s.sweep();
  createApi(s.env.db, { clock: s.clock.fn, rateLimits: 'off' });
  for (const id of [m.id, leave.id, remote.id]) assert.equal(s.data.requests.find((x) => x.id === id).status, 'pending');
  assert.equal(s.dayOf('2026-11-27'), undefined);
  assert.equal(s.data.timeEntries.length, 0);
  assert.deepEqual([count('request.reminder'), count('request.escalated')], [3, 3]);
  assert.equal(waitingOf(s.data.requests.find((x) => x.id === m.id), '2027-02-03').days, 65);
});

test('reminders: both due at once (the HR managers get the escalation only); a resubmitted MERF waits anew; the days are HR\'s', async () => {
  const s = await school();
  await s.hr.put('/api/hris/settings', { requestReminders: { remindDays: 1, escalateDays: 2 } });
  const m = await s.file(s.nora, { date: '2026-11-27', entries: { timeIn: '08:00', timeOut: '17:00' } });
  s.clock.days(6);
  s.sweep();
  // Hana approves and is an HR manager: one bell, the escalation.
  assert.deepEqual([s.bell('hana', 'request.reminder').length, s.bell('hana', 'request.escalated').length], [0, 1]);
  const req = s.data.requests.find((x) => x.id === m.id);
  assert.ok(req.remindedAt && req.escalatedAt);
  // Returned and resubmitted: a new wait.
  await s.hr.post(`/api/hris/requests/${m.id}/return`, { note: 'Check the time out.' });
  s.sweep();
  assert.equal(s.bell('hana', 'request.escalated').length, 1, 'a returned request waits for the employee, not the approvers');
  await s.nora.post(`/api/hris/me/requests/${m.id}/resubmit`, { entries: { timeIn: '08:00', timeOut: '17:30' }, reason: 'Corrected.' });
  assert.deepEqual([req.remindedAt, req.escalatedAt], [null, null]);
  s.clock.days(1);
  s.sweep();
  assert.equal(s.bell('hana', 'request.reminder').length, 1, 'one day: the reminder');
  s.clock.days(1);
  s.sweep();
  assert.deepEqual([s.bell('hana', 'request.reminder').length, s.bell('hana', 'request.escalated').length], [1, 2]);
  // Without an HR manager at the campus, the administrators are told.
  await s.admin.put(`/api/hris/employees/${s.hrEmp.id}/account`, { status: 'disabled' });
  const other = await s.file(s.ben, { date: '2026-11-30', entries: { timeIn: '08:00' } });
  s.clock.days(3);
  s.sweep();
  assert.ok(s.bell('admin', 'request.escalated').some((n) => n.title.includes(other.no)));
});

test('four entries a day: late and undertime from the actual break, the fixed break otherwise; payroll in both modes', () => {
  const settings = mergeHrSettings({});
  const emp = { id: 'e1', employeeNo: 'E-1', firstName: 'Nora', lastName: 'Staff', payType: 'monthly', rate: 26100, hireDate: '2020-01-01', schedule: settings.schedule };
  const sched = scheduleFor(emp, settings);
  const day = (x, s = settings, sc = sched) => computeEntry({ date: '2026-11-24', type: 'work', ...x }, sc, s);
  const pick = (c) => [c.workedMinutes, c.lateMinutes, c.undertimeMinutes, c.overtimeMinutes, c.breakMinutes, c.actualBreak];
  // Two entries: the schedule's fixed hour.
  assert.deepEqual(pick(day({ timeIn: '08:00', timeOut: '17:00' })), [480, 0, 0, 0, 60, false]);
  // Four entries, an hour's lunch: the same.
  assert.deepEqual(pick(day({ timeIn: '08:00', lunchOut: '12:00', lunchIn: '13:00', timeOut: '17:00' })), [480, 0, 0, 0, 60, true]);
  // A long lunch: the half hour over counts as late (back late from lunch).
  const long = day({ timeIn: '08:00', lunchOut: '12:00', lunchIn: '13:30', timeOut: '17:00' });
  assert.deepEqual([...pick(long), long.lunchLateMinutes], [450, 30, 0, 0, 90, true, 30]);
  // Late in the morning and long at lunch: both.
  assert.deepEqual(pick(day({ timeIn: '08:10', lunchOut: '12:00', lunchIn: '13:20', timeOut: '17:00' })), [450, 30, 0, 0, 80, true]);
  // A short lunch earns nothing back: no overtime, no credit against late.
  assert.deepEqual(pick(day({ timeIn: '08:05', lunchOut: '12:00', lunchIn: '12:30', timeOut: '17:00' })), [505, 5, 0, 0, 30, true]);
  // Undertime: leaving early, with or without the lunch entries.
  assert.deepEqual(pick(day({ timeIn: '08:00', lunchOut: '12:00', lunchIn: '13:00', timeOut: '16:30' })), [450, 0, 30, 0, 60, true]);
  // One lunch entry missing (a MERF to file): the fixed break, as with two entries.
  assert.deepEqual(pick(day({ timeIn: '08:00', lunchOut: '12:00', timeOut: '17:00' })), [480, 0, 0, 0, 60, false]);
  assert.deepEqual(pick(day({ timeIn: '08:00', lunchIn: '13:30', timeOut: '17:00' })), [480, 0, 0, 0, 60, false]);
  // Lunch entries outside the day are not a break.
  assert.deepEqual(pick(day({ timeIn: '08:00', lunchOut: '07:00', lunchIn: '07:30', timeOut: '17:00' })), [480, 0, 0, 0, 60, false]);
  // The grace period is for the morning arrival only.
  const grace = { ...settings, gracePeriodMinutes: 15 };
  assert.deepEqual(pick(day({ timeIn: '08:10', lunchOut: '12:00', lunchIn: '13:20', timeOut: '17:00' }, grace)), [450, 20, 0, 0, 80, true]);
  // Flexible time: no late or undertime; worked hours use the actual break.
  const flex = scheduleFor({ ...emp, flexTime: true }, settings);
  assert.deepEqual(pick(day({ timeIn: '09:00', lunchOut: '12:00', lunchIn: '13:30', timeOut: '18:00' }, settings, flex)), [450, 0, 0, 0, 90, true]);
  // Short days: with lunch entries the break taken is deducted; without, none (as before).
  assert.deepEqual(pick(day({ timeIn: '08:00', timeOut: '12:00' })), [240, 0, 300, 0, 0, false]);
  assert.deepEqual(pick(day({ timeIn: '08:00', lunchOut: '10:00', lunchIn: '10:15', timeOut: '12:00' })), [225, 0, 300, 0, 15, true]);
  // The order of a day's entries.
  assert.equal(entryOrderProblem({ timeIn: '08:00', lunchOut: '12:00', lunchIn: '11:00' }), 'Lunch in (11:00) must be after lunch out (12:00).');
  assert.equal(entryOrderProblem({ timeIn: '22:00', lunchOut: '02:00', lunchIn: '02:30', timeOut: '06:00' }), null, 'a night shift crosses midnight');

  // Payroll: a period of whole days pays the same with two entries or four.
  const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30'];
  const two = dates.map((date) => ({ employeeId: 'e1', date, type: 'work', timeIn: '08:00', timeOut: '17:00' }));
  const four = two.map((e) => ({ ...e, lunchOut: '12:00', lunchIn: '13:00' }));
  const period = { periodStart: '2026-11-16', periodEnd: '2026-11-30' };
  const priv = { ...settings, payrollSystem: 'private' };
  assert.deepEqual(computePayslip({ employee: emp, entries: four, settings: priv, ...period }), computePayslip({ employee: emp, entries: two, settings: priv, ...period }));
  assert.deepEqual(computeGovPayslip({ employee: emp, entries: four, settings, ...period }), computeGovPayslip({ employee: emp, entries: two, settings, ...period }));
  // A long lunch on one day: 30 minutes of tardiness, deducted like any late (private: at the hourly rate).
  const longDay = four.map((e) => (e.date === '2026-11-24' ? { ...e, lunchIn: '13:30' } : e));
  const p = computePayslip({ employee: emp, entries: longDay, settings: priv, ...period });
  assert.deepEqual([p.attendance.lateMinutes, p.attendance.undertimeMinutes, p.attendance.daysPresent], [30, 0, 11]);
  assert.ok(Math.abs(p.earnings.tardinessDeduction - 0.5 * (26100 * 12 / 261 / 8)) < 0.01);
  // Government: charged to vacation leave first, then from pay at the per-minute rate (CSC).
  const g = computeGovPayslip({ employee: emp, entries: longDay, settings, ...period, vlRemaining: 0 });
  assert.deepEqual([g.attendance.lateMinutes, g.leave.tardinessMinutes, g.leave.chargedToLeaveDays, g.leave.salaryMinutes], [30, 30, 0, 30]);
  assert.ok(g.earnings.tardinessDeduction > 0);
  const gl = computeGovPayslip({ employee: emp, entries: longDay, settings, ...period, vlRemaining: 10 });
  assert.deepEqual([gl.leave.chargedToLeaveDays, gl.earnings.tardinessDeduction], [0.063, 0]);
  // The missing lunch in (before its MERF): the fixed break, no tardiness.
  const missing = four.map((e) => (e.date === '2026-11-24' ? { ...e, lunchIn: null } : e));
  assert.equal(computeGovPayslip({ employee: emp, entries: missing, settings, ...period }).attendance.lateMinutes, 0);
});

test('payroll through the API in both modes: the approved MERF\'s lunch counts; the time clock records four entries when on', async () => {
  const s = await school();
  // Off (the default): the clock has no lunch entries.
  await assert.rejects(s.nora.post('/api/hris/me/clock', { action: 'lunchOut' }), /This school does not record the lunch break/);
  await s.dtr('2026-11-24', { timeIn: '08:00', timeOut: '17:00' });
  const run = await s.admin.post('/api/hris/payroll-runs', { periodStart: '2026-11-16', periodEnd: '2026-11-30' });
  const before = run.payslips.find((p) => p.employeeId === s.noraEmp.id);
  // On: a day with a long lunch, its lunch in filed by MERF and approved.
  await s.hr.put('/api/hris/settings', { recordLunch: true });
  await s.dtr('2026-11-25', { timeIn: '08:00', lunchOut: '12:00', timeOut: '17:00' });
  const m = await s.file(s.nora, { date: '2026-11-25', entries: { lunchIn: '13:45' } });
  let slip = (await s.admin.post(`/api/hris/payroll-runs/${run.id}/recompute`)).payslips.find((p) => p.employeeId === s.noraEmp.id);
  assert.equal(slip.attendance.lateMinutes, 0, 'the missing lunch in: the fixed break');
  await s.hr.post(`/api/hris/requests/${m.id}/approve`, {});
  slip = (await s.admin.post(`/api/hris/payroll-runs/${run.id}/recompute`)).payslips.find((p) => p.employeeId === s.noraEmp.id);
  assert.deepEqual([slip.attendance.lateMinutes, slip.leave.tardinessMinutes, before.attendance.lateMinutes], [45, 45, 0]);
  assert.equal(slip.attendance.daysPresent, before.attendance.daysPresent + 1);
  // The time clock: in, lunch out, lunch in, out.
  s.clock.add(-2 * 3600000); // 08:00
  await s.nora.post('/api/hris/me/clock', { action: 'in' });
  await assert.rejects(s.nora.post('/api/hris/me/clock', { action: 'lunchOut' }), /at least a minute after the last entry/);
  s.clock.add(4 * 3600000); // 12:00
  const out = await s.nora.post('/api/hris/me/clock', { action: 'lunchOut' });
  assert.equal(out.message, 'Nora: lunch out at 12:00.');
  await assert.rejects(s.nora.post('/api/hris/me/clock', { action: 'lunchOut' }), /Lunch out was already recorded at 12:00/);
  s.clock.add(55 * 60000); // 12:55
  await s.nora.post('/api/hris/me/clock', { action: 'lunchIn' });
  await assert.rejects(s.nora.post('/api/hris/me/clock', { action: 'lunchIn' }), /Lunch in was already recorded at 12:55/);
  s.clock.add(4 * 3600000 + 10 * 60000); // 17:05
  await s.nora.post('/api/hris/me/clock', { action: 'out' });
  const today = s.dayOf('2026-11-30');
  assert.deepEqual([today.timeIn, today.lunchOut, today.lunchIn, today.timeOut], ['08:00', '12:00', '12:55', '17:05']);
  // The shared time clock too.
  s.clock.set('2026-12-01T08:00:00');
  await s.hr.post('/api/hris/clock', { employeeId: s.benEmp.id, action: 'in' });
  await assert.rejects(s.hr.post('/api/hris/clock', { employeeId: s.benEmp.id, action: 'lunch' }), /Action must be "in", "lunchOut", "lunchIn" or "out"/);
  s.clock.set('2026-12-01T12:00:00');
  await s.hr.post('/api/hris/clock', { employeeId: s.benEmp.id, action: 'lunchIn' });
  assert.deepEqual([s.dayOf('2026-12-01', s.benEmp).lunchOut, s.dayOf('2026-12-01', s.benEmp).lunchIn], [null, '12:00'], 'a missing lunch out does not stop lunch in (it is filed as a MERF)');
  await assert.rejects(s.hr.post('/api/hris/clock', { employeeId: s.benEmp.id, action: 'lunchOut' }), /Lunch in was already recorded at 12:00/);
  // HR's DTR form: lunch entries in order, as HH:MM.
  await assert.rejects(s.dtr('2026-11-26', { timeIn: '08:00', lunchOut: '13:00', lunchIn: '12:00', timeOut: '17:00' }), /Lunch in \(12:00\) must be after lunch out \(13:00\)/);
  await assert.rejects(s.dtr('2026-11-26', { timeIn: '08:00', lunchOut: 'noon', timeOut: '17:00' }), /Lunch out must be HH:MM/);
});

test('the settings in the Settings center: defaults, changes in the history, checks, restore', async () => {
  const s = await school();
  const hrs = await s.hr.get('/api/hris/settings');
  assert.deepEqual([hrs.recordLunch, hrs.merfPeriodsBack, hrs.requestReminders], [false, 1, { remindDays: 3, escalateDays: 5 }]);
  let cfg = await s.admin.get('/api/admin/config');
  const row = (area, path) => cfg.settings.find((x) => x.area === area && x.path === path);
  assert.deepEqual(['recordLunch', 'merfPeriodsBack', 'requestReminders.remindDays', 'requestReminders.escalateDays'].map((p) => [row('hr', p).label, row('hr', p).value, row('hr', p).default, row('hr', p).changed]), [
    ['Record the lunch break (four entries a day)', false, false, false],
    ['MERF: pay periods back', 1, 1, false],
    ['Requests: remind approvers after (days)', 3, 3, false],
    ['Requests: escalate after (days)', 5, 5, false],
  ]);
  assert.match(row('hr', 'requestReminders.remindDays').help, /never approved automatically/);
  assert.deepEqual([row('numbering', 'merf').label, row('numbering', 'merf').value, row('numbering', 'merf').default], ['MERF numbers', 'MERF{YYYY}-{N4}', 'MERF{YYYY}-{N4}']);
  // HR changes them on HR settings; checked; the history records who and what.
  await assert.rejects(s.hr.put('/api/hris/settings', { requestReminders: { remindDays: 5, escalateDays: 5 } }), /Escalate after more days than the reminder \(5\)/);
  await assert.rejects(s.hr.put('/api/hris/settings', { requestReminders: { remindDays: 0, escalateDays: 5 } }), /Remind the approvers after 1 to 30 days/);
  await assert.rejects(s.hr.put('/api/hris/settings', { merfPeriodsBack: 9 }), /0 to 6 pay periods/);
  await s.hr.put('/api/hris/settings', { recordLunch: true, merfPeriodsBack: 2, requestReminders: { remindDays: 2, escalateDays: 4 } });
  cfg = await s.admin.get('/api/admin/config');
  assert.deepEqual([row('hr', 'recordLunch').changed, row('hr', 'merfPeriodsBack').value, row('hr', 'requestReminders.escalateDays').value], [true, 2, 4]);
  const hist = await s.admin.get('/api/admin/config/history?area=hr');
  assert.ok(hist.entries.some((e) => e.by === 'Hana Reyes' && e.changes.some((c) => c.label === 'Record the lunch break (four entries a day)' && c.from === false && c.to === true)));
  // Restore one setting to its default, through HR settings' own checks.
  await s.admin.post('/api/admin/config/reset', { area: 'hr', path: 'recordLunch' });
  assert.equal((await s.hr.get('/api/hris/settings')).recordLunch, false);
  await s.admin.post('/api/admin/config/reset', { area: 'hr' });
  assert.deepEqual((await s.hr.get('/api/hris/settings')).requestReminders, { remindDays: 3, escalateDays: 5 });
  // Only HR settings may change them.
  await assert.rejects(s.nora.put('/api/hris/settings', { recordLunch: true }), status(403));
});

test('the MERF number series: per year, its format in Settings → Numbering, never a number twice', async () => {
  const s = await school();
  const a = await s.file(s.nora, { date: '2026-11-24', entries: { timeIn: '08:00', timeOut: '17:00' } });
  const b = await s.file(s.ben, { date: '2026-11-24', entries: { timeIn: '08:00', timeOut: '17:00' } });
  assert.deepEqual([a.no, b.no], ['MERF2026-0001', 'MERF2026-0002']);
  assert.equal((await s.admin.get('/api/admin/settings')).numberingNext.merf, 'MERF2026-0003');
  await assert.rejects(s.admin.put('/api/admin/settings', { numbering: { merf: 'MERF' } }), /MERF numbers \(missing time entries\): the format needs a serial/);
  await s.admin.put('/api/admin/settings', { numbering: { merf: 'TE-{YY}-{N3}' } });
  const c = await s.file(s.nora, { date: '2026-11-25', entries: { timeIn: '08:00', timeOut: '17:00' } });
  assert.equal(c.no, 'TE-26-003');
  // A new year starts again at 1 (a day of last year's December is still in the window).
  s.clock.days(35); // 4 January 2027
  const d = await s.file(s.nora, { date: '2026-12-28', entries: { timeIn: '08:00', timeOut: '17:00' } });
  assert.equal(d.no, 'TE-27-001');
  // Back to the default format: the numbers already used are skipped.
  await s.admin.put('/api/admin/settings', { numbering: { merf: 'MERF{YYYY}-{N4}' } });
  const e = await s.file(s.nora, { date: '2026-12-29', entries: { timeIn: '08:00', timeOut: '17:00' } });
  assert.equal(e.no, 'MERF2027-0002');
  assert.equal(new Set(s.data.requests.map((r) => r.no)).size, 5);
});

test('the demo school: a MERF approved into the DTR, two waiting past the reminder and escalation days, a missing lunch in; all removed with the demo', async () => {
  const s = await school();
  await s.admin.post('/api/admin/demo');
  const d = s.data;
  assert.equal(d.hrSettings.recordLunch, true, 'the demo records the lunch break while it is there');
  const merfs = d.requests.filter((r) => r.kind === 'merf');
  assert.equal(merfs.length, 5);
  assert.ok(merfs.every((r) => r.demo && /^MERF2026-000[1-5]$/.test(r.no)));
  // The registrar's was returned for a correction, with HR's note; another was disapproved.
  const returned = merfs.find((r) => r.status === 'returned');
  assert.equal(d.users.find((u) => u.id === returned.userId || u.employeeId === returned.employeeId).username, 'registrar.demo');
  assert.match(returned.decisionNote, /travel order/);
  assert.equal(merfs.filter((r) => r.status === 'rejected').length, 1);
  const approved = merfs.find((r) => r.status === 'approved');
  const day = d.timeEntries.find((e) => e.id === approved.entryId);
  assert.deepEqual([approved.missing, day.corrections[0].no, day.corrections[0].fields[0].from, Boolean(day.lunchIn)], [['lunchIn'], approved.no, null, true]);
  const reminded = merfs.filter((r) => r.status === 'pending' && r.remindedAt && !r.escalatedAt);
  const escalated = merfs.filter((r) => r.status === 'pending' && r.escalatedAt);
  assert.deepEqual([reminded.length, escalated.length], [1, 1]);
  const hrDemo = d.users.find((u) => u.username === 'hr.demo');
  const hrBell = d.notifications.filter((n) => n.userId === hrDemo.id);
  assert.ok(hrBell.some((n) => n.kind === 'request.reminder' && n.demo && n.title.includes(reminded[0].no)));
  assert.ok(hrBell.some((n) => n.kind === 'request.escalated' && n.demo && n.title.includes(escalated[0].no)));
  // The demo's reminders are not written into the audit trail (it is never rewritten when the demo goes).
  assert.equal(s.trail(/^Request (reminder|escalated)/).length, 0);
  // Nestor (staff.demo) has a day with lunch out and no lunch in, to file a MERF for.
  const nestor = d.users.find((u) => u.username === 'staff.demo');
  assert.ok(d.timeEntries.some((e) => e.employeeId === nestor.employeeId && e.timeOut && e.lunchOut && !e.lunchIn));
  // The approved MERF's employee was told; HR sees the waiting ones as reminded and escalated.
  const juan = d.users.find((u) => u.username === 'jdelacruz.demo');
  assert.ok(d.notifications.some((n) => n.userId === juan.id && n.kind === 'request.approved' && n.body.startsWith(approved.no)));
  // Removed with the demo: the MERFs, the trail on the days, the bells, and the lunch break setting.
  await s.admin.del('/api/admin/demo');
  assert.equal(d.requests.filter((r) => r.kind === 'merf').length, 0);
  assert.equal(s.data.timeEntries.filter((e) => e.corrections).length, 0);
  assert.equal(s.data.notifications.filter((n) => /^request\./.test(n.kind) && n.demo).length, 0);
  assert.equal(s.data.hrSettings.recordLunch, false);
  assert.equal('recordLunchByDemo' in s.data.hrSettings, false);
  // A school that records the lunch break keeps it when the demo goes.
  await s.hr.put('/api/hris/settings', { recordLunch: true });
  await s.admin.post('/api/admin/demo');
  await s.admin.del('/api/admin/demo');
  assert.equal(s.data.hrSettings.recordLunch, true);
});

test('leave and remote-work requests are in the audit trail too, step by step', async () => {
  const s = await school();
  const leave = await s.nora.post('/api/hris/me/requests', { kind: 'leave', leaveTypeId: 'vl', startDate: '2026-12-07', endDate: '2026-12-08', reason: 'Errand' });
  await s.hr.post(`/api/hris/requests/${leave.id}/approve`, { note: 'Enjoy.' });
  const remote = await s.nora.post('/api/hris/me/requests', { kind: 'remote', startDate: '2026-12-09', endDate: '2026-12-09' });
  await s.hr.post(`/api/hris/requests/${remote.id}/reject`, { note: 'Enrollment week.' });
  const again = await s.nora.post('/api/hris/me/requests', { kind: 'remote', startDate: '2026-12-10', endDate: '2026-12-10' });
  await s.nora.post(`/api/hris/me/requests/${again.id}/cancel`, {});
  assert.deepEqual(s.trail(/^(Leave|Remote-work) request /).map((e) => [e.action, e.actor, e.target]), [
    ['Leave request filed', 'Nora Staff', 'Nora Staff · 2 days of Vacation Leave'],
    ['Leave request approved', 'Hana Reyes', 'Nora Staff · 2 days of Vacation Leave'],
    ['Remote-work request filed', 'Nora Staff', 'Nora Staff · 1 day of remote work'],
    ['Remote-work request rejected', 'Hana Reyes', 'Nora Staff · 1 day of remote work'],
    ['Remote-work request filed', 'Nora Staff', 'Nora Staff · 1 day of remote work'],
    ['Remote-work request withdrawn by the employee', 'Nora Staff', 'Nora Staff · 1 day of remote work'],
  ]);
  assert.match(s.trail(/^Leave request approved$/)[0].detail, /^Dec 7, 2026 to Dec 8, 2026 · Remarks: Enjoy\.$/);
});

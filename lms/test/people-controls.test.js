// People and accounts: a day already paid is changed with a reason and a warning; an appointment is confirmed
// only for the person selected; HR sees and removes the applicants of its own campuses; no payslip below zero;
// an account that made records is disabled, never deleted, whichever screen asks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const PW = 'password123';
const status = (code, re = /./) => (e) => e.status === code && re.test(e.message);
async function people(at = '2026-12-22') {
  const env = setup({ today: at, options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const employee = (x) => admin.post('/api/hris/employees', { firstName: 'Lou', lastName: 'Staff', gender: 'Female', hireDate: '2020-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar', ...x });
  const account = async (e, role, username) => {
    await admin.post(`/api/hris/employees/${e.id}/account`, { role, username, password: PW, mustChangePassword: false });
    return signIn(username);
  };
  const hr = await account(await employee({ firstName: 'Hana', lastName: 'Reyes' }), 'hr', 'hana');
  const pay = await account(await employee({ firstName: 'Paolo', lastName: 'Pay' }), 'payroll', 'paolo');
  const lou = await employee({});
  const me = await account(lou, 'staff', 'lou');
  // Everyone worked 1–15 December, except where a test says otherwise.
  const worked = (without = {}) => {
    for (const e of env.db.data.employees) for (let n = 1; n <= 15; n += 1) {
      const date = `2026-12-${String(n).padStart(2, '0')}`;
      if ([0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()) || without[e.id]?.includes(date)) continue;
      env.db.data.timeEntries.push({ id: `${e.id}-${n}`, employeeId: e.id, date, type: 'work', timeIn: '08:00', timeOut: '17:00', otApproved: false, remote: false, leaveTypeId: null, paid: null, notes: '' });
    }
  };
  return { worked, env, d: env.db.data, admin, signIn, employee, account, hr, pay, lou, me };
}
const paidRun = async (s) => {
  const run = await s.pay.post('/api/hris/payroll-runs', { periodStart: '2026-12-01', periodEnd: '2026-12-15', payDate: '2026-12-15' });
  return s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, {});
};

test('leave approved or cancelled on days already paid: the approver is told the payslips stay as they are', async () => {
  const s = await people();
  s.worked({ [s.lou.id]: ['2026-12-09', '2026-12-10'] });
  const file = (leaveTypeId, startDate, endDate) => s.me.post('/api/hris/me/requests', { kind: 'leave', leaveTypeId, startDate, endDate, reason: 'Personal' });
  const paid = await file('vl', '2026-12-09', '2026-12-10');
  assert.equal((await s.hr.post(`/api/hris/requests/${paid.id}/approve`, {})).warning, null, 'not paid yet: nothing to say');
  await paidRun(s);
  assert.match((await s.hr.post(`/api/hris/requests/${paid.id}/cancel`, {})).warning, /2026-12-01 to 2026-12-15 is already finalized/);
  const late = await file('lwop', '2026-12-09', '2026-12-10');
  assert.match((await s.hr.post(`/api/hris/requests/${late.id}/approve`, {})).warning, /already finalized/);
});

test('attendance on a day already paid changes only with a reason, kept in the audit log', async () => {
  const s = await people();
  const day = { employeeId: s.lou.id, date: '2026-12-03', type: 'work', timeIn: '08:00', timeOut: '17:00' };
  s.worked({ [s.lou.id]: ['2026-12-03', '2026-12-04'] });
  const e = await s.hr.post('/api/hris/time-entries', day);
  await paidRun(s);
  const late = { ...day, timeIn: '11:00' };
  await assert.rejects(s.hr.put(`/api/hris/time-entries/${e.id}`, late), status(428, /already finalized.*Give the reason/));
  await assert.rejects(s.hr.del(`/api/hris/time-entries/${e.id}`), status(428, /Give the reason/));
  await assert.rejects(s.hr.post('/api/hris/time-entries', { ...day, date: '2026-12-04' }), status(428, /Give the reason/));
  await assert.rejects(s.hr.put(`/api/hris/time-entries/${e.id}`, { ...day, date: '2026-12-18' }), status(428, /Give the reason/), 'moved out of a paid day');
  const entry = () => s.d.timeEntries.find((x) => x.id === e.id);
  assert.equal(entry().timeIn, '08:00');
  const r = await s.hr.put(`/api/hris/time-entries/${e.id}`, { ...late, reason: 'Guard log shows 11:00' });
  assert.match(r.warning, /payslips are unchanged/);
  assert.equal(r.timeIn, '11:00');
  await s.hr.del(`/api/hris/time-entries/${e.id}?reason=${encodeURIComponent('Encoded twice')}`);
  assert.equal(entry(), undefined);
  const trail = (await s.admin.get('/api/system/audit?source=trail&system=people')).entries.map((x) => `${x.action} | ${x.target?.name || x.targetName || ''} | ${x.detail || ''}`);
  assert.ok(trail.some((x) => /Changed attendance on a day already paid.*Guard log shows 11:00/.test(x)), trail.slice(0, 4).join('\n'));
  assert.ok(trail.some((x) => /Removed attendance on a day already paid.*Encoded twice/.test(x)));
  await s.hr.post('/api/hris/time-entries', { ...day, date: '2026-12-18' }); // not paid yet: no reason
});

test('a payslip never goes below zero: the deduction is refused, and a run with one is not finalized', async () => {
  const s = await people();
  s.worked();
  const run = await s.pay.post('/api/hris/payroll-runs', { periodStart: '2026-12-01', periodEnd: '2026-12-15', payDate: '2026-12-15' });
  const adjust = (body) => s.pay.put(`/api/hris/payroll-runs/${run.id}/payslips/${s.lou.id}`, body);
  const before = run.payslips.find((p) => p.employeeId === s.lou.id).netPay;
  await assert.rejects(adjust({ otherDeductions: before + 5000, remarks: 'Cash bond' }), status(400, /Staff, Lou.*below zero/));
  const now = () => s.d.payrollRuns[0].payslips.find((p) => p.employeeId === s.lou.id);
  assert.equal(now().netPay, before, 'the payslip is as it was');
  await adjust({ otherDeductions: before - 1, remarks: 'Cash bond' });
  assert.equal(now().netPay, 1);
  // Pay taken away after the deduction was entered (absences recorded since).
  s.d.timeEntries = s.d.timeEntries.filter((x) => x.employeeId !== s.lou.id || x.date > '2026-12-03');
  await assert.rejects(s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, {}), status(400, /below zero: Staff, Lou/));
  assert.equal(s.d.payrollRuns[0].status, 'draft');
  await adjust({ otherDeductions: 0 });
  assert.equal((await s.pay.post(`/api/hris/payroll-runs/${run.id}/finalize`, {})).status, 'finalized');
});

test('HR of a campus sees, extends and removes the job applicants of its own campuses, and those not applied yet', async () => {
  const s = await people();
  const north = await s.admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  await s.admin.post('/api/admin/users', { role: 'hr', username: 'norhr', name: 'Nora North', password: PW, mustChangePassword: false, campusIds: [north.id] });
  const nor = await s.signIn('norhr');
  const opening = (hr, campusId) => hr.post('/api/hris/recruitment/openings', { title: 'Clerk', salaryGrade: 6, office: 'HR', education: 'x', training: 'x', experience: 'x', eligibility: 'x', vacancies: 1, closingDate: '2027-01-10', audience: 'all', status: 'open', ...(campusId ? { campusId } : {}) });
  const main = await opening(s.hr);
  const there = await opening(nor, north.id);
  let n = 0;
  const applicant = async (name, ...openings) => {
    const username = name.split(' ')[0].toLowerCase();
    const c = s.env.client({ ip: `198.51.100.${(n += 1)}` });
    await c.post('/api/jobs/signup', { name, email: `${username}@example.com`, username, password: 'longenough1', consent: true, phone: '09171234567' });
    await c.post('/api/hub/login', { username, password: 'longenough1' });
    for (const o of openings) await c.post(`/api/hris/jobs/${o.id}/apply`, { note: '' });
    return s.d.users.find((u) => u.username === username).id;
  };
  const carla = await applicant('Carla Main', main);
  const both = await applicant('Berto Both', main, there);
  const fresh = await applicant('Fely Fresh');
  const seen = async (hr) => (await hr.get('/api/hris/recruitment/applicants')).applicants.map((a) => a.id).sort();
  assert.deepEqual(await seen(nor), [both, fresh].sort());
  assert.deepEqual(await seen(s.hr), [carla, both, fresh].sort());
  await assert.rejects(nor.get(`/api/hris/recruitment/profiles/${carla}`), status(404));
  await assert.rejects(nor.post(`/api/hris/recruitment/applicants/${carla}/extend`, { days: 5 }), status(404));
  await assert.rejects(nor.del(`/api/hris/recruitment/applicants/${carla}`), status(404));
  await assert.rejects(nor.del(`/api/hris/recruitment/applicants/${both}`), status(400, /in progress at another campus/));
  assert.equal((await nor.get(`/api/hris/recruitment/profiles/${both}`)).applications.length, 1);
  await nor.del(`/api/hris/recruitment/applicants/${fresh}`);
  await s.hr.del(`/api/hris/recruitment/applicants/${carla}`);
  assert.deepEqual(await seen(s.admin), [both]);
});

test('the Admin panel deletes only an account that made no records, and the audit log names it', async () => {
  const s = await people();
  const mk = (role, username, name) => s.admin.post('/api/admin/users', { role, username, name, password: PW, mustChangePassword: false });
  const registrar = await mk('registrar', 'reg', 'Rey Registrar');
  const reg = await s.signIn('reg');
  await reg.post('/api/admin/users', { role: 'student', username: 'stu', name: 'Sol Student', password: PW });
  for (const path of ['/api/admin/users', '/api/system/users']) await assert.rejects(s.admin.del(`${path}/${registrar.id}`), status(400, /Disable it instead/));
  const typo = await mk('teacher', 'typo', 'Tipo Mistake');
  await s.admin.del(`/api/admin/users/${typo.id}`);
  assert.ok(!s.d.users.some((u) => u.id === typo.id));
  const e = (await s.admin.get('/api/system/audit?source=trail')).entries.find((x) => /Deleted an account/.test(x.action));
  assert.match(JSON.stringify(e), /Tipo Mistake \(typo/);
});

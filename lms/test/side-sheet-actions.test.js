// Record-changing actions from the dashboards' side sheets:
//  - Add seats changes the capacity alone (PUT /api/admin/sections/:id/capacity): the meeting times, teacher,
//    course and status stay as they are; the waitlist moves up as after any edit; it is permission-checked and
//    in the audit trail.
//  - Approvals carry what the person saw (body.expect): Finance's approve / certify and obligate / return / do not
//    approve, and the dean's approve / return / reject, are refused (409, a plain sentence) when the record changed
//    since the page was read; without expect, other callers work as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed, TODAY } from './support.js';
import { expectFor, checkExpected, versionOf } from '../server/finance-expect.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

test('Add seats: the capacity alone changes; meeting times, teacher, course and status stay; the waitlist moves up', async () => {
  const env = setup();
  const s = await seed(env);
  const admin = s.admin;
  // A section whose days have different times (lecture and laboratory), full, with three on the waitlist.
  const split = [{ day: 1, start: '08:00', end: '09:30' }, { day: 3, start: '13:00', end: '16:00' }];
  const sec = await admin.post('/api/admin/sections', { courseId: s.courses.math.id, termId: s.term.id, name: 'L', teacherId: s.teachers.t2.id, capacity: 1, room: 'Lab 2', meetings: split, enrollmentKey: 'KEY1' });
  await admin.put('/api/admin/settings', { enrollment: { requireApproval: false, allowWaitlist: true, waitlistLimit: 0, maxUnits: 24 } });
  for (const u of ['stud1', 'stud2', 'stud3']) await (await s.login(u)).post('/api/enrollment', { sectionId: sec.id, key: 'KEY1', enrollmentKey: 'KEY1' });
  let before = await admin.get(`/api/admin/sections/${sec.id}`);
  assert.equal(before.taken, 1);
  assert.equal(before.waitlisted, 2);
  const kept = (x) => ({ meetings: env.db.data.sections.find((y) => y.id === x).meetings, teacherId: env.db.data.sections.find((y) => y.id === x).teacherId, courseId: env.db.data.sections.find((y) => y.id === x).courseId, status: env.db.data.sections.find((y) => y.id === x).status, room: env.db.data.sections.find((y) => y.id === x).room, name: env.db.data.sections.find((y) => y.id === x).name, enrollmentKey: env.db.data.sections.find((y) => y.id === x).enrollmentKey });
  const was = structuredClone(kept(sec.id));

  // Fields other than the capacity in the request are not read.
  const saved = await admin.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 2, expect: { capacity: 1 }, teacherId: s.teachers.t1.id, courseId: s.courses.art.id, status: 'cancelled', meetings: [{ day: 5, start: '07:00', end: '08:00' }], name: 'Z' });
  assert.equal(saved.capacity, 2);
  assert.equal(saved.moved, 1, 'one moved up from the waitlist');
  assert.equal(saved.taken, 2);
  assert.equal(saved.waitlisted, 1);
  assert.deepEqual(kept(sec.id), was, 'meeting times (each day its own), teacher, course, room, name, key and status unchanged');
  assert.deepEqual(env.db.data.sections.find((y) => y.id === sec.id).meetings, split);

  // In the audit trail, with the capacity before and after and who moved up.
  const entry = env.api.audit.entries().find((e) => e.action === 'Changed a section\'s capacity');
  assert.ok(entry, 'audited');
  assert.deepEqual(entry.changes, [{ field: 'Capacity', from: '1', to: '2' }]);
  assert.match(entry.detail, /^1 moved up from the waitlist: /);

  // What the person saw: a capacity changed meanwhile refuses, and nothing changes.
  await assert.rejects(admin.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 5, expect: { capacity: 1 } }), (e) => e.status === 409 && /MATH L changed since you opened it: it now has 2 seats\. Check it before you decide\./.test(e.message));
  assert.equal((await admin.get(`/api/admin/sections/${sec.id}`)).capacity, 2);
  // Below the seats taken, not a whole number: refused.
  await assert.rejects(admin.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 1 }), /2 students already hold seats/);
  await assert.rejects(admin.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 2.5 }), /whole number/);
  // Permission: a dean (no catalog.manage) may not; a registrar may.
  await admin.post('/api/admin/users', { role: 'dean', username: 'dean', name: 'Dan Dean', password: PW, mustChangePassword: false });
  await admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Rita Registrar', password: PW, mustChangePassword: false });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/admin/auth/login', { username, password: PW });
    return c;
  };
  const dean = await signIn('dean');
  await assert.rejects(dean.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 9 }), status(403));
  const reg = await signIn('reg');
  before = await reg.get(`/api/admin/sections/${sec.id}`);
  const more = await reg.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 3, expect: { capacity: before.capacity } });
  assert.equal(more.waitlisted, 0, 'the last one moved up');
  assert.deepEqual(kept(sec.id), was);
  // A cancelled section's seats do not change.
  await admin.put(`/api/admin/sections/${sec.id}`, { ...more, courseId: s.courses.math.id, termId: s.term.id, teacherId: s.teachers.t2.id, status: 'cancelled' });
  await assert.rejects(admin.put(`/api/admin/sections/${sec.id}/capacity`, { capacity: 9 }), /cancelled/);
});

// ----- Finance -----
async function office(env) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const mk = (role, username, name) => admin.post('/api/finance/users', { role, username, name, password: PW, mustChangePassword: false });
  await mk('accountant', 'acct', 'Alma Accountant');
  await mk('supply', 'supply', 'Sam Supply');
  await mk('approver', 'head', 'Hector Head');
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [acct, supply, head] = await Promise.all(['acct', 'supply', 'head'].map(signIn));
  await acct.put('/api/finance/settings', { fiscalYear: 2026, offices: [{ code: 'CCS', name: 'College of Computing Studies' }], paps: [{ code: '310100100001000', name: 'Higher Education Program' }] });
  const item = (qty) => [{ description: 'Bond paper, A4', unit: 'ream', qty, unitCost: 250, mode: 'Small Value Procurement', quarter: 3, fund: '01', code: '50203010' }];
  const plan = await supply.post('/api/finance/ppmps', { office: 'CCS', fy: 2026, type: 'final', submit: true, items: item(100) });
  return { acct, supply, head, plan, item };
}

test('Finance: an approval carries what the side sheet showed; a record changed since is refused (409), unchanged', async () => {
  const env = setup({ clock: () => new Date(`${TODAY}T09:00:00`) });
  const f = await office(env);
  const panelOf = async () => {
    const day = (await f.head.get('/api/finance/dashboard')).day;
    return day.panels.find((p) => p.actions.some((a) => a.post === `/api/finance/ppmps/${f.plan.id}/approve`));
  };
  const seen = await panelOf();
  const [approve, ret] = seen.actions;
  assert.deepEqual({ amount: approve.expect.amount, status: approve.expect.status }, { amount: 25000, status: 'submitted' });
  assert.equal(approve.expect.version, ret.expect.version);
  assert.equal(approve.expect.version, versionOf(env.db.data.finPpmps.find((p) => p.id === f.plan.id)), 'reading the dashboard changes nothing');

  // Meanwhile (another tab): returned, raised to 120 reams, sent again. The page left open still shows ₱25,000.00.
  await f.head.post(`/api/finance/ppmps/${f.plan.id}/return`, { reason: 'Check the quantity.' });
  await f.supply.put(`/api/finance/ppmps/${f.plan.id}`, { items: f.item(120) });
  await f.supply.post(`/api/finance/ppmps/${f.plan.id}/submit`, {});
  const before = JSON.stringify(env.db.data.finPpmps.find((p) => p.id === f.plan.id));
  await assert.rejects(f.head.post(approve.post, { ...approve.body, expect: approve.expect }), (e) => e.status === 409 && e.message === 'This procurement plan changed since you opened it: it is now ₱30,000.00. Check it before you decide.');
  await assert.rejects(f.head.post(ret.post, { reason: 'x', expect: ret.expect }), status(409));
  assert.equal(JSON.stringify(env.db.data.finPpmps.find((p) => p.id === f.plan.id)), before, 'nothing changed');

  // The page drawn again carries the record as it is now: that approval goes through.
  const fresh = (await panelOf()).actions[0];
  assert.equal(fresh.expect.amount, 30000);
  const done = await f.head.post(fresh.post, { ...fresh.body, expect: fresh.expect });
  assert.equal(done.status, 'approved');
  // A second click on the old page: the status changed.
  await assert.rejects(f.head.post(fresh.post, { expect: fresh.expect }), (e) => e.status === 409 && /it is now approved\. Check it before you decide\.$/.test(e.message));
});

test('Finance: expect is optional, and each of its fields is checked when given (version alone, amount, status)', async () => {
  const env = setup({ clock: () => new Date(`${TODAY}T09:00:00`) });
  const f = await office(env);
  // Without expect: as before.
  const approved = await f.head.post(`/api/finance/ppmps/${f.plan.id}/approve`, {});
  assert.equal(approved.status, 'approved');

  // The helpers on a voucher, without the endpoint: a change that is neither amount nor status still counts.
  const data = { finDvs: [{ id: 'd1', no: 'DV 1', gross: 124300, status: 'certified', payeeId: 'p1' }] };
  const e = expectFor(data, '/api/finance/dvs/d1/approve');
  assert.deepEqual({ amount: e.amount, status: e.status }, { amount: 124300, status: 'certified' });
  const fin = { permissions: ['finance.view', 'finance.approve'], role: 'approver' };
  assert.doesNotThrow(() => checkExpected(data, 'dvs', 'd1', e, fin));
  data.finDvs[0].payeeId = 'p2';
  assert.throws(() => checkExpected(data, 'dvs', 'd1', e, fin), (x) => x.status === 409 && x.message === 'This voucher changed since you opened it. Check it before you decide.');
  assert.doesNotThrow(() => checkExpected(data, 'dvs', 'd1', { amount: 124300 }, fin), 'only the fields given are checked');
  data.finDvs[0].gross = 130000;
  data.finDvs[0].status = 'draft';
  assert.throws(() => checkExpected(data, 'dvs', 'd1', { amount: 124300, status: 'certified' }, fin), /^Error: This voucher changed since you opened it: it is now ₱130,000\.00 and a draft\. Check it before you decide\.$/);
  assert.doesNotThrow(() => checkExpected(data, 'dvs', 'd1', null, fin), 'no expect, no check');
  assert.doesNotThrow(() => checkExpected(data, 'dvs', 'nope', e, fin), 'a record not there: the endpoint\'s own 404');
  assert.equal(expectFor(data, '/api/finance/journals/j1/post'), null, 'only the records the dashboard acts on');
});

// ----- The dean -----
async function school(env) {
  const s = await seed(env);
  await s.admin.post('/api/admin/programs', { code: 'BSIT', name: 'BS Information Technology' });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Rita Registrar', password: PW, mustChangePassword: false });
  await s.admin.post('/api/admin/users', { role: 'dean', username: 'dean', name: 'Dan Dean', password: PW, mustChangePassword: false });
  const reg = await signIn('reg');
  const dean = await signIn('dean');
  await reg.put('/api/academic/settings', { postOnlyOfficial: false });
  return { ...s, reg, dean };
}

test('Dean: approve, return and reject carry what the side sheet showed; a change since is refused (409)', async () => {
  const env = setup();
  const f = await school(env);
  const t1 = await f.login('teach1');
  const [a, b] = [f.students.s1.id, f.students.s2.id];
  await f.admin.post('/api/admin/enrollments', { studentId: a, sectionId: f.sections.prog1.id });
  await t1.post(`/api/academic/grade-sheets/${f.sections.prog1.id}/submit`, { inc: [a] });
  // What the dashboard shows the dean.
  const seen = (await f.dean.get('/api/academic/dashboard')).submittedSheets.find((x) => x.code === 'PROG1');
  const expect = { status: 'submitted', submittedAt: seen.submittedAt, students: seen.students };
  assert.equal(seen.students, 1);

  // Meanwhile: the registrar returns it, a second student joins, the teacher sends it again (2 students now).
  await f.reg.post(`/api/academic/grade-sheets/${seen.sheetId}/return`, { note: 'A student is missing.' });
  await f.admin.post('/api/admin/enrollments', { studentId: b, sectionId: f.sections.prog1.id });
  env.db.data.gradeSheets.find((g) => g.id === seen.sheetId).submittedAt = '2026-08-09T01:00:00.000Z'; // so the new one differs
  await t1.post(`/api/academic/grade-sheets/${f.sections.prog1.id}/submit`, { inc: [a, b] });
  await assert.rejects(f.dean.post(`/api/academic/grade-sheets/${seen.sheetId}/approve`, { expect }), (e) => e.status === 409 && /^This grade sheet changed since you opened it: it was submitted again on \d+ \w+ and it has 2 students\. Check it before you decide\.$/.test(e.message));
  await assert.rejects(f.dean.post(`/api/academic/grade-sheets/${seen.sheetId}/return`, { note: 'x', expect }), status(409));
  assert.equal(env.db.data.gradeSheets.find((g) => g.id === seen.sheetId).status, 'submitted', 'nothing changed');
  // The page drawn again: the approval goes through; without expect, as before.
  const now = (await f.dean.get('/api/academic/dashboard')).submittedSheets.find((x) => x.code === 'PROG1');
  const ok = await f.dean.post(`/api/academic/grade-sheets/${now.sheetId}/approve`, { expect: { status: 'submitted', submittedAt: now.submittedAt, students: now.students } });
  assert.equal(ok.status, 'approved');
  await assert.rejects(f.dean.post(`/api/academic/grade-sheets/${now.sheetId}/return`, { note: 'Late fix.', expect: { status: 'submitted' } }), (e) => e.status === 409 && /it is now approved/.test(e.message));
  await f.reg.post(`/api/academic/grade-sheets/${now.sheetId}/post`);

  // A grade change, decided meanwhile by someone else: refused with who decided it.
  const rec = (await f.reg.get(`/api/academic/students/${a}`)).terms[0].records[0];
  const change = await f.reg.post(`/api/academic/records/${rec.id}/changes`, { percent: 88, reason: 'Completed the final project.' });
  const line = (await f.dean.get('/api/academic/dashboard')).changes.find((c) => c.id === change.id);
  const changeSeen = { status: 'pending', to: { grade: line.to.grade, percent: line.to.percent } };
  await assert.rejects(f.dean.post(`/api/academic/changes/${change.id}/reject`, { expect: { status: 'pending', to: { grade: 1.0, percent: 99 } } }), (e) => e.status === 409 && /^This INC completion changed since you opened it: it now asks for \d\.\d\d\./.test(e.message));
  await f.admin.post(`/api/academic/changes/${change.id}/reject`, { note: 'Not yet.' });
  await assert.rejects(f.dean.post(`/api/academic/changes/${change.id}/approve`, { expect: changeSeen }), (e) => e.status === 409 && e.message === 'This INC completion was decided since you opened it: rejected by Ada Admin. Check it before you decide.');
  // Without expect: the endpoint's own words, as before.
  await assert.rejects(f.dean.post(`/api/academic/changes/${change.id}/approve`, {}), /already decided/);
});

test('HR approval from the dashboard carries what the side sheet showed: refused (409) once the request changed; as shown, approved', async () => {
  const env = setup({ today: '2026-12-17', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo', {});
  const hr = env.client();
  await hr.post('/api/hub/login', { username: 'hr.demo', password: 'demo1234' });
  const dash = await hr.get('/api/hris/dashboard');
  const r = (dash.work?.requests || dash.requests || []).find((x) => x.kind === 'leave');
  assert.ok(r, 'a leave request waits on the HR dashboard');
  const seen = { status: 'pending', startDate: r.startDate, endDate: r.endDate, days: r.days, typeName: r.typeName };
  // Changed meanwhile (one day more): nothing is done, and the sentence says what it is now.
  const stored = env.db.data.requests.find((x) => x.id === r.id);
  stored.days = Number(stored.days) + 1;
  await assert.rejects(hr.post(`/api/hris/requests/${r.id}/approve`, { expect: seen }), (e) => e.status === 409 && /^This request changed since you opened it: it is now \d+ days? of .+\. Check it before you decide\.$/.test(e.message));
  assert.equal(stored.status, 'pending', 'not approved');
  stored.days -= 1;
  // Decided by someone else meanwhile: said so.
  stored.status = 'withdrawn';
  await assert.rejects(hr.post(`/api/hris/requests/${r.id}/approve`, { expect: seen }), (e) => e.status === 409 && /it is now withdrawn\./.test(e.message));
  stored.status = 'pending';
  // As shown: approved.
  const done = await hr.post(`/api/hris/requests/${r.id}/approve`, { expect: seen });
  assert.equal(done.status, 'approved');
});

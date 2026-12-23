// The posted record decides: who may be graduated, what the transcript prints, what Learn shows a
// student and a parent after a correction; and an order of payment bills each fee into its own fund.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import * as academic from '../shared/academic.js';

const unitsEarned = (r) => academic.unitsEarned(r);

const PW = 'password123';

// One student whose whole curriculum is PROG1 and MATH, with final grades in Learn; a parent who sees grades.
async function lastTerm({ prog1 = 97, math = 76 } = {}) {
  const env = setup();
  const s = await seed(env);
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  for (const [role, username] of [['registrar', 'reg'], ['dean', 'dean']]) await s.admin.post('/api/admin/users', { role, username, name: username, password: PW, mustChangePassword: false });
  const [reg, dean, t1, t2] = [await signIn('reg'), await signIn('dean'), await s.login('teach1'), await s.login('teach2')];
  await reg.put('/api/academic/settings', { postOnlyOfficial: false });
  let cur = await dean.post('/api/academic/curricula', { programId: s.program.id, series: '2026', years: 1 });
  cur = await dean.put(`/api/academic/curricula/${cur.id}`, { terms: [{ year: 1, term: '1', courseIds: [s.courses.prog1.id, s.courses.math.id] }] });
  await dean.post(`/api/academic/curricula/${cur.id}/post`);
  const st = s.students.s1;
  await reg.put(`/api/academic/students/${st.id}`, { curriculumId: cur.id, lastName: 'One', firstName: 'Stu', sex: 'Male' });
  const teacherOf = (sec) => (env.db.data.sections.find((x) => x.id === sec.id).teacherId === s.teachers.t2.id ? t2 : t1);
  const seats = [[s.sections.prog1, prog1], [s.sections.math, math]];
  const give = async (sec, grade) => {
    const t = teacherOf(sec);
    const book = await t.get(`/api/classes/${sec.id}/gradebook`);
    await t.put(`/api/classes/${sec.id}/final-grades`, { grades: book.rows.map((r) => ({ enrollmentId: r.enrollmentId, grade })) });
  };
  for (const [sec, grade] of seats) {
    await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec.id, force: true });
    if (grade != null) await give(sec, grade);
  }
  const post = async (sec, inc = []) => {
    const sheet = await teacherOf(sec).post(`/api/academic/grade-sheets/${sec.id}/submit`, { inc });
    await dean.post(`/api/academic/grade-sheets/${sheet.sheetId}/approve`);
    await reg.post(`/api/academic/grade-sheets/${sheet.sheetId}/post`);
  };
  const correct = async (code, percent) => {
    const rec = env.db.data.academicRecords.find((r) => r.studentId === st.id && r.courseCode.toUpperCase() === code);
    const change = await reg.post(`/api/academic/records/${rec.id}/changes`, { percent, reason: 'The examination score was encoded for the wrong student.' });
    await dean.post(`/api/academic/changes/${change.id}/approve`);
  };
  return { ...s, env, st, reg, dean, post, give, correct, stud: await s.login('stud1') };
}
const graduate = (f) => f.reg.post('/api/academic/graduations', { studentId: f.st.id, date: '2026-08-10', honorsReason: 'Set for the test' });

test('a graduation waits until the last grades are posted', async () => {
  const f = await lastTerm();
  const [row] = (await f.reg.get('/api/academic/reports/graduation')).rows;
  assert.equal(row.complete, false);
  assert.equal(row.toPost, 2);
  await assert.rejects(graduate(f), /PROG1.*MATH.*not posted/i);
  await f.post(f.sections.prog1);
  await assert.rejects(graduate(f), /MATH.*not posted/i);
  await f.post(f.sections.math);
  assert.equal((await f.reg.get('/api/academic/reports/graduation')).rows[0].complete, true);
  assert.equal((await graduate(f)).status, 'recorded');
});

test('a graduation recorded before cannot be confirmed over grades that are not posted', async () => {
  const f = await lastTerm();
  await f.post(f.sections.prog1);
  await f.post(f.sections.math);
  const g = await graduate(f);
  f.env.db.data.academicRecords = f.env.db.data.academicRecords.filter((r) => r.courseCode.toUpperCase() !== 'MATH');
  f.env.db.data.gradeSheets = f.env.db.data.gradeSheets.filter((x) => x.sectionId !== f.sections.math.id);
  await assert.rejects(f.dean.post(`/api/academic/graduations/${g.id}/confirm`), /not posted/);
});

test('the evaluation still counts a final grade that is not posted yet', async () => {
  const f = await lastTerm();
  const rec = await f.reg.get(`/api/academic/students/${f.st.id}`);
  assert.equal(rec.evaluation.complete, true);
  assert.equal(rec.evaluation.onRecord, false);
});

test('the transcript carries units earned: none beside a failed subject', async () => {
  const f = await lastTerm({ math: 50 });
  await f.post(f.sections.prog1);
  await f.post(f.sections.math);
  const doc = await f.reg.post('/api/academic/documents', { studentId: f.st.id, type: 'tor', reason: 'Copy for the student file' });
  const lines = doc.payload.terms.flatMap((t) => t.records);
  assert.deepEqual(lines.map((r) => [r.courseCode.toUpperCase(), unitsEarned(r)]), [['MATH', 0], ['PROG1', lines.find((r) => r.courseCode.toUpperCase() === 'PROG1').units]]);
});

test('units earned on documents issued before: worked out from the remark', () => {
  assert.equal(unitsEarned({ units: 3, remark: 'passed' }), 3);
  assert.equal(unitsEarned({ units: 3, remark: 'credited' }), 3);
  for (const remark of ['failed', 'inc', 'dropped']) assert.equal(unitsEarned({ units: 3, remark }), 0);
  assert.equal(unitsEarned({ units: 3, remark: 'passed', passed: false }), 0);
});

test('after a correction, the student and the parent see the grade on the record, and are told', async () => {
  const f = await lastTerm({ prog1: 91 });
  const parent = await f.admin.post('/api/admin/users', { role: 'guardian', username: 'mom', name: 'Mom', password: PW, mustChangePassword: false });
  f.env.db.data.guardianLinks.push({ id: 'l1', guardianId: parent.id, studentId: f.st.id, status: 'active', relationship: 'Mother', views: { grades: true, enrollment: true } });
  const mom = await (async () => { const c = f.env.client(); await c.post('/api/hub/login', { username: 'mom', password: PW }); return c; })();
  await f.post(f.sections.prog1);
  await f.correct('PROG1', 40);
  const mine = (await f.stud.get('/api/my/grades')).find((g) => g.class.id === f.sections.prog1.id);
  assert.deepEqual([mine.finalGrade, mine.passed], [40, false]);
  assert.equal((await f.stud.get(`/api/classes/${f.sections.prog1.id}`)).enrollment.finalGrade, 40);
  const page = await mom.get(`/api/guardian/children/${f.st.id}`);
  const theirs = page.grades.find((g) => g.class.id === f.sections.prog1.id);
  assert.deepEqual([theirs.finalGrade, theirs.passed], [40, false]);
  const told = (id) => f.env.db.data.notifications.filter((n) => n.userId === id && n.kind === 'grade.corrected');
  assert.equal(told(f.st.id).length, 1);
  assert.equal(told(parent.id).length, 1);
  assert.doesNotMatch(JSON.stringify(told(parent.id)), /\b(91|40)\b/, 'the grade itself is not in the notice');
});

test('a posted INC shows as INC in Learn, and its completion as the final grade', async () => {
  const f = await lastTerm({ prog1: null });
  await f.post(f.sections.prog1, [f.st.id]);
  const mine = async () => (await f.stud.get('/api/my/grades')).find((g) => g.class.id === f.sections.prog1.id);
  assert.deepEqual([(await mine()).finalGrade, (await mine()).remark], [null, 'inc']);
  await f.correct('PROG1', 85);
  const done = await mine();
  assert.deepEqual([done.finalGrade, done.passed, done.status], [85, true, 'completed']);
});

// ----- Orders of payment -----
async function billed() {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const term = await admin.post('/api/admin/terms', { name: 'First Semester 2026-2027', startDate: '2026-08-15', endDate: '2026-12-15', enrollStart: '2026-08-01', enrollEnd: '2026-08-20' });
  await admin.put('/api/admin/settings', { currentTermId: term.id });
  const program = await admin.post('/api/admin/programs', { code: 'BSIT', name: 'BSIT' });
  const user = (role, username, x = {}) => admin.post('/api/admin/users', { role, username, name: username, password: PW, mustChangePassword: false, ...x });
  await user('registrar', 'reg');
  await user('accountant', 'acct');
  const cashier = await user('cashier', 'cash');
  const teacher = await user('teacher', 'teach');
  const st = await user('student', 'ana', { programId: program.id, yearLevel: 1 });
  const seats = [];
  for (const code of ['A1', 'B1', 'C1']) {
    const c = await admin.post('/api/admin/courses', { code, title: code, units: 3 });
    seats.push(await admin.post('/api/admin/sections', { courseId: c.id, termId: term.id, name: 'A', teacherId: teacher.id, capacity: 30, meetings: [] }));
  }
  const enroll = (i) => admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: seats[i].id, force: true });
  const login = async (username) => { const c = env.client(); await c.post('/api/hub/login', { username, password: PW }); return c; };
  const [reg, acct, cash] = [await login('reg'), await login('acct'), await login('cash')];
  const fin = await acct.put('/api/finance/settings', { revenueItems: [{ name: 'Tuition fee', code: '40202010', amount: 0, fund: '05' }, { name: 'Student council fee', code: '20401010', amount: 0, fund: '07' }] });
  const item = (n) => fin.revenueItems.find((r) => r.name === n).id;
  await cash.post('/api/finance/booklets', { from: 1001, to: 1050, fund: '05', collectorId: cashier.id });
  await cash.post('/api/finance/booklets', { from: 7001, to: 7050, fund: '07', collectorId: cashier.id });
  const sched = await reg.post('/api/fees/schedules', { termId: term.id, lines: [{ kind: 'tuition', label: 'Tuition', amount: 200, itemId: item('Tuition fee') }, { kind: 'other', label: 'Student council fee', amount: 500, itemId: item('Student council fee') }] });
  await reg.post(`/api/fees/schedules/${sched.id}/submit`);
  await acct.post(`/api/fees/schedules/${sched.id}/approve`);
  await reg.put(`/api/academic/students/${st.id}`, { citizenship: 'Filipino' });
  await reg.put(`/api/academic/students/${st.id}/fhe`, { termId: term.id, action: 'override', eligible: false, reason: 'Second degree student, pays in full' });
  const order = async () => {
    await reg.post(`/api/academic/students/${st.id}/assess`, { termId: term.id });
    return (await reg.post(`/api/academic/students/${st.id}/orders`, { termId: term.id })).orders.find((o) => o.status === 'open');
  };
  const pay = (o, fund, amount) => cash.post(`/api/finance/orders-of-payment/${o.id}/receipt`, { fund, mode: 'cash', amount });
  const collected = () => env.db.data.finReceipts.reduce((m, r) => ({ ...m, [r.fund]: (m[r.fund] || 0) + r.total }), {});
  const drop = (i) => { env.db.data.enrollments.find((e) => e.sectionId === seats[i].id).status = 'dropped'; };
  return { env, enroll, order, pay, collected, drop, cash };
}
const linesOf = (o) => o.lines.map((l) => [l.label, l.amount]);

test('a new order after a part payment bills what is unpaid, line by line', async () => {
  const f = await billed();
  await f.enroll(0);
  await f.enroll(1);
  await f.pay(await f.order(), '07'); // the council fee first
  await f.enroll(2);
  const second = await f.order();
  assert.deepEqual(linesOf(second), [['Tuition', 1800]]);
  await f.pay(second, '05');
  assert.deepEqual(f.collected(), { '07': 500, '05': 1800 });
});

test('a third order counts what both earlier orders were paid, by line', async () => {
  const f = await billed();
  await f.enroll(0);
  await f.pay(await f.order(), '05', 100);
  await f.enroll(1);
  await f.pay(await f.order(), '07', 200);
  await f.enroll(2);
  assert.deepEqual(linesOf(await f.order()), [['Tuition', 1700], ['Student council fee', 300]]);
});

test('money paid beyond one fee after a drop goes to the next, and the order says it lies in another fund', async () => {
  const f = await billed();
  for (const i of [0, 1, 2]) await f.enroll(i);
  const first = await f.order(); // tuition 1,800 and council 500
  await f.pay(first, '05', 1400);
  f.drop(2); // tuition is now 1,200
  const second = await f.order();
  assert.deepEqual(linesOf(second), [['Student council fee', 300]]);
  assert.deepEqual(second.otherFund, [{ label: 'Student council fee', fund: '07', from: '05', amount: 200 }]);
});

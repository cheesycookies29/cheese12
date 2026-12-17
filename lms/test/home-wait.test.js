// The ATLAS home's day sheet ("Waiting for you", server/home-wait.js): every queue the person has, worked out
// through each system's own routes as the person, grouped by time. An item reads as on its own dashboard: "late" by
// that dashboard's rule (the Admin panel's term start, HR's leave start, Learn's two weeks, Finance's limit and days to
// deposit), the age in words, and the note naming the date it counts from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeWait, ageWords, dueWords, listWords, dayMonth, LEARN_LATE_DAYS } from '../server/home-wait.js';
import { setup } from './support.js';
import { depositDue } from '../server/finance-dashboard.js';

const status = (code) => (e) => e.status === code;
const data = {
  settings: { currentTermId: 't1' },
  terms: [{ id: 't1', name: '1st Semester', startDate: '2026-11-23', endDate: '2027-03-20', enrollEnd: '2027-01-06' }],
  documents: [],
};
// A fake of ctx.invoke: each path answers from the map; anything else is refused, as a route would.
const asker = (routes) => async (path) => {
  if (!(path in routes)) throw Object.assign(new Error('Not allowed'), { status: 403 });
  return routes[path];
};
const section = (code, name, capacity, taken) => ({ name, capacity, taken, course: { code } });

test('words: ages, due dates, lists and dates as people say them', () => {
  assert.deepEqual([ageWords(0), ageWords(1), ageWords(25)], ['today', '1 day', '25 days']);
  assert.deepEqual([dueWords(-2), dueWords(0), dueWords(1), dueWords(5)], ['2 days late', 'today', 'tomorrow', 'in 5 days']);
  assert.deepEqual([listWords(['A']), listWords(['A', 'B']), listWords(['A', 'B', 'C', 'D'], 2)], ['A', 'A and B', 'A and 3 more']);
  assert.deepEqual([dayMonth('2026-11-23'), dayMonth('2026-11-23', true)], ['23 November', '23 Nov']);
});

test('enrollment requests sent before classes began are late once they begin (the Admin panel\'s rule), and the panel says why', async () => {
  const list = [
    { studentId: 's1', termId: 't1', createdAt: '2026-11-22T08:00:00Z', section: section('GE102', 'A', 40, 40), student: { name: 'Student One', program: 'BSIT', yearLevel: 2 } },
    { studentId: 's1', termId: 't1', createdAt: '2026-11-22T09:00:00Z', section: section('PE101', 'B', 40, 39), student: { name: 'Student One' } },
    { studentId: 's2', termId: 't1', createdAt: '2026-11-22T10:00:00Z', section: section('GE102', 'B', 40, 10), student: { name: 'Student Two' } },
  ];
  const out = await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/enrollments?status=pending': list }), may: (p) => p === 'enrollment.manage', data, today: '2026-12-17' });
  const e = out.wait.find((x) => x.id === 'enrollment');
  assert.deepEqual([e.group, e.count, e.when, e.whenNote, e.tone], ['late', 3, '25 days', 'since 22 November', 'late']);
  assert.equal(e.detail, 'from 2 students; classes began on 23 November');
  assert.ok(e.panel.rows.items.every((r) => !r.href), 'no record of its own: plain rows');
  assert.match(e.panel.why, /^The oldest has waited 25 days\. Classes began on 23 November: these students go to class without a confirmed section\.$/);
  assert.equal(e.panel.context, 'From 2 students, all sent on 22 November.');
  assert.deepEqual(e.panel.bars.items.map((b) => [b.label, b.value, b.detail]), [['GE102', 2, 'A is full'], ['PE101', 1, 'B has 1 seat left']]);
  assert.equal(e.panel.action.href, '/admin#/enrollment');
  // Before classes begin, the same queue only waits.
  const early = await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/enrollments?status=pending': list }), may: (p) => p === 'enrollment.manage', data, today: '2026-11-22' });
  assert.deepEqual([early.wait[0].group, early.wait[0].tone], ['waiting', '']);
  // Sent after classes began: only waiting, as on the Admin panel.
  const after = list.map((e) => ({ ...e, createdAt: '2026-11-30T08:00:00Z' }));
  assert.equal((await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/enrollments?status=pending': after }), may: (p) => p === 'enrollment.manage', data, today: '2026-12-17' })).wait[0].group, 'waiting');
});

test('ages count from a day in Philippine time, and the note names it', async () => {
  // Sent at 7 AM on 30 September in Manila (23:00 UTC the day before).
  const sheet = { code: 'GE101', section: 'A', title: 'Purposive Communication', termId: 't0', termName: '1st Semester', students: 40, submittedAt: '2026-09-29T23:00:00Z', submittedBy: 'Ana Ramos', sectionId: 'sec1' };
  const d = { ...data, terms: [...data.terms, { id: 't0', name: 'Summer', startDate: '2026-06-01', endDate: '2026-09-28' }] };
  const out = await homeWait({ role: 'dean' }, { ask: asker({ '/api/academic/grade-sheets?status=submitted': { sheets: [sheet] }, '/api/academic/changes': [] }), may: (p) => ['academic.view', 'grades.approve'].includes(p), data: d, today: '2026-12-17' });
  const s = out.wait.find((x) => x.id === 'sheets-approve');
  assert.deepEqual([s.group, s.when, s.whenNote, s.tone], ['late', '78 days', 'since 30 September', 'late']);
});

test('requests to decide read as on the HR dashboard: late once the leave began, soon within two days', async () => {
  const req = (start, days, extra = {}) => ({ id: start, kind: 'leave', typeName: 'Sick Leave', employeeName: 'Cruz, Ana', startDate: start, endDate: start, days: 1, waiting: { days }, ...extra });
  const run = (list) => homeWait({ role: 'hr' }, { ask: asker({ '/api/hris/requests?status=pending': list }), may: (p) => p === 'leave.approve', data, today: '2026-12-17' });
  const late = (await run([req('2026-12-20', 1), req('2026-12-16', 4)])).wait[0];
  assert.deepEqual([late.group, late.when, late.whenNote, late.tone, late.panel.whyLate], ['late', 'started 1 day ago', 'asked 4 days ago', 'late', true]);
  const soon = (await run([req('2026-12-18', 1)])).wait[0];
  assert.deepEqual([soon.group, soon.when, soon.whenNote, soon.tone], ['waiting', 'starts tomorrow', 'asked yesterday', 'soon']);
  const later = (await run([req('2026-12-28', 0)])).wait[0];
  assert.deepEqual([later.when, later.tone], ['in 11 days', '']);
  assert.equal((await run([req('2026-12-28', 9, { waiting: { days: 9, escalatedAt: '2026-12-15' } })])).wait[0].tone, 'late', 'escalated');
});

test('Learn: grading late after two weeks from the oldest submission; a student\'s request late after two weeks; copies in words', async () => {
  assert.equal(LEARN_LATE_DAYS, 14);
  const toGrade = (since) => [{ id: 'a1', title: 'Exercise 1', waiting: 3, since, class: { name: 'A', course: { code: 'IT201' } } }];
  const teach = async (since) => (await homeWait({ role: 'teacher' }, { ask: asker({ '/api/home': { toGrade: toGrade(since) } }), may: () => false, data, today: '2026-12-17' })).wait[0];
  const old = await teach('2026-11-23');
  assert.deepEqual([old.group, old.when, old.whenNote, old.tone], ['late', '24 days', 'since 23 November', 'late']);
  assert.deepEqual([(await teach('2026-12-10')).group, (await teach('2026-12-10')).tone], ['waiting', '']);
  const out = await homeWait({ role: 'student' }, {
    ask: asker({
      '/api/home': { due: [], requests: [{ createdAt: '2026-11-22T02:00:00Z', section: { course: { code: 'PE101' } } }] },
      '/api/academic/my/requests': [{ id: 'r1', status: 'requested', typeLabel: 'Transcript of Records', copies: 2, createdAt: '2026-12-16T02:00:00Z', order: { status: 'open', total: 300, no: 'OP1' } }],
    }), may: () => false, data, today: '2026-12-17',
  });
  assert.equal(out.wait[0].title, 'Pay ₱300.00 for your Transcript of Records, 2 copies');
  const mine = out.passed.find((x) => x.id === 'my-enrollment');
  assert.deepEqual([mine.when, mine.whenNote, mine.tone], ['25 days', 'since you asked', 'late']);
});

test('My day\'s items on the home: days with no record cost pay, returned requests are late, applicants to rate are due', async () => {
  const day = {
    noRecord: [{ date: '2026-12-04', daysAgo: 13, payslip: { deducted: 1955.23, payDate: '2026-12-15' } }],
    pending: [{ id: 'q1', kind: 'leave', status: 'returned', typeName: 'Vacation Leave', startDate: '2026-12-21', endDate: '2026-12-21', decidedOn: '2026-12-16' }, { id: 'q2', kind: 'merf', status: 'pending', typeName: 'Missing time entries (MERF)', startDate: '2026-12-10', endDate: '2026-12-10', filedOn: '2026-12-14', waitingDays: 3 }],
  };
  const board = { openings: [{ id: 'o1', title: 'Instructor I', status: 'open', closingDate: '2026-12-19', toDo: 2 }] };
  const out = await homeWait({ role: 'staff', employeeId: 'e1' }, { ask: asker({ '/api/hris/me/day': day, '/api/hris/assess': board }), may: () => false, data, today: '2026-12-17' });
  const pay = out.wait.find((x) => x.group === 'pay');
  assert.deepEqual([pay.title, pay.when, pay.tone, pay.href], ['Friday 4 December has no attendance record', '13 days ago', 'late', '/hris/#/me?open=norec-2026-12-04']);
  assert.match(pay.detail, /−₱1,955\.23 on your 15 December payslip/);
  const back = out.wait.find((x) => x.id === 'req-q1');
  assert.deepEqual([back.group, back.title, back.tone], ['late', 'Your vacation leave, Monday 21 December', 'late']);
  const rate = out.wait.find((x) => x.id === 'rate-o1');
  assert.deepEqual([rate.group, rate.count, rate.when, rate.whenNote, rate.tone], ['due', 2, 'closes 19 December', 'in 2 days', 'soon']);
  assert.deepEqual(out.passed.map((x) => [x.title, x.when, x.whenNote]), [['Your time correction, Thursday 10 December', '3 days', 'with HR']]);
  assert.deepEqual(out.wait.map((x) => x.group), ['late', 'pay', 'due'], 'late, then costing pay, then due');
  // Several days: one line, its side sheet listing each day, each opening My day's own sheet.
  const two = await homeWait({ role: 'staff', employeeId: 'e1' }, { ask: asker({ '/api/hris/me/day': { noRecord: [day.noRecord[0], { date: '2026-12-08', daysAgo: 9, payslip: null }], pending: [] } }), may: () => false, data, today: '2026-12-17' });
  assert.deepEqual([two.wait[0].count, two.wait[0].when], [2, '13 days ago']);
  assert.deepEqual(two.wait[0].panel.rows.items.map((r) => r.href), ['/hris/#/me?open=norec-2026-12-04', '/hris/#/me?open=norec-2026-12-08']);
});

test('Finance: a deposit reads as on Finance (depositDue: due today is late); vouchers read their age and limit from the Finance dashboard', async () => {
  const rcd = (date) => ({ id: 'c1', no: '05-1', date, total: 200, collectorId: 'u1' });
  const fin = (rcds, extra = {}) => homeWait({ id: 'u1', role: 'cashier' }, { ask: asker({ '/api/finance/rcds': rcds, ...extra }), may: (p) => ['finance.view', 'finance.collect'].includes(p), data, today: '2026-12-17', depositDays: 1 });
  const today = (await fin([rcd('2026-12-16')])).wait[0];
  assert.deepEqual([today.group, today.when, today.tone], ['late', 'due today', 'late']);
  const past = (await fin([rcd('2026-12-14')])).wait[0];
  assert.deepEqual([past.when, past.whenNote], ['2 days late', 'due 15 December']);
  const next = (await fin([rcd('2026-12-17')])).wait[0];
  assert.deepEqual([next.group, next.when, next.tone], ['waiting', 'due tomorrow', 'soon']);
  assert.deepEqual([past.when, past.whenNote, past.tone], [depositDue('2026-12-14', 1, '2026-12-17').when, depositDue('2026-12-14', 1, '2026-12-17').whenNote, 'late'], 'the Finance dashboard\'s own words');
  const id = '11111111-2222-3333-4444-555555555555';
  const dv = { id, status: 'certified', net: 1000, date: '2026-11-19', no: 'DV-1', payee: { name: 'Supplier' } };
  const out = await homeWait({ id: 'u2', role: 'head' }, {
    ask: asker({ '/api/finance/dashboard': { day: { limitDays: 3, sheet: { items: [{ id: `ap-dv-${id}`, when: '25 days', days: 22, tone: 'late' }] } } }, '/api/finance/dvs?status=open&limit=10000': [dv], '/api/finance/prs': [] }),
    may: (p) => ['finance.view', 'finance.approve'].includes(p), data, today: '2026-12-17',
  });
  const v = out.wait.find((x) => x.id === 'vouchers');
  assert.deepEqual([v.group, v.when, v.whenNote, v.tone], ['late', '25 days', 'past the 3-day limit', 'late']);
});

test('a parent: the children\'s requests, late and due activities, and the next one due for the empty sheet', async () => {
  const cls = { id: 's1', name: 'A', course: { code: 'IT201', title: 'Programming' } };
  const home = {
    passingGrade: 75, absenceAlert: 3,
    children: [{
      student: { id: 'k1', name: 'Carlo Reyes', yearLevel: 2, program: { code: 'BSIT' } }, relationship: 'Mother',
      enrollment: { classes: 4, requests: [{ id: 'e1', status: 'pending', createdAt: '2026-11-22T02:00:00Z', section: { name: 'A', course: { code: 'PE101', title: 'Physical Education 1' } } }] },
      activities: [{ class: cls, items: [{ title: 'Quiz 1', kind: 'quiz', state: 'due', dueAt: '2026-12-22T23:59' }, { title: 'Essay', kind: 'task', state: 'due', dueAt: '2027-01-08T17:00' }] }],
    }],
  };
  const out = await homeWait({ role: 'guardian' }, { ask: asker({ '/api/guardian/home': home }), may: () => false, data, today: '2026-12-17' });
  const req = out.wait.find((x) => x.id === 'child-req-e1');
  assert.deepEqual([req.group, req.when, req.whenNote, req.tone], ['late', '25 days', 'since 22 November', 'late']);
  const due = out.wait.find((x) => x.group === 'due');
  assert.deepEqual([due.count, due.when, due.whenNote], [1, 'in 5 days', 'closes 22 December']);
  assert.deepEqual(out.next, { title: 'Quiz 1', child: 'Carlo', date: '2026-12-22', when: 'in 5 days', verb: 'closes' });
  assert.deepEqual(out.children.map((c) => [c.name, c.classes, c.due]), [['Carlo Reyes', 4, 2]]);
});

test('only what the person may see: a source refused or not permitted leaves its lines out, never an error', async () => {
  const out = await homeWait({ role: 'hr' }, { ask: asker({}), may: () => true, data, today: '2026-12-17' });
  assert.deepEqual(out, { wait: [], passed: [] });
  let asked = 0;
  await homeWait({ role: 'staff' }, { ask: async () => { asked++; return []; }, may: () => false, data, today: '2026-12-17' });
  assert.equal(asked, 0, 'no permission, no question asked');
});

test('the demo school: each person gets their own lines, every one opening a screen', async () => {
  const env = setup({ today: '2026-12-17', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const fig = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c.get('/api/hub/figures');
  };
  const ids = (f) => f.wait.map((x) => x.id);
  const registrar = await fig('registrar.demo');
  assert.ok(ids(registrar).includes('enrollment'), 'the registrar: enrollment requests');
  const teacher = await fig('teacher.demo');
  assert.ok(ids(teacher).includes('grade') && !ids(teacher).includes('enrollment'), 'a teacher: work to grade, no enrollment');
  const student = await fig('student.demo');
  assert.ok(student.wait.some((x) => x.id.startsWith('class-')), 'a student: their classes\' activities');
  assert.ok(!ids(student).some((id) => ['enrollment', 'leave', 'grade', 'vouchers'].includes(id)), 'a student: their own work only');
  const staff = await fig('staff.demo');
  assert.ok(staff.wait.some((x) => x.group === 'pay'), 'an employee: My day\'s days with no record, not "nothing waits"');
  const hr = await fig('hr.demo');
  assert.ok(ids(hr).includes('leave') && !hr.wait.some((x) => x.system === 'Finance'), 'HR: requests to decide, nothing of Finance');
  const parent = await fig('parent.demo');
  assert.ok(parent.children.length > 0 && parent.children.every((k) => k.name && k.id), 'a parent: their children');
  assert.ok(!('children' in registrar));
  const order = { late: 0, pay: 1, due: 2, waiting: 3, new: 4 };
  for (const f of [registrar, teacher, student, hr, parent]) {
    for (const x of [...f.wait, ...f.passed]) assert.ok(x.count > 0 && x.title && x.href.startsWith('/'), x.id);
    assert.deepEqual(f.wait.map((x) => order[x.group]), f.wait.map((x) => order[x.group]).sort((a, b) => a - b), 'late first');
  }
  await assert.rejects(env.client().get('/api/hub/figures'), status(401));
});

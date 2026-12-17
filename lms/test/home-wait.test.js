// The ATLAS home's day sheet ("Waiting for you", server/home-wait.js): every queue the person has, worked out
// through each system's own routes as the person, grouped by time. "Late" only from a rule the school stores
// (a term's dates, HR's reminder days, Finance's days to deposit, a due date); otherwise the age, in words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeWait, ageWords, dueWords, listWords, dayMonth } from '../server/home-wait.js';
import { setup } from './support.js';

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

test('enrollment requests are late once classes of their term began, and the panel says why', async () => {
  const list = [
    { studentId: 's1', termId: 't1', createdAt: '2026-11-22T08:00:00Z', section: section('GE102', 'A', 40, 40), student: { name: 'Student One', program: 'BSIT', yearLevel: 2 } },
    { studentId: 's1', termId: 't1', createdAt: '2026-11-22T09:00:00Z', section: section('PE101', 'B', 40, 39), student: { name: 'Student One' } },
    { studentId: 's2', termId: 't1', createdAt: '2026-11-22T10:00:00Z', section: section('GE102', 'B', 40, 10), student: { name: 'Student Two' } },
  ];
  const out = await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/enrollments?status=pending': list }), may: (p) => p === 'enrollment.manage', data, today: '2026-12-17' });
  const e = out.wait.find((x) => x.id === 'enrollment');
  assert.deepEqual([e.group, e.count, e.when, e.whenNote, e.tone], ['late', 3, '25 days', 'classes began 23 Nov', 'late']);
  assert.equal(e.detail, 'from 2 students, most for GE102 and PE101');
  assert.match(e.panel.why, /^The oldest has waited 25 days\. Classes began on 23 November: these students go to class without a confirmed section\.$/);
  assert.equal(e.panel.context, 'From 2 students, all sent on 22 November.');
  assert.deepEqual(e.panel.bars.items.map((b) => [b.label, b.value, b.detail]), [['GE102', 2, 'A is full'], ['PE101', 1, 'B has 1 seat left']]);
  assert.equal(e.panel.action.href, '/admin#/enrollment');
  // Before classes begin, the same queue only waits.
  const early = await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/enrollments?status=pending': list }), may: (p) => p === 'enrollment.manage', data, today: '2026-11-22' });
  assert.equal(early.wait[0].group, 'waiting');
});

test('requests to decide are late from HR\'s reminder days; one item never says "the oldest"', async () => {
  const req = (days) => ({ typeName: 'Sick Leave', employeeName: 'Cruz, Ana', startDate: '2026-12-18', endDate: '2026-12-18', days: 1, waiting: { days } });
  const run = (list, remindDays) => homeWait({ role: 'hr' }, { ask: asker({ '/api/hris/requests?status=pending': list }), may: (p) => p === 'leave.approve', data, today: '2026-12-17', reminders: { remindDays } });
  const late = (await run([req(4), req(0)], 3)).wait[0];
  assert.deepEqual([late.group, late.whenNote, late.panel.whyLate], ['late', 'past the 3-day reminder', true]);
  const fresh = (await run([req(1)], 3)).wait[0];
  assert.deepEqual([fresh.group, fresh.when, fresh.whenNote], ['waiting', '1 day', 'waiting']);
  assert.equal((await run([req(4)], 5)).wait[0].group, 'waiting', 'the school\'s own reminder days');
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
  const hr = await fig('hr.demo');
  assert.ok(ids(hr).includes('leave') && !hr.wait.some((x) => x.system === 'Finance'), 'HR: requests to decide, nothing of Finance');
  const parent = await fig('parent.demo');
  assert.ok(parent.children.length > 0 && parent.children.every((k) => k.name && k.id), 'a parent: their children');
  assert.ok(!('children' in registrar));
  const order = { late: 0, due: 1, waiting: 2, new: 3 };
  for (const f of [registrar, teacher, student, hr, parent]) {
    for (const x of [...f.wait, ...f.passed]) assert.ok(x.count > 0 && x.title && x.href.startsWith('/'), x.id);
    assert.deepEqual(f.wait.map((x) => order[x.group]), f.wait.map((x) => order[x.group]).sort((a, b) => a - b), 'late first');
  }
  await assert.rejects(env.client().get('/api/hub/figures'), status(401));
});

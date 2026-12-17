// The ATLAS home's day sheet ("Waiting for you", server/home-wait.js): every queue the person has, worked out
// through each system's own routes as the person, grouped by time. An item reads as on its own dashboard: "late" by
// that dashboard's rule (the Admin panel's term start, HR's leave start, Learn's two weeks, Finance's limit and days to
// deposit), the age in words, and the note naming the date it counts from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeWait, ageWords, dueWords, dueTone, listWords, dayMonth, LEARN_LATE_DAYS, SOON_DAYS } from '../server/home-wait.js';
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
  // One rule for due dates (as dash.js dueTone): due today or past is late, within seven days soon, later plain.
  assert.equal(SOON_DAYS, 7);
  assert.deepEqual([-3, 0, 1, 7, 8, null].map(dueTone), ['late', 'late', 'soon', 'soon', '', '']);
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
  const s = out.wait.find((x) => x.id === 'sheet-sec1');
  assert.deepEqual([s.group, s.when, s.whenNote, s.tone], ['late', '78 days', 'since 30 September', 'late']);
  // As on Academic's dashboard: the students whose grades wait, its caption, and Academic's own side sheet.
  assert.deepEqual([s.fig, s.count, s.title, s.caption, s.href], ['40', 40, 'Students\' grades to approve: GE101\u00a0A', 'Late: the registrar cannot post until you decide', '/academic/#/dashboard?open=sheet-ge101-a']);
  assert.equal(s.detail, 'Purposive Communication, Ana Ramos · 1st Semester');
});

test('requests to decide read as on the HR dashboard: late once the leave began, soon within seven days; the note says when it was filed', async () => {
  const req = (start, days, extra = {}) => ({ id: start, kind: 'leave', typeName: 'Sick Leave', employeeName: 'Cruz, Ana', startDate: start, endDate: start, days: 1, waiting: { days }, ...extra });
  const run = (list) => homeWait({ role: 'hr' }, { ask: asker({ '/api/hris/requests?status=pending': list }), may: (p) => p === 'leave.approve', data, today: '2026-12-17' });
  const late = (await run([req('2026-12-20', 1), req('2026-12-16', 4, { filedAt: '2026-12-12T23:00:00Z' })])).wait[0];
  assert.deepEqual([late.group, late.when, late.whenNote, late.tone, late.panel.whyLate], ['late', 'began 16 December', 'filed 13 December', 'late', true], 'filed at 7 AM on 13 December in Manila');
  const soon = (await run([req('2026-12-18', 1)])).wait[0];
  assert.deepEqual([soon.group, soon.when, soon.whenNote, soon.tone], ['waiting', 'starts tomorrow', 'filed 16 December', 'soon']);
  assert.equal((await run([req('2026-12-23', 0)])).wait[0].tone, 'soon', 'six days away');
  const later = (await run([req('2026-12-28', 0)])).wait[0];
  assert.deepEqual([later.when, later.whenNote, later.tone, later.panel.why], ['in 11 days', 'filed today', '', 'The first leave starts in 11 days, on Monday 28 December.']);
  assert.equal((await run([req('2026-12-28', 9, { waiting: { days: 9, escalatedAt: '2026-12-15' } })])).wait[0].tone, 'late', 'escalated');
});

test('Learn: grading late after two weeks from the oldest submission; a student\'s request late after two weeks; copies in words', async () => {
  assert.equal(LEARN_LATE_DAYS, 14);
  const toGrade = (since) => [{ id: 'a1', title: 'Exercise 1', waiting: 3, since, sectionId: 'sec-1', class: { id: 'sec-1', name: 'A', course: { code: 'IT201' } } }];
  const teach = async (since) => (await homeWait({ role: 'teacher' }, { ask: asker({ '/api/home': { toGrade: toGrade(since) } }), may: () => false, data, today: '2026-12-17' })).wait[0];
  const old = await teach('2026-11-23');
  assert.deepEqual([old.id, old.group, old.system, old.when, old.whenNote, old.tone], ['grade-sec-1', 'late', 'IT201 A', '24 days', 'since 23 November', 'late']);
  assert.equal(old.href, '/lms/#/home?open=grade-sec1', 'opens Learn\'s own side sheet for the class');
  assert.deepEqual([(await teach('2026-12-10')).group, (await teach('2026-12-10')).tone], ['waiting', '']);
  const out = await homeWait({ role: 'student' }, {
    ask: asker({
      '/api/home': { due: [], requests: [{ createdAt: '2026-11-22T02:00:00Z', section: { course: { code: 'PE101' } } }] },
      '/api/academic/my/requests': [{ id: 'r1', status: 'requested', typeLabel: 'Transcript of Records', copies: 2, createdAt: '2026-12-16T02:00:00Z', order: { status: 'open', total: 300, no: 'OP1' } }],
    }), may: () => false, data, today: '2026-12-17',
  });
  assert.equal(out.wait[0].title, 'Pay ₱300.00 for your Transcript of Records, 2 copies');
  const mine = out.passed.find((x) => x.id === 'my-enrollment');
  assert.deepEqual([mine.when, mine.whenNote, mine.tone, mine.said], ['25 days', 'since 22 November', 'late', 'Waiting more than two weeks']);
  assert.match(mine.detail, /with the registrar, more than two weeks$/);
});

test('a teacher: Learn\'s own list on the home, by the same rules and in the same words', async () => {
  const it201 = { id: 'sec-1', name: 'A', room: 'Lab 1', course: { code: 'IT201', title: 'Computer Programming 2' } };
  const it210 = { id: 'sec-2', name: 'A', room: 'Lab 3', course: { code: 'IT210', title: 'Web Development' } };
  const home = (now, extra = {}) => ({
    now, today: '2026-12-17', classes: [it201, it210],
    toGrade: [
      { id: 'a1', title: 'Exercise 1', waiting: 2, since: '2026-11-23', sectionId: 'sec-1' },
      { id: 'a2', title: 'Quiz 1', kind: 'quiz', waiting: 1, since: '2026-11-30', sectionId: 'sec-1' },
      { id: 'a3', title: 'Reflection 1', waiting: 3, since: '2026-12-09', sectionId: 'sec-2' },
    ],
    rolls: [{ date: '2026-12-17', start: '09:00', end: '10:30', sectionId: 'sec-2', taken: false, lastDate: '2026-12-15', students: 3 }, { date: '2026-12-17', start: '13:00', end: '14:00', sectionId: 'sec-1', taken: true, students: 10 }],
    missedRolls: [{ date: '2026-12-14', sectionId: 'sec-1' }, { date: '2026-12-16', sectionId: 'sec-1' }],
    activities: [
      { id: 'l1', title: 'Lab 1', kind: 'task', sectionId: 'sec-1', inClass: true, dueAt: '2026-12-15T17:00', students: 10, scored: 3 },
      { id: 'l2', title: 'Lab 2', kind: 'task', sectionId: 'sec-1', inClass: true, dueAt: '2026-12-18T17:00', students: 10, scored: 0 },
      { id: 'l3', title: 'Lab 0', kind: 'task', sectionId: 'sec-1', inClass: true, dueAt: '2026-12-10T17:00', students: 10, scored: 10 },
    ],
    drafts: [{ id: 'd1', title: 'Project proposal', kind: 'task', sectionId: 'sec-1', points: 50, dueAt: '2027-01-06T23:59' }, { id: 'd2', title: 'Quiz 2', kind: 'quiz', sectionId: 'sec-2', points: 20, dueAt: '2026-12-21T23:59' }],
    gradeSheets: [{ sectionId: 'sec-1', status: 'none' }], term: { endDate: '2027-03-27' },
    ...extra,
  });
  const run = async (h, today = '2026-12-17') => (await homeWait({ role: 'teacher' }, { ask: asker({ '/api/home': h }), may: () => false, data, today })).wait;
  const out = await run(home('2026-12-17T14:42'));
  const by = (id) => out.find((x) => x.id === id);
  // Grading, one line per class (Learn's "Waiting more than two weeks" and "Waiting").
  assert.deepEqual([by('grade-sec-1').group, by('grade-sec-1').count, by('grade-sec-1').when, by('grade-sec-1').detail], ['late', 3, '24 days', 'in 2 activities, Exercise 1 waiting longest']);
  assert.deepEqual([by('grade-sec-2').group, by('grade-sec-2').count, by('grade-sec-2').when, by('grade-sec-2').whenNote, by('grade-sec-2').tone], ['waiting', 3, '8 days', 'since 9 December', '']);
  assert.equal(by('grade-sec-1').panel.why, 'Exercise 1 has waited 24 days, since 23 November. Learn counts work waiting more than two weeks as late.');
  assert.deepEqual([by('grade-sec-1').panel.action.label, by('grade-sec-1').panel.action.href], ['Start grading', '/lms/#/assignments/a1'], 'Learn\'s own button: the work waiting longest');
  // Today's roll, not taken and the class over: late, "ended at 10:30 AM", opening Learn's roll side sheet.
  const roll = by('roll-sec-2');
  assert.deepEqual([roll.group, roll.count, roll.system, roll.title, roll.when, roll.tone, roll.href], ['late', 3, 'IT210 A', 'Students to mark on the roll', 'ended at 10:30 AM', 'late', '/lms/#/home?open=roll-sec2']);
  assert.equal(roll.detail, 'Web Development, 9:00 to 10:30 AM in Lab 3 · last taken 15 December');
  assert.ok(!by('roll-sec-1'), 'a roll already taken is not on the list');
  // The rest of Learn's "Waiting": this week's rolls, scores for work done in class (only once it is done), drafts.
  assert.deepEqual([by('missed-sec-1').count, by('missed-sec-1').title, by('missed-sec-1').detail, by('missed-sec-1').when, by('missed-sec-1').whenNote], [2, 'Rolls not taken', 'Monday 14 December and Wednesday 16 December', '3 days', 'since 14 December']);
  assert.deepEqual([by('scores-l1').count, by('scores-l1').title, by('scores-l1').detail, by('scores-l1').when, by('scores-l1').whenNote, by('scores-l1').href], [7, 'Scores to enter for work done in class', 'Lab 1 · 3 of 10 students have a score', '2 days', 'done 15 December', '/lms/#/assignments/l1']);
  assert.ok(!by('scores-l2') && !by('scores-l3'), 'not done yet, or every score in');
  assert.deepEqual([by('drafts-sec-1').title, by('drafts-sec-1').detail, by('drafts-sec-1').when, by('drafts-sec-1').tone], ['Draft to publish', 'Project proposal, 50 points · students cannot see it yet', 'in 20 days', '']);
  assert.equal(by('drafts-sec-1').whenNote, 'due 6 January', 'the days first, then the date');
  assert.deepEqual([by('drafts-sec-2').when, by('drafts-sec-2').whenNote, by('drafts-sec-2').tone, by('drafts-sec-2').href], ['in 4 days', 'due 21 December', 'soon', '/lms/#/quizzes/d2/edit'], 'due within seven days: soon');
  // Learn's captions: work waiting more than two weeks says its rule; today's roll is plain "Late".
  assert.deepEqual([by('grade-sec-1').caption, by('roll-sec-2').caption || ''], ['Late: waiting more than two weeks', '']);
  assert.ok(!by('grade-sheets'), 'no grade sheet is due before the term ends');
  assert.deepEqual(out.map((x) => x.group), ['late', 'late', 'waiting', 'waiting', 'waiting', 'waiting', 'waiting'], 'late first');
  for (const x of out) assert.doesNotMatch(`${x.when} ${x.whenNote} ${x.panel?.why || ''}`, /\bago\b|the first|the oldest|the last/);
  // Before and during the class: soon from an hour before, and while it runs; plain earlier.
  const at = async (hhmm) => (await run(home(`2026-12-17T${hhmm}`))).find((x) => x.id === 'roll-sec-2');
  assert.deepEqual([(await at('07:00')).when, (await at('07:00')).tone, (await at('07:00')).group], ['at 9:00 AM', '', 'due']);
  assert.deepEqual([(await at('08:15')).when, (await at('08:15')).tone], ['in 45 minutes', 'soon']);
  assert.deepEqual([(await at('09:30')).when, (await at('09:30')).tone, (await at('09:30')).group], ['now', 'soon', 'due']);
  // After the term ends, grade sheets not yet submitted.
  const ended = (await run(home('2027-03-30T09:00'), '2027-03-30')).find((x) => x.id === 'grade-sheets');
  assert.deepEqual([ended.title, ended.detail, ended.when, ended.whenNote], ['Grade sheet to submit', 'IT201 A', '3 days', 'term ended 27 March']);
});

test('a student\'s and a parent\'s due dates: soon within seven days (as Learn), and under "Late" the days past the date, not "late" twice', async () => {
  const cls = { id: 's1', name: 'A', course: { code: 'IT201', title: 'Programming' } };
  const act = (dueAt, extra = {}) => ({ id: dueAt, title: `Due ${dueAt.slice(5, 10)}`, kind: 'task', sectionId: 's1', class: cls, dueAt, ...extra });
  const student = async (due) => (await homeWait({ role: 'student' }, { ask: asker({ '/api/home': { due }, '/api/academic/my/requests': [] }), may: () => false, data, today: '2026-12-17' })).wait[0];
  const soon = await student([act('2026-12-22T23:59')]);
  assert.deepEqual([soon.group, soon.when, soon.whenNote, soon.tone], ['due', 'in 5 days', 'due Tuesday', 'soon'], 'Learn\'s note: the weekday within the week');
  assert.deepEqual([(await student([act('2026-12-25T23:59')])).tone], ['']);
  const late = await student([act('2026-12-14T23:59', { overdue: true }), act('2026-12-22T23:59')]);
  assert.deepEqual([late.group, late.when, late.whenNote, late.tone], ['late', '3 days', 'was due 14 December', 'late']);
  assert.deepEqual(late.panel.rows.items.map((r) => [r.n, r.tone]), [['3 days late', 'late'], ['in 5 days', 'soon']]);
  const today = await student([act('2026-12-17T23:59')]);
  assert.deepEqual([today.group, today.when, today.tone], ['late', 'due today', 'late']);
  // A parent: an activity past its date, and absences from the school's alert.
  const home = {
    passingGrade: 75, absenceAlert: 3,
    children: [{
      student: { id: 'k1', name: 'Carlo Reyes' },
      activities: [{ class: cls, items: [{ title: 'Essay', kind: 'task', state: 'missing', dueAt: '2026-12-10T17:00' }, { title: 'Quiz 1', kind: 'quiz', state: 'due', dueAt: '2026-12-24T23:59' }] }],
      attendance: { absent: 3, classes: [{ days: [{ date: '2026-12-01', status: 'absent' }, { date: '2026-12-05', status: 'absent' }, { date: '2026-11-20', status: 'absent' }] }] },
    }],
  };
  const out = await homeWait({ role: 'guardian' }, { ask: asker({ '/api/guardian/home': home }), may: () => false, data, today: '2026-12-17' });
  const past = out.wait.find((x) => x.id.startsWith('child-late'));
  assert.deepEqual([past.when, past.whenNote, past.tone], ['7 days', 'due 10 December', 'late'], 'a past date in full, as on Learn');
  const week = out.wait.find((x) => x.id.startsWith('child-due'));
  assert.deepEqual([week.when, week.tone], ['in 7 days', 'soon']);
  const absent = out.wait.find((x) => x.id === 'child-absent-k1');
  assert.deepEqual([absent.count, absent.when, absent.whenNote], [3, '12 days', 'absent on 5 December']);
});

test('enlisted students to assess: by the date enrollment closes (soon within seven days); past it, the days since under "Late"', async () => {
  const run = async (today) => (await homeWait({ role: 'registrar' }, { ask: asker({ '/api/academic/assessments': { counts: { enlisted: 16 } }, '/api/academic/requests': [], '/api/academic/grade-sheets?status=approved': { sheets: [] } }), may: (p) => ['academic.view', 'academic.records'].includes(p), data, today })).wait.find((x) => x.id === 'assess');
  const early = await run('2026-12-17');
  assert.deepEqual([early.group, early.when, early.whenNote, early.tone], ['waiting', 'in 20 days', 'enrollment closes 6 January', '']);
  assert.equal((await run('2027-01-01')).tone, 'soon');
  const past = await run('2027-01-10');
  assert.deepEqual([past.group, past.when, past.whenNote, past.tone], ['late', '4 days', 'enrollment closed 6 January', 'late']);
});

test('My day\'s items on the home: days with no record cost pay, returned requests are late, applicants to rate are due', async () => {
  const day = {
    noRecord: [{ date: '2026-12-04', daysAgo: 13, payslip: { deducted: 1955.23, payDate: '2026-12-15' } }],
    pending: [{ id: 'q1', kind: 'leave', status: 'returned', typeName: 'Vacation Leave', startDate: '2026-12-21', endDate: '2026-12-21', decidedOn: '2026-12-16' }, { id: 'q2', kind: 'merf', status: 'pending', typeName: 'Missing time entries (MERF)', startDate: '2026-12-10', endDate: '2026-12-10', filedOn: '2026-12-14', waitingDays: 3 }],
  };
  const board = { openings: [{ id: 'o1', title: 'Instructor I', status: 'open', closingDate: '2026-12-19', toDo: 2 }] };
  const out = await homeWait({ role: 'staff', employeeId: 'e1' }, { ask: asker({ '/api/hris/me/day': day, '/api/hris/assess': board }), may: () => false, data, today: '2026-12-17' });
  const pay = out.wait.find((x) => x.group === 'pay');
  assert.deepEqual([pay.title, pay.when, pay.whenNote, pay.tone, pay.href], ['Friday 4 December has no attendance record', '13 days', 'since 4 December', 'late', '/hris/#/me?open=norec-2026-12-04']);
  assert.match(pay.detail, /−₱1,955\.23 on your 15 December payslip/);
  const back = out.wait.find((x) => x.id === 'req-q1');
  assert.deepEqual([back.group, back.title, back.tone], ['late', 'Your vacation leave, Monday 21 December', 'late']);
  const rate = out.wait.find((x) => x.id === 'rate-o1');
  assert.deepEqual([rate.group, rate.count, rate.when, rate.whenNote, rate.tone], ['due', 2, 'in 2 days', 'closes 19 December', 'soon']);
  assert.deepEqual(out.passed.map((x) => [x.title, x.when, x.whenNote]), [['Your time correction, Thursday 10 December', '3 days', 'filed 14 December']]);
  assert.deepEqual(out.wait.map((x) => x.group), ['late', 'pay', 'due'], 'late, then costing pay, then due');
  // Several days: one line, its side sheet listing each day, each opening My day's own sheet.
  const two = await homeWait({ role: 'staff', employeeId: 'e1' }, { ask: asker({ '/api/hris/me/day': { noRecord: [day.noRecord[0], { date: '2026-12-08', daysAgo: 9, payslip: null }], pending: [] } }), may: () => false, data, today: '2026-12-17' });
  assert.deepEqual([two.wait[0].count, two.wait[0].when, two.wait[0].whenNote], [2, '13 days', 'since 4 December']);
  assert.deepEqual(two.wait[0].panel.rows.items.map((r) => r.nNote), ['13 days, since 4 December', '9 days, since 8 December']);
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
  // The age first, then the day it counts from; the limit is the caption's rule, as on Finance.
  assert.deepEqual([v.group, v.when, v.whenNote, v.tone, v.caption], ['late', '25 days', 'since 22 November', 'late', 'Late: past the 3-day limit']);
  assert.equal(v.panel.why, 'It has been with you longer than the 3-day limit.', 'one voucher: said of it, not of "the oldest"');
});

test('Finance: the figure Finance shows (the full amount, net only to the cashier), and its late cash advances, draft entries and month-end steps', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const dv = { id, status: 'draft', submitted: true, gross: 34000, net: 32300, date: '2026-12-16', no: '', payee: { name: 'Kalinisan Cooperative' } };
  const day = {
    limitDays: 3,
    sheet: {
      caps: { late: 'Late', waiting: 'Waiting', close: 'To close November' },
      items: [
        { id: `adv-${'9'.repeat(8)}-2222-3333-4444-555555555555`, kind: 'advance', bucket: 'late', office: 'accounts', amount: 18500, fig: '₱18,500.00', title: 'Cash advance to liquidate', detail: 'Juan Dela Cruz · travel', when: '15 days', whenNote: 'due 2 December', tone: 'late', panel: 'adv-x', href: '#/advances' },
        { id: `boxc-${id}`, kind: 'certify', bucket: 'waiting', amount: 34000, fig: '₱34,000.00', when: '1 day', whenNote: 'limit: 3 days', days: -1.9, tone: '', panel: `boxc-${id}` },
        { id: 'jev-1', kind: 'journal', bucket: 'waiting', amount: 18250, fig: '₱18,250.00', title: 'Draft journal entry to post', detail: 'Water, dated 16 December', when: '1 day', whenNote: 'since 16 December', tone: '', panel: '', href: '#/journals/1' },
        { id: 'recon', kind: 'recon', bucket: 'close', amount: null, fig: '4 accounts', title: 'Bank accounts to reconcile', detail: 'November', when: '0 of 4 done', tone: '', panel: '', href: '#/bank-recon?month=2026-11' },
        { id: 'orders', kind: 'orders', bucket: 'today', amount: null, fig: '6 orders', title: 'Orders of payment to receive', href: '#/orders' },
      ],
    },
  };
  const out = await homeWait({ id: 'u3', role: 'accountant' }, {
    ask: asker({ '/api/finance/dashboard': { day }, '/api/finance/dvs?status=open&limit=10000': [dv] }),
    may: (p) => ['finance.view', 'finance.accounts'].includes(p), data, today: '2026-12-17',
  });
  const by = (x) => out.wait.find((w) => w.id === x);
  const v = by('vouchers');
  assert.deepEqual([v.fig, v.count, v.detail, v.when, v.whenNote, v.href], ['₱34,000.00', 1, 'to Kalinisan Cooperative', '1 day', 'since 16 December', `/finance/#/dashboard?open=boxc-${id}`], 'Finance\'s figure, not the net; the age with its day');
  const adv = out.wait.find((w) => w.title === 'Cash advance to liquidate');
  assert.deepEqual([adv.group, adv.fig, adv.when, adv.whenNote, adv.tone, adv.href], ['late', '₱18,500.00', '15 days', 'due 2 December', 'late', '/finance/#/dashboard?open=adv-x']);
  assert.deepEqual([by('fin-jev-1').group, by('fin-jev-1').fig, by('fin-jev-1').href], ['waiting', '₱18,250.00', '/finance/#/journals/1']);
  assert.deepEqual([by('fin-recon').group, by('fin-recon').caption, by('fin-recon').fig, by('fin-recon').count], ['close', 'To close November', '4 accounts', 4]);
  assert.ok(!by('fin-orders'), 'only the lines that are late, to decide or to close the month');
  assert.deepEqual(out.wait.map((x) => x.group), ['late', 'waiting', 'waiting', 'close']);
  // The cashier pays the net amount: that is the figure there.
  const pay = await homeWait({ id: 'u4', role: 'cashier' }, {
    ask: asker({ '/api/finance/dashboard': { day: { limitDays: 3, sheet: { items: [] } } }, '/api/finance/dvs?status=open&limit=10000': [{ ...dv, status: 'approved' }, { ...dv, id: 'x', status: 'approved', payee: { name: 'Other' } }] }),
    may: (p) => ['finance.view', 'finance.disburse'].includes(p), data, today: '2026-12-17',
  });
  assert.equal(pay.wait[0].detail, '₱64,600.00 net in all, to Kalinisan Cooperative and Other');
});

test('People: due dates already past, one line each, as on the HR dashboard', async () => {
  const hr = { work: { overdue: [{ key: 'step:e1:2026-12-12', ruleName: 'Step increment', due: '2026-12-12', daysLeft: -5, detail: '3 years from Dec 12, 2023', employee: { name: 'Arlene Sarmiento' } }] } };
  const out = await homeWait({ role: 'hr' }, { ask: asker({ '/api/hris/dashboard': hr }), may: (p) => ['hris.due', 'hris.dashboard'].includes(p), data, today: '2026-12-17' });
  const x = out.wait[0];
  assert.deepEqual([x.group, x.title, x.detail, x.when, x.whenNote, x.tone, x.href], ['late', 'Step increment to prepare', 'Arlene Sarmiento · 3 years from 12 December 2023', '5 days', 'due 12 December', 'late', '/hris/#/due-dates']);
});

test('Academic: old-records batches to check, by someone who did not prepare them, as on Academic', async () => {
  const batch = { id: 'b1', no: 'OR-2026-0002', note: 'Paper transcript on file', rows: 1, students: 1, createdAt: '2026-12-16T07:45:00Z', preparedByIds: ['reg'] };
  const run = (user) => homeWait(user, { ask: asker({ '/api/academic/dashboard': { oldRecords: [batch] }, '/api/academic/grade-sheets?status=submitted': { sheets: [] }, '/api/academic/changes': [] }), may: (p) => ['academic.view', 'grades.approve'].includes(p), data, today: '2026-12-17' });
  const x = (await run({ id: 'dean', role: 'dean' })).wait[0];
  assert.deepEqual([x.group, x.fig, x.title, x.detail, x.when, x.whenNote, x.href], ['waiting', '1', 'Old-records batch OR-2026-0002 to check', '1 row for 1 student · paper transcript on file', '1 day', 'since 16 December', '/academic/#/old-records/b1']);
  assert.equal((await run({ id: 'reg', role: 'dean' })).wait.length, 0, 'not by the one who prepared it');
  assert.equal((await run({ id: 'adm', role: 'admin' })).wait.length, 0, 'not by the administrator\'s account');
});

test('a side sheet of one item says it has waited, not "the oldest"', async () => {
  const one = [{ studentId: 's1', termId: 't1', createdAt: '2026-11-30T08:00:00Z', section: section('GE102', 'A', 40, 10), student: { name: 'Student One' } }];
  const e = (await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/enrollments?status=pending': one }), may: (p) => p === 'enrollment.manage', data, today: '2026-12-17' })).wait[0];
  assert.equal(e.panel.why, 'The request has waited 17 days.');
  const apps = [{ name: 'A', appliedAt: '2026-12-11T01:00:00Z' }];
  const a = (await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/users?role=student&status=pending': apps }), may: (p) => p === 'students.manage', data, today: '2026-12-17' })).wait[0];
  assert.equal(a.panel.why, 'The application has waited 6 days, since 11 December.');
  const two = [...apps, { name: 'B', appliedAt: '2026-12-12T01:00:00Z' }];
  assert.match((await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/users?role=student&status=pending': two }), may: (p) => p === 'students.manage', data, today: '2026-12-17' })).wait[0].panel.why, /^The oldest has waited 6 days/);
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
  assert.deepEqual([due.count, due.when, due.whenNote, due.tone], [1, 'in 5 days', 'closes Tuesday', 'soon'], 'within seven days: soon, as on Learn');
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
  const ids = (f) => f.wait.map((x) => x.id.replace(/-[0-9a-f-]{36}$/, ''));
  const registrar = await fig('registrar.demo');
  assert.ok(ids(registrar).includes('enrollment'), 'the registrar: enrollment requests');
  const teacher = await fig('teacher.demo');
  assert.ok(ids(teacher).includes('grade') && !ids(teacher).includes('enrollment'), 'a teacher: work to grade, no enrollment');
  assert.ok(ids(teacher).includes('scores') && ids(teacher).includes('drafts'), 'a teacher: Learn\'s scores to enter and drafts to publish too');
  const student = await fig('student.demo');
  assert.ok(student.wait.some((x) => x.id.startsWith('class-')), 'a student: their classes\' activities');
  assert.ok(!ids(student).some((id) => ['enrollment', 'leave', 'grade', 'vouchers'].includes(id)), 'a student: their own work only');
  const staff = await fig('staff.demo');
  assert.ok(staff.wait.some((x) => x.group === 'pay'), 'an employee: My day\'s days with no record, not "nothing waits"');
  const hr = await fig('hr.demo');
  assert.ok(ids(hr).includes('leave') && !hr.wait.some((x) => x.system === 'Finance'), 'HR: requests to decide, nothing of Finance');
  // What the modules show as late or to decide is on the home too (Finance, People, Academic).
  const cashier = await fig('cashier.demo');
  const accountant = await fig('accountant.demo');
  const dean = await fig('dean.demo');
  for (const f of [cashier, accountant]) assert.ok(f.wait.some((x) => x.title === 'Cash advance to liquidate' && x.group === 'late'), 'a late cash advance');
  assert.ok(accountant.wait.some((x) => x.group === 'close') && accountant.wait.some((x) => x.title === 'Draft journal entry to post'), 'the accountant: a draft entry and the steps to close the month');
  assert.ok(hr.wait.some((x) => x.id.startsWith('due-') && x.group === 'late'), 'HR: a due date already past');
  assert.ok(dean.wait.some((x) => x.title.startsWith('Old-records batch')) && dean.wait.some((x) => x.title.startsWith('Students\' grades to approve')), 'the dean: an old-records batch, and grades by students');
  const parent = await fig('parent.demo');
  assert.ok(parent.children.length > 0 && parent.children.every((k) => k.name && k.id), 'a parent: their children');
  assert.ok(!('children' in registrar));
  const order = { late: 0, pay: 1, due: 2, waiting: 3, close: 4, new: 5 };
  for (const f of [registrar, teacher, student, hr, parent, cashier, accountant, dean]) {
    for (const x of [...f.wait, ...f.passed]) assert.ok(x.count > 0 && x.title && x.href.startsWith('/'), x.id);
    assert.deepEqual(f.wait.map((x) => order[x.group]), f.wait.map((x) => order[x.group]).sort((a, b) => a - b), 'late first');
  }
  await assert.rejects(env.client().get('/api/hub/figures'), status(401));
});

// The ATLAS home's day sheet ("Waiting for you", server/home-wait.js): every queue the person has, worked out
// through each system's own routes as the person, grouped by time. An item reads as on its own dashboard: "late" by
// that dashboard's rule (the Admin panel's term start, HR's leave start, Learn's two weeks, Finance's limit and days to
// deposit), the age in words, and the note naming the date it counts from.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeWait, ageWords, dueWords, dueTone, listWords, dayMonth, LEARN_LATE_DAYS, SOON_DAYS } from '../server/home-wait.js';
import { hrSheet, payrollSheet, isPayrollDesk } from '../server/hris-dashboard.js';
import { academicSheet } from '../server/academic.js';
import { adminSheet } from '../server/admin.js';
import { userCan } from '../shared/roles.js';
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

test('words: ages, due dates, lists and dates as people say them', () => {
  assert.deepEqual([ageWords(0), ageWords(1), ageWords(25)], ['today', '1 day', '25 days']);
  assert.deepEqual([dueWords(-2), dueWords(0), dueWords(1), dueWords(5)], ['2 days late', 'today', 'tomorrow', 'in 5 days']);
  assert.deepEqual([listWords(['A']), listWords(['A', 'B']), listWords(['A', 'B', 'C', 'D'], 2)], ['A', 'A and B', 'A and 3 more']);
  assert.deepEqual([dayMonth('2026-11-23'), dayMonth('2026-11-23', true)], ['23 November', '23 Nov']);
  // One rule for due dates (as dash.js dueTone): due today or past is late, within seven days soon, later plain.
  assert.equal(SOON_DAYS, 7);
  assert.deepEqual([-3, 0, 1, 7, 8, null].map(dueTone), ['late', 'soon', 'soon', 'soon', '', ''], 'due today is not late');
});

test('the Admin panel\'s own lines: enrollment requests late once classes began while they waited, waitlists, applicants', async () => {
  const dash = (pendingOldestAt, extra = {}) => ({
    today: '2026-12-17', term: { ...data.terms[0], open: true }, pending: 3, pendingStudents: 2, pendingOldestAt, pendingTop: [{ code: 'GE102', n: 2 }, { code: 'PE101', n: 1 }],
    waitlists: [{ id: 'sec9', code: 'IT210', name: 'A', title: 'Web Development', teacher: 'Ana Ramos', taken: 40, capacity: 40, waitlisted: 4, since: '2026-11-22T08:00:00Z', otherSections: 0 }],
    applicants: 2, applicantsOldest: { name: 'Mae Javier', program: 'BSIT', appliedAt: '2026-12-11T01:00:00Z' }, noSection: 0, noSectionNames: [], unassigned: 0, ...extra,
  });
  const may = (p) => ['dashboard', 'enrollment.manage', 'students.manage'].includes(p);
  const run = async (d) => (await homeWait({ role: 'registrar' }, { ask: asker({ '/api/admin/dashboard': d }), may, data, today: d.today })).wait;
  const out = await run(dash('2026-11-22T08:00:00Z'));
  const e = out.find((x) => x.id === 'admin-panel-enrollment');
  assert.deepEqual([e.group, e.count, e.fig, e.when, e.whenNote, e.tone, e.href], ['late', 3, '3', '25 days', 'since 22 November', 'late', '/admin#/enrollment?status=pending']);
  assert.equal(e.detail, 'From 2 students, most for GE102 (2) and PE101 (1) · approving confirms the seat');
  const w = out.find((x) => x.id === 'admin-panel-waitlist-sec9');
  assert.deepEqual([w.group, w.count, w.title, w.href], ['late', 4, 'Students on the waitlist for IT210\u00a0A', '/admin#/dashboard?open=waitlist-it210-a'], 'the Admin panel\'s own side sheet');
  const a = out.find((x) => x.id === 'admin-panel-applicants');
  assert.deepEqual([a.group, a.count, a.when, a.whenNote], ['waiting', 2, '6 days', 'since 11 December']);
  // The same lines as the Admin panel's own (server/admin.js adminSheet): one source of the rules.
  assert.deepEqual(out.map((x) => x.title), adminSheet(dash('2026-11-22T08:00:00Z'), { can: may }).map((l) => l.title));
  // Sent after classes began: only waiting, as on the Admin panel.
  assert.equal((await run(dash('2026-11-30T08:00:00Z'))).find((x) => x.id === 'admin-panel-enrollment').group, 'waiting');
});

test('ages count from a day in Philippine time, and the note names it; a grade sheet is one decision whatever its students', async () => {
  // Sent at 7 AM on 30 September in Manila (23:00 UTC the day before).
  const sheet = { code: 'GE101', section: 'A', title: 'Purposive Communication', teacher: 'Ana Ramos', termName: '1st Semester', termEnded: true, students: 40, submittedAt: '2026-09-29T23:00:00Z', sectionId: 'sec1' };
  const d = { today: '2026-12-17', term: null, submittedSheets: [sheet], approvedSheets: [], changes: [], oldRecords: [], drafts: [], requests: { office: 0 }, fees: null };
  const out = await homeWait({ id: 'dean', role: 'dean' }, { ask: asker({ '/api/academic/dashboard': d }), may: (p) => ['academic.view', 'grades.approve'].includes(p), data, today: '2026-12-17' });
  const s = out.wait.find((x) => x.id === 'academic-sheet-sec1');
  assert.deepEqual([s.group, s.when, s.whenNote, s.tone], ['late', '78 days', 'since 30 September', 'late']);
  // As on Academic's dashboard: the students whose grades wait as the figure, one decision as the count, its caption,
  // and Academic's own side sheet.
  assert.deepEqual([s.fig, s.count, s.title, s.caption, s.href], ['40', 1, 'Students\' grades to approve: GE101\u00a0A', 'Late: the registrar cannot post until you decide', '/academic/#/dashboard?open=sheet-ge101-a']);
  assert.equal(s.detail, 'Purposive Communication, Ana Ramos · 1st Semester');
});

test('requests to decide read as on the HR dashboard: one line each, no leave type, late once the leave began, soon within seven days; not one\'s own', async () => {
  const req = (id, start, extra = {}) => ({ id, kind: 'leave', typeName: 'Sick Leave', employeeId: `e-${id}`, name: 'Ana Cruz', office: 'Guidance Office', startDate: start, endDate: start, days: 1, filedOn: '2026-12-13', ...extra });
  const run = async (requests, user = { role: 'hr' }) => (await homeWait(user, { ask: asker({ '/api/hris/dashboard': { date: '2026-12-17', work: { requests } } }), may: (p) => p === 'hris.dashboard', data, today: '2026-12-17' })).wait;
  const out = await run([req('a', '2026-12-16'), req('b', '2026-12-18', { days: 4, endDate: '2026-12-23' }), req('c', '2026-12-28')]);
  const by = (id) => out.find((x) => x.id === `people-req-${id}`);
  assert.deepEqual([by('a').group, by('a').when, by('a').whenNote, by('a').tone], ['late', 'began 16 December', 'filed 13 December', 'late']);
  assert.deepEqual([by('b').group, by('b').fig, by('b').count, by('b').title, by('b').when, by('b').tone], ['waiting', '4', 1, 'Days of leave for Ana Cruz', 'starts tomorrow', 'soon'], 'one decision; the figure its days');
  for (const x of out) assert.doesNotMatch(`${x.title} ${x.detail}`, /sick/i, 'the leave type only in the side sheet of the request');
  assert.deepEqual([by('c').when, by('c').tone, by('c').href], ['in 11 days', '', '/hris/#/dashboard?open=req-c'], 'opens HR\'s own side sheet');
  assert.equal((await run([req('d', '2026-12-28', { kind: 'merf', escalatedAt: '2026-12-15', waitingDays: 9 })]))[0].tone, 'late', 'escalated');
  // One's own request is decided by someone else: not on one's own home.
  assert.deepEqual((await run([req('a', '2026-12-16')], { role: 'hr', employeeId: 'e-a' })), []);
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
  assert.deepEqual([roll.group, roll.count, roll.fig, roll.system, roll.title, roll.when, roll.tone, roll.href], ['late', 1, '3', 'IT210 A', 'Students to mark on the roll', 'ended at 10:30 AM', 'late', '/lms/#/home?open=roll-sec2']);
  assert.equal(roll.detail, 'Web Development, 9:00 to 10:30 AM in Lab 3 · last taken 15 December');
  assert.ok(!by('roll-sec-1'), 'a roll already taken is not on the list');
  // The rest of Learn's "Waiting": this week's rolls, scores for work done in class (only once it is done), drafts.
  assert.deepEqual([by('missed-sec-1').count, by('missed-sec-1').title, by('missed-sec-1').detail, by('missed-sec-1').when, by('missed-sec-1').whenNote], [2, 'Rolls not taken', 'Monday 14 December and Wednesday 16 December', '3 days', 'since 14 December']);
  assert.deepEqual([by('scores-l1').fig, by('scores-l1').title, by('scores-l1').detail, by('scores-l1').when, by('scores-l1').whenNote, by('scores-l1').href], ['7', 'Scores to enter for work done in class', 'Lab 1 · 3 of 10 students have a score', '2 days', 'done 15 December', '/lms/#/assignments/l1']);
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
  assert.deepEqual([today.group, today.when, today.tone], ['due', 'due today', 'soon'], 'due later today is not late yet');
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
  assert.deepEqual([absent.count, absent.fig, absent.caption, absent.when, absent.whenNote], [1, '3', 'Behind in class', '12 days', 'absent on 5 December'], 'one thing to look at; its figure the absences');
});

test('the registrar\'s Academic lines: enlisted students by the date enrollment closes; records waiting for the dean under the rule', async () => {
  const term = { name: '1st Semester', startDate: '2026-11-23', endDate: '2027-03-20', enrollStart: '2026-11-01', enrollEnd: '2027-01-06' };
  const dash = (today) => ({ today, term, submittedSheets: [{ code: 'GE101', section: 'A', title: 'Purposive Communication', teacher: 'Ana Ramos', termName: '2nd Semester', termEnded: true, students: 63, submittedAt: '2026-09-29T23:00:00Z', sectionId: 's1' }], approvedSheets: [], changes: [], oldRecords: [], drafts: [{ id: 'c1', code: 'BSED', series: '2027', program: 'BSED', students: 22, filled: [] }], requests: { office: 0 }, requestsUnpaid: 0, fees: { enlisted: 16 }, noCurriculumReady: 0, requirementsMissing: 0, graduationsPending: 0 });
  const run = async (today) => homeWait({ id: 'reg', role: 'registrar' }, { ask: asker({ '/api/academic/dashboard': dash(today) }), may: (p) => ['academic.view', 'academic.records', 'academic.curricula'].includes(p), data, today });
  const early = (await run('2026-12-17')).wait.find((x) => x.id === 'academic-assess');
  assert.deepEqual([early.group, early.count, early.when, early.whenNote, early.tone], ['waiting', 16, 'in 20 days', 'enrollment closes 6 January', '']);
  assert.equal((await run('2027-01-01')).wait.find((x) => x.id === 'academic-assess').tone, 'soon');
  const out = await run('2026-12-17');
  assert.deepEqual(out.passed.map((x) => x.title), ['BSED students wait for the BSED 2027 curriculum', 'GE101\u00a0A grade sheet, waiting for the dean\'s approval'], 'with others, as on Academic');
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

test('Finance: every line of the Finance dashboard\'s sheet, with its captions, figure and side sheet; one document is one item', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const day = (caps, items) => ({ day: { limitDays: 3, sheet: { caps, items } } });
  const items = [
    { id: `adv-${id}`, kind: 'advance', bucket: 'late', amount: 18500, fig: '₱18,500.00', title: 'Cash advance to liquidate', detail: 'Juan Dela Cruz · travel', when: '15 days', whenNote: 'due 2 December', tone: 'late', panel: `adv-${id}`, href: '#/advances' },
    { id: 'unreported', kind: 'receipts', bucket: 'today', amount: 3100, fig: '₱3,100.00', title: '6 receipts not yet reported', when: '1 day', whenNote: 'since 16 December', href: '#/rcds', panel: '' },
    { id: 'orders', kind: 'orders', bucket: 'today', amount: null, fig: '6 orders', title: 'Orders of payment to receive', href: '#/orders', panel: '' },
    { id: 'jev-1', kind: 'journal', bucket: 'waiting', amount: 18250, fig: '₱18,250.00', title: 'Draft journal entry to post', when: '1 day', whenNote: 'since 16 December', panel: '', href: '#/journals/1' },
    { id: 'over-ADM', kind: 'plan', bucket: 'plans', amount: 180300, fig: '₱180,300.00', title: 'Administrative Services plans more than it was given', panel: '', href: '#/plan-budget?office=ADM' },
    { id: 'recon', kind: 'recon', bucket: 'close', amount: null, fig: '4 accounts', title: 'Bank accounts to reconcile', when: '0 of 4 done', panel: '', href: '#/bank-recon?month=2026-11' },
  ];
  const caps = { late: 'Late', today: 'Today', waiting: 'Waiting', plans: 'Plans above their allocation', close: 'To close November' };
  const out = await homeWait({ id: 'u3', role: 'cashier' }, { ask: asker({ '/api/finance/dashboard': day(caps, items) }), may: (p) => p === 'finance.view', data, today: '2026-12-17' });
  const by = (x) => out.wait.find((w) => w.id === `fin-${x}`);
  assert.equal(out.wait.length, items.length, 'every line, not a chosen few');
  assert.deepEqual([by(`adv-${id}`).group, by(`adv-${id}`).caption, by(`adv-${id}`).fig, by(`adv-${id}`).count, by(`adv-${id}`).href], ['late', '', '₱18,500.00', 1, `/finance/#/dashboard?open=adv-${id}`]);
  assert.deepEqual([by('unreported').group, by('unreported').caption, by('unreported').count, by('unreported').href], ['due', 'Today', 1, '/finance/#/rcds'], 'six receipts make one report');
  assert.deepEqual([by('orders').count, by('orders').fig], [6, '6 orders'], 'each order is received on its own');
  assert.deepEqual([by('over-ADM').group, by('over-ADM').caption], ['waiting', 'Plans above their allocation']);
  assert.deepEqual([by('recon').group, by('recon').caption, by('recon').count], ['close', 'To close November', 1]);
  assert.deepEqual(out.wait.map((x) => x.group), ['late', 'due', 'due', 'waiting', 'waiting', 'close']);
  // The approving head's own captions: "Past the 3-day limit" and "Within the limit".
  const head = await homeWait({ id: 'u2', role: 'approver' }, {
    ask: asker({ '/api/finance/dashboard': day({ late: 'Past the 3-day limit', waiting: 'Within the limit' }, [{ id: `ap-dv-${id}`, kind: 'approve-dv', bucket: 'late', fig: '₱124,300.00', title: 'Voucher DV 01-2026-11-0001, Box D', when: '25 days', whenNote: 'since 22 November', tone: 'late', panel: `ap-dv-${id}` }]) }),
    may: (p) => ['finance.view', 'finance.approve'].includes(p), data, today: '2026-12-17',
  });
  assert.deepEqual([head.wait[0].caption, head.wait[0].when, head.wait[0].whenNote], ['Past the 3-day limit', '25 days', 'since 22 November']);
});

test('People: HR\'s due dates, clearances, applicants and training to review; the payroll desk\'s late runs and remittances', async () => {
  const hr = { date: '2026-12-17', work: { overdue: [{ key: 'step:e1:2026-12-12', ruleName: 'Step increment', due: '2026-12-12', daysLeft: -5, detail: '3 years from Dec 12, 2023', employee: { name: 'Arlene Sarmiento' } }], clearances: [{ id: 'c1', name: 'Paulo Sison', reason: 'Resignation', separationDate: '2026-12-31', cleared: 4, total: 8, files: 0 }], recruitment: [{ id: 'o1', title: 'Instructor I', closingDate: '2026-12-31', inProgress: 5, byStage: { Screening: 5 } }], ld: { total: 4, applications: 2, idps: 1, records: 1 } } };
  const out = await homeWait({ role: 'hr' }, { ask: asker({ '/api/hris/dashboard': hr }), may: (p) => ['hris.due', 'hris.dashboard', 'leave.approve'].includes(p), data, today: '2026-12-17' });
  const x = out.wait[0];
  assert.deepEqual([x.group, x.title, x.detail, x.when, x.whenNote, x.tone, x.href], ['late', 'Step increment to prepare', 'Arlene Sarmiento · 3 years from 12 December 2023', '5 days', 'due 12 December', 'late', '/hris/#/due-dates']);
  assert.deepEqual(out.wait.map((w) => w.title), hrSheet(hr).map((l) => l.title), 'the HR dashboard\'s lines, all of them');
  assert.deepEqual(out.wait.map((w) => w.title).slice(1), ['Clearance to complete for Paulo Sison', 'Applicants to move forward', 'Learning and development to review']);
  // The payroll desk (prepares payroll, does not run HR): the payroll dashboard's lines.
  const run = { id: 'r1', kind: 'bonus', name: 'Year-end bonus and cash gift 2026', payDate: '2026-11-15', periodStart: '2026-11-01', periodEnd: '2026-11-15', totals: { netPay: 1062463.06, employees: 28 } };
  const pay = { date: '2026-12-17', drafts: [run], remit: [], notSent: [], period: { start: '2026-12-16', end: '2026-12-31', pendingRequests: [], noRecord: [], openEntries: 0 } };
  const desk = await homeWait({ role: 'payroll' }, { ask: asker({ '/api/hris/payroll/dashboard': pay }), may: (p) => ['hris.dashboard', 'payroll.edit', 'payroll.view'].includes(p), data, today: '2026-12-17' });
  assert.deepEqual(desk.wait.map((w) => [w.group, w.fig, w.title, w.when, w.whenNote, w.href]), [['late', '₱1,062,463.06', 'Year-end bonus and cash gift 2026, still a draft', '32 days', 'pay date 15 November', '/hris/#/dashboard?open=run-r1']]);
  assert.deepEqual(payrollSheet(pay).map((l) => l.title), desk.wait.map((w) => w.title));
});

test('Academic: old-records batches to check, by someone who did not prepare them; the dean\'s curriculum to finish; the administrator sees System work', async () => {
  const batch = { id: 'b1', no: 'OR-2026-0002', note: 'Paper transcript on file', rows: 1, students: 1, createdAt: '2026-12-16T07:45:00Z', preparedByIds: ['reg'] };
  const d = { today: '2026-12-17', term: null, submittedSheets: [], approvedSheets: [], changes: [], oldRecords: [batch], drafts: [{ id: 'c1', code: 'BSED', series: '2027', program: 'BSED', students: 22, filled: ['1st Year, First Semester'] }], requests: { office: 0 } };
  const may = (p) => ['academic.view', 'grades.approve', 'academic.curricula'].includes(p);
  const run = (user) => homeWait(user, { ask: asker({ '/api/academic/dashboard': d }), may, data, today: '2026-12-17' });
  const out = (await run({ id: 'dean', role: 'dean' })).wait;
  const x = out.find((w) => w.id === 'academic-old-b1');
  assert.deepEqual([x.group, x.caption, x.fig, x.count, x.title, x.detail, x.when, x.whenNote, x.href], ['waiting', 'To decide', '1', 1, 'Old-records batch OR-2026-0002 to check', '1 row for 1 student · paper transcript on file', '1 day', 'since 16 December', '/academic/#/old-records/b1']);
  const c = out.find((w) => w.id === 'academic-curriculum-c1');
  assert.deepEqual([c.caption, c.fig, c.count, c.title], ['Yours to finish', '22', 1, 'BSED students wait for the BSED 2027 curriculum'], 'the dean\'s curriculum, with the students who wait for it');
  assert.ok(!(await run({ id: 'reg', role: 'dean' })).wait.some((w) => w.id === 'academic-old-b1'), 'not by the one who prepared it');
  assert.deepEqual(academicSheet(d, { userId: 'dean', role: 'dean', can: may }).map((l) => l.title), out.map((w) => w.title));
  // The administrator's account: System work only, not the offices' queues (each still opens from the strip).
  const admin = await homeWait({ id: 'adm', role: 'admin' }, { ask: asker({ '/api/academic/dashboard': d, '/api/system/monitor': { status: { checks: [{ id: 'backup', label: 'Backup', state: 'bad', detail: 'No backup in 7 days.', href: '/admin#/data' }, { id: 'ok', label: 'Fine', state: 'ok' }] } }, '/api/system/locks': [] }), may: () => true, data, today: '2026-12-17' });
  assert.deepEqual(admin.wait.map((w) => [w.system, w.title, w.group, w.href]), [['System', 'Backup', 'late', '/admin#/data']]);
  assert.equal(admin.scope, 'system');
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
  // Learn's parent sheet: "Worth a look"; a request to enroll is with the school (under the rule), red after two weeks.
  assert.equal(out.title, 'Worth a look');
  assert.ok(!out.wait.some((x) => x.id === 'child-req-e1'));
  const req = out.passed.find((x) => x.id === 'child-req-e1');
  assert.deepEqual([req.title, req.when, req.whenNote, req.tone, req.said], ['Request to enroll in PE101 A', '25 days', 'since 22 November', 'late', 'Waiting on the school more than two weeks']);
  const due = out.wait.find((x) => x.group === 'due');
  assert.deepEqual([due.count, due.caption, due.when, due.whenNote, due.tone], [1, 'Due in the next week', 'in 5 days', 'closes Tuesday', 'soon'], 'within seven days: soon, under Learn\'s caption');
  assert.deepEqual(out.next, { title: 'Quiz 1', child: 'Carlo', date: '2026-12-22', when: 'in 5 days', verb: 'closes' });
  assert.deepEqual(out.children.map((c) => [c.name, c.classes, c.due]), [['Carlo Reyes', 4, 2]]);
});

test('only what the person may see: a source refused or not permitted leaves its lines out, never an error', async () => {
  const out = await homeWait({ role: 'hr' }, { ask: asker({}), may: () => true, data, today: '2026-12-17' });
  assert.deepEqual(out, { wait: [], passed: [], unread: [] }, 'refused is not "could not be read"');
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
  assert.ok(ids(registrar).includes('admin-panel-enrollment'), 'the registrar: enrollment requests');
  const teacher = await fig('teacher.demo');
  assert.ok(ids(teacher).includes('grade') && !ids(teacher).includes('admin-panel-enrollment'), 'a teacher: work to grade, no enrollment');
  assert.ok(ids(teacher).includes('scores') && ids(teacher).includes('drafts'), 'a teacher: Learn\'s scores to enter and drafts to publish too');
  const student = await fig('student.demo');
  assert.ok(student.wait.some((x) => x.id.startsWith('class-')), 'a student: their classes\' activities');
  assert.ok(!student.wait.some((x) => /^(admin-panel|academic|people|fin)-/.test(x.id)), 'a student: their own work only, no office\'s queue');
  const staff = await fig('staff.demo');
  assert.ok(staff.wait.some((x) => x.group === 'pay'), 'an employee: My day\'s days with no record, not "nothing waits"');
  const hr = await fig('hr.demo');
  assert.ok(hr.wait.some((x) => x.id.startsWith('people-req-')) && !hr.wait.some((x) => x.system === 'Finance'), 'HR: requests to decide, nothing of Finance');
  const cashier = await fig('cashier.demo');
  const accountant = await fig('accountant.demo');
  const dean = await fig('dean.demo');
  for (const f of [cashier, accountant]) assert.ok(f.wait.some((x) => x.title === 'Cash advance to liquidate' && x.group === 'late'), 'a late cash advance');
  assert.ok(accountant.wait.some((x) => x.group === 'close') && accountant.wait.some((x) => x.title === 'Draft journal entry to post'), 'the accountant: a draft entry and the steps to close the month');
  assert.ok(hr.wait.some((x) => x.system === 'People' && x.group === 'late' && x.href === '/hris/#/due-dates'), 'HR: a due date already past');
  assert.ok(dean.wait.some((x) => x.title.startsWith('Old-records batch')) && dean.wait.some((x) => x.title.startsWith('Students\' grades to approve')), 'the dean: an old-records batch, and grades by students');
  assert.ok(dean.wait.some((x) => x.title === 'BSED students wait for the BSED 2027 curriculum'), 'the dean: the curriculum to finish');
  const parent = await fig('parent.demo');
  assert.ok(parent.children.length > 0 && parent.children.every((k) => k.name && k.id), 'a parent: their children');
  assert.equal(parent.title, 'Worth a look');
  assert.ok(!('children' in registrar));
  const order = { late: 0, pay: 1, due: 2, waiting: 3, close: 4, new: 5 };
  for (const f of [registrar, teacher, student, hr, parent, cashier, accountant, dean]) {
    for (const x of [...f.wait, ...f.passed]) assert.ok(x.count > 0 && x.title && x.href.startsWith('/'), x.id);
    assert.deepEqual(f.wait.map((x) => order[x.group]), f.wait.map((x) => order[x.group]).sort((a, b) => a - b), 'late first');
    assert.deepEqual(f.unread, []);
  }
  await assert.rejects(env.client().get('/api/hub/figures'), status(401));

  // Every line of a person's module dashboards is on their home: Finance's sheet, People's (HR or payroll), Academic's
  // and the Admin panel's, read as that person.
  const roles = ['registrar', 'dean', 'teacher', 'student', 'parent', 'staff', 'cashier', 'accountant', 'budget', 'supply', 'head', 'hr', 'payroll'];
  let checked = 0;
  for (const role of roles) {
    const c = env.client();
    await c.post('/api/hub/login', { username: `${role}.demo`, password: 'demo1234' });
    const home = await c.get('/api/hub/figures');
    const user = env.db.data.users.find((u) => u.username === `${role}.demo`);
    const can = (p) => userCan(user, p);
    const read = (path) => c.get(path).catch((e) => { if (e.status >= 400 && e.status < 500) return null; throw e; });
    const expect = [];
    if (can('finance.view')) {
      const d = await read('/api/finance/dashboard');
      for (const l of d?.day?.sheet?.items || []) expect.push(['Finance', l.title, false]);
    }
    if (can('hris.dashboard')) {
      const desk = isPayrollDesk(can);
      const d = await read(desk ? '/api/hris/payroll/dashboard' : '/api/hris/dashboard');
      if (d) for (const l of desk ? payrollSheet(d) : hrSheet(d, { employeeId: user.employeeId || null })) expect.push(['People', l.title, l.bucket === 'passed']);
    }
    if (can('academic.view') && (can('grades.approve') || can('academic.records') || can('academic.curricula'))) {
      const d = await read('/api/academic/dashboard');
      if (d) for (const l of academicSheet(d, { userId: user.id, role: user.role, can })) expect.push(['Academic', l.title, l.bucket === 'passed']);
    }
    if (can('dashboard')) {
      const d = await read('/api/admin/dashboard');
      if (d) for (const l of adminSheet(d, { can })) expect.push(['Admin panel', l.title, false]);
    }
    for (const [system, title, under] of expect) {
      const list = under ? home.passed : home.wait;
      assert.ok(list.some((x) => x.system === system && x.title === title), `${role}: ${system} "${title}" on the home`);
      checked++;
    }
  }
  assert.ok(checked > 40, `the demo's module lines were checked (${checked})`);
  // The administrator's account: System work, not every office's queue.
  const adm = env.client();
  await adm.post('/api/hub/login', { username: 'admin', password: 'password123' });
  const sys = await adm.get('/api/hub/figures');
  assert.equal(sys.scope, 'system');
  assert.ok(sys.wait.every((x) => x.system === 'System'), 'only System work');
});

test('a module that cannot be read is named, not taken for "nothing waits"; a broken record leaves out only itself', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const fin = { day: { sheet: { caps: { late: 'Late' }, items: [null, { id: 'jev-1', bucket: 'late', fig: '₱18,250.00', title: 'Draft journal entry to post', href: '#/journals/1' }] } } };
  const broken = { date: '2026-12-17', work: { requests: [null] } };
  const may = (p) => ['finance.view', 'hris.dashboard', 'leave.approve'].includes(p);
  const out = await homeWait({ id: 'u1', username: 'hr.one', role: 'hr' }, { ask: asker({ '/api/finance/dashboard': fin, '/api/hris/dashboard': broken }), may, data, today: '2026-12-17' });
  assert.deepEqual(out.wait.map((x) => x.title), ['Draft journal entry to post'], 'the line that could be read stays');
  assert.deepEqual(out.unread.sort(), ['Finance', 'People']);
  assert.ok(errors.mock.calls.some((c) => /ATLAS home: People could not be read/.test(c.arguments[0])), 'logged, with the module named');
  // A route that fails (not a refusal) is unread too; a refusal is only "not yours".
  const failing = async (path) => { if (path === '/api/finance/dashboard') throw new Error('disk'); return null; };
  assert.deepEqual((await homeWait({ id: 'u1', role: 'cashier' }, { ask: failing, may, data, today: '2026-12-17' })).unread, ['Finance']);
  const refusing = async () => { throw Object.assign(new Error('no'), { status: 403 }); };
  assert.deepEqual((await homeWait({ id: 'u1', role: 'cashier' }, { ask: refusing, may, data, today: '2026-12-17' })).unread, []);
});

test('the home follows a change of access at once, and a person\'s own decision leaves their home straight away', async () => {
  const env = setup({ today: '2026-12-17', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  // A guardian's link paused by the school: the next read of their home no longer shows that child.
  const parent = await signIn('parent.demo');
  const before = await parent.get('/api/hub/figures');
  const me = env.db.data.users.find((u) => u.username === 'parent.demo');
  const links = env.db.data.guardianLinks.filter((l) => l.guardianId === me.id && l.status !== 'paused');
  assert.ok(before.children.length > 0 && links.length > 0);
  for (const l of links) await admin.put(`/api/admin/guardian-links/${l.id}`, { status: 'paused' });
  const after = await parent.get('/api/hub/figures');
  assert.ok(after.children.length < before.children.length, 'the paused child is gone at once');
  // HR decides a request: it leaves HR's own home on the next read.
  const hr = await signIn('hr.demo');
  const lines = (await hr.get('/api/hub/figures')).wait.filter((x) => x.id.startsWith('people-req-'));
  assert.ok(lines.length > 0);
  let decided = null;
  for (const x of lines) {
    const id = x.id.slice('people-req-'.length);
    try {
      await hr.post(`/api/hris/requests/${id}/approve`, { note: '' });
      decided = x.id;
      break;
    } catch { /* one the rules hold back (a balance, a document): try the next */ }
  }
  assert.ok(decided, 'one request could be approved');
  assert.ok(!(await hr.get('/api/hub/figures')).wait.some((x) => x.id === decided), 'gone from the home at once');
});

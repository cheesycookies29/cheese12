// The Learn home as a day sheet: what /api/home gives a student and a teacher for it (To do, With the school,
// How you're doing; Waiting for you, today's rolls, Handed in so far), and what /api/guardian/home gives a parent
// (Worth a look), never more than each link and the Modules switches share.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { rollWords, meetsWords, monthsWords, clearWords, attendanceWhy } from '../public/js/portal/views/home-words.js';

const TODAY = '2026-12-17'; // a Thursday: IT210 A meets today; 24 December is a no-class day in the demo school
const status = (code) => (err) => err.status === code;

async function demoSchool() {
  const env = setup({ today: TODAY, options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  return { env, admin, as };
}

test('a student\'s home: what is due with its type and attempts, what waits on the school, and the running figures', async () => {
  const { admin, as } = await demoSchool();
  const student = await as('student.demo');
  const h = await student.get('/api/home');
  assert.equal(h.today, TODAY);
  assert.equal(typeof h.passingGrade, 'number');
  // To do: each activity says what kind it is; a quiz says how many attempts were used, never its access code.
  assert.ok(h.due.length > 0);
  for (const a of h.due) assert.ok(a.typeName, `${a.title} has a type`);
  assert.ok(h.due.some((a) => a.kind === 'quiz' && a.attemptsUsed === 0));
  assert.doesNotMatch(JSON.stringify(h), /accessCode/);
  assert.ok(Array.isArray(h.checking));
  // With the school: the document request with its order of payment, the fees for this term.
  assert.ok(h.documents.length > 0);
  assert.ok(h.documents[0].statusLabel && h.documents[0].typeLabel);
  assert.ok(h.fees.statusLabel);
  assert.ok(h.me.program);
  // How you're doing: the running grade, last term's and the attendance.
  assert.equal(typeof h.average, 'number');
  assert.equal(typeof h.lastTerm.average, 'number');
  assert.ok(h.attendance.meetings > 0);
  assert.ok(Object.values(h.progress).every((p) => 'scored' in p));
  // Coming up: the next class meetings, none before today and none on a day without classes.
  assert.ok(h.meetings.length > 0);
  assert.ok(h.meetings.every((m) => m.date >= TODAY && !h.noClassDays.includes(m.date)));
  assert.ok(h.noClassDays.includes('2026-12-24'));

  // The Modules switches: with grades and attendance off for students, the home says nothing of them.
  const { config } = await admin.get('/api/admin/modules');
  config.grades.student = false;
  config.attendance.student = false;
  await admin.put('/api/admin/modules', { config });
  const off = await student.get('/api/home');
  assert.equal(off.average, undefined);
  assert.equal(off.lastTerm, undefined);
  assert.equal(off.scores, undefined);
  assert.equal(off.attendance, undefined);
});

test('a teacher\'s home: today\'s roll, saved with the attendance screen\'s own rules, and what is waiting', async () => {
  const { as } = await demoSchool();
  const teacher = await as('teacher.demo');
  const h = await teacher.get('/api/home');
  const [roll] = h.rolls;
  assert.ok(roll, 'IT210 A meets today');
  assert.equal(roll.date, TODAY);
  assert.equal(roll.taken, false);
  assert.ok(roll.students > 0);
  assert.ok(h.attendanceMonth.marks > 0);
  // Waiting: grading with how long it has waited, drafts students cannot see, a grade sheet per class.
  assert.ok(h.toGrade.every((x) => x.since && x.typeName));
  assert.ok(h.drafts.some((x) => x.title === 'Project proposal'));
  assert.equal(h.gradeSheets.length, h.classes.length);
  assert.ok(h.standing.some((s) => s.below.length > 0));
  // Handed in so far: every activity of the teacher's classes, with how many handed in and were scored.
  assert.ok(h.activities.length > 0);
  for (const a of h.activities) assert.ok(a.handedIn <= a.students && a.scored <= a.handedIn + (a.inClass ? a.students : 0), a.title);

  // The side sheet saves with the class's attendance endpoint: today is fine, a later day is refused.
  const { students } = await teacher.get(`/api/classes/${roll.sectionId}/attendance`);
  const records = Object.fromEntries(students.map((s) => [s.id, 'present']));
  await teacher.put(`/api/classes/${roll.sectionId}/attendance/${TODAY}`, { records });
  const after = await teacher.get('/api/home');
  // The Today block never says "all in" while the sheet still asks for today's roll.
  const words = (x) => rollWords({ ...x, untaken: x.rolls.filter((r) => !r.taken && r.students) });
  assert.match(words(h), /today\u2019s roll is still to take/);
  assert.doesNotMatch(words(h), /in for every meeting this week/);
  assert.doesNotMatch(words(after), /still to take/);
  assert.equal(after.rolls[0].taken, true);
  assert.equal(after.rolls[0].lastDate, TODAY);
  await assert.rejects(teacher.put(`/api/classes/${roll.sectionId}/attendance/2026-12-18`, { records }), status(400));
  // A student cannot take the roll.
  await assert.rejects((await as('student.demo')).put(`/api/classes/${roll.sectionId}/attendance/${TODAY}`, { records }), (e) => e.status === 403 || e.status === 404);
});

test('a parent\'s home: one entry per linked student, with only the views that link and the Modules switches share', async () => {
  const { admin, as } = await demoSchool();
  const parent = await as('parent.demo');
  const h = await parent.get('/api/guardian/home');
  assert.equal(h.today, TODAY);
  assert.ok(Array.isArray(h.events));
  const byName = Object.fromEntries(h.children.map((c) => [c.student.name.split(' ')[0], c]));
  const carlo = byName.Carlo;
  const kevin = byName.Kevin;
  assert.deepEqual(carlo.views, ['enrollment', 'schedule', 'grades', 'attendance', 'activities']);
  for (const v of carlo.views) assert.ok(carlo[v], `Carlo's ${v}`);
  assert.ok(carlo.enrollment.requests.every((r) => r.statusLabel && r.history.length > 0));
  // Kevin's link shares grades, attendance and activities only: nothing of his enrollment or timetable.
  assert.deepEqual(kevin.views, ['grades', 'attendance', 'activities']);
  assert.equal(kevin.enrollment, undefined);
  assert.equal(kevin.schedule, undefined);
  // Fees are not a view guardians can be given: the home has none.
  assert.doesNotMatch(JSON.stringify(h), /"fees"|balance|assessed/);

  // A link changed to grades only: the rest goes.
  const [link] = await admin.get(`/api/admin/students/${carlo.student.id}/guardians`);
  await admin.put(`/api/admin/guardian-links/${link.id}`, { views: { grades: true } });
  let again = (await parent.get('/api/guardian/home')).children.find((c) => c.student.id === carlo.student.id);
  assert.deepEqual(again.views, ['grades']);
  for (const v of ['enrollment', 'schedule', 'attendance', 'activities']) assert.equal(again[v], undefined, v);
  // Grades off for all guardians in Modules: no grades for anyone.
  const { config } = await admin.get('/api/admin/modules');
  config.grades.guardian = false;
  await admin.put('/api/admin/modules', { config });
  const now = await parent.get('/api/guardian/home');
  assert.ok(now.children.every((c) => c.grades === undefined && !c.views.includes('grades')));
  // Only guardians have this home.
  await assert.rejects((await as('student.demo')).get('/api/guardian/home'), status(403));
  await assert.rejects((await as('teacher.demo')).get('/api/guardian/home'), status(403));
});

test('the teacher\'s Today words: missing rolls earlier this week and today\'s, said together', () => {
  const base = { classes: [{}], rolls: [] };
  assert.equal(rollWords({ ...base }), 'Attendance is in for every meeting this week.');
  assert.equal(rollWords({ ...base, untaken: [{}] }), 'Attendance is in for every meeting before today; today\u2019s roll is still to take.');
  assert.equal(rollWords({ ...base, missedRolls: [{}, {}], untaken: [{}, {}] }), 'Attendance is missing for 2 meetings earlier this week, and today\u2019s rolls are still to take.');
  assert.equal(rollWords({ ...base, missedRolls: [{}] }), 'Attendance is missing for 1 meeting earlier this week.');
  assert.equal(rollWords({ classes: [], rolls: [] }), '', 'no class, no words');
});

test('class times and the month of a date list read in words on the Learn home', () => {
  // Days in full and one AM/PM when both ends share it ("9:00 to 10:30 AM", never "Mon/Wed 9:00 AM–10:30 AM").
  assert.equal(meetsWords([{ day: 3, start: '09:00', end: '10:30' }, { day: 1, start: '09:00', end: '10:30' }]), 'Monday and Wednesday, 9:00 to 10:30 AM');
  assert.equal(meetsWords([{ day: 6, start: '08:00', end: '10:00' }]), 'Saturday, 8:00 to 10:00 AM');
  assert.equal(meetsWords([{ day: 2, start: '11:00', end: '13:00' }, { day: 4, start: '11:00', end: '13:00' }, { day: 5, start: '13:00', end: '16:00' }]), 'Tuesday and Thursday, 11:00 AM to 1:00 PM; Friday, 1:00 to 4:00 PM');
  assert.equal(meetsWords([]), '');
  // The gold numerals show the weekday, so the block's head names the month once.
  assert.equal(monthsWords(['2026-12-24', '2026-12-31']), 'December');
  assert.equal(monthsWords(['2026-12-30', '2027-01-04']), 'December and January');
  assert.equal(monthsWords(['2026-11-30', '2026-12-10', '2027-01-04']), 'November to January');
  assert.equal(monthsWords([]), '');
});

test('the parent\'s closing sentence says only what is true and shared, and never denies a line above it', () => {
  // Times late to class are not late work: with nothing missing and nobody absent, the sentence holds beside them.
  assert.equal(clearWords([{ who: 'Carlo', late: 0, absent: 0 }, { who: 'Kevin', late: 0, absent: 0 }]), 'Every activity due so far is handed in, and nobody was absent.');
  assert.doesNotMatch(clearWords([{ who: 'Kevin', late: 0, absent: 0 }]), /late/);
  assert.equal(clearWords([{ who: 'Kevin', late: 0, absent: 0 }]), 'Kevin has handed in every activity due so far and was never absent.');
  // Work past its date or an absence: that part is left out, the true part stays.
  assert.equal(clearWords([{ who: 'Carlo', late: 2, absent: 0 }, { who: 'Kevin', late: 0, absent: 0 }]), 'Nobody was absent.');
  assert.equal(clearWords([{ who: 'Carlo', late: 0, absent: 1 }, { who: 'Kevin', late: 0, absent: 0 }]), 'Every activity due so far is handed in.');
  assert.equal(clearWords([{ who: 'Carlo', late: 1, absent: 1 }]), '');
  // Not shared: said only of those whose records are shared.
  assert.equal(clearWords([{ who: 'Carlo', late: 0, absent: null }, { who: 'Kevin', late: null, absent: 0 }]), 'Carlo has handed in every activity due so far, and Kevin was never absent.');
  assert.equal(clearWords([{ who: 'Carlo', late: null, absent: null }]), '');
});

test('a class\'s attendance side sheet gives its own reason: how often, where and on which days', () => {
  const late = [{ date: '2026-12-05', status: 'late' }, { date: '2026-11-28', status: 'late' }, { date: '2026-12-12', status: 'present' }];
  assert.equal(attendanceWhy('PE101 A', late), 'Late twice in PE101 A, on Saturday 28 November and Saturday 5 December; never absent.');
  assert.equal(attendanceWhy('IT201 A', [{ date: '2026-12-02', status: 'absent' }]), 'Absent once in IT201 A, on Wednesday 2 December; never late.');
  assert.equal(attendanceWhy('IT201 A', [...late, { date: '2026-12-02', status: 'absent' }, { date: '2026-12-09', status: 'absent' }, { date: '2026-12-16', status: 'absent' }]),
    'Absent 3 times in IT201 A, on Wednesday 2 December, Wednesday 9 December and Wednesday 16 December; late twice, on Saturday 28 November and Saturday 5 December.');
});

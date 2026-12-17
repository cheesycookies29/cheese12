// The day sheets of the Admin panel (administrator, registrar) and of Academic (registrar, dean): the figures come
// from the stored records, and a queue's details go only to those who may act on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { sheetFindings, averageWords, doneWords } from '../public/js/academic/views/dashboard-sheet.js';

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function demo() {
  const env = setup({ today: localToday(), options: { rateLimits: 'off' } });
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

test('Admin panel dashboard: seats, the queues with their ages, the sections at either end, the term\'s dates', async () => {
  const { env, admin, as } = await demo();
  const d = await admin.get('/api/admin/dashboard');
  const db = env.db.data;
  const term = db.terms.find((t) => t.id === db.settings.currentTermId);
  assert.ok(d.sections > 0 && d.capacity >= d.enrolled + d.pending, 'seats offered cover the seats held');
  assert.equal(d.today, localToday());
  // Requests: from how many students, the two subjects most asked for, and the oldest.
  assert.ok(d.pending > 0 && d.pendingStudents > 0 && d.pendingStudents <= d.pending);
  assert.ok(d.pendingTop.length <= 2 && d.pendingTop.every((c, i, a) => !i || a[i - 1].n >= c.n));
  assert.equal(d.pendingOldestAt, db.enrollments.filter((e) => e.status === 'pending' && e.termId === term.id).map((e) => e.createdAt).sort()[0]);
  // The fullest first, the emptiest first; a full section with a waitlist says whether its course has another section.
  const share = (s) => s.taken / s.capacity;
  assert.ok(d.fullest.length <= 4 && d.fullest.every((s, i, a) => !i || share(a[i - 1]) >= share(s)));
  assert.ok(d.emptiest.length <= 5 && d.emptiest.every((s, i, a) => !i || share(a[i - 1]) <= share(s)));
  assert.ok(d.waitlists.length > 0);
  for (const w of d.waitlists) {
    assert.ok(w.waitlisted > 0 && w.since && typeof w.otherSections === 'number');
    assert.ok(w.teacherLoad == null || w.teacherLoad.sections >= 1);
  }
  // Applicants: the oldest by the date they applied.
  assert.ok(d.applicants > 0 && d.applicantsOldest?.name && d.applicantsOldest.appliedAt);
  const oldest = db.users.filter((u) => u.role === 'student' && u.status === 'pending').map((u) => u.appliedAt || u.createdAt).sort()[0];
  assert.equal(d.applicantsOldest.appliedAt, oldest);
  // Students in no section: no request, seat or waitlist place this term.
  assert.equal(d.noSection, d.noSectionNames.length > 2 ? d.noSection : d.noSectionNames.length);
  assert.ok(d.exam === null || d.exam.startDate <= d.exam.endDate);
  // "All N" on the latest activity: N is what Enrollment requests' All tab lists for the term.
  assert.equal(d.enrollments, (await admin.get(`/api/admin/enrollments?status=&termId=${term.id}`)).length);

  // The registrar sees the same; without enrollment.manage the requests' and waitlists' details are left out.
  const reg = await as('registrar.demo');
  assert.equal((await reg.get('/api/admin/dashboard')).pending, d.pending);
  const roles = await admin.get('/api/admin/roles');
  const registrar = roles.roles.find((r) => r.id === 'registrar');
  await admin.put('/api/admin/roles', { permissions: { registrar: registrar.permissions.filter((p) => !['enrollment.manage', 'students.manage'].includes(p)) } });
  const limited = await (await as('registrar.demo')).get('/api/admin/dashboard');
  assert.equal(limited.pendingTop, undefined);
  assert.equal(limited.waitlists, undefined);
  assert.equal(limited.enrollments, undefined);
  assert.equal(limited.applicantsOldest, undefined);
});

test('Academic dashboard: the waiting records themselves, registration, students in trouble, load and dates', async () => {
  const { as } = await demo();
  const reg = await (await as('registrar.demo')).get('/api/academic/dashboard');
  const dean = await (await as('dean.demo')).get('/api/academic/dashboard');
  for (const d of [reg, dean]) {
    // Grade sheets waiting, with their class and age; the counts agree with the queue.
    assert.equal(d.submittedSheets.length, d.queue.submitted);
    assert.equal(d.approvedSheets.length, d.queue.approved);
    for (const s of [...d.submittedSheets, ...d.approvedSheets]) assert.ok(s.code && s.students > 0 && s.submittedAt && typeof s.termEnded === 'boolean');
    assert.equal(d.changes.length, d.changesPending);
    assert.equal(d.oldRecords.length, d.legacyPending);
    for (const b of d.oldRecords) assert.ok(b.no && b.preparedByIds.length);
    // Document requests: with the office (paid, being prepared, to release) and waiting for payment.
    assert.equal(d.requests.office, d.requests.paid + d.requests.processing + d.requests.ready);
    assert.equal(d.requests.office + d.requestsUnpaid, d.requestsOpen);
    // Registration: every student counted once.
    const r = d.registration;
    assert.equal(r.enrolled + r.assessed + r.enlisted + r.none, d.students);
    assert.equal(r.enrolled, d.fees.enrolled);
    assert.equal(d.byProgram.reduce((s, p) => s + p.official, 0), r.enrolled);
    // Curricula: the students without one split into those whose program's curriculum is posted, and drafts.
    assert.ok(d.noCurriculumReady <= d.noCurriculum);
    for (const c of d.drafts) assert.ok(c.students > 0 && Array.isArray(c.filled));
    // Students in trouble: a general average worse than the passing grade, worst first.
    assert.ok(d.atRisk.rows.every((s, i, a) => s.gwa > d.atRisk.passingGrade && (!i || a[i - 1].gwa >= s.gwa)));
    assert.ok(d.atRisk.atWorst <= d.atRisk.count);
    // Faculty load and the grade sheets due by department cover the term's classes.
    assert.ok(d.facultyLoad.most.units >= d.facultyLoad.least.units);
    assert.equal(d.byDepartment.reduce((s, x) => s + x.sections, 0), d.sheets.total);
    // Dates, soonest first, none past.
    assert.ok(d.comingUp.every((x, i, a) => x.endDate >= d.today && (!i || a[i - 1].startDate <= x.startDate)));
    assert.ok(d.lastTerm === null || d.lastTerm.posted <= d.lastTerm.total);
  }
});

test('the dean\'s grade-sheet side sheet: bands, pass count, average, how close the failing grades are', () => {
  const rows = [
    { name: 'A', percent: 95, grade: 1.25, remark: 'passed', official: true },
    { name: 'B', percent: 88, grade: 2.0, remark: 'passed', official: true },
    { name: 'C', percent: 76, grade: 3.0, remark: 'passed', official: false },
    { name: 'D', percent: 74, grade: 5, remark: 'failed', official: true },
    { name: 'E', percent: 73, grade: 5, remark: 'failed', official: true },
    { name: 'F', percent: null, grade: null, remark: 'inc', official: true },
  ];
  const f = sheetFindings(rows, 75);
  assert.deepEqual(f.bands.map((b) => [b.label, b.n]), [['1.00 to 1.75', 1], ['2.00 to 2.50', 1], ['2.75 to 3.00', 1], ['5.00, failed', 2]]);
  assert.deepEqual([f.passed, f.failed, f.inc, f.notOfficial, f.average], [3, 2, 1, 1, 81]);
  assert.equal(f.near, true, 'both failing grades are within 2 points of 75%');
  assert.deepEqual(f.failingByPercent, [[73, ['E']], [74, ['D']]]);
  assert.equal(sheetFindings(rows.map((r) => (r.name === 'D' ? { ...r, percent: 60 } : r)), 75).near, false);
});

test('students in trouble: 5.00 is failing in red, a worse-than-passing average in plain ink (amber is only for soon), both in words', () => {
  assert.deepEqual(averageWords(5), { n: '5.00, failing', tone: 'late' });
  assert.deepEqual(averageWords(4), { n: '4.00, below passing', tone: '' });
  assert.deepEqual(averageWords(3.25), { n: '3.25, below passing', tone: '' });
});

test('the dean\'s result lines read "<Verb, past> <item> · <figure or effect>."', () => {
  assert.equal(doneWords.approveSheet('GE101 A', 63), 'Approved the grade sheet of GE101 A · 63 students. The registrar can now post it.');
  assert.equal(doneWords.approveSheet('IT210 A', 1), 'Approved the grade sheet of IT210 A · 1 student. The registrar can now post it.');
  assert.equal(doneWords.returnSheet('GE101 A', 'Ana Ramos'), 'Returned the grade sheet of GE101 A to Ana Ramos · with your note.');
  assert.equal(doneWords.change(true, 'INC completion', 'Ivan Ramirez, BA101', 'INC', '2.25'), 'Approved the INC completion for Ivan Ramirez, BA101 · INC to 2.25.');
  assert.equal(doneWords.change(false, 'grade change', 'Ivan Ramirez, BA101', '3.00', '2.75'), 'Rejected the grade change for Ivan Ramirez, BA101 · the record stays 3.00.');
});

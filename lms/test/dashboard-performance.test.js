// The dashboards' reads at a real school's size. A page that lists many rows counts each section's seats once
// (seatBook, server/enrollment.js), and a section's enrollments and grade sheet come from an index made once per
// read (server/util.js): the cost grows with rows + enrollments, not rows × enrollments. At 40 times the demo
// (46,000 enrollments, 3,600 pending requests) the pending requests took 3 to 4 seconds and the registrar's home
// 4.5 seconds before, with the server answering nobody else meanwhile; now tens of milliseconds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { seatBook, seatsTaken, waitlistOf, enrollmentView, sectionView } from '../server/enrollment.js';

const PW = 'password123';

async function demoSchool() {
  const env = setup({ today: '2026-12-17', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo', {});
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: username === 'admin' ? PW : 'demo1234' });
    return c;
  };
  return { env, admin, signIn };
}

// Each enrollment copied `factor - 1` times into the same sections (the sections fill far past capacity: the
// seat counts are big, which is what the reads are timed on).
function scale(d, factor) {
  for (const k of ['enrollments', 'gradeSheets']) {
    const base = d[k];
    const add = [];
    for (let i = 1; i < factor; i++) for (const x of base) add.push({ ...structuredClone(x), id: `${x.id}-x${i}` });
    base.push(...add);
  }
}

// The fastest of a few reads (the test files run side by side, so one read can be slowed by another file).
async function fastest(read, times = 3) {
  let best = Infinity;
  let out;
  for (let i = 0; i < times; i++) {
    const t = performance.now();
    out = await read();
    best = Math.min(best, performance.now() - t);
  }
  return { ms: Math.round(best), out };
}

test('seatBook counts what seatsTaken and waitlistOf count, section by section, and the lists show the same seats as one row at a time', async () => {
  const { env, admin, signIn } = await demoSchool();
  const d = env.db.data;
  // A full section with a queue: three more requests than seats, sent a minute apart (the queue's order).
  const s = d.sections.find((x) => x.status === 'open' && x.termId === d.settings.currentTermId && waitlistOf(d, x.id).length === 0);
  const model = d.enrollments.find((e) => e.sectionId === s.id) || d.enrollments.find((e) => e.termId === s.termId);
  const free = s.capacity - seatsTaken(d, s.id);
  for (let i = 0; i < free + 3; i++) {
    const at = new Date(Date.UTC(2026, 11, 1, 8, 59 - i)).toISOString(); // the later rows were queued earlier
    d.enrollments.push({ ...structuredClone(model), id: `extra-${i}`, sectionId: s.id, courseId: s.courseId, termId: s.termId, studentId: `nobody-${i}`, status: i < free ? 'enrolled' : 'waitlisted', createdAt: at, updatedAt: at, queuedAt: i < free ? null : at });
  }
  const book = seatBook(d);
  for (const x of d.sections) {
    assert.equal(book.taken(x.id), seatsTaken(d, x.id), x.id);
    assert.deepEqual(book.waitlist(x.id).map((e) => e.id), waitlistOf(d, x.id).map((e) => e.id), x.id);
    assert.deepEqual(sectionView(d, x, book), sectionView(d, x));
  }
  assert.deepEqual(book.waitlist(s.id).map((e) => e.id), ['extra-' + (free + 2), 'extra-' + (free + 1), 'extra-' + free], 'oldest in the queue first');
  for (const e of d.enrollments) assert.deepEqual(enrollmentView(d, e, book), enrollmentView(d, e), e.id);
  // The lists that count with it: Enrollment requests (every status), a section and its roster, the sections.
  for (const status of ['', 'pending', 'enrolled', 'waitlisted']) {
    const list = await admin.get(`/api/admin/enrollments?status=${status}`);
    assert.ok(list.length > 0, status);
    for (const row of list) {
      const e = d.enrollments.find((x) => x.id === row.id);
      assert.deepEqual(JSON.parse(JSON.stringify(row)), JSON.parse(JSON.stringify(enrollmentView(d, e))), `${status} ${row.id}`);
    }
  }
  const one = await admin.get(`/api/admin/sections/${s.id}`);
  assert.equal(one.taken, seatsTaken(d, s.id));
  assert.equal(one.waitlisted, 3);
  assert.deepEqual(one.roster.filter((r) => r.status === 'waitlisted').sort((a, b) => a.position - b.position).map((r) => r.id), waitlistOf(d, s.id).map((e) => e.id));
  for (const x of await admin.get(`/api/admin/sections?termId=${s.termId}`)) assert.equal(x.taken, seatsTaken(d, x.id), x.id);
  // The dashboard: its seats and the waitlist line (since when the oldest has waited).
  const dash = await (await signIn('registrar.demo')).get('/api/admin/dashboard');
  const line = dash.waitlists.find((w) => w.id === s.id);
  assert.equal(line.waitlisted, 3);
  assert.equal(line.taken, seatsTaken(d, s.id));
  assert.equal(line.since, waitlistOf(d, s.id)[0].queuedAt);
  for (const x of [...dash.fullest, ...dash.emptiest]) assert.equal(x.taken, seatsTaken(d, x.id), x.id);
  // Counted afresh on every read: a request turned down frees its seat and moves the queue up at once.
  const seated = d.enrollments.find((e) => e.id === 'extra-0');
  await admin.post(`/api/admin/enrollments/${seated.id}/drop`, { note: 'Moved' });
  const after = await admin.get(`/api/admin/enrollments?status=waitlisted&sectionId=${s.id}`);
  assert.deepEqual(after.map((r) => [r.id, r.position]), [['extra-' + (free + 1), 1], ['extra-' + free, 2]]);
  assert.ok(after.every((r) => r.section.waitlisted === 2 && r.section.taken === seatsTaken(d, s.id)));
});

test('at 40 times the demo, the pending requests, the dashboards and the registrar\'s home are read well under a second', async () => {
  const { env, signIn } = await demoSchool();
  const d = env.db.data;
  scale(d, 40);
  const pending = d.enrollments.filter((e) => e.status === 'pending').length;
  assert.ok(d.enrollments.length > 40000 && pending > 2000, `${d.enrollments.length} enrollments, ${pending} pending`);
  const registrar = await signIn('registrar.demo');
  const dean = await signIn('dean.demo');
  const admin = await signIn('admin');
  // The home first, while nothing has been read yet (it is kept a minute, so it is read once).
  const t = performance.now();
  const home = await registrar.get('/api/hub/figures');
  const homeMs = Math.round(performance.now() - t);
  assert.equal(home.wait.find((w) => w.id === 'admin-panel-enrollment')?.count, d.enrollments.filter((e) => e.status === 'pending' && d.sections.find((s) => s.id === e.sectionId)?.campusId === d.users.find((u) => u.username === 'registrar.demo').campusIds[0]).length);
  // Before: 3 to 4 s for the list and 4.5 s for the home; now some tens of milliseconds. A second (two for the home,
  // which reads every module) leaves room for a slow machine and still fails the old way of counting.
  const reads = [
    ['pending requests', admin, '/api/admin/enrollments?status=pending', 1000],
    ['the Admin panel dashboard', registrar, '/api/admin/dashboard', 1000],
    ['the registrar\'s Academic dashboard', registrar, '/api/academic/dashboard', 1000],
    ['the dean\'s Academic dashboard', dean, '/api/academic/dashboard', 1000],
    ['grade sheets waiting', dean, '/api/academic/grade-sheets?status=submitted', 1000],
  ];
  const took = [`registrar's home ${homeMs} ms`];
  for (const [what, c, url, limit] of reads) {
    const { ms, out } = await fastest(() => c.get(url));
    assert.ok(!out?.error, `${what}: ${out?.error}`);
    took.push(`${what} ${ms} ms`);
    assert.ok(ms < limit, `${what} took ${ms} ms (${took.join(', ')})`);
  }
  assert.ok(homeMs < 2000, `the registrar's home took ${homeMs} ms (${took.join(', ')})`);
});

// Student records at a school's size: a student's rows come from an index made once per read, not a search of
// every record and enrollment for each student (or, in the catalog, for each section).
test('student lists, the enrollment catalog and the Academic reports stay quick with 2,500 students and 50,000 records', async () => {
  const env = setup({ today: '2026-08-10', options: { rateLimits: 'off' } });
  const f = await seed(env);
  const d = env.db.data;
  const campusId = f.sections.math.campusId;
  const courses = [];
  for (let i = 0; i < 40; i++) courses.push({ ...structuredClone(d.courses[0]), id: `c${i}`, code: `C${i}`, title: `Course ${i}`, prerequisites: i ? [`c${i - 1}`] : [] });
  d.courses.push(...courses);
  d.curricula.push({ id: 'cur', code: 'GEN', series: '2026', programId: f.program.id, campusId, status: 'active', terms: [{ year: 1, term: '1', courseIds: courses.map((c) => c.id) }] });
  const sections = [];
  for (let i = 0; i < 400; i++) sections.push({ ...structuredClone(f.sections.art), id: `sec${i}`, courseId: `c${i % 40}`, termId: f.term.id, campusId, name: `S${i}`, status: 'open', capacity: 60, enrollmentKey: '', meetings: [], teacherId: f.teachers.t1.id });
  for (const s of sections) { delete s.course; delete s.term; delete s.teacher; }
  d.sections.push(...sections);
  const model = d.users.find((u) => u.id === f.students.s1.id);
  model.curriculumId = 'cur';
  for (let n = 0; n < 2500; n++) {
    const id = `st${n}`;
    d.users.push({ ...structuredClone(model), id, username: id, name: `Student ${n}`, studentNo: `N${n}` });
    for (let k = 0; k < 8; k++) d.enrollments.push({ id: `${id}e${k}`, studentId: id, sectionId: `sec${(n * 8 + k) % 400}`, courseId: `c${((n * 8 + k) % 400) % 40}`, termId: f.term.id, status: 'enrolled', createdAt: '2026-08-01T00:00:00.000Z', updatedAt: '2026-08-01T00:00:00.000Z', history: [] });
    for (let k = 0; k < 20; k++) d.academicRecords.push({ id: `${id}r${k}`, studentId: id, courseId: `c${k}`, termId: f.past.id, termName: 'Summer', courseCode: `C${k}`, courseTitle: `Course ${k}`, units: 3, percent: 80, grade: 2.5, remark: 'passed', passed: true, source: 'grade-sheet', postedAt: '2026-07-01', history: [] });
  }
  const student = await f.login('stud1');
  const reads = [
    ['the catalog', () => student.get('/api/enrollment/catalog')],
    ['Academic, Students', () => f.admin.get('/api/academic/students')],
    ['Academic, dashboard', () => f.admin.get('/api/academic/dashboard')],
    ['Graduation', () => f.admin.get('/api/academic/reports/graduation')],
    ['Dean\'s list', () => f.admin.get('/api/academic/reports/honors')],
    ['Enrollment list', () => f.admin.get('/api/academic/reports/enrollment-list')],
    ['Admin panel, Students', () => f.admin.get('/api/admin/users?role=student')],
  ];
  const slow = [];
  for (const [name, read] of reads) {
    const { ms, out } = await fastest(read, 2);
    if (process.env.TIMES) console.log(name, ms, 'ms');
    if (ms > 500) slow.push(`${name}: ${ms} ms`);
    if (name === 'Admin panel, Students') assert.equal(out.find((u) => u.id === 'st1').currentUnits, 24, 'eight subjects of three units');
    if (name === 'the catalog') assert.equal(out.sections.length, 404);
  }
  assert.deepEqual(slow, []);
});

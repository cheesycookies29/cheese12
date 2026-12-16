// Learn and Academic keep one answer to "did the student pass", batches change all rows or none,
// imports come in whole and are warned about when repeated, and deletes leave nothing pointing at nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { hasPassed } from '../server/enrollment.js';
import { referrers } from '../server/references.js';
import { sampleMoodleXml, sampleCsv } from '../server/learn-import-samples.js';
import { mbzPlan, MBZ_LIMITS } from '../server/moodle-formats.js';

const PW = 'password123';
const file = (name, content) => ({ name, type: 'application/octet-stream', data: Buffer.from(content).toString('base64') });

// A school with a registrar and a dean, and a posted curriculum: PROG1 and MATH, then PROG2 (needs PROG1) and ART.
async function school(env = setup()) {
  const s = await seed(env);
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Rita Registrar', password: PW, mustChangePassword: false });
  await s.admin.post('/api/admin/users', { role: 'dean', username: 'dean', name: 'Dan Dean', password: PW, mustChangePassword: false });
  const [reg, dean] = [await signIn('reg'), await signIn('dean')];
  await reg.put('/api/academic/settings', { postOnlyOfficial: false });
  let cur = await dean.post('/api/academic/curricula', { programId: s.program.id, series: '2026', years: 1 });
  cur = await dean.put(`/api/academic/curricula/${cur.id}`, { terms: [{ year: 1, term: '1', courseIds: [s.courses.prog1.id, s.courses.math.id] }, { year: 1, term: '2', courseIds: [s.courses.prog2.id, s.courses.art.id] }] });
  await dean.post(`/api/academic/curricula/${cur.id}/post`);
  for (const st of [s.students.s1, s.students.s2]) {
    await reg.put(`/api/academic/students/${st.id}`, { curriculumId: cur.id, lastName: st.name, firstName: 'A', sex: 'Male' });
    await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: s.sections.prog1.id, force: true });
  }
  const t1 = await s.login('teach1');
  const finalGrades = async (grades) => {
    const book = await t1.get(`/api/classes/${s.sections.prog1.id}/gradebook`);
    return t1.put(`/api/classes/${s.sections.prog1.id}/final-grades`, { grades: book.rows.filter((r) => r.student.id in grades).map((r) => ({ enrollmentId: r.enrollmentId, grade: grades[r.student.id] })) });
  };
  // The grade sheet of PROG1 A, submitted, approved and posted.
  const post = async (inc = []) => {
    const sheet = await t1.post(`/api/academic/grade-sheets/${s.sections.prog1.id}/submit`, { inc });
    await dean.post(`/api/academic/grade-sheets/${sheet.sheetId}/approve`);
    await reg.post(`/api/academic/grade-sheets/${sheet.sheetId}/post`);
  };
  const subject = async (studentId, code) => (await reg.get(`/api/academic/students/${studentId}`)).evaluation.blocks.flatMap((b) => b.subjects).find((x) => x.code.toUpperCase() === code);
  return { ...s, env, reg, dean, t1, sec: s.sections.prog1, finalGrades, post, subject };
}

test('a posted grade corrected to a failure no longer counts as passed anywhere', async () => {
  const f = await school();
  const [a, b] = [f.students.s1.id, f.students.s2.id];
  await f.finalGrades({ [a]: 91, [b]: 90 });
  // Before posting, Learn's final grade is what there is: it counts.
  assert.equal((await f.subject(a, 'PROG1')).status, 'graded');
  assert.equal(hasPassed(f.env.db.data, a, f.courses.prog1.id), true);
  await f.post();
  assert.equal((await f.subject(a, 'PROG1')).status, 'passed');
  // The registrar corrects the posted grade to a failing one; the dean approves.
  const rec = f.env.db.data.academicRecords.find((r) => r.studentId === a);
  const change = await f.reg.post(`/api/academic/records/${rec.id}/changes`, { percent: 40, reason: 'The examination score was encoded for the wrong student.' });
  await f.dean.post(`/api/academic/changes/${change.id}/approve`);
  // Learn's seat still carries the old 91: the permanent record decides.
  assert.equal(f.env.db.data.enrollments.find((e) => e.studentId === a && e.sectionId === f.sec.id).passed, true);
  const prog1 = await f.subject(a, 'PROG1');
  assert.equal(prog1.status, 'failed');
  const prog2 = await f.subject(a, 'PROG2');
  assert.deepEqual(prog2.prereqs.map((p) => p.met), [false]);
  assert.equal(prog2.canTake, false);
  assert.equal(hasPassed(f.env.db.data, a, f.courses.prog1.id), false);
  const stud = await f.login('stud1');
  await assert.rejects(stud.post('/api/enrollment', { sectionId: f.sections.prog2.id }), /prog1/i);
  // The other student's posted pass is untouched.
  assert.equal((await f.subject(b, 'PROG1')).status, 'passed');
  assert.equal(hasPassed(f.env.db.data, b, f.courses.prog1.id), true);
});

test('a posted INC shows as INC: not being taken now, not passed, not a graduation candidate', async () => {
  const f = await school();
  const [a, b] = [f.students.s1.id, f.students.s2.id];
  await f.finalGrades({ [a]: 90 });
  await f.post([b]);
  const ev = (await f.reg.get(`/api/academic/students/${b}`)).evaluation;
  const prog1 = ev.blocks.flatMap((x) => x.subjects).find((x) => x.code.toUpperCase() === 'PROG1');
  assert.equal(prog1.status, 'inc');
  assert.equal(ev.totals.inProgress, 0, 'no units are counted as being taken');
  assert.equal(ev.candidate, false);
  assert.equal(hasPassed(f.env.db.data, b, f.courses.prog1.id), false);
  // Completing the INC through an approved change makes it a pass.
  const rec = f.env.db.data.academicRecords.find((r) => r.studentId === b);
  const change = await f.reg.post(`/api/academic/records/${rec.id}/changes`, { percent: 85, reason: 'Completed the final project.' });
  await f.dean.post(`/api/academic/changes/${change.id}/approve`);
  assert.equal((await f.subject(b, 'PROG1')).status, 'passed');
  assert.equal(hasPassed(f.env.db.data, b, f.courses.prog1.id), true);
});

test('re-applying the grading policy is refused once final grades are given, and tells students whose weights changed', async () => {
  const clock = { now: new Date('2026-08-10T10:00:00') };
  const env = setup({ clock: () => clock.now });
  const s = await seed(env);
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: s.sections.prog1.id, force: true });
  const [t1, s1] = [await s.login('teach1'), await s.login('stud1')];
  const sec = s.sections.prog1;
  clock.now = new Date('2026-08-20T10:00:00'); // classes started on 08-15
  const task = await t1.post(`/api/classes/${sec.id}/assignments`, { title: 'Essay', points: 10, published: true, typeId: 'task' });
  const sub = await s1.post(`/api/assignments/${task.id}/submit`, { text: 'done' });
  await t1.post(`/api/submissions/${sub.id}/grade`, { score: 5 });
  await s.admin.get('/api/admin/grading-policy'); // the running term keeps the policy it started with
  await s.admin.put('/api/admin/activity-types', { types: [{ id: 'task', name: 'Assignment', weight: 70 }, { id: 'short-quiz', name: 'Short Quiz', weight: 10 }, { id: 'long-quiz', name: 'Long Quiz', weight: 10 }, { id: 'exam', name: 'Examination', weight: 10 }] });
  const term = (await s.admin.get('/api/admin/grading-policy')).terms.find((x) => x.name === 'First Semester');
  // A final grade given in Learn locks the class's weights: the term's policy cannot be re-applied over it.
  const book = await t1.get(`/api/classes/${sec.id}/gradebook`);
  const row = book.rows.find((r) => r.student.id === s.students.s1.id);
  await t1.put(`/api/classes/${sec.id}/final-grades`, { grades: [{ enrollmentId: row.enrollmentId, grade: 88 }] });
  const weightsBefore = JSON.stringify(env.db.data.gradePolicyTerms);
  await assert.rejects(s.admin.post(`/api/admin/grading-policy/terms/${term.id}/reapply`, { reason: 'New weights from the Academic Council.' }), /Final grades are already given in 1 class/);
  assert.equal(JSON.stringify(env.db.data.gradePolicyTerms), weightsBefore, 'nothing changed');
  // With the final grade removed it goes through, and the students of the class with scores are told.
  await t1.put(`/api/classes/${sec.id}/final-grades`, { grades: [{ enrollmentId: row.enrollmentId, grade: '' }] });
  const told = () => env.db.data.notifications.filter((n) => n.kind === 'grade.weights' && /school changed how your grade is weighted/.test(n.title));
  assert.equal(told().length, 0);
  await s.admin.post(`/api/admin/grading-policy/terms/${term.id}/reapply`, { reason: 'New weights from the Academic Council.' });
  assert.deepEqual(told().map((n) => n.userId).sort(), [s.students.s1.id, s.students.s2.id].sort());
  assert.match(told()[0].body, /Assignment 70%/);
});

test('one question at a time with no going back: pressing Next twice does not skip a question', async () => {
  const env = setup();
  const s = await seed(env);
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: s.sections.prog1.id, force: true });
  const [t1, stud] = [await s.login('teach1'), await s.login('stud1')];
  const q = (prompt) => ({ type: 'truefalse', prompt, points: 1, answer: true });
  const quiz = await t1.post(`/api/classes/${s.sections.prog1.id}/assignments`, { kind: 'quiz', title: 'Strict', published: true, quiz: { oneAtATime: true, noBack: true, attempts: 1 }, questions: [q('First'), q('Second'), q('Third')] });
  const { id } = await stud.post(`/api/quizzes/${quiz.id}/start`);
  const on = async () => (await stud.get(`/api/quizzes/${quiz.id}`)).current;
  // The same "next" from the first question arrives twice (a double click, or a request sent again).
  const first = await stud.put(`/api/attempts/${id}`, { answers: { [quiz.questions[0].id]: true }, next: true, at: 0 });
  const again = await stud.put(`/api/attempts/${id}`, { answers: { [quiz.questions[0].id]: false }, next: true, at: 0 });
  assert.deepEqual([first.cursor, again.cursor], [1, 1]);
  let cur = await on();
  assert.deepEqual([cur.questions[0].prompt, cur.position.index], ['Second', 1]);
  assert.equal(env.db.data.attempts.find((x) => x.id === id).answers[quiz.questions[0].id], true, 'the repeated request did not rewrite the answer already left');
  // The real next from the second question moves on once.
  await stud.put(`/api/attempts/${id}`, { answers: { [quiz.questions[1].id]: true }, next: true, at: 1 });
  cur = await on();
  assert.equal(cur.questions[0].prompt, 'Third');
});

test('a refused batch of final grades leaves every grade as it was and tells no student', async () => {
  const f = await school();
  const book = await f.t1.get(`/api/classes/${f.sec.id}/gradebook`);
  const [r1, r2] = book.rows;
  const before = JSON.stringify(f.env.db.data.enrollments);
  const bells = () => f.env.db.data.notifications.filter((n) => /final grade/i.test(n.title)).length;
  const told = bells();
  await assert.rejects(f.t1.put(`/api/classes/${f.sec.id}/final-grades`, { grades: [{ enrollmentId: r1.enrollmentId, grade: 90 }, { enrollmentId: r2.enrollmentId, grade: 140 }] }), /between 0 and 100/);
  await assert.rejects(f.t1.put(`/api/classes/${f.sec.id}/final-grades`, { grades: [{ enrollmentId: r1.enrollmentId, grade: 90 }, { enrollmentId: 'not-in-this-class', grade: 80 }] }), /not in this class/);
  assert.equal(JSON.stringify(f.env.db.data.enrollments), before);
  assert.equal(bells(), told);
  // A good batch still saves and tells.
  await f.t1.put(`/api/classes/${f.sec.id}/final-grades`, { grades: [{ enrollmentId: r1.enrollmentId, grade: 90 }, { enrollmentId: r2.enrollmentId, grade: 70 }] });
  assert.deepEqual(f.env.db.data.enrollments.filter((e) => e.sectionId === f.sec.id).map((e) => e.finalGrade).sort(), [70, 90]);
  assert.equal(bells(), told + 2);
});

test('old-records batch numbers are never given twice, even after a batch is removed', async () => {
  const f = await school();
  const d = f.env.db.data;
  d.users.find((u) => u.id === f.students.s1.id).studentNo = '2019-0001';
  const csv = (code) => `student_no,term,subject_code,subject_title,units,grade\n2019-0001,First Semester 2019-2020,${code},Subject,3,1.5\n`;
  const make = (code) => f.reg.post('/api/academic/legacy/batches', { fileName: 'old.csv', content: csv(code), note: 'Registrar\'s ledger 2019-2020' });
  const one = await make('MATH');
  const two = await make('ART');
  assert.deepEqual([one.no, two.no], ['OR-2026-0001', 'OR-2026-0002']);
  // A batch goes away (as the demo's batches do when the demo is removed): its number is not handed out again.
  d.legacyBatches = d.legacyBatches.filter((b) => b.id !== one.id);
  const three = await make('MATH');
  assert.equal(three.no, 'OR-2026-0003');
  assert.equal(new Set(d.legacyBatches.map((b) => b.no)).size, d.legacyBatches.length);
});

test('import: the same file a second time is warned about and needs a yes; nothing comes in until then', async () => {
  const env = setup();
  const s = await seed(env);
  const t1 = await s.login('teach1');
  const sec = s.sections.prog1;
  const csv = { kind: 'csv', file: file('lessons.csv', sampleCsv()) };
  assert.deepEqual((await t1.post(`/api/classes/${sec.id}/import/preview`, csv)).already, []);
  const done = await t1.post(`/api/classes/${sec.id}/import`, csv);
  const count = () => [env.db.data.lessons.length, env.db.data.resources.length, env.db.data.courseImports.length];
  assert.deepEqual(count(), [2, 1, 1]);
  const again = await t1.post(`/api/classes/${sec.id}/import/preview`, csv);
  assert.deepEqual(again.already.map((x) => [x.id, x.by]), [[done.id, 'teach1']]);
  await assert.rejects(t1.post(`/api/classes/${sec.id}/import`, csv), (err) => err.status === 409 && /already imported into this class/.test(err.message));
  assert.deepEqual(count(), [2, 1, 1]);
  await t1.post(`/api/classes/${sec.id}/import`, { ...csv, again: true });
  assert.deepEqual(count(), [4, 2, 2]);
  // Another class has not had it; and once undone here, it is not a repeat any more.
  assert.deepEqual((await t1.post(`/api/classes/${s.sections.prog2.id}/import/preview`, csv)).already, []);
  for (const log of [...env.db.data.courseImports]) await t1.del(`/api/imports/${log.id}`);
  assert.deepEqual((await t1.post(`/api/classes/${sec.id}/import/preview`, csv)).already, []);
});

test('import: a file whose quiz has no usable question changes nothing; the order of what comes in is kept', async () => {
  const env = setup();
  const s = await seed(env);
  const t1 = await s.login('teach1');
  const sec = s.sections.prog1;
  const empty = '<?xml version="1.0"?><quiz><question type="multichoice"><name><text>Broken</text></name><questiontext><text>Pick one</text></questiontext></question></quiz>';
  const before = JSON.stringify([env.db.data.lessons, env.db.data.resources, env.db.data.assignments, env.db.data.courseImports, env.db.data.files]);
  await assert.rejects(t1.post(`/api/classes/${sec.id}/import`, { kind: 'questions', file: file('q.xml', empty) }), /Nothing to import/);
  assert.equal(JSON.stringify([env.db.data.lessons, env.db.data.resources, env.db.data.assignments, env.db.data.courseImports, env.db.data.files]), before);
  await t1.post(`/api/classes/${sec.id}/lessons`, { title: 'Already here', body: 'x' });
  await t1.post(`/api/classes/${sec.id}/import`, { kind: 'csv', file: file('lessons.csv', sampleCsv()) });
  assert.deepEqual(env.db.data.lessons.map((l) => l.order), [1, 2, 3]);
});

test('import: assignments and quizzes come in only while Activities & quizzes is on for teachers', async () => {
  const env = setup();
  const s = await seed(env);
  const t1 = await s.login('teach1');
  const sec = s.sections.prog1;
  const config = (await s.admin.get('/api/admin/modules')).config;
  await s.admin.put('/api/admin/modules', { config: { ...config, assignments: { ...config.assignments, teacher: false }, resources: { ...config.resources, teacher: false } } });
  const xml = { kind: 'questions', title: 'Chapter 3 quiz', file: file('questions.xml', sampleMoodleXml()) };
  const p = await t1.post(`/api/classes/${sec.id}/import/preview`, xml);
  assert.equal(p.include.activities, false);
  assert.equal(p.items[0].included, false);
  assert.match(p.notes[0], /Activities & quizzes is switched off for teachers/);
  await assert.rejects(t1.post(`/api/classes/${sec.id}/import`, xml), /Nothing to import/);
  assert.equal(env.db.data.assignments.length, 0);
  // Lessons still come in; the links wait for Resources to be on.
  await t1.post(`/api/classes/${sec.id}/import`, { kind: 'csv', file: file('lessons.csv', sampleCsv()) });
  assert.deepEqual([env.db.data.lessons.length, env.db.data.resources.length], [2, 0]);
  await s.admin.put('/api/admin/modules', { config });
  await t1.post(`/api/classes/${sec.id}/import`, xml);
  assert.equal(env.db.data.assignments.filter((x) => x.kind === 'quiz').length, 1);
});

test('import: a teacher reads one file at a time, and a backup\'s course data is bounded as a whole', async () => {
  const env = setup();
  const s = await seed(env);
  const [t1, t2] = [await s.login('teach1'), await s.login('teach2')];
  const csv = { kind: 'csv', file: file('lessons.csv', sampleCsv()) };
  const results = await Promise.allSettled([
    t1.post(`/api/classes/${s.sections.prog1.id}/import/preview`, csv),
    t1.post(`/api/classes/${s.sections.prog2.id}/import/preview`, csv),
    t2.post(`/api/classes/${s.sections.math.id}/import/preview`, csv), // another teacher is not held back
  ]);
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled']);
  assert.equal(results[1].reason.status, 429);
  assert.match(results[1].reason.message, /still being read/);
  // Afterwards the teacher can read a file again.
  await t1.post(`/api/classes/${s.sections.prog2.id}/import/preview`, csv);
  // A backup whose XML files are together over the limit is refused before all of it is read.
  const big = Buffer.from(`<moodle_backup><information><contents><activities>${' '.repeat(MBZ_LIMITS.xmlBytes)}</activities></contents></information></moodle_backup>`);
  assert.throws(() => mbzPlan(new Map([['moodle_backup.xml', big]])), /course data is larger than 16 MB/);
});

test('deleting an activity or a class takes its access code, page-leave log, own weights and import log with it', async () => {
  const env = setup();
  const s = await seed(env);
  const d = env.db.data;
  const t1 = await s.login('teach1');
  const sec = s.sections.prog1;
  const quizBody = (title) => ({ kind: 'quiz', title, published: false, quiz: { attempts: 1 }, questions: [{ type: 'truefalse', prompt: 'x', points: 1, answer: true }] });
  const quiz = await t1.post(`/api/classes/${sec.id}/assignments`, quizBody('Coded'));
  await t1.put(`/api/quizzes/${quiz.id}/access-code`, { code: 'Room-204' });
  d.examEvents.push({ id: 'ev1', assignmentId: quiz.id, attemptId: 'x', studentId: s.students.s1.id, kind: 'left', at: new Date().toISOString() });
  assert.equal(d.examAccess.length, 1);
  await t1.del(`/api/assignments/${quiz.id}`);
  assert.deepEqual([d.examAccess.length, d.examEvents.length], [0, 0]);

  // Undoing an import removes its quiz with the access code the teacher gave it.
  const log = await t1.post(`/api/classes/${sec.id}/import`, { kind: 'questions', title: 'Chapter 3 quiz', file: file('questions.xml', sampleMoodleXml()) });
  const imported = d.assignments.find((x) => x.title === 'Chapter 3 quiz');
  await t1.put(`/api/quizzes/${imported.id}/access-code`, { code: 'Room-205' });
  await t1.del(`/api/imports/${log.id}`);
  assert.deepEqual([d.assignments.length, d.examAccess.length], [0, 0]);

  // Deleting the class: nothing of it is left behind.
  const other = await t1.post(`/api/classes/${sec.id}/assignments`, quizBody('Second'));
  await t1.put(`/api/quizzes/${other.id}/access-code`, { code: 'Room-206' });
  d.examEvents.push({ id: 'ev2', assignmentId: other.id, attemptId: 'x', studentId: s.students.s1.id, kind: 'left', at: new Date().toISOString() });
  d.classGrading.push({ id: 'cg1', sectionId: sec.id, termId: sec.termId, campusId: sec.campusId, types: null, history: [] });
  await t1.post(`/api/classes/${sec.id}/import`, { kind: 'csv', file: file('lessons.csv', sampleCsv()) });
  await s.admin.del(`/api/admin/sections/${sec.id}`);
  for (const key of ['lessons', 'resources', 'assignments', 'examAccess', 'examEvents', 'classGrading', 'courseImports']) assert.equal(d[key].filter((x) => x.sectionId === sec.id || x.id === other.id || x.assignmentId === other.id).length, 0, key);
});

test('a campus, term or program that records still point at cannot be deleted', async () => {
  const env = setup();
  const s = await seed(env);
  const d = env.db.data;
  const spare = await s.admin.post('/api/admin/campuses', { name: 'Sipocot Campus', code: 'SIP' });
  // Each kind of record kept by campus, alone, keeps the campus.
  for (const key of ['classGrading', 'graduations', 'legacyBatches', 'basicEdLearners', 'basicEdRecords', 'gradeSheets']) {
    d[key].push({ id: `x-${key}`, campusId: spare.id });
    assert.deepEqual(referrers(d, 'campusId', spare.id, { ignore: ['campuses'] }).map((r) => r.collection), [key]);
    await assert.rejects(s.admin.del(`/api/admin/campuses/${spare.id}`), /This campus still has 1 /, key);
    d[key] = d[key].filter((x) => x.id !== `x-${key}`);
  }
  // An empty campus goes, with its news and events.
  d.news.push({ id: 'n1', campusId: spare.id, title: 'x' });
  await s.admin.del(`/api/admin/campuses/${spare.id}`);
  assert.equal(d.news.some((n) => n.id === 'n1'), false);

  // A term with grades on students' records (and no sections) stays; an unused one goes with its kept policy.
  const term = await s.admin.post('/api/admin/terms', { name: 'Old Term', startDate: '2025-01-10', endDate: '2025-05-10', enrollStart: '2024-12-01', enrollEnd: '2025-01-15' });
  d.academicRecords.push({ id: 'r1', studentId: s.students.s1.id, termId: term.id, courseId: s.courses.art.id, passed: true, history: [] });
  await assert.rejects(s.admin.del(`/api/admin/terms/${term.id}`), /still has 1 grades on students' records/);
  d.academicRecords = d.academicRecords.filter((r) => r.id !== 'r1');
  d.gradePolicyTerms.push({ id: 'p1', termId: term.id, types: [], history: [] });
  await s.admin.del(`/api/admin/terms/${term.id}`);
  assert.equal(d.gradePolicyTerms.some((x) => x.termId === term.id), false);

  // A program its courses are offered to stays; an unused one goes.
  await assert.rejects(s.admin.del(`/api/admin/programs/${s.program.id}`), /Students are in this program/);
  const p = await s.admin.post('/api/admin/programs', { code: 'NEW', name: 'New Program' });
  d.curricula.push({ id: 'c1', programId: p.id, terms: [] });
  await assert.rejects(s.admin.del(`/api/admin/programs/${p.id}`), /still used by 1 curricula/);
  d.curricula = d.curricula.filter((c) => c.id !== 'c1');
  await s.admin.del(`/api/admin/programs/${p.id}`);

  // Deleting an account takes the rubrics only it could reach; one the school shares stays.
  const t = await s.admin.post('/api/admin/users', { role: 'teacher', username: 'temp', name: 'Temp Teacher', password: PW, mustChangePassword: false });
  d.rubrics.push({ id: 'rb1', ownerId: t.id, share: 'private', title: 'Mine', criteria: [] }, { id: 'rb2', ownerId: t.id, share: 'school', title: 'Shared', criteria: [] });
  await s.admin.del(`/api/admin/users/${t.id}`);
  assert.deepEqual(d.rubrics.map((r) => r.id), ['rb2']);
});

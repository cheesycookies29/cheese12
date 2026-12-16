// Learn's grading policy (LMS-PL-10), course import from Moodle and CSV (LMS-PL-06) and the faculty
// evaluation export (LMS-PL-15).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { setup, seed } from './support.js';
import { parseXml, parseMoodleXml, readTar, writeTar, gzipTar, readMbz, mbzPlan, htmlToText, MBZ_LIMITS } from '../server/moodle-formats.js';
import { sampleMoodleXml, sampleMbz, sampleCsv } from '../server/learn-import-samples.js';
import { checkClassTypes, mergePolicy } from '../shared/grading-policy.js';

// A clock the test can move: the seeded term's classes start on 2026-08-15.
function env(day = '2026-08-10') {
  const clock = { now: new Date(`${day}T10:00:00`) };
  const e = setup({ clock: () => clock.now });
  e.at = (d) => (clock.now = new Date(`${d}T10:00:00`));
  return e;
}
async function classroom(e) {
  const s = await seed(e);
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: s.sections.prog1.id, force: true });
  return { ...s, t1: await s.login('teach1'), t2: await s.login('teach2'), s1: await s.login('stud1'), sec: s.sections.prog1 };
}
const CLASS_POLICY = {
  mode: 'class', allowFree: true, freeMin: 5, freeMax: 30, maxTypes: 6,
  limits: { task: { min: 10, max: 40 }, 'short-quiz': { min: 10, max: 30 }, 'long-quiz': { min: 10, max: 30 }, exam: { min: 30, max: 50, required: true } },
};
const MINE = [{ id: 'task', weight: 20 }, { id: 'short-quiz', weight: 15 }, { id: 'long-quiz', weight: 15 }, { name: 'Laboratory', weight: 20 }, { id: 'exam', weight: 30 }];
const file = (name, content) => ({ name, type: 'application/octet-stream', data: Buffer.from(content).toString('base64') });

test('grading policy: the school\'s limits are enforced on the server', async () => {
  const e = env();
  const { admin, t1, t2, s1, sec, login } = await classroom(e);
  // Fixed school-wide (the default): teachers cannot set weights.
  assert.equal((await t1.get(`/api/classes/${sec.id}/grading`)).policy.mode, 'school');
  await assert.rejects(t1.put(`/api/classes/${sec.id}/grading`, { types: MINE }), /school sets the activity types/);
  // The policy itself is checked: feasible, and the school's own weights within the ranges.
  await assert.rejects(admin.put('/api/admin/grading-policy', { ...CLASS_POLICY, limits: { ...CLASS_POLICY.limits, exam: { min: 60, max: 40 } } }), /lowest share must not be above/);
  await assert.rejects(admin.put('/api/admin/grading-policy', { ...CLASS_POLICY, limits: { ...CLASS_POLICY.limits, task: { min: 40, max: 60 } } }), /outside the range/);
  await assert.rejects(admin.put('/api/admin/grading-policy', { ...CLASS_POLICY, limits: { task: { min: 60, max: 100, required: true }, exam: { min: 50, max: 100, required: true } } }), /outside the range|need at least/);
  const registrar = await (async () => {
    await admin.post('/api/admin/users', { role: 'registrar', username: 'reg1', name: 'Reg One', password: 'password123', mustChangePassword: false });
    const c = e.client();
    await c.post('/api/admin/auth/login', { username: 'reg1', password: 'password123' });
    return c;
  })();
  await assert.rejects(registrar.put('/api/admin/grading-policy', CLASS_POLICY), (err) => err.status === 403);
  await admin.put('/api/admin/grading-policy', CLASS_POLICY);
  // While teachers set weights, the school's own weights stay within the ranges, and a required type stays on.
  await assert.rejects(admin.put('/api/admin/activity-types', { types: [{ id: 'task', name: 'Assignment', weight: 10 }, { id: 'short-quiz', name: 'Short Quiz', weight: 10 }, { id: 'long-quiz', name: 'Long Quiz', weight: 20 }, { id: 'exam', name: 'Examination', weight: 60 }] }), /outside the range the grading policy allows/);
  await assert.rejects(admin.put('/api/admin/activity-types', { types: [{ id: 'task', name: 'Assignment', weight: 40 }, { id: 'short-quiz', name: 'Short Quiz', weight: 30 }, { id: 'long-quiz', name: 'Long Quiz', weight: 30 }, { id: 'exam', name: 'Examination', weight: 0, active: false }] }), /requires cannot be switched off/);
  // Teachers set weights within the limits; every rule is checked by the server.
  const bad = async (types, re) => assert.rejects(t1.put(`/api/classes/${sec.id}/grading`, { types }), re);
  await bad(MINE.map((x) => (x.id === 'task' ? { ...x, weight: 10 } : x)), /add up to 90%/);
  await bad(MINE.filter((x) => x.id !== 'exam').map((x) => (x.id === 'task' ? { ...x, weight: 50 } : x)), /Examination is required/);
  await bad(MINE.map((x) => (x.id === 'exam' ? { ...x, weight: 20 } : x.id === 'task' ? { ...x, weight: 30 } : x)), /allows 30–50%/);
  await bad(MINE.map((x) => (x.name === 'Laboratory' ? { ...x, weight: 35 } : x.id === 'exam' ? { ...x, weight: 15 } : x)), /allows 5–30% for a type a teacher adds|allows 30–50%/);
  await bad([...MINE, { name: 'Recitation', weight: 0 }, { name: 'Project', weight: 0 }], /at most 6/);
  await bad(MINE.map((x) => (x.name === 'Laboratory' ? { name: 'examination', weight: 20 } : x)), /one of the school's types|twice/);
  await assert.rejects(t2.put(`/api/classes/${sec.id}/grading`, { types: MINE }), /Class not found/);
  await assert.rejects(s1.put(`/api/classes/${sec.id}/grading`, { types: MINE }), (err) => err.status === 401 || err.status === 403);
  await t1.put(`/api/classes/${sec.id}/grading`, { types: MINE });
  const g = await t1.get(`/api/classes/${sec.id}/grading`);
  assert.equal(g.source, 'class');
  assert.deepEqual(g.types.map((x) => `${x.name} ${x.weight}`), ['Assignment 20', 'Short Quiz 15', 'Long Quiz 15', 'Laboratory 20', 'Examination 30']);
  // The class's own type is offered for its activities, and the running grade uses the class's weights.
  assert.ok((await t1.get(`/api/activity-types?class=${sec.id}`)).some((x) => x.id === 'c-laboratory'));
  const lab = await t1.post(`/api/classes/${sec.id}/assignments`, { title: 'Lab 1', points: 10, published: true, typeId: 'c-laboratory', inClass: true });
  assert.equal(lab.typeId, 'c-laboratory');
  const task = await t1.post(`/api/classes/${sec.id}/assignments`, { title: 'Essay', points: 10, published: true, typeId: 'task' });
  const stud1 = (await t1.get(`/api/classes/${sec.id}/roster`)).find((r) => r.student.name === 'stud1').student.id;
  await t1.put(`/api/assignments/${lab.id}/scores`, { scores: { [stud1]: 10 } });
  const sub = await s1.post(`/api/assignments/${task.id}/submit`, { text: 'done' });
  await t1.post(`/api/submissions/${sub.id}/grade`, { score: 5 });
  const [mine] = await s1.get('/api/my/grades');
  assert.equal(mine.percent, 75, '(100% × 20 + 50% × 20) ÷ 40');
  const seen = await s1.get(`/api/classes/${sec.id}/grading`);
  assert.equal(seen.mine['c-laboratory'].percent, 100);
  assert.equal(seen.history, undefined, 'students do not see the teacher\'s history');
  // A type in use cannot be taken away; a change after scores needs a reason, and the students are told.
  await assert.rejects(t1.put(`/api/classes/${sec.id}/grading`, { types: [{ id: 'task', weight: 40 }, { id: 'short-quiz', weight: 15 }, { id: 'long-quiz', weight: 15 }, { id: 'exam', weight: 30 }] }), /Laboratory is the type of 1 activity/);
  const changed = MINE.map((x) => (x.id === 'task' ? { ...x, weight: 25 } : x.id === 'long-quiz' ? { ...x, weight: 10 } : x));
  await assert.rejects(t1.put(`/api/classes/${sec.id}/grading`, { types: changed }), /scores are already recorded/);
  await t1.put(`/api/classes/${sec.id}/grading`, { types: changed, reason: 'The long quiz was moved to the final exam week.' });
  const told = await s1.get('/api/me/notifications');
  assert.ok(JSON.stringify(told).includes('changed how your grade is weighted'));
  // Locked once a final grade is given.
  const book = await t1.get(`/api/classes/${sec.id}/gradebook`);
  assert.ok(book.types.some((x) => x.id === 'c-laboratory'));
  await t1.put(`/api/classes/${sec.id}/final-grades`, { grades: [{ enrollmentId: book.rows[0].enrollmentId, grade: 80 }] });
  await assert.rejects(t1.put(`/api/classes/${sec.id}/grading`, { types: MINE, reason: 'Trying again after grading.' }), /Final grades are given/);
  // The shared check agrees with the server (the screen uses it as the teacher types).
  assert.deepEqual(checkClassTypes(mergePolicy(CLASS_POLICY), e.db.data.activityTypes, MINE).problems, []);
  void login;
});

test('grading policy: a term keeps the policy it started with; re-applying needs a reason; the grade sheet shows the weights', async () => {
  const e = env();
  const { admin, t1, s1, sec } = await classroom(e);
  await admin.put('/api/admin/grading-policy', CLASS_POLICY);
  await t1.put(`/api/classes/${sec.id}/grading`, { types: MINE });
  e.at('2026-08-20'); // classes started on 08-15
  const task = await t1.post(`/api/classes/${sec.id}/assignments`, { title: 'Essay', points: 10, published: true, typeId: 'task' });
  const quiz = await t1.post(`/api/classes/${sec.id}/assignments`, { kind: 'quiz', title: 'Q', typeId: 'exam', published: true, questions: [{ type: 'truefalse', prompt: 'x', points: 1, answer: true }] });
  const sub = await s1.post(`/api/assignments/${task.id}/submit`, { text: 'done' });
  await t1.post(`/api/submissions/${sub.id}/grade`, { score: 5 });
  const { id } = await s1.post(`/api/quizzes/${quiz.id}/start`);
  const qid = (await s1.get(`/api/quizzes/${quiz.id}`)).current.questions[0].id;
  await s1.put(`/api/attempts/${id}`, { answers: { [qid]: true }, submit: true });
  const before = (await s1.get('/api/my/grades'))[0].percent;
  assert.equal(before, 80, '(50% × 20 + 100% × 30) ÷ 50');
  // The school goes back to fixed weights and changes them: the running term is not touched.
  await admin.put('/api/admin/grading-policy', { mode: 'school' });
  await admin.put('/api/admin/activity-types', { types: [{ id: 'task', name: 'Assignment', weight: 90 }, { id: 'short-quiz', name: 'Short Quiz', weight: 10 }, { id: 'long-quiz', name: 'Long Quiz', weight: 0 }, { id: 'exam', name: 'Examination', weight: 0 }] });
  assert.equal((await s1.get('/api/my/grades'))[0].percent, before);
  const view = await admin.get('/api/admin/grading-policy');
  const first = view.terms.find((x) => x.name === 'First Semester');
  assert.equal(first.kept.mode, 'class');
  assert.equal(first.ownWeights, 1);
  // A term that has not started takes the new policy.
  const next = await admin.post('/api/admin/terms', { name: 'Second Semester', startDate: '2027-01-10', endDate: '2027-05-10', enrollStart: '2026-12-01', enrollEnd: '2027-01-15' });
  assert.equal(view.terms.some((x) => x.id === next.id), false);
  assert.equal((await admin.get('/api/admin/grading-policy')).terms.find((x) => x.id === next.id).kept, null);
  // Re-applying to the running term: a reason, then the class goes back to the school's weights.
  await assert.rejects(admin.post(`/api/admin/grading-policy/terms/${first.id}/reapply`, { reason: 'x' }), /at least 10 characters/);
  await assert.rejects(admin.post(`/api/admin/grading-policy/terms/${next.id}/reapply`, { reason: 'Set up after the term started.' }), /has not started/);
  const after = await admin.post(`/api/admin/grading-policy/terms/${first.id}/reapply`, { reason: 'The Academic Council kept fixed weights.' });
  assert.equal(after.kept.mode, 'school');
  assert.equal(after.kept.history.length, 1);
  assert.equal((await t1.get(`/api/classes/${sec.id}/grading`)).source, 'school');
  assert.equal((await s1.get('/api/my/grades'))[0].percent, 50, 'the school\'s weights now: Assignment 90% (50%), Examination 0%');
  // Back to class mode for this term, own weights again, then the grade sheet carries them for the dean.
  await admin.put('/api/admin/activity-types', { types: [{ id: 'task', name: 'Assignment', weight: 30 }, { id: 'short-quiz', name: 'Short Quiz', weight: 20 }, { id: 'long-quiz', name: 'Long Quiz', weight: 20 }, { id: 'exam', name: 'Examination', weight: 30 }] });
  await admin.put('/api/admin/grading-policy', CLASS_POLICY);
  await admin.post(`/api/admin/grading-policy/terms/${first.id}/reapply`, { reason: 'Teachers may set their weights after all.' });
  await t1.put(`/api/classes/${sec.id}/grading`, { types: MINE.filter((x) => x.name !== 'Laboratory').map((x) => (x.id === 'task' ? { ...x, weight: 40 } : x)), reason: 'No laboratory work this term.' });
  const book = await t1.get(`/api/classes/${sec.id}/gradebook`);
  await t1.put(`/api/classes/${sec.id}/final-grades`, { grades: book.rows.map((r) => ({ enrollmentId: r.enrollmentId, grade: 85 })) });
  await t1.post(`/api/academic/grade-sheets/${sec.id}/submit`, {});
  const sheet = await admin.get(`/api/academic/grade-sheets/${sec.id}`);
  assert.equal(sheet.weights.source, 'class');
  assert.deepEqual(sheet.weights.types.map((x) => x.weight), [40, 15, 15, 30]);
  // Both changes after scores show: the policy re-applied by the school, then the teacher's own.
  assert.deepEqual(sheet.weights.changedAfterScores.map((h) => h.by), ['Ada Admin', 'teach1']);
  assert.match(sheet.weights.changedAfterScores[0].reason, /^Policy re-applied/);
  assert.match(sheet.weights.changedAfterScores[1].reason, /No laboratory/);
  await assert.rejects(t1.put(`/api/classes/${sec.id}/grading`, { types: MINE, reason: 'After the sheet was submitted.' }), /locked/);
  await assert.rejects(admin.post(`/api/admin/grading-policy/terms/${first.id}/reapply`, { reason: 'Once more after submission.' }), /submitted, approved or posted/);
});

test('Moodle XML: questions are converted, unreadable ones are named, bad files are refused', () => {
  const r = parseMoodleXml(sampleMoodleXml());
  assert.deepEqual(r.categories, ['IT201 Classes and objects']);
  assert.deepEqual(r.questions.map((q) => q.type), ['single', 'multiple', 'truefalse', 'short', 'single', 'single', 'single', 'essay']);
  const [mc, multi, tf, short] = r.questions;
  assert.equal(mc.prompt, 'An object is…');
  assert.equal(mc.points, 2);
  assert.equal(mc.options.filter((o) => o.correct).map((o) => o.text).join(), 'An instance of a class');
  assert.match(mc.explanation, /made from a class with new[\s\S]*An instance of a class: Right/);
  assert.deepEqual(multi.options.filter((o) => o.correct).map((o) => o.text), ['public', 'private']);
  assert.equal(tf.answer, true);
  assert.deepEqual(short.answers, ['extends']);
  assert.ok(r.notes.some((n) => /split into 3/.test(n)) && r.notes.some((n) => /part of the marks/.test(n)));
  assert.deepEqual(r.skipped.map((x) => x.what), ['Reading for this part (Description)', 'Area of a circle (Calculated)']);
  // Bad input: clear messages, nothing half-read; entity expansion and DOCTYPEs are refused.
  assert.throws(() => parseMoodleXml('not xml at all'), /no <quiz>/);
  assert.throws(() => parseMoodleXml('<quiz><question type="essay"><name><text>x</text></name></quiz>'), /not well-formed/);
  assert.throws(() => parseMoodleXml('<?xml version="1.0"?><!DOCTYPE quiz [<!ENTITY a "aaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]><quiz>&b;</quiz>'), /declares its own entities/);
  assert.throws(() => parseMoodleXml('<quiz></quiz>'), /no questions/);
  assert.throws(() => parseXml('<a>'.repeat(200)), /nested too deeply/);
  assert.equal(parseXml('<a b="&lt;x&gt;">&#65;&amp;&unknown;</a>').children[0].text, 'A&&unknown;');
  assert.equal(htmlToText('<p>One<br>two</p><script>alert(1)</script><a href="javascript:x">link</a>').text, 'One\ntwo\nlink');
});

test('Moodle backup (.mbz): a backup built in the test round-trips; people\'s data is never imported', async () => {
  // tar: long names, folders skipped, ".." never looked up.
  const tar = writeTar([{ path: `${'deep/'.repeat(30)}file.txt`, data: 'deep' }, { path: '../escape.txt', data: 'no' }, { path: 'a.txt', data: Buffer.from([1, 2, 3]) }]);
  const back = readTar(tar);
  assert.equal(back.get(`${'deep/'.repeat(30)}file.txt`).toString(), 'deep');
  assert.equal(back.has('../escape.txt') || back.has('escape.txt'), false);
  assert.deepEqual([...back.get('a.txt')], [1, 2, 3]);
  assert.throws(() => readTar(Buffer.alloc(1024, 7)), /not a tar archive/);
  // The archive refuses what it is not.
  assert.throws(() => readMbz(Buffer.from('PK\u0003\u0004xxxx')), /ZIP file/);
  assert.throws(() => readMbz(Buffer.from('hello')), /not a Moodle course backup/);
  assert.throws(() => readMbz(gzipTar([{ path: 'x.txt', data: 'x' }])), /no moodle_backup.xml/);
  const was = MBZ_LIMITS.unpackedBytes;
  MBZ_LIMITS.unpackedBytes = 64 * 1024;
  try {
    assert.throws(() => readMbz(gzipSync(Buffer.alloc(1024 * 1024))), /larger than/);
  } finally {
    MBZ_LIMITS.unpackedBytes = was;
  }
  const plan = mbzPlan(readMbz(sampleMbz()));
  assert.equal(plan.title, 'IT201 Object-Oriented Programming (old LMS)');
  assert.deepEqual(plan.items.map((x) => `${x.kind}:${x.title}`), [
    'lesson:General', 'lesson:Course outline', 'link:Java documentation',
    'lesson:Week 1: Classes and objects', 'file:Week 1 slides', 'task:Lab report 1', 'lesson:Quiz 1: Classes and objects'.replace('lesson', 'quiz'),
  ]);
  const quiz = plan.items.find((x) => x.kind === 'quiz');
  assert.deepEqual(quiz.questions.map((q) => `${q.type}/${q.points}`), ['single/2', 'truefalse/1', 'essay/5']);
  assert.deepEqual(quiz.quiz, { timeLimit: 10, attempts: 1, shuffle: true });
  assert.equal(plan.items.find((x) => x.kind === 'task').points, 50);
  assert.match(plan.items[0].body, /Bring your laptop[\s\S]*From this topic/);
  assert.ok(plan.skipped.some((x) => /Questions forum/.test(x.what) && /students' data/.test(x.why)));
  assert.ok(plan.notes.some((n) => /random questions/.test(n)));
  assert.equal(plan.studentData.found, true);
  assert.equal(plan.studentData.notes.length, 4); // users included, 2 accounts, the gradebook, 1 handed-in file
  const json = JSON.stringify(plan);
  for (const s of ['student.sample', 'Sample Student', 'my-lab-report', 'When is the lab due']) assert.ok(!json.includes(s), `${s} is not in the plan`);

  // Through the routes: preview, import (drafts), the log, undo.
  const e = env();
  const { t1, t2, s1, sec } = await classroom(e);
  const body = { kind: 'mbz', file: file('it201.mbz', sampleMbz()) };
  await assert.rejects(t2.post(`/api/classes/${sec.id}/import/preview`, body), /Class not found/);
  await assert.rejects(s1.post(`/api/classes/${sec.id}/import/preview`, body), (err) => err.status === 401 || err.status === 403);
  const preview = await t1.post(`/api/classes/${sec.id}/import/preview`, body);
  assert.deepEqual(preview.counts, { lessons: 3, links: 1, files: 1, tasks: 1, quizzes: 1, questions: 3 });
  assert.equal(preview.studentData.found, true);
  assert.equal(e.db.data.lessons.length, 0, 'a preview makes nothing');
  const done = await t1.post(`/api/classes/${sec.id}/import`, { ...body, include: { resources: true, lessons: true, activities: true } });
  assert.equal(done.imported, true);
  const d = e.db.data;
  assert.equal(d.lessons.filter((x) => x.sectionId === sec.id && !x.published).length, 3);
  assert.equal(d.resources.filter((x) => x.sectionId === sec.id && !x.published).length, 2);
  assert.equal(d.assignments.filter((x) => x.sectionId === sec.id && !x.published).length, 2);
  assert.equal((await s1.get(`/api/classes/${sec.id}/lessons`)).length, 0, 'students see nothing until it is published');
  const all = JSON.stringify(d);
  for (const s of ['student.sample', 'Sample Student', 'my-lab-report', 'When is the lab due', 'finalgrade']) assert.ok(!all.includes(s), `${s} is not stored`);
  const log = (await t1.get(`/api/classes/${sec.id}/imports`)).imports[0];
  assert.equal(log.fileName, 'it201.mbz');
  assert.equal(log.sha256.length, 64);
  assert.equal(log.counts.files, 1);
  await assert.rejects(t1.post(`/api/classes/${sec.id}/import`, { kind: 'mbz', file: file('big.mbz', Buffer.alloc(12 * 1024 * 1024 + 4096)) }), /at most 12\.0 MB/);
  await t1.del(`/api/imports/${log.id}`);
  assert.equal(d.lessons.filter((x) => x.sectionId === sec.id).length, 0);
  assert.equal(d.files.length, 0, 'the imported file is deleted too');
  await assert.rejects(t1.del(`/api/imports/${log.id}`), /undone already/);
});

test('import: a Moodle XML file becomes a draft quiz; a CSV gives lessons and links', async () => {
  const e = env();
  const { t1, s1, sec } = await classroom(e);
  const xml = { kind: 'questions', title: 'Chapter 3 quiz', file: file('questions.xml', sampleMoodleXml()) };
  const p = await t1.post(`/api/classes/${sec.id}/import/preview`, xml);
  assert.equal(p.items.length, 1);
  assert.equal(p.items[0].title, 'Chapter 3 quiz');
  assert.match(p.items[0].detail, /^8 questions · 14 points/);
  await t1.post(`/api/classes/${sec.id}/import`, xml);
  const quiz = e.db.data.assignments.find((x) => x.title === 'Chapter 3 quiz');
  assert.equal(quiz.kind, 'quiz');
  assert.equal(quiz.published, false);
  assert.equal(quiz.questions.length, 8);
  assert.ok(quiz.questions[0].explanation);
  // The teacher opens it in the quiz builder: the explanation stays when it is saved.
  const saved = await t1.put(`/api/assignments/${quiz.id}`, { ...quiz, published: true });
  assert.ok(saved.questions[0].explanation);
  await assert.rejects(t1.post(`/api/classes/${sec.id}/import/preview`, { kind: 'questions', file: file('x.xml', '<quiz><question type="essay"></quiz>') }), /not well-formed/);
  const csv = await t1.post(`/api/classes/${sec.id}/import/preview`, { kind: 'csv', file: file('lessons.csv', sampleCsv()) });
  assert.deepEqual(csv.counts, { lessons: 2, links: 1, files: 0, tasks: 0, quizzes: 0, questions: 0 });
  assert.deepEqual(csv.skipped.map((x) => x.why), ['its link does not start with http:// or https://', 'the type "video" is not lesson or link']);
  await t1.post(`/api/classes/${sec.id}/import`, { kind: 'csv', file: file('lessons.csv', sampleCsv()), include: { lessons: true, resources: false } });
  assert.equal(e.db.data.lessons.length, 2);
  assert.equal(e.db.data.resources.length, 0, 'resources were unticked');
  assert.equal(e.db.data.lessons[1].link, 'https://example.org/chapter-4');
  await assert.rejects(t1.post(`/api/classes/${sec.id}/import/preview`, { kind: 'csv', file: file('x.csv', 'name\n') }), /no rows/);
  void s1;
});

test('faculty evaluation export: registrar and administrators only, logged with a purpose, officially enrolled students', async () => {
  const e = env();
  const { admin, t1, s1, sec, students, term, login } = await classroom(e);
  await admin.post('/api/admin/users', { role: 'registrar', username: 'reg1', name: 'Reg One', password: 'password123', mustChangePassword: false });
  await admin.post('/api/admin/users', { role: 'dean', username: 'dean1', name: 'Dean One', password: 'password123', mustChangePassword: false });
  const as = async (u) => {
    const c = e.client();
    await c.post('/api/admin/auth/login', { username: u, password: 'password123' });
    return c;
  };
  const reg = await as('reg1');
  const dean = await as('dean1');
  for (const c of [t1, s1, dean]) await assert.rejects(c.get('/api/admin/evaluation-export'), (err) => err.status === 401 || err.status === 403);
  await assert.rejects(dean.post('/api/admin/evaluation-export', { termId: term.id, purpose: 'Faculty evaluation run' }), (err) => err.status === 403);
  // stud1 is officially enrolled; stud2 is not.
  e.db.data.registrations.push({ id: 'r1', studentId: students.s1.id, termId: term.id, status: 'enrolled', history: [] });
  e.db.data.users.find((u) => u.username === 'teach1').employeeNo = 'T-0001';
  const opts = await reg.get('/api/admin/evaluation-export');
  assert.ok(opts.columns.some((c) => c.key === 'evaluatorToken'));
  const pre = await reg.post('/api/admin/evaluation-export/preview', { termId: term.id });
  assert.equal(pre.counts.rows, 1);
  assert.equal(pre.counts.notOfficial, 1);
  assert.deepEqual(pre.headers, ['Term', 'Section code', 'Subject code', 'Subject title', 'Employee no.', 'Teacher', 'Evaluator token'], 'the student is a token unless the identity is asked for');
  assert.deepEqual(pre.rows[0].slice(4, 6), ['T-0001', 'teach1']);
  assert.match(pre.rows[0][6], /^[0-9A-F]{16}$/);
  await assert.rejects(reg.post('/api/admin/evaluation-export', { termId: term.id }), /what the export is for/);
  // Mapped and renamed columns, JSON, everyone enrolled.
  const columns = [{ key: 'subjectCode', header: 'SUBJ' }, { key: 'teacherEmployeeNo', header: 'FACULTY_ID' }, { key: 'evaluatorToken', header: 'EVALUATOR' }];
  const out = await reg.post('/api/admin/evaluation-export', { termId: term.id, format: 'json', columns, officialOnly: false, purpose: 'Faculty evaluation, first semester (test)', recipient: 'Evaluation office' });
  const json = JSON.parse(out.content);
  assert.equal(json.rows.length, 2);
  assert.deepEqual(Object.keys(json.rows[0]), ['SUBJ', 'FACULTY_ID', 'EVALUATOR']);
  assert.match(json.rows[0].EVALUATOR, /^[0-9A-F]{16}$/);
  assert.ok(!out.content.includes('stud1'), 'no names when not asked for');
  const csv = await reg.post('/api/admin/evaluation-export', { termId: term.id, format: 'csv', purpose: 'Faculty evaluation, first semester (test)', recipient: 'Evaluation office' });
  assert.match(csv.content, /^﻿Term,Section code/);
  assert.equal(csv.content.trim().split('\r\n').length, 2);
  // Sections layout: one row per section with students.
  const bySection = await reg.post('/api/admin/evaluation-export/preview', { termId: term.id, layout: 'sections', officialOnly: false });
  assert.equal(bySection.rows.length, 1);
  assert.equal(bySection.rows[0].at(-1), 2);
  await assert.rejects(reg.post('/api/admin/evaluation-export/preview', { termId: term.id, layout: 'sections', columns: [{ key: 'studentName' }] }), /not a column of this layout/);
  await assert.rejects(reg.post('/api/admin/evaluation-export/preview', { termId: term.id, columns: [{ key: 'studentName', header: 'X' }, { key: 'teacherName', header: 'x' }] }), /same heading/);
  // The log: who, when, the purpose; the audit trail has it too.
  const log = (await reg.get('/api/admin/evaluation-export')).exports;
  assert.equal(log.length, 2);
  assert.equal(log[0].purpose, 'Faculty evaluation, first semester (test)');
  assert.equal(log[0].by, 'Reg One');
  // Profiles keep a column layout.
  const prof = await reg.post('/api/admin/evaluation-profiles', { name: 'FTEES', layout: 'pairs', format: 'csv', columns });
  await assert.rejects(reg.post('/api/admin/evaluation-profiles', { name: 'ftees', columns }), /already/);
  await reg.put(`/api/admin/evaluation-profiles/${prof.id}`, { name: 'FTEES v2', columns: columns.slice(0, 2) });
  assert.equal((await reg.get('/api/admin/evaluation-export')).profiles[0].columns.length, 2);
  await reg.del(`/api/admin/evaluation-profiles/${prof.id}`);
  void sec;
  void login;
});

test('demo: the current term let teachers set weights, IT201 A has its own, and the demo removes them', async () => {
  const e = env();
  const admin = e.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const d = e.db.data;
  assert.equal(d.gradePolicyTerms.filter((x) => x.demo).length, 1);
  assert.equal(d.classGrading.length, 1);
  assert.equal(d.gradingPolicy.mode, 'school', 'the school\'s own policy is left as it is');
  assert.equal(d.evaluationProfiles.length, 1);
  const t = e.client();
  await t.post('/api/auth/login', { username: 'teacher.demo', password: 'demo1234' });
  const it201 = (await t.get('/api/classes')).find((c) => c.course.code === 'IT201' && c.name === 'A');
  const g = await t.get(`/api/classes/${it201.id}/grading`);
  assert.equal(g.source, 'class');
  assert.equal(g.policy.mode, 'class');
  assert.ok(g.used['c-laboratory'] >= 1, 'her laboratory work counts as Laboratory');
  await admin.del('/api/admin/demo');
  assert.equal(d.gradePolicyTerms.length + d.classGrading.length + d.evaluationProfiles.length, 0);
});

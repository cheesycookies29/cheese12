// Learn: copying and backing up a class's content (LMS-PL-11), rubrics (LMS-PL-16) and the exam
// integrity options (LMS-PL-14): shuffled choices, pools, one question at a time, an access code, and
// the page-leave log that stays off until the school switches it on with the DPO's approval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { rubricTotal, rubricPoints } from '../shared/rubric.js';

const RUBRIC = {
  title: 'Essay rubric', description: 'For essays',
  criteria: [
    { title: 'Content', description: 'Accurate', levels: [{ title: 'Excellent', points: 10, description: 'All correct' }, { title: 'Good', points: 7, description: '' }, { title: 'Poor', points: 2, description: '' }] },
    { title: 'Language', levels: [{ title: 'Excellent', points: 10 }, { title: 'Good', points: 6 }, { title: 'Poor', points: 0 }] },
  ],
};
const single = (prompt, extra = {}) => ({ type: 'single', prompt, points: 2, options: [{ text: 'Right', correct: true }, { text: 'Wrong 1' }, { text: 'Wrong 2' }, { text: 'Wrong 3' }], ...extra });
const quizBody = (extra = {}) => ({ kind: 'quiz', title: 'Quiz', published: true, quiz: { timeLimit: 0, attempts: 0, shuffle: false, showResults: 'immediately', ...(extra.quiz || {}) }, questions: extra.questions || [single('Q1'), single('Q2')] });

// A second section of PROG1 this term for teach2 (who taught it last term too), and one for teach1.
async function world() {
  const env = setup();
  const s = await seed(env);
  const fresh = await s.admin.post('/api/admin/sections', { courseId: s.courses.prog1.id, termId: s.term.id, name: 'B', teacherId: s.teachers.t2.id, capacity: 30, meetings: [] });
  const t1 = await s.login('teach1');
  const t2 = await s.login('teach2');
  return { env, s, t1, t2, fresh, old: s.sections.pastProg1 };
}

test('copy class content: drafts, dates moved to the new term, files as new copies, no student data', async () => {
  const { env, s, t1, t2, fresh, old } = await world();
  // Last term's class (Summer, starts 2026-05-01), with students' work in it.
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: old.id, override: true });
  await t2.post(`/api/classes/${old.id}/lessons`, { title: 'Week 1', body: 'Notes', link: 'https://example.org/w1', published: true });
  await t2.post(`/api/classes/${old.id}/lessons`, { title: 'Week 2', body: 'More notes', published: true });
  await t2.post(`/api/classes/${old.id}/announcements`, { title: 'Welcome', body: 'Hello class' });
  await t2.post(`/api/classes/${old.id}/resources`, { url: 'https://example.org/reading', title: 'Reading' });
  const res = await t2.post(`/api/classes/${old.id}/resources`, { title: 'Outline', file: { name: 'outline.txt', type: 'text/plain', data: Buffer.from('the outline').toString('base64') } });
  const rubric = await t2.post('/api/rubrics', RUBRIC);
  const task = await t2.post(`/api/classes/${old.id}/assignments`, { kind: 'task', title: 'Essay 1', instructions: 'Write', opensAt: '2026-05-10T08:00', dueAt: '2026-05-20T23:59', points: 40, allowLate: true, published: true });
  await t2.put(`/api/assignments/${task.id}/rubric`, { rubricId: rubric.id, scale: true });
  const quiz = await t2.post(`/api/classes/${old.id}/assignments`, {
    ...quizBody({ quiz: { shuffleChoices: true, oneAtATime: true, pools: [{ id: 'p1', name: 'Basics', draw: 1 }] }, questions: [single('Fixed'), single('Pool A', { pool: 'p1' }), single('Pool B', { pool: 'p1' }), { type: 'essay', prompt: 'Explain', points: 10, rubric: RUBRIC }] }),
    title: 'Quiz 1', dueAt: '2026-06-01T17:00',
  });
  await t2.put(`/api/quizzes/${quiz.id}/access-code`, { code: 'SECRET-1' });
  const stud = await s.login('stud1');
  env.db.data.submissions.push({ id: 'sub-x', assignmentId: task.id, studentId: s.students.s1.id, text: 'private work', score: 30, feedback: 'ok', submittedAt: '2026-05-19T10:00:00.000Z', attempts: 1 });
  env.db.data.attempts.push({ id: 'att-x', assignmentId: quiz.id, studentId: s.students.s1.id, startedAt: '2026-05-30T10:00:00.000Z', deadline: '2026-05-30T11:00:00.000Z', submittedAt: '2026-05-30T10:30:00.000Z', answers: {}, manualScores: {}, feedback: {}, order: null });

  // Only the teacher of both classes may copy; the sources are the other classes they teach.
  const sources = await t2.get(`/api/classes/${fresh.id}/content/sources`);
  const src = sources.sources.find((x) => x.id === old.id);
  assert.deepEqual([src.lessons, src.resources, src.activities, src.quizzes, src.sameCourse], [2, 2, 1, 1, true]);
  assert.equal(src.shiftDays, 106, 'Summer starts 1 May, First Semester 15 August');
  await assert.rejects(t1.post(`/api/classes/${s.sections.prog1.id}/content/copy`, { fromSectionId: old.id }), (e) => e.status === 404, 'not a class teach1 taught');
  await assert.rejects(t1.post(`/api/classes/${fresh.id}/content/copy`, { fromSectionId: old.id }), (e) => e.status === 404);
  await assert.rejects(stud.post(`/api/classes/${fresh.id}/content/copy`, { fromSectionId: old.id }), (e) => e.status === 403);
  await assert.rejects(stud.get(`/api/classes/${old.id}/content/export`), (e) => e.status === 403);

  const before = { subs: env.db.data.submissions.length, attempts: env.db.data.attempts.length, ann: env.db.data.announcements.length, files: env.db.data.files.length };
  const r = await t2.post(`/api/classes/${fresh.id}/content/copy`, { fromSectionId: old.id, dates: 'shift' });
  assert.deepEqual([r.lessons, r.resources, r.activities, r.quizzes, r.dates, r.shiftDays], [2, 2, 1, 1, 'shifted', 106]);
  const d = env.db.data;
  // Everything is a draft.
  const lessons = d.lessons.filter((l) => l.sectionId === fresh.id);
  assert.deepEqual(lessons.map((l) => [l.title, l.published, l.link]), [['Week 1', false, 'https://example.org/w1'], ['Week 2', false, '']]);
  const copied = d.resources.filter((x) => x.sectionId === fresh.id);
  assert.ok(copied.every((x) => x.published === false));
  // The file is a new copy: deleting the copy leaves the original in place.
  const fileCopy = copied.find((x) => x.kind === 'file');
  assert.notEqual(fileCopy.fileId, res.fileId);
  assert.equal(d.files.length, before.files + 1);
  assert.equal(d.files.find((f) => f.id === fileCopy.fileId).sectionId, fresh.id);
  await t2.del(`/api/resources/${fileCopy.id}`);
  assert.equal((await t2.get(`/api/files/${res.fileId}`)).raw.toString(), 'the outline');
  // Activities: drafts, dates moved by 106 days, the rubric and the quiz settings came along.
  const acts = d.assignments.filter((x) => x.sectionId === fresh.id);
  assert.ok(acts.every((x) => x.published === false));
  const newTask = acts.find((x) => x.kind === 'task');
  assert.deepEqual([newTask.opensAt, newTask.dueAt, newTask.points, newTask.allowLate], ['2026-08-24T08:00', '2026-09-03T23:59', 40, true]);
  assert.equal(newTask.rubric.title, 'Essay rubric');
  assert.equal(newTask.rubric.total, 20);
  const newQuiz = acts.find((x) => x.kind === 'quiz');
  assert.equal(newQuiz.dueAt, '2026-09-15T17:00');
  assert.deepEqual([newQuiz.quiz.shuffleChoices, newQuiz.quiz.oneAtATime, newQuiz.quiz.pools.length, newQuiz.quiz.pools[0].draw], [true, true, 1, 1]);
  assert.notEqual(newQuiz.quiz.pools[0].id, 'p1', 'pools get new ids');
  assert.equal(newQuiz.questions.filter((q) => q.pool === newQuiz.quiz.pools[0].id).length, 2);
  assert.equal(newQuiz.questions.find((q) => q.type === 'essay').rubric.criteria.length, 2);
  assert.ok(newQuiz.questions.every((q) => !quiz.questions.some((o) => o.id === q.id)), 'questions are new questions');
  assert.equal(newQuiz.points, quiz.points);
  // No student data, no announcements, no access code.
  assert.equal(d.submissions.length, before.subs);
  assert.equal(d.attempts.length, before.attempts);
  assert.equal(d.announcements.length, before.ann);
  assert.equal(d.submissions.some((x) => acts.some((a) => a.id === x.assignmentId)), false);
  assert.equal(d.examAccess.some((x) => x.id === newQuiz.id), false);
  assert.equal((await t2.get(`/api/quizzes/${newQuiz.id}`)).accessCode, '');
  // The source is untouched.
  assert.equal(d.submissions.filter((x) => x.assignmentId === task.id).length >= 1, true);
  assert.equal(d.lessons.filter((l) => l.sectionId === old.id && l.published).length, 2);

  // Clearing the dates instead; choosing only some kinds.
  const r2 = await t2.post(`/api/classes/${fresh.id}/content/copy`, { fromSectionId: old.id, dates: 'clear', include: { lessons: false, resources: false } });
  assert.deepEqual([r2.lessons, r2.resources, r2.activities, r2.quizzes, r2.dates], [0, 0, 1, 1, 'cleared']);
  const cleared = d.assignments.filter((x) => x.sectionId === fresh.id).slice(-2);
  assert.ok(cleared.every((x) => x.opensAt === '' && x.dueAt === ''));

  // The registrar's office can copy between sections of the same course only, at its campus.
  const other = await s.admin.post('/api/admin/sections', { courseId: s.courses.prog1.id, termId: s.term.id, name: 'C', capacity: 30, meetings: [] });
  const viaAdmin = await s.admin.post(`/api/admin/sections/${other.id}/content/copy`, { fromSectionId: old.id, dates: 'shift' });
  assert.equal(viaAdmin.lessons, 2);
  await assert.rejects(s.admin.post(`/api/admin/sections/${s.sections.math.id}/content/copy`, { fromSectionId: old.id }), /same course/);
  // It is in the audit trail.
  assert.ok(env.api.audit.entries().some((e) => /Copied class content/.test(e.action)));
});

test('export a class as a file and import it: the round trip, and bad files are refused whole', async () => {
  const { env, s, t1, t2, fresh, old } = await world();
  await t2.post(`/api/classes/${old.id}/lessons`, { title: 'Week 1', body: 'Notes', published: true });
  await t2.post(`/api/classes/${old.id}/resources`, { title: 'Outline', description: 'Read first', file: { name: 'outline.txt', type: 'text/plain', data: Buffer.from('the outline').toString('base64') } });
  await t2.post(`/api/classes/${old.id}/resources`, { url: 'https://example.org/a' });
  const rubric = await t2.post('/api/rubrics', RUBRIC);
  const task = await t2.post(`/api/classes/${old.id}/assignments`, { kind: 'task', title: 'Essay', dueAt: '2026-05-20T23:59', points: 20, published: true });
  await t2.put(`/api/assignments/${task.id}/rubric`, { rubricId: rubric.id, scale: false });
  await t2.post(`/api/classes/${old.id}/assignments`, { ...quizBody({ quiz: { shuffleChoices: true, pools: [{ id: 'p', name: 'Pool', draw: 1 }] }, questions: [single('A', { pool: 'p' }), single('B', { pool: 'p' }), { type: 'short', prompt: 'Capital?', points: 1, answers: ['Manila'] }, { type: 'truefalse', prompt: 'Yes?', points: 1, answer: true }] }), title: 'Quiz' });
  env.db.data.submissions.push({ id: 'sub-y', assignmentId: task.id, studentId: s.students.s1.id, text: 'private work', score: 10, submittedAt: '2026-05-19T10:00:00.000Z' });

  const out = await t2.get(`/api/classes/${old.id}/content/export`);
  const pkg = out.package;
  assert.deepEqual([pkg.format, pkg.version], ['atlas-class-content', 1]);
  assert.equal(pkg.source.term.startDate, '2026-05-01');
  const json = JSON.stringify(pkg);
  assert.doesNotMatch(json, /private work|sub-y|stud1/, 'no student data in the file');
  assert.doesNotMatch(json, new RegExp(s.students.s1.id));
  assert.equal(Buffer.from(pkg.resources.find((r) => r.kind === 'file').file.data, 'base64').toString(), 'the outline');
  await assert.rejects(t1.get(`/api/classes/${old.id}/content/export`), (e) => e.status === 404, 'only the class\'s teacher');

  const sent = JSON.parse(json); // as the browser reads it from the file
  await assert.rejects(t1.post(`/api/classes/${fresh.id}/content/import`, { package: sent }), (e) => e.status === 404);
  const r = await t2.post(`/api/classes/${fresh.id}/content/import`, { package: sent, dates: 'shift' });
  assert.deepEqual([r.lessons, r.resources, r.activities, r.quizzes, r.shiftDays], [1, 2, 1, 1, 106]);
  const d = env.db.data;
  const acts = d.assignments.filter((x) => x.sectionId === fresh.id);
  assert.ok(acts.every((x) => !x.published));
  assert.equal(acts.find((x) => x.kind === 'task').dueAt, '2026-09-03T23:59');
  assert.deepEqual([acts.find((x) => x.kind === 'task').rubric.scale, acts.find((x) => x.kind === 'task').rubric.total], [false, 20]);
  const q = acts.find((x) => x.kind === 'quiz');
  assert.deepEqual([q.questions.length, q.quiz.pools[0].draw, q.points, q.quiz.shuffleChoices], [4, 1, 4, true]);
  assert.equal(q.questions.find((x) => x.type === 'short').answers[0], 'Manila');
  const file = d.resources.find((x) => x.sectionId === fresh.id && x.kind === 'file');
  assert.equal((await t2.get(`/api/files/${file.fileId}`)).raw.toString(), 'the outline');
  assert.equal(file.description, 'Read first');
  // A second export of the imported class says the same thing (apart from where and when).
  const again = (await t2.get(`/api/classes/${fresh.id}/content/export`)).package;
  const strip = (p) => JSON.stringify({ ...p, exportedAt: 0, source: 0, activities: p.activities.map((a) => ({ ...a, opensAt: 0, dueAt: 0, quiz: a.quiz && { ...a.quiz, pools: a.quiz.pools.map((x) => ({ ...x, id: 0 })) }, questions: a.questions?.map((x) => ({ ...x, pool: x.pool ? 1 : 0 })) })) });
  assert.equal(strip(again), strip(pkg));

  // Bad files: each is refused and nothing at all is added.
  const count = () => [d.lessons.length, d.resources.length, d.assignments.length, d.files.length].join();
  const start = count();
  const bad = (change, re) => {
    const p = JSON.parse(json);
    change(p);
    return assert.rejects(t2.post(`/api/classes/${fresh.id}/content/import`, { package: p, dates: 'clear' }), re);
  };
  await assert.rejects(t2.post(`/api/classes/${fresh.id}/content/import`, { package: 'text' }), /Choose a class content file/);
  await bad((p) => (p.format = 'something-else'), /not a class content file/);
  await bad((p) => (p.version = 2), /version 2/);
  await bad((p) => (p.students = [{ name: 'x' }]), /does not know/);
  await bad((p) => (p.lessons = 'none'), /not a list/);
  await bad((p) => (p.lessons[0].title = ''), /title is required/);
  await bad((p) => (p.lessons = Array.from({ length: 301 }, () => ({ title: 'x' }))), /too many lessons/);
  await bad((p) => (p.resources[1].url = 'javascript:alert(1)'), /http/);
  await bad((p) => (p.resources[0].file.data = '<not base64>'), /damaged/);
  await bad((p) => (p.resources[0].file.data = 'A'.repeat(15 * 1024 * 1024)), /larger than this school allows/);
  await bad((p) => (p.resources[0].kind = 'folder'), /neither a file nor a link/);
  await bad((p) => (p.activities[0].points = 99999), /Activity 1 .*Points must be between/);
  await bad((p) => (p.activities[1].questions[0].options = []), /Activity 2 .*at least two choices/);
  await bad((p) => (p.activities[1].quiz.pools[0].draw = 5), /cannot give 5/);
  await bad((p) => (p.activities[0].rubric.criteria[0].levels = []), /at least two levels/);
  await bad((p) => (p.activities[0].kind = 'survey'), /neither an assignment nor a quiz/);
  // The last lesson is fine but the quiz after it is not: the lesson is not added either.
  await bad((p) => { p.lessons.push({ title: 'Good lesson' }); p.activities[1].questions = []; }, /at least one question/);
  assert.equal(count(), start, 'a refused file adds nothing');
  // Dates cannot be moved when the file does not say when its term started.
  await assert.rejects(t2.post(`/api/classes/${fresh.id}/content/import`, { package: { ...JSON.parse(json), source: {} }, dates: 'shift' }), /cannot be moved/);
  // A file whose resource file was left out is brought in without it, and says so.
  const light = JSON.parse(json);
  light.resources[0] = { kind: 'file', title: 'Outline', file: null, omitted: 'too large' };
  const r3 = await t2.post(`/api/classes/${fresh.id}/content/import`, { package: light, dates: 'clear' });
  assert.deepEqual([r3.resources, r3.skippedFiles], [1, ['Outline']]);
  // A file never names a file already on the server (only a copy inside ATLAS does).
  const sneaky = JSON.parse(json);
  const someFile = d.files[0].id;
  sneaky.resources = [{ kind: 'file', title: 'Stolen', fileId: someFile }];
  const r4 = await t2.post(`/api/classes/${fresh.id}/content/import`, { package: sneaky, dates: 'clear', include: { lessons: false, activities: false } });
  assert.deepEqual([r4.resources, r4.skippedFiles], [0, ['Stolen']]);
});

test('rubrics: the bank, sharing through an administrator, scoring, and the copy kept on the activity', async () => {
  const { env, s, t1, t2 } = await world();
  const sec = s.sections.prog1.id;
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec });
  assert.equal(rubricTotal(RUBRIC), 20);
  // Building: checked field by field.
  await assert.rejects(t1.post('/api/rubrics', { ...RUBRIC, title: '' }), /needs a title/);
  await assert.rejects(t1.post('/api/rubrics', { ...RUBRIC, criteria: [] }), /at least one criterion/);
  await assert.rejects(t1.post('/api/rubrics', { ...RUBRIC, criteria: [{ title: 'C', levels: [{ title: 'Only', points: 5 }] }] }), /at least two levels/);
  await assert.rejects(t1.post('/api/rubrics', { ...RUBRIC, criteria: [{ title: 'C', levels: [{ title: 'A', points: -1 }, { title: 'B', points: 2 }] }] }), /between 0 and/);
  await assert.rejects(t1.post('/api/rubrics', { ...RUBRIC, criteria: [{ title: 'C', levels: [{ title: 'A', points: 0 }, { title: 'B', points: 0 }] }] }), /more than 0/);
  await assert.rejects((await s.login('stud1')).post('/api/rubrics', RUBRIC), (e) => e.status === 403);
  const r = await t1.post('/api/rubrics', { ...RUBRIC, ownerId: 'someone-else', share: 'school' });
  assert.deepEqual([r.total, r.share, r.mine], [20, 'private', true]);
  // The bank is each teacher's own.
  assert.equal((await t2.get('/api/rubrics')).length, 0);
  await assert.rejects(t2.put(`/api/rubrics/${r.id}`, RUBRIC), (e) => e.status === 404);
  // Offered to the school; an administrator shares it; then every teacher sees it, read-only, and can copy it.
  await t1.put(`/api/rubrics/${r.id}`, { ...r, offer: true });
  assert.equal((await t2.get('/api/rubrics')).length, 0, 'offered is not shared yet');
  assert.deepEqual((await s.admin.get('/api/admin/rubrics')).map((x) => [x.title, x.share]), [['Essay rubric', 'offered']]);
  await assert.rejects(t1.put(`/api/admin/rubrics/${r.id}/share`, { share: true }), (e) => e.status === 401);
  await s.admin.put(`/api/admin/rubrics/${r.id}/share`, { share: true });
  const seen = await t2.get('/api/rubrics');
  assert.deepEqual(seen.map((x) => [x.title, x.share, x.mine]), [['Essay rubric', 'school', false]]);
  await assert.rejects(t2.put(`/api/rubrics/${r.id}`, RUBRIC), (e) => e.status === 403);
  await assert.rejects(t2.del(`/api/rubrics/${r.id}`), (e) => e.status === 403);
  const mineNow = await t2.post(`/api/rubrics/${r.id}/copy`);
  assert.deepEqual([mineNow.mine, mineNow.title, mineNow.share], [true, 'Essay rubric (copy)', 'private']);

  // On an assignment: the students see it before handing in.
  const task = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'task', title: 'Essay', points: 50, published: true });
  await assert.rejects(t2.put(`/api/assignments/${task.id}/rubric`, { rubricId: r.id }), (e) => e.status === 404, 'not their class');
  await assert.rejects(t1.put(`/api/assignments/${task.id}/rubric`, { rubricId: mineNow.id }), (e) => e.status === 404, 'not their rubric');
  const small = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'task', title: 'Small', points: 10, published: true });
  await assert.rejects(t1.put(`/api/assignments/${small.id}/rubric`, { rubricId: r.id, scale: false }), /gives up to 20 points/);
  const snap = (await t1.put(`/api/assignments/${task.id}/rubric`, { rubricId: r.id, scale: true })).rubric;
  assert.deepEqual([snap.total, snap.scale, snap.rubricId], [20, true, r.id]);
  const stud = await s.login('stud1');
  let seenByStudent = await stud.get(`/api/assignments/${task.id}`);
  assert.equal(seenByStudent.rubric.criteria.length, 2);
  await stud.post(`/api/assignments/${task.id}/submit`, { text: 'my essay' });

  // Grading: a level for every criterion; the score is the sum, stretched to the activity's points.
  const [c1, c2] = snap.criteria;
  await assert.rejects(t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s1.id, levels: { [c1.id]: c1.levels[0].id } }), /level for every criterion/);
  await assert.rejects(t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s1.id, levels: { [c1.id]: c2.levels[0].id, [c2.id]: c2.levels[0].id } }), /one of the levels of "Content"/);
  await assert.rejects(t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s3.id, levels: {} }), /not in this class/);
  await assert.rejects(t2.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s1.id, levels: {} }), (e) => e.status === 404);
  const levels = { [c1.id]: c1.levels[1].id, [c2.id]: c2.levels[0].id }; // 7 + 10 = 17 of 20
  assert.deepEqual(rubricPoints(snap, levels, 50, true), { raw: 17, total: 20, complete: true, score: 42.5 });
  const graded = await t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s1.id, levels, comments: { [c1.id]: 'Check your second paragraph.', nonsense: 'x' }, feedback: 'Well done' });
  assert.equal(graded.score, 42.5);
  seenByStudent = await stud.get(`/api/assignments/${task.id}`);
  assert.equal(seenByStudent.mine.score, 42.5);
  assert.deepEqual([seenByStudent.mine.rubricMarks.raw, seenByStudent.mine.rubricMarks.total, seenByStudent.mine.rubricMarks.levels[c1.id]], [17, 20, c1.levels[1].id]);
  assert.deepEqual(seenByStudent.mine.rubricMarks.comments, { [c1.id]: 'Check your second paragraph.' });
  assert.equal(seenByStudent.mine.feedback, 'Well done');
  assert.equal((await t1.get(`/api/classes/${sec}/gradebook`)).rows.find((x) => x.student.id === s.students.s1.id).scores[task.id].score, 42.5);
  // The other student cannot see these marks; work on paper is graded without a hand-in.
  assert.equal((await (await s.login('stud2')).get(`/api/assignments/${task.id}`)).mine, null);
  const paper = await t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s2.id, levels: { [c1.id]: c1.levels[0].id, [c2.id]: c2.levels[0].id } });
  assert.deepEqual([paper.score, paper.submittedAt], [50, null]);

  // The snapshot: changing or deleting the rubric in the bank changes nothing already attached or graded.
  await t1.put(`/api/rubrics/${r.id}`, { title: 'Essay rubric v2', criteria: [{ title: 'Only one', levels: [{ title: 'Yes', points: 100 }, { title: 'No', points: 0 }] }] });
  seenByStudent = await stud.get(`/api/assignments/${task.id}`);
  assert.deepEqual([seenByStudent.rubric.title, seenByStudent.rubric.criteria.length, seenByStudent.rubric.total, seenByStudent.mine.score], ['Essay rubric', 2, 20, 42.5]);
  await t1.del(`/api/rubrics/${r.id}`);
  assert.equal((await stud.get(`/api/assignments/${task.id}`)).rubric.title, 'Essay rubric');
  // Once work is graded with it, the activity's rubric cannot be removed or replaced.
  await assert.rejects(t1.put(`/api/assignments/${task.id}/rubric`, { rubricId: null }), /already graded/);
  // Editing the activity keeps its rubric.
  await t1.put(`/api/assignments/${task.id}`, { title: 'Essay (edited)', points: 50, published: true });
  assert.equal((await t1.get(`/api/assignments/${task.id}`)).rubric.total, 20);

  // An essay question with a rubric: the levels give the question's score.
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, quizBody({ questions: [single('Q1'), { type: 'essay', prompt: 'Explain', points: 10, rubric: RUBRIC }] }));
  const essay = quiz.questions[1];
  assert.equal(essay.rubric.total, 20);
  const { id: attemptId } = await stud.post(`/api/quizzes/${quiz.id}/start`);
  assert.equal((await stud.get(`/api/quizzes/${quiz.id}`)).current.questions[1].rubric.criteria.length, 2, 'the student sees how the essay is marked');
  await stud.put(`/api/attempts/${attemptId}`, { answers: { [essay.id]: 'Because.' }, submit: true });
  const [e1, e2] = essay.rubric.criteria;
  await assert.rejects(t1.post(`/api/attempts/${attemptId}/grade`, { rubric: { [essay.id]: { levels: { [e1.id]: e1.levels[0].id } } } }), /level for every criterion/);
  const res = await t1.post(`/api/attempts/${attemptId}/grade`, { rubric: { [essay.id]: { levels: { [e1.id]: e1.levels[0].id, [e2.id]: e2.levels[1].id }, comments: { [e2.id]: 'Spelling' } } } });
  assert.deepEqual([res.score, res.needsGrading], [8, 0], '16 of 20 on a 10-point question');
  const after = await stud.get(`/api/quizzes/${quiz.id}`);
  assert.deepEqual([after.attempts[0].score, after.attempts[0].rubricMarks[essay.id].raw, after.attempts[0].rubricMarks[essay.id].comments[e2.id]], [8, 16, 'Spelling']);
  void env;
});

test('quiz pools and shuffled choices: drawn per attempt, scored on what was drawn; one question at a time; access code', async () => {
  const { env, s, t1 } = await world();
  const sec = s.sections.prog1.id;
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec });
  // Pools are checked.
  const pool = (draw, qs) => quizBody({ quiz: { shuffleChoices: true, pools: [{ id: 'easy', name: 'Easy', draw }] }, questions: qs });
  const six = [single('Fixed'), ...['A', 'B', 'C', 'D', 'E', 'F'].map((n) => single(`Pool ${n}`, { pool: 'easy' }))];
  await assert.rejects(t1.post(`/api/classes/${sec}/assignments`, pool(7, six)), /cannot give 7/);
  await assert.rejects(t1.post(`/api/classes/${sec}/assignments`, pool(0, six)), /how many questions/);
  await assert.rejects(t1.post(`/api/classes/${sec}/assignments`, pool(2, [...six, single('Odd', { pool: 'easy', points: 5 })])), /same points/);
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, pool(2, six));
  assert.equal(quiz.points, 6, 'the fixed question and two from the pool');
  assert.equal((await t1.get(`/api/classes/${sec}/assignments`)).find((x) => x.id === quiz.id).questionCount, 3);
  const stud = await s.login('stud1');
  const intro = await stud.get(`/api/quizzes/${quiz.id}`);
  assert.deepEqual([intro.questionCount, intro.integrity.shuffleChoices, intro.integrity.pools, intro.integrity.logLeaving, intro.integrity.accessCode], [3, true, true, false, false]);

  // Each attempt: the fixed question first, then two different pool questions; choices in some order of the same choices.
  const drawn = new Set();
  const orders = new Set();
  for (let i = 0; i < 12; i++) {
    const { id } = await stud.post(`/api/quizzes/${quiz.id}/start`);
    const cur = (await stud.get(`/api/quizzes/${quiz.id}`)).current;
    assert.equal(cur.questions.length, 3);
    assert.equal(cur.questions[0].prompt, 'Fixed');
    assert.equal(new Set(cur.questions.map((q) => q.id)).size, 3);
    for (const q of cur.questions.slice(1)) drawn.add(q.prompt);
    for (const q of cur.questions) {
      assert.deepEqual(q.options.map((o) => o.text).sort(), ['Right', 'Wrong 1', 'Wrong 2', 'Wrong 3']);
      assert.equal('correct' in q.options[0], false);
      orders.add(q.options.map((o) => o.text).join());
    }
    // Answer the fixed question right and one pool question right: 4 of 6, whichever were drawn.
    const full = quiz.questions;
    const right = (q) => full.find((x) => x.id === q.id).options.find((o) => o.correct).id;
    const answers = { [cur.questions[0].id]: right(cur.questions[0]), [cur.questions[1].id]: right(cur.questions[1]) };
    // An answer to a question that was not drawn is ignored.
    const notDrawn = full.find((x) => !cur.questions.some((q) => q.id === x.id));
    answers[notDrawn.id] = notDrawn.options.find((o) => o.correct).id;
    await stud.put(`/api/attempts/${id}`, { answers, submit: true });
    const mine = env.db.data.attempts.find((x) => x.id === id);
    assert.deepEqual([mine.score, mine.needsGrading, Object.keys(mine.itemScores).length, mine.status], [4, 0, 3, 'graded']);
    assert.equal(notDrawn.id in mine.answers, false);
    // The teacher's view of the attempt has the drawn questions only.
    assert.equal((await t1.get(`/api/attempts/${id}`)).quiz.questions.length, 3);
  }
  assert.ok(drawn.size > 2, 'different attempts draw different questions');
  assert.ok(orders.size > 3, 'choices come in different orders');
  const review = await stud.get(`/api/quizzes/${quiz.id}`);
  assert.equal(review.review, null, 'unlimited attempts: the key waits for the quiz to close');
  // Editing the quiz keeps the options, and rescoring keeps each attempt to its own questions.
  const edited = await t1.put(`/api/assignments/${quiz.id}`, { ...quiz, quiz: { ...quiz.quiz } });
  assert.deepEqual([edited.quiz.pools.length, edited.quiz.shuffleChoices, edited.points], [1, true, 6]);
  assert.ok(env.db.data.attempts.filter((x) => x.assignmentId === quiz.id).every((x) => x.score === 4));

  // One question at a time, no going back: the server sends only the question the student is on.
  const strict = await t1.post(`/api/classes/${sec}/assignments`, quizBody({ quiz: { oneAtATime: true, noBack: true, attempts: 1 }, questions: [single('First'), single('Second'), single('Third')] }));
  assert.deepEqual([strict.quiz.oneAtATime, strict.quiz.noBack], [true, true]);
  const { id: sid } = await stud.post(`/api/quizzes/${strict.id}/start`);
  let cur = (await stud.get(`/api/quizzes/${strict.id}`)).current;
  assert.deepEqual([cur.questions.length, cur.questions[0].prompt, cur.position], [1, 'First', { index: 0, total: 3 }]);
  const key = (i) => strict.questions[i].options.find((o) => o.correct).id;
  // An answer to a later question is not taken; moving on is for good.
  await stud.put(`/api/attempts/${sid}`, { answers: { [strict.questions[0].id]: key(0), [strict.questions[2].id]: key(2) }, next: true });
  cur = (await stud.get(`/api/quizzes/${strict.id}`)).current;
  assert.deepEqual([cur.questions[0].prompt, cur.position.index, Object.keys(cur.answers).length], ['Second', 1, 1]);
  await stud.put(`/api/attempts/${sid}`, { answers: { [strict.questions[0].id]: strict.questions[0].options[1].id }, next: true });
  cur = (await stud.get(`/api/quizzes/${strict.id}`)).current;
  assert.equal(cur.questions[0].prompt, 'Third');
  await stud.put(`/api/attempts/${sid}`, { answers: { [strict.questions[2].id]: key(2) }, next: true, submit: true });
  assert.equal(env.db.data.attempts.find((x) => x.id === sid).score, 4, 'the first answer could not be changed after moving on');
  // noBack needs one-at-a-time.
  assert.equal((await t1.post(`/api/classes/${sec}/assignments`, quizBody({ quiz: { noBack: true } }))).quiz.noBack, false);

  // An access code: never sent to students, needed to start, wrong tries run out.
  const coded = await t1.post(`/api/classes/${sec}/assignments`, quizBody({ quiz: { attempts: 1 } }));
  await assert.rejects(t1.put(`/api/quizzes/${coded.id}/access-code`, { code: 'a b' }), /4 to 32/);
  await assert.rejects(stud.put(`/api/quizzes/${coded.id}/access-code`, { code: 'HACK-1' }), (e) => e.status === 403);
  await assert.rejects((await s.login('teach2')).put(`/api/quizzes/${coded.id}/access-code`, { code: 'HACK-1' }), (e) => e.status === 404);
  await t1.put(`/api/quizzes/${coded.id}/access-code`, { code: 'Room-204' });
  assert.equal((await t1.get(`/api/quizzes/${coded.id}`)).accessCode, 'Room-204');
  const forStudent = await stud.get(`/api/quizzes/${coded.id}`);
  assert.equal(forStudent.integrity.accessCode, true);
  for (const view of [forStudent, await stud.get(`/api/classes/${sec}/assignments`), await stud.get(`/api/assignments/${coded.id}`), await stud.get('/api/home')]) assert.doesNotMatch(JSON.stringify(view), /Room-204/i);
  await assert.rejects(stud.post(`/api/quizzes/${coded.id}/start`), (e) => e.status === 403 && /needs an access code/.test(e.message));
  await assert.rejects(stud.post(`/api/quizzes/${coded.id}/start`, { code: 'wrong' }), /not right/);
  const stud2 = await s.login('stud2');
  for (let i = 0; i < 8; i++) await assert.rejects(stud2.post(`/api/quizzes/${coded.id}/start`, { code: `guess-${i}` }), /not right/);
  await assert.rejects(stud2.post(`/api/quizzes/${coded.id}/start`, { code: 'Room-204' }), (e) => e.status === 429);
  assert.ok((await stud.post(`/api/quizzes/${coded.id}/start`, { code: ' room-204 ' })).id, 'capitals and spaces around it do not matter');
  // Cleared: no code needed.
  await t1.put(`/api/quizzes/${coded.id}/access-code`, { code: '' });
  assert.equal((await stud2.get(`/api/quizzes/${coded.id}`)).integrity.accessCode, false);
});

test('the page-leave log: refused while the school setting is off; on only with the DPO approval; students are told', async () => {
  let now = new Date('2026-08-10T10:00:00');
  const env = setup({ clock: () => now });
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: sec });
  const t1 = await s.login('teach1');
  const stud = await s.login('stud1');
  // Off by default: a quiz cannot ask for it, and the server takes no events.
  assert.equal((await s.admin.get('/api/admin/exam-integrity')).pageLeaveLog, false);
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, quizBody({ quiz: { logLeaving: true, fullScreen: true } }));
  assert.deepEqual([quiz.quiz.logLeaving, quiz.quiz.fullScreen], [false, true]);
  assert.equal((await t1.get(`/api/quizzes/${quiz.id}`)).leaveLogAllowed, false);
  const { id } = await stud.post(`/api/quizzes/${quiz.id}/start`);
  assert.equal((await stud.get(`/api/quizzes/${quiz.id}`)).integrity.logLeaving, false);
  await assert.rejects(stud.post(`/api/attempts/${id}/events`, { events: [{ type: 'hidden' }] }), (e) => e.status === 403 && /not recorded at this school/.test(e.message));
  assert.equal(env.db.data.examEvents.length, 0);

  // Switching it on: administrators only, and only with the approval reference and the DPO's name.
  await assert.rejects(t1.put('/api/admin/exam-integrity', { pageLeaveLog: true, dpoReference: 'DPO-2026-014', dpoName: 'Atty. Example' }), (e) => e.status === 401);
  await assert.rejects(s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true }), /reference of the Data Protection Officer/);
  await assert.rejects(s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, dpoReference: 'DPO-2026-014' }), /name of the Data Protection Officer/);
  const registrar = env.client();
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Reg', password: 'password123', mustChangePassword: false });
  await registrar.post('/api/admin/auth/login', { username: 'reg', password: 'password123' });
  await assert.rejects(registrar.put('/api/admin/exam-integrity', { pageLeaveLog: true, dpoReference: 'DPO-2026-014', dpoName: 'X' }), (e) => e.status === 403);
  const on = await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, dpoReference: 'DPO-2026-014', dpoName: 'Atty. Example', retentionDays: 60 });
  assert.deepEqual([on.pageLeaveLog, on.dpoReference, on.switchedOnBy, on.retentionDays], [true, 'DPO-2026-014', 'Ada Admin', 60]);
  assert.ok(on.switchedOnAt);
  assert.ok(env.api.audit.entries().some((e) => e.action === 'Switched on the exam page-leave log' && /DPO-2026-014/.test(e.detail)));
  // Saving other settings does not switch it off.
  await s.admin.put('/api/admin/settings', { learn: { maxUploadMb: 12, quizGraceSeconds: 30, absenceAlert: 3 } });
  assert.equal((await s.admin.get('/api/admin/exam-integrity')).pageLeaveLog, true);

  // Still nothing for a quiz whose teacher did not choose it.
  await assert.rejects(stud.post(`/api/attempts/${id}/events`, { events: [{ type: 'hidden' }] }), (e) => e.status === 403 && /not recorded for this quiz/.test(e.message));
  // The teacher chooses it: the student is told before starting, and events are kept with the server's time.
  const logged = await t1.post(`/api/classes/${sec}/assignments`, quizBody({ quiz: { logLeaving: true, attempts: 2 } }));
  assert.equal(logged.quiz.logLeaving, true);
  assert.equal((await stud.get(`/api/quizzes/${logged.id}`)).integrity.logLeaving, true);
  const { id: aid } = await stud.post(`/api/quizzes/${logged.id}/start`);
  await assert.rejects(stud.post(`/api/attempts/${aid}/events`, { events: [{ type: 'keylogger', at: 'x' }] }), /Unknown kind/);
  await stud.post(`/api/attempts/${aid}/events`, { events: [{ type: 'hidden', at: '1999-01-01T00:00:00Z', note: 'ignored' }] });
  now = new Date('2026-08-10T10:00:45');
  await stud.post(`/api/attempts/${aid}/events`, { events: [{ type: 'visible' }] });
  now = new Date('2026-08-10T10:02:00');
  await stud.post(`/api/attempts/${aid}/events`, { events: [{ type: 'fullscreen-exit' }] });
  // Another student's attempt cannot be written to; a teacher of another class cannot read the log.
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s2.id, sectionId: sec });
  await assert.rejects((await s.login('stud2')).post(`/api/attempts/${aid}/events`, { events: [{ type: 'hidden' }] }), (e) => e.status === 404);
  await assert.rejects((await s.login('teach2')).get(`/api/attempts/${aid}`), (e) => e.status === 404);
  await stud.put(`/api/attempts/${aid}`, { answers: {}, submit: true });
  assert.deepEqual(await stud.post(`/api/attempts/${aid}/events`, { events: [{ type: 'hidden' }] }), { recorded: 0 }, 'nothing after the attempt is submitted');
  const seen = (await t1.get(`/api/attempts/${aid}`)).leaveLog;
  assert.deepEqual([seen.on, seen.left, seen.awaySeconds, seen.fullScreenExits], [true, 1, 45, 1]);
  assert.deepEqual(seen.events.map((e) => [e.type, e.at]), [['hidden', '2026-08-10T10:00:00'], ['visible', '2026-08-10T10:00:45'], ['fullscreen-exit', '2026-08-10T10:02:00']].map(([t, at]) => [t, new Date(at).toISOString()]), 'the server\'s time, not the one the browser sent');
  assert.equal(Object.keys(env.db.data.examEvents[0]).includes('note'), false);
  assert.equal((await t1.get(`/api/quizzes/${logged.id}/results`)).rows.find((r) => r.student.id === s.students.s1.id).best.left, 2);
  // The student's own view carries no log.
  assert.doesNotMatch(JSON.stringify(await stud.get(`/api/quizzes/${logged.id}`)), /examEvents|leaveLog|fullscreen-exit/);

  // Kept for the set number of days only.
  now = new Date('2026-10-20T10:00:00');
  assert.equal((await t1.get(`/api/attempts/${aid}`)).leaveLog.events.length, 0);
  assert.equal(env.db.data.examEvents.length, 0);

  // Switched off: collection stops at once, for this quiz too; what was recorded can be deleted.
  now = new Date('2026-08-10T11:00:00');
  const { id: again } = await stud.post(`/api/quizzes/${logged.id}/start`);
  await stud.post(`/api/attempts/${again}/events`, { events: [{ type: 'blur' }] });
  await assert.rejects(s.admin.put('/api/admin/exam-integrity', { deleteLogs: true }), /Switch the log off/);
  const off = await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: false });
  assert.deepEqual([off.pageLeaveLog, off.switchedOffBy, off.events], [false, 'Ada Admin', 1]);
  await assert.rejects(stud.post(`/api/attempts/${again}/events`, { events: [{ type: 'hidden' }] }), (e) => e.status === 403);
  assert.equal((await stud.get(`/api/quizzes/${logged.id}`)).integrity.logLeaving, false);
  assert.equal((await s.admin.put('/api/admin/exam-integrity', { deleteLogs: true })).events, 0);
  // Switching it on again needs the reference again only if it was cleared.
  await assert.rejects(s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, dpoReference: '' }), /reference/);
});

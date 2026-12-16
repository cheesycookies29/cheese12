// Learn and Academic, privacy and records: class content stays inside its campus; the exam page-leave
// log after the school switches it off, what the student was told and can see, and its retention; the
// faculty evaluation export never carries a token beside the identity; old-records batches (keyed
// checksum, every preparer, the student found again at approval); graduations, old records and basic
// education records in the sealed audit trail; corrections of finalized basic education records by a
// second person; draft resource files; the access-code count after a restart; rubric marks that no
// longer explain a score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setup, seed } from './support.js';
import { pruneExamEvents } from '../server/exam-integrity.js';
import { trimAcademicLog } from '../server/util.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;
const single = (prompt) => ({ type: 'single', prompt, points: 2, options: [{ text: 'Right', correct: true }, { text: 'Wrong 1' }, { text: 'Wrong 2' }] });
const quizBody = (quiz = {}) => ({ kind: 'quiz', title: 'Quiz', published: true, quiz: { timeLimit: 0, attempts: 0, shuffle: false, showResults: 'immediately', ...quiz }, questions: [single('Q1'), single('Q2')] });
const DPO = { dpoReference: 'DPO-2026-014', dpoName: 'Atty. Example' };
const hub = async (env, username) => {
  const c = env.client();
  await c.post('/api/hub/login', { username, password: PW });
  return c;
};
const staff = (s, role, username, name) => s.admin.post('/api/admin/users', { role, username, name, password: PW, mustChangePassword: false });

test('class content is copied between sections of one campus only: another campus\'s sections are not offered and not copied', async () => {
  const env = setup();
  const s = await seed(env);
  const [a] = await s.admin.get('/api/admin/campuses');
  const b = await s.admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  await s.admin.post('/api/admin/auth/campus', { campusId: b.id });
  await staff(s, 'registrar', 'reg.b', 'Reg North');
  const teachB = await staff(s, 'teacher', 'teach.b', 'Teach North');
  const secB = await s.admin.post('/api/admin/sections', { courseId: s.courses.prog1.id, termId: s.term.id, name: 'N1', teacherId: teachB.id, capacity: 20, meetings: [] });
  await s.admin.post('/api/admin/auth/campus', { campusId: a.id });
  // The first campus's PROG1 A has a draft quiz with its key.
  const t1 = await s.login('teach1');
  await t1.post(`/api/classes/${s.sections.prog1.id}/assignments`, { ...quizBody(), title: 'Midterm', published: false });

  const regB = await hub(env, 'reg.b');
  const offered = await regB.get(`/api/admin/sections/${secB.id}/content/sources`);
  assert.deepEqual(offered.sources, [], 'nothing of the other campus is listed');
  await assert.rejects(regB.post(`/api/admin/sections/${secB.id}/content/copy`, { fromSectionId: s.sections.prog1.id }), /Choose another section/);
  assert.equal(env.db.data.assignments.filter((x) => x.sectionId === secB.id).length, 0, 'no quiz, and no answer key, crossed over');

  // Inside one campus it still works: last term's PROG1 takes this term's content.
  const own = await s.admin.get(`/api/admin/sections/${s.sections.pastProg1.id}/content/sources`);
  assert.deepEqual(own.sources.map((x) => x.id), [s.sections.prog1.id]);
  const r = await s.admin.post(`/api/admin/sections/${s.sections.pastProg1.id}/content/copy`, { fromSectionId: s.sections.prog1.id });
  assert.equal(r.quizzes, 1);
});

// A quiz that records leaving the page, one attempt of stud1 with two events, submitted.
async function loggedQuiz({ clock = null } = {}) {
  const env = setup(clock ? { clock } : {});
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: sec });
  const t1 = await s.login('teach1');
  const stud = await s.login('stud1');
  await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, ...DPO, retentionDays: 60 });
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, quizBody({ logLeaving: true }));
  const { id } = await stud.post(`/api/quizzes/${quiz.id}/start`);
  await stud.post(`/api/attempts/${id}/events`, { events: [{ type: 'hidden' }, { type: 'visible' }] });
  await stud.put(`/api/attempts/${id}`, { answers: {}, submit: true });
  return { env, s, sec, t1, stud, quiz, id };
}

test('the page-leave log after the school switches it off: teachers no longer read it, the student still sees their own, and it can be deleted in the same step', async () => {
  const { env, s, t1, stud, quiz, id } = await loggedQuiz();
  assert.equal((await t1.get(`/api/attempts/${id}`)).leaveLog.events.length, 2);
  assert.equal((await t1.get(`/api/quizzes/${quiz.id}/results`)).rows[0].best.left, 1);

  const off = await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: false });
  assert.equal(off.events, 2, 'the screen says how many entries remain');
  assert.ok(off.keptUntil, 'and until when');
  const hidden = (await t1.get(`/api/attempts/${id}`)).leaveLog;
  assert.deepEqual([hidden.on, hidden.events.length, hidden.left, hidden.awaySeconds], [false, 0, 0, 0]);
  assert.equal((await t1.get(`/api/quizzes/${quiz.id}/results`)).rows[0].best.left, undefined);
  assert.doesNotMatch(JSON.stringify(await t1.get(`/api/attempts/${id}`)), /"hidden"|"visible"/);
  // Their own data: the student can still ask what is kept.
  assert.equal((await stud.get(`/api/attempts/${id}/page-leaves`)).events.length, 2);

  // On again, then off with "delete what was recorded" in one step.
  await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, ...DPO });
  assert.equal((await t1.get(`/api/attempts/${id}`)).leaveLog.events.length, 2);
  const gone = await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: false, deleteLogs: true });
  assert.deepEqual([gone.pageLeaveLog, gone.events], [false, 0]);
  assert.equal(env.db.data.examEvents.length, 0);
  assert.ok(env.api.audit.entries().some((e) => e.action === 'Deleted the exam page-leave logs'));
});

test('the page-leave log is pruned by the daily run, not only when someone opens a quiz', async () => {
  const { env, s } = await loggedQuiz();
  const data = env.db.data;
  assert.equal(data.examEvents.length, 2);
  const day = 86400000;
  const now = new Date('2026-08-10T10:00:00').getTime();
  assert.equal(pruneExamEvents(data, now + 59 * day), false, 'inside the 60 days: kept');
  assert.equal(data.examEvents.length, 2);
  // An event of an account that was removed goes at the next run.
  data.examEvents.push({ ...data.examEvents[0], id: 'orphan', studentId: 'no-such-account' });
  assert.equal(pruneExamEvents(data, now), true);
  assert.deepEqual(data.examEvents.map((e) => e.studentId), [s.students.s1.id, s.students.s1.id]);
  // Past the retention period: gone, with nobody opening anything.
  assert.equal(pruneExamEvents(data, now + 61 * day), true);
  assert.equal(data.examEvents.length, 0);
});

test('the page-leave log: the attempt keeps what the student was told, the student can open their own record, and a teacher opening a log is in the audit trail', async () => {
  const { env, s, t1, stud, quiz, id } = await loggedQuiz();
  // The start page gives the retention period; the attempt keeps when the student was told and under which approval.
  assert.equal((await stud.get(`/api/quizzes/${quiz.id}`)).integrity.retentionDays, 60);
  const attempt = env.db.data.attempts.find((x) => x.id === id);
  assert.deepEqual([attempt.leaveNotice.reference, attempt.leaveNotice.dpoName, attempt.leaveNotice.retentionDays], ['DPO-2026-014', 'Atty. Example', 60]);
  assert.ok(attempt.leaveNotice.at);
  // An attempt that carries no notice is never logged, whatever the quiz says now.
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s2.id, sectionId: s.sections.prog1.id, force: true });
  const other = await s.login('stud2');
  const { id: untold } = await other.post(`/api/quizzes/${quiz.id}/start`);
  const kept = env.db.data.attempts.find((x) => x.id === untold);
  delete kept.leaveNotice;
  delete kept.leaveLog;
  assert.deepEqual(await other.post(`/api/attempts/${untold}/events`, { events: [{ type: 'hidden' }] }), { recorded: 0 });

  // The student's own record: the same events the teacher sees, and nobody else's.
  const mine = await stud.get(`/api/attempts/${id}/page-leaves`);
  assert.deepEqual([mine.recorded, mine.events.map((e) => e.type), mine.left, mine.retentionDays, mine.notice.reference], [true, ['hidden', 'visible'], 1, 60, 'DPO-2026-014']);
  assert.equal((await stud.get(`/api/quizzes/${quiz.id}`)).attempts[0].pageLeaveRecorded, true);
  await assert.rejects(other.get(`/api/attempts/${id}/page-leaves`), status(404));
  await assert.rejects(t1.get(`/api/attempts/${id}/page-leaves`), (e) => e.status === 401 || e.status === 403);

  // A teacher who opens a log with entries leaves an entry; an attempt with nothing recorded leaves none.
  const opened = () => env.api.audit.entries().filter((e) => e.action === 'Opened a student\'s exam page-leave log');
  assert.equal(opened().length, 0);
  await t1.get(`/api/attempts/${id}`);
  assert.deepEqual(opened().map((e) => [e.actor, e.targetId, e.kind]), [['teach1', s.students.s1.id, 'data']]);
  await t1.get(`/api/attempts/${untold}`);
  assert.equal(opened().length, 1);
});

test('the page-leave log is switched on only with a real approval reference and the officer\'s name, and both are kept', async () => {
  const env = setup();
  const s = await seed(env);
  const put = (body) => s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, ...body });
  await assert.rejects(put({ dpoReference: 'abc', dpoName: 'Atty. Example' }), /at least 6 characters/);
  await assert.rejects(put({ dpoReference: 'DPO-2026-014', dpoName: 'x' }), /full name/);
  assert.equal((await s.admin.get('/api/admin/exam-integrity')).pageLeaveLog, false);
  const on = await put(DPO);
  assert.deepEqual([on.pageLeaveLog, on.switchedOnBy, on.switchedOnReference, on.switchedOnDpoName], [true, 'Ada Admin', 'DPO-2026-014', 'Atty. Example']);
  const entry = env.api.audit.entries().find((e) => e.action === 'Switched on the exam page-leave log');
  assert.match(entry.detail, /DPO-2026-014/);
  assert.match(entry.detail, /Atty\. Example/);
  assert.match(entry.detail, /Ada Admin/);
  // Changing only the period later does not ask for them again; a new reference is checked again.
  assert.equal((await s.admin.put('/api/admin/exam-integrity', { retentionDays: 90 })).retentionDays, 90);
  await assert.rejects(s.admin.put('/api/admin/exam-integrity', { dpoReference: 'x1' }), /at least 6 characters/);
});

test('wrong access codes are counted in the data: restarting the server does not give a new run of guesses', async () => {
  const env = setup();
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: sec });
  const t1 = await s.login('teach1');
  const stud = await s.login('stud1');
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, quizBody());
  await t1.put(`/api/quizzes/${quiz.id}/access-code`, { code: 'Room-204' });
  for (let i = 0; i < 8; i++) await assert.rejects(stud.post(`/api/quizzes/${quiz.id}/start`, { code: `guess-${i}` }), /not right/);
  await assert.rejects(stud.post(`/api/quizzes/${quiz.id}/start`, { code: 'Room-204' }), status(429));
  // The server starts again on the same data.
  const again = setup({ db: env.db });
  const back = again.client();
  await back.post('/api/auth/login', { username: 'stud1', password: PW });
  await assert.rejects(back.post(`/api/quizzes/${quiz.id}/start`, { code: 'Room-204' }), status(429));
  // After the wait the right code starts the quiz, and the count is cleared.
  const later = setup({ db: env.db, clock: () => new Date('2026-08-10T10:11:00') });
  const calm = later.client();
  await calm.post('/api/auth/login', { username: 'stud1', password: PW });
  assert.ok((await calm.post(`/api/quizzes/${quiz.id}/start`, { code: 'Room-204' })).id);
  assert.equal(env.db.data.examCodeTries.length, 0);
});

test('a draft resource\'s file is not served to students, even with its address; its teacher opens it, and students do once it is published', async () => {
  const env = setup();
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: sec });
  const t1 = await s.login('teach1');
  const stud = await s.login('stud1');
  const draft = await t1.post(`/api/classes/${sec}/resources`, { title: 'Answer sheet', published: false, file: { name: 'answers.txt', type: 'text/plain', data: Buffer.from('the answers').toString('base64') } });
  assert.equal(draft.published, false);
  await assert.rejects(stud.get(`/api/files/${draft.fileId}`), status(404));
  assert.ok(await t1.get(`/api/files/${draft.fileId}`));
  await t1.put(`/api/resources/${draft.id}`, { published: true });
  assert.ok(await stud.get(`/api/files/${draft.fileId}`));
});

const RUBRIC = {
  title: 'Essay rubric', description: '',
  criteria: [
    { title: 'Content', levels: [{ title: 'Excellent', points: 10 }, { title: 'Good', points: 7 }, { title: 'Poor', points: 2 }] },
    { title: 'Language', levels: [{ title: 'Excellent', points: 10 }, { title: 'Good', points: 6 }, { title: 'Poor', points: 0 }] },
  ],
};
async function rubricTask() {
  const env = setup();
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec, force: true });
  const t1 = await s.login('teach1');
  const rubric = await t1.post('/api/rubrics', RUBRIC);
  const task = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'task', title: 'Essay', points: 20, published: true });
  const snap = (await t1.put(`/api/assignments/${task.id}/rubric`, { rubricId: rubric.id, scale: false })).rubric;
  const [c1, c2] = snap.criteria;
  return { env, s, t1, task, levels: { [c1.id]: c1.levels[1].id, [c2.id]: c2.levels[0].id } };
}

test('after a score typed by hand, the student is no longer sent the rubric levels that gave the earlier score', async () => {
  const { s, t1, task, levels } = await rubricTask();
  const stud = await s.login('stud1');
  await stud.post(`/api/assignments/${task.id}/submit`, { text: 'my essay' });
  const graded = await t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s1.id, levels });
  assert.deepEqual([graded.score, graded.rubricMarks.raw], [17, 17]);
  assert.equal((await stud.get(`/api/assignments/${task.id}`)).mine.rubricMarks.score, 17);
  // The teacher types another score: the levels no longer explain it.
  await t1.post(`/api/submissions/${graded.id}/grade`, { score: 12, feedback: 'Late' });
  const mine = (await stud.get(`/api/assignments/${task.id}`)).mine;
  assert.equal(mine.score, 12);
  assert.equal('rubricMarks' in mine, false);
  // Back to the score the levels give: they explain it again.
  await t1.post(`/api/submissions/${graded.id}/grade`, { score: 17, feedback: '' });
  assert.equal((await stud.get(`/api/assignments/${task.id}`)).mine.rubricMarks.raw, 17);
});

test('rubric grading that is refused changes nothing: no rubric marks and no empty hand-in are left behind', async () => {
  const { env, s, t1, task, levels } = await rubricTask();
  // The score cannot be saved (the activity lost its points): the grading route refuses it.
  delete env.db.data.assignments.find((x) => x.id === task.id).points;
  await assert.rejects(t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s2.id, levels }), /Score must be between/);
  assert.equal(env.db.data.submissions.filter((x) => x.assignmentId === task.id).length, 0, 'work on paper: no hand-in was made for a grading that failed');
  // And a hand-in that exists keeps no marks from the refused grading.
  env.db.data.assignments.find((x) => x.id === task.id).points = 20;
  const stud = await s.login('stud1');
  await stud.post(`/api/assignments/${task.id}/submit`, { text: 'my essay' });
  delete env.db.data.assignments.find((x) => x.id === task.id).points;
  await assert.rejects(t1.post(`/api/assignments/${task.id}/rubric-grade`, { studentId: s.students.s1.id, levels }), /Score must be between/);
  const sub = env.db.data.submissions.find((x) => x.assignmentId === task.id);
  assert.deepEqual([sub.score, sub.rubricMarks], [null, undefined]);
});

test('faculty evaluation export: the evaluator token or the student\'s identity, never both; the token by default; who receives the file is kept', async () => {
  const env = setup();
  const s = await seed(env);
  await s.admin.post('/api/admin/enrollments', { studentId: s.students.s1.id, sectionId: s.sections.prog1.id });
  await staff(s, 'registrar', 'reg', 'Rita Registrar');
  const reg = await hub(env, 'reg');
  const base = { termId: s.term.id, officialOnly: false };
  const pre = await reg.post('/api/admin/evaluation-export/preview', base);
  assert.ok(pre.headers.includes('Evaluator token'));
  assert.ok(!pre.headers.includes('Student no.') && !pre.headers.includes('Student'), 'no identity unless it is asked for');
  for (const key of ['studentNo', 'studentName']) {
    await assert.rejects(reg.post('/api/admin/evaluation-export/preview', { ...base, columns: [{ key: 'teacherName' }, { key: 'evaluatorToken' }, { key }] }), /token or the student/);
    await assert.rejects(reg.post('/api/admin/evaluation-profiles', { name: `Both ${key}`, columns: [{ key: 'evaluatorToken' }, { key }] }), /token or the student/);
  }
  // The identity alone is still possible (a system that needs the student number).
  assert.deepEqual((await reg.post('/api/admin/evaluation-export/preview', { ...base, columns: [{ key: 'teacherName' }, { key: 'studentNo' }, { key: 'studentName' }] })).headers, ['Teacher', 'Student no.', 'Student']);
  // Who receives the file is required and kept with the purpose.
  const purpose = 'Faculty evaluation, first semester';
  await assert.rejects(reg.post('/api/admin/evaluation-export', { ...base, purpose }), /who receives the file/);
  const out = await reg.post('/api/admin/evaluation-export', { ...base, purpose, recipient: 'Evaluation office, the coordinator' });
  assert.ok(!out.content.includes('stud1'));
  assert.equal((await reg.get('/api/admin/evaluation-export')).exports[0].recipient, 'Evaluation office, the coordinator');
  assert.match(env.api.audit.entries().find((e) => /Exported the faculty evaluation list/.test(e.action)).detail, /for: Evaluation office, the coordinator/);
});

// A registrar, a second registrar and a dean; a posted curriculum of PROG1 and MATH; stud1 (2019-0001) on it.
async function school() {
  const env = setup();
  const s = await seed(env);
  await staff(s, 'registrar', 'reg', 'Rita Registrar');
  await staff(s, 'registrar', 'reg2', 'Rey Records');
  await staff(s, 'dean', 'dean', 'Dan Dean');
  const [reg, reg2, dean] = [await hub(env, 'reg'), await hub(env, 'reg2'), await hub(env, 'dean')];
  let cur = await dean.post('/api/academic/curricula', { programId: s.program.id, series: '2019', years: 1 });
  cur = await dean.put(`/api/academic/curricula/${cur.id}`, { terms: [{ year: 1, term: '1', courseIds: [s.courses.prog1.id, s.courses.math.id] }] });
  await dean.post(`/api/academic/curricula/${cur.id}/post`);
  const d = env.db.data;
  const st = d.users.find((u) => u.id === s.students.s1.id);
  st.studentNo = '2019-0001';
  d.users.find((u) => u.id === s.students.s2.id).studentNo = '2019-0002';
  await reg.put(`/api/academic/students/${st.id}`, { curriculumId: cur.id, lastName: 'Reyes', firstName: 'Carlo', sex: 'Male' });
  const csv = (rows) => `student_no,term,subject_code,subject_title,units,grade\n${rows.map((r) => r.join(',')).join('\n')}\n`;
  const prepare = (who, rows) => who.post('/api/academic/legacy/batches', { fileName: 'old.csv', content: csv(rows), note: 'Registrar\'s ledger 2019-2020' });
  return { ...s, env, reg, reg2, dean, sid: st.id, prepare };
}
const FULL = [['2019-0001', 'First Semester 2019-2020', 'PROG1', 'Programming 1', 3, '1.25'], ['2019-0001', 'First Semester 2019-2020', 'MATH', 'Mathematics', 3, '1.5']];
const B = '/api/academic/legacy/batches';

test('old records: everyone who prepared or changed a batch is kept, and none of them is its second person', async () => {
  const f = await school();
  const b = await f.prepare(f.reg, [['2019-0001', '1st Sem 2018-2019', 'CS 11', 'Intro to Programming', 3, '2.0']]);
  await assert.rejects(f.reg.post(`${B}/${b.id}/approve`), status(403));
  // The second registrar matches a subject code: the first is still its preparer.
  const mapped = await f.reg2.put(`${B}/${b.id}/mapping`, { mapping: { 'CS 11': f.courses.prog1.id } });
  assert.equal(mapped.createdBy, 'Rita Registrar');
  assert.deepEqual(mapped.preparedBy, ['Rita Registrar', 'Rey Records']);
  for (const who of [f.reg, f.reg2]) {
    await assert.rejects(who.post(`${B}/${b.id}/approve`), (e) => e.status === 403 && /people who prepared or changed it/.test(e.message));
    await assert.rejects(who.post(`${B}/${b.id}/reject`, { reason: 'Not on the ledger' }), status(403));
  }
  assert.equal(f.env.db.data.academicRecords.length, 0, 'nobody put their own grades on the record');
  assert.equal((await f.dean.post(`${B}/${b.id}/approve`)).status, 'approved');
});

test('old records: a batch changed in the data file is refused even when its checksum was worked out again, and a row never lands on another student', async () => {
  const f = await school();
  const b = await f.prepare(f.reg, FULL);
  const stored = f.env.db.data.legacyBatches[0];
  const plain = (rows) => createHash('sha256').update(JSON.stringify(rows.map((r) => [r.studentId || '', r.studentNo, r.termName, r.code, r.title, r.units, r.grade, r.remark, r.courseId || '']))).digest('hex');
  assert.notEqual(stored.checksum, plain(stored.rows), 'the checksum needs the server\'s key');
  const refused = (e) => e.status === 409 && /no longer matches its checksum/.test(e.message);
  // A grade changed, and the checksum recomputed without the key.
  const sealed = stored.checksum;
  stored.rows[0].grade = 1.0;
  stored.checksum = plain(stored.rows);
  await assert.rejects(f.dean.post(`${B}/${b.id}/approve`), refused);
  assert.equal((await f.dean.get(`${B}/${b.id}`)).checksumOk, false);
  stored.rows[0].grade = 1.25;
  stored.checksum = sealed;
  // A row pointed at another student's account, the number left as it was.
  stored.rows[0].studentId = f.students.s2.id;
  await assert.rejects(f.dean.post(`${B}/${b.id}/approve`), refused);
  stored.rows[0].studentId = f.sid;
  // The number now belongs to another account: the student is found again at approval, and the batch is refused.
  const users = f.env.db.data.users;
  users.find((u) => u.id === f.sid).studentNo = '2019-0002';
  users.find((u) => u.id === f.students.s2.id).studentNo = '2019-0001';
  await assert.rejects(f.dean.post(`${B}/${b.id}/approve`), (e) => e.status === 409 && /no longer belongs to the student/.test(e.message));
  assert.equal(f.env.db.data.academicRecords.length, 0);
  users.find((u) => u.id === f.students.s2.id).studentNo = '2019-0002';
  users.find((u) => u.id === f.sid).studentNo = '2019-0001';
  const done = await f.dean.post(`${B}/${b.id}/approve`);
  assert.equal(done.status, 'approved');
  assert.deepEqual([...new Set(f.env.db.data.academicRecords.map((r) => r.studentId))], [f.sid]);
});

test('graduations and old records are also in the sealed audit trail, and are not pushed out of Academic\'s log by everyday entries', async () => {
  const f = await school();
  const b = await f.prepare(f.reg, FULL);
  await f.dean.post(`${B}/${b.id}/approve`);
  const g = await f.reg.post('/api/academic/graduations', { studentId: f.sid, date: '2026-03-28', honors: 'Magna Cum Laude', authorityNo: '14, s. 2026', authorityDate: '2026-03-20' });
  await f.dean.post(`/api/academic/graduations/${g.id}/confirm`);
  const sealed = f.env.api.audit.entries().filter((e) => e.system === 'academic' && e.kind === 'data');
  for (const what of [/^Prepared old-records batch/, /^Old records .* approved/, /^Recorded graduation/, /^Confirmed the graduation record/]) assert.ok(sealed.some((e) => what.test(e.action)), String(what));
  const approval = sealed.find((e) => /^Old records .* approved/.test(e.action));
  assert.deepEqual([approval.actor, approval.targetId], ['Dan Dean', f.sid]);
  assert.match(sealed.find((e) => /^Prepared old-records batch/.test(e.action)).detail, new RegExp(`Checksum ${b.checksum}`), 'the checksum as prepared is held outside the data file');
  assert.equal(f.env.api.audit.verify().ok, true);

  // Twenty thousand everyday entries later, the confirmation and the approval are still in Academic's log.
  const data = f.env.db.data;
  for (let i = 0; i < 20050; i++) data.auditLog.push({ id: `fee-${i}`, at: new Date().toISOString(), by: 'Cashier', byId: null, action: 'Order of payment', kind: 'fees' });
  trimAcademicLog(data);
  assert.equal(data.auditLog.filter((e) => e.kind === 'fees').length < 20050, true, 'everyday entries are still trimmed');
  assert.ok(data.auditLog.length <= 20000);
  for (const what of [/^Old records .* approved/, /^Confirmed the graduation record/]) assert.ok(data.auditLog.some((e) => what.test(e.action)), String(what));
  assert.ok((await f.reg.get(`/api/academic/students/${f.sid}`)).history.some((a) => /Confirmed the graduation record/.test(a.action)));
});

// Basic education switched on, one learner with a finalized Grade 7 record.
async function basicEd() {
  const f = await school();
  await f.admin.put('/api/admin/basic-ed', { enabled: true });
  const E = '/api/academic/basic-ed';
  const rows = (g) => [{ area: 'English', q: [g, g, g, g] }, { area: 'Mathematics', q: [g, g, g, g] }];
  const l = await f.reg.post(`${E}/learners`, { lrn: '136512090017', lastName: 'Dela Cruz', firstName: 'Juan', sex: 'Male', birthDate: '2013-05-02', record: { gradeLevel: 7, schoolYear: '2025-2026', section: 'Sampaguita', adviser: 'Ana Ramos', rows: rows(85) } });
  const rec = f.env.db.data.basicEdRecords.find((r) => r.learnerId === l.id);
  await f.reg.post(`${E}/records/${rec.id}/finalize`);
  return { ...f, E, l, rec, rows };
}

test('a grade change and a credited subject are in the sealed audit trail, with the grade before and after', async () => {
  const f = await school();
  const b = await f.prepare(f.reg, FULL);
  await f.dean.post(`${B}/${b.id}/approve`);
  const rec = await f.reg.get(`/api/academic/students/${f.sid}`);
  const math = rec.terms[0].records.find((r) => r.courseCode === 'MATH');
  const change = await f.reg.post(`/api/academic/records/${math.id}/changes`, { grade: 1.75, reason: 'The ledger says 1.75.' });
  await f.dean.post(`/api/academic/changes/${change.id}/approve`, { note: 'Checked against the ledger' });
  const prog = rec.terms[0].records.find((r) => r.courseCode === 'PROG1');
  const refused = await f.reg.post(`/api/academic/records/${prog.id}/changes`, { grade: 3, reason: 'Asked by the student' });
  await f.dean.post(`/api/academic/changes/${refused.id}/reject`);
  await f.reg.post(`/api/academic/students/${f.sid}/credits`, { courseId: f.courses.prog2.id, grade: 2, school: 'Bicol College', originalCode: 'CS-102' });

  const sealed = f.env.api.audit.entries().filter((e) => e.system === 'academic' && e.kind === 'data');
  const asked = sealed.find((e) => /^Requested grade change for MATH: The ledger says 1\.75\./.test(e.action));
  assert.ok(asked, 'the request');
  assert.deepEqual([asked.actor, asked.targetId], ['Rita Registrar', f.sid]);
  assert.match(asked.detail, /First Semester 2019-2020 · from 1\.50 to 1\.75/);
  const approved = sealed.find((e) => e.action === 'Approved grade change for MATH');
  assert.ok(approved, 'the approval');
  assert.equal(approved.actor, 'Dan Dean');
  assert.match(approved.detail, /from 1\.50 to 1\.75 · asked by Rita Registrar · Checked against the ledger/);
  assert.match(sealed.find((e) => e.action === 'Rejected grade change for PROG1').detail, /from 1\.25 to 3\.00 · asked by Rita Registrar/);
  const credit = sealed.find((e) => e.action === 'Credited PROG2 from Bicol College (2.00)');
  assert.ok(credit, 'the credited subject');
  assert.equal(credit.targetId, f.sid);
  assert.match(credit.detail, /Taken as CS-102/);
  assert.equal(f.env.api.audit.verify().ok, true);
  // They also stay in Academic's own log when everyday entries would push them out.
  const kept = f.env.db.data.auditLog.filter((e) => e.kept).map((e) => e.action);
  for (const what of [/^Requested grade change for MATH/, /^Approved grade change for MATH/, /^Rejected grade change for PROG1/, /^Credited PROG2/]) assert.ok(kept.some((x) => what.test(x)), String(what));
});

test('basic education: opening a learner\'s record or a class\'s grades is logged like an SF10 view, in the sealed trail too, and stays in the log', async () => {
  const f = await basicEd();
  const log = () => f.env.db.data.auditLog;
  const count = (re) => log().filter((a) => re.test(a.action)).length;
  await f.reg.get(`${f.E}/learners/${f.l.id}`);
  await f.reg.get(`${f.E}/learners/${f.l.id}`);
  assert.equal(count(/^Viewed the record of Dela Cruz, Juan \(LRN 136512090017\)/), 1, 'once per sitting, not once per reload');
  await f.reg2.get(`${f.E}/learners/${f.l.id}`);
  assert.equal(count(/^Viewed the record of Dela Cruz, Juan/), 2, 'each person leaves their own entry');
  await f.reg.get(`${f.E}/classes?schoolYear=2025-2026&gradeLevel=7&section=Sampaguita`);
  assert.equal(count(/^Viewed the grades of Grade 7 Sampaguita, SY 2025-2026: 1 learner/), 1);
  await f.reg.get(`${f.E}/learners/${f.l.id}/sf10`);
  const sealed = f.env.api.audit.entries().filter((e) => e.system === 'academic' && e.kind === 'data');
  for (const what of [/^Viewed the SF10-JHS/, /^Viewed the record of/, /^Viewed the grades of/, /^Added learner/, /^Finalized Grade 7/]) assert.ok(sealed.some((e) => what.test(e.action)), String(what));
  assert.equal(sealed.find((e) => /^Viewed the SF10-JHS/.test(e.action)).targetId, f.l.id);
  // A change of the learner's details says what it was and what it is.
  await f.reg.put(`${f.E}/learners/${f.l.id}`, { lrn: '136512090018', firstName: 'Juanito' });
  assert.ok(log().some((a) => /LRN: 136512090017 → 136512090018/.test(a.action) && /first name: Juan → Juanito/.test(a.action)));
  // Everyday entries do not push the views out; the dean still sees none of them.
  for (let i = 0; i < 20050; i++) log().push({ id: `fee-${i}`, at: new Date().toISOString(), by: 'Cashier', byId: null, action: 'Order of payment', kind: 'fees' });
  trimAcademicLog(f.env.db.data);
  assert.equal(count(/^Viewed the SF10-JHS/), 1);
  assert.equal(count(/^Viewed the record of/), 2);
  assert.ok(!(await f.dean.get('/api/academic/audit')).some((a) => a.basicEd));
});

test('basic education: a correction of a finalized record changes nothing until a second person approves it; not the one who asked, never an administrator', async () => {
  const f = await basicEd();
  const url = `${f.E}/records/${f.rec.id}`;
  const english = () => f.env.db.data.basicEdRecords.find((r) => r.id === f.rec.id).rows[0].q;
  await assert.rejects(f.reg.put(url, { reason: 'No change at all', rows: f.rows(85) }), /Nothing is changed/);
  const asked = await f.reg.put(url, { reason: 'Quarter 1 was mistyped', rows: [{ area: 'English', q: [88, 85, 85, 85] }, { area: 'Mathematics', q: [85, 85, 85, 85] }] });
  assert.deepEqual([asked.correction.requestedBy, asked.history.length], ['Rita Registrar', 0]);
  assert.deepEqual(english(), [85, 85, 85, 85], 'the record and its SF10 stay as finalized');
  assert.deepEqual((await f.reg.get(`${f.E}/learners/${f.l.id}/sf10`)).records[0].rows[0].q, [85, 85, 85, 85]);
  await assert.rejects(f.reg.put(url, { reason: 'Another one on top', rows: f.rows(90) }), status(409));
  // Who may decide.
  await assert.rejects(f.reg.post(`${url}/correction/approve`), (e) => e.status === 403 && /other than the person who asked/.test(e.message));
  await assert.rejects(f.admin.post(`${url}/correction/approve`), (e) => e.status === 403 && /cannot be the second person/.test(e.message));
  await assert.rejects(f.dean.post(`${url}/correction/approve`), status(403));
  await assert.rejects(f.reg2.post(`${url}/correction/withdraw`), status(403));
  assert.deepEqual(english(), [85, 85, 85, 85]);
  // Rejected with a reason: nothing changes, and it is in the learner's history.
  await assert.rejects(f.reg2.post(`${url}/correction/reject`, {}), /Say why/);
  const rejected = await f.reg2.post(`${url}/correction/reject`, { note: 'The class record says 85.' });
  assert.deepEqual([rejected.correction, rejected.history.length], [null, 0]);
  // Asked again and approved by the second registrar: now it changes, and what it was is kept with both names.
  await f.reg.put(url, { reason: 'Quarter 1 was mistyped', rows: [{ area: 'English', q: [88, 85, 85, 85] }, { area: 'Mathematics', q: [85, 85, 85, 85] }] });
  const fixed = await f.reg2.post(`${url}/correction/approve`);
  assert.deepEqual(english(), [88, 85, 85, 85]);
  assert.deepEqual([fixed.correction, fixed.history.length, fixed.history[0].by, fixed.history[0].approvedBy, fixed.history[0].rows[0].q], [null, 1, 'Rita Registrar', 'Rey Records', [85, 85, 85, 85]]);
  // The one who asked may take it back.
  await f.reg2.put(url, { reason: 'Adviser was misspelled', adviser: 'Ana Ramos-Cruz' });
  assert.equal((await f.reg2.post(`${url}/correction/withdraw`)).correction, null);
  assert.equal(f.env.db.data.basicEdRecords.find((r) => r.id === f.rec.id).adviser, 'Ana Ramos');
  const history = (await f.reg.get(`${f.E}/learners/${f.l.id}`)).history.map((a) => a.action).join('\n');
  for (const what of [/Asked to correct the finalized record/, /Rejected the correction/, /Approved the correction/, /Withdrew the correction/]) assert.match(history, what);
});

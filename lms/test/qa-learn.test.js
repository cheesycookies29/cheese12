// QA regressions for ATLAS Learn and Academic (December 2026): rules the server must keep when the
// screens are bypassed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';

const PW = 'password123';
const single = (prompt, extra = {}) => ({ type: 'single', prompt, points: 2, options: [{ text: 'Right', correct: true }, { text: 'Wrong' }], ...extra });

// A registrar and a dean; stud1 (2019-0001) on a posted curriculum of PROG1, MATH and PROG2, all passed
// on approved old records, with a confirmed graduation record.
async function graduate(env) {
  const s = await seed(env);
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  for (const [role, username, name] of [['registrar', 'reg', 'Rita Registrar'], ['dean', 'dean', 'Dan Dean']]) await s.admin.post('/api/admin/users', { role, username, name, password: PW, mustChangePassword: false });
  const [reg, dean] = [await signIn('reg'), await signIn('dean')];
  let cur = await dean.post('/api/academic/curricula', { programId: s.program.id, series: '2019', years: 1 });
  cur = await dean.put(`/api/academic/curricula/${cur.id}`, { terms: [{ year: 1, term: '1', courseIds: [s.courses.prog1.id, s.courses.math.id] }, { year: 1, term: '2', courseIds: [s.courses.prog2.id] }] });
  await dean.post(`/api/academic/curricula/${cur.id}/post`);
  const st = env.db.data.users.find((u) => u.id === s.students.s1.id);
  st.studentNo = '2019-0001';
  await reg.put(`/api/academic/students/${st.id}`, { curriculumId: cur.id, lastName: 'Reyes', firstName: 'Carlo', sex: 'Male' });
  const content = 'student_no,term,subject_code,subject_title,units,grade\n2019-0001,First Semester 2019-2020,PROG1,Programming 1,3,1.25\n2019-0001,First Semester 2019-2020,MATH,Mathematics,3,1.5\n2019-0001,Second Semester 2019-2020,PROG2,Programming 2,3,1.25\n';
  const b = await reg.post('/api/academic/legacy/batches', { fileName: 'old.csv', content, note: 'Registrar\'s ledger 2019-2020' });
  await dean.post(`/api/academic/legacy/batches/${b.id}/approve`);
  const g = await reg.post('/api/academic/graduations', { studentId: st.id, date: '2026-03-28', honors: 'Magna Cum Laude', authorityNo: '14, s. 2026', authorityDate: '2026-03-20' });
  await dean.post(`/api/academic/graduations/${g.id}/confirm`);
  return { ...s, reg, dean, g, sid: st.id };
}

test('graduation: a correction of a confirmed record keeps to what confirmation checks (no date still to come, the authority\'s number)', async () => {
  const f = await graduate(setup());
  const url = `/api/academic/graduations/${f.g.id}`;
  // TODAY is 2026-08-10: a graduation in 2029 cannot be on a transcript.
  await assert.rejects(f.reg.post(`${url}/corrections`, { reason: 'The date was wrong.', date: '2029-01-01' }), /has not come yet/);
  // The default wording cites the resolution's number: a correction cannot blank it.
  await assert.rejects(f.reg.post(`${url}/corrections`, { reason: 'The number was wrong.', authorityNo: '' }), /needs the number/);
  const d = (await f.reg.get('/api/academic/graduations'))[0];
  assert.equal(d.correction, null, 'nothing is left waiting');
  // A correction that was waiting is checked again when the second person decides.
  await f.reg.post(`${url}/corrections`, { reason: 'The date was the 14th.', date: '2026-03-14' });
  const waiting = (await f.reg.get('/api/academic/graduations'))[0];
  assert.equal(waiting.correction.to.date, '2026-03-14');
  const ok = await f.dean.post(`${url}/corrections/approve`);
  assert.match(ok.remark, /on March 14, 2026, as per Board of Regents Resolution No\. 14, s\. 2026/);
});

test('graduation: a waiting correction that no longer passes is refused when it is decided', async () => {
  const env = setup();
  const f = await graduate(env);
  const g = env.db.data.graduations[0];
  // As if it had been asked for before the rule: a date still to come, waiting for the dean.
  g.correction = { id: 'c1', cancel: false, reason: 'Old request', requestedBy: 'Rita Registrar', requestedById: g.recordedById, at: '2026-08-01T00:00:00.000Z', to: { date: '2029-01-01', honors: g.honors, honorsSuggested: g.honorsSuggested, honorsReason: '', gwa: g.gwa, authorityNo: g.authorityNo, authorityDate: g.authorityDate } };
  await assert.rejects(f.dean.post(`/api/academic/graduations/${g.id}/corrections/approve`), /has not come yet/);
  assert.equal(g.date, '2026-03-28', 'the confirmed record is as it was');
  assert.match(g.remark, /March 28, 2026/);
  const back = await f.dean.post(`/api/academic/graduations/${g.id}/corrections/reject`, { note: 'The date is still to come.' });
  assert.equal(back.correction, null);
});

test('basic education: a refused correction or class entry changes nothing (no history entry, no half-saved grades)', async () => {
  const env = setup();
  const s = await seed(env);
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Rita Registrar', password: PW, mustChangePassword: false });
  const reg = env.client();
  await reg.post('/api/hub/login', { username: 'reg', password: PW });
  await s.admin.put('/api/admin/basic-ed', { enabled: true });
  const B = '/api/academic/basic-ed';
  const rows = (g) => [{ area: 'English', q: [g, g, g, g] }, { area: 'Mathematics', q: [g, g, g, g] }];
  const learner = (lrn, firstName) => reg.post(`${B}/learners`, { lrn, lastName: 'Dela Cruz', firstName, sex: 'Male', birthDate: '2013-05-02', record: { gradeLevel: 7, schoolYear: '2025-2026', section: 'Sampaguita', adviser: 'Ana Ramos', rows: rows(85) } });
  const [a, b] = [await learner('136512090017', 'Juan'), await learner('136512090018', 'Pedro')];
  const recOf = (l) => env.db.data.basicEdRecords.find((r) => r.learnerId === l.id);
  // One bad grade in a class's quarter: none of the class's grades change.
  await assert.rejects(reg.put(`${B}/classes/grades`, { quarter: 1, entries: [{ recordId: recOf(a).id, grades: { English: 90 } }, { recordId: recOf(b).id, grades: { English: 101 } }] }), /whole number from 60 to 100/);
  assert.deepEqual(recOf(a).rows[0].q, [85, 85, 85, 85], 'the first learner\'s grade was not changed by the refused entry');
  // A refused change of an open record leaves its details alone too.
  await assert.rejects(reg.put(`${B}/records/${recOf(a).id}`, { adviser: 'Someone Else', rows: [{ area: 'English', q: [59, 85, 85, 85] }] }), /whole number from 60 to 100/);
  assert.equal(recOf(a).adviser, 'Ana Ramos');
  // Finalized: a refused correction is not in the record's history.
  await reg.post(`${B}/records/${recOf(a).id}/finalize`);
  await assert.rejects(reg.put(`${B}/records/${recOf(a).id}`, { reason: 'English, quarter 1 was mistyped', rows: [{ area: 'English', q: [59, 85, 85, 85] }, { area: 'Mathematics', q: [85, 85, 85, 85] }] }), /whole number from 60 to 100/);
  assert.equal(recOf(a).history.length, 0, 'no correction was made, so none is recorded');
  await reg.put(`${B}/records/${recOf(a).id}`, { reason: 'English, quarter 1 was mistyped', rows: [{ area: 'English', q: [88, 85, 85, 85] }, { area: 'Mathematics', q: [85, 85, 85, 85] }] });
  // A second person who keeps these records approves the correction.
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg2', name: 'Rey Records', password: PW, mustChangePassword: false });
  const reg2 = env.client();
  await reg2.post('/api/hub/login', { username: 'reg2', password: PW });
  const fixed = await reg2.post(`${B}/records/${recOf(a).id}/correction/approve`);
  assert.equal(fixed.history.length, 1);
  assert.deepEqual(fixed.history[0].rows[0].q, [85, 85, 85, 85], 'what the grades were is kept');
});

test('copy class content: an activity keeps its type when the new class has it, and questions keep their explanations', async () => {
  const env = setup({ today: '2026-08-20' }); // the term's classes started on the 15th
  const s = await seed(env);
  await s.admin.put('/api/admin/grading-policy', { mode: 'class', allowFree: true, freeMin: 5, freeMax: 30, maxTypes: 6, limits: {} });
  // The seeded term starts on 2026-08-15: make it a term under the new policy.
  const t1 = await s.login('teach1');
  const [from, to] = [s.sections.prog1.id, s.sections.prog2.id];
  const grading = await t1.get(`/api/classes/${from}/grading`);
  if (grading.policy.mode !== 'class') {
    // The term's policy was kept before the change: re-apply it (allowed while no grade sheet is in).
    await s.admin.post(`/api/admin/grading-policy/terms/${s.term.id}/reapply`, { reason: 'Set up after classes started.' });
  }
  const MINE = [{ id: 'task', weight: 20 }, { id: 'short-quiz', weight: 20 }, { id: 'long-quiz', weight: 10 }, { name: 'Laboratory', weight: 20 }, { id: 'exam', weight: 30 }];
  await t1.put(`/api/classes/${from}/grading`, { types: MINE });
  await t1.put(`/api/classes/${to}/grading`, { types: MINE });
  const lab = (await t1.get(`/api/classes/${from}/grading`)).types.find((x) => x.name === 'Laboratory');
  assert.ok(lab.own);
  await t1.post(`/api/classes/${from}/assignments`, { kind: 'task', title: 'Lab 1', points: 10, typeId: lab.id });
  await t1.post(`/api/classes/${from}/assignments`, { kind: 'quiz', title: 'Quiz 1', typeId: 'long-quiz', quiz: { attempts: 1 }, questions: [single('Q1', { explanation: 'Because a class is a blueprint.' })] });

  await t1.post(`/api/classes/${to}/content/copy`, { fromSectionId: from });
  const copied = env.db.data.assignments.filter((x) => x.sectionId === to);
  assert.equal(copied.find((x) => x.title === 'Lab 1').typeId, lab.id, 'the class\'s own Laboratory type, not the default');
  assert.equal(copied.find((x) => x.title === 'Quiz 1').typeId, 'long-quiz');
  assert.equal(copied.find((x) => x.title === 'Quiz 1').questions[0].explanation, 'Because a class is a blueprint.');
  // A class without that type gets the default type, never a type it does not have.
  const other = s.sections.pastProg1.id;
  env.db.data.sections.find((x) => x.id === other).teacherId = s.teachers.t1.id;
  const file = (await t1.get(`/api/classes/${from}/content/export`)).package;
  assert.equal(file.activities.find((x) => x.title === 'Lab 1').typeName, 'Laboratory', 'the file names the class\'s own type');
  assert.equal(file.activities.find((x) => x.title === 'Quiz 1').questions[0].explanation, 'Because a class is a blueprint.');
  await t1.post(`/api/classes/${other}/content/import`, { package: file });
  assert.equal(env.db.data.assignments.find((x) => x.sectionId === other && x.title === 'Lab 1').typeId, 'task');
});

test('the page-leave log: an attempt started before the log was on for the quiz is not recorded (that student was never told)', async () => {
  const env = setup();
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec, force: true });
  const t1 = await s.login('teach1');
  const [early, late] = [await s.login('stud1'), await s.login('stud2')];
  await s.admin.put('/api/admin/exam-integrity', { pageLeaveLog: true, dpoReference: 'DPO-2026-014', dpoName: 'The Data Protection Officer' });
  const body = { kind: 'quiz', title: 'Quiz', published: true, quiz: { attempts: 1, showResults: 'never' }, questions: [single('Q1')] };
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, body);
  const a1 = await early.post(`/api/quizzes/${quiz.id}/start`);
  assert.equal((await early.get(`/api/quizzes/${quiz.id}`)).integrity.logLeaving, false, 'the start page said nothing of a log');
  // The teacher switches the log on while that attempt is running.
  await t1.put(`/api/assignments/${quiz.id}`, { ...body, quiz: { ...body.quiz, logLeaving: true }, questions: (await t1.get(`/api/quizzes/${quiz.id}`)).questions });
  assert.deepEqual(await early.post(`/api/attempts/${a1.id}/events`, { events: [{ type: 'hidden' }] }), { recorded: 0 });
  const a2 = await late.post(`/api/quizzes/${quiz.id}/start`);
  assert.deepEqual(await late.post(`/api/attempts/${a2.id}/events`, { events: [{ type: 'hidden' }] }), { recorded: 1 });
  assert.deepEqual(env.db.data.examEvents.map((e) => e.attemptId), [a2.id]);
});

test('a quiz with no going back: the server never sends an earlier or a later question, or the key, and takes answers for the current one only', async () => {
  const env = setup();
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec, force: true });
  const t1 = await s.login('teach1');
  const [stud, other] = [await s.login('stud1'), await s.login('stud2')];
  const quiz = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'quiz', title: 'Exam', published: true, quiz: { attempts: 1, showResults: 'after_close', oneAtATime: true, noBack: true, shuffleChoices: true }, questions: [single('Q1'), single('Q2'), single('Q3')] });
  await t1.put(`/api/quizzes/${quiz.id}/access-code`, { code: 'ROOM-42' });
  await assert.rejects(stud.post(`/api/quizzes/${quiz.id}/start`, {}), (e) => e.status === 403);
  const { id } = await stud.post(`/api/quizzes/${quiz.id}/start`, { code: 'room-42' });
  const right = (q) => quiz.questions.find((x) => x.id === q.id).options.find((o) => o.correct).id;
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const v = await stud.get(`/api/quizzes/${quiz.id}`);
    const text = JSON.stringify(v);
    assert.equal(v.current.questions.length, 1);
    assert.ok(!text.includes('"correct"') && !text.includes('ROOM-42') && v.questions === undefined && v.review === null, 'no key, no code, no other question');
    const q = v.current.questions[0];
    seen.push(q.id);
    // An answer for a question the student is not on is ignored.
    const elsewhere = quiz.questions.find((x) => x.id !== q.id && !seen.includes(x.id)) || quiz.questions.find((x) => x.id !== q.id);
    await stud.put(`/api/attempts/${id}`, { answers: { [elsewhere.id]: right(elsewhere) } });
    const mine = env.db.data.attempts.find((x) => x.id === id);
    assert.ok(!(elsewhere.id in mine.answers) || seen.includes(elsewhere.id), 'only the current question takes an answer');
    await stud.put(`/api/attempts/${id}`, { answers: { [q.id]: right(q) }, next: true });
  }
  assert.equal(new Set(seen).size, 3, 'each question once, never an earlier one again');
  // Going back by the API: the first question no longer takes an answer.
  const first = quiz.questions.find((x) => x.id === seen[0]);
  await stud.put(`/api/attempts/${id}`, { answers: { [first.id]: first.options.find((o) => !o.correct).id } });
  assert.equal(env.db.data.attempts.find((x) => x.id === id).answers[first.id], right(first));
  // Another student cannot read or write the attempt; a student cannot read the teacher's views.
  await assert.rejects(other.put(`/api/attempts/${id}`, { answers: {}, submit: true }), (e) => e.status === 404);
  await assert.rejects(other.get(`/api/attempts/${id}`), (e) => e.status === 403);
  await assert.rejects(stud.get(`/api/quizzes/${quiz.id}/results`), (e) => e.status === 403);
  await stud.put(`/api/attempts/${id}`, { submit: true });
  const after = await stud.get(`/api/quizzes/${quiz.id}`);
  assert.ok(!JSON.stringify(after).includes('"correct"'), 'answers come after the quiz closes, not before');
  assert.equal(after.attempts[0].itemScores, undefined);
});

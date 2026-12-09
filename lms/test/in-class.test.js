// Learn: work done in class (LMS-PL-20). The teacher marks an activity "done in class" and enters
// everyone's scores on one screen; scores count in the running grade like any other; nothing is handed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';

test('in-class activities: no hand-in, scores entered on one screen, counted in the running grade', async () => {
  const env = setup();
  const s = await seed(env);
  const sec = s.sections.prog1.id;
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: sec });
  const t1 = await s.login('teach1');
  const stud = await s.login('stud1');
  const rec = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'task', title: 'Recitation 1', points: 20, inClass: true, allowLate: true, published: true });
  assert.equal(rec.inClass, true);
  assert.equal(rec.allowLate, false, 'nothing is handed in, so nothing is late');
  // Students cannot hand it in, and it is not on their to-do list.
  await assert.rejects(stud.post(`/api/assignments/${rec.id}/submit`, { text: 'my answer' }), /done in class/);
  assert.equal((await stud.get('/api/home')).due.some((x) => x.id === rec.id), false);

  // The teacher sees the whole class and enters the scores at once.
  let view = await t1.get(`/api/assignments/${rec.id}`);
  assert.deepEqual(view.roster.map((r) => r.score), [null, null]);
  await assert.rejects(t1.put(`/api/assignments/${rec.id}/scores`, { scores: { [s.students.s1.id]: 25 } }), /between 0 and 20/);
  // A refused batch saves nothing, not even the good scores before the bad one.
  await assert.rejects(t1.put(`/api/assignments/${rec.id}/scores`, { scores: { [s.students.s1.id]: 10, [s.students.s2.id]: 99 } }), /between 0 and 20/);
  assert.deepEqual((await t1.get(`/api/assignments/${rec.id}`)).roster.map((x) => x.score), [null, null]);
  for (const bad of [' x', true, [5], '0x10', '-1']) await assert.rejects(t1.put(`/api/assignments/${rec.id}/scores`, { scores: { [s.students.s1.id]: bad } }), /numbers|between/);
  await assert.rejects(t1.put(`/api/assignments/${rec.id}/scores`, { scores: { [s.students.s3.id]: 10 } }), /not in this class/);
  await assert.rejects((await s.login('teach2')).put(`/api/assignments/${rec.id}/scores`, { scores: {} }), (e) => e.status === 403 || e.status === 404);
  const r = await t1.put(`/api/assignments/${rec.id}/scores`, { scores: { [s.students.s1.id]: 18, [s.students.s2.id]: '' } });
  assert.equal(r.changed, 1);
  view = await t1.get(`/api/assignments/${rec.id}`);
  assert.ok(view.submissions.every((x) => !x.submittedAt), 'scores are not hand-ins');
  assert.equal(view.missing.length, 1, 'only the student with no score is missing');
  assert.equal(view.roster.find((x) => x.id === s.students.s1.id).score, 18);
  // It counts in the running grade.
  const book = await t1.get(`/api/classes/${sec}/gradebook`);
  const row = book.rows.find((x) => x.student.id === s.students.s1.id);
  assert.equal(row.percent, 90);
  assert.equal(row.scores[rec.id].score, 18);
  // The student sees the score; clearing it takes it back.
  assert.equal((await stud.get(`/api/assignments/${rec.id}`)).mine.score, 18);
  await t1.put(`/api/assignments/${rec.id}/scores`, { scores: { [s.students.s1.id]: '' } });
  assert.equal((await stud.get(`/api/assignments/${rec.id}`)).mine, null);

  // The same screen scores an ordinary assignment: a hand-in is scored, and cleared back to "to grade".
  const essay = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'task', title: 'Essay', points: 10, published: true });
  await stud.post(`/api/assignments/${essay.id}/submit`, { text: 'An essay' });
  await t1.put(`/api/assignments/${essay.id}/scores`, { scores: { [s.students.s1.id]: 9, [s.students.s2.id]: 4 } });
  view = await t1.get(`/api/assignments/${essay.id}`);
  assert.deepEqual(view.roster.map((x) => [x.score, x.handedIn]).sort(), [[4, false], [9, true]]);
  assert.equal(view.missing.length, 0, 'scored on paper is not missing');
  assert.equal(view.submissions.length, 2, 'the paper score is listed with the hand-ins');
  await t1.put(`/api/assignments/${essay.id}/scores`, { scores: { [s.students.s1.id]: '' } });
  const mine = (await stud.get(`/api/assignments/${essay.id}`)).mine;
  assert.deepEqual([mine.score, Boolean(mine.submittedAt)], [null, true], 'the hand-in stays, waiting for a score');

  // A draft cannot be scored: students would be told about an activity they cannot see.
  const draft = await t1.post(`/api/classes/${sec}/assignments`, { kind: 'task', title: 'Draft lab', points: 10, inClass: true, published: false });
  await assert.rejects(t1.put(`/api/assignments/${draft.id}/scores`, { scores: { [s.students.s1.id]: 5 } }), /Publish the activity first/);
});

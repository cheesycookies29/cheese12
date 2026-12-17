// The demo school's Learn, Academic and Admin panel records in each state (the faculty evaluation
// export's log, grade changes decided both ways, a student's document requests, a closed quiz with its
// results, a draft quiz, a hidden resource, a missed activity, the Academic forms): there after the
// demo is added, gone after it is removed, and the school's own records left alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';

const TODAY = '2026-12-17';

test('the demo school fills the Learn, Academic and Admin panel pages, and takes it all away again', async () => {
  const env = setup({ today: TODAY, options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  const registrar = await as('registrar.demo');
  const dean = await as('dean.demo');
  const student = await as('student.demo');
  const user = (username) => d.users.find((u) => u.username === username);

  // Admin → Faculty evaluation export: last term's list, this term's trial file and a first count of everyone.
  const view = await registrar.get('/api/admin/evaluation-export');
  assert.equal(view.exports.length, 3);
  assert.deepEqual(view.exports.map((x) => [x.format, x.layout, x.officialOnly]), [['csv', 'pairs', false], ['json', 'sections', true], ['csv', 'pairs', true]], 'newest first');
  const past = d.terms.find((t) => t.demo && t.demoKey === 'past');
  assert.equal(view.exports.at(-1).termName, past.name);
  assert.ok(view.exports.every((x) => x.rows > 0 && x.by === 'Rosa Villanueva' && /^[0-9a-f]{12}$/.test(x.fingerprint) && x.purpose.length >= 10 && x.recipient.length >= 3));
  assert.ok(view.exports.every((x) => x.at.slice(0, 10) < TODAY), 'made before today');
  const all = view.exports[0];
  assert.ok(all.counts.notOfficial > 0 && all.rows > view.exports[2].rows, 'everyone enrolled gives more rows than only the officially enrolled');
  // Its counts are the ones the preview gives for the same choices.
  const ftees = d.evaluationProfiles.find((p) => p.demo);
  const preview = await registrar.post('/api/admin/evaluation-export/preview', { termId: d.terms.find((t) => t.demo && t.demoKey === 'current').id, layout: 'pairs', columns: ftees.columns, officialOnly: false });
  assert.deepEqual(preview.counts, all.counts);

  // Academic → Grade changes: two waiting (an INC completion, a rectification), two approved, one rejected.
  const changes = await dean.get('/api/academic/changes');
  const by = (status) => changes.filter((c) => c.status === status);
  assert.deepEqual([by('pending').length, by('approved').length, by('rejected').length], [2, 2, 1]);
  assert.ok(changes.every((c) => c.requestedBy === 'Rosa Villanueva' && (c.status === 'pending' || c.decidedBy === 'Elena Cruz')), 'asked by the registrar, decided by the dean');
  assert.match(by('rejected')[0].note, /class record/);
  for (const c of by('approved')) {
    const r = d.academicRecords.find((x) => x.id === c.recordId);
    assert.equal(r.grade, c.to.grade, 'the record has the corrected grade');
    assert.ok(r.history.some((h) => h.to.grade === c.to.grade && h.from.grade === c.from.grade), 'and the old one in its history');
  }
  const rejected = d.academicRecords.find((x) => x.id === by('rejected')[0].recordId);
  assert.equal(rejected.grade, by('rejected')[0].from.grade, 'a rejected change leaves the record as it was');
  assert.equal(rejected.history.length, 0);
  // The dean decides the waiting rectification like any other.
  const rect = by('pending').find((c) => c.kind === 'rectification');
  assert.equal((await dean.post(`/api/academic/changes/${rect.id}/approve`, {})).status, 'approved');

  // Academic → Document requests: Carlo's own, in three states; the released one was paid at the cashier.
  const carlo = await student.get('/api/academic/my/requests');
  assert.deepEqual(carlo.map((r) => r.status).sort(), ['cancelled', 'released', 'requested']);
  const released = carlo.find((r) => r.status === 'released');
  assert.ok(released.orNo && d.finReceipts.some((x) => x.no === released.orNo), 'its O.R. is a receipt in Finance');

  // Academic → Forms & downloads: the change of grade form is published; the student sees the scholarship form.
  assert.equal(d.forms.find((f) => f.tag === 'T-62').status, 'published');
  const forms = await student.get('/api/forms?module=uis');
  assert.ok(JSON.stringify(forms).includes('Academic scholarship application'));

  // Learn, IT201 A: a closed pre-test with its results (one student missed it), a draft long quiz, a hidden reading.
  const it201 = d.assignments.find((a) => a.demo && a.title === 'Exercise 1: A BankAccount class').sectionId;
  const pre = d.assignments.find((a) => a.sectionId === it201 && a.title.startsWith('Pre-test'));
  const roster = d.enrollments.filter((e) => e.sectionId === it201 && e.status === 'enrolled').length;
  assert.ok(pre.published && pre.dueAt.slice(0, 10) < TODAY && pre.quiz.showResults === 'after_close');
  assert.equal(d.attempts.filter((a) => a.assignmentId === pre.id).length, roster - 1);
  assert.ok(d.attempts.some((a) => a.assignmentId === pre.id && a.studentId === user('student.demo').id && a.score === pre.points), 'Carlo got every one right');
  assert.ok(d.assignments.some((a) => a.sectionId === it201 && a.kind === 'quiz' && !a.published));
  assert.ok(d.resources.some((r) => r.sectionId === it201 && !r.published));
  // PE101 A: Kevin did not hand in the fitness log that closed three days ago; most of the class did.
  const log = d.assignments.find((a) => a.demo && a.title === 'Fitness log: weeks 1 and 2');
  const handed = d.submissions.filter((s) => s.assignmentId === log.id);
  assert.ok(handed.length > 5 && !handed.some((s) => s.studentId === user('kevin.demo').id));
  const parent = await as('parent.demo');
  const worth = JSON.stringify(await parent.get('/api/guardian/home'));
  assert.match(worth, /Fitness log/);

  // A real export in the log stays when the demo goes; every demo record above goes.
  d.evaluationExports.push({ id: 'real-export', campusId: d.campuses[0].id, termId: 't', termName: 'Ours', at: `${TODAY}T01:00:00.000Z`, by: 'Ada Admin', byId: null, purpose: 'Our own export', recipient: 'Our office', format: 'csv', layout: 'pairs', profile: '', columns: [], officialOnly: true, rows: 1, counts: {}, fileName: 'x.csv', sha256: '0'.repeat(64) });
  const ids = { pre: pre.id, log: log.id, released: released.id };
  await admin.del('/api/admin/demo');
  assert.deepEqual(d.evaluationExports.map((x) => x.id), ['real-export']);
  assert.equal(d.evaluationProfiles.length, 0);
  assert.equal(d.gradeChanges.length, 0);
  assert.ok(!d.documentRequests.some((r) => r.id === ids.released));
  assert.ok(!d.assignments.some((a) => a.id === ids.pre || a.id === ids.log));
  assert.ok(!d.attempts.some((a) => a.assignmentId === ids.pre) && !d.submissions.some((s) => s.assignmentId === ids.log));
  assert.ok(!d.resources.some((r) => r.demo));
  assert.notEqual(d.forms.find((f) => f.tag === 'T-62').status, 'published', 'the catalog form awaits its file again');
});

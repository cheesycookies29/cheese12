// A quiz's clock and its saved answers: the server keeps the time, a changed closing time reaches the
// students already inside, the answer key waits for the last open attempt, and one failed save does not
// stop the next ones (public/js/portal/quiz-saver.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, seed } from './support.js';
import { createSaver, createClock } from '../public/js/portal/quiz-saver.js';

const status = (code) => (e) => e.status === code;

// A class with a published quiz of two true-or-false questions (both true), open from 9:00.
async function quizDay(quiz = {}) {
  const clock = { now: new Date('2026-08-20T10:00:00') };
  const at = (time) => (clock.now = new Date(`2026-08-20T${time}`));
  const env = setup({ clock: () => clock.now });
  const s = await seed(env);
  for (const st of [s.students.s1, s.students.s2]) await s.admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: s.sections.prog1.id, force: true });
  const teacher = await s.login('teach1');
  const { quiz: options, ...more } = quiz;
  const body = (extra = {}) => ({
    kind: 'quiz', title: 'Quiz 1', published: true, opensAt: '2026-08-20T09:00', dueAt: '2026-08-20T17:00',
    quiz: { timeLimit: 0, attempts: 2, showResults: 'after_close', ...options },
    questions: ['One', 'Two'].map((prompt, i) => ({ id: `q${i + 1}`, type: 'truefalse', prompt, points: 1, answer: true })), ...more, ...extra,
  });
  const made = await teacher.post(`/api/classes/${s.sections.prog1.id}/assignments`, body());
  const change = (extra) => teacher.put(`/api/assignments/${made.id}`, body(extra));
  return { s, env, at, clock, teacher, id: made.id, change, stud: await s.login('stud1') };
}
const start = async (f, c = f.stud) => (await c.post(`/api/quizzes/${f.id}/start`)).id;
const localTime = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

test('the quiz and every save say what time it is on the server', async () => {
  const f = await quizDay({ quiz: { timeLimit: 10 } });
  const id = await start(f);
  f.at('10:02:00');
  const quiz = await f.stud.get(`/api/quizzes/${f.id}`);
  assert.equal(quiz.serverNow, f.clock.now.getTime());
  assert.equal(localTime(quiz.current.deadline), '10:10');
  f.at('10:03:00');
  const saved = await f.stud.put(`/api/attempts/${id}`, { answers: { q1: true } });
  assert.equal(saved.serverNow, f.clock.now.getTime());
  assert.equal(localTime(saved.deadline), '10:10');
});

test('a computer that says "time is up" too early does not end the attempt', async () => {
  const f = await quizDay({ quiz: { timeLimit: 10 } });
  const id = await start(f);
  f.at('10:01:00');
  const early = await f.stud.put(`/api/attempts/${id}`, { answers: { q1: true }, submit: true, timeUp: true });
  assert.equal(early.submittedAt, null);
  assert.equal((await f.stud.get(`/api/quizzes/${f.id}`)).current.answers.q1, true, 'the answers are kept');
  f.at('10:10:00');
  assert.ok((await f.stud.put(`/api/attempts/${id}`, { answers: { q1: true }, submit: true, timeUp: true })).submittedAt);
});

test('closing a quiz earlier ends the attempts already open, and keeps what was saved', async () => {
  const f = await quizDay();
  const id = await start(f);
  await f.stud.put(`/api/attempts/${id}`, { answers: { q1: true } });
  f.at('10:20:00');
  await f.change({ dueAt: '2026-08-20T10:30' });
  assert.equal(localTime((await f.stud.get(`/api/quizzes/${f.id}`)).current.deadline), '10:30');
  f.at('12:00:00');
  await assert.rejects(f.stud.put(`/api/attempts/${id}`, { answers: { q1: true, q2: true }, submit: true }), status(409));
  const after = await f.stud.get(`/api/quizzes/${f.id}`);
  assert.equal(after.current, null);
  assert.equal(after.attempts[0].score, 1);
  assert.equal(localTime(after.attempts[0].submittedAt), '10:30');
});

test('a closing time moved before the start does not date the attempt before it began', async () => {
  const f = await quizDay();
  await start(f);
  f.at('10:20:00');
  await f.change({ dueAt: '2026-08-20T09:30' });
  const [attempt] = (await f.stud.get(`/api/quizzes/${f.id}`)).attempts;
  assert.equal(attempt.submittedAt, attempt.startedAt);
});

test('extending a quiz helps the students already inside', async () => {
  const f = await quizDay({ dueAt: '2026-08-20T10:30', quiz: { attempts: 1 } });
  const id = await start(f);
  f.at('10:20:00');
  await f.change({ dueAt: '2026-08-20T17:00' });
  f.at('11:00:00');
  assert.equal((await f.stud.put(`/api/attempts/${id}`, { answers: { q1: true, q2: true } })).saved, true);
  // The student's own page still counted down to 10:30: the server answers with the new time instead of submitting.
  const res = await f.stud.put(`/api/attempts/${id}`, { answers: { q1: true, q2: true }, submit: true, timeUp: true });
  assert.equal(res.submittedAt, null);
  assert.equal(localTime(res.deadline), '17:00');
});

test('a longer time limit helps the students already inside; the closing time still counts', async () => {
  const f = await quizDay({ dueAt: '2026-08-20T10:45', quiz: { timeLimit: 10 } });
  await start(f);
  f.at('10:05:00');
  await f.change({ quiz: { timeLimit: 30, attempts: 2, showResults: 'after_close' } });
  assert.equal(localTime((await f.stud.get(`/api/quizzes/${f.id}`)).current.deadline), '10:30');
  await f.change({ quiz: { timeLimit: 90, attempts: 2, showResults: 'after_close' } });
  assert.equal(localTime((await f.stud.get(`/api/quizzes/${f.id}`)).current.deadline), '10:45');
});

test('the answer key is not sent while the student still has an attempt open', async () => {
  const f = await quizDay();
  await f.stud.put(`/api/attempts/${await start(f)}`, { answers: {}, submit: true });
  const second = await start(f);
  f.at('10:29:00');
  await f.change({ dueAt: '2026-08-20T10:30' });
  // 10:31: the quiz shows as closed, but answers sent just after the deadline still count.
  f.env.db.data.settings.learn = { ...f.env.db.data.settings.learn, quizGraceSeconds: 300 };
  f.at('10:31:00');
  const during = await f.stud.get(`/api/quizzes/${f.id}`);
  assert.equal(during.current.id, second);
  assert.equal(during.review, null);
  f.at('10:36:00');
  assert.equal((await f.stud.get(`/api/quizzes/${f.id}`)).review.length, 2);
});

test('an attempt cannot start at the minute the quiz closes', async () => {
  const f = await quizDay();
  f.at('17:00:20');
  await assert.rejects(f.stud.post(`/api/quizzes/${f.id}/start`), /closed/);
  assert.equal(f.env.db.data.attempts.length, 0, 'the attempt is not used up');
});

// ----- The student's page -----

// A page whose server answers what `reply` says; the timers are run by hand.
function page(reply, more = {}) {
  const seen = { sent: [], states: [], ended: [] };
  const timers = [];
  const saver = createSaver({
    send: async (body) => { seen.sent.push(body); return reply(seen.sent.length, body); },
    onState: (s, text) => seen.states.push([s, text]), onEnded: (m) => seen.ended.push(m),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: (n) => { if (n) timers[n - 1] = null; },
    ...more,
  });
  const run = () => { const due = timers.filter(Boolean); timers.length = 0; due.forEach((t) => t.fn()); return new Promise((r) => setTimeout(r, 5)); };
  return { saver, seen, timers, run, last: () => seen.states.at(-1) };
}
const offline = () => { throw new TypeError('Failed to fetch'); };
const refused = (code, message) => { throw Object.assign(new Error(message), { status: code }); };

test('after a failed save the next one is sent', async () => {
  const p = page((n) => (n === 1 ? offline() : { saved: true }));
  p.saver.changed();
  await assert.rejects(p.saver.save({ answers: 1 }));
  assert.equal(p.last()[0], 'failed');
  await p.saver.save({ answers: 2 });
  assert.equal(p.seen.sent.length, 2);
  assert.equal(p.last()[0], 'saved');
});

test('a failed save is tried again by itself, with the newest answers', async () => {
  let answers = 'first';
  const p = page((n) => (n <= 2 ? offline() : { saved: true }), { body: () => ({ answers }) });
  p.saver.changed();
  await assert.rejects(p.saver.save());
  answers = 'second';
  await p.run();
  await p.run();
  assert.deepEqual(p.seen.sent.map((b) => b.answers), ['first', 'second', 'second']);
  assert.equal(p.last()[0], 'saved');
  assert.equal(p.saver.unsaved(), false);
});

test('a save the server refuses for good is not repeated', async () => {
  const p = page(() => refused(403, 'You are not enrolled in this class.'));
  p.saver.changed();
  await assert.rejects(p.saver.save());
  assert.equal(p.timers.filter(Boolean).length, 0);
  assert.match(p.last()[1], /not enrolled/);
});

test('answers typed while a save is on its way are not called saved', async () => {
  let answer;
  const p = page(() => new Promise((r) => (answer = r)));
  p.saver.changed();
  const saving = p.saver.save();
  await new Promise((r) => setTimeout(r, 1));
  p.saver.changed();
  answer({ saved: true });
  await saving;
  assert.equal(p.saver.unsaved(), true);
  assert.notEqual(p.last()[0], 'saved');
});

test('an attempt the server has ended ends the page, once', async () => {
  const p = page(() => refused(409, 'Time is up. Your answers saved before the deadline were submitted.'));
  await p.saver.save();
  await p.saver.save();
  assert.equal(p.seen.ended.length, 1);
  assert.equal(p.seen.sent.length, 1, 'nothing more is sent');
});

test('a submission whose answer was lost is not sent twice as an error', async () => {
  const p = page((n) => (n === 1 ? offline() : refused(400, 'This attempt has already been submitted.')));
  await assert.rejects(p.saver.save({ submit: true }));
  await p.saver.save({ submit: true });
  assert.equal(p.seen.ended.length, 1);
});

test('the time left is counted from the server, whatever the computer\'s clock says', () => {
  let computer = Date.parse('2026-08-20T10:15:00Z'); // 15 minutes fast
  const c = createClock(() => computer);
  c.set({ serverNow: Date.parse('2026-08-20T10:00:00Z'), deadline: '2026-08-20T10:10:00Z' });
  assert.equal(c.left(), 10 * 60000);
  computer += 60000;
  assert.equal(c.left(), 9 * 60000);
  c.set({ serverNow: Date.parse('2026-08-20T10:01:00Z'), deadline: '2026-08-20T10:31:00Z' });
  assert.equal(c.left(), 30 * 60000);
});

test('a teacher can save any score the automatic scoring gives', () => {
  const scores = (file) => [...fs.readFileSync(new URL(`../public/js/portal/views/${file}`, import.meta.url), 'utf8').matchAll(/<input[^>]*name="(?:s-\$\{x\.id\}|score)"[^>]*>|<input class="grade-input"[^>]*>/g)].map((m) => m[0]);
  const inputs = ['quiz.js', 'assignment.js'].flatMap(scores);
  assert.ok(inputs.length >= 3, `found ${inputs.length}`);
  for (const tag of inputs) assert.match(tag, /step="any"/, tag);
});

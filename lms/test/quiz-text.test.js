// Quiz questions as text (LMS-PL-18): pasting questions (Aiken's format, with true/false, short
// answer and essay), saving them back as text, and copying from another of the teacher's quizzes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuestions, formatQuestions, textProblem } from '../shared/quiz-text.js';
import { validateQuestions } from '../server/quiz.js';
import { setup, seed } from './support.js';

const SAMPLE = `What does CPU stand for?
A. Central Processing Unit
B. Computer Personal Unit
C) Central Program Utility
ANSWER: A

Which are prime numbers?
(A) 2
(B) 4
(C) 7
ANSWER: a, c
POINTS: 2

The sun rises in the east.
ANSWER: true

Capital of the
Philippines?
ANSWER: Manila | City of Manila

Explain recursion.
ANSWER: ESSAY
POINTS: 10`;

test('pasted questions: every type, wrapped prompts, points; the result passes the quiz rules', () => {
  const { questions, errors } = parseQuestions(SAMPLE);
  assert.deepEqual(errors, []);
  assert.deepEqual(questions.map((q) => [q.type, q.points]), [['single', 1], ['multiple', 2], ['truefalse', 1], ['short', 1], ['essay', 10]]);
  assert.deepEqual(questions[0].options.map((o) => o.correct), [true, false, false]);
  assert.equal(questions[0].options[2].text, 'Central Program Utility');
  assert.deepEqual(questions[1].options.map((o) => o.correct), [true, false, true]);
  assert.equal(questions[2].answer, true);
  assert.equal(questions[3].prompt, 'Capital of the\nPhilippines?');
  assert.deepEqual(questions[3].answers, ['Manila', 'City of Manila']);
  assert.equal(validateQuestions(questions).length, 5, 'what is pasted is a valid quiz');
  // Saved as text and pasted again: the same questions.
  const again = parseQuestions(formatQuestions(questions));
  assert.deepEqual(again.errors, []);
  assert.deepEqual(again.questions, questions);
});

test('pasted questions: mistakes are reported by question number, nothing half-added', () => {
  const { questions, errors } = parseQuestions(`Q one?
A. yes
B. no

Q two?
A. a
C. c
ANSWER: A

Q three?
A. x
B. y
ANSWER: D

Q four?

Q five?
ANSWER: TRUE
POINTS: 500`);
  assert.equal(questions.length, 0);
  assert.equal(errors.length, 5);
  assert.match(errors[0], /^Question 1 .*add an ANSWER line/);
  assert.match(errors[1], /^Question 2: choice C is out of order/);
  assert.match(errors[2], /^Question 3: ANSWER must be the letter of a choice \(A to B\)/);
  assert.match(errors[3], /^Question 4 .*ANSWER/);
  assert.match(errors[4], /^Question 5: POINTS/);
  assert.deepEqual(parseQuestions('   \n\n  ').questions, []);
});

test('copy from another quiz: a teacher lists their own quizzes in every term, with the questions', async () => {
  const env = setup();
  const s = await seed(env);
  const t1 = await s.login('teach1');
  const t2 = await s.login('teach2');
  const { questions } = parseQuestions(SAMPLE);
  const q = await t1.post(`/api/classes/${s.sections.prog1.id}/assignments`, { kind: 'quiz', title: 'Quiz 1', questions, quiz: {} });
  const theirs = await t2.post(`/api/classes/${s.sections.pastProg1.id}/assignments`, { kind: 'quiz', title: 'Old quiz', questions: questions.slice(0, 1), quiz: {} });
  const list = await t1.get('/api/teacher/quizzes');
  assert.deepEqual(list.map((x) => [x.title, x.questionCount]), [['Quiz 1', 5]]);
  assert.ok(list[0].class.startsWith('PROG1'));
  assert.equal((await t2.get('/api/teacher/quizzes'))[0].id, theirs.id, 'past terms count; only one\'s own');
  assert.equal((await t1.get(`/api/quizzes/${q.id}`)).questions.length, 5, 'the teacher gets the questions with the key');
  await assert.rejects(t1.get(`/api/quizzes/${theirs.id}`), (e) => e.status === 403 || e.status === 404);
  await assert.rejects((await s.login('stud1')).get('/api/teacher/quizzes'), (e) => e.status === 403);
});

test('quiz text: lines after ANSWER, letters with no choices and empty answers are reported, not guessed', () => {
  const errs = (t) => parseQuestions(t).errors;
  assert.match(errs('Q?\nA. x\nB. y\nANSWER: A\nSee page 4')[0], /comes after the ANSWER line/);
  assert.match(errs('Q?\nANSWER: A\nA. x\nB. y')[0], /comes after the ANSWER line/);
  assert.match(errs('Q?\nx or y\nANSWER: A, B')[0], /no choices were found/);
  assert.match(errs('Q?\nANSWER: |')[0], /at least one accepted answer/);
  // "A.text" with no space is a choice when it is the next letter.
  const { questions } = parseQuestions('Q?\nA.first\nB.second\nANSWER: B');
  assert.deepEqual(questions[0].options.map((o) => [o.text, o.correct]), [['first', false], ['second', true]]);
});

test('quiz text: a prompt with a blank line saves as one question; odd ones are flagged', () => {
  const q = { type: 'essay', prompt: 'Read this code:\n\nint x = 1;\n\nWhat does it do?', points: 5 };
  const back = parseQuestions(formatQuestions([q]));
  assert.deepEqual(back.errors, []);
  assert.equal(back.questions.length, 1);
  assert.equal(textProblem(q), false);
  assert.equal(textProblem({ type: 'essay', prompt: 'Compare:\nA. the first\nB. the second', points: 5 }), true);
  assert.equal(textProblem({ type: 'short', prompt: 'Pipe?', answers: ['a|b'], points: 1 }), true);
});

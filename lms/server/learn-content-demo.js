// The demo school's rubrics, a rubric-graded assignment, a quiz with shuffled choices and a question
// pool, and last term's class content to copy from (LMS-PL-11, LMS-PL-14, LMS-PL-16).
// Every record has demo: true (through `add`) and goes when the demo school is removed.
import { randomUUID } from 'node:crypto';
import { addDays } from './util.js';
import { scoreAttempt, quizPoints } from './quiz.js';
import { snapshotOf } from './rubrics.js';
import { rubricPoints } from '../shared/rubric.js';

const LEVELS = [['Excellent', 5], ['Good', 4], ['Fair', 3], ['Needs work', 1]];
const rubric = (title, description, criteria) => ({
  title, description,
  criteria: criteria.map(([name, about, cells]) => ({ id: randomUUID(), title: name, description: about, levels: LEVELS.map(([level, points], i) => ({ id: randomUUID(), title: level, points, description: cells[i] })) })),
});

export function removeLearnContentDemo(data, users, assignments) {
  data.rubrics = (data.rubrics || []).filter((r) => !r.demo && !users.has(r.ownerId));
  data.examAccess = (data.examAccess || []).filter((x) => !x.demo && !assignments.has(x.id));
  data.examCodeTries = (data.examCodeTries || []).filter((t) => !t.demo && !assignments.has(t.quizId) && !users.has(t.studentId));
  data.examEvents = (data.examEvents || []).filter((e) => !e.demo && !assignments.has(e.assignmentId) && !users.has(e.studentId));
}

// add: demo.js's own (marks each record demo: true). sec: the class the guides walk through (IT201 A);
// lastTerm: a class the same teacher taught last term; teacher, colleague: demo teachers; students: { carlo, bea, paolo }.
export function addLearnContentDemo(data, { add, today, now, sec, lastTerm, teacher, colleague, students, typeId }) {
  const Q = (type, prompt, points, extra) => ({ id: randomUUID(), type, prompt, points, ...extra });
  const opt = (text, correct = false) => ({ id: randomUUID(), text, correct });

  // ----- The rubric bank: two of the teacher's own, one the school shares with every teacher -----
  const written = add('rubrics', {
    ownerId: teacher.id, ownerName: teacher.name, share: 'private',
    ...rubric('Written reflection', 'For one-page reflections and short essays.', [
      ['Understanding', 'Shows the idea is understood', ['Explains the idea correctly and in their own words', 'Explains the idea with small gaps', 'Repeats the notes without explaining', 'Misunderstands the idea']],
      ['Example', 'Gives an example from their own work', ['A clear example from their own code', 'An example, loosely tied to the idea', 'A copied or general example', 'No example']],
      ['Organization', 'Easy to follow', ['Clear beginning, middle and end', 'Mostly in order', 'Hard to follow in places', 'No clear order']],
      ['Language', 'Grammar, spelling and sources', ['Almost no errors; sources named', 'A few errors', 'Errors that slow the reader', 'Errors that hide the meaning']],
    ]),
  });
  add('rubrics', {
    ownerId: teacher.id, ownerName: teacher.name, share: 'offered',
    ...rubric('Laboratory exercise', 'For programs written in the laboratory.', [
      ['It works', 'The program does what was asked', ['Every case works', 'The main cases work', 'Runs with errors', 'Does not run']],
      ['Readable code', 'Names, layout and comments', ['Clear names and layout', 'Mostly clear', 'Hard to read in places', 'Hard to read']],
      ['Testing', 'Shows the program was tested', ['Tests for normal and edge cases', 'Tests for normal cases', 'One or two tests', 'No tests']],
    ]),
  });
  if (colleague) {
    add('rubrics', {
      ownerId: colleague.id, ownerName: colleague.name, share: 'school', sharedBy: 'Administrator', sharedAt: now,
      ...rubric('Oral presentation', 'Shared with every teacher: class reports and presentations.', [
        ['Content', 'Accurate and complete', ['Accurate, complete and well chosen', 'Accurate with small gaps', 'Some errors', 'Many errors']],
        ['Delivery', 'Voice, pace and eye contact', ['Clear, steady and engaging', 'Clear most of the time', 'Hard to hear or rushed', 'Reads from the slides']],
        ['Visual aids', 'Slides or materials', ['Simple and readable; support the talk', 'Readable', 'Crowded', 'None or distracting']],
        ['Questions', 'Answers the class', ['Answers fully and correctly', 'Answers most questions', 'Answers a few', 'Cannot answer']],
      ]),
    });
  }

  // ----- An assignment graded with the rubric: one marked (the student sees it), one still to grade -----
  const reflection = add('assignments', {
    sectionId: sec.id, kind: 'task', typeId: typeId('task'), title: 'Reflection: Why we test our code',
    instructions: 'In one page, explain why automated tests matter, with an example from your BankAccount tests. Your work is marked with the rubric below.',
    opensAt: '', dueAt: `${addDays(today, 4)}T23:59`, points: 20, allowLate: true, inClass: false, published: true,
  });
  reflection.rubric = snapshotOf({ ...written, rubricId: written.id }, { scale: true, attachedAt: now, attachedBy: teacher.name });
  const crit = reflection.rubric.criteria;
  const levels = { [crit[0].id]: crit[0].levels[0].id, [crit[1].id]: crit[1].levels[1].id, [crit[2].id]: crit[2].levels[1].id, [crit[3].id]: crit[3].levels[1].id };
  const marked = rubricPoints(reflection.rubric, levels, reflection.points, true);
  const when = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString();
  add('submissions', {
    assignmentId: reflection.id, studentId: students.carlo.id, text: 'Tests told me at once when my withdraw rule broke for a balance of exactly zero. Without them I would have found it much later.', link: '', fileId: null,
    submittedAt: when(1.5), late: false, attempts: 1, score: marked.score, feedback: 'A clear reflection. Next time show the test itself.', gradedAt: now, gradedBy: teacher.name,
    rubricMarks: { levels, comments: { [crit[1].id]: 'Good example; paste the test next time.' }, raw: marked.raw, total: marked.total, score: marked.score, at: now, by: teacher.name },
  });
  add('submissions', { assignmentId: reflection.id, studentId: students.bea.id, text: 'Automated tests are a safety net: I changed my deposit method and the tests showed nothing else broke.', link: '', fileId: null, submittedAt: when(1), late: false, attempts: 1, score: null, feedback: '', gradedAt: null });

  // ----- A quiz with shuffled choices, one question at a time, and a pool that gives 3 of 5 -----
  const poolId = randomUUID();
  const pooled = (prompt, good, ...wrong) => Q('single', prompt, 2, { pool: poolId, options: [opt(good, true), ...wrong.map((w) => opt(w))] });
  const quiz = add('assignments', {
    sectionId: sec.id, kind: 'quiz', typeId: typeId('short-quiz'), title: 'Quiz 2: Collections',
    instructions: 'Fifteen minutes, one attempt. Each student gets three of the five pool questions, and the choices come in a different order for everyone.',
    opensAt: `${addDays(today, -1)}T08:00`, dueAt: `${addDays(today, 6)}T23:59`, published: true, allowLate: false,
    quiz: { timeLimit: 15, attempts: 1, shuffle: false, showResults: 'after_close', shuffleChoices: true, oneAtATime: true, noBack: false, fullScreen: false, logLeaving: false, pools: [{ id: poolId, name: 'Collections basics', draw: 3 }] },
    questions: [
      Q('single', 'Which collection keeps its items in the order they were added and allows duplicates?', 2, { options: [opt('An array (list)', true), opt('A set'), opt('A map'), opt('None of these')] }),
      pooled('Which collection holds each value only once?', 'A set', 'An array', 'A stack', 'A queue'),
      pooled('Which collection looks up a value by its key?', 'A map', 'A set', 'An array', 'A queue'),
      pooled('What is the index of the first item of an array?', '0', '1', '-1', 'It depends on the size'),
      pooled('Which loop visits every item of a collection once?', 'for…of', 'while (true)', 'if…else', 'switch'),
      pooled('Adding an item that is already in a set…', 'changes nothing', 'adds it a second time', 'removes it', 'is an error'),
      Q('truefalse', 'A map can hold two entries with the same key.', 1, { answer: false }),
    ],
  });
  quiz.points = quizPoints(quiz.questions, quiz.quiz.pools);
  // One student has taken it: their own three pool questions, their own order of choices.
  const [first, p1, p2, , p4, , last] = quiz.questions;
  const order = [first.id, p2.id, p4.id, p1.id, last.id];
  const pick = (q) => q.options.find((o) => o.correct).id;
  const taken = when(0.4);
  scoreAttempt(quiz, add('attempts', {
    assignmentId: quiz.id, studentId: students.bea.id, startedAt: taken, deadline: taken, submittedAt: taken, manualScores: {}, feedback: {}, order, pooled: true,
    choiceOrder: Object.fromEntries(order.slice(0, 4).map((id) => { const q = quiz.questions.find((x) => x.id === id); return [id, q.options.map((o) => o.id).reverse()]; })),
    answers: { [first.id]: pick(first), [p2.id]: pick(p2), [p4.id]: p4.options[1].id, [p1.id]: pick(p1), [last.id]: false },
  }));

  // ----- Last term's class of the same teacher: content to copy into this term's class -----
  if (lastTerm) {
    const start = data.terms.find((t) => t.id === lastTerm.termId)?.startDate || addDays(today, -200);
    [['Week 1: Variables and types', 'Numbers, text and true/false values, and how to name them well.'], ['Week 2: Decisions and loops', 'if, else and the loops: doing something only when, or as long as, a condition holds.'], ['Week 3: Functions', 'Small named pieces of code that take inputs and give back a result.']]
      .forEach(([title, body], i) => add('lessons', { sectionId: lastTerm.id, title, body, link: '', order: i + 1, published: true }));
    add('resources', { sectionId: lastTerm.id, kind: 'link', url: 'https://developer.mozilla.org/en-US/docs/Learn/JavaScript/First_steps', category: 'link', title: 'Reading: first steps in programming', description: 'Background reading for weeks 1 to 3.', published: true, order: 1, createdBy: teacher.name });
    add('assignments', { sectionId: lastTerm.id, kind: 'task', typeId: typeId('task'), title: 'Exercise 1: A temperature converter', instructions: 'Write a program that converts Celsius to Fahrenheit and back.', opensAt: '', dueAt: `${addDays(start, 14)}T23:59`, points: 20, allowLate: true, inClass: false, published: true });
    const old = add('assignments', {
      sectionId: lastTerm.id, kind: 'quiz', typeId: typeId('short-quiz'), title: 'Quiz 1: Variables and loops', instructions: 'Ten minutes, one attempt.',
      opensAt: `${addDays(start, 20)}T08:00`, dueAt: `${addDays(start, 21)}T23:59`, published: true, allowLate: false,
      quiz: { timeLimit: 10, attempts: 1, shuffle: true, showResults: 'after_close', shuffleChoices: true, oneAtATime: false, noBack: false, fullScreen: false, logLeaving: false, pools: [] },
      questions: [
        Q('single', 'Which statement repeats code?', 1, { options: [opt('A loop', true), opt('A comment'), opt('A variable')] }),
        Q('truefalse', 'A variable can hold a different value later in the program.', 1, { answer: true }),
        Q('short', 'What keyword starts a decision?', 1, { answers: ['if'] }),
      ],
    });
    old.points = quizPoints(old.questions);
  }
}

// Quizzes and exams: question validation, attempts, automatic grading.
//
// Question types:
//   single    one correct option          (auto-graded)
//   multiple  every correct option, no wrong ones; partial credit = (right − wrong) / correct, never below 0
//   truefalse true or false               (auto-graded)
//   short     typed answer matching one of the accepted answers (case and spacing ignored)
//   essay     scored by the teacher
// Attempts: the server works out the deadline (time limit, capped by the closing time) from the quiz as
// it is now, so moving either also moves it for the students already inside. It refuses answers after
// the deadline; an attempt left open past it is submitted as it stands.
// The highest-scoring submitted attempt counts.
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { snapshotOf, cleanMarks } from './rubrics.js';
import { rubricPoints } from '../shared/rubric.js';
import { createExamIntegrity, registerExamIntegrityAdmin, drawOrder, drawChoiceOrder, drawCount, leaveLogOn } from './exam-integrity.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
export const QUESTION_TYPES = ['single', 'multiple', 'truefalse', 'short', 'essay'];
const round2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export function validateQuestions(list) {
  if (!Array.isArray(list) || !list.length) fail('Add at least one question.');
  if (list.length > 200) fail('A quiz can have at most 200 questions.');
  return list.map((q, i) => {
    const n = i + 1;
    const type = QUESTION_TYPES.includes(q.type) ? q.type : fail(`Question ${n}: pick a question type.`);
    const out = { id: q.id || randomUUID(), type, prompt: text(q.prompt, 5000), points: Number(q.points) };
    if (!out.prompt) fail(`Question ${n}: write the question.`);
    if (!(out.points > 0 && out.points <= 100)) fail(`Question ${n}: points must be between 0.5 and 100.`);
    if (type === 'single' || type === 'multiple') {
      out.options = (Array.isArray(q.options) ? q.options : []).map((o) => ({ id: o.id || randomUUID(), text: text(o.text, 1000), correct: Boolean(o.correct) })).filter((o) => o.text);
      if (out.options.length < 2) fail(`Question ${n}: give at least two choices.`);
      const correct = out.options.filter((o) => o.correct).length;
      if (!correct) fail(`Question ${n}: mark the correct answer.`);
      if (type === 'single' && correct > 1) fail(`Question ${n}: only one choice can be correct (use "Several answers" for more).`);
    }
    if (type === 'truefalse') {
      if (typeof q.answer !== 'boolean') fail(`Question ${n}: choose whether the answer is true or false.`);
      out.answer = q.answer;
    }
    if (type === 'short') {
      out.answers = [...new Set((Array.isArray(q.answers) ? q.answers : String(q.answers || '').split('\n')).map((a) => text(a, 200)).filter(Boolean))];
      if (!out.answers.length) fail(`Question ${n}: list at least one accepted answer.`);
    }
    if (q.explanation) out.explanation = text(q.explanation, 2000); // shown with the answer key (imported from Moodle's feedback)
    // An essay may carry a rubric (its own copy; LMS-PL-16): the teacher marks a level per criterion.
    if (type === 'essay' && q.rubric) out.rubric = snapshotOf(q.rubric);
    // A question may belong to a pool, from which each attempt draws some (LMS-PL-14; server/exam-integrity.js).
    if (typeof q.pool === 'string' && /^[\w-]{1,64}$/.test(q.pool)) out.pool = q.pool;
    return out;
  });
}

// What one attempt is worth: every question outside a pool, and for each pool what it draws
// (a pool's questions are all worth the same).
export function quizPoints(questions = [], pools = []) {
  const byId = new Map((pools || []).map((p) => [p.id, p]));
  let sum = questions.filter((q) => !byId.has(q.pool)).reduce((s, q) => s + q.points, 0);
  for (const p of byId.values()) sum += p.draw * (questions.find((q) => q.pool === p.id)?.points || 0);
  return round2(sum);
}

// The questions of one attempt, in its order: all of them, or the ones drawn for it.
export function questionsOf(quiz, attempt) {
  if (!attempt?.order) return quiz.questions;
  const byId = new Map(quiz.questions.map((q) => [q.id, q]));
  const drawn = attempt.order.map((id) => byId.get(id)).filter(Boolean);
  // Without pools the order is only a shuffle: questions added since still belong to the attempt.
  if (!attempt.pooled) for (const q of quiz.questions) if (!attempt.order.includes(q.id)) drawn.push(q);
  return drawn;
}

// What a student may see of a question while answering: no answer key.
// choiceOrder: this attempt's order of the choices (shuffled choices), as option ids.
export function questionForStudent(q, choiceOrder = null) {
  const out = { id: q.id, type: q.type, prompt: q.prompt, points: q.points };
  if (q.options) {
    const at = (o) => { const i = choiceOrder ? choiceOrder.indexOf(o.id) : -1; return i < 0 ? Infinity : i; };
    out.options = q.options.map((o) => ({ id: o.id, text: o.text }));
    if (choiceOrder) out.options = out.options.map((o, i) => [o, i]).sort((a, b) => at(a[0]) - at(b[0]) || a[1] - b[1]).map(([o]) => o);
  }
  if (q.rubric) out.rubric = q.rubric; // students see how an essay will be marked
  return out;
}

// Points for one answer, or null when a teacher must score it (essays).
export function autoScore(q, answer) {
  if (q.type === 'essay') return null;
  if (answer == null || answer === '') return 0;
  if (q.type === 'single') return q.options.find((o) => o.id === answer)?.correct ? q.points : 0;
  if (q.type === 'truefalse') return answer === q.answer ? q.points : 0;
  if (q.type === 'short') return q.answers.some((a) => norm(a) === norm(answer)) ? q.points : 0;
  if (q.type === 'multiple') {
    const chosen = new Set(Array.isArray(answer) ? answer : []);
    const correct = q.options.filter((o) => o.correct);
    const right = correct.filter((o) => chosen.has(o.id)).length;
    const wrong = q.options.filter((o) => !o.correct && chosen.has(o.id)).length;
    return round2(Math.max(0, (right - wrong) / correct.length) * q.points);
  }
  return 0;
}

function cleanAnswer(q, value) {
  if (q.type === 'multiple') return Array.isArray(value) ? value.filter((v) => q.options.some((o) => o.id === v)) : [];
  if (q.type === 'single') return q.options.some((o) => o.id === value) ? value : null;
  if (q.type === 'truefalse') return typeof value === 'boolean' ? value : null;
  return text(value, q.type === 'essay' ? 20000 : 500);
}

// Recomputes an attempt's score from automatic and teacher scores.
export function scoreAttempt(quiz, attempt) {
  let score = 0;
  let pending = 0;
  attempt.itemScores = {};
  for (const q of attempt.pooled ? questionsOf(quiz, attempt) : quiz.questions) {
    const manual = attempt.manualScores?.[q.id];
    const s = manual ?? autoScore(q, attempt.answers?.[q.id]);
    if (s == null) pending += 1;
    else score += s;
    attempt.itemScores[q.id] = s;
  }
  attempt.score = round2(score);
  attempt.needsGrading = pending;
  attempt.status = attempt.submittedAt ? (pending ? 'submitted' : 'graded') : 'in_progress';
  return attempt;
}

export function bestAttempt(attempts) {
  return attempts.filter((a) => a.submittedAt).sort((a, b) => b.score - a.score || a.submittedAt.localeCompare(b.submittedAt))[0] || null;
}

// When students may see correct answers and their per-question scores.
export function resultsVisible(quiz, nowLocal) {
  const show = quiz.quiz?.showResults || 'after_close';
  if (show === 'immediately') return true;
  if (show === 'after_close') return Boolean(quiz.dueAt && nowLocal > quiz.dueAt);
  return false;
}

export function registerQuizRoutes(route, ctx, { access, findAssignment, isOpen }) {
  const { db, nowLocal } = ctx;
  const nowMs = () => ctx.now().getTime();
  const data = () => db.data;
  // Answers sent just after the deadline still count (network delay); Settings → Learn & uploads.
  const graceMs = () => Math.min(300, Math.max(0, Number(data().settings.learn?.quizGraceSeconds ?? 30))) * 1000;
  const integrity = createExamIntegrity(ctx);
  registerExamIntegrityAdmin(route, ctx);
  const attemptsOf = (quizId, studentId) => data().attempts.filter((a) => a.assignmentId === quizId && (!studentId || a.studentId === studentId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  // When an open attempt ends: the time limit counted from its start, or the closing time if sooner
  // (a day after it started when the quiz has neither). Never before the attempt began.
  function deadlineOf(quiz, startedAt) {
    const start = new Date(startedAt).getTime();
    const ends = [];
    if (quiz.quiz.timeLimit) ends.push(start + quiz.quiz.timeLimit * 60000);
    if (quiz.dueAt) ends.push(new Date(`${quiz.dueAt}:00`).getTime());
    return new Date(Math.max(start, ends.length ? Math.min(...ends) : start + 24 * 3600000)).toISOString();
  }

  // Submit attempts whose time has run out (called before reading attempts).
  function closeExpired(quiz) {
    let changed = false;
    for (const a of attemptsOf(quiz.id)) {
      if (a.submittedAt) continue;
      a.deadline = deadlineOf(quiz, a.startedAt);
      if (nowMs() > new Date(a.deadline).getTime() + graceMs()) {
        a.submittedAt = a.deadline;
        a.autoSubmitted = true;
        scoreAttempt(quiz, a);
        changed = true;
      }
    }
    if (changed) db.save();
  }

  function studentAttemptView(quiz, a, showAnswers) {
    const out = { id: a.id, startedAt: a.startedAt, deadline: a.deadline, submittedAt: a.submittedAt, autoSubmitted: Boolean(a.autoSubmitted), status: a.status, answers: a.answers };
    if (a.leaveNotice || integrity.hasEvents(a.id)) out.pageLeaveRecorded = true; // the student can open what was recorded (GET /api/attempts/:id/page-leaves)
    if (a.submittedAt && a.status === 'graded') out.score = a.score;
    if (a.submittedAt && showAnswers) {
      out.score = a.score;
      out.itemScores = a.itemScores;
      out.feedback = a.feedback || {};
      out.rubricMarks = a.rubricMarks || {};
    }
    return out;
  }

  // A teacher's own quizzes in every section they teach (any term), to copy questions from (LMS-PL-18).
  route('GET', '/api/teacher/quizzes', 'teacher', ({ user }) => {
    const d = data();
    const mine = new Map(d.sections.filter((s) => s.teacherId === user.id && s.status !== 'cancelled').map((s) => [s.id, s]));
    return d.assignments.filter((x) => x.kind === 'quiz' && mine.has(x.sectionId)).map((x) => {
      const s = mine.get(x.sectionId);
      const course = d.courses.find((c) => c.id === s.courseId);
      return { id: x.id, title: x.title, sectionId: s.id, class: `${course?.code || '?'} ${s.name}`, term: d.terms.find((t) => t.id === s.termId)?.name || '', questionCount: x.questions?.length || 0, createdAt: x.createdAt };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, { module: 'assignments' });

  // Student: quiz overview, own attempts.
  route('GET', '/api/quizzes/:id', 'portal', ({ user, params }) => {
    const quiz = findAssignment(params.id);
    const a = access(user, quiz.sectionId);
    if (quiz.kind !== 'quiz') fail('Not a quiz.', 404);
    if (!a.teacher && !quiz.published) fail('Quiz not found.', 404);
    closeExpired(quiz);
    const base = { ...quiz, questions: undefined, questionCount: drawCount(quiz.questions, quiz.quiz), open: isOpen(quiz), serverNow: nowMs() };
    if (a.teacher) return { ...base, questions: quiz.questions, accessCode: integrity.codeOf(quiz.id), leaveLogAllowed: leaveLogOn(data().settings) };
    const mine = attemptsOf(quiz.id, user.id);
    const show = resultsVisible(quiz, nowLocal());
    const current = mine.find((x) => !x.submittedAt);
    const submitted = mine.filter((x) => x.submittedAt).length;
    // The answer key is sent only once the student cannot answer again: no attempts left, or the
    // quiz has closed, and never while one of their attempts is still open. Before that they see their
    // score and which answers were right, not the key (a blank first attempt would give away the second).
    const finished = !current && (!isOpen(quiz) || (quiz.quiz.attempts > 0 && submitted >= quiz.quiz.attempts));
    const best = bestAttempt(mine);
    // One question at a time with no going back: only the question the student is on is sent.
    const locked = Boolean(current && quiz.quiz.oneAtATime && quiz.quiz.noBack);
    const currentQs = current ? questionsOf(quiz, current) : [];
    const cursor = locked ? Math.min(current.cursor || 0, Math.max(0, currentQs.length - 1)) : 0;
    return {
      ...base,
      integrity: integrity.forStudent(quiz),
      resultsVisible: show,
      attempts: mine.map((x) => studentAttemptView(quiz, x, show)),
      best: best && (show || best.status === 'graded') ? best.score : null,
      attemptsLeft: quiz.quiz.attempts ? Math.max(0, quiz.quiz.attempts - mine.filter((x) => x.submittedAt).length) : null,
      current: current ? {
        ...studentAttemptView(quiz, current, false),
        questions: (locked ? currentQs.slice(cursor, cursor + 1) : currentQs).map((x) => questionForStudent(x, current.choiceOrder?.[x.id])),
        position: locked ? { index: cursor, total: currentQs.length } : null,
      } : null,
      // After results are released, the questions (of the attempt that counts) with the right answers, for review.
      review: show && submitted && finished ? questionsOf(quiz, best) : null,
      reviewAttemptId: best?.id || null,
      reviewLater: Boolean(show && submitted && !finished), // the key comes when attempts run out or the quiz closes
    };
  }, { module: 'assignments' });

  route('POST', '/api/quizzes/:id/start', 'student', ({ user, params, body }) => {
    const quiz = findAssignment(params.id);
    const a = access(user, quiz.sectionId);
    if (quiz.kind !== 'quiz' || !quiz.published) fail('Quiz not found.', 404);
    if (a.enrollment.status !== 'enrolled') fail('This class has ended.');
    closeExpired(quiz);
    const mine = attemptsOf(quiz.id, user.id);
    const open = mine.find((x) => !x.submittedAt);
    if (open) return { id: open.id };
    if (!isOpen(quiz)) fail(quiz.opensAt && nowLocal() < quiz.opensAt ? 'This quiz has not opened yet.' : 'This quiz is closed.');
    const done = mine.filter((x) => x.submittedAt).length;
    if (quiz.quiz.attempts && done >= quiz.quiz.attempts) fail('You have used all your attempts.');
    integrity.checkCode(quiz, user.id, body?.code);
    const order = drawOrder(quiz);
    const now = ctx.now();
    const deadline = deadlineOf(quiz, now.toISOString());
    // In the closing minute itself there is no time left: starting would only use up the attempt.
    if (new Date(deadline) <= now) fail('This quiz is closed.');
    const attempt = {
      id: randomUUID(), assignmentId: quiz.id, studentId: user.id, startedAt: now.toISOString(),
      deadline,
      submittedAt: null, answers: {}, manualScores: {}, feedback: {},
      order,
    };
    if (quiz.quiz.pools?.length) attempt.pooled = true; // only the drawn questions are asked and scored
    const choiceOrder = drawChoiceOrder(quiz, attempt.pooled ? order : null);
    if (choiceOrder) attempt.choiceOrder = choiceOrder;
    if (quiz.quiz.oneAtATime && quiz.quiz.noBack) attempt.cursor = 0;
    // The start page said so: only these attempts are logged, and the attempt keeps when the student
    // was told and under which approval.
    const notice = integrity.noticeFor(quiz);
    if (notice) Object.assign(attempt, { leaveLog: true, leaveNotice: notice });
    scoreAttempt(quiz, attempt);
    data().attempts.push(attempt);
    db.save();
    return { id: attempt.id };
  }, { module: 'assignments' });

  // Save answers as the student goes (and submit with { submit: true }).
  route('PUT', '/api/attempts/:id', 'student', ({ user, params, body }) => {
    const attempt = data().attempts.find((x) => x.id === params.id && x.studentId === user.id) || fail('Attempt not found.', 404);
    const quiz = findAssignment(attempt.assignmentId);
    access(user, quiz.sectionId);
    if (attempt.submittedAt) fail('This attempt has already been submitted.');
    attempt.deadline = deadlineOf(quiz, attempt.startedAt);
    const left = new Date(attempt.deadline).getTime() - nowMs();
    const late = nowMs() > new Date(attempt.deadline).getTime() + graceMs();
    const qs = questionsOf(quiz, attempt);
    // No going back: only the question the student is on can be answered; "next" moves on for good.
    const locked = Boolean(quiz.quiz.oneAtATime && quiz.quiz.noBack);
    const cursor = locked ? Math.min(attempt.cursor || 0, Math.max(0, qs.length - 1)) : 0;
    if (!late) {
      for (const q of locked ? qs.slice(cursor, cursor + 1) : qs) if (body.answers && q.id in body.answers) attempt.answers[q.id] = cleanAnswer(q, body.answers[q.id]);
      // "Next" names the question it leaves (at): a second click or a repeated request for a question
      // already left moves nothing, so no question is skipped unseen.
      const stale = body.at != null && Number(body.at) !== cursor;
      if (locked && body.next && !stale && cursor < qs.length - 1) attempt.cursor = cursor + 1;
    }
    // "Time is up" on the student's computer (timeUp) submits only when it is up here too: that clock may
    // be wrong, or the teacher may have given more time. The answers are saved and the page counts on.
    const tooEarly = body.timeUp && left > 2000;
    if ((body.submit && !tooEarly) || late) {
      attempt.submittedAt = late ? attempt.deadline : ctx.now().toISOString();
      attempt.autoSubmitted = late;
    }
    scoreAttempt(quiz, attempt);
    db.save();
    if (late) fail('Time is up. Your answers saved before the deadline were submitted.', 409);
    return { saved: true, submittedAt: attempt.submittedAt, deadline: attempt.deadline, serverNow: nowMs(), ...(locked ? { cursor: attempt.cursor || 0 } : {}) };
  }, { module: 'assignments' });

  // The student's browser reports leaving and returning to the quiz page (LMS-PL-14). Refused unless
  // the school has the log on and the teacher chose it for this quiz; the student was told on the start page.
  route('POST', '/api/attempts/:id/events', 'student', ({ user, params, body }) => {
    const attempt = data().attempts.find((x) => x.id === params.id && x.studentId === user.id) || fail('Attempt not found.', 404);
    const quiz = findAssignment(attempt.assignmentId);
    access(user, quiz.sectionId);
    return integrity.record(quiz, attempt, body.events);
  }, { module: 'assignments' });

  // The student's own record: what was recorded about leaving the page during their attempt, what they
  // were told before starting and how long it is kept.
  route('GET', '/api/attempts/:id/page-leaves', 'student', ({ user, params }) => {
    const attempt = data().attempts.find((x) => x.id === params.id && x.studentId === user.id) || fail('Attempt not found.', 404);
    const quiz = findAssignment(attempt.assignmentId);
    return { quiz: { id: quiz.id, title: quiz.title }, startedAt: attempt.startedAt, submittedAt: attempt.submittedAt, ...integrity.ownLog(attempt) };
  }, { module: 'assignments' });

  // For the quiz builder: may a quiz ask for the page-leave log (the school's switch)?
  route('GET', '/api/exam-integrity', 'teacher', () => ({ pageLeaveLog: leaveLogOn(data().settings) }), { module: 'assignments' });

  // The access code students type to start (the teacher gives it out in the room). Blank: no code.
  route('PUT', '/api/quizzes/:id/access-code', 'teacher', ({ user, params, body }) => {
    const quiz = findAssignment(params.id);
    access(user, quiz.sectionId);
    if (quiz.kind !== 'quiz') fail('Not a quiz.', 404);
    const code = integrity.setCode(quiz, body.code, user);
    db.save();
    return { accessCode: code };
  }, { module: 'assignments' });

  // Teacher: every student's best attempt, how each question went.
  route('GET', '/api/quizzes/:id/results', 'teacher', ({ user, params }) => {
    const quiz = findAssignment(params.id);
    const a = access(user, quiz.sectionId);
    closeExpired(quiz);
    const students = data().enrollments.filter((e) => e.sectionId === a.section.id && ['enrolled', 'completed'].includes(e.status)).map((e) => data().users.find((u) => u.id === e.studentId)).filter(Boolean);
    const logged = integrity.logging(quiz);
    const rows = students.map((s) => {
      const list = attemptsOf(quiz.id, s.id);
      const best = bestAttempt(list);
      return { student: { id: s.id, name: s.name, studentNo: s.studentNo || '' }, attempts: list.length, inProgress: list.some((x) => !x.submittedAt), best: best ? { id: best.id, score: best.score, needsGrading: best.needsGrading, submittedAt: best.submittedAt, autoSubmitted: best.autoSubmitted, ...(logged ? { left: integrity.leftCount(best.id) } : {}) } : null };
    }).sort((x, y) => x.student.name.localeCompare(y.student.name));
    const bests = rows.map((r) => r.best && data().attempts.find((x) => x.id === r.best.id)).filter(Boolean);
    const items = quiz.questions.map((q) => {
      const scored = bests.map((b) => b.itemScores?.[q.id]).filter((v) => v != null);
      return { id: q.id, prompt: q.prompt, type: q.type, points: q.points, answered: scored.length, average: scored.length ? round2(scored.reduce((s, v) => s + v, 0) / scored.length) : null, correctRate: scored.length ? Math.round((scored.filter((v) => v >= q.points).length / scored.length) * 100) : null };
    });
    const scores = bests.map((b) => b.score);
    return {
      quiz: { id: quiz.id, title: quiz.title, points: quiz.points, sectionId: quiz.sectionId, logLeaving: logged },
      rows,
      items,
      summary: { submitted: scores.length, average: scores.length ? round2(scores.reduce((s, v) => s + v, 0) / scores.length) : null, highest: scores.length ? Math.max(...scores) : null, lowest: scores.length ? Math.min(...scores) : null, toGrade: bests.filter((b) => b.needsGrading).length },
    };
  }, { module: 'assignments' });

  // Teacher: one attempt with answers and the key, to score essays or adjust.
  route('GET', '/api/attempts/:id', 'teacher', ({ user, params, ip, agent }) => {
    const attempt = data().attempts.find((x) => x.id === params.id) || fail('Attempt not found.', 404);
    const quiz = findAssignment(attempt.assignmentId);
    access(user, quiz.sectionId);
    const st = data().users.find((u) => u.id === attempt.studentId);
    const leaveLog = integrity.logFor(quiz, attempt);
    // Reading a student's page-leave log leaves an entry in the audit trail (the school can say who looked).
    if (leaveLog.events.length) ctx.audit?.({ kind: 'data', system: 'learn', action: 'Opened a student\'s exam page-leave log', actor: user, target: st || null, ip, agent, detail: `${quiz.title}: ${leaveLog.events.length} entr${leaveLog.events.length === 1 ? 'y' : 'ies'} of the attempt started ${attempt.startedAt}`.slice(0, 400) });
    return { attempt, quiz: { id: quiz.id, title: quiz.title, points: quiz.points, questions: questionsOf(quiz, attempt), pooled: Boolean(attempt.pooled) }, student: { id: st?.id, name: st?.name, studentNo: st?.studentNo }, leaveLog };
  }, { module: 'assignments' });

  route('POST', '/api/attempts/:id/grade', 'teacher', ({ user, params, body }) => {
    const attempt = data().attempts.find((x) => x.id === params.id) || fail('Attempt not found.', 404);
    const quiz = findAssignment(attempt.assignmentId);
    access(user, quiz.sectionId);
    if (!attempt.submittedAt) fail('The student has not submitted this attempt yet.');
    for (const q of questionsOf(quiz, attempt)) {
      // An essay with a rubric: the levels chosen give the score (stretched to the question's points).
      const marked = q.rubric ? body.rubric?.[q.id] : undefined;
      if (marked !== undefined) {
        const marks = cleanMarks(q.rubric, marked);
        const { raw, total, complete, score } = rubricPoints(q.rubric, marks.levels, q.points, true);
        if (!complete) fail(`Choose a level for every criterion of "${q.prompt.slice(0, 40)}".`);
        attempt.manualScores[q.id] = score;
        attempt.rubricMarks = { ...(attempt.rubricMarks || {}), [q.id]: { ...marks, raw, total, score } };
        if (body.feedback?.[q.id] !== undefined) attempt.feedback[q.id] = text(body.feedback[q.id], 2000);
        continue;
      }
      const v = body.scores?.[q.id];
      if (v === undefined) continue;
      if (attempt.rubricMarks?.[q.id] && Number(v) !== attempt.rubricMarks[q.id].score) delete attempt.rubricMarks[q.id]; // scored by hand instead
      if (v === '' || v === null) delete attempt.manualScores[q.id];
      else {
        const n = Number(v);
        if (!(n >= 0 && n <= q.points)) fail(`Scores for "${q.prompt.slice(0, 40)}" must be between 0 and ${q.points}.`);
        attempt.manualScores[q.id] = n;
      }
      if (body.feedback?.[q.id] !== undefined) attempt.feedback[q.id] = text(body.feedback[q.id], 2000);
    }
    attempt.gradedBy = user.name;
    scoreAttempt(quiz, attempt);
    db.save();
    return { score: attempt.score, needsGrading: attempt.needsGrading };
  }, { module: 'assignments' });

  return { attemptsOf, closeExpired, integrity };
}

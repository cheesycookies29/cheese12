// Exam integrity options (LMS-PL-14), the honest version. A web page cannot stop a phone or a computer
// from opening other applications, so ATLAS does not claim to lock anything down. A teacher chooses,
// per quiz, from options that each do one plain thing:
//
//   shuffleChoices  the choices of each question come in a different order for each attempt
//   oneAtATime      one question on the screen; with noBack, the server never sends an earlier question again
//   pools           some questions belong to a pool; each attempt draws N of them
//   fullScreen      the browser is asked for full screen when the attempt starts (the student can leave it)
//   access code     the attempt starts only with a code the teacher gives out in the room (kept apart from the quiz, never sent to students)
//   logLeaving      the times the student left the page (another tab or window, full screen ended) are kept
//                   and shown to the teacher on the attempt
//
// logLeaving records how students behave, so it is OFF for the whole school until an administrator
// switches it on with the Data Protection Officer's approval reference (Admin panel → Settings & branding →
// Exam integrity; who switched it on, when and under which reference are kept). When it is on for a quiz,
// the student is told on the start page before starting. The log is kept for a set number of days.
import { randomUUID, randomInt, timingSafeEqual, createHash } from 'node:crypto';
import { HttpError, text } from './util.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
export const DEFAULT_EXAM_INTEGRITY = { pageLeaveLog: false, dpoReference: '', dpoName: '', retentionDays: 180, switchedOnBy: '', switchedOnAt: '', switchedOffBy: '', switchedOffAt: '' };
export const examIntegrity = (settings) => ({ ...DEFAULT_EXAM_INTEGRITY, ...(settings?.examIntegrity || {}) });
export const leaveLogOn = (settings) => examIntegrity(settings).pageLeaveLog === true;

export const EVENT_TYPES = ['hidden', 'visible', 'blur', 'focus', 'fullscreen-exit', 'fullscreen-enter'];
const MAX_EVENTS_PER_ATTEMPT = 300;
const CODE_TRIES = 8; // wrong access codes allowed ...
const CODE_WINDOW_MS = 10 * 60000; // ... within this long, for one student and one quiz
const DAY_MS = 86400000;
export const retentionDaysOf = (settings) => Math.min(730, Math.max(30, Number(examIntegrity(settings).retentionDays) || 180));

// Removes page-leave events older than the school's retention, those of quizzes that no longer exist
// and those of accounts that were removed; also the access codes of removed quizzes and the counts of
// wrong codes that have run out. Runs once a day (and whenever the log is used), so a quiet school's
// log still ends on time. True when something was removed.
export function pruneExamEvents(data, nowMs) {
  const keep = retentionDaysOf(data.settings) * DAY_MS;
  const live = new Set(data.assignments.map((x) => x.id));
  const people = new Set(data.users.map((u) => u.id));
  const events = data.examEvents.filter((e) => live.has(e.assignmentId) && people.has(e.studentId) && nowMs - new Date(e.at).getTime() <= keep);
  const access = data.examAccess.filter((x) => live.has(x.id));
  const tries = (data.examCodeTries || []).map((t) => ({ ...t, at: (t.at || []).filter((ms) => nowMs - ms < CODE_WINDOW_MS) })).filter((t) => t.at.length && live.has(t.quizId));
  const changed = events.length !== data.examEvents.length || access.length !== data.examAccess.length || tries.length !== (data.examCodeTries || []).length;
  if (events.length !== data.examEvents.length) data.examEvents = events;
  if (access.length !== data.examAccess.length) data.examAccess = access;
  if (tries.length !== (data.examCodeTries || []).length) data.examCodeTries = tries;
  return changed;
}
const CODE_RE = /^[A-Za-z0-9-]{4,32}$/;

// A fair shuffle (Fisher–Yates) with the system's random numbers.
export function shuffled(list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The integrity part of a quiz's settings, from what the teacher sent. Checks the pools against the
// questions (and removes a question's pool when that pool is gone).
export function integrityOptions(q = {}, questions = [], settings = {}) {
  const out = {
    shuffleChoices: Boolean(q.shuffleChoices),
    oneAtATime: Boolean(q.oneAtATime),
    noBack: Boolean(q.oneAtATime) && Boolean(q.noBack),
    fullScreen: Boolean(q.fullScreen),
    // Kept only while the school has the log switched on (with the DPO's approval).
    logLeaving: Boolean(q.logLeaving) && leaveLogOn(settings),
    pools: [],
  };
  const list = Array.isArray(q.pools) ? q.pools : [];
  if (list.length > 20) fail('A quiz can have at most 20 question pools.');
  const ids = new Set();
  for (const p of list) {
    if (!p || typeof p !== 'object') fail('A question pool is not in the expected form.');
    const id = typeof p.id === 'string' && /^[\w-]{1,64}$/.test(p.id) ? p.id : null;
    if (!id || ids.has(id)) continue; // no id, or the same pool twice: nothing can belong to it
    const members = questions.filter((x) => x.pool === id);
    if (!members.length) continue; // an empty pool is dropped
    const name = text(p.name, 80) || `Pool ${out.pools.length + 1}`;
    const draw = Number(p.draw);
    if (!Number.isInteger(draw) || draw < 1) fail(`${name}: say how many questions each student gets (1 or more).`);
    if (draw > members.length) fail(`${name}: it has ${members.length} question${members.length === 1 ? '' : 's'}, so it cannot give ${draw}.`);
    // Every student's quiz must be worth the same, whichever questions they draw.
    if (members.some((m) => m.points !== members[0].points)) fail(`${name}: give every question in a pool the same points, so every student's quiz is worth the same.`);
    ids.add(id);
    out.pools.push({ id, name, draw });
  }
  for (const x of questions) if (x.pool && !ids.has(x.pool)) delete x.pool;
  return out;
}

// How many questions one attempt has (a pool counts for what it draws).
export function drawCount(questions = [], quiz = {}) {
  const pools = new Map((quiz?.pools || []).map((p) => [p.id, p]));
  if (!pools.size) return questions.length;
  return questions.filter((x) => !pools.has(x.pool)).length + [...pools.values()].reduce((s, p) => s + p.draw, 0);
}

// The questions of a new attempt, in order: each pool gives `draw` of its questions (where its first
// question stands); then the whole list is shuffled when the quiz says so. null: every question, in the quiz's order.
export function drawOrder(quiz) {
  const pools = new Map((quiz.quiz?.pools || []).map((p) => [p.id, p]));
  if (!pools.size) return quiz.quiz?.shuffle ? shuffled(quiz.questions.map((q) => q.id)) : null;
  const ids = [];
  const done = new Set();
  for (const q of quiz.questions) {
    const pool = pools.get(q.pool);
    if (!pool) ids.push(q.id);
    else if (!done.has(pool.id)) {
      done.add(pool.id);
      ids.push(...shuffled(quiz.questions.filter((x) => x.pool === pool.id).map((x) => x.id)).slice(0, pool.draw));
    }
  }
  return quiz.quiz.shuffle ? shuffled(ids) : ids;
}

// The order of each question's choices for a new attempt (null: as the teacher wrote them).
export function drawChoiceOrder(quiz, order) {
  if (!quiz.quiz?.shuffleChoices) return null;
  const drawn = order ? new Set(order) : null;
  return Object.fromEntries(quiz.questions.filter((q) => q.options && (!drawn || drawn.has(q.id))).map((q) => [q.id, shuffled(q.options.map((o) => o.id))]));
}

const sameCode = (a, b) => {
  const h = (s) => createHash('sha256').update(String(s).trim().toUpperCase()).digest();
  return timingSafeEqual(h(a), h(b));
};

export function createExamIntegrity(ctx) {
  const { db } = ctx;
  const data = () => db.data;
  const nowMs = () => ctx.now().getTime();
  // Wrong access codes, per student and quiz, are kept in the data (examCodeTries), so restarting the
  // server does not give a student a fresh run of guesses.
  const triesOf = (studentId, quizId) => {
    if (!Array.isArray(data().examCodeTries)) data().examCodeTries = [];
    return data().examCodeTries.find((t) => t.studentId === studentId && t.quizId === quizId) || null;
  };

  const codeOf = (quizId) => data().examAccess.find((x) => x.id === quizId)?.code || '';
  // Events older than the school's retention, and those of quizzes that no longer exist, are removed.
  const prune = () => pruneExamEvents(data(), nowMs());
  const logging = (quiz) => Boolean(quiz.quiz?.logLeaving) && leaveLogOn(data().settings);
  // Once a day, whether or not anyone opens a quiz: the retention period is kept on a quiet system too.
  const daily = () => {
    try {
      if (prune()) db.save();
    } catch {
      // the next run tries again
    }
  };
  setTimeout(daily, 60000).unref?.();
  setInterval(daily, DAY_MS).unref?.();
  // The events of one attempt in order, how often the student left and for how long.
  function summaryOf(attempt) {
    const events = data().examEvents.filter((e) => e.attemptId === attempt.id).sort((a, b) => a.at.localeCompare(b.at)).map((e) => ({ type: e.type, at: e.at }));
    let left = 0;
    let awayMs = 0;
    let since = null;
    for (const e of events) {
      if (e.type === 'hidden' || e.type === 'blur') {
        if (since == null) {
          since = new Date(e.at).getTime();
          left += 1;
        }
      } else if ((e.type === 'visible' || e.type === 'focus') && since != null) {
        awayMs += new Date(e.at).getTime() - since;
        since = null;
      }
    }
    if (since != null) awayMs += new Date(attempt.submittedAt || ctx.now()).getTime() - since;
    return { events, left, awaySeconds: Math.max(0, Math.round(awayMs / 1000)), fullScreenExits: events.filter((e) => e.type === 'fullscreen-exit').length };
  }

  return {
    codeOf,
    logging,
    prune,
    // Kept on a new attempt when the start page told the student that leaving the page is recorded:
    // when, and under which approval. Only attempts that carry it are ever logged.
    noticeFor(quiz) {
      if (!logging(quiz)) return null;
      const s = examIntegrity(data().settings);
      return { at: ctx.now().toISOString(), reference: s.dpoReference, dpoName: s.dpoName, retentionDays: retentionDaysOf(data().settings) };
    },
    // What a student is told about a quiz before starting (never the code itself).
    forStudent: (quiz) => ({
      shuffleChoices: Boolean(quiz.quiz?.shuffleChoices), oneAtATime: Boolean(quiz.quiz?.oneAtATime), noBack: Boolean(quiz.quiz?.oneAtATime && quiz.quiz?.noBack),
      fullScreen: Boolean(quiz.quiz?.fullScreen), accessCode: Boolean(codeOf(quiz.id)), logLeaving: logging(quiz), pools: (quiz.quiz?.pools || []).length > 0,
      ...(logging(quiz) ? { retentionDays: retentionDaysOf(data().settings) } : {}),
    }),
    setCode(quiz, raw, user) {
      const code = String(raw ?? '').trim();
      data().examAccess = data().examAccess.filter((x) => x.id !== quiz.id);
      if (code) {
        if (!CODE_RE.test(code)) fail('An access code is 4 to 32 letters, digits or dashes.');
        data().examAccess.push({ id: quiz.id, code, setBy: user.name, setAt: ctx.now().toISOString(), ...(quiz.demo ? { demo: true } : {}) });
      }
      return code;
    },
    // Refuses a start without the right code; a run of wrong codes has to wait.
    checkCode(quiz, studentId, given) {
      const code = codeOf(quiz.id);
      if (!code) return;
      const kept = triesOf(studentId, quiz.id);
      const recent = (kept?.at || []).filter((t) => nowMs() - t < CODE_WINDOW_MS);
      if (recent.length >= CODE_TRIES) fail('Too many wrong access codes. Wait a few minutes, then ask your teacher for the code.', 429);
      if (typeof given !== 'string' || !given.trim()) fail('This quiz needs an access code. Your teacher gives it when the quiz starts.', 403);
      if (!sameCode(given, code)) {
        if (kept) kept.at = [...recent, nowMs()];
        else data().examCodeTries.push({ id: randomUUID(), studentId, quizId: quiz.id, at: [nowMs()], ...(quiz.demo ? { demo: true } : {}) });
        db.save(); // before the refusal: the count outlives a restart
        fail('That access code is not right. Check it with your teacher.', 403);
      }
      if (kept) data().examCodeTries = data().examCodeTries.filter((t) => t !== kept);
    },
    // A student's page-leave events for their own attempt in progress. Refused unless the school has the
    // log switched on and the teacher chose it for this quiz.
    record(quiz, attempt, events) {
      if (!leaveLogOn(data().settings)) fail('Leaving the page is not recorded at this school.', 403);
      if (!quiz.quiz?.logLeaving) fail('Leaving the page is not recorded for this quiz.', 403);
      if (attempt.submittedAt) return { recorded: 0 };
      // Only attempts started while the log was on: that student was told on the start page.
      if (!attempt.leaveLog && !attempt.leaveNotice) return { recorded: 0 };
      const list = (Array.isArray(events) ? events : []).slice(0, 20);
      const have = data().examEvents.filter((e) => e.attemptId === attempt.id).length;
      let recorded = 0;
      for (const e of list) {
        if (have + recorded >= MAX_EVENTS_PER_ATTEMPT) break;
        if (!EVENT_TYPES.includes(e?.type)) fail('Unknown kind of event.');
        // The server's time: the student's own clock is not evidence.
        data().examEvents.push({ id: randomUUID(), attemptId: attempt.id, assignmentId: quiz.id, studentId: attempt.studentId, type: e.type, at: ctx.now().toISOString(), ...(quiz.demo ? { demo: true } : {}) });
        recorded += 1;
      }
      prune();
      if (recorded) db.save();
      return { recorded };
    },
    // For the teacher, on the attempt. While the school has the log switched off, nothing recorded
    // earlier is shown to teachers (it waits for its deletion or for the retention period to end).
    logFor(quiz, attempt) {
      if (prune()) db.save();
      if (!leaveLogOn(data().settings)) return { on: false, schoolOff: true, events: [], left: 0, awaySeconds: 0, fullScreenExits: 0 };
      // on: recorded for this quiz now; events may also be there from when it was on.
      return { on: logging(quiz), notice: attempt.leaveNotice || null, ...summaryOf(attempt) };
    },
    // For the student, about their own attempt: everything recorded about it, whatever the switch says
    // now (it is their own data), with what they were told and how long it is kept.
    ownLog(attempt) {
      if (prune()) db.save();
      const s = examIntegrity(data().settings);
      return { recorded: Boolean(attempt.leaveLog || attempt.leaveNotice), notice: attempt.leaveNotice || null, retentionDays: retentionDaysOf(data().settings), dpoName: attempt.leaveNotice?.dpoName || s.dpoName || '', ...summaryOf(attempt) };
    },
    hasEvents: (attemptId) => data().examEvents.some((e) => e.attemptId === attemptId),
    leftCount: (attemptId) => (!leaveLogOn(data().settings) ? 0 : data().examEvents.filter((e) => e.attemptId === attemptId && (e.type === 'hidden' || e.type === 'blur' || e.type === 'fullscreen-exit')).length),
  };
}

// ----- The school's switch (Admin panel → Settings & branding → Exam integrity) -----
export function registerExamIntegrityAdmin(route, ctx) {
  const { db } = ctx;
  const data = () => db.data;
  // keptUntil: the day the newest entry reaches the end of the retention period (nothing kept: '').
  const keptUntil = () => {
    const newest = data().examEvents.reduce((m, e) => (e.at > m ? e.at : m), '');
    return newest ? new Date(new Date(newest).getTime() + retentionDaysOf(data().settings) * DAY_MS).toISOString() : '';
  };
  const view = () => ({ ...examIntegrity(data().settings), events: data().examEvents.length, keptUntil: keptUntil(), quizzes: data().assignments.filter((x) => x.kind === 'quiz' && x.quiz?.logLeaving).length });
  route('GET', '/api/admin/exam-integrity', 'admin:settings.edit', () => view());
  route('PUT', '/api/admin/exam-integrity', 'admin:settings.edit', ({ user, body, ip, agent }) => {
    const was = examIntegrity(data().settings);
    const next = { ...was };
    const on = 'pageLeaveLog' in body ? Boolean(body.pageLeaveLog) : was.pageLeaveLog;
    if ('retentionDays' in body) {
      const days = Number(body.retentionDays);
      if (!Number.isInteger(days) || days < 30 || days > 730) fail('Keep the log for 30 to 730 days.');
      next.retentionDays = days;
    }
    if (on) {
      const ref = 'dpoReference' in body ? text(body.dpoReference, 120) : was.dpoReference;
      const name = 'dpoName' in body ? text(body.dpoName, 120) : was.dpoName;
      // A real reference and a real name: one or two letters are not an approval. Checked when the log is
      // switched on and whenever either is typed again.
      if (!was.pageLeaveLog || 'dpoReference' in body || 'dpoName' in body) {
        if (ref.length < 6) fail('Type the reference of the Data Protection Officer\'s approval (a memo or approval number, at least 6 characters). The log cannot be switched on without it.');
        if (name.length < 5) fail('Type the full name of the Data Protection Officer who approved it (at least 5 characters).');
      }
      Object.assign(next, { dpoReference: ref, dpoName: name });
      if (!was.pageLeaveLog) Object.assign(next, { pageLeaveLog: true, switchedOnBy: user.name, switchedOnById: user.id, switchedOnAt: ctx.now().toISOString(), switchedOnReference: ref, switchedOnDpoName: name, switchedOffBy: '', switchedOffAt: '' });
    } else if (was.pageLeaveLog) {
      Object.assign(next, { pageLeaveLog: false, switchedOffBy: user.name, switchedOffAt: ctx.now().toISOString() });
    }
    data().settings.examIntegrity = next;
    pruneExamEvents(data(), ctx.now().getTime()); // a shorter period, or a log switched off: what is past its time goes now
    let deleted = 0;
    if (body.deleteLogs) {
      if (next.pageLeaveLog) fail('Switch the log off before deleting what it recorded.');
      deleted = data().examEvents.length;
      data().examEvents = [];
    }
    db.save();
    const record = (action, detail) => ctx.audit?.({ kind: 'settings', system: 'admin', action, actor: user, ip, agent, detail });
    if (next.pageLeaveLog && !was.pageLeaveLog) record('Switched on the exam page-leave log', `DPO approval ${next.dpoReference} · Data Protection Officer: ${next.dpoName} · switched on by ${user.name} · kept ${next.retentionDays} days`);
    else if (!next.pageLeaveLog && was.pageLeaveLog) record('Switched off the exam page-leave log', deleted ? 'What it recorded was deleted' : `${data().examEvents.length} recorded entr${data().examEvents.length === 1 ? 'y' : 'ies'} kept, hidden from teachers, until deleted or ${retentionDaysOf(data().settings)} days old`);
    else if (JSON.stringify(next) !== JSON.stringify(was)) record('Changed the exam page-leave log settings', `DPO approval ${next.dpoReference || '—'} · Data Protection Officer: ${next.dpoName || '—'} · kept ${next.retentionDays} days`);
    if (deleted) record('Deleted the exam page-leave logs', `${deleted} event${deleted === 1 ? '' : 's'}`);
    return view();
  }, { audit: false });
}

// The grading policy of ATLAS Learn (LMS-PL-10): fixed school-wide activity types and weights (the
// default), or teachers set their class's types and weights within the school's limits
// (shared/grading-policy.js).
//
// - A term keeps the policy in force on its first day of classes: the first time anything reads a
//   started term's policy, and before any change to the policy or the school's activity types, a
//   copy (types, weights and limits) is kept for it in db.data.gradePolicyTerms. Later changes apply
//   to terms that have not started. An administrator may re-apply the current policy to a running
//   term, with a reason, while none of its grade sheets is submitted (kept in the term's history).
// - A class's own types and weights (class mode) are in db.data.classGrading, with every change
//   (who, when, from what to what, how many scores were already recorded, and why). They lock once
//   a final grade is given in Learn or the grade sheet is submitted (approved, posted); a change
//   after scores are recorded needs a reason, tells the students, and shows on the grade sheet the
//   dean approves.
// - standing() in server/classroom.js reads effectiveTypes(); the grade sheet (server/academic.js)
//   shows weightsSummary().
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { userCan } from '../shared/roles.js';
import { t } from './validate.js';
import { mergePolicy, checkClassTypes, describeLimits, limitOf, POLICY_MODES } from '../shared/grading-policy.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const IN_CLASS = ['enrolled', 'completed'];
const LOCKING = ['submitted', 'approved', 'posted'];
const round1 = (n) => Math.round(n * 10) / 10;

// A term's classes have started (its policy is then kept as it is).
const started = (term, today) => Boolean(term && (term.startDate || term.enrollStart) && (term.startDate || term.enrollStart) <= today);
const policyCopy = (data) => {
  const p = mergePolicy(data.gradingPolicy);
  return { mode: p.mode, limits: structuredClone(p.limits), allowFree: p.allowFree, freeMin: p.freeMin, freeMax: p.freeMax, maxTypes: p.maxTypes, types: structuredClone(data.activityTypes) };
};

// The policy of a term: its kept copy once its classes have started (made now if it has none yet),
// else the school's current policy.
export function termPolicy(data, termId, today) {
  const kept = (data.gradePolicyTerms || []).find((s) => s.termId === termId);
  if (kept) return kept;
  const term = data.terms.find((x) => x.id === termId);
  if (!started(term, today)) return { termId, frozenAt: null, frozenOn: null, ...policyCopy(data) };
  const snap = { id: randomUUID(), termId, frozenAt: new Date().toISOString(), frozenOn: term.startDate && term.startDate <= today ? term.startDate : today, by: 'ATLAS (first day of classes)', ...policyCopy(data), history: [] };
  if (term.demo) snap.demo = true;
  (data.gradePolicyTerms ||= []).push(snap);
  return snap;
}

// Activity types saved under Activity types & grading must keep fitting a policy that lets teachers
// set weights: the school's weights are every class's weights until its teacher sets its own.
export function schoolTypesFit(policy, types) {
  const p = mergePolicy(policy);
  if (p.mode !== 'class') return;
  const active = types.filter((x) => x.active !== false);
  for (const x of active) {
    const l = limitOf(p, x.id);
    if (x.weight < l.min || x.weight > l.max) fail(`${x.name}: ${x.weight}% is outside the range the grading policy allows (${l.min}–${l.max}%). Change the range below first.`);
  }
  for (const [id, l] of Object.entries(p.limits)) {
    if (l.required && !active.some((x) => x.id === id)) fail('A type the grading policy requires cannot be switched off or removed. Change the policy below first.');
  }
  if (active.length > p.maxTypes) fail(`The grading policy allows at most ${p.maxTypes} types in a class: allow more below first.`);
}

// Before the policy or the school's types change: every started term keeps the policy it has.
export function freezeStartedTerms(data, today) {
  for (const term of data.terms) termPolicy(data, term.id, today);
}

const classRecord = (data, sectionId) => (data.classGrading || []).find((r) => r.sectionId === sectionId) || null;

// The activity types and weights a class's grades are worked out with.
export function effectiveTypes(data, sectionId, today) {
  const s = data.sections.find((x) => x.id === sectionId);
  if (!s) return data.activityTypes;
  const pol = termPolicy(data, s.termId, today);
  if (pol.mode === 'class') {
    const rec = classRecord(data, sectionId);
    if (rec?.types?.length) return rec.types.map((x) => ({ id: x.id, name: x.name, weight: x.weight, active: true, own: Boolean(x.own) }));
  }
  return pol.types;
}

// Why a class's weights cannot change now ('' when they can).
export function classLock(data, section) {
  const sheet = (data.gradeSheets || []).find((g) => g.sectionId === section.id);
  if (sheet && LOCKING.includes(sheet.status)) return sheet.status === 'posted' ? 'The grade sheet is posted: the weights it was graded with stay as they are.' : `The grade sheet is ${sheet.status}: the weights are locked unless it is returned to you.`;
  if (data.enrollments.some((e) => e.sectionId === section.id && e.status === 'completed')) return 'Final grades are given in this class: the weights are locked. They can change only if every final grade is removed first.';
  return '';
}

// Scores recorded so far in a class (scored work and submitted quiz attempts).
function scoresIn(data, sectionId) {
  const ids = new Set(data.assignments.filter((x) => x.sectionId === sectionId).map((x) => x.id));
  return data.submissions.filter((s) => ids.has(s.assignmentId) && s.score != null).length + data.attempts.filter((a) => ids.has(a.assignmentId) && a.submittedAt).length;
}

const summary = (types) => (types || []).filter((x) => x.active !== false).map((x) => `${x.name} ${x.weight}%`).join(', ') || 'every point counts the same';

// For the grade sheet: what the grades were worked out with, and any change made after scores were in.
export function weightsSummary(data, sectionId, today) {
  const s = data.sections.find((x) => x.id === sectionId);
  if (!s) return null;
  const pol = termPolicy(data, s.termId, today);
  const rec = classRecord(data, sectionId);
  const own = pol.mode === 'class' && rec?.types?.length;
  const types = effectiveTypes(data, sectionId, today).filter((x) => x.active !== false && Number(x.weight) > 0).map((x) => ({ name: x.name, weight: x.weight, own: Boolean(x.own) }));
  return {
    mode: pol.mode, source: own ? 'class' : 'school', types, frozenOn: pol.frozenOn || null,
    setBy: own ? rec.setBy : '', setAt: own ? rec.setAt : null,
    changedAfterScores: (rec?.history || []).filter((h) => h.scoresBefore > 0).map((h) => ({ at: h.at, by: h.by, from: h.from, to: h.to, reason: h.reason, scores: h.scoresBefore })),
  };
}

// The school's types as a teacher may pick them, with their limits.
const pickable = (pol) => pol.types.filter((x) => x.active !== false).map((x) => ({ id: x.id, name: x.name, weight: x.weight, ...limitOf(pol, x.id) }));
const policyView = (pol) => ({
  mode: pol.mode, modeLabel: POLICY_MODES[pol.mode], describe: describeLimits(pol, pol.types), frozenOn: pol.frozenOn || null,
  allowFree: pol.allowFree, freeMin: pol.freeMin, freeMax: pol.freeMax, maxTypes: pol.maxTypes, schoolTypes: pickable(pol),
});

export function registerLearnGradingRoutes(route, ctx, { resultFor }) {
  const { db } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const today = () => ctx.today();
  const iso = () => new Date().toISOString();
  const findSection = (id) => data().sections.find((s) => s.id === id && s.status !== 'cancelled') || fail('Class not found.', 404);
  const label = (s) => `${data().courses.find((c) => c.id === s.courseId)?.code || '?'} ${s.name}`;
  // The teacher of the class, or a student who is (or was) in it.
  function reach(user, sectionId) {
    const section = findSection(sectionId);
    if (user.role === 'teacher') {
      if (section.teacherId !== user.id) fail('Class not found.', 404);
      return { section, teacher: true };
    }
    if (user.role !== 'student' || !data().enrollments.some((e) => e.studentId === user.id && e.sectionId === section.id && IN_CLASS.includes(e.status))) fail('You are not enrolled in this class.', 404);
    return { section, teacher: false };
  }

  // ----- A class's weights: the teacher sets them (class mode), the class sees them -----
  route('GET', '/api/classes/:id/grading', 'portal', ({ user, params }) => {
    const a = reach(user, params.id);
    const d = data();
    const pol = termPolicy(d, a.section.termId, today());
    const rec = classRecord(d, a.section.id);
    const types = effectiveTypes(d, a.section.id, today());
    const out = {
      policy: policyView(pol), source: pol.mode === 'class' && rec?.types?.length ? 'class' : 'school',
      types: types.filter((x) => x.active !== false || d.assignments.some((y) => y.sectionId === a.section.id && y.typeId === x.id)).map((x) => ({ id: x.id, name: x.name, weight: Number(x.weight) || 0, own: Boolean(x.own) })),
    };
    out.weighted = out.types.some((x) => x.weight > 0);
    if (a.teacher) {
      const lock = classLock(d, a.section);
      Object.assign(out, {
        lock, canEdit: pol.mode === 'class' && !lock, scores: scoresIn(d, a.section.id), setBy: rec?.types?.length ? rec.setBy : '', setAt: rec?.types?.length ? rec.setAt : null,
        used: Object.fromEntries(types.map((x) => [x.id, d.assignments.filter((y) => y.sectionId === a.section.id && y.typeId === x.id).length])),
        history: (rec?.history || []).slice().reverse(),
      });
    } else {
      // The student's own percentage in each type so far (scored work only).
      const by = {};
      for (const x of d.assignments.filter((y) => y.sectionId === a.section.id && y.published)) {
        const r = resultFor(x, user.id);
        if (r.score == null) continue;
        const id = types.some((y) => y.id === x.typeId) ? x.typeId : types[0]?.id;
        by[id] ||= { earned: 0, possible: 0, count: 0 };
        by[id].earned += r.score;
        by[id].possible += x.points;
        by[id].count += 1;
      }
      out.mine = Object.fromEntries(Object.entries(by).map(([id, v]) => [id, { percent: v.possible ? round1((v.earned / v.possible) * 100) : null, count: v.count }]));
    }
    return out;
  }, { module: 'grades' });

  route('PUT', '/api/classes/:id/grading', 'teacher', ({ user, params, body }) => {
    const a = reach(user, params.id);
    if (!a.teacher) fail('Only the teacher of this class can do this.', 403);
    const d = data();
    const pol = termPolicy(d, a.section.termId, today());
    if (pol.mode !== 'class') fail('The school sets the activity types and weights for this term (Admin panel → Activity types & grading).');
    const lock = classLock(d, a.section);
    if (lock) fail(lock);
    const before = effectiveTypes(d, a.section.id, today());
    let next = null;
    if (!body.reset) {
      const { types, problems } = checkClassTypes(pol, pol.types, body.types);
      if (problems.length) fail(problems.join(' '));
      next = types;
    }
    const after = next || pol.types;
    // An activity keeps its type: a type in use cannot be taken away.
    for (const x of before) {
      if (after.some((y) => y.id === x.id && y.active !== false)) continue;
      const n = d.assignments.filter((y) => y.sectionId === a.section.id && y.typeId === x.id).length;
      if (n) fail(`${x.name} is the type of ${n} activit${n === 1 ? 'y' : 'ies'} in this class. Give ${n === 1 ? 'it' : 'them'} another type first.`);
    }
    const scores = scoresIn(d, a.section.id);
    const reason = text(body.reason, 500);
    if (scores && reason.length < 10) fail(`${scores} score${scores === 1 ? ' is' : 's are'} already recorded in this class. Say why the weights change (at least 10 characters): the students are told, and the dean sees it on the grade sheet.`);
    let rec = classRecord(d, a.section.id);
    if (!rec) {
      rec = { id: randomUUID(), sectionId: a.section.id, termId: a.section.termId, campusId: a.section.campusId, types: null, history: [], createdAt: iso() };
      d.classGrading.push(rec);
    }
    const from = summary(before);
    const to = summary(after);
    if (from === to && Boolean(rec.types) === Boolean(next)) return { ok: true, unchanged: true };
    rec.history.push({ at: iso(), by: user.name, byId: user.id, from, to: next ? to : `the school's weights (${to})`, reason, scoresBefore: scores });
    if (rec.history.length > 100) rec.history.splice(0, rec.history.length - 100);
    Object.assign(rec, { types: next, setAt: iso(), setBy: user.name });
    ctx.audit({ kind: 'change', system: 'learn', action: next ? 'Set the class\'s activity types and weights' : 'Went back to the school\'s activity types and weights', actor: user, target: { id: a.section.id, name: label(a.section) }, detail: `${from} → ${to}${scores ? ` · after ${scores} scores · ${reason}` : ''}`.slice(0, 400) });
    if (scores) {
      const students = d.enrollments.filter((e) => e.sectionId === a.section.id && e.status === 'enrolled').map((e) => e.studentId);
      ctx.notify?.(students, { system: 'lms', kind: 'grade.weights', title: `${user.name} changed how your grade is weighted in ${label(a.section)}`, body: `Now: ${to}`, link: `/lms/#/classes/${a.section.id}/grades` }, { actorId: user.id });
    }
    save();
    return { ok: true };
  }, { module: 'grades', audit: false, body: { types: t.arr(t.obj({ id: t.str(80), name: t.str(80), weight: t.any() }), 20), reason: t.str(600), reset: t.bool() } });

  // ----- The school's policy (Admin panel → Activity types & grading) -----
  const termRow = (term) => {
    const d = data();
    const snap = d.gradePolicyTerms.find((s) => s.termId === term.id) || null;
    const ids = new Set(d.sections.filter((s) => s.termId === term.id).map((s) => s.id));
    return {
      id: term.id, name: term.name, startDate: term.startDate, status: term.status, current: term.id === d.settings.currentTermId, started: started(term, today()),
      kept: snap ? { frozenOn: snap.frozenOn, by: snap.by, mode: snap.mode, describe: describeLimits(snap, snap.types), weights: summary(snap.types), history: snap.history || [] } : null,
      ownWeights: d.classGrading.filter((r) => ids.has(r.sectionId) && r.types?.length).length,
      lockedSheets: d.gradeSheets.filter((g) => ids.has(g.sectionId) && LOCKING.includes(g.status)).length,
    };
  };
  route('GET', '/api/admin/grading-policy', 'admin', ({ user }) => {
    const d = data();
    freezeStartedTerms(d, today());
    return {
      policy: mergePolicy(d.gradingPolicy), modes: POLICY_MODES, canEdit: userCan(user, 'settings.edit'),
      types: d.activityTypes.map((x) => ({ ...x, used: d.assignments.filter((y) => y.typeId === x.id).length })),
      terms: d.terms.filter((x) => x.status !== 'archived').map(termRow).sort((x, y) => (y.startDate || '').localeCompare(x.startDate || '')),
    };
  });

  const POLICY_BODY = { mode: t.oneOf('school', 'class'), allowFree: t.bool(), freeMin: t.any(), freeMax: t.any(), maxTypes: t.any(), limits: t.any() };
  function cleanPolicy(body) {
    const d = data();
    const n = (v, label) => {
      const x = Number(v);
      if (v === '' || v == null || !Number.isFinite(x) || x < 0 || x > 100) fail(`${label} must be between 0 and 100.`);
      return round1(x);
    };
    const p = { mode: body.mode === 'class' ? 'class' : 'school', allowFree: Boolean(body.allowFree), limits: {} };
    p.freeMin = n(body.freeMin ?? 0, 'The lowest share of a type a teacher adds');
    p.freeMax = n(body.freeMax ?? 100, 'The highest share of a type a teacher adds');
    if (p.freeMin > p.freeMax) fail('For types teachers add, the lowest share must not be above the highest.');
    const most = Number(body.maxTypes ?? 8);
    if (!Number.isInteger(most) || most < 2 || most > 12) fail('Most types in a class must be a whole number from 2 to 12.');
    p.maxTypes = most;
    const given = body.limits && typeof body.limits === 'object' && !Array.isArray(body.limits) ? body.limits : {};
    for (const x of d.activityTypes) {
      const l = given[x.id];
      if (!l || typeof l !== 'object') continue;
      const min = n(l.min ?? 0, `${x.name}: the lowest share`);
      const max = n(l.max ?? 100, `${x.name}: the highest share`);
      if (min > max) fail(`${x.name}: the lowest share must not be above the highest.`);
      const required = Boolean(l.required);
      if (required && x.active === false) fail(`${x.name} is switched off: switch it on to make it required.`);
      p.limits[x.id] = { min, max, required };
    }
    if (p.mode === 'class') {
      const active = d.activityTypes.filter((x) => x.active !== false);
      const needed = active.filter((x) => p.limits[x.id]?.required).reduce((s, x) => s + p.limits[x.id].min, 0);
      if (needed > 100) fail(`The required types need at least ${needed}% together: lower their lowest shares.`);
      // The school's own weights are what a class gets until its teacher sets its own.
      const total = round1(active.reduce((s, x) => s + (Number(x.weight) || 0), 0));
      if (total !== 100) fail(`The school's weights add up to ${total}%. They are the weights of every class whose teacher sets none, so make them add up to 100% first.`);
      for (const x of active) {
        const l = limitOf(p, x.id);
        if (x.weight < l.min || x.weight > l.max) fail(`${x.name}: the school's own weight (${x.weight}%) is outside the range you set (${l.min}–${l.max}%).`);
      }
      if (active.length > p.maxTypes) fail(`The school has ${active.length} activity types switched on: allow at least that many types in a class.`);
    }
    return p;
  }
  const policyText = (p) => (p.mode === 'class' ? describeLimits(p, data().activityTypes) : 'The school sets the activity types and weights.');
  route('PUT', '/api/admin/grading-policy', 'admin:settings.edit', ({ user, body, ip, agent }) => {
    const d = data();
    const next = cleanPolicy(body);
    freezeStartedTerms(d, today()); // running terms keep the policy they started with
    const was = mergePolicy(d.gradingPolicy);
    d.gradingPolicy = { ...next, updatedAt: iso(), updatedBy: user.name };
    ctx.audit({ kind: 'change', system: 'admin', action: 'Changed the grading policy (Activity types & grading)', actor: user, target: null, ip, agent, changes: [{ field: 'Grading policy', from: policyText(was), to: policyText(next) }], detail: 'Applies to terms whose classes have not started' });
    save();
    return { policy: mergePolicy(d.gradingPolicy) };
  }, { audit: false, body: POLICY_BODY });

  // Re-apply the current policy to a running term (e.g. set up after classes started), with a reason.
  route('POST', '/api/admin/grading-policy/terms/:id/reapply', 'admin:settings.edit', ({ user, params, body, ip, agent }) => {
    const d = data();
    const term = d.terms.find((x) => x.id === params.id) || fail('Term not found.', 404);
    if (!started(term, today())) fail(`${term.name} has not started: it takes the policy in force on its first day of classes.`);
    const ids = new Set(d.sections.filter((s) => s.termId === term.id).map((s) => s.id));
    const locked = d.gradeSheets.filter((g) => ids.has(g.sectionId) && LOCKING.includes(g.status)).length;
    if (locked) fail(`${locked} grade sheet${locked === 1 ? ' of this term is' : 's of this term are'} submitted, approved or posted: its policy can no longer change.`);
    // Final grades given in Learn lock a class's weights too (classLock): re-weighting it would no longer match the grade the student was shown.
    const graded = d.sections.filter((s) => ids.has(s.id) && classLock(d, s)).length;
    if (graded) fail(`Final grades are already given in ${graded} class${graded === 1 ? '' : 'es'} of this term: its policy can no longer change, unless those final grades are removed first.`);
    const reason = text(body.reason, 500);
    if (reason.length < 10) fail('Say why the current policy should apply to this running term (at least 10 characters).');
    const snap = termPolicy(d, term.id, today());
    const weightsOf = (sectionId) => summary(effectiveTypes(d, sectionId, today()));
    const before = new Map([...ids].map((id) => [id, weightsOf(id)]));
    const from = `${describeLimits(snap, snap.types)} Weights: ${summary(snap.types)}.`;
    Object.assign(snap, policyCopy(d));
    (snap.history ||= []).push({ at: iso(), by: user.name, action: 'Re-applied the school\'s current policy', reason, from });
    // Classes whose own weights no longer fit go back to the school's weights; their teachers are told.
    const told = [];
    for (const rec of d.classGrading.filter((r) => ids.has(r.sectionId) && r.types?.length)) {
      const section = d.sections.find((s) => s.id === rec.sectionId);
      const problems = snap.mode === 'class' ? checkClassTypes(snap, snap.types, rec.types).problems : ['The school now sets the weights for this term.'];
      if (!problems.length) continue;
      const used = rec.types.filter((x) => x.own && d.assignments.some((y) => y.sectionId === rec.sectionId && y.typeId === x.id));
      if (used.length && snap.mode === 'class') { // still in use: kept, the teacher is told to fix them
        if (section?.teacherId) ctx.notify?.([section.teacherId], { system: 'lms', kind: 'grade.weights', title: `Your weights in ${label(section)} no longer fit the school's policy`, body: `${problems[0]} Your activities still use the type${used.length === 1 ? '' : 's'} ${used.map((x) => x.name).join(', ')}, so the weights were kept: set them again under Grades.`.slice(0, 400), link: `/lms/#/classes/${section.id}/grades` }, { actorId: user.id });
        continue;
      }
      rec.history.push({ at: iso(), by: user.name, byId: user.id, from: summary(rec.types), to: `the school's weights (${summary(snap.types)})`, reason: `Policy re-applied to the term: ${problems[0]}`, scoresBefore: scoresIn(d, rec.sectionId) });
      rec.types = null;
      if (section?.teacherId) told.push([section, problems[0]]);
    }
    for (const [section, why] of told) ctx.notify?.([section.teacherId], { system: 'lms', kind: 'grade.weights', title: `Your weights in ${label(section)} went back to the school's`, body: why, link: `/lms/#/classes/${section.id}/grades` }, { actorId: user.id });
    // Students of every class that already has scores are told when its weights changed, as when their teacher changes them.
    let classesChanged = 0;
    for (const id of ids) {
      const now = weightsOf(id);
      if (now === before.get(id)) continue;
      classesChanged += 1;
      if (!scoresIn(d, id)) continue;
      const section = d.sections.find((x) => x.id === id);
      const students = d.enrollments.filter((e) => e.sectionId === id && e.status === 'enrolled').map((e) => e.studentId);
      ctx.notify?.(students, { system: 'lms', kind: 'grade.weights', title: `The school changed how your grade is weighted in ${label(section)}`, body: `Now: ${now}`, link: `/lms/#/classes/${id}/grades` }, { actorId: user.id });
    }
    ctx.audit({ kind: 'change', system: 'admin', action: `Re-applied the grading policy to ${term.name}`, actor: user, target: { id: term.id, name: term.name }, ip, agent, changes: [{ field: 'Grading policy', from, to: `${describeLimits(snap, snap.types)} Weights: ${summary(snap.types)}.` }], detail: `${reason}${told.length ? ` · ${told.length} class${told.length === 1 ? '' : 'es'} back to the school's weights` : ''}`.slice(0, 400) });
    save();
    return termRow(term);
  }, { audit: false, body: { reason: t.str(600) } });
}

// ----- Demo: the current term ran under "teachers set their class's weights", and the demo teacher
// set hers in IT201 A (with a laboratory type of her own). The school's policy itself is left as it is.
export function addGradingDemo(data, { term, sectionId, teacher }) {
  const types = structuredClone(data.activityTypes);
  const limits = {
    task: { min: 10, max: 40, required: false }, 'short-quiz': { min: 10, max: 30, required: false },
    'long-quiz': { min: 10, max: 30, required: false }, exam: { min: 30, max: 50, required: true },
  };
  if (data.gradePolicyTerms.some((s) => s.termId === term.id)) return;
  const at = `${term.startDate}T08:00:00.000Z`;
  data.gradePolicyTerms.push({ id: randomUUID(), demo: true, termId: term.id, frozenAt: at, frozenOn: term.startDate, by: 'ATLAS (first day of classes)', mode: 'class', limits, allowFree: true, freeMin: 5, freeMax: 30, maxTypes: 6, types, history: [] });
  if (!sectionId) return;
  const mine = [
    { id: 'task', name: types.find((x) => x.id === 'task')?.name || 'Assignment', weight: 20, own: false },
    { id: 'short-quiz', name: types.find((x) => x.id === 'short-quiz')?.name || 'Short Quiz', weight: 15, own: false },
    { id: 'long-quiz', name: types.find((x) => x.id === 'long-quiz')?.name || 'Long Quiz', weight: 15, own: false },
    { id: 'c-laboratory', name: 'Laboratory', weight: 20, own: true },
    { id: 'exam', name: types.find((x) => x.id === 'exam')?.name || 'Examination', weight: 30, own: false },
  ];
  const from = summary(types);
  data.classGrading.push({
    id: randomUUID(), demo: true, sectionId, termId: term.id, campusId: data.sections.find((s) => s.id === sectionId)?.campusId, types: mine, setAt: at, setBy: teacher.name, createdAt: at,
    history: [{ at, by: teacher.name, byId: teacher.id, from, to: summary(mine), reason: '', scoresBefore: 0 }],
  });
  // Her laboratory work counts as Laboratory.
  for (const x of data.assignments.filter((y) => y.sectionId === sectionId && /^Lab\b/i.test(y.title))) x.typeId = 'c-laboratory';
}

export function removeGradingDemo(data) {
  const sections = new Set(data.sections.filter((s) => s.demo).map((s) => s.id));
  const terms = new Set(data.terms.filter((x) => x.demo).map((x) => x.id));
  data.classGrading = (data.classGrading || []).filter((r) => !r.demo && !sections.has(r.sectionId));
  data.gradePolicyTerms = (data.gradePolicyTerms || []).filter((s) => !s.demo && !terms.has(s.termId));
}

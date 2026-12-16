// Rubrics (LMS-PL-16): each teacher's rubric bank, rubrics the school shares with every teacher,
// a rubric attached to an assignment, and grading a student's work with it.
//
// - The bank: a teacher builds rubrics (criteria × levels, each level with points and a description).
//   A teacher may offer a rubric to the school; an administrator then shares it with every teacher
//   (Admin panel → Settings & branding → Rubrics shared with every teacher). Shared rubrics are read-only;
//   a teacher copies one into their own bank to change it.
// - Attaching copies the rubric into the activity (a snapshot), so later changes to the bank never
//   change work that was already graded with it. Essay questions carry their own copy (server/quiz.js).
// - Grading: one level per criterion; the score is the sum, or the sum stretched to the activity's points.
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { RUBRIC_LIMITS, rubricTotal, rubricPoints } from '../shared/rubric.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const ID_RE = /^[\w-]{1,64}$/;
const keepId = (id) => (typeof id === 'string' && ID_RE.test(id) ? id : randomUUID());

// A rubric as ATLAS keeps it: checked field by field; anything else in the input is left out.
// freshIds: give every criterion and level a new id (a copy, an import).
export function cleanRubric(input, { freshIds = false, label = 'The rubric' } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail(`${label} is not in the expected form.`);
  const id = (v) => (freshIds ? randomUUID() : keepId(v));
  const out = { title: text(input.title, 200), description: text(input.description, 2000) };
  if (!out.title) fail(`${label} needs a title.`);
  if (!Array.isArray(input.criteria) || !input.criteria.length) fail(`${label} needs at least one criterion.`);
  if (input.criteria.length > RUBRIC_LIMITS.criteria) fail(`${label} can have at most ${RUBRIC_LIMITS.criteria} criteria.`);
  const seen = new Set();
  out.criteria = input.criteria.map((c, i) => {
    const n = i + 1;
    if (!c || typeof c !== 'object' || Array.isArray(c)) fail(`${label}: criterion ${n} is not in the expected form.`);
    const crit = { id: id(c.id), title: text(c.title, 200), description: text(c.description, 1000) };
    if (!crit.title) fail(`${label}: name criterion ${n}.`);
    if (!Array.isArray(c.levels) || c.levels.length < 2) fail(`${label}: "${crit.title}" needs at least two levels.`);
    if (c.levels.length > RUBRIC_LIMITS.levels) fail(`${label}: "${crit.title}" can have at most ${RUBRIC_LIMITS.levels} levels.`);
    crit.levels = c.levels.map((l, j) => {
      if (!l || typeof l !== 'object' || Array.isArray(l)) fail(`${label}: a level of "${crit.title}" is not in the expected form.`);
      const points = typeof l.points === 'string' && l.points.trim() !== '' ? Number(l.points) : l.points;
      const level = { id: id(l.id), title: text(l.title, 100), points, description: text(l.description, 1000) };
      if (!level.title) fail(`${label}: name level ${j + 1} of "${crit.title}".`);
      if (typeof points !== 'number' || !Number.isFinite(points) || points < 0 || points > RUBRIC_LIMITS.points) fail(`${label}: the points of "${level.title}" in "${crit.title}" must be between 0 and ${RUBRIC_LIMITS.points}.`);
      level.points = Math.round(points * 100) / 100;
      return level;
    });
    if (!crit.levels.some((l) => l.points > 0)) fail(`${label}: "${crit.title}" needs a level worth more than 0 points.`);
    for (const x of [crit, ...crit.levels]) {
      if (seen.has(x.id)) x.id = randomUUID(); // a repeated id would make two cells one
      seen.add(x.id);
    }
    return crit;
  });
  return out;
}

// The copy an activity or an essay question keeps.
export const snapshotOf = (rubric, extra = {}) => {
  const clean = cleanRubric(rubric);
  return { rubricId: typeof rubric.rubricId === 'string' && ID_RE.test(rubric.rubricId) ? rubric.rubricId : null, ...clean, total: rubricTotal(clean), ...extra };
};

// Marks checked against a rubric: only its criteria and levels, comments cut to size.
export function cleanMarks(rubric, input) {
  const levels = {};
  const comments = {};
  for (const c of rubric.criteria) {
    const chosen = input?.levels?.[c.id];
    if (chosen != null && chosen !== '') {
      if (!c.levels.some((l) => l.id === chosen)) fail(`Choose one of the levels of "${c.title}".`);
      levels[c.id] = chosen;
    }
    const note = text(input?.comments?.[c.id], 1000);
    if (note) comments[c.id] = note;
  }
  return { levels, comments };
}

export function registerRubricRoutes(route, ctx, { access, findAssignment }) {
  const { db } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const iso = () => ctx.now().toISOString();
  const opts = { module: 'assignments' };

  const uses = (id) => data().assignments.filter((x) => x.rubric?.rubricId === id || (x.questions || []).some((q) => q.rubric?.rubricId === id)).length;
  const view = (r, user) => ({
    id: r.id, title: r.title, description: r.description, criteria: r.criteria, total: rubricTotal(r), share: r.share || 'private',
    mine: r.ownerId === user?.id, ownerName: r.ownerName || '', updatedAt: r.updatedAt || r.createdAt, uses: uses(r.id),
  });
  const mine = (user, id) => {
    const r = data().rubrics.find((x) => x.id === id) || fail('Rubric not found.', 404);
    if (r.ownerId !== user.id) fail(r.share === 'school' ? 'This rubric is shared by the school. Copy it to your rubrics to change it.' : 'Rubric not found.', r.share === 'school' ? 403 : 404);
    return r;
  };
  // A teacher's own rubrics, or one the school shares.
  const usable = (user, id) => {
    const r = data().rubrics.find((x) => x.id === id);
    if (!r || (r.ownerId !== user.id && r.share !== 'school')) fail('Rubric not found.', 404);
    return r;
  };

  // ----- The bank -----
  route('GET', '/api/rubrics', 'teacher', ({ user }) =>
    data().rubrics.filter((r) => r.ownerId === user.id || r.share === 'school').map((r) => view(r, user))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.title.localeCompare(b.title)), opts);

  route('POST', '/api/rubrics', 'teacher', ({ user, body }) => {
    if (data().rubrics.filter((r) => r.ownerId === user.id).length >= 300) fail('You have 300 rubrics already. Delete the ones you no longer use.');
    const r = { id: randomUUID(), ownerId: user.id, ownerName: user.name, ...cleanRubric(body, { freshIds: true }), share: body.offer ? 'offered' : 'private', createdAt: iso() };
    data().rubrics.push(r);
    save();
    return view(r, user);
  }, opts);

  route('PUT', '/api/rubrics/:id', 'teacher', ({ user, params, body }) => {
    const r = mine(user, params.id);
    Object.assign(r, cleanRubric(body), { updatedAt: iso() });
    // A rubric the school already shares stays shared unless its owner takes the offer back.
    if ('offer' in body) r.share = body.offer ? (r.share === 'school' ? 'school' : 'offered') : 'private';
    save();
    return view(r, user);
  }, opts);

  // Out of the bank only: activities keep their own copy, and so do the grades made with it.
  route('DELETE', '/api/rubrics/:id', 'teacher', ({ user, params }) => {
    const r = mine(user, params.id);
    data().rubrics.splice(data().rubrics.indexOf(r), 1);
    save();
    return { ok: true };
  }, opts);

  // A copy of one of your rubrics, or of one the school shares, in your own bank.
  route('POST', '/api/rubrics/:id/copy', 'teacher', ({ user, params }) => {
    const from = usable(user, params.id);
    const r = { id: randomUUID(), ownerId: user.id, ownerName: user.name, ...cleanRubric({ ...from, title: `${from.title} (copy)`.slice(0, 200) }, { freshIds: true }), share: 'private', createdAt: iso() };
    data().rubrics.push(r);
    save();
    return view(r, user);
  }, opts);

  // ----- A rubric on an assignment -----
  const gradedWithRubric = (x) => data().submissions.some((s) => s.assignmentId === x.id && s.rubricMarks);
  route('PUT', '/api/assignments/:id/rubric', 'teacher', ({ user, params, body }) => {
    const x = findAssignment(params.id);
    const a = access(user, x.sectionId);
    if (!a.teacher) fail('Only the teacher of this class can do this.', 403);
    if (x.kind === 'quiz') fail('In a quiz, put the rubric on the essay question (Edit the quiz).');
    if (!body.rubricId) {
      if (x.rubric && gradedWithRubric(x)) fail('Some work is already graded with this rubric. The rubric stays so students can still see how they were marked.');
      delete x.rubric;
      x.updatedAt = iso();
      save();
      return { rubric: null };
    }
    const scale = body.scale !== false;
    // The same rubric again: only how it counts may change (work already graded keeps its marks).
    if (x.rubric && x.rubric.rubricId === body.rubricId && gradedWithRubric(x)) {
      if (scale !== x.rubric.scale) fail('Some work is already graded with this rubric, so how it counts cannot change now.');
      return { rubric: x.rubric };
    }
    if (x.rubric && gradedWithRubric(x)) fail('Some work is already graded with the current rubric, so it cannot be replaced.');
    const from = usable(user, body.rubricId);
    const snap = snapshotOf({ ...from, rubricId: from.id }, { scale, attachedAt: iso(), attachedBy: user.name });
    if (!scale && snap.total > x.points) fail(`This rubric gives up to ${snap.total} points and the activity is worth ${x.points}. Tick "Scale to the activity's points", or change the points.`);
    x.rubric = snap;
    x.updatedAt = iso();
    save();
    return { rubric: x.rubric };
  }, opts);

  // Grade one student's work with the activity's rubric: a level for every criterion, a comment for
  // any, and the overall feedback. The score follows from the levels; the student is told as for any score.
  route('POST', '/api/assignments/:id/rubric-grade', 'teacher', async ({ user, params, body }) => {
    const x = findAssignment(params.id);
    const a = access(user, x.sectionId);
    if (!a.teacher) fail('Only the teacher of this class can do this.', 403);
    if (!x.rubric) fail('This activity has no rubric.');
    if (!x.published) fail('Publish the activity first: students cannot see a draft, or its scores.');
    const studentId = text(body.studentId, 64);
    if (!data().enrollments.some((e) => e.sectionId === x.sectionId && e.studentId === studentId && ['enrolled', 'completed'].includes(e.status))) fail('That student is not in this class.');
    const marks = cleanMarks(x.rubric, body);
    const { raw, total, complete, score } = rubricPoints(x.rubric, marks.levels, x.points, x.rubric.scale);
    if (!complete) fail('Choose a level for every criterion.');
    if (score > x.points) fail(`These levels add up to ${score}, more than the activity's ${x.points} points.`);
    // Everything is checked before anything changes: the ordinary grading route saves the score (so the
    // bell and the rules are the same), and only when it accepted it are the levels kept. A refused
    // score leaves no rubric marks and no empty hand-in behind.
    let sub = data().submissions.find((s) => s.assignmentId === x.id && s.studentId === studentId);
    const made = !sub;
    if (!sub) {
      // Work done in class or on paper: scored without a hand-in, as on the Enter scores screen.
      sub = { id: randomUUID(), assignmentId: x.id, studentId, score: null, feedback: '', gradedAt: null, attempts: 0, text: '', link: '', fileId: null, submittedAt: null, late: false, inClass: true };
      data().submissions.push(sub);
    }
    let out;
    try {
      out = await ctx.invoke(user, 'POST', `/api/submissions/${sub.id}/grade`, { score, feedback: 'feedback' in body ? body.feedback : sub.feedback });
    } catch (err) {
      if (made) data().submissions = data().submissions.filter((s) => s !== sub);
      throw err;
    }
    sub.rubricMarks = { ...marks, raw, total, score, at: iso(), by: user.name };
    save();
    return { ...out, rubricMarks: sub.rubricMarks };
  }, opts);

  // ----- The school's shared rubrics (Admin panel → Settings & branding) -----
  const adminView = (r) => ({ id: r.id, title: r.title, description: r.description, criteria: r.criteria, total: rubricTotal(r), share: r.share, ownerName: r.ownerName || '', sharedBy: r.sharedBy || '', sharedAt: r.sharedAt || '', uses: uses(r.id) });
  route('GET', '/api/admin/rubrics', 'admin:settings.edit', () =>
    data().rubrics.filter((r) => r.share === 'offered' || r.share === 'school').map(adminView).sort((a, b) => a.share.localeCompare(b.share) || a.title.localeCompare(b.title)));
  route('PUT', '/api/admin/rubrics/:id/share', 'admin:settings.edit', ({ user, params, body, ip, agent }) => {
    const r = data().rubrics.find((x) => x.id === params.id && (x.share === 'offered' || x.share === 'school')) || fail('Rubric not found.', 404);
    const on = Boolean(body.share);
    r.share = on ? 'school' : 'offered';
    if (on) Object.assign(r, { sharedBy: user.name, sharedAt: iso() });
    save();
    ctx.audit?.({ kind: 'change', system: 'admin', action: on ? 'Shared a rubric with every teacher' : 'Stopped sharing a rubric with every teacher', actor: user, target: { id: r.id, name: r.title }, ip, agent, detail: `By ${r.ownerName || 'a teacher'}` });
    return adminView(r);
  }, { audit: false });
}

// ----- Demo -----
export function removeRubricDemo(data, users) {
  data.rubrics = (data.rubrics || []).filter((r) => !r.demo && !users.has(r.ownerId));
}

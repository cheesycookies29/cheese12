// ATLAS Academic (/academic/): the student information system. Builds on Learn's catalog
// (programs, courses with prerequisites, terms, sections, enrollments) and adds what the
// registrar keeps: colleges, curricula (the prospectus), student records and requirements,
// the evaluation of each student against their curriculum, grade sheets (teacher → dean →
// registrar), the permanent record with an approved-change trail, document requests,
// verifiable documents and reports (CHED enrollment list, FHE billing, honors, graduation).
//
// Access ('academic' routes, see server/api.js): administrators, registrars and deans with
// their admin-panel session; teachers and students with their portal session.
import { randomUUID, randomBytes } from 'node:crypto';
import { HttpError, text, DATE_RE, trimAcademicLog, rowsWith, findBy } from './util.js';
import { t } from './validate.js';
import { nextNumber } from './numbering.js';
import { userCan } from '../shared/roles.js';
import { moduleOn } from '../shared/modules.js';
import {
  DEFAULT_ACADEMIC_SETTINGS, DOCUMENT_TYPES, REQUEST_STATUS, STUDENT_TYPES, TERMS,
  equivalent, gwa, docType, termOrder, ACADEMIC_PERMISSION_LABELS, scaleProblems, passingPercent, yearLabel,
} from '../shared/academic.js';
import { campusesFor, activeCampusId, canReach } from './campus.js';
import { decidersFor } from './notifications.js';
import { FEES_PERMISSION_LABELS, REGISTRATION_STATUS } from '../shared/fees.js';
import { registerAcademicRecordRoutes, mergeGraduation, checkGraduationSettings } from './academic-records.js';
import { registerBasicEdRoutes } from './basic-ed.js';
import { weightsSummary } from './learn-grading.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const iso = () => new Date().toISOString();
const byId = (list, id) => list.find((x) => x.id === id);
const STAFF = ['admin', 'registrar', 'dean'];
export const ACADEMIC_ROLES = [...STAFF, 'teacher', 'student'];

// What the person saw, sent with a decision from the dashboard's side sheet (body.expect, optional): when the grade
// sheet or the grade change is no longer that, the decision is refused (409) with a plain sentence, and nothing changes.
const SHEET_STATUS_WORDS = { draft: 'a draft', submitted: 'waiting for approval', approved: 'approved', returned: 'returned to the teacher', posted: 'posted' };
const dayMonthOf = (stamp) => new Date(stamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: process.env.TZ || 'Asia/Manila' });
export function sheetAsSeen(g, expect) {
  if (!expect || typeof expect !== 'object') return;
  const n = (g.rows || []).length;
  const now = [];
  if (expect.status != null && expect.status !== g.status) now.push(`it is now ${SHEET_STATUS_WORDS[g.status] || g.status}`);
  else if (expect.submittedAt != null && expect.submittedAt !== (g.submittedAt || null)) now.push(`it was submitted again on ${dayMonthOf(g.submittedAt)}`);
  if (expect.students != null && Number(expect.students) !== n) now.push(`it has ${n} student${n === 1 ? '' : 's'}`);
  if (now.length) fail(`This grade sheet changed since you opened it: ${now.join(' and ')}. Check it before you decide.`, 409);
}
export function changeAsSeen(c, expect) {
  if (!expect || typeof expect !== 'object') return;
  const what = c.kind === 'inc' ? 'INC completion' : 'grade change';
  if (expect.status != null && expect.status !== c.status) fail(`This ${what} was decided since you opened it: ${c.status}${c.decidedBy ? ` by ${c.decidedBy}` : ''}. Check it before you decide.`, 409);
  const to = expect.to;
  if (to && typeof to === 'object' && ((to.grade ?? null) !== (c.to?.grade ?? null) || (to.percent ?? null) !== (c.to?.percent ?? null))) {
    fail(`This ${what} changed since you opened it: it now asks for ${c.to?.grade != null ? Number(c.to.grade).toFixed(2) : c.to?.remark || 'another grade'}. Check it before you decide.`, 409);
  }
}

export function mergeAcademicSettings(s = {}) {
  const d = structuredClone(DEFAULT_ACADEMIC_SETTINGS);
  return {
    ...d,
    ...s,
    scale: Array.isArray(s.scale) && s.scale.length ? s.scale : d.scale,
    requirements: Array.isArray(s.requirements) ? s.requirements : d.requirements,
    fees: { ...d.fees, ...(s.fees || {}) },
    feeItems: { ...d.feeItems, ...(s.feeItems || {}) },
    holdOffices: Array.isArray(s.holdOffices) && s.holdOffices.length ? s.holdOffices : d.holdOffices,
    printReasons: Array.isArray(s.printReasons) && s.printReasons.length ? s.printReasons : d.printReasons,
    honors: { ...d.honors, ...(s.honors || {}) },
    registrar: { ...d.registrar, ...(s.registrar || {}) },
    graduation: mergeGraduation(s.graduation),
    maxUnits: undefined, // never used (Learn's Settings → Maximum units per term is the limit)
  };
}

// Split "Maria Clara Santos" into last, first and middle names when a profile has none.
export function nameParts(user, profile = {}) {
  if (profile.lastName) return { last: profile.lastName, first: profile.firstName || '', middle: profile.middleName || '' };
  const parts = String(user?.name || '').trim().split(/\s+/);
  return { last: parts.length > 1 ? parts.at(-1) : parts[0] || '', first: parts.length > 1 ? parts.slice(0, -1).join(' ') : '', middle: '' };
}

export function registerAcademicRoutes(route, ctx) {
  const data = () => ctx.db.data;
  const save = () => ctx.db.save();
  const S = () => data().academicSettings;
  const isStaff = (u) => STAFF.includes(u.role);
  let more = null; // set at the end: the queues of server/academic-records.js, for the dashboard

  // seal: the entry also goes to the sealed audit trail (its own file, outside backups and restores) and
  // is never trimmed here: graduations, old records, basic education records and every view of them.
  // A text given as seal is kept there as the entry's detail.
  function audit(user, action, { seal = false, ...detail } = {}) {
    const kept = Boolean(seal) || detail.basicEd === true;
    data().auditLog.push({ id: randomUUID(), at: iso(), by: user?.name || 'System', byId: user?.id || null, action, ...detail, ...(kept ? { kept: true } : {}) });
    trimAcademicLog(data());
    if (!kept) return;
    const about = detail.studentId ? data().users.find((u) => u.id === detail.studentId) : null;
    ctx.audit?.({
      kind: 'data', system: 'academic', action, actor: user || null,
      target: about || (detail.learnerId ? { id: detail.learnerId, name: '' } : null),
      detail: [detail.basicEd ? 'Basic education record' : '', typeof seal === 'string' ? seal : '', action.length > 200 ? `…${action.slice(200)}` : ''].filter(Boolean).join(' · '),
    });
  }

  // ----- The bell (server/notifications.js) -----
  // to: account ids; entry without the system. Deciders: staff with the permission at the campus.
  const tell = (to, user, entry) => ctx.notify?.(to, { system: 'uis', ...entry }, { actorId: user.id });
  const deciders = (permission, campusId, exclude = []) => decidersFor(data(), permission, { campusId, exclude, roles: STAFF });
  const sheetName = (s) => `${courseOf(s.courseId)?.code || '?'} ${s.name}`;
  const sheetLink = (s) => `/academic/#/grade-sheets/${s.id}`;

  // ----- Lookups -----
  const profileOf = (studentId) => data().studentProfiles.find((p) => p.studentId === studentId) || null;
  function ensureProfile(student) {
    let p = profileOf(student.id);
    if (!p) {
      p = { id: randomUUID(), studentId: student.id, studentType: 'old', requirements: {}, education: [], createdAt: iso() };
      data().studentProfiles.push(p);
    }
    return p;
  }
  const campusOf = (u) => u.campusIds?.[0] || null;
  const termName = (id) => byId(data().terms, id)?.name || '';
  const courseOf = (id) => byId(data().courses, id);
  const programOf = (id) => byId(data().programs, id);

  // A student the caller may look at: staff at the student's campus; the student themself.
  function reachStudent(user, id) {
    const st = byId(data().users, id);
    if (!st || st.role !== 'student') fail('Student not found.', 404);
    if (user.role === 'student') {
      if (st.id !== user.id) fail('Student not found.', 404);
    } else if (!isStaff(user) || !canReach(data(), user, st)) fail('Student not found.', 404);
    return st;
  }
  // A section the caller may handle grades for: its teacher, or staff at its campus.
  function reachSection(user, id) {
    const s = byId(data().sections, id);
    if (!s) fail('Class not found.', 404);
    if (user.role === 'teacher') {
      if (s.teacherId !== user.id) fail('Class not found.', 404);
    } else if (!isStaff(user) || !(user.role === 'admin' || (user.campusIds || []).includes(s.campusId))) fail('Class not found.', 404);
    return s;
  }
  const records = (studentId) => data().academicRecords.filter((r) => r.studentId === studentId);

  // ----- Holds (E5): an office (a lookup list in Settings) puts a hold on a student, with the reason.
  // While one is active, document requests are not released and documents are not printed, unless
  // the registrar overrides it with a reason (audited). Hiding the student's own grades is declined pending the
  // DPO's answer (owner decision 2, 2026-11-30, UIS-PL-52): locked off whatever the stored settings say.
  function activeHolds(studentId) {
    return (data().studentHolds || []).filter((h) => h.studentId === studentId && h.status === 'active');
  }
  function holdMessage(st, holds, what) {
    const list = holds.map((h) => `${h.office}: ${h.reason}`).join('; ');
    return `${st?.name || 'The student'} has ${holds.length === 1 ? 'a hold' : `${holds.length} holds`} (${list}). Documents are not ${what} while a hold is active, unless you override it with a reason.`;
  }
  const holdView = (h) => ({ ...h, student: { id: h.studentId, name: byId(data().users, h.studentId)?.name || '(removed account)', studentNo: byId(data().users, h.studentId)?.studentNo || '' } });
  const gradesHidden = () => []; // locked off: a hold never hides grades until the DPO answers (see above)
  ctx.holds = { active: activeHolds, gradesHidden };
  const recordView = (r) => ({ ...r, termName: r.termName || termName(r.termId) });

  // ----- Evaluation: a student against their curriculum -----
  // complete: every subject passed, counting final grades not posted yet; onRecord: every subject passed or
  // credited on the posted record, which is what a graduation needs (toPost: the subjects still to post).
  // Status of each subject: passed, credited, graded (final grade in Learn, not posted yet),
  // enrolled, pending (requested), inc, failed, or remaining (with prerequisites met or not).
  function evaluation(student) {
    const d = data();
    const recs = records(student.id);
    const byCourse = new Map();
    // The best result per course: a pass beats an INC beats a fail; later beats earlier.
    const rank = (r) => (r.passed ? 3 : r.remark === 'inc' ? 2 : 1);
    for (const r of recs) {
      if (!r.courseId) continue; // an old record whose subject is not in today's catalog: on the record, not in the evaluation
      const cur = byCourse.get(r.courseId);
      if (!cur || rank(r) > rank(cur) || (rank(r) === rank(cur) && (r.postedAt || '') > (cur.postedAt || ''))) byCourse.set(r.courseId, r);
    }
    const learn = new Map();
    for (const e of d.enrollments.filter((x) => x.studentId === student.id && ['enrolled', 'pending', 'completed'].includes(x.status))) {
      const s = byId(d.sections, e.sectionId);
      if (!s) continue;
      // Once the seat's grade is posted, the record decides (with its corrections, or its INC): Learn's grade is superseded.
      if (recs.some((r) => r.sectionId === s.id && r.source === 'grade-sheet')) continue;
      const prev = learn.get(s.courseId);
      if (!prev || (e.status === 'completed' && e.passed) || prev.status !== 'completed') learn.set(s.courseId, { ...e, termId: s.termId });
    }
    const passedIds = new Set();
    for (const [cid, r] of byCourse) if (r.passed) passedIds.add(cid);
    for (const [cid, e] of learn) if (e.status === 'completed' && e.passed) passedIds.add(cid);

    const subjectStatus = (cid) => {
      const r = byCourse.get(cid);
      if (r?.passed) return { status: r.source === 'credited' ? 'credited' : 'passed', grade: r.grade, termName: r.termName || termName(r.termId), recordId: r.id };
      const e = learn.get(cid);
      if (e?.status === 'completed') {
        const eq = equivalent(e.finalGrade, S().scale, S().passingGrade);
        if (e.passed) return { status: 'graded', grade: eq?.grade, termName: termName(e.termId) };
        if (!r) return { status: 'failed', grade: eq?.grade, termName: termName(e.termId) };
      }
      if (e?.status === 'enrolled') return { status: 'enrolled', termName: termName(e.termId) };
      if (e?.status === 'pending') return { status: 'pending', termName: termName(e.termId) };
      if (r?.remark === 'inc') return { status: 'inc', termName: r.termName || termName(r.termId), recordId: r.id };
      if (r) return { status: 'failed', grade: r.grade, termName: r.termName || termName(r.termId), recordId: r.id };
      return { status: 'remaining' };
    };

    const cur = byId(d.curricula, student.curriculumId);
    const yearLevel = Number(student.yearLevel) || 1;
    const blocks = [];
    let required = 0;
    let earned = 0;
    let inProgress = 0;
    const inCurriculum = new Set();
    if (cur) {
      for (const t of [...cur.terms].sort((a, b) => a.year - b.year || termOrder(a.term) - termOrder(b.term))) {
        const subjects = t.courseIds.map((cid) => {
          inCurriculum.add(cid);
          const c = courseOf(cid);
          const units = Number(c?.units) || 0;
          const st = subjectStatus(cid);
          const prereqs = (c?.prerequisites || []).map((pid) => ({ id: pid, code: courseOf(pid)?.code || '?', met: passedIds.has(pid) }));
          required += units;
          if (['passed', 'credited', 'graded'].includes(st.status)) earned += units;
          if (['enrolled', 'pending'].includes(st.status)) inProgress += units;
          const open = ['remaining', 'failed', 'inc'].includes(st.status);
          return {
            courseId: cid, code: c?.code || '?', title: c?.title || '(removed course)', units, labUnits: Number(c?.labUnits) || 0, ...st, prereqs,
            canTake: open && st.status !== 'inc' && prereqs.every((p) => p.met),
            back: open && t.year < yearLevel,
          };
        });
        blocks.push({ year: t.year, term: t.term, subjects, units: subjects.reduce((a, s) => a + s.units, 0) });
      }
    }
    const allowed = blocks.flatMap((b) => b.subjects.filter((s) => s.canTake).map((s) => ({ ...s, year: b.year, term: b.term })));
    const others = [...[...byCourse.values()].filter((r) => !inCurriculum.has(r.courseId)), ...recs.filter((r) => !r.courseId)].map(recordView);
    const remaining = blocks.flatMap((b) => b.subjects).filter((s) => !['passed', 'credited', 'graded'].includes(s.status));
    const toPost = blocks.flatMap((b) => b.subjects).filter((s) => s.status === 'graded').map((s) => s.code);
    return {
      curriculum: cur ? { id: cur.id, code: cur.code, series: cur.series, major: cur.major, status: cur.status, program: programOf(cur.programId)?.code || '' } : null,
      blocks,
      allowed,
      back: allowed.filter((s) => s.back),
      others,
      totals: {
        required, earned, inProgress,
        remaining: remaining.reduce((a, s) => a + s.units, 0),
        remainingSubjects: remaining.length,
        percent: required ? Math.round((earned / required) * 100) : 0,
      },
      gwa: gwa(recs.filter((r) => r.grade != null)),
      // Done once nothing is left but subjects being taken now.
      candidate: Boolean(cur) && remaining.every((s) => ['enrolled'].includes(s.status)) && remaining.length <= 12,
      complete: Boolean(cur) && remaining.length === 0,
      onRecord: Boolean(cur) && remaining.length === 0 && !toPost.length,
      toPost,
    };
  }

  function requirementsFor(profile) {
    const type = profile?.studentType || 'old';
    return S().requirements.filter((r) => (r.for || []).includes(type)).map((r) => ({ ...r, submitted: Boolean(profile?.requirements?.[r.id]), at: profile?.requirements?.[r.id]?.at || null, by: profile?.requirements?.[r.id]?.by || '' }));
  }

  function studentRow(st) {
    const p = profileOf(st.id);
    const reqs = requirementsFor(p);
    const cur = byId(data().curricula, st.curriculumId);
    const recs = records(st.id);
    return {
      id: st.id, name: st.name, studentNo: st.studentNo || '', yearLevel: st.yearLevel || 1, email: st.email || '',
      program: programOf(st.programId)?.code || '', programId: st.programId || null,
      curriculum: cur ? `${cur.code} ${cur.series}` : '', curriculumId: cur?.id || null,
      studentType: p?.studentType || 'old', sex: p?.sex || '',
      requirements: { done: reqs.filter((r) => r.submitted).length, total: reqs.length },
      gwa: gwa(recs), records: recs.length, inc: recs.filter((r) => r.remark === 'inc').length,
    };
  }

  // Students at the caller's active campus (staff).
  const campusStudents = (user, campusId) => data().users.filter((u) => u.role === 'student' && u.status === 'active' && (u.campusIds || []).includes(campusId));

  // ----- Settings -----
  route('GET', '/api/academic/settings', 'academic', ({ user }) => ({
    ...S(), documentTypes: DOCUMENT_TYPES, studentTypes: STUDENT_TYPES, terms: TERMS,
    learnPassing: data().settings.passingGrade, scalePassing: passingPercent(S().scale, S().passingGrade),
    basicEd: Boolean(data().basicEdSettings?.enabled) && userCan(user, 'academic.basiced'), // the basic education module (server/basic-ed.js), for the menu
    // Finance's fee list, for the document fees' revenue items (staff only).
    ...(isStaff(user) ? { revenueItems: (data().finSettings.revenueItems || []).map((r) => ({ id: r.id, name: r.name, code: r.code, fund: r.fund })) } : {}),
  }));
  route('PUT', '/api/academic/settings', 'academic:academic.settings', ({ user, body }) => {
    const s = structuredClone(S());
    const range = (v, min, max, label) => {
      const n = Number(v);
      if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) fail(`${label} must be between ${min} and ${max}.`);
      return n;
    };
    if ('passingGrade' in body) s.passingGrade = range(body.passingGrade, 1, 5, 'Lowest passing grade');
    if (Array.isArray(body.scale)) {
      if (body.scale.length > 30) fail('A scale has at most 30 bands.');
      s.scale = body.scale.map((b) => ({ min: Number(b.min), grade: Number(b.grade), remark: text(b.remark, 40) })).sort((a, b) => b.min - a.min);
    }
    const problems = scaleProblems(s.scale, s.passingGrade);
    if (problems.length) fail(problems[0]);
    if (Array.isArray(body.requirements)) {
      const ids = new Set();
      s.requirements = body.requirements.filter((r) => text(r.name, 120)).map((r) => {
        let id = text(r.id, 40) || randomUUID().slice(0, 8);
        while (ids.has(id)) id = randomUUID().slice(0, 8); // two rows must not share an id
        ids.add(id);
        return { id, name: text(r.name, 120), for: (Array.isArray(r.for) ? r.for : []).filter((t) => STUDENT_TYPES.some(([k]) => k === t)) };
      });
    }
    if (body.fees) for (const d of DOCUMENT_TYPES) if (d.id in body.fees) s.fees[d.id] = range(body.fees[d.id] || 0, 0, 100000, `The ${d.name} fee`);
    // The enrollment workflow rules (each to confirm with the school).
    for (const k of ['postOnlyOfficial', 'recordOutsidePayments']) if (k in body) s[k] = Boolean(body[k]) && body[k] !== 'false';
    // A hold hiding grades: declined pending the DPO's answer (owner decision 2, 2026-11-30). Off is the only value.
    if ('holdsHideGrades' in body && Boolean(body.holdsHideGrades) && body.holdsHideGrades !== 'false') fail("Declined pending the DPO's answer: a hold does not hide the student's grades.");
    s.holdsHideGrades = false;
    if (body.feeItems && typeof body.feeItems === 'object') {
      for (const d of DOCUMENT_TYPES) {
        if (!(d.id in body.feeItems)) continue;
        const id = String(body.feeItems[d.id] || '');
        if (id && !(data().finSettings.revenueItems || []).some((r) => r.id === id)) fail(`The ${d.label} fee: that revenue item is not in Finance's fee list.`);
        s.feeItems[d.id] = id || null;
      }
    }
    for (const [k, label, max] of [['holdOffices', 'Offices that put holds', 20], ['printReasons', 'Reasons for printing without a request', 20]]) {
      if (!(k in body)) continue;
      const list = (Array.isArray(body[k]) ? body[k] : String(body[k] || '').split('\n')).map((x) => text(x, 80)).filter(Boolean);
      if (!list.length || list.length > max) fail(`${label}: give 1 to ${max}.`);
      s[k] = [...new Set(list)];
    }
    if (body.graduation && typeof body.graduation === 'object') s.graduation = checkGraduationSettings(body.graduation, s.graduation);
    if (body.registrar) s.registrar = { name: text(body.registrar.name, 120), title: text(body.registrar.title, 120) || 'University Registrar' };
    if ('incDays' in body) s.incDays = Math.round(range(body.incDays, 30, 1000, 'Days to complete an INC'));
    if (body.honors) {
      const h = { ...s.honors, ...body.honors };
      s.honors = { maxGwa: range(h.maxGwa, 1, 5, "Dean's list: GWA at most"), worstGrade: range(h.worstGrade, 1, 5, "Dean's list: no grade lower than"), minUnits: range(h.minUnits, 0, 60, "Dean's list: at least (units)") };
      if (s.honors.worstGrade > s.passingGrade) fail(`Dean's list: "no grade lower than" cannot be a failing grade (worse than ${Number(s.passingGrade).toFixed(2)}).`);
    }
    data().academicSettings = s;
    audit(user, 'Changed Academic settings');
    save();
    return s;
  });

  // ----- Colleges and programs -----
  route('GET', '/api/academic/colleges', 'academic', () => data().colleges.map((c) => ({ ...c, programs: data().programs.filter((p) => p.collegeId === c.id).map((p) => p.code) })));
  route('POST', '/api/academic/colleges', 'academic:academic.curricula', ({ user, body }) => {
    const code = text(body.code, 20).toUpperCase();
    const name = text(body.name, 120);
    if (!code || !name) fail('A college needs a code and a name.');
    if (data().colleges.some((c) => c.code === code)) fail(`There is already a college ${code}.`);
    const c = { id: randomUUID(), code, name, dean: text(body.dean, 120), createdAt: iso() };
    data().colleges.push(c);
    audit(user, `Added college ${code}`);
    save();
    return c;
  });
  route('PUT', '/api/academic/colleges/:id', 'academic:academic.curricula', ({ user, params, body }) => {
    const c = byId(data().colleges, params.id);
    if (!c) fail('College not found.', 404);
    if (body.name) c.name = text(body.name, 120);
    if ('dean' in body) c.dean = text(body.dean, 120);
    if (Array.isArray(body.programIds)) {
      for (const p of data().programs) {
        if (body.programIds.includes(p.id)) p.collegeId = c.id;
        else if (p.collegeId === c.id) p.collegeId = null;
      }
    }
    audit(user, `Changed college ${c.code}`);
    save();
    return c;
  });
  route('DELETE', '/api/academic/colleges/:id', 'academic:academic.curricula', ({ user, params }) => {
    const c = byId(data().colleges, params.id);
    if (!c) fail('College not found.', 404);
    for (const p of data().programs) if (p.collegeId === c.id) p.collegeId = null;
    data().colleges = data().colleges.filter((x) => x.id !== c.id);
    audit(user, `Removed college ${c.code}`);
    save();
    return { ok: true };
  });
  route('GET', '/api/academic/programs', 'academic', () => data().programs.map((p) => ({ id: p.id, code: p.code, name: p.name, collegeId: p.collegeId || null })));
  route('GET', '/api/academic/courses', 'academic', () => data().courses.filter((c) => c.status !== 'archived').map((c) => ({ id: c.id, code: c.code, title: c.title, units: c.units, labUnits: c.labUnits || 0, prerequisites: c.prerequisites || [], programIds: c.programIds || [] })));
  route('PUT', '/api/academic/courses/:id', 'academic:academic.curricula', ({ user, params, body }) => {
    const c = courseOf(params.id);
    if (!c) fail('Course not found.', 404);
    if ('labUnits' in body) {
      const lab = Number(body.labUnits);
      if (!(lab >= 0 && lab <= Number(c.units))) fail(`Laboratory units must be between 0 and ${c.units}.`);
      c.labUnits = lab;
    }
    audit(user, `Changed ${c.code} laboratory units to ${c.labUnits}`);
    save();
    return c;
  });

  // ----- Curricula -----
  const curriculumView = (c, full = false) => {
    const program = programOf(c.programId);
    const units = c.terms.reduce((a, t) => a + t.courseIds.reduce((b, id) => b + (Number(courseOf(id)?.units) || 0), 0), 0);
    const out = {
      id: c.id, code: c.code, series: c.series, major: c.major || '', status: c.status, notes: c.notes || '',
      program: program ? { id: program.id, code: program.code, name: program.name, collegeId: program.collegeId || null } : null,
      college: data().colleges.find((x) => x.id === program?.collegeId)?.name || '',
      subjects: c.terms.reduce((a, t) => a + t.courseIds.length, 0), units,
      students: data().users.filter((u) => u.curriculumId === c.id).length,
      postedAt: c.postedAt || null, updatedAt: c.updatedAt || c.createdAt,
    };
    if (!full) return out;
    // Prerequisites placed in the same or a later term than the subject that needs them.
    const position = new Map();
    for (const t of c.terms) for (const id of t.courseIds) position.set(id, t.year * 10 + termOrder(t.term));
    const warnings = [];
    out.terms = [...c.terms].sort((a, b) => a.year - b.year || termOrder(a.term) - termOrder(b.term)).map((t) => ({
      year: t.year, term: t.term,
      courses: t.courseIds.map((id) => {
        const co = courseOf(id);
        const prereqs = (co?.prerequisites || []).map((pid) => {
          const at = position.get(pid);
          const ok = at != null && at < t.year * 10 + termOrder(t.term);
          if (!ok) warnings.push(`${co?.code}: its prerequisite ${courseOf(pid)?.code || '?'} ${at == null ? 'is not in this curriculum' : 'comes in the same or a later term'}.`);
          return { id: pid, code: courseOf(pid)?.code || '?', ok };
        });
        return { id, code: co?.code || '?', title: co?.title || '(removed course)', units: Number(co?.units) || 0, labUnits: Number(co?.labUnits) || 0, prereqs };
      }),
    }));
    out.warnings = warnings;
    return out;
  };
  route('GET', '/api/academic/curricula', 'academic', ({ user }) => {
    const list = data().curricula.filter((c) => isStaff(user) || c.status === 'posted');
    return list.map((c) => curriculumView(c)).sort((a, b) => (a.program?.code || '').localeCompare(b.program?.code || '') || b.series.localeCompare(a.series));
  });
  route('GET', '/api/academic/curricula/:id', 'academic', ({ user, params }) => {
    const c = byId(data().curricula, params.id);
    if (!c || (!isStaff(user) && c.status !== 'posted' && user.curriculumId !== c.id)) fail('Curriculum not found.', 404);
    return curriculumView(c, true);
  });
  function cleanTerms(terms) {
    if (!Array.isArray(terms)) fail('Terms are missing.');
    const seen = new Set();
    const out = [];
    for (const t of terms) {
      const year = Number(t.year);
      if (!(year >= 1 && year <= 6)) fail('Year levels go from 1 to 6.');
      if (!TERMS.some((x) => x.id === t.term)) fail('Unknown term.');
      if (out.some((x) => x.year === year && x.term === t.term)) fail(`${year}-${t.term} appears twice.`);
      const courseIds = [];
      for (const id of Array.isArray(t.courseIds) ? t.courseIds : []) {
        const co = courseOf(id);
        if (!co) fail('A course in the curriculum no longer exists.');
        if (seen.has(id)) fail(`${co.code} appears more than once.`);
        seen.add(id);
        courseIds.push(id);
      }
      out.push({ year, term: t.term, courseIds });
    }
    return out;
  }
  route('POST', '/api/academic/curricula', 'academic:academic.curricula', ({ user, body }) => {
    const program = programOf(body.programId);
    if (!program) fail('Pick a program.');
    const series = text(body.series, 20);
    if (!series) fail('Give the curriculum series, e.g. 2026.');
    const code = text(body.code, 30).toUpperCase() || program.code;
    const major = text(body.major, 80);
    if (data().curricula.some((c) => c.programId === program.id && c.series === series && (c.major || '') === major)) fail(`${program.code} already has a ${series} curriculum${major ? ` for ${major}` : ''}.`);
    let terms = [];
    if (body.copyFrom) {
      const src = byId(data().curricula, body.copyFrom);
      if (!src) fail('The curriculum to copy was not found.');
      terms = structuredClone(src.terms);
    } else {
      const years = Math.min(6, Math.max(1, Number(body.years) || 4));
      for (let y = 1; y <= years; y++) for (const t of ['1', '2']) terms.push({ year: y, term: t, courseIds: [] });
    }
    const c = { id: randomUUID(), programId: program.id, code, series, major, status: 'draft', terms, notes: text(body.notes, 500), createdAt: iso(), updatedAt: iso() };
    data().curricula.push(c);
    audit(user, `Created curriculum ${code} ${series}`);
    save();
    return curriculumView(c, true);
  });
  route('PUT', '/api/academic/curricula/:id', 'academic:academic.curricula', ({ user, params, body }) => {
    const c = byId(data().curricula, params.id);
    if (!c) fail('Curriculum not found.', 404);
    if (c.status !== 'draft') fail('A posted curriculum is locked. Copy it to make a new series.');
    if ('terms' in body) c.terms = cleanTerms(body.terms);
    if ('code' in body) c.code = text(body.code, 30).toUpperCase() || c.code;
    if ('major' in body) c.major = text(body.major, 80);
    if ('notes' in body) c.notes = text(body.notes, 500);
    if ('series' in body && text(body.series, 20)) c.series = text(body.series, 20);
    c.updatedAt = iso();
    save();
    return curriculumView(c, true);
  });
  route('POST', '/api/academic/curricula/:id/post', 'academic:academic.curricula', ({ user, params }) => {
    const c = byId(data().curricula, params.id);
    if (!c) fail('Curriculum not found.', 404);
    if (c.status !== 'draft') fail('Only a draft can be posted.');
    if (!c.terms.some((t) => t.courseIds.length)) fail('Add subjects before posting.');
    Object.assign(c, { status: 'posted', postedAt: iso(), postedBy: user.name, updatedAt: iso() });
    audit(user, `Posted curriculum ${c.code} ${c.series}`);
    save();
    return curriculumView(c, true);
  });
  route('POST', '/api/academic/curricula/:id/retire', 'academic:academic.curricula', ({ user, params }) => {
    const c = byId(data().curricula, params.id);
    if (!c) fail('Curriculum not found.', 404);
    if (c.status !== 'posted') fail('Only a posted curriculum can be retired.');
    Object.assign(c, { status: 'retired', updatedAt: iso() });
    audit(user, `Retired curriculum ${c.code} ${c.series}`);
    save();
    return curriculumView(c, true);
  });
  route('DELETE', '/api/academic/curricula/:id', 'academic:academic.curricula', ({ user, params }) => {
    const c = byId(data().curricula, params.id);
    if (!c) fail('Curriculum not found.', 404);
    if (c.status !== 'draft') fail('Only a draft can be deleted; retire a posted curriculum instead.');
    if (data().users.some((u) => u.curriculumId === c.id)) fail('Students are assigned to this curriculum.');
    data().curricula = data().curricula.filter((x) => x.id !== c.id);
    audit(user, `Deleted draft curriculum ${c.code} ${c.series}`);
    save();
    return { ok: true };
  });

  // ----- Students -----
  route('GET', '/api/academic/students', 'academic:academic.view', ({ user, query, campusId }) => {
    const q = String(query.q || '').toLowerCase();
    let list = campusStudents(user, campusId);
    if (query.programId) list = list.filter((u) => u.programId === query.programId);
    if (query.yearLevel) list = list.filter((u) => String(u.yearLevel || 1) === String(query.yearLevel));
    if (q) list = list.filter((u) => [u.name, u.studentNo, u.email].some((v) => String(v || '').toLowerCase().includes(q)));
    let rows = list.map(studentRow);
    // The registration status in the current term (server/fees.js): enlisted, assessed, officially enrolled.
    const reg = ctx.fees?.statusMap(data().settings.currentTermId);
    if (reg) for (const r of rows) r.registration = reg.get(r.id) || 'none';
    if (query.registration) rows = rows.filter((r) => r.registration === query.registration);
    if (query.filter === 'no-curriculum') rows = rows.filter((r) => !r.curriculumId);
    if (query.filter === 'requirements') rows = rows.filter((r) => r.requirements.done < r.requirements.total);
    if (query.filter === 'inc') rows = rows.filter((r) => r.inc > 0);
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  });

  function fullRecord(st, viewer) {
    const d = data();
    const p = profileOf(st.id) || { studentType: 'old', requirements: {}, education: [] };
    const recs = records(st.id).map(recordView);
    const terms = [...new Set(recs.map((r) => r.termId || r.termName))].map((t) => {
      const list = recs.filter((r) => (r.termId || r.termName) === t);
      return { termId: list[0].termId || null, termName: list[0].termName, records: list.sort((a, b) => a.courseCode.localeCompare(b.courseCode)), gwa: gwa(list), units: list.reduce((a, r) => a + (r.passed ? Number(r.units) : 0), 0) };
    }).sort((a, b) => String(byId(d.terms, a.termId)?.startDate || a.termName).localeCompare(String(byId(d.terms, b.termId)?.startDate || b.termName)));
    const current = d.enrollments.filter((e) => e.studentId === st.id && e.termId === d.settings.currentTermId && ['enrolled', 'pending', 'completed'].includes(e.status)).map((e) => {
      const s = byId(d.sections, e.sectionId);
      const c = courseOf(s?.courseId);
      return { id: e.id, status: e.status, code: c?.code, title: c?.title, units: Number(c?.units) || 0, section: s?.name, room: s?.room || '', meetings: s?.meetings || [], teacher: byId(d.users, s?.teacherId)?.name || '' };
    });
    const out = {
      student: { id: st.id, name: st.name, studentNo: st.studentNo || '', email: st.email || '', yearLevel: st.yearLevel || 1, programId: st.programId || null, program: programOf(st.programId) ? { code: programOf(st.programId).code, name: programOf(st.programId).name } : null, curriculumId: st.curriculumId || null, campus: d.campuses.find((c) => c.id === campusOf(st))?.name || '' },
      profile: p,
      names: nameParts(st, p),
      requirements: requirementsFor(p),
      evaluation: evaluation(st),
      terms,
      current: { termId: d.settings.currentTermId, termName: termName(d.settings.currentTermId), classes: current, units: current.reduce((a, c) => a + c.units, 0), registration: ctx.fees && d.settings.currentTermId ? ctx.fees.statusOf(st, d.settings.currentTermId) : null },
      requests: d.documentRequests.filter((r) => r.studentId === st.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(requestView),
      changes: d.gradeChanges.filter((g) => g.studentId === st.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
    if (viewer.role !== 'student') {
      out.history = d.auditLog.filter((a) => a.studentId === st.id).slice(-50).reverse();
      out.holds = (d.studentHolds || []).filter((h) => h.studentId === st.id).sort((a, b) => b.placedAt.localeCompare(a.placedAt));
      out.holdOffices = S().holdOffices;
      out.printReasons = S().printReasons;
    }
    return out;
  }
  route('GET', '/api/academic/students/:id', 'academic:academic.view', ({ user, params }) => fullRecord(reachStudent(user, params.id), user));

  route('PUT', '/api/academic/students/:id', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const p = ensureProfile(st);
    const fields = ['lastName', 'firstName', 'middleName', 'suffix', 'lrn', 'sex', 'civilStatus', 'citizenship', 'religion', 'address', 'contactNo', 'guardianName', 'guardianContact', 'previousSchool', 'priorDegree'];
    for (const f of fields) {
      if (!(f in body)) continue;
      const v = text(body[f], 160);
      // Free higher education looks at these two (server/fees.js): a change is kept in the history.
      if (['citizenship', 'priorDegree'].includes(f) && v !== (p[f] || '')) audit(user, `Changed ${f === 'citizenship' ? 'citizenship' : 'earlier bachelor\'s degree'} from "${p[f] || 'none'}" to "${v || 'none'}"`, { studentId: st.id });
      p[f] = v;
    }
    if ('birthDate' in body) {
      if (body.birthDate && !DATE_RE.test(body.birthDate)) fail('Birth date must be a date.');
      p.birthDate = body.birthDate || '';
    }
    // The student's answer at registration, "first undergraduate degree?" (free higher education).
    if ('firstDegree' in body) {
      const v = String(body.firstDegree || '');
      if (v && !['yes', 'no'].includes(v)) fail('First undergraduate degree: yes, no, or not known.');
      if (v !== (p.firstDegree || '')) audit(user, `Changed "first undergraduate degree" from ${p.firstDegree || 'not known'} to ${v || 'not known'}`, { studentId: st.id });
      p.firstDegree = v;
    }
    if ('sex' in body && p.sex && !['Male', 'Female'].includes(p.sex)) fail('Sex is Male or Female (as on the PSA birth certificate).');
    if ('studentType' in body) {
      if (!STUDENT_TYPES.some(([k]) => k === body.studentType)) fail('Unknown student type.');
      p.studentType = body.studentType;
    }
    if (Array.isArray(body.education)) p.education = body.education.slice(0, 6).map((e) => ({ level: text(e.level, 40), school: text(e.school, 160), year: text(e.year, 20) }));
    if ('programId' in body && body.programId !== st.programId) {
      if (body.programId && !programOf(body.programId)) fail('Program not found.');
      audit(user, `Changed program from ${programOf(st.programId)?.code || 'none'} to ${programOf(body.programId)?.code || 'none'}`, { studentId: st.id });
      st.programId = body.programId || null;
    }
    if ('curriculumId' in body && body.curriculumId !== st.curriculumId) {
      const c = body.curriculumId ? byId(data().curricula, body.curriculumId) : null;
      if (body.curriculumId && !c) fail('Curriculum not found.');
      if (c && c.status !== 'posted') fail('Assign a posted curriculum.');
      if (c && st.programId && c.programId !== st.programId) fail(`That curriculum is for ${programOf(c.programId)?.code}, not the student's program.`);
      audit(user, `Assigned curriculum ${c ? `${c.code} ${c.series}` : 'none'}`, { studentId: st.id });
      st.curriculumId = c?.id || null;
    }
    if ('yearLevel' in body && Number(body.yearLevel) !== Number(st.yearLevel)) {
      const y = Number(body.yearLevel);
      if (!(y >= 1 && y <= 6)) fail('Year level is 1 to 6.');
      audit(user, `Changed year level from ${st.yearLevel || 1} to ${y}`, { studentId: st.id });
      st.yearLevel = y;
    }
    p.updatedAt = iso();
    save();
    return fullRecord(st, user);
  });

  route('PUT', '/api/academic/students/:id/requirements', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const p = ensureProfile(st);
    for (const [id, on] of Object.entries(body.requirements || {})) {
      const req = S().requirements.find((r) => r.id === id);
      if (!req) continue;
      if (on && !p.requirements[id]) {
        p.requirements[id] = { at: iso(), by: user.name };
        audit(user, `Received requirement: ${req.name}`, { studentId: st.id });
      } else if (!on && p.requirements[id]) {
        delete p.requirements[id];
        audit(user, `Removed requirement: ${req.name}`, { studentId: st.id });
      }
    }
    save();
    return requirementsFor(p);
  });

  // Subjects taken elsewhere (transferees) or before ATLAS: credited onto the record.
  route('POST', '/api/academic/students/:id/credits', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const c = courseOf(body.courseId);
    if (!c) fail('Pick the subject to credit.');
    if (records(st.id).some((r) => r.courseId === c.id && r.passed)) fail(`${c.code} is already passed or credited.`);
    const grade = body.grade === '' || body.grade == null ? null : Number(body.grade);
    if (grade != null && !(grade >= 1 && grade <= S().passingGrade)) fail(`A credited grade is between 1.00 and ${Number(S().passingGrade).toFixed(2)}.`);
    const school = text(body.school, 160);
    if (!school) fail('Name the school where the subject was taken.');
    const r = {
      id: randomUUID(), studentId: st.id, campusId: campusOf(st), termId: null, termName: text(body.termName, 60) || 'Credited',
      courseId: c.id, courseCode: c.code, courseTitle: c.title, units: Number(c.units) || 0, percent: null, grade,
      remark: 'credited', passed: true, source: 'credited', school, originalCode: text(body.originalCode, 30),
      postedAt: iso(), postedBy: user.name, history: [],
    };
    data().academicRecords.push(r);
    // A credited subject is a grade on the permanent record: the entry also goes to the sealed trail, as graduations do.
    audit(user, `Credited ${c.code} from ${school}${grade != null ? ` (${grade.toFixed(2)})` : ''}`, { studentId: st.id, seal: [r.originalCode ? `Taken as ${r.originalCode}` : '', r.termName !== 'Credited' ? r.termName : '', `${r.units} unit${r.units === 1 ? '' : 's'}`].filter(Boolean).join(' · ') });
    save();
    return recordView(r);
  });

  // ----- Grade sheets: Learn's final grades → teacher submits → dean approves → registrar posts -----
  // While a page is read, a section's sheet and enrollments come from indexes made once (server/util.js), not a
  // search of every grade sheet and enrollment for each section.
  const sheetOf = (sectionId) => findBy(data().gradeSheets, 'sectionId', sectionId) || null;
  function sheetRows(section) {
    const d = data();
    return rowsWith(d.enrollments, 'sectionId', section.id).filter((e) => ['enrolled', 'completed'].includes(e.status)).map((e) => {
      const st = byId(d.users, e.studentId);
      const eq = e.status === 'completed' ? equivalent(e.finalGrade, S().scale, S().passingGrade) : null;
      return { studentId: e.studentId, enrollmentId: e.id, name: st?.name || '?', studentNo: st?.studentNo || '', percent: e.status === 'completed' ? e.finalGrade : null, grade: eq?.grade ?? null, remark: eq ? (eq.passed ? 'passed' : 'failed') : null };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  // Each student's registration for the class's term (server/fees.js): officially enrolled, assessed,
  // enlisted or not registered. Students not officially enrolled can be graded, and are flagged (E3).
  const regStatus = (studentId, termId) => {
    const st = byId(data().users, studentId);
    return st && ctx.fees && termId ? ctx.fees.statusOf(st, termId) : 'enrolled';
  };
  const postedRecord = (g, studentId) => data().academicRecords.find((r) => r.gradeSheetId === g.id && r.studentId === studentId) || null;
  function sheetView(section, withRows = false) {
    const d = data();
    const c = courseOf(section.courseId);
    const g = sheetOf(section.id);
    const live = sheetRows(section);
    const out = {
      sectionId: section.id, code: c?.code || '?', title: c?.title || '', units: Number(c?.units) || 0, section: section.name, termId: section.termId, termName: termName(section.termId),
      teacher: byId(d.users, section.teacherId)?.name || '', campusId: section.campusId, room: section.room || '',
      program: (c?.programIds || []).map((id) => programOf(id)?.code).filter(Boolean).join(', '),
      status: g?.status || 'none', sheetId: g?.id || null, note: g?.note || '',
      submittedAt: g?.submittedAt || null, submittedBy: g?.submittedBy || '', approvedAt: g?.approvedAt || null, approvedBy: g?.approvedBy || '', postedAt: g?.postedAt || null, postedBy: g?.postedBy || '',
      students: live.length, graded: live.filter((r) => r.percent != null).length,
    };
    // How the class's grade was weighted (LMS-PL-10): as submitted, or as it stands while the sheet is open.
    out.weights = g?.weights && g.status !== 'returned' ? g.weights : weightsSummary(d, section.id, ctx.today());
    if (withRows) {
      const rows = g && g.status !== 'returned' ? g.rows : live.map((r) => ({ ...r, inc: false }));
      out.rows = rows.map((r) => {
        const registration = regStatus(r.studentId, section.termId);
        const rec = g && g.status === 'posted' ? postedRecord(g, r.studentId) : null;
        const override = (g?.overrides || []).find((o) => o.studentId === r.studentId);
        return { ...r, registration, official: registration === 'enrolled', posted: Boolean(rec), override: override ? { reason: override.reason, by: override.by } : null };
      });
      out.notOfficial = out.rows.filter((r) => !r.official && !r.posted).length;
      out.unposted = g?.status === 'posted' ? out.rows.filter((r) => !r.posted).length : 0;
      out.postOnlyOfficial = S().postOnlyOfficial !== false;
    }
    if (withRows && g) out.trail = g.trail || [];
    return out;
  }
  route('GET', '/api/academic/grade-sheets', 'academic', ({ user, query, campusId }) => {
    if (user.role === 'student') fail('Not for students.', 403);
    if (isStaff(user) && !userCan(user, 'academic.view')) fail('Your account does not have access to this.', 403);
    // A status to work on (waiting for approval, to post, returned) lists every term unless one is picked.
    const termId = query.termId === 'all' || (!query.termId && ['submitted', 'approved', 'returned'].includes(query.status)) ? null : query.termId || data().settings.currentTermId;
    const list = data().sections.filter((s) => (!termId || s.termId === termId) && s.status !== 'cancelled' && (user.role === 'teacher' ? s.teacherId === user.id : s.campusId === campusId))
      .filter((s) => !query.status || (sheetOf(s.id)?.status || 'none') === query.status); // a status: only those sheets are worked out
    const rows = list.map((s) => sheetView(s));
    return { termId, terms: data().terms.map((t) => ({ id: t.id, name: t.name })), sheets: rows.sort((a, b) => a.code.localeCompare(b.code) || a.section.localeCompare(b.section)) };
  });
  route('GET', '/api/academic/grade-sheets/:sectionId', 'academic', ({ user, params }) => sheetView(reachSection(user, params.sectionId), true));

  route('POST', '/api/academic/grade-sheets/:sectionId/submit', 'academic', ({ user, params, body }) => {
    const s = reachSection(user, params.sectionId);
    if (user.role !== 'teacher' && !userCan(user, 'academic.records')) fail('Only the teacher or the registrar submits a grade sheet.', 403);
    const g = sheetOf(s.id);
    if (g && !['returned'].includes(g.status)) fail(g.status === 'posted' ? 'This grade sheet is already posted.' : 'This grade sheet is already submitted.');
    const inc = new Set(Array.isArray(body.inc) ? body.inc : []);
    const rows = sheetRows(s).map((r) => (inc.has(r.studentId) ? { ...r, percent: null, grade: null, remark: 'inc' } : r));
    if (!rows.length) fail('There are no students in this class.');
    const missing = rows.filter((r) => r.remark == null);
    if (missing.length) fail(`${missing.length} student${missing.length === 1 ? ' has' : 's have'} no final grade yet. Give final grades in Learn (Grades), or mark them INC.`);
    const sheet = g || { id: randomUUID(), sectionId: s.id, termId: s.termId, campusId: s.campusId, createdAt: iso(), trail: [] };
    Object.assign(sheet, { rows, status: 'submitted', note: '', submittedAt: iso(), submittedBy: user.name, approvedAt: null, approvedBy: '' });
    sheet.weights = weightsSummary(data(), s.id, ctx.today()); // the weights the grades were worked out with, for the dean
    sheet.trail.push({ at: iso(), by: user.name, action: 'Submitted' });
    if (!g) data().gradeSheets.push(sheet);
    audit(user, `Submitted grade sheet ${courseOf(s.courseId)?.code} ${s.name}`);
    tell(deciders('grades.approve', s.campusId), user, { kind: 'gradesheet.submitted', title: `${user.name} ${g ? 'resubmitted' : 'submitted'} the grade sheet for ${sheetName(s)}`, body: `${courseOf(s.courseId)?.title || ''} · ${termName(s.termId)} · Waiting for your approval`, link: sheetLink(s) });
    save();
    return sheetView(s, true);
  });
  const sheetById = (user, id) => {
    const g = byId(data().gradeSheets, id);
    if (!g) fail('Grade sheet not found.', 404);
    return { g, s: reachSection(user, g.sectionId) };
  };
  route('POST', '/api/academic/grade-sheets/:id/approve', 'academic:grades.approve', ({ user, params, body }) => {
    const { g, s } = sheetById(user, params.id);
    sheetAsSeen(g, body.expect);
    if (g.status !== 'submitted') fail('Only a submitted grade sheet can be approved.');
    Object.assign(g, { status: 'approved', approvedAt: iso(), approvedBy: user.name });
    g.trail.push({ at: iso(), by: user.name, action: 'Approved' });
    audit(user, `Approved grade sheet ${courseOf(s.courseId)?.code} ${s.name}`);
    tell([s.teacherId], user, { kind: 'gradesheet.approved', title: `${user.name} approved your grade sheet for ${sheetName(s)}`, body: `${termName(s.termId)} · The registrar posts it to the students' records next`, link: sheetLink(s) });
    tell(deciders('academic.records', s.campusId, [s.teacherId]), user, { kind: 'gradesheet.approved', title: `${user.name} approved the grade sheet for ${sheetName(s)}`, body: `${termName(s.termId)} · Waiting for you to post it`, link: sheetLink(s) });
    save();
    return sheetView(s, true);
  });
  route('POST', '/api/academic/grade-sheets/:id/return', 'academic', ({ user, params, body }) => {
    if (!userCan(user, 'grades.approve') && !userCan(user, 'academic.records')) fail('Your account does not have access to this.', 403);
    const { g, s } = sheetById(user, params.id);
    sheetAsSeen(g, body.expect);
    if (!['submitted', 'approved'].includes(g.status)) fail('Only a submitted or approved grade sheet can be returned.');
    const note = text(body.note, 500);
    if (!note) fail('Say why it is returned, so the teacher knows what to fix.');
    Object.assign(g, { status: 'returned', note });
    g.trail.push({ at: iso(), by: user.name, action: 'Returned', note });
    audit(user, `Returned grade sheet ${courseOf(s.courseId)?.code} ${s.name}: ${note}`);
    tell([s.teacherId], user, { kind: 'gradesheet.returned', title: `${user.name} returned your grade sheet for ${sheetName(s)}`, body: `${termName(s.termId)} · Reason: ${note}`, link: sheetLink(s) });
    save();
    return sheetView(s, true);
  });
  // Posting (E3): with "Grades post only for officially enrolled students" on (the default), students
  // not officially enrolled are skipped unless the poster includes them (some, or all) with a reason,
  // kept in the audit. A posted sheet with students left out is posted again for them later (once
  // they are officially enrolled, or with a reason).
  route('POST', '/api/academic/grade-sheets/:id/post', 'academic:academic.records', ({ user, params, body }) => {
    const { g, s } = sheetById(user, params.id);
    const waiting = g.rows.filter((r) => !postedRecord(g, r.studentId));
    if (!(g.status === 'approved' || (g.status === 'posted' && waiting.length))) fail(g.status === 'posted' ? 'Every grade on this sheet is posted.' : 'Only an approved grade sheet can be posted.');
    const c = courseOf(s.courseId);
    const rule = S().postOnlyOfficial !== false;
    const includeAll = body.includeAll === true || body.includeAll === 'true';
    const include = new Set(Array.isArray(body.include) ? body.include.map(String) : []);
    const reason = text(body.reason, 500);
    const toPost = [];
    const skipped = [];
    const overrides = [];
    for (const row of waiting) {
      const status = regStatus(row.studentId, s.termId);
      if (!rule || status === 'enrolled') toPost.push(row);
      else if (includeAll || include.has(row.studentId)) {
        toPost.push(row);
        overrides.push({ row, status });
      } else skipped.push(row);
    }
    if (overrides.length && reason.length < 5) fail('Give the reason for posting grades of students who are not officially enrolled (it is kept in the audit).');
    if (!toPost.length) fail(`${skipped.length === 1 ? 'The student left is not' : `None of the ${skipped.length} students left is`} officially enrolled. Post ${skipped.length === 1 ? 'the grade' : 'them'} anyway with a reason, or once ${skipped.length === 1 ? 'the student is' : 'they are'} officially enrolled.`);
    const first = g.status === 'approved';
    for (const row of toPost) {
      const st = byId(data().users, row.studentId);
      data().academicRecords.push({
        id: randomUUID(), studentId: row.studentId, campusId: s.campusId, termId: s.termId, termName: termName(s.termId),
        courseId: c.id, courseCode: c.code, courseTitle: c.title, units: Number(c.units) || 0, sectionId: s.id, gradeSheetId: g.id,
        percent: row.percent, grade: row.grade, remark: row.remark, passed: row.remark === 'passed', source: 'grade-sheet',
        incDeadline: row.remark === 'inc' ? new Date(Date.now() + S().incDays * 86400000).toISOString().slice(0, 10) : null,
        postedAt: iso(), postedBy: user.name, history: [],
      });
      const o = overrides.find((x) => x.row === row);
      audit(user, `Posted ${c.code}: ${row.remark === 'inc' ? 'INC' : `${row.grade?.toFixed(2)} (${row.percent})`}${o ? ` (not officially enrolled: ${REGISTRATION_STATUS[o.status] || o.status}; posted anyway: ${reason})` : ''}`, { studentId: st?.id });
      if (o) (g.overrides ||= []).push({ studentId: row.studentId, status: o.status, reason, by: user.name, at: iso() });
    }
    if (first) Object.assign(g, { status: 'posted', postedAt: iso(), postedBy: user.name });
    g.skipped = skipped.map((r) => r.studentId);
    const note = [overrides.length ? `${overrides.length} not officially enrolled, posted anyway: ${reason}` : '', skipped.length ? `${skipped.length} not officially enrolled, not posted` : ''].filter(Boolean).join('; ');
    g.trail.push({ at: iso(), by: user.name, action: first ? 'Posted' : `Posted ${toPost.length} more`, ...(note ? { note } : {}) });
    if (first) tell([s.teacherId], user, { kind: 'gradesheet.posted', title: `${user.name} posted your grade sheet for ${sheetName(s)}`, body: `${termName(s.termId)} · ${skipped.length ? `${toPost.length} grades are on the students' records; ${skipped.length} wait until the students are officially enrolled` : 'The grades are on the students\' records'}`, link: sheetLink(s) });
    tell(toPost.map((r) => r.studentId), user, { kind: 'grade.posted', title: `Your final grade in ${c.code} is posted`, body: `${c.title} · ${termName(s.termId)} · See it under My grades`, link: '/academic/#/me/grades' });
    save();
    return { ...sheetView(s, true), postedNow: toPost.length, skippedNow: skipped.length };
  });

  // ----- Grade changes (rectification, completing an INC): requested, then approved by someone else -----
  const gradeText = (g) => (g.remark === 'dropped' ? 'dropped' : g.remark === 'inc' ? 'INC' : g.grade != null ? `${Number(g.grade).toFixed(2)}${g.percent != null ? ` (${g.percent})` : ''}` : g.remark || 'no grade');
  const changeText = (c) => `${c.termName ? `${c.termName} · ` : ''}from ${gradeText(c.from)} to ${gradeText(c.to)}`;
  route('POST', '/api/academic/records/:id/changes', 'academic:academic.records', ({ user, params, body }) => {
    const r = byId(data().academicRecords, params.id);
    if (!r) fail('Record not found.', 404);
    reachStudent(user, r.studentId);
    if (r.source === 'credited') fail('Credited subjects are corrected by removing and crediting again.');
    if (data().gradeChanges.some((x) => x.recordId === r.id && x.status === 'pending')) fail('A change for this grade is already waiting for approval.');
    const reason = text(body.reason, 500);
    if (!reason) fail('Give the reason for the change.');
    let to;
    if (body.remark === 'dropped') to = { percent: null, grade: null, remark: 'dropped', passed: false };
    else if (r.source === 'legacy') {
      // An old record has the grade itself, not a percentage: the corrected grade is typed as the paper record gives it.
      const g = Number(body.grade);
      if (body.grade === '' || body.grade == null || !(g >= 1 && g <= 5)) fail('Enter the corrected grade (1.00 to 5.00) as the old record gives it.');
      to = { percent: null, grade: g, remark: g <= S().passingGrade ? 'passed' : 'failed', passed: g <= S().passingGrade };
    } else {
      const pct = Number(body.percent);
      if (!(pct >= 0 && pct <= 100) || body.percent === '' || body.percent == null) fail('Enter the corrected percentage (0–100).');
      const eq = equivalent(pct, S().scale, S().passingGrade);
      to = { percent: pct, grade: eq.grade, remark: eq.passed ? 'passed' : 'failed', passed: eq.passed };
    }
    const change = {
      id: randomUUID(), recordId: r.id, studentId: r.studentId, courseCode: r.courseCode, termName: r.termName,
      kind: r.remark === 'inc' ? 'inc' : 'rectification', from: { percent: r.percent, grade: r.grade, remark: r.remark }, to, reason,
      status: 'pending', requestedBy: user.name, requestedById: user.id, createdAt: iso(),
    };
    data().gradeChanges.push(change);
    // Asking for, approving or rejecting a change of a posted grade is kept in the sealed trail too, with the grade before and after.
    audit(user, `Requested ${change.kind === 'inc' ? 'INC completion' : 'grade change'} for ${r.courseCode}: ${reason}`, { studentId: r.studentId, seal: changeText(change) });
    tell(deciders('grades.approve', campusOf(byId(data().users, r.studentId) || {}), [user.id]), user, { kind: 'gradechange.requested', title: `${user.name} asked to ${change.kind === 'inc' ? 'complete an INC' : 'change a grade'} in ${r.courseCode}`, body: `${byId(data().users, r.studentId)?.name || 'A student'} · ${r.termName} · Waiting for your approval`, link: '/academic/#/changes' });
    save();
    return change;
  });
  route('GET', '/api/academic/changes', 'academic:academic.view', ({ user, query, campusId }) => data().gradeChanges
    .filter((c) => (!query.status || c.status === query.status) && byId(data().users, c.studentId)?.campusIds?.includes(campusId))
    .map((c) => ({ ...c, student: { id: c.studentId, name: byId(data().users, c.studentId)?.name || '?', studentNo: byId(data().users, c.studentId)?.studentNo || '' } }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  route('POST', '/api/academic/changes/:id/:decision', 'academic:grades.approve', ({ user, params, body }) => {
    const c = byId(data().gradeChanges, params.id);
    if (!c) fail('Change not found.', 404);
    reachStudent(user, c.studentId);
    if (!['approve', 'reject'].includes(params.decision)) fail('Not found.', 404);
    changeAsSeen(c, body.expect);
    if (c.status !== 'pending') fail('This change was already decided.');
    if (c.requestedById === user.id) fail('Someone other than the person who asked for a change must approve it.', 403);
    c.status = params.decision === 'approve' ? 'approved' : 'rejected';
    Object.assign(c, { decidedBy: user.name, decidedAt: iso(), note: text(body.note, 300) });
    if (c.status === 'approved') {
      const r = byId(data().academicRecords, c.recordId);
      r.history.push({ at: iso(), from: c.from, to: c.to, reason: c.reason, requestedBy: c.requestedBy, approvedBy: user.name });
      Object.assign(r, c.to, { source: r.source, incDeadline: null, changedAt: iso() });
    }
    audit(user, `${c.status === 'approved' ? 'Approved' : 'Rejected'} grade change for ${c.courseCode}`, { studentId: c.studentId, seal: `${changeText(c)} · asked by ${c.requestedBy}${c.note ? ` · ${c.note}` : ''}` });
    tell([c.requestedById], user, { kind: `gradechange.${c.status}`, title: `${user.name} ${c.status} your ${c.kind === 'inc' ? 'INC completion' : 'grade change'} in ${c.courseCode}`, body: [byId(data().users, c.studentId)?.name, c.termName, c.note && (c.status === 'rejected' ? `Reason: ${c.note}` : c.note)].filter(Boolean).join(' · '), link: '/academic/#/changes' });
    if (c.status === 'approved') tellCorrected(c, user);
    save();
    return c;
  });
  // The student, and the parents who see grades, hear that a grade on the record changed; not which grade.
  function tellCorrected(c, user) {
    const st = byId(data().users, c.studentId);
    const what = c.kind === 'inc' ? ['Your INC', 'is completed', `${st?.name}'s INC`] : ['Your grade', 'was corrected', `${st?.name}'s grade`];
    const body = `${c.termName ? `${c.termName} · ` : ''}See it under `;
    tell([c.studentId], user, { kind: 'grade.corrected', title: `${what[0]} in ${c.courseCode} ${what[1]}`, body: `${body}Grades`, link: '/academic/#/me/grades' });
    // Parents see the classes ATLAS has a seat for.
    if (!byId(data().academicRecords, c.recordId)?.sectionId || !moduleOn(data().modules, 'grades', 'guardian')) return;
    const parents = data().guardianLinks.filter((l) => l.studentId === c.studentId && l.status === 'active' && l.views?.grades).map((l) => l.guardianId);
    tell(parents, user, { system: 'lms', kind: 'grade.corrected', title: `${what[2]} in ${c.courseCode} ${what[1]}`, body: `${body}Grades`, link: `/lms/#/children/${c.studentId}/grades` });
  }

  // ----- Documents: requests, issuing, verification -----
  // Settings → Numbering (DR2026-00001 by default); a new series continues after this year's requests.
  const nextRef = () => nextNumber(data(), 'documentRequest');
  function newRequest(user, st, body) {
    const t = docType(body.type);
    if (!t) fail('Pick the document.');
    const copies = Math.min(10, Math.max(1, Number(body.copies) || 1));
    const purpose = text(body.purpose, 200);
    if (!purpose) fail('Say what the document is for (e.g. employment, scholarship, transfer).');
    const fee = (S().fees[t.id] ?? t.fee) * copies;
    const r = {
      id: randomUUID(), refNo: nextRef(), studentId: st.id, campusId: campusOf(st), type: t.id, copies, purpose, fee,
      status: fee ? 'requested' : 'paid', orNo: '', orderId: null, history: [{ at: iso(), by: user.name, status: 'requested' }], createdAt: iso(), updatedAt: iso(),
    };
    data().documentRequests.push(r);
    audit(user, `Requested ${t.label} ×${copies} (${r.refNo})`, { studentId: st.id });
    // A fee: an order of payment in the cashier's queue (E4). Without a revenue item for the fee yet,
    // the request waits; the registrar makes the order once Settings → Document fees has one.
    if (fee) {
      try {
        requestOrder(user, r);
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
      }
    }
    save();
    return r;
  }
  // The order of payment of a request with a fee (server/fees.js documentOrder): one at a time.
  const orderOf = (r) => (r.orderId ? data().ordersOfPayment.find((o) => o.id === r.orderId) || null : null);
  function requestOrder(user, r) {
    const itemId = S().feeItems?.[r.type];
    if (!ctx.fees) return null;
    if (!itemId) fail(`The ${docType(r.type)?.label || 'document'} fee has no revenue item yet. Pick the one it is collected under in Academic → Settings → Document fees, then make the order of payment.`);
    const op = ctx.fees.documentOrder(user, r, { label: `${docType(r.type)?.label || r.type} ×${r.copies} (${r.refNo})`, itemId, amount: r.fee });
    r.orderId = op.id;
    r.orderNo = op.no;
    r.history.push({ at: iso(), by: user.name, status: 'requested', note: `Order of payment ${op.no}: pay at the cashier` });
    tell([r.studentId], user, { kind: 'request.order', title: `Order of payment ${op.no} for your ${docType(r.type)?.label || 'document'} (${r.refNo})`, body: `₱${r.fee} · Pay at the cashier with this number`, link: '/academic/#/me/requests' });
    return op;
  }
  const requestView = (r) => {
    const st = byId(data().users, r.studentId);
    const op = orderOf(r);
    return {
      ...r, typeLabel: docType(r.type)?.label || r.type, student: { id: r.studentId, name: st?.name || '?', studentNo: st?.studentNo || '' },
      order: op ? { id: op.id, no: op.no, status: ctx.fees?.orderStatus(op) || 'open', total: op.total } : null,
      holds: activeHolds(r.studentId).map((h) => ({ office: h.office, reason: h.reason })),
    };
  };
  // The cashier issued the O.R. for a request's order of payment (server/fees.js): the request is paid.
  ctx.documentPaid = (op, receipt, user) => {
    const r = byId(data().documentRequests, op.requestId);
    if (!r || r.status !== 'requested') return;
    Object.assign(r, { status: 'paid', orNo: receipt.no, paidVia: 'cashier', updatedAt: iso() });
    r.history.push({ at: iso(), by: user.name, status: 'paid', note: `O.R. ${receipt.no} (order of payment ${op.no})` });
    audit(user, `Paid: ${docType(r.type)?.label} (${r.refNo}), O.R. ${receipt.no} at the cashier`, { studentId: r.studentId });
    tell([r.studentId], user, { kind: 'request.paid', title: `Payment for your ${docType(r.type)?.label || 'document'} (${r.refNo}) is received`, body: `O.R. ${receipt.no} · The registrar prepares it next`, link: '/academic/#/me/requests' });
    tell(deciders('academic.records', r.campusId), user, { kind: 'request.paid', title: `${r.refNo} is paid: ${docType(r.type)?.label || 'document'}`, body: `${byId(data().users, r.studentId)?.name || 'A student'} · O.R. ${receipt.no} · Ready to prepare`, link: '/academic/#/requests?status=open' });
  };
  // Its O.R. was cancelled (Finance): a request not yet being prepared goes back to unpaid.
  ctx.documentUnpaid = (op, receipt, user) => {
    const r = byId(data().documentRequests, op.requestId);
    if (!r) return;
    if (r.status === 'paid' && r.orNo === receipt.no) {
      Object.assign(r, { status: 'requested', orNo: '', paidVia: null, updatedAt: iso() });
      r.history.push({ at: iso(), by: user.name, status: 'requested', note: `O.R. ${receipt.no} was cancelled: unpaid again` });
    } else r.history.push({ at: iso(), by: user.name, status: r.status, note: `O.R. ${receipt.no} was cancelled after the request moved on` });
    audit(user, `O.R. ${receipt.no} for ${r.refNo} was cancelled`, { studentId: r.studentId });
  };
  route('GET', '/api/academic/requests', 'academic:academic.view', ({ query, campusId }) => data().documentRequests
    .filter((r) => r.campusId === campusId && (!query.status || (query.status === 'open' ? !['released', 'cancelled'].includes(r.status) : r.status === query.status)))
    .map(requestView).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  route('POST', '/api/academic/requests', 'academic:academic.records', ({ user, body }) => requestView(newRequest(user, reachStudent(user, body.studentId), body)));
  // The order of payment for an unpaid request without an open one (e.g. made before its revenue item was set).
  route('POST', '/api/academic/requests/:id/order', 'academic:academic.records', ({ user, params }) => {
    const r = byId(data().documentRequests, params.id);
    if (!r) fail('Request not found.', 404);
    reachStudent(user, r.studentId);
    if (r.status !== 'requested') fail('Only an unpaid request gets an order of payment.');
    const op = orderOf(r);
    if (op && ['open', 'partial'].includes(ctx.fees?.orderStatus(op))) fail(`Order of payment ${op.no} is already open for this request.`);
    requestOrder(user, r);
    save();
    return requestView(r);
  });
  route('PUT', '/api/academic/requests/:id', 'academic:academic.records', ({ user, params, body }) => {
    const r = byId(data().documentRequests, params.id);
    if (!r) fail('Request not found.', 404);
    reachStudent(user, r.studentId);
    const next = { pay: 'paid', process: 'processing', ready: 'ready', release: 'released', cancel: 'cancelled' }[body.action];
    if (!next) fail('Unknown action.');
    const from = { paid: ['requested'], processing: ['paid'], ready: ['processing', 'paid'], released: ['ready'], cancelled: ['requested', 'paid', 'processing', 'ready'] }[next];
    if (!from.includes(r.status)) fail(`A request that is ${REQUEST_STATUS[r.status].toLowerCase()} cannot be marked ${REQUEST_STATUS[next].toLowerCase()}.`);
    let note = body.orNo || body.releasedTo || body.reason || '';
    if (next === 'paid') {
      // Payments are received by the cashier from the order of payment (E4). Typing an O.R. issued
      // outside ATLAS is allowed only by the setting, with the reason, and is audited.
      if (!S().recordOutsidePayments) fail('The cashier receives the payment from the request\'s order of payment (Finance → Orders of payment), and the request becomes paid by itself. Recording an O.R. issued outside ATLAS is off (Academic → Settings → Enrollment workflow).');
      const orNo = text(body.orNo, 40) || fail('Enter the official receipt (O.R.) number.');
      const reason = text(body.payReason, 300);
      if (reason.length < 5) fail('Give the reason the payment was made outside ATLAS (it is kept in the audit).');
      const op = orderOf(r);
      if (op && ctx.fees?.orderStatus(op) === 'partial') fail(`Order of payment ${op.no} is partly paid at the cashier: finish it there.`);
      if (op) ctx.fees?.cancelOrder(op, user, `Paid outside ATLAS: O.R. ${orNo}`);
      Object.assign(r, { orNo, paidVia: 'outside', payReason: reason });
      note = `O.R. ${orNo}, issued outside ATLAS: ${reason}`;
      audit(user, `Recorded a payment made outside ATLAS for ${r.refNo}: O.R. ${orNo} (${reason})`, { studentId: r.studentId });
    }
    if (next === 'released') {
      // A hold stops the release unless the registrar overrides it with a reason (E5).
      const holds = activeHolds(r.studentId);
      if (holds.length) {
        const why = text(body.overrideHold, 300);
        if (why.length < 5) fail(holdMessage(byId(data().users, r.studentId), holds, 'released'), 409);
        note = `${text(body.releasedTo, 120) || 'The student'} (hold overridden: ${why})`;
        audit(user, `Released ${r.refNo} despite a hold (${holds.map((h) => h.office).join(', ')}): ${why}`, { studentId: r.studentId });
      }
      r.releasedTo = text(body.releasedTo, 120) || 'The student';
    }
    if (next === 'cancelled') {
      r.cancelReason = text(body.reason, 200);
      const op = orderOf(r);
      if (op && ctx.fees?.orderStatus(op) === 'partial') fail(`Order of payment ${op.no} is partly paid: the cashier settles it first.`);
      ctx.fees?.cancelOrder(op, user, `Request ${r.refNo} cancelled${r.cancelReason ? `: ${r.cancelReason}` : ''}`);
    }
    r.status = next;
    r.updatedAt = iso();
    r.history.push({ at: iso(), by: user.name, status: next, note });
    audit(user, `${REQUEST_STATUS[next]}: ${docType(r.type)?.label} (${r.refNo})`, { studentId: r.studentId });
    const doc = `${docType(r.type)?.label || 'document'} (${r.refNo})`;
    tell([r.studentId], user, {
      kind: `request.${next}`,
      title: { paid: `Payment for your ${doc} is recorded`, processing: `The registrar is preparing your ${doc}`, ready: `Your ${doc} is ready for release`, released: `Your ${doc} was released`, cancelled: `${user.name} cancelled your request for a ${doc}` }[next],
      body: { paid: `O.R. ${r.orNo} · The registrar prepares it next`, processing: 'You are told when it is ready', ready: 'Claim it at the registrar\'s office', released: `Released to ${r.releasedTo}`, cancelled: r.cancelReason ? `Reason: ${r.cancelReason}` : '' }[next],
      link: '/academic/#/me/requests',
    });
    save();
    return requestView(r);
  });

  // The TOR's remarks (UIS-PL-53): only the admission requirements not yet submitted, in fixed wording.
  // There is no free text: the TOR prints from the record, and a remark goes away once the requirement is in.
  const torRemarks = (st) => requirementsFor(profileOf(st.id)).filter((r) => !r.submitted).map((r) => `Lacking: ${r.name}`);
  // The content of a document, from the record as it is now. Saved with its code when issued.
  function documentPayload(type, st, termId) {
    const d = data();
    const rec = fullRecord(st, { role: 'registrar' });
    const school = { name: d.settings.schoolName, campus: rec.student.campus, logo: d.settings.branding.logo || '' };
    const base = { type, title: docType(type)?.label, school, student: rec.student, names: rec.names, profile: { sex: rec.profile.sex || '', birthDate: rec.profile.birthDate || '', address: rec.profile.address || '', citizenship: rec.profile.citizenship || '', previousSchool: rec.profile.previousSchool || '' }, registrar: S().registrar };
    if (type === 'tor') return { ...base, terms: rec.terms.map((t) => ({ termName: t.termName, ...(t.records.length && t.records.every((r) => r.source === 'legacy') ? { legacy: true } : {}), records: t.records.map(({ courseCode, courseTitle, units, grade, remark, passed, school: from, percent, source }) => ({ courseCode, courseTitle, units, grade, remark, passed: Boolean(passed), percent, from: from || '', ...(source === 'legacy' ? { legacy: true } : {}) })), gwa: t.gwa })), gwa: rec.evaluation.gwa, earned: rec.terms.reduce((a, t) => a + t.units, 0), curriculum: rec.evaluation.curriculum , remarks: torRemarks(st), graduation: ctx.graduation?.remarks(st.id) || [] };
    const tid = termId || d.settings.currentTermId;
    const tname = termName(tid);
    if (type === 'cog') {
      const t = rec.terms.find((x) => x.termId === tid);
      if (!t) fail(`No posted grades for ${tname || 'that term'}.`);
      return { ...base, termName: tname, records: t.records.map(({ courseCode, courseTitle, units, grade, remark }) => ({ courseCode, courseTitle, units, grade, remark })), gwa: t.gwa };
    }
    if (type === 'cor' || type === 'coe') {
      const classes = d.enrollments.filter((e) => e.studentId === st.id && e.termId === tid && ['enrolled', 'completed'].includes(e.status)).map((e) => {
        const s = byId(d.sections, e.sectionId);
        const c = courseOf(s?.courseId);
        return { code: c?.code, title: c?.title, units: Number(c?.units) || 0, labUnits: Number(c?.labUnits) || 0, section: s?.name, room: s?.room || '', meetings: s?.meetings || [], teacher: byId(d.users, s?.teacherId)?.name || '' };
      });
      if (!classes.length) fail(`${st.name} is not enrolled in ${tname || 'the current term'}.`);
      const out = { ...base, termName: tname, classes, units: classes.reduce((a, c) => a + c.units, 0) };
      // The COR's assessment part and the registration status (server/fees.js); the COE states enrollment only.
      if (type === 'cor' && ctx.fees) out.registration = ctx.fees.corPart(st, tid);
      return out;
    }
    if (type === 'gmc' || type === 'hd') return { ...base, termName: tname };
    fail('Unknown document.');
  }
  function issue(user, type, st, { termId, requestId, note = '' } = {}) {
    const payload = documentPayload(type, st, termId);
    let code;
    do code = randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g).join('-');
    while (data().issuedDocuments.some((x) => x.code === code));
    const doc = { id: randomUUID(), code, type, studentId: st.id, requestId: requestId || null, issuedAt: iso(), issuedBy: user.name, note, payload };
    data().issuedDocuments.push(doc);
    audit(user, `Issued ${payload.title} (${code})${note ? `: ${note}` : ''}`, { studentId: st.id });
    save();
    return doc;
  }
  // Printing a document from the record (E5): an official document (TOR, certifications) needs the
  // student's request, paid or free and not yet released, or a reason (the registrar's file copy, an
  // official request from another school…), kept in the audit and on the printout's footer. A hold
  // refuses it unless overridden with a reason.
  route('POST', '/api/academic/documents', 'academic:academic.records', ({ user, body }) => {
    const st = reachStudent(user, body.studentId);
    const t = docType(body.type) || fail('Unknown document.');
    const notes = [];
    let requestId = null;
    if (body.requestId) {
      const r = byId(data().documentRequests, body.requestId);
      if (!r || r.studentId !== st.id) fail('Request not found.', 404);
      if (r.type !== t.id) fail(`Request ${r.refNo} is for a ${docType(r.type)?.label || 'another document'}.`);
      if (r.status === 'requested') fail(`Request ${r.refNo} is not paid yet: the cashier receives the payment from its order of payment${r.orderNo ? ` (${r.orderNo})` : ''}.`);
      if (!['paid', 'processing', 'ready'].includes(r.status)) fail(`Request ${r.refNo} is ${REQUEST_STATUS[r.status].toLowerCase()}.`);
      requestId = r.id;
      notes.push(`Request ${r.refNo}${r.orNo ? `, O.R. ${r.orNo}` : r.fee ? '' : ', no fee'}`);
    } else if (t.official) {
      const reason = text(body.reason, 200);
      if (reason.length < 5) fail(`A ${t.label} is printed from the student's request (paid, or with no fee), or with the reason for printing it without one (e.g. "${S().printReasons[0]}"). The reason is kept in the audit and on the printout.`);
      notes.push(`Printed without a request: ${reason}`);
    }
    if (t.official) {
      const holds = activeHolds(st.id);
      if (holds.length) {
        const why = text(body.overrideHold, 300);
        if (why.length < 5) fail(holdMessage(st, holds, 'printed'), 409);
        notes.push(`Hold overridden (${holds.map((h) => h.office).join(', ')}): ${why}`);
        audit(user, `Printed a ${t.label} despite a hold (${holds.map((h) => h.office).join(', ')}): ${why}`, { studentId: st.id });
      }
    }
    return issue(user, t.id, st, { termId: body.termId, requestId, note: notes.join(' · ') });
  });
  route('GET', '/api/academic/documents/:code', 'academic', ({ user, params }) => {
    const doc = data().issuedDocuments.find((x) => x.code === params.code);
    if (!doc) fail('Document not found.', 404);
    if (user.role === 'student' ? doc.studentId !== user.id : !isStaff(user)) fail('Document not found.', 404);
    if (isStaff(user)) reachStudent(user, doc.studentId); // staff: only students at their campuses
    return doc;
  });
  route('GET', '/api/verify/:code', 'public', ({ params }) => {
    const doc = data().issuedDocuments.find((x) => x.code === String(params.code).toUpperCase());
    if (!doc) return { valid: false };
    const p = doc.payload;
    const mask = (s) => String(s || '').replace(/^(.{3}).*(.{2})$/, (_, a, b) => `${a}•••${b}`);
    return {
      valid: true, code: doc.code, title: p.title, issuedAt: doc.issuedAt, school: p.school.name, campus: p.school.campus,
      student: p.student.name, studentNo: mask(p.student.studentNo), program: p.student.program?.name || '',
      termName: p.termName || '', units: p.units ?? p.earned ?? null, gwa: p.gwa ?? null,
    };
  }, { limit: 'lookup' });

  // ----- Holds: put and lifted by the registrar and the offices given academic.holds (from Academic,
  // or from Finance with an accounting session: 'fees' routes), at the student's campus. -----
  const holdStudent = (user, id) => {
    const st = byId(data().users, id);
    if (!st || st.role !== 'student' || !canReach(data(), user, st)) fail('Student not found.', 404);
    return st;
  };
  route('GET', '/api/holds', 'fees:academic.holds', ({ query, campusId }) => {
    const q = String(query.q || '').toLowerCase();
    const list = (data().studentHolds || []).filter((h) => h.campusId === campusId && (query.status === 'all' || h.status === (query.status || 'active')));
    return {
      offices: S().holdOffices,
      rows: list.map(holdView).filter((h) => !q || `${h.student.name} ${h.student.studentNo} ${h.office} ${h.reason}`.toLowerCase().includes(q)).sort((a, b) => b.placedAt.localeCompare(a.placedAt)).slice(0, 500),
    };
  });
  // Students of the campus to put a hold on (Finance has no student list of its own).
  route('GET', '/api/holds/students', 'fees:academic.holds', ({ query, campusId }) => {
    const q = String(query.q || '').trim().toLowerCase();
    if (q.length < 2) return [];
    return data().users.filter((u) => u.role === 'student' && u.status === 'active' && (u.campusIds || []).includes(campusId) && `${u.name} ${u.studentNo || ''}`.toLowerCase().includes(q))
      .slice(0, 20).map((u) => ({ id: u.id, name: u.name, studentNo: u.studentNo || '', holds: activeHolds(u.id).length }));
  });
  route('POST', '/api/holds', 'fees:academic.holds', ({ user, body }) => {
    const st = holdStudent(user, body.studentId);
    const office = S().holdOffices.find((o) => o === body.office) || fail(`Pick the office: ${S().holdOffices.join(', ')}.`);
    const reason = text(body.reason, 300);
    if (reason.length < 5) fail('Say why (the student sees it, with the office to see).');
    const h = { id: randomUUID(), studentId: st.id, campusId: campusOf(st), office, reason, status: 'active', placedAt: iso(), placedBy: user.name, placedById: user.id };
    (data().studentHolds ||= []).push(h);
    audit(user, `Put a hold (${office}): ${reason}`, { studentId: st.id });
    tell([st.id], user, { kind: 'hold.placed', title: `${office} put a hold on your record`, body: `${reason} · See the ${office.toLowerCase()} office. Until it is lifted, documents are not released.`, link: '/academic/#/me' });
    save();
    return holdView(h);
  }, { body: { studentId: t.str(100), office: t.str(80), reason: t.str(400) } });
  route('POST', '/api/holds/:id/lift', 'fees:academic.holds', ({ user, params, body }) => {
    const h = (data().studentHolds || []).find((x) => x.id === params.id);
    if (!h) fail('Hold not found.', 404);
    const st = holdStudent(user, h.studentId);
    if (h.status !== 'active') fail('This hold is already lifted.');
    const note = text(body.note, 300);
    Object.assign(h, { status: 'lifted', liftedAt: iso(), liftedBy: user.name, liftNote: note });
    audit(user, `Lifted the hold (${h.office}): ${h.reason}${note ? ` · ${note}` : ''}`, { studentId: st.id });
    tell([st.id], user, { kind: 'hold.lifted', title: `The ${h.office.toLowerCase()} hold on your record is lifted`, body: note || h.reason, link: '/academic/#/me' });
    save();
    return holdView(h);
  }, { body: { note: t.str(400) } });
  route('GET', '/api/academic/my/holds', 'academic', ({ user }) => {
    if (user.role !== 'student') fail('This is for students.', 403);
    return { holds: activeHolds(user.id).map((h) => ({ id: h.id, office: h.office, reason: h.reason, placedAt: h.placedAt })), gradesHidden: gradesHidden(user.id).length > 0 };
  });

  // ----- Students' own record (self-service) -----
  route('GET', '/api/academic/my/record', 'academic', ({ user }) => {
    if (user.role !== 'student') fail('This is for students.', 403);
    const rec = fullRecord(user, user);
    rec.holds = activeHolds(user.id).map((h) => ({ office: h.office, reason: h.reason, placedAt: h.placedAt }));
    // A hold hiding grades is locked off (owner decision 2, 2026-11-30): gradesHidden() is always empty.
    if (gradesHidden(user.id).length) {
      rec.gradesHidden = true;
      rec.terms = [];
      rec.evaluation = { ...rec.evaluation, gwa: null, others: [], blocks: rec.evaluation.blocks.map((b) => ({ ...b, subjects: b.subjects.map((x) => ({ ...x, grade: undefined })) })), allowed: [], back: [] };
    }
    return rec;
  });
  route('GET', '/api/academic/my/requests', 'academic', ({ user }) => {
    if (user.role !== 'student') fail('This is for students.', 403);
    return data().documentRequests.filter((r) => r.studentId === user.id).map(requestView).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });
  route('POST', '/api/academic/my/requests', 'academic', ({ user, body }) => {
    if (user.role !== 'student') fail('This is for students.', 403);
    if (!docType(body.type)?.official) fail('Print your Certificate of Registration yourself from My registration.');
    const r = newRequest(user, user, body);
    tell(deciders('academic.records', r.campusId), user, { kind: 'request.filed', title: `${user.name} requested ${r.copies > 1 ? `${r.copies} copies of the` : 'a'} ${docType(r.type)?.label || 'document'}`, body: `${r.refNo} · ${r.status === 'requested' ? 'To be paid at the cashier' : 'Ready to prepare'}`, link: '/academic/#/requests?status=open' });
    save();
    return requestView(r);
  });
  route('POST', '/api/academic/my/requests/:id/cancel', 'academic', ({ user, params }) => {
    const r = byId(data().documentRequests, params.id);
    if (user.role !== 'student' || !r || r.studentId !== user.id) fail('Request not found.', 404);
    if (r.status !== 'requested') fail('Only an unpaid request can be withdrawn. Ask the registrar.');
    const op = orderOf(r);
    if (op && ctx.fees?.orderStatus(op) === 'partial') fail('Part of the fee is paid. Ask the registrar.');
    ctx.fees?.cancelOrder(op, user, `Request ${r.refNo} withdrawn by the student`);
    r.status = 'cancelled';
    r.history.push({ at: iso(), by: user.name, status: 'cancelled', note: 'Withdrawn by the student' });
    save();
    return requestView(r);
  });
  // The Certificate of Registration for the current term: printed by the student, verifiable.
  route('POST', '/api/academic/my/cor', 'academic', ({ user }) => {
    if (user.role !== 'student') fail('This is for students.', 403);
    const termId = data().settings.currentTermId;
    const existing = data().issuedDocuments.filter((x) => x.studentId === user.id && x.type === 'cor' && x.payload.termName === termName(termId)).at(-1);
    const fresh = documentPayload('cor', user, termId);
    if (existing && JSON.stringify(existing.payload.classes) === JSON.stringify(fresh.classes) && JSON.stringify(existing.payload.registration || null) === JSON.stringify(fresh.registration || null)) return existing;
    return issue(user, 'cor', user, { termId });
  });

  // ----- Dashboard and reports -----
  // The work waiting at the campus, from any term: what the ATLAS home page shows on Academic's card
  // (server/api.js figuresFor), without the rest of the dashboard.
  function queueCounts(user, campusId, studentIds = new Set(campusStudents(user, campusId).map((s) => s.id))) {
    const d = data();
    return {
      queue: Object.fromEntries(['submitted', 'approved', 'returned'].map((st) => [st, d.gradeSheets.filter((g) => g.campusId === campusId && g.status === st).length])),
      changesPending: d.gradeChanges.filter((c) => c.status === 'pending' && studentIds.has(c.studentId)).length,
      requestsOpen: d.documentRequests.filter((r) => r.campusId === campusId && !['released', 'cancelled'].includes(r.status)).length,
    };
  }
  // The day sheets of the registrar and the dean (public/js/academic/views/dashboard.js), chosen there by permission:
  // the counts above, the waiting records themselves (grade sheets, grade changes, old-records batches, draft
  // curricula, document requests) with their ages, registration for the term, students in trouble, the faculty's load,
  // the grade sheets due by department, and the dates coming up. Everything is what the Academic screens already show
  // to anyone with academic.view; the view shows each queue only to those who act on it.
  route('GET', '/api/academic/dashboard', 'academic:academic.view', ({ user, campusId }) => {
    const d = data();
    const students = campusStudents(user, campusId);
    const termId = d.settings.currentTermId;
    const term = byId(d.terms, termId);
    const day = ctx.today();
    const sections = d.sections.filter((s) => s.campusId === campusId && s.termId === termId);
    const sheets = sections.map((s) => sheetOf(s.id)?.status || 'none');
    const count = (st) => sheets.filter((x) => x === st).length;
    const rows = students.map(studentRow);
    const sectionIds = new Set(sections.map((s) => s.id));
    const studentIds = new Set(students.map((s) => s.id));
    const enrolled = new Set(d.enrollments.filter((e) => e.termId === termId && ['enrolled', 'completed'].includes(e.status) && sectionIds.has(e.sectionId)).map((e) => e.studentId));
    const registration = termId && ctx.fees ? ctx.fees.billing(campusId, termId) : null; // studentId → { registration: enlisted | assessed | enrolled }
    const regOf = (id) => registration?.get(id)?.registration || null;
    const teacherName = (id) => byId(d.users, id)?.name || '';
    const ended = (tid) => Boolean(byId(d.terms, tid)?.endDate && byId(d.terms, tid).endDate < day);
    // Grade sheets waiting at the campus, from any term, with what a line needs.
    const sheetLine = (g) => {
      const s = byId(d.sections, g.sectionId);
      const c = s ? courseOf(s.courseId) : null;
      return { sectionId: g.sectionId, sheetId: g.id, code: c?.code || '?', section: s?.name || '', title: c?.title || '', teacher: teacherName(s?.teacherId), students: (g.rows || []).length, termName: termName(g.termId), termEnded: ended(g.termId), submittedAt: g.submittedAt || null, approvedAt: g.approvedAt || null, approvedBy: g.approvedBy || '' };
    };
    const waitingSheets = (st, key) => d.gradeSheets.filter((g) => g.campusId === campusId && g.status === st).sort((a, b) => String(a[key]).localeCompare(String(b[key]))).map(sheetLine);
    // Curricula still in draft, with the students of the program who have none yet.
    const drafts = d.curricula.filter((c) => c.status === 'draft').map((c) => {
      const program = programOf(c.programId);
      return {
        id: c.id, code: c.code, series: c.series, program: program?.code || '',
        students: rows.filter((r) => !r.curriculumId && r.programId === c.programId).length,
        filled: (c.terms || []).filter((t) => (t.courseIds || []).length).map((t) => `${yearLabel(t.year)}, ${TERMS.find((x) => x.id === String(t.term))?.label || t.term}`),
        empty: (c.terms || []).filter((t) => !(t.courseIds || []).length).length,
      };
    }).filter((c) => c.students > 0).sort((a, b) => b.students - a.students);
    const posted = new Set(d.curricula.filter((c) => c.status === 'posted').map((c) => c.programId));
    // Document requests: paid and with the office (oldest first), and those waiting for the student to pay.
    const reqs = d.documentRequests.filter((r) => r.campusId === campusId);
    const office = reqs.filter((r) => ['paid', 'processing', 'ready'].includes(r.status)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // Last term: the term before this one, by start date.
    const prev = term ? d.terms.filter((t) => t.startDate && t.startDate < term.startDate).sort((a, b) => b.startDate.localeCompare(a.startDate))[0] : null;
    const prevSheets = prev ? d.sections.filter((s) => s.campusId === campusId && s.termId === prev.id && s.status !== 'cancelled').map((s) => sheetOf(s.id)?.status || 'none') : [];
    // Faculty load this term: units and students per teacher; departments from the teacher's account.
    const live = sections.filter((s) => s.status !== 'cancelled');
    const seated = (sid) => rowsWith(d.enrollments, 'sectionId', sid).filter((e) => ['enrolled', 'completed'].includes(e.status)).length;
    const teachers = new Map();
    for (const s of live) {
      if (!s.teacherId) continue;
      const t = teachers.get(s.teacherId) || { name: teacherName(s.teacherId), department: byId(d.users, s.teacherId)?.department || '', sections: 0, units: 0, students: 0 };
      Object.assign(t, { sections: t.sections + 1, units: t.units + (Number(courseOf(s.courseId)?.units) || 0), students: t.students + seated(s.id) });
      teachers.set(s.teacherId, t);
    }
    const loads = [...teachers.values()].sort((a, b) => b.units - a.units || b.students - a.students);
    const departments = new Map();
    for (const s of live) {
      const dep = (s.teacherId && byId(d.users, s.teacherId)?.department) || 'No teacher yet';
      const x = departments.get(dep) || { department: dep, sections: 0, teachers: new Set(), enrolled: 0, posted: 0 };
      x.sections++;
      if (s.teacherId) x.teachers.add(s.teacherId);
      x.enrolled += seated(s.id);
      if (sheetOf(s.id)?.status === 'posted') x.posted++;
      departments.set(dep, x);
    }
    // Dates coming up: the term's own, exam weeks and days without classes (two days in a row are one date).
    const events = d.events.filter((ev) => (!ev.campusId || ev.campusId === campusId) && (ev.endDate || ev.startDate) >= day && (ev.category === 'exam' || ev.noClasses)).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const comingUp = [];
    for (const ev of events) {
      const last = comingUp.at(-1);
      const next = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
      if (last && last.kind === 'noClasses' && ev.noClasses && ev.category !== 'exam' && next(last.endDate) === ev.startDate) {
        Object.assign(last, { title: `${last.title} and ${ev.title}`, endDate: ev.endDate || ev.startDate });
      } else comingUp.push({ kind: ev.category === 'exam' ? 'exam' : 'noClasses', title: ev.title, startDate: ev.startDate, endDate: ev.endDate || ev.startDate });
    }
    if (term) {
      for (const [k, title, date] of [['enrollEnd', 'Enrollment closes', term.enrollEnd], ['dropDeadline', 'Last day to drop', term.dropDeadline], ['endDate', 'Classes end', term.endDate]]) {
        if (date && date >= day) comingUp.push({ kind: k, title, startDate: date, endDate: date });
      }
    }
    // One stretch of days without classes (the next one) is enough beside the term's dates.
    const breaks = comingUp.filter((x) => x.kind === 'noClasses');
    const dates = comingUp.filter((x) => x.kind !== 'noClasses' || x === breaks[0]).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const failing = rows.filter((r) => r.gwa != null && r.gwa > Number(S().passingGrade)).sort((a, b) => b.gwa - a.gwa);
    return {
      termName: termName(termId),
      today: day,
      term: term ? { name: term.name, startDate: term.startDate, endDate: term.endDate, enrollStart: term.enrollStart, enrollEnd: term.enrollEnd, dropDeadline: term.dropDeadline } : null,
      students: students.length,
      enrolled: enrolled.size,
      noCurriculum: rows.filter((r) => !r.curriculumId).length,
      noCurriculumReady: rows.filter((r) => !r.curriculumId && posted.has(r.programId)).length, // their program has a posted curriculum: the registrar assigns it
      requirementsMissing: rows.filter((r) => r.requirements.done < r.requirements.total).length,
      inc: rows.filter((r) => r.inc > 0).length,
      sheets: { none: count('none'), submitted: count('submitted'), approved: count('approved'), posted: count('posted'), returned: count('returned'), total: sheets.length },
      lastTerm: prev ? { name: prev.name, total: prevSheets.length, posted: prevSheets.filter((x) => x === 'posted').length, approved: prevSheets.filter((x) => x === 'approved').length, submitted: prevSheets.filter((x) => x === 'submitted').length, returned: prevSheets.filter((x) => x === 'returned').length } : null,
      // Work waiting from any term.
      ...queueCounts(user, campusId, studentIds), // queue, changesPending, requestsOpen
      submittedSheets: waitingSheets('submitted', 'submittedAt'),
      approvedSheets: waitingSheets('approved', 'approvedAt'),
      changes: d.gradeChanges.filter((c) => c.status === 'pending' && studentIds.has(c.studentId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((c) => {
        const st = byId(d.users, c.studentId);
        const rec = byId(d.academicRecords, c.recordId);
        return { id: c.id, kind: c.kind, courseCode: c.courseCode, courseTitle: rec?.courseTitle || '', termName: c.termName, from: c.from, to: c.to, reason: c.reason, requestedBy: c.requestedBy, requestedById: c.requestedById, createdAt: c.createdAt, student: { id: c.studentId, name: st?.name || '?', studentNo: st?.studentNo || '', program: programOf(st?.programId)?.code || '', yearLevel: st?.yearLevel || null } };
      }),
      oldRecords: d.legacyBatches.filter((b) => b.campusId === campusId && b.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((b) => ({ id: b.id, no: b.no, note: b.note || '', rows: b.counts?.rows ?? (b.rows || []).length, students: b.counts?.students ?? 0, createdAt: b.createdAt, createdBy: b.createdBy, preparedByIds: [...new Set([...(b.preparedByIds || []), b.createdById].filter(Boolean))] })),
      drafts,
      requests: { office: office.length, paid: office.filter((r) => r.status === 'paid').length, processing: office.filter((r) => r.status === 'processing').length, ready: office.filter((r) => r.status === 'ready').length, oldestAt: office[0]?.createdAt || null },
      requestsUnpaid: reqs.filter((r) => r.status === 'requested').length,
      curricula: { draft: d.curricula.filter((c) => c.status === 'draft').length, posted: d.curricula.filter((c) => c.status === 'posted').length },
      byProgram: d.programs.map((p) => {
        const mine = students.filter((s) => s.programId === p.id);
        return { code: p.code, name: p.name, students: mine.length, enrolled: mine.filter((s) => enrolled.has(s.id)).length, official: mine.filter((s) => regOf(s.id) === 'enrolled').length };
      }).filter((p) => p.students),
      // Registration for the term (server/fees.js): officially enrolled, assessed, enlisted only, and not enlisted.
      registration: registration ? { enrolled: students.filter((s) => regOf(s.id) === 'enrolled').length, assessed: students.filter((s) => regOf(s.id) === 'assessed').length, enlisted: students.filter((s) => regOf(s.id) === 'enlisted').length, none: students.filter((s) => !regOf(s.id)).length } : null,
      // Students whose general average is worse than the passing grade, worst first.
      atRisk: { count: failing.length, passingGrade: Number(S().passingGrade), atWorst: failing.filter((r) => r.gwa >= 5).length, years: [...new Set(failing.map((r) => r.yearLevel))].sort(), rows: failing.slice(0, 3).map((r) => ({ id: r.id, name: r.name, studentNo: r.studentNo, program: r.program, yearLevel: r.yearLevel, gwa: r.gwa })) },
      facultyLoad: loads.length ? { teachers: loads.length, average: Math.round(loads.reduce((n, t) => n + t.units, 0) / loads.length), most: loads[0], least: loads.at(-1) } : null,
      byDepartment: [...departments.values()].map((x) => ({ ...x, teachers: x.teachers.size })).sort((a, b) => b.sections - a.sections || a.department.localeCompare(b.department)),
      comingUp: dates.slice(0, 6),
      recent: d.auditLog.filter((a) => (!a.basicEd || userCan(user, 'academic.basiced')) && (!a.studentId || studentIds.has(a.studentId))).slice(-8).reverse(), // basic education entries name minors: only for those who keep those records
      fees: termId && ctx.fees ? ctx.fees.counts(campusId, termId) : null, // registrations to assess (server/fees.js)
      graduationsPending: more?.graduationPending(campusId) || 0, legacyPending: more?.legacyPending(campusId) || 0, // waiting for a second person (server/academic-records.js)
    };
  });

  // Officially enrolled students of a term at the campus, with their subjects.
  function enrolledIn(campusId, termId) {
    const d = data();
    const sections = new Map(d.sections.filter((s) => s.campusId === campusId && s.termId === termId).map((s) => [s.id, s]));
    const by = new Map();
    for (const e of d.enrollments.filter((x) => sections.has(x.sectionId) && ['enrolled', 'completed'].includes(x.status))) {
      const st = byId(d.users, e.studentId);
      if (!st) continue;
      const c = courseOf(sections.get(e.sectionId).courseId);
      if (!by.has(st.id)) by.set(st.id, { st, subjects: [] });
      by.get(st.id).subjects.push({ code: c?.code || '?', units: Number(c?.units) || 0, labUnits: Number(c?.labUnits) || 0 });
    }
    return [...by.values()].map(({ st, subjects }) => {
      const p = profileOf(st.id) || {};
      const n = nameParts(st, p);
      const lab = subjects.reduce((a, s) => a + s.labUnits, 0);
      const total = subjects.reduce((a, s) => a + s.units, 0);
      return {
        studentId: st.id, studentNo: st.studentNo || '', lastName: n.last, firstName: n.first, middleName: n.middle,
        sex: p.sex || '', program: programOf(st.programId)?.code || '', programId: st.programId || null, yearLevel: Number(st.yearLevel) || 1,
        studentType: p.studentType || 'old', subjects: subjects.map((s) => s.code).join(', '), units: total, labUnits: lab, lecUnits: total - lab,
      };
    }).sort((a, b) => a.program.localeCompare(b.program) || a.yearLevel - b.yearLevel || a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  }
  const termOf = (query) => query.termId || data().settings.currentTermId;
  route('GET', '/api/academic/reports/enrollment-list', 'academic:academic.view', ({ query, campusId }) => {
    let rows = enrolledIn(campusId, termOf(query));
    // The registration status and the assessment's amounts (server/fees.js), for the list and the FHE billing CSV.
    const fees = ctx.fees?.billing(campusId, termOf(query));
    if (fees) for (const r of rows) Object.assign(r, fees.get(r.studentId) || { registration: 'enlisted', assessment: null });
    if (query.programId) rows = rows.filter((r) => r.programId === query.programId);
    if (query.yearLevel) rows = rows.filter((r) => String(r.yearLevel) === String(query.yearLevel));
    if (query.sex) rows = rows.filter((r) => r.sex === query.sex);
    if (query.studentType) rows = rows.filter((r) => r.studentType === query.studentType);
    return { termName: termName(termOf(query)), rows };
  });
  route('GET', '/api/academic/reports/summary', 'academic:academic.view', ({ query, campusId }) => {
    const rows = enrolledIn(campusId, termOf(query));
    const programs = [...new Set(rows.map((r) => r.program))].sort();
    const years = [...new Set(rows.map((r) => r.yearLevel))].sort();
    const table = programs.map((p) => {
      const mine = rows.filter((r) => r.program === p);
      return { program: p, years: years.map((y) => {
        const yr = mine.filter((r) => r.yearLevel === y);
        return { year: y, male: yr.filter((r) => r.sex === 'Male').length, female: yr.filter((r) => r.sex === 'Female').length, total: yr.length };
      }), male: mine.filter((r) => r.sex === 'Male').length, female: mine.filter((r) => r.sex === 'Female').length, total: mine.length };
    });
    return { termName: termName(termOf(query)), years, table, total: rows.length, male: rows.filter((r) => r.sex === 'Male').length, female: rows.filter((r) => r.sex === 'Female').length, unknownSex: rows.filter((r) => !r.sex).length };
  });
  route('GET', '/api/academic/reports/failing', 'academic:academic.view', ({ user, query, campusId }) => {
    const tid = termOf(query);
    const ids = new Set(campusStudents(user, campusId).map((s) => s.id));
    return { termName: termName(tid), rows: data().academicRecords.filter((r) => ids.has(r.studentId) && r.termId === tid && ['failed', 'inc'].includes(r.remark)).map((r) => {
      const st = byId(data().users, r.studentId);
      return { studentId: r.studentId, studentNo: st?.studentNo || '', name: st?.name || '?', program: programOf(st?.programId)?.code || '', yearLevel: st?.yearLevel || 1, courseCode: r.courseCode, courseTitle: r.courseTitle, grade: r.grade, remark: r.remark, incDeadline: r.incDeadline || null };
    }).sort((a, b) => a.name.localeCompare(b.name)) };
  });
  route('GET', '/api/academic/reports/honors', 'academic:academic.view', ({ user, query, campusId }) => {
    const tid = termOf(query);
    const h = S().honors;
    const rows = [];
    for (const st of campusStudents(user, campusId)) {
      const list = records(st.id).filter((r) => r.termId === tid);
      if (!list.length || list.some((r) => ['inc', 'dropped', 'failed'].includes(r.remark))) continue;
      const units = list.reduce((a, r) => a + Number(r.units), 0);
      const g = gwa(list);
      if (g == null || units < h.minUnits || g > h.maxGwa || list.some((r) => r.grade > h.worstGrade)) continue;
      rows.push({ studentId: st.id, studentNo: st.studentNo || '', name: st.name, program: programOf(st.programId)?.code || '', yearLevel: st.yearLevel || 1, units, gwa: g });
    }
    return { termName: termName(tid), rules: h, rows: rows.sort((a, b) => a.gwa - b.gwa) };
  });
  route('GET', '/api/academic/reports/graduation', 'academic:academic.view', ({ user, campusId }) => {
    const rows = [];
    for (const st of campusStudents(user, campusId)) {
      if (!st.curriculumId) continue;
      const ev = evaluation(st);
      if (!ev.candidate && !ev.complete) continue;
      const reqs = requirementsFor(profileOf(st.id));
      rows.push({ studentId: st.id, studentNo: st.studentNo || '', name: st.name, program: programOf(st.programId)?.code || '', curriculum: `${ev.curriculum.code} ${ev.curriculum.series}`, gwa: ev.gwa, remaining: ev.totals.remainingSubjects, inProgress: ev.totals.inProgress, complete: ev.onRecord, toPost: ev.toPost.length, requirementsDone: reqs.every((r) => r.submitted) });
    }
    return { rows: rows.sort((a, b) => a.program.localeCompare(b.program) || a.name.localeCompare(b.name)) };
  });

  route('GET', '/api/academic/audit', 'academic:academic.view', ({ user, query, campusId }) => {
    const ids = new Set(campusStudents(user, campusId).map((s) => s.id));
    return data().auditLog.filter((a) => (!a.basicEd || userCan(user, 'academic.basiced')) && (!query.studentId || a.studentId === query.studentId) && (!a.studentId || ids.has(a.studentId))).slice(-300).reverse();
  });

  // The graduation record and old records (server/academic-records.js); basic education, off by default (server/basic-ed.js).
  more = registerAcademicRecordRoutes(route, ctx, { data, save, S, audit, tell, deciders, reachStudent, records, evaluation, programOf, courseOf, campusOf });
  registerBasicEdRoutes(route, ctx, { data, save, audit, tell, deciders });

  return { evaluation, queueCounts, permissionsFor: (user) => [...ACADEMIC_PERMISSION_LABELS, ...FEES_PERMISSION_LABELS].map(([p]) => p).filter((p) => userCan(user, p)) };
}

// ---------- Academic's day sheet lines (for the ATLAS home, server/home-wait.js) ----------
// The lines of Academic's "Waiting for you" (public/js/academic/views/dashboard.js), worked out from the response it
// reads (GET /api/academic/dashboard) with its rules and words, so the home takes Academic's own lines. A line:
// { id, bucket: 'late' | 'waiting' | 'finish' | 'passed', caption, fig, count, title, detail, when, whenNote, tone,
// href ('#/…' in Academic), opens (the dashboard's side sheet, or '') }. count is the decisions in the line: a grade
// sheet is one decision whatever its students (its figure stays the students whose grades wait on it).
const AC_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const acManila = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' });
const acYmd = (v) => (/(Z|[+-]\d\d:?\d\d)$/.test(String(v || '')) ? acManila.format(Date.parse(v)) : String(v || '').slice(0, 10));
const acDm = (v) => (acYmd(v) ? `${Number(acYmd(v).slice(8, 10))} ${AC_MONTHS[Number(acYmd(v).slice(5, 7)) - 1]}` : '');
const acDays = (a, b) => Math.round((Date.parse(`${acYmd(b)}T00:00:00Z`) - Date.parse(`${acYmd(a)}T00:00:00Z`)) / 86400000);
const acN = (x) => Number(x).toLocaleString('en-PH');
const acPlural = (x, one) => `${acN(x)} ${x === 1 ? one : `${one}s`}`;
const acAge = (d) => (d <= 0 ? 'today' : acPlural(d, 'day'));
const acDue = (d) => (d < 0 ? `${acPlural(-d, 'day')} late` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${acPlural(d, 'day')}`);
const acTone = (d) => (d == null || Number.isNaN(d) ? '' : d < 0 ? 'late' : d <= 7 ? 'soon' : '');
const acList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const acSlug = (...parts) => parts.join('-').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const acGrade = (g) => (g.remark === 'inc' ? 'INC' : g.remark === 'dropped' ? 'Dropped' : g.grade == null || g.grade === '' ? '' : Number(g.grade).toFixed(2));

export function academicSheet(d, { userId, role, can }) {
  const today = d.today;
  const t = d.term;
  const records = can('academic.records');
  const decides = can('grades.approve');
  const curricula = can('academic.curricula');
  const officeLayout = records || !decides;
  const lateCaption = officeLayout ? 'Late: from a term that has ended' : 'Late: the registrar cannot post until you decide';
  const ageOf = (iso) => acAge(acDays(iso, today));
  const since = (iso) => `since ${acDm(iso)}`;
  const out = [];
  const add = (x) => out.push({ caption: '', detail: '', when: '', whenNote: '', tone: '', href: '', opens: '', ...x });
  if (decides) {
    d.submittedSheets.forEach((s, i) => add({
      id: `sheet-${s.sectionId}`, bucket: s.termEnded ? 'late' : 'waiting', caption: s.termEnded ? lateCaption : officeLayout ? '' : 'To decide', fig: acN(s.students), count: 1,
      title: `Students' grades to approve: ${s.code}\u00a0${s.section}`, detail: `${[s.title, s.teacher].filter(Boolean).join(', ')} · ${s.termName}`,
      when: ageOf(s.submittedAt), whenNote: since(s.submittedAt), tone: s.termEnded ? 'late' : '',
      href: `#/grade-sheets/${s.sectionId}`, opens: i < 3 ? acSlug('sheet', s.code, s.section) : '', // the dashboard's side sheets: the first three
    }));
    d.changes.filter((c) => c.requestedById !== userId).forEach((c, i) => add({
      id: `change-${c.id}`, bucket: 'waiting', caption: officeLayout ? '' : 'To decide', fig: '1', count: 1,
      title: `${c.kind === 'inc' ? 'INC completion' : 'Grade change'}: ${c.courseCode}, ${c.student.name}`,
      detail: `From ${acGrade(c.from)} to ${acGrade(c.to)}${c.to.remark === 'passed' ? ', passed' : c.to.remark === 'failed' ? ', failed' : ''} · asked by ${c.requestedBy}`,
      when: ageOf(c.createdAt), whenNote: since(c.createdAt), href: '#/changes', opens: i < 3 ? acSlug('change', c.id.slice(0, 8)) : '',
    }));
  }
  if (records && d.approvedSheets.length) {
    const a = d.approvedSheets;
    const late = a.some((s) => s.termEnded);
    add({
      id: 'sheets-post', bucket: late ? 'late' : 'waiting', caption: late ? lateCaption : '', fig: acN(a.length), count: a.length, title: `Approved grade sheet${a.length === 1 ? '' : 's'} to post`,
      detail: a.length === 1 ? `${a[0].code} ${a[0].section}, ${a[0].title} · ${[acPlural(a[0].students, 'student'), a[0].approvedBy && `approved by ${a[0].approvedBy}`].filter(Boolean).join(', ')}` : `${acList(a.slice(0, 3).map((s) => `${s.code} ${s.section}`))}${a.length > 3 ? ' and more' : ''} · posting puts the grades on each student's record`,
      when: ageOf(a[0].approvedAt), whenNote: since(a[0].approvedAt), tone: late ? 'late' : '', href: a.length === 1 ? `#/grade-sheets/${a[0].sectionId}` : '#/grade-sheets?status=approved',
    });
  }
  // Old-records batches: a second person checks each (not one who prepared it; not the administrator's account).
  for (const b of d.oldRecords.filter((x) => role !== 'admin' && (decides || records) && !x.preparedByIds.includes(userId))) {
    add({
      id: `old-${b.id}`, bucket: 'waiting', caption: officeLayout ? '' : 'To decide', fig: acN(b.rows), count: 1, title: `Old-records batch ${b.no} to check`,
      detail: `${acPlural(b.rows, 'row')} for ${acPlural(b.students, 'student')}${b.note ? ` · ${b.note.charAt(0).toLowerCase()}${b.note.slice(1)}` : ''}`,
      when: ageOf(b.createdAt), whenNote: since(b.createdAt), href: `#/old-records/${b.id}`,
    });
  }
  if (records) {
    const r = d.requests;
    const fees = d.fees || {};
    const enrollOpen = t && t.enrollEnd >= today && t.enrollStart <= today;
    if (r.office) add({ id: 'requests', bucket: 'waiting', fig: acN(r.office), count: r.office, title: `Document request${r.office === 1 ? '' : 's'} to work on`, detail: `${[r.ready && `${r.ready} to release`, r.processing && `${r.processing} being prepared`, r.paid && `${r.paid} just paid`].filter(Boolean).join(', ')}${d.requestsUnpaid ? ` · ${d.requestsUnpaid} more wait for the student to pay` : ''}`, when: ageOf(r.oldestAt), whenNote: since(r.oldestAt), href: '#/requests', opens: 'requests' });
    if (fees.enlisted) add({ id: 'assess', bucket: 'waiting', fig: acN(fees.enlisted), count: fees.enlisted, title: `Enlisted student${fees.enlisted === 1 ? '' : 's'} to assess`, detail: 'Assess each one, then give the order of payment', when: enrollOpen ? acDue(acDays(today, t.enrollEnd)) : '', whenNote: enrollOpen ? `enrollment closes ${acDm(t.enrollEnd)}` : '', tone: enrollOpen ? acTone(acDays(today, t.enrollEnd)) : '', href: '#/assessments?status=enlisted' });
    if (fees.stale) add({ id: 'stale', bucket: 'waiting', fig: acN(fees.stale), count: fees.stale, title: `Assessment${fees.stale === 1 ? '' : 's'} out of date`, detail: 'Subjects, free higher education or scholarships changed since: assess again', href: '#/assessments?status=stale' });
    if (fees.review) add({ id: 'fhe-review', bucket: 'waiting', fig: acN(fees.review), count: fees.review, title: `Student${fees.review === 1 ? '' : 's'} to review for free higher education`, detail: 'ATLAS cannot decide from the record: decide, with the reason', href: '#/assessments?status=fhe-review' });
    if (d.noCurriculumReady) add({ id: 'no-curriculum', bucket: 'waiting', fig: acN(d.noCurriculumReady), count: d.noCurriculumReady, title: `Student${d.noCurriculumReady === 1 ? '' : 's'} to give a curriculum`, detail: 'Their programs\' curricula are posted: assign each one', href: '#/students?filter=no-curriculum' });
    if (d.requirementsMissing) add({ id: 'requirements', bucket: 'waiting', fig: acN(d.requirementsMissing), count: d.requirementsMissing, title: `Student${d.requirementsMissing === 1 ? '' : 's'} missing requirements`, detail: 'PSA, Form 138, good moral and the rest, by student type', href: '#/students?filter=requirements' });
    if (role !== 'admin' && d.graduationsPending) add({ id: 'graduations', bucket: 'waiting', fig: acN(d.graduationsPending), count: d.graduationsPending, title: `Graduation record${d.graduationsPending === 1 ? '' : 's'} to confirm`, detail: 'A second person confirms each one', href: '#/reports' });
  }
  // A curriculum still in draft is the dean's to finish ("Yours to finish"); on the registrar's office sheet it waits
  // with others. Its figure is the students who wait for it; it is one thing to finish.
  const withOthers = records && !decides;
  if (curricula) {
    for (const c of d.drafts.slice(0, 2)) {
      add({
        id: `curriculum-${c.id}`, bucket: withOthers ? 'passed' : officeLayout ? 'waiting' : 'finish', caption: withOthers || officeLayout ? '' : 'Yours to finish', fig: acN(c.students), count: 1,
        title: `${c.program} students wait for the ${c.code} ${c.series} curriculum`, detail: `Still a draft${c.filled.length ? `, with subjects only for ${acList(c.filled)}` : ', with no subjects yet'}`,
        when: 'draft', whenNote: withOthers ? 'the dean finishes it' : '', href: `#/curricula/${c.id}`,
      });
    }
  }
  // With others (the registrar's sheet, under the rule): grade sheets with the dean, records sent for approval.
  if (!decides) {
    for (const s of d.submittedSheets.slice(0, 2)) {
      add({ id: `with-dean-${s.sectionId}`, bucket: 'passed', fig: '1', count: 1, title: `${s.code}\u00a0${s.section} grade sheet, waiting for the dean's approval`, detail: `${[s.teacher, acPlural(s.students, 'student')].filter(Boolean).join(', ')} · ${s.termEnded ? `${s.termName}, which has ended` : 'you post it once approved'}`, when: ageOf(s.submittedAt), whenNote: since(s.submittedAt), tone: s.termEnded ? 'late' : '', href: `#/grade-sheets/${s.sectionId}` });
    }
  }
  const sentChanges = d.changes.filter((c) => c.requestedById === userId);
  const sent = [...sentChanges.map((c) => ({ text: `${c.kind === 'inc' ? 'INC completion' : 'grade change'}, ${c.courseCode}, ${c.student.name}`, at: c.createdAt })), ...d.oldRecords.filter((b) => b.preparedByIds.includes(userId)).map((b) => ({ text: `old records ${b.no}`, at: b.createdAt }))];
  if (sent.length) {
    const first = sent.map((x) => x.at).sort()[0];
    const words = sent.map((x) => x.text).join(' · ');
    add({ id: 'sent', bucket: 'passed', fig: acN(sent.length), count: sent.length, title: `Record${sent.length === 1 ? '' : 's'} you sent for approval`, detail: `${words.charAt(0).toUpperCase()}${words.slice(1)}${sent.length === 1 ? ' · a second person decides' : ''}`, when: ageOf(first), whenNote: since(first), href: sentChanges.length ? '#/changes' : '#/old-records' });
  }
  return out;
}

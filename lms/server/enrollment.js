// Enrollment rules and routes.
//
// A student asks for a seat in a section. The request is checked in this order:
//   1. the account is an active student, and the section is not cancelled;
//   2. (students only) the section is open, the term's enrollment window is open,
//      the enrollment key matches when the section has one, and (a setting, on by default) the
//      subject is in the student's curriculum or offered to their program;
//   3. not already holding a place in the same course this term;
//   4. (unless the registrar forces it) not already passed, prerequisites passed,
//      unit limit for the term, no clash with the student's other classes;
//   5. a free seat → enrolled (or pending, when requests need approval);
//      no seat → waitlisted (when waitlists are on and not full), else refused.
// When a seat frees up (drop / reject / capacity raised), the oldest waitlisted
// request moves up automatically.
import { randomUUID } from 'node:crypto';
import { HttpError, findById as findByIdIndexed, rowsWith } from './util.js';
import { meetingsClash, formatMeetings } from '../shared/schedule.js';
import { campusName } from './campus.js';

export const STATUS_LABELS = {
  pending: 'Pending approval',
  enrolled: 'Enrolled',
  waitlisted: 'Waitlisted',
  dropped: 'Dropped',
  rejected: 'Rejected',
  completed: 'Completed',
};
export const HOLDS_PLACE = ['pending', 'enrolled', 'waitlisted']; // counts toward units, clashes and duplicates
export const HOLDS_SEAT = ['pending', 'enrolled']; // uses up the section's capacity
const FREES_SEAT = ['dropped', 'rejected'];

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};

export const findById = (list, id) => findByIdIndexed(list, id); // list.find by id; indexed while a page is read (server/util.js)
export const sectionLabel = (data, section) => `${findById(data.courses, section.courseId)?.code || '?'} ${section.name}`;

// A section's rows: while a page is read, from an index of the enrollments by section made once (server/util.js
// rowsWith); anywhere else, by a search, so a seat just taken or freed is always counted.
const sectionRows = (data, sectionId) => rowsWith(data.enrollments, 'sectionId', sectionId);
const queueOrder = (a, b) => (a.queuedAt || a.createdAt).localeCompare(b.queuedAt || b.createdAt);

export function seatsTaken(data, sectionId) {
  return sectionRows(data, sectionId).filter((e) => HOLDS_SEAT.includes(e.status)).length;
}

export function waitlistOf(data, sectionId) {
  return sectionRows(data, sectionId).filter((e) => e.status === 'waitlisted').sort(queueOrder);
}

// The seats of every section, counted in one look through the enrollments: for a page that shows many rows
// (Enrollment requests, the dashboard, a roster, the sections). Counting a row's section for each row made such a
// page cost rows × enrollments (2,000 pending requests and 45,000 enrollments: seconds, with the server waiting).
// Gives what seatsTaken and waitlistOf give, at the time it is made: make it for one read, never keep it.
export function seatBook(data) {
  const by = new Map(); // sectionId → { taken, waitlist (oldest first), at (enrollment id → place, made when asked) }
  const of = (id) => {
    let s = by.get(id);
    if (!s) by.set(id, (s = { taken: 0, waitlist: [], at: null }));
    return s;
  };
  for (const e of data.enrollments) {
    if (HOLDS_SEAT.includes(e.status)) of(e.sectionId).taken++;
    else if (e.status === 'waitlisted') of(e.sectionId).waitlist.push(e);
  }
  for (const s of by.values()) s.waitlist.sort(queueOrder); // stable: the same order as waitlistOf
  return {
    taken: (sectionId) => by.get(sectionId)?.taken || 0,
    waitlisted: (sectionId) => by.get(sectionId)?.waitlist.length || 0,
    waitlist: (sectionId) => by.get(sectionId)?.waitlist.slice() || [],
    // A waitlisted request's place in its section's queue (1 = next), as enrollmentView shows it.
    position: (e) => {
      const s = by.get(e.sectionId);
      if (!s) return 0;
      s.at ||= new Map(s.waitlist.map((x, i) => [x.id, i + 1]));
      return s.at.get(e.id) || 0;
    },
  };
}

// The posted grade of a class seat, once its grade sheet is posted (null until then). From then on the
// permanent record decides, with its latest approved correction: Learn's own final grade no longer counts.
export function postedFor(data, studentId, sectionId) {
  return rowsWith(data.academicRecords, 'studentId', studentId).find((r) => r.sectionId && r.sectionId === sectionId && r.source === 'grade-sheet') || null;
}

// The final grade Learn shows for a seat: the posted one once there is one (with its latest approved
// correction, or its INC), Learn's own until then. Spread over the enrollment's fields.
export function finalOf(data, e) {
  const r = postedFor(data, e.studentId, e.sectionId);
  if (!r) return { status: e.status, finalGrade: e.finalGrade ?? null, passed: e.passed ?? null };
  const graded = r.remark === 'passed' || r.remark === 'failed';
  return { status: graded ? 'completed' : e.status, finalGrade: graded ? r.percent : null, passed: graded ? r.passed : null, remark: r.remark };
}

// Passed, on one source of truth: the permanent record (a posted grade with its latest approved
// correction, a credited subject, an approved old record: UIS-PL-35). Learn's final grade counts only
// while it is not posted yet.
export function hasPassed(data, studentId, courseId) {
  if (rowsWith(data.academicRecords, 'studentId', studentId).some((r) => r.courseId === courseId && r.passed)) return true;
  return rowsWith(data.enrollments, 'studentId', studentId).some((e) => e.courseId === courseId && e.status === 'completed' && e.passed && !postedFor(data, studentId, e.sectionId));
}

export function termOpen(term, today) {
  return Boolean(term?.enrollStart && term?.enrollEnd && today >= term.enrollStart && today <= term.enrollEnd);
}

// A subject of the student's curriculum, or offered to the student's program.
export function inProgram(data, student, course) {
  const cur = student.curriculumId ? findById(data.curricula || [], student.curriculumId) : null;
  if (cur?.terms?.some((t) => (t.courseIds || []).includes(course.id))) return true;
  return Boolean(student.programId && (course.programIds || []).includes(student.programId));
}

// Checks a request without saving anything. Returns { status, course, term } or throws a 400 with the reason.
export function evaluate(data, { student, section, today, key, asAdmin = false, force = false }) {
  const rules = data.settings.enrollment;
  if (!student || student.role !== 'student') fail('Pick a student.');
  if (student.status !== 'active') fail('This student account is not active.');
  if (!section) fail('Section not found.', 404);
  const course = findById(data.courses, section.courseId);
  const term = findById(data.terms, section.termId);
  if (!course || !term) fail('This section is missing its course or term.');
  if (section.status === 'cancelled') fail('This section has been cancelled.');
  // Each campus enrolls its own students (the registrar may override for a cross-campus enrollee).
  if (section.campusId && !(student.campusIds || []).includes(section.campusId) && !(asAdmin && force)) {
    fail(`This section is at ${campusName(data, section.campusId) || 'another campus'}; ${student.name} studies at ${campusName(data, student.campusIds?.[0]) || 'another campus'}.`);
  }

  if (!asAdmin) {
    if (section.status === 'closed') fail('This section is closed for enrollment.');
    if (!termOpen(term, today)) {
      fail(term.enrollStart && today < term.enrollStart
        ? `Enrollment for ${term.name} opens on ${term.enrollStart}.`
        : `Enrollment for ${term.name} is closed.`);
    }
    if (section.enrollmentKey && String(key ?? '').trim() !== section.enrollmentKey) {
      fail(key ? 'That enrollment key is not correct.' : 'This section needs an enrollment key. Ask the teacher or registrar for it.');
    }
    // Only subjects of the student's curriculum or program (a setting, on by default; E8).
    if (rules.programCoursesOnly !== false) {
      if (!student.programId) fail('Your program is not set yet, so ATLAS cannot tell which subjects are yours. Ask the registrar to set your program, then ask for seats.');
      if (!inProgram(data, student, course)) {
        const program = findById(data.programs, student.programId);
        fail(`${course.code} is not in your curriculum or your program (${program?.code || 'your program'}). Ask the registrar if you need to take it.`);
      }
    }
  }

  const mine = rowsWith(data.enrollments, 'studentId', student.id).filter((e) => e.termId === term.id && HOLDS_PLACE.includes(e.status));
  const same = mine.find((e) => e.courseId === course.id);
  if (same) {
    const s = findById(data.sections, same.sectionId);
    fail(`Already ${STATUS_LABELS[same.status].toLowerCase()} in ${course.code} this term (section ${s?.name || '?'}).`);
  }

  if (!force) {
    if (hasPassed(data, student.id, course.id)) fail(`Already passed ${course.code}.`);
    const missing = (course.prerequisites || []).filter((id) => !hasPassed(data, student.id, id));
    if (missing.length) {
      const codes = missing.map((id) => findById(data.courses, id)?.code || '?');
      fail(`${course.code} requires ${codes.join(', ')} first.`);
    }
    const units = mine.reduce((sum, e) => sum + (findById(data.courses, e.courseId)?.units || 0), 0);
    if (rules.maxUnits && units + course.units > rules.maxUnits) {
      fail(`This would make ${units + course.units} units this term; the limit is ${rules.maxUnits}.`);
    }
    for (const e of mine) {
      const other = findById(data.sections, e.sectionId);
      if (other && meetingsClash(other.meetings, section.meetings)) {
        fail(`Schedule conflict with ${sectionLabel(data, other)} (${formatMeetings(other.meetings)}).`);
      }
    }
  }

  if (seatsTaken(data, section.id) >= section.capacity && !force) {
    if (!rules.allowWaitlist) fail('This section is full.');
    if (rules.waitlistLimit && waitlistOf(data, section.id).length >= rules.waitlistLimit) fail('This section and its waitlist are full.');
    return { status: 'waitlisted', course, term };
  }
  return { status: asAdmin || !rules.requireApproval ? 'enrolled' : 'pending', course, term };
}

function log(enrollment, status, by, note = '') {
  const at = new Date().toISOString();
  enrollment.history ||= [];
  enrollment.history.push({ at, status, by, note });
  enrollment.status = status;
  enrollment.updatedAt = at;
  if (status === 'waitlisted') enrollment.queuedAt = at;
}

export function enroll(data, opts, actor) {
  const { status, course, term } = evaluate(data, opts);
  const now = new Date().toISOString();
  const e = {
    id: randomUUID(),
    studentId: opts.student.id,
    sectionId: opts.section.id,
    courseId: course.id,
    termId: term.id,
    status,
    requestedBy: opts.asAdmin ? 'registrar' : 'student',
    createdAt: now,
    updatedAt: now,
    finalGrade: null,
    passed: null,
    history: [],
  };
  log(e, status, actor.name, opts.note || (opts.asAdmin ? (opts.force ? 'Added by the registrar (rules overridden).' : 'Added by the registrar.') : 'Requested by the student.'));
  if (opts.demo) e.demo = true;
  data.enrollments.push(e);
  return e;
}

// Moves waitlisted requests up while the section has free seats. Returns those moved.
export function promoteWaitlist(data, sectionId) {
  const section = findById(data.sections, sectionId);
  if (!section || section.status === 'cancelled') return [];
  const moved = [];
  while (seatsTaken(data, sectionId) < section.capacity) {
    const next = waitlistOf(data, sectionId)[0];
    if (!next) break;
    log(next, data.settings.enrollment.requireApproval ? 'pending' : 'enrolled', 'System', 'A seat opened; moved up from the waitlist.');
    moved.push(next);
  }
  return moved;
}

export function changeStatus(data, enrollment, status, actor, note = '') {
  const before = enrollment.status;
  log(enrollment, status, actor.name, note);
  if (FREES_SEAT.includes(status) && HOLDS_SEAT.includes(before)) promoteWaitlist(data, enrollment.sectionId);
  return enrollment;
}

// What a student may still do with their own request.
export function canStudentDrop(data, enrollment, today) {
  if (enrollment.status === 'pending' || enrollment.status === 'waitlisted') return true;
  if (enrollment.status !== 'enrolled') return false;
  const term = findById(data.terms, enrollment.termId);
  return !term?.dropDeadline || today <= term.dropDeadline;
}

// A section as shown in lists (no enrollment key, only whether one is needed).
// book: seatBook(data), when many sections are shown at once.
export function sectionView(data, section, book = null) {
  const course = findById(data.courses, section.courseId) || {};
  const term = findById(data.terms, section.termId) || {};
  const teacher = findById(data.users, section.teacherId);
  return {
    id: section.id,
    name: section.name,
    status: section.status,
    room: section.room || '',
    meetings: section.meetings || [],
    schedule: formatMeetings(section.meetings),
    capacity: section.capacity,
    taken: book ? book.taken(section.id) : seatsTaken(data, section.id),
    waitlisted: book ? book.waitlisted(section.id) : waitlistOf(data, section.id).length,
    needsKey: Boolean(section.enrollmentKey),
    course: {
      id: course.id, code: course.code, title: course.title, units: course.units, description: course.description || '',
      prerequisites: (course.prerequisites || []).map((id) => findById(data.courses, id)?.code).filter(Boolean),
    },
    term: { id: term.id, name: term.name },
    teacher: teacher ? { id: teacher.id, name: teacher.name } : null,
  };
}

// book: seatBook(data), when many enrollments are shown at once.
export function enrollmentView(data, e, book = null) {
  const section = findById(data.sections, e.sectionId);
  const student = findById(data.users, e.studentId);
  const program = student && findById(data.programs, student.programId);
  const { finalGrade, passed, remark } = finalOf(data, e);
  return {
    ...e, finalGrade, passed, ...(remark ? { remark } : {}),
    statusLabel: STATUS_LABELS[e.status],
    position: e.status === 'waitlisted' ? (book ? book.position(e) : waitlistOf(data, e.sectionId).findIndex((x) => x.id === e.id) + 1) : null,
    section: section ? sectionView(data, section, book) : null,
    student: student ? { id: student.id, name: student.name, studentNo: student.studentNo || '', yearLevel: student.yearLevel || '', program: program?.code || '' } : null,
  };
}

export function registerEnrollmentRoutes(route, ctx) {
  const { db, today } = ctx;
  const data = () => db.data;
  const findEnrollment = (id) => findById(data().enrollments, id) || fail('Enrollment not found.', 404);
  const termOr = (id) => findById(data().terms, id || data().settings.currentTermId) || data().terms.at(-1) || null;
  // The bell: the student hears of the registrar's decision on their request (My enrollment shows it, with the note).
  const tellStudent = (e, user, approved, note) => {
    const section = findById(data().sections, e.sectionId);
    if (!section) return;
    const what = sectionLabel(data(), section);
    const term = findById(data().terms, section.termId)?.name || '';
    ctx.notify?.([e.studentId], {
      system: 'lms', kind: approved ? 'enrollment.approved' : 'enrollment.rejected',
      title: approved ? `${user.name} approved your enrollment in ${what}` : `${user.name} declined your enrollment request for ${what}`,
      body: [findById(data().courses, section.courseId)?.title, term, note && (approved ? note : `Reason: ${note}`)].filter(Boolean).join(' · '),
      link: '/lms/#/enroll/mine',
    }, { actorId: user.id });
  };

  // ----- Students (learning portal) -----
  route('GET', '/api/enrollment/terms', 'student', () => {
    const t = today();
    return data().terms
      .filter((term) => term.status !== 'archived')
      .map((term) => ({ ...term, open: termOpen(term, t), current: term.id === data().settings.currentTermId }));
  }, { module: 'enrollment' });

  route('GET', '/api/enrollment/catalog', 'student', ({ user, query }) => {
    const term = termOr(query.termId);
    if (!term) return { term: null, sections: [], rules: data().settings.enrollment };
    const t = today();
    const book = seatBook(data());
    const sections = data().sections
      .filter((s) => s.termId === term.id && s.status !== 'cancelled' && (user.campusIds || []).includes(s.campusId))
      .map((s) => {
        const view = sectionView(data(), s, book);
        const mine = rowsWith(data().enrollments, 'studentId', user.id).find((e) => e.sectionId === s.id && e.status !== 'dropped' && e.status !== 'rejected');
        let eligibility = { ok: true, outcome: null, reason: '' };
        if (!mine) {
          try {
            // Check everything except the key, which the student types when enrolling.
            const r = evaluate(data(), { student: user, section: s.enrollmentKey ? { ...s, enrollmentKey: '' } : s, today: t });
            eligibility = { ok: true, outcome: r.status, reason: '' };
          } catch (err) {
            eligibility = { ok: false, outcome: null, reason: err.message };
          }
        }
        return { ...view, mine: mine ? { id: mine.id, status: mine.status, statusLabel: STATUS_LABELS[mine.status] } : null, eligibility };
      })
      .sort((a, b) => a.course.code.localeCompare(b.course.code) || a.name.localeCompare(b.name));
    return { term: { ...term, open: termOpen(term, t) }, sections, rules: data().settings.enrollment };
  }, { module: 'enrollment' });

  route('GET', '/api/enrollment/mine', 'student', ({ user, query }) => {
    const t = today();
    const list = data().enrollments
      .filter((e) => e.studentId === user.id && (!query.termId || e.termId === query.termId))
      .map((e) => ({ ...enrollmentView(data(), e), canDrop: canStudentDrop(data(), e, t) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list;
  }, { module: 'enrollment' });

  route('POST', '/api/enrollment', 'student', ({ user, body }) => {
    const section = findById(data().sections, body.sectionId);
    const e = enroll(data(), { student: user, section, today: today(), key: body.key }, user);
    db.save();
    return enrollmentView(data(), e);
  }, { module: 'enrollment' });

  route('POST', '/api/enrollment/:id/drop', 'student', ({ user, params }) => {
    const e = findEnrollment(params.id);
    if (e.studentId !== user.id) fail('Enrollment not found.', 404);
    if (!canStudentDrop(data(), e, today())) {
      fail(e.status === 'enrolled' ? 'The drop deadline for this term has passed. Ask the registrar.' : 'This class can no longer be dropped.');
    }
    const note = e.status === 'enrolled' ? 'Dropped by the student.' : 'Request withdrawn by the student.';
    changeStatus(data(), e, 'dropped', user, note);
    db.save();
    return enrollmentView(data(), e);
  }, { module: 'enrollment' });

  // ----- Registrar (admin panel) -----
  // Registrars work on the campus they have switched to.
  const atCampus = (campusId) => (e) => (findById(data().sections, e.sectionId)?.campusId || null) === campusId; // sectionCampus, indexed while a page is read
  const findHere = (id, campusId) => {
    const e = findEnrollment(id);
    if (!atCampus(campusId)(e)) fail('This enrollment belongs to another campus. Switch to it first.', 404);
    return e;
  };

  // Each section's seats are counted once for the whole list (seatBook): rows + enrollments, not rows × enrollments.
  route('GET', '/api/admin/enrollments', 'admin:enrollment.manage', ({ query, campusId }) => {
    const q = String(query.q || '').toLowerCase();
    const here = atCampus(campusId);
    const rows = data().enrollments
      .filter((e) => (!query.termId || e.termId === query.termId)
        && (!query.status || e.status === query.status)
        && (!query.sectionId || e.sectionId === query.sectionId)
        && (!query.studentId || e.studentId === query.studentId)
        && here(e));
    const book = rows.length ? seatBook(data()) : null;
    return rows
      .map((e) => enrollmentView(data(), e, book))
      .filter((e) => !q || [e.student?.name, e.student?.studentNo, e.section?.course.code, e.section?.course.title].some((v) => String(v || '').toLowerCase().includes(q)))
      .sort((a, b) => (query.status === 'waitlisted'
        ? a.sectionId.localeCompare(b.sectionId) || a.position - b.position // each section's queue in order
        : b.updatedAt.localeCompare(a.updatedAt)));
  });

  route('GET', '/api/admin/enrollments/summary', 'admin:enrollment.manage', ({ campusId }) => {
    const termId = data().settings.currentTermId;
    const here = data().enrollments.filter(atCampus(campusId));
    const inTerm = here.filter((e) => !termId || e.termId === termId);
    return {
      pending: here.filter((e) => e.status === 'pending').length,
      waitlisted: inTerm.filter((e) => e.status === 'waitlisted').length,
      applicants: data().users.filter((u) => u.role === 'student' && u.status === 'pending' && (u.campusIds || []).includes(campusId)).length,
    };
  });

  route('POST', '/api/admin/enrollments', 'admin:enrollment.manage', ({ user, body, campusId }) => {
    const student = findById(data().users, body.studentId);
    const section = findById(data().sections, body.sectionId);
    if (section && section.campusId !== campusId) fail('That section belongs to another campus. Switch to it first.');
    const e = enroll(data(), { student, section, today: today(), asAdmin: true, force: Boolean(body.force), note: String(body.note || '').trim() }, user);
    db.save();
    return enrollmentView(data(), e);
  });

  route('POST', '/api/admin/enrollments/:id/approve', 'admin:enrollment.manage', ({ user, params, body, campusId }) => {
    const e = findHere(params.id, campusId);
    if (e.status === 'waitlisted') {
      if (!body.force) fail('This request is on the waitlist because the section is full. Choose "Enroll over capacity" to add it anyway.');
      changeStatus(data(), e, 'enrolled', user, String(body.note || '').trim() || 'Enrolled over capacity by the registrar.');
    } else if (e.status === 'pending') {
      changeStatus(data(), e, 'enrolled', user, String(body.note || '').trim() || 'Approved.');
    } else fail(`Only pending or waitlisted requests can be approved (this one is ${STATUS_LABELS[e.status].toLowerCase()}).`);
    tellStudent(e, user, true, String(body.note || '').trim());
    db.save();
    return enrollmentView(data(), e);
  });

  // Approve many pending requests at once (Enrollment requests → Approve selected). Each is approved as
  // one by one would be, and its student told; one that cannot be (already decided, another campus, on
  // the waitlist) is skipped with the reason, and the rest still go through.
  route('POST', '/api/admin/enrollments/approve', 'admin:enrollment.manage', ({ user, body, campusId }) => {
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))] : [];
    if (!ids.length) fail('Tick at least one request to approve.');
    if (ids.length > 200) fail('Approve at most 200 requests at a time.');
    const approved = [];
    const skipped = [];
    for (const id of ids) {
      const e = data().enrollments.find((x) => x.id === id);
      const reason = !e || !atCampus(campusId)(e) ? 'Not found at this campus.'
        : e.status === 'waitlisted' ? 'On the waitlist (the section is full): enroll it over capacity by itself.'
          : e.status !== 'pending' ? `Already ${STATUS_LABELS[e.status].toLowerCase()}.` : '';
      if (reason) {
        skipped.push({ id, reason });
        continue;
      }
      changeStatus(data(), e, 'enrolled', user, 'Approved.');
      tellStudent(e, user, true, '');
      approved.push(e);
    }
    if (approved.length) db.save();
    return { approved: approved.map((e) => enrollmentView(data(), e)), skipped };
  });

  route('POST', '/api/admin/enrollments/:id/reject', 'admin:enrollment.manage', ({ user, params, body, campusId }) => {
    const e = findHere(params.id, campusId);
    if (!['pending', 'waitlisted'].includes(e.status)) fail('Only pending or waitlisted requests can be rejected. Drop an enrolled student instead.');
    changeStatus(data(), e, 'rejected', user, String(body.note || '').trim());
    tellStudent(e, user, false, String(body.note || '').trim());
    db.save();
    return enrollmentView(data(), e);
  });

  route('POST', '/api/admin/enrollments/:id/drop', 'admin:enrollment.manage', ({ user, params, body, campusId }) => {
    const e = findHere(params.id, campusId);
    if (!HOLDS_PLACE.includes(e.status)) fail('Only active enrollments can be dropped.');
    changeStatus(data(), e, 'dropped', user, String(body.note || '').trim() || 'Dropped by the registrar.');
    db.save();
    return enrollmentView(data(), e);
  });
}

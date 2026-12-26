// Admin panel routes: accounts and applicants, the catalog (programs, courses,
// terms, sections), module switches for students and teachers, settings, dashboard.
import { randomUUID } from 'node:crypto';
import { HttpError, DATE_RE, text, localDate, rowsWith, revOf, sameRev } from './util.js';
import { newPasswordHash, publicUser, passwordEncryption } from './auth.js';
import { userCan, ROLES, ADMIN_ROLES, roleLabel } from '../shared/roles.js';
import { t } from './validate.js';
import { MODULES, moduleOn } from '../shared/modules.js';
import { TIME_RE, toMinutes, meetingsClash, formatMeetings } from '../shared/schedule.js';
import { mergeSettings } from './db.js';
import { nextNumber, previewNumber } from './numbering.js';
import { DEFAULT_NUMBERING, NUMBERING_LABELS, formatProblem } from '../shared/numbering.js';
import { THEMES, HEX_RE } from '../shared/themes.js';
import { BRAND_MODES, SHORT_NAME_MAX } from '../shared/brand.js';
import { SYSTEMS, SYSTEM_STATUS, TOOLS, TOOL_ROLES } from '../shared/systems.js';
import { TWO_FACTOR_POLICIES, twoFactorRequired } from '../shared/two-factor.js';
import { hasTwoFactor } from './two-factor.js';
import { parseNetwork, SCHOOL_NETWORKS_MAX } from './ratelimit.js';
import { campusesFor, inCampus, canReach, canManage, campusIdsFrom, campusName } from './campus.js';
import { forgetUser } from './notifications.js';
import { POLICY_TEXT_MAX, POLICY_URL_MAX, REGISTRATION_FIELDS, mergeRegistrationFields } from '../shared/registration.js';
import {
  findById, sectionView, enrollmentView, seatsTaken, seatBook, promoteWaitlist, changeStatus, HOLDS_PLACE, termOpen,
} from './enrollment.js';
import { freezeStartedTerms, schoolTypesFit } from './learn-grading.js';
import { referrers, describeReferrers, removeSection, accountRecords } from './references.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const need = (user, permission) => {
  if (!userCan(user, permission)) fail('Your account does not have access to this.', 403);
};
const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Which permission manages accounts of each type.
const MANAGES = { student: 'students.manage', teacher: 'teachers.manage', guardian: 'guardians.manage', registrar: 'admins.manage', dean: 'admins.manage', admin: 'admins.manage' };

export function nextStudentNo(data, year = new Date().getFullYear()) {
  return nextNumber(data, 'studentNo', { date: `${year}-${localDate().slice(5)}` });
}

export function validateUserFields(input, data, existing) {
  const role = existing ? existing.role : input.role;
  if (!ROLES[role]) fail('Pick an account type.');
  const u = {
    name: text(input.name, 120),
    username: text(input.username, 40).toLowerCase(),
    email: text(input.email, 160).toLowerCase(),
  };
  if (!u.name) fail('Name is required.');
  if (!USERNAME_RE.test(u.username)) fail('Username: 3–40 lowercase letters, numbers, dots, dashes or underscores.');
  if (u.email && !EMAIL_RE.test(u.email)) fail('That email address does not look right.');
  if (data.users.some((x) => x.username === u.username && x.id !== existing?.id)) fail(`The username ${u.username} is already taken.`);
  if (role === 'student') {
    u.programId = input.programId || null;
    if (u.programId && !findById(data.programs, u.programId)) fail('Program not found.');
    u.yearLevel = Math.min(6, Math.max(1, Number(input.yearLevel) || 1));
    u.studentNo = text(input.studentNo, 30);
    if (u.studentNo && data.users.some((x) => x.studentNo === u.studentNo && x.id !== existing?.id)) fail(`Student number ${u.studentNo} is already used.`);
  }
  if (role === 'teacher') {
    u.department = text(input.department, 120);
    u.employeeNo = text(input.employeeNo, 30);
  }
  if (role === 'guardian') {
    u.phone = text(input.phone, 40);
    if (u.phone && !/^[0-9+()\-\s]{7,40}$/.test(u.phone)) fail('That phone number does not look right.');
  }
  return { role, ...u };
}

function validateMeetings(list) {
  if (!Array.isArray(list)) return [];
  const out = list.map((m) => ({ day: Number(m.day), start: String(m.start || ''), end: String(m.end || '') }));
  for (const m of out) {
    if (!(m.day >= 0 && m.day <= 6)) fail('Meeting day must be Sunday to Saturday.');
    if (!TIME_RE.test(m.start) || !TIME_RE.test(m.end)) fail('Meeting times must be HH:MM.');
    if (toMinutes(m.end) <= toMinutes(m.start)) fail('A class must end after it starts.');
  }
  return out;
}

function prerequisiteCycle(data, courseId, prereqs) {
  // Would courseId become its own (indirect) prerequisite?
  const seen = new Set();
  const stack = [...prereqs];
  while (stack.length) {
    const id = stack.pop();
    if (id === courseId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(findById(data.courses, id)?.prerequisites || []));
  }
  return false;
}

// School networks (Sign-in and passwords): up to SCHOOL_NETWORKS_MAX addresses or ranges, each with a
// label (the campus), checked by parseNetwork; the same one twice is kept once.
function cleanSchoolNetworks(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) fail('School networks: send a list.');
  if (list.length > SCHOOL_NETWORKS_MAX) fail(`School networks: up to ${SCHOOL_NETWORKS_MAX} addresses or ranges.`);
  const out = [];
  for (const e of list) {
    const raw = typeof e === 'string' ? e : e?.cidr;
    let cidr;
    try {
      ({ cidr } = parseNetwork(raw));
    } catch (err) {
      fail(`School networks: ${err.message}`);
    }
    if (out.some((x) => x.cidr === cidr)) continue;
    const label = String((typeof e === 'object' && e?.label) || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    out.push({ cidr, label });
  }
  return out;
}

export function registerAdminRoutes(route, ctx) {
  const { db, today } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const now = () => new Date().toISOString();
  const found = (list, id, label) => findById(list, id) || fail(`${label} not found.`, 404);
  const activeAdmins = () => data().users.filter((u) => u.role === 'admin' && u.status === 'active');

  // ----- Dashboard -----
  // The day sheet (public/js/admin/views/dashboard.js): what waits for the office (enrollment requests, applicants,
  // full sections with a waitlist, students in no section), the seats of the term, its dates and the latest activity.
  // A queue's details go only to those who may act on it (enrollment.manage, students.manage), as the sidebar does.
  route('GET', '/api/admin/dashboard', 'admin:dashboard', ({ user, campusId }) => {
    const d = data();
    const term = findById(d.terms, d.settings.currentTermId);
    const here = new Set(d.sections.filter((s) => s.campusId === campusId).map((s) => s.id));
    const sections = d.sections.filter((s) => here.has(s.id) && term && s.termId === term.id && s.status !== 'cancelled');
    const campusEnrollments = d.enrollments.filter((e) => here.has(e.sectionId));
    const inTerm = campusEnrollments.filter((e) => term && e.termId === term.id);
    const people = d.users.filter((u) => (u.campusIds || []).includes(campusId));
    const count = (status) => inTerm.filter((e) => e.status === status).length;
    const students = people.filter((u) => u.role === 'student' && u.status === 'active');
    const courseOf = (id) => findById(d.courses, id) || {};
    const oldest = (list, key) => list.map((x) => x[key]).filter(Boolean).sort()[0] || null;
    const book = seatBook(d); // every section's seats, counted once
    // A section in a word: what the bar list and the waitlist line need, no roster.
    const brief = (s) => {
      const v = sectionView(d, s, book);
      return { id: v.id, code: v.course.code, name: v.name, title: v.course.title, teacher: v.teacher?.name || '', taken: v.taken, capacity: v.capacity, waitlisted: v.waitlisted, prerequisites: v.course.prerequisites };
    };
    const seats = sections.map(brief);
    const share = (s) => (s.capacity ? s.taken / s.capacity : 0);
    const pending = inTerm.filter((e) => e.status === 'pending');
    const pendingByCourse = new Map();
    for (const e of pending) pendingByCourse.set(courseOf(e.courseId).code || '?', (pendingByCourse.get(courseOf(e.courseId).code || '?') || 0) + 1);
    const holdsPlace = new Set(inTerm.filter((e) => HOLDS_PLACE.includes(e.status)).map((e) => e.studentId));
    const noSection = students.filter((u) => !holdsPlace.has(u.id));
    const applicants = people.filter((u) => u.role === 'student' && u.status === 'pending');
    const firstApplicant = applicants.slice().sort((a, b) => (a.appliedAt || a.createdAt).localeCompare(b.appliedAt || b.createdAt))[0];
    // The teacher's load this term at the campus (the waitlist's side sheet weighs opening another section).
    const load = (teacherId) => {
      const mine = sections.filter((s) => s.teacherId && s.teacherId === teacherId);
      return { sections: mine.length, units: mine.reduce((n, s) => n + (Number(courseOf(s.courseId).units) || 0), 0) };
    };
    const day = today();
    const exam = term ? d.events.filter((ev) => ev.category === 'exam' && (!ev.campusId || ev.campusId === campusId) && (ev.endDate || ev.startDate) >= day && ev.startDate <= term.endDate).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] : null;
    return {
      term: term ? { ...term, open: termOpen(term, day) } : null,
      today: day,
      campus: campusName(d, campusId),
      students: students.length,
      applicants: applicants.length,
      teachers: people.filter((u) => u.role === 'teacher' && u.status === 'active').length,
      courses: d.courses.filter((c) => c.status !== 'retired').length,
      sections: sections.length,
      enrolled: count('enrolled'),
      pending: count('pending'),
      waitlisted: count('waitlisted'),
      enrolledStudents: new Set(inTerm.filter((e) => e.status === 'enrolled').map((e) => e.studentId)).size,
      unassigned: sections.filter((s) => !s.teacherId).length,
      // Seats: offered, held (enrolled and pending requests both hold a seat), and the sections at either end.
      capacity: seats.reduce((n, s) => n + s.capacity, 0),
      sectionsFull: seats.filter((s) => s.taken >= s.capacity).length,
      sectionsOneLeft: seats.filter((s) => s.capacity - s.taken === 1).length,
      sectionsLow: seats.filter((s) => share(s) < 0.3).length,
      fullest: seats.slice().sort((a, b) => share(b) - share(a) || b.waitlisted - a.waitlisted || b.taken - a.taken).slice(0, 4),
      emptiest: seats.slice().sort((a, b) => share(a) - share(b) || a.taken - b.taken).slice(0, 5),
      // Students with no section this term (no request, seat or place on a waitlist).
      noSection: noSection.length,
      noSectionNames: noSection.slice(0, 3).map((u) => ({ id: u.id, name: u.name })),
      exam: exam ? { title: exam.title, startDate: exam.startDate, endDate: exam.endDate || exam.startDate } : null,
      ...(userCan(user, 'enrollment.manage') ? {
        enrollments: inTerm.length, // behind "All N" on the latest activity: Enrollment requests' All tab for this term
        pendingStudents: new Set(pending.map((e) => e.studentId)).size,
        pendingOldestAt: oldest(pending, 'createdAt'),
        pendingTop: [...pendingByCourse].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 2).map(([code, n]) => ({ code, n })),
        // Full sections with a waitlist, longest first: who waits, since when, and whether the course has another section.
        waitlists: seats.filter((s) => s.waitlisted > 0).sort((a, b) => b.waitlisted - a.waitlisted).map((s) => {
          const sec = findById(d.sections, s.id);
          return { ...s, since: oldest(book.waitlist(s.id).filter((e) => term && e.termId === term.id).map((e) => ({ at: e.queuedAt || e.createdAt })), 'at'), otherSections: sections.filter((o) => o.courseId === sec.courseId && o.id !== sec.id).length, teacherLoad: sec.teacherId ? load(sec.teacherId) : null, room: sec.room || '' };
        }),
      } : {}),
      ...(userCan(user, 'students.manage') && firstApplicant ? {
        applicantsOldest: { name: firstApplicant.name, program: findById(d.programs, firstApplicant.programId)?.code || '', appliedAt: firstApplicant.appliedAt || firstApplicant.createdAt },
      } : {}),
      recent: campusEnrollments
        .slice()
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 12)
        .map((e) => enrollmentView(d, e, book)),
    };
  });

  // ----- Accounts -----
  // A parent or guardian with children at a campus the caller does not cover (server/campus.js canManage).
  const OTHER_CAMPUS_GUARDIAN = 'This parent or guardian also has a child at a campus you do not cover, so their account opens records you cannot see. An administrator, or a registrar of every one of those campuses, changes it.';
  const withCampuses = (u) => ({ ...publicUser(u), campusNames: u.role === 'admin' ? ['All campuses'] : (u.campusIds || []).map((id) => campusName(data(), id)).filter(Boolean) });

  route('GET', '/api/admin/users', 'admin', ({ user, query, campusId }) => {
    const role = query.role;
    if (role === 'student') need(user, 'students.manage');
    else if (role === 'teacher') need(user, 'teachers.view');
    else if (role === 'guardian') need(user, 'guardians.manage');
    else need(user, 'admins.manage');
    const roles = role === 'staff' || !role ? ADMIN_ROLES : [role];
    return data().users
      .filter((u) => roles.includes(u.role) && (!query.status || u.status === query.status) && (u.role === 'admin' || inCampus(u, campusId)))
      .map((u) => {
        const out = withCampuses(u);
        if (u.role === 'student') {
          out.program = findById(data().programs, u.programId)?.code || '';
          out.currentUnits = rowsWith(data().enrollments, 'studentId', u.id)
            .filter((e) => e.termId === data().settings.currentTermId && e.status === 'enrolled')
            .reduce((s, e) => s + (findById(data().courses, e.courseId)?.units || 0), 0);
        }
        if (u.role === 'teacher') out.sections = rowsWith(data().sections, 'teacherId', u.id).filter((s) => s.campusId === campusId && s.termId === data().settings.currentTermId && s.status !== 'cancelled').length;
        return out;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  route('GET', '/api/admin/users/:id', 'admin', ({ user, params }) => {
    const u = found(data().users, params.id, 'Account');
    need(user, u.role === 'teacher' ? 'teachers.view' : MANAGES[u.role]);
    if (!canReach(data(), user, u)) fail('Account not found.', 404);
    const out = withCampuses(u);
    if (u.role === 'student') {
      out.program = findById(data().programs, u.programId) || null;
      out.enrollments = data().enrollments.filter((e) => e.studentId === u.id).map((e) => enrollmentView(data(), e)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    if (u.role === 'teacher') out.sections = data().sections.filter((s) => s.teacherId === u.id).map((s) => sectionView(data(), s));
    return out;
  });

  route('POST', '/api/admin/users', 'admin', async ({ user, body, campusId }) => {
    if (body.role === 'applicant') fail('Job applicants sign up themselves, from Job openings on the home page.');
    need(user, MANAGES[body.role] || 'admins.manage');
    validateUserFields(body, data());
    const passwordHash = await newPasswordHash(body.password, data().settings.security);
    // Checked again after the (slow) hash, then saved without pausing.
    const fields = validateUserFields(body, data());
    fields.campusIds = campusIdsFrom(data(), user, fields.role, body.campusIds, campusId);
    const u = {
      id: randomUUID(),
      ...fields,
      status: 'active',
      mustChangePassword: Boolean(data().settings.security?.forcePasswordChange) || body.mustChangePassword !== false,
      passwordHash,
      createdAt: now(),
    };
    if (u.role === 'student' && !u.studentNo) u.studentNo = nextStudentNo(data());
    data().users.push(u);
    save();
    return publicUser(u);
  });

  route('PUT', '/api/admin/users/:id', 'admin', ({ user, params, body }) => {
    const u = found(data().users, params.id, 'Account');
    need(user, MANAGES[u.role]);
    if (!canReach(data(), user, u)) fail('Account not found.', 404);
    if (!canManage(data(), user, u)) fail(OTHER_CAMPUS_GUARDIAN, 403);
    const fields = validateUserFields(body, data(), u);
    if ('campusIds' in body && u.role !== 'admin') {
      // Campuses outside the caller's reach stay as they are.
      const mine = new Set(campusesFor(data(), user).map((c) => c.id));
      const kept = (u.campusIds || []).filter((id) => !mine.has(id));
      const chosen = campusIdsFrom(data(), user, u.role, [...(Array.isArray(body.campusIds) ? body.campusIds : [body.campusIds]).filter((id) => mine.has(id)), ...kept], null);
      if (u.role === 'student' && chosen[0] !== u.campusIds?.[0] && data().enrollments.some((e) => e.studentId === u.id && HOLDS_PLACE.includes(e.status))) {
        fail('Drop this student from their current classes before moving them to another campus.');
      }
      fields.campusIds = chosen;
    }
    if ('status' in body && ['active', 'disabled'].includes(body.status) && u.status !== 'pending' && u.status !== 'rejected') {
      if (u.id === user.id && body.status === 'disabled') fail('You cannot disable your own account.');
      if (u.role === 'admin' && body.status === 'disabled' && activeAdmins().length <= 1 && u.status === 'active') fail('Keep at least one active administrator.');
      fields.status = body.status;
    }
    if (u.role === 'student' && !fields.studentNo) fields.studentNo = u.studentNo || nextStudentNo(data());
    Object.assign(u, fields, { updatedAt: now() });
    if (u.status === 'disabled') ctx.signOutEverywhere(u.id);
    save();
    return publicUser(u);
  });

  route('POST', '/api/admin/users/:id/reset-password', 'admin', async ({ user, params, body }) => {
    const reach = () => {
      const u = found(data().users, params.id, 'Account');
      need(user, MANAGES[u.role]);
      if (!canReach(data(), user, u)) fail('Account not found.', 404);
      if (!canManage(data(), user, u)) fail(OTHER_CAMPUS_GUARDIAN, 403);
      return u;
    };
    reach();
    const passwordHash = await newPasswordHash(body.password, data().settings.security);
    const u = reach(); // checked again after the hash
    u.passwordHash = passwordHash;
    u.mustChangePassword = true;
    ctx.signOutEverywhere(u.id);
    save();
    return { ok: true };
  });

  route('DELETE', '/api/admin/users/:id', 'admin', ({ user, params, ip, agent }) => {
    const u = found(data().users, params.id, 'Account');
    need(user, MANAGES[u.role]);
    if (!canReach(data(), user, u)) fail('Account not found.', 404);
    if (!canManage(data(), user, u)) fail(OTHER_CAMPUS_GUARDIAN, 403);
    if (u.id === user.id) fail('You cannot delete your own account.');
    if (u.role === 'admin' && u.status === 'active' && activeAdmins().length <= 1) fail('Keep at least one active administrator.');
    const used = accountRecords(data(), u, ctx.auditLog.entries());
    if (used.length) fail(`This account has ${used.join(', ')}. Disable it instead (Edit, status Disabled), so the records keep who made them.`);
    data().users.splice(data().users.indexOf(u), 1);
    data().guardianLinks = data().guardianLinks.filter((l) => l.guardianId !== u.id && l.studentId !== u.id);
    data().studentProfiles = data().studentProfiles.filter((p) => p.studentId !== u.id);
    data().documentRequests = data().documentRequests.filter((r) => r.studentId !== u.id);
    data().studentHolds = (data().studentHolds || []).filter((h) => h.studentId !== u.id);
    // Rubrics only this account could reach go with it; those the school shares stay for everyone (an administrator manages the sharing).
    data().rubrics = (data().rubrics || []).filter((r) => r.ownerId !== u.id || r.share === 'school');
    ctx.tidyAvatars?.(); // its picture goes with it
    forgetUser(data(), u.id); // its notifications, and its name on others'
    ctx.signOutEverywhere(u.id);
    ctx.audit({ kind: 'account', system: 'admin', action: 'Deleted an account', actor: user, targetName: `${u.name} (${u.username}, ${roleLabel(u.role)})`, ip, agent });
    save();
    return { ok: true };
  }, { audit: false });

  // Applicants (students who applied from the portal).
  route('POST', '/api/admin/users/:id/approve', 'admin:students.manage', ({ user, params, body }) => {
    const u = found(data().users, params.id, 'Applicant');
    if (!canReach(data(), user, u)) fail('Applicant not found.', 404);
    if (u.role !== 'student' || u.status !== 'pending') fail('Only pending applicants can be admitted.');
    if (body.programId !== undefined) {
      if (body.programId && !findById(data().programs, body.programId)) fail('Program not found.');
      u.programId = body.programId || null;
    }
    if (body.yearLevel !== undefined && body.yearLevel !== '') {
      const y = Number(body.yearLevel);
      if (!(Number.isInteger(y) && y >= 1 && y <= 6)) fail('Year level is 1 to 6.');
      u.yearLevel = y;
    }
    u.status = 'active';
    u.studentNo ||= nextStudentNo(data());
    u.admittedAt = now();
    // What the student gave at registration (the school's fields) goes to their student profile in
    // Academic; anything the registrar already wrote there stays.
    const details = u.registrationDetails || {};
    if (Object.keys(details).length) {
      let p = data().studentProfiles.find((x) => x.studentId === u.id);
      if (!p) data().studentProfiles.push((p = { id: randomUUID(), studentId: u.id, studentType: 'new', requirements: {}, education: [], createdAt: now() }));
      for (const [k, v] of Object.entries(details)) if (v !== '' && v != null && (k === 'studentType' || !p[k])) p[k] = v;
      p.updatedAt = now();
    }
    // The bell: waiting for them at their first sign-in.
    const enroll = moduleOn(data().modules, 'enrollment', 'student');
    ctx.notify?.([u.id], {
      system: 'lms', kind: 'applicant.admitted', title: `You are admitted to ${data().settings.schoolName || 'the school'}`,
      body: `Student number ${u.studentNo}${enroll ? ' · You can now ask to enroll in classes' : ''}`, link: enroll ? '/lms/#/enroll' : '/lms/#/home',
    }, { actorId: user.id });
    save();
    return publicUser(u);
  });

  route('POST', '/api/admin/users/:id/reject', 'admin:students.manage', ({ user, params, body }) => {
    const u = found(data().users, params.id, 'Applicant');
    if (!canReach(data(), user, u)) fail('Applicant not found.', 404);
    if (u.role !== 'student' || u.status !== 'pending') fail('Only pending applicants can be declined.');
    u.status = 'rejected';
    u.decisionNote = text(body.note, 500);
    save();
    return publicUser(u);
  });

  // ----- Programs -----
  route('GET', '/api/admin/programs', 'admin', ({ campusId }) =>
    data().programs.map((p) => ({ ...p, students: data().users.filter((u) => u.programId === p.id && u.status === 'active' && inCampus(u, campusId)).length })));

  const validateProgram = (b, existing) => {
    const p = { code: text(b.code, 20).toUpperCase(), name: text(b.name, 160), description: text(b.description, 1000) };
    if (!p.code || !p.name) fail('Program code and name are required.');
    // The campuses that offer it (none: every campus). Create Student Account lists a campus's programs.
    if ('campusIds' in b) {
      const ids = Array.isArray(b.campusIds) ? b.campusIds : [b.campusIds].filter(Boolean);
      p.campusIds = [...new Set(ids.map(String))].filter((id) => findById(data().campuses, id));
    } else p.campusIds = existing?.campusIds || [];
    if (data().programs.some((x) => x.code === p.code && x.id !== existing?.id)) fail(`Program ${p.code} already exists.`);
    return p;
  };
  route('POST', '/api/admin/programs', 'admin:catalog.manage', ({ body }) => {
    const p = { id: randomUUID(), ...validateProgram(body), createdAt: now() };
    data().programs.push(p);
    save();
    return p;
  });
  route('PUT', '/api/admin/programs/:id', 'admin:catalog.manage', ({ params, body }) => {
    const p = found(data().programs, params.id, 'Program');
    Object.assign(p, validateProgram(body, p));
    save();
    return p;
  });
  route('DELETE', '/api/admin/programs/:id', 'admin:catalog.manage', ({ params }) => {
    const p = found(data().programs, params.id, 'Program');
    if (data().users.some((u) => u.programId === p.id)) fail('Students are in this program. Move them first.');
    // Anything else that names the program (curricula, courses offered to it, fee schedules, graduations…) would be left pointing at nothing.
    const held = referrers(data(), 'programId', p.id, { ignore: ['programs'] });
    if (held.length) fail(`This program is still used by ${describeReferrers(held)}. Change or remove those first.`);
    data().programs.splice(data().programs.indexOf(p), 1);
    save();
    return { ok: true };
  });

  // ----- Terms -----
  route('GET', '/api/admin/terms', 'admin', ({ campusId }) =>
    data().terms.map((t) => ({
      ...t,
      open: termOpen(t, today()),
      current: t.id === data().settings.currentTermId,
      sections: data().sections.filter((s) => s.termId === t.id && s.campusId === campusId && s.status !== 'cancelled').length,
    })));

  const validateTerm = (b) => {
    const t = {
      name: text(b.name, 120),
      startDate: b.startDate || '',
      endDate: b.endDate || '',
      enrollStart: b.enrollStart || '',
      enrollEnd: b.enrollEnd || '',
      dropDeadline: b.dropDeadline || '',
      status: b.status === 'archived' ? 'archived' : 'active',
    };
    if (!t.name) fail('Term name is required.');
    for (const [k, label] of [['startDate', 'Classes start'], ['endDate', 'Classes end'], ['enrollStart', 'Enrollment opens'], ['enrollEnd', 'Enrollment closes']]) {
      if (!DATE_RE.test(t[k])) fail(`${label} must be a date.`);
    }
    if (t.dropDeadline && !DATE_RE.test(t.dropDeadline)) fail('Drop deadline must be a date.');
    if (t.endDate < t.startDate) fail('Classes must end after they start.');
    if (t.enrollEnd < t.enrollStart) fail('Enrollment must close after it opens.');
    return t;
  };
  route('POST', '/api/admin/terms', 'admin:catalog.manage', ({ body }) => {
    const t = { id: randomUUID(), ...validateTerm(body), createdAt: now() };
    data().terms.push(t);
    if (!data().settings.currentTermId || body.makeCurrent) data().settings.currentTermId = t.id;
    save();
    return t;
  });
  route('PUT', '/api/admin/terms/:id', 'admin:catalog.manage', ({ params, body }) => {
    const t = found(data().terms, params.id, 'Term');
    Object.assign(t, validateTerm(body));
    if (body.makeCurrent) data().settings.currentTermId = t.id;
    save();
    return t;
  });
  route('DELETE', '/api/admin/terms/:id', 'admin:catalog.manage', ({ params }) => {
    const t = found(data().terms, params.id, 'Term');
    if (data().sections.some((s) => s.termId === t.id)) fail('This term has sections. Archive it instead.');
    // Grades, fees and other records of the term would be left pointing at nothing. The policy kept for it goes with it.
    const held = referrers(data(), 'termId', t.id, { ignore: ['terms', 'gradePolicyTerms'] });
    if (held.length) fail(`This term still has ${describeReferrers(held)}. Archive it instead.`);
    data().gradePolicyTerms = (data().gradePolicyTerms || []).filter((x) => x.termId !== t.id);
    data().terms.splice(data().terms.indexOf(t), 1);
    if (data().settings.currentTermId === t.id) data().settings.currentTermId = data().terms.at(-1)?.id || null;
    save();
    return { ok: true };
  });

  // ----- Courses (the catalog) -----
  route('GET', '/api/admin/courses', 'admin', ({ campusId }) =>
    data().courses.map((c) => ({
      ...c,
      prerequisiteCodes: (c.prerequisites || []).map((id) => findById(data().courses, id)?.code).filter(Boolean),
      sections: data().sections.filter((s) => s.courseId === c.id && s.campusId === campusId && s.termId === data().settings.currentTermId && s.status !== 'cancelled').length,
    })).sort((a, b) => a.code.localeCompare(b.code)));

  const validateCourse = (b, existing) => {
    const c = {
      code: text(b.code, 20).toUpperCase(),
      title: text(b.title, 160),
      units: Number(b.units),
      description: text(b.description, 2000),
      prerequisites: [...new Set(Array.isArray(b.prerequisites) ? b.prerequisites : [])],
      programIds: [...new Set(Array.isArray(b.programIds) ? b.programIds : [])].filter((id) => findById(data().programs, id)),
      status: b.status === 'retired' ? 'retired' : 'active',
    };
    if (!c.code || !c.title) fail('Course code and title are required.');
    if (!(c.units > 0 && c.units <= 12)) fail('Units must be between 0.5 and 12.');
    if (data().courses.some((x) => x.code === c.code && x.id !== existing?.id)) fail(`Course ${c.code} already exists.`);
    for (const id of c.prerequisites) if (!findById(data().courses, id)) fail('A prerequisite course was not found.');
    if (existing && prerequisiteCycle(data(), existing.id, c.prerequisites)) fail('Those prerequisites would make this course require itself.');
    return c;
  };
  route('POST', '/api/admin/courses', 'admin:catalog.manage', ({ body }) => {
    const c = { id: randomUUID(), ...validateCourse(body), createdAt: now() };
    data().courses.push(c);
    save();
    return c;
  });
  route('PUT', '/api/admin/courses/:id', 'admin:catalog.manage', ({ params, body }) => {
    const c = found(data().courses, params.id, 'Course');
    Object.assign(c, validateCourse(body, c), { updatedAt: now() });
    save();
    return c;
  });
  route('DELETE', '/api/admin/courses/:id', 'admin:catalog.manage', ({ params }) => {
    const c = found(data().courses, params.id, 'Course');
    if (data().sections.some((s) => s.courseId === c.id)) fail('This course has sections. Retire it instead.');
    if (data().courses.some((x) => x.prerequisites?.includes(c.id))) fail('Another course lists this one as a prerequisite.');
    data().courses.splice(data().courses.indexOf(c), 1);
    save();
    return { ok: true };
  });

  // ----- Sections (a course offered in a term) -----
  const adminSection = (s, book = null) => ({ ...sectionView(data(), s, book), enrollmentKey: s.enrollmentKey || '', courseId: s.courseId, termId: s.termId, teacherId: s.teacherId, campusId: s.campusId, campusName: campusName(data(), s.campusId) });
  const sectionHere = (id, campusId) => {
    const s = found(data().sections, id, 'Section');
    if (s.campusId !== campusId) fail(`This section is at ${campusName(data(), s.campusId)}. Switch to that campus first.`, 404);
    return s;
  };

  route('GET', '/api/admin/sections', 'admin', ({ query, campusId }) => {
    const book = seatBook(data()); // every section's seats, counted once
    return data().sections
      .filter((s) => s.campusId === campusId)
      .filter((s) => (!query.termId || s.termId === query.termId) && (!query.teacherId || s.teacherId === query.teacherId) && (!query.courseId || s.courseId === query.courseId))
      .map((s) => adminSection(s, book))
      .sort((a, b) => a.course.code.localeCompare(b.course.code) || a.name.localeCompare(b.name));
  });

  route('GET', '/api/admin/sections/:id', 'admin', ({ params, campusId }) => {
    const s = sectionHere(params.id, campusId);
    const book = seatBook(data());
    const roster = data().enrollments.filter((e) => e.sectionId === s.id).map((e) => enrollmentView(data(), e, book));
    return { ...adminSection(s, book), roster };
  });

  const validateSection = (b, existing, campusId) => {
    const s = {
      courseId: b.courseId,
      termId: b.termId,
      name: text(b.name, 20).toUpperCase(),
      teacherId: b.teacherId || null,
      capacity: Math.floor(Number(b.capacity)),
      room: text(b.room, 60),
      meetings: validateMeetings(b.meetings),
      status: ['open', 'closed', 'cancelled'].includes(b.status) ? b.status : 'open',
      enrollmentKey: text(b.enrollmentKey, 40),
    };
    const course = found(data().courses, s.courseId, 'Course');
    found(data().terms, s.termId, 'Term');
    if (!s.name) fail('Section name is required (e.g. A).');
    if (!(s.capacity >= 1 && s.capacity <= 1000)) fail('Capacity must be between 1 and 1000.');
    if (s.teacherId) {
      const t = findById(data().users, s.teacherId);
      if (!t || t.role !== 'teacher') fail('Pick a teacher account.');
      if (!inCampus(t, campusId)) fail(`${t.name} does not teach at ${campusName(data(), campusId)}. Add the campus to their account first.`);
      if (s.status !== 'cancelled') {
        const clash = data().sections.find((o) => o.id !== existing?.id && o.teacherId === s.teacherId && o.termId === s.termId && o.status !== 'cancelled' && meetingsClash(o.meetings, s.meetings));
        if (clash) fail(`${t.name} already teaches ${findById(data().courses, clash.courseId)?.code} ${clash.name} at that time (${formatMeetings(clash.meetings)}).`);
      }
    }
    if (data().sections.some((o) => o.id !== existing?.id && o.campusId === campusId && o.courseId === s.courseId && o.termId === s.termId && o.name === s.name)) {
      fail(`${course.code} already has a section ${s.name} this term.`);
    }
    if (existing && (existing.courseId !== s.courseId || existing.termId !== s.termId) && data().enrollments.some((e) => e.sectionId === existing.id)) {
      fail('Students have enrolled in this section, so its course and term can no longer change.');
    }
    return s;
  };

  route('POST', '/api/admin/sections', 'admin:catalog.manage', ({ body, campusId }) => {
    const s = { id: randomUUID(), ...validateSection(body, null, campusId), campusId, createdAt: now() };
    data().sections.push(s);
    save();
    return adminSection(s);
  });

  route('PUT', '/api/admin/sections/:id', 'admin:catalog.manage', ({ user, params, body, campusId }) => {
    const s = sectionHere(params.id, campusId);
    const next = validateSection(body, s, campusId);
    if (next.capacity < seatsTaken(data(), s.id) && next.status !== 'cancelled') {
      fail(`${seatsTaken(data(), s.id)} students already hold seats. Capacity cannot go below that; drop students first.`);
    }
    const cancelling = next.status === 'cancelled' && s.status !== 'cancelled';
    Object.assign(s, next, { updatedAt: now() });
    if (cancelling) {
      for (const e of data().enrollments.filter((x) => x.sectionId === s.id && HOLDS_PLACE.includes(x.status))) {
        changeStatus(data(), e, 'dropped', user, 'The section was cancelled.');
      }
    } else promoteWaitlist(data(), s.id); // capacity may have gone up
    save();
    return adminSection(s);
  });

  // Capacity alone (the dashboard's "Add seats"): nothing else of the section is read from the request, so its
  // meeting times, teacher, course, room and status stay as they are. The waitlist moves up as after any edit
  // (promoteWaitlist). expect.capacity: the capacity the person saw; when it has changed meanwhile, nothing is done.
  route('PUT', '/api/admin/sections/:id/capacity', 'admin:catalog.manage', ({ user, params, body, campusId, ip, agent }) => {
    const s = sectionHere(params.id, campusId);
    const label = `${findById(data().courses, s.courseId)?.code || '?'} ${s.name}`;
    if (s.status === 'cancelled') fail(`${label} is cancelled: its seats cannot change.`);
    const seen = body.expect?.capacity;
    if (seen != null && Number(seen) !== s.capacity) fail(`${label} changed since you opened it: it now has ${s.capacity} seats. Check it before you decide.`, 409);
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000) fail('Capacity must be a whole number between 1 and 1000.');
    const taken = seatsTaken(data(), s.id);
    if (capacity < taken) fail(`${taken} students already hold seats. Capacity cannot go below that; drop students first.`);
    const before = s.capacity;
    Object.assign(s, { capacity, updatedAt: now() });
    const moved = promoteWaitlist(data(), s.id);
    ctx.audit({
      kind: 'change', system: 'admin', action: 'Changed a section\'s capacity', actor: user, target: { id: s.id, name: label }, ip, agent,
      changes: [{ field: 'Capacity', from: String(before), to: String(capacity) }],
      detail: moved.length ? `${moved.length} moved up from the waitlist: ${moved.map((e) => findById(data().users, e.studentId)?.name || '?').join(', ')}`.slice(0, 400) : 'Nobody moved up from the waitlist',
    });
    save();
    return { ...adminSection(s), moved: moved.length };
  }, { audit: false });

  route('DELETE', '/api/admin/sections/:id', 'admin:catalog.manage', ({ params, campusId }) => {
    const s = sectionHere(params.id, campusId);
    if (data().enrollments.some((e) => e.sectionId === s.id)) fail('This section has enrollment records. Cancel it instead.');
    removeSection(data(), s.id, ctx.files); // with its activities, access codes, page-leave logs, own weights, import log and files
    save();
    return { ok: true };
  });

  // ----- Campuses -----
  route('GET', '/api/admin/campuses', 'admin', ({ user }) => campusesFor(data(), user).map((c) => ({
    ...c,
    students: data().users.filter((u) => u.role === 'student' && u.status === 'active' && inCampus(u, c.id)).length,
    teachers: data().users.filter((u) => u.role === 'teacher' && u.status === 'active' && inCampus(u, c.id)).length,
    sections: data().sections.filter((s) => s.campusId === c.id && s.termId === data().settings.currentTermId && s.status !== 'cancelled').length,
  })));
  const campusFields = (b, existing) => {
    const c = { name: text(b.name, 80), code: text(b.code, 12).toUpperCase(), address: text(b.address, 300) };
    if (!c.name) fail('Give the campus a name.');
    if (data().campuses.some((x) => x.id !== existing?.id && x.name.toLowerCase() === c.name.toLowerCase())) fail(`There is already a campus called ${c.name}.`);
    if (c.code && data().campuses.some((x) => x.id !== existing?.id && x.code === c.code)) fail(`The code ${c.code} is already used.`);
    return c;
  };
  route('POST', '/api/admin/campuses', 'admin:campuses.manage', ({ body }) => {
    const c = { id: randomUUID(), ...campusFields(body), createdAt: now() };
    data().campuses.push(c);
    save();
    return c;
  });
  route('PUT', '/api/admin/campuses/:id', 'admin:campuses.manage', ({ params, body }) => {
    const c = found(data().campuses, params.id, 'Campus');
    Object.assign(c, campusFields(body, c), { updatedAt: now() });
    save();
    return c;
  });
  route('DELETE', '/api/admin/campuses/:id', 'admin:campuses.manage', ({ params }) => {
    const c = found(data().campuses, params.id, 'Campus');
    if (data().campuses.length === 1) fail('The school needs at least one campus.');
    if (data().sections.some((s) => s.campusId === c.id) || data().users.some((u) => (u.campusIds || []).includes(c.id))) fail('This campus has people or sections. Move them first.');
    // Every record kept by campus (grade sheets, graduations, old-records batches, Basic education learners, payroll…) would become unreachable.
    const held = referrers(data(), 'campusId', c.id, { ignore: ['campuses', 'news', 'events'] });
    if (held.length) fail(`This campus still has ${describeReferrers(held)}. A campus with records is kept: rename it instead.`);
    data().campuses.splice(data().campuses.indexOf(c), 1);
    for (const k of ['news', 'events']) data()[k] = data()[k].filter((x) => x.campusId !== c.id);
    save();
    return { ok: true };
  });

  // ----- Modules for students, teachers and parents & guardians -----
  route('GET', '/api/admin/modules', 'admin', () => ({ modules: MODULES, config: data().modules }));
  route('PUT', '/api/admin/modules', 'admin:modules.config', ({ body }) => {
    const next = {};
    for (const m of MODULES) {
      const v = body.config?.[m.id] || {};
      next[m.id] = { student: Boolean(v.student), teacher: Boolean(v.teacher), ...(m.guardian ? { guardian: v.guardian === undefined ? true : Boolean(v.guardian) } : {}) }; // missing (older saves): on
    }
    data().modules = next;
    save();
    return { modules: MODULES, config: next };
  });

  // ----- Activity types and grade weights -----
  route('GET', '/api/admin/activity-types', 'admin', () => data().activityTypes.map((t) => ({ ...t, used: data().assignments.filter((x) => x.typeId === t.id).length })));
  route('PUT', '/api/admin/activity-types', 'admin:settings.edit', ({ body }) => {
    const list = Array.isArray(body.types) ? body.types : fail('Send the list of activity types.');
    const seen = new Set();
    const next = list.map((t) => {
      const name = text(t.name, 60);
      if (!name) fail('Every activity type needs a name.');
      const id = t.id || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || randomUUID();
      if (seen.has(id)) fail(`Two activity types are called ${name}.`);
      seen.add(id);
      const weight = Number(t.weight) || 0;
      if (weight < 0 || weight > 100) fail('Weights must be between 0 and 100.');
      return { id, name, weight, active: t.active !== false };
    });
    if (!next.length) fail('Keep at least one activity type.');
    const total = next.reduce((n, t) => n + t.weight, 0);
    if (total && Math.round(total) !== 100) fail(`The weights add up to ${total}%. Make them add up to 100%, or set them all to 0 to count every point the same.`);
    for (const t of data().activityTypes) {
      if (!seen.has(t.id) && data().assignments.some((x) => x.typeId === t.id)) fail(`${t.name} is used by activities. Switch it off instead of removing it.`);
    }
    schoolTypesFit(data().gradingPolicy, next); // within the limits of a policy that lets teachers set weights
    freezeStartedTerms(data(), today()); // running terms keep the types and weights they started with (LMS-PL-10)
    data().activityTypes = next;
    save();
    return next;
  });

  // ----- Systems on the University Portal -----
  route('GET', '/api/admin/systems', 'admin', () => ({ systems: SYSTEMS, settings: data().settings.systems }));
  route('PUT', '/api/admin/systems', 'admin:settings.edit', ({ body }) => {
    const next = {};
    for (const s of SYSTEMS.filter((x) => !x.builtIn)) {
      const v = body.settings?.[s.id] || {};
      const status = SYSTEM_STATUS.includes(v.status) ? v.status : 'soon';
      const url = text(v.url, 500);
      if (url && (!/^(https?:\/\/|\/)/i.test(url) || /^\/[\/\\]/.test(url))) fail(`${s.name}: the address must start with https://, http:// or / (one slash).`);
      if (status === 'live' && !url) fail(`${s.name}: give the address it runs at before switching it on.`);
      next[s.id] = { status, url };
    }
    data().settings.systems = next;
    save();
    return { systems: SYSTEMS, settings: next };
  });

  // ----- Settings -----
  // ATLAS Tools: which account types may use each tool (administrators always may).
  route('GET', '/api/admin/tools', 'admin', () => ({ tools: TOOLS, roles: TOOL_ROLES.map((r) => ({ id: r, label: ROLES[r]?.label || r })), settings: data().settings.tools }));
  route('PUT', '/api/admin/tools', 'admin:settings.edit', ({ body }) => {
    const next = {};
    for (const x of TOOLS) {
      const roles = Array.isArray(body?.[x.id]?.roles) ? body[x.id].roles.map(String) : data().settings.tools?.[x.id]?.roles || [];
      if (roles.some((r) => !TOOL_ROLES.includes(r))) fail('Pick account types from the list.');
      next[x.id] = { roles: [...new Set(roles)] };
    }
    data().settings.tools = next;
    save();
    return { tools: TOOLS, settings: next };
  }, { body: { pdf: t.obj({ roles: t.arr(t.str(40), 40) }) } });
  // What the Settings page edits: its version is checked when the page is saved. The sign-in rules have their own screen.
  const settingsForm = () => (({ schoolName, currentTermId, passingGrade, enrollment, registration, branding, learn, numbering }) => [schoolName, currentTermId, passingGrade, enrollment, registration, branding, learn, numbering])(mergeSettings(data().settings));
  route('GET', '/api/admin/settings', 'admin', ({ user }) => {
    const s = data().settings;
    const { cloudflare, ...rest } = s; // System → Cloudflare is for administrators only (its own screen)
    const mine = user.role === 'admin' ? s : rest;
    // The campus addresses (School networks) are for those who may change settings, as on their own screen.
    const out = userCan(user, 'settings.edit') ? { ...mine } : { ...mine, sso: { enabled: s.sso?.enabled, label: s.sso?.label }, security: (({ schoolNetworks, schoolNetworkFactor, ...sec }) => sec)(s.security || {}) };
    return { ...out, rev: revOf(settingsForm()), passwordEncryption: passwordEncryption(), numberingNext: Object.fromEntries(Object.keys(DEFAULT_NUMBERING).map((k) => [k, previewNumber(data(), k, s.numbering?.[k] || DEFAULT_NUMBERING[k])])) };
  });
  // The next number a format would give (Settings → Numbering, as the administrator types).
  route('GET', '/api/admin/numbering-preview', 'admin:settings.edit', ({ query }) => {
    const kind = Object.keys(DEFAULT_NUMBERING).includes(query.kind) ? query.kind : fail('Unknown series.');
    const problem = formatProblem(query.format);
    return problem ? { problem: `The format ${problem}.` } : { next: previewNumber(data(), kind, String(query.format).trim()) };
  });
  // A number in a range, or a clear message naming the setting.
  const num = (v, min, max, label) => {
    const n = Number(v);
    if (v === '' || v == null || !Number.isFinite(n) || n < min || n > max) fail(`${label} must be between ${min} and ${max}.`);
    return n;
  };
  const whole = (v, min, max, label) => {
    const n = num(v, min, max, label);
    if (!Number.isInteger(n)) fail(`${label} must be a whole number.`);
    return n;
  };
  route('PUT', '/api/admin/settings', 'admin:settings.edit', ({ body, user }) => {
    sameRev(body.rev, settingsForm(), 'The settings page');
    const s = mergeSettings(data().settings);
    if ('schoolName' in body) s.schoolName = text(body.schoolName, 120) || fail('Give the school a name.');
    if ('passingGrade' in body) {
      const g = Number(body.passingGrade);
      if (!(g > 0 && g <= 100)) fail('Passing grade must be between 1 and 100.');
      s.passingGrade = g;
    }
    if ('currentTermId' in body) {
      const term = body.currentTermId ? findById(data().terms, body.currentTermId) || fail('Term not found.') : null;
      if (term?.status === 'archived' && term.id !== s.currentTermId) fail(`${term.name} is archived. Pick a term that is still in use.`);
      s.currentTermId = body.currentTermId || null;
    }
    if (body.enrollment) {
      const e = body.enrollment;
      s.enrollment = {
        requireApproval: Boolean(e.requireApproval),
        allowWaitlist: Boolean(e.allowWaitlist),
        waitlistLimit: whole(e.waitlistLimit, 0, 500, 'Waitlist size per section'),
        maxUnits: num(e.maxUnits, 0, 60, 'Maximum units per term'),
        // Not sent (an older screen): kept as it was.
        programCoursesOnly: 'programCoursesOnly' in e ? Boolean(e.programCoursesOnly) : s.enrollment.programCoursesOnly !== false,
      };
    }
    if (body.security) {
      const v = { ...s.security, ...body.security };
      s.security = {
        minPasswordLength: whole(v.minPasswordLength, 8, 64, 'Shortest password'),
        requireLettersAndDigits: Boolean(v.requireLettersAndDigits),
        lockoutAttempts: whole(v.lockoutAttempts, 3, 20, 'Wrong passwords before locking'),
        lockoutMinutes: whole(v.lockoutMinutes, 1, 120, 'Minutes locked'),
        idleHours: whole(v.idleHours, 1, 72, 'Sign out after (hours idle)'),
        maxSessionHours: whole(v.maxSessionHours ?? 12, 1, 168, 'Sign out after (hours signed in)'),
        forcePasswordChange: Boolean(v.forcePasswordChange),
        requestsPerMinute: whole(v.requestsPerMinute, 60, 3000, 'Requests per person per minute'),
        signInFailuresPerAddress: whole(v.signInFailuresPerAddress, 10, 1000, 'Wrong passwords per network address'),
        schoolNetworks: cleanSchoolNetworks(v.schoolNetworks),
        schoolNetworkFactor: whole(v.schoolNetworkFactor ?? 20, 1, 100, 'Limits on school networks (times)'),
        twoFactor: Object.hasOwn(TWO_FACTOR_POLICIES, v.twoFactor ?? 'off') ? v.twoFactor ?? 'off' : fail('Choose who must use 2-step verification.'),
      };
      // Sign-in and passwords (who must use 2-step verification, the lock-out and the limits) protect
      // every account, administrators' too: only administrators change them. Saving them unchanged
      // (another screen, or the Settings center with other areas) is fine.
      const was = mergeSettings(data().settings).security;
      if (user.role !== 'admin' && Object.keys(s.security).some((k) => JSON.stringify(s.security[k]) !== JSON.stringify(was[k]))) {
        fail('Only administrators change the sign-in and password settings (System → Sign-in and passwords).', 403);
      }
      // Requiring it of yourself before you have it would lock you out at your next sign-in.
      if (s.security.twoFactor !== (data().settings.security?.twoFactor || 'off') && twoFactorRequired(s.security, user) && !hasTwoFactor(user)) {
        fail('Turn on 2-step verification for your own account first (your name → My security), then require it.');
      }
    }
    if (body.learn) {
      const v = { ...s.learn, ...body.learn };
      s.learn = {
        maxUploadMb: whole(v.maxUploadMb, 1, 15, 'Largest upload'),
        quizGraceSeconds: whole(v.quizGraceSeconds, 0, 300, 'Quiz grace period'),
        absenceAlert: whole(v.absenceAlert, 1, 30, 'Absences shown in red'),
      };
    }
    if (body.numbering) {
      const next = { ...s.numbering };
      for (const k of Object.keys(DEFAULT_NUMBERING)) {
        if (!(k in body.numbering)) continue;
        const f = String(body.numbering[k] ?? '').trim();
        const problem = formatProblem(f);
        if (problem) fail(`${NUMBERING_LABELS[k]}: the format ${problem}.`);
        next[k] = f;
      }
      s.numbering = next;
    }
    // Registration (student self-registration): open or closed, and the school's Terms of Use and
    // Privacy Policy, each an address or a text. What is not sent stays as it was.
    if (body.registration) {
      const r = body.registration;
      if (typeof r !== 'object' || Array.isArray(r)) fail('Registration: send the settings as a list of fields.');
      const next = { ...s.registration };
      if ('open' in r) next.open = Boolean(r.open);
      // The fields the form asks besides the name and contact: each hidden, optional or required.
      if ('fields' in r) {
        if (!r.fields || typeof r.fields !== 'object' || Array.isArray(r.fields)) fail('Registration fields: send each field with Hidden, Optional or Required.');
        for (const [k, v] of Object.entries(r.fields)) {
          if (!REGISTRATION_FIELDS.some((f) => f.id === k)) fail(`Registration fields: "${text(k, 40)}" is not a field of the form.`);
          if (!['hidden', 'optional', 'required'].includes(v)) fail(`${REGISTRATION_FIELDS.find((f) => f.id === k).label}: choose Hidden, Optional or Required.`);
        }
        next.fields = mergeRegistrationFields({ ...next.fields, ...r.fields });
      }
      for (const [k, label] of [['termsUrl', 'Terms of Use'], ['privacyUrl', 'Privacy Policy']]) {
        if (!(k in r)) continue;
        const url = String(r[k] ?? '').trim();
        if (url.length > POLICY_URL_MAX) fail(`${label}: the address is too long.`);
        if (url && !/^https?:\/\/[^\s<>"]+$/i.test(url)) fail(`${label}: type the whole address, starting with https://.`);
        next[k] = url;
      }
      for (const [k, label] of [['termsText', 'Terms of Use'], ['privacyText', 'Privacy Policy']]) {
        if (!(k in r)) continue;
        const value = String(r[k] ?? '').replace(/\r\n?/g, '\n').trim();
        if (value.length > POLICY_TEXT_MAX) fail(`${label}: at most ${POLICY_TEXT_MAX} characters.`);
        next[k] = value;
      }
      s.registration = next;
    }
    if (body.branding) {
      const b = body.branding;
      const theme = b.theme === 'custom' || THEMES[b.theme] ? b.theme : s.branding.theme;
      if (theme === 'custom' && !HEX_RE.test(b.color || '')) fail('Pick a colour for the custom theme.');
      const logo = b.logo === undefined ? s.branding.logo : String(b.logo || '');
      if (logo && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo)) fail('The logo must be a PNG, JPEG or WebP picture.');
      if (logo.length > 400 * 1024) fail('The logo is too large; use a picture under 300 KB.');
      // The custom theme's accent: optional (ATLAS's gold without one); kept when not sent.
      const accent = theme !== 'custom' ? '' : String((b.accent === undefined ? s.branding.accent : b.accent) || '');
      if (accent && !HEX_RE.test(accent)) fail('The accent colour must be a colour like #c28618.');
      // Whose brand leads: ATLAS (the default), or the school, powered by ATLAS (shared/brand.js).
      const mode = b.mode === undefined ? s.branding.mode || 'atlas' : b.mode;
      if (!BRAND_MODES.includes(mode)) fail('Choose whose brand leads: ATLAS, or your school.');
      const shortName = String(b.shortName === undefined ? s.branding.shortName || '' : b.shortName ?? '').replace(/\s+/g, ' ').trim();
      if (shortName.length > SHORT_NAME_MAX) fail(`The short name is too long: at most ${SHORT_NAME_MAX} characters, like the initials the school goes by.`);
      if (/[<>]/.test(shortName)) fail('The short name cannot contain < or >.');
      if (mode === 'school' && !shortName) fail('Type the school\'s short name: it leads every system in place of ATLAS.');
      s.branding = { theme, color: theme === 'custom' ? b.color : '', accent, logo, tagline: text(b.tagline ?? s.branding.tagline, 160), mode, shortName };
    }
    data().settings = s;
    save();
    return s;
  });
}

// ---------- The Admin panel's day sheet lines (for the ATLAS home, server/home-wait.js) ----------
// The lines of the Admin panel's "Waiting for you" (public/js/admin/views/dashboard.js), from the response it reads
// (GET /api/admin/dashboard), with its rules and words: late when it has waited since before classes began and classes
// have begun (nothing else in the app sets a time limit). A line: { id, bucket: 'late' | 'waiting', fig, count, title,
// detail, when, whenNote, tone, href ('#/…' in the Admin panel), opens (the dashboard's side sheet, or '') }.
const AD_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const adManila = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' });
const adYmd = (v) => (/(Z|[+-]\d\d:?\d\d)$/.test(String(v || '')) ? adManila.format(Date.parse(v)) : String(v || '').slice(0, 10));
const adDm = (v) => `${Number(adYmd(v).slice(8, 10))} ${AD_MONTHS[Number(adYmd(v).slice(5, 7)) - 1]}`;
const adDays = (a, b) => Math.round((Date.parse(`${adYmd(b)}T00:00:00Z`) - Date.parse(`${adYmd(a)}T00:00:00Z`)) / 86400000);
const adN = (x) => Number(x).toLocaleString('en-PH');
const adPlural = (x, one) => `${adN(x)} ${x === 1 ? one : `${one}s`}`;
const adAge = (d) => (d <= 0 ? 'today' : adPlural(d, 'day'));
const adDue = (d) => (d < 0 ? `${adPlural(-d, 'day')} late` : d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${adPlural(d, 'day')}`);
const adTone = (d) => (d == null || Number.isNaN(d) ? '' : d < 0 ? 'late' : d <= 7 ? 'soon' : '');
const adList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

export function adminSheet(d, { can }) {
  const t = d.term;
  const today = d.today;
  const began = t && t.startDate <= today;
  const lateFrom = (iso) => Boolean(began && iso && adYmd(iso) < t.startDate);
  const out = [];
  if (can('enrollment.manage') && d.pending > 0) {
    const late = lateFrom(d.pendingOldestAt);
    out.push({
      id: 'enrollment', bucket: late ? 'late' : 'waiting', fig: adN(d.pending), count: d.pending, title: `Enrollment request${d.pending === 1 ? '' : 's'} to review`,
      detail: `From ${adPlural(d.pendingStudents, 'student')}${d.pendingTop?.length ? `, most for ${adList(d.pendingTop.map((c) => `${c.code} (${c.n})`))}` : ''} · approving confirms the seat`,
      when: adAge(adDays(d.pendingOldestAt, today)), whenNote: `since ${adDm(d.pendingOldestAt)}`, tone: late ? 'late' : '', href: '#/enrollment?status=pending', opens: '',
    });
  }
  // Full sections with a waitlist (the dashboard shows the two longest, each opening its side sheet).
  for (const w of can('enrollment.manage') ? (d.waitlists || []).slice(0, 2) : []) {
    const late = lateFrom(w.since);
    out.push({
      id: `waitlist-${w.id}`, bucket: late ? 'late' : 'waiting', fig: adN(w.waitlisted), count: w.waitlisted, title: `${w.waitlisted === 1 ? 'Student' : 'Students'} on the waitlist for ${w.code}\u00a0${w.name}`,
      detail: `${w.title}${w.teacher ? `, ${w.teacher}` : ''} · ${w.taken >= w.capacity ? `full at ${w.taken} of ${w.capacity} seats` : `${w.taken} of ${w.capacity} seats taken`}${w.otherSections ? `; ${w.code} has ${adPlural(w.otherSections, 'other section')}` : `, and the only section of ${w.code}`}`,
      when: adAge(adDays(w.since, today)), whenNote: `since ${adDm(w.since)}`, tone: late ? 'late' : '', href: '#/enrollment?status=waitlisted',
      opens: `waitlist-${`${w.code}-${w.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    });
  }
  if (can('students.manage') && d.applicants > 0) {
    const o = d.applicantsOldest;
    out.push({
      id: 'applicants', bucket: 'waiting', fig: adN(d.applicants), count: d.applicants, title: `Applicant${d.applicants === 1 ? '' : 's'} to admit`,
      detail: o ? `${o.name}${o.program ? ` for ${o.program}` : ''}${d.applicants > 1 ? ` and ${adN(d.applicants - 1)} more` : ''} · admitting opens the account and tells them` : '',
      when: o ? adAge(adDays(o.appliedAt, today)) : '', whenNote: o ? `since ${adDm(o.appliedAt)}` : '', tone: '', href: '#/applicants', opens: '',
    });
  }
  if (can('students.manage') && t && d.noSection > 0) {
    const closes = t.open ? adDays(today, t.enrollEnd) : null;
    out.push({
      id: 'no-section', bucket: 'waiting', fig: adN(d.noSection), count: d.noSection, title: `${d.noSection === 1 ? 'Student' : 'Students'} not in any section yet`,
      detail: `${adList(d.noSectionNames.map((s) => s.name).concat(d.noSection > d.noSectionNames.length ? [`${d.noSection - d.noSectionNames.length} more`] : []))} · no class, request or waitlist place this term`,
      when: t.open ? adDue(closes) : '', whenNote: t.open ? `enrollment closes ${adDm(t.enrollEnd)}` : '', tone: t.open ? adTone(closes) : '',
      href: d.noSection === 1 ? `#/people/${d.noSectionNames[0].id}` : '#/students', opens: '',
    });
  }
  if (can('catalog.manage') && d.unassigned > 0) {
    out.push({ id: 'unassigned', bucket: 'waiting', fig: adN(d.unassigned), count: d.unassigned, title: `Section${d.unassigned === 1 ? '' : 's'} without a teacher`, detail: 'Assign one under Sections so the class can start', when: '', whenNote: '', tone: '', href: '#/sections', opens: '' });
  }
  return out;
}

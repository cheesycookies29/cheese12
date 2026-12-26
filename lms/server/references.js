// What still points at a record, and what goes with it when it is deleted. One place, so a new
// collection is covered by every delete without each route listing it again.
//
//   referrers(data, field, id)     which collections still hold records pointing at `id` through `field`
//                                  (campusId, termId, programId, ownerId …), with how many: a delete
//                                  refuses while there are any, instead of leaving them unreachable.
//   removeAssignment / removeSection   delete an activity or a class with everything that hangs on it
//                                  (students' work and its files, access codes, page-leave logs, the
//                                  class's weights, its import log), for every route that deletes one.

// A record points at `id` through `field` when the field is that id, or its plural (campusIds,
// programIds) holds it.
const pointsAt = (x, field, id) => Boolean(x) && typeof x === 'object' && (x[field] === id || (Array.isArray(x[`${field}s`]) && x[`${field}s`].includes(id)));

// [{ collection, count }] for every collection of the database with records pointing at `id`,
// most first. `ignore`: collections the caller removes itself, or that are the record's own.
export function referrers(data, field, id, { ignore = [] } = {}) {
  const out = [];
  for (const [collection, list] of Object.entries(data)) {
    if (!Array.isArray(list) || ignore.includes(collection)) continue;
    let count = 0;
    for (const x of list) if (pointsAt(x, field, id)) count += 1;
    if (count) out.push({ collection, count });
  }
  return out.sort((a, b) => b.count - a.count || a.collection.localeCompare(b.collection));
}

// Collection names as an administrator reads them.
const NAMES = {
  users: 'people', sections: 'sections', enrollments: 'enrollments', academicRecords: 'grades on students\' records', gradeSheets: 'grade sheets',
  classGrading: 'classes\' own weights', graduations: 'graduations', legacyBatches: 'old-records batches', basicEdLearners: 'Basic education learners', basicEdRecords: 'Basic education records',
  gradePolicyTerms: 'grading policies kept for a term', courseImports: 'course imports', curricula: 'curricula', courses: 'courses', rubrics: 'rubrics', employees: 'employees', payrollRuns: 'payroll runs',
  documentRequests: 'document requests', ordersOfPayment: 'orders of payment', feeSchedules: 'fee schedules', assessments: 'assessments', news: 'news posts', events: 'calendar events',
};
const words = (collection) => NAMES[collection] || collection.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
// "12 sections, 3 graduations and 2 more kinds of record".
export function describeReferrers(found, most = 4) {
  const parts = found.slice(0, most).map((r) => `${r.count} ${words(r.collection)}`);
  if (found.length > most) parts.push(`${found.length - most} more kind${found.length - most === 1 ? '' : 's'} of record`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] || '';
}

// An activity (assignment or quiz) and what hangs on it: students' submissions and their files,
// quiz attempts, the quiz's access code and its page-leave log. `files`: the file store, to remove the bytes too.
export function removeAssignment(data, id, files = null) {
  for (const s of (data.submissions || []).filter((x) => x.assignmentId === id && x.fileId)) {
    if (files) files.remove(s.fileId);
    else data.files = (data.files || []).filter((f) => f.id !== s.fileId);
  }
  data.assignments = data.assignments.filter((x) => x.id !== id);
  data.submissions = (data.submissions || []).filter((x) => x.assignmentId !== id);
  data.attempts = (data.attempts || []).filter((x) => x.assignmentId !== id);
  if (data.examAccess) data.examAccess = data.examAccess.filter((x) => x.id !== id);
  if (data.examEvents) data.examEvents = data.examEvents.filter((x) => x.assignmentId !== id);
}

// A class (section) and everything made in it: lessons, announcements, resources, attendance,
// activities (as above), its own weights, its import log and its files.
export function removeSection(data, id, files = null) {
  for (const x of data.assignments.filter((y) => y.sectionId === id)) removeAssignment(data, x.id, files);
  for (const key of ['lessons', 'announcements', 'resources', 'attendance', 'classGrading', 'courseImports']) if (Array.isArray(data[key])) data[key] = data[key].filter((x) => x.sectionId !== id);
  for (const f of (data.files || []).filter((x) => x.sectionId === id)) {
    if (files) files.remove(f.id);
    else data.files = data.files.filter((x) => x.id !== f.id);
  }
  data.sections = data.sections.filter((x) => x.id !== id);
}

// The records an account made or is on, in words: an account with any is disabled, never deleted, so the
// records keep who made them (Users & access and the Admin panel). trail: the audit log's entries.
export function accountRecords(d, u, trail) {
  return [
    [d.enrollments.some((e) => e.studentId === u.id), 'enrollment records'],
    [d.academicRecords.some((r) => r.studentId === u.id), 'an academic record'],
    [d.sections.some((s) => s.teacherId === u.id), 'sections'],
    [d.finAudit.some((e) => e.byId === u.id), 'Finance records'],
    [d.auditLog.some((e) => e.byId === u.id), 'Academic records'],
    [trail.some((e) => e.actorId === u.id && ['change', 'account', 'access', 'session', 'data'].includes(e.kind)), 'changes in the audit trail'],
  ].filter(([yes]) => yes).map(([, what]) => what);
}

// ATLAS Academic, the registrar's records beyond the grade sheets (registered from server/academic.js):
//
//  - The graduation record (UIS-PL-21). From the candidates for graduation, the registrar records a
//    student's graduation: the date, the degree, the honors (suggested from the GWA under the school's
//    rules) and the authority (the Board of Regents' resolution or the special order). A second person
//    confirms it; only then does the TOR print its remark, in the wording of Settings (no free text).
//    A confirmed record changes only by a correction with a reason, confirmed by a second person.
//
//  - Old records (UIS-PL-35). Grades from before ATLAS come in as one batch: a CSV file, or typed from a
//    paper record for one student. The preview says which rows are fine and why the others are not; a
//    batch has a checksum and a log, and counts only once a second person approves it. Its grades go
//    on the permanent record as source "legacy", with the term names as given. An approved batch is
//    reversed only whole, with a reason, and only while no transcript was issued from it.
//
// The second person: someone with "approve grade sheets" or "edit student records" who did not
// prepare it. An administrator's account holds every permission, so it is never the second person.
import { randomUUID, createHash, createHmac } from 'node:crypto';
import { HttpError, text, DATE_RE } from './util.js';
import { nextNumber } from './numbering.js';
import { userCan } from '../shared/roles.js';
import {
  DEFAULT_GRADUATION, GRADUATION_STATUS, remarkProblems, renderRemark, longDate, honorsSuggestion,
  LEGACY_MAX_BYTES, LEGACY_MAX_ROWS, parseLegacyCsv, checkLegacyRow,
} from '../shared/academic-records.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const iso = () => new Date().toISOString();
const sha = (s) => createHash('sha256').update(s).digest('hex');
// The checksum of a batch's rows: which student (the account and the number), which subject, which
// grade. With the server's key it is an HMAC, so it cannot be worked out again by someone who changed
// the rows in the data file; without a key (the demo data, before the server seals it) a plain hash.
export const legacyChecksum = (rows, key = null) => {
  const body = JSON.stringify(rows.map((r) => [r.studentId || '', r.studentNo, r.termName, r.code, r.title, r.units, r.grade, r.remark, r.courseId || '']));
  return key ? createHmac('sha256', key).update(body).digest('hex') : sha(body);
};
const codeKey = (c) => String(c || '').toUpperCase().replace(/[\s\-_.]+/g, '');

// Settings → Graduation, with the defaults for what a saved file does not have.
export function mergeGraduation(g = {}) {
  const d = structuredClone(DEFAULT_GRADUATION);
  return { authority: typeof g.authority === 'string' && g.authority.trim() ? g.authority : d.authority, remark: typeof g.remark === 'string' && g.remark.trim() ? g.remark : d.remark, honors: Array.isArray(g.honors) ? g.honors : d.honors };
}
// What Settings may save (server/academic.js PUT /api/academic/settings).
export function checkGraduationSettings(body, current) {
  const g = { ...current };
  if ('authority' in body) g.authority = text(body.authority, 120) || fail('Graduation: write the authority the remark cites (e.g. "Board of Regents Resolution No.").');
  if ('remark' in body) {
    const problems = remarkProblems(body.remark);
    if (problems.length) fail(`Graduation remark: ${problems[0]}`);
    g.remark = String(body.remark).trim();
  }
  if (Array.isArray(body.honors)) {
    if (body.honors.length > 8) fail('Honors at graduation: at most 8.');
    const seen = new Set();
    g.honors = body.honors.filter((h) => text(h.label, 60)).map((h) => {
      const label = text(h.label, 60);
      if (seen.has(label.toLowerCase())) fail(`Honors at graduation: "${label}" is listed twice.`);
      seen.add(label.toLowerCase());
      const [maxGwa, worstGrade] = [Number(h.maxGwa), Number(h.worstGrade)];
      if (!(maxGwa >= 1 && maxGwa <= 5) || !(worstGrade >= 1 && worstGrade <= 5)) fail(`Honors at graduation: ${label} needs a GWA and a lowest grade from 1.00 to 5.00.`);
      return { label, maxGwa, worstGrade };
    }).sort((a, b) => a.maxGwa - b.maxGwa);
  }
  return g;
}

export function registerAcademicRecordRoutes(route, ctx, h) {
  const { data, save, S, tell, deciders, reachStudent, records, evaluation, programOf, courseOf, campusOf } = h;
  // Every entry of this file (graduations and old records) also goes to the sealed audit trail and is
  // never trimmed from Academic's log (server/academic.js audit).
  const audit = (user, action, detail = {}) => h.audit(user, action, { seal: true, ...detail });
  const byId = (list, id) => list.find((x) => x.id === id);
  const today = () => ctx.today?.() || iso().slice(0, 10);
  const studentOf = (id) => byId(data().users, id);
  const brief = (id) => ({ id, name: studentOf(id)?.name || '(removed account)', studentNo: studentOf(id)?.studentNo || '' });

  // The second person of a maker-checker step (see the top of this file).
  // makers: the account, or every account, that prepared or changed what is being decided.
  function secondPerson(user, makers, what) {
    const makerIds = [makers].flat().filter(Boolean);
    if (user.role === 'admin') fail(`An administrator's account holds every permission, so it cannot be the second person. The dean or another registrar ${what}.`, 403);
    if (!userCan(user, 'grades.approve') && !userCan(user, 'academic.records')) fail('Your account does not have access to this.', 403);
    if (makerIds.includes(user.id)) fail(`Someone other than the ${makerIds.length > 1 ? 'people who prepared or changed it' : 'person who prepared it'} ${what}.`, 403);
  }
  const checkers = (campusId, exclude) => [...new Set([...deciders('grades.approve', campusId, exclude), ...deciders('academic.records', campusId, exclude)])].filter((id) => studentOf(id)?.role !== 'admin');

  // =============================== Graduation ===============================
  const G = () => S().graduation;
  const liveGraduation = (studentId, programId) => data().graduations.find((g) => g.studentId === studentId && g.programId === programId && g.status !== 'cancelled') || null;
  const remarkOf = (g) => renderRemark(G().remark, {
    degree: g.degree, major: g.major, honors: g.honors, date: longDate(g.date), authority: g.authority || G().authority, number: g.authorityNo, authorityDate: longDate(g.authorityDate),
  });
  const gradView = (g) => ({
    ...g, statusLabel: GRADUATION_STATUS[g.status], student: brief(g.studentId),
    // Before confirmation: how the remark would read. After: the wording it was confirmed with.
    remark: g.status === 'confirmed' ? g.remark : remarkOf(g),
  });
  // What the TOR prints (server/academic.js documentPayload): confirmed records only, oldest first.
  ctx.graduation = {
    remarks: (studentId) => data().graduations.filter((g) => g.studentId === studentId && g.status === 'confirmed').sort((a, b) => a.date.localeCompare(b.date)).map((g) => g.remark),
  };

  // The values of a graduation record from what the registrar typed, checked against the student's record.
  function graduationFields(st, body, base = {}) {
    const date = String(body.date ?? base.date ?? '');
    if (!DATE_RE.test(date) || !longDate(date)) fail('Give the date of graduation.');
    const rules = G().honors;
    const suggestion = honorsSuggestion(records(st.id), rules);
    const honors = text(body.honors ?? base.honors ?? '', 60);
    if (honors && !rules.some((r) => r.label === honors)) fail(`"${honors}" is not one of the school's honors (Academic → Settings → Graduation).`);
    const honorsReason = text(body.honorsReason ?? '', 300);
    if (honors !== suggestion.label && honorsReason.length < 5) {
      fail(`The record gives ${suggestion.label || 'no honors'} under the school's rules (${suggestion.why}) To record ${honors || 'no honors'} instead, give the reason (for example the honors committee's decision).`);
    }
    const authorityDate = String(body.authorityDate ?? base.authorityDate ?? '');
    if (authorityDate && (!DATE_RE.test(authorityDate) || !longDate(authorityDate))) fail('The date of the resolution or special order must be a date.');
    return {
      date, honors, honorsSuggested: suggestion.label, honorsReason: honors !== suggestion.label ? honorsReason : '', gwa: suggestion.gwa,
      authorityNo: text(body.authorityNo ?? base.authorityNo ?? '', 80), authorityDate,
    };
  }
  // Only a student whose curriculum is complete on the posted record (as the candidates list computes it):
  // a final grade still in Learn can change, and the transcript would print the degree without it.
  function mustBeComplete(st) {
    const ev = evaluation(st);
    if (!ev.curriculum) fail(`${st.name} has no curriculum: assign one on the student's Profile first.`);
    if (!ev.complete) fail(`${st.name} still has ${ev.totals.remainingSubjects} subject${ev.totals.remainingSubjects === 1 ? '' : 's'} of ${ev.curriculum.code} ${ev.curriculum.series} not passed on the record. A graduation is recorded once the Evaluation shows every subject passed or credited.`);
    if (!ev.onRecord) fail(`The final grade${ev.toPost.length === 1 ? '' : 's'} of ${st.name} in ${ev.toPost.join(', ')} ${ev.toPost.length === 1 ? 'is' : 'are'} not posted yet, so ${ev.toPost.length === 1 ? 'it' : 'they'} can still change and would be missing from the transcript. Post the grade sheet${ev.toPost.length === 1 ? '' : 's'} first (Academic → Grade sheets).`);
    return ev;
  }

  route('GET', '/api/academic/graduations', 'academic:academic.view', ({ query, campusId }) => data().graduations
    .filter((g) => g.campusId === campusId && (!query.status || g.status === query.status))
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map(gradView));
  // What the form starts from: the degree, the GWA and the honors the rules give.
  route('GET', '/api/academic/graduations/suggest/:studentId', 'academic:academic.view', ({ user, params }) => {
    const st = reachStudent(user, params.studentId);
    const ev = evaluation(st);
    const cur = byId(data().curricula, st.curriculumId);
    return {
      student: brief(st.id), degree: programOf(st.programId)?.name || '', major: cur?.major || '', complete: ev.onRecord, remaining: ev.totals.remainingSubjects,
      honors: honorsSuggestion(records(st.id), G().honors), rules: G().honors, authority: G().authority, template: G().remark,
    };
  });
  route('POST', '/api/academic/graduations', 'academic:academic.records', ({ user, body }) => {
    const st = reachStudent(user, body.studentId);
    const program = programOf(st.programId) || fail(`${st.name} has no program.`);
    mustBeComplete(st);
    if (liveGraduation(st.id, program.id)) fail(`${st.name} already has a graduation record for ${program.code}. Open it under Reports → Graduation.`);
    const cur = byId(data().curricula, st.curriculumId);
    const g = {
      id: randomUUID(), studentId: st.id, campusId: campusOf(st), programId: program.id, programCode: program.code, degree: program.name, major: cur?.major || '', curriculumId: cur?.id || null,
      ...graduationFields(st, body), authority: G().authority, status: 'recorded', remark: '',
      recordedBy: user.name, recordedById: user.id, recordedAt: iso(), confirmedBy: '', confirmedById: null, confirmedAt: null, correction: null, history: [],
    };
    data().graduations.push(g);
    audit(user, `Recorded graduation: ${g.degree}${g.honors ? `, ${g.honors}` : ''}, ${longDate(g.date)} (waiting for confirmation)`, { studentId: st.id });
    tell(checkers(g.campusId, [user.id]), user, { kind: 'graduation.recorded', title: `${user.name} recorded the graduation of ${st.name}`, body: `${g.programCode} · ${longDate(g.date)} · Waiting for your confirmation`, link: '/academic/#/reports?r=graduation' });
    save();
    return gradView(g);
  });
  const reachGraduation = (user, id) => {
    const g = byId(data().graduations, id) || fail('Graduation record not found.', 404);
    return [g, reachStudent(user, g.studentId)];
  };
  route('PUT', '/api/academic/graduations/:id', 'academic:academic.records', ({ user, params, body }) => {
    const [g, st] = reachGraduation(user, params.id);
    if (!['recorded', 'returned'].includes(g.status)) fail(g.status === 'confirmed' ? 'A confirmed graduation record changes only by a correction, with a reason.' : 'This graduation record was cancelled.');
    Object.assign(g, graduationFields(st, body, g), { authority: G().authority, status: 'recorded', recordedBy: user.name, recordedById: user.id, recordedAt: iso(), returnReason: '' });
    audit(user, `Changed the graduation record before confirmation: ${g.degree}${g.honors ? `, ${g.honors}` : ''}, ${longDate(g.date)}`, { studentId: st.id });
    tell(checkers(g.campusId, [user.id]), user, { kind: 'graduation.recorded', title: `${user.name} recorded the graduation of ${st.name}`, body: `${g.programCode} · ${longDate(g.date)} · Waiting for your confirmation`, link: '/academic/#/reports?r=graduation' });
    save();
    return gradView(g);
  });
  // A confirmed record prints on the TOR: what confirmation checks, a correction must keep to as well.
  const needsNumber = (g) => G().remark.includes('{number}') && !g.authorityNo;
  function printable(to) {
    if (to.date > today()) fail(`The date of graduation (${longDate(to.date)}) has not come yet. A confirmed record cannot carry a date in the future.`);
    if (needsNumber(to)) fail(`A confirmed record needs the number for "${G().authority}". Type it with the correction.`);
  }
  route('POST', '/api/academic/graduations/:id/confirm', 'academic:academic.view', ({ user, params }) => {
    const [g, st] = reachGraduation(user, params.id);
    secondPerson(user, g.recordedById, 'confirms a graduation');
    if (g.status !== 'recorded') fail(g.status === 'confirmed' ? 'This graduation is already confirmed.' : 'This graduation record is not waiting for confirmation.');
    mustBeComplete(st);
    if (g.date > today()) fail(`The date of graduation (${longDate(g.date)}) has not come yet. Confirm it on or after that day.`);
    if (needsNumber(g)) fail(`The record has no number for "${G().authority}". The registrar adds it before you confirm (you check it against the resolution or order).`);
    Object.assign(g, { status: 'confirmed', confirmedBy: user.name, confirmedById: user.id, confirmedAt: iso(), authority: G().authority });
    g.remark = remarkOf(g); // the wording is kept as confirmed, whatever Settings say later
    audit(user, `Confirmed the graduation record: "${g.remark}"`, { studentId: st.id });
    tell([g.recordedById], user, { kind: 'graduation.confirmed', title: `${user.name} confirmed the graduation of ${st.name}`, body: 'The transcript now prints the graduation remark', link: `/academic/#/students/${st.id}?tab=documents` });
    save();
    return gradView(g);
  });
  route('POST', '/api/academic/graduations/:id/return', 'academic:academic.view', ({ user, params, body }) => {
    const [g, st] = reachGraduation(user, params.id);
    secondPerson(user, g.recordedById, 'confirms or returns a graduation');
    if (g.status !== 'recorded') fail('This graduation record is not waiting for confirmation.');
    const reason = text(body.reason, 300);
    if (reason.length < 5) fail('Say what is to be corrected.');
    Object.assign(g, { status: 'returned', returnReason: reason, returnedBy: user.name, returnedAt: iso() });
    audit(user, `Returned the graduation record to the registrar: ${reason}`, { studentId: st.id });
    tell([g.recordedById], user, { kind: 'graduation.returned', title: `${user.name} returned the graduation record of ${st.name}`, body: `Reason: ${reason}`, link: '/academic/#/reports?r=graduation' });
    save();
    return gradView(g);
  });
  // Not confirmed yet: the registrar takes it back (the record is kept, cancelled).
  route('POST', '/api/academic/graduations/:id/withdraw', 'academic:academic.records', ({ user, params, body }) => {
    const [g, st] = reachGraduation(user, params.id);
    if (!['recorded', 'returned'].includes(g.status)) fail(g.status === 'confirmed' ? 'A confirmed graduation record is cancelled by a correction, with a reason and a second person.' : 'This graduation record was already cancelled.');
    const reason = text(body.reason, 300);
    if (reason.length < 5) fail('Give the reason for cancelling the record.');
    Object.assign(g, { status: 'cancelled', cancelReason: reason, cancelledBy: user.name, cancelledAt: iso() });
    audit(user, `Cancelled the unconfirmed graduation record: ${reason}`, { studentId: st.id });
    save();
    return gradView(g);
  });
  // A confirmed record: a correction (or its cancellation) is asked for with a reason; a second person decides.
  // Until then the TOR keeps printing the confirmed record.
  route('POST', '/api/academic/graduations/:id/corrections', 'academic:academic.records', ({ user, params, body }) => {
    const [g, st] = reachGraduation(user, params.id);
    if (g.status !== 'confirmed') fail('Only a confirmed graduation record is corrected this way. Before confirmation, edit it.');
    if (g.correction) fail('A correction of this record is already waiting for a second person.');
    const reason = text(body.reason, 500);
    if (reason.length < 5) fail('Give the reason for the correction (it is kept on the record).');
    const cancel = body.cancel === true || body.cancel === 'true';
    const to = cancel ? null : graduationFields(st, body, g);
    if (to && ['date', 'honors', 'authorityNo', 'authorityDate'].every((k) => to[k] === g[k])) fail('Nothing is changed. Type the corrected values.');
    if (to) printable(to);
    g.correction = { id: randomUUID(), cancel, to, reason, requestedBy: user.name, requestedById: user.id, at: iso() };
    audit(user, `Asked to ${cancel ? 'cancel' : 'correct'} the confirmed graduation record: ${reason}`, { studentId: st.id });
    tell(checkers(g.campusId, [user.id]), user, { kind: 'graduation.correction', title: `${user.name} asked to ${cancel ? 'cancel' : 'correct'} the graduation record of ${st.name}`, body: `Reason: ${reason} · Waiting for your decision`, link: '/academic/#/reports?r=graduation' });
    save();
    return gradView(g);
  });
  route('POST', '/api/academic/graduations/:id/corrections/:decision', 'academic:academic.view', ({ user, params, body }) => {
    const [g, st] = reachGraduation(user, params.id);
    if (!['approve', 'reject'].includes(params.decision)) fail('Not found.', 404);
    const c = g.correction || fail('No correction of this record is waiting.');
    secondPerson(user, c.requestedById, 'decides a correction');
    const from = { date: g.date, honors: g.honors, authorityNo: g.authorityNo, authorityDate: g.authorityDate, remark: g.remark };
    const entry = { at: iso(), reason: c.reason, requestedBy: c.requestedBy, decidedBy: user.name, decision: params.decision, note: text(body.note, 300), cancel: c.cancel, from };
    if (params.decision === 'approve') {
      if (c.cancel) Object.assign(g, { status: 'cancelled', cancelReason: c.reason, cancelledBy: user.name, cancelledAt: iso() });
      else {
        printable(c.to); // checked again as Settings are now
        Object.assign(g, c.to, { authority: G().authority });
        g.remark = remarkOf(g);
        entry.to = { date: g.date, honors: g.honors, authorityNo: g.authorityNo, authorityDate: g.authorityDate, remark: g.remark };
      }
    }
    g.history.push(entry);
    g.correction = null;
    audit(user, `${params.decision === 'approve' ? 'Approved' : 'Rejected'} the ${c.cancel ? 'cancellation' : 'correction'} of the graduation record (${c.reason})${entry.to ? `: now "${g.remark}"` : ''}`, { studentId: st.id });
    tell([c.requestedById], user, { kind: `graduation.correction.${params.decision}`, title: `${user.name} ${params.decision === 'approve' ? 'approved' : 'rejected'} your ${c.cancel ? 'cancellation' : 'correction'} of ${st.name}'s graduation record`, body: entry.note || c.reason, link: '/academic/#/reports?r=graduation' });
    save();
    return gradView(g);
  });

  // =============================== Old records ===============================
  // The students of the campus by student number (any status: an old record may be a former student's).
  const studentsByNo = (campusId) => new Map(data().users.filter((u) => u.role === 'student' && u.studentNo && (u.campusIds || []).includes(campusId)).map((u) => [String(u.studentNo).trim().toLowerCase(), u]));
  const rowKey = (studentId, termName, code) => `${studentId}|${String(termName).trim().toLowerCase()}|${codeKey(code)}`;
  const rowsChecksum = (rows) => legacyChecksum(rows, ctx.secrets?.derive('academic.legacy-batch') || null);
  // Everyone who prepared a batch or changed it while it waited: none of them is its second person.
  const contributors = (b) => [...new Set([...(b.preparedByIds || []), b.createdById].filter(Boolean))];
  // The demo school's batches are made without the server's key (server/academic-demo.js): sealed here.
  ctx.sealDemoLegacyBatches = () => {
    for (const b of data().legacyBatches) if (b.demo) b.checksum = rowsChecksum(b.rows);
  };

  // Typed rows → rows ready for the record, and the rows refused with why. mapping: { code as given: courseId, or '' to keep the code as it is }.
  function checkRows(typed, campusId, mapping = {}, { ignoreBatch = null } = {}) {
    const byNo = studentsByNo(campusId);
    const catalog = new Map(data().courses.map((c) => [codeKey(c.code), c]));
    const taken = new Set();
    for (const r of data().academicRecords) taken.add(rowKey(r.studentId, r.termName || byId(data().terms, r.termId)?.name || '', r.originalCode && r.source === 'legacy' ? r.originalCode : r.courseCode));
    const waiting = new Set();
    for (const b of data().legacyBatches) if (b.status === 'pending' && b.id !== ignoreBatch) for (const r of b.rows) waiting.add(rowKey(r.studentId, r.termName, r.code));
    const seen = new Set();
    const ok = [];
    const errors = [];
    const unmapped = new Map();
    const wrong = new Map(Object.entries(mapping || {}).map(([k, v]) => [codeKey(k), v]));
    for (const t of typed) {
      const bad = (why) => errors.push({ row: t.row, studentNo: text(t.studentNo, 40), code: text(t.code, 30), why });
      const st = byNo.get(String(t.studentNo || '').trim().toLowerCase());
      if (!String(t.studentNo || '').trim()) { bad('The student number is empty.'); continue; }
      if (!st) { bad(`No student at this campus has the number ${text(t.studentNo, 40)}. Add the student first (Admin panel → Students), or correct the number.`); continue; }
      const v = checkLegacyRow(t, S().passingGrade);
      if (v.error) { bad(v.error); continue; }
      const key = rowKey(st.id, v.termName, v.code);
      if (seen.has(key)) { bad(`${v.code} in ${v.termName} is in this file twice for this student.`); continue; }
      if (taken.has(key)) { bad(`${v.code} in ${v.termName} is already on this student's record.`); continue; }
      if (waiting.has(key)) { bad(`${v.code} in ${v.termName} is already in a batch waiting for approval.`); continue; }
      // The subject here: the registrar's choice for this code, else the catalog's course with the same code.
      const chosen = wrong.get(codeKey(v.code));
      let course = null;
      if (chosen) course = courseOf(chosen) || null;
      else if (chosen !== '') course = catalog.get(codeKey(v.code)) || null;
      if (chosen && !course) { bad(`The subject chosen for ${v.code} is not in the catalog any more.`); continue; }
      const title = v.title || course?.title || '';
      if (!title) { bad(`${v.code} is not in the catalog and the row has no subject title.`); continue; }
      seen.add(key);
      if (!course) {
        const u = unmapped.get(codeKey(v.code)) || { code: v.code, title, rows: 0, kept: chosen === '' };
        u.rows++;
        unmapped.set(codeKey(v.code), u);
      }
      ok.push({ row: t.row, studentId: st.id, studentNo: st.studentNo, termName: v.termName, code: v.code, title, units: v.units, grade: v.grade, remark: v.remark, passed: v.passed, courseId: course?.id || null });
    }
    return { ok, errors, unmapped: [...unmapped.values()].sort((a, b) => a.code.localeCompare(b.code)) };
  }
  const countsOf = (rows) => {
    const byCampus = {};
    for (const id of new Set(rows.map((r) => r.studentId))) {
      const c = campusOf(studentOf(id) || {}) || 'none';
      byCampus[c] = (byCampus[c] || 0) + rows.filter((r) => r.studentId === id).length;
    }
    return { rows: rows.length, students: new Set(rows.map((r) => r.studentId)).size, terms: new Set(rows.map((r) => r.termName.toLowerCase())).size, byCampus };
  };
  // What the registrar sent: a CSV file's text, or rows typed for one student.
  function typedRows(user, body) {
    if (body.studentId) {
      const st = reachStudent(user, body.studentId);
      if (!st.studentNo) fail(`${st.name} has no student number yet.`);
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!rows.length) fail('Type at least one subject.');
      if (rows.length > 200) fail('At most 200 subjects at a time for one student.');
      return { kind: 'typed', fileName: '', fileChecksum: '', rows: rows.map((r, i) => ({ row: i + 1, studentNo: st.studentNo, termName: text(r?.termName, 80), code: text(r?.code, 40), title: text(r?.title, 200), units: text(r?.units, 12), grade: text(r?.grade, 24) })) };
    }
    const content = typeof body.content === 'string' ? body.content : '';
    if (!content.trim()) fail('Choose the CSV file of old grades.');
    if (Buffer.byteLength(content, 'utf8') > LEGACY_MAX_BYTES) fail(`The file is larger than ${LEGACY_MAX_BYTES / 1024 / 1024} MB. Split it (for example by school year).`);
    const parsed = parseLegacyCsv(content);
    if (parsed.error) fail(parsed.error);
    if (!parsed.rows.length) fail('The file has the column names but no rows.');
    if (parsed.rows.length > LEGACY_MAX_ROWS) fail(`One batch takes at most ${LEGACY_MAX_ROWS} rows.`);
    return { kind: 'file', fileName: text(body.fileName, 120).replace(/[\\/<>:"|?*]/g, '_'), fileChecksum: sha(content), rows: parsed.rows };
  }
  const previewOf = (typed, checked) => ({
    kind: typed.kind, fileName: typed.fileName, fileChecksum: typed.fileChecksum, total: typed.rows.length,
    ok: checked.ok.length, errors: checked.errors.slice(0, 500), errorCount: checked.errors.length, unmapped: checked.unmapped,
    counts: countsOf(checked.ok), checksum: rowsChecksum(checked.ok),
    sample: checked.ok.slice(0, 50).map((r) => ({ ...r, student: studentOf(r.studentId)?.name || '', mapped: r.courseId ? courseOf(r.courseId)?.code || '' : '' })),
  });
  const batchView = (b, withRows = false) => {
    const out = { ...b, preparedBy: contributors(b).map((id) => studentOf(id)?.name || '(removed account)'), statusLabel: { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', reversed: 'Reversed' }[b.status], rows: undefined };
    if (withRows) {
      out.rows = b.rows.map((r) => ({ ...r, student: studentOf(r.studentId)?.name || '(removed account)', mapped: r.courseId ? courseOf(r.courseId)?.code || '' : '' }));
      const un = new Map();
      for (const r of b.rows) if (!r.courseId) un.set(codeKey(r.code), { code: r.code, title: r.title, rows: (un.get(codeKey(r.code))?.rows || 0) + 1 });
      out.unmapped = [...un.values()];
      out.checksumOk = rowsChecksum(b.rows) === b.checksum;
    }
    return out;
  };
  const reachBatch = (id, campusId) => {
    const b = byId(data().legacyBatches, id);
    if (!b || b.campusId !== campusId) fail('Batch not found.', 404);
    return b;
  };
  // From the numbering counter: a number is never given twice, even after batches are removed.
  const nextBatchNo = () => nextNumber(data(), 'legacyBatch', { date: today() });

  // Nothing is saved: the rows that are fine, the rows refused and why, the subject codes not in the catalog.
  route('POST', '/api/academic/legacy/preview', 'academic:academic.records', ({ user, body, campusId }) => {
    const typed = typedRows(user, body);
    return previewOf(typed, checkRows(typed.rows, campusId, body.mapping));
  }, { audit: false });
  route('GET', '/api/academic/legacy/batches', 'academic:academic.view', ({ campusId }) => data().legacyBatches
    .filter((b) => b.campusId === campusId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((b) => batchView(b)));
  route('GET', '/api/academic/legacy/batches/:id', 'academic:academic.view', ({ params, campusId }) => batchView(reachBatch(params.id, campusId), true));
  route('POST', '/api/academic/legacy/batches', 'academic:academic.records', ({ user, body, campusId }) => {
    const typed = typedRows(user, body);
    const checked = checkRows(typed.rows, campusId, body.mapping);
    const note = text(body.note, 300);
    if (note.length < 5) fail('Say where these grades come from (for example "Registrar\'s ledger, school year 2019-2020"). The approver checks the batch against it.');
    if (checked.errors.length && (typed.kind === 'typed' || !(body.skipErrors === true || body.skipErrors === 'true'))) {
      const e = checked.errors[0];
      fail(`${checked.errors.length === 1 ? 'One row has' : `${checked.errors.length} rows have`} an error (row ${e.row}: ${e.why}). ${typed.kind === 'typed' ? 'Correct it and send again.' : 'Correct the file, or tick "Leave out the rows with errors".'}`);
    }
    if (!checked.ok.length) fail('No row can be imported.');
    const b = {
      id: randomUUID(), no: nextBatchNo(), campusId, kind: typed.kind, fileName: typed.fileName, fileChecksum: typed.fileChecksum, note,
      rows: checked.ok, checksum: rowsChecksum(checked.ok), counts: countsOf(checked.ok), total: typed.rows.length,
      skipped: checked.errors.slice(0, 1000).map((e) => ({ row: e.row, studentNo: e.studentNo, code: e.code, why: e.why })), skippedCount: checked.errors.length,
      status: 'pending', createdBy: user.name, createdById: user.id, preparedByIds: [user.id], createdAt: iso(), decidedBy: '', decidedById: null, decidedAt: null, recordIds: [],
      log: [{ at: iso(), by: user.name, action: `Prepared: ${checked.ok.length} row${checked.ok.length === 1 ? '' : 's'}${checked.errors.length ? `, ${checked.errors.length} left out with errors` : ''}` }],
    };
    data().legacyBatches.push(b);
    const one = typed.kind === 'typed' ? { studentId: checked.ok[0].studentId } : {};
    audit(user, `Prepared old-records batch ${b.no}: ${b.counts.rows} grades of ${b.counts.students} student${b.counts.students === 1 ? '' : 's'} (${note}), waiting for approval`, { ...one, seal: `Checksum ${b.checksum}` });
    tell(checkers(campusId, [user.id]), user, { kind: 'legacy.pending', title: `${user.name} prepared old records ${b.no}`, body: `${b.counts.rows} grades · ${b.counts.students} student${b.counts.students === 1 ? '' : 's'} · Waiting for your approval`, link: `/academic/#/old-records/${b.id}` });
    save();
    return batchView(b, true);
  });
  // The subject here for a code the catalog does not have (or back to "keep the code as it is"), while the batch waits.
  route('PUT', '/api/academic/legacy/batches/:id/mapping', 'academic:academic.records', ({ user, params, body, campusId }) => {
    const b = reachBatch(params.id, campusId);
    if (b.status !== 'pending') fail('Only a batch waiting for approval is changed.');
    const changed = [];
    for (const [code, courseId] of Object.entries(body.mapping || {})) {
      const c = courseId ? courseOf(courseId) || fail('Subject not found in the catalog.') : null;
      const rows = b.rows.filter((r) => codeKey(r.code) === codeKey(code));
      if (!rows.length) continue;
      for (const r of rows) r.courseId = c?.id || null;
      changed.push(`${rows[0].code} → ${c ? c.code : 'kept as it is'}`);
    }
    if (!changed.length) fail('Nothing to change.');
    // Whoever changes a waiting batch joins the people who prepared it: none of them approves it, and
    // the first preparer stays on the record.
    Object.assign(b, { checksum: rowsChecksum(b.rows), preparedByIds: [...new Set([...contributors(b), user.id])] });
    b.log.push({ at: iso(), by: user.name, action: `Matched subjects: ${changed.join('; ')}` });
    audit(user, `Old-records batch ${b.no}: matched subjects (${changed.join('; ')})`, { seal: `Checksum ${b.checksum}` });
    save();
    return batchView(b, true);
  });
  route('POST', '/api/academic/legacy/batches/:id/:decision', 'academic:academic.view', ({ user, params, body, campusId }) => {
    const b = reachBatch(params.id, campusId);
    if (!['approve', 'reject', 'reverse'].includes(params.decision)) fail('Not found.', 404);
    const s = b.counts.students === 1 ? '' : 's';
    if (params.decision === 'reverse') {
      // Whole, with a reason, and only while nothing was issued from it.
      if (!userCan(user, 'academic.records')) fail('Your account does not have access to this.', 403);
      if (b.status !== 'approved') fail('Only an approved batch is reversed.');
      const reason = text(body.reason, 500);
      if (reason.length < 5) fail('Give the reason for reversing the batch.');
      const ids = new Set(b.rows.map((r) => r.studentId));
      const issued = data().issuedDocuments.filter((d) => ids.has(d.studentId) && ['tor', 'cog'].includes(d.type) && d.issuedAt >= b.decidedAt);
      if (issued.length) {
        const names = [...new Set(issued.map((d) => studentOf(d.studentId)?.name || '?'))];
        fail(`A transcript or certificate of grades was issued since this batch was approved (${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}), so the batch can no longer be reversed. Correct each grade on the student's Grades tab (a grade change with a reason).`, 409);
      }
      const mine = data().academicRecords.filter((r) => r.batchId === b.id);
      if (mine.some((r) => r.history?.length) || data().gradeChanges.some((c) => mine.some((r) => r.id === c.recordId))) fail('A grade of this batch was already corrected, so the batch can no longer be reversed. Correct each grade on the student\'s Grades tab.', 409);
      if (data().graduations.some((g) => ids.has(g.studentId) && g.status !== 'cancelled' && g.recordedAt >= b.decidedAt)) fail('A graduation was recorded for a student of this batch since it was approved, so the batch can no longer be reversed.', 409);
      data().academicRecords = data().academicRecords.filter((r) => r.batchId !== b.id);
      Object.assign(b, { status: 'reversed', reverseReason: reason, reversedBy: user.name, reversedAt: iso() });
      b.log.push({ at: iso(), by: user.name, action: `Reversed: ${reason}` });
      for (const id of ids) audit(user, `Old records ${b.no} reversed (${reason}): its grades were taken off the record`, { studentId: id });
      save();
      return batchView(b, true);
    }
    secondPerson(user, contributors(b), 'approves old records');
    if (b.status !== 'pending') fail('This batch was already decided.');
    if (params.decision === 'reject') {
      const reason = text(body.reason, 500);
      if (reason.length < 5) fail('Say why the batch is rejected.');
      Object.assign(b, { status: 'rejected', rejectReason: reason, decidedBy: user.name, decidedById: user.id, decidedAt: iso() });
      b.log.push({ at: iso(), by: user.name, action: `Rejected: ${reason}` });
      audit(user, `Rejected old-records batch ${b.no}: ${reason}`);
      tell(contributors(b), user, { kind: 'legacy.rejected', title: `${user.name} rejected old records ${b.no}`, body: `Reason: ${reason}`, link: `/academic/#/old-records/${b.id}` });
      save();
      return batchView(b, true);
    }
    if (rowsChecksum(b.rows) !== b.checksum) fail(`Batch ${b.no} no longer matches its checksum: it was changed outside ATLAS. Reject it and prepare it again.`, 409);
    // Checked again as the record is now: a grade posted since the batch was prepared is not written twice.
    const again = checkRows(b.rows.map((r) => ({ row: r.row, studentNo: r.studentNo, termName: r.termName, code: r.code, title: r.title, units: r.units, grade: r.grade == null ? { inc: 'INC', dropped: 'DRP', passed: 'P', failed: 'F' }[r.remark] : r.grade })), campusId, Object.fromEntries(b.rows.map((r) => [r.code, r.courseId || ''])), { ignoreBatch: b.id });
    if (again.errors.length) fail(`Row ${again.errors[0].row} can no longer be imported: ${again.errors[0].why} Reject the batch and prepare it again.`, 409);
    // The student of every row is found again from the student number, as it is now: a row never goes on
    // the record of an account other than the one that holds that number at this campus.
    const holder = new Map(again.ok.map((r) => [r.row, r.studentId]));
    const moved = b.rows.find((r) => holder.get(r.row) !== r.studentId);
    if (moved) fail(`Row ${moved.row}: student number ${moved.studentNo} no longer belongs to the student this batch was prepared for. Reject the batch and prepare it again.`, 409);
    const at = iso();
    for (const r of b.rows) {
      const rec = {
        id: randomUUID(), studentId: holder.get(r.row), campusId: campusOf(studentOf(r.studentId) || {}), termId: null, termName: r.termName,
        courseId: r.courseId || null, courseCode: r.code, courseTitle: r.title, units: r.units, percent: null, grade: r.grade, remark: r.remark, passed: r.passed,
        source: 'legacy', batchId: b.id, batchNo: b.no, originalCode: r.code, incDeadline: null, postedAt: at, postedBy: user.name, enteredBy: b.createdBy, history: [],
      };
      data().academicRecords.push(rec);
      b.recordIds.push(rec.id);
    }
    Object.assign(b, { status: 'approved', decidedBy: user.name, decidedById: user.id, decidedAt: at });
    b.log.push({ at, by: user.name, action: `Approved: ${b.counts.rows} grades went on the record of ${b.counts.students} student${s}` });
    for (const id of new Set(b.rows.map((r) => r.studentId))) audit(user, `Old records ${b.no} approved: ${b.rows.filter((r) => r.studentId === id).length} grade(s) from before ATLAS went on the record (${b.note}; prepared by ${b.createdBy})`, { studentId: id, seal: `Checksum ${b.checksum}` });
    // The people who prepared it, and everyone else who could have approved it, hear that it was approved.
    tell([...new Set([...contributors(b), ...checkers(campusId, [user.id])])], user, { kind: 'legacy.approved', title: `${user.name} approved old records ${b.no}`, body: `${b.counts.rows} grades are on the record of ${b.counts.students} student${s}`, link: `/academic/#/old-records/${b.id}` });
    save();
    return batchView(b, true);
  });

  return { graduationPending: (campusId) => data().graduations.filter((g) => g.campusId === campusId && (g.status === 'recorded' || g.correction)).length, legacyPending: (campusId) => data().legacyBatches.filter((b) => b.campusId === campusId && b.status === 'pending').length };
}

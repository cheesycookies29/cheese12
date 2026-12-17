// Academic demo data, added with the rest of the demo school (server/demo.js): colleges,
// curricula (four posted, one draft), student profiles and requirements, last term's grade
// sheets at every step (posted, approved, waiting for the dean), the permanent records they
// produced, an INC with its completion waiting for approval, a transferee's credited subject,
// document requests in every status, and a dean account (dean.demo).
import { randomUUID } from 'node:crypto';
import { equivalent } from '../shared/academic.js';
import { nameParts } from './academic.js';
import { legacyChecksum } from './academic-records.js';
import { nextNumber } from './numbering.js';
import { honorsSuggestion, renderRemark, longDate } from '../shared/academic-records.js';

const FEMALE = new Set(['Andrea', 'Camille', 'Patricia', 'Kristine', 'Nicole', 'Danica', 'Shaira', 'Aileen', 'Erika', 'Hannah', 'Mae', 'Princess', 'Joanna', 'Clarisse', 'Faith', 'Lovely', 'Rica', 'Joy', 'Bea', 'Jasmine', 'Angela', 'Trisha', 'Lea', 'Aira', 'Celine']);

const MIDDLE = ['Santos', 'Reyes', 'Cruz', 'Garcia', 'Lopez'];
export function removeAcademicDemo(data) {
  const users = new Set(data.users.filter((u) => u.demo).map((u) => u.id));
  const sections = new Set(data.sections.filter((s) => s.demo).map((s) => s.id));
  const curricula = new Set(data.curricula.filter((c) => c.demo).map((c) => c.id));
  const colleges = new Set(data.colleges.filter((c) => c.demo).map((c) => c.id));
  const byStudent = (k) => (data[k] = data[k].filter((x) => !x.demo && !users.has(x.studentId)));
  for (const k of ['academicRecords', 'gradeChanges', 'documentRequests', 'issuedDocuments', 'studentProfiles', 'auditLog', 'studentHolds']) byStudent(k);
  for (const k of ['graduations', 'legacyBatches']) data[k] = (data[k] || []).filter((x) => !x.demo); // server/academic-records.js
  data.gradeSheets = data.gradeSheets.filter((g) => !g.demo && !sections.has(g.sectionId));
  data.curricula = data.curricula.filter((c) => !c.demo);
  data.colleges = data.colleges.filter((c) => !c.demo);
  for (const u of data.users) if (curricula.has(u.curriculumId)) u.curriculumId = null;
  for (const p of data.programs) if (colleges.has(p.collegeId)) p.collegeId = null;
}

export function addAcademicDemo(data, { P, C, past, S, crowd, person, main, rand }) {
  const now = new Date().toISOString();
  const add = (k, rec) => {
    const r = { id: randomUUID(), demo: true, createdAt: now, ...rec };
    data[k].push(r);
    return r;
  };
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const scale = data.academicSettings.scale;
  const dean = person('dean', 'dean.demo', 'Elena Cruz', { title: 'Dean, College of Computing Studies' });
  const REG = 'Rosa Villanueva';
  const log = (action, studentId, at, by = REG) => add('auditLog', { at, by, action, studentId });

  // ----- Colleges -----
  for (const [code, name, deanName, programs] of [
    ['CCS', 'College of Computing Studies', 'Dr. Elena Cruz', ['BSIT', 'BSCS']],
    ['CBM', 'College of Business and Management', 'Dr. Liza Gonzales', ['BSBA']],
    ['CA', 'College of Agriculture', 'Dr. Ramon Villareal', ['BSA']],
    ['CTE', 'College of Teacher Education', 'Dr. Mark Torres', ['BSED']],
  ]) {
    const c = add('colleges', { code: data.colleges.some((x) => x.code === code && !x.demo) ? `${code}-DEMO` : code, name, dean: deanName });
    for (const p of programs) P[p].collegeId = c.id;
  }

  // ----- Laboratory units (for the FHE billing columns) -----
  for (const code of ['IT101', 'IT102', 'IT201', 'IT202', 'IT210', 'IT220', 'AGRI101', 'AGRI201']) C[code].labUnits = 1;

  // ----- Curricula -----
  const ids = (codes) => codes.map((c) => C[c].id);
  const curriculum = (program, series, terms, status = 'posted') => add('curricula', {
    programId: P[program].id, code: P[program].code, series, major: '', status, notes: 'Shortened prospectus: the first-year and second-year subjects.',
    terms: terms.map(([year, term, codes]) => ({ year, term, courseIds: ids(codes) })),
    postedAt: status === 'posted' ? daysAgo(400) : null, postedBy: status === 'posted' ? REG : undefined, updatedAt: daysAgo(400),
  });
  const CUR = {
    BSIT: curriculum('BSIT', '2026', [[1, '1', ['IT101', 'IT102', 'GE101', 'GE102', 'NSTP1', 'PE101']], [1, '2', ['IT201', 'IT220', 'GE103', 'GE104']], [2, '1', ['IT202', 'IT210']]]),
    BSCS: curriculum('BSCS', '2026', [[1, '1', ['IT101', 'IT102', 'GE101', 'GE102', 'NSTP1']], [1, '2', ['IT201', 'CS201', 'GE103', 'GE104']], [2, '1', ['IT202', 'IT220']]]),
    BSA: curriculum('BSA', '2026', [[1, '1', ['AGRI101', 'AGRI102', 'GE101', 'GE102', 'NSTP1', 'PE101']], [1, '2', ['AGRI201', 'GE103', 'GE104']]]),
    BSBA: curriculum('BSBA', '2026', [[1, '1', ['BA101', 'BA102', 'GE101', 'GE102', 'NSTP1', 'PE101']], [1, '2', ['BA201', 'GE103', 'GE104']]]),
  };
  curriculum('BSED', '2027', [[1, '1', ['ED101', 'ED102', 'GE101', 'GE102']], [1, '2', []], [2, '1', []]], 'draft');

  // ----- Students: curriculum, profile, requirements -----
  const students = [...Object.values(S), ...crowd];
  const programCode = (st) => Object.keys(P).find((k) => P[k].id === st.programId);
  const REQS = data.academicSettings.requirements;
  let i = 0;
  for (const st of students) {
    i++;
    const code = programCode(st);
    if (CUR[code] && i % 23 !== 0) st.curriculumId = CUR[code].id; // a few left without one, for the dashboard
    const first = st.name.split(' ')[0];
    const n = nameParts(st);
    const type = st === S.trisha ? 'transferee' : st.yearLevel === 1 ? 'new' : 'old';
    const requirements = {};
    for (const r of REQS.filter((x) => x.for.includes(type))) if (!(r.id === 'med' && i % 4 === 0) && !(r.id === 'gmc' && i % 9 === 0)) requirements[r.id] = { at: daysAgo(120 + (i % 30)), by: REG };
    add('studentProfiles', {
      studentId: st.id, studentType: type, lastName: n.last, firstName: n.first, middleName: MIDDLE[i % 5] === n.last ? MIDDLE[(i + 1) % 5] : MIDDLE[i % 5], // never the same as the last name
      sex: FEMALE.has(first) ? 'Female' : 'Male', birthDate: `${2008 - st.yearLevel}-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}`,
      citizenship: 'Filipino', civilStatus: 'Single', address: ['Pili, Camarines Sur', 'Naga City', 'Iriga City', 'Sipocot, Camarines Sur', 'Pasacao, Camarines Sur'][i % 5],
      lrn: `1234${String(100000 + i * 37).slice(-6)}0`, previousSchool: type === 'transferee' ? 'Bicol University' : ['Pili National High School', 'Camarines Sur National High School', 'Naga City Science High School'][i % 3],
      education: [{ level: 'Senior high school', school: ['Pili National High School', 'Camarines Sur National High School', 'Naga City Science High School'][i % 3], year: String(2026 - st.yearLevel) }],
      requirements, updatedAt: daysAgo(100),
    });
  }

  // ----- Last term's grade sheets -----
  const sections = data.sections.filter((s) => s.demo && s.termId === past.id);
  const codeOf = (s) => Object.keys(C).find((k) => C[k].id === s.courseId);
  const STEP = { GE101: 'submitted', ED101: 'approved' }; // the rest are posted
  let incStudent = null;
  for (const s of sections) {
    const code = codeOf(s);
    const status = STEP[code] || 'posted';
    const enr = data.enrollments.filter((e) => e.sectionId === s.id && e.status === 'completed');
    const rows = enr.map((e, k) => {
      const st = data.users.find((u) => u.id === e.studentId);
      // One INC in BA101, for the INC-completion example.
      if (code === 'BA101' && k === 1) {
        incStudent = st;
        return { studentId: st.id, enrollmentId: e.id, name: st.name, studentNo: st.studentNo, percent: null, grade: null, remark: 'inc' };
      }
      const eq = equivalent(e.finalGrade, scale);
      return { studentId: st.id, enrollmentId: e.id, name: st.name, studentNo: st.studentNo, percent: e.finalGrade, grade: eq.grade, remark: eq.passed ? 'passed' : 'failed' };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const teacher = data.users.find((u) => u.id === s.teacherId)?.name || '';
    const trail = [{ at: daysAgo(78), by: teacher, action: 'Submitted' }];
    if (status !== 'submitted') trail.push({ at: daysAgo(76), by: 'Elena Cruz', action: 'Approved' });
    if (status === 'posted') trail.push({ at: daysAgo(74), by: REG, action: 'Posted' });
    const sheet = add('gradeSheets', {
      sectionId: s.id, termId: s.termId, campusId: s.campusId, rows, status, note: '', trail,
      submittedAt: daysAgo(78), submittedBy: teacher, approvedAt: status === 'submitted' ? null : daysAgo(76), approvedBy: status === 'submitted' ? '' : 'Elena Cruz',
      postedAt: status === 'posted' ? daysAgo(74) : null, postedBy: status === 'posted' ? REG : '',
    });
    if (status !== 'posted') continue;
    for (const row of rows) {
      add('academicRecords', {
        studentId: row.studentId, campusId: s.campusId, termId: s.termId, termName: past.name, courseId: s.courseId, courseCode: C[code].code, courseTitle: C[code].title,
        units: Number(C[code].units), sectionId: s.id, gradeSheetId: sheet.id, percent: row.percent, grade: row.grade, remark: row.remark, passed: row.remark === 'passed',
        source: 'grade-sheet', incDeadline: row.remark === 'inc' ? daysAgo(-290).slice(0, 10) : null, postedAt: daysAgo(74), postedBy: REG, history: [],
      });
      if (row.remark === 'inc') log(`Posted ${C[code].code}: INC`, row.studentId, daysAgo(74));
    }
  }

  // ----- Grade changes: an approved rectification (Carlo, IT102) and a waiting INC completion -----
  const carloIt102 = data.academicRecords.find((r) => r.demo && r.studentId === S.carlo.id && r.courseId === C.IT102.id);
  if (carloIt102) {
    const from = { percent: carloIt102.percent - 3, grade: equivalent(carloIt102.percent - 3, scale).grade, remark: 'passed' };
    const to = { percent: carloIt102.percent, grade: carloIt102.grade, remark: 'passed', passed: true };
    carloIt102.history.push({ at: daysAgo(60), from, to, reason: 'The final exam was encoded as 72 instead of 82.', requestedBy: REG, approvedBy: 'Elena Cruz' });
    add('gradeChanges', { recordId: carloIt102.id, studentId: S.carlo.id, courseCode: carloIt102.courseCode, termName: past.name, kind: 'rectification', from, to, reason: 'The final exam was encoded as 72 instead of 82.', status: 'approved', requestedBy: REG, requestedById: null, decidedBy: 'Elena Cruz', decidedAt: daysAgo(60), createdAt: daysAgo(62) });
    log(`Approved grade change for ${carloIt102.courseCode}`, S.carlo.id, daysAgo(60), 'Elena Cruz');
  }
  const incRec = incStudent && data.academicRecords.find((r) => r.demo && r.studentId === incStudent.id && r.remark === 'inc');
  if (incRec) {
    const reg = data.users.find((u) => u.demo && u.username.startsWith('registrar.demo'));
    add('gradeChanges', { recordId: incRec.id, studentId: incStudent.id, courseCode: incRec.courseCode, termName: past.name, kind: 'inc', from: { percent: null, grade: null, remark: 'inc' }, to: { percent: 86, grade: equivalent(86, scale).grade, remark: 'passed', passed: true }, reason: 'Submitted the missing case study on time.', status: 'pending', requestedBy: REG, requestedById: reg?.id || null, createdAt: daysAgo(3) });
    log(`Requested INC completion for ${incRec.courseCode}: Submitted the missing case study on time.`, incStudent.id, daysAgo(3));
  }
  // More of the registrar's requests, decided by the dean or waiting for her: a rectification approved
  // (the record now has the corrected grade, the old one in its history), one rejected (the record is
  // unchanged), and one more waiting. No randomness here: the rest of the demo stays as it was.
  {
    const reg = data.users.find((u) => u.demo && u.username.startsWith('registrar.demo'));
    const recordOf = (st, code) => st && data.academicRecords.find((r) => r.demo && r.studentId === st.id && r.courseId === C[code].id && r.remark !== 'inc');
    const grade = (pct) => {
      const eq = equivalent(pct, scale);
      return { percent: pct, grade: eq.grade, remark: eq.passed ? 'passed' : 'failed', passed: eq.passed };
    };
    const change = (r, toPct, reason, status, asked, decided = null, note = '') => {
      if (!r || data.gradeChanges.some((c) => c.recordId === r.id)) return;
      const from = { percent: r.percent, grade: r.grade, remark: r.remark };
      const to = grade(toPct);
      add('gradeChanges', {
        recordId: r.id, studentId: r.studentId, courseCode: r.courseCode, termName: r.termName, kind: 'rectification', from, to, reason, status,
        requestedBy: REG, requestedById: reg?.id || null, createdAt: daysAgo(asked),
        ...(decided != null ? { decidedBy: 'Elena Cruz', decidedAt: daysAgo(decided), note } : {}),
      });
      log(`Requested grade change for ${r.courseCode}: ${reason}`, r.studentId, daysAgo(asked));
      if (status === 'approved') {
        r.history.push({ at: daysAgo(decided), from, to, reason, requestedBy: REG, approvedBy: 'Elena Cruz' });
        Object.assign(r, { percent: to.percent, grade: to.grade, remark: to.remark, passed: to.passed, changedAt: daysAgo(decided) });
      }
      if (decided != null) log(`${status === 'approved' ? 'Approved' : 'Rejected'} grade change for ${r.courseCode}`, r.studentId, daysAgo(decided), 'Elena Cruz');
    };
    const agri = crowd.find((st) => recordOf(st, 'AGRI101')?.percent < 85);
    const a = recordOf(agri, 'AGRI101');
    if (a) change(a, Math.min(99, a.percent + 4), 'The midterm practical was encoded under another student\'s name; the teacher\'s class record gives it to this student.', 'approved', 33, 31);
    const p = recordOf(S.paolo, 'IT101');
    if (p) change(p, Math.min(99, p.percent + 5), 'The student asks for the laboratory examination to be checked again.', 'rejected', 44, 41, 'The class record matches the posted grade: the examination was scored as written.');
    const j = recordOf(S.jasmine, 'IT102');
    if (j) change(j, Math.min(99, j.percent + 3), 'Quiz 3 was left out of the class standing; the teacher sent the corrected class record.', 'pending', 1);
  }

  // ----- A transferee's credited subject (Trisha: GE103 from Bicol University) -----
  add('academicRecords', {
    studentId: S.trisha.id, campusId: main.id, termId: null, termName: 'Credited', courseId: C.GE103.id, courseCode: C.GE103.code, courseTitle: C.GE103.title,
    units: Number(C.GE103.units), percent: null, grade: 1.75, remark: 'credited', passed: true, source: 'credited', school: 'Bicol University', originalCode: 'GEC 3',
    postedAt: daysAgo(150), postedBy: REG, history: [],
  });
  log('Credited GE103 from Bicol University (1.75)', S.trisha.id, daysAgo(150));

  // ----- Document requests in every status -----
  const fee = (t, copies = 1) => data.academicSettings.fees[t] * copies;
  let ref = data.documentRequests.filter((r) => r.refNo?.startsWith(`DR${new Date().getFullYear()}`)).length;
  const request = (st, type, purpose, status, extra = {}) => {
    const createdAt = daysAgo(extra.ago ?? 5);
    const steps = ['requested', 'paid', 'processing', 'ready', 'released'];
    const history = status === 'cancelled' ? [{ at: createdAt, by: st.name, status: 'requested' }, { at: daysAgo(1), by: REG, status: 'cancelled', note: extra.cancelReason }]
      : steps.slice(0, steps.indexOf(status) + 1).map((x, k) => ({ at: daysAgo((extra.ago ?? 5) - k), by: k ? REG : st.name, status: x }));
    add('documentRequests', {
      refNo: `DR${new Date().getFullYear()}-${String(++ref).padStart(5, '0')}`, studentId: st.id, campusId: main.id, type, copies: extra.copies || 1, purpose,
      fee: fee(type, extra.copies || 1), status, orNo: ['requested', 'cancelled'].includes(status) ? '' : `70${String(9000 + ref)}`, history, updatedAt: daysAgo(1), createdAt, ...extra,
    });
  };
  request(S.carlo, 'tor', 'Scholarship application', 'requested', { copies: 2, ago: 1 });
  request(S.bea, 'cog', 'Scholarship renewal', 'processing', { ago: 3 });
  request(S.paolo, 'coe', 'Student discount card', 'ready', { ago: 4 });
  request(S.jasmine, 'gmc', 'Scholarship application', 'released', { ago: 9, releasedTo: 'Jasmine Tan' });
  request(S.miguel, 'hd', 'Transfer to another school', 'cancelled', { ago: 6, cancelReason: 'Decided to stay.' });
  request(S.angela, 'cog', 'Employment (part-time)', 'paid', { ago: 2 });
  for (const st of crowd.filter((_, k) => k % 19 === 3).slice(0, 4)) request(st, ['tor', 'coe', 'cog', 'gmc'][Math.floor(rand() * 4)], 'Employment', 'requested', { ago: 1 + Math.floor(rand() * 4) });
  // Carlo's earlier ones: last term's grades, released for his scholarship renewal, and one cancelled.
  request(S.carlo, 'cog', 'Scholarship renewal', 'released', { ago: 40, releasedTo: 'Carlo Reyes' });
  request(S.carlo, 'coe', 'Student fare discount card', 'cancelled', { ago: 12, cancelReason: 'Not needed: the fare discount card takes the Certificate of Registration, printed from Academic → Registration (COR).' });

  // ===== Old records and a graduation record (server/academic-records.js; UIS-PL-35, UIS-PL-21) =====
  // Lorna Bautista finished BS Agriculture before ATLAS: her grades came in as one approved batch of
  // old records (prepared by the registrar, approved by the dean), her graduation is recorded and
  // confirmed, and her transcript prints the graduation remark. One more subject, typed from her
  // paper record, still waits for a second person.
  {
    const year = new Date().getFullYear();
    const reg = data.users.find((u) => u.demo && u.username.startsWith('registrar.demo'));
    const lorna = person('student', 'lbautista.demo', 'Lorna Bautista', { programId: P.BSA.id, yearLevel: 2, studentNo: `${year - 3}-0456`, curriculumId: CUR.BSA.id, lastLoginAt: null });
    add('studentProfiles', {
      studentId: lorna.id, studentType: 'old', lastName: 'Bautista', firstName: 'Lorna', middleName: 'Reyes', sex: 'Female', birthDate: `${year - 22}-09-14`, citizenship: 'Filipino', civilStatus: 'Single',
      address: 'Pili, Camarines Sur', lrn: '123410990450', previousSchool: 'Pili National High School', education: [{ level: 'Senior high school', school: 'Pili National High School', year: String(year - 3) }], requirements: {}, updatedAt: daysAgo(200),
    });
    const sy = `${year - 3}-${year - 2}`;
    const GRADES = { AGRI101: 1.5, AGRI102: 1.25, GE101: 1.75, GE102: 1.5, NSTP1: 1.25, PE101: 1.0, AGRI201: 1.5, GE103: 1.75, GE104: 1.25 };
    const rows = CUR.BSA.terms.flatMap((t) => t.courseIds.map((id) => data.courses.find((c) => c.id === id)).map((c) => ({ termName: `${t.term === '1' ? 'First' : 'Second'} Semester ${sy}`, c })))
      .map(({ termName, c }, k) => ({ row: k + 2, studentId: lorna.id, studentNo: lorna.studentNo, termName, code: c.code, title: c.title, units: Number(c.units), grade: GRADES[Object.keys(C).find((key) => C[key].id === c.id)] ?? 1.5, remark: 'passed', passed: true, courseId: c.id }));
    const counts = (list) => ({ rows: list.length, students: 1, terms: new Set(list.map((r) => r.termName)).size, byCampus: { [main.id]: list.length } });
    const batch = add('legacyBatches', {
      no: nextNumber(data, 'legacyBatch', { date: `${year}-01-01` }), campusId: main.id, kind: 'file', fileName: `registrar-ledger-${sy}.csv`, fileChecksum: legacyChecksum(rows).split('').reverse().join(''), note: `Registrar's ledger, school year ${sy}, book 3`,
      rows, checksum: legacyChecksum(rows), counts: counts(rows), total: rows.length, skipped: [], skippedCount: 0, status: 'approved',
      createdBy: REG, createdById: reg?.id || null, createdAt: daysAgo(150), decidedBy: 'Elena Cruz', decidedById: dean.id, decidedAt: daysAgo(149), recordIds: [],
      log: [{ at: daysAgo(150), by: REG, action: `Prepared: ${rows.length} rows` }, { at: daysAgo(149), by: 'Elena Cruz', action: `Approved: ${rows.length} grades went on the record of 1 student` }],
    });
    for (const r of rows) {
      batch.recordIds.push(add('academicRecords', {
        studentId: lorna.id, campusId: main.id, termId: null, termName: r.termName, courseId: r.courseId, courseCode: r.code, courseTitle: r.title, units: r.units, percent: null, grade: r.grade, remark: 'passed', passed: true,
        source: 'legacy', batchId: batch.id, batchNo: batch.no, originalCode: r.code, incDeadline: null, postedAt: daysAgo(149), postedBy: 'Elena Cruz', enteredBy: REG, history: [],
      }).id);
    }
    log(`Old records ${batch.no} approved: ${rows.length} grade(s) from before ATLAS went on the record (${batch.note}; prepared by ${REG})`, lorna.id, daysAgo(149), 'Elena Cruz');
    // Typed from her paper record, waiting for a second person: a subject today's catalog does not have.
    const extra = [{ row: 1, studentId: lorna.id, studentNo: lorna.studentNo, termName: `Summer ${year - 2}`, code: 'AGRI 199', title: 'Farm Practicum', units: 3, grade: 1.5, remark: 'passed', passed: true, courseId: null }];
    add('legacyBatches', {
      no: nextNumber(data, 'legacyBatch', { date: `${year}-01-01` }), campusId: main.id, kind: 'typed', fileName: '', fileChecksum: '', note: `Paper transcript on file, summer ${year - 2}`, rows: extra, checksum: legacyChecksum(extra), counts: counts(extra), total: 1, skipped: [], skippedCount: 0,
      status: 'pending', createdBy: REG, createdById: reg?.id || null, createdAt: daysAgo(1), decidedBy: '', decidedById: null, decidedAt: null, recordIds: [], log: [{ at: daysAgo(1), by: REG, action: 'Prepared: 1 row' }],
    });
    // Her graduation: recorded by the registrar, confirmed by the dean.
    const g = data.academicSettings.graduation;
    const honors = honorsSuggestion(data.academicRecords.filter((r) => r.studentId === lorna.id), g.honors);
    const grad = {
      studentId: lorna.id, campusId: main.id, programId: P.BSA.id, programCode: P.BSA.code, degree: P.BSA.name, major: '', curriculumId: CUR.BSA.id,
      date: `${year - 1}-06-14`, honors: honors.label, honorsSuggested: honors.label, honorsReason: '', gwa: honors.gwa, authorityNo: `27, s. ${year - 1}`, authorityDate: `${year - 1}-06-05`, authority: g.authority,
      status: 'confirmed', recordedBy: REG, recordedById: reg?.id || null, recordedAt: daysAgo(140), confirmedBy: 'Elena Cruz', confirmedById: dean.id, confirmedAt: daysAgo(139), correction: null, history: [],
    };
    grad.remark = renderRemark(g.remark, { degree: grad.degree, major: '', honors: grad.honors, date: longDate(grad.date), authority: g.authority, number: grad.authorityNo, authorityDate: longDate(grad.authorityDate) });
    add('graduations', grad);
    log(`Recorded graduation: ${grad.degree}${grad.honors ? `, ${grad.honors}` : ''}, ${longDate(grad.date)} (waiting for confirmation)`, lorna.id, daysAgo(140));
    log(`Confirmed the graduation record: "${grad.remark}"`, lorna.id, daysAgo(139), 'Elena Cruz');
  }

  return { dean };
}

// The faculty evaluation export (LMS-PL-15): who evaluates whom in a term, for the faculty evaluation
// system (FTEES). FTEES's own format is not known yet, so the export is a file the registrar fits
// to it: CSV or JSON, one row per student per section (or one per section), with the columns chosen,
// renamed and put in order, and kept as a profile.
//
// Personal data: only the registrar's office and administrators (enrollment.manage) export, only
// their campus's sections, and every export is logged with its purpose (db.data.evaluationExports,
// and the audit trail). By default only officially enrolled students are listed, and the student
// can be named by an evaluator token (a code per student and term, not their number) so FTEES can
// keep evaluations anonymous. Nothing is sent anywhere: there is no API to push to until FTEES's
// specification and a data sharing agreement exist.
import { randomUUID, createHmac, createHash } from 'node:crypto';
import { HttpError, text, addDays } from './util.js';
import { t } from './validate.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};

// Every column the export can have: [key, default heading, which layouts have it].
export const EVALUATION_COLUMNS = [
  ['termName', 'Term', 'both'], ['campus', 'Campus', 'both'],
  ['sectionCode', 'Section code', 'both'], ['subjectCode', 'Subject code', 'both'], ['subjectTitle', 'Subject title', 'both'], ['section', 'Section', 'both'], ['units', 'Units', 'both'],
  ['schedule', 'Schedule', 'both'], ['room', 'Room', 'both'],
  ['teacherEmployeeNo', 'Employee no.', 'both'], ['teacherName', 'Teacher', 'both'], ['teacherDepartment', 'Department', 'both'], ['teacherEmail', 'Teacher email', 'both'],
  ['studentNo', 'Student no.', 'pairs'], ['studentName', 'Student', 'pairs'], ['program', 'Program', 'pairs'], ['yearLevel', 'Year level', 'pairs'],
  ['evaluatorToken', 'Evaluator token', 'pairs'], ['registration', 'Registration', 'pairs'],
  ['students', 'Students', 'sections'],
].map(([key, header, layout]) => ({ key, header, layout }));
const BY_KEY = new Map(EVALUATION_COLUMNS.map((c) => [c.key, c]));
const LAYOUTS = { pairs: 'One row per student per section (who evaluates whom)', sections: 'One row per section (the teachers to evaluate)' };
// The student is in the file as the evaluator token unless the registrar asks for the identity instead:
// never both in one file (that file would be the table that turns every token back into a student).
export const DEFAULT_COLUMNS = {
  pairs: ['termName', 'sectionCode', 'subjectCode', 'subjectTitle', 'teacherEmployeeNo', 'teacherName', 'evaluatorToken'],
  sections: ['termName', 'sectionCode', 'subjectCode', 'subjectTitle', 'teacherEmployeeNo', 'teacherName', 'students'],
};
const REG_LABEL = { enrolled: 'Officially enrolled', assessed: 'Assessed', enlisted: 'Enlisted', none: 'Not registered' };
const DAY_FMT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// A cell as text a spreadsheet will not run (=, +, -, @ at the start are quoted), CSV-escaped.
const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function registerEvaluationExport(route, ctx) {
  const { db } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const iso = () => new Date().toISOString();
  const tokenKey = () => ctx.secrets.derive('evaluation.evaluator-token');

  // The columns asked for: [{ key, header }], each a known column of the layout, each once.
  function cleanColumns(list, layout) {
    const cols = (Array.isArray(list) && list.length ? list : DEFAULT_COLUMNS[layout].map((key) => ({ key }))).slice(0, 30);
    const seen = new Set();
    const out = cols.map((c) => {
      const key = String(c?.key || '');
      const col = BY_KEY.get(key) || fail('Pick the columns from the list.');
      if (col.layout !== 'both' && col.layout !== layout) fail(`${col.header} is not a column of this layout.`);
      if (seen.has(key)) fail(`${col.header} is in the list twice.`);
      seen.add(key);
      const header = text(c.header, 60).replace(/[\u0000-\u001f]/g, ' ') || col.header;
      return { key, header };
    });
    if (!out.length) fail('Keep at least one column.');
    if (seen.has('evaluatorToken') && (seen.has('studentNo') || seen.has('studentName'))) fail('Choose the evaluator token or the student (number, name), not both: a file with both would let anyone who has it match every token to a student.');
    if (new Set(out.map((c) => c.header.toLowerCase())).size !== out.length) fail('Two columns have the same heading: rename one.');
    return out;
  }
  const options = (body) => {
    const layout = body.layout === 'sections' ? 'sections' : 'pairs';
    return { layout, columns: cleanColumns(body.columns, layout), officialOnly: body.officialOnly !== false };
  };

  // The rows of a term at a campus.
  function build(campusId, termId, { layout, columns, officialOnly }) {
    const d = data();
    const term = d.terms.find((x) => x.id === termId) || fail('Pick a term.');
    const campus = d.campuses.find((c) => c.id === campusId)?.name || '';
    const reg = ctx.fees?.statusMap ? ctx.fees.statusMap(termId) : new Map();
    // The accounts by id and the enrolments by section, made once (a campus has thousands of each).
    const usersById = new Map();
    for (const u of d.users) if (!usersById.has(u.id)) usersById.set(u.id, u);
    const user = (id) => usersById.get(id);
    const bySection = new Map();
    for (const en of d.enrollments) {
      const list = bySection.get(en.sectionId);
      if (list) list.push(en);
      else bySection.set(en.sectionId, [en]);
    }
    const sections = d.sections.filter((s) => s.termId === termId && s.campusId === campusId && s.status !== 'cancelled')
      .map((s) => ({ s, c: d.courses.find((x) => x.id === s.courseId) })).sort((a, b) => (a.c?.code || '').localeCompare(b.c?.code || '') || a.s.name.localeCompare(b.s.name));
    const rows = [];
    const students = new Set();
    const notOfficial = new Set(); // students enrolled in a section but not officially enrolled for the term
    let noTeacher = 0;
    const teachers = new Set();
    const inFile = new Set(); // sections with a row in the file
    for (const { s, c } of sections) {
      const teacher = s.teacherId ? user(s.teacherId) : null;
      if (!teacher) {
        noTeacher += 1; // no one to evaluate: left out (the screen says so)
        continue;
      }
      const emp = teacher?.employeeId ? d.employees.find((e) => e.id === teacher.employeeId) : null;
      const base = {
        termName: term.name, campus, sectionCode: `${c?.code || '?'} ${s.name}`, subjectCode: c?.code || '', subjectTitle: c?.title || '', section: s.name, units: c?.units ?? '',
        schedule: (s.meetings || []).map((m) => `${DAY_FMT[m.day]} ${m.start}–${m.end}`).join(', '), room: s.room || '',
        teacherEmployeeNo: teacher?.employeeNo || emp?.employeeNo || '', teacherName: teacher?.name || '', teacherDepartment: teacher?.department || '', teacherEmail: teacher?.email || '',
      };
      const roster = (bySection.get(s.id) || []).filter((e) => ['enrolled', 'completed'].includes(e.status)).map((e) => user(e.studentId)).filter((u) => u && u.role === 'student');
      const listed = roster.filter((u) => {
        const official = (reg.get(u.id) || 'none') === 'enrolled';
        if (!official) notOfficial.add(u.id);
        return official || !officialOnly;
      });
      if (!listed.length) continue;
      inFile.add(s.id);
      teachers.add(teacher.id);
      if (layout === 'sections') {
        listed.forEach((u) => students.add(u.id));
        rows.push({ ...base, students: listed.length });
        continue;
      }
      for (const u of listed.sort((x, y) => x.name.localeCompare(y.name))) {
        students.add(u.id);
        const program = d.programs.find((p) => p.id === u.programId)?.code || '';
        rows.push({
          ...base, studentNo: u.studentNo || '', studentName: u.name, program, yearLevel: u.yearLevel || '', registration: REG_LABEL[reg.get(u.id) || 'none'],
          evaluatorToken: createHmac('sha256', tokenKey()).update(`${termId}|${u.id}`).digest('hex').slice(0, 16).toUpperCase(),
        });
      }
    }
    const counts = { sections: inFile.size, teachers: teachers.size, students: students.size, rows: rows.length, noTeacher, notOfficial: notOfficial.size };
    return { term, campus, rows, counts, headers: columns.map((c) => c.header), keys: columns.map((c) => c.key) };
  }
  const fileOf = (out, format) => {
    if (format === 'json') {
      const records = out.rows.map((r) => Object.fromEntries(out.keys.map((k, i) => [out.headers[i], r[k] ?? ''])));
      return { mime: 'application/json', ext: 'json', content: `${JSON.stringify({ term: out.term.name, campus: out.campus, generatedAt: iso(), columns: out.headers, rows: records }, null, 2)}\n` };
    }
    return { mime: 'text/csv', ext: 'csv', content: `﻿${[out.headers, ...out.rows.map((r) => out.keys.map((k) => r[k]))].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n` };
  };
  const profileView = (p) => ({ id: p.id, name: p.name, layout: p.layout, format: p.format, columns: p.columns, officialOnly: p.officialOnly !== false, updatedAt: p.updatedAt, updatedBy: p.updatedBy, demo: Boolean(p.demo) });

  route('GET', '/api/admin/evaluation-export', 'admin:enrollment.manage', ({ campusId }) => {
    const d = data();
    return {
      terms: d.terms.filter((x) => x.status !== 'archived').map((x) => ({ id: x.id, name: x.name, current: x.id === d.settings.currentTermId })),
      columns: EVALUATION_COLUMNS, layouts: LAYOUTS, defaults: DEFAULT_COLUMNS,
      profiles: d.evaluationProfiles.map(profileView).sort((a, b) => a.name.localeCompare(b.name)),
      exports: d.evaluationExports.filter((x) => x.campusId === campusId).slice(-20).reverse().map(({ sha256, ...x }) => ({ ...x, fingerprint: sha256.slice(0, 12) })),
    };
  });

  const EXPORT_BODY = {
    termId: t.str(100), layout: t.oneOf('pairs', 'sections'), format: t.oneOf('csv', 'json'), officialOnly: t.bool(), purpose: t.str(400), recipient: t.str(200), profileId: t.str(100),
    columns: t.arr(t.obj({ key: t.str(40), header: t.str(80) }), 40),
  };
  route('POST', '/api/admin/evaluation-export/preview', 'admin:enrollment.manage', ({ body, campusId }) => {
    const opts = options(body);
    const out = build(campusId, body.termId, opts);
    return { termName: out.term.name, counts: out.counts, headers: out.headers, rows: out.rows.slice(0, 12).map((r) => out.keys.map((k) => r[k] ?? '')) };
  }, { body: EXPORT_BODY, audit: false });

  route('POST', '/api/admin/evaluation-export', 'admin:enrollment.manage', ({ user, body, campusId, ip, agent }) => {
    const purpose = text(body.purpose, 300);
    if (purpose.length < 10) fail('Say what the export is for (at least 10 characters), for example "Faculty evaluation, 1st semester, sent to the FTEES office". It is kept in the log.');
    const recipient = text(body.recipient, 160);
    if (recipient.length < 3) fail('Say who receives the file (the office or the system and the person, for example "FTEES office, the evaluation coordinator"). It is kept in the log.');
    const opts = options(body);
    const format = body.format === 'json' ? 'json' : 'csv';
    const out = build(campusId, body.termId, opts);
    if (!out.rows.length) fail(opts.officialOnly && out.counts.notOfficial ? 'No officially enrolled students in this term\'s sections at this campus yet. Untick "Only officially enrolled students" to list everyone enrolled.' : 'This term has no sections with students at this campus.');
    const file = fileOf(out, format);
    const profile = body.profileId ? data().evaluationProfiles.find((p) => p.id === body.profileId) : null;
    const fileName = `faculty-evaluation-${out.term.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}.${file.ext}`;
    const sha256 = createHash('sha256').update(file.content).digest('hex');
    data().evaluationExports.push({
      id: randomUUID(), campusId, termId: out.term.id, termName: out.term.name, at: iso(), by: user.name, byId: user.id, purpose, recipient, format, layout: opts.layout,
      profile: profile?.name || '', columns: out.headers, officialOnly: opts.officialOnly, rows: out.rows.length, counts: out.counts, fileName, sha256,
    });
    if (data().evaluationExports.length > 1000) data().evaluationExports.splice(0, data().evaluationExports.length - 1000);
    ctx.audit({ kind: 'data', system: 'admin', action: 'Exported the faculty evaluation list (personal data)', actor: user, target: { id: out.term.id, name: out.term.name }, ip, agent, detail: `${format.toUpperCase()}, ${out.rows.length} rows (${out.counts.sections} sections, ${out.counts.students} students); columns: ${out.headers.join(', ')}; for: ${recipient}; purpose: ${purpose}`.slice(0, 400) });
    save();
    return { fileName, mime: file.mime, content: file.content, rows: out.rows.length, counts: out.counts };
  }, { body: EXPORT_BODY, audit: false });

  // ----- Column profiles (one per receiving system or layout; shared by the registrar's office) -----
  const PROFILE_BODY = { name: t.str(80), layout: t.oneOf('pairs', 'sections'), format: t.oneOf('csv', 'json'), officialOnly: t.bool(), columns: t.arr(t.obj({ key: t.str(40), header: t.str(80) }), 40) };
  const cleanProfile = (body, id) => {
    const name = text(body.name, 60);
    if (!name) fail('Give the profile a name, such as "FTEES".');
    if (data().evaluationProfiles.some((p) => p.name.toLowerCase() === name.toLowerCase() && p.id !== id)) fail(`There is a profile called ${name} already.`);
    const opts = options(body);
    return { name, layout: opts.layout, format: body.format === 'json' ? 'json' : 'csv', columns: opts.columns, officialOnly: opts.officialOnly };
  };
  route('POST', '/api/admin/evaluation-profiles', 'admin:enrollment.manage', ({ user, body }) => {
    if (data().evaluationProfiles.length >= 50) fail('Keep at most 50 profiles: remove one you no longer use.');
    const p = { id: randomUUID(), ...cleanProfile(body), createdAt: iso(), updatedAt: iso(), updatedBy: user.name };
    data().evaluationProfiles.push(p);
    save();
    return profileView(p);
  }, { body: PROFILE_BODY });
  route('PUT', '/api/admin/evaluation-profiles/:id', 'admin:enrollment.manage', ({ user, params, body }) => {
    const p = data().evaluationProfiles.find((x) => x.id === params.id) || fail('Profile not found.', 404);
    Object.assign(p, cleanProfile(body, p.id), { updatedAt: iso(), updatedBy: user.name });
    delete p.demo;
    save();
    return profileView(p);
  }, { body: PROFILE_BODY });
  route('DELETE', '/api/admin/evaluation-profiles/:id', 'admin:enrollment.manage', ({ params }) => {
    const p = data().evaluationProfiles.find((x) => x.id === params.id) || fail('Profile not found.', 404);
    data().evaluationProfiles.splice(data().evaluationProfiles.indexOf(p), 1);
    save();
    return { ok: true };
  });

  // ----- The demo's log of exports (server/api.js, after the fees demo: only then is it known who is
  // officially enrolled). Made by the demo registrar at the main campus, with the counts and the
  // fingerprint of the file each would have given: last term's list for the evaluation, this term's
  // trial file for the evaluation office, and a first run with everyone enrolled. demo: true, so the
  // log keeps them apart and removeEvaluationDemo takes them out.
  ctx.addEvaluationExportsDemo = () => {
    const d = data();
    const reg = d.users.find((u) => u.demo && u.role === 'registrar' && u.username.startsWith('registrar.demo'));
    const past = d.terms.find((x) => x.demo && x.demoKey === 'past');
    const current = d.terms.find((x) => x.demo && x.demoKey === 'current');
    const campus = d.campuses[0];
    const ftees = d.evaluationProfiles.find((p) => p.demo && p.name === 'FTEES (draft)');
    if (!reg || !past || !current || !campus || !ftees) return;
    const today = ctx.today();
    const standard = (layout) => DEFAULT_COLUMNS[layout].map((key) => ({ key, header: BY_KEY.get(key).header }));
    for (const [term, daysAgo, time, layout, format, profile, officialOnly, purpose, recipient] of [
      [past, 95, '02:15', 'pairs', 'csv', ftees, true, 'Faculty evaluation, end of the 2nd semester: who evaluates whom, to load into FTEES', 'FTEES office, the evaluation coordinator'],
      [current, 6, '06:40', 'sections', 'json', null, true, 'Trial file, so the FTEES office can check the format before the midterm evaluation', 'FTEES office, the system administrator'],
      [current, 2, '01:05', 'pairs', 'csv', ftees, false, 'Midterm evaluation, first count: everyone enrolled, so the FTEES office can prepare enough forms', 'FTEES office, the evaluation coordinator'],
    ]) {
      const columns = profile ? profile.columns : standard(layout);
      const out = build(campus.id, term.id, { layout, columns, officialOnly });
      if (!out.rows.length) continue;
      const file = fileOf(out, format);
      d.evaluationExports.push({
        id: randomUUID(), demo: true, campusId: campus.id, termId: term.id, termName: term.name, at: `${addDays(today, -daysAgo)}T${time}:00.000Z`, by: reg.name, byId: reg.id,
        purpose, recipient, format, layout, profile: profile?.name || '', columns: out.headers, officialOnly, rows: out.rows.length, counts: out.counts,
        fileName: `faculty-evaluation-${term.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()}.${file.ext}`,
        sha256: createHash('sha256').update(file.content).digest('hex'),
      });
    }
    d.evaluationExports.sort((a, b) => a.at.localeCompare(b.at)); // the log lists the latest 20, newest first
  };
}

// The demo: a profile laid out as a guess at FTEES's columns, until its format is known.
export function addEvaluationDemo(data) {
  if (data.evaluationProfiles.some((p) => p.name === 'FTEES (draft)')) return;
  data.evaluationProfiles.push({
    id: randomUUID(), demo: true, name: 'FTEES (draft)', layout: 'pairs', format: 'csv', officialOnly: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), updatedBy: 'Rosa Villanueva',
    columns: [{ key: 'termName', header: 'SEMESTER' }, { key: 'subjectCode', header: 'SUBJ_CODE' }, { key: 'section', header: 'SECTION' }, { key: 'teacherEmployeeNo', header: 'FACULTY_ID' }, { key: 'teacherName', header: 'FACULTY_NAME' }, { key: 'evaluatorToken', header: 'EVALUATOR_ID' }],
  });
}
export function removeEvaluationDemo(data) {
  data.evaluationProfiles = (data.evaluationProfiles || []).filter((p) => !p.demo);
  data.evaluationExports = (data.evaluationExports || []).filter((x) => !x.demo); // the demo's log of exports (ctx.addEvaluationExportsDemo)
}

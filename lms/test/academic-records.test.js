// ATLAS Academic, the registrar's records beyond the grade sheets: the graduation record and its
// remark on the TOR (maker-checker, wording from the template only), old records (import with a
// preview, approval by a second person, counting only once approved, reversing), and basic
// education records with the SF10 (a module that is off by default; DepEd rounding).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup, seed } from './support.js';
import { renderRemark, remarkProblems, honorsSuggestion, legacyGrade, parseLegacyCsv, LEGACY_MAX_BYTES, DEFAULT_GRADUATION } from '../shared/academic-records.js';
import { average, areaResult, summarize, descriptor, checkQuarterGrade } from '../shared/basic-ed.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

// A school with a registrar, a second registrar and a dean; a posted curriculum of PROG1 and MATH
// (first term) and PROG2 (needs PROG1; second term); stud1 on it, with the student number 2019-0001.
async function school(env) {
  const s = await seed(env);
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  for (const [role, username, name] of [['registrar', 'reg', 'Rita Registrar'], ['registrar', 'reg2', 'Rey Records'], ['dean', 'dean', 'Dan Dean']]) {
    await s.admin.post('/api/admin/users', { role, username, name, password: PW, mustChangePassword: false });
  }
  const [reg, reg2, dean] = [await signIn('reg'), await signIn('reg2'), await signIn('dean')];
  let cur = await dean.post('/api/academic/curricula', { programId: s.program.id, series: '2019', years: 1 });
  cur = await dean.put(`/api/academic/curricula/${cur.id}`, { terms: [{ year: 1, term: '1', courseIds: [s.courses.prog1.id, s.courses.math.id] }, { year: 1, term: '2', courseIds: [s.courses.prog2.id] }] });
  await dean.post(`/api/academic/curricula/${cur.id}/post`);
  const d = env.db.data;
  const st = d.users.find((u) => u.id === s.students.s1.id);
  st.studentNo = '2019-0001';
  d.users.find((u) => u.id === s.students.s2.id).studentNo = '2019-0002';
  await reg.put(`/api/academic/students/${st.id}`, { curriculumId: cur.id, lastName: 'Reyes', firstName: 'Carlo', sex: 'Male' });
  const csv = (rows) => `student_no,term,subject_code,subject_title,units,grade\n${rows.map((r) => r.join(',')).join('\n')}\n`;
  const torOf = async (who, studentId) => (await who.post('/api/academic/documents', { studentId, type: 'tor', reason: 'Registrar\'s file copy' })).payload;
  return { ...s, env, reg, reg2, dean, signIn, cur, sid: st.id, csv, torOf };
}
const FULL = [
  ['2019-0001', 'First Semester 2019-2020', 'PROG1', 'Programming 1', 3, '1.25'],
  ['2019-0001', 'First Semester 2019-2020', 'MATH', 'Mathematics', 3, '1.5'],
  ['2019-0001', 'Second Semester 2019-2020', 'PROG2', 'Programming 2', 3, '1.25'],
];
// An approved batch of old records (prepared by the registrar, approved by the dean).
async function approved(f, rows, extra = {}) {
  const b = await f.reg.post('/api/academic/legacy/batches', { fileName: 'old.csv', content: f.csv(rows), note: 'Registrar\'s ledger 2019-2020', ...extra });
  return f.dean.post(`/api/academic/legacy/batches/${b.id}/approve`);
}

test('graduation: recorded by the registrar, confirmed by a second person, and only then on the TOR, in the template\'s wording', async () => {
  const f = await school(setup());
  const body = { studentId: f.sid, date: '2026-03-28', honors: 'Magna Cum Laude', authorityNo: '14, s. 2026', authorityDate: '2026-03-20', remark: 'Free text nobody approved' };
  // Not before the curriculum is complete on the record.
  await assert.rejects(f.reg.post('/api/academic/graduations', body), /still has 3 subjects/);
  await approved(f, FULL);
  const hint = await f.reg.get(`/api/academic/graduations/suggest/${f.sid}`);
  assert.equal(hint.complete, true);
  assert.equal(hint.honors.label, 'Magna Cum Laude', 'GWA 1.3333, lowest 1.50');
  // Honors other than the rules give need a reason; honors the school does not have are refused.
  await assert.rejects(f.reg.post('/api/academic/graduations', { ...body, honors: 'Summa Cum Laude' }), /give the reason/);
  await assert.rejects(f.reg.post('/api/academic/graduations', { ...body, honors: 'Best in Everything' }), /not one of the school's honors/);
  await assert.rejects(f.dean.post('/api/academic/graduations', body), status(403)); // recording is the registrar's
  const g = await f.reg.post('/api/academic/graduations', body);
  assert.equal(g.status, 'recorded');
  await assert.rejects(f.reg.post('/api/academic/graduations', body), /already has a graduation record/);
  // Not on the TOR before it is confirmed.
  assert.deepEqual((await f.torOf(f.reg, f.sid)).graduation, []);
  // The second person: not the one who recorded it, and never an administrator.
  await assert.rejects(f.reg.post(`/api/academic/graduations/${g.id}/confirm`), (e) => e.status === 403 && /Someone other than/.test(e.message));
  await assert.rejects(f.admin.post(`/api/academic/graduations/${g.id}/confirm`), (e) => e.status === 403 && /cannot be the second person/.test(e.message));
  const stud = await f.login('stud1');
  await assert.rejects(stud.post(`/api/academic/graduations/${g.id}/confirm`), status(403));
  const ok = await f.dean.post(`/api/academic/graduations/${g.id}/confirm`);
  assert.equal(ok.status, 'confirmed');
  const WORDING = 'Graduated with the degree of General Program, Magna Cum Laude, on March 28, 2026, as per Board of Regents Resolution No. 14, s. 2026 dated March 20, 2026.';
  assert.equal(ok.remark, WORDING);
  const tor = await f.torOf(f.reg, f.sid);
  assert.deepEqual(tor.graduation, [WORDING], 'only the template\'s wording: the free text sent with the record is nowhere');
  assert.ok(!JSON.stringify(tor).includes('Free text'));
  // Confirmed: no edit, only a correction with a reason, decided by a second person.
  await assert.rejects(f.reg.put(`/api/academic/graduations/${g.id}`, { ...body, authorityNo: '15' }), /only by a correction/);
  await assert.rejects(f.reg.post(`/api/academic/graduations/${g.id}/corrections`, { authorityNo: '15, s. 2026' }), /Give the reason/);
  await assert.rejects(f.reg.post(`/api/academic/graduations/${g.id}/corrections`, { reason: 'Nothing really' }), /Nothing is changed/);
  await f.reg.post(`/api/academic/graduations/${g.id}/corrections`, { authorityNo: '15, s. 2026', reason: 'The resolution number was mistyped.' });
  assert.deepEqual((await f.torOf(f.reg, f.sid)).graduation, [WORDING], 'the TOR keeps the confirmed record while a correction waits');
  await assert.rejects(f.reg.post(`/api/academic/graduations/${g.id}/corrections/approve`), status(403));
  const fixed = await f.reg2.post(`/api/academic/graduations/${g.id}/corrections/approve`); // another registrar may be the second person
  assert.match(fixed.remark, /Resolution No\. 15, s\. 2026/);
  assert.equal(fixed.history.length, 1);
  assert.equal(fixed.history[0].from.authorityNo, '14, s. 2026');
  assert.deepEqual((await f.torOf(f.reg, f.sid)).graduation, [fixed.remark]);
  // The wording is a setting, checked; a confirmed record keeps the wording it was confirmed with.
  await assert.rejects(f.reg.put('/api/academic/settings', { graduation: { remark: 'Graduated {when}' } }), /not a value ATLAS can fill in/);
  await assert.rejects(f.reg.put('/api/academic/settings', { graduation: { remark: 'Graduated on {date}' } }), /must have \{degree\}/);
  await f.reg.put('/api/academic/settings', { graduation: { remark: 'Conferred {degree} on {date}.' } });
  assert.deepEqual((await f.torOf(f.reg, f.sid)).graduation, [fixed.remark]);
  // Everything is in the student's history.
  const history = (await f.reg.get(`/api/academic/students/${f.sid}`)).history.map((a) => a.action).join('\n');
  for (const what of [/Recorded graduation/, /Confirmed the graduation record/, /Asked to correct the confirmed graduation record/, /Approved the correction/]) assert.match(history, what);
});

test('graduation: returned, edited and confirmed; a date still to come waits; a confirmed record is cancelled only through a second person', async () => {
  const f = await school(setup({ today: '2026-03-01' }));
  await approved(f, FULL);
  const g = await f.reg.post('/api/academic/graduations', { studentId: f.sid, date: '2026-03-28', honors: 'Magna Cum Laude' });
  await assert.rejects(f.dean.post(`/api/academic/graduations/${g.id}/confirm`), /has not come yet/);
  const back = await f.dean.post(`/api/academic/graduations/${g.id}/return`, { reason: 'The date is the 14th.' });
  assert.equal(back.status, 'returned');
  await assert.rejects(f.dean.post(`/api/academic/graduations/${g.id}/confirm`), /not waiting for confirmation/);
  await f.reg.put(`/api/academic/graduations/${g.id}`, { date: '2026-02-14', honors: 'Magna Cum Laude' });
  await assert.rejects(f.dean.post(`/api/academic/graduations/${g.id}/confirm`), /has no number/); // the default wording cites the authority
  await f.reg.put(`/api/academic/graduations/${g.id}`, { date: '2026-02-14', honors: 'Magna Cum Laude', authorityNo: '3, s. 2026' });
  const ok = await f.dean.post(`/api/academic/graduations/${g.id}/confirm`);
  assert.equal(ok.remark, 'Graduated with the degree of General Program, Magna Cum Laude, on February 14, 2026, as per Board of Regents Resolution No. 3, s. 2026.');
  await assert.rejects(f.reg.post(`/api/academic/graduations/${g.id}/withdraw`, { reason: 'Recorded for the wrong student' }), /cancelled by a correction/);
  await f.reg.post(`/api/academic/graduations/${g.id}/corrections`, { cancel: true, reason: 'Recorded for the wrong student.' });
  const gone = await f.dean.post(`/api/academic/graduations/${g.id}/corrections/approve`);
  assert.equal(gone.status, 'cancelled');
  assert.deepEqual((await f.torOf(f.reg, f.sid)).graduation, []);
  assert.equal(f.env.db.data.graduations.length, 1, 'kept, cancelled: never deleted');
});

test('graduation wording and honors: the template\'s optional parts, and the rules', () => {
  const v = { degree: 'BS Agriculture', date: 'March 28, 2026', authority: 'Board of Regents Resolution No.', number: '14' };
  assert.equal(renderRemark(DEFAULT_GRADUATION.remark, v), 'Graduated with the degree of BS Agriculture on March 28, 2026, as per Board of Regents Resolution No. 14.');
  assert.equal(renderRemark(DEFAULT_GRADUATION.remark, { ...v, major: 'Agronomy', honors: 'Cum Laude', number: '' }), 'Graduated with the degree of BS Agriculture, major in Agronomy, Cum Laude, on March 28, 2026.');
  assert.deepEqual(remarkProblems(DEFAULT_GRADUATION.remark), []);
  assert.match(remarkProblems('{degree} [on {date}')[0], /not closed/);
  const rec = (grade, extra = {}) => ({ grade, units: 3, remark: 'passed', courseCode: 'X', ...extra });
  assert.equal(honorsSuggestion([rec(1.0), rec(1.25)]).label, 'Summa Cum Laude');
  assert.equal(honorsSuggestion([rec(1.0), rec(2.0)]).label, 'Cum Laude', 'GWA 1.5 misses Magna (1.45)');
  assert.equal(honorsSuggestion([rec(1.0), rec(2.75)]).label, '', 'a grade worse than the rule allows');
  assert.equal(honorsSuggestion([rec(1.0), rec(null, { remark: 'inc' })]).label, '', 'an INC rules honors out');
});

test('old records: the preview says which rows are fine and why the others are not; bad rows never get in', async () => {
  const f = await school(setup());
  const rows = [
    ...FULL.slice(0, 2),
    ['2019-0001', 'First Semester 2019-2020', 'prog 1', 'Programming 1', 3, '2.0'], // the same subject and term again
    ['2019-9999', 'First Semester 2019-2020', 'MATH', 'Mathematics', 3, '2.0'], // nobody has this number
    ['2019-0002', 'First Semester 2019-2020', 'MATH', 'Mathematics', 3, 'NPE'], // not a grade
    ['2019-0002', 'First Semester 2019-2020', 'PROG1', 'Programming 1', 3, '7'], // off the scale
    ['2019-0002', '', 'ART', 'Art', 2, '2.0'], // no term
    ['2019-0002', 'First Semester 2019-2020', 'OLD 9', '', 3, '2.0'], // not in the catalog, and no title
    ['2019-0002', 'First Semester 2019-2020', 'HIST 1', 'Philippine History', 'x', '2.0'], // units
    ['2019-0002', 'First Semester 2019-2020', 'ENGL 1', 'Communication Arts', 3, 'inc'],
  ];
  const p = await f.reg.post('/api/academic/legacy/preview', { fileName: 'old.csv', content: f.csv(rows) });
  assert.equal(p.total, 10);
  assert.equal(p.ok, 3);
  assert.deepEqual(p.errors.map((e) => e.row), [4, 5, 6, 7, 8, 9, 10]);
  const why = p.errors.map((e) => e.why).join('\n');
  for (const w of [/in this file twice/, /No student at this campus has the number 2019-9999/, /"NPE" is not a grade/, /not between 1\.00 and 5\.00/, /term is empty/, /not in the catalog and the row has no subject title/, /Units "x"/]) assert.match(why, w);
  assert.deepEqual(p.unmapped.map((u) => u.code), ['ENGL 1']);
  assert.match(p.checksum, /^[0-9a-f]{64}$/);
  assert.equal(f.env.db.data.legacyBatches.length, 0, 'a preview saves nothing');
  // With errors, the batch is refused unless the rows with errors are left out on purpose; it always says where they come from.
  await assert.rejects(f.reg.post('/api/academic/legacy/batches', { content: f.csv(rows), note: 'Ledger 2019' }), /7 rows have an error \(row 4/);
  await assert.rejects(f.reg.post('/api/academic/legacy/batches', { content: f.csv(rows), skipErrors: true }), /Say where these grades come from/);
  const b = await f.reg.post('/api/academic/legacy/batches', { fileName: '../old:records.csv', content: f.csv(rows), note: 'Ledger 2019', skipErrors: true });
  assert.equal(b.status, 'pending');
  assert.equal(b.fileName, '.._old_records.csv');
  assert.equal(b.rows.length, 3);
  assert.equal(b.skippedCount, 7);
  assert.deepEqual(b.counts, { rows: 3, students: 2, terms: 1, byCampus: b.counts.byCampus });
  assert.equal(b.checksum, p.checksum);
  // Limits and files ATLAS cannot read.
  await assert.rejects(f.reg.post('/api/academic/legacy/preview', { content: `student_no,term,subject_code,units,grade\n${'x'.repeat(LEGACY_MAX_BYTES)}` }), /larger than 1 MB/);
  await assert.rejects(f.reg.post('/api/academic/legacy/preview', { content: 'name,grade\nCarlo,1.5\n' }), /Missing: student_no, term, subject_code, units/);
  await assert.rejects(f.reg.post('/api/academic/legacy/preview', { content: 'student_no,term,subject_code,units,grade\n' }), /no rows/);
  await assert.rejects(f.reg.post('/api/academic/legacy/preview', { content: 'student_no,term,subject_code,units,grade\n"2019-0001,First' }), /never closed/);
  await assert.rejects(f.dean.post('/api/academic/legacy/preview', { content: f.csv(FULL) }), status(403)); // preparing is the registrar's
  const stud = await f.login('stud1');
  await assert.rejects(stud.get('/api/academic/legacy/batches'), status(403));
  assert.deepEqual(legacyGrade('1,75'), { grade: 1.75, remark: 'passed', passed: true });
  assert.deepEqual(legacyGrade('5.0'), { grade: 5, remark: 'failed', passed: false });
  assert.deepEqual(legacyGrade('drp'), { grade: null, remark: 'dropped', passed: false });
  assert.match(parseLegacyCsv('Student No.;Semester;Course Code;Credit;Final Grade\n1;A;B;3;1.0\n').rows[0].code, /^B$/); // Excel's headings and separators
});

test('old records: count only once a second person approves; then on the record, the evaluation, the prerequisites and the TOR', async () => {
  const f = await school(setup());
  const stud = await f.login('stud1');
  const b = await f.reg.post('/api/academic/legacy/batches', { fileName: 'old.csv', content: f.csv(FULL.slice(0, 2)), note: 'Registrar\'s ledger 2019-2020' });
  // Waiting: nothing on the record, PROG2's prerequisite is not met.
  let rec = await f.reg.get(`/api/academic/students/${f.sid}`);
  assert.equal(rec.terms.length, 0);
  assert.equal(rec.evaluation.totals.earned, 0);
  assert.equal(f.env.db.data.academicRecords.length, 0);
  await assert.rejects(stud.post('/api/enrollment', { sectionId: f.sections.prog2.id }), /PROG1/);
  // The second person: not the preparer, not an administrator, not a student.
  await assert.rejects(f.reg.post(`/api/academic/legacy/batches/${b.id}/approve`), (e) => e.status === 403 && /Someone other than/.test(e.message));
  await assert.rejects(f.admin.post(`/api/academic/legacy/batches/${b.id}/approve`), (e) => e.status === 403 && /cannot be the second person/.test(e.message));
  await assert.rejects(stud.post(`/api/academic/legacy/batches/${b.id}/approve`), status(403));
  // The same grades cannot be prepared twice while they wait.
  assert.match((await f.reg2.post('/api/academic/legacy/preview', { content: f.csv(FULL.slice(0, 1)) })).errors[0].why, /already in a batch waiting for approval/);
  const ok = await f.dean.post(`/api/academic/legacy/batches/${b.id}/approve`);
  assert.equal(ok.status, 'approved');
  assert.equal(ok.recordIds.length, 2);
  await assert.rejects(f.dean.post(`/api/academic/legacy/batches/${b.id}/approve`), /already decided/);
  // On the record as old records, under the term names as given.
  rec = await f.reg.get(`/api/academic/students/${f.sid}`);
  assert.deepEqual(rec.terms.map((t) => t.termName), ['First Semester 2019-2020']);
  assert.ok(rec.terms[0].records.every((r) => r.source === 'legacy' && r.batchNo === ok.no));
  assert.equal(rec.evaluation.totals.earned, 6);
  assert.equal(rec.evaluation.gwa, 1.375);
  assert.deepEqual(rec.evaluation.allowed.map((s) => s.code), ['PROG2'], 'the prerequisite PROG1 is met by the old record');
  assert.equal((await stud.post('/api/enrollment', { sectionId: f.sections.prog2.id })).status, 'pending');
  const tor = await f.torOf(f.reg, f.sid);
  assert.equal(tor.terms[0].legacy, true);
  assert.deepEqual(tor.terms[0].records.map((r) => [r.courseCode, r.grade, r.legacy]), [['MATH', 1.5, true], ['PROG1', 1.25, true]]);
  // Already on the record: refused the second time.
  assert.match((await f.reg.post('/api/academic/legacy/preview', { content: f.csv(FULL.slice(0, 1)) })).errors[0].why, /already on this student's record/);
  // A transcript was issued from it: the batch is no longer reversed; each grade is corrected with a second person.
  await assert.rejects(f.reg.post(`/api/academic/legacy/batches/${b.id}/reverse`, { reason: 'Wrong ledger' }), (e) => e.status === 409 && /can no longer be reversed/.test(e.message));
  const math = rec.terms[0].records.find((r) => r.courseCode === 'MATH');
  await assert.rejects(f.reg.post(`/api/academic/records/${math.id}/changes`, { grade: 9, reason: 'Misread' }), /corrected grade/);
  const change = await f.reg.post(`/api/academic/records/${math.id}/changes`, { grade: 1.75, reason: 'The ledger says 1.75.' });
  await assert.rejects(f.reg.post(`/api/academic/changes/${change.id}/approve`), status(403));
  await f.dean.post(`/api/academic/changes/${change.id}/approve`);
  rec = await f.reg.get(`/api/academic/students/${f.sid}`);
  assert.equal(rec.terms[0].records.find((r) => r.courseCode === 'MATH').grade, 1.75);
  assert.equal(rec.terms[0].records.find((r) => r.courseCode === 'MATH').source, 'legacy');
});

test('old records: subjects not in the catalog are matched by the registrar; an approved batch is reversed whole, with a reason', async () => {
  const f = await school(setup());
  const rows = [['2019-0001', '1st Sem 2018-2019', 'CS 11', 'Intro to Programming', 3, '2.0'], ['2019-0001', '1st Sem 2018-2019', 'HUM 1', 'Art Appreciation', 3, 'P'], ['2019-0001', '1st Sem 2018-2019', 'PE 1', 'Physical Fitness', 2, 'DRP']];
  const b = await f.reg.post('/api/academic/legacy/batches', { fileName: 'old.csv', content: f.csv(rows), note: 'Transcript ledger, 2018' });
  assert.deepEqual(b.unmapped.map((u) => u.code), ['CS 11', 'HUM 1', 'PE 1']);
  await assert.rejects(f.reg.put(`/api/academic/legacy/batches/${b.id}/mapping`, { mapping: { 'CS 11': 'nothing' } }), /not found in the catalog/);
  // The second registrar matches CS 11 to PROG1: both registrars have now prepared it, so neither approves.
  const mapped = await f.reg2.put(`/api/academic/legacy/batches/${b.id}/mapping`, { mapping: { 'CS 11': f.courses.prog1.id } });
  assert.notEqual(mapped.checksum, b.checksum);
  assert.deepEqual(mapped.unmapped.map((u) => u.code), ['HUM 1', 'PE 1']);
  await assert.rejects(f.reg2.post(`/api/academic/legacy/batches/${b.id}/approve`), status(403));
  await assert.rejects(f.reg.post(`/api/academic/legacy/batches/${b.id}/approve`), status(403));
  // Changed outside ATLAS: the checksum catches it.
  const stored = f.env.db.data.legacyBatches[0];
  stored.rows[0].grade = 1.0;
  await assert.rejects(f.dean.post(`/api/academic/legacy/batches/${b.id}/approve`), (e) => e.status === 409 && /no longer matches its checksum/.test(e.message));
  stored.rows[0].grade = 2.0;
  await f.dean.post(`/api/academic/legacy/batches/${b.id}/approve`);
  let rec = await f.reg.get(`/api/academic/students/${f.sid}`);
  const subj = rec.evaluation.blocks[0].subjects.find((s) => s.code === 'PROG1');
  assert.equal(subj.status, 'passed', 'CS 11 counts as PROG1');
  assert.equal(rec.terms[0].records.find((r) => r.courseCode === 'CS 11').courseTitle, 'Intro to Programming', 'printed as the old record names it');
  assert.deepEqual(rec.evaluation.others.map((r) => r.courseCode).sort(), ['HUM 1', 'PE 1'], 'kept on the record, outside the evaluation');
  assert.equal(rec.terms[0].units, 6, 'the dropped subject earns no units');
  // Reversed whole, with a reason; the batch and its log stay.
  await assert.rejects(f.dean.post(`/api/academic/legacy/batches/${b.id}/reverse`, { reason: 'Wrong student' }), status(403));
  await assert.rejects(f.reg.post(`/api/academic/legacy/batches/${b.id}/reverse`, {}), /Give the reason/);
  const rev = await f.reg.post(`/api/academic/legacy/batches/${b.id}/reverse`, { reason: 'These are another student\'s grades.' });
  assert.equal(rev.status, 'reversed');
  assert.equal(rev.rows.length, 3);
  assert.deepEqual(rev.log.map((l) => l.action.split(':')[0]), ['Prepared', 'Matched subjects', 'Approved', 'Reversed']);
  rec = await f.reg.get(`/api/academic/students/${f.sid}`);
  assert.equal(rec.terms.length, 0);
  assert.match(rec.history[0].action, /reversed \(These are another student's grades\.\)/);
  await assert.rejects(f.reg.post(`/api/academic/legacy/batches/${b.id}/reverse`, { reason: 'Again, please' }), /Only an approved batch/);
});

test('old records typed from a paper record for one student go through the same approval', async () => {
  const f = await school(setup());
  const rows = [{ termName: 'Summer 2019', code: 'MATH', title: '', units: '3', grade: '2.25' }, { termName: 'Summer 2019', code: 'PROG1', title: '', units: '3', grade: '9' }];
  assert.equal((await f.reg.post('/api/academic/legacy/preview', { studentId: f.sid, rows })).errorCount, 1);
  await assert.rejects(f.reg.post('/api/academic/legacy/batches', { studentId: f.sid, rows, note: 'Paper TOR, 2019', skipErrors: true }), /One row has an error \(row 2/); // typed rows are corrected, never skipped
  rows[1].grade = '3.0';
  const b = await f.reg.post('/api/academic/legacy/batches', { studentId: f.sid, rows, note: 'Paper TOR, 2019' });
  assert.equal(b.kind, 'typed');
  assert.equal(b.rows[0].title, 'Mathematics', 'the catalog\'s title when none is typed');
  assert.equal((await f.reg.get(`/api/academic/students/${f.sid}`)).terms.length, 0);
  await f.reg2.post(`/api/academic/legacy/batches/${b.id}/approve`);
  assert.equal((await f.reg.get(`/api/academic/students/${f.sid}`)).evaluation.totals.earned, 6);
  const rejected = await f.reg.post('/api/academic/legacy/batches', { studentId: f.sid, rows: [{ termName: 'Summer 2019', code: 'ART', units: 2, grade: '1.5' }], note: 'Paper TOR, 2019' });
  await assert.rejects(f.dean.post(`/api/academic/legacy/batches/${rejected.id}/reject`, {}), /Say why/);
  assert.equal((await f.dean.post(`/api/academic/legacy/batches/${rejected.id}/reject`, { reason: 'Not on the paper record.' })).status, 'rejected');
  assert.equal(f.env.db.data.academicRecords.length, 2);
  // The import log: every batch, whatever became of it.
  assert.deepEqual((await f.dean.get('/api/academic/legacy/batches')).map((x) => x.status).sort(), ['approved', 'rejected']);
});

test('DepEd grades: whole numbers, the final grade and the general average rounded, MAPEH from its parts, promotion', () => {
  assert.equal(average([84, 85]), 85, '84.5 rounds up');
  assert.equal(average([84, 84, 85, 84]), 84, '84.25 rounds down');
  assert.equal(average([74, 75, 75, 74]), 75, '74.5 passes');
  assert.equal(average([80, null]), null, 'no final grade until every quarter is in');
  assert.deepEqual(checkQuarterGrade(59), { error: 'A quarterly grade is a whole number from 60 to 100.' });
  assert.deepEqual(checkQuarterGrade(88.5), { error: 'A quarterly grade is a whole number from 60 to 100.' });
  assert.deepEqual([100, 90, 89, 85, 84, 80, 79, 75, 74].map(descriptor), ['Outstanding', 'Outstanding', 'Very Satisfactory', 'Very Satisfactory', 'Satisfactory', 'Satisfactory', 'Fairly Satisfactory', 'Fairly Satisfactory', 'Did Not Meet Expectations']);
  // MAPEH: each quarter is the average of Music, Arts, PE and Health.
  const mapeh = areaResult({ area: 'MAPEH', components: [{ area: 'Music', q: [85, 86, 87, 88] }, { area: 'Arts', q: [90, 90, 90, 90] }, { area: 'PE', q: [80, 81, 82, 83] }, { area: 'Health', q: [88, 88, 88, 89] }] });
  assert.deepEqual(mapeh.q, [86, 86, 87, 88]); // 85.75, 86.25, 86.75, 87.5
  assert.equal(mapeh.final, 87); // 86.75
  const rec = (finals, extra = {}) => ({ gradeLevel: 7, rows: finals.map((g, i) => ({ area: `Area ${i + 1}`, q: [g, g, g, g], ...(extra[i] || {}) })) });
  const a = summarize(rec([90, 85, 88, 92, 86, 91, 89, 87]));
  assert.equal(a.generalAverage, 89); // 708 / 8 = 88.5
  assert.equal(a.descriptor, 'Very Satisfactory');
  assert.equal(a.status, 'promoted');
  assert.equal(summarize(rec([90, 74, 88, 70])).status, 'remedial', 'one or two areas below 75: remedial classes');
  assert.equal(summarize(rec([90, 74, 70, 70])).status, 'retained', 'three or more: retained');
  // Remedial classes: the recomputed final grade is the average of the final grade and the remedial class mark.
  const made = summarize(rec([90, 72, 88], { 1: { remedial: 80 } }));
  assert.equal(made.rows[1].recomputed, 76);
  assert.equal(made.status, 'promoted');
  assert.equal(summarize(rec([90, 70, 88], { 1: { remedial: 76 } })).status, 'retained', '73 after remedial classes');
  assert.equal(summarize(rec([90, 85, null])).status, 'incomplete');
  // Grades 11 and 12: two quarters a semester; any subject below 75 means remedial classes.
  const shs = summarize({ gradeLevel: 11, semester: 1, rows: [{ area: 'Oral Communication', type: 'Core', q: [88, 91] }, { area: 'General Mathematics', type: 'Core', q: [74, 73] }] });
  assert.deepEqual(shs.rows.map((r) => r.final), [90, 74]);
  assert.equal(shs.generalAverage, 82);
  assert.equal(shs.status, 'remedial');
});

test('basic education records: off by default, every route refuses; on, only those with the permission reach the learners', async () => {
  const f = await school(setup());
  const ROUTES = [['get', ''], ['put', '/settings'], ['get', '/learners'], ['post', '/learners'], ['get', '/learners/x'], ['put', '/learners/x'], ['post', '/learners/x/records'], ['put', '/records/x'], ['post', '/records/x/correction/approve'], ['post', '/records/x/finalize'], ['get', '/classes'], ['put', '/classes/grades'], ['get', '/learners/x/sf10']];
  // Every route registered under the module is in the list above.
  assert.equal(fs.readFileSync(new URL('../server/basic-ed.js', import.meta.url), 'utf8').match(/^  be\('/gm).length, ROUTES.length);
  assert.equal(f.env.db.data.basicEdSettings.enabled, false);
  for (const who of [f.reg, f.admin]) for (const [m, p] of ROUTES) await assert.rejects(who[m](`/api/academic/basic-ed${p}`, {}), (e) => e.status === 404 && /switched off/.test(e.message), `${m} ${p}`);
  assert.equal((await f.reg.get('/api/academic/settings')).basicEd, false);
  // Only an administrator switches it.
  await assert.rejects(f.reg.put('/api/admin/basic-ed', { enabled: true }), status(403));
  assert.deepEqual(await f.admin.put('/api/admin/basic-ed', { enabled: true }), { enabled: true, learners: 0 });
  assert.equal((await f.reg.get('/api/academic/settings')).basicEd, true);
  assert.equal((await f.dean.get('/api/academic/settings')).basicEd, false, 'not in the dean\'s menu');
  // Learners are minors: the dean, teachers and students have no way in.
  const teacher = await f.login('teach1');
  const stud = await f.login('stud1');
  for (const who of [f.dean, teacher, stud]) for (const [m, p] of ROUTES) await assert.rejects(who[m](`/api/academic/basic-ed${p}`, {}), status(403), `${m} ${p}`);

  const learner = { lrn: '136512090017', lastName: 'Dela Cruz', firstName: 'Juan', middleName: 'Santos', sex: 'Male', birthDate: '2013-05-02', eligibility: { kind: 'elementary', generalAverage: 91, school: 'Pili Central School', schoolId: '112233' } };
  await assert.rejects(f.reg.post('/api/academic/basic-ed/learners', { ...learner, lrn: '12345' }), /12 digits/);
  await assert.rejects(f.reg.post('/api/academic/basic-ed/learners', { ...learner, birthDate: '2031-01-01' }), /date of birth/);
  const l = await f.reg.post('/api/academic/basic-ed/learners', learner);
  await assert.rejects(f.reg.post('/api/academic/basic-ed/learners', learner), /already a learner/);
  await assert.rejects(f.reg.post(`/api/academic/basic-ed/learners/${l.id}/records`, { gradeLevel: 6, schoolYear: '2025-2026', section: 'Sampaguita' }), /7 to 12/);
  await assert.rejects(f.reg.post(`/api/academic/basic-ed/learners/${l.id}/records`, { gradeLevel: 7, schoolYear: '2025-2027', section: 'Sampaguita' }), /school year as 2025-2026/);
  const r = await f.reg.post(`/api/academic/basic-ed/learners/${l.id}/records`, { gradeLevel: 7, schoolYear: '2025-2026', section: 'Sampaguita', adviser: 'Ana Ramos' });
  assert.equal(r.rows.length, 8, 'the learning areas of Grades 7 to 10');
  assert.equal(r.summary.status, 'incomplete');
  await assert.rejects(f.reg.post(`/api/academic/basic-ed/learners/${l.id}/records`, { gradeLevel: 7, schoolYear: '2025-2026', section: 'Rosal' }), /already has a record/);
  // Grades by class and quarter.
  const cls = await f.reg.get('/api/academic/basic-ed/classes?schoolYear=2025-2026&gradeLevel=7&section=Sampaguita');
  assert.equal(cls.rows.length, 1);
  const plain = cls.areas.filter((a) => !a.components.length).map((a) => a.area);
  const quarter = (n, g) => f.reg.put('/api/academic/basic-ed/classes/grades', { quarter: n, entries: [{ recordId: r.id, grades: { ...Object.fromEntries(plain.map((a) => [a, g])), 'MAPEH / Music': g, 'MAPEH / Arts': g + 1, 'MAPEH / Physical Education': g, 'MAPEH / Health': g + 1 } }] });
  await assert.rejects(quarter(1, 101), /whole number from 60 to 100/);
  await assert.rejects(quarter(5, 90), /Choose the quarter/);
  await assert.rejects(f.reg.post(`/api/academic/basic-ed/records/${r.id}/finalize`), /Not every quarterly grade/);
  for (const [n, g] of [[1, 84], [2, 85], [3, 85], [4, 84]]) await quarter(n, g);
  const done = await f.reg.post(`/api/academic/basic-ed/records/${r.id}/finalize`);
  assert.deepEqual(done.summary.rows.find((x) => x.area === 'English').q, [84, 85, 85, 84]);
  assert.equal(done.summary.rows.find((x) => x.area === 'English').final, 85); // 84.5
  assert.deepEqual(done.summary.rows.find((x) => x.area === 'MAPEH').q, [85, 86, 86, 85]); // 84.5 → 85, 85.5 → 86
  assert.equal(done.summary.generalAverage, 85);
  assert.equal(done.summary.status, 'promoted');
  // Finalized: grades change only by a correction with a reason that a second person approves, and what they were is kept.
  await assert.rejects(quarter(4, 90), /finalized/);
  await assert.rejects(f.reg.put(`/api/academic/basic-ed/records/${r.id}`, { rows: done.rows }), /Give the reason/);
  const asked = await f.reg.put(`/api/academic/basic-ed/records/${r.id}`, { rows: done.rows.map((x) => (x.area === 'English' ? { ...x, q: [84, 85, 85, 90] } : x)), reason: 'Fourth quarter was encoded wrong.' });
  assert.equal(asked.summary.rows.find((x) => x.area === 'English').final, 85, 'nothing changes until someone else approves');
  await assert.rejects(f.reg.post(`/api/academic/basic-ed/records/${r.id}/correction/approve`), status(403));
  const fixed = await f.reg2.post(`/api/academic/basic-ed/records/${r.id}/correction/approve`);
  assert.equal(fixed.summary.rows.find((x) => x.area === 'English').final, 86);
  assert.equal(fixed.history.length, 1);
  // The SF10: every view is in the audit trail, which the dean does not see.
  const before = f.env.db.data.auditLog.length;
  const sf10 = await f.reg.get(`/api/academic/basic-ed/learners/${l.id}/sf10`);
  assert.equal(sf10.form, 'SF10-JHS');
  assert.equal(sf10.records.length, 1);
  assert.equal(sf10.learner.lrn, '136512090017');
  await f.reg.get(`/api/academic/basic-ed/learners/${l.id}/sf10`);
  const views = f.env.db.data.auditLog.slice(before);
  assert.deepEqual(views.map((a) => [a.action, a.by]), Array(2).fill(['Viewed the SF10-JHS of Dela Cruz, Juan Santos (LRN 136512090017)', 'Rita Registrar']));
  assert.ok((await f.reg.get('/api/academic/audit')).some((a) => /Viewed the SF10/.test(a.action)));
  assert.ok(!(await f.dean.get('/api/academic/audit')).some((a) => a.basicEd), 'entries that name a learner stay with those who keep the records');
  assert.ok(!(await f.dean.get('/api/academic/dashboard')).recent.some((a) => a.basicEd));
  // Grades 11 and 12 are by semester, on their own form.
  const shs = await f.reg.post(`/api/academic/basic-ed/learners/${l.id}/records`, { gradeLevel: 11, semester: 1, schoolYear: '2029-2030', section: 'STEM A', trackStrand: 'Academic / STEM', rows: [{ area: 'Oral Communication', type: 'Core', q: [88, 91] }] });
  assert.equal(shs.summary.rows[0].final, 90);
  assert.equal((await f.reg.get(`/api/academic/basic-ed/learners/${l.id}/sf10?form=shs`)).records.length, 1);
  // Switched off again: refused, and nothing is deleted.
  await f.admin.put('/api/admin/basic-ed', { enabled: false });
  await assert.rejects(f.reg.get(`/api/academic/basic-ed/learners/${l.id}/sf10`), status(404));
  assert.equal(f.env.db.data.basicEdLearners.length, 1);
  assert.equal(f.env.db.data.basicEdRecords.length, 2);
});

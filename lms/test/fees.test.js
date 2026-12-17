// Fees and free higher education (server/fees.js, shared/fees.js): fee schedules (matching,
// approval and locking), the assessment arithmetic, free higher education (RA 10931) and
// scholarships in their order, re-assessment, orders of payment paid at the cashier with an official
// receipt, officially enrolled, UniFAST's validation file, the reports, permissions, the Settings
// center, the demo, and the audit entries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import {
  matchSchedule, loadOf, computeLines, applyDeductions, officialBy, fheEvaluate, moneyProblem, fheDefault, DEFAULT_FEE_SETTINGS, mergeFeeSettings,
} from '../shared/fees.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

// A school: one campus with BSIT and BSCS, a term and the next, three subjects (PROG1 has a
// laboratory unit, NSTP1 has a subject fee), the registrar's and the finance offices, a teacher,
// three students enlisted, Finance's fee list and the cashier's O.R. booklet.
async function school() {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const term = await admin.post('/api/admin/terms', { name: 'First Semester 2026-2027', startDate: '2026-08-15', endDate: '2026-12-15', enrollStart: '2026-08-01', enrollEnd: '2026-08-20' });
  const next = await admin.post('/api/admin/terms', { name: 'Second Semester 2026-2027', startDate: '2027-01-10', endDate: '2027-05-15', enrollStart: '2026-12-15', enrollEnd: '2027-01-15' });
  await admin.put('/api/admin/settings', { currentTermId: term.id });
  const bsit = await admin.post('/api/admin/programs', { code: 'BSIT', name: 'BS Information Technology' });
  const bscs = await admin.post('/api/admin/programs', { code: 'BSCS', name: 'BS Computer Science' });
  const prog = await admin.post('/api/admin/courses', { code: 'PROG1', title: 'Programming 1', units: 3 });
  const math = await admin.post('/api/admin/courses', { code: 'MATH1', title: 'Mathematics', units: 3 });
  const nstp = await admin.post('/api/admin/courses', { code: 'NSTP1', title: 'National Service Training', units: 3 });
  await admin.put(`/api/academic/courses/${prog.id}`, { labUnits: 1 });
  const mk = (role, username, extra = {}) => admin.post('/api/admin/users', { role, username, name: extra.name || username, password: PW, mustChangePassword: false, ...extra });
  const registrar = await mk('registrar', 'reg', { name: 'Rita Registrar' });
  const accountant = await mk('accountant', 'acct', { name: 'Andy Accountant' });
  const cashier = await mk('cashier', 'cash', { name: 'Cora Cashier' });
  const dean = await mk('dean', 'dean', { name: 'Dina Dean' });
  const teacher = await mk('teacher', 'teach', { name: 'Toni Teacher' });
  const s1 = await mk('student', 'stud1', { name: 'Ana Santos', programId: bsit.id, yearLevel: 1 });
  const s2 = await mk('student', 'stud2', { name: 'Ben Cruz', programId: bscs.id, yearLevel: 2 });
  const s3 = await mk('student', 'stud3', { name: 'Cris Reyes', programId: bsit.id, yearLevel: 1 });
  const sec = (course) => admin.post('/api/admin/sections', { courseId: course.id, termId: term.id, name: 'A', teacherId: teacher.id, capacity: 30, meetings: [] });
  const sections = { prog: await sec(prog), math: await sec(math), nstp: await sec(nstp) };
  for (const st of [s1, s2, s3]) for (const s of Object.values(sections)) await admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: s.id, force: true });
  const login = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const reg = await login('reg');
  const acct = await login('acct');
  const cash = await login('cash');
  const fin = await acct.put('/api/finance/settings', {
    revenueItems: [
      { name: 'Tuition fee', code: '40202010', amount: 0, fund: '05' }, { name: 'Laboratory fee', code: '40202010', amount: 0, fund: '05' },
      { name: 'Miscellaneous fees', code: '40202010', amount: 0, fund: '05' }, { name: 'Uniforms and kits', code: '40202160', amount: 0, fund: '05' },
    ],
  });
  const item = (name) => fin.revenueItems.find((r) => r.name === name).id;
  await cash.post('/api/finance/booklets', { from: 1001, to: 1050, fund: '05', collectorId: cashier.id });
  for (const st of [s1, s2, s3]) await reg.put(`/api/academic/students/${st.id}`, { citizenship: 'Filipino' });
  const lines = () => [
    { kind: 'tuition', label: 'Tuition', amount: 200, itemId: item('Tuition fee') },
    { kind: 'lab', label: 'Laboratory fee', amount: 300, itemId: item('Laboratory fee') },
    { kind: 'misc', label: 'Library fee', amount: 250, itemId: item('Miscellaneous fees') },
    { kind: 'other', label: 'Student insurance', amount: 75.5, itemId: item('Miscellaneous fees') },
    { kind: 'subject', label: 'NSTP kit', amount: 150, itemId: item('Uniforms and kits'), courseId: nstp.id },
  ];
  // A schedule for all programs and year levels, approved.
  const approved = async (extra = {}) => {
    const s = await reg.post('/api/fees/schedules', { termId: term.id, lines: lines(), ...extra });
    await reg.post(`/api/fees/schedules/${s.id}/submit`);
    return acct.post(`/api/fees/schedules/${s.id}/approve`);
  };
  return { env, admin, term, next, bsit, bscs, courses: { prog, math, nstp }, sections, users: { registrar, accountant, cashier, dean, teacher, s1, s2, s3 }, login, reg, acct, cash, item, lines, approved, mk };
}

// ----- The rules, without a server -----
test('fee rules: the most specific approved schedule, units × rates, fixed and subject fees, centavos', () => {
  const s = (id, extra) => ({ id, status: 'approved', termId: 't', campusId: 'c', lines: [], ...extra });
  const list = [s('all'), s('prog', { programId: 'P' }), s('year', { yearLevel: 2 }), s('both', { programId: 'P', yearLevel: 2 }), s('draft', { programId: 'P', yearLevel: 2, status: 'draft' }), s('other', { termId: 'x' })];
  assert.equal(matchSchedule(list, { termId: 't', campusId: 'c', programId: 'P', yearLevel: 2 }).id, 'both');
  assert.equal(matchSchedule(list, { termId: 't', campusId: 'c', programId: 'P', yearLevel: 1 }).id, 'prog', 'a program beats a year level');
  assert.equal(matchSchedule(list, { termId: 't', campusId: 'c', programId: 'Q', yearLevel: 2 }).id, 'year');
  assert.equal(matchSchedule(list, { termId: 't', campusId: 'c', programId: 'Q', yearLevel: 1 }).id, 'all');
  assert.equal(matchSchedule(list, { termId: 't', campusId: 'other', programId: 'P', yearLevel: 2 }), null, 'another campus');
  assert.equal(matchSchedule(list.filter((x) => x.status !== 'approved'), { termId: 't', campusId: 'c', programId: 'P', yearLevel: 2 }), null, 'drafts are never used');

  const load = loadOf([{ courseId: 'a', code: 'A', units: 3, labUnits: 1 }, { courseId: 'b', code: 'B', units: 3, labUnits: 0 }, { courseId: 'c', code: 'C', units: 2, labUnits: 2 }]);
  assert.deepEqual([load.units, load.lecUnits, load.labUnits, load.labSubjects], [8, 5, 3, 2]);
  const sched = { lines: [
    { id: '1', kind: 'tuition', label: 'Tuition', amount: 123.45, fhe: true },
    { id: '2', kind: 'lab', label: 'Lab', amount: 300, fhe: true },
    { id: '3', kind: 'misc', label: 'Library', amount: 250.1, fhe: true },
    { id: '4', kind: 'subject', label: 'Kit', amount: 150, courseId: 'b', fhe: false },
    { id: '5', kind: 'subject', label: 'Not taken', amount: 99, courseId: 'z', fhe: false },
  ] };
  const byUnit = computeLines(sched, load, 'unit');
  assert.deepEqual(byUnit.map((l) => [l.label, l.amount]), [['Tuition', 617.25], ['Lab', 900], ['Library', 250.1], ['Kit', 150]], 'a subject not taken is left out');
  assert.equal(computeLines(sched, load, 'subject').find((l) => l.kind === 'lab').amount, 600, 'per subject with a laboratory');
  assert.equal(computeLines({ lines: [{ kind: 'tuition', amount: 0.1, label: 'T' }] }, loadOf([{ units: 3 }])).at(0).amount, 0.3, 'rounded to centavos');

  assert.equal(moneyProblem(-1), 'The amount cannot be negative.');
  assert.match(moneyProblem(1.005), /2 decimals/);
  assert.match(moneyProblem(2000000), /more than/);
  assert.match(moneyProblem('abc'), /number/);
  assert.equal(moneyProblem('12.50'), null);
  assert.deepEqual(['tuition', 'lab', 'subject'].map((k) => fheDefault(k)), [true, true, false]);
  assert.deepEqual(['Library fee', 'Student insurance', 'Medical and dental', 'School ID'].map((l) => fheDefault('misc', l)), [true, false, true, true]);
});

test('deductions: free higher education first, then each grant in order, never below zero', () => {
  const lines = [
    { kind: 'tuition', label: 'Tuition', amount: 1000, fhe: true },
    { kind: 'misc', label: 'Library', amount: 200, fhe: true },
    { kind: 'other', label: 'Insurance', amount: 100, fhe: false },
    { kind: 'subject', label: 'Kit', amount: 150, fhe: false },
  ];
  const none = applyDeductions(lines, { fhe: false });
  assert.deepEqual([none.gross, none.fhe, none.net], [1450, 0, 1450]);
  const fhe = applyDeductions(lines, { fhe: true });
  assert.deepEqual([fhe.gross, fhe.fhe, fhe.net], [1450, 1200, 250]);
  // A percentage of what is left of the lines it covers; then an amount spread over the lines in order.
  const both = applyDeductions(lines, { fhe: true, grants: [{ id: 'g1', label: 'TES', mode: 'percent', value: 50, covers: ['other'] }, { id: 'g2', label: 'LGU', mode: 'amount', value: 120, covers: [] }] });
  assert.deepEqual(both.grants.map((g) => g.amount), [50, 120]);
  assert.equal(both.net, 80);
  assert.equal(both.lines.find((l) => l.label === 'Insurance').net, 0, 'the amount took the rest of the insurance first');
  assert.equal(both.lines.find((l) => l.label === 'Kit').net, 80);
  // Never below zero: a grant larger than what is left takes only what is left.
  const big = applyDeductions(lines, { fhe: true, grants: [{ id: 'g', label: 'Big', mode: 'amount', value: 99999, covers: [] }] });
  assert.deepEqual([big.grants[0].amount, big.net], [250, 0]);
  const pct = applyDeductions([{ kind: 'other', label: 'X', amount: 33.33, fhe: false }], { grants: [{ id: 'p', mode: 'percent', value: 33.33, covers: [] }] });
  assert.equal(pct.grants[0].amount, 11.11, 'centavos');

  const S = DEFAULT_FEE_SETTINGS;
  assert.equal(officialBy(S, { net: 0, paid: 0 }), 'zero');
  assert.equal(officialBy(S, { net: 100, paid: 99.99 }), null);
  assert.equal(officialBy(S, { net: 100, paid: 100 }), 'paid');
  const dp = { ...S, enrollRule: 'downpayment', downPaymentPercent: 40 };
  assert.equal(officialBy(dp, { net: 100, paid: 40 }), 'downpayment');
  assert.equal(officialBy(dp, { net: 100, paid: 39.99 }), null);
});

test('free higher education rules: each one from what the record says, switched on or off', () => {
  const S = mergeFeeSettings();
  const ok = fheEvaluate(S, { citizenship: 'Filipino', priorDegree: '', semesters: 3, programYears: 4, disqualifications: [] });
  assert.equal(ok.eligible, true);
  assert.deepEqual(ok.rules.map((r) => r.result), ['pass', 'pass', 'pass', 'pass']);
  assert.equal(fheEvaluate(S, { citizenship: '', semesters: 1 }).eligible, null, 'no citizenship on record: the registrar decides');
  assert.equal(fheEvaluate(S, { citizenship: 'Japanese', semesters: 1 }).rules[0].result, 'fail');
  assert.equal(fheEvaluate(S, { citizenship: 'Filipino', priorDegree: 'BS Biology', semesters: 1 }).rules[1].result, 'fail');
  assert.equal(fheEvaluate(S, { citizenship: 'Filipino', semesters: 10, programYears: 4 }).rules[2].result, 'pass', '4 years + 1 = 10 semesters');
  assert.equal(fheEvaluate(S, { citizenship: 'Filipino', semesters: 11, programYears: 4 }).rules[2].result, 'fail');
  assert.equal(fheEvaluate(S, { citizenship: 'Filipino', semesters: 1, disqualifications: ['Opted out'] }).eligible, false);
  const off = mergeFeeSettings({ fhe: { citizen: false, residency: false } });
  assert.deepEqual(fheEvaluate(off, { citizenship: 'Japanese', semesters: 30 }).rules.map((r) => r.id), ['firstDegree', 'notDisqualified']);
});

// ----- Fee schedules -----
test('fee schedules: the registrar prepares and submits, the accountant approves and it is locked; versions, copies and the trail', async () => {
  const s = await school();
  const { reg, acct, cash, login, term, next, item } = s;
  // Amounts are checked on the server.
  await assert.rejects(reg.post('/api/fees/schedules', { termId: term.id, lines: [{ kind: 'tuition', amount: -5, itemId: item('Tuition fee') }] }), /negative/);
  await assert.rejects(reg.post('/api/fees/schedules', { termId: term.id, lines: [{ kind: 'misc', label: 'Library', amount: 10.555 }] }), /2 decimals/);
  await assert.rejects(reg.post('/api/fees/schedules', { termId: term.id, lines: [{ kind: 'tuition', amount: 1e9 }] }), /more than/);
  await assert.rejects(reg.post('/api/fees/schedules', { termId: term.id, lines: [{ kind: 'bogus', amount: 1 }] }), /kind/);
  // A line needs its revenue item before the schedule can be submitted.
  const draft = await reg.post('/api/fees/schedules', { termId: term.id, name: 'Undergraduate', lines: [{ kind: 'misc', label: 'Library fee', amount: 250 }] });
  assert.equal(draft.status, 'draft');
  assert.equal(draft.lines[0].fhe, true, 'a fee the law names is covered by default');
  await assert.rejects(reg.post(`/api/fees/schedules/${draft.id}/submit`), /revenue item/);
  await reg.put(`/api/fees/schedules/${draft.id}`, { lines: s.lines() });
  const submitted = await reg.post(`/api/fees/schedules/${draft.id}/submit`);
  assert.equal(submitted.status, 'submitted');
  await assert.rejects(reg.put(`/api/fees/schedules/${draft.id}`, { lines: [] }), /waiting for approval/);
  // The registrar does not approve; the cashier and teachers do not see schedules; students cannot reach them.
  await assert.rejects(reg.post(`/api/fees/schedules/${draft.id}/approve`), status(403));
  await assert.rejects(cash.get('/api/fees/schedules'), status(403));
  await assert.rejects((await login('teach')).get('/api/fees/schedules'), status(403));
  await assert.rejects((await login('stud1')).get('/api/fees/schedules'), status(403));
  // The accountant sees it waiting (Finance), returns it with a note, then approves the resubmission.
  assert.equal((await acct.get('/api/fees/schedules?status=submitted')).length, 1);
  await assert.rejects(acct.post(`/api/fees/schedules/${draft.id}/return`, {}), /what to fix/);
  await acct.post(`/api/fees/schedules/${draft.id}/return`, { note: 'Library fee should be 300.' });
  await reg.put(`/api/fees/schedules/${draft.id}`, { lines: s.lines().map((l) => (l.label === 'Library fee' ? { ...l, amount: 300 } : l)) });
  await reg.post(`/api/fees/schedules/${draft.id}/submit`);
  const ok = await acct.post(`/api/fees/schedules/${draft.id}/approve`);
  assert.equal(ok.status, 'approved');
  assert.equal(ok.labBasis, 'unit', 'the laboratory fee basis is kept with the approval');
  assert.ok(ok.lines.every((l) => l.code && l.fund === '05'), 'each line keeps its revenue account and fund');
  await assert.rejects(reg.put(`/api/fees/schedules/${draft.id}`, { lines: [] }), /locked/);
  await assert.rejects(reg.del(`/api/fees/schedules/${draft.id}`), /Only a draft/);
  // The person who submitted it never approves it.
  const own = await acct.post('/api/fees/schedules', { termId: term.id, programId: s.bscs.id, lines: s.lines() });
  await acct.post(`/api/fees/schedules/${own.id}/submit`);
  await assert.rejects(acct.post(`/api/fees/schedules/${own.id}/approve`), (e) => e.status === 403 && /You submitted this schedule, so someone else approves it/.test(e.message));
  // Administrators too: an administrator who submits a schedule does not approve it either.
  const mine = await s.admin.post('/api/fees/schedules', { termId: term.id, programId: s.bscs.id, yearLevel: '2', lines: s.lines() });
  await s.admin.post(`/api/fees/schedules/${mine.id}/submit`);
  await assert.rejects(s.admin.post(`/api/fees/schedules/${mine.id}/approve`), (e) => e.status === 403 && /another accountant or an administrator/.test(e.message));
  assert.equal((await acct.post(`/api/fees/schedules/${mine.id}/approve`)).status, 'approved', 'another person approves it');
  // A second approved schedule for the same scope is refused: a change is a new version.
  const dup = await reg.post('/api/fees/schedules', { termId: term.id, lines: s.lines() });
  await reg.post(`/api/fees/schedules/${dup.id}/submit`);
  await assert.rejects(acct.post(`/api/fees/schedules/${dup.id}/approve`), /already an approved schedule/);
  const v2 = await reg.post(`/api/fees/schedules/${draft.id}/version`);
  assert.deepEqual([v2.version, v2.status], [2, 'draft']);
  await assert.rejects(reg.post(`/api/fees/schedules/${draft.id}/version`), /already being prepared/);
  await reg.put(`/api/fees/schedules/${v2.id}`, { lines: s.lines().map((l) => (l.kind === 'tuition' ? { ...l, amount: 210 } : l)) });
  await reg.post(`/api/fees/schedules/${v2.id}/submit`);
  await acct.post(`/api/fees/schedules/${v2.id}/approve`);
  assert.equal((await reg.get(`/api/fees/schedules/${draft.id}`)).status, 'superseded', 'the old version is replaced');
  // Copy to the next term: a draft with the same lines.
  const copy = await reg.post(`/api/fees/schedules/${v2.id}/copy`, { termId: next.id });
  assert.deepEqual([copy.termId, copy.status, copy.lines.length], [next.id, 'draft', 5]);
  await assert.rejects(reg.post(`/api/fees/schedules/${v2.id}/copy`, { termId: term.id }), /another term/);
  await reg.del(`/api/fees/schedules/${copy.id}`);
  // Every change is in Academic's log, with the schedule.
  const log = await reg.get('/api/academic/audit');
  for (const words of ['Created fee schedule', 'Submitted fee schedule', 'Returned fee schedule', 'Approved fee schedule', 'Copied the fee schedule', 'Deleted draft fee schedule']) assert.ok(log.some((a) => a.action.startsWith(words)), words);
  assert.ok((await reg.get(`/api/fees/schedules/${draft.id}`)).trail.some((t) => t.action === 'Returned' && t.note === 'Library fee should be 300.'));
  // Another campus's registrar does not see this campus's schedules.
  const other = await s.admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  await s.mk('registrar', 'reg2', { campusIds: [other.id] });
  const reg2 = await login('reg2');
  assert.equal((await reg2.get('/api/fees/schedules?termId=all')).length, 0);
  await assert.rejects(reg2.get(`/api/fees/schedules/${draft.id}`), status(404));
});

// ----- Assessment -----
test('assessment: from the loaded subjects and the approved schedule, frozen; re-assessing supersedes; on the COR and the lists', async () => {
  const s = await school();
  const { reg, term, users: { s1, s2 } } = s;
  await assert.rejects(reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id }), /No approved fee schedule/);
  await s.approved();
  const f = await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
  const a = f.assessment;
  // 9 units: PROG1 (2 lecture + 1 laboratory), MATH1 and NSTP1 (3 lecture each).
  assert.deepEqual([f.load.lecUnits, f.load.labUnits], [8, 1]);
  assert.deepEqual(a.lines.map((l) => [l.label, l.amount]), [['Tuition', 1600], ['Laboratory fee', 300], ['Library fee', 250], ['Student insurance', 75.5], ['NSTP kit', 150]]);
  assert.equal(a.gross, 2375.5);
  assert.equal(a.fhe.amount, 2150, 'tuition, laboratory and library fees are covered');
  assert.equal(a.net, 225.5);
  assert.equal(f.status, 'assessed');
  // A scholarship after free higher education: the assessment is out of date until re-assessed.
  const g = await reg.post(`/api/academic/students/${s1.id}/grants`, { termId: term.id, type: 'tes', mode: 'amount', value: 100, covers: ['other', 'subject'] });
  assert.equal(g.stale, true);
  await assert.rejects(reg.post(`/api/academic/students/${s1.id}/grants`, { termId: term.id, type: 'tes', mode: 'percent', value: 150 }), /more than 100/);
  await assert.rejects(reg.post(`/api/academic/students/${s1.id}/grants`, { termId: term.id, type: 'nope', mode: 'amount', value: 5 }), /kind of scholarship/);
  await assert.rejects(reg.post(`/api/academic/students/${s1.id}/orders`, { termId: term.id }), /out of date/);
  const again = await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
  assert.equal(again.assessment.seq, 2);
  assert.equal(again.assessment.grantsTotal, 100);
  assert.equal(again.assessment.net, 125.5);
  assert.deepEqual(again.history.map((h) => h.status), ['current', 'superseded'], 'the earlier assessment is kept, superseded');
  assert.equal(s.env.db.data.assessments.filter((x) => x.studentId === s1.id).length, 2);
  // Changing the approved schedule (a new version) makes it out of date too; the old one stays as it was.
  assert.equal(again.stale, false);
  // A more specific schedule (BSCS) applies to a BSCS student.
  const cs = await s.approved({ programId: s.bscs.id, lines: s.lines().map((l) => (l.kind === 'lab' ? { ...l, amount: 400 } : l)) });
  const f2 = await reg.post(`/api/academic/students/${s2.id}/assess`, { termId: term.id });
  assert.equal(f2.assessment.schedule.id, cs.id);
  assert.equal(f2.assessment.lines.find((l) => l.kind === 'lab').amount, 400);
  // Not enlisted: nothing to assess.
  const lone = await s.mk('student', 'lone', { programId: s.bsit.id });
  await assert.rejects(reg.post(`/api/academic/students/${lone.id}/assess`, { termId: term.id }), /no enlisted subjects/);
  // The COR shows the assessment, the FHE line and the net payable; the lists show the status.
  const student = await s.login('stud1');
  const cor = await student.post('/api/academic/my/cor');
  assert.equal(cor.payload.registration.status, 'assessed');
  assert.equal(cor.payload.registration.assessment.fhe, 2150);
  assert.equal(cor.payload.registration.assessment.net, 125.5);
  const list = await reg.get('/api/academic/students');
  assert.equal(list.find((r) => r.id === s1.id).registration, 'assessed');
  assert.equal((await reg.get('/api/academic/students?registration=assessed')).length, 2);
  const el = await reg.get('/api/academic/reports/enrollment-list');
  const row = el.rows.find((r) => r.studentId === s1.id);
  assert.deepEqual([row.registration, row.assessment.tuition, row.assessment.fhe], ['assessed', 1600, 2150]);
  const assessments = await reg.get('/api/academic/assessments');
  assert.deepEqual([assessments.counts.assessed, assessments.counts.enlisted], [2, 1]);
  // Assess all: the one left.
  const bulk = await reg.post('/api/academic/assessments/bulk', { termId: term.id });
  assert.equal(bulk.assessed, 1);
  assert.equal((await reg.get('/api/academic/assessments')).counts.enlisted, 0);
});

test('free higher education on a student: rules from the record, confirm, an override needs a reason and is audited', async () => {
  const s = await school();
  const { reg, term, users: { s1, s3 } } = s;
  await s.approved();
  let f = await reg.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`);
  assert.deepEqual([f.fhe.eligible, f.fhe.basis], [true, 'automatic']);
  // No citizenship on the record: the registrar must decide.
  await reg.put(`/api/academic/students/${s1.id}`, { citizenship: '' });
  f = await reg.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`);
  assert.deepEqual([f.fhe.eligible, f.fhe.basis, f.fhe.evaluation.rules[0].result], [false, 'review', 'unknown']);
  await assert.rejects(reg.put(`/api/academic/students/${s1.id}/fhe`, { termId: term.id, action: 'confirm' }), /cannot decide/);
  await assert.rejects(reg.put(`/api/academic/students/${s1.id}/fhe`, { termId: term.id, action: 'override', eligible: true }), /reason/);
  f = await reg.put(`/api/academic/students/${s1.id}/fhe`, { termId: term.id, action: 'override', eligible: true, reason: 'PSA birth certificate shows Filipino citizenship.' });
  assert.deepEqual([f.fhe.eligible, f.fhe.basis, f.fhe.reason], [true, 'override', 'PSA birth certificate shows Filipino citizenship.']);
  f = await reg.put(`/api/academic/students/${s1.id}/fhe`, { termId: term.id, action: 'clear' });
  assert.equal(f.fhe.basis, 'review');
  // An earlier degree: not eligible; the registrar confirms.
  await reg.put(`/api/academic/students/${s3.id}`, { priorDegree: 'BS Biology, 2021' });
  f = await reg.put(`/api/academic/students/${s3.id}/fhe`, { termId: term.id, action: 'confirm' });
  assert.deepEqual([f.fhe.eligible, f.fhe.basis, f.fhe.evaluation.rules[1].result], [false, 'confirmed', 'fail']);
  // Residency: with a one-year program and no extra year, a third semester is too many.
  await s.acct.put('/api/fees/settings', { fhe: { programYears: 1, extraYears: 0 } });
  for (const termName of ['First Semester 2024-2025', 'Second Semester 2024-2025']) s.env.db.data.academicRecords.push({ id: termName, studentId: s1.id, termId: null, termName, courseId: 'x', units: 3, remark: 'passed', passed: true, source: 'grade-sheet', history: [] });
  await reg.put(`/api/academic/students/${s1.id}`, { citizenship: 'Filipino' });
  f = await reg.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`);
  assert.equal(f.fhe.evaluation.rules.find((r) => r.id === 'residency').result, 'fail');
  await s.acct.put('/api/fees/settings', { fhe: { programYears: 4, extraYears: 1 } });
  // A disqualification from the rules' list.
  await assert.rejects(reg.put(`/api/academic/students/${s1.id}/fhe`, { termId: term.id, disqualifications: ['Made up'] }), /not one of the reasons/);
  f = await reg.put(`/api/academic/students/${s1.id}/fhe`, { termId: term.id, disqualifications: [DEFAULT_FEE_SETTINGS.fhe.disqualifications[0]] });
  assert.equal(f.fhe.eligible, false);
  // Not eligible: the assessment has no FHE deduction.
  const a = (await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id })).assessment;
  assert.deepEqual([a.fhe.amount, a.net], [0, a.gross]);
  const log = (await reg.get(`/api/academic/audit?studentId=${s1.id}`)).map((x) => x.action);
  assert.ok(log.some((x) => /override\): PSA birth certificate/.test(x)), 'the override and its reason');
  assert.ok(log.some((x) => /marked disqualified/.test(x)));
  assert.ok(log.some((x) => /Changed citizenship/.test(x)), 'what the rules read from the record');
});

// ----- Orders of payment and the cashier -----
test('orders of payment: a number series, the cashier\'s official receipt posts to the revenue items, the payment flows back; cancel rules', async () => {
  const s = await school();
  const { reg, acct, cash, admin, term, users: { s1, s3 }, env } = s;
  await s.approved();
  await reg.put(`/api/academic/students/${s3.id}`, { priorDegree: 'BS Biology, 2021' }); // pays everything
  await reg.post(`/api/academic/students/${s3.id}/assess`, { termId: term.id });
  let f = await reg.post(`/api/academic/students/${s3.id}/orders`, { termId: term.id });
  const op = f.orders[0];
  assert.match(op.no, /^OP\d{4}-00001$/);
  assert.equal(op.total, 2375.5);
  assert.equal(op.status, 'open');
  await assert.rejects(reg.post(`/api/academic/students/${s3.id}/orders`, { termId: term.id }), /already open/);
  // The cashier's queue (Finance), by campus; the registrar sees the status in Academic but takes no payments.
  const queue = await cash.get('/api/finance/orders-of-payment');
  assert.deepEqual(queue.rows.map((o) => o.no), [op.no]);
  await assert.rejects(reg.get('/api/finance/orders-of-payment'), status(403));
  await assert.rejects(reg.post(`/api/finance/orders-of-payment/${op.id}/receipt`, {}), status(403));
  await assert.rejects(acct.post(`/api/finance/orders-of-payment/${op.id}/receipt`, {}), status(403));
  // Amounts are checked.
  await assert.rejects(cash.post(`/api/finance/orders-of-payment/${op.id}/receipt`, { amount: 9999 }), /at most/);
  await assert.rejects(cash.post(`/api/finance/orders-of-payment/${op.id}/receipt`, { amount: 10.001 }), /2 decimals/);
  await assert.rejects(cash.post(`/api/finance/orders-of-payment/${op.id}/receipt`, { amount: -1 }), /negative/);
  // A partial payment: the lines are paid in order; the student is not yet officially enrolled.
  const r1 = await cash.post(`/api/finance/orders-of-payment/${op.id}/receipt`, { amount: 2000, mode: 'cash' });
  assert.equal(r1.order.status, 'partial');
  assert.equal(r1.order.balance, 375.5);
  const receipt = env.db.data.finReceipts.find((x) => x.id === r1.receipt.id);
  assert.deepEqual([receipt.studentId, receipt.orderOfPaymentNo, receipt.total, receipt.fund], [s3.id, op.no, 2000, '05']);
  assert.deepEqual(receipt.lines.map((l) => [l.code, l.amount]), [['40202010', 1600], ['40202010', 300], ['40202010', 100]], 'tuition, laboratory, then part of the library fee');
  assert.ok(receipt.lines.every((l) => l.itemId), 'each line is the revenue item');
  assert.equal((await reg.get(`/api/academic/students/${s3.id}/fees?termId=${term.id}`)).status, 'assessed');
  await assert.rejects(reg.post(`/api/academic/orders/${op.id}/cancel`, { reason: 'Mistake' }), /has an official receipt/);
  // The rest: paid, officially enrolled; the student is told.
  const r2 = await cash.post(`/api/finance/orders-of-payment/${op.id}/receipt`, {});
  assert.equal(r2.order.status, 'paid');
  f = await reg.get(`/api/academic/students/${s3.id}/fees?termId=${term.id}`);
  assert.deepEqual([f.status, f.official.via, f.paid, f.balance], ['enrolled', 'paid', 2375.5, 0]);
  assert.ok(env.db.data.notifications.some((n) => n.userId === s3.id && /officially enrolled/.test(n.title)));
  // The receipts post at the RCD as any other: Cr School Fees and Sales Revenue.
  const rcd = await cash.post('/api/finance/rcds', { fund: '05', date: '2026-08-10' });
  assert.equal(rcd.total, 2375.5);
  const jev = env.db.data.finJournals.find((j) => j.id === rcd.journalId);
  assert.equal(jev.lines.find((l) => l.code === '40202010').credit, 2225.5);
  assert.equal(jev.lines.find((l) => l.code === '40202160').credit, 150);
  // A cancelled receipt it rested on: back to Assessed (a receipt already in an RCD stays; use a new one).
  const s1op = await (async () => {
    await reg.put(`/api/academic/students/${s1.id}`, { priorDegree: 'BS Nursing' });
    await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
    return (await reg.post(`/api/academic/students/${s1.id}/orders`, { termId: term.id })).orders[0];
  })();
  assert.match(s1op.no, /-00002$/, 'the next number in the series');
  const paid = await cash.post(`/api/finance/orders-of-payment/${s1op.id}/receipt`, {});
  assert.equal((await reg.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`)).status, 'enrolled');
  await cash.post(`/api/finance/receipts/${paid.receipt.id}/cancel`, { reason: 'Wrong payor' });
  f = await reg.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`);
  assert.deepEqual([f.status, f.paid, f.orders[0].status], ['assessed', 0, 'open']);
  // Cancelling: a reason; re-assessing cancels an order never paid.
  await assert.rejects(reg.post(`/api/academic/orders/${s1op.id}/cancel`, {}), /reason/);
  await reg.post(`/api/academic/students/${s1.id}/grants`, { termId: term.id, type: 'lgu', mode: 'percent', value: 10, covers: [] });
  f = await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
  assert.equal(f.orders.find((o) => o.id === s1op.id).status, 'cancelled');
  f = await reg.post(`/api/academic/students/${s1.id}/orders`, { termId: term.id });
  const third = f.orders.find((o) => o.status === 'open');
  f = await reg.post(`/api/academic/orders/${third.id}/cancel`, { reason: 'The student will pay next week.' });
  assert.equal(f.orders.find((o) => o.id === third.id).cancelReason, 'The student will pay next week.');
  // The number format is a setting (Admin panel → Settings → Numbering).
  await admin.put('/api/admin/settings', { numbering: { orderOfPayment: 'OPX-{YY}-{N3}' } });
  f = await reg.post(`/api/academic/students/${s1.id}/orders`, { termId: term.id });
  assert.match(f.orders.find((o) => o.status === 'open').no, /^OPX-\d\d-\d{3}$/);
  // Audit: the order, the payment and the receipt's cancellation are on the student's record.
  const log = (await reg.get(`/api/academic/audit?studentId=${s1.id}`)).map((x) => x.action);
  for (const words of [/^Order of payment OP/, /^Paid .* on order of payment/, /^O\.R\. .* was cancelled/, /^No longer officially enrolled/, /^Cancelled order of payment/]) assert.ok(log.some((x) => words.test(x)), String(words));
});

test('officially enrolled: nothing to pay, a down payment, or the registrar\'s override with a reason', async () => {
  const s = await school();
  const { reg, cash, term, users: { s1, s2, s3 } } = s;
  // Free higher education and a grant cover everything: officially enrolled when assessed.
  await s.approved();
  await reg.post(`/api/academic/students/${s1.id}/grants`, { termId: term.id, type: 'ched', mode: 'percent', value: 100, covers: ['other', 'subject'] });
  let f = await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
  assert.deepEqual([f.assessment.net, f.status, f.official.via], [0, 'enrolled', 'zero']);
  await assert.rejects(reg.post(`/api/academic/students/${s1.id}/orders`, { termId: term.id }), /nothing to pay/);
  // A down payment (a rule setting).
  await reg.put('/api/fees/settings', { enrollRule: 'downpayment', downPaymentPercent: 50 });
  await reg.post(`/api/academic/students/${s2.id}/assess`, { termId: term.id });
  f = await reg.post(`/api/academic/students/${s2.id}/orders`, { termId: term.id });
  await cash.post(`/api/finance/orders-of-payment/${f.orders[0].id}/receipt`, { amount: Math.ceil(f.assessment.net / 2) });
  f = await reg.get(`/api/academic/students/${s2.id}/fees?termId=${term.id}`);
  assert.deepEqual([f.status, f.official.via], ['enrolled', 'downpayment']);
  // The registrar's override before payment, with the reason.
  await reg.put('/api/fees/settings', { enrollRule: 'full' });
  await reg.put(`/api/academic/students/${s3.id}`, { priorDegree: 'AB English' });
  await assert.rejects(reg.post(`/api/academic/students/${s3.id}/official`, { termId: term.id, reason: 'x' }), /Assess the student first/);
  await reg.post(`/api/academic/students/${s3.id}/assess`, { termId: term.id });
  await assert.rejects(reg.post(`/api/academic/students/${s3.id}/official`, { termId: term.id }), /reason/);
  f = await reg.post(`/api/academic/students/${s3.id}/official`, { termId: term.id, reason: 'Promissory note approved.' });
  assert.deepEqual([f.status, f.official.via, f.official.reason], ['enrolled', 'override', 'Promissory note approved.']);
  await assert.rejects(reg.post(`/api/academic/students/${s3.id}/official`, { termId: term.id, reason: 'Again please' }), /already officially enrolled/);
  assert.ok((await reg.get(`/api/academic/audit?studentId=${s3.id}`)).some((a) => /by override: Promissory note approved/.test(a.action)));
});

// ----- Who sees what -----
test('permissions: the registrar, the accountant, the cashier; a student sees only their own; a guardian and a teacher see none', async () => {
  const s = await school();
  const { reg, acct, cash, admin, term, users: { s1, s2 }, login } = s;
  await s.approved();
  await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
  // A student: their own assessment only, never another's, never a staff route.
  const st = await login('stud1');
  const mine = await st.get('/api/academic/my/assessment');
  assert.equal(mine.student.id, s1.id);
  assert.ok(mine.assessment.lines.length);
  assert.equal(mine.history, undefined, 'no staff details');
  await assert.rejects(st.get(`/api/academic/students/${s2.id}/fees`), status(403));
  await assert.rejects(st.get(`/api/academic/students/${s1.id}/fees`), status(403));
  await assert.rejects(st.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id }), status(403));
  await assert.rejects(st.get('/api/academic/assessments'), status(403));
  await assert.rejects(st.get('/api/finance/orders-of-payment'), status(403));
  const other = await login('stud2');
  assert.equal((await other.get('/api/academic/my/assessment')).assessment, null, 'stud2 is not assessed: nothing of stud1\'s');
  // A teacher: nothing.
  const t = await login('teach');
  for (const p of ['/api/academic/my/assessment', '/api/academic/assessments', `/api/academic/students/${s1.id}/fees`, '/api/academic/grants', '/api/academic/reports/fhe']) await assert.rejects(t.get(p), (e) => [401, 403].includes(e.status), p);
  // A guardian: Academic records are not theirs to see (as today), so neither is the assessment.
  await admin.post('/api/admin/guardians', { username: 'mom', name: 'Mona Santos', password: PW, mustChangePassword: false, studentId: s1.id, relationship: 'Mother' });
  const g = await login('mom');
  await assert.rejects(g.get('/api/academic/my/assessment'), (e) => [401, 403].includes(e.status));
  const child = await g.get(`/api/guardian/children/${s1.id}`);
  assert.equal(JSON.stringify(child).includes('assessment'), false);
  // The dean sees assessments, but does not assess or take payments.
  const dean = await login('dean');
  assert.ok((await dean.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`)).assessment);
  await assert.rejects(dean.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id }), status(403));
  // The cashier: the queue and payments, not Academic's records; the accountant: schedules, not the record either.
  await assert.rejects(cash.get(`/api/academic/students/${s1.id}/fees`), (e) => [401, 403].includes(e.status));
  await assert.rejects(acct.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id }), (e) => [401, 403].includes(e.status));
  assert.ok((await acct.get('/api/fees/schedules?termId=all')).length);
  // A registrar of another campus does not reach the student.
  const north = await admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  await s.mk('registrar', 'reg2', { campusIds: [north.id] });
  const reg2 = await login('reg2');
  await assert.rejects(reg2.get(`/api/academic/students/${s1.id}/fees`), status(404));
  await assert.rejects(reg2.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id }), status(404));
  // Finance's own status lists the fee permissions, for the accountant's Fee schedules screen.
  assert.ok((await acct.get('/api/finance/auth/status')).permissions.includes('academic.fees.approve'));
  assert.ok((await reg.get('/api/academic/auth/status')).permissions.includes('academic.fees'));
  assert.equal((await reg.get('/api/academic/auth/status')).permissions.includes('academic.fees.approve'), false);
});

// ----- UniFAST -----
test('UniFAST validation file: columns mapped on import, a preview, then validated, not validated or not found; caps', async () => {
  const s = await school();
  const { reg, term, users: { s1, s2, s3 }, env } = s;
  const no = (u) => env.db.data.users.find((x) => x.id === u.id).studentNo;
  for (const st of [s1, s2]) await reg.post(`/api/academic/students/${st.id}/grants`, { termId: term.id, type: 'tes', mode: 'amount', value: 100, covers: [] });
  const csv = [
    'Student Number,Surname,Given Name,Remarks',
    `${no(s1)},Santos,Ana,VALIDATED`,
    `${no(s3)},Reyes,Cris,Validated`,
    '9999-9999,Nobody,Here,Validated',
    `${no(s1)},Santos,Ana,Not qualified`,
  ].join('\n');
  const p = await reg.post('/api/academic/unifast/preview', { csv, termId: term.id, target: 'tes' });
  assert.deepEqual(p.mapping, { studentNo: 0, lastName: 1, firstName: 2, status: 3 }, 'the columns are guessed from the header');
  assert.deepEqual(p.rows.map((r) => [r.result, r.apply]), [['validated', true], ['validated', false], ['unmatched', false], ['not-validated', false]]);
  assert.match(p.rows[1].note, /No Tertiary Education Subsidy/);
  assert.match(p.rows[3].note, /twice/);
  assert.deepEqual(p.notFound.map((r) => r.studentId), [s2.id], 'a grantee missing from the file');
  assert.equal(env.db.data.grants.some((g) => g.unifast), false, 'a preview saves nothing');
  // A column mapped by hand, and one that is not in the file.
  await assert.rejects(reg.post('/api/academic/unifast/preview', { csv, termId: term.id, target: 'tes', mapping: { status: 9 } }), /pick one of the file's columns/);
  const noStatus = await reg.post('/api/academic/unifast/preview', { csv: 'Student Number,Name\n1,A', termId: term.id, target: 'tes' });
  assert.deepEqual(noStatus.missing, ['Validation result']);
  await assert.rejects(reg.post('/api/academic/unifast/import', { csv: 'Student Number,Name\n1,A', termId: term.id, target: 'tes' }), /Map the column/);
  const r = await reg.post('/api/academic/unifast/import', { csv, fileName: 'tes.csv', termId: term.id, target: 'tes' });
  assert.deepEqual([r.counts.validated, r.counts.notValidated, r.counts.notFound, r.counts.unmatched], [1, 0, 1, 1]);
  const grants = env.db.data.grants;
  assert.equal(grants.find((g) => g.studentId === s1.id).unifast.result, 'validated');
  assert.equal(grants.find((g) => g.studentId === s2.id).unifast.result, 'not-found');
  // Only who was matched and the result are kept, not the file.
  const kept = env.db.data.unifastImports[0];
  assert.deepEqual(Object.keys(kept.results[0]).sort(), ['result', 'studentId', 'studentNo']);
  assert.equal(JSON.stringify(kept).includes('Nobody'), false);
  assert.equal((await reg.get('/api/academic/grants')).imports.length, 1);
  assert.equal((await reg.get(`/api/academic/unifast/imports/${kept.id}`)).results.length, 2);
  // Caps: the size and the number of rows.
  await assert.rejects(reg.post('/api/academic/unifast/preview', { csv: 'x'.repeat(2 * 1024 * 1024 + 10), termId: term.id, target: 'tes' }), /larger than|too long/);
  await assert.rejects(reg.post('/api/academic/unifast/preview', { csv: `No,Status\n${'1,Validated\n'.repeat(5001)}`, termId: term.id, target: 'tes' }), /at most 5000/);
  // Free higher education as the target: the assessed beneficiaries.
  await s.approved();
  await reg.post(`/api/academic/students/${s1.id}/assess`, { termId: term.id });
  const fhe = await reg.post('/api/academic/unifast/import', { csv: `ID No,Status\n${no(s1)},yes`, termId: term.id, target: 'fhe' });
  assert.equal(fhe.counts.validated, 1);
  assert.equal((await reg.get(`/api/academic/students/${s1.id}/fees?termId=${term.id}`)).fhe.unifast.result, 'validated');
  // Only the registrar's office imports.
  await assert.rejects((await s.login('dean')).post('/api/academic/unifast/preview', { csv, termId: term.id, target: 'tes' }), status(403));
});

// ----- Reports -----
test('reports: the assessment summary, FHE beneficiaries and unpaid orders of payment', async () => {
  const s = await school();
  const { reg, cash, term, users: { s1, s2, s3 } } = s;
  await s.approved();
  await reg.put(`/api/academic/students/${s3.id}`, { priorDegree: 'BS Biology' });
  for (const st of [s1, s2, s3]) await reg.post(`/api/academic/students/${st.id}/assess`, { termId: term.id });
  const op3 = (await reg.post(`/api/academic/students/${s3.id}/orders`, { termId: term.id })).orders[0];
  const op1 = (await reg.post(`/api/academic/students/${s1.id}/orders`, { termId: term.id })).orders[0];
  await cash.post(`/api/finance/orders-of-payment/${op1.id}/receipt`, {});
  const sum = await reg.get(`/api/academic/reports/assessment-summary?termId=${term.id}`);
  assert.equal(sum.total.students, 3);
  assert.equal(sum.total.gross, 2375.5 * 3);
  assert.equal(sum.total.fhe, 2150 * 2);
  assert.equal(sum.total.collected, 225.5);
  assert.equal(sum.total.balance, 225.5 + 2375.5);
  assert.deepEqual(sum.table.map((g) => [g.program, g.yearLevel, g.students]), [['BSCS', 2, 1], ['BSIT', 1, 2]]);
  const fhe = await reg.get(`/api/academic/reports/fhe?termId=${term.id}`);
  assert.deepEqual(fhe.rows.map((r) => r.studentId).sort(), [s1.id, s2.id].sort());
  assert.equal(fhe.total, 4300);
  const unpaid = await reg.get(`/api/academic/reports/unpaid-orders?termId=${term.id}`);
  assert.deepEqual(unpaid.rows.map((o) => o.no), [op3.no]);
  assert.equal(unpaid.total, 2375.5);
});

// ----- The Settings center -----
test('Settings center: the fee and free higher education rules are listed with their defaults; changes are recorded and checked', async () => {
  const s = await school();
  const { admin, reg, term, users: { s1 } } = s;
  let c = await admin.get('/api/admin/config');
  assert.ok(c.areas.some((a) => a.id === 'fees' && a.module === 'academic' && a.resettable));
  const find = (path) => c.settings.find((x) => x.area === 'fees' && x.path === path);
  for (const path of ['labFeeBasis', 'enrollRule', 'downPaymentPercent', 'fhe.citizen', 'fhe.firstDegree', 'fhe.residency', 'fhe.extraYears', 'fhe.notDisqualified', 'fhe.disqualifications', 'grantTypes', 'unifastValidValues']) assert.ok(find(path), path);
  assert.equal(find('fhe.extraYears').default, 1);
  assert.match(find('fhe.citizen').help, /To confirm against RA 10931/);
  assert.ok(c.settings.some((x) => x.area === 'numbering' && x.path === 'orderOfPayment'));
  await reg.put('/api/fees/settings', { fhe: { extraYears: 2 }, labFeeBasis: 'subject' });
  c = await admin.get('/api/admin/config');
  assert.equal(find('fhe.extraYears').changed, true);
  const h = await admin.get('/api/admin/config/history?module=academic');
  assert.ok(h.entries[0].changes.some((x) => x.label === 'Free higher education: years allowed beyond the program length' && x.from === 1 && x.to === 2));
  // Checked on the server.
  await assert.rejects(reg.put('/api/fees/settings', { downPaymentPercent: 0 }), /1 to 100/);
  await assert.rejects(reg.put('/api/fees/settings', { labFeeBasis: 'hour' }), /laboratory unit/);
  await assert.rejects(reg.put('/api/fees/settings', { fhe: { extraYears: 9 } }), /0 to 5/);
  await reg.post(`/api/academic/students/${s1.id}/grants`, { termId: term.id, type: 'tdp', mode: 'amount', value: 50, covers: [] });
  await assert.rejects(reg.put('/api/fees/settings', { grantTypes: [{ label: 'Only this one' }] }), /used by scholarships/);
  const dean = await s.login('dean');
  assert.equal((await dean.get('/api/fees/settings')).labFeeBasis, 'subject', 'the dean reads the rules');
  await assert.rejects(dean.put('/api/fees/settings', { labFeeBasis: 'unit' }), status(403));
  // Restore defaults.
  await admin.post('/api/admin/config/reset', { area: 'fees' });
  assert.equal((await reg.get('/api/fees/settings')).labFeeBasis, 'unit');
});

// ----- The demo school -----
test('demo: added, refreshed and removed with everything else, nothing left pointing at nothing', async () => {
  const env = setup({ today: '2026-11-29' });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const real = await admin.post('/api/admin/terms', { name: 'Real term', startDate: '2026-08-01', endDate: '2026-12-15', enrollStart: '2026-07-01', enrollEnd: '2026-08-10' });
  await admin.post('/api/admin/demo');
  const d = () => env.db.data;
  const check = () => {
    const users = new Set(d().users.map((u) => u.id));
    const terms = new Set(d().terms.map((t) => t.id));
    const receipts = new Set(d().finReceipts.map((r) => r.id));
    const items = new Set(d().finSettings.revenueItems.map((r) => r.id));
    for (const k of ['registrations', 'assessments', 'grants', 'ordersOfPayment']) for (const x of d()[k]) assert.ok(users.has(x.studentId) && (terms.has(x.termId) || (x.kind === 'document' && d().documentRequests.some((r) => r.id === x.requestId))), `${k} points at nothing`);
    for (const h of d().studentHolds) assert.ok(users.has(h.studentId), 'a hold points at nothing');
    for (const o of d().ordersOfPayment) for (const p of o.payments) assert.ok(receipts.has(p.receiptId), 'a payment\'s receipt is gone');
    for (const s of d().feeSchedules) assert.ok(terms.has(s.termId));
    for (const s of d().feeSchedules.filter((x) => x.demo && x.status !== 'approved')) for (const l of s.lines) assert.ok(items.has(l.itemId));
    for (const r of d().finReceipts.filter((x) => x.orderOfPaymentId)) assert.ok(d().ordersOfPayment.some((o) => o.id === r.orderOfPaymentId), 'a receipt names a removed order of payment');
  };
  const counts = () => ['feeSchedules', 'registrations', 'assessments', 'grants', 'ordersOfPayment', 'unifastImports'].map((k) => d()[k].length);
  const first = counts();
  assert.deepEqual(d().feeSchedules.map((s) => s.status), ['approved', 'approved', 'submitted']);
  assert.ok(first[2] > 50, 'the enlisted students are assessed');
  const by = (u) => d().users.find((x) => x.username === u);
  const ops = d().ordersOfPayment.filter((o) => o.kind === 'assessment');
  assert.equal(ops.length, 2);
  // Document requests: an order of payment each; those past "requested" paid at the cashier (E4).
  const docOps = d().ordersOfPayment.filter((o) => o.kind === 'document');
  assert.equal(docOps.length, d().documentRequests.filter((r) => r.fee > 0 && r.status !== 'cancelled').length);
  const paidReq = d().documentRequests.find((r) => r.status === 'processing');
  assert.equal(paidReq.paidVia, 'cashier');
  assert.ok(d().finReceipts.some((r) => r.no === paidReq.orNo && r.orderOfPaymentId === paidReq.orderId));
  // Holds: the library's on Paolo, the accounting office's (one active, one lifted); last term's officially enrolled: some of the waiting sheet's class are not (E3, E5).
  assert.deepEqual(d().studentHolds.map((h) => [h.office, h.studentId, h.status]), [['Library', by('paolo.demo').id, 'active'], ['Accounting', by('jerome.deguzman').id, 'active'], ['Accounting', by('shaira.rivera').id, 'lifted']]);
  const past = d().terms.find((t) => t.demo && t.demoKey === 'past');
  assert.ok(d().registrations.filter((r) => r.termId === past.id && r.status === 'enrolled').length > 20);
  const rafael = ops.find((o) => o.studentId === by('rafael.demo').id);
  assert.equal(rafael.payments.length, 1, 'paid with a demo official receipt');
  assert.ok(d().finReceipts.find((r) => r.id === rafael.payments[0].receiptId).demo);
  assert.equal(ops.find((o) => o.studentId === by('joshua.manalo').id).payments.length, 0, 'one unpaid');
  const reg = (u) => d().registrations.find((r) => r.studentId === by(u).id);
  assert.equal(reg('rafael.demo').status, 'enrolled');
  assert.equal(d().assessments.find((a) => a.studentId === by('rafael.demo').id && a.status === 'current').fhe.amount, 0, 'a second degree: no free higher education');
  assert.ok(d().assessments.find((a) => a.studentId === by('student.demo').id && a.status === 'current').fhe.amount > 0);
  assert.equal(d().grants.find((g) => g.studentId === by('camille.navarro').id).unifast.result, 'validated');
  assert.equal(d().assessments.some((a) => a.studentId === by('kevin.demo').id), false, 'Kevin is left to assess (the guides\' walkthrough)');
  // The demo's people see their part.
  const client = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  assert.deepEqual((await (await client('cashier.demo')).get('/api/finance/orders-of-payment')).rows.map((o) => o.kind).sort(), ['assessment', ...Array(d().documentRequests.filter((r) => r.status === 'requested').length).fill('document')].sort());
  assert.equal((await (await client('accountant.demo')).get('/api/fees/schedules?status=submitted')).length, 1);
  const demoTerm = d().terms.find((t) => t.demo && t.demoKey === 'current');
  assert.ok((await (await client('student.demo')).get(`/api/academic/my/assessment?termId=${demoTerm.id}`)).assessment);
  check();
  // A real schedule, made while the demo is loaded, copied from a demo one.
  const registrar = await client('registrar.demo');
  const demoSched = d().feeSchedules.find((s) => s.status === 'approved');
  const mine = await registrar.post(`/api/fees/schedules/${demoSched.id}/copy`, { termId: real.id });
  d().feeSchedules.find((s) => s.id === mine.id).demo = false; // the school's own (made by a demo account, so marked; kept here as if real)
  // Refresh: the same demo again, consistent.
  await admin.post('/api/admin/demo');
  assert.deepEqual(counts().slice(1), first.slice(1));
  assert.ok(d().feeSchedules.some((s) => s.id === mine.id), 'the school\'s own schedule is kept');
  check();
  // Remove: every demo record goes; the school's own schedule stays.
  await admin.del('/api/admin/demo');
  assert.deepEqual(counts(), [1, 0, 0, 0, 0, 0]);
  assert.equal(d().finReceipts.some((r) => r.orderOfPaymentId), false);
  assert.equal(d().auditLog.some((a) => a.kind === 'fees' && a.demo), false);
  check();
});

// The enrollment workflow, enroll to pay (E1–E11): grades post only for officially enrolled students,
// no order of payment before the free higher education decision, the program before Assess, document
// requests paid at the cashier from an order of payment, documents printed from a request or with a
// reason, holds, the FHE billing CSV, the fee schedule warning, seat requests within the curriculum,
// "due before you enrolled", and UniFAST's "Add missing grants from the file".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { fheBillingRows, fheEvaluate, fheDecided, DEFAULT_FEE_SETTINGS } from '../shared/fees.js';
import { SETTINGS } from '../shared/settings-catalog.js';

const PW = 'password123';
const status = (code, re) => (e) => e.status === code && (!re || re.test(e.message));

// One campus, BSIT and BSCS, a term, three subjects taught by Toni, three students enlisted in all
// three (Filipino citizens, so free higher education is decided), an approved fee schedule, Finance's
// fee list (with a transcript and a certification fee) and the cashier's O.R. booklet.
async function school() {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const term = await admin.post('/api/admin/terms', { name: 'First Semester 2026-2027', startDate: '2026-08-15', endDate: '2026-12-15', enrollStart: '2026-08-01', enrollEnd: '2026-08-20' });
  await admin.put('/api/admin/settings', { currentTermId: term.id });
  const bsit = await admin.post('/api/admin/programs', { code: 'BSIT', name: 'BS Information Technology' });
  const bscs = await admin.post('/api/admin/programs', { code: 'BSCS', name: 'BS Computer Science' });
  const prog = await admin.post('/api/admin/courses', { code: 'PROG1', title: 'Programming 1', units: 3, programIds: [bsit.id, bscs.id] });
  const math = await admin.post('/api/admin/courses', { code: 'MATH1', title: 'Mathematics', units: 3, programIds: [bsit.id, bscs.id] });
  const nstp = await admin.post('/api/admin/courses', { code: 'NSTP1', title: 'National Service Training', units: 3, programIds: [bsit.id, bscs.id] });
  const mk = (role, username, extra = {}) => admin.post('/api/admin/users', { role, username, name: extra.name || username, password: PW, mustChangePassword: false, ...extra });
  const users = {
    registrar: await mk('registrar', 'reg', { name: 'Rita Registrar' }),
    accountant: await mk('accountant', 'acct', { name: 'Andy Accountant' }),
    cashier: await mk('cashier', 'cash', { name: 'Cora Cashier' }),
    dean: await mk('dean', 'dean', { name: 'Dina Dean' }),
    teacher: await mk('teacher', 'teach', { name: 'Toni Teacher' }),
    other: await mk('teacher', 'teach2', { name: 'Olga Other' }),
    s1: await mk('student', 'stud1', { name: 'Ana Santos', programId: bsit.id, yearLevel: 1 }),
    s2: await mk('student', 'stud2', { name: 'Ben Cruz', programId: bscs.id, yearLevel: 1 }),
    s3: await mk('student', 'stud3', { name: 'Cris Reyes', programId: bsit.id, yearLevel: 1 }),
  };
  const sec = (course) => admin.post('/api/admin/sections', { courseId: course.id, termId: term.id, name: 'A', teacherId: users.teacher.id, capacity: 30, meetings: [] });
  const sections = { prog: await sec(prog), math: await sec(math), nstp: await sec(nstp) };
  for (const st of [users.s1, users.s2, users.s3]) for (const s of Object.values(sections)) await admin.post('/api/admin/enrollments', { studentId: st.id, sectionId: s.id, force: true });
  const login = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const [reg, acct, cash, dean, teach, teach2] = [await login('reg'), await login('acct'), await login('cash'), await login('dean'), await login('teach'), await login('teach2')];
  const fin = await acct.put('/api/finance/settings', {
    revenueItems: [
      { name: 'Tuition fee', code: '40202010', amount: 0, fund: '05' }, { name: 'Miscellaneous fees', code: '40202010', amount: 0, fund: '05' },
      { name: 'Transcript of records', code: '40201040', amount: 150, fund: '05' }, { name: 'Certification fee', code: '40201040', amount: 50, fund: '05' },
    ],
  });
  const item = (name) => fin.revenueItems.find((r) => r.name === name).id;
  await cash.post('/api/finance/booklets', { from: 1001, to: 1050, fund: '05', collectorId: users.cashier.id });
  for (const st of [users.s1, users.s2, users.s3]) await reg.put(`/api/academic/students/${st.id}`, { citizenship: 'Filipino' });
  const lines = () => [
    { kind: 'tuition', label: 'Tuition', amount: 200, itemId: item('Tuition fee') },
    { kind: 'misc', label: 'Library fee', amount: 250, itemId: item('Miscellaneous fees') },
    { kind: 'other', label: 'Student insurance', amount: 100, itemId: item('Miscellaneous fees') },
  ];
  const general = await reg.post('/api/fees/schedules', { termId: term.id, name: 'General', lines: lines() });
  await reg.post(`/api/fees/schedules/${general.id}/submit`);
  await acct.post(`/api/fees/schedules/${general.id}/approve`);
  // Officially enrolled: assessed, the order of payment made, paid at the cashier.
  const enrollOfficially = async (st) => {
    await reg.post(`/api/academic/students/${st.id}/assess`, { termId: term.id });
    const f = await reg.post(`/api/academic/students/${st.id}/orders`, { termId: term.id });
    await cash.post(`/api/finance/orders-of-payment/${f.orders[0].id}/receipt`, { mode: 'cash' });
    return reg.get(`/api/academic/students/${st.id}/fees?termId=${term.id}`);
  };
  return { env, admin, term, bsit, bscs, courses: { prog, math, nstp }, sections, users, login, reg, acct, cash, dean, teach, teach2, item, lines, general, enrollOfficially, mk };
}

// Final grades in Learn, the sheet submitted by the teacher and approved by the dean.
async function approvedSheet(s, sectionId, grades) {
  const book = await s.teach.get(`/api/classes/${sectionId}/gradebook`);
  await s.teach.put(`/api/classes/${sectionId}/final-grades`, { grades: book.rows.map((r) => ({ enrollmentId: r.enrollmentId, grade: grades[r.student.id] ?? 85 })) });
  await s.teach.post(`/api/academic/grade-sheets/${sectionId}/submit`, {});
  const sheet = await s.dean.get(`/api/academic/grade-sheets/${sectionId}`);
  await s.dean.post(`/api/academic/grade-sheets/${sheet.sheetId}/approve`);
  return sheet.sheetId;
}

test('E3: teachers see each student\'s registration on their own classes only (roster, gradebook, grade sheet)', async () => {
  const s = await school();
  const { s1, s2, s3 } = s.users;
  await s.enrollOfficially(s1);
  await s.reg.post(`/api/academic/students/${s2.id}/assess`, { termId: s.term.id });
  const roster = await s.teach.get(`/api/classes/${s.sections.prog.id}/roster`);
  const of = (list, id, key = (r) => r.student.id) => list.find((r) => key(r) === id).registration;
  assert.deepEqual([of(roster, s1.id), of(roster, s2.id), of(roster, s3.id)], ['enrolled', 'assessed', 'enlisted']);
  const book = await s.teach.get(`/api/classes/${s.sections.prog.id}/gradebook`);
  assert.deepEqual([of(book.rows, s1.id), of(book.rows, s2.id), of(book.rows, s3.id)], ['enrolled', 'assessed', 'enlisted']);
  const sheet = await s.teach.get(`/api/academic/grade-sheets/${s.sections.prog.id}`);
  assert.deepEqual(sheet.rows.map((r) => [r.studentId, r.registration, r.official]).sort(), [[s1.id, 'enrolled', true], [s2.id, 'assessed', false], [s3.id, 'enlisted', false]].sort());
  assert.equal(sheet.notOfficial, 2, '"2 students are not officially enrolled"');
  // Another teacher, and a student, see none of it.
  await assert.rejects(s.teach2.get(`/api/classes/${s.sections.prog.id}/roster`), status(404));
  await assert.rejects(s.teach2.get(`/api/classes/${s.sections.prog.id}/gradebook`), status(404));
  await assert.rejects(s.teach2.get(`/api/academic/grade-sheets/${s.sections.prog.id}`), status(404));
  await assert.rejects((await s.login('stud1')).get(`/api/classes/${s.sections.prog.id}/roster`), status(403));
  // The teacher still grades everyone; nobody is taken out of the class.
  assert.equal(book.rows.length, 3);
});

test('E3: posting skips students not officially enrolled; the override needs a reason; the TOR shows no unposted grade', async () => {
  const s = await school();
  const { s1, s2, s3 } = s.users;
  await s.enrollOfficially(s1);
  const sheetId = await approvedSheet(s, s.sections.prog.id, { [s1.id]: 93, [s2.id]: 88, [s3.id]: 80 });
  // The dean cannot post (no academic.records); the registrar posts the officially enrolled only.
  await assert.rejects(s.dean.post(`/api/academic/grade-sheets/${sheetId}/post`, {}), status(403));
  const posted = await s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, {});
  assert.deepEqual([posted.status, posted.postedNow, posted.skippedNow, posted.unposted], ['posted', 1, 2, 2]);
  const recs = (id) => s.env.db.data.academicRecords.filter((r) => r.studentId === id);
  assert.equal(recs(s1.id).length, 1);
  assert.equal(recs(s2.id).length, 0);
  // Only the posted student hears of it.
  assert.ok(s.env.db.data.notifications.some((n) => n.userId === s1.id && /final grade in PROG1 is posted/.test(n.title)));
  assert.ok(!s.env.db.data.notifications.some((n) => n.userId === s2.id && /final grade in PROG1 is posted/.test(n.title)));
  // The TOR never shows an unposted grade.
  const tor = await s.reg.post('/api/academic/documents', { type: 'tor', studentId: s2.id, reason: 'Registrar\'s file copy' });
  assert.deepEqual(tor.payload.terms, [], 'Ben\'s PROG1 grade is in Learn, not on his record');
  const torAna = await s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, reason: 'Registrar\'s file copy' });
  assert.deepEqual(torAna.payload.terms[0].records.map((r) => [r.courseCode, r.grade]), [['PROG1', 1.5]]);
  // Posting the rest anyway: a reason, per student or for all; audited.
  await assert.rejects(s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, { include: [s2.id] }), status(400, /reason/));
  const more = await s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, { include: [s2.id], reason: 'Promissory note approved by the president' });
  assert.deepEqual([more.postedNow, more.unposted], [1, 1]);
  assert.equal(recs(s2.id).length, 1);
  assert.ok(s.env.db.data.auditLog.some((a) => a.studentId === s2.id && /not officially enrolled: Assessed|not officially enrolled: Enlisted/.test(a.action) && /Promissory note/.test(a.action)));
  assert.equal(more.rows.find((r) => r.studentId === s2.id).override.reason, 'Promissory note approved by the president');
  // Cris, once officially enrolled, is posted without a reason.
  await assert.rejects(s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, {}), status(400, /The student left is not officially enrolled/));
  await s.enrollOfficially(s3);
  const last = await s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, {});
  assert.deepEqual([last.postedNow, last.unposted], [1, 0]);
  await assert.rejects(s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, {}), status(400, /Every grade on this sheet is posted/));
});

test('E3: with "Grades post only for officially enrolled students" off, every grade posts', async () => {
  const s = await school();
  assert.equal(s.env.db.data.academicSettings.postOnlyOfficial, true, 'on by default');
  await s.reg.put('/api/academic/settings', { postOnlyOfficial: false });
  const sheetId = await approvedSheet(s, s.sections.math.id, {});
  const posted = await s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, {});
  assert.deepEqual([posted.postedNow, posted.skippedNow], [3, 0]);
  // Only staff with Academic settings change it.
  await assert.rejects(s.dean.put('/api/academic/settings', { postOnlyOfficial: true }), status(403));
});

test('E2: no order of payment before the free higher education decision; bulk skips are reported', async () => {
  const s = await school();
  const { s1, s2, s3 } = s.users;
  // No citizenship on Ben's record: "Not known", so free higher education needs the registrar.
  await s.reg.put(`/api/academic/students/${s2.id}`, { citizenship: '' });
  // Bulk: Ana and Cris are assessed; Ben is skipped and listed.
  const bulk = await s.reg.post('/api/academic/assessments/bulk', { termId: s.term.id });
  assert.deepEqual([bulk.assessed, bulk.skippedCount, bulk.fheSkipped], [2, 1, 1]);
  assert.equal(bulk.skipped[0].id, s2.id);
  // Assessed by hand, Ben's figures show; the order of payment waits for the decision.
  let f = await s.reg.post(`/api/academic/students/${s2.id}/assess`, { termId: s.term.id });
  assert.equal(f.fhe.basis, 'review');
  assert.match(f.orderBlocked, /Free higher education is not decided for Ben Cruz yet \(Filipino citizen: no citizenship on the record\)/);
  await assert.rejects(s.reg.post(`/api/academic/students/${s2.id}/orders`, { termId: s.term.id }), status(400, /On the student's Fees tab, under Free higher education, complete the record or choose Confirm or Decide/));
  assert.equal(s.env.db.data.ordersOfPayment.length, 0);
  const orders = await s.reg.post('/api/academic/orders/bulk', { termId: s.term.id });
  assert.deepEqual([orders.made, orders.fheSkipped, orders.skipped.map((x) => x.name)], [2, 1, ['Ben Cruz']]);
  assert.match(orders.skipped[0].reason, /not decided/);
  // Decided by the registrar (with the reason): re-assessed, then billed.
  await s.reg.put(`/api/academic/students/${s2.id}/fhe`, { termId: s.term.id, action: 'override', eligible: true, reason: 'PSA birth certificate shows Filipino citizenship' });
  await s.reg.post(`/api/academic/students/${s2.id}/assess`, { termId: s.term.id });
  f = await s.reg.post(`/api/academic/students/${s2.id}/orders`, { termId: s.term.id });
  assert.equal(f.orders[0].total, 100, 'only the fee free higher education does not cover');
  assert.equal(f.orderBlocked, '');
  // Decided "not eligible" is a decision too (an earlier degree: a rule fails).
  await s.reg.put(`/api/academic/students/${s3.id}`, { priorDegree: 'BS Nursing, 2020' });
  await s.reg.post(`/api/academic/students/${s3.id}/assess`, { termId: s.term.id });
  f = await s.reg.post(`/api/academic/students/${s3.id}/orders`, { termId: s.term.id });
  assert.equal(f.orders.find((o) => o.status === 'open').total, 2150, 'tuition 9 units × ₱200, library and insurance');
  // The setting off: billing before the decision is allowed again.
  assert.equal(s.env.db.data.feeSettings.orderAfterFhe, true);
  await s.reg.put(`/api/academic/students/${s1.id}`, { citizenship: '' });
  await s.reg.post(`/api/academic/students/${s1.id}/assess`, { termId: s.term.id });
  await assert.rejects(s.reg.post(`/api/academic/students/${s1.id}/orders`, { termId: s.term.id }), /not decided/);
  await s.reg.put('/api/fees/settings', { orderAfterFhe: false });
  f = await s.reg.post(`/api/academic/students/${s1.id}/orders`, { termId: s.term.id });
  assert.ok(f.orders.some((o) => o.status === 'open'));
});

test('E2: "decided" means confirmed, decided by the registrar, or every rule known', () => {
  const ev = (facts) => fheEvaluate(DEFAULT_FEE_SETTINGS, { semesters: 1, programYears: 4, ...facts });
  assert.equal(fheDecided({ evaluation: ev({ citizenship: 'Filipino' }) }), true);
  assert.equal(fheDecided({ evaluation: ev({}) }), false, 'citizenship not known');
  assert.equal(fheDecided({ evaluation: ev({}), decision: 'eligible' }), true);
  assert.equal(fheDecided({ evaluation: ev({ priorDegree: 'BS Biology' }) }), false, 'not eligible, but citizenship still not known');
  assert.equal(fheDecided({ evaluation: ev({ priorDegree: 'BS Biology' }), decision: 'ineligible' }), true);
});

test('E1: the program is needed before Assess; free higher education reads the first-degree answer and citizenship', async () => {
  const s = await school();
  const { s1 } = s.users;
  await s.reg.put(`/api/academic/students/${s1.id}`, { programId: '' });
  await assert.rejects(s.reg.post(`/api/academic/students/${s1.id}/assess`, { termId: s.term.id }), status(400, /Set Ana Santos's program first/));
  const bulk = await s.reg.post('/api/academic/assessments/bulk', { termId: s.term.id });
  assert.match(bulk.skipped.find((x) => x.id === s1.id).reason, /program first/);
  await s.reg.put(`/api/academic/students/${s1.id}`, { programId: s.bsit.id, firstDegree: 'no' });
  let f = await s.reg.get(`/api/academic/students/${s1.id}/fees?termId=${s.term.id}`);
  const rule = (id) => f.fhe.evaluation.rules.find((r) => r.id === id);
  assert.deepEqual([rule('firstDegree').result, rule('firstDegree').detail], ['fail', 'Answered at registration: already has a bachelor\'s degree']);
  assert.equal(f.fhe.eligible, false);
  await s.reg.put(`/api/academic/students/${s1.id}`, { firstDegree: 'yes', citizenship: 'Foreign national' });
  f = await s.reg.get(`/api/academic/students/${s1.id}/fees?termId=${s.term.id}`);
  assert.deepEqual([rule('firstDegree').result, rule('citizen').result], ['pass', 'fail']);
  await assert.rejects(s.reg.put(`/api/academic/students/${s1.id}`, { firstDegree: 'maybe' }), /yes, no/);
  assert.ok(s.env.db.data.auditLog.some((a) => a.studentId === s1.id && /first undergraduate degree/.test(a.action)));
});

test('E4: a document request with a fee makes an order of payment; the cashier\'s O.R. marks it paid', async () => {
  const s = await school();
  const { s1 } = s.users;
  const stud = await s.login('stud1');
  // Without a revenue item for the fee, the request waits; the registrar makes the order later.
  const early = await stud.post('/api/academic/my/requests', { type: 'cog', purpose: 'Scholarship' });
  assert.deepEqual([early.status, early.order], ['requested', null]);
  await assert.rejects(s.reg.post(`/api/academic/requests/${early.id}/order`, {}), /no revenue item yet/);
  await assert.rejects(s.reg.put('/api/academic/settings', { feeItems: { tor: 'nothing' } }), /not in Finance's fee list/);
  await s.reg.put('/api/academic/settings', { feeItems: { tor: s.item('Transcript of records'), cog: s.item('Certification fee') } });
  const late = await s.reg.post(`/api/academic/requests/${early.id}/order`, {});
  assert.match(late.order.no, /^OP/);
  // A request now: the order at once, in the same number series as assessments', in the cashier's queue.
  const req = await stud.post('/api/academic/my/requests', { type: 'tor', copies: 2, purpose: 'Employment' });
  assert.deepEqual([req.fee, req.status, req.order.status, req.order.total], [300, 'requested', 'open', 300]);
  const queue = await s.cash.get('/api/finance/orders-of-payment');
  const op = queue.rows.find((o) => o.id === req.order.id);
  assert.deepEqual([op.kind, op.kindLabel, op.requestRef, op.lines[0].code], ['document', 'Document request', req.refNo, '40201040']);
  assert.equal((await stud.get('/api/academic/my/requests')).find((x) => x.id === req.id).order.no, op.no, 'the student sees the number to pay with');
  const byReg = await s.reg.post('/api/academic/requests', { studentId: s1.id, type: 'cog', purpose: 'Board exam' });
  assert.ok(s.env.db.data.notifications.some((n) => n.userId === s1.id && n.title.startsWith(`Order of payment ${byReg.order.no}`)), 'told when the registrar files it');
  // Typing an O.R. is off by default.
  await assert.rejects(s.reg.put(`/api/academic/requests/${req.id}`, { action: 'pay', orNo: '1234' }), /Recording an O\.R\. issued outside ATLAS is off/);
  await assert.rejects(s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, requestId: req.id }), /not paid yet: the cashier/);
  // The cashier's O.R.: the request is paid and moves on; the registrar and the student are told.
  const paid = await s.cash.post(`/api/finance/orders-of-payment/${op.id}/receipt`, { mode: 'cash' });
  let r = (await s.reg.get('/api/academic/requests?status=open')).find((x) => x.id === req.id);
  assert.deepEqual([r.status, r.orNo, r.paidVia, r.order.status], ['paid', paid.receipt.no, 'cashier', 'paid']);
  const rec = s.env.db.data.finReceipts.find((x) => x.id === paid.receipt.id);
  assert.deepEqual(rec.lines.map((l) => [l.code, l.amount]), [['40201040', 300]], 'the fee goes to its revenue item');
  assert.ok(s.env.db.data.notifications.some((n) => n.userId === s1.id && /is received/.test(n.title)));
  // The registrar prints it from the paid request; the footer note names the request.
  const doc = await s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, requestId: req.id });
  assert.equal(doc.note, `Request ${req.refNo}, O.R. ${paid.receipt.no}`);
  // The O.R. cancelled before the request moved on: unpaid again.
  const req2 = await stud.post('/api/academic/my/requests', { type: 'cog', purpose: 'Visa' });
  const paid2 = await s.cash.post(`/api/finance/orders-of-payment/${req2.order.id}/receipt`, { mode: 'cash' });
  await s.cash.post(`/api/finance/receipts/${paid2.receipt.id}/cancel`, { reason: 'Wrong payor' });
  r = (await stud.get('/api/academic/my/requests')).find((x) => x.id === req2.id);
  assert.deepEqual([r.status, r.orNo], ['requested', '']);
  // Withdrawing an unpaid request cancels its order of payment.
  const req3 = await stud.post('/api/academic/my/requests', { type: 'cog', purpose: 'Visa' });
  await stud.post(`/api/academic/my/requests/${req3.id}/cancel`, {});
  assert.ok(s.env.db.data.ordersOfPayment.find((o) => o.id === req3.order.id).cancelledAt);
});

test('E4: payments made outside ATLAS only with the setting, with a reason, audited; the open order is cancelled', async () => {
  const s = await school();
  await s.reg.put('/api/academic/settings', { feeItems: { tor: s.item('Transcript of records') } });
  const req = await s.reg.post('/api/academic/requests', { studentId: s.users.s1.id, type: 'tor', purpose: 'Transfer' });
  assert.equal(req.order.status, 'open');
  await s.reg.put('/api/academic/settings', { recordOutsidePayments: true });
  await assert.rejects(s.reg.put(`/api/academic/requests/${req.id}`, { action: 'pay', orNo: '7001' }), /reason/);
  const r = await s.reg.put(`/api/academic/requests/${req.id}`, { action: 'pay', orNo: '7001', payReason: 'Paid at the satellite office during the outage' });
  assert.deepEqual([r.status, r.orNo, r.paidVia, r.order.status], ['paid', '7001', 'outside', 'cancelled']);
  assert.ok(s.env.db.data.auditLog.some((a) => /payment made outside ATLAS/.test(a.action) && /outage/.test(a.action)));
  // Only staff with Academic settings turn it on.
  await assert.rejects(s.dean.put('/api/academic/settings', { recordOutsidePayments: true }), status(403));
});

test('E5: printing a TOR needs a request in the right state or a reason; holds block release and printing', async () => {
  const s = await school();
  const { s1, s2 } = s.users;
  await assert.rejects(s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id }), status(400, /printed from the student's request .* or with the reason/));
  const filed = await s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, reason: 'Official request from another school' });
  assert.equal(filed.note, 'Printed without a request: Official request from another school');
  assert.ok(s.env.db.data.auditLog.some((a) => a.studentId === s1.id && /Issued Transcript of Records .*Official request from another school/.test(a.action)));
  // A request for another document, or already released, does not do.
  await s.reg.put('/api/academic/settings', { fees: { gmc: 0 } });
  const free = await s.reg.post('/api/academic/requests', { studentId: s1.id, type: 'gmc', purpose: 'Scholarship' });
  assert.equal(free.status, 'paid', 'no fee: ready to prepare');
  await assert.rejects(s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, requestId: free.id }), /is for a Certificate of Good Moral Character/);
  // Holds: the registrar and the accounting office (Finance) put them; teachers and students cannot.
  const accountingHold = await s.acct.post('/api/holds', { studentId: s1.id, office: 'Accounting', reason: 'Unsettled balance from last term' });
  assert.equal(accountingHold.placedBy, 'Andy Accountant');
  await assert.rejects(s.acct.post('/api/holds', { studentId: s1.id, office: 'Canteen', reason: 'Unpaid snacks' }), /Pick the office/);
  await assert.rejects(s.cash.post('/api/holds', { studentId: s1.id, office: 'Accounting', reason: 'No permission' }), status(403));
  await assert.rejects(s.teach.post('/api/holds', { studentId: s1.id, office: 'Library', reason: 'Overdue book' }), status(403));
  await assert.rejects((await s.login('stud1')).post('/api/holds', { studentId: s1.id, office: 'Library', reason: 'Overdue book' }), status(403));
  // While a hold is active: no release, no print, unless overridden with a reason (audited).
  await s.reg.put(`/api/academic/requests/${free.id}`, { action: 'process' });
  await s.reg.put(`/api/academic/requests/${free.id}`, { action: 'ready' });
  await assert.rejects(s.reg.put(`/api/academic/requests/${free.id}`, { action: 'release' }), status(409, /Ana Santos has a hold \(Accounting: Unsettled balance from last term\)/));
  await assert.rejects(s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, reason: 'Registrar\'s file copy' }), status(409, /not printed while a hold is active/));
  const over = await s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, reason: 'Registrar\'s file copy', overrideHold: 'Kept in the registrar\'s file only' });
  assert.match(over.note, /Hold overridden \(Accounting\): Kept in the registrar's file only/);
  const released = await s.reg.put(`/api/academic/requests/${free.id}`, { action: 'release', releasedTo: 'Ana Santos', overrideHold: 'Needed for a scholarship deadline today' });
  assert.equal(released.status, 'released');
  assert.ok(s.env.db.data.auditLog.filter((a) => a.studentId === s1.id && /despite a hold/.test(a.action)).length === 2);
  // The student sees their own holds and which office to see; never another student's.
  const stud1 = await s.login('stud1');
  const mine = await stud1.get('/api/academic/my/holds');
  assert.deepEqual(mine.holds.map((h) => [h.office, h.reason]), [['Accounting', 'Unsettled balance from last term']]);
  assert.equal((await stud1.get('/api/academic/my/record')).holds.length, 1);
  assert.deepEqual((await (await s.login('stud2')).get('/api/academic/my/holds')).holds, []);
  await assert.rejects(stud1.get(`/api/academic/students/${s2.id}`), status(403));
  await assert.rejects(stud1.get('/api/holds'), status(403));
  // The registrar sees the hold on the record, and lifts it.
  const rec = await s.reg.get(`/api/academic/students/${s1.id}`);
  assert.equal(rec.holds[0].office, 'Accounting');
  await s.reg.post(`/api/holds/${accountingHold.id}/lift`, { note: 'Paid at the cashier' });
  assert.deepEqual((await stud1.get('/api/academic/my/holds')).holds, []);
  await s.reg.post('/api/academic/documents', { type: 'tor', studentId: s1.id, reason: 'Registrar\'s file copy' });
});

test('E5: a hold never hides grades: declined pending the DPO (locked off, whatever is stored)', async () => {
  const s = await school();
  const { s1 } = s.users;
  await s.reg.put('/api/academic/settings', { postOnlyOfficial: false });
  const sheetId = await approvedSheet(s, s.sections.prog.id, { [s1.id]: 91 });
  await s.reg.post(`/api/academic/grade-sheets/${sheetId}/post`, {});
  await s.reg.post('/api/holds', { studentId: s1.id, office: 'Library', reason: 'Two overdue books' });
  const stud = await s.login('stud1');
  const shown = async () => {
    const rec = await stud.get('/api/academic/my/record');
    assert.equal(rec.terms.length, 1);
    assert.equal(rec.gradesHidden, undefined);
    const g = (await stud.get('/api/my/grades')).find((x) => x.class.id === s.sections.prog.id);
    assert.deepEqual([g.finalGrade, g.gradeHidden], [91, false]);
    assert.equal((await stud.get('/api/academic/my/holds')).gradesHidden, false);
  };
  // Off (the only value): the grades show, with the hold.
  assert.equal(s.env.db.data.academicSettings.holdsHideGrades, false);
  await shown();
  // Turning it on is refused, by the registrar and by an administrator; off is accepted.
  for (const who of [s.reg, s.admin]) {
    await assert.rejects(who.put('/api/academic/settings', { holdsHideGrades: true }), (err) => err.status === 400 && /Declined pending the DPO's answer/.test(err.message));
  }
  await s.reg.put('/api/academic/settings', { holdsHideGrades: false });
  assert.equal(s.env.db.data.academicSettings.holdsHideGrades, false);
  // Stored on by an older version or by hand: still off, and the next save writes it off.
  s.env.db.data.academicSettings.holdsHideGrades = true;
  await shown();
  await s.reg.put('/api/academic/settings', { incDays: 365 });
  assert.equal(s.env.db.data.academicSettings.holdsHideGrades, false);
  // Neither the Settings center nor the settings catalog offers it.
  assert.ok(!SETTINGS.some(([area, path]) => area === 'academic' && path === 'holdsHideGrades'));
  assert.doesNotMatch(JSON.stringify(await s.admin.get('/api/admin/config')), /holdsHideGrades/);
  assert.doesNotMatch(JSON.stringify(await s.admin.get('/api/admin/config/export')), /holdsHideGrades/);
});

test('E6: the FHE billing CSV takes the officially enrolled by default, the assessed when asked', async () => {
  const s = await school();
  const { s1, s2 } = s.users;
  await s.enrollOfficially(s1);
  await s.reg.post(`/api/academic/students/${s2.id}/assess`, { termId: s.term.id });
  const list = await s.reg.get(`/api/academic/reports/enrollment-list?termId=${s.term.id}`);
  assert.deepEqual(list.rows.map((r) => r.registration).sort(), ['assessed', 'enlisted', 'enrolled']);
  assert.deepEqual(fheBillingRows(list.rows).map((r) => r.studentId), [s1.id]);
  assert.deepEqual(fheBillingRows(list.rows, { includeAssessed: true }).map((r) => r.studentId).sort(), [s1.id, s2.id].sort());
});

test('E7: a more specific schedule that lacks kinds of fees the general one has is warned about at Submit and Approve', async () => {
  const s = await school();
  const cs = await s.reg.post('/api/fees/schedules', { termId: s.term.id, programId: s.bscs.id, name: 'BSCS', lines: [{ kind: 'tuition', label: 'Tuition', amount: 250, itemId: s.item('Tuition fee') }] });
  assert.deepEqual(cs.warnings, [
    'This schedule has no miscellaneous fees; the general one does (General). The students it covers would not be charged them.',
    'This schedule has no other school fees; the general one does (General). The students it covers would not be charged them.',
  ]);
  const submitted = await s.reg.post(`/api/fees/schedules/${cs.id}/submit`);
  assert.equal(submitted.warnings.length, 2, 'the accountant sees them before approving');
  assert.match(submitted.trail.at(-1).note, /no miscellaneous fees/);
  const approved = await s.acct.post(`/api/fees/schedules/${cs.id}/approve`);
  assert.match(approved.trail.at(-1).note, /no miscellaneous fees/);
  // A general schedule, or a specific one with every kind, has none.
  assert.deepEqual((await s.reg.get(`/api/fees/schedules/${s.general.id}`)).warnings, []);
  const full = await s.reg.post('/api/fees/schedules', { termId: s.term.id, programId: s.bsit.id, lines: s.lines() });
  assert.deepEqual(full.warnings, []);
});

test('E8: students ask only for subjects of their curriculum or program; without a program, a clear message', async () => {
  const env = setup();
  const f = await seed(env);
  const other = await f.admin.post('/api/admin/programs', { code: 'BSBA', name: 'BS Business Administration' });
  const ba = await f.admin.post('/api/admin/courses', { code: 'BA101', title: 'Principles of Management', units: 3, programIds: [other.id] });
  const baSec = await f.admin.post('/api/admin/sections', { courseId: ba.id, termId: f.term.id, name: 'A', teacherId: f.teachers.t1.id, capacity: 30, meetings: [{ day: 6, start: '08:00', end: '09:00' }] });
  const stud1 = await f.login('stud1');
  await assert.rejects(stud1.post('/api/enrollment', { sectionId: baSec.id }), status(400, /BA101 is not in your curriculum or your program \(GEN\)/));
  const cat = await stud1.get(`/api/enrollment/catalog?termId=${f.term.id}`);
  assert.match(cat.sections.find((x) => x.id === baSec.id).eligibility.reason, /not in your curriculum/);
  // In the student's curriculum: allowed even when the course is not offered to the program.
  const dean = env.client();
  await f.admin.post('/api/admin/users', { role: 'dean', username: 'dean', name: 'Dean', password: PW, mustChangePassword: false });
  await dean.post('/api/hub/login', { username: 'dean', password: PW });
  let cur = await dean.post('/api/academic/curricula', { programId: f.program.id, series: '2026', years: 1 });
  cur = await dean.put(`/api/academic/curricula/${cur.id}`, { terms: [{ year: 1, term: '1', courseIds: [f.courses.prog1.id, ba.id] }] });
  await dean.post(`/api/academic/curricula/${cur.id}/post`);
  await f.admin.put(`/api/academic/students/${f.students.s1.id}`, { curriculumId: cur.id });
  assert.equal((await stud1.post('/api/enrollment', { sectionId: baSec.id })).status, 'pending');
  // No program: told to ask the registrar.
  env.db.data.users.find((u) => u.id === f.students.s2.id).programId = null;
  await assert.rejects((await f.login('stud2')).post('/api/enrollment', { sectionId: f.sections.prog2.id }), /Your program is not set yet, so ATLAS cannot tell which subjects are yours\. Ask the registrar to set your program/);
  // The registrar still adds anyone; the setting off lifts the rule.
  assert.equal((await f.admin.post('/api/admin/enrollments', { studentId: f.students.s2.id, sectionId: baSec.id })).status, 'enrolled');
  assert.equal(env.db.data.settings.enrollment.programCoursesOnly, true);
  await f.admin.put('/api/admin/settings', { enrollment: { requireApproval: true, allowWaitlist: true, waitlistLimit: 10, maxUnits: 24, programCoursesOnly: false } });
  assert.equal((await (await f.login('stud3')).post('/api/enrollment', { sectionId: baSec.id })).status, 'pending');
  // A screen that does not send it keeps it.
  await f.admin.put('/api/admin/settings', { enrollment: { requireApproval: true, allowWaitlist: true, waitlistLimit: 10, maxUnits: 24 } });
  assert.equal(env.db.data.settings.enrollment.programCoursesOnly, false);
});

test('E10: work due before the student enrolled reads "due before you enrolled", not overdue, and is not in the to-do', async () => {
  let now = new Date('2026-08-10T10:00:00');
  const env = setup({ clock: () => now });
  const f = await seed(env);
  const t1 = await f.login('teach1');
  const early = await t1.post(`/api/classes/${f.sections.prog2.id}/assignments`, { title: 'Week 1 reflection', points: 10, published: true, dueAt: '2026-08-12T17:00', allowLate: true });
  const later = await t1.post(`/api/classes/${f.sections.prog2.id}/assignments`, { title: 'Week 3 lab', points: 10, published: true, dueAt: '2026-08-30T17:00' });
  // Ana joins on the 14th, after the first was due.
  now = new Date('2026-08-14T09:00:00');
  await f.admin.post('/api/admin/enrollments', { studentId: f.students.s1.id, sectionId: f.sections.prog2.id, force: true });
  const env1 = env.db.data.enrollments.find((e) => e.studentId === f.students.s1.id && e.sectionId === f.sections.prog2.id);
  env1.history[0].at = new Date('2026-08-14T09:00:00').toISOString();
  env1.createdAt = env1.history[0].at;
  const stud = await f.login('stud1');
  const list = await stud.get(`/api/classes/${f.sections.prog2.id}/assignments`);
  assert.deepEqual(list.map((a) => [a.title, a.beforeEnrolled]), [['Week 1 reflection', true], ['Week 3 lab', false]]);
  const home = await stud.get('/api/home');
  assert.deepEqual(home.due.map((a) => a.id), [later.id], 'not in the to-do (late work is accepted, yet it is not overdue for her)');
  assert.equal(home.due.some((a) => a.overdue), false);
  assert.ok(early.id);
});

test('E11: UniFAST import "Add missing grants from the file": off by default; creates the grant for a validated match with none; audited', async () => {
  const s = await school();
  const { s1, s2, s3 } = s.users;
  const no = (u) => s.env.db.data.users.find((x) => x.id === u.id).studentNo;
  await s.reg.post(`/api/academic/students/${s1.id}/grants`, { termId: s.term.id, type: 'tes', mode: 'amount', value: 100, covers: [] });
  const csv = ['Student Number,Surname,Given Name,Remarks,TES Amount', `${no(s1)},Santos,Ana,Validated,5000`, `${no(s2)},Cruz,Ben,Validated,7500`, `${no(s3)},Reyes,Cris,Not validated,7500`].join('\n');
  // Off: Ben has no TES on record, so his row is only noted.
  let p = await s.reg.post('/api/academic/unifast/preview', { csv, termId: s.term.id, target: 'tes' });
  assert.deepEqual([p.addMissing, p.counts.added, p.rows[1].apply], [false, 0, false]);
  // On: Ben's validated row adds his grant (the file's amount); Cris, not validated, gets none.
  p = await s.reg.post('/api/academic/unifast/preview', { csv, termId: s.term.id, target: 'tes', addMissing: true });
  assert.deepEqual(p.rows.map((r) => [r.studentId, Boolean(r.add), r.apply]), [[s1.id, false, true], [s2.id, true, true], [s3.id, false, false]]);
  assert.equal(p.rows[1].note, 'Tertiary Education Subsidy (TES) added from the file: ₱7,500.00');
  assert.equal(s.env.db.data.grants.filter((g) => g.studentId === s2.id).length, 0, 'a preview saves nothing');
  const done = await s.reg.post('/api/academic/unifast/import', { csv, termId: s.term.id, target: 'tes', addMissing: true, fileName: 'tes-2026.csv' });
  assert.equal(done.counts.added, 1);
  const g = s.env.db.data.grants.find((x) => x.studentId === s2.id);
  assert.deepEqual([g.type, g.mode, g.value, g.sponsor, g.unifast.result], ['tes', 'amount', 7500, 'CHED-UniFAST', 'validated']);
  assert.ok(s.env.db.data.auditLog.some((a) => a.studentId === s2.id && /from UniFAST's file \(tes-2026\.csv\)/.test(a.action)));
  assert.ok(s.env.db.data.auditLog.some((a) => /1 grants added from the file \(Add missing grants on\)/.test(a.action)));
  assert.equal(s.env.db.data.grants.some((x) => x.studentId === s3.id), false);
  // No amount in the file: the amount given for added grants, else the row is only noted.
  const bare = ['Student Number,Surname,Given Name,Remarks', `${no(s3)},Reyes,Cris,Validated`].join('\n');
  p = await s.reg.post('/api/academic/unifast/preview', { csv: bare, termId: s.term.id, target: 'tes', addMissing: true });
  assert.match(p.rows[0].note, /no amount in the file/);
  p = await s.reg.post('/api/academic/unifast/preview', { csv: bare, termId: s.term.id, target: 'tes', addMissing: true, missingAmount: '6000' });
  assert.equal(p.rows[0].add.amount, 6000);
});

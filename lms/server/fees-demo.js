// Fees demo data, added after Finance's (server/finance-demo.js: its fee list and the cashier's
// booklet) and made the way real work is, through the routes as the registrar, the accountant and
// the cashier: a demo fee schedule for the demo's current term with example amounts (approved),
// a more specific one for BSCS (approved) and one for first-year BSA waiting for the accountant;
// assessments of the main campus's enlisted students (free higher education for most, one
// student with an earlier degree who pays, one with a TES grant), an order of payment paid with a
// demo official receipt and one unpaid, and a UniFAST validation file. Every record is demo: true
// and goes with the demo (server/fees.js removeFeesDemo).
import { FEE_COLLECTIONS } from './fees.js';

export function addFeesDemo(data, ctx) {
  const before = Object.fromEntries([...FEE_COLLECTIONS, 'finReceipts', 'finAudit', 'auditLog'].map((k) => [k, new Set((data[k] || []).map((x) => x.id))]));
  const by = (username, role) => data.users.find((u) => u.demo && u.role === role && (u.username === username || u.username === `${username}2`));
  const registrar = by('registrar.demo', 'registrar');
  const accountant = by('accountant.demo', 'accountant');
  const cashier = by('cashier.demo', 'cashier');
  const term = data.terms.find((t) => t.demo && t.id === data.settings.currentTermId) || data.terms.find((t) => t.demo && t.name === 'Demo: Current Term');
  if (!registrar || !accountant || !cashier || !term) return;
  const main = data.campuses[0];
  const as = (u) => ({ post: (p, b = {}) => ctx.invoke(u, 'POST', p, b), put: (p, b = {}) => ctx.invoke(u, 'PUT', p, b) });
  const R = as(registrar);
  const A = as(accountant);
  const C = as(cashier);
  // The registrar works at two campuses: the demo's fees are at the first.
  const keepCampus = registrar.activeCampusId;
  registrar.activeCampusId = main.id;
  // One save at the end (the demo route saves), not one per step.
  const save = ctx.db.save;
  ctx.db.save = () => {};
  try {
    const item = (name) => data.finSettings.revenueItems.find((r) => r.name.startsWith(name))?.id || null;
    const tuition = item('Tuition fee');
    const lab = item('Laboratory fee');
    const misc = item('Miscellaneous fees');
    const other = item('Other school fees');
    const kits = item('Uniforms and kits');
    const course = (code) => data.courses.find((c) => c.demo && (c.code === code || c.code === `${code}-DEMO`));
    const program = (code) => data.programs.find((p) => p.demo && (p.code === code || p.code === `${code}-DEMO`));

    // ----- Fee schedules (example amounts, to be replaced with the school's own) -----
    const lines = (labRate = 300) => [
      { kind: 'tuition', label: 'Tuition', amount: 200, itemId: tuition },
      { kind: 'lab', label: 'Laboratory fee', amount: labRate, itemId: lab },
      { kind: 'misc', label: 'Library fee', amount: 250, itemId: misc },
      { kind: 'misc', label: 'Athletic fee', amount: 150, itemId: misc },
      { kind: 'misc', label: 'Medical and dental fee', amount: 100, itemId: misc },
      { kind: 'misc', label: 'Registration fee', amount: 100, itemId: misc },
      { kind: 'misc', label: 'School ID fee', amount: 150, itemId: misc },
      { kind: 'misc', label: 'Guidance fee', amount: 50, itemId: misc },
      { kind: 'misc', label: 'Cultural fee', amount: 50, itemId: misc },
      { kind: 'misc', label: 'Development fee', amount: 300, itemId: misc },
      { kind: 'other', label: 'Computer fee', amount: 300, itemId: other },
      ...(course('NSTP1') ? [{ kind: 'subject', label: 'NSTP kit', amount: 150, itemId: kits, courseId: course('NSTP1').id }] : []),
      ...(course('PE101') ? [{ kind: 'subject', label: 'PE uniform', amount: 350, itemId: kits, courseId: course('PE101').id }] : []),
    ];
    const general = R.post('/api/fees/schedules', { termId: term.id, name: 'Demo fee schedule (example amounts)', lines: lines() });
    R.post(`/api/fees/schedules/${general.id}/submit`);
    A.post(`/api/fees/schedules/${general.id}/approve`);
    if (program('BSCS')) {
      const cs = R.post('/api/fees/schedules', { termId: term.id, programId: program('BSCS').id, name: 'Demo: BSCS (example amounts, a higher laboratory fee)', lines: lines(400) });
      R.post(`/api/fees/schedules/${cs.id}/submit`);
      A.post(`/api/fees/schedules/${cs.id}/approve`);
    }
    if (program('BSA')) {
      const bsa = R.post('/api/fees/schedules', { termId: term.id, programId: program('BSA').id, yearLevel: '1', name: 'Demo: BSA first year (example amounts, field laboratory)', lines: [...lines(350), { kind: 'other', label: 'Field laboratory supplies', amount: 250, itemId: other }] });
      R.post(`/api/fees/schedules/${bsa.id}/submit`); // waiting for the accountant
    }

    // ----- Students -----
    const student = (username) => data.users.find((u) => u.demo && u.role === 'student' && (u.username === username || u.username === `${username}2`));
    const profile = (st) => data.studentProfiles.find((p) => p.studentId === st.id);
    const rafael = student('rafael.demo'); // an earlier bachelor's degree: not eligible for free higher education
    if (rafael && profile(rafael)) profile(rafael).priorDegree = 'BS Biology, 2021';
    const kevin = student('kevin.demo'); // left enlisted, not assessed (for the guides' walkthrough)
    const camille = student('camille.navarro'); // a TES grant
    const joshua = student('joshua.manalo'); // an unpaid order of payment
    const carlo = student('student.demo');

    if (camille) R.post(`/api/academic/students/${camille.id}/grants`, { termId: term.id, type: 'tes', mode: 'amount', value: 500, covers: ['subject', 'other'], sponsor: 'CHED-UniFAST', reference: 'TES-DEMO-0042' });
    if (carlo) R.put(`/api/academic/students/${carlo.id}/fhe`, { termId: term.id, action: 'confirm' });
    if (rafael) R.put(`/api/academic/students/${rafael.id}/fhe`, { termId: term.id, action: 'confirm' });

    const enlisted = new Set(data.enrollments.filter((e) => e.termId === term.id && e.status === 'enrolled').map((e) => e.studentId));
    const students = data.users.filter((u) => u.demo && u.role === 'student' && u.status === 'active' && u.campusIds?.[0] === main.id && enlisted.has(u.id));
    students.forEach((st, i) => {
      if (st === kevin || (i % 9 === 4 && ![rafael, camille, joshua, carlo].includes(st))) return;
      try {
        R.post(`/api/academic/students/${st.id}/assess`, { termId: term.id });
      } catch {
        // No schedule fits (e.g. first-year BSA, still waiting for approval): left enlisted.
      }
    });

    // ----- Orders of payment: Rafael pays at the cashier; Joshua has not yet -----
    if (rafael) {
      R.post(`/api/academic/students/${rafael.id}/orders`, { termId: term.id });
      const op = data.ordersOfPayment.find((o) => o.studentId === rafael.id && !o.cancelledAt);
      if (op) C.post(`/api/finance/orders-of-payment/${op.id}/receipt`, { mode: 'cash' });
    }
    if (joshua && data.assessments.some((a) => a.studentId === joshua.id && a.status === 'current' && a.net > 0)) R.post(`/api/academic/students/${joshua.id}/orders`, { termId: term.id });

    // ----- UniFAST's validation of the TES grantee (a made-up file) -----
    if (camille?.studentNo) {
      const csv = `Student ID,Last Name,First Name,Validation Status\n${camille.studentNo},Navarro,Camille,Validated\n0000-0000,Dela Cruz,Juana,Validated\n`;
      R.post('/api/academic/unifast/import', { csv, fileName: 'demo-unifast-tes-validation.csv', termId: term.id, target: 'tes' });
    }
  } finally {
    ctx.db.save = save;
    if (keepCampus === undefined) delete registrar.activeCampusId;
    else registrar.activeCampusId = keepCampus;
  }
  // Mark everything made here as demo data.
  for (const [k, ids] of Object.entries(before)) for (const x of data[k] || []) if (!ids.has(x.id)) x.demo = true;
}

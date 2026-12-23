// Fees and free higher education (UIS-PL-11, 26, 28, 29, 38, 39, 51; ACADEMIC-PLAN phases 5 and 8):
//  - fee schedules per term, campus, program and year level, each line linked to a Finance revenue
//    item and marked covered by Free Higher Education (RA 10931) or not; prepared and submitted by
//    the registrar (academic.fees), approved and so locked by the accountant (academic.fees.approve);
//  - the registration of a student for a term: enlisted → assessed → officially enrolled, with the
//    assessment frozen as a snapshot (re-assessing keeps the old one, superseded);
//  - free higher education eligibility (rules as settings, the registrar's confirmation or override
//    with a reason), scholarships and grants after it, and UniFAST's validation file;
//  - orders of payment from the assessment, paid at Finance's cashier with an official receipt
//    (server/finance-cash.js), whose payment flows back to the registration;
//  - students' own assessment, and the reports.
// Every legal rule is a default to confirm with CBSUA (shared/fees.js).
//
// Access: /api/fees/… ('fees' routes, server/api.js) is the fee schedules and their rules, reached
// from Academic (the registrar) and from Finance (the accountant) with whichever session the browser
// has; /api/academic/… the registrar's student work and students' self-service; /api/finance/… the
// cashier's queue of orders of payment.
import { randomUUID } from 'node:crypto';
import { HttpError, text, trimAcademicLog, rowsWith, findBy } from './util.js';
import { userCan } from '../shared/roles.js';
import { canReach, inCampus } from './campus.js';
import { nextNumber } from './numbering.js';
import { decidersFor, EMPLOYEE_ROLES } from './notifications.js';
import { yearLabel } from '../shared/academic.js';
import { t } from './validate.js';
import {
  FEE_KINDS, round2, sum2, moneyProblem, peso, fheDefault, matchSchedule, loadOf, computeLines, applyDeductions, officialBy, fheEvaluate,
  mergeFeeSettings, UNIFAST_COLUMNS, UNIFAST_LIMITS, OFFICIAL_VIA, REGISTRATION_STATUS, SCHEDULE_STATUS, specificity,
  generalScheduleFor, missingKindWarnings, fheDecided, ORDER_FOR,
  otherFundText,
} from '../shared/fees.js';
import { parseCsv } from '../shared/csv.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const iso = () => new Date().toISOString();
const byId = (list, id) => (id ? list.find((x) => x.id === id) : undefined);
const STAFF = ['admin', 'registrar', 'dean'];
const KINDS = FEE_KINDS.map((k) => k.id);
const MAX_LINES = 60;

export function registerFeeRoutes(route, ctx) {
  const data = () => ctx.db.data;
  const save = () => ctx.db.save();
  const S = () => data().feeSettings;

  // Academic's log (server/academic.js): about a student (studentId) or a schedule (scheduleId).
  function audit(user, action, detail = {}) {
    data().auditLog.push({ id: randomUUID(), at: iso(), by: user?.name || 'System', byId: user?.id || null, action, kind: 'fees', ...detail });
    trimAcademicLog(data());
  }
  const tell = (to, user, entry) => ctx.notify?.(to.filter((id) => id !== user?.id), entry, { actorId: user?.id || null });

  // ----- Lookups -----
  const termName = (id) => byId(data().terms, id)?.name || '';
  const programOf = (id) => byId(data().programs, id);
  const campusName = (id) => byId(data().campuses, id)?.name || '';
  const campusOf = (u) => u?.campusIds?.[0] || null;
  const profileOf = (studentId) => findBy(data().studentProfiles, 'studentId', studentId) || null;
  const revenueItem = (id) => (data().finSettings.revenueItems || []).find((r) => r.id === id) || null;
  const student = (id) => {
    const st = byId(data().users, id);
    return st?.role === 'student' ? st : null;
  };
  const studentName = (id) => byId(data().users, id)?.name || '(removed account)';
  const currentTermId = () => data().settings.currentTermId;
  const termOr = (termId) => {
    const id = termId || currentTermId();
    if (!byId(data().terms, id)) fail('Pick a term.');
    return id;
  };

  // A student staff may work on: at one of their campuses (Academic's rule).
  function reachStudent(user, id) {
    const st = student(id);
    if (!st) fail('Student not found.', 404);
    if (user.role === 'student') {
      if (st.id !== user.id) fail('Student not found.', 404);
    } else if (!STAFF.includes(user.role) || !canReach(data(), user, st)) fail('Student not found.', 404);
    return st;
  }
  const reachCampus = (user, campusId) => user.role === 'admin' || inCampus(user, campusId);

  // ----- Settings: the rules (each to confirm with CBSUA) -----
  const feeStaff = (u) => ['academic.fees', 'academic.fees.approve', 'academic.view', 'finance.collect'].some((p) => userCan(u, p));
  route('GET', '/api/fees/settings', 'fees', ({ user }) => {
    if (!feeStaff(user)) fail('Your account does not have access to this.', 403);
    return S();
  });
  route('PUT', '/api/fees/settings', 'fees:academic.fees', ({ user, body }) => {
    const s = structuredClone(S());
    if ('labFeeBasis' in body) {
      if (!['unit', 'subject'].includes(body.labFeeBasis)) fail('Laboratory fees are per laboratory unit or per subject with a laboratory.');
      s.labFeeBasis = body.labFeeBasis;
    }
    if ('enrollRule' in body) {
      if (!['full', 'downpayment'].includes(body.enrollRule)) fail('Officially enrolled: paid in full, or after a down payment.');
      s.enrollRule = body.enrollRule;
    }
    if ('orderAfterFhe' in body) s.orderAfterFhe = Boolean(body.orderAfterFhe) && body.orderAfterFhe !== 'false';
    if ('downPaymentPercent' in body) {
      const n = Number(body.downPaymentPercent);
      if (body.downPaymentPercent === '' || !Number.isInteger(n) || n < 1 || n > 100) fail('The down payment is a whole percentage from 1 to 100.');
      s.downPaymentPercent = n;
    }
    if (body.fhe && typeof body.fhe === 'object') {
      for (const k of ['citizen', 'firstDegree', 'residency', 'notDisqualified']) if (k in body.fhe) s.fhe[k] = Boolean(body.fhe[k]) && body.fhe[k] !== 'false';
      for (const [k, min, max, label] of [['extraYears', 0, 5, 'Years allowed beyond the program length'], ['programYears', 1, 8, 'The program length without a curriculum']]) {
        if (!(k in body.fhe)) continue;
        const n = Number(body.fhe[k]);
        if (body.fhe[k] === '' || !Number.isInteger(n) || n < min || n > max) fail(`${label} must be a whole number from ${min} to ${max}.`);
        s.fhe[k] = n;
      }
      if ('disqualifications' in body.fhe) {
        if (!Array.isArray(body.fhe.disqualifications) || body.fhe.disqualifications.length > 30) fail('At most 30 reasons for disqualification.');
        s.fhe.disqualifications = [...new Set(body.fhe.disqualifications.map((x) => text(x, 160)).filter(Boolean))];
      }
    }
    if ('grantTypes' in body) {
      if (!Array.isArray(body.grantTypes) || !body.grantTypes.length || body.grantTypes.length > 40) fail('Keep between 1 and 40 scholarship and grant types.');
      const seen = new Set();
      s.grantTypes = body.grantTypes.map((g) => {
        const label = text(g.label, 120);
        if (!label) fail('Each scholarship or grant type needs a name.');
        let id = text(g.id, 30).toLowerCase().replace(/[^a-z0-9-]/g, '') || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || randomUUID().slice(0, 8);
        while (seen.has(id)) id = `${id.slice(0, 24)}-${randomUUID().slice(0, 4)}`;
        seen.add(id);
        return { id, label };
      });
      for (const g of data().grants.filter((x) => x.status === 'active')) if (!seen.has(g.type)) fail(`"${S().grantTypes.find((t) => t.id === g.type)?.label || g.type}" is used by scholarships on record; keep it.`);
    }
    if ('unifastValidValues' in body) {
      const list = (Array.isArray(body.unifastValidValues) ? body.unifastValidValues : String(body.unifastValidValues || '').split(',')).map((x) => text(x, 40).toLowerCase()).filter(Boolean);
      if (!list.length || list.length > 20) fail('Give 1 to 20 values that mean "validated".');
      s.unifastValidValues = [...new Set(list)];
    }
    data().feeSettings = mergeFeeSettings(s);
    audit(user, 'Changed the fee and free higher education rules');
    save();
    return data().feeSettings;
  });

  // ----- Fee schedules -----
  const canSeeSchedules = (u) => ['academic.fees', 'academic.fees.approve', 'academic.view'].some((p) => userCan(u, p));
  const lineView = (l) => {
    const item = revenueItem(l.itemId);
    return { ...l, itemName: item?.name || '', itemMissing: Boolean(l.itemId && !item), code: l.code || item?.code || '', fund: l.fund || item?.fund || '' };
  };
  const scheduleView = (s, full = false) => {
    const program = programOf(s.programId);
    const out = {
      id: s.id, name: s.name || '', termId: s.termId, termName: termName(s.termId), campusId: s.campusId, campusName: campusName(s.campusId),
      programId: s.programId || null, program: program ? { code: program.code, name: program.name } : null, yearLevel: s.yearLevel || null,
      scope: `${program ? program.code : 'All programs'} · ${s.yearLevel ? yearLabel(s.yearLevel) : 'all year levels'}`,
      version: s.version || 1, status: s.status, statusLabel: SCHEDULE_STATUS[s.status] || s.status, labBasis: s.labBasis || null, demo: Boolean(s.demo),
      lines: (s.lines || []).length, fixedTotal: sum2((s.lines || []).filter((l) => ['misc', 'other'].includes(l.kind)), (l) => l.amount),
      submittedAt: s.submittedAt || null, submittedBy: s.submittedBy || '', approvedAt: s.approvedAt || null, approvedBy: s.approvedBy || '', note: s.note || '',
      updatedAt: s.updatedAt || s.createdAt, supersedes: s.supersedes || null, supersededBy: s.supersededBy || null,
      assessments: data().assessments.filter((a) => a.schedule?.id === s.id).length,
    };
    if (!full) return out;
    out.lines = (s.lines || []).map(lineView);
    out.trail = s.trail || [];
    out.problems = scheduleProblems(s);
    out.warnings = scheduleWarnings(s);
    out.courses = Object.fromEntries((s.lines || []).filter((l) => l.courseId).map((l) => [l.courseId, byId(data().courses, l.courseId)?.code || '(removed subject)']));
    return out;
  };
  // What must be fixed before a schedule can be submitted or approved.
  function scheduleProblems(s) {
    const out = [];
    if (!(s.lines || []).length) out.push('Add at least one fee line.');
    for (const l of s.lines || []) {
      if (!l.itemId) out.push(`${l.label}: pick the revenue item it is collected under (Finance's fee list).`);
      else if (!revenueItem(l.itemId) && s.status !== 'approved' && s.status !== 'superseded') out.push(`${l.label}: its revenue item is no longer in Finance's fee list.`);
      if (l.kind === 'subject' && !byId(data().courses, l.courseId)) out.push(`${l.label}: pick the subject.`);
    }
    return out;
  }
  // What a more specific schedule lacks that the general one it replaces has (E7): warned at Submit and Approve.
  const scheduleWarnings = (s) => (['draft', 'returned', 'submitted'].includes(s.status) ? missingKindWarnings(s, generalScheduleFor(data().feeSchedules, s)) : []);
  function cleanLines(lines) {
    if (!Array.isArray(lines)) fail('The fee lines are missing.');
    if (lines.length > MAX_LINES) fail(`A schedule has at most ${MAX_LINES} lines.`);
    const ids = new Set();
    return lines.map((l, i) => {
      const kind = String(l.kind || '');
      if (!KINDS.includes(kind)) fail(`Line ${i + 1}: pick the kind of fee.`);
      const label = text(l.label, 120) || FEE_KINDS.find((k) => k.id === kind).short;
      const problem = moneyProblem(l.amount, { max: kind === 'tuition' || kind === 'lab' ? 100000 : 1000000, label: `${label}: the amount` });
      if (problem) fail(problem);
      if (l.itemId && !revenueItem(l.itemId)) fail(`${label}: that revenue item is not in Finance's fee list.`);
      let courseId = null;
      if (kind === 'subject') {
        courseId = byId(data().courses, l.courseId)?.id || fail(`${label}: pick the subject the fee is for.`);
      }
      let id = text(l.id, 40) || randomUUID().slice(0, 8);
      while (ids.has(id)) id = randomUUID().slice(0, 8);
      ids.add(id);
      const fhe = l.fhe === undefined || l.fhe === null || l.fhe === '' ? fheDefault(kind, label) : Boolean(l.fhe) && l.fhe !== 'false';
      return { id, kind, label, amount: round2(l.amount), itemId: l.itemId || null, courseId, fhe };
    });
  }
  const scheduleOf = (user, id) => {
    const s = byId(data().feeSchedules, id);
    if (!s || !reachCampus(user, s.campusId)) fail('Fee schedule not found.', 404);
    return s;
  };
  const trail = (s, user, action, note = '') => (s.trail ||= []).push({ at: iso(), by: user.name, action, ...(note ? { note } : {}) });
  const sameScope = (a, b) => a.termId === b.termId && a.campusId === b.campusId && (a.programId || null) === (b.programId || null) && (Number(a.yearLevel) || null) === (Number(b.yearLevel) || null);
  const scopeText = (s) => `${termName(s.termId)}, ${campusName(s.campusId)}, ${programOf(s.programId)?.code || 'all programs'}, ${s.yearLevel ? yearLabel(s.yearLevel).toLowerCase() : 'all year levels'}`;

  route('GET', '/api/fees/options', 'fees', ({ user, campusId }) => {
    if (!canSeeSchedules(user)) fail('Your account does not have access to this.', 403);
    return {
      campusId, campusName: campusName(campusId), currentTermId: currentTermId(),
      terms: [...data().terms].sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || ''))).map((t) => ({ id: t.id, name: t.name })),
      programs: data().programs.map((p) => ({ id: p.id, code: p.code, name: p.name })),
      courses: data().courses.filter((c) => c.status !== 'archived').map((c) => ({ id: c.id, code: c.code, title: c.title })).sort((a, b) => a.code.localeCompare(b.code)),
      revenueItems: (data().finSettings.revenueItems || []).map((r) => ({ id: r.id, name: r.name, code: r.code, fund: r.fund })),
      kinds: FEE_KINDS, settings: S(),
    };
  });
  route('GET', '/api/fees/schedules', 'fees', ({ user, query, campusId }) => {
    if (!canSeeSchedules(user)) fail('Your account does not have access to this.', 403);
    const termId = query.termId === 'all' ? null : query.termId || null;
    return data().feeSchedules
      .filter((s) => s.campusId === campusId && (!termId || s.termId === termId) && (!query.status || s.status === query.status || (query.status === 'current' && s.status !== 'superseded')))
      .map((s) => scheduleView(s))
      .sort((a, b) => a.termName.localeCompare(b.termName) || (a.program?.code || '').localeCompare(b.program?.code || '') || (a.yearLevel || 0) - (b.yearLevel || 0) || b.version - a.version);
  });
  route('GET', '/api/fees/schedules/:id', 'fees', ({ user, params }) => {
    if (!canSeeSchedules(user)) fail('Your account does not have access to this.', 403);
    return scheduleView(scheduleOf(user, params.id), true);
  });
  function newSchedule(user, fields) {
    const s = {
      id: randomUUID(), status: 'draft', version: 1, trail: [], createdAt: iso(), createdBy: user.name, updatedAt: iso(), ...fields,
    };
    data().feeSchedules.push(s);
    return s;
  }
  route('POST', '/api/fees/schedules', 'fees:academic.fees', ({ user, body, campusId }) => {
    const termId = termOr(body.termId);
    const programId = body.programId ? programOf(body.programId)?.id || fail('Program not found.') : null;
    const yearLevel = body.yearLevel ? Number(body.yearLevel) : null;
    if (yearLevel != null && !(Number.isInteger(yearLevel) && yearLevel >= 1 && yearLevel <= 6)) fail('Year level is 1 to 6.');
    const src = body.copyFrom ? scheduleOf(user, body.copyFrom) : null;
    const s = newSchedule(user, {
      campusId, termId, programId, yearLevel, name: text(body.name, 120),
      lines: src ? structuredClone(src.lines).map(({ code, fund, ...l }) => l) : cleanLines(body.lines || []),
    });
    trail(s, user, src ? `Created from ${src.name || 'a schedule'} (${termName(src.termId)})` : 'Created');
    audit(user, `Created fee schedule for ${scopeText(s)}`, { scheduleId: s.id });
    save();
    return scheduleView(s, true);
  }, { body: { termId: t.str(100), programId: t.str(100), yearLevel: t.str(2), name: t.str(200), lines: t.arr(t.any(), MAX_LINES), copyFrom: t.str(100) } });
  route('PUT', '/api/fees/schedules/:id', 'fees:academic.fees', ({ user, params, body }) => {
    const s = scheduleOf(user, params.id);
    if (!['draft', 'returned'].includes(s.status)) fail(s.status === 'submitted' ? 'This schedule is waiting for approval. Ask the accountant to return it to change it.' : 'An approved schedule is locked. Make a new version to change it.');
    const before = JSON.stringify({ lines: s.lines, name: s.name, programId: s.programId, yearLevel: s.yearLevel });
    if ('lines' in body) s.lines = cleanLines(body.lines);
    if ('name' in body) s.name = text(body.name, 120);
    if (s.version === 1 && !s.supersedes) {
      if ('programId' in body) s.programId = body.programId ? programOf(body.programId)?.id || fail('Program not found.') : null;
      if ('yearLevel' in body) {
        const y = body.yearLevel ? Number(body.yearLevel) : null;
        if (y != null && !(Number.isInteger(y) && y >= 1 && y <= 6)) fail('Year level is 1 to 6.');
        s.yearLevel = y;
      }
    }
    if (JSON.stringify({ lines: s.lines, name: s.name, programId: s.programId, yearLevel: s.yearLevel }) !== before) {
      s.updatedAt = iso();
      trail(s, user, 'Changed');
      audit(user, `Changed fee schedule for ${scopeText(s)} (${s.lines.length} lines)`, { scheduleId: s.id });
      save();
    }
    return scheduleView(s, true);
  }, { body: { programId: t.str(100), yearLevel: t.str(2), name: t.str(200), lines: t.arr(t.any(), MAX_LINES) } });
  route('POST', '/api/fees/schedules/:id/submit', 'fees:academic.fees', ({ user, params }) => {
    const s = scheduleOf(user, params.id);
    if (!['draft', 'returned'].includes(s.status)) fail('Only a draft or a returned schedule can be submitted.');
    const problems = scheduleProblems(s);
    if (problems.length) fail(problems[0]);
    const warnings = scheduleWarnings(s);
    Object.assign(s, { status: 'submitted', submittedAt: iso(), submittedBy: user.name, submittedById: user.id, note: '', updatedAt: iso() });
    trail(s, user, 'Submitted for approval', warnings.join(' '));
    audit(user, `Submitted fee schedule for ${scopeText(s)} for approval`, { scheduleId: s.id });
    tell(decidersFor(data(), 'academic.fees.approve', { campusId: s.campusId, roles: [...EMPLOYEE_ROLES] }), user, { system: 'fmis', kind: 'fees.submitted', title: `${user.name} submitted a fee schedule for approval`, body: `${scopeText(s)} · Waiting for your approval`, link: `/finance/#/fee-schedules/${s.id}` });
    save();
    return scheduleView(s, true);
  });
  route('POST', '/api/fees/schedules/:id/approve', 'fees:academic.fees.approve', ({ user, params }) => {
    const s = scheduleOf(user, params.id);
    if (s.status !== 'submitted') fail('Only a schedule waiting for approval can be approved.');
    // Nobody approves their own submission, administrators included: another accountant or administrator does.
    if (s.submittedById === user.id) fail('You submitted this schedule, so someone else approves it: another accountant or an administrator.', 403);
    const problems = scheduleProblems(s);
    if (problems.length) fail(problems[0]);
    const prev = s.supersedes ? byId(data().feeSchedules, s.supersedes) : null;
    const clash = data().feeSchedules.find((x) => x.id !== s.id && x.id !== prev?.id && x.status === 'approved' && sameScope(x, s));
    if (clash) fail(`There is already an approved schedule for ${scopeText(s)}. Make a new version of that one instead.`);
    // Locked as approved: the revenue account and fund of each line are kept with it.
    for (const l of s.lines) {
      const item = revenueItem(l.itemId);
      l.code = item.code;
      l.fund = item.fund;
    }
    const warnings = scheduleWarnings(s);
    Object.assign(s, { status: 'approved', approvedAt: iso(), approvedBy: user.name, approvedById: user.id, labBasis: S().labFeeBasis, updatedAt: iso() });
    trail(s, user, 'Approved', warnings.join(' '));
    if (prev && prev.status === 'approved') {
      Object.assign(prev, { status: 'superseded', supersededBy: s.id, updatedAt: iso() });
      trail(prev, user, `Replaced by version ${s.version}`);
    }
    audit(user, `Approved fee schedule for ${scopeText(s)}${s.version > 1 ? ` (version ${s.version})` : ''}`, { scheduleId: s.id });
    if (s.submittedById) tell([s.submittedById], user, { system: 'uis', kind: 'fees.approved', title: `${user.name} approved the fee schedule for ${scopeText(s)}`, body: 'It is locked, and assessments use it now', link: `/academic/#/fees/${s.id}` });
    save();
    return scheduleView(s, true);
  });
  route('POST', '/api/fees/schedules/:id/return', 'fees:academic.fees.approve', ({ user, params, body }) => {
    const s = scheduleOf(user, params.id);
    if (s.status !== 'submitted') fail('Only a schedule waiting for approval can be returned.');
    const note = text(body.note, 500) || fail('Say what to fix, so the registrar knows.');
    Object.assign(s, { status: 'returned', note, updatedAt: iso() });
    trail(s, user, 'Returned', note);
    audit(user, `Returned fee schedule for ${scopeText(s)}: ${note}`, { scheduleId: s.id });
    if (s.submittedById) tell([s.submittedById], user, { system: 'uis', kind: 'fees.returned', title: `${user.name} returned the fee schedule for ${scopeText(s)}`, body: `Reason: ${note}`, link: `/academic/#/fees/${s.id}` });
    save();
    return scheduleView(s, true);
  });
  // A new version of an approved schedule (a draft; the approved one stays in use until this is approved).
  route('POST', '/api/fees/schedules/:id/version', 'fees:academic.fees', ({ user, params }) => {
    const s = scheduleOf(user, params.id);
    if (s.status !== 'approved') fail('Only an approved schedule gets a new version; change a draft directly.');
    const open = data().feeSchedules.find((x) => x.supersedes === s.id && !['superseded', 'approved'].includes(x.status));
    if (open) fail('A new version of this schedule is already being prepared.');
    const n = newSchedule(user, {
      campusId: s.campusId, termId: s.termId, programId: s.programId || null, yearLevel: s.yearLevel || null, name: s.name, supersedes: s.id, version: (s.version || 1) + 1,
      lines: structuredClone(s.lines).map(({ code, fund, ...l }) => l),
    });
    trail(n, user, `Version ${n.version}, from version ${s.version || 1}`);
    audit(user, `Started version ${n.version} of the fee schedule for ${scopeText(s)}`, { scheduleId: n.id });
    save();
    return scheduleView(n, true);
  });
  // Copy to another term (usually the next): a draft with the same lines.
  route('POST', '/api/fees/schedules/:id/copy', 'fees:academic.fees', ({ user, params, body }) => {
    const s = scheduleOf(user, params.id);
    const termId = termOr(body.termId);
    if (termId === s.termId) fail('Pick another term: this schedule is for that term already. Make a new version to change it.');
    const n = newSchedule(user, {
      campusId: s.campusId, termId, programId: s.programId || null, yearLevel: s.yearLevel || null, name: s.name,
      lines: structuredClone(s.lines).map(({ code, fund, ...l }) => l),
    });
    trail(n, user, `Copied from ${termName(s.termId)}`);
    audit(user, `Copied the fee schedule for ${scopeText(s)} to ${termName(termId)}`, { scheduleId: n.id });
    save();
    return scheduleView(n, true);
  });
  route('DELETE', '/api/fees/schedules/:id', 'fees:academic.fees', ({ user, params }) => {
    const s = scheduleOf(user, params.id);
    if (!['draft', 'returned'].includes(s.status)) fail('Only a draft can be deleted; an approved schedule stays on record.');
    data().feeSchedules = data().feeSchedules.filter((x) => x.id !== s.id);
    audit(user, `Deleted draft fee schedule for ${scopeText(s)}`, { scheduleId: s.id });
    save();
    return { ok: true };
  });

  // ----- A student's registration for a term -----
  // While a list is worked out (every student of a campus), lookups by student for one term come
  // from maps made once, not from a search of every record per student.
  let IX = null;
  function withIndex(termId, fn) {
    const d = data();
    const push = (m, k, v) => (m.get(k) || m.set(k, []).get(k)).push(v);
    const sections = new Map(d.sections.map((s) => [s.id, s]));
    const courses = new Map(d.courses.map((c) => [c.id, c]));
    const ix = { termId, enlisted: new Map(), current: new Map(), regs: new Map(), orders: new Map(), grants: new Map(), terms: new Map() };
    for (const e of d.enrollments) {
      if (e.termId && ['enrolled', 'completed', 'dropped'].includes(e.status)) push(ix.terms, e.studentId, e.termId);
      if (e.termId !== termId || !['enrolled', 'completed'].includes(e.status)) continue;
      const c = courses.get(sections.get(e.sectionId)?.courseId);
      if (c) push(ix.enlisted, e.studentId, { courseId: c.id, code: c.code, title: c.title, units: Number(c.units) || 0, labUnits: Number(c.labUnits) || 0 });
    }
    for (const r of d.academicRecords) if (r.source !== 'credited') push(ix.terms, r.studentId, r.termId || `name:${r.termName}`);
    for (const a of d.assessments) if (a.termId === termId && a.status === 'current') ix.current.set(a.studentId, a);
    for (const r of d.registrations) if (r.termId === termId) ix.regs.set(r.studentId, r);
    for (const o of d.ordersOfPayment) if (o.termId === termId) push(ix.orders, o.studentId, o);
    for (const g of d.grants) if (g.termId === termId && g.status === 'active') push(ix.grants, g.studentId, g);
    IX = ix;
    try {
      return fn();
    } finally {
      IX = null;
    }
  }
  const indexed = (termId) => IX && IX.termId === termId;
  const registrationOf = (studentId, termId) => (indexed(termId) ? IX.regs.get(studentId) || null : data().registrations.find((r) => r.studentId === studentId && r.termId === termId) || null);
  function ensureRegistration(st, termId) {
    let r = registrationOf(st.id, termId);
    if (!r) {
      r = { id: randomUUID(), studentId: st.id, termId, campusId: campusOf(st), status: 'open', fhe: { decision: null, disqualifications: [] }, history: [], createdAt: iso() };
      data().registrations.push(r);
    }
    return r;
  }
  // The subjects a student is enlisted in for a term (enrolled in Learn's sections; completed once graded).
  function enlisted(studentId, termId) {
    if (indexed(termId)) return IX.enlisted.get(studentId) || [];
    const d = data();
    return rowsWith(d.enrollments, 'studentId', studentId).filter((e) => e.termId === termId && ['enrolled', 'completed'].includes(e.status)).map((e) => {
      const s = byId(d.sections, e.sectionId);
      const c = byId(d.courses, s?.courseId);
      return c ? { courseId: c.id, code: c.code, title: c.title, units: Number(c.units) || 0, labUnits: Number(c.labUnits) || 0 } : null;
    }).filter(Boolean);
  }
  const currentAssessment = (studentId, termId) => (indexed(termId) ? IX.current.get(studentId) || null : data().assessments.find((a) => a.studentId === studentId && a.termId === termId && a.status === 'current') || null);
  const activeGrants = (studentId, termId) => (indexed(termId) ? IX.grants.get(studentId) || [] : data().grants.filter((g) => g.studentId === studentId && g.termId === termId && g.status === 'active')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const grantTypeLabel = (id) => S().grantTypes.find((t) => t.id === id)?.label || id;

  // Payments on an order of payment: the official receipts issued for it that are not cancelled.
  const receiptIssued = (id) => data().finReceipts.find((r) => r.id === id)?.status === 'issued';
  const orderPayments = (op) => (op.payments || []).filter((p) => receiptIssued(p.receiptId));
  const orderPaid = (op) => sum2(orderPayments(op), (p) => p.amount);
  const linePaid = (op, i) => sum2(orderPayments(op).flatMap((p) => p.allocations.filter((a) => a.line === i)), (a) => a.amount);
  function orderStatus(op) {
    if (op.cancelledAt) return 'cancelled';
    const paid = orderPaid(op);
    if (paid >= op.total) return 'paid';
    if (op.replacedAt) return 'replaced';
    return paid > 0 ? 'partial' : 'open';
  }
  const ordersOf = (studentId, termId) => (indexed(termId) ? IX.orders.get(studentId) || [] : data().ordersOfPayment.filter((o) => o.studentId === studentId && o.termId === termId));
  const paidFor = (studentId, termId) => sum2(ordersOf(studentId, termId), orderPaid);

  // Terms counted for the residency rule: regular semesters with subjects taken (summer not counted).
  function semestersOf(studentId, termId) {
    const d = data();
    const ids = new Set();
    const names = new Set();
    const add = (k) => (String(k).startsWith('name:') ? names.add(k.slice(5)) : ids.add(k));
    if (indexed(termId)) for (const k of IX.terms.get(studentId) || []) add(k);
    else {
      for (const e of d.enrollments) if (e.studentId === studentId && ['enrolled', 'completed', 'dropped'].includes(e.status) && e.termId) ids.add(e.termId);
      for (const r of d.academicRecords) if (r.studentId === studentId && r.source !== 'credited') add(r.termId || `name:${r.termName}`);
    }
    if (termId) ids.add(termId);
    const regular = [...ids].filter((id) => !/summer/i.test(termName(id) || ''));
    return regular.length + [...names].filter((n) => !/summer|credited/i.test(n)).length;
  }
  function programYears(st) {
    const cur = byId(data().curricula, st.curriculumId);
    const years = cur ? Math.max(0, ...cur.terms.filter((t) => t.courseIds.length).map((t) => Number(t.year) || 0)) : 0;
    return years || Number(S().fhe.programYears) || 4;
  }
  // Free higher education for a student and term: what ATLAS finds, the registrar's decision, the result.
  function fheState(st, termId) {
    const reg = registrationOf(st.id, termId);
    const p = profileOf(st.id) || {};
    const f = reg?.fhe || { decision: null, disqualifications: [] };
    const evaluation = fheEvaluate(S(), { citizenship: p.citizenship, priorDegree: p.priorDegree, firstDegree: p.firstDegree, semesters: semestersOf(st.id, termId), programYears: programYears(st), disqualifications: f.disqualifications || [] });
    const decision = f.decision || null;
    const eligible = decision ? decision === 'eligible' : evaluation.eligible === true;
    const basis = decision ? (f.override ? 'override' : 'confirmed') : evaluation.eligible === true ? 'automatic' : evaluation.eligible === false ? 'not-eligible' : 'review';
    return { evaluation, decision, eligible, basis, reason: f.reason || '', by: f.by || '', at: f.at || null, disqualifications: f.disqualifications || [], unifast: f.unifast || null };
  }
  const FHE_BASIS = { automatic: 'Eligible (all rules met)', confirmed: 'Confirmed by the registrar', override: 'Decided by the registrar (override)', 'not-eligible': 'Not eligible', review: 'Needs the registrar\'s review' };

  // What a new order bills: each line of the assessment less what earlier orders of the term were paid for
  // that same line; then what was paid beyond a line, first within its fund, then for any other line, so the
  // student never pays more than the assessment. otherFund: what that last step counts for a line of one
  // fund while the money lies in another, for the accounting office to transfer.
  function unpaidLines(a, studentId, termId) {
    const pool = ordersOf(studentId, termId).flatMap((op) => op.lines.map((l, i) => ({ l, left: linePaid(op, i) }))).filter((p) => p.left > 0);
    const due = a.lines.filter((l) => l.net > 0).map((l) => ({ l, left: l.net }));
    const fundOf = (l) => l.fund || '05';
    const otherFund = [];
    const steps = [(x, y) => (x.itemId || '') === (y.itemId || '') && x.kind === y.kind && x.label === y.label, (x, y) => fundOf(x) === fundOf(y), () => true];
    for (const same of steps) {
      for (const d of due) {
        for (const p of pool) {
          const take = round2(Math.min(d.left, p.left));
          if (!(take > 0) || !same(d.l, p.l)) continue;
          d.left = round2(d.left - take);
          p.left = round2(p.left - take);
          if (fundOf(d.l) !== fundOf(p.l)) otherFund.push({ label: d.l.label, fund: fundOf(d.l), from: fundOf(p.l), amount: take });
        }
      }
    }
    return { lines: due.filter((d) => d.left > 0).map(({ l, left }) => ({ kind: l.kind, label: l.label, itemId: l.itemId, code: l.code, fund: l.fund, amount: left })), otherFund };
  }

  // What the assessment depends on: when it changes, the assessment is out of date.
  function fingerprint(st, termId, schedule) {
    const load = loadOf(enlisted(st.id, termId));
    return JSON.stringify({
      subjects: load.subjects.map((s) => [s.courseId, s.units, s.labUnits]),
      schedule: schedule ? [schedule.id, schedule.version || 1] : null,
      fhe: fheState(st, termId).eligible,
      grants: activeGrants(st.id, termId).map((g) => [g.id, g.mode, g.value, g.covers]),
    });
  }
  const scheduleFor = (st, termId) => matchSchedule(data().feeSchedules, { termId, campusId: campusOf(st), programId: st.programId, yearLevel: st.yearLevel || 1 });

  // The registration status: officially enrolled (kept once reached, unless a payment it rested on
  // is cancelled), assessed, enlisted, or not enlisted.
  function statusOf(st, termId) {
    const reg = registrationOf(st.id, termId);
    if (reg?.status === 'enrolled') return 'enrolled';
    if (currentAssessment(st.id, termId)) return 'assessed';
    return enlisted(st.id, termId).length ? 'enlisted' : 'none';
  }
  // The rule (Rules → Officially enrolled when): checked after every assessment and payment.
  function checkOfficial(st, termId, user) {
    const a = currentAssessment(st.id, termId);
    if (!a) return false;
    const reg = ensureRegistration(st, termId);
    if (reg.status === 'enrolled') return true;
    const how = officialBy(S(), { net: a.net, paid: paidFor(st.id, termId) });
    if (!how) return false;
    Object.assign(reg, { status: 'enrolled', officialAt: iso(), officialBy: user?.name || 'System', officialVia: how, overrideReason: '' });
    reg.history.push({ at: iso(), by: user?.name || 'System', status: 'enrolled', note: OFFICIAL_VIA[how] });
    audit(user, `Officially enrolled in ${termName(termId)} (${OFFICIAL_VIA[how]})`, { studentId: st.id });
    tell([st.id], user, { system: 'uis', kind: 'registration.enrolled', title: `You are officially enrolled in ${termName(termId)}`, body: OFFICIAL_VIA[how] === 'nothing to pay' ? 'Nothing to pay after free higher education and your grants' : `Payment received (${OFFICIAL_VIA[how]})`, link: '/academic/#/me/assessment' });
    return true;
  }

  // ----- Assessment -----
  function assess(user, st, termId) {
    // The fee schedule and free higher education depend on the program (E1).
    if (!st.programId) fail(`Set ${st.name}'s program first (the student record → Profile → Program): the fee schedule and free higher education depend on it.`);
    const subjects = enlisted(st.id, termId);
    if (!subjects.length) fail(`${st.name} has no enlisted subjects in ${termName(termId)}. Enroll the student in sections first.`);
    const schedule = scheduleFor(st, termId);
    if (!schedule) fail(`No approved fee schedule fits ${st.name} (${programOf(st.programId)?.code || 'no program'}, ${yearLabel(st.yearLevel || 1).toLowerCase()}) in ${termName(termId)} at ${campusName(campusOf(st))}.`);
    const load = loadOf(subjects);
    const lines = computeLines(schedule, load, schedule.labBasis || S().labFeeBasis);
    const fhe = fheState(st, termId);
    const grants = activeGrants(st.id, termId).map((g) => ({ id: g.id, label: `${grantTypeLabel(g.type)}${g.sponsor ? ` (${g.sponsor})` : ''}`, type: g.type, mode: g.mode, value: g.value, covers: g.covers }));
    const result = applyDeductions(lines, { fhe: fhe.eligible, grants });
    const prev = currentAssessment(st.id, termId);
    const seq = data().assessments.filter((a) => a.studentId === st.id && a.termId === termId).length + 1;
    const a = {
      id: randomUUID(), seq, studentId: st.id, termId, campusId: campusOf(st), status: 'current',
      programId: st.programId || null, yearLevel: Number(st.yearLevel) || 1,
      schedule: { id: schedule.id, version: schedule.version || 1, name: schedule.name || '', scope: scheduleView(schedule).scope, labBasis: schedule.labBasis || S().labFeeBasis },
      load, lines: result.lines, gross: result.gross,
      fhe: { eligible: fhe.eligible, basis: fhe.basis, amount: result.fhe },
      grants: result.grants, grantsTotal: result.grantsTotal, net: result.net,
      fingerprint: fingerprint(st, termId, schedule), createdAt: iso(), createdBy: user.name, createdById: user.id,
    };
    if (prev) Object.assign(prev, { status: 'superseded', supersededAt: iso(), supersededBy: a.id });
    data().assessments.push(a);
    const reg = ensureRegistration(st, termId);
    reg.history.push({ at: iso(), by: user.name, status: 'assessed', note: `Assessment ${seq}: net payable ${peso(a.net)}` });
    reg.updatedAt = iso();
    // Orders of payment of the earlier assessment: one never paid is cancelled; one partly paid is closed (its payments still count).
    for (const op of ordersOf(st.id, termId).filter((o) => !o.cancelledAt && !o.replacedAt && o.assessmentId !== a.id)) {
      if (orderPaid(op) > 0) Object.assign(op, { replacedAt: iso(), replacedBy: user.name });
      else if (orderPaid(op) === 0) Object.assign(op, { cancelledAt: iso(), cancelledBy: user.name, cancelReason: 'Re-assessed: replaced by the new assessment' });
    }
    audit(user, `Assessed ${termName(termId)}${prev ? ` again (assessment ${seq})` : ''}: gross ${peso(a.gross)}, FHE ${peso(a.fhe.amount)}, grants ${peso(a.grantsTotal)}, net payable ${peso(a.net)}`, { studentId: st.id });
    checkOfficial(st, termId, user);
    return a;
  }

  const assessmentView = (a) => a && ({
    ...a, termName: termName(a.termId), fingerprint: undefined,
    lines: a.lines.map((l) => ({ ...l, itemName: revenueItem(l.itemId)?.name || '' })),
  });
  const orderView = (op) => {
    const st = byId(data().users, op.studentId);
    const paid = orderPaid(op);
    return {
      id: op.id, no: op.no, kind: op.kind || 'assessment', kindLabel: ORDER_FOR[op.kind || 'assessment'], requestId: op.requestId || null, requestRef: op.requestRef || '', studentId: op.studentId, student: { id: op.studentId, name: st?.name || '(removed account)', studentNo: st?.studentNo || '', program: programOf(st?.programId)?.code || '', yearLevel: st?.yearLevel || 1 },
      termId: op.termId, termName: termName(op.termId), campusId: op.campusId, campusName: campusName(op.campusId), assessmentId: op.assessmentId,
      lines: op.lines.map((l, i) => ({ ...l, paid: linePaid(op, i), balance: round2(l.amount - linePaid(op, i)) })), total: op.total, paid, balance: round2(Math.max(0, op.total - paid)),
      status: orderStatus(op), createdAt: op.createdAt, createdBy: op.createdBy, cancelledAt: op.cancelledAt || null, cancelledBy: op.cancelledBy || '', cancelReason: op.cancelReason || '',
      replacedAt: op.replacedAt || null, otherFund: op.otherFund || [], demo: Boolean(op.demo),
      payments: (op.payments || []).map((p) => ({ ...p, status: data().finReceipts.find((r) => r.id === p.receiptId)?.status || 'missing' })),
    };
  };

  // Everything about a student's fees for a term (the record's Fees tab; the student's own view).
  function feesView(st, termId, { forStudent = false } = {}) {
    const schedule = scheduleFor(st, termId);
    const a = currentAssessment(st.id, termId);
    const reg = registrationOf(st.id, termId);
    const fhe = fheState(st, termId);
    const load = loadOf(enlisted(st.id, termId));
    const status = statusOf(st, termId);
    const orders = ordersOf(st.id, termId).sort((x, y) => y.createdAt.localeCompare(x.createdAt)).map(orderView);
    const paid = paidFor(st.id, termId);
    const out = {
      student: { id: st.id, name: st.name, studentNo: st.studentNo || '', program: programOf(st.programId)?.code || '', yearLevel: st.yearLevel || 1 },
      termId, termName: termName(termId), status, statusLabel: REGISTRATION_STATUS[status],
      official: reg?.status === 'enrolled' ? { at: reg.officialAt, by: reg.officialBy, via: reg.officialVia, viaLabel: OFFICIAL_VIA[reg.officialVia] || '', reason: reg.overrideReason || '' } : null,
      load, schedule: schedule ? scheduleView(schedule) : null,
      assessment: assessmentView(a), stale: Boolean(a && a.fingerprint !== fingerprint(st, termId, schedule)),
      fhe: { ...fhe, basisLabel: FHE_BASIS[fhe.basis] },
      grants: data().grants.filter((g) => g.studentId === st.id && g.termId === termId && (g.status === 'active' || !forStudent)).map((g) => ({ ...g, typeLabel: grantTypeLabel(g.type) })),
      orders, paid, balance: a ? round2(Math.max(0, a.net - paid)) : null,
      rule: { enrollRule: S().enrollRule, downPaymentPercent: S().downPaymentPercent },
      terms: [...new Set([termId, currentTermId(), ...data().assessments.filter((x) => x.studentId === st.id).map((x) => x.termId)])].filter((id) => byId(data().terms, id)).map((id) => ({ id, name: termName(id) })),
    };
    if (!forStudent) {
      out.history = data().assessments.filter((x) => x.studentId === st.id && x.termId === termId).sort((x, y) => y.seq - x.seq).map((x) => ({ id: x.id, seq: x.seq, status: x.status, createdAt: x.createdAt, createdBy: x.createdBy, gross: x.gross, fhe: x.fhe.amount, grants: x.grantsTotal, net: x.net, schedule: x.schedule }));
      out.registrationHistory = reg?.history || [];
      out.settings = { disqualifications: S().fhe.disqualifications, grantTypes: S().grantTypes };
      out.canOverride = true;
      out.orderBlocked = fheUndecided(st, termId); // why no order of payment can be made yet ('' when it can)
    } else {
      out.fhe = { eligible: fhe.eligible, basisLabel: FHE_BASIS[fhe.basis] };
    }
    return out;
  }

  route('GET', '/api/academic/students/:id/fees', 'academic:academic.view', ({ user, params, query }) => feesView(reachStudent(user, params.id), termOr(query.termId)));
  route('POST', '/api/academic/students/:id/assess', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const termId = termOr(body.termId);
    assess(user, st, termId);
    save();
    return feesView(st, termId);
  });
  // Assess every enlisted student of the campus not yet assessed (or out of date) in one go.
  route('POST', '/api/academic/assessments/bulk', 'academic:academic.records', ({ user, body, campusId }) => {
    const termId = termOr(body.termId);
    const list = data().users.filter((u) => u.role === 'student' && u.status === 'active' && (u.campusIds || []).includes(campusId));
    let done = 0;
    const skipped = [];
    for (const st of list) {
      const a = currentAssessment(st.id, termId);
      if (a && a.fingerprint === fingerprint(st, termId, scheduleFor(st, termId))) continue;
      if (!enlisted(st.id, termId).length) continue;
      if (done >= 1000) break;
      // Free higher education first (E2): a student whose eligibility is not decided is left for the registrar.
      const why = fheUndecided(st, termId);
      if (why) {
        skipped.push({ id: st.id, name: st.name, reason: why, fhe: true });
        continue;
      }
      try {
        assess(user, st, termId);
        done++;
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        skipped.push({ id: st.id, name: st.name, reason: err.message });
      }
    }
    save();
    return { assessed: done, skipped: skipped.slice(0, 50), skippedCount: skipped.length, fheSkipped: skipped.filter((x) => x.fhe).length };
  });

  route('PUT', '/api/academic/students/:id/fhe', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const termId = termOr(body.termId);
    const reg = ensureRegistration(st, termId);
    reg.fhe ||= { decision: null, disqualifications: [] };
    const changes = [];
    if ('disqualifications' in body) {
      const allowed = S().fhe.disqualifications;
      const list = (Array.isArray(body.disqualifications) ? body.disqualifications : []).map((x) => text(x, 160));
      for (const x of list) if (!allowed.includes(x)) fail(`"${x}" is not one of the reasons in the rules.`);
      const before = reg.fhe.disqualifications || [];
      if (JSON.stringify([...list].sort()) !== JSON.stringify([...before].sort())) {
        reg.fhe.disqualifications = [...new Set(list)];
        changes.push(list.length ? `marked disqualified: ${list.join('; ')}` : 'cleared the disqualifications');
      }
    }
    const action = body.action;
    if (action === 'confirm') {
      const ev = fheState(st, termId).evaluation;
      if (ev.eligible == null) fail('ATLAS cannot decide (a rule needs information it does not have). Decide yourself, with the reason.');
      Object.assign(reg.fhe, { decision: ev.eligible ? 'eligible' : 'ineligible', override: false, reason: '', by: user.name, at: iso() });
      changes.push(`confirmed ${ev.eligible ? 'eligible' : 'not eligible'}`);
    } else if (action === 'override') {
      const reason = text(body.reason, 500);
      if (reason.length < 5) fail('Give the reason for deciding yourself (it is kept on the record).');
      const eligible = body.eligible === true || body.eligible === 'true';
      Object.assign(reg.fhe, { decision: eligible ? 'eligible' : 'ineligible', override: true, reason, by: user.name, at: iso() });
      changes.push(`decided ${eligible ? 'eligible' : 'not eligible'} (override): ${reason}`);
    } else if (action === 'clear') {
      if (reg.fhe.decision) changes.push('cleared the decision (ATLAS decides from the rules)');
      Object.assign(reg.fhe, { decision: null, override: false, reason: '', by: user.name, at: iso() });
    } else if (action) fail('Unknown action.');
    if (changes.length) {
      reg.history.push({ at: iso(), by: user.name, status: 'fhe', note: changes.join('; ') });
      audit(user, `Free higher education, ${termName(termId)}: ${changes.join('; ')}`, { studentId: st.id });
      save();
    }
    return feesView(st, termId);
  });

  // ----- Scholarships and grants -----
  function cleanGrant(body) {
    const type = S().grantTypes.find((t) => t.id === body.type)?.id || fail('Pick the kind of scholarship or grant.');
    const mode = body.mode === 'percent' ? 'percent' : body.mode === 'amount' ? 'amount' : fail('Say whether it is an amount or a percentage.');
    const value = Number(body.value);
    if (mode === 'percent') {
      const p = moneyProblem(body.value, { max: 100, label: 'The percentage' });
      if (p) fail(p);
      if (!(value > 0)) fail('The percentage must be more than 0.');
    } else {
      const p = moneyProblem(body.value, { max: 1000000, label: 'The amount' });
      if (p) fail(p);
      if (!(value > 0)) fail('The amount must be more than 0.');
    }
    const covers = (Array.isArray(body.covers) ? body.covers : []).map(String);
    for (const k of covers) if (!KINDS.includes(k)) fail('Unknown kind of fee line.');
    return { type, mode, value: round2(value), covers: [...new Set(covers)], sponsor: text(body.sponsor, 120), reference: text(body.reference, 60) };
  }
  route('POST', '/api/academic/students/:id/grants', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const termId = termOr(body.termId);
    const g = { id: randomUUID(), studentId: st.id, termId, campusId: campusOf(st), status: 'active', ...cleanGrant(body), unifast: null, createdAt: iso(), createdBy: user.name };
    data().grants.push(g);
    audit(user, `Added ${grantTypeLabel(g.type)} for ${termName(termId)}: ${g.mode === 'percent' ? `${g.value}%` : peso(g.value)} of ${g.covers.length ? g.covers.join(', ') : 'every fee'}`, { studentId: st.id });
    save();
    return feesView(st, termId);
  });
  route('POST', '/api/academic/grants/:id/remove', 'academic:academic.records', ({ user, params, body }) => {
    const g = byId(data().grants, params.id);
    if (!g) fail('Scholarship not found.', 404);
    const st = reachStudent(user, g.studentId);
    if (g.status !== 'active') fail('Already removed.');
    const reason = text(body.reason, 300) || fail('Give the reason for removing it.');
    Object.assign(g, { status: 'removed', removedAt: iso(), removedBy: user.name, removeReason: reason });
    audit(user, `Removed ${grantTypeLabel(g.type)} for ${termName(g.termId)}: ${reason}`, { studentId: st.id });
    save();
    return feesView(st, g.termId);
  });
  route('GET', '/api/academic/grants', 'academic:academic.view', ({ user, query, campusId }) => {
    const termId = termOr(query.termId);
    return {
      termId, termName: termName(termId), types: S().grantTypes,
      rows: data().grants.filter((g) => g.termId === termId && g.campusId === campusId && (!query.type || g.type === query.type) && (query.all || g.status === 'active')).map((g) => {
        const st = byId(data().users, g.studentId);
        const a = currentAssessment(g.studentId, termId);
        return { ...g, typeLabel: grantTypeLabel(g.type), student: { id: g.studentId, name: st?.name || '?', studentNo: st?.studentNo || '', program: programOf(st?.programId)?.code || '', yearLevel: st?.yearLevel || 1 }, applied: a?.grants.find((x) => x.id === g.id)?.amount ?? null };
      }).sort((a, b) => a.student.name.localeCompare(b.student.name)),
      imports: data().unifastImports.filter((i) => i.campusId === campusId).slice(-10).reverse().map(({ results, ...i }) => ({ ...i, targetLabel: i.target === 'fhe' ? 'Free higher education' : grantTypeLabel(i.target) })),
    };
  });

  // ----- Officially enrolled by the registrar (an exception, with the reason) -----
  route('POST', '/api/academic/students/:id/official', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const termId = termOr(body.termId);
    if (!currentAssessment(st.id, termId)) fail('Assess the student first.');
    const reg = ensureRegistration(st, termId);
    if (reg.status === 'enrolled') fail(`${st.name} is already officially enrolled.`);
    const reason = text(body.reason, 500);
    if (reason.length < 5) fail('Give the reason for enrolling the student before payment (it is kept on the record).');
    Object.assign(reg, { status: 'enrolled', officialAt: iso(), officialBy: user.name, officialVia: 'override', overrideReason: reason });
    reg.history.push({ at: iso(), by: user.name, status: 'enrolled', note: `Registrar override: ${reason}` });
    audit(user, `Officially enrolled in ${termName(termId)} by override: ${reason}`, { studentId: st.id });
    save();
    return feesView(st, termId);
  });

  // ----- Orders of payment -----
  // Free higher education must be decided before a student is billed (a setting, on by default; E2):
  // the reason it is not, for the registrar, or '' when it is.
  function fheUndecided(st, termId) {
    if (S().orderAfterFhe === false) return '';
    const fhe = fheState(st, termId);
    if (fheDecided(fhe)) return '';
    const unknown = fhe.evaluation.rules.filter((r) => r.result === 'unknown').map((r) => `${r.label}: ${r.detail.toLowerCase()}`);
    return `Free higher education is not decided for ${st.name} yet${unknown.length ? ` (${unknown.join('; ')})` : ''}. On the student's Fees tab, under Free higher education, complete the record or choose Confirm or Decide… (with the reason); then re-assess and make the order of payment.`;
  }
  function makeOrder(user, st, termId) {
    const a = currentAssessment(st.id, termId) || fail('Assess the student first.');
    const why = fheUndecided(st, termId);
    if (why) fail(why);
    if (a.fingerprint !== fingerprint(st, termId, scheduleFor(st, termId))) fail('The assessment is out of date (subjects, schedule, free higher education or grants changed). Re-assess first.');
    if (!(a.net > 0)) fail('There is nothing to pay on this assessment.');
    const open = ordersOf(st.id, termId).find((o) => o.assessmentId === a.id && ['open', 'partial'].includes(orderStatus(o)));
    if (open) fail(`Order of payment ${open.no} is already open for this assessment.`);
    const { lines, otherFund } = unpaidLines(a, st.id, termId);
    const total = sum2(lines, (l) => l.amount);
    if (!(total > 0)) fail('The assessment is already paid.');
    for (const o of ordersOf(st.id, termId).filter((x) => !x.cancelledAt && !x.replacedAt)) {
      if (orderPaid(o) > 0) Object.assign(o, { replacedAt: iso(), replacedBy: user.name });
      else Object.assign(o, { cancelledAt: iso(), cancelledBy: user.name, cancelReason: 'Replaced by a new order of payment' });
    }
    const op = { id: randomUUID(), no: nextNumber(data(), 'orderOfPayment'), kind: 'assessment', studentId: st.id, termId, campusId: campusOf(st), assessmentId: a.id, lines, total, ...(otherFund.length ? { otherFund } : {}), payments: [], createdAt: iso(), createdBy: user.name, createdById: user.id };
    data().ordersOfPayment.push(op);
    audit(user, `Order of payment ${op.no} for ${termName(termId)}: ${peso(total)}${otherFund.length ? ` (${otherFundText(otherFund)})` : ''}`, { studentId: st.id });
    tell([st.id], user, { system: 'uis', kind: 'order.created', title: `Order of payment ${op.no}: ${peso(total)}`, body: `${termName(termId)} · Pay at the cashier with this number`, link: '/academic/#/me/assessment' });
    return op;
  }
  route('POST', '/api/academic/students/:id/orders', 'academic:academic.records', ({ user, params, body }) => {
    const st = reachStudent(user, params.id);
    const termId = termOr(body.termId);
    makeOrder(user, st, termId);
    save();
    return feesView(st, termId);
  });
  // Orders of payment for every assessed student of the campus with a balance and none open; those
  // whose free higher education is not decided (or out of date, or with nothing due) are skipped and listed.
  route('POST', '/api/academic/orders/bulk', 'academic:academic.records', ({ user, body, campusId }) => {
    const termId = termOr(body.termId);
    const list = data().users.filter((u) => u.role === 'student' && u.status === 'active' && (u.campusIds || []).includes(campusId));
    let made = 0;
    const skipped = [];
    for (const st of list) {
      const a = currentAssessment(st.id, termId);
      if (!a || !(a.net > 0) || round2(a.net - paidFor(st.id, termId)) <= 0) continue;
      if (ordersOf(st.id, termId).some((o) => o.assessmentId === a.id && ['open', 'partial'].includes(orderStatus(o)))) continue;
      if (made >= 1000) break;
      try {
        makeOrder(user, st, termId);
        made++;
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        skipped.push({ id: st.id, name: st.name, reason: err.message, fhe: Boolean(fheUndecided(st, termId)) });
      }
    }
    if (made || skipped.length) audit(user, `Orders of payment for ${termName(termId)}: ${made} made${skipped.length ? `, ${skipped.length} skipped (${skipped.filter((x) => x.fhe).length} with free higher education not decided)` : ''}`);
    save();
    return { made, skipped: skipped.slice(0, 50), skippedCount: skipped.length, fheSkipped: skipped.filter((x) => x.fhe).length };
  });
  // An order of payment for a document request (E4; server/academic.js): the same number series and
  // the same cashier's queue. line: { label, itemId, amount }; the revenue item gives the account and fund.
  function documentOrder(user, r, line) {
    const item = revenueItem(line.itemId);
    if (!item) fail('The document\'s fee has no revenue item in Finance\'s fee list. Pick one under Academic → Settings → Document fees.');
    const amount = round2(line.amount);
    const op = {
      id: randomUUID(), no: nextNumber(data(), 'orderOfPayment'), kind: 'document', requestId: r.id, requestRef: r.refNo, studentId: r.studentId, termId: null, campusId: r.campusId, assessmentId: null,
      lines: [{ kind: 'document', label: line.label, itemId: item.id, code: item.code, fund: item.fund || '05', amount }], total: amount, payments: [], createdAt: iso(), createdBy: user.name, createdById: user.id,
    };
    data().ordersOfPayment.push(op);
    audit(user, `Order of payment ${op.no} for ${line.label}: ${peso(amount)}`, { studentId: r.studentId });
    return op;
  }
  // An unpaid order of payment is cancelled with the reason (a document request cancelled, or paid outside ATLAS).
  function cancelOrder(op, user, reason) {
    if (!op || op.cancelledAt || orderPayments(op).length) return false;
    Object.assign(op, { cancelledAt: iso(), cancelledBy: user?.name || 'System', cancelReason: reason });
    audit(user, `Cancelled order of payment ${op.no}: ${reason}`, { studentId: op.studentId });
    return true;
  }
  route('POST', '/api/academic/orders/:id/cancel', 'academic:academic.records', ({ user, params, body }) => {
    const op = byId(data().ordersOfPayment, params.id);
    if (!op) fail('Order of payment not found.', 404);
    const st = reachStudent(user, op.studentId);
    if (op.cancelledAt) fail('Already cancelled.');
    if (orderPayments(op).length) fail(`Order of payment ${op.no} has an official receipt, so it cannot be cancelled. The cashier cancels the receipt first, if it was a mistake.`);
    const reason = text(body.reason, 300);
    if (reason.length < 3) fail('Give the reason for cancelling it.');
    Object.assign(op, { cancelledAt: iso(), cancelledBy: user.name, cancelReason: reason });
    audit(user, `Cancelled order of payment ${op.no}: ${reason}`, { studentId: st.id });
    save();
    return feesView(st, op.termId);
  });

  // ----- The cashier (Finance → Orders of payment) -----
  route('GET', '/api/finance/orders-of-payment', 'finance:finance.view', ({ query, campusId }) => {
    const q = String(query.q || '').toLowerCase();
    const status = query.status || 'open';
    return {
      campusName: campusName(campusId),
      rows: data().ordersOfPayment.filter((o) => o.campusId === campusId).map(orderView)
        .filter((o) => (status === 'all' || (status === 'open' ? ['open', 'partial'].includes(o.status) : o.status === status)) && (!q || `${o.no} ${o.student.name} ${o.student.studentNo}`.toLowerCase().includes(q)))
        .sort((a, b) => (status === 'open' ? a.createdAt.localeCompare(b.createdAt) : b.createdAt.localeCompare(a.createdAt))).slice(0, 500),
    };
  });
  const orderAtCampus = (user, id) => {
    const op = byId(data().ordersOfPayment, id);
    if (!op || !reachCampus(user, op.campusId)) fail('Order of payment not found.', 404);
    return op;
  };
  route('GET', '/api/finance/orders-of-payment/:id', 'finance:finance.view', ({ user, params }) => orderView(orderAtCampus(user, params.id)));
  // The official receipt for an order of payment: Finance's own receipt (its booklet, its checks),
  // its lines the order's fee lines and revenue items; the payment goes back to the registration.
  route('POST', '/api/finance/orders-of-payment/:id/receipt', 'finance:finance.collect', ({ user, params, body }) => {
    const op = orderAtCampus(user, params.id);
    const status = orderStatus(op);
    if (!['open', 'partial'].includes(status)) fail(`Order of payment ${op.no} is ${status === 'paid' ? 'paid' : status}.`);
    const st = student(op.studentId) || fail('The student\'s account was removed.');
    const balances = op.lines.map((l, i) => round2(l.amount - linePaid(op, i)));
    const funds = [...new Set(op.lines.filter((l, i) => balances[i] > 0).map((l) => l.fund || '05'))];
    const fund = body.fund ? String(body.fund) : funds[0];
    if (!funds.includes(fund)) fail(`Nothing is due on order of payment ${op.no} for fund ${fund}.`);
    const due = sum2(op.lines.map((l, i) => ((l.fund || '05') === fund ? balances[i] : 0)));
    const amount = body.amount === undefined || body.amount === '' ? due : Number(body.amount);
    const p = moneyProblem(amount, { max: 10000000, label: 'The amount received' });
    if (p) fail(p);
    if (!(amount > 0)) fail('The amount received must be more than 0.');
    if (amount > due) fail(`The balance for fund ${fund} is ${peso(due)}; receive at most that.`);
    let left = round2(amount);
    const allocations = [];
    op.lines.forEach((l, i) => {
      if ((l.fund || '05') !== fund || left <= 0) return;
      const take = Math.min(balances[i], left);
      if (take > 0) {
        allocations.push({ line: i, amount: round2(take) });
        left = round2(left - take);
      }
    });
    const lines = allocations.map(({ line, amount: amt }) => {
      const l = op.lines[line];
      return { itemId: revenueItem(l.itemId) ? l.itemId : '', code: l.code, description: `${l.label} (O.P. ${op.no})`, amount: amt };
    });
    const r = ctx.invoke(user, 'POST', '/api/finance/receipts', { fund, date: body.date, mode: body.mode, checkNo: body.checkNo, bank: body.bank, studentId: st.id, payorName: text(body.payorName, 160) || st.name, lines });
    const rec = data().finReceipts.find((x) => x.id === r.id);
    Object.assign(rec, { orderOfPaymentId: op.id, orderOfPaymentNo: op.no });
    (op.payments ||= []).push({ receiptId: r.id, no: r.no, date: r.date, amount: round2(amount), allocations, at: iso(), by: user.name });
    audit(user, `Paid ${peso(amount)} on order of payment ${op.no}: O.R. ${r.no}`, { studentId: st.id });
    if (op.kind === 'document') {
      // A document request: paid once the order is (server/academic.js moves it on and tells the student).
      if (orderStatus(op) === 'paid') ctx.documentPaid?.(op, r, user);
    } else {
      tell([st.id], user, { system: 'uis', kind: 'order.paid', title: `Payment received: O.R. ${r.no}, ${peso(amount)}`, body: `Order of payment ${op.no} · ${termName(op.termId)}`, link: '/academic/#/me/assessment' });
      checkOfficial(st, op.termId, user);
    }
    save();
    return { order: orderView(op), receipt: { id: r.id, no: r.no, total: r.total } };
  });
  // A cancelled official receipt (Finance): an officially enrolled registration that rested on it goes back to Assessed.
  function receiptCancelled(r, user) {
    const op = r.orderOfPaymentId ? byId(data().ordersOfPayment, r.orderOfPaymentId) : null;
    if (!op) return;
    const st = student(op.studentId);
    audit(user, `O.R. ${r.no} for order of payment ${op.no} was cancelled: ${r.cancelReason || ''}`, { studentId: op.studentId });
    if (op.kind === 'document') return ctx.documentUnpaid?.(op, r, user);
    const reg = registrationOf(op.studentId, op.termId);
    const a = currentAssessment(op.studentId, op.termId);
    if (st && reg?.status === 'enrolled' && ['paid', 'downpayment'].includes(reg.officialVia) && a && !officialBy(S(), { net: a.net, paid: paidFor(op.studentId, op.termId) })) {
      Object.assign(reg, { status: 'open', officialAt: null, officialVia: null, officialBy: null });
      reg.history.push({ at: iso(), by: user.name, status: 'assessed', note: `O.R. ${r.no} cancelled: no longer paid as the rule requires` });
      audit(user, `No longer officially enrolled in ${termName(op.termId)}: O.R. ${r.no} was cancelled`, { studentId: op.studentId });
    }
  }

  // ----- Lists and reports (Academic) -----
  // Each student of the campus with their registration for the term.
  const registrationRows = (campusId, termId) => withIndex(termId, () => rowsOf(campusId, termId));
  function rowsOf(campusId, termId) {
    const list = data().users.filter((u) => u.role === 'student' && u.status === 'active' && (u.campusIds || []).includes(campusId));
    return list.map((st) => {
      const status = statusOf(st, termId);
      if (status === 'none') return null;
      const a = currentAssessment(st.id, termId);
      const fhe = fheState(st, termId);
      const paid = paidFor(st.id, termId);
      const ops = ordersOf(st.id, termId).filter((o) => !o.cancelledAt);
      const p = profileOf(st.id) || {};
      return {
        studentId: st.id, name: st.name, studentNo: st.studentNo || '', lastName: p.lastName || '', firstName: p.firstName || '', middleName: p.middleName || '', sex: p.sex || '',
        program: programOf(st.programId)?.code || '', programId: st.programId || null, yearLevel: Number(st.yearLevel) || 1,
        status, fheEligible: fhe.eligible, fheBasis: fhe.basis, fheDecided: fheDecided(fhe), fheUnifast: fhe.unifast?.result || '',
        assessed: Boolean(a), stale: Boolean(a && a.fingerprint !== fingerprint(st, termId, scheduleFor(st, termId))),
        lecUnits: a?.load.lecUnits ?? null, labUnits: a?.load.labUnits ?? null, units: a?.load.units ?? null,
        gross: a?.gross ?? null, fhe: a?.fhe.amount ?? null, grants: a?.grantsTotal ?? null, net: a?.net ?? null, paid, balance: a ? round2(Math.max(0, a.net - paid)) : null,
        tuition: a ? sum2(a.lines.filter((l) => l.kind === 'tuition'), (l) => l.amount) : null,
        tosf: a ? sum2(a.lines.filter((l) => l.kind !== 'tuition'), (l) => l.amount) : null,
        fheTuition: a ? sum2(a.lines.filter((l) => l.kind === 'tuition'), (l) => l.fheAmount) : null,
        fheTosf: a ? sum2(a.lines.filter((l) => l.kind !== 'tuition'), (l) => l.fheAmount) : null,
        order: ops.length ? { no: ops.at(-1).no, status: orderStatus(ops.at(-1)) } : null,
      };
    }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  }
  route('GET', '/api/academic/assessments', 'academic:academic.view', ({ query, campusId }) => {
    const termId = termOr(query.termId);
    const all = registrationRows(campusId, termId);
    let rows = all;
    if (query.status) rows = rows.filter((r) => r.status === query.status || (query.status === 'stale' && r.stale) || (query.status === 'fhe-review' && !r.fheDecided) || (query.status === 'balance' && r.balance > 0));
    if (query.programId) rows = rows.filter((r) => r.programId === query.programId);
    const q = String(query.q || '').toLowerCase();
    if (q) rows = rows.filter((r) => `${r.name} ${r.studentNo}`.toLowerCase().includes(q));
    const count = (fn) => all.filter(fn).length;
    return {
      termId, termName: termName(termId), rows,
      counts: { enlisted: count((r) => r.status === 'enlisted'), assessed: count((r) => r.status === 'assessed'), enrolled: count((r) => r.status === 'enrolled'), stale: count((r) => r.stale), review: count((r) => !r.fheDecided), toBill: count((r) => r.assessed && !r.stale && r.balance > 0 && !(r.order && ['open', 'partial'].includes(r.order.status))) },
      schedules: data().feeSchedules.filter((s) => s.termId === termId && s.campusId === campusId && s.status === 'approved').length,
    };
  });

  route('GET', '/api/academic/reports/assessment-summary', 'academic:academic.view', ({ query, campusId }) => {
    const termId = termOr(query.termId);
    const rows = registrationRows(campusId, termId).filter((r) => r.assessed);
    const groups = new Map();
    for (const r of rows) {
      const k = `${r.program}|${r.yearLevel}`;
      if (!groups.has(k)) groups.set(k, { program: r.program || '(no program)', yearLevel: r.yearLevel, students: 0, gross: 0, fhe: 0, grants: 0, net: 0, collected: 0, balance: 0 });
      const g = groups.get(k);
      g.students++;
      for (const f of ['gross', 'fhe', 'grants', 'net', 'balance']) g[f] = round2(g[f] + r[f]);
      g.collected = round2(g.collected + Math.min(r.paid, r.net));
    }
    const table = [...groups.values()].sort((a, b) => a.program.localeCompare(b.program) || a.yearLevel - b.yearLevel);
    const total = { students: rows.length };
    for (const f of ['gross', 'fhe', 'grants', 'net', 'collected', 'balance']) total[f] = sum2(table, (g) => g[f]);
    return { termName: termName(termId), table, total };
  });
  route('GET', '/api/academic/reports/fhe', 'academic:academic.view', ({ query, campusId }) => {
    const termId = termOr(query.termId);
    const rows = registrationRows(campusId, termId).filter((r) => r.assessed && r.fhe > 0);
    return { termName: termName(termId), rows, total: sum2(rows, (r) => r.fhe) };
  });
  route('GET', '/api/academic/reports/unpaid-orders', 'academic:academic.view', ({ query, campusId }) => {
    const termId = termOr(query.termId);
    const rows = data().ordersOfPayment.filter((o) => o.campusId === campusId && o.termId === termId).map(orderView).filter((o) => ['open', 'partial'].includes(o.status))
      .map((o) => ({ ...o, days: Math.floor((Date.now() - Date.parse(o.createdAt)) / 86400000) })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { termName: termName(termId), rows, total: sum2(rows, (r) => r.balance) };
  });

  // ----- UniFAST's validation file: map the columns, preview, then mark each student -----
  function unifastRun(user, campusId, body, apply) {
    const csv = String(body.csv || '');
    if (!csv.trim()) fail('Choose the CSV file UniFAST sent.');
    if (Buffer.byteLength(csv) > UNIFAST_LIMITS.bytes) fail(`The file is larger than ${UNIFAST_LIMITS.bytes / 1024 / 1024} MB. Split it, or save it as CSV without extra sheets.`);
    const termId = termOr(body.termId);
    const target = body.target === 'fhe' ? 'fhe' : S().grantTypes.find((t) => t.id === body.target)?.id || fail('Pick what UniFAST validated: free higher education, or a kind of grant.');
    const { rows, error } = parseCsv(csv);
    if (error) fail(error);
    if (rows.length < 2) fail('The file has no rows under its header.');
    if (rows.length - 1 > UNIFAST_LIMITS.rows) fail(`The file has ${rows.length - 1} rows; at most ${UNIFAST_LIMITS.rows} at a time.`);
    const headers = rows[0].map((h) => text(h, 80));
    const mapping = {};
    for (const c of UNIFAST_COLUMNS) {
      const given = body.mapping?.[c.id];
      if (given !== undefined && given !== '' && given !== null) {
        const i = Number(given);
        if (!Number.isInteger(i) || i < 0 || i >= headers.length) fail(`${c.label}: pick one of the file's columns.`);
        mapping[c.id] = i;
      } else {
        const i = headers.findIndex((h) => c.guess.test(h));
        if (i >= 0 && !Object.values(mapping).includes(i)) mapping[c.id] = i;
      }
    }
    const missing = UNIFAST_COLUMNS.filter((c) => c.required && mapping[c.id] === undefined);
    const valid = (body.validValues ? String(body.validValues).split(',') : S().unifastValidValues).map((x) => x.trim().toLowerCase()).filter(Boolean);
    const campusStudents = data().users.filter((u) => u.role === 'student' && (u.campusIds || []).includes(campusId));
    const byNo = new Map(campusStudents.filter((u) => u.studentNo).map((u) => [String(u.studentNo).trim().toLowerCase(), u]));
    const nameKey = (last, first) => `${String(last).trim().toLowerCase()}|${String(first).trim().toLowerCase()}`;
    const byName = new Map();
    for (const u of campusStudents) {
      const p = profileOf(u.id) || {};
      const last = p.lastName || u.name.split(' ').at(-1);
      const first = p.firstName || u.name.split(' ').slice(0, -1).join(' ');
      const k = nameKey(last, first);
      byName.set(k, byName.has(k) ? null : u); // two students with one name: no match by name
    }
    // "Add missing grants from the file" (E11, off by default): a validated row for a student with no
    // grant of that kind gets one, of the file's amount (its column) or the amount given.
    const addMissing = target !== 'fhe' && (body.addMissing === true || body.addMissing === 'true');
    const fallbackAmount = body.missingAmount === undefined || body.missingAmount === '' || body.missingAmount === null ? null : Number(body.missingAmount);
    if (addMissing && fallbackAmount != null) {
      const p = moneyProblem(body.missingAmount, { max: 1000000, label: 'The amount for grants added from the file' });
      if (p) fail(p);
    }
    const out = [];
    const seen = new Set();
    if (!missing.length) {
      rows.slice(1).forEach((cells, i) => {
        const get = (id) => (mapping[id] === undefined ? '' : text(cells[mapping[id]], 120));
        const no = get('studentNo');
        const value = get('status');
        const st = (no && byNo.get(no.toLowerCase())) || (!no && get('lastName') && byName.get(nameKey(get('lastName'), get('firstName')))) || null;
        const result = valid.includes(value.toLowerCase()) ? 'validated' : 'not-validated';
        let note = '';
        let add = null;
        if (!st) note = 'No student at this campus with this number';
        else if (seen.has(st.id)) note = 'Listed twice in the file: the first row counts';
        else if (target !== 'fhe' && !activeGrants(st.id, termId).some((g) => g.type === target)) {
          note = `No ${grantTypeLabel(target)} on record for this term`;
          if (addMissing && result === 'validated') {
            const raw = get('amount').replace(/[₱,\s]/g, '');
            const amount = raw && !moneyProblem(raw) && Number(raw) > 0 ? round2(raw) : fallbackAmount;
            if (amount > 0) {
              add = { amount };
              note = `${grantTypeLabel(target)} added from the file: ${peso(amount)}`;
            } else note += ': no amount in the file, and none given for grants added from it';
          }
        }
        if (st && !seen.has(st.id)) seen.add(st.id);
        out.push({ row: i + 2, studentNo: no, name: st?.name || [get('firstName'), get('lastName')].filter(Boolean).join(' '), value, result: st ? result : 'unmatched', studentId: st?.id || null, note, add, apply: Boolean(st) && (!note || Boolean(add)) });
      });
    }
    // On record in ATLAS but not in the file: not found.
    const expected = target === 'fhe'
      ? campusStudents.filter((u) => currentAssessment(u.id, termId)?.fhe.amount > 0)
      : campusStudents.filter((u) => activeGrants(u.id, termId).some((g) => g.type === target));
    const notFound = expected.filter((u) => !seen.has(u.id)).map((u) => ({ studentId: u.id, studentNo: u.studentNo || '', name: u.name, result: 'not-found' }));
    const counts = {
      rows: out.length, added: out.filter((r) => r.add).length, validated: out.filter((r) => r.apply && r.result === 'validated').length, notValidated: out.filter((r) => r.apply && r.result === 'not-validated').length,
      unmatched: out.filter((r) => r.result === 'unmatched').length, skipped: out.filter((r) => r.result !== 'unmatched' && !r.apply).length, notFound: notFound.length,
    };
    const preview = { headers, mapping, missing: missing.map((c) => c.label), validValues: valid, termId, termName: termName(termId), target, addMissing, counts, rows: out.slice(0, 300), notFound: notFound.slice(0, 300) };
    if (!apply) return preview;
    if (missing.length) fail(`Map the column for: ${missing.map((c) => c.label).join(', ')}.`);
    const importId = randomUUID();
    const mark = (st, result) => {
      const stamp = { result, at: iso(), by: user.name, importId };
      if (target === 'fhe') {
        const reg = ensureRegistration(st, termId);
        (reg.fhe ||= { decision: null, disqualifications: [] }).unifast = stamp;
      } else for (const g of activeGrants(st.id, termId).filter((x) => x.type === target)) g.unifast = stamp;
    };
    for (const r of out.filter((x) => x.add)) {
      const st = byId(data().users, r.studentId);
      const g = { id: randomUUID(), studentId: st.id, termId, campusId: campusOf(st), status: 'active', type: target, mode: 'amount', value: r.add.amount, covers: [], sponsor: 'CHED-UniFAST', reference: text(body.fileName, 60) || 'UniFAST file', unifast: null, addedFromImport: importId, createdAt: iso(), createdBy: user.name };
      data().grants.push(g);
      audit(user, `Added ${grantTypeLabel(target)} for ${termName(termId)} from UniFAST's file (${text(body.fileName, 120) || 'no file name'}): ${peso(g.value)} of every fee`, { studentId: st.id });
    }
    for (const r of out.filter((x) => x.apply)) mark(byId(data().users, r.studentId), r.result);
    for (const r of notFound) mark(byId(data().users, r.studentId), 'not-found');
    // Kept: who was matched and the result, not the file's rows.
    data().unifastImports.push({
      id: importId, campusId, termId, target, fileName: text(body.fileName, 120), at: iso(), by: user.name, counts,
      results: [...out.filter((x) => x.apply).map((r) => ({ studentId: r.studentId, studentNo: r.studentNo, result: r.result })), ...notFound.map((r) => ({ studentId: r.studentId, studentNo: r.studentNo, result: 'not-found' }))].slice(0, UNIFAST_LIMITS.rows),
    });
    if (data().unifastImports.length > 200) data().unifastImports.splice(0, data().unifastImports.length - 200);
    audit(user, `Imported UniFAST validation for ${target === 'fhe' ? 'free higher education' : grantTypeLabel(target)}, ${termName(termId)}: ${addMissing ? `${counts.added} grants added from the file (Add missing grants on), ` : ''}${counts.validated} validated, ${counts.notValidated} not validated, ${counts.notFound} not found, ${counts.unmatched} rows not matched`);
    save();
    return { ...preview, importId, imported: true };
  }
  const UNIFAST_BODY = { body: { csv: t.str(UNIFAST_LIMITS.bytes + 1024), fileName: t.str(200), termId: t.str(100), target: t.str(40), validValues: t.str(400), addMissing: t.any(), missingAmount: t.str(20), mapping: t.obj({ studentNo: t.str(4), lastName: t.str(4), firstName: t.str(4), status: t.str(4), amount: t.str(4) }) } };
  route('POST', '/api/academic/unifast/preview', 'academic:academic.records', ({ user, body, campusId }) => unifastRun(user, campusId, body, false), UNIFAST_BODY);
  route('POST', '/api/academic/unifast/import', 'academic:academic.records', ({ user, body, campusId }) => unifastRun(user, campusId, body, true), UNIFAST_BODY);
  route('GET', '/api/academic/unifast/imports/:id', 'academic:academic.view', ({ params, campusId }) => {
    const imp = byId(data().unifastImports, params.id);
    if (!imp || imp.campusId !== campusId) fail('Import not found.', 404);
    return { ...imp, targetLabel: imp.target === 'fhe' ? 'Free higher education' : grantTypeLabel(imp.target), termName: termName(imp.termId), results: imp.results.map((r) => ({ ...r, name: studentName(r.studentId) })) };
  });

  // ----- Students' own assessment (Academic → My assessment) -----
  route('GET', '/api/academic/my/assessment', 'academic', ({ user, query }) => {
    if (user.role !== 'student') fail('This is for students.', 403);
    const termId = query.termId && byId(data().terms, query.termId) ? query.termId : currentTermId();
    if (!termId) return { termId: null, status: 'none', statusLabel: REGISTRATION_STATUS.none, assessment: null, orders: [], grants: [], terms: [] };
    return feesView(user, termId, { forStudent: true });
  });

  // ----- For Academic's other screens (server/academic.js) -----
  // The COR's assessment part, and each student's registration status in the lists.
  function corPart(st, termId) {
    const a = currentAssessment(st.id, termId);
    const status = statusOf(st, termId);
    const ops = ordersOf(st.id, termId).filter((o) => !o.cancelledAt);
    return {
      status, statusLabel: REGISTRATION_STATUS[status],
      assessment: a ? { seq: a.seq, createdAt: a.createdAt, lines: a.lines.map((l) => ({ kind: l.kind, label: l.label, basis: l.basis, amount: l.amount, fhe: l.fhe })), gross: a.gross, fhe: a.fhe.amount, grants: a.grants.map((g) => ({ label: g.label, amount: g.amount })), net: a.net } : null,
      paid: paidFor(st.id, termId), order: ops.length ? { no: ops.at(-1).no, status: orderStatus(ops.at(-1)) } : null,
    };
  }
  const statusMap = (termId) => withIndex(termId, () => {
    const out = new Map();
    for (const u of data().users) if (u.role === 'student') out.set(u.id, statusOf(u, termId));
    return out;
  });
  // The enrollment list and its FHE billing CSV (UniFAST Form 2): status and amounts per student.
  const billing = (campusId, termId) => new Map(registrationRows(campusId, termId).map((r) => [r.studentId, {
    registration: r.status, fheUnifast: r.fheUnifast,
    assessment: r.assessed ? { tuition: r.tuition, tosf: r.tosf, gross: r.gross, fheTuition: r.fheTuition, fheTosf: r.fheTosf, fhe: r.fhe, grants: r.grants, net: r.net, fheEligible: r.fheEligible } : null,
  }]));
  const counts = (campusId, termId) => {
    const rows = registrationRows(campusId, termId);
    return { enrolled: rows.filter((r) => r.status === 'enrolled').length, enlisted: rows.filter((r) => r.status === 'enlisted').length, stale: rows.filter((r) => r.stale).length, review: rows.filter((r) => !r.fheDecided).length };
  };
  ctx.fees = { counts, billing, corPart, statusOf: (st, termId) => statusOf(st, termId), statusMap, receiptCancelled, assess, checkOfficial, orderStatus, fheState, documentOrder, cancelOrder, orderView };
  return ctx.fees;
}

// ----- Demo data: removed with the demo; real records that point at demo ones are left consistent -----
export const FEE_COLLECTIONS = ['feeSchedules', 'registrations', 'assessments', 'grants', 'ordersOfPayment', 'unifastImports'];
export function removeFeesDemo(data) {
  const users = new Set(data.users.filter((u) => u.demo).map((u) => u.id));
  const terms = new Set(data.terms.filter((t) => t.demo).map((t) => t.id));
  const campuses = new Set(data.campuses.filter((c) => c.demo).map((c) => c.id));
  const gone = (x) => x.demo || users.has(x.studentId) || terms.has(x.termId) || campuses.has(x.campusId);
  for (const k of FEE_COLLECTIONS) data[k] = (data[k] || []).filter((x) => !gone(x));
  // A real schedule copied from a demo one keeps its lines; a demo predecessor is simply gone.
  for (const s of data.feeSchedules) if (s.supersedes && !data.feeSchedules.some((x) => x.id === s.supersedes)) s.supersedes = null;
  // UniFAST results naming demo students lose those rows.
  for (const i of data.unifastImports) i.results = (i.results || []).filter((r) => !users.has(r.studentId));
}

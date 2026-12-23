// Fees and free higher education, shared by the server and the browser: the kinds of fee line on a
// fee schedule, which schedule applies to a student, the assessment arithmetic (units × rates,
// fixed fees, rounding to centavos), the deductions in their order (Free Higher Education under
// RA 10931 first, then scholarships and grants, never below zero), the free higher education
// eligibility rules, and the rule that makes a registration "officially enrolled".
//
// Every legal rule here is a default to confirm with CBSUA (the registrar, accounting, the cashier
// and the UniFAST focal person); each is a setting under Academic → Fee schedules → Rules.

// ----- Money -----
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
// Sums in centavos, so 0.1 + 0.2 is 0.30.
export const sum2 = (list, fn = (x) => x) => list.reduce((s, x) => s + Math.round(Number(fn(x) || 0) * 100), 0) / 100;
// A problem with an amount, or null: a number, not negative, at most 2 decimals, at most `max`.
export function moneyProblem(v, { max = 1000000, label = 'The amount' } = {}) {
  if (v === '' || v == null || typeof v === 'boolean') return `${label} is required.`;
  const n = Number(v);
  if (!Number.isFinite(n)) return `${label} must be a number.`;
  if (n < 0) return `${label} cannot be negative.`;
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return `${label} has more than 2 decimals (centavos).`;
  if (n > max) return `${label} is more than ${max.toLocaleString('en-PH')}.`;
  return null;
}
// One formatter for every amount (toLocaleString with options builds a new one per call: 40× slower on a big school).
const PESO = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const peso = (n) => `₱${PESO.format(Number(n) || 0)}`;

// ----- Fee lines -----
// per: how the amount is worked out. unit: the rate × lecture units; lab: × laboratory units or ×
// subjects with a laboratory (the Laboratory fee basis setting); fixed: once per student; subject:
// once per student taking that subject.
export const FEE_KINDS = [
  { id: 'tuition', label: 'Tuition (per lecture unit)', short: 'Tuition', per: 'unit' },
  { id: 'lab', label: 'Laboratory fee', short: 'Laboratory', per: 'lab' },
  { id: 'misc', label: 'Miscellaneous fee', short: 'Miscellaneous', per: 'fixed' },
  { id: 'other', label: 'Other school fee', short: 'Other school fees', per: 'fixed' },
  { id: 'subject', label: 'Subject fee', short: 'Subject fees', per: 'subject' },
];
export const feeKind = (id) => FEE_KINDS.find((k) => k.id === id);

// The fees RA 10931 (Sec. 4) names as covered besides tuition: "library fees, computer fees,
// laboratory fees, school identification card fees, athletic fees, admission fees, development
// fees, guidance fees, handbook fees, entrance fees, registration fees, medical and dental fees,
// cultural fees and other similar or related fees". To confirm with CBSUA which of its fees these are.
export const FHE_NAMED_FEES = ['library', 'computer', 'laboratory', 'school id', 'identification', 'athletic', 'admission', 'development', 'guidance', 'handbook', 'entrance', 'registration', 'medical', 'dental', 'cultural'];
// A new line's FHE coverage: tuition and laboratory fees yes; a miscellaneous or other school fee
// when its name is one the law names; a subject fee no. The registrar can change it on each line.
export function fheDefault(kind, label = '') {
  if (kind === 'tuition' || kind === 'lab') return true;
  if (kind === 'subject') return false;
  const l = String(label).toLowerCase();
  return FHE_NAMED_FEES.some((w) => l.includes(w));
}

export const SCHEDULE_STATUS = {
  draft: 'Draft',
  submitted: 'Waiting for approval',
  approved: 'Approved',
  returned: 'Returned',
  superseded: 'Replaced by a newer version',
};

// ----- Which schedule applies -----
// The most specific approved schedule for the term and campus: program and year level, then
// program only, then year level only, then all programs and year levels.
export const specificity = (s) => (s.programId ? 2 : 0) + (s.yearLevel ? 1 : 0);
export function matchSchedule(schedules, { termId, campusId, programId, yearLevel }) {
  const fits = schedules.filter((s) => s.status === 'approved' && s.termId === termId && s.campusId === campusId
    && (!s.programId || s.programId === programId) && (!s.yearLevel || Number(s.yearLevel) === Number(yearLevel)));
  return fits.sort((a, b) => specificity(b) - specificity(a) || (b.version || 1) - (a.version || 1))[0] || null;
}
// The schedule a more specific one takes the place of (E7): the most specific approved schedule of
// the same term and campus that is more general and covers the same students; null when none.
export function generalScheduleFor(schedules, s) {
  const fits = schedules.filter((g) => g.id !== s.id && g.status === 'approved' && g.termId === s.termId && g.campusId === s.campusId
    && specificity(g) < specificity(s) && (!g.programId || g.programId === s.programId) && (!g.yearLevel || Number(g.yearLevel) === Number(s.yearLevel)));
  return fits.sort((a, b) => specificity(b) - specificity(a) || (b.version || 1) - (a.version || 1))[0] || null;
}
// The kinds of fee the general schedule has and the specific one lacks, as warnings.
export function missingKindWarnings(specific, general) {
  if (!general) return [];
  const have = new Set((specific.lines || []).map((l) => l.kind));
  return FEE_KINDS.filter((k) => !have.has(k.id) && (general.lines || []).some((l) => l.kind === k.id))
    .map((k) => `This schedule has no ${KIND_NOUN[k.id]}; the general one does (${general.name || 'all programs and year levels'}). The students it covers would not be charged ${k.id === 'tuition' ? 'it' : 'them'}.`);
}
const KIND_NOUN = { tuition: 'tuition', lab: 'laboratory fees', misc: 'miscellaneous fees', other: 'other school fees', subject: 'subject fees' };
export const scopeLabel = (s, { program = '', yearLabel = (y) => `Year ${y}` } = {}) => `${s.programId ? program || 'One program' : 'All programs'} · ${s.yearLevel ? yearLabel(s.yearLevel) : 'all year levels'}`;

// ----- A student's load -----
// subjects: [{ courseId, code, title, units, labUnits }]. Lecture units are the units that are not laboratory.
export function loadOf(subjects) {
  const list = subjects.map((s) => {
    const units = Number(s.units) || 0;
    const labUnits = Math.min(units, Number(s.labUnits) || 0);
    return { courseId: s.courseId, code: s.code || '', title: s.title || '', units, labUnits, lecUnits: units - labUnits };
  }).sort((a, b) => a.code.localeCompare(b.code));
  return {
    subjects: list,
    units: list.reduce((a, s) => a + s.units, 0),
    lecUnits: list.reduce((a, s) => a + s.lecUnits, 0),
    labUnits: list.reduce((a, s) => a + s.labUnits, 0),
    labSubjects: list.filter((s) => s.labUnits > 0).length,
  };
}

// ----- The assessment -----
// The fee lines a student owes under a schedule: [{ lineId, kind, label, itemId, quantity, rate,
// basis, amount, fhe }]. Lines that come to nothing (no laboratory units, a subject not taken) are left out.
export function computeLines(schedule, load, labBasis = schedule.labBasis || 'unit') {
  const out = [];
  for (const l of schedule.lines || []) {
    const rate = round2(l.amount);
    let quantity = 1;
    let basis = 'Fixed';
    if (l.kind === 'tuition') {
      quantity = load.lecUnits;
      basis = `${load.lecUnits} lecture unit${load.lecUnits === 1 ? '' : 's'} × ${peso(rate)}`;
    } else if (l.kind === 'lab') {
      quantity = labBasis === 'subject' ? load.labSubjects : load.labUnits;
      basis = labBasis === 'subject' ? `${quantity} subject${quantity === 1 ? '' : 's'} with a laboratory × ${peso(rate)}` : `${quantity} laboratory unit${quantity === 1 ? '' : 's'} × ${peso(rate)}`;
    } else if (l.kind === 'subject') {
      const s = load.subjects.find((x) => x.courseId === l.courseId);
      if (!s) continue;
      basis = s.code;
    }
    const amount = round2(quantity * rate);
    if (!(amount > 0)) continue;
    out.push({ lineId: l.id, kind: l.kind, label: l.label, itemId: l.itemId || null, code: l.code || '', fund: l.fund || '', courseId: l.courseId || null, quantity, rate, basis, amount, fhe: Boolean(l.fhe) });
  }
  return out;
}

// Deductions, in order: Free Higher Education covers every line marked FHE in full (when the
// student is eligible); then each grant, in the order given, takes from what is left of the lines
// it covers: a percentage of each line, or an amount spread over the lines in order. Nothing goes
// below zero. Returns the lines with fhe, grants and net per line, and the totals.
// grants: [{ id, label, mode: 'percent'|'amount', value, covers: [kind…] (empty = every line) }]
export function applyDeductions(lines, { fhe = false, grants = [] } = {}) {
  const out = lines.map((l) => {
    const fheAmount = fhe && l.fhe ? round2(l.amount) : 0;
    return { ...l, fheAmount, grantAmounts: {}, net: round2(l.amount - fheAmount) };
  });
  const applied = [];
  for (const g of grants) {
    const covered = out.filter((l) => !g.covers?.length || g.covers.includes(l.kind));
    let total = 0;
    if (g.mode === 'percent') {
      const pct = Math.min(100, Math.max(0, Number(g.value) || 0));
      for (const l of covered) {
        const take = Math.min(l.net, round2((l.net * pct) / 100));
        if (take > 0) {
          l.grantAmounts[g.id] = round2((l.grantAmounts[g.id] || 0) + take);
          l.net = round2(l.net - take);
          total = round2(total + take);
        }
      }
    } else {
      let left = round2(Math.max(0, Number(g.value) || 0));
      for (const l of covered) {
        const take = Math.min(l.net, left);
        if (take > 0) {
          l.grantAmounts[g.id] = round2((l.grantAmounts[g.id] || 0) + take);
          l.net = round2(l.net - take);
          left = round2(left - take);
          total = round2(total + take);
        }
      }
    }
    applied.push({ id: g.id, label: g.label, type: g.type || '', mode: g.mode, value: Number(g.value) || 0, amount: total });
  }
  const gross = sum2(out, (l) => l.amount);
  const fheTotal = sum2(out, (l) => l.fheAmount);
  const grantsTotal = sum2(applied, (g) => g.amount);
  return { lines: out, gross, fhe: fheTotal, grants: applied, grantsTotal, net: Math.max(0, round2(gross - fheTotal - grantsTotal)) };
}

// ----- Officially enrolled -----
// How the rule is met, or null: nothing to pay; paid in full; or the down payment (a setting).
export function officialBy(settings, { net, paid }) {
  if (!(net > 0)) return 'zero';
  if (paid >= net) return 'paid';
  if (settings?.enrollRule === 'downpayment' && paid > 0 && paid >= round2((net * (Number(settings.downPaymentPercent) || 0)) / 100)) return 'downpayment';
  return null;
}
export const OFFICIAL_VIA = { zero: 'nothing to pay', paid: 'paid in full', downpayment: 'down payment', override: 'registrar override' };

export const REGISTRATION_STATUS = {
  none: 'Not registered',
  enlisted: 'Enlisted',
  assessed: 'Assessed',
  enrolled: 'Officially enrolled',
};
export const REGISTRATION_KIND = { none: 'gray', enlisted: 'amber', assessed: 'blue', enrolled: 'green' };

// ----- Free Higher Education (RA 10931) eligibility -----
export const FHE_RULES = [
  ['citizen', 'Filipino citizen'],
  ['firstDegree', 'Taking a first undergraduate degree (no bachelor\'s degree yet)'],
  ['residency', 'Within the maximum residency (program length plus the extra years)'],
  ['notDisqualified', 'Not disqualified'],
];
// facts: { citizenship, priorDegree, firstDegree ('yes' | 'no' | ''), semesters, programYears, disqualifications: [labels] }.
// Each rule: pass, fail or unknown (ATLAS does not know: the registrar decides). eligible: true when
// every rule switched on passes, false when one fails, null when one is unknown.
export function fheEvaluate(settings, facts) {
  const s = settings?.fhe || DEFAULT_FEE_SETTINGS.fhe;
  const rules = [];
  const add = (id, result, detail) => rules.push({ id, label: FHE_RULES.find(([k]) => k === id)[1], result, detail });
  if (s.citizen) {
    const c = String(facts.citizenship || '').trim();
    add('citizen', !c ? 'unknown' : /filipino|philippine/i.test(c) ? 'pass' : 'fail', c ? `Citizenship on the record: ${c}` : 'No citizenship on the record');
  }
  if (s.firstDegree) {
    // The earlier degree on the record, else the student's own answer at registration (yes / no).
    const p = String(facts.priorDegree || '').trim();
    if (p) add('firstDegree', 'fail', `Already has: ${p}`);
    else if (facts.firstDegree === 'no') add('firstDegree', 'fail', 'Answered at registration: already has a bachelor\'s degree');
    else add('firstDegree', 'pass', facts.firstDegree === 'yes' ? 'Answered at registration: a first undergraduate degree' : 'No earlier bachelor\'s degree on the record');
  }
  if (s.residency) {
    const years = Number(facts.programYears) || Number(s.programYears) || 4;
    const max = (years + (Number(s.extraYears) || 0)) * 2;
    const n = Number(facts.semesters) || 0;
    add('residency', n <= max ? 'pass' : 'fail', `Semester ${n} of at most ${max} (${years}-year program + ${Number(s.extraYears) || 0})`);
  }
  if (s.notDisqualified) {
    const d = facts.disqualifications || [];
    add('notDisqualified', d.length ? 'fail' : 'pass', d.length ? `Marked: ${d.join('; ')}` : 'No disqualification marked');
  }
  const eligible = rules.some((r) => r.result === 'fail') ? false : rules.some((r) => r.result === 'unknown') ? null : true;
  return { rules, eligible };
}

// Is free higher education decided (E2)? Yes when the registrar confirmed or decided it, or when
// the rules give a result with nothing "Not known". No while it needs the registrar's review.
// fhe: the server's fheState ({ decision, evaluation }).
export const fheDecided = (fhe) => Boolean(fhe?.decision) || (fhe?.evaluation?.eligible != null && !fhe.evaluation.rules.some((r) => r.result === 'unknown'));

// The FHE billing CSV (UniFAST Form 2, Academic → Reports): officially enrolled students only, unless
// the registrar includes the assessed ones too (E6). rows: the enrollment list's rows.
export const fheBillingRows = (rows, { includeAssessed = false } = {}) => rows.filter((r) => r.assessment && (r.registration === 'enrolled' || (includeAssessed && r.registration === 'assessed')));

// ----- Orders of payment -----
export const ORDER_STATUS = {
  open: 'Unpaid',
  partial: 'Partly paid',
  paid: 'Paid',
  cancelled: 'Cancelled',
  replaced: 'Replaced',
};
export const ORDER_KIND = { open: 'amber', partial: 'blue', paid: 'green', cancelled: 'gray', replaced: 'gray' };
// What an order of payment is for: a student's assessment for a term, or a document request (E4).
export const ORDER_FOR = { assessment: 'Assessment', document: 'Document request' };

// ----- UniFAST validation file -----
// The columns the import needs, and the header names it recognizes (the exact layout of UniFAST's
// file is to confirm with a sample; the registrar maps the columns on import).
export const UNIFAST_COLUMNS = [
  { id: 'studentNo', label: 'Student number', required: true, guess: /student.?(no|num|id)|^id.?(no|number)?$|learner/i },
  { id: 'lastName', label: 'Last name', guess: /last.?name|surname|family/i },
  { id: 'firstName', label: 'First name', guess: /first.?name|given/i },
  { id: 'status', label: 'Validation result', required: true, guess: /status|result|validat|remark/i },
  { id: 'amount', label: 'Grant amount (for grants added from the file)', guess: /amount|grant.?amt|tes.?amt/i },
];
export const UNIFAST_LIMITS = { bytes: 2 * 1024 * 1024, rows: 5000 };
export const UNIFAST_RESULT = { validated: 'Validated', 'not-validated': 'Not validated', 'not-found': 'Not found' };

// ----- Settings (Academic → Fee schedules → Rules); every one to confirm with CBSUA -----
export const DEFAULT_FEE_SETTINGS = {
  labFeeBasis: 'unit', // laboratory fees per laboratory unit ('unit') or per subject with a laboratory ('subject')
  enrollRule: 'full', // officially enrolled when paid in full or nothing to pay ('full'), or after a down payment ('downpayment')
  downPaymentPercent: 50, // the down payment, as a percentage of the net payable (with 'downpayment')
  orderAfterFhe: true, // no order of payment until free higher education is decided (E2)
  fhe: {
    citizen: true, // Filipino citizens only
    firstDegree: true, // no bachelor's degree yet
    residency: true, // within the program length plus extraYears
    extraYears: 1,
    programYears: 4, // the program length when the student has no curriculum
    notDisqualified: true, // none of the disqualifications marked by the registrar
    disqualifications: [
      'Failed to comply with the school\'s admission and retention policy',
      'Exceeded the maximum residency allowed',
      'Voluntarily opted out of Free Higher Education',
    ],
  },
  grantTypes: [
    { id: 'tes', label: 'Tertiary Education Subsidy (TES)' },
    { id: 'tdp', label: 'Tulong Dunong Program (TDP)' },
    { id: 'ched', label: 'CHED scholarship' },
    { id: 'lgu', label: 'Local government scholarship' },
    { id: 'private', label: 'Private sponsor' },
  ],
  unifastValidValues: ['validated', 'valid', 'yes', 'approved', 'eligible', 'qualified'],
};

export function mergeFeeSettings(s = {}) {
  const d = structuredClone(DEFAULT_FEE_SETTINGS);
  return {
    ...d,
    ...s,
    fhe: { ...d.fhe, ...(s.fhe || {}), disqualifications: Array.isArray(s.fhe?.disqualifications) ? s.fhe.disqualifications : d.fhe.disqualifications },
    grantTypes: Array.isArray(s.grantTypes) && s.grantTypes.length ? s.grantTypes : d.grantTypes,
    unifastValidValues: Array.isArray(s.unifastValidValues) && s.unifastValidValues.length ? s.unifastValidValues : d.unifastValidValues,
  };
}

export const FEES_PERMISSION_LABELS = [
  ['academic.fees', 'Fee schedules: prepare, copy and submit them, and the fee and free higher education rules'],
  ['academic.fees.approve', 'Approve fee schedules (they are locked once approved)'],
  ['academic.holds', 'Holds on students: put and lift them for an office (library, accounting, clearance…); a hold stops document releases and transcripts'],
];

// An order of payment that counts money received earlier in another fund (after subjects were dropped):
// what the accounting office still has to move between the funds.
export const otherFundText = (list = []) => list.map((x) => `${peso(x.amount)} for ${x.label} (fund ${x.fund}) was received earlier in fund ${x.from}`).join('; ');

// ATLAS Finance – Budget: appropriations (GAA, continuing, board-approved IGF/STF budgets),
// allotments (GARO/SARO/ABM, sub-allotments), notices of cash allocation (NCA), and obligations
// on the Obligation Request and Status (ORS, fund 01) or Budget Utilization Request and Status
// (BURS, other funds), per COA-DBM Joint Circular 2013-1. Reports: the Registry of Allotments,
// Obligations and Disbursements (RAOD), the Statement of Appropriations, Allotments, Obligations,
// Disbursements and Balances (SAAODB, FAR No. 1), the aging of due and demandable obligations
// (FAR No. 3) and the Statement of Comparison of Budget and Actual Amounts (SCBAA).
// Allotments can be distributed to the offices (responsibility centers): a ledger of allocations
// and moves under each allotment, checked at Box B as a second, stricter limit (PL-12), and printed
// as the Fund/Resource Allocation (FRA, PL-13).
import { randomUUID } from 'node:crypto';
import { text } from './util.js';
import { userCan } from '../shared/roles.js';
import { ALLOTMENT_CLASSES, ACCT, round2, sum, classOf, obligationForm, fundName, coObject } from '../shared/finance.js';

const APPROPRIATION_KINDS = ['GAA – New appropriations', 'GAA – Continuing appropriations', 'Automatic appropriations (RLIP)', 'Supplemental / special purpose', 'Board-approved budget (IGF/STF)', 'Trust receipts budget'];
const ALLOTMENT_KINDS = ['GARO / ABM (comprehensive release)', 'SARO', 'Sub-allotment received', 'Board approval (IGF/STF)', 'Allotment for trust receipts'];

export function registerBudgetRoutes(route, fx) {
  const { data, save, fail, iso } = fx;
  const D = () => data();

  // ----- Balances -----
  const lineObligated = (l) => round2(l.amount + (l.adjusted || 0));
  const obligated = (o) => (o.status === 'obligated' ? sum(o.lines, lineObligated) : 0);
  // In the budget reports: obligated, or obligated and cancelled later (its cancellation is a dated adjustment).
  const reported = (o) => o.status === 'obligated' || Boolean(o.cancelledOn);
  const adjustmentText = (a) => `${a.cancelled ? 'Cancelled' : 'Adjustment'}: ${a.reason}`;
  // An obligation's vouchers (indexed while a page is read: server/util.js).
  const dvsOf = (o) => fx.rowsWith(D().finDvs, 'orsId', o.id);
  // Disbursements charged to each obligation line: paid vouchers' charges.
  function disbursedByLine(o) {
    const out = o.lines.map(() => 0);
    for (const dv of dvsOf(o)) {
      if (dv.orsId !== o.id || dv.status !== 'paid') continue;
      for (const c of dv.charges || []) if (out[c.line] !== undefined) out[c.line] = round2(out[c.line] + c.amount);
    }
    return out;
  }
  const disbursed = (o) => sum(disbursedByLine(o));
  // Charges on vouchers not yet paid (so two vouchers cannot spend the same balance).
  function pendingByLine(o, exceptDvId) {
    const out = o.lines.map(() => 0);
    for (const dv of dvsOf(o)) {
      if (dv.orsId !== o.id || dv.id === exceptDvId || ['paid', 'cancelled'].includes(dv.status)) continue;
      for (const c of dv.charges || []) if (out[c.line] !== undefined) out[c.line] = round2(out[c.line] + c.amount);
    }
    return out;
  }
  // An allotment is good for its own year; a continuing one also after it.
  const goodIn = (a, date) => String(a.fy) === date.slice(0, 4) || Boolean(fx.byId(D().finAppropriations, a.appropriationId)?.kind.includes('Continuing'));
  const allotmentUsed = (a, exceptOrsId) => sum(D().finObligations.filter((o) => o.status === 'obligated' && o.id !== exceptOrsId).flatMap((o) => o.lines.filter((l) => l.allotmentId === a.id)), lineObligated);
  const allotmentView = (a) => {
    const used = allotmentUsed(a);
    return { ...a, classLabel: ALLOTMENT_CLASSES.find((c) => c.id === a.cls)?.label, obligated: used, balance: round2(a.amount - used), papName: fx.S().paps.find((p) => p.code === a.pap)?.name || '' };
  };
  // ----- Allocations to offices (PL-12) -----
  // Each entry adds to (or, negative, takes from) one office's share of an allotment. An office "has
  // an allocation" from an allotment once it has any entry on it; the rest of the allotment is "not
  // allocated". Once an allotment is distributed, Box B also checks the requesting office's share.
  const allocEntries = (a) => D().finAllocations.filter((x) => x.allotmentId === a.id);
  const distributed = (a) => D().finAllocations.some((x) => x.allotmentId === a.id);
  const officeObligated = (a, office, exceptOrsId) => sum(D().finObligations.filter((o) => o.status === 'obligated' && o.id !== exceptOrsId && (o.office || '') === office).flatMap((o) => o.lines.filter((l) => l.allotmentId === a.id)), lineObligated);
  function allocationOf(a, exceptOrsId) {
    const entries = allocEntries(a);
    const codes = [...new Set(entries.map((x) => x.office))];
    const offices = codes.map((office) => {
      const allocated = sum(entries.filter((x) => x.office === office), (x) => x.amount);
      const used = officeObligated(a, office, exceptOrsId);
      return { office, officeName: fx.office(office)?.name || office, allocated, obligated: used, balance: round2(allocated - used) };
    }).sort((x, y) => x.office.localeCompare(y.office));
    const allocated = sum(offices, (o) => o.allocated);
    // Obligations by offices with no allocation (made before the allotment was distributed, or with no office).
    const others = round2(allotmentUsed(a, exceptOrsId) - sum(offices, (o) => o.obligated));
    return { distributed: entries.length > 0, offices, allocated, notAllocated: { allocated: round2(a.amount - allocated), obligated: others, balance: round2(a.amount - allocated - others) } };
  }
  const peso = (v) => `₱${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const alName = (a) => `${a.ref || a.kind} (${a.cls}, ${a.pap})`;
  // The second check at Box B: the office's share of a distributed allotment covers the amount.
  function checkOffice(a, office, amount, exceptOrsId) {
    if (!distributed(a)) return;
    const al = allocationOf(a, exceptOrsId);
    const share = office ? al.offices.find((x) => x.office === office) : null;
    if (!office) fail(`Allotment ${alName(a)} is distributed to the offices: give the request its responsibility center first.`);
    if (!share) fail(`Allotment ${alName(a)} is distributed to the offices, and ${fx.office(office)?.name || office} has no allocation from it. The budget office allocates it on Budget → By office.`);
    if (amount > share.balance) fail(`Not enough in the office's allocation: ${share.officeName} has ${peso(share.balance)} left of its ${peso(share.allocated)} from ${alName(a)}; this request needs ${peso(amount)}.`);
  }

  // Allotments under continuing appropriations stay available in later years: what is left at the start of `year`.
  const isContinuing = (a) => Boolean(fx.byId(D().finAppropriations, a.appropriationId)?.kind.includes('Continuing'));
  function carried(year, fund) {
    return D().finAllotments.filter((a) => a.fy < year && (!fund || a.fund === fund) && isContinuing(a)).map((a) => {
      const before = sum(D().finObligations.filter((o) => reported(o) && (o.obligatedDate || o.date) < `${year}-01-01`).flatMap((o) => o.lines.map((l, i) => ({ o, l, i }))).filter(({ l }) => l.allotmentId === a.id), ({ o, i }) => obligatedBy(o, i, `${year - 1}-12-31`));
      return { a, amount: round2(a.amount - before) };
    }).filter((x) => x.amount > 0);
  }
  const appropriationAllotted = (ap) => sum(D().finAllotments.filter((a) => a.appropriationId === ap.id), (a) => a.amount);
  const appropriationView = (ap) => ({ ...ap, allotted: appropriationAllotted(ap), unreleased: round2(ap.amount - appropriationAllotted(ap)), papName: fx.S().paps.find((p) => p.code === ap.pap)?.name || '' });

  function obligationView(o, { detail = false } = {}) {
    const paid = disbursedByLine(o);
    const pending = pendingByLine(o);
    const total = sum(o.lines, o.status === 'cancelled' ? (l) => l.amount : lineObligated); // cancelled: what it was for
    const out = {
      ...o, payeeName: fx.cardName(o.payeeId), payeeAddress: fx.byId(D().finCards, o.payeeId)?.address || '', officeName: fx.office(o.office)?.name || o.office, total, obligatedAmount: obligated(o),
      disbursed: sum(paid), unpaid: o.status === 'obligated' ? round2(obligated(o) - sum(paid)) : 0,
      lines: o.lines.map((l, i) => ({ ...l, title: fx.accountTitle(l.code), uacs: coObject(l.code), obligated: lineObligated(l), disbursed: paid[i], pending: pending[i], available: round2(lineObligated(l) - paid[i] - pending[i]), allotmentRef: fx.byId(D().finAllotments, l.allotmentId)?.ref || '' })),
    };
    if (detail) {
      // Payable: what is due to the payee — accepted deliveries for a purchase order, otherwise what is on vouchers.
      const po = o.source?.kind === 'po' ? fx.byId(D().finPos, o.source.id) : null;
      const accepted = po ? sum(fx.live(D().finIars).filter((i) => i.poId === po.id), (i) => i.total) : 0;
      out.payable = round2(Math.min(out.status === 'obligated' ? out.obligatedAmount : out.total, Math.max(accepted, out.disbursed + sum(pending))));
      out.dvs = D().finDvs.filter((d) => d.orsId === o.id).map((d) => ({ id: d.id, no: d.no, date: d.date, gross: d.gross, net: d.net, status: d.status, paidDate: d.paidDate }));
      // The requesting office's share of each distributed allotment on the request (before this request, while a draft).
      out.officeAllocations = [...new Set(o.lines.map((l) => l.allotmentId))].map((id) => fx.byId(D().finAllotments, id)).filter((a) => a && distributed(a)).map((a) => {
        const share = allocationOf(a, o.status === 'draft' ? o.id : undefined).offices.find((x) => x.office === (o.office || ''));
        return { allotmentId: a.id, ref: a.ref || a.kind, cls: a.cls, office: o.office || '', officeName: share?.officeName || fx.office(o.office)?.name || '', allocated: share?.allocated || 0, obligated: share?.obligated || 0, balance: share?.balance || 0, has: Boolean(share), need: sum(o.lines.filter((l) => l.allotmentId === a.id), lineObligated) };
      });
      out.po = o.source?.kind === 'po' ? (({ id, no, total: t }) => ({ id, no, total: t }))(fx.byId(D().finPos, o.source.id) || {}) : null;
    }
    return out;
  }
  fx.obligationView = obligationView;
  fx.pendingByLine = pendingByLine;
  fx.disbursedByLine = disbursedByLine;
  fx.lineObligated = lineObligated;

  // ----- Appropriations -----
  route('GET', '/api/finance/appropriations', 'finance:finance.view', ({ query }) => {
    const year = Number(query.fy) || fx.fy();
    return D().finAppropriations.filter((a) => a.fy === year && (!query.fund || a.fund === query.fund)).map(appropriationView);
  });
  function budgetLine(body, kinds) {
    const cls = ALLOTMENT_CLASSES.some((c) => c.id === body.cls) ? body.cls : fail('Pick the allotment class (PS, MOOE, FE or CO).');
    const pap = String(body.pap || '');
    if (!fx.S().paps.some((p) => p.code === pap)) fail('Pick the program/activity/project (add it in Finance settings first).');
    return {
      fy: Number(body.fy) || fx.fy(), fund: fx.fund(String(body.fund || '')), pap, cls,
      kind: kinds.includes(body.kind) ? body.kind : kinds[0], ref: text(body.ref, 60), particulars: text(body.particulars, 300),
      amount: fx.money(body.amount, 'Amount', { allowNegative: Boolean(body.allowNegative) }),
    };
  }
  route('POST', '/api/finance/appropriations', 'finance:finance.budget', ({ user, body }) => {
    const a = { id: randomUUID(), ...budgetLine(body, APPROPRIATION_KINDS), date: fx.date(body.date || fx.today()), createdAt: iso(), createdBy: user.name };
    D().finAppropriations.push(a);
    fx.audit(user, `Recorded appropriation ${a.ref || a.kind}: ${a.cls} ₱${a.amount.toLocaleString()} (fund ${a.fund})`, { kind: 'appropriation', ref: a.id });
    save();
    return appropriationView(a);
  });
  route('PUT', '/api/finance/appropriations/:id', 'finance:finance.budget', ({ user, params, body }) => {
    const a = fx.byId(D().finAppropriations, params.id) || fail('Appropriation not found.', 404);
    const amount = fx.money(body.amount ?? a.amount, 'Amount');
    // A correction of a typing mistake only: once allotments are released from it, or a realignment names it,
    // the amount changes through a realignment document (Budget → Realignments), never by an edit.
    if (amount !== a.amount && (appropriationAllotted(a) > 0 || fx.realigned('appropriation', a.id))) fail('This appropriation is in use, so its amount is not edited. Record a realignment (Budget → Realignments): it names where the amount comes from or goes to, the authority, and who approved it.');
    Object.assign(a, { amount, ref: text(body.ref ?? a.ref, 60), particulars: text(body.particulars ?? a.particulars, 300) });
    fx.audit(user, `Changed appropriation ${a.ref || a.kind} to ₱${amount.toLocaleString()}`, { kind: 'appropriation', ref: a.id });
    save();
    return appropriationView(a);
  });

  // ----- Allotments -----
  route('GET', '/api/finance/allotments', 'finance:finance.view', ({ query }) => {
    const year = query.fy === 'all' ? null : Number(query.fy) || fx.fy();
    // A year's allotments, and earlier continuing allotments that still have a balance.
    return D().finAllotments.filter((a) => (year == null || a.fy === year || (a.fy < year && isContinuing(a))) && (!query.fund || a.fund === query.fund) && (!query.cls || a.cls === query.cls))
      .map((a) => ({ ...allotmentView(a), continuing: isContinuing(a), offices: distributed(a) ? allocationOf(a).offices.map(({ office, balance }) => ({ office, balance })) : null }))
      .filter((a) => year == null || a.fy === year || a.balance > 0);
  });
  route('POST', '/api/finance/allotments', 'finance:finance.budget', ({ user, body }) => {
    const a = { id: randomUUID(), ...budgetLine(body, ALLOTMENT_KINDS), date: fx.date(body.date || fx.today()), createdAt: iso(), createdBy: user.name, appropriationId: body.appropriationId || null };
    if (a.appropriationId) {
      const ap = fx.byId(D().finAppropriations, a.appropriationId) || fail('Appropriation not found.');
      if (ap.fund !== a.fund || ap.cls !== a.cls || ap.pap !== a.pap || ap.fy !== a.fy) fail('The allotment must match its appropriation (fund, year, PAP and class).');
      const left = round2(ap.amount - appropriationAllotted(ap));
      if (a.amount > left) fail(`Only ₱${left.toLocaleString()} of that appropriation is unreleased.`);
    }
    D().finAllotments.push(a);
    fx.audit(user, `Recorded allotment ${a.ref || a.kind}: ${a.cls} ₱${a.amount.toLocaleString()} (fund ${a.fund})`, { kind: 'allotment', ref: a.id });
    save();
    return allotmentView(a);
  });
  route('DELETE', '/api/finance/allotments/:id', 'finance:finance.budget', ({ user, params }) => {
    const a = fx.byId(D().finAllotments, params.id) || fail('Allotment not found.', 404);
    if (D().finObligations.some((o) => o.status !== 'cancelled' && o.lines.some((l) => l.allotmentId === a.id))) fail('Obligations are charged to this allotment.');
    if (fx.realigned('allotment', a.id)) fail('A realignment names this allotment, so it stays on record.');
    D().finAllotments = D().finAllotments.filter((x) => x !== a);
    D().finAllocations = D().finAllocations.filter((x) => x.allotmentId !== a.id);
    fx.audit(user, `Removed allotment ${a.ref || a.kind}`, { kind: 'allotment' });
    save();
    return { ok: true };
  });

  // ----- Allocations to offices -----
  const allotmentsFor = (year, fund) => D().finAllotments.filter((a) => (a.fy === year || (a.fy < year && isContinuing(a))) && (!fund || a.fund === fund))
    .filter((a) => a.fy === year || allotmentView(a).balance > 0);
  Object.assign(fx, { allotmentsFor, allotmentView, allocationOf, appropriationAllotted }); // for procurement planning (finance-planning.js)
  route('GET', '/api/finance/allocations', 'finance:finance.view', ({ query }) => {
    const year = Number(query.fy) || fx.fy();
    const list = allotmentsFor(year, query.fund || '');
    const ids = new Set(list.map((a) => a.id));
    return {
      fy: year,
      allotments: list.map((a) => ({ ...allotmentView(a), continuing: isContinuing(a), ...allocationOf(a) })),
      entries: D().finAllocations.filter((x) => ids.has(x.allotmentId)).map((x) => ({ ...x, officeName: fx.office(x.office)?.name || x.office, allotmentRef: fx.byId(D().finAllotments, x.allotmentId)?.ref || '' }))
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt) || (x.amount - y.amount)),
    };
  });
  // Allocate (from the part not yet allocated), move between offices, or return an office's unused share.
  route('POST', '/api/finance/allocations', 'finance:finance.budget', ({ user, body }) => {
    const a = fx.byId(D().finAllotments, body.allotmentId) || fail('Pick the allotment.');
    const from = String(body.from || '');
    const to = String(body.to || '');
    for (const c of [from, to]) if (c && !fx.office(c)) fail(`Office ${c} is not in Finance settings' list of offices.`);
    if (!from && !to) fail('Pick the office to allocate to.');
    if (from === to) fail('Pick two different offices.');
    const amount = fx.money(body.amount, 'Amount');
    if (!(amount > 0)) fail('The amount must be more than zero.');
    const date = fx.date(body.date || fx.today());
    if (date > fx.today()) fail('An allocation cannot be dated in the future: record it on the day it is made.');
    if (date < a.date) fail(`Allotment ${a.ref || a.kind} is dated ${a.date}; allocate on or after it.`);
    const al = allocationOf(a);
    if (!from && amount > al.notAllocated.allocated) fail(`Only ${peso(al.notAllocated.allocated)} of ${alName(a)} is not yet allocated.`);
    // What is not allocated also carries the obligations of offices with no share yet (made before the
    // allotment was distributed): those stay covered. An office that gets its first share takes its own along.
    if (!from) {
      const mine = al.offices.some((x) => x.office === to) ? 0 : officeObligated(a, to);
      const free = round2(al.notAllocated.balance + mine);
      if (amount > free) fail(`Only ${peso(Math.max(0, free))} of ${alName(a)} is free to allocate: ${peso(al.notAllocated.allocated)} is not yet allocated, and ${peso(round2(al.notAllocated.obligated - mine))} of it is already obligated by offices with no allocation. Allocate to those offices first.`);
    }
    // An office's first share takes along what it obligated before it had one, so the share must cover it:
    // otherwise its balance is below zero, and what is "free to allocate" counts money that is already spent.
    if (to && !al.offices.some((x) => x.office === to)) {
      const own = officeObligated(a, to);
      if (amount < own) fail(`${fx.office(to).name} already obligated ${peso(own)} from ${alName(a)} before it had an allocation. Its first allocation must be at least that.`);
    }
    if (from) {
      const share = al.offices.find((x) => x.office === from);
      if (!share) fail(`${fx.office(from).name} has no allocation from ${alName(a)}.`);
      if (amount > share.balance) fail(`${share.officeName} has only ${peso(share.balance)} of its allocation left (the rest is obligated).`);
    }
    const reason = text(body.reason, 300);
    if (from && !reason) fail('Give the reason for taking it from the office.');
    const base = { allotmentId: a.id, fy: a.fy, date, ref: text(body.ref, 60), reason, moveId: randomUUID(), createdAt: iso(), createdBy: user.name, createdById: user.id };
    const made = [];
    if (from) made.push({ id: randomUUID(), ...base, office: from, amount: -amount });
    if (to) made.push({ id: randomUUID(), ...base, office: to, amount });
    D().finAllocations.push(...made);
    const name = (c) => (c ? fx.office(c).name : 'not allocated');
    fx.audit(user, `${from ? `Moved ${peso(amount)} of ${a.ref || a.kind} from ${name(from)} to ${name(to)}` : `Allocated ${peso(amount)} of ${a.ref || a.kind} to ${name(to)}`}${reason ? `: ${reason}` : ''}`, { kind: 'allotment', ref: a.id });
    save();
    return { ...allotmentView(a), ...allocationOf(a) };
  });

  // ----- Notices of Cash Allocation (fund 01): cash in the MDS account -----
  route('GET', '/api/finance/ncas', 'finance:finance.view', () => {
    const year = fx.fy();
    return {
      list: D().finNcas.filter((n) => n.date.startsWith(String(year))).map((n) => ({ ...n, jevNo: fx.byId(D().finJournals, n.journalId)?.jevNo || '' })).reverse(),
      received: sum(fx.live(D().finNcas).filter((n) => n.date.startsWith(String(year))), (n) => n.amount),
      balance: fx.balance(ACCT.cashMds, { fund: '01' }),
    };
  });
  route('POST', '/api/finance/ncas', 'finance:finance.budget', ({ user, body }) => {
    const date = fx.date(body.date);
    const amount = fx.money(body.amount, 'NCA amount');
    const no = text(body.no, 40) || fail('NCA number is required.');
    if (fx.live(D().finNcas).some((n) => n.no === no)) fail(`NCA ${no} is already recorded.`);
    const j = fx.postJournal({ date, fund: '01', journal: 'GJ', user, particulars: `Receipt of NCA ${no}${body.particulars ? ` – ${text(body.particulars, 200)}` : ''}`, lines: [{ code: ACCT.cashMds, debit: amount }, { code: ACCT.subsidyNg, credit: amount }], source: { kind: 'nca' } });
    const n = { id: randomUUID(), no, date, amount, validUntil: /^\d{4}-\d{2}-\d{2}$/.test(body.validUntil || '') ? body.validUntil : `${date.slice(0, 4)}-12-31`, particulars: text(body.particulars, 200), journalId: j.id, createdBy: user.name };
    j.source.id = n.id;
    D().finNcas.push(n);
    save();
    return n;
  });
  // An NCA recorded by mistake, while its cash is still in the MDS account.
  route('POST', '/api/finance/ncas/:id/cancel', 'finance:finance.accounts', ({ user, params, body }) => {
    const n = fx.byId(D().finNcas, params.id) || fail('NCA not found.', 404);
    const cash = fx.balance(ACCT.cashMds, { fund: '01' });
    if (!n.cancelled && cash < n.amount) fail(`${/^NCA/i.test(n.no) ? n.no : `NCA ${n.no}`} was already used: ${fx.accountTitle(ACCT.cashMds)} has only ${peso(cash)} left of ${peso(n.amount)}. Void the payments made from it first, or correct the difference with a journal entry.`);
    fx.cancelRecord(n, user, body, { label: /^NCA/i.test(n.no) ? n.no : `NCA ${n.no}`, kind: 'nca' });
    save();
    return n;
  });

  // ----- NCA validity (fund 01) -----
  // An NCA can be used until its validity date; what is unused by then lapses and is not paid out. The MDS
  // cash of fund 01 is one balance in the ledger, so ATLAS works out what lapsed by assuming each payment
  // used the NCA that expires first among those received by then (the way an agency spends to avoid a lapse).
  // Other money into the MDS account (a cancelled check, an opening balance) is used after the NCAs and never
  // lapses. A reversion of unused NCA (Dr Subsidy from National Government, Cr Cash – MDS) counts against what
  // lapsed. Checked when a fund 01 voucher is paid from the MDS account (finance-cash.js, payDv); to be
  // confirmed with the DBM's rules on NCA validity and the auditor.
  const ncaUntil = (n) => (/^\d{4}-\d{2}-\d{2}$/.test(n.validUntil || '') ? n.validUntil : `${n.date.slice(0, 4)}-12-31`);
  function ncaLapse(onDate) {
    const { ncas, reverted } = ncaUse(onDate);
    if (!ncas.some((n) => n.until < onDate)) return { lapsed: 0, expired: [] };
    const expired = ncas.filter((n) => n.until < onDate && n.left > 0);
    return { lapsed: Math.max(0, round2(sum(expired, (n) => n.left) - reverted)), expired };
  }
  // Each NCA received by onDate with what is still unused of it (payments use the NCA that expires first).
  function ncaUse(onDate) {
    const ncas = fx.live(D().finNcas, onDate).filter((n) => n.date <= onDate).map((n) => ({ no: n.no, date: n.date, until: ncaUntil(n), amount: n.amount, left: n.amount }));
    const flows = [];
    let reverted = 0;
    for (const j of D().finJournals) {
      if (j.status !== 'posted' || j.fund !== '01' || j.date > onDate || j.source?.kind === 'nca' || (j.reverses && fx.byId(D().finJournals, j.reverses)?.source?.kind === 'nca')) continue;
      const cash = round2(sum(j.lines.filter((l) => l.code === ACCT.cashMds), (l) => (l.debit || 0) - (l.credit || 0)));
      if (!cash) continue;
      if (cash < 0 && j.lines.some((l) => l.code === ACCT.subsidyNg && l.debit > 0)) reverted = round2(reverted - cash);
      else flows.push({ date: j.date, amount: cash });
    }
    flows.sort((a, b) => a.date.localeCompare(b.date));
    let other = 0; // money in the MDS account that is not from an NCA
    for (const f of flows) {
      if (f.amount > 0) {
        other = round2(other + f.amount);
        continue;
      }
      let out = -f.amount;
      for (const n of ncas.filter((x) => x.date <= f.date && x.until >= f.date && x.left > 0).sort((a, b) => a.until.localeCompare(b.until) || a.date.localeCompare(b.date))) {
        const take = Math.min(n.left, out);
        n.left = round2(n.left - take);
        out = round2(out - take);
        if (!out) break;
      }
      other = round2(other - out);
    }
    return { ncas, reverted };
  }
  // Refuses a fund 01 payment from the MDS account dated after an NCA expired, when it would pay out what lapsed.
  fx.checkNcaValidity = (d, date, cash) => {
    if (d.fund !== '01' || cash.code !== ACCT.cashMds) return;
    const { lapsed, expired } = ncaLapse(date);
    if (!lapsed) return;
    const usable = round2(cash.balance - lapsed);
    if (d.net > usable) {
      const which = expired.map((n) => `NCA ${n.no} (valid until ${n.until}, ₱${n.left.toLocaleString(undefined, { minimumFractionDigits: 2 })} unused)`).join('; ');
      fail(`Not enough valid cash allocation on ${date}: ${which} expired, and its unused cash lapsed and cannot be paid out. ${peso(Math.max(0, usable))} of the MDS balance is still covered by a valid NCA; this voucher needs ${peso(d.net)}.`);
    }
  };

  // ----- Obligations (ORS / BURS) -----
  const preparer = (u) => ['finance.budget', 'finance.procure', 'finance.disburse', 'finance.accounts', 'finance.inventory'].some((p) => userCan(u, p));
  route('GET', '/api/finance/obligations', 'finance:finance.view', ({ query }) => {
    const q = String(query.q || '').toLowerCase();
    const rows = D().finObligations
      .filter((o) => (!query.fund || o.fund === query.fund) && (!query.status || (query.status === 'pending' ? o.status === 'draft' && o.submitted : query.status === 'unpaid' ? o.status === 'obligated' && obligationView(o).unpaid > 0 : o.status === query.status))
        && (!query.payeeId || o.payeeId === query.payeeId) && (!q || `${o.no} ${o.particulars} ${fx.cardName(o.payeeId)}`.toLowerCase().includes(q)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return fx.page(rows, query, obligationView); // the newest 300 unless asked (fx.page)
  });
  route('GET', '/api/finance/obligations/:id', 'finance:finance.view', ({ params }) => obligationView(fx.byId(D().finObligations, params.id) || fail('Obligation request not found.', 404), { detail: true }));
  function obligationFields(body, existing) {
    const fund = fx.fund(String(body.fund ?? existing?.fund ?? ''));
    const payeeId = (body.payeeId ?? existing?.payeeId) || fail('Pick the payee (from the Card file).');
    fx.card(payeeId);
    const lines = (Array.isArray(body.lines) ? body.lines : existing?.lines || []).map((l) => {
      const a = fx.byId(D().finAllotments, l.allotmentId) || fail('Each line is charged to an allotment.');
      if (a.fund !== fund) fail(`Allotment ${a.ref || a.kind} is for fund ${a.fund}, not ${fund}.`);
      const acct = fx.account(String(l.code || ''));
      if (classOf(acct.code) !== a.cls) fail(`${acct.code} ${acct.title} is not a ${a.cls} object code (the allotment's class).`);
      return { allotmentId: a.id, pap: a.pap, cls: a.cls, code: acct.code, amount: fx.money(l.amount, `Amount for ${acct.title}`), adjusted: 0 };
    });
    if (!lines.length) fail('Add at least one object code and amount.');
    const office = String(body.office ?? existing?.office ?? '');
    if (office && office !== existing?.office && !fx.office(office)) fail(`Office ${office} is not in Finance settings' list of offices.`);
    return {
      fund, form: obligationForm(fund), payeeId, date: fx.date(body.date ?? existing?.date ?? fx.today()),
      office, particulars: text(body.particulars ?? existing?.particulars, 1000) || fail('Particulars are required.'),
      requestedBy: { name: text(body.requestedBy?.name ?? existing?.requestedBy?.name, 120), title: text(body.requestedBy?.title ?? existing?.requestedBy?.title, 120) },
      lines,
    };
  }
  fx.createObligation = (user, body, source = null) => {
    const o = { id: randomUUID(), no: '', ...obligationFields(body), status: 'draft', submitted: Boolean(body.submit), source, createdAt: iso(), createdBy: user.name, createdById: user.id, adjustments: [] };
    o.amount = sum(o.lines, (l) => l.amount);
    D().finObligations.push(o);
    fx.audit(user, `Prepared ${o.form} for ${fx.cardName(o.payeeId)}: ₱${o.amount.toLocaleString()}`, { kind: 'obligation', ref: o.id });
    return o;
  };
  route('POST', '/api/finance/obligations', 'finance', ({ user, body }) => {
    if (!preparer(user)) fail('Your account cannot prepare obligation requests.', 403);
    const o = fx.createObligation(user, body);
    save();
    return obligationView(o);
  });
  route('PUT', '/api/finance/obligations/:id', 'finance', ({ user, params, body }) => {
    if (!preparer(user)) fail('Your account cannot prepare obligation requests.', 403);
    const o = fx.byId(D().finObligations, params.id) || fail('Obligation request not found.', 404);
    if (o.status !== 'draft') fail('Only a draft can be changed.');
    if (o.source?.kind === 'po') fail('This request was made from a purchase order and matches it; change the PO instead (cancel and redo it).');
    Object.assign(o, obligationFields(body, o));
    o.amount = sum(o.lines, (l) => l.amount);
    if (body.submit !== undefined) o.submitted = Boolean(body.submit);
    save();
    return obligationView(o);
  });
  // Box B: the budget officer certifies that the allotment is available and obligated.
  route('POST', '/api/finance/obligations/:id/obligate', 'finance:finance.budget', ({ user, params, body }) => {
    const o = fx.byId(D().finObligations, params.id) || fail('Obligation request not found.', 404);
    if (o.status !== 'draft') fail('This request is not waiting to be obligated.');
    const date = fx.date(body.date || fx.today());
    if (date > fx.today()) fail('An obligation cannot be dated in the future.');
    fx.assertOpen(date); // a closed month's obligations were reported (FAR 1, FAR 3)
    const need = {};
    for (const l of o.lines) need[l.allotmentId] = round2((need[l.allotmentId] || 0) + l.amount);
    for (const [id, amt] of Object.entries(need)) {
      const a = fx.byId(D().finAllotments, id) || fail('An allotment on this request was removed.');
      if (date < a.date) fail(`Allotment ${a.ref || a.kind} is dated ${a.date}; obligate on or after it.`);
      if (!goodIn(a, date)) fail(`Allotment ${a.ref || a.kind} is for ${a.fy}.`);
      const left = round2(a.amount - allotmentUsed(a, o.id));
      if (amt > left) fail(`Not enough allotment: ${a.ref || a.kind} (${a.cls}, ${a.pap}) has ₱${left.toLocaleString(undefined, { minimumFractionDigits: 2 })} left; this request needs ₱${amt.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`);
      checkOffice(a, o.office || '', amt, o.id);
    }
    o.status = 'obligated';
    o.submitted = true;
    o.obligatedAt = iso();
    o.obligatedDate = date;
    o.no = fx.nextNo('ors', { fund: o.fund, date });
    o.certifiedBy = { name: user.name, title: fx.signatory('budget').title };
    fx.audit(user, `Obligated ${o.form} ${o.no}: ₱${o.amount.toLocaleString()} for ${fx.cardName(o.payeeId)}`, { kind: 'obligation', ref: o.id });
    save();
    return obligationView(o, { detail: true });
  });
  // Adjust an obligation (e.g. the actual payment was less): a negative amount de-obligates.
  route('POST', '/api/finance/obligations/:id/adjust', 'finance:finance.budget', ({ user, params, body }) => {
    const o = fx.byId(D().finObligations, params.id) || fail('Obligation request not found.', 404);
    if (o.status !== 'obligated') fail('Only an obligated request can be adjusted.');
    const i = Number(body.line);
    const l = o.lines[i] || fail('Pick the line to adjust.');
    const amount = fx.money(body.amount, 'Adjustment', { allowNegative: true });
    const date = fx.date(body.date || fx.today());
    if (date < (o.obligatedDate || o.date)) fail('An adjustment is dated on or after the obligation.');
    if (date > fx.today()) fail('An adjustment cannot be dated in the future.');
    fx.assertOpen(date);
    const left = round2(lineObligated(l) + amount);
    const paid = round2(disbursedByLine(o)[i] + pendingByLine(o)[i]);
    if (left < paid) fail(`₱${paid.toLocaleString()} of this line is already paid or on a voucher.`);
    // A purchase order's obligation covers what was delivered on it; the part the supplier will not deliver may go.
    const po = amount < 0 && o.source?.kind === 'po' ? fx.byId(D().finPos, o.source.id) : null;
    if (po?.status === 'approved') fail(`PO ${po.no} is approved and nothing is delivered on it yet: to take its obligation back, cancel the order first, then this request.`);
    const delivered = po ? fx.poAccepted(po)[l.code] || 0 : 0;
    if (left < delivered) fail(`${peso(delivered)} of this line was delivered and accepted on PO ${po.no}: the supplier is owed it, so the obligation cannot go below that.`);
    if (amount > 0) {
      const a = fx.byId(D().finAllotments, l.allotmentId);
      if (!goodIn(a, date)) fail(`Allotment ${a.ref || a.kind} is for ${a.fy}, so nothing more can be obligated from it on ${date}. Prepare a new request on this year's allotment.`);
      const free = round2(a.amount - allotmentUsed(a));
      if (amount > free) fail(`The allotment has only ₱${free.toLocaleString()} left.`);
      checkOffice(a, o.office || '', amount);
    }
    l.adjusted = round2((l.adjusted || 0) + amount);
    o.adjustments.push({ date, line: i, amount, reason: text(body.reason, 300) || fail('Give the reason.'), by: user.name });
    fx.audit(user, `Adjusted ${o.form} ${o.no} by ₱${amount.toLocaleString()}: ${text(body.reason, 200)}`, { kind: 'obligation', ref: o.id });
    save();
    return obligationView(o, { detail: true });
  });
  route('POST', '/api/finance/obligations/:id/cancel', 'finance', ({ user, params, body }) => {
    const o = fx.byId(D().finObligations, params.id) || fail('Obligation request not found.', 404);
    if (o.status === 'cancelled') fail('Already cancelled.');
    if (o.status === 'obligated' && !userCan(user, 'finance.budget')) fail('Only the budget office cancels an obligation.', 403);
    if (o.status === 'draft' && !preparer(user)) fail('Your account cannot change obligation requests.', 403);
    if (D().finDvs.some((d) => d.orsId === o.id && d.status !== 'cancelled')) fail('A voucher is charged to this obligation. Cancel the voucher first, or adjust the obligation.');
    const po = D().finPos.find((x) => x.orsId === o.id && !['draft', 'cancelled'].includes(x.status));
    if (po) fail(`Purchase order ${po.no} is ${po.status === 'approved' ? 'approved' : 'being delivered'} on this obligation; cancel the PO first.`);
    // An obligation that was certified stays in the reports of the months it was in: it is taken back on the day
    // it is cancelled, like an adjustment, with the reason. A draft was never in them.
    if (o.status === 'obligated') {
      const reason = text(body.reason, 300) || fail('Give the reason for cancelling the obligation.');
      const date = fx.date(body.date || fx.today());
      if (date < (o.obligatedDate || o.date)) fail('A cancellation is dated on or after the obligation.');
      if (date > fx.today()) fail('A cancellation cannot be dated in the future.');
      fx.assertOpen(date);
      o.lines.forEach((l, line) => {
        const amount = -lineObligated(l);
        if (!amount) return;
        l.adjusted = round2((l.adjusted || 0) + amount);
        o.adjustments.push({ date, line, amount, reason, by: user.name, cancelled: true });
      });
      o.cancelledOn = date;
    }
    o.status = 'cancelled';
    o.cancelReason = text(body.reason, 300);
    fx.audit(user, `Cancelled ${o.form} ${o.no || '(draft)'}`, { kind: 'obligation', ref: o.id });
    save();
    return obligationView(o);
  });

  // ----- Reports -----
  // What happened to an obligation line up to a date (or within a year): obligated (with adjustments) and paid.
  // A check cancelled later (void-payment) stays a payment on its own date and comes back as a negative on the
  // day it was cancelled, as in FAR No. 4 and the ledger: a year already closed and reported keeps its figures.
  const chargesOn = (list, i, date, dv, more = {}) => (list || []).filter((c) => c.line === i).map((c) => ({ date, amount: c.amount, dv, ...more }));
  const paymentsOf = (o, i) => dvsOf(o).filter((d) => d.orsId === o.id).flatMap((d) => [
    ...(d.voided || []).flatMap((v) => [
      ...chargesOn(v.charges || d.charges, i, v.date, d, { checkNo: v.checkNo }),
      ...chargesOn(v.charges || d.charges, i, v.on || v.date, d, { checkNo: v.checkNo, cancelled: true }).map((p) => ({ ...p, amount: -p.amount })),
    ]),
    ...(d.status === 'paid' ? chargesOn(d.charges, i, d.paidDate, d) : []),
  ]);
  const paymentText = (p) => (p.cancelled ? `Check ${p.checkNo} cancelled: ${fx.cardName(p.dv.payeeId)}` : `Paid to ${fx.cardName(p.dv.payeeId)}`);
  const obligatedBy = (o, i, date) => round2(o.lines[i].amount + sum(o.adjustments.filter((a) => a.line === i && a.date <= date), (a) => a.amount));
  const paidBetween = (o, i, from, to) => sum(paymentsOf(o, i).filter((p) => p.date >= from && p.date <= to), (p) => p.amount);
  const yearObligations = (year, fund) => D().finObligations.filter((o) => reported(o) && (o.obligatedDate || o.date).startsWith(String(year)) && (!fund || o.fund === fund));
  // Budget utilization by allotment class (dashboard).
  function utilization(year, fund) {
    return ALLOTMENT_CLASSES.map((c) => {
      const allot = round2(sum(D().finAllotments.filter((a) => a.fy === year && a.cls === c.id && (!fund || a.fund === fund)), (a) => a.amount) + sum(carried(year, fund).filter((x) => x.a.cls === c.id), (x) => x.amount));
      const end = `${year}-12-31`;
      const lines = yearObligations(year, fund).flatMap((o) => o.lines.map((l, i) => ({ o, l, i }))).filter(({ l }) => l.cls === c.id);
      const ob = sum(lines, ({ o, i }) => obligatedBy(o, i, end));
      const disb = sum(lines, ({ o, i }) => paidBetween(o, i, `${year}-01-01`, end));
      return { cls: c.id, label: c.label, allotment: allot, obligations: ob, disbursements: disb, unobligated: round2(allot - ob), unpaid: round2(ob - disb) };
    }).filter((r) => r.allotment || r.obligations);
  }
  // The dashboard (server/finance-dashboard.js): the NCAs still valid on a date with what is unused of
  // each (what lapses on its validity date unless it is paid out before then), and whether the allotments
  // on an obligation request cover it, with the same two checks as Box B, without refusing.
  function ncaOpen(onDate) {
    const { ncas } = ncaUse(onDate);
    const year = onDate.slice(0, 4);
    return { received: sum(fx.live(D().finNcas).filter((n) => n.date.startsWith(year)), (n) => n.amount), open: ncas.filter((n) => n.until >= onDate && n.left > 0).map(({ no, until, amount, left }) => ({ no, until, amount, left })) };
  }
  function coverage(o) {
    const need = {};
    for (const l of o.lines) need[l.allotmentId] = round2((need[l.allotmentId] || 0) + l.amount);
    return Object.entries(need).map(([id, amount]) => {
      const a = fx.byId(D().finAllotments, id);
      if (!a) return { allotmentId: id, missing: true, amount, covered: false, free: 0, short: amount };
      const used = allotmentUsed(a, o.id);
      const free = round2(a.amount - used);
      let share = null;
      if (distributed(a)) {
        const s = allocationOf(a, o.id).offices.find((x) => x.office === (o.office || ''));
        share = { office: o.office || '', officeName: s?.officeName || fx.office(o.office)?.name || o.office || '', allocated: s?.allocated || 0, obligated: s?.obligated || 0, balance: s ? s.balance : 0 };
      }
      const room = share ? Math.min(free, share.balance) : free;
      return { allotmentId: a.id, ref: a.ref || a.kind, fund: a.fund, cls: a.cls, pap: a.pap, papName: fx.S().paps.find((p) => p.code === a.pap)?.name || '', allotment: a.amount, obligated: used, free, share, amount, covered: amount <= room + 0.001, short: round2(Math.max(0, amount - room)) };
    });
  }
  fx.ctx.financeBudget = { utilization, ncaOpen, coverage };

  // SAAODB (FAR No. 1): by PAP and class.
  route('GET', '/api/finance/budget/saaodb', 'finance:finance.view', ({ query }) => {
    const year = Number(query.fy) || fx.fy();
    const fund = query.fund || undefined;
    const rows = {};
    const row = (pap, cls) => (rows[`${pap}|${cls}`] ||= { pap, papName: fx.S().paps.find((p) => p.code === pap)?.name || pap, cls, appropriation: 0, allotment: 0, obligations: [0, 0, 0, 0], disbursements: [0, 0, 0, 0] });
    for (const a of D().finAppropriations.filter((x) => x.fy === year && (!fund || x.fund === fund))) row(a.pap, a.cls).appropriation = round2(row(a.pap, a.cls).appropriation + a.amount);
    for (const a of D().finAllotments.filter((x) => x.fy === year && (!fund || x.fund === fund))) row(a.pap, a.cls).allotment = round2(row(a.pap, a.cls).allotment + a.amount);
    // Continuing appropriations carried in from earlier years (appropriation and allotment alike).
    for (const { a, amount } of carried(year, fund)) {
      const r = row(a.pap, a.cls);
      r.appropriation = round2(r.appropriation + amount);
      r.allotment = round2(r.allotment + amount);
      r.continuing = round2((r.continuing || 0) + amount);
    }
    const q = (date) => Math.min(3, Math.floor((Number(date.slice(5, 7)) - 1) / 3));
    const inYear = (d) => d.startsWith(String(year));
    // This year's obligations (adjustments in the quarter they were made), and payments made this year.
    for (const o of yearObligations(year, fund)) {
      o.lines.forEach((l, i) => {
        const r = row(l.pap, l.cls);
        r.obligations[q(o.obligatedDate || o.date)] = round2(r.obligations[q(o.obligatedDate || o.date)] + l.amount);
        for (const a of o.adjustments.filter((x) => x.line === i && inYear(x.date))) r.obligations[q(a.date)] = round2(r.obligations[q(a.date)] + a.amount);
        for (const p of paymentsOf(o, i).filter((x) => inYear(x.date))) r.disbursements[q(p.date)] = round2(r.disbursements[q(p.date)] + p.amount);
      });
    }
    // Earlier years' obligations paid this year (reported apart from this year's).
    const prior = {};
    for (const o of D().finObligations.filter((x) => reported(x) && (!fund || x.fund === fund) && (x.obligatedDate || x.date) < `${year}-01-01`)) {
      o.lines.forEach((l, i) => {
        const r = () => (prior[`${l.pap}|${l.cls}`] ||= { pap: l.pap, papName: fx.S().paps.find((x) => x.code === l.pap)?.name || l.pap, cls: l.cls, adjustments: 0, disbursements: [0, 0, 0, 0] });
        for (const p of paymentsOf(o, i).filter((x) => inYear(x.date))) r().disbursements[q(p.date)] = round2(r().disbursements[q(p.date)] + p.amount);
        for (const a of o.adjustments.filter((x) => x.line === i && inYear(x.date))) r().adjustments = round2(r().adjustments + a.amount);
      });
    }
    const list = Object.values(rows).map((r) => {
      const ob = sum(r.obligations);
      const di = sum(r.disbursements);
      return { ...r, totalObligations: ob, totalDisbursements: di, unreleased: round2(r.appropriation - r.allotment), unobligated: round2(r.allotment - ob), unpaid: round2(ob - di) };
    }).sort((a, b) => a.pap.localeCompare(b.pap) || ALLOTMENT_CLASSES.findIndex((c) => c.id === a.cls) - ALLOTMENT_CLASSES.findIndex((c) => c.id === b.cls));
    const keys = ['appropriation', 'allotment', 'totalObligations', 'totalDisbursements', 'unreleased', 'unobligated', 'unpaid'];
    const priorRows = Object.values(prior).map((r) => ({ ...r, total: sum(r.disbursements) }));
    return { fy: year, fund: fund || '', fundName: fund ? fundName(fund) : 'All fund clusters', rows: list, prior: priorRows, totals: { ...Object.fromEntries(keys.map((k) => [k, sum(list, (r) => r[k])])), priorDisbursements: sum(priorRows, (r) => r.total) } };
  });

  // RAOD: one registry per fund and allotment class, in date order, by object code.
  route('GET', '/api/finance/budget/raod', 'finance:finance.view', ({ query }) => {
    const year = Number(query.fy) || fx.fy();
    const fund = fx.fund(String(query.fund || fx.S().funds[0]));
    const cls = ALLOTMENT_CLASSES.some((c) => c.id === query.cls) ? query.cls : 'MOOE';
    const events = [];
    for (const a of D().finAllotments.filter((x) => x.fy === year && x.fund === fund && x.cls === cls)) events.push({ date: a.date, ref: a.ref || a.kind, particulars: `${a.kind}${a.particulars ? ` – ${a.particulars}` : ''}`, pap: a.pap, allotment: a.amount, obligation: 0, disbursement: 0, code: '' });
    for (const o of yearObligations(year, fund)) {
      o.lines.forEach((l, i) => {
        if (l.cls !== cls) return;
        events.push({ date: o.obligatedDate || o.date, ref: o.no, particulars: `${fx.cardName(o.payeeId)} – ${o.particulars}`, pap: l.pap, code: l.code, allotment: 0, obligation: l.amount, disbursement: 0, kind: 'ors', id: o.id });
        for (const adj of o.adjustments.filter((x) => x.line === i && x.date.startsWith(String(year)))) events.push({ date: adj.date, ref: o.no, particulars: adjustmentText(adj), pap: l.pap, code: l.code, allotment: 0, obligation: adj.amount, disbursement: 0, kind: 'ors', id: o.id });
        for (const p of paymentsOf(o, i).filter((x) => x.date.startsWith(String(year)))) events.push({ date: p.date, ref: p.dv.no, particulars: paymentText(p), pap: l.pap, code: l.code, allotment: 0, obligation: 0, disbursement: p.amount, kind: 'dv', id: p.dv.id });
      });
    }
    for (const { a, amount } of carried(year, fund).filter((x) => x.a.cls === cls)) events.push({ date: `${year}-01-01`, ref: a.ref || a.kind, particulars: `Continuing allotment carried from ${a.fy}`, pap: a.pap, allotment: amount, obligation: 0, disbursement: 0, code: '' });
    events.sort((a, b) => a.date.localeCompare(b.date) || (b.allotment - a.allotment) || (b.obligation - a.obligation));
    let unobligated = 0;
    let unpaid = 0;
    const rows = events.map((e) => {
      unobligated = round2(unobligated + e.allotment - e.obligation);
      unpaid = round2(unpaid + e.obligation - e.disbursement);
      return { ...e, title: e.code ? fx.accountTitle(e.code) : '', unobligated, unpaid };
    });
    const codes = [...new Set(rows.filter((r) => r.code).map((r) => r.code))].sort().map((code) => ({ code, title: fx.accountTitle(code), obligations: sum(rows.filter((r) => r.code === code), (r) => r.obligation), disbursements: sum(rows.filter((r) => r.code === code), (r) => r.disbursement) }));
    // Earlier years' obligations: their payments and adjustments made this year.
    const prior = [];
    for (const o of D().finObligations.filter((x) => reported(x) && x.fund === fund && (x.obligatedDate || x.date) < `${year}-01-01`)) {
      o.lines.forEach((l, i) => {
        if (l.cls !== cls) return;
        for (const p of paymentsOf(o, i).filter((x) => x.date.startsWith(String(year)))) prior.push({ date: p.date, ref: p.dv.no, obligationNo: o.no, id: p.dv.id, kind: 'dv', particulars: paymentText(p), code: l.code, title: fx.accountTitle(l.code), adjustment: 0, disbursement: p.amount });
        for (const a of o.adjustments.filter((x) => x.line === i && x.date.startsWith(String(year)))) prior.push({ date: a.date, ref: o.no, obligationNo: o.no, id: o.id, kind: 'ors', particulars: adjustmentText(a), code: l.code, title: fx.accountTitle(l.code), adjustment: a.amount, disbursement: 0 });
      });
    }
    prior.sort((a, b) => a.date.localeCompare(b.date));
    return { fy: year, fund, fundName: fundName(fund), cls, classLabel: ALLOTMENT_CLASSES.find((c) => c.id === cls).label, rows, codes, prior, totals: { allotment: sum(rows, (r) => r.allotment), obligations: sum(rows, (r) => r.obligation), disbursements: sum(rows, (r) => r.disbursement), unobligated, unpaid } };
  });

  // FAR No. 3: aging of due and demandable obligations (obligated, not yet paid).
  route('GET', '/api/finance/budget/aging', 'finance:finance.view', ({ query }) => {
    const asOf = query.asOf ? fx.date(query.asOf, 'As of') : fx.today();
    const fund = query.fund || undefined;
    const days = (d) => Math.floor((Date.parse(`${asOf}T00:00:00`) - Date.parse(`${d}T00:00:00`)) / 86400000);
    // As of the date: obligated (with adjustments made by then) less payments made by then.
    const rows = D().finObligations.filter((o) => reported(o) && (!fund || o.fund === fund) && (o.obligatedDate || o.date) <= asOf).map((o) => {
      const unpaid = round2(sum(o.lines.map((_, i) => obligatedBy(o, i, asOf) - paidBetween(o, i, '0000-01-01', asOf))));
      return { id: o.id, no: o.no, form: o.form, fund: o.fund, date: o.obligatedDate || o.date, payee: fx.cardName(o.payeeId), particulars: o.particulars, unpaid, age: days(o.obligatedDate || o.date) };
    }).filter((r) => r.unpaid > 0).sort((a, b) => b.age - a.age);
    const buckets = [['0–30 days', 0, 30], ['31–90 days', 31, 90], ['91–365 days', 91, 365], ['Over 1 year', 366, Infinity]].map(([label, lo, hi]) => ({ label, amount: sum(rows.filter((r) => r.age >= lo && r.age <= hi), (r) => r.unpaid), count: rows.filter((r) => r.age >= lo && r.age <= hi).length }));
    return { asOf, fund: fund || '', rows, buckets, total: sum(rows, (r) => r.unpaid) };
  });

  // SCBAA: budget (original and final) against actual obligations, by class.
  route('GET', '/api/finance/budget/scbaa', 'finance:finance.view', ({ query }) => {
    const year = Number(query.fy) || fx.fy();
    const fund = query.fund || undefined;
    const rows = ALLOTMENT_CLASSES.map((c) => {
      const aps = D().finAppropriations.filter((a) => a.fy === year && a.cls === c.id && (!fund || a.fund === fund));
      const original = sum(aps.filter((a) => /New appropriations|Board-approved|Trust receipts budget|Automatic/.test(a.kind)), (a) => a.original ?? a.amount);
      const final = sum(aps, (a) => a.amount);
      const actual = sum(yearObligations(year, fund).flatMap((o) => o.lines.map((l, i) => ({ o, l, i }))).filter(({ l }) => l.cls === c.id), ({ o, i }) => obligatedBy(o, i, `${year}-12-31`));
      return { cls: c.id, label: c.label, original, adjustments: round2(final - original), final, actual, difference: round2(final - actual) };
    });
    const keys = ['original', 'adjustments', 'final', 'actual', 'difference'];
    return { fy: year, fund: fund || '', fundName: fund ? fundName(fund) : 'All fund clusters', rows, totals: Object.fromEntries(keys.map((k) => [k, sum(rows, (r) => r[k])])) };
  });

  // Fund/Resource Allocation (FRA, PL-13): each office's share of the year's allotments, by class and
  // PAP, with what it has obligated and what is left.
  route('GET', '/api/finance/budget/fra', 'finance:finance.view', ({ query }) => {
    const year = Number(query.fy) || fx.fy();
    const fund = query.fund || '';
    const rows = {};
    const row = (office, officeName, a) => (rows[`${office}|${a.fund}|${a.pap}|${a.cls}`] ||= { office, officeName, fund: a.fund, pap: a.pap, papName: fx.S().paps.find((p) => p.code === a.pap)?.name || a.pap, cls: a.cls, allocated: 0, obligated: 0, balance: 0 });
    const add = (r, x) => {
      r.allocated = round2(r.allocated + x.allocated);
      r.obligated = round2(r.obligated + x.obligated);
      r.balance = round2(r.balance + x.balance);
    };
    const list = allotmentsFor(year, fund);
    for (const a of list) {
      const al = allocationOf(a);
      for (const o of al.offices) add(row(o.office, o.officeName, a), o);
      if (al.notAllocated.allocated || al.notAllocated.obligated) add(row('', 'Not allocated to an office', a), al.notAllocated);
    }
    const order = (c) => ALLOTMENT_CLASSES.findIndex((x) => x.id === c);
    const out = Object.values(rows).sort((x, y) => (x.office === '') - (y.office === '') || x.office.localeCompare(y.office) || x.fund.localeCompare(y.fund) || x.pap.localeCompare(y.pap) || order(x.cls) - order(y.cls));
    const offices = [...new Set(out.map((r) => r.office))].map((office) => {
      const rs = out.filter((r) => r.office === office);
      return { office, officeName: rs[0].officeName, head: fx.office(office)?.head || '', rows: rs, allocated: sum(rs, (r) => r.allocated), obligated: sum(rs, (r) => r.obligated), balance: sum(rs, (r) => r.balance) };
    });
    const classes = ALLOTMENT_CLASSES.map((c) => ({ cls: c.id, label: c.label, allocated: sum(out.filter((r) => r.cls === c.id), (r) => r.allocated), obligated: sum(out.filter((r) => r.cls === c.id), (r) => r.obligated), balance: sum(out.filter((r) => r.cls === c.id), (r) => r.balance) })).filter((c) => c.allocated || c.obligated);
    return { fy: year, fund, fundName: fund ? fundName(fund) : 'All fund clusters', distributed: list.some(distributed), offices, classes, totals: { allocated: sum(out, (r) => r.allocated), obligated: sum(out, (r) => r.obligated), balance: sum(out, (r) => r.balance) } };
  });

  route('GET', '/api/finance/budget/options', 'finance', () => ({ appropriationKinds: APPROPRIATION_KINDS, allotmentKinds: ALLOTMENT_KINDS }));
}

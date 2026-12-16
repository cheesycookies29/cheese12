// ATLAS Finance – Request for Quotation (RFQ) and the Abstract of Quotations (PL-29, part of PL-05).
// Under the New Government Procurement Act (RA 12009), a purchase by small value procurement (and the
// other negotiated modes that canvass) runs: approved PR → RFQ → quotations → abstract of quotations →
// award → PO. Here:
// - The RFQ is made from an approved PR (all or some of its lines), with the approved budget for the
//   contract (ABC) per item from the PR's estimate. It names no supplier (PL-29): one RFQ goes to many.
//   ATLAS records who it was sent to (supplier, date, how, by whom) and the PhilGEPS posting, so the
//   canvass can be shown (council 2026-12-09: Guardian and Controller).
// - Quotations are recorded against it: each one names its supplier, with a unit price per item. A
//   price above the ABC is flagged and cannot win; a late or disqualified quotation cannot win either.
// - The abstract of quotations is its own numbered document: the comparison, the lowest calculated
//   responsive quotation per item or for the lot, and the recommended supplier(s). The supply office
//   (BAC secretariat) prepares it; the approving officer, never its preparer, approves the award.
// - The PO is made from the awarded abstract (POST /api/finance/pos with abstractId, finance-supply.js):
//   supplier, items and prices come from the award, and the PO links back to the RFQ and the PR.
// Collections: finRfqs { prId, no, lines[], sentTo[], quotes[] } and finAbstracts.
import { randomUUID } from 'node:crypto';
import { text, localTime } from './util.js';
import { userCan } from '../shared/roles.js';
import { decidersFor, EMPLOYEE_ROLES } from './notifications.js';
import { PROCUREMENT_MODES, round2, sum } from '../shared/finance.js';

// Suppliers an RFQ should reach before quotations are compared. RA 12009 IRR, small value procurement:
// at least three (the number is to be confirmed with the BAC); ATLAS warns below it and does not block.
export const MIN_SUPPLIERS = 3;
// Modes that canvass with an RFQ (competitive bidding uses bidding documents instead).
export const RFQ_MODES = PROCUREMENT_MODES.filter((m) => m !== 'Competitive Bidding');
const SEND_HOW = ['By hand', 'By email', 'By courier', 'Posted on PhilGEPS', 'Posted at the school', 'Responded to the posting'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const EPS = 0.001;

export function registerRfqRoutes(route, fx) {
  const { data, save, fail, iso } = fx;
  const D = () => data();
  const S = () => fx.S();
  const R = () => D().finRfqs;
  const A = () => D().finAbstracts;
  const name = (id) => fx.cardName(id);

  const tell = (to, user, entry) => fx.ctx.notify?.(to, { system: 'fmis', ...entry }, { actorId: user.id });
  const approvers = (exclude) => decidersFor(D(), 'finance.approve', { exclude, roles: EMPLOYEE_ROLES });

  const prOf = (r) => fx.byId(D().finPrs, r.prId);
  const active = (r) => r.status !== 'cancelled';
  const abcTotal = (r) => sum(r.lines, (l) => l.abcAmount);
  const sentTo = (r) => r.sentTo.filter((s) => !s.voided);
  const quoteTotal = (r, q) => round2(sum(r.lines.map((l, i) => (q.prices[i] == null ? 0 : round2(q.prices[i] * l.qty)))));
  // Late: received after the deadline's date and time ("not later than 17:00 on …"). A quotation recorded
  // without its time (before the time was asked) is judged by its date alone.
  const late = (r, q) => q.date > r.deadline || (q.date === r.deadline && Boolean(q.time) && q.time > (r.deadlineTime || '23:59'));
  // POs made from an abstract (not cancelled), and how much of each RFQ line they order.
  const posOf = (a) => D().finPos.filter((o) => o.abstractId === a.id && o.status !== 'cancelled');
  const ordered = (a, line, supplierId) => sum(posOf(a).filter((o) => o.supplierId === supplierId), (o) => sum(o.items.filter((i) => i.rfqLine === line), (i) => i.qty));

  // ----- The comparison (the abstract's table) -----
  // basis 'item': the lowest calculated responsive price per item; 'lot': the lowest total of those who
  // quoted every item, within the total ABC. Responsive: received by the deadline and not disqualified.
  // A price above the ABC is flagged and cannot win. Ties are broken by the BAC (by drawing lots):
  // tieBreak { [line or 'lot']: supplierId }.
  function compare(r, basis, tieBreak = {}) {
    const total = abcTotal(r);
    const quotes = r.quotes.map((q) => {
      const t = quoteTotal(r, q);
      const complete = r.lines.every((_, i) => q.prices[i] != null);
      return {
        quoteId: q.id, supplierId: q.supplierId, name: name(q.supplierId), date: q.date, total: t, complete,
        late: late(r, q), disqualified: q.disqualified || '', aboveAbc: complete && t > total + EPS,
        responsive: !late(r, q) && !q.disqualified,
      };
    });
    const pick = (cands, key, value) => {
      if (!cands.length) return { winner: null, tie: [] };
      const low = Math.min(...cands.map(value));
      const tied = cands.filter((c) => Math.abs(value(c) - low) < EPS);
      if (tied.length === 1) return { winner: tied[0], tie: [] };
      const chosen = tied.find((c) => c.supplierId === tieBreak[key]);
      return { winner: chosen || null, tie: tied.map((c) => c.supplierId) };
    };
    const unresolved = [];
    const lines = r.lines.map((l, i) => {
      const offers = r.quotes.map((q, k) => (q.prices[i] == null ? null : {
        quoteId: q.id, supplierId: q.supplierId, unitPrice: q.prices[i], amount: round2(q.prices[i] * l.qty),
        aboveAbc: q.prices[i] > l.abcUnit + EPS, responsive: quotes[k].responsive,
      })).filter(Boolean);
      let award = null;
      let tie = [];
      if (basis === 'item') {
        const res = pick(offers.filter((o) => o.responsive && !o.aboveAbc), String(i), (o) => o.unitPrice);
        tie = res.tie;
        if (tie.length && !res.winner) unresolved.push({ key: String(i), label: `item ${i + 1} (${l.description})`, suppliers: tie });
        if (res.winner) award = { supplierId: res.winner.supplierId, quoteId: res.winner.quoteId, unitPrice: res.winner.unitPrice, amount: res.winner.amount };
      }
      return { ...l, line: i, offers, award, tie };
    });
    let lotTie = [];
    if (basis === 'lot') {
      const ranked = quotes.filter((q) => q.responsive && q.complete && !q.aboveAbc);
      const res = pick(ranked, 'lot', (q) => q.total);
      lotTie = res.tie;
      if (lotTie.length && !res.winner) unresolved.push({ key: 'lot', label: 'the lot', suppliers: lotTie });
      if (res.winner) {
        const q = r.quotes.find((x) => x.id === res.winner.quoteId);
        for (const l of lines) l.award = { supplierId: q.supplierId, quoteId: q.id, unitPrice: q.prices[l.line], amount: round2(q.prices[l.line] * l.qty) };
      }
    }
    // Rank: the lot by total; per item, by how many items each supplier wins, then total.
    const ranking = quotes.filter((q) => q.responsive && (basis === 'item' || (q.complete && !q.aboveAbc))).sort((a, b) => a.total - b.total);
    for (const q of quotes) q.rank = ranking.indexOf(q) + 1 || null;
    const recommended = [...new Set(lines.filter((l) => l.award).map((l) => l.award.supplierId))];
    return {
      basis, abcTotal: total, lines, quotes, lotTie, unresolved, recommended,
      awardTotal: round2(sum(lines.filter((l) => l.award), (l) => l.award.amount)),
      failed: lines.filter((l) => !l.award && !l.tie.length).map((l) => l.line),
    };
  }

  // ----- Views -----
  const prBrief = (p) => (p ? { id: p.id, no: p.no, purpose: p.purpose, office: p.office, officeName: fx.office(p.office)?.name || p.office, status: p.status, fund: p.fund, appRef: p.appRef } : null);
  const abstractBrief = (a) => ({ id: a.id, no: a.no, date: a.date, status: a.status, basis: a.basis });
  const rfqView = (r) => ({
    ...r,
    pr: prBrief(prOf(r)),
    abcTotal: abcTotal(r),
    sentTo: r.sentTo.map((s) => ({ ...s, name: name(s.supplierId) })),
    sentCount: sentTo(r).length,
    minSuppliers: MIN_SUPPLIERS,
    postingRequired: needsPosting(r), postingThreshold: S().svpPostingThreshold ?? 50000,
    quotes: r.quotes.map((q) => ({
      ...q, name: name(q.supplierId), total: quoteTotal(r, q), late: late(r, q),
      aboveAbc: r.lines.map((l, i) => q.prices[i] != null && q.prices[i] > l.abcUnit + EPS),
    })),
    abstracts: A().filter((a) => a.rfqId === r.id).map(abstractBrief),
    pos: D().finPos.filter((o) => o.rfqId === r.id).map((o) => ({ id: o.id, no: o.no, status: o.status, supplierName: name(o.supplierId), total: o.total })),
  });
  // Everyone who had a hand in a canvass: who prepared the RFQ and the abstract, and who recorded or changed
  // a quotation. None of them approves the award.
  const participants = (a) => {
    const r = fx.byId(R(), a.rfqId);
    return [...new Set([a.preparedById, r?.createdById, ...[...(r?.quotes || []), ...(a.quotes || [])].flatMap((q) => [q.recordedById, q.changedById])].filter(Boolean))];
  };
  const abstractView = (a) => {
    const r = fx.byId(R(), a.rfqId);
    const toOrder = a.status !== 'awarded' ? [] : a.recommended.map((supplierId) => ({
      supplierId, name: name(supplierId),
      lines: a.lines.filter((l) => l.award?.supplierId === supplierId).map((l) => {
        const prLine = prOf(r)?.items[l.prLine] || {};
        return { rfqLine: l.line, description: l.description, unit: l.unit, qty: round2(l.qty - ordered(a, l.line, supplierId)), unitPrice: l.award.unitPrice, itemId: prLine.itemId || null };
      }).filter((l) => l.qty > 0),
    })).filter((t) => t.lines.length);
    return {
      ...a,
      participants: participants(a),
      rfq: { id: r.id, no: r.no, date: r.date, deadline: r.deadline, deadlineTime: r.deadlineTime, mode: r.mode, place: r.place, deliveryTerm: r.deliveryTerm, paymentTerm: r.paymentTerm, fund: r.fund, office: r.office, sentCount: sentTo(r).length, posting: r.posting },
      pr: prBrief(prOf(r)),
      recommendedNames: a.recommended.map(name),
      quotes: a.quotes.map((q) => ({ ...q, name: name(q.supplierId) })),
      lines: a.lines.map((l) => ({ ...l, offers: l.offers.map((o) => ({ ...o, name: name(o.supplierId) })), award: l.award && { ...l.award, name: name(l.award.supplierId) } })),
      pos: posOf(a).concat(D().finPos.filter((o) => o.abstractId === a.id && o.status === 'cancelled')).map((o) => ({ id: o.id, no: o.no, status: o.status, supplierName: name(o.supplierId), total: o.total })),
      toOrder,
    };
  };

  // ----- Fields -----
  // A change of mode from the plan, as sent: { ref, date } or the form's modeChangeRef and modeChangeDate.
  const modeChangeOf = (body, existing) => body.modeChange ?? (body.modeChangeRef !== undefined ? { ref: body.modeChangeRef, date: body.modeChangeDate } : existing?.modeChange?.ref ? existing.modeChange : null);
  fx.modeChangeOf = modeChangeOf; // for a PO made without an RFQ (finance-supply.js)
  // RA 12009 IRR: an RFQ by small value procurement above the posting threshold is posted on PhilGEPS before it goes
  // out, and its posting reference is kept. The threshold is a setting (Finance settings → Taxes & rules), to be confirmed
  // against the current IRR.
  const needsPosting = (r) => r.mode === 'Small Value Procurement' && abcTotal(r) > (S().svpPostingThreshold ?? 50000);
  function rfqFields(body, pr, existing) {
    const date = fx.date(body.date ?? existing?.date ?? fx.today(), 'RFQ date');
    const deadline = fx.date(body.deadline ?? existing?.deadline, 'Deadline for quotations');
    if (deadline < date) fail('The deadline for quotations is before the RFQ date.');
    const deadlineTime = String(body.deadlineTime ?? existing?.deadlineTime ?? '17:00');
    if (!TIME_RE.test(deadlineTime)) fail('Give the deadline time as HH:MM, e.g. 17:00.');
    const mode = String(body.mode ?? existing?.mode ?? RFQ_MODES[0]);
    if (mode === 'Competitive Bidding') fail('Competitive bidding uses bidding documents, not an RFQ.');
    if (!RFQ_MODES.includes(mode)) fail('Pick the mode of procurement.');
    const pick = body.lines ?? existing?.lines.map((l) => l.prLine) ?? pr.items.map((_, i) => i);
    if (!Array.isArray(pick) || !pick.length) fail('Pick at least one item of the purchase request.');
    const idx = [...new Set(pick.map(Number))].sort((a, b) => a - b);
    for (const i of idx) if (!Number.isInteger(i) || !pr.items[i]) fail('Unknown item of the purchase request.');
    // A PR line is canvassed on one RFQ at a time.
    const taken = new Map();
    for (const o of R().filter((x) => x.prId === pr.id && active(x) && x.id !== existing?.id)) for (const l of o.lines) taken.set(l.prLine, o.no);
    const clash = idx.find((i) => taken.has(i));
    if (clash !== undefined) fail(`${pr.items[clash].description} is already on RFQ ${taken.get(clash)}. Cancel that RFQ first, or leave the item out.`);
    const lines = idx.map((i) => {
      const p = pr.items[i];
      return { prLine: i, description: p.description, unit: p.unit, qty: p.qty, abcUnit: p.unitCost, abcAmount: round2(p.qty * p.unitCost) };
    });
    if (lines.some((l) => !(l.abcUnit > 0))) fail('Every item needs an estimated unit cost on the purchase request: it is the approved budget for the contract (ABC).');
    const total = sum(lines, (l) => l.abcAmount);
    if (mode === 'Small Value Procurement' && total > S().svpLimit) fail(`Small Value Procurement is for contracts up to ₱${S().svpLimit.toLocaleString()} (RA 12009 IRR); the ABC here is ₱${total.toLocaleString()}.`);
    if (mode === 'Direct Acquisition' && total > S().directAcquisitionLimit) fail(`Direct Acquisition is for contracts up to ₱${S().directAcquisitionLimit.toLocaleString()}; the ABC here is ₱${total.toLocaleString()}.`);
    // The mode the APP (or PPMP) gives these lines, or a recorded change of mode; and no splitting under a ceiling.
    const modeChange = fx.plan.checkPurchase({
      mode, fy: Number(String(pr.date).slice(0, 4)), date, what: 'This RFQ', except: { rfqId: existing?.id },
      lines: lines.map((l) => ({ office: pr.office, key: pr.items[l.prLine].ppmpKey || '', amount: l.abcAmount, description: l.description })),
      change: modeChangeOf(body, existing),
    });
    return {
      date, deadline, deadlineTime, mode, lines, modeChange,
      place: text(body.place ?? existing?.place, 200) || 'Supply Office',
      deliveryTerm: text(body.deliveryTerm ?? existing?.deliveryTerm, 160),
      paymentTerm: text(body.paymentTerm ?? existing?.paymentTerm, 160),
      validity: text(body.validity ?? existing?.validity, 120),
      terms: text(body.terms ?? existing?.terms, 2000),
      posting: text(body.posting ?? existing?.posting, 120),
    };
  }
  const prReady = (pr) => {
    if (pr.status === 'approved') return;
    // Ordered through an earlier RFQ's PO: other lines may still be canvassed.
    if (pr.status === 'ordered' && !D().finPos.some((o) => o.prId === pr.id && o.status !== 'cancelled' && !o.abstractId)) return;
    fail(`Purchase request ${pr.no} is ${pr.status}: an RFQ is made from an approved request.`);
  };
  const rfqOf = (id) => fx.byId(R(), id) || fail('Request for quotation not found.', 404);
  const supplierCard = (id) => {
    const c = fx.card(id);
    if (c.kind === 'employee' || c.kind === 'officer') fail(`${c.name} is not a supplier.`);
    if (c.status === 'blacklisted') fail(`${c.name} is blacklisted.`);
    if (c.status === 'inactive') fail(`${c.name}'s card is switched off.`);
    return c;
  };

  // ----- RFQ routes -----
  route('GET', '/api/finance/rfqs', 'finance:finance.view', ({ query }) => R()
    .filter((r) => (!query.status || r.status === query.status) && (!query.prId || r.prId === query.prId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(rfqView));
  route('GET', '/api/finance/rfqs/:id', 'finance:finance.view', ({ params }) => rfqView(rfqOf(params.id)));
  route('POST', '/api/finance/rfqs', 'finance:finance.procure', ({ user, body }) => {
    const pr = fx.byId(D().finPrs, body.prId) || fail('Purchase request not found.');
    prReady(pr);
    const f = rfqFields(body, pr);
    const r = {
      id: randomUUID(), no: fx.nextNo('rfq', { date: f.date }), prId: pr.id, fund: pr.fund, office: pr.office, ...f,
      sentTo: [], quotes: [], status: 'draft', createdAt: iso(), createdBy: user.name, createdById: user.id,
    };
    R().push(r);
    fx.audit(user, `Prepared RFQ ${r.no} for PR ${pr.no}: ${r.lines.length} item(s), ABC ₱${abcTotal(r).toLocaleString()}`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  route('PUT', '/api/finance/rfqs/:id', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'draft') fail('Only a draft RFQ can be changed. Cancel it and make a new one.');
    Object.assign(r, rfqFields(body, prOf(r), r), { updatedAt: iso() });
    fx.audit(user, `Changed RFQ ${r.no}`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  route('POST', '/api/finance/rfqs/:id/issue', 'finance:finance.procure', ({ user, params }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'draft') fail('This RFQ is not a draft.');
    prReady(prOf(r));
    if (needsPosting(r) && !r.posting) fail(`The ABC of this RFQ (₱${abcTotal(r).toLocaleString()}) is above ₱${(S().svpPostingThreshold ?? 50000).toLocaleString()}: post it on PhilGEPS first, and give the posting reference on the RFQ (Edit) before issuing it.`);
    // The signatory's name is kept as it was when the RFQ went out.
    const sig = fx.signatory('bacChair')?.name ? fx.signatory('bacChair') : fx.signatory('supply');
    Object.assign(r, { status: 'issued', issuedAt: iso(), issuedBy: user.name, signedBy: { name: sig.name, title: sig.title } });
    fx.audit(user, `Issued RFQ ${r.no} (quotations due ${r.deadline} ${r.deadlineTime})`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  // Who it was sent to (PL-29: the RFQ names no supplier; the record of distribution does).
  route('POST', '/api/finance/rfqs/:id/sent', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'issued') fail('Record where the RFQ went once it is issued, and before the abstract is prepared.');
    const ids = Array.isArray(body.supplierIds) ? body.supplierIds : [body.supplierId];
    if (!ids.filter(Boolean).length) fail('Pick the supplier(s) it was sent to.');
    if (ids.length > 50) fail('Record at most 50 suppliers at a time.');
    const date = fx.date(body.date || fx.today(), 'Date sent');
    if (date < r.date) fail('The date sent is before the RFQ date.');
    if (date > fx.today()) fail('The date sent is in the future.');
    const how = SEND_HOW.includes(body.how) ? body.how : SEND_HOW[0];
    const added = [];
    for (const id of [...new Set(ids.filter(Boolean))]) {
      const c = supplierCard(id);
      if (sentTo(r).some((s) => s.supplierId === c.id)) fail(`The RFQ is already recorded as sent to ${c.name}.`);
      added.push({ id: randomUUID(), supplierId: c.id, date, how, by: user.name, byId: user.id, at: iso() });
    }
    r.sentTo.push(...added);
    fx.audit(user, `RFQ ${r.no} sent to ${added.map((s) => name(s.supplierId)).join(', ')} (${how.toLowerCase()}, ${date})`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  // A wrong entry is struck out with a reason, never deleted; not once the supplier has quoted.
  route('POST', '/api/finance/rfqs/:id/sent/:entry/void', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'issued') fail('The list of suppliers is closed.');
    const s = r.sentTo.find((x) => x.id === params.entry && !x.voided) || fail('Entry not found.', 404);
    if (r.quotes.some((q) => q.supplierId === s.supplierId)) fail(`${name(s.supplierId)} has quoted: the entry stays.`);
    Object.assign(s, { voided: text(body.reason, 300) || fail('Give the reason.'), voidedBy: user.name, voidedAt: iso() });
    fx.audit(user, `Struck out ${name(s.supplierId)} from RFQ ${r.no}'s list: ${s.voided}`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  function quoteFields(r, body, existing) {
    const date = fx.date(body.date ?? existing?.date, 'Date received');
    if (date < r.date) fail('The quotation is dated before the RFQ.');
    if (date > fx.today()) fail('The date received is in the future.');
    const raw = Array.isArray(body.prices) ? body.prices : fail('Give the unit price for each item (leave blank an item not quoted).');
    if (raw.length !== r.lines.length) fail('Give one unit price per item of the RFQ.');
    const prices = raw.map((p, i) => (p === '' || p == null ? null : fx.money(p, `Unit price of item ${i + 1}`)));
    if (prices.every((p) => p == null)) fail('The quotation needs at least one unit price.');
    // The time it was received: as given, else now when it is received today (else unknown).
    const given = String(body.time ?? existing?.time ?? '');
    if (given && !TIME_RE.test(given)) fail('Give the time received as HH:MM, e.g. 16:45.');
    const time = given || (date === fx.today() ? localTime(fx.ctx.now()) : '');
    if (date === fx.today() && time > localTime(fx.ctx.now())) fail('The time received is still to come.');
    return { date, time, prices, ref: text(body.ref ?? existing?.ref, 60), remarks: text(body.remarks ?? existing?.remarks, 500) };
  }
  route('POST', '/api/finance/rfqs/:id/quotes', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'issued') fail(r.status === 'closed' ? 'The abstract is prepared: quotations are closed. Cancel the abstract to change them.' : 'Quotations are recorded on an issued RFQ.');
    const c = supplierCard(body.supplierId);
    if (r.quotes.some((q) => q.supplierId === c.id)) fail(`${c.name} has a quotation on this RFQ already: change that one.`);
    const f = quoteFields(r, body);
    if (!sentTo(r).some((s) => s.supplierId === c.id)) {
      // Canvass integrity: a quotation comes from a supplier the RFQ reached, or one who answered its posting.
      if (!r.posting) fail(`The RFQ is not recorded as sent to ${c.name}. Record where it was sent first (or the PhilGEPS posting, if it was posted).`);
      r.sentTo.push({ id: randomUUID(), supplierId: c.id, date: f.date, how: 'Responded to the posting', by: user.name, byId: user.id, at: iso() });
    }
    const q = { id: randomUUID(), supplierId: c.id, ...f, disqualified: '', recordedBy: user.name, recordedById: user.id, at: iso() };
    r.quotes.push(q);
    fx.audit(user, `Recorded ${c.name}'s quotation on RFQ ${r.no}: ₱${quoteTotal(r, q).toLocaleString()}${late(r, q) ? ' (late)' : ''}`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  route('PUT', '/api/finance/rfqs/:id/quotes/:qid', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'issued') fail('Quotations are closed. Cancel the abstract to change them.');
    const q = r.quotes.find((x) => x.id === params.qid) || fail('Quotation not found.', 404);
    const before = quoteTotal(r, q);
    const reason = text(body.reason, 300) || fail('Give the reason for the change (it is kept in the audit trail).');
    Object.assign(q, quoteFields(r, body, q), { changedBy: user.name, changedById: user.id, changedAt: iso() });
    fx.audit(user, `Changed ${name(q.supplierId)}'s quotation on RFQ ${r.no}: ₱${before.toLocaleString()} → ₱${quoteTotal(r, q).toLocaleString()} (${reason})`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  // The BAC's finding that a quotation is not responsive (specifications, documents…), or reversing it.
  route('POST', '/api/finance/rfqs/:id/quotes/:qid/:action', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'issued') fail('Quotations are closed. Cancel the abstract to change them.');
    const q = r.quotes.find((x) => x.id === params.qid) || fail('Quotation not found.', 404);
    if (params.action === 'disqualify') {
      q.disqualified = text(body.reason, 300) || fail('Give the reason the quotation is not responsive.');
      fx.audit(user, `Marked ${name(q.supplierId)}'s quotation on RFQ ${r.no} not responsive: ${q.disqualified}`, { kind: 'rfq', ref: r.id });
    } else if (params.action === 'reinstate') {
      if (!q.disqualified) fail('This quotation is not disqualified.');
      const reason = text(body.reason, 300) || fail('Give the reason.');
      fx.audit(user, `Reinstated ${name(q.supplierId)}'s quotation on RFQ ${r.no} (was: ${q.disqualified}): ${reason}`, { kind: 'rfq', ref: r.id });
      q.disqualified = '';
    } else fail('Unknown action.', 404);
    save();
    return rfqView(r);
  });
  route('POST', '/api/finance/rfqs/:id/cancel', 'finance', ({ user, params, body }) => {
    if (!userCan(user, 'finance.procure') && !userCan(user, 'finance.approve')) fail('Only the supply office or the approving officer cancels an RFQ.', 403);
    const r = rfqOf(params.id);
    if (r.status === 'cancelled') fail('Already cancelled.');
    if (A().some((a) => a.rfqId === r.id && a.status === 'awarded')) fail('The award on this RFQ stands. The approving officer cancels the award first.');
    const reason = text(body.reason, 300) || fail('Give the reason (e.g. failure of the canvass: no responsive quotation).');
    for (const a of A().filter((x) => x.rfqId === r.id && x.status === 'draft')) Object.assign(a, { status: 'cancelled', cancelReason: `RFQ cancelled: ${reason}`, cancelledBy: user.name, cancelledAt: iso() });
    Object.assign(r, { status: 'cancelled', cancelReason: reason, cancelledBy: user.name, cancelledAt: iso() });
    fx.audit(user, `Cancelled RFQ ${r.no}: ${reason}`, { kind: 'rfq', ref: r.id });
    save();
    return rfqView(r);
  });
  // A preview of the abstract, for the person preparing it.
  route('GET', '/api/finance/rfqs/:id/comparison', 'finance:finance.view', ({ params, query }) => {
    const r = rfqOf(params.id);
    return compare(r, query.basis === 'lot' ? 'lot' : 'item');
  });

  // ----- Abstract of quotations -----
  route('POST', '/api/finance/rfqs/:id/abstract', 'finance:finance.procure', ({ user, params, body }) => {
    const r = rfqOf(params.id);
    if (r.status !== 'issued') fail(r.status === 'closed' ? 'This RFQ already has an abstract waiting for award.' : 'The abstract is prepared from an issued RFQ.');
    const pr = prOf(r);
    if (pr.status === 'cancelled') fail(`Purchase request ${pr.no} was cancelled: cancel the RFQ.`);
    const date = fx.date(body.date || fx.today(), 'Date of the abstract');
    if (date < r.deadline) fail(`Quotations are compared after the deadline (${r.deadline}).`);
    if (date > fx.today()) fail('The date of the abstract is in the future.');
    if (!r.quotes.length) fail('No quotation is recorded yet.');
    const basis = body.basis === 'lot' ? 'lot' : 'item';
    const tieBreak = body.tieBreak && typeof body.tieBreak === 'object' ? Object.fromEntries(Object.entries(body.tieBreak).map(([k, v]) => [String(k).slice(0, 10), String(v)])) : {};
    const c = compare(r, basis, tieBreak);
    if (c.unresolved.length) fail(`${c.unresolved.map((u) => `${u.suppliers.map(name).join(' and ')} quoted the same lowest price for ${u.label}`).join('; ')}. Break the tie (by drawing lots) and pick the winner.`);
    if (!c.recommended.length) fail(basis === 'lot' ? 'No responsive quotation covers every item within the ABC. Try per item, or cancel the RFQ (failure of the canvass) and issue a new one.' : 'No responsive quotation within the ABC for any item. Cancel the RFQ (failure of the canvass) and issue a new one.');
    // The BAC members' names as they are now (Finance settings → Signatories), kept on the abstract.
    const bac = ['bacChair', 'bacVice', 'bacMember1', 'bacMember2', 'bacMember3'].map((k) => ({ key: k, ...fx.signatory(k) })).filter((s) => s.name || s.key === 'bacChair');
    const a = {
      id: randomUUID(), no: fx.nextNo('aoq', { date }), date, rfqId: r.id, prId: r.prId, basis,
      lines: c.lines, quotes: c.quotes, recommended: c.recommended, awardTotal: c.awardTotal, abcTotal: c.abcTotal, failed: c.failed,
      ties: Object.keys(tieBreak).length ? tieBreak : null, sentCount: sentTo(r).length, fewSuppliers: sentTo(r).length < MIN_SUPPLIERS,
      remarks: text(body.remarks, 1000), bac,
      status: 'draft', preparedBy: user.name, preparedById: user.id, createdAt: iso(),
    };
    A().push(a);
    r.status = 'closed';
    fx.audit(user, `Prepared abstract of quotations ${a.no} on RFQ ${r.no}: recommends ${c.recommended.map(name).join(', ')} (₱${a.awardTotal.toLocaleString()})`, { kind: 'abstract', ref: a.id });
    tell(approvers([user.id, r.createdById]), user, { kind: 'abstract.prepared', title: `Abstract of quotations ${a.no} is waiting for your approval`, body: `RFQ ${r.no} · ${pr.purpose} · recommends ${c.recommended.map(name).join(', ')}`, link: `/finance/#/abstracts/${a.id}` });
    save();
    return abstractView(a);
  });
  const abstractOf = (id) => fx.byId(A(), id) || fail('Abstract of quotations not found.', 404);
  route('GET', '/api/finance/abstracts', 'finance:finance.view', ({ query }) => A()
    .filter((a) => !query.status || a.status === query.status).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(abstractView));
  route('GET', '/api/finance/abstracts/:id', 'finance:finance.view', ({ params }) => abstractView(abstractOf(params.id)));
  route('POST', '/api/finance/abstracts/:id/award', 'finance:finance.approve', ({ user, params, body }) => {
    const a = abstractOf(params.id);
    const r = fx.byId(R(), a.rfqId);
    if (a.status !== 'draft') fail('Only an abstract waiting for award can be approved.');
    if (participants(a).includes(user.id)) fail('You took part in this canvass (you prepared the RFQ or the abstract, or recorded or changed a quotation): the award is approved by someone else.');
    const pr = prOf(r);
    if (pr.status === 'cancelled') fail(`Purchase request ${pr.no} was cancelled.`);
    const date = fx.date(body.date || fx.today(), 'Date of the award');
    if (date < a.date) fail('The award is dated before the abstract.');
    if (date > fx.today()) fail('The date of the award is in the future.');
    Object.assign(a, { status: 'awarded', awardedBy: { name: user.name, title: fx.signatory('head').title }, awardedById: user.id, awardedAt: iso(), awardDate: date });
    r.status = 'awarded';
    fx.audit(user, `Approved the award on abstract ${a.no} (RFQ ${r.no}) to ${a.recommended.map(name).join(', ')}: ₱${a.awardTotal.toLocaleString()}`, { kind: 'abstract', ref: a.id });
    tell([a.preparedById], user, { kind: 'abstract.awarded', title: `${user.name} approved the award on abstract ${a.no}`, body: `RFQ ${r.no} · make the PO for ${a.recommended.map(name).join(', ')}`, link: `/finance/#/abstracts/${a.id}` });
    save();
    return abstractView(a);
  });
  route('POST', '/api/finance/abstracts/:id/cancel', 'finance', ({ user, params, body }) => {
    const a = abstractOf(params.id);
    const r = fx.byId(R(), a.rfqId);
    if (a.status === 'cancelled') fail('Already cancelled.');
    if (a.status === 'awarded') {
      if (!userCan(user, 'finance.approve')) fail('Only the approving officer cancels an award.', 403);
      if (posOf(a).length) fail('A purchase order was made from this award. Cancel the PO first.');
    } else if (!userCan(user, 'finance.procure') && !userCan(user, 'finance.approve')) fail('Only the supply office or the approving officer cancels an abstract.', 403);
    const reason = text(body.reason, 300) || fail('Give the reason.');
    Object.assign(a, { status: 'cancelled', cancelReason: reason, cancelledBy: user.name, cancelledAt: iso() });
    // The RFQ opens again: quotations can be corrected and a new abstract prepared, or the RFQ cancelled.
    if (r.status !== 'cancelled') r.status = 'issued';
    fx.audit(user, `Cancelled abstract ${a.no} (RFQ ${r.no}): ${reason}`, { kind: 'abstract', ref: a.id });
    save();
    return abstractView(a);
  });

  // ----- The PO (finance-supply.js, POST /api/finance/pos) -----
  // With abstractId: the PO is for one awarded supplier, its lines are the awarded lines (at most the
  // quantity not yet ordered, at the awarded price), the mode is the RFQ's. Without: a PR still being
  // canvassed on an RFQ is not ordered around it.
  fx.rfqForPo = (body) => {
    if (!body.abstractId) {
      const pr = body.prId && fx.byId(D().finPrs, body.prId);
      const open = pr && R().find((x) => x.prId === pr.id && active(x));
      if (open) fail(`Purchase request ${pr.no} is canvassed on RFQ ${open.no}: make the PO from its abstract of quotations, or cancel the RFQ.`);
      return null;
    }
    const a = abstractOf(body.abstractId);
    if (a.status !== 'awarded') fail(`Abstract ${a.no} is not awarded yet: the approving officer approves the award first.`);
    const r = fx.byId(R(), a.rfqId);
    const supplierId = body.supplierId || (a.recommended.length === 1 ? a.recommended[0] : '');
    if (!a.recommended.includes(supplierId)) fail(`The award on abstract ${a.no} went to ${a.recommended.map(name).join(', ')}.`);
    return {
      pr: prOf(r), supplierId, mode: r.mode,
      // o: the PO about to be saved; src: the lines as sent (with rfqLine).
      check(o, src) {
        const seen = new Set();
        o.items.forEach((item, i) => {
          const line = Number(src[i]?.rfqLine);
          const l = a.lines.find((x) => x.line === line && String(src[i]?.rfqLine ?? '') !== '');
          if (!l || l.award?.supplierId !== supplierId) fail(`${item.description}: not a line awarded to ${name(supplierId)} on abstract ${a.no}.`);
          if (seen.has(line)) fail(`${item.description} is on the PO twice.`);
          seen.add(line);
          const left = round2(l.qty - ordered(a, line, supplierId));
          if (item.qty > left + EPS) fail(`${item.description}: ${left} ${l.unit} left to order on the award.`);
          if (Math.abs(item.unitCost - l.award.unitPrice) > EPS) fail(`${item.description}: the awarded unit price is ₱${l.award.unitPrice.toLocaleString()}.`);
          item.rfqLine = line;
        });
        Object.assign(o, { rfqId: r.id, abstractId: a.id, quotes: [] });
      },
    };
  };
  fx.ctx.financeRfq = { compare };
}

// Demo (server/finance-demo.js): one canvass from request to PO. A PR for computer peripherals, an RFQ
// sent to four suppliers, three quotations (one above the ABC), the abstract per lot, the award by the
// approving officer and the PO to the winner, left as a draft for the supply office's next step.
export function addRfqDemo({ accountant, supply, head, requester, card, sp, date, deliverBy, addDays, year, planned = (o, items) => items }) {
  // The Bids and Awards Committee who sign the RFQ and the abstract (fictional demo names).
  accountant.put('/api/finance/settings', { signatories: { bacChair: { name: 'Dr. Liza M. Gonzales', title: 'BAC Chairperson' }, bacVice: { name: 'Mr. Ronaldo S. Pascual', title: 'BAC Vice-Chairperson' }, bacMember1: { name: 'Ms. Grace T. Aquino', title: 'BAC Member' }, bacMember2: { name: 'Engr. Marites C. Dizon', title: 'BAC Member' }, bacMember3: { name: 'Mr. Victor L. Ramos', title: 'BAC Member' } } });
  const trade = card({ kind: 'supplier', name: 'Metro Naga Trading', tin: '418-226-907-000', vat: 'nonvat', taxType: 'individual', nature: 'goods', address: 'Elias Angeles St., Naga City', contact: 'Ms. Carmela Reyes' });
  const pr = requester.post('/api/finance/prs', {
    office: 'CCS', fund: '01', date, purpose: 'Computer peripherals for the faculty room', submit: true, requesterTitle: 'Head of office',
    items: planned('CCS', [{ description: 'Uninterruptible power supply (UPS), 650VA', unit: 'unit', qty: 10, unitCost: 3200 }, { description: 'Keyboard and mouse set, USB', unit: 'set', qty: 20, unitCost: 850 }, { description: 'USB flash drive, 64GB', unit: 'piece', qty: 30, unitCost: 450 }]),
  });
  head.post(`/api/finance/prs/${pr.id}/approve`);
  const d = (n) => addDays(date, n);
  const r = supply.post('/api/finance/rfqs', { prId: pr.id, date: d(2), deadline: d(9), deadlineTime: '17:00', mode: 'Small Value Procurement', place: 'Supply Office, Administration Building', deliveryTerm: 'Within 15 calendar days from receipt of the PO', paymentTerm: 'Upon complete delivery and acceptance', validity: '30 calendar days from the deadline', posting: `PhilGEPS ref. ${String(year).slice(2)}0715-4421` });
  supply.post(`/api/finance/rfqs/${r.id}/issue`);
  supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [sp.depot.id, sp.tech.id, trade.id], date: d(2), how: 'By email' });
  supply.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [sp.agri.id], date: d(3), how: 'By hand' });
  const quote = (s, n, prices, ref) => supply.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: s.id, date: d(n), prices, ref });
  quote(sp.depot, 5, [3150, 790, 430], 'BOD-Q-2281');
  quote(sp.tech, 7, [3050, 820, 470], 'NTS-0915');
  quote(trade, 8, [3400, 900, 420], 'MNT-114');
  const a = supply.post(`/api/finance/rfqs/${r.id}/abstract`, { date: d(10), basis: 'lot', remarks: 'Quotations opened in the presence of the BAC. Agri-Pinoy Farm Supply did not quote.' });
  head.post(`/api/finance/abstracts/${a.id}/award`, { date: d(11) });
  const won = supply.get(`/api/finance/abstracts/${a.id}`).toOrder[0];
  supply.post('/api/finance/pos', {
    abstractId: a.id, supplierId: won.supplierId, date: d(12), deliveryDate: deliverBy, office: 'CCS', fund: '01', place: 'Supply Office, Administration Building', paymentTerm: 'Upon complete delivery and acceptance',
    items: won.lines.map((l) => ({ description: l.description, unit: l.unit, qty: l.qty, unitCost: l.unitPrice, rfqLine: l.rfqLine, category: 'semi', code: '10405030' })),
  });
}

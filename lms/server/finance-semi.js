// ATLAS Finance – the semi-expendable property reports of COA Circular 2022-004:
// - IIRUSP, the Inventory and Inspection Report of Unserviceable Semi-expendable Property: several items
//   on one report with one number, each with its mode of disposal, the inspection, and the approval by
//   someone other than the one who reported it (the two-step disposal of finance-supply.js). The PPE
//   IIRUP stays one item per report there.
// - RegSPI, the Registry of Semi-expendable Property Issued: per fund, period and value class, every ICS
//   issue, return (RRSP), re-issue and disposal, with each item's running balance.
// - RSPI, the Report of Semi-expendable Property Issued: the month's ICS issues and the entry they made
//   (Dr semi-expendable expense / Cr semi-expendable inventory), tied to the ledger.
// Property is kept one record per unit, so every row is one unit (quantity 1).
import { randomUUID } from 'node:crypto';
import { text } from './util.js';
import { decidersFor, EMPLOYEE_ROLES } from './notifications.js';
import { SEMI_CLASSES, IIRUSP_MODES, ACCT, round2, sum } from '../shared/finance.js';


export function registerSemiRoutes(route, fx) {
  const { data, save, fail, iso } = fx;
  const D = () => data();
  const S = () => fx.S();
  const tell = (to, user, entry) => fx.ctx.notify?.(to, { system: 'fmis', ...entry }, { actorId: user.id });
  const officers = (permission, exclude = []) => decidersFor(D(), permission, { exclude, roles: EMPLOYEE_ROLES });
  const semiCodes = SEMI_CLASSES.map((c) => c.code);
  const expenseOf = (code) => SEMI_CLASSES.find((c) => c.code === code)?.expense || '';
  const monthRe = /^\d{4}-\d{2}$/;

  // A mode of disposal: one of the codes above, or (from the one-item report on the property page) the
  // words the officer chose, kept as written and filed under its column.
  function modeOf(value, other) {
    const v = text(value, 80);
    if (!v) fail('How is it to be disposed of (destruction, sale, transfer…)?');
    const known = IIRUSP_MODES.find((m) => m.code === v);
    if (known?.code === 'other') {
      const label = text(other, 80) || fail('Others: say how it is to be disposed of.');
      return { mode: 'other', label, column: 'other' };
    }
    if (known) return { mode: known.code, label: known.label, column: known.column };
    const m = /destr|burn|demoli|scrap/i.test(v) ? 'destruction' : /auction/i.test(v) ? 'sale-auction' : /sale|sold|negotiat/i.test(v) ? 'sale-negotiated' : /transfer/i.test(v) ? 'transfer' : 'other';
    return { mode: m, label: v, column: IIRUSP_MODES.find((x) => x.code === m).column };
  }

  const reportOf = (id) => fx.byId(D().finIirusps, id) || fail('IIRUSP not found.', 404);
  const property = (id) => fx.byId(D().finProperty, String(id || '')) || fail('Property not found.', 404);
  function iiruspView(r) {
    const items = r.items.map((i) => {
      const p = fx.byId(D().finProperty, i.propertyId);
      return { ...i, column: IIRUSP_MODES.find((m) => m.code === i.mode)?.column || 'other', propertyStatus: p?.status || '', accountTitle: fx.accountTitle(i.code), life: p?.life || null };
    });
    const live = items.filter((i) => i.status !== 'withdrawn');
    return { ...r, items, count: live.length, totalCost: sum(live, (i) => i.cost), totalAppraised: sum(live, (i) => i.appraised), totalCarrying: sum(live, (i) => i.carrying || 0), totalSales: sum(live, (i) => i.saleAmount || 0) };
  }

  // Report several unserviceable items on one IIRUSP (step 1 of 2). Each item gets the report's number.
  function report(body, user) {
    const date = fx.date(body.date || fx.today(), 'Date');
    if (date > fx.today()) fail('The report cannot be dated in the future.');
    fx.assertOpen(date);
    const inspectedBy = text(body.inspectedBy, 120) || fail('Who inspected it (the inspection officer or committee)?');
    const inspectedOn = body.inspectedOn ? fx.date(body.inspectedOn, 'Date inspected') : date;
    if (inspectedOn > date) fail('The inspection comes before the report.');
    const raw = Array.isArray(body.items) ? body.items : fail('Pick the items to report.');
    if (!raw.length) fail('Pick at least one item.');
    if (raw.length > 200) fail('At most 200 items on one report.');
    const seen = new Set();
    const items = raw.map((x) => {
      const p = property(x?.propertyId);
      if (seen.has(p.id)) fail(`${p.propertyNo} is listed twice.`);
      seen.add(p.id);
      if (p.type !== 'semi') fail(`${p.propertyNo} is property, plant and equipment: report it on an IIRUP from its page.`);
      if (p.status === 'disposed') fail(`${p.propertyNo} was disposed of.`);
      if (p.disposalProposal) fail(`${p.propertyNo} is already reported for disposal (${p.disposalProposal.iiruspId ? 'IIRUSP' : 'IIRUP'} ${p.disposalProposal.docNo}).`);
      if (p.status === 'issued') fail(`${p.propertyNo} is with ${fx.cardName(p.custodianId) || 'a custodian'}: return it to the supply office first.`);
      if (p.acquired > date) fail(`${p.propertyNo} was acquired after the report date.`);
      const m = modeOf(x.mode, x.modeOther);
      return {
        propertyId: p.id, propertyNo: p.propertyNo, description: p.description, code: p.code, acquired: p.acquired, unit: 'unit', qty: 1, cost: p.cost,
        carrying: p.expensed ? 0 : p.cost, mode: m.mode, modeLabel: m.label, appraised: fx.money(x.appraised || 0, `${p.propertyNo}: appraised value`, { allowZero: true }), remarks: text(x.remarks, 300), status: 'reported',
      };
    });
    const funds = [...new Set(items.map((i) => fx.byId(D().finProperty, i.propertyId).fund))];
    if (funds.length > 1) fail(`One IIRUSP is for one fund cluster; these items are in funds ${funds.join(' and ')}. Make one report per fund.`);
    const fund = funds[0];
    const no = fx.nextNo('iirusp', { date, fund });
    const sup = S().signatories.supply;
    const r = {
      id: randomUUID(), no, date, fund, status: 'reported', inspectedBy, inspectedOn, reason: text(body.reason, 300),
      officer: { name: text(body.officerName, 120) || sup.name || user.name, title: text(body.officerTitle, 120) || sup.title, station: text(body.station, 120) || 'Supply and Property Office' },
      items, reportedBy: user.name, reportedById: user.id, reportedAt: iso(), createdAt: iso(),
    };
    D().finIirusps.push(r);
    for (const i of items) {
      const p = fx.byId(D().finProperty, i.propertyId);
      p.disposalProposal = { date, mode: i.modeLabel, docNo: no, iiruspId: r.id, inspectedBy, appraised: i.appraised, reason: i.remarks || r.reason, by: user.name, byId: user.id, at: iso() };
      p.history.push({ date, action: `Reported for disposal: ${i.modeLabel} (waiting for approval)`, docNo: no, docKind: 'IIRUSP', event: 'report', to: '', by: user.name, note: [i.remarks || r.reason, `Inspected by ${inspectedBy}`].filter(Boolean).join(' · ') });
      fx.audit(user, `${p.history.at(-1).action}: ${p.propertyNo} ${p.description}`, { kind: 'property', ref: p.id });
    }
    fx.audit(user, `Reported IIRUSP ${no}: ${items.length} unserviceable item${items.length === 1 ? '' : 's'} for disposal`, { kind: 'iirusp', ref: r.id });
    tell(officers('finance.approve', [user.id]), user, { kind: 'property.disposal', title: `${user.name} reported unserviceable property for disposal (IIRUSP ${no})`, body: `${items.length} item${items.length === 1 ? '' : 's'} · ${items.slice(0, 3).map((i) => i.description).join(', ')}${items.length > 3 ? '…' : ''} · Waiting for your approval`, link: `/finance/#/iirusps/${r.id}` });
    return r;
  }

  // Take items off the report before it is decided (all of them, or one), with the reason.
  function withdraw(id, { propertyId, reason, date }, user) {
    const r = reportOf(id);
    if (r.status !== 'reported') fail('Only a report waiting for approval can be withdrawn.');
    const why = text(reason, 300) || fail('Give the reason.');
    const on = fx.date(date || fx.today());
    const items = r.items.filter((i) => i.status === 'reported' && (!propertyId || i.propertyId === propertyId));
    if (!items.length) fail('That item is not on this report.');
    for (const i of items) {
      const p = fx.byId(D().finProperty, i.propertyId);
      Object.assign(i, { status: 'withdrawn', withdrawn: { date: on, by: user.name, reason: why } });
      if (p?.disposalProposal?.iiruspId === r.id) {
        p.history.push({ date: on, action: 'Disposal withdrawn', docNo: r.no, docKind: 'IIRUSP', event: 'withdrawn', to: '', by: user.name, note: why });
        delete p.disposalProposal;
        fx.audit(user, `Disposal withdrawn: ${p.propertyNo} ${p.description}`, { kind: 'property', ref: p.id });
      }
    }
    if (!r.items.some((i) => i.status === 'reported')) Object.assign(r, { status: 'withdrawn', withdrawn: { date: on, by: user.name, reason: why } });
    fx.audit(user, `IIRUSP ${r.no}: ${propertyId ? `${items[0].propertyNo} taken off the report` : 'withdrawn'} (${why})`, { kind: 'iirusp', ref: r.id });
    return r;
  }

  // Step 2 of 2: approve (the items come off the books) or do not approve, by someone else.
  function decide(id, decision, body, user) {
    const r = reportOf(id);
    if (r.status !== 'reported') fail('This report was already decided.');
    if (r.reportedById === user.id) fail('The disposal is approved by someone other than the one who reported it.', 403);
    const items = r.items.filter((i) => i.status === 'reported');
    if (body.single && items.length > 1) fail(`This item is one of ${items.length} on IIRUSP ${r.no}: decide on the report as a whole (Finance → Disposals (IIRUSP)).`);
    const date = fx.date(body.date || fx.today());
    if (decision === 'reject') {
      const why = text(body.reason, 300) || fail('Give the reason.');
      for (const i of items) {
        const p = fx.byId(D().finProperty, i.propertyId);
        i.status = 'not-approved';
        p.history.push({ date, action: 'Disposal not approved', docNo: r.no, docKind: 'IIRUSP', event: 'not-approved', to: '', by: user.name, note: why });
        delete p.disposalProposal;
        fx.audit(user, `Disposal not approved: ${p.propertyNo} ${p.description}`, { kind: 'property', ref: p.id });
      }
      Object.assign(r, { status: 'not-approved', decision: { date, by: user.name, byId: user.id, reason: why, at: iso() } });
    } else if (decision === 'approve') {
      if (date < r.date) fail('The approval is dated before the report.');
      if (date > fx.today()) fail('The approval cannot be dated in the future.');
      fx.assertOpen(date);
      // Check everything before anything changes: one report is approved whole or not at all.
      for (const i of items) {
        const p = fx.byId(D().finProperty, i.propertyId);
        if (p.disposalProposal?.iiruspId !== r.id) fail(`${p.propertyNo} is no longer on this report.`);
        if (!p.expensed) {
          fx.account(p.code);
          fx.account(/transfer/i.test(p.disposalProposal.mode || '') ? ACCT.surplus : ACCT.impairmentInventories);
        }
      }
      for (const i of items) {
        const p = fx.byId(D().finProperty, i.propertyId);
        fx.supply.finishDisposal(p, p.disposalProposal, user, date);
        i.status = 'disposed';
        fx.audit(user, `${p.history.at(-1).action}: ${p.propertyNo} ${p.description}`, { kind: 'property', ref: p.id });
      }
      Object.assign(r, { status: 'approved', decision: { date, by: user.name, byId: user.id, at: iso() } });
    } else fail('Unknown decision.', 404);
    fx.audit(user, `IIRUSP ${r.no} ${r.status === 'approved' ? 'approved' : 'not approved'}`, { kind: 'iirusp', ref: r.id });
    const reporter = D().users.find((u) => u.id === r.reportedById);
    if (reporter) tell([reporter], user, { kind: 'property.disposal', title: `${user.name} ${r.status === 'approved' ? 'approved' : 'did not approve'} IIRUSP ${r.no}`, body: r.status === 'approved' ? `${items.length} item${items.length === 1 ? '' : 's'} taken off the books` : `Reason: ${r.decision.reason}`, link: `/finance/#/iirusps/${r.id}` });
    return r;
  }
  fx.semi = { report, withdraw, decide };

  route('GET', '/api/finance/iirusps', 'finance:finance.view', ({ query }) => D().finIirusps
    .filter((r) => !query.status || r.status === query.status)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).map(iiruspView));
  // Semi-expendable property that can go on a report: in the supply office, not already reported.
  route('GET', '/api/finance/iirusps/eligible', 'finance:finance.view', () => D().finProperty
    .filter((p) => p.type === 'semi' && ['in-stock', 'returned'].includes(p.status) && !p.disposalProposal)
    .sort((a, b) => a.fund.localeCompare(b.fund) || a.propertyNo.localeCompare(b.propertyNo))
    .map((p) => ({ id: p.id, propertyNo: p.propertyNo, description: p.description, fund: p.fund, cost: p.cost, acquired: p.acquired, status: p.status, condition: [...p.history].reverse().find((h) => h.condition)?.condition || '' })));
  route('GET', '/api/finance/iirusps/:id', 'finance:finance.view', ({ params }) => iiruspView(reportOf(params.id)));
  route('POST', '/api/finance/iirusps', 'finance:finance.property', ({ user, body }) => {
    const r = report(body, user);
    save();
    return iiruspView(r);
  });
  route('POST', '/api/finance/iirusps/:id/withdraw', 'finance:finance.property', ({ user, params, body }) => {
    const r = withdraw(params.id, { propertyId: body.propertyId ? String(body.propertyId) : '', reason: body.reason, date: body.date }, user);
    save();
    return iiruspView(r);
  });
  route('POST', '/api/finance/iirusps/:id/:decision', 'finance:finance.approve', ({ user, params, body }) => {
    if (!['approve', 'reject'].includes(params.decision)) fail('Unknown decision.', 404);
    const r = decide(params.id, params.decision, body, user);
    save();
    return iiruspView(r);
  });
  // After approval: how the disposal was carried out — the witness, and for items sold the O.R. and amount.
  route('PUT', '/api/finance/iirusps/:id/disposition', 'finance:finance.property', ({ user, params, body }) => {
    const r = reportOf(params.id);
    if (r.status !== 'approved') fail('Record the disposition after the disposal is approved.');
    const date = fx.date(body.date || fx.today(), 'Date of disposition');
    if (date < r.decision.date) fail('The disposition comes after the approval.');
    if (date > fx.today()) fail('The disposition cannot be dated in the future.');
    // A disposition already recorded is changed only with a reason; the one it replaces is kept.
    const reason = r.disposition ? text(body.reason, 300) : '';
    if (r.disposition && reason.length < 5) fail('The disposition was already recorded. Give the reason for changing it (the earlier one is kept).');
    const earlier = r.disposition ? { ...r.disposition, sales: r.items.filter((x) => x.orNo || x.saleAmount).map((x) => ({ propertyId: x.propertyId, orNo: x.orNo || '', saleAmount: x.saleAmount || 0 })), replacedBy: user.name, replacedAt: iso(), reason } : null;
    const sales = body.sales && typeof body.sales === 'object' ? body.sales : {};
    for (const i of r.items.filter((x) => x.status === 'disposed')) {
      const s = sales[i.propertyId];
      if (!s) continue;
      if (IIRUSP_MODES.find((m) => m.code === i.mode)?.column !== 'sale') fail(`${i.propertyNo} was not sold.`);
      i.orNo = text(s.orNo, 40);
      i.saleAmount = s.amount === '' || s.amount == null ? 0 : fx.money(s.amount, `${i.propertyNo}: amount of the sale`, { allowZero: true });
      if (i.saleAmount && !i.orNo) fail(`${i.propertyNo}: the official receipt number of the sale.`);
    }
    // The proceeds are on an O.R. issued in ATLAS for the same fund, coded to Sale of Unserviceable
    // Property, and the items sold on one O.R. add up to no more than it shows for that.
    const byOr = {};
    for (const x of D().finIirusps.flatMap((rr) => rr.items.filter((it) => it.orNo && it.saleAmount))) byOr[x.orNo] = round2((byOr[x.orNo] || 0) + x.saleAmount);
    for (const [orNo, amount] of Object.entries(byOr)) {
      if (!r.items.some((it) => it.orNo === orNo)) continue;
      const rec = D().finReceipts.find((x) => x.no === orNo && x.fund === r.fund && x.status === 'issued') || fail(`O.R. ${orNo} is not an official receipt issued in ATLAS for fund ${r.fund}. Issue the O.R. for the sale first (Revenue → Official receipts).`);
      const proceeds = round2(sum(rec.lines.filter((l) => l.code === ACCT.saleUnserviceable), (l) => l.amount));
      if (amount > proceeds + 0.001) fail(`O.R. ${orNo} shows ₱${proceeds.toLocaleString(undefined, { minimumFractionDigits: 2 })} for the sale of unserviceable property; the items sold on it add up to ₱${amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}.`);
    }
    r.disposition = { date, witness: text(body.witness, 120) || fail('Who witnessed the disposition?'), by: user.name, at: iso() };
    if (earlier) r.dispositionHistory = [...(r.dispositionHistory || []), earlier];
    fx.audit(user, earlier
      ? `IIRUSP ${r.no}: disposition changed (${date}, witnessed by ${r.disposition.witness}; was ${earlier.date}, witnessed by ${earlier.witness}): ${reason}`
      : `IIRUSP ${r.no}: disposition recorded (${date}, witnessed by ${r.disposition.witness})`, { kind: 'iirusp', ref: r.id });
    save();
    return iiruspView(r);
  });

  // ----- The events of an item's property card, for the RegSPI and the RSPI -----
  // Entries made before the event field existed are read from their wording.
  function events(p) {
    const out = [];
    const st = { out: 0, holder: '', office: p.office, issued: false };
    for (const h of p.history) {
      let ev = h.event || '';
      if (!ev) {
        const a = h.action || '';
        ev = /^Re-issued/.test(a) ? 'reissue' : /^Issued \(/.test(a) ? (st.issued ? 'reissue' : 'issue') : /^Transferred/.test(a) ? 'transfer' : /^Returned/.test(a) ? 'return' : /^Disposed of/.test(a) ? 'dispose' : '';
      }
      if (!['issue', 'reissue', 'transfer', 'return', 'dispose'].includes(ev)) continue;
      const office = h.office || (ev === 'return' ? st.office : p.office) || '';
      const e = { date: h.date, event: ev, docNo: h.docNo || '', docKind: h.docKind || '', condition: h.condition || '', note: h.note || '', office, to: h.to || '', from: h.from || st.holder, fromOffice: st.office };
      if (ev === 'transfer') e.transferNo = h.transferNo || (/\((?:ITR|PTR) ([^)]+)\)/.exec(h.action || '') || [])[1] || '';
      if (['issue', 'reissue', 'transfer'].includes(ev)) Object.assign(st, { out: 1, holder: e.to, office, issued: true });
      else if (ev === 'return') Object.assign(st, { out: 0, holder: '' });
      else if (ev === 'dispose') st.out = 0;
      e.balance = st.out;
      out.push(e);
    }
    return out;
  }
  const who = (office, name) => [office, name].filter(Boolean).join(' · ');

  // ----- RegSPI (Annex A.4) -----
  function regspi({ fund, from, to, valueClass, code }) {
    const high = S().semiHighValue;
    const items = D().finProperty.filter((p) => p.type === 'semi' && p.fund === fund && (!code || p.code === code)
      && (valueClass === 'high' ? p.cost >= high : valueClass === 'low' ? p.cost < high : true));
    const rows = [];
    let closingQty = 0;
    let closingAmount = 0;
    for (const p of items) {
      const evs = events(p);
      if (!evs.some((e) => e.event === 'issue' || e.event === 'reissue')) continue; // never issued: not on the registry
      let opening = 0;
      for (const e of evs) if (e.date < from) opening = e.balance;
      const inside = evs.filter((e) => e.date >= from && e.date <= to);
      const end = inside.length ? inside.at(-1).balance : opening;
      closingQty += end;
      closingAmount = round2(closingAmount + end * p.cost);
      for (const e of inside) {
        const ref = e.event === 'transfer' ? `ITR ${e.transferNo} · ICS ${e.docNo}` : e.docNo ? `${e.docKind || ({ issue: 'ICS', reissue: 'ICS', return: 'RRSP', dispose: 'IIRUSP' })[e.event]} ${e.docNo}` : '';
        rows.push({
          date: e.date, event: e.event, reference: ref, propertyId: p.id, propertyNo: p.propertyNo, description: p.description, code: p.code, life: p.life, unitCost: p.cost,
          issued: e.event === 'issue' ? { qty: 1, to: who(e.office, e.to) } : null,
          returned: ['return', 'transfer'].includes(e.event) ? { qty: 1, from: who(e.fromOffice, e.from) } : null,
          reissued: ['reissue', 'transfer'].includes(e.event) ? { qty: 1, to: who(e.office, e.to) } : null,
          disposed: e.event === 'dispose' ? { qty: 1 } : null,
          balance: e.balance, amount: round2(e.balance * p.cost),
          remarks: e.event === 'return' ? [e.condition, e.note && !/^From /.test(e.note) ? e.note : ''].filter(Boolean).join(' · ') : e.event === 'transfer' ? e.note : e.event === 'dispose' ? e.note.split(' · ')[0] : '',
        });
      }
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.propertyNo.localeCompare(b.propertyNo));
    const count = (k) => rows.filter((r) => r[k]).length;
    return {
      fund, from, to, valueClass: valueClass || '', code: code || '', codeTitle: code ? fx.accountTitle(code) : '', highValue: high,
      rows, totals: { issued: count('issued'), returned: count('returned'), reissued: count('reissued'), disposed: count('disposed'), balance: closingQty, amount: closingAmount },
    };
  }
  route('GET', '/api/finance/regspi', 'finance:finance.view', ({ query }) => {
    const fund = fx.fund(String(query.fund || S().funds[0]));
    const year = fx.today().slice(0, 4);
    const from = query.from ? fx.date(query.from, 'From') : `${year}-01-01`;
    const to = query.to ? fx.date(query.to, 'To') : fx.today();
    if (from > to) fail('The period ends before it starts.');
    const valueClass = ['high', 'low'].includes(query.valueClass) ? query.valueClass : '';
    const code = semiCodes.includes(String(query.code || '')) ? String(query.code) : '';
    return regspi({ fund, from, to, valueClass, code });
  });

  // ----- RSPI (Annex A.7) -----
  function rspi({ fund, month }) {
    const rows = [];
    const ics = new Map(D().finJournals.filter((j) => j.source?.kind === 'ics' && j.status === 'posted').map((j) => [`${j.source.id}|${j.date}`, j]));
    for (const p of D().finProperty.filter((x) => x.type === 'semi' && x.fund === fund)) {
      for (const e of events(p)) {
        if (!['issue', 'reissue', 'transfer'].includes(e.event) || e.date.slice(0, 7) !== month) continue;
        const j = e.event === 'issue' ? ics.get(`${p.id}|${e.date}`) : null;
        rows.push({
          date: e.date, event: e.event, icsNo: e.docNo, office: e.office, officeName: fx.office(e.office)?.name || e.office, custodian: e.to, propertyId: p.id, propertyNo: p.propertyNo,
          description: p.description, unit: 'unit', qty: 1, unitCost: p.cost, amount: p.cost, code: p.code, expense: expenseOf(p.code),
          jevNo: j?.jevNo || '', journalId: j?.id || '', reversed: Boolean(j?.reversedBy),
          remark: j ? '' : e.event === 'issue' ? 'Expensed before (registered as already expensed): no entry' : e.event === 'reissue' ? 'Re-issue: expensed on its first issue, no entry' : `Transfer (ITR ${e.transferNo}): no entry`,
        });
      }
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.icsNo.localeCompare(b.icsNo));
    // The accounting entry the issues made: Dr semi-expendable expense / Cr semi-expendable inventory.
    const recap = {};
    for (const r of rows.filter((x) => x.journalId && !x.reversed)) {
      const k = `${r.expense}|${r.code}`;
      recap[k] ||= { expense: r.expense, expenseTitle: fx.accountTitle(r.expense), code: r.code, title: fx.accountTitle(r.code), qty: 0, amount: 0 };
      recap[k].qty += 1;
      recap[k].amount = round2(recap[k].amount + r.amount);
    }
    const total = sum(Object.values(recap), (x) => x.amount);
    // Tie to the ledger: credits to the semi-expendable inventory accounts this month from the ICS entries
    // (net of reversals), and the other credits (disposals of property never issued, corrections).
    const lines = fx.lines({ fund, from: `${month}-01`, to: fx.monthEnd(month), code: semiCodes });
    const isIcs = (l) => l.source?.kind === 'ics' || (l.source?.kind === 'reversal' && fx.byId(D().finJournals, l.source.id)?.source?.kind === 'ics');
    const glIssues = round2(sum(lines.filter(isIcs), (l) => l.credit) - sum(lines.filter(isIcs), (l) => l.debit));
    const glOther = round2(sum(lines.filter((l) => !isIcs(l)), (l) => l.credit));
    return {
      fund, month, serialNo: `${fund}-${month}`, rows, recap: Object.values(recap).sort((a, b) => a.code.localeCompare(b.code)), total, rowsTotal: sum(rows, (r) => r.amount),
      jevNos: [...new Set(rows.map((r) => r.jevNo).filter(Boolean))], ledger: { issues: glIssues, other: glOther, agrees: Math.abs(glIssues - total) < 0.005 },
    };
  }
  route('GET', '/api/finance/rspi', 'finance:finance.view', ({ query }) => {
    const fund = fx.fund(String(query.fund || S().funds[0]));
    const month = monthRe.test(query.month || '') ? query.month : fx.today().slice(0, 7);
    return rspi({ fund, month });
  });

  fx.ctx.financeSemi = { iiruspsToApprove: (user) => D().finIirusps.filter((r) => r.status === 'reported' && r.reportedById !== user.id).length };
}


// Demo (called from finance-demo.js): an ICS issue, returns on an RRSP, a re-issue, and an
// IIRUSP of two unserviceable items waiting for the head's approval, so the RegSPI, the RSPI and the
// Disposals (IIRUSP) screen show data. S: the supply officer's API, people: the demo's custodian cards.
export function addSemiDemo({ S, data, people, at }) {
  const semi = data.finProperty.filter((p) => p.type === 'semi' && p.status === 'issued');
  const cabinets = semi.filter((p) => p.description.startsWith('Steel filing cabinet'));
  const projector = semi.find((p) => p.description.startsWith('LCD projector'));
  if (cabinets.length < 2 || !projector) return;
  // One cabinet comes back in good order and goes to the faculty room; the other and the projector are worn out.
  S.post(`/api/finance/property/${cabinets[1].id}/return`, { condition: 'Serviceable', reason: 'Registrar\'s records moved to the archive room', date: at(0.7) });
  // The second laser printer, in stock since its delivery, is issued now: charged to expense (the RSPI's entry).
  const printer = data.finProperty.find((p) => p.type === 'semi' && p.status === 'in-stock' && p.description.startsWith('Laser printer'));
  if (printer && people.juan) S.post(`/api/finance/property/${printer.id}/issue`, { custodianId: people.juan.id, office: 'CCS', location: 'Computing laboratory 2', date: at(0.98) });
  if (people.maria) S.post(`/api/finance/property/${cabinets[1].id}/issue`, { custodianId: people.maria.id, office: 'CCS', location: 'Faculty room', date: at(0.99) });
  S.post(`/api/finance/property/${cabinets[0].id}/return`, { condition: 'Unserviceable', reason: 'Rusted through; drawers jammed', date: at(0.88) });
  S.post(`/api/finance/property/${projector.id}/return`, { condition: 'Unserviceable', reason: 'Lamp and main board failed', date: at(0.9) });
  S.post('/api/finance/iirusps', {
    date: at(0.95), inspectedOn: at(0.94), inspectedBy: 'Engr. Paolo R. Sison, Inspection Committee', reason: 'Found unserviceable on inspection; repair not economical',
    items: [{ propertyId: cabinets[0].id, mode: 'destruction', remarks: 'Rusted through' }, { propertyId: projector.id, mode: 'sale-auction', appraised: 2500, remarks: 'Sell with other e-waste' }],
  });
  // A printer just came back broken: in the supply office, not yet on a report.
  const broken = data.finProperty.find((p) => p.type === 'semi' && p.status === 'issued' && p.description.startsWith('Laser printer') && p.custodianId === people.leo?.id);
  if (broken) S.post(`/api/finance/property/${broken.id}/return`, { condition: 'Unserviceable', reason: 'Fuser unit burnt', date: at(0.97) });
}

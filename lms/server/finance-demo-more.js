// More of the Finance demo (server/finance-demo.js calls these): what each office and each person
// has to look at and act on, made through Finance's own routes as the right officer, like the rest.
//  - addOfficesDemo, during the year: settled travel advances (two paid by LDDAP-ADA) with their
//    refunds on official receipts, trust receipts (bid securities, a scholarship grant) in fund 07,
//    two worn-out chairs disposed of on an approved IIRUSP, an obligation request left as a draft and
//    one cancelled, and the requesting offices' purchase requests at each stage (an RFQ out for
//    quotations, one being drafted, one cancelled for want of quotations, a request still a draft).
//  - addThisMonthDemo, this month (after the cash reports are certified, so they stay as signed): the
//    dean's travel advance (an MDS check), the payroll accountant's advance for the job order
//    workers' payroll, the internet bill paid by LDDAP-ADA (taxes withheld this month, to remit by
//    the 10th of next month), a voucher cancelled and one the cashier is still drafting, and the
//    offices' requisitions issued this month.
// Every record lands in an array finance-demo.js marks demo: true (FIN_ARRAYS); the people's cards
// and property are made there.

// A date inside the demo's window: never before `start`, never after `end`.
const clamp = (d, start, end) => [[d, start].sort().at(-1), end].sort()[0];

export function addOfficesDemo(env) {
  const { data, A, B, C, S, H, as, card, people, al, sp, at, end, today, Y, addDays, planned, s } = env;
  const userOf = (k) => (people[k] && data.users.find((u) => u.id === people[k].userId)) || null;
  const bank01 = s.bankAccounts.find((b) => b.fund === '01').id;
  const bank07 = s.bankAccounts.find((b) => b.fund === '07')?.id;
  let check = env.nextCheck();

  // ----- Travel advances, liquidated: the refund of what was not spent comes back on an O.R. -----
  // [person, office, allotment, purpose, amount, spent, granted (0..1 of the window), liquidated, mode, Box A, what the advance is for]
  const trips = [
    ['maria', 'CCS', al.he, 'Travel to Legazpi City: regional research congress', 9800, 8650, 0.4, 0.47, 'check', { name: 'Dr. Elena Cruz', title: 'Dean, College of Computing Studies' }, 'regional research congress, Legazpi City'],
    ['rosa', 'REG', al.he, 'Travel to Manila: CHED orientation of registrars on the new admission rules', 12000, 11240, 0.45, 0.52, 'check', { name: 'Ms. Rosa Villanueva', title: 'Registrar III' }, 'CHED orientation of registrars, Manila'],
    ['edgar', 'ADM', al.ga, 'Travel to Manila: PhilGEPS training on the new procurement law (RA 12009)', 14000, 13050, 0.5, 0.57, 'ada', { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' }, 'PhilGEPS training on RA 12009, Manila'],
    ['josefina', 'ADM', al.ga, 'Travel to Legazpi City: Civil Service Commission regional HR conference', 9000, 8400, 0.5, 0.58, 'ada', { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' }, 'Civil Service Commission regional HR conference, Legazpi City'],
    ['nestor', 'ADM', al.ga, 'Travel to Manila with the service vehicle: fuel, tolls and parking', 8000, 7355, 0.6, 0.63, 'check', { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' }, 'trip to Manila with the service vehicle (fuel, tolls and parking)'],
  ].filter(([k]) => people[k]);
  const ada = [];
  const liq = new Map();
  for (const [k, office, allotment, purpose, amount, spent, g, l, mode, boxA, what] of trips) {
    const who = people[k];
    const day = at(g);
    const ors = B.post('/api/finance/obligations', { fund: '01', payeeId: who.id, office, date: day, particulars: purpose, lines: [{ allotmentId: allotment.id, code: '50201010', amount }] });
    B.post(`/api/finance/obligations/${ors.id}/obligate`, { date: day });
    const dv = C.post('/api/finance/dvs', { fund: '01', payeeId: who.id, orsId: ors.id, kind: 'advance', advanceType: 'travel', gross: amount, mode, office, date: day, particulars: `Cash advance for travel: ${what}`, submit: true, boxA });
    A.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: env.papers, date: day });
    H.post(`/api/finance/dvs/${dv.id}/approve`, { date: day });
    if (mode === 'ada') ada.push(dv);
    else {
      C.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: String(check++), date: day });
      C.post(`/api/finance/dvs/${dv.id}/receipt`, { receivedBy: who.name, date: day }); // the check was released (Box E)
    }
    if (mode === 'ada' && ada.length === trips.filter((t) => t[8] === 'ada').length) C.post('/api/finance/lddaps', { dvIds: ada.map((d) => d.id), date: day });
    liq.set(k, { dv, date: at(l), spent, refund: amount - spent });
  }
  // The refunds, in the order of their dates (receipts are issued in the order of their numbers),
  // each reported and deposited with the Bureau of the Treasury the next day.
  for (const [k] of trips.slice().sort((x, y) => x[7] - y[7])) {
    const { dv, date, spent, refund } = liq.get(k);
    const or = C.post('/api/finance/receipts', { fund: '01', date, payorName: people[k].name, payorCardId: people[k].id, lines: [{ code: dv.debits[0].code, amount: refund, description: 'Refund of unused cash advance for travel' }] });
    A.post('/api/finance/liquidations', { dvId: dv.id, date, receiptId: or.id, lines: [{ code: '50201010', amount: spent, particulars: 'Transportation, lodging and daily allowance per the itinerary and certificate of travel completed' }] });
    const rcd = C.post('/api/finance/rcds', { fund: '01', date });
    C.post(`/api/finance/rcds/${rcd.id}/deposit`, { bankId: bank01, date: addDays(date, 1) > end ? end : addDays(date, 1), slipNo: `BTr-OR-${String(118 + trips.findIndex((t) => t[0] === k)).padStart(4, '0')}` });
  }

  // ----- Trust receipts (fund 07): bid securities for the security services contract, a scholarship grant -----
  if (bank07) {
    C.post('/api/finance/booklets', { form: '51', from: 9910001, to: 9910050, fund: '07', collectorId: env.cashierId, date: at(0) });
    const trust = (date, payorName, code, amount, description, mode = 'check', checkNo = '') => C.post('/api/finance/receipts', { fund: '07', date, payorName, lines: [{ code, amount, description }], mode, checkNo, bank: mode === 'check' ? 'LANDBANK' : '' });
    const d1 = at(0.33);
    trust(d1, 'Bicol Guardians Security Agency, Inc.', '20401040', 25920, 'Bid security (2% of the ABC): security services for the campus', 'check', '0004417');
    trust(d1, 'Sentinel Watch Security Services', '20401040', 25920, 'Bid security (2% of the ABC): security services for the campus', 'check', '1182035');
    const r1 = C.post('/api/finance/rcds', { fund: '07', date: d1 });
    C.post(`/api/finance/rcds/${r1.id}/deposit`, { bankId: bank07, date: addDays(d1, 1), slipNo: 'DS-T-20117' });
    const d2 = at(0.54);
    trust(d2, 'Pili Rural Bank Foundation, Inc.', '20401010', 150000, 'Scholarship grant for 10 students, first semester (stipends held in trust)', 'check', '0098812');
    const r2 = C.post('/api/finance/rcds', { fund: '07', date: d2 });
    C.post(`/api/finance/rcds/${r2.id}/deposit`, { bankId: bank07, date: addDays(d2, 1), slipNo: 'DS-T-20164' });
  }

  // ----- Two worn-out office chairs: returned, reported on an IIRUSP and approved (disposed of) -----
  const chairs = data.finProperty.filter((p) => p.type === 'semi' && p.status === 'issued' && p.description.startsWith('Office chair, high-back'));
  if (chairs.length === 2) {
    for (const c of chairs) S.post(`/api/finance/property/${c.id}/return`, { condition: 'Unserviceable', reason: 'Broken base and hydraulics; no parts', date: at(0.28) });
    const r = S.post('/api/finance/iirusps', { date: at(0.3), inspectedOn: at(0.29), inspectedBy: 'Engr. Paolo R. Sison, Inspection Committee', reason: 'Unserviceable from wear; repair not economical', items: chairs.map((c) => ({ propertyId: c.id, mode: 'destruction', remarks: 'Broken base' })) });
    H.post(`/api/finance/iirusps/${r.id}/approve`, { date: at(0.32) });
  }

  // ----- Obligation requests: one left as a draft, one cancelled -----
  B.post('/api/finance/obligations', { fund: '01', payeeId: sp.power.id, office: 'ADM', date: end, particulars: 'Electricity consumption for the month (estimate, to be completed when the billing comes)', lines: [{ allotmentId: al.ga.id, code: '50204020', amount: 98000 }], requestedBy: { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' } });
  const dropped = B.post('/api/finance/obligations', { fund: '01', payeeId: sp.lawyer.id, office: 'OP', date: at(0.7), particulars: 'Legal retainer, third and fourth months', lines: [{ allotmentId: al.ga.id, code: '50211010', amount: 50000 }], submit: true, requestedBy: { name: 'Dr. Alicia M. Bautista', title: 'University President' } });
  B.post(`/api/finance/obligations/${dropped.id}/cancel`, { reason: 'Not renewed: the retainer ended with the second month' });

  // ----- The offices' purchase requests, each at its stage -----
  // A submitted request takes its APP line references when submitted; a draft is given them here, as the office would.
  const appRefs = (u, office, lines) => {
    const plan = as(u).get(`/api/finance/ppmps/current?office=${office}&fy=${Y}`).items;
    return [...new Set(lines.map((l) => plan.find((x) => x.key === l.ppmpKey)?.appRef).filter(Boolean))].sort().join(', ') || `APP ${Y}`;
  };
  const pr = (u, office, fund, date, purpose, items, submit = true) => {
    const lines = planned(office, items);
    return as(u).post('/api/finance/prs', { office, fund, date, purpose, appRef: submit ? `APP ${Y}` : appRefs(u, office, lines), submit, requesterTitle: 'Head of office', items: lines });
  };
  const rfqBody = (prId, date, deadline) => ({ prId, date, deadline, deadlineTime: '17:00', mode: 'Small Value Procurement', place: 'Supply Office, Administration Building', deliveryTerm: 'Within 15 calendar days from receipt of the PO', paymentTerm: 'Upon complete delivery and acceptance', validity: '30 calendar days from the deadline' });
  const cool = card({ kind: 'supplier', name: 'CoolBreeze Refrigeration and Aircon Services', tin: '421-778-302-000', vat: 'nonvat', taxType: 'individual', nature: 'services', address: 'Concepcion Grande, Naga City', contact: 'Mr. Arnel Bañez' });
  const frost = card({ kind: 'supplier', name: 'Polar Aire Technical Services', tin: '433-019-655-000', vat: 'vat', taxType: 'corporation', nature: 'services', address: 'Diversion Road, Naga City', contact: 'Ms. Wilma Sarte' });
  const motor = card({ kind: 'supplier', name: 'Pili Auto Works and Parts', tin: '402-551-786-000', vat: 'nonvat', taxType: 'individual', nature: 'services', address: 'San Agustin, Pili, Camarines Sur', contact: 'Mr. Romy Cuya' });
  // The dean: the laboratories' air-conditioning repair, approved and out for quotations (the deadline is still ahead).
  const elena = userOf('elena');
  if (elena) {
    const d0 = clamp(addDays(today, -6), at(0.9), end);
    const p = pr(elena, 'CCS', '01', d0, 'Repair of the air-conditioning units of computing laboratories 1 and 2', [{ description: 'Repair of laboratory air-conditioning units', unit: 'lot', qty: 1, unitCost: 85000 }]);
    H.post(`/api/finance/prs/${p.id}/approve`);
    const r = S.post('/api/finance/rfqs', { ...rfqBody(p.id, clamp(addDays(today, -3), d0, end), addDays(today, 4)), deliveryTerm: 'Within 10 calendar days from receipt of the PO', posting: `PhilGEPS ref. ${String(Y).slice(2)}1211-5083` });
    S.post(`/api/finance/rfqs/${r.id}/issue`);
    S.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [cool.id, frost.id, sp.depot.id], date: r.date, how: 'By email' });
    S.post(`/api/finance/rfqs/${r.id}/quotes`, { supplierId: cool.id, date: clamp(addDays(today, -1), r.date, end), prices: [78500], ref: 'CB-2291' });
  }
  // HR: plaques and certificates for the loyalty awards, approved; the supply office is drafting the RFQ.
  const josefina = userOf('josefina');
  if (josefina) {
    const d0 = clamp(addDays(today, -4), at(0.9), end);
    const p = pr(josefina, 'ADM', '01', d0, 'Plaques and certificates for the loyalty and service awards', [{ description: 'Plaques and certificates for loyalty and service awards', unit: 'lot', qty: 1, unitCost: 24000 }]);
    H.post(`/api/finance/prs/${p.id}/approve`);
    S.post('/api/finance/rfqs', rfqBody(p.id, clamp(addDays(today, -1), d0, end), addDays(today, 10)));
  }
  // Administrative Services: the service vehicle's repair, canvassed, no quotation came: the RFQ is cancelled.
  const nestor = userOf('nestor');
  if (nestor) {
    const d0 = at(0.6);
    const p = pr(nestor, 'ADM', '01', d0, 'Repair of the service vehicle: brakes and suspension', [{ description: 'Repair and maintenance of the service vehicle', unit: 'lot', qty: 1, unitCost: 45000 }]);
    H.post(`/api/finance/prs/${p.id}/approve`);
    const r = S.post('/api/finance/rfqs', rfqBody(p.id, addDays(d0, 2), addDays(d0, 9)));
    S.post(`/api/finance/rfqs/${r.id}/issue`);
    S.post(`/api/finance/rfqs/${r.id}/sent`, { supplierIds: [motor.id], date: addDays(d0, 2), how: 'By hand' });
    S.post(`/api/finance/rfqs/${r.id}/cancel`, { reason: 'Failure of the canvass: no quotation by the deadline. To be canvassed again with more suppliers.' });
  }
  // The payroll accountant: accountable forms, still a draft.
  const benjamin = userOf('benjamin');
  if (benjamin) pr(benjamin, 'ACCT', '01', clamp(addDays(today, -2), at(0.9), end), 'Accountable forms for the accounting office: DV, ORS/BURS and JEV pads', [{ description: 'Accountable forms: DV, ORS/BURS and JEV pads', unit: 'pad', qty: 150, unitCost: 85 }], false);

  env.nextCheck(check);
}

export function addThisMonthDemo(env) {
  const { data, A, B, C, S, H, as, card, people, al, end, today, addDays, it, bank05 } = env;
  const userOf = (k) => (people[k] && data.users.find((u) => u.id === people[k].userId)) || null;
  const month = end.slice(0, 7);
  const lastMonthEnd = addDays(`${month}-01`, -1);
  const day = (dd) => clamp(`${month}-${dd}`, `${month}-01`, end); // a day of this month, not after the demo's last day
  const before = (dd) => [addDays(`${month}-01`, -dd), env.start].sort().at(-1); // a day late last month
  // The next MDS check: after every number used, the spoiled one's replacement included.
  const used = data.finDvs.flatMap((d) => [d.checkNo, ...(d.voided || []).map((v) => v.checkNo)]).map(Number).filter((n) => n >= env.nextCheck() - 1000);
  let check = Math.max(env.nextCheck(), ...used.map((n) => n + 1));
  // On the first day of a month (or early in the year) the demo's last day is in a month already certified on the
  // MDS account's cash reports: nothing is paid from it then.
  const mdsOpen = month === today.slice(0, 7);

  // ----- The dean's travel advance: obligated last month, paid this month by MDS check, to liquidate by month's end -----
  if (people.elena && mdsOpen) {
    const ors = B.post('/api/finance/obligations', { fund: '01', payeeId: people.elena.id, office: 'CCS', date: before(4), particulars: 'Travel to Manila: CHED technical panel meeting on the IT programs', lines: [{ allotmentId: al.he.id, code: '50201010', amount: 22400 }] });
    B.post(`/api/finance/obligations/${ors.id}/obligate`, { date: before(4) });
    const dv = C.post('/api/finance/dvs', { fund: '01', payeeId: people.elena.id, orsId: ors.id, kind: 'advance', advanceType: 'travel', gross: 22400, mode: 'check', office: 'CCS', date: before(3), particulars: 'Cash advance for travel: CHED technical panel meeting on the IT programs', submit: true, boxA: { name: 'Dr. Elena Cruz', title: 'Dean, College of Computing Studies' } });
    A.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: env.papers, date: before(2) });
    H.post(`/api/finance/dvs/${dv.id}/approve`, { date: before(2) });
    C.post(`/api/finance/dvs/${dv.id}/pay`, { checkNo: String(check++), date: day('01') });
    C.post(`/api/finance/dvs/${dv.id}/receipt`, { receivedBy: people.elena.name, date: day('01') });
  }

  // ----- Internet for last month: a voucher cancelled (wrong nature of payment), then paid by LDDAP-ADA -----
  if (mdsOpen) {
    const isp = card({ kind: 'supplier', name: 'Bicol FiberNet Services, Inc.', tin: '009-447-120-000', vat: 'vat', taxType: 'corporation', nature: 'services', address: 'Magsaysay Ave., Naga City', contact: 'Ms. Pia Ocampo', bankName: 'BPI', bankAccount: '2291-0457-63' });
    const label = new Date(`${lastMonthEnd.slice(0, 7)}-01T00:00:00`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
    const net = B.post('/api/finance/obligations', { fund: '01', payeeId: isp.id, office: 'CCS', date: before(2), particulars: `Internet subscription of the computing laboratories, ${label}`, lines: [{ allotmentId: al.he.id, code: '50205030', amount: 18500 }], requestedBy: { name: 'Dr. Elena Cruz', title: 'Dean, College of Computing Studies' } });
    B.post(`/api/finance/obligations/${net.id}/obligate`, { date: before(2) });
    const dvBody = (nature) => ({ fund: '01', payeeId: isp.id, orsId: net.id, gross: 18500, nature, mode: 'ada', office: 'CCS', date: day('02'), particulars: net.particulars, submit: true, boxA: { name: 'Dr. Elena Cruz', title: 'Dean, College of Computing Studies' } });
    const wrong = C.post('/api/finance/dvs', dvBody('goods'));
    C.post(`/api/finance/dvs/${wrong.id}/cancel`, { reason: 'Wrong nature of payment (goods): an internet subscription is a service. Prepared again.' });
    const dv = C.post('/api/finance/dvs', dvBody('services'));
    A.post(`/api/finance/dvs/${dv.id}/certify`, { docsComplete: true, missingReason: env.papers, date: day('03') });
    H.post(`/api/finance/dvs/${dv.id}/approve`, { date: day('03') });
    C.post('/api/finance/lddaps', { dvIds: [dv.id], date: day('04') });
  }

  // ----- The payroll accountant's advance for the job order workers' payroll (fund 05), liquidated within 5 days -----
  if (people.benjamin) {
    const paid = day('15');
    const burs = B.post('/api/finance/obligations', { fund: '05', payeeId: people.benjamin.id, office: 'ADM', date: addDays(paid, -1) < `${month}-01` ? paid : addDays(paid, -1), particulars: 'Payroll of 12 job order workers (utility and grounds), first half of the month', lines: [{ allotmentId: al.stf.id, code: '50212990', amount: 64800 }], requestedBy: { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' } });
    B.post(`/api/finance/obligations/${burs.id}/obligate`, { date: burs.date });
    const adv = C.post('/api/finance/dvs', { fund: '05', payeeId: people.benjamin.id, orsId: burs.id, kind: 'advance', advanceType: 'payroll', gross: 64800, mode: 'bank', bankId: bank05, office: 'ADM', date: burs.date, particulars: 'Cash advance for the payroll of 12 job order workers, first half of the month', submit: true, boxA: { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' } });
    A.post(`/api/finance/dvs/${adv.id}/certify`, { docsComplete: true, missingReason: env.papers, date: paid });
    H.post(`/api/finance/dvs/${adv.id}/approve`, { date: paid });
    C.post(`/api/finance/dvs/${adv.id}/pay`, { checkNo: '0518823', date: paid });
    C.post(`/api/finance/dvs/${adv.id}/receipt`, { receivedBy: people.benjamin.name, date: paid });
  }

  // ----- A voucher the cashier is still preparing (not yet submitted): the refund of the losing bidder's security (trust, fund 07) -----
  if (data.finReceipts.some((r) => r.fund === '07' && r.payorName.startsWith('Sentinel'))) {
    const sentinel = card({ kind: 'supplier', name: 'Sentinel Watch Security Services', tin: '440-218-907-000', vat: 'nonvat', taxType: 'individual', nature: 'services', address: 'Panganiban Drive, Naga City' });
    C.post('/api/finance/dvs', { fund: '07', payeeId: sentinel.id, gross: 25920, nature: 'none', mode: 'bank', bankId: env.s.bankAccounts.find((b) => b.fund === '07')?.id, office: 'ADM', date: day('16'), particulars: 'Refund of bid security: not awarded the security services contract', debits: [{ code: '20401040', amount: 25920 }], boxA: { name: 'Mr. Ronaldo Pascual', title: 'Chief Administrative Officer' } });
  }

  // ----- The offices' requisitions this month, issued (this month's RSMI) -----
  const ris = (k, office, purpose, lines, dd) => {
    const u = userOf(k);
    if (!u) return;
    const r = as(u).post('/api/finance/ris', { office, purpose, date: day(dd), items: lines.map(([i, qty]) => ({ itemId: i.id, qty })) });
    S.post(`/api/finance/ris/${r.id}/issue`, { date: day(dd) });
  };
  ris('elena', 'CCS', 'Dean\'s office: final examinations and grade sheets', [[it.legal, 3], [it.ink, 2]], '03');
  ris('josefina', 'ADM', 'HRMO: service records and 201 files', [[it.legal, 5], [it.pen, 1]], '07');
  ris('benjamin', 'ACCT', 'Payroll: payslips and remittance lists', [[it.legal, 2], [it.pen, 1]], '09');

  env.nextCheck(check);
}

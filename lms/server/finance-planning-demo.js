// Demo data for procurement planning (server/finance-planning.js), made through Finance's own
// routes as the right people, like the rest of the Finance demo (server/finance-demo.js calls
// these): this year's CSE price list, the offices' PPMPs in their versions, the APP consolidated
// from them, and a budget realignment. Every person and price here is made up.

// Before the demo's purchases: the plans they are made from.
// Y: the fiscal year; S, H: the supply officer and the head (as(user) clients); users: a user of each office; it: the stock items;
// start, amended: the days the first plans and the amendment were approved.
export function addPlanningDemo({ Y, S, H, as, users, sup, it, data, start, amended }) {
  const had = new Set([...data.finPpmps, ...data.finApps].map((x) => x.id)); // (a school's own plans are left alone)
  // ----- CSE price list (as loaded from the yearly list of common-use supplies and equipment) -----
  const cse = [
    ['13111203-CF-P01', 'Paper, multicopy, A4, 80gsm', 'ream', 245], ['13111203-CF-P02', 'Paper, multicopy, legal, 80gsm', 'ream', 265],
    ['44121706-BP-B01', 'Ballpen, black, 0.5mm, 12s', 'box', 180], ['44103105-IN-B01', 'Ink, printer, black, 70ml', 'bottle', 395],
    ['44122011-FO-L01', 'Folder, long, kraft, 100s', 'pack', 120], ['44103103-TO-L01', 'Toner cartridge, laser printer', 'piece', 3900],
    ['44121615-ST-S01', 'Stapler, standard, with staple remover', 'piece', 215], ['31201610-GL-J01', 'Glue, all purpose, 200g', 'jar', 68],
    ['44121708-MP-B01', 'Marker, permanent, black', 'piece', 22], ['44121708-MW-B01', 'Marker, whiteboard, black', 'piece', 28],
    ['14111525-EN-D01', 'Envelope, documentary, long, 500s', 'box', 760], ['44111515-MF-B01', 'File box, magazine type', 'piece', 96],
    ['12191601-AL-E01', 'Alcohol, ethyl, 70%, 500ml', 'bottle', 78], ['47131812-TR-B01', 'Trash bag, black, XL, 10s', 'pack', 142],
    ['43211507-DT-C01', 'Desktop computer, Core i5, 8GB RAM', 'unit', 42500], ['45121517-DC-P01', 'Document camera, portable', 'unit', 16800],
  ];
  S.post('/api/finance/price-list/import', { fy: Y, source: `Price list of common-use supplies and equipment, January ${Y}`, csv: ['Item code,Description,Unit,Price', ...cse.map(([c, d, u, p]) => `${c},"${d}",${u},${p}`)].join('\n') });
  S.post('/api/finance/price-list/copy', { from: Y, to: Y + 1 }); // next year's list is started, to be updated when the new prices come

  // ----- PPMPs -----
  const M = 'Small Value Procurement';
  const L = (description, unit, qty, unitCost, code, quarter, extra = {}) => ({ description, unit, qty, unitCost, code, quarter, mode: M, fund: '01', ...extra });
  const stock = (i, qty, unitCost, quarter, cseCode, extra = {}) => L(i.description, i.unit, qty, unitCost, { 10404010: '50203010', 10404090: '50203100', 10404060: '50203070' }[i.code] || '50203990', quarter, { cseCode, ...extra });
  const post = (office, body) => as(users[office] || sup).post('/api/finance/ppmps', { office, fy: Y, submit: true, preparerTitle: 'Head of office', ...body });
  const approved = (office, body) => H.post(`/api/finance/ppmps/${post(office, body).id}/approve`);
  // College of Computing Studies: Indicative (with the budget proposal), Final (after the budget was approved),
  // then Amended (two printers for the new laboratory).
  const ccs = [
    stock(it.paper, 600, 245, 1, '13111203-CF-P01'), stock(it.legal, 240, 265, 1, '13111203-CF-P02'), stock(it.pen, 80, 180, 1, '44121706-BP-B01'),
    stock(it.ink, 120, 395, 1, '44103105-IN-B01'), stock(it.folder, 100, 120, 1, '44122011-FO-L01'),
    L('Laptop computer, Core i7, 16GB RAM, 512GB SSD', 'unit', 3, 60000, '10605030', 2, { mode: 'Small Value Procurement' }),
    L('Internet subscription, computing laboratories', 'month', 12, 18500, '50205030', 1, { mode: 'Direct Contracting' }),
    L('Repair of laboratory air-conditioning units', 'lot', 1, 85000, '50213050', 3),
  ];
  const c1 = approved('CCS', { type: 'indicative', items: ccs.slice(0, 7).map((x) => (x.description.startsWith('Laptop') ? { ...x, qty: 2 } : x)) });
  const keyed = (prev, items) => items.map((x) => ({ ...x, key: prev.items.find((p) => p.description === x.description)?.key }));
  const c2 = approved('CCS', { type: 'final', reason: `Budget approved (GAA ${Y}); one more laptop and the air-conditioning repair`, items: keyed(c1, ccs) });
  approved('CA', { type: 'final', items: [
    stock(it.fert, 150, 1650, 3, ''), stock(it.seeds, 60, 2400, 3, ''),
    L('Farm tools (shovels, rakes, sprayers)', 'lot', 1, 48000, '50203990', 2), L('Fuel for the farm tractor', 'liter', 1200, 68, '50203090', 1),
    L('Veterinary drugs and vaccines', 'lot', 2, 35000, '50203070', 2),
  ] });
  approved('REG', { type: 'final', items: [
    L('Security paper, A4, with dry seal watermark', 'ream', 60, 1450, '50203020', 4, { fund: '05' }), L('Toner cartridge, laser printer', 'piece', 18, 3900, '50203010', 4, { fund: '05', cseCode: '44103103-TO-L01' }),
    L('Diploma jackets', 'piece', 900, 185, '50203030', 1, { fund: '05' }), L('Records scanning and indexing service', 'lot', 1, 236300, '50211990', 2),
  ] });
  approved('ADM', { type: 'final', items: [
    L('Janitorial services, campus buildings', 'month', 12, 85000, '50212020', 1, { mode: 'Competitive Bidding' }), L('Security services', 'month', 12, 108000, '50212030', 1, { mode: 'Competitive Bidding' }),
    stock(it.paper, 300, 245, 1, '13111203-CF-P01'), L('Trash bag, black, XL, 10s', 'pack', 400, 142, '50203990', 1, { cseCode: '47131812-TR-B01' }),
    L('Repair and maintenance of the service vehicle', 'lot', 2, 45000, '50213060', 2),
    // The HR management office's lines, in Administrative Services' plan.
    // (Security services were planned lower to make room: the office's plan stays within the same total.)
    L('Plaques and certificates for loyalty and service awards', 'lot', 1, 24000, '50299990', 4), L('Training: values formation seminar for non-teaching staff', 'lot', 1, 120000, '50202010', 4),
  ] });
  // The Accounting Office's plan, prepared by its payroll accountant.
  approved('ACCT', { type: 'final', items: [
    stock(it.paper, 120, 245, 1, '13111203-CF-P01'), stock(it.folder, 40, 120, 1, '44122011-FO-L01'),
    L('Accountable forms: DV, ORS/BURS and JEV pads', 'pad', 300, 85, '50203020', 1), L('Accounting and payroll software, annual subscription', 'year', 1, 96000, '50299070', 1, { mode: 'Direct Contracting' }),
  ] });
  // ----- The APP: Final, consolidated from the Final PPMPs; then amended when CCS amended its PPMP -----
  H.post(`/api/finance/apps/${S.post('/api/finance/apps', { fy: Y, type: 'final', resolutionNo: `BAC Resolution No. 01, s. ${Y}` }).id}/approve`);
  const c3 = approved('CCS', { type: 'amended', reason: 'Two printers and the peripherals for the new computing laboratory', items: [...c2.items, L('Laser printer, monochrome, duplex', 'unit', 2, 18500, '50203210', 2),
    // canvassed on an RFQ (finance-rfq.js demo)
    L('Uninterruptible power supply (UPS), 650VA', 'unit', 10, 3200, '50203210', 2), L('Keyboard and mouse set, USB', 'set', 20, 850, '50203210', 2), L('USB flash drive, 64GB', 'piece', 30, 450, '50203210', 2)] });
  H.post(`/api/finance/apps/${S.post('/api/finance/apps', { fy: Y, type: 'amended', reason: 'College of Computing Studies amended its PPMP (printers and peripherals for the new laboratory)', resolutionNo: `BAC Resolution No. 07, s. ${Y}` }).id}/approve`);
  // Waiting for the head: the Library's first PPMP. A draft: the College of Business and Management's.
  post('LIB', { type: 'final', items: [
    L('Books, general references', 'lot', 1, 380000, '50203220', 2, { mode: 'Competitive Bidding' }), L('Subscription to online journals', 'year', 1, 240000, '50299070', 1, { mode: 'Direct Contracting' }),
    stock(it.paper, 60, 245, 1, '13111203-CF-P01'), L('Book shelves, steel, double-faced', 'unit', 6, 14500, '50203220', 3),
  ] });
  post('CBM', { type: 'final', submit: false, items: [stock(it.paper, 200, 245, 1, '13111203-CF-P01'), L('Whiteboard, 4 x 8 ft, with stand', 'unit', 6, 7800, '50203220', 2)] });
  // The plans were made before the year's purchases: the first round when the year opened, the amendment later.
  const stamp = (x, day) => {
    const at = new Date(`${day}T09:30:00`).toISOString();
    for (const k of ['createdAt', 'submittedAt', 'consolidatedAt']) if (x[k]) x[k] = at;
    if (x.approvedBy) x.approvedBy.at = at;
    if (x.supersededAt) x.supersededAt = `${amended}T09:30:00.000Z`;
    // Its history, kept on the plan, follows the same days.
    for (const h of x.history || []) h.at = h.action.startsWith('Superseded') ? new Date(`${amended}T09:30:00`).toISOString() : at;
  };
  // Who else had a hand in a plan (they see it under PPMP): the HR management officer wrote the HRMO's lines of
  // Administrative Services' plan; the dean went over the College of Computing Studies' amendment with its preparer.
  const hand = (x, u) => {
    if (x && u) x.contributors = [...new Set([...(x.contributors || []), u.id])];
  };
  hand(data.finPpmps.find((x) => !had.has(x.id) && x.office === 'ADM' && x.status === 'approved'), users.HR);
  hand(data.finPpmps.find((x) => x.id === c3.id), users.DEAN);
  const late = (x) => x.id === c3.id || (x.type === 'amended' && x.lines) || ['LIB', 'CBM'].includes(x.office);
  for (const x of [...data.finPpmps, ...data.finApps].filter((d) => !had.has(d.id))) stamp(x, late(x) ? amended : start);
  // The lines of an office's current PPMP, for the demo's purchase requests: by description.
  const plans = { CCS: c3 };
  return {
    key(office, description) {
      plans[office] ||= as(sup).get(`/api/finance/ppmps/current?office=${office}&fy=${Y}`);
      return plans[office].items.find((i) => i.description === description)?.key || '';
    },
  };
}

// After the year's transactions: a realignment approved by the head, and one waiting for approval.
export function addRealignmentDemo({ Y, B, H, from, to, date }) {
  const give = B.get(`/api/finance/realignments?fy=${Y}`).allotments.find((a) => a.id === from.id)?.available || 0;
  if (give < 300000) return;
  // Two fund 01 allotments of different programs (PAPs): a modification the DBM approves first.
  const body = { level: 'allotment', fromId: from.id, toId: to.id, date };
  const dbm = (no) => ({ dbmApproval: { ref: `DBM Regional Office V, Modification Approval No. ${no}, s. ${Y}`, date } });
  const r = B.post('/api/finance/realignments', { ...body, ...dbm('21'), amount: 200000, reason: 'Internet subscription of the campus network moved to General Administration' });
  H.post(`/api/finance/realignments/${r.id}/approve`);
  B.post('/api/finance/realignments', { ...body, ...dbm('34'), amount: 80000, reason: 'Higher electricity cost of the administration building' });
}

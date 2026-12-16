// ATLAS Finance – Procurement planning (RA 12009: nothing is procured outside the plan).
// The price list of common-use supplies and equipment (CSE), one per year, kept by the supply
// office and loaded from a CSV file (PL-26). The Project Procurement Management Plan (PPMP), one
// per office and fiscal year, in versions: Indicative, Final, Amended, Supplemental (PL-22). An
// approved version is never edited: a change is a new version that supersedes it, so each office
// and year has exactly one current approved PPMP. The Annual Procurement Plan (APP) is consolidated
// from the offices' current approved PPMPs, never retyped, in the same version types (PL-24, PL-25);
// each APP line has a reference number that stays the same across versions.
// A purchase request takes its lines from its office's current approved PPMP (PL-28) and is
// refused, when submitted and when approved, if a line goes over what is left of that PPMP item
// (PL-119; owner decision 2026-12-12: block, with no warning mode and no switch). The way out is an
// approved PPMP amendment (and, once the year has an APP, the APP amendment that takes it in).
// Planning against the budget (PL-04): each office's PPMP beside its allocation and what it has
// obligated, and realignments recorded as documents with an approval, never as edits of an amount.
import { randomUUID } from 'node:crypto';
import { text } from './util.js';
import { userCan } from '../shared/roles.js';
import { parseCsv } from '../shared/csv.js';
import { decidersFor, EMPLOYEE_ROLES } from './notifications.js';
import { ALLOTMENT_CLASSES, PROCUREMENT_MODES, round2, sum, classOf, fundName } from '../shared/finance.js';

export const PLAN_TYPES = [
  { id: 'indicative', label: 'Indicative' }, { id: 'final', label: 'Final' },
  { id: 'amended', label: 'Amended' }, { id: 'supplemental', label: 'Supplemental' },
];
const TYPE_LABEL = Object.fromEntries(PLAN_TYPES.map((t) => [t.id, t.label]));
const QUARTERS = [1, 2, 3, 4];
const MAX_ITEMS = 500; // lines in one PPMP
const MAX_CSV = 600_000; // characters in an uploaded price list
const MAX_PRICE_ROWS = 5000;
const PLAN_CLASSES = ['MOOE', 'CO']; // what is procured: operating expenses and capital outlay
// Quantities are kept to 4 decimals (e.g. 0.0625 kg) and added up in whole ten-thousandths, so the sum of
// fractional lines is exact and a request never passes the plan by a rounding. Amounts stay in centavos.
const QTY_DECIMALS = 4;
const QTY_SCALE = 10 ** QTY_DECIMALS;
export const qtyUnits = (q) => Math.round(Number(q) * QTY_SCALE); // a quantity in whole ten-thousandths
const units = qtyUnits;
const exactQty = (q) => {
  const x = Number(q) * QTY_SCALE;
  return Math.abs(x - Math.round(x)) <= Math.max(1e-6, Math.abs(x) * 1e-12);
};

// ----- Realignments: who may authorize them (one table; the first rule that fits a realignment applies) -----
// To be confirmed each year against the current DBM National Budget Circular on budget execution (the release
// of funds and the modification of allotments, including whether a Modification Advice Form goes to the DBM)
// and, for the school's income and trust funds, the Board's own rules on its budget.
// Fund 01 holds the appropriations made by law (the GAA, automatic and supplemental appropriations); the other
// fund clusters are the school's internally generated income and trust funds, whose budget the Board approves.
export const madeByLaw = (line) => line.fund === '01' || /^(GAA|Automatic|Supplemental)/.test(line.kind || '');
const crossesClassOrPap = (from, to) => from.cls !== to.cls || from.pap !== to.pap || from.cls === 'PS' || to.cls === 'PS';
export const REALIGNMENT_RULES = [
  {
    id: 'law', label: 'Not allowed: an appropriation made by law', when: 'Appropriations of fund 01 (GAA)',
    test: ({ level, from, to }) => level === 'appropriation' && (madeByLaw(from) || madeByLaw(to)),
    refuse: 'An appropriation of fund 01 (the GAA) is made by Congress and is not realigned by the school (1987 Constitution, Art. VI, Sec. 25). Realign the allotments released from it instead, with the DBM approval where one is needed.',
  },
  {
    id: 'bor', label: 'Approved by the Board of Regents', when: 'Income and trust funds (every fund cluster but 01)',
    test: ({ from }) => !madeByLaw(from), needs: 'bor',
    why: 'The budget of the school\'s income and trust funds is the Board\'s: a realignment of it needs a Board of Regents resolution.',
  },
  {
    id: 'dbm', label: 'Modification approved by the DBM', when: 'Fund 01 allotments of another class or PAP, or involving Personnel Services',
    test: ({ from, to }) => crossesClassOrPap(from, to), needs: 'dbm',
    why: 'Moving an allotment of fund 01 to another allotment class or program/activity/project, or into or out of Personnel Services, needs the DBM\'s approval.',
  },
  { id: 'agency', label: 'Within one class and PAP: the school\'s own authority', when: 'Fund 01 allotments of the same class and PAP (not Personnel Services)', test: () => true },
];

export function registerPlanningRoutes(route, fx) {
  const { data, save, fail, iso } = fx;
  const D = () => data();
  const S = () => fx.S();
  const mayRequest = (u) => u.role !== 'student' && u.role !== 'guardian';
  const employee = (u) => (mayRequest(u) ? u : fail('Procurement planning is for the school\'s offices.', 403));
  const peso = (v) => `₱${Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const qtyText = (n) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 4 });
  const year = (v, label = 'Fiscal year') => {
    const y = Number(v);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) fail(`${label} must be a year (e.g. ${fx.fy()}).`);
    return y;
  };
  const officeOf = (code) => fx.office(String(code || '')) || fail('Pick the office from the Finance offices list (Finance settings → Offices).');
  const officeName = (code) => fx.office(code)?.name || code;
  const tell = (to, user, entry) => fx.ctx.notify?.(to, { system: 'fmis', ...entry }, { actorId: user.id });
  const officers = (permission, exclude = []) => decidersFor(D(), permission, { exclude, roles: EMPLOYEE_ROLES });
  // The history of a PPMP, an APP or a realignment is kept on the document itself, because the Finance audit
  // log keeps only its newest entries. A document made before that starts from what the audit log still holds.
  const fromAudit = (kind, id) => D().finAudit.filter((a) => a.kind === kind && a.ref === id).map(({ at, by, action }) => ({ at, by, action }));
  const history = (kind, rec) => rec.history || fromAudit(kind, rec.id);
  const note = (rec, kind, by, action) => (rec.history ||= fromAudit(kind, rec.id)).push({ at: iso(), by, action });
  const logTo = (user, rec, kind, action) => {
    note(rec, kind, user?.name || 'System', action);
    fx.audit(user, action, { kind, ref: rec.id });
  };
  // The version types a new version may take, after the current approved one.
  const nextTypes = (current) => (!current ? ['indicative', 'final'] : current.type === 'indicative' ? ['final', 'amended', 'supplemental'] : ['amended', 'supplemental']);

  // ===== CSE price list (PL-26) =====
  const priceView = (p) => ({ ...p });
  const priceOf = (fy, code) => (code ? D().finPriceList.find((p) => p.fy === fy && p.code === code && p.active !== false) || null : null);
  function priceFields(body, existing) {
    const fy = existing ? existing.fy : year(body.fy ?? fx.fy(), 'Year');
    const code = text(body.code ?? existing?.code, 30).toUpperCase() || fail('Item code is required.');
    if (D().finPriceList.some((p) => p.fy === fy && p.code === code && p.id !== existing?.id)) fail(`Item code ${code} is already on the ${fy} price list.`);
    return {
      fy, code, description: text(body.description ?? existing?.description, 300) || fail('Description is required.'),
      unit: text(body.unit ?? existing?.unit, 20) || fail('Unit of measure is required.'),
      price: fx.money(body.price ?? existing?.price, 'Price'),
      active: body.active !== undefined ? Boolean(body.active) : existing?.active ?? true,
    };
  }
  route('GET', '/api/finance/price-list', 'finance', ({ user, query }) => {
    employee(user);
    const fy = query.fy ? year(query.fy, 'Year') : fx.fy();
    const q = String(query.q || '').toLowerCase().slice(0, 100);
    const all = D().finPriceList;
    const rows = all.filter((p) => p.fy === fy && (query.all || p.active !== false) && (!q || `${p.code} ${p.description}`.toLowerCase().includes(q)))
      .sort((a, b) => a.code.localeCompare(b.code)).map(priceView);
    return { fy, years: [...new Set([...all.map((p) => p.fy), fx.fy()])].sort((a, b) => b - a), rows, count: all.filter((p) => p.fy === fy).length };
  });
  route('POST', '/api/finance/price-list', 'finance:finance.procure', ({ user, body }) => {
    const p = { id: randomUUID(), ...priceFields(body), source: text(body.source, 120), createdAt: iso(), createdBy: user.name };
    D().finPriceList.push(p);
    fx.audit(user, `Added ${p.code} ${p.description} to the ${p.fy} CSE price list at ${peso(p.price)}`, { kind: 'price', ref: p.id });
    save();
    return priceView(p);
  });
  route('PUT', '/api/finance/price-list/:id', 'finance:finance.procure', ({ user, params, body }) => {
    const p = fx.byId(D().finPriceList, params.id) || fail('Price list item not found.', 404);
    const before = { price: p.price, active: p.active !== false };
    Object.assign(p, priceFields(body, p), { updatedAt: iso(), updatedBy: user.name });
    fx.audit(user, `Changed ${p.code} on the ${p.fy} CSE price list${before.price !== p.price ? `: ${peso(before.price)} to ${peso(p.price)}` : ''}${before.active !== p.active ? (p.active ? ' (in use again)' : ' (switched off)') : ''}`, { kind: 'price', ref: p.id });
    save();
    return priceView(p);
  });
  // Read an uploaded list: a header line naming the columns, then one item per line.
  const PRICE_COLUMNS = { code: ['item code', 'code', 'stock no', 'stock number', 'item no'], description: ['description', 'item', 'item description', 'item name'], unit: ['unit', 'unit of measure', 'uom'], price: ['price', 'unit price', 'unit cost', 'cost'] };
  function readPriceCsv(csv, fy) {
    const src = String(csv ?? '');
    if (!src.trim()) fail('Choose the CSV file of the price list.');
    if (src.length > MAX_CSV) fail('The file is too large (the limit is about 600 KB). Split it into two files.');
    const { rows, error } = parseCsv(src);
    if (error) fail(error);
    if (rows.length < 2) fail('The file needs a header line (Item code, Description, Unit, Price) and at least one item.');
    if (rows.length - 1 > MAX_PRICE_ROWS) fail(`The file has more than ${MAX_PRICE_ROWS.toLocaleString()} items. Split it into two files.`);
    const header = rows[0].map((h) => String(h).trim().toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim());
    const col = Object.fromEntries(Object.entries(PRICE_COLUMNS).map(([k, names]) => [k, header.findIndex((h) => names.includes(h))]));
    const missing = Object.entries(col).filter(([, i]) => i < 0).map(([k]) => ({ code: 'Item code', description: 'Description', unit: 'Unit', price: 'Price' })[k]);
    if (missing.length) fail(`The first line must name the columns. Not found: ${missing.join(', ')}.`);
    const have = new Map(D().finPriceList.filter((p) => p.fy === fy).map((p) => [p.code, p]));
    const seen = new Set();
    const good = [];
    const errors = [];
    rows.slice(1).forEach((r, i) => {
      const line = i + 2;
      const code = text(r[col.code], 30).toUpperCase();
      const description = text(r[col.description], 300);
      const unit = text(r[col.unit], 20);
      const price = round2(String(r[col.price] ?? '').replace(/[₱,\s]|php/gi, ''));
      const bad = !code ? 'no item code' : seen.has(code) ? `item code ${code} is in the file twice` : !description ? 'no description' : !unit ? 'no unit' : !(Number.isFinite(price) && price > 0 && price < 1e12) ? `the price "${text(r[col.price], 30)}" is not an amount more than zero` : '';
      if (bad) return errors.push({ line, code, message: bad });
      seen.add(code);
      const old = have.get(code);
      const action = !old ? 'add' : old.price !== price || old.description !== description || old.unit !== unit || old.active === false ? 'update' : 'same';
      return good.push({ line, code, description, unit, price, action, oldPrice: old?.price ?? null });
    });
    return { good, errors };
  }
  // dryRun: the preview (what would be added and changed, and the lines with errors). Otherwise the
  // good lines are loaded and the lines with errors are left out, as the preview said.
  route('POST', '/api/finance/price-list/import', 'finance:finance.procure', ({ user, body }) => {
    const fy = year(body.fy ?? fx.fy(), 'Year');
    const { good, errors } = readPriceCsv(body.csv, fy);
    const counts = { add: good.filter((g) => g.action === 'add').length, update: good.filter((g) => g.action === 'update').length, same: good.filter((g) => g.action === 'same').length, errors: errors.length };
    if (body.dryRun) return { fy, dryRun: true, counts, rows: good.slice(0, 300), errors: errors.slice(0, 300) };
    if (!counts.add && !counts.update) fail(errors.length ? 'No line of the file can be loaded. Fix the lines with errors and choose the file again.' : 'Every item in the file is already on the list at the same price.');
    const source = text(body.source, 120);
    for (const g of good) {
      if (g.action === 'same') continue;
      const old = D().finPriceList.find((p) => p.fy === fy && p.code === g.code);
      if (old) Object.assign(old, { description: g.description, unit: g.unit, price: g.price, active: true, source: source || old.source, updatedAt: iso(), updatedBy: user.name });
      else D().finPriceList.push({ id: randomUUID(), fy, code: g.code, description: g.description, unit: g.unit, price: g.price, active: true, source, createdAt: iso(), createdBy: user.name });
    }
    fx.audit(user, `Loaded the ${fy} CSE price list from a file${source ? ` (${source})` : ''}: ${counts.add} added, ${counts.update} changed${errors.length ? `, ${errors.length} line${errors.length === 1 ? '' : 's'} with errors left out` : ''}`, { kind: 'price' });
    save();
    return { fy, dryRun: false, counts, errors: errors.slice(0, 300) };
  });
  // A new year starts from last year's list; the prices are then updated (by file or one by one).
  route('POST', '/api/finance/price-list/copy', 'finance:finance.procure', ({ user, body }) => {
    const from = year(body.from, 'The year to copy from');
    const to = year(body.to, 'The new year');
    if (from === to) fail('Pick two different years.');
    if (D().finPriceList.some((p) => p.fy === to)) fail(`The ${to} price list already has items. Update it by file or one by one.`);
    const src = D().finPriceList.filter((p) => p.fy === from && p.active !== false);
    if (!src.length) fail(`The ${from} price list has no items.`);
    for (const p of src) D().finPriceList.push({ id: randomUUID(), fy: to, code: p.code, description: p.description, unit: p.unit, price: p.price, active: true, source: `Copied from ${from}`, createdAt: iso(), createdBy: user.name });
    fx.audit(user, `Started the ${to} CSE price list from ${from}: ${src.length} items`, { kind: 'price' });
    save();
    return { fy: to, count: src.length };
  });

  // ===== PPMP (PL-22) =====
  const ppmpsOf = (office, fy) => D().finPpmps.filter((p) => p.office === office && p.fy === fy);
  const currentPpmp = (office, fy) => D().finPpmps.find((p) => p.office === office && p.fy === fy && p.status === 'approved') || null;
  const openPpmp = (office, fy) => D().finPpmps.find((p) => p.office === office && p.fy === fy && ['draft', 'submitted'].includes(p.status)) || null;
  const prYear = (p) => Number(String(p.date).slice(0, 4));
  const COUNTED = ['submitted', 'approved', 'ordered']; // purchase requests that hold a part of the plan
  // What purchase requests already take from one PPMP item (a cancelled request gives it back; a draft holds nothing),
  // and, unless prsOnly, the purchase orders made without a request that cite its APP line (their amount: a PO
  // without a PR has no line quantities of the plan).
  function usedOf(office, fy, key, exceptPrId, { prsOnly = false } = {}) {
    let qty = 0; // in ten-thousandths of the unit
    let amount = 0;
    for (const p of D().finPrs) {
      if (p.office !== office || p.id === exceptPrId || !COUNTED.includes(p.status) || prYear(p) !== fy) continue;
      for (const l of p.items) if (l.ppmpKey === key) (qty += units(l.qty)), (amount = round2(amount + l.amount));
    }
    const ref = prsOnly ? '' : appLine(planApp(fy), office, key)?.ref;
    if (ref) for (const o of D().finPos) if (!o.prId && o.status !== 'cancelled' && prYear(o) === fy && o.appRef === ref) amount = round2(amount + o.total);
    return { qty: qty / QTY_SCALE, units: qty, amount };
  }
  // The year's approved APP that purchases are made under (an indicative APP is a forecast, not yet the plan).
  const currentApp = (fy) => D().finApps.find((a) => a.fy === fy && a.status === 'approved') || null;
  const planApp = (fy) => {
    const a = currentApp(fy);
    return a && a.type !== 'indicative' ? a : null;
  };
  const appLine = (app, office, key) => app?.lines.find((l) => l.office === office && l.key === key) || null;
  // What is left of a PPMP item: the plan (the lesser of the PPMP and the APP line, once the year has an APP) less what is used.
  function balanceOf(ppmp, item, exceptPrId) {
    const app = planApp(ppmp.fy);
    const line = appLine(app, ppmp.office, item.key);
    const planned = app ? { qty: line ? Math.min(item.qty, line.qty) : 0, amount: line ? Math.min(item.amount, line.amount) : 0 } : { qty: item.qty, amount: item.amount };
    const used = usedOf(ppmp.office, ppmp.fy, item.key, exceptPrId);
    const leftUnits = units(planned.qty) - used.units;
    return { usedQty: used.qty, usedAmount: used.amount, leftQty: leftUnits / QTY_SCALE, leftUnits, leftAmount: round2(planned.amount - used.amount), appRef: line?.ref || '', inApp: app ? Boolean(line) : null };
  }

  function ppmpItems(list, { fy, keep = [] }) {
    const rows = Array.isArray(list) ? list : [];
    if (rows.length > MAX_ITEMS) fail(`A PPMP holds up to ${MAX_ITEMS} lines.`);
    const known = new Set(keep.map((i) => i.key));
    const taken = new Set();
    return rows.map((l) => {
      const description = text(l.description, 300) || fail('Each line needs a description.');
      const qty = Number(l.qty);
      if (!(qty > 0) || qty >= 1e9) fail(`${description}: give the quantity.`);
      if (!exactQty(qty)) fail(`${description}: give the quantity with at most ${QTY_DECIMALS} decimals.`);
      const cseCode = text(l.cseCode, 30).toUpperCase();
      const cse = priceOf(fy, cseCode);
      const unitCost = fx.money(l.unitCost === '' || l.unitCost == null ? cse?.price : l.unitCost, `${description}: the estimated unit cost`);
      const code = String(l.code || '');
      const account = D().finAccounts.find((a) => a.code === code);
      if (!account || !PLAN_CLASSES.includes(classOf(code))) fail(`${description}: pick the object code (an MOOE expense account or a capital outlay account).`);
      if (!account.active) fail(`${description}: account ${account.code} ${account.title} is switched off.`);
      const quarter = QUARTERS.includes(Number(l.quarter)) ? Number(l.quarter) : fail(`${description}: pick the quarter it is to be bought in.`);
      // A line keeps its key from version to version, so purchase requests still point at it after an amendment.
      let key = String(l.key || '');
      if (!known.has(key) || taken.has(key)) key = randomUUID().slice(0, 8);
      taken.add(key);
      return {
        key, cseCode: cse ? cseCode : '', description, unit: text(l.unit, 20) || cse?.unit || 'unit', qty, unitCost, amount: round2(qty * unitCost),
        mode: PROCUREMENT_MODES.includes(l.mode) ? l.mode : fail(`${description}: pick the mode of procurement${l.mode ? ` ("${text(l.mode, 60)}" is not one of the modes)` : ''}.`), quarter, fund: fx.fund(String(l.fund || S().funds[0])), code,
      };
    });
  }
  // What changed from the version this one supersedes.
  function diffItems(before = [], after = []) {
    const old = new Map(before.map((i) => [i.key, i]));
    const now = new Map(after.map((i) => [i.key, i]));
    const FIELDS = ['description', 'unit', 'qty', 'unitCost', 'mode', 'quarter', 'fund', 'code'];
    return {
      added: after.filter((i) => !old.has(i.key)).map((i) => ({ key: i.key, description: i.description, amount: i.amount })),
      removed: before.filter((i) => !now.has(i.key)).map((i) => ({ key: i.key, description: i.description, amount: i.amount })),
      changed: after.filter((i) => old.has(i.key) && FIELDS.some((f) => old.get(i.key)[f] !== i[f])).map((i) => ({ key: i.key, description: i.description, from: old.get(i.key).amount, to: i.amount, fields: FIELDS.filter((f) => old.get(i.key)[f] !== i[f]) })),
    };
  }
  // Rules a version must pass to be submitted and to be approved.
  function checkPpmp(p) {
    if (!p.items.length) fail('Add at least one line to the PPMP.');
    const cur = currentPpmp(p.office, p.fy);
    if (!nextTypes(cur).includes(p.type)) {
      fail(cur ? `${officeName(p.office)} already has an approved ${TYPE_LABEL[cur.type]} PPMP for ${p.fy}: the next version is ${nextTypes(cur).map((t) => TYPE_LABEL[t]).join(' or ')}.` : `The first PPMP of an office for a year is Indicative or Final.`);
    }
    if (cur && !p.reason) fail('Say why the PPMP is changed (the reason for the amendment).');
    const now = new Map(p.items.map((i) => [i.key, i]));
    if (cur) {
      // A supplemental PPMP only adds: no line of the current plan is removed or made smaller.
      if (p.type === 'supplemental') {
        for (const i of cur.items) {
          const n = now.get(i.key);
          if (!n || n.qty < i.qty || n.amount < i.amount) fail(`${i.description}: a Supplemental PPMP only adds lines or raises them. To remove or lower a line, make it an Amended PPMP.`);
        }
      }
      // Nothing already requested may fall outside the new version.
      for (const i of cur.items) {
        const used = usedOf(p.office, p.fy, i.key);
        if (!used.qty && !used.amount) continue;
        const n = now.get(i.key);
        if (!n) fail(`${i.description}: purchase requests already use this line (${qtyText(used.qty)} ${i.unit}, ${peso(used.amount)}). It cannot be removed.`);
        if (units(n.qty) < used.units || n.amount < used.amount) fail(`${n.description}: purchase requests already use ${qtyText(used.qty)} ${n.unit} (${peso(used.amount)}) of this line. It cannot go below that.`);
      }
    }
  }
  const ppmpNo = (p) => `PPMP-${p.fy}-${p.office}-v${p.version}`;
  function ppmpView(p, { detail = false, user = null } = {}) {
    const out = { ...p, no: ppmpNo(p), officeName: officeName(p.office), typeLabel: TYPE_LABEL[p.type], current: p.status === 'approved', lines: p.items.length };
    if (!detail) {
      delete out.items;
      delete out.history;
      return out;
    }
    const prev = p.supersedes ? fx.byId(D().finPpmps, p.supersedes) : null;
    out.items = p.items.map((i) => ({ ...i, accountTitle: fx.accountTitle(i.code), cls: classOf(i.code), ...(p.status === 'approved' ? balanceOf(p, i) : {}) }));
    out.supersedesNo = prev ? ppmpNo(prev) : '';
    out.changes = prev ? diffItems(prev.items, p.items) : null;
    out.previousTotal = prev ? prev.total : null;
    out.versions = ppmpsOf(p.office, p.fy).filter((v) => !user || maySee(user, v)).sort((a, b) => b.version - a.version).map((v) => ({ id: v.id, no: ppmpNo(v), version: v.version, type: v.type, typeLabel: TYPE_LABEL[v.type], status: v.status, total: v.total, lines: v.items.length, reason: v.reason || '', preparedBy: v.preparedBy?.name || '', approvedBy: v.approvedBy?.name || '', approvedAt: v.approvedBy?.at || '' }));
    out.history = history('ppmp', p);
    out.head = fx.office(p.office)?.head || '';
    const app = currentApp(p.fy);
    out.app = app ? { id: app.id, no: appNo(app), type: app.type, typeLabel: TYPE_LABEL[app.type], includes: app.ppmps.some((x) => x.ppmpId === p.id) } : null;
    return out;
  }
  // Everyone who had a hand in a version: who prepared it, changed it, or submitted it (kept even when the
  // supply office takes over a returned draft). None of them approves it.
  const contributorsOf = (p) => new Set([p.preparedBy?.userId, p.submittedBy?.userId, ...(p.contributors || [])].filter(Boolean));
  const contributed = (p, user) => {
    p.contributors = [...new Set([...(p.contributors || []), user.id])];
  };
  // The finance offices see every office's plans; any other employee sees the plans they had a hand in
  // (and makes a purchase request from an office's current plan through /ppmps/current, which lists only
  // what a request needs).
  const maySee = (u, p) => userCan(u, 'finance.view') || contributorsOf(p).has(u.id);
  const mayEdit = (u, p) => p.preparedBy?.userId === u.id || userCan(u, 'finance.procure');

  route('GET', '/api/finance/ppmps', 'finance', ({ user, query }) => {
    employee(user);
    const fy = query.fy ? year(query.fy) : null;
    return D().finPpmps.filter((p) => maySee(user, p) && (!fy || p.fy === fy) && (!query.office || p.office === query.office) && (!query.status || (query.status === 'current' ? p.status === 'approved' : p.status === query.status)))
      .sort((a, b) => b.fy - a.fy || a.office.localeCompare(b.office) || b.version - a.version).map((p) => ppmpView(p));
  });
  route('GET', '/api/finance/ppmps/options', 'finance', ({ user }) => {
    employee(user);
    return { types: PLAN_TYPES, modes: PROCUREMENT_MODES, quarters: QUARTERS, funds: S().funds, objectCodes: D().finAccounts.filter((a) => a.active && PLAN_CLASSES.includes(classOf(a.code))).map((a) => ({ code: a.code, title: a.title, cls: classOf(a.code) })) };
  });
  // The lines a purchase request can be made from: the office's current approved PPMP, with what is left of each.
  route('GET', '/api/finance/ppmps/current', 'finance', ({ user, query }) => {
    employee(user);
    const office = String(query.office || '');
    const fy = query.fy ? year(query.fy) : fx.fy();
    const p = office && fx.office(office) ? currentPpmp(office, fy) : null;
    const app = planApp(fy);
    const open = office ? openPpmp(office, fy) : null;
    return {
      office, officeName: officeName(office), fy, app: app ? { id: app.id, no: appNo(app) } : null,
      ppmp: p ? { id: p.id, no: ppmpNo(p), type: p.type, typeLabel: TYPE_LABEL[p.type], version: p.version } : null,
      usable: Boolean(p && p.type !== 'indicative'),
      open: open ? { id: open.id, no: ppmpNo(open), status: open.status } : null,
      items: p ? p.items.map((i) => ({ ...i, accountTitle: fx.accountTitle(i.code), price: priceOf(fy, i.cseCode)?.price ?? i.unitCost, ...balanceOf(p, i) })) : [],
    };
  });
  route('GET', '/api/finance/ppmps/:id', 'finance', ({ user, params }) => {
    employee(user);
    const p = fx.byId(D().finPpmps, params.id);
    if (!p || !maySee(user, p)) fail('PPMP not found.', 404);
    return ppmpView(p, { detail: true, user });
  });
  // A new version: the first plan of the office for the year, or one that will supersede the current approved plan
  // (it starts as a copy of it, with the same line keys).
  route('POST', '/api/finance/ppmps', 'finance', ({ user, body }) => {
    employee(user);
    const office = officeOf(body.office).code;
    const fy = year(body.fy ?? fx.fy());
    const open = openPpmp(office, fy);
    if (open) fail(`${officeName(office)} already has a PPMP for ${fy} that is ${open.status === 'draft' ? 'a draft' : 'waiting for approval'} (${ppmpNo(open)}). Finish or cancel it first.`);
    const cur = currentPpmp(office, fy);
    const allowed = nextTypes(cur);
    const type = allowed.includes(body.type) ? body.type : body.type ? fail(`The next version of this PPMP is ${allowed.map((t) => TYPE_LABEL[t]).join(' or ')}.`) : allowed[0];
    const reason = text(body.reason, 500);
    if (cur && !reason) fail('Say why the PPMP is changed (the reason for the amendment).');
    const items = body.items !== undefined ? ppmpItems(body.items, { fy, keep: cur?.items || [] }) : structuredClone(cur?.items || []);
    const p = {
      id: randomUUID(), office, fy, version: Math.max(0, ...ppmpsOf(office, fy).map((x) => x.version)) + 1, type, status: 'draft',
      supersedes: cur?.id || null, reason, items, total: sum(items, (i) => i.amount),
      preparedBy: { userId: user.id, name: user.name, title: text(body.preparerTitle, 120) }, contributors: [user.id], createdAt: iso(),
    };
    D().finPpmps.push(p);
    logTo(user, p, 'ppmp', `Started ${ppmpNo(p)} (${TYPE_LABEL[type]}) for ${officeName(office)}${cur ? `, to supersede ${ppmpNo(cur)}: ${reason}` : ''}`);
    if (body.submit) submitPpmp(p, user);
    save();
    return ppmpView(p, { detail: true, user });
  });
  route('PUT', '/api/finance/ppmps/:id', 'finance', ({ user, params, body }) => {
    employee(user);
    const p = fx.byId(D().finPpmps, params.id);
    if (!p || !maySee(user, p)) fail('PPMP not found.', 404);
    if (!mayEdit(user, p)) fail('Only the person who prepared this PPMP, or the supply office, changes it.', 403);
    if (p.status !== 'draft') fail(p.status === 'approved' || p.status === 'superseded' ? 'An approved PPMP is never edited. Choose Amend to make a new version.' : 'Only a draft can be changed.');
    const cur = currentPpmp(p.office, p.fy);
    if (body.type !== undefined) p.type = nextTypes(cur).includes(body.type) ? body.type : fail(`This version is ${nextTypes(cur).map((t) => TYPE_LABEL[t]).join(' or ')}.`);
    if (body.reason !== undefined) p.reason = text(body.reason, 500);
    if (body.preparerTitle !== undefined) p.preparedBy.title = text(body.preparerTitle, 120);
    if (body.items !== undefined) {
      p.items = ppmpItems(body.items, { fy: p.fy, keep: [...p.items, ...(cur?.items || [])] });
      p.total = sum(p.items, (i) => i.amount);
    }
    p.updatedAt = iso();
    contributed(p, user);
    logTo(user, p, 'ppmp', `Changed the draft ${ppmpNo(p)}: ${p.items.length} line${p.items.length === 1 ? '' : 's'}, ${peso(p.total)}`);
    save();
    return ppmpView(p, { detail: true, user });
  });
  function submitPpmp(p, user) {
    checkPpmp(p);
    Object.assign(p, { status: 'submitted', submittedAt: iso(), submittedBy: { userId: user.id, name: user.name } });
    contributed(p, user);
    delete p.returned;
    logTo(user, p, 'ppmp', `Submitted ${ppmpNo(p)} for approval: ${peso(p.total)}`);
    tell(officers('finance.approve', [p.preparedBy?.userId, user.id]), user, { kind: 'ppmp.submitted', title: `${user.name} submitted ${ppmpNo(p)} (${TYPE_LABEL[p.type]} PPMP of ${officeName(p.office)})`, body: `${p.items.length} line${p.items.length === 1 ? '' : 's'} · ${peso(p.total)} · Waiting for your approval`, link: `/finance/#/ppmp/${p.id}` });
  }
  route('POST', '/api/finance/ppmps/:id/:action', 'finance', ({ user, params, body }) => {
    employee(user);
    const p = fx.byId(D().finPpmps, params.id);
    if (!p || !maySee(user, p)) fail('PPMP not found.', 404);
    const own = contributorsOf(p).has(user.id);
    const toPreparer = (kind, title, bodyText) => tell([p.preparedBy?.userId], user, { kind: `ppmp.${kind}`, title, body: bodyText, link: `/finance/#/ppmp/${p.id}` });
    if (params.action === 'submit') {
      if (!mayEdit(user, p)) fail('Only the person who prepared this PPMP, or the supply office, submits it.', 403);
      if (p.status !== 'draft') fail('Only a draft can be submitted.');
      submitPpmp(p, user);
    } else if (params.action === 'approve') {
      if (!userCan(user, 'finance.approve')) fail('Only the approving officer approves a PPMP.', 403);
      if (p.status !== 'submitted') fail('Only a submitted PPMP can be approved.');
      if (own) fail('You cannot approve a PPMP you prepared, changed or submitted. Another approving officer approves it.');
      checkPpmp(p);
      // Exactly one current approved version per office and year: the earlier one is superseded in the same write.
      for (const old of ppmpsOf(p.office, p.fy).filter((x) => x.status === 'approved')) {
        Object.assign(old, { status: 'superseded', supersededBy: p.id, supersededAt: iso() });
        note(old, 'ppmp', user.name, `Superseded by ${ppmpNo(p)}`);
      }
      Object.assign(p, { status: 'approved', approvedBy: { userId: user.id, name: user.name, title: fx.signatory('head').title, at: iso() } });
      logTo(user, p, 'ppmp', `Approved ${ppmpNo(p)} (${TYPE_LABEL[p.type]}): ${peso(p.total)}${p.supersedes ? `; it supersedes ${ppmpNo(fx.byId(D().finPpmps, p.supersedes))}` : ''}`);
      toPreparer('approved', `${user.name} approved ${ppmpNo(p)}`, `${TYPE_LABEL[p.type]} PPMP of ${officeName(p.office)} · Purchase requests are now made from its lines`);
      // The APP follows its PPMPs: an approved change is taken into the APP by an amendment.
      const app = currentApp(p.fy);
      if (app) {
        tell(officers('finance.procure', [user.id]), user, { kind: 'app.amend', title: `${ppmpNo(p)} was approved: the APP for ${p.fy} needs an amendment`, body: `${officeName(p.office)} · Consolidate a new version of the APP so it takes in this PPMP`, link: '/finance/#/app-plan' });
      }
    } else if (params.action === 'return') {
      if (!userCan(user, 'finance.approve')) fail('Only the approving officer returns a PPMP.', 403);
      if (p.status !== 'submitted') fail('Only a submitted PPMP can be returned.');
      const reason = text(body.reason, 300) || fail('Say what is to be corrected.');
      Object.assign(p, { status: 'draft', returned: { by: user.name, at: iso(), reason } });
      logTo(user, p, 'ppmp', `Returned ${ppmpNo(p)} to its preparer: ${reason}`);
      toPreparer('returned', `${user.name} returned ${ppmpNo(p)}`, `To correct: ${reason}`);
    } else if (params.action === 'cancel') {
      if (!mayEdit(user, p) && !userCan(user, 'finance.approve')) fail('Not your PPMP.', 403);
      if (!['draft', 'submitted'].includes(p.status)) fail('An approved PPMP is not cancelled: it is changed by a new version that supersedes it.');
      const reason = text(body.reason, 300) || fail('Give the reason.');
      Object.assign(p, { status: 'cancelled', cancelReason: reason, cancelledAt: iso() });
      logTo(user, p, 'ppmp', `Cancelled ${ppmpNo(p)}: ${reason}`);
    } else fail('Unknown action.', 404);
    save();
    return ppmpView(p, { detail: true, user });
  });

  // ===== APP (PL-24, PL-25) =====
  const appNo = (a) => `APP-${a.fy}-v${a.version}`;
  const appsOf = (fy) => D().finApps.filter((a) => a.fy === fy);
  // The PPMPs an APP of this type takes in: every office's current approved PPMP; an APP that is not
  // indicative leaves out the offices whose PPMP is still indicative.
  const eligible = (fy, type) => D().finPpmps.filter((p) => p.fy === fy && p.status === 'approved' && (type === 'indicative' || p.type !== 'indicative')).sort((a, b) => a.office.localeCompare(b.office));
  function consolidate(a) {
    const src = eligible(a.fy, a.type);
    if (!src.length) fail(a.type === 'indicative' ? `No office has an approved PPMP for ${a.fy} yet. The APP is consolidated from the approved PPMPs.` : `No office has an approved Final PPMP for ${a.fy} yet (indicative PPMPs go into an Indicative APP only).`);
    // A line keeps its reference number in every version of the year's APP.
    const refs = new Map();
    let last = 0;
    for (const x of appsOf(a.fy)) {
      for (const l of x.lines || []) {
        refs.set(`${l.office}|${l.key}`, l.ref);
        last = Math.max(last, Number(l.ref.split('-').pop()) || 0);
      }
    }
    a.ppmps = src.map((p) => ({ ppmpId: p.id, office: p.office, no: ppmpNo(p), version: p.version, type: p.type, total: p.total }));
    a.lines = src.flatMap((p) => p.items.map((i) => {
      const k = `${p.office}|${i.key}`;
      if (!refs.has(k)) refs.set(k, `APP-${a.fy}-${String(++last).padStart(4, '0')}`);
      return { ref: refs.get(k), office: p.office, ppmpId: p.id, key: i.key, cseCode: i.cseCode, description: i.description, unit: i.unit, qty: i.qty, unitCost: i.unitCost, amount: i.amount, mode: i.mode, quarter: i.quarter, fund: i.fund, code: i.code };
    }));
    a.total = sum(a.lines, (l) => l.amount);
    const prev = a.supersedes ? fx.byId(D().finApps, a.supersedes) : null;
    const k = (l) => ({ ...l, key: `${l.office}|${l.key}` });
    a.changes = prev ? diffItems(prev.lines.map(k), a.lines.map(k)) : null;
    a.consolidatedAt = iso();
  }
  // Offices whose current approved PPMP is not the one in the APP (or is not in it at all).
  function appPending(a) {
    if (!a) return [];
    const inApp = new Map(a.ppmps.map((x) => [x.office, x.ppmpId]));
    const now = eligible(a.fy, a.type);
    return [
      ...now.filter((p) => inApp.get(p.office) !== p.id).map((p) => ({ office: p.office, officeName: officeName(p.office), ppmpId: p.id, no: ppmpNo(p), typeLabel: TYPE_LABEL[p.type], was: a.ppmps.find((x) => x.office === p.office)?.no || '' })),
      ...a.ppmps.filter((x) => !now.some((p) => p.office === x.office)).map((x) => ({ office: x.office, officeName: officeName(x.office), ppmpId: null, no: '', typeLabel: '', was: x.no })),
    ];
  }
  function appView(a, { detail = false } = {}) {
    const out = { ...a, no: appNo(a), typeLabel: TYPE_LABEL[a.type], current: a.status === 'approved', lineCount: a.lines.length, offices: a.ppmps.length };
    if (!detail) {
      delete out.lines;
      delete out.changes;
      delete out.history;
      return out;
    }
    out.lines = a.lines.map((l) => ({ ...l, officeName: officeName(l.office), accountTitle: fx.accountTitle(l.code), cls: classOf(l.code) }));
    out.ppmps = a.ppmps.map((x) => ({ ...x, officeName: officeName(x.office), typeLabel: TYPE_LABEL[x.type] }));
    out.supersedesNo = a.supersedes ? appNo(fx.byId(D().finApps, a.supersedes)) : '';
    out.previousTotal = a.supersedes ? fx.byId(D().finApps, a.supersedes).total : null;
    out.pending = ['draft', 'approved'].includes(a.status) ? appPending(a) : [];
    out.byMode = Object.entries(a.lines.reduce((m, l) => ((m[l.mode] = round2((m[l.mode] || 0) + l.amount)), m), {})).map(([mode, amount]) => ({ mode, amount })).sort((x, y) => y.amount - x.amount);
    out.byQuarter = QUARTERS.map((q) => ({ quarter: q, amount: sum(a.lines.filter((l) => l.quarter === q), (l) => l.amount) }));
    out.versions = appsOf(a.fy).sort((x, y) => y.version - x.version).map((v) => ({ id: v.id, no: appNo(v), version: v.version, type: v.type, typeLabel: TYPE_LABEL[v.type], status: v.status, total: v.total, lines: v.lines.length, reason: v.reason || '', preparedBy: v.preparedBy?.name || '', approvedBy: v.approvedBy?.name || '', approvedAt: v.approvedBy?.at || '', resolutionNo: v.resolutionNo || '' }));
    out.history = history('app', a);
    return out;
  }
  // The APP is the finance offices' (an employee's purchase request is checked against it without reading it).
  route('GET', '/api/finance/apps', 'finance:finance.view', ({ query }) => {
    const fy = query.fy ? year(query.fy) : fx.fy();
    const list = appsOf(fy).sort((a, b) => b.version - a.version);
    const cur = currentApp(fy);
    const open = list.find((a) => a.status === 'draft') || null;
    return {
      fy, list: list.map((a) => appView(a)), currentId: cur?.id || null, openId: open?.id || null, pending: appPending(cur), nextTypes: nextTypes(cur).map((t) => ({ id: t, label: TYPE_LABEL[t] })),
      // Offices with and without an approved PPMP, so the supply office sees who is still missing.
      offices: S().offices.map((o) => {
        const p = currentPpmp(o.code, fy);
        return { office: o.code, officeName: o.name, ppmp: p ? { id: p.id, no: ppmpNo(p), typeLabel: TYPE_LABEL[p.type], total: p.total } : null };
      }),
    };
  });
  route('GET', '/api/finance/apps/:id', 'finance:finance.view', ({ params }) => {
    const a = fx.byId(D().finApps, params.id);
    if (!a) fail('APP not found.', 404);
    return appView(a, { detail: true });
  });
  // Consolidate a new version of the year's APP from the approved PPMPs.
  route('POST', '/api/finance/apps', 'finance:finance.procure', ({ user, body }) => {
    const fy = year(body.fy ?? fx.fy());
    const open = appsOf(fy).find((a) => a.status === 'draft');
    if (open) fail(`${appNo(open)} is still a draft. Have it approved, or cancel it, before a new version.`);
    const cur = currentApp(fy);
    const allowed = nextTypes(cur);
    const type = allowed.includes(body.type) ? body.type : body.type ? fail(`The next version of the ${fy} APP is ${allowed.map((t) => TYPE_LABEL[t]).join(' or ')}.`) : allowed[0];
    const reason = text(body.reason, 500);
    if (cur && !reason) fail('Say why the APP is changed (the reason for the amendment).');
    const a = { id: randomUUID(), fy, version: Math.max(0, ...appsOf(fy).map((x) => x.version)) + 1, type, status: 'draft', supersedes: cur?.id || null, reason, resolutionNo: text(body.resolutionNo, 80), ppmps: [], lines: [], total: 0, preparedBy: { userId: user.id, name: user.name }, contributors: [user.id], createdAt: iso() };
    consolidate(a);
    D().finApps.push(a);
    logTo(user, a, 'app', `Consolidated ${appNo(a)} (${TYPE_LABEL[type]}) from ${a.ppmps.length} PPMP${a.ppmps.length === 1 ? '' : 's'}: ${a.lines.length} lines, ${peso(a.total)}${cur ? `; to supersede ${appNo(cur)}: ${reason}` : ''}`);
    tell(officers('finance.approve', [user.id]), user, { kind: 'app.submitted', title: `${user.name} consolidated ${appNo(a)} (${TYPE_LABEL[type]} APP)`, body: `${a.ppmps.length} office${a.ppmps.length === 1 ? '' : 's'} · ${peso(a.total)} · Waiting for your approval`, link: `/finance/#/app-plan/${a.id}` });
    save();
    return appView(a, { detail: true });
  });
  route('POST', '/api/finance/apps/:id/:action', 'finance:finance.view', ({ user, params, body }) => {
    const a = fx.byId(D().finApps, params.id) || fail('APP not found.', 404);
    if (params.action === 'consolidate') {
      if (!userCan(user, 'finance.procure')) fail('The supply office consolidates the APP.', 403);
      if (a.status !== 'draft') fail('An approved APP is never changed. Consolidate a new version (an amendment).');
      if (body.resolutionNo !== undefined) a.resolutionNo = text(body.resolutionNo, 80);
      if (body.reason !== undefined && (text(body.reason, 500) || !a.supersedes)) a.reason = text(body.reason, 500);
      consolidate(a);
      a.preparedBy = { userId: user.id, name: user.name };
      contributed(a, user); // everyone who consolidated it is kept
      logTo(user, a, 'app', `Consolidated ${appNo(a)} again: ${a.lines.length} lines, ${peso(a.total)}`);
    } else if (params.action === 'approve') {
      if (!userCan(user, 'finance.approve')) fail('Only the approving officer approves the APP.', 403);
      if (a.status !== 'draft') fail('Only a draft APP can be approved.');
      if (contributorsOf(a).has(user.id)) fail('You cannot approve an APP you consolidated. Another approving officer approves it.');
      if (appPending(a).length) fail('The approved PPMPs changed since this APP was consolidated. The supply office chooses Consolidate again first.');
      if (body.resolutionNo !== undefined && text(body.resolutionNo, 80)) a.resolutionNo = text(body.resolutionNo, 80);
      for (const old of appsOf(a.fy).filter((x) => x.status === 'approved')) {
        Object.assign(old, { status: 'superseded', supersededBy: a.id, supersededAt: iso() });
        note(old, 'app', user.name, `Superseded by ${appNo(a)}`);
      }
      Object.assign(a, { status: 'approved', approvedBy: { userId: user.id, name: user.name, title: fx.signatory('head').title, at: iso() } });
      logTo(user, a, 'app', `Approved ${appNo(a)} (${TYPE_LABEL[a.type]}): ${peso(a.total)}${a.supersedes ? `; it supersedes ${appNo(fx.byId(D().finApps, a.supersedes))}` : ''}`);
      tell([a.preparedBy?.userId], user, { kind: 'app.approved', title: `${user.name} approved ${appNo(a)}`, body: `${TYPE_LABEL[a.type]} APP for ${a.fy} · ${peso(a.total)}`, link: `/finance/#/app-plan/${a.id}` });
    } else if (params.action === 'cancel') {
      if (!userCan(user, 'finance.procure') && !userCan(user, 'finance.approve')) fail('The supply office or the approving officer cancels a draft APP.', 403);
      if (a.status !== 'draft') fail('An approved APP is not cancelled: it is changed by a new version that supersedes it.');
      const reason = text(body.reason, 300) || fail('Give the reason.');
      Object.assign(a, { status: 'cancelled', cancelReason: reason, cancelledAt: iso() });
      logTo(user, a, 'app', `Cancelled ${appNo(a)}: ${reason}`);
    } else fail('Unknown action.', 404);
    save();
    return appView(a, { detail: true });
  });

  // ===== Purchase requests within the plan (PL-28, PL-119) =====
  fx.plan = {
    // Fill a request's lines from the PPMP lines they point at (description, unit, and the unit cost:
    // this year's CSE price when the line is a CSE item, otherwise the plan's estimate).
    fillPrLines(list, office, date) {
      const fy = Number(String(date).slice(0, 4));
      const cur = office ? currentPpmp(office, fy) : null;
      return (Array.isArray(list) ? list : []).map((l) => {
        const key = text(l.ppmpKey, 40);
        if (!key) return { ...l, ppmpKey: '' };
        const item = cur?.items.find((i) => i.key === key) || fail(!office ? 'Pick the office this purchase is for: a purchase request is made from that office\'s PPMP.' : cur ? 'A line is not in the office\'s current approved PPMP. Pick the lines again.' : `${officeName(office)} has no approved PPMP for ${fy} to pick lines from.`);
        const blank = l.unitCost === '' || l.unitCost == null;
        return { ...l, ppmpKey: key, description: l.description || item.description, unit: l.unit || item.unit, unitCost: blank ? priceOf(fy, item.cseCode)?.price ?? item.unitCost : l.unitCost };
      });
    },
    // The block: every line is from the office's current approved PPMP, and none goes over what is left
    // of its PPMP item, in quantity or in amount. Run when a request is submitted and when it is approved.
    // Returns the APP reference of the lines when the year has an approved APP ('' when it has none yet).
    checkPr(p) {
      const office = fx.office(p.office) || fail('Pick the office this purchase is for, from the Finance offices list. A purchase request is made from that office\'s PPMP.');
      const fy = prYear(p);
      const cur = currentPpmp(office.code, fy);
      if (!cur) fail(`${office.name} has no approved PPMP for ${fy}, so it cannot request a purchase yet. Prepare the office's PPMP (Finance → PPMP) and have it approved; then make the request from its lines. Nothing is bought that is not in the plan (RA 12009).`);
      if (cur.type === 'indicative') fail(`The PPMP of ${office.name} for ${fy} is still Indicative (a forecast made with the budget proposal). Purchases start from the Final PPMP: prepare it (Finance → PPMP → Amend) and have it approved.`);
      const app = planApp(fy);
      const need = new Map();
      for (const l of p.items) {
        const item = cur.items.find((i) => i.key === l.ppmpKey) || fail(`${l.description}: this line is not from the current approved PPMP of ${office.name} (${ppmpNo(cur)}). Pick every line from the PPMP; to buy something that is not in it, the office amends its PPMP first.`);
        if (!exactQty(l.qty)) fail(`${l.description}: give the quantity with at most ${QTY_DECIMALS} decimals, as in the PPMP.`);
        const n = need.get(item.key) || { item, units: 0, amount: 0 };
        n.units += units(l.qty);
        n.amount = round2(n.amount + l.amount);
        need.set(item.key, n);
      }
      const refs = [];
      for (const { item, units: needUnits, amount } of need.values()) {
        const qty = needUnits / QTY_SCALE;
        const b = balanceOf(cur, item, p.id);
        if (app && !b.inApp) fail(`${item.description}: this line is in ${ppmpNo(cur)} but not yet in the approved APP (${appNo(app)}). The supply office consolidates an amendment of the APP (Finance → Annual procurement plan), and it is approved, before this can be requested.`);
        if (needUnits > b.leftUnits || amount > b.leftAmount + 0.001) {
          fail(`${item.description}: over the PPMP. The ${fy} plan of ${office.name} has ${qtyText(Math.max(0, b.leftQty))} ${item.unit} and ${peso(Math.max(0, b.leftAmount))} left on this line; this request asks for ${qtyText(qty)} ${item.unit} and ${peso(amount)}. Ask for less, or have the office amend its PPMP (Finance → PPMP → Amend), approved by the approving officer${app ? ', and the APP amended to match' : ''}.`);
        }
        if (b.appRef) refs.push(b.appRef);
      }
      if (app) for (const l of p.items) l.appRef = appLine(app, office.code, l.ppmpKey)?.ref || '';
      return refs.length ? [...new Set(refs)].sort().join(', ').slice(0, 120) : '';
    },
    // A purchase order made without a request cites its APP line: once the year has an approved APP, a real line of it.
    appRef(ref, date) {
      const app = planApp(Number(String(date).slice(0, 4)));
      if (!app || !ref) return ref;
      const line = app.lines.find((l) => l.ref.toLowerCase() === ref.toLowerCase()) || fail(`"${ref}" is not a line of the approved APP (${appNo(app)}). Give the reference number of the line, e.g. ${app.lines[0]?.ref || `APP-${app.fy}-0001`}.`);
      return line.ref;
    },
    // A purchase order made without a request is held to what is left of its APP line, in amount, like a request.
    checkPo(o) {
      const fy = prYear(o);
      const app = planApp(fy);
      const line = app && o.appRef ? app.lines.find((l) => l.ref === o.appRef) : null;
      if (!line) return;
      const cur = currentPpmp(line.office, fy);
      const item = cur?.items.find((i) => i.key === line.key) || fail(`${line.ref} (${line.description}) is no longer in the approved PPMP of ${officeName(line.office)}. Nothing is bought outside the plan.`);
      const b = balanceOf(cur, item);
      if (o.total > b.leftAmount + 0.001) fail(`${line.ref} (${line.description}): over the plan. ${officeName(line.office)} has ${peso(Math.max(0, b.leftAmount))} left on this line; this order is ${peso(o.total)}. Order less, or have the office amend its PPMP and the APP first.`);
    },
    hasApp: (date) => Boolean(planApp(Number(String(date).slice(0, 4)))),
    // A PO made without an RFQ: the same mode and splitting checks, on the request's lines (or, without a
    // request, on its APP line). A PO from an awarded abstract was checked on its RFQ.
    checkOrder(o, pr, body) {
      const fy = Number(String(pr ? pr.date : o.date).slice(0, 4));
      const appLn = !pr && o.appRef ? planApp(fy)?.lines.find((l) => l.ref === o.appRef) : null;
      const lines = pr ? o.items.map((i) => ({ office: pr.office, key: pr.items[i.prLine]?.ppmpKey || '', amount: i.amount, description: i.description }))
        : appLn ? [{ office: appLn.office, key: appLn.key, amount: o.total, description: appLn.description }] : [];
      return fx.plan.checkPurchase({ mode: o.mode, fy, date: o.date, what: 'This order', lines, change: fx.modeChangeOf?.(body) ?? body.modeChange });
    },
    // RA 12009: a purchase is made by the mode of procurement its plan gives (the APP line once the year has an
    // approved APP, otherwise the PPMP line), or by another mode only on a recorded change of mode (the BAC
    // resolution approved by the head of the procuring entity, with its date); and a requirement is not split into
    // smaller purchases to stay under a mode's ceiling. purchase: { mode, fy, date, what ('This RFQ' …),
    // lines: [{ office, key, amount, description }], change (the request's modeChange), except: { rfqId, poId } }.
    // Returns the change of mode to keep on the document, or null when none is needed.
    checkPurchase({ mode, fy, date, what, lines, change, except = {} }) {
      const app = planApp(fy);
      const planned = (l) => {
        const a = appLine(app, l.office, l.key);
        if (a) return { mode: a.mode, ref: a.ref, description: a.description };
        const i = currentPpmp(l.office, fy)?.items.find((x) => x.key === l.key);
        return i ? { mode: i.mode, ref: ppmpNo(currentPpmp(l.office, fy)), description: i.description } : null;
      };
      const plan = lines.filter((l) => l.key).map((l) => ({ ...l, plan: planned(l) })).filter((l) => l.plan);
      // The mode.
      const off = plan.filter((l) => l.plan.mode !== mode);
      let modeChange = null;
      if (off.length) {
        const src = change && typeof change === 'object' ? change : {};
        const ref = text(src.ref, 120);
        const first = off[0].plan;
        if (!ref) fail(`${first.description}: the plan (${first.ref}) gives ${first.mode} as its mode of procurement, and ${what.toLowerCase()} uses ${mode}. Buy it by the planned mode; or amend the APP, or record the approved change of mode (the BAC resolution and its date).`);
        const on = fx.date(src.date, 'The date of the change of mode');
        if (on > date) fail(`The change of mode is dated ${on}, after ${what.toLowerCase()} (${date}): the change is approved first.`);
        modeChange = { ref, date: on, from: [...new Set(off.map((l) => l.plan.mode))], to: mode };
      }
      // Splitting: what this mode has bought of each plan line this year, with this purchase, stays within its ceiling.
      const ceiling = { 'Small Value Procurement': S().svpLimit, 'Direct Acquisition': S().directAcquisitionLimit }[mode];
      if (ceiling) {
        const lineOf = (office, key) => `${office}|${key}`;
        const bought = new Map();
        const add = (office, key, amount) => key && bought.set(lineOf(office, key), round2((bought.get(lineOf(office, key)) || 0) + amount));
        const prOf = (id) => fx.byId(D().finPrs, id);
        for (const r of D().finRfqs || []) {
          if (r.status === 'cancelled' || r.id === except.rfqId || r.mode !== mode) continue;
          const pr = prOf(r.prId);
          if (pr && prYear(pr) === fy) for (const l of r.lines) add(pr.office, pr.items[l.prLine]?.ppmpKey, l.abcAmount);
        }
        for (const o of D().finPos) {
          if (o.status === 'cancelled' || o.id === except.poId || o.rfqId || o.mode !== mode || prYear(o) !== fy) continue;
          const pr = o.prId ? prOf(o.prId) : null;
          if (pr) for (const i of o.items) add(pr.office, pr.items[i.prLine]?.ppmpKey, i.amount);
          else if (o.appRef) {
            const a = app?.lines.find((l) => l.ref === o.appRef);
            if (a) add(a.office, a.key, o.total);
          }
        }
        const mine = new Map();
        for (const l of plan) mine.set(lineOf(l.office, l.key), { l, amount: round2((mine.get(lineOf(l.office, l.key))?.amount || 0) + l.amount) });
        for (const [k, { l, amount }] of mine) {
          const before = bought.get(k) || 0;
          if (round2(before + amount) > ceiling + 0.001) {
            fail(`${l.plan.description} (${l.plan.ref}): ${peso(before)} of it was already bought by ${mode} this year, and ${what.toLowerCase()} adds ${peso(amount)}: ${peso(round2(before + amount))}, above the ${peso(ceiling)} ceiling of ${mode}. A requirement is not split into smaller purchases to stay under a ceiling (RA 12009): procure the rest by the mode the whole requirement calls for.`);
          }
        }
      }
      return modeChange;
    },
  };

  // ===== Planning against the budget (PL-04) =====
  // By fund cluster: a PPMP line paid from one fund is compared only with that fund's allocations and
  // obligations (a line charged to STF is never set against fund 01 money). Each row is one fund and class.
  route('GET', '/api/finance/planning/budget', 'finance:finance.view', ({ query }) => {
    const fy = query.fy ? year(query.fy) : fx.fy();
    const only = String(query.office || '');
    const allotments = fx.allotmentsFor(fy, '');
    const byId = new Map(allotments.map((a) => [a.id, a]));
    const distributed = D().finAllocations.some((x) => byId.has(x.allotmentId));
    // Once the budget office has distributed a fund's allotments of a class to the offices, an office with no
    // allocation in that fund and class, and a plan in it, is over its allocation by the whole plan.
    const shared = new Set(D().finAllocations.map((x) => byId.get(x.allotmentId)).filter(Boolean).map((a) => `${a.fund}|${a.cls}`));
    const obligations = D().finObligations.filter((o) => o.status === 'obligated');
    const CLASS_ORDER = ALLOTMENT_CLASSES.map((c) => c.id);
    const offices = S().offices.filter((o) => !only || o.code === only).map((o) => {
      const p = currentPpmp(o.code, fy);
      const cls = {};
      const row = (fund, c) => (cls[`${fund}|${c}`] ||= { fund, fundName: fundName(fund), cls: c, label: ALLOTMENT_CLASSES.find((x) => x.id === c)?.label || c, planned: 0, requested: 0, allocated: 0, obligated: 0 });
      const codes = {};
      const code = (fund, c) => (codes[`${fund}|${c}`] ||= { fund, code: c, title: fx.accountTitle(c), cls: classOf(c) || '', planned: 0, requested: 0, obligated: 0 });
      for (const i of p?.items || []) {
        const used = usedOf(o.code, fy, i.key, null, { prsOnly: true });
        const c = classOf(i.code);
        if (CLASS_ORDER.includes(c)) {
          const r = row(i.fund, c);
          r.planned = round2(r.planned + i.amount);
          r.requested = round2(r.requested + used.amount);
        }
        const r = code(i.fund, i.code);
        r.planned = round2(r.planned + i.amount);
        r.requested = round2(r.requested + used.amount);
      }
      for (const x of D().finAllocations) {
        const a = byId.get(x.allotmentId);
        if (a && x.office === o.code && CLASS_ORDER.includes(a.cls)) row(a.fund, a.cls).allocated = round2(row(a.fund, a.cls).allocated + x.amount);
      }
      for (const ob of obligations) {
        if ((ob.office || '') !== o.code) continue;
        for (const l of ob.lines) {
          const a = byId.get(l.allotmentId);
          if (!a) continue;
          const v = fx.lineObligated(l);
          if (CLASS_ORDER.includes(a.cls)) row(a.fund, a.cls).obligated = round2(row(a.fund, a.cls).obligated + v);
          code(a.fund, l.code).obligated = round2(code(a.fund, l.code).obligated + v);
        }
      }
      const classes = Object.values(cls).filter((c) => c.planned || c.allocated || c.obligated)
        .sort((x, y) => x.fund.localeCompare(y.fund) || CLASS_ORDER.indexOf(x.cls) - CLASS_ORDER.indexOf(y.cls))
        .map((c) => ({ ...c, planOverAllocation: c.allocated > 0 || shared.has(`${c.fund}|${c.cls}`) ? round2(c.planned - c.allocated) : 0, balance: round2(c.allocated - c.obligated) }));
      const t = (k) => sum(classes, (c) => c[k]);
      return {
        office: o.code, officeName: o.name, head: o.head || '',
        ppmp: p ? { id: p.id, no: ppmpNo(p), type: p.type, typeLabel: TYPE_LABEL[p.type], total: p.total } : null,
        classes, codes: Object.values(codes).sort((x, y) => x.fund.localeCompare(y.fund) || x.code.localeCompare(y.code)),
        funds: [...new Set(classes.map((c) => c.fund))],
        planned: t('planned'), requested: t('requested'), allocated: t('allocated'), obligated: t('obligated'),
        // A plan larger than the office's allocation cannot all be obligated: the office or the budget office acts on it.
        over: classes.filter((c) => c.planOverAllocation > 0).map((c) => ({ fund: c.fund, cls: c.cls, amount: c.planOverAllocation })),
      };
    });
    const k = (key, rows = offices) => sum(rows, (o) => o[key]);
    // One table per fund cluster: its totals, from the offices' rows in that fund.
    const funds = [...new Set(offices.flatMap((o) => o.funds))].sort().map((fund) => {
      const rows = offices.flatMap((o) => o.classes.filter((c) => c.fund === fund));
      return { fund, fundName: fundName(fund), totals: { planned: k('planned', rows), requested: k('requested', rows), allocated: k('allocated', rows), obligated: k('obligated', rows) } };
    });
    return { fy, office: only, offices, funds, totals: { planned: k('planned'), requested: k('requested'), allocated: k('allocated'), obligated: k('obligated') }, distributed };
  });

  // ===== Realignments: modification documents (PL-04; council defect 6) =====
  // A realignment moves an amount from one budget line to another of the same kind (two appropriations
  // or two allotments), fund cluster and year. It is prepared by the budget office and takes effect
  // only when the approving officer approves it. The lines' amounts change through these documents
  // only; each keeps its original amount, and the document keeps the amounts before and after.
  const LEVELS = { allotment: 'Allotment', appropriation: 'Appropriation' };
  const lineList = (level) => (level === 'appropriation' ? D().finAppropriations : D().finAllotments);
  const lineName = (l) => `${l.ref || l.kind} (${l.cls}, ${l.pap})`;
  const lineSnap = (l) => ({ id: l.id, ref: l.ref || l.kind, kind: l.kind, fund: l.fund, pap: l.pap, cls: l.cls, papName: S().paps.find((p) => p.code === l.pap)?.name || '' });
  // What a line can give: an appropriation, what is not yet released; an allotment, what is neither
  // obligated nor allocated to an office.
  function available(level, l) {
    if (level === 'appropriation') return round2(l.amount - fx.appropriationAllotted(l));
    const v = fx.allotmentView(l);
    const al = fx.allocationOf(l);
    return al.distributed ? Math.min(v.balance, al.notAllocated.balance) : v.balance;
  }
  // Who may authorize a realignment: the first rule of REALIGNMENT_RULES (top of this file) that fits.
  const basisFor = (level, from, to) => REALIGNMENT_RULES.find((x) => x.test({ level, from, to }));
  // The approval a rule needs, from the request: the DBM approval or the Board resolution, with its
  // reference and date (on or before the realignment), or, within one class and PAP, the authority cited.
  function basisFields(body, rule, date) {
    const authority = text(body.authority, 200);
    if (!rule.needs) return { basis: { rule: rule.id, label: rule.label }, authority: authority || fail('Cite the authority for the realignment (e.g. the memorandum or office order, with its number and date).') };
    const src = (rule.needs === 'dbm' ? body.dbmApproval : body.borResolution) || {};
    const ref = text(src.ref ?? src.no ?? body.approvalRef, 80);
    const on = src.date ?? body.approvalDate;
    const what = rule.needs === 'dbm' ? 'the DBM approval' : 'the Board of Regents resolution';
    if (!ref) fail(`${rule.why} Give the reference number of ${what}.`);
    const when = fx.date(on, `The date of ${what}`);
    if (when > date) fail(`The date of ${what} (${when}) is after the realignment (${date}): the approval comes first.`);
    const approval = { ref, date: when };
    return {
      basis: { rule: rule.id, label: rule.label }, [rule.needs === 'dbm' ? 'dbmApproval' : 'borResolution']: approval,
      authority: authority || `${ref}, ${when}`,
    };
  }
  // body: the request, when the realignment is being prepared (its approval is read from it).
  function checkRealignment(r, body = null) {
    const list = lineList(r.level);
    const from = fx.byId(list, r.fromId) || fail(`The ${LEVELS[r.level].toLowerCase()} to take from was not found.`);
    const to = fx.byId(list, r.toId) || fail(`The ${LEVELS[r.level].toLowerCase()} to add to was not found.`);
    if (from.id === to.id) fail('Pick two different lines.');
    if (from.fy !== to.fy) fail('A realignment is within one fiscal year.');
    if (from.fund !== to.fund) fail('A realignment is within one fund cluster.');
    // The approval the move needs, recorded on the document (checked again when it is approved).
    const rule = basisFor(r.level, from, to);
    if (rule.refuse) fail(rule.refuse);
    if (body) Object.assign(r, basisFields(body, rule, r.date));
    if (r.basis && r.basis.rule !== rule.id) fail(`This realignment now needs: ${rule.label}. Cancel it and prepare it again.`);
    if (rule.needs === 'dbm' && !(r.dbmApproval?.ref && r.dbmApproval?.date)) fail(`${rule.why} Record the DBM approval (reference and date): cancel this realignment and prepare it again with it.`);
    if (rule.needs === 'bor' && !(r.borResolution?.ref && r.borResolution?.date)) fail(`${rule.why} Record the Board of Regents resolution (number and date): cancel this realignment and prepare it again with it.`);
    const left = available(r.level, from);
    if (r.amount > left) fail(`${lineName(from)} can give ${peso(Math.max(0, left))} at most (${r.level === 'appropriation' ? 'the rest is already released as allotments' : 'the rest is obligated or allocated to the offices'}).`);
    // Allotments under different appropriations: the appropriations move with them, or the allotment would be more
    // than its appropriation. An appropriation made by law (fund 01) never moves: the receiving allotment must fit
    // in what is unreleased on its own appropriation.
    const apFrom = r.level === 'allotment' && from.appropriationId ? fx.byId(D().finAppropriations, from.appropriationId) : null;
    const apTo = r.level === 'allotment' && to.appropriationId ? fx.byId(D().finAppropriations, to.appropriationId) : null;
    const byLaw = Boolean((apFrom && madeByLaw(apFrom)) || (apTo && madeByLaw(apTo)));
    const moveAps = Boolean(apFrom && apTo && apFrom.id !== apTo.id) && !byLaw;
    if (apTo && !moveAps && apTo.id !== apFrom?.id) {
      const room = round2(apTo.amount - fx.appropriationAllotted(apTo));
      if (r.amount > room) {
        fail(madeByLaw(apTo)
          ? `${lineName(to)} is released against ${apTo.ref || apTo.kind}, an appropriation made by law with only ${peso(Math.max(0, room))} unreleased. ATLAS does not move an appropriation of the GAA; the allotment it receives must fit in it.`
          : `${lineName(to)} is released against an appropriation with only ${peso(Math.max(0, room))} unreleased. Realign the appropriation first.`);
      }
    }
    return { from, to, apFrom, apTo, moveAps, rule };
  }
  const realignView = (r) => ({ ...r, levelLabel: LEVELS[r.level], basisLabel: r.basis?.label || '', history: history('realignment', r) });
  route('GET', '/api/finance/realignments', 'finance:finance.view', ({ query }) => {
    const fy = query.fy ? year(query.fy) : fx.fy();
    const line = (level) => (l) => ({ ...lineSnap(l), amount: l.amount, original: l.original ?? l.amount, available: available(level, l) });
    return {
      fy, list: D().finRealignments.filter((r) => r.fy === fy && (!query.status || r.status === query.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(realignView),
      allotments: D().finAllotments.filter((a) => a.fy === fy).map(line('allotment')), appropriations: D().finAppropriations.filter((a) => a.fy === fy).map(line('appropriation')),
      rules: REALIGNMENT_RULES.map(({ id, label, needs, refuse, when }) => ({ id, label, needs: needs || '', refused: Boolean(refuse), when })),
    };
  });
  // The approval a realignment between two lines needs, so the form asks for it before it is sent.
  route('GET', '/api/finance/realignments/basis', 'finance:finance.view', ({ query }) => {
    const level = LEVELS[query.level] ? query.level : 'allotment';
    const from = fx.byId(lineList(level), String(query.fromId || ''));
    const to = fx.byId(lineList(level), String(query.toId || ''));
    if (!from || !to || from.id === to.id) return { rule: null };
    if (from.fund !== to.fund) return { rule: null, problem: 'A realignment is within one fund cluster.' };
    const rule = basisFor(level, from, to);
    return { rule: { id: rule.id, label: rule.label, needs: rule.needs || '', refused: rule.refuse || '', why: rule.why || '' } };
  });
  route('GET', '/api/finance/realignments/:id', 'finance:finance.view', ({ params }) => realignView(fx.byId(D().finRealignments, params.id) || fail('Realignment not found.', 404)));
  route('POST', '/api/finance/realignments', 'finance:finance.budget', ({ user, body }) => {
    const level = LEVELS[body.level] ? body.level : fail('Is it a realignment of appropriations or of allotments?');
    const r = {
      id: randomUUID(), no: '', level, fromId: String(body.fromId || ''), toId: String(body.toId || ''), amount: fx.money(body.amount, 'Amount'),
      date: fx.date(body.date || fx.today()), reason: text(body.reason, 500) || fail('Give the reason for the realignment.'),
      status: 'submitted', preparedBy: { userId: user.id, name: user.name, title: fx.signatory('budget').title }, createdAt: iso(),
    };
    const { from, to } = checkRealignment(r, body);
    Object.assign(r, { fy: from.fy, fund: from.fund, from: lineSnap(from), to: lineSnap(to) });
    r.no = fx.nextNo('realignment', { date: r.date });
    D().finRealignments.push(r);
    logTo(user, r, 'realignment', `Prepared realignment ${r.no} (${r.basis.label}): ${peso(r.amount)} from ${lineName(from)} to ${lineName(to)}: ${r.reason}`);
    tell(officers('finance.approve', [user.id]), user, { kind: 'realignment.submitted', title: `${user.name} prepared budget realignment ${r.no}`, body: `${peso(r.amount)} from ${lineName(from)} to ${lineName(to)} · Waiting for your approval`, link: '/finance/#/realignments' });
    save();
    return realignView(r);
  });
  route('POST', '/api/finance/realignments/:id/:action', 'finance:finance.view', ({ user, params, body }) => {
    const r = fx.byId(D().finRealignments, params.id) || fail('Realignment not found.', 404);
    if (params.action === 'approve') {
      if (!userCan(user, 'finance.approve')) fail('Only the approving officer approves a realignment.', 403);
      if (r.status !== 'submitted') fail('Only a realignment waiting for approval can be approved.');
      if (r.preparedBy?.userId === user.id) fail('You cannot approve a realignment you prepared.');
      const { from, to, apFrom, apTo, moveAps } = checkRealignment(r);
      const move = (a, b) => {
        a.original ??= a.amount;
        b.original ??= b.amount;
        const before = { from: a.amount, to: b.amount };
        a.amount = round2(a.amount - r.amount);
        b.amount = round2(b.amount + r.amount);
        return { before, after: { from: a.amount, to: b.amount } };
      };
      // The appropriations first, so the allotments never stand above them.
      if (moveAps) r.appropriations = { from: lineSnap(apFrom), to: lineSnap(apTo), ...move(apFrom, apTo) };
      Object.assign(r, move(from, to), { status: 'approved', approvedBy: { userId: user.id, name: user.name, title: fx.signatory('head').title, at: iso() } });
      logTo(user, r, 'realignment', `Approved realignment ${r.no}${r.basis ? ` (${r.basis.label})` : ''}: ${lineName(from)} ${peso(r.before.from)} to ${peso(r.after.from)}; ${lineName(to)} ${peso(r.before.to)} to ${peso(r.after.to)}${moveAps ? ' (their appropriations moved with them)' : ''}`);
      tell([r.preparedBy?.userId], user, { kind: 'realignment.approved', title: `${user.name} approved budget realignment ${r.no}`, body: `${peso(r.amount)} from ${r.from.ref} to ${r.to.ref}`, link: '/finance/#/realignments' });
    } else if (params.action === 'cancel') {
      if (!userCan(user, 'finance.budget') && !userCan(user, 'finance.approve')) fail('The budget office or the approving officer cancels a realignment.', 403);
      if (r.status !== 'submitted') fail('An approved realignment is not cancelled: it is reversed by another realignment, the other way.');
      const reason = text(body.reason, 300) || fail('Give the reason.');
      Object.assign(r, { status: 'cancelled', cancelReason: reason, cancelledAt: iso() });
      logTo(user, r, 'realignment', `Cancelled realignment ${r.no}: ${reason}`);
    } else fail('Unknown action.', 404);
    save();
    return realignView(r);
  });
  // An amount on a budget line changes only by a realignment once the line is in use.
  fx.realigned = (level, id) => D().finRealignments.some((r) => r.level === level && r.status !== 'cancelled' && (r.fromId === id || r.toId === id))
    || (level === 'appropriation' && D().finRealignments.some((r) => r.status === 'approved' && (r.appropriations?.from.id === id || r.appropriations?.to.id === id)));
}

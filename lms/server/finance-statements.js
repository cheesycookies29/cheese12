// ATLAS Finance – the rest of the full set of financial statements (PPSAS 1 and 2, as the COA
// Government Accounting Manual for NGAs applies them), next to the Statements of Financial Position
// and Financial Performance in finance.js:
//   - the Statement of Changes in Net Assets/Equity (SCNA/E, PL-92): the balance at the start of the
//     year, prior-period adjustments, the surplus or deficit for the period and other changes, to the
//     balance at the end; each change in equity made by an entry is tagged (accounting policy,
//     prior-period error, recognized directly, other, or beginning balances);
//   - the Statement of Cash Flows by the direct method (PL-94): every posted entry that changes cash
//     (the 101 accounts) is classified by its counter-lines, with an activity map per account the
//     accountant can change (Control panel → Cash flow map); a payment of accounts payable made on a
//     delivery (IAR) is traced to what was delivered, so property bought lands in investing;
//     beginning and ending cash are reconciled with the books, and a difference is shown;
//   - the Notes to the Financial Statements (PL-94): a template the accountant writes each year, with
//     figures filled from the books and the property records; every save is a new version, a
//     finalized year is locked (with its figures frozen) and reopening needs a reason.
import { randomUUID } from 'node:crypto';
import { text } from './util.js';
import { MAJOR, PPE_CLASSES, round2, sum, fundName } from '../shared/finance.js';

// ----- Statement of Cash Flows: line items (GAM format for NGAs) -----
export const CF_ACTIVITIES = [['operating', 'Cash flows from operating activities'], ['investing', 'Cash flows from investing activities'], ['financing', 'Cash flows from financing activities']];
export const CF_ITEMS = [
  ['nca', 'operating', 'in', 'Receipt of Notice of Cash Allocation'],
  ['tra', 'operating', 'in', 'Receipt of Tax Remittance Advices'],
  ['income', 'operating', 'in', 'Collection of service and business income'],
  ['receivables', 'operating', 'in', 'Collection of receivables'],
  ['interest', 'operating', 'in', 'Receipt of interest earned'],
  ['grants', 'operating', 'in', 'Receipt of grants and donations'],
  ['interIn', 'operating', 'in', 'Receipt of inter-agency fund transfers'],
  ['intraIn', 'operating', 'in', 'Receipt of intra-agency fund transfers'],
  ['trustIn', 'operating', 'in', 'Receipt of trust liabilities and deposits'],
  ['refundAdv', 'operating', 'in', 'Refund of unused cash advances'],
  ['otherIn', 'operating', 'in', 'Other receipts'],
  ['adjIn', 'operating', 'in', 'Adjustments'],
  ['expenses', 'operating', 'out', 'Payment of expenses'],
  ['inventory', 'operating', 'out', 'Purchase of inventories'],
  ['advances', 'operating', 'out', 'Grant of cash advances'],
  ['prepay', 'operating', 'out', 'Prepayments'],
  ['payables', 'operating', 'out', 'Payment of accounts payable'],
  ['remit', 'operating', 'out', 'Remittance of personnel benefit contributions and mandatory deductions'],
  ['trustOut', 'operating', 'out', 'Payment of trust liabilities and refund of deposits'],
  ['interOut', 'operating', 'out', 'Release of inter-agency fund transfers'],
  ['intraOut', 'operating', 'out', 'Release of intra-agency fund transfers'],
  ['reversion', 'operating', 'out', 'Reversion of unused NCA'],
  ['otherOut', 'operating', 'out', 'Other disbursements'],
  ['adjOut', 'operating', 'out', 'Adjustments'],
  ['ppeSale', 'investing', 'in', 'Proceeds from sale/disposal of property, plant and equipment'],
  ['investIn', 'investing', 'in', 'Proceeds from matured investments'],
  ['ppe', 'investing', 'out', 'Purchase/construction of property, plant and equipment'],
  ['intangible', 'investing', 'out', 'Purchase of intangible assets'],
  ['investOut', 'investing', 'out', 'Purchase of investments'],
  ['loans', 'financing', 'in', 'Proceeds from loans'],
  ['loanPay', 'financing', 'out', 'Payment of long-term liabilities'],
  ['interestPay', 'financing', 'out', 'Payment of interest on loans and other financial charges'],
].map(([id, activity, dir, label]) => ({ id, activity, dir, label }));
const ITEM = Object.fromEntries(CF_ITEMS.map((i) => [i.id, i]));

// The default line item of an account's cash: { in, out } (from the Revised Chart of Accounts).
export function defaultFlow(code) {
  const c = String(code);
  const p = (...pre) => pre.some((x) => c.startsWith(x));
  if (c[0] === '3') return { in: 'adjIn', out: 'adjOut' };
  if (c === '40301010') return { in: 'nca', out: 'reversion' };
  if (p('40301020')) return { in: 'interIn', out: 'interOut' };
  if (p('40301050')) return { in: 'intraIn', out: 'intraOut' };
  if (p('403')) return { in: 'nca', out: 'reversion' };
  if (c === '40202210') return { in: 'interest', out: 'otherOut' };
  if (p('402')) return { in: 'income', out: 'otherOut' };
  if (p('404')) return { in: 'grants', out: 'otherOut' };
  if (p('405', '40601020')) return { in: 'ppeSale', out: 'otherOut' };
  if (c[0] === '4') return { in: 'otherIn', out: 'otherOut' };
  if (p('50301020')) return { in: 'otherIn', out: 'interestPay' };
  if (c[0] === '5') return { in: 'otherIn', out: 'expenses' };
  if (p('102')) return { in: 'investIn', out: 'investOut' };
  if (p('10304')) return { in: 'intraIn', out: 'intraOut' };
  if (p('10303')) return { in: 'interIn', out: 'interOut' };
  if (p('103')) return { in: 'receivables', out: 'otherOut' };
  if (p('104')) return { in: 'otherIn', out: 'inventory' };
  if (p('105', '106', '107')) return { in: 'ppeSale', out: 'ppe' };
  if (p('108')) return { in: 'otherIn', out: 'intangible' };
  if (p('19901')) return { in: 'refundAdv', out: 'advances' };
  if (p('19902')) return { in: 'otherIn', out: 'prepay' };
  if (p('20101')) return { in: 'otherIn', out: 'payables' };
  if (p('20102', '20103', '20104')) return { in: 'loans', out: 'loanPay' };
  if (p('2020101', '2020102', '2020103', '2020104')) return { in: 'otherIn', out: 'remit' };
  if (p('202')) return { in: 'interIn', out: 'interOut' };
  if (p('203')) return { in: 'intraIn', out: 'intraOut' };
  if (p('204')) return { in: 'trustIn', out: 'trustOut' };
  if (p('205')) return { in: 'income', out: 'otherOut' };
  if (p('206')) return { in: 'otherIn', out: 'expenses' };
  return { in: 'otherIn', out: 'otherOut' };
}

// ----- Net assets/equity: components and the kinds of change -----
const isCash = (code) => String(code).startsWith('101');
const CASH_TRA = '10104070';
const component = (code) => (code.startsWith('302') ? 'revaluation' : code.startsWith('301') && code !== '30101010' ? 'capital' : 'surplus');
export const EQUITY_COMPONENTS = [['surplus', 'Accumulated surplus/(deficit)'], ['capital', 'Contributed capital and other government equity'], ['revaluation', 'Revaluation surplus']];
export const FS_TAGS = [
  ['opening', 'Beginning balances (opening entry)'],
  ['policy', 'Change in accounting policy'],
  ['error', 'Prior-period error (correction)'],
  ['direct', 'Recognized directly in net assets/equity'],
  ['other', 'Other change (transfers, contributions)'],
];
// How an entry not yet tagged is shown. A journal entry to Accumulated Surplus/(Deficit) is left
// "not yet tagged" (it may be an error, a change in policy or a transfer): the accountant says which,
// and the notes are not finalized until every one of the year is tagged. An entry made by a module
// (a transfer of property, for example) is another change; one to the revaluation surplus is direct.
const isManual = (j) => !j.source?.kind || j.source.kind === 'manual';
const defaultTag = (j) => (isManual(j) && j.lines.some((l) => l.code === '30101010' || l.code === '30301010') ? 'untagged' : j.lines.some((l) => l.code.startsWith('302')) ? 'direct' : 'other');

// ----- Notes: the template -----
const NOTE_SECTIONS = [
  ['general', 'General information'],
  ['compliance', 'Statement of compliance and basis of preparation'],
  ['policies', 'Summary of significant accounting policies'],
  ['cash', 'Cash and cash equivalents'],
  ['receivables', 'Receivables'],
  ['inventories', 'Inventories'],
  ['ppe', 'Property, plant and equipment'],
  ['otherAssets', 'Other assets'],
  ['liabilities', 'Financial and other liabilities'],
  ['revenue', 'Revenue'],
  ['expenses', 'Expenses'],
  ['equity', 'Accumulated surplus/(deficit) and net assets/equity'],
  ['budget', 'Budget information'],
  ['events', 'Events after the reporting date'],
];
const NOTE_KEYS = new Set(NOTE_SECTIONS.map(([k]) => k));
const MAX_NOTE = 20000;

const peso = (n) => `₱${(Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function registerStatementsRoutes(route, fx) {
  const { data, save, fail, iso } = fx;
  const D = () => data();
  const S = () => fx.S();
  // Closing entries and their reversals: the same rule as the Statement of Financial Performance (fx.isClosing).
  const closingIds = () => new Set(D().finJournals.filter((j) => j.status === 'posted' && fx.isClosing(j)).map((j) => j.id));
  const isOpening = (j) => j.fsTag === 'opening' || j.source?.kind === 'opening';
  const posted = ({ fund, from, to }) => D().finJournals.filter((j) => j.status === 'posted' && (!fund || j.fund === fund) && (!from || j.date >= from) && (!to || j.date <= to));
  const fundOf = (v) => (v ? fx.fund(String(v)) : '');
  // The period: a year, or the year to date as of the end of a month.
  function period(query) {
    const year = Number(query.fy) || fx.fy();
    if (!Number.isInteger(year) || year < 2000 || year > 2100) fail('Pick a year like 2026.');
    let to = `${year}-12-31`;
    if (query.month) {
      const m = String(query.month);
      if (!/^\d{4}-\d{2}$/.test(m) || m.slice(0, 4) !== String(year)) fail('Pick a month of the same year (YYYY-MM).');
      to = fx.monthEnd(m);
    } else if (String(year) === fx.today().slice(0, 4)) to = fx.today();
    return { year, from: `${year}-01-01`, to, month: query.month || '' };
  }
  const label = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
  const hasBooks = (fund, to) => D().finJournals.some((j) => j.status === 'posted' && (!fund || j.fund === fund) && j.date <= to);

  // ----- Net assets/equity -----
  // Equity at a date, by component: the 3xx accounts plus revenue less expenses not yet closed.
  function equityAt(fund, to, exclude) {
    const out = { surplus: 0, capital: 0, revaluation: 0 };
    for (const j of posted({ fund, to })) {
      if (exclude && exclude(j)) continue;
      for (const l of j.lines) {
        const g = l.code[0];
        if (!['3', '4', '5'].includes(g)) continue;
        const k = g === '3' ? component(l.code) : 'surplus';
        out[k] += Math.round((l.credit - l.debit) * 100);
      }
    }
    for (const k of Object.keys(out)) out[k] /= 100;
    return out;
  }
  const effect = (j, pred) => {
    const out = { surplus: 0, capital: 0, revaluation: 0 };
    for (const l of j.lines) {
      if (!pred(l.code)) continue;
      const k = l.code[0] === '3' ? component(l.code) : 'surplus';
      out[k] = round2(out[k] + l.credit - l.debit);
    }
    return out;
  };
  const addTo = (a, b) => {
    for (const k of Object.keys(a)) a[k] = round2(a[k] + (b[k] || 0));
    return a;
  };
  const zero = () => ({ surplus: 0, capital: 0, revaluation: 0 });
  const tot = (x) => round2(x.surplus + x.capital + x.revaluation);
  function changes(fund, from, to) {
    const closing = closingIds();
    const begin = equityAt(fund, fx.prevDay(from));
    const opening = zero();
    const rows = { policy: zero(), error: zero(), direct: zero(), surplus: zero(), other: zero(), untagged: zero() };
    const entries = [];
    for (const j of posted({ fund, from, to })) {
      if (closing.has(j.id)) continue; // closing moves revenue and expenses into equity: no change in total
      if (isOpening(j)) {
        addTo(opening, effect(j, (c) => ['3', '4', '5'].includes(c[0])));
        if (j.lines.some((l) => l.code[0] === '3')) entries.push({ j, tag: 'opening', amount: tot(effect(j, (c) => ['3', '4', '5'].includes(c[0]))) });
        continue;
      }
      const perf = effect(j, (c) => ['4', '5'].includes(c[0]));
      addTo(rows.surplus, perf);
      if (j.lines.some((l) => l.code[0] === '3')) {
        const tag = j.fsTag && j.fsTag !== 'opening' ? j.fsTag : defaultTag(j);
        const eq = effect(j, (c) => c[0] === '3');
        addTo(rows[tag], eq);
        entries.push({ j, tag, tagSet: Boolean(j.fsTag), amount: tot(eq) });
      }
    }
    const beginning = addTo({ ...begin }, opening);
    const restated = addTo(addTo({ ...beginning }, rows.policy), rows.error);
    const changesTotal = addTo(addTo(addTo(addTo(zero(), rows.direct), rows.surplus), rows.other), rows.untagged);
    const ending = addTo({ ...restated }, changesTotal);
    const books = equityAt(fund, to);
    const difference = round2(tot(books) - tot(ending));
    return {
      from, to, beginning, beforeOpening: begin, opening, policy: rows.policy, error: rows.error, restated, direct: rows.direct, surplus: rows.surplus, other: rows.other, untagged: rows.untagged, changes: changesTotal, ending, books, difference,
      entries: entries.map(({ j, tag, tagSet, amount }) => ({ journalId: j.id, jevNo: j.jevNo, date: j.date, fund: j.fund, particulars: j.particulars, tag, tagSet: tagSet ?? true, amount, manual: !j.source?.kind || ['manual', 'opening'].includes(j.source.kind) })),
    };
  }
  route('GET', '/api/finance/statements/changes', 'finance:finance.view', ({ query }) => {
    const { year, from, to, month } = period(query);
    const fund = fundOf(query.fund);
    const current = changes(fund, from, to);
    const prevTo = `${year - 1}-12-31`;
    const previous = hasBooks(fund, prevTo) ? changes(fund, `${year - 1}-01-01`, prevTo) : null;
    const components = EQUITY_COMPONENTS.filter(([k]) => k === 'surplus' || [current, previous].some((x) => x && ['beginning', 'policy', 'error', 'direct', 'surplus', 'other', 'untagged', 'ending'].some((r) => x[r][k])));
    const funds = fund ? [] : S().funds.map((f) => {
      const c = changes(f, from, to);
      return { fund: f, name: fundName(f), beginning: tot(c.beginning), adjustments: round2(tot(c.policy) + tot(c.error)), surplus: tot(c.surplus), other: round2(tot(c.direct) + tot(c.other) + tot(c.untagged)), ending: tot(c.ending) };
    });
    return { fy: year, month, fund, fundName: fund ? fundName(fund) : 'All fund clusters', from, to, fromLabel: label(from), toLabel: label(to), components, current, previous, funds, tags: FS_TAGS };
  });
  // Tag how an entry changed net assets/equity (or mark it as the beginning balances).
  route('PUT', '/api/finance/statements/entry-tags/:id', 'finance:finance.accounts', ({ user, params, body }) => {
    const j = fx.byId(D().finJournals, params.id) || fail('Entry not found.', 404);
    if (j.status !== 'posted') fail('Only a posted entry is tagged.');
    if (j.source?.kind === 'closing' || closingIds().has(j.id)) fail('A closing entry is part of the closing, not a change in net assets/equity.');
    const tag = body.tag === '' || body.tag == null ? '' : FS_TAGS.some(([k]) => k === body.tag) ? body.tag : fail('Pick how the entry changed net assets/equity.');
    if (tag === 'opening' && j.source?.kind && !['manual', 'opening'].includes(j.source.kind)) fail('Only an entry made in Journal entries can be the beginning balances.');
    if (tag && tag !== 'opening' && !j.lines.some((l) => l.code[0] === '3')) fail('This entry does not post to a net assets/equity (3…) account.');
    const before = j.fsTag || '';
    if (before === tag) return { ok: true, tag };
    if (tag) j.fsTag = tag;
    else delete j.fsTag;
    const name = (k) => FS_TAGS.find(([x]) => x === k)?.[1] || 'the default';
    fx.audit(user, `Statements: JEV ${j.jevNo} ${before ? `changed from "${name(before)}" to` : 'tagged as'} "${name(tag)}"`, { kind: 'statements', ref: j.id });
    save();
    return { ok: true, tag };
  });

  // ----- Statement of Cash Flows (direct method) -----
  const mapOf = () => Object.fromEntries(D().finCashFlowMap.map((m) => [m.code, m]));
  const flowOf = (code, map) => {
    const m = map[code];
    const d = defaultFlow(code);
    return { in: m?.in || d.in, out: m?.out || d.out };
  };
  // Split a whole amount (in centavos) over weights, the remainders to the largest parts.
  function split(cents, weights) {
    const total = weights.reduce((s, w) => s + w, 0);
    if (!total) return weights.map(() => 0);
    const raw = weights.map((w) => (cents * w) / total);
    const out = raw.map((r) => Math.trunc(r));
    let left = cents - out.reduce((s, x) => s + x, 0);
    const order = raw.map((r, i) => [Math.abs(r - Math.trunc(r)), i]).sort((a, b) => b[0] - a[0]);
    for (let k = 0; left !== 0 && k < order.length; k++) {
      const step = Math.sign(left);
      out[order[k][1]] += step;
      left -= step;
    }
    return out;
  }
  // The accounts a payment of accounts payable is traced to: the delivery's (IAR) debits.
  function traceTo(j) {
    const src = j.reverses ? fx.byId(D().finJournals, j.reverses) : j;
    if (src?.source?.kind !== 'dv') return null;
    const dv = fx.byId(D().finDvs, src.source.id);
    const iar = dv?.iarId ? fx.byId(D().finIars, dv.iarId) : null;
    const ij = iar?.journalId ? fx.byId(D().finJournals, iar.journalId) : null;
    const debits = ij ? ij.lines.filter((l) => l.debit > 0 && !l.code.startsWith('20101')) : [];
    return debits.length ? { lines: debits, iarNo: iar.no } : null;
  }
  // item: the line whose entries are wanted (details); the statement alone has none, as a year's
  // entries behind every line are too many to send with it.
  function cashFlows(fund, from, to, item = null) {
    const map = mapOf();
    const items = {};
    const details = {};
    const add = (itemId, cents, j, code, traced) => {
      if (!cents) return;
      items[itemId] = (items[itemId] || 0) + cents;
      if (itemId === item) (details[itemId] ||= []).push({ journalId: j.id, jevNo: j.jevNo, date: j.date, fund: j.fund, particulars: j.particulars, code, title: fx.accountTitle(code), amount: (ITEM[itemId].dir === 'in' ? cents : -cents) / 100, traced: traced || '' });
    };
    let opening = 0;
    let transfers = 0;
    let traced = 0;
    let tras = 0;
    for (const j of posted({ fund, from, to })) {
      const cashCents = j.lines.filter((l) => isCash(l.code)).reduce((s, l) => s + Math.round(l.debit * 100) - Math.round(l.credit * 100), 0);
      if (!j.lines.some((l) => isCash(l.code))) continue; // no cash: not a cash flow (depreciation, deliveries, issues…)
      if (isOpening(j)) {
        opening += cashCents;
        continue;
      }
      if (!cashCents && j.lines.some((l) => l.code === CASH_TRA)) {
        // A Tax Remittance Advice goes in and out of Cash–TRA in one entry. It is shown gross: the
        // NCA-equivalent received (the subsidy) and the taxes remitted, so the subsidy income and the
        // remittances in the other statements have their cash flows here.
        tras++;
        const reversal = Boolean(j.reverses);
        for (const l of j.lines.filter((x) => !isCash(x.code))) {
          const cents = Math.round(l.credit * 100) - Math.round(l.debit * 100);
          if (!cents) continue;
          const dir = cents > 0 !== reversal ? 'in' : 'out';
          const f = flowOf(l.code, map);
          add(dir === 'in' && f.in === 'nca' ? 'tra' : f[dir], cents, j, l.code);
        }
        continue;
      }
      if (!cashCents) {
        transfers++; // between cash accounts (deposits of collections, transfers)
        continue;
      }
      // Cash in: the credits brought it; cash out: the debits used it. Split in proportion.
      const inflow = cashCents > 0;
      const others = j.lines.filter((l) => !isCash(l.code) && (inflow ? l.credit > 0 : l.debit > 0));
      const parts = split(cashCents, others.map((l) => Math.round((inflow ? l.credit : l.debit) * 100)));
      const reversal = Boolean(j.reverses);
      others.forEach((l, i) => {
        // A reversal undoes the original: it reduces the original's line, it is not a flow the other way.
        const dir = inflow !== reversal ? 'in' : 'out';
        const t = !inflow !== reversal && l.code.startsWith('20101') ? traceTo(j) : null;
        if (t) {
          traced++;
          const sub = split(parts[i], t.lines.map((x) => Math.round(x.debit * 100)));
          t.lines.forEach((x, k) => add(flowOf(x.code, map)[dir], sub[k], j, x.code, `IAR ${t.iarNo}`));
        } else add(flowOf(l.code, map)[dir], parts[i], j, l.code);
      });
    }
    const sections = CF_ACTIVITIES.map(([activity, title]) => {
      const list = (dir) => CF_ITEMS.filter((it) => it.activity === activity && it.dir === dir && items[it.id]).map((it) => ({ id: it.id, label: it.label, amount: (dir === 'in' ? items[it.id] : -items[it.id]) / 100 }));
      const inflows = list('in');
      const outflows = list('out');
      const totalIn = sum(inflows, (x) => x.amount);
      const totalOut = sum(outflows, (x) => x.amount);
      return { activity, title, inflows, outflows, totalIn, totalOut, net: round2(totalIn - totalOut) };
    });
    const netChange = sum(sections, (s) => s.net);
    const cashBefore = fx.balances({ fund, to: fx.prevDay(from), code: isCash });
    const cashAfter = fx.balances({ fund, to, code: isCash });
    const accounts = [...new Set([...Object.keys(cashBefore), ...Object.keys(cashAfter)])].sort().map((code) => ({ code, title: fx.accountTitle(code), beginning: cashBefore[code]?.balance || 0, ending: cashAfter[code]?.balance || 0 })).filter((a) => a.beginning || a.ending);
    const booksBefore = sum(accounts, (a) => a.beginning);
    const books = sum(accounts, (a) => a.ending);
    const beginning = round2(booksBefore + opening / 100);
    const computed = round2(beginning + netChange);
    return {
      from, to, sections, netChange, details,
      beginning: { books: booksBefore, opening: opening / 100, total: beginning },
      ending: { computed, books, difference: round2(books - computed) },
      accounts, transfers, traced, tras,
      checks: checksOf(fund, from, to, items, sections),
    };
  }
  // Ties of the cash flow statement to the other statements. "Ending cash per this statement = per the
  // ledger" holds whenever every cash line is classified (it is arithmetic); these test the classification:
  // - subsidy: the NCA and TRA received here against the subsidy income in the Statement of Financial Performance;
  // - operating: net cash from operating activities reconciled to the surplus/(deficit) (PPSAS 2 ¶29):
  //   surplus, plus non-cash expenses, plus or minus changes in receivables, inventories, advances and
  //   prepayments and current liabilities, plus cash entries straight to net assets/equity. What is left
  //   is named, to be explained: property bought on account, gains on disposal shown as investing, and the like.
  function checksOf(fund, from, to, items, sections) {
    const b = fx.balances({ fund, from, to, exclude: (j) => fx.isClosing(j) || isOpening(j) });
    const net = (pred, debitNormal) => round2(sum(Object.entries(b).filter(([c]) => pred(c)), ([, x]) => (debitNormal ? x.debit - x.credit : x.credit - x.debit)));
    const cents = (...ids) => sum(ids, (id) => (items[id] || 0)) / 100;
    const subsidyIncome = net((c) => c.startsWith('403') && !c.startsWith('40301020') && !c.startsWith('40301050'), false);
    const subsidyCash = round2(cents('nca', 'tra', 'reversion'));
    const surplus = round2(net((c) => c[0] === '4', false) - net((c) => c[0] === '5', true));
    const nonCash = net((c) => c.startsWith('505'), true);
    const wc = [
      ['Decrease/(increase) in receivables', (c) => c.startsWith('103'), true],
      ['Decrease/(increase) in inventories', (c) => c.startsWith('104'), true],
      ['Decrease/(increase) in advances, prepayments and other current assets', (c) => c.startsWith('199'), true],
      ['Increase/(decrease) in payables, amounts due and trust liabilities', (c) => /^20[1-4]/.test(c) && !/^2010[2-4]/.test(c), false],
    ].map(([label, pred, asset]) => ({ label, amount: asset ? round2(-net(pred, true)) : net(pred, false) }));
    const equityCash = round2(cents('adjIn', 'adjOut'));
    const reconciled = round2(surplus + nonCash + sum(wc, (x) => x.amount) + equityCash);
    const operating = sections.find((s) => s.activity === 'operating').net;
    return {
      subsidy: { income: subsidyIncome, cash: subsidyCash, difference: round2(subsidyCash - subsidyIncome) },
      operating: { surplus, nonCash, workingCapital: wc, equityCash, reconciled, perStatement: operating, difference: round2(operating - reconciled) },
    };
  }
  route('GET', '/api/finance/statements/cash-flows', 'finance:finance.view', ({ query }) => {
    const { year, from, to, month } = period(query);
    const fund = fundOf(query.fund);
    // ?item=<line>: the entries behind that line (the screen asks when a line is clicked).
    const item = typeof query.item === 'string' ? query.item : null;
    const current = cashFlows(fund, from, to, item);
    const prevTo = `${year - 1}-12-31`;
    const previous = !item && hasBooks(fund, prevTo) ? cashFlows(fund, `${year - 1}-01-01`, prevTo) : null; // one line's entries: this period only
    if (previous) delete previous.details;
    const funds = fund || item ? [] : S().funds.map((f) => {
      const c = cashFlows(f, from, to);
      return { fund: f, name: fundName(f), operating: c.sections[0].net, investing: c.sections[1].net, financing: c.sections[2].net, netChange: c.netChange, beginning: c.beginning.total, ending: c.ending.books, difference: c.ending.difference };
    });
    return { fy: year, month, fund, fundName: fund ? fundName(fund) : 'All fund clusters', from, to, fromLabel: label(from), toLabel: label(to), current, previous, funds, activities: CF_ACTIVITIES };
  });

  // The activity map: each account's line item for cash in and cash out, the default or the school's.
  route('GET', '/api/finance/statements/cash-flow-map', 'finance:finance.view', () => {
    const map = mapOf();
    return {
      items: CF_ITEMS,
      activities: CF_ACTIVITIES,
      accounts: D().finAccounts.filter((a) => !isCash(a.code) && (a.active || map[a.code])).map((a) => {
        const m = map[a.code];
        return { code: a.code, title: a.title, active: a.active, default: defaultFlow(a.code), in: m?.in || defaultFlow(a.code).in, out: m?.out || defaultFlow(a.code).out, changed: m ? { by: m.by, at: m.at } : null };
      }),
    };
  });
  route('PUT', '/api/finance/statements/cash-flow-map/:code', 'finance:finance.accounts', ({ user, params, body }) => {
    const a = fx.account(params.code, { postable: false });
    if (isCash(a.code)) fail('A cash account is the cash itself, not a source of cash flows.');
    const pick = (v, dir) => {
      const it = ITEM[String(v || '')];
      if (!it || it.dir !== dir) fail(`Pick a line item for cash ${dir === 'in' ? 'received' : 'paid'}.`);
      return it.id;
    };
    const d = defaultFlow(a.code);
    const next = body.reset ? d : { in: pick(body.in, 'in'), out: pick(body.out, 'out') };
    const list = D().finCashFlowMap;
    const i = list.findIndex((m) => m.code === a.code);
    const before = i >= 0 ? { in: list[i].in, out: list[i].out } : d;
    if (before.in === next.in && before.out === next.out) return { ok: true };
    const isDefault = next.in === d.in && next.out === d.out;
    if (i >= 0) list.splice(i, 1);
    if (!isDefault) list.push({ id: randomUUID(), code: a.code, in: next.in, out: next.out, by: user.name, byId: user.id, at: iso() });
    const txt = (x) => `in: ${ITEM[x.in].label} (${ITEM[x.in].activity}); out: ${ITEM[x.out].label} (${ITEM[x.out].activity})`;
    fx.audit(user, `Cash flow map: ${a.code} ${a.title} changed from [${txt(before)}] to [${txt(next)}]${isDefault ? ' (the default)' : ''}`, { kind: 'statements' });
    save();
    return { ok: true };
  });

  // ----- Notes to the Financial Statements -----
  const balancesAt = (fund, to, pred) => fx.balances({ fund, to, code: pred });
  const accountRows = (fund, year, pred, { sign = 1 } = {}) => {
    const cur = balancesAt(fund, `${year}-12-31`, pred);
    const prev = balancesAt(fund, `${year - 1}-12-31`, pred);
    const codes = [...new Set([...Object.keys(cur), ...Object.keys(prev)])].sort();
    return codes.map((code) => {
      const a = D().finAccounts.find((x) => x.code === code);
      // Assets shown as debits, others as credits; a contra account shows as a deduction.
      const v = (b) => round2(sign * (code[0] === '1' ? (b?.debit || 0) - (b?.credit || 0) : (b?.credit || 0) - (b?.debit || 0)));
      return { label: `${code} ${a?.title || ''}`.trim(), values: [v(cur[code]), v(prev[code])] };
    }).filter((r) => r.values.some(Boolean));
  };
  const table = (columns, rows, { total = true } = {}) => ({ columns, rows, total: total ? columns.slice(1).map((_, i) => sum(rows, (r) => r.values[i])) : null });
  function perfRows(fund, year, digit) {
    const range = (y) => {
      const closing = closingIds();
      const b = fx.balances({ fund, from: `${y}-01-01`, to: `${y}-12-31`, exclude: (j) => closing.has(j.id) || isOpening(j) });
      return b;
    };
    const cur = range(year);
    const prev = range(year - 1);
    const groups = {};
    for (const code of new Set([...Object.keys(cur), ...Object.keys(prev)])) {
      if (code[0] !== digit) continue;
      const v = (b) => round2(digit === '4' ? (b?.credit || 0) - (b?.debit || 0) : (b?.debit || 0) - (b?.credit || 0));
      const major = code.slice(0, 3);
      const g = (groups[major] ||= { label: MAJOR[major] || major, values: [0, 0] });
      g.values = [round2(g.values[0] + v(cur[code])), round2(g.values[1] + v(prev[code]))];
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b)).map(([, g]) => g).filter((g) => g.values.some(Boolean));
  }
  // PPE by class (PPSAS 17 ¶88): the reconciliation of the year per the books (beginning balances
  // entered as an opening entry count as the balance at January 1), and the items per the property
  // records. Every property account is shown, Land and others that are not depreciated included.
  function ppeSchedule(fund, year) {
    const from = `${year}-01-01`;
    const to = `${year}-12-31`;
    const moves = [];
    const records = [];
    const known = new Set(PPE_CLASSES.map((c) => c.code));
    const others = D().finAccounts.filter((a) => a.code.startsWith('106') && !a.contra && !known.has(a.code)).map((a) => {
      const accum = a.code.replace(/0$/, '1');
      return { code: a.code, accum: D().finAccounts.some((x) => x.code === accum && x.contra) ? accum : null };
    });
    for (const c of [...PPE_CLASSES, ...others].sort((x, y) => x.code.localeCompare(y.code))) {
      const before = fx.lines({ fund, to, code: c.accum ? [c.code, c.accum] : [c.code] });
      const opening = (l) => l.date < from || isOpening(fx.byId(D().finJournals, l.journalId) || {});
      const net = (list, code, debitNormal) => sum(list.filter((l) => l.code === code), (l) => (debitNormal ? l.debit - l.credit : l.credit - l.debit));
      const open = before.filter(opening);
      const during = before.filter((l) => !opening(l));
      const openCost = net(open, c.code, true);
      const openAcc = c.accum ? net(open, c.accum, false) : 0;
      const add = sum(during.filter((l) => l.code === c.code), (l) => l.debit);
      const disp = sum(during.filter((l) => l.code === c.code), (l) => l.credit);
      const dep = c.accum ? sum(during.filter((l) => l.code === c.accum), (l) => l.credit) : 0;
      const depOut = c.accum ? sum(during.filter((l) => l.code === c.accum), (l) => l.debit) : 0;
      const cost = round2(openCost + add - disp);
      const acc = round2(openAcc + dep - depOut);
      const items = D().finProperty.filter((p) => p.type === 'ppe' && p.code === c.code && (!fund || p.fund === fund) && p.acquired <= to && !(p.status === 'disposed' && (p.disposal?.date || '') <= to));
      const recCost = sum(items, (p) => p.cost);
      const title = fx.accountTitle(c.code);
      if (openCost || add || disp || cost || acc || openAcc) moves.push({ label: title, values: [openCost, add, disp, cost, openAcc, dep, depOut, acc, round2(cost - acc)] });
      if (cost || items.length) records.push({ label: title, values: [items.length, recCost, cost, round2(recCost - cost)] });
    }
    return [
      table(['Class', 'Cost, January 1', 'Additions', 'Disposals', 'Cost, December 31', 'Accumulated depreciation, January 1', 'Depreciation for the year', 'Accumulated depreciation of disposals', 'Accumulated depreciation, December 31', 'Carrying amount, December 31'], moves),
      { ...table(['Per the property records', 'Items', 'Cost per the records', 'Cost per the books', 'Records less books'], records), caption: 'Property records against the books' },
    ];
  }
  function noteFigures(fund, year) {
    const prior = hasBooks(fund, `${year - 1}-12-31`);
    const cols = ['Account', String(year), ...(prior ? [String(year - 1)] : [])];
    const two = (t) => (prior ? t : { ...t, columns: t.columns.slice(0, 2), rows: t.rows.map((r) => ({ ...r, values: r.values.slice(0, 1) })).filter((r) => r.values[0]), total: t.total ? t.total.slice(0, 1) : null });
    const eq = changes(fund, `${year}-01-01`, `${year}-12-31`);
    return {
      cash: two(table(cols, accountRows(fund, year, (c) => c.startsWith('101')))),
      receivables: two(table(cols, accountRows(fund, year, (c) => c.startsWith('103')))),
      inventories: two(table(cols, accountRows(fund, year, (c) => c.startsWith('104')))),
      ppe: ppeSchedule(fund, year),
      otherAssets: two(table(cols, accountRows(fund, year, (c) => /^(102|105|107|108|199)/.test(c)))),
      liabilities: two(table(cols, accountRows(fund, year, (c) => c[0] === '2'))),
      revenue: two(table(['Revenue', String(year), String(year - 1)], perfRows(fund, year, '4'))),
      expenses: two(table(['Expenses', String(year), String(year - 1)], perfRows(fund, year, '5'))),
      equity: table(['Net assets/equity', String(year)], [
        { label: `Balance at January 1, ${year}`, values: [tot(eq.beginning)] },
        { label: 'Changes in accounting policy', values: [tot(eq.policy)] },
        { label: 'Prior-period errors', values: [tot(eq.error)] },
        { label: 'Recognized directly in net assets/equity', values: [tot(eq.direct)] },
        { label: 'Surplus/(deficit) for the period', values: [tot(eq.surplus)] },
        { label: 'Other changes', values: [tot(eq.other)] },
        ...(tot(eq.untagged) || eq.entries.some((e) => e.tag === 'untagged') ? [{ label: 'Entries to Accumulated Surplus/(Deficit) not yet tagged', values: [tot(eq.untagged)] }] : []),
        { label: `Balance at December 31, ${year}`, values: [tot(eq.ending)] },
      ], { total: false }),
    };
  }
  // The default narrative, from the Control panel's settings: the accountant rewrites it.
  function defaultText(key, year) {
    const s = S();
    const e = { ...s.entity, name: s.entity.name || D().settings.schoolName || 'The agency' };
    const funds = s.funds.map((f) => `${f} (${fundName(f)})`).join(', ');
    return {
      general: `${e.name}${e.address ? `, ${e.address}` : ''}, is a state university or college under the national government${e.agencyCode ? ` (UACS organization code ${e.agencyCode})` : ''}. [State its charter, mandate, campuses and governing board.]\n\nThe financial statements for the year ended December 31, ${year} were authorized for issue by the head of agency on [date].`,
      compliance: `The financial statements have been prepared in accordance with the Philippine Public Sector Accounting Standards (PPSAS) and the Government Accounting Manual (GAM) for National Government Agencies prescribed by the Commission on Audit. They are prepared on the accrual basis, in Philippine pesos, for the calendar year ${year}.\n\nThe books are kept per fund cluster: ${funds}. The consolidated statements combine the fund clusters.`,
      policies: `Cash and cash equivalents are cash on hand, cash in banks and cash in the Bureau of the Treasury and the Modified Disbursement System, recorded at face value.\n\nReceivables are recorded at the amount due, less any allowance for impairment.\n\nInventories are recorded at cost and charged to expense when issued.\n\nProperty, plant and equipment are recorded at cost. Items costing ${peso(s.capitalization)} or more are capitalized (COA Circular 2022-004); items below are semi-expendable property. Depreciation is by the straight-line method over the estimated useful lives, with a residual value of ${s.residualRate}% of cost.\n\nRevenue from exchange transactions is recognized when earned; subsidies from the national government when the Notice of Cash Allocation is received.\n\nThe Statement of Cash Flows is prepared by the direct method.`,
      cash: 'Cash and cash equivalents at the end of the year, by account. [Describe any cash that is restricted, e.g. trust receipts.]',
      receivables: 'Receivables at the end of the year, by account. [Describe the age of significant receivables and any allowance for impairment.]',
      inventories: 'Inventories held for use at the end of the year, by account.',
      ppe: 'Property, plant and equipment by class: cost, additions and disposals during the year, accumulated depreciation and carrying amount per the books, with the items and their cost per the property records (the Report on the Physical Count of PPE). [Explain any difference between the records and the books.]',
      otherAssets: 'Advances, prepayments, deposits, investment property and intangible assets at the end of the year.',
      liabilities: 'Payables, amounts due to other agencies, trust liabilities, deferred credits, provisions and other payables at the end of the year.',
      revenue: 'Revenue for the year by major group, from the Statement of Financial Performance.',
      expenses: 'Expenses for the year by major group, from the Statement of Financial Performance.',
      equity: 'The movement in net assets/equity, from the Statement of Changes in Net Assets/Equity. [Explain any prior-period adjustment.]',
      budget: 'The approved budget and the actual amounts on a comparable basis are in the Statement of Comparison of Budget and Actual Amounts (SCBAA). [Explain material differences between the original and final budget, and between the final budget and the actual amounts.]',
      events: '[Describe events after December 31 and before the date of authorization, or write "None".]',
    }[key] || '';
  }
  const notesOf = (year) => D().finFsNotes.find((n) => n.year === year) || null;
  const yearOf = (v) => {
    const y = Number(v);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) fail('Pick a year like 2026.');
    return y;
  };
  function cleanSections(list) {
    if (!Array.isArray(list) || !list.length) fail('The notes have no sections.');
    if (list.length > 40) fail('The notes can have at most 40 sections.');
    const seen = new Set();
    const out = list.map((s) => {
      const key = String(s?.key || '');
      if (!NOTE_KEYS.has(key) && !/^custom-[a-z0-9]{1,20}$/.test(key)) fail('A section of the notes is not known.');
      if (seen.has(key)) fail('A section of the notes is there twice.');
      seen.add(key);
      const body = String(s.text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
      if (body.length > MAX_NOTE) fail(`A note can be at most ${MAX_NOTE.toLocaleString()} characters.`);
      const title = NOTE_KEYS.has(key) ? NOTE_SECTIONS.find(([k]) => k === key)[1] : text(s.title, 160) || fail('Each added note needs a title.');
      return { key, title, text: body };
    });
    for (const [k] of NOTE_SECTIONS) if (!seen.has(k)) fail(`The note "${NOTE_SECTIONS.find(([x]) => x === k)[1]}" cannot be removed (write "Not applicable" instead).`);
    return out;
  }
  function notesView(year, fund, version) {
    const n = notesOf(year);
    const v = version ? n?.versions.find((x) => x.n === version) || fail('That version of the notes does not exist.', 404) : n?.versions.at(-1);
    const sections = v ? v.sections : NOTE_SECTIONS.map(([key, title]) => ({ key, title, text: defaultText(key, year) }));
    const live = noteFigures(fund, year);
    const frozen = n?.status === 'final' ? n.frozen?.[fund || 'all'] : null;
    const figures = frozen || live;
    return {
      fy: year, fund, fundName: fund ? fundName(fund) : 'All fund clusters',
      status: n ? n.status : 'new', version: v?.n || 0, latest: n?.versions.at(-1)?.n || 0, savedBy: v?.by || '', savedAt: v?.at || '',
      versions: (n?.versions || []).map((x) => ({ n: x.n, by: x.by, at: x.at })).reverse(),
      history: (n?.history || []).slice().reverse(),
      figuresFrozen: Boolean(frozen), changedSinceFinal: Boolean(frozen) && JSON.stringify(frozen) !== JSON.stringify(live),
      sections: sections.map((s, i) => ({ ...s, no: i + 1, builtIn: NOTE_KEYS.has(s.key), figures: figures[s.key] || null })),
      yearOver: year < Number(fx.today().slice(0, 4)),
    };
  }
  route('GET', '/api/finance/statements/notes', 'finance:finance.view', ({ query }) => notesView(yearOf(query.fy || fx.fy()), fundOf(query.fund), query.version ? Number(query.version) : 0));
  route('PUT', '/api/finance/statements/notes', 'finance:finance.accounts', ({ user, body }) => {
    const year = yearOf(body.fy);
    const sections = cleanSections(body.sections);
    let n = notesOf(year);
    if (n?.status === 'final') fail(`The notes for ${year} are final. Reopen them (with the reason) to change them.`);
    if (!n) D().finFsNotes.push((n = { id: randomUUID(), year, status: 'draft', versions: [], history: [] }));
    if (n.versions.length && JSON.stringify(n.versions.at(-1).sections) === JSON.stringify(sections)) return notesView(year, fundOf(body.fund));
    if (n.versions.length >= 300) fail('The notes have 300 versions already.');
    const v = { n: (n.versions.at(-1)?.n || 0) + 1, sections, by: user.name, byId: user.id, at: iso() };
    n.versions.push(v);
    n.history.push({ action: `Saved version ${v.n}`, by: user.name, at: v.at });
    fx.audit(user, `Saved the Notes to the Financial Statements for ${year} (version ${v.n})`, { kind: 'statements' });
    save();
    return notesView(year, fundOf(body.fund));
  });
  route('POST', '/api/finance/statements/notes/finalize', 'finance:finance.accounts', ({ user, body }) => {
    const year = yearOf(body.fy);
    if (year >= Number(fx.today().slice(0, 4))) fail(`${year} is not over yet: finalize its notes in January ${year + 1} or later.`);
    const n = notesOf(year);
    if (!n?.versions.length) fail('Save the notes first.');
    if (n.status === 'final') fail(`The notes for ${year} are already final.`);
    // Every entry of the year to Accumulated Surplus/(Deficit) says what it is (an error, a change in
    // policy, a transfer...), so the SCNA/E and its note are not guessed.
    const untagged = changes('', `${year}-01-01`, `${year}-12-31`).entries.filter((e) => e.tag === 'untagged');
    if (untagged.length) fail(`Tag the ${untagged.length === 1 ? 'entry' : `${untagged.length} entries`} to Accumulated Surplus/(Deficit) first (Financial statements → Changes in net assets/equity): JEV ${untagged.map((e) => e.jevNo).join(', ')}.`);
    // The figures are frozen with the narrative: the issued set does not change if the books do.
    n.frozen = Object.fromEntries(['', ...S().funds].map((f) => [f || 'all', noteFigures(f, year)]));
    n.status = 'final';
    n.finalVersion = n.versions.at(-1).n;
    n.history.push({ action: `Finalized (version ${n.finalVersion})`, by: user.name, at: iso() });
    fx.audit(user, `Finalized the Notes to the Financial Statements for ${year} (version ${n.finalVersion})`, { kind: 'statements' });
    save();
    return notesView(year, fundOf(body.fund));
  });
  route('POST', '/api/finance/statements/notes/reopen', 'finance:finance.accounts', ({ user, body }) => {
    const year = yearOf(body.fy);
    const n = notesOf(year);
    if (n?.status !== 'final') fail(`The notes for ${year} are not final.`);
    const reason = text(body.reason, 300) || fail('Give the reason for reopening the notes.');
    n.status = 'draft';
    delete n.frozen;
    n.history.push({ action: 'Reopened', reason, by: user.name, at: iso() });
    fx.audit(user, `Reopened the Notes to the Financial Statements for ${year}: ${reason}`, { kind: 'statements' });
    save();
    return notesView(year, fundOf(body.fund));
  });
}

// Demo: the beginning balances the demo posts on January 1 are tagged as opening entries, so the
// statements start the year from them (and they are not counted as cash received or as a change
// in net assets/equity during the year).
export function statementsDemo({ data, A, Y }) {
  for (const j of data.finJournals.filter((x) => x.status === 'posted' && x.date === `${Y}-01-01` && /^Beginning balance/.test(x.particulars))) {
    A.put(`/api/finance/statements/entry-tags/${j.id}`, { tag: 'opening' });
  }
}

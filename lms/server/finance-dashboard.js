// ATLAS Finance – the dashboard ("Waiting for you", the day sheet), for each finance office.
//
// One response describes the whole page in words, from stored records only: the sheet (each piece
// of waiting work with its amount or count, where it lives and its age in words, grouped by time,
// never by office), the work on its way to the person (under a rule), the desk blocks beside and
// under the sheet, and the side sheets a line opens. public/js/finance/views/dashboard.js renders it.
//
// Each office's part follows its permission, as the module screens do:
//   cash      finance.collect (receipts, deposits, orders of payment), finance.disburse (vouchers to pay)
//   accounts  finance.accounts (Box C, journal entries, month-end)
//   budget    finance.budget (Box B, plans over their allocation, realignments sent)
//   supply    finance.procure / finance.inventory / finance.property (orders, requisitions, stock, property)
//   approve   finance.approve (Box D and every other approval)
// Someone with several offices' permissions gets one sheet: the lines of all of them, grouped by time.
//
// A side sheet's actions only call the module's existing endpoints (each with its own checks); where
// the action needs a form the module screen has (Box C's attachments, a deposit slip), the button
// opens that screen instead.
import { userCan, ROLES } from '../shared/roles.js';
import { round2, sum, fundName, peso, ACCT } from '../shared/finance.js';
import { localDate } from './util.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ----- Words -----
export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-PH')} ${n === 1 ? one : many}`;
const ymdParts = (ymd) => ymd.split('-').map(Number);
export const dayMonth = (ymd) => {
  const [, m, d] = ymdParts(ymd);
  return `${d} ${MONTHS[m - 1]}`;
};
export const daysBetween = (a, b) => Math.round((Date.UTC(...ymdParts(b).map((v, i) => (i === 1 ? v - 1 : v))) - Date.UTC(...ymdParts(a).map((v, i) => (i === 1 ? v - 1 : v)))) / 86400000);
export const addDays = (ymd, n) => {
  const [y, m, d] = ymdParts(ymd);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
};
const weekday = (ymd) => {
  const [y, m, d] = ymdParts(ymd);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};
// A date said from today: "today", "yesterday", "tomorrow", else "2 December".
export const dayWord = (ymd, today) => {
  const n = daysBetween(today, ymd);
  return n === 0 ? 'today' : n === -1 ? 'yesterday' : n === 1 ? 'tomorrow' : dayMonth(ymd);
};
// An age from hours: "under an hour", "17 hours", "1 day", "24 days".
export const ageWords = (hours) => {
  const h = Math.max(0, Number(hours) || 0);
  if (h < 1) return 'under an hour';
  if (h < 24) return plural(Math.floor(h), 'hour');
  return plural(Math.floor(h / 24), 'day');
};
// In days from today: "in 14 days", "tomorrow", "today", "3 days late".
export const dueWords = (days) => (days < 0 ? `${plural(-days, 'day')} late` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${plural(days, 'day')}`);
// One rule for due dates on every dashboard (public/js/dash.js dueTone): due today or past is late (red), due within
// SOON_DAYS is soon (amber, gold on a date list), anything later is plain. Amber never means "old".
export const SOON_DAYS = 7;
export const dueTone = (daysLeft) => (daysLeft == null || Number.isNaN(daysLeft) ? '' : daysLeft < 0 ? 'late' : daysLeft <= SOON_DAYS ? 'soon' : '');
// When a collection report must be at the bank: deposited intact within the setting's days of the report. Due
// today counts as late, as on every dashboard ("due today", red). The ATLAS home says the same line with this rule:
// depositDue('2026-12-16', 1, '2026-12-17') → { due: '2026-12-17', left: 0, late: false, when: 'due today', tone: 'soon' }.
export function depositDue(reportDate, depositDays, today) {
  const due = addDays(reportDate, depositDays);
  const left = daysBetween(today, due);
  return {
    due, left, late: left < 0,
    when: left < 0 ? `${plural(-left, 'day')} late` : left === 0 ? 'due today' : `due ${dayWord(due, today)}`,
    whenNote: left < 0 ? `due ${dayMonth(due)}` : '',
    tone: dueTone(left),
  };
}
// A unit in the plural: "boxes", "reams", "pieces".
const units = (u) => (/(s|x|z|ch|sh)$/.test(u) ? `${u}es` : `${u}s`);
const monthOf = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];
const prevMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const nextMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
// Lower-case the first letter of a phrase used mid-sentence, but not of an acronym ("LCD projector").
// An office's name in a sentence: "the Library", "the Office of the Registrar".
const theOffice = (name) => (/^the\b/i.test(name || '') ? `the ${name.slice(4)}` : `the ${name || 'office'}`);
const lower1 = (s) => (s && !/^[A-Z0-9]{2}/.test(s) ? s[0].toLowerCase() + s.slice(1) : s || '');
// A fee's name as words in a sentence: "Certificate of Good Moral Character ×1 (DR2026-00006)" → "certificate of good moral character".
const feeWords = (s) => s.replace(/ ×\d+.*$/, '').replace(/ \(.*$/, '').replace(/\b([A-Z])([a-z]+)\b/g, (_, a, b) => a.toLowerCase() + b);
const pct1 = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

// The offices a person works in, from their finance permissions (the order of the sheet's tie-breaks).
export function officesOf(user) {
  const out = [];
  if (userCan(user, 'finance.collect') || userCan(user, 'finance.disburse')) out.push('cash');
  if (userCan(user, 'finance.accounts')) out.push('accounts');
  if (userCan(user, 'finance.budget')) out.push('budget');
  if (['finance.procure', 'finance.inventory', 'finance.property'].some((p) => userCan(user, p))) out.push('supply');
  if (userCan(user, 'finance.approve')) out.push('approve');
  return out;
}

export function dashboardFor(fx, user, { campusId = null } = {}) {
  const D = fx.data();
  const S = fx.S();
  const ctx = fx.ctx;
  const t = fx.today();
  const now = ctx.now();
  const nowIso = now.toISOString();
  const year = fx.fy();
  const may = (p) => userCan(user, p);
  const offices = officesOf(user);
  const routing = ctx.financeRouting;
  const limitDays = routing.overdueDays();
  const hoursSince = (iso) => Math.max(0, (now - Date.parse(iso)) / 3600000);
  const hoursSinceDay = (ymd) => Math.max(0, daysBetween(ymd, t) * 24);
  // How long a document has been held, in calendar days from the day it arrived, and that day as the age's note:
  // "26 days" · "since 21 November". Under a day it is said in hours, with no note ("17 hours").
  // A stored time as the school's own date (a time saved in UTC can fall on the day before).
  const localDay = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : localDate(new Date(v)));
  const arrivedOn = (hours) => localDate(new Date(now.getTime() - hours * 3600000));
  const heldFor = (hours) => (hours < 24 ? ageWords(hours) : plural(Math.max(1, daysBetween(arrivedOn(hours), t)), 'day'));
  const sinceOf = (hours) => (hours < 24 ? '' : `since ${dayMonth(arrivedOn(hours))}`);
  // A document's age from the earlier of when it was saved and the date it bears (records entered after the fact).
  const ageOf = (iso, ymd) => Math.max(iso ? hoursSince(iso) : 0, ymd ? hoursSinceDay(ymd) : 0);
  // When an office sent a document on (from the routing log), else a stored time.
  const leftOffice = (kind, doc, code, fallback) => routing.stops(kind, doc).filter((s) => s.office === code && s.leftAt).map((s) => s.leftAt).at(-1) || fallback;
  const where = (kind, doc) => routing.where(kind, doc);
  const head = fx.signatory('head');
  const headTitle = head.title ? head.title.replace(/^University /, '') : 'approving officer';
  // "with the University President", "with the Accounting Office"
  const withWhom = (code) => {
    if (code === 'HEAD') return `with the ${headTitle}`;
    const name = routing.officeName(code);
    return `with ${/^(the|office)\b/i.test(name) ? '' : 'the '}${name}`.replace(/with Office/, 'with the Office');
  };
  const officeName = (code) => fx.office(code)?.name || code || '';
  // A document passed on (on its way, sent up, certified and not yet paid): its age where it is now first, the day it
  // counts from under it, and where it is in the detail: "25 days" · "since 22 November" · "… · with the President".
  const passedLine = (hours, detail, place) => ({ when: heldFor(hours), whenNote: sinceOf(hours), detail: [detail, place].filter(Boolean).join(' · ') });
  const advances = may('finance.disburse') || may('finance.accounts') ? ctx.financeCash.advances() : [];

  const items = []; // the sheet's lines
  const passed = []; // [{ office, intro, lines }]
  const notes = []; // closing sentences on the sheet
  const panels = [];
  const rail = []; // [{ office, rank, block }]
  const below = [];
  const sums = [];
  // The cashier's figure is what is paid out; the other offices see the voucher's full amount. Where the two differ,
  // the cashier's line says which it is ("net of tax"); the side sheets of the other offices give both.
  const netOf = (d) => {
    const off = round2(d.gross - d.net);
    if (off < 0.005) return '';
    const tax = Number(d.taxTotal) || 0;
    return `net of ${tax <= 0 ? 'deductions' : Math.abs(off - tax) < 0.005 ? 'tax' : 'tax and deductions'}`;
  };
  const add = (it) => items.push({ quiet: false, where: '', detail: '', when: '', whenNote: '', tone: '', panel: '', ...it });

  // ===== Shared: cash by fund, the NCA that lapses =====
  const cash = S.funds.map((fund) => {
    const b = fx.balances({ fund, code: (c) => c.startsWith('101') });
    return { fund, name: fundName(fund), total: sum(Object.values(b), (x) => x.balance), accounts: Object.entries(b).filter(([, x]) => x.balance).map(([code, x]) => ({ code, title: fx.accountTitle(code), balance: x.balance })) };
  });
  const nca = ctx.financeBudget.ncaOpen(t);
  // The NCA valid until the nearest date, with what is still unused: it lapses then unless paid out.
  const lapse = (() => {
    if (!nca.open.length) return null;
    const until = nca.open.map((n) => n.until).sort()[0];
    const left = round2(sum(nca.open.filter((n) => n.until === until), (n) => n.left));
    return { until, left, days: daysBetween(t, until) };
  })();
  const lapseSoon = lapse && lapse.days <= 31;
  // Its colour follows the one rule for due dates: red on the day, amber within 7 days, plain before (the words say when).
  const lapseTone = lapse ? dueTone(lapse.days) : '';
  const lapseWords = lapse ? `${peso(lapse.left)} of the NCA lapses on ${dayMonth(lapse.until)}, ${dueWords(lapse.days)}.` : '';

  const cashBlock = (rank, office, link) => {
    const total = round2(sum(cash, (f) => f.total));
    const shown = cash.slice(0, 3);
    return {
      office, rank, where: 'below',
      block: {
        id: 'cash', title: 'Cash by fund', total: peso(total), link,
        parts: [
          { weight: { parts: shown.map((f) => ({ value: Math.max(0, f.total) })), label: shown.map((f) => `Fund ${f.fund}, ${total > 0 && f.total > 0 ? `${Math.round((f.total / total) * 100)} percent` : 'none'}`).join('; ') } },
          {
            folds: cash.map((f, i) => ({
              id: `fund${f.fund}`, key: i < 3 ? i : null, label: `Fund ${f.fund}`, detail: `${f.name}${total > 0 && f.total > 0 ? ` · ${Math.round((f.total / total) * 100)}%` : ''}`, n: peso(f.total),
              rows: f.accounts.map((a) => {
                const bank = S.bankAccounts.find((b) => b.code === a.code && b.fund === f.fund);
                const lapsing = lapseSoon && f.fund === '01' && a.code === ACCT.cashMds;
                const nca = lapsing ? `unused NCA, lapses ${dayMonth(lapse.until)}` : '';
                return { title: a.title, detail: [bank ? `${bank.name} ${bank.number}` : '', reconciledThrough(a.code, f.fund), lapseTone ? '' : nca].filter(Boolean).join(' · '), flag: lapseTone ? nca : '', flagTone: lapseTone, n: peso(a.balance), href: `#/ledger/${a.code}?fund=${f.fund}` };
              }),
              empty: f.accounts.length ? '' : 'No cash in this fund yet.',
            })),
          },
        ],
      },
    };
  };
  // "reconciled through October" for a bank account (Bank reconciliation saves one per account, fund and month).
  function reconciledThrough(code, fund) {
    if (!may('finance.accounts')) return '';
    const months = D.finBankRecons.filter((r) => r.code === code && r.fund === fund).map((r) => r.month).sort();
    if (!S.bankAccounts.some((b) => b.code === code && b.fund === fund)) return '';
    return months.length ? `reconciled through ${monthOf(months.at(-1))}` : 'not yet reconciled';
  }

  let cashToSettle = 0;
  // ===== Cash: the collecting and disbursing officer =====
  if (offices.includes('cash')) {
    let toSettle = 0;
    if (may('finance.collect')) {
      // Collection reports not yet deposited: deposited intact within the setting's days.
      for (const c of D.finRcds.filter((x) => !x.deposit && !x.cancelled).sort((a, b) => a.date.localeCompare(b.date))) {
        const rule = depositDue(c.date, S.depositDays, t);
        const { due, left } = rule;
        const bank = S.bankAccounts.find((b) => b.fund === c.fund);
        toSettle += c.total;
        const receipts = D.finReceipts.filter((r) => r.rcdId === c.id).sort((a, b) => a.no.localeCompare(b.no));
        const later = D.finReceipts.filter((r) => r.status === 'issued' && !r.rcdId && r.fund === c.fund && r.collectorId === c.collectorId);
        const jev = fx.byId(D.finJournals, c.journalId)?.jevNo || '';
        add({
          id: `rcd-${c.id}`, office: 'cash', kind: 'deposit', bucket: rule.late ? 'late' : 'today', sort: left - 1000, // the bank first: collections go in intact
          amount: c.total, fig: peso(c.total), title: 'Collection report to deposit',
          detail: `Report ${c.no}, made ${dayWord(c.date, t)}${bank ? ` · goes to ${bank.name} intact` : ' · deposited intact'} ${S.depositDays === 1 ? 'by the next day' : `within ${plural(S.depositDays, 'day')}`}`,
          when: rule.when, whenNote: rule.whenNote, tone: rule.tone,
          href: `#/rcds/${c.id}`, panel: `rcd-${c.id}`,
        });
        panels.push({
          id: `rcd-${c.id}`, fig: peso(c.total), title: `Collection report ${c.no} to deposit`,
          why: left < 0 ? `${plural(-left, 'day')} late: collections are deposited intact within ${plural(S.depositDays, 'day')} of the report.` : left === 0 ? `Due at the bank today: collections are deposited intact within ${plural(S.depositDays, 'day')} of the report.` : `Due at the bank ${dayWord(due, t)}.`,
          whyLate: left < 0,
          parts: [
            { kv: [['Reported', `${weekday(c.date)} ${dayMonth(c.date)}${c.collectorId === user.id ? ', by you' : `, by ${fx.byId(D.users, c.collectorId)?.name || 'the collector'}`}`], ['Fund', `${c.fund}, ${fundName(c.fund)}`], bank ? ['Deposit to', `${bank.name}, ${bank.number}`] : null, jev ? ['Journal entry', jev] : null].filter(Boolean) },
            { h: plural(receipts.length, 'Receipt in this report', 'Receipts in this report').replace(/^\d+ /, '') },
            { rows: receipts.map((r) => ({ title: `O.R. ${r.no} · ${r.payorName}`, detail: `${dayMonth(r.date)} · ${r.lines.map((l) => `${lower1(l.description.replace(/ \(.*$/, ''))} ${peso(l.amount)}`).join(', ')}`, n: r.status === 'issued' ? peso(r.total) : 'cancelled' })) },
            ...(later.length ? [{ h: 'Not in this report' }, { say: { text: `The ${plural(later.length, 'receipt')} issued since then, ${peso(sum(later.filter((r) => r.status === 'issued'), (r) => r.total))}, go in your next report.` }, link: { href: '#/rcds', label: 'Prepare it' } }] : []),
          ],
          actions: [{ label: 'Record the deposit', href: `#/rcds/${c.id}`, primary: true }, { label: 'Print the report', href: `#/print/rcd/${c.id}` }],
        });
      }
      // Receipts not yet on a report (the collector's own: a report is of one's own receipts).
      const mine = D.finReceipts.filter((r) => r.collectorId === user.id && !r.rcdId && r.status === 'issued').sort((a, b) => a.no.localeCompare(b.no));
      if (mine.length) {
        const oldest = mine.map((r) => r.date).sort()[0];
        const total = sum(mine, (r) => r.total);
        toSettle += total;
        add({
          id: 'unreported', office: 'cash', kind: 'receipts', bucket: 'today', sort: -daysBetween(oldest, t),
          amount: total, fig: peso(total), title: `${plural(mine.length, 'receipt')} not yet reported`,
          detail: `O.R. ${mine[0].no}${mine.length > 1 ? ` to ${mine.at(-1).no}` : ''} · next: prepare the report of collections and deposits`,
          when: oldest < t ? plural(daysBetween(oldest, t), 'day') : 'today', whenNote: oldest < t ? `since ${dayMonth(oldest)}` : '', href: '#/rcds',
        });
      }
      // Orders of payment at the window.
      const orders = ctx.invoke(user, 'GET', '/api/finance/orders-of-payment?status=open').rows || [];
      if (orders.length) {
        const owed = sum(orders, (o) => o.balance);
        add({
          id: 'orders', office: 'cash', kind: 'orders', bucket: 'today', sort: 50,
          amount: null, fig: plural(orders.length, 'order'), title: 'Orders of payment to receive',
          detail: `${peso(owed)} in all · receive each when the payor comes`, href: '#/orders',
        });
        sums.push({ office: 'cash', text: `${plural(orders.length, 'order')} at the window` });
      }
    }
    if (may('finance.disburse')) {
      const toPay = D.finDvs.filter((d) => d.status === 'approved');
      for (const d of toPay) {
        const since = d.approvedBy?.at || d.createdAt;
        const h = hoursSince(since);
        toSettle += d.net;
        add({
          id: `pay-${d.id}`, office: 'cash', kind: 'pay', bucket: h > limitDays * 24 ? 'late' : 'today', sort: -h, days: h / 24 - limitDays,
          amount: d.net, fig: peso(d.net), title: `DV ${d.no} to pay`, detail: [fx.cardName(d.payeeId), netOf(d), d.mode === 'ada' ? 'by LDDAP-ADA' : d.mode === 'check' || d.mode === 'bank' ? 'by check' : d.mode].filter(Boolean).join(' · '),
          when: heldFor(h), whenNote: `approved ${dayWord(localDay(since), t)}`, tone: h > limitDays * 24 ? 'late' : '', href: `#/dvs/${d.id}`,
        });
      }
      // On its way: certified (with the approving officer) and submitted (with Accounting).
      const coming = D.finDvs.filter((d) => d.status === 'certified' || (d.status === 'draft' && d.submitted));
      if (coming.length) {
        passed.push({
          office: 'cash', strong: toPay.length ? '' : 'No approved voucher is waiting to be paid.', introSum: 'On its way to you, {sum} net:',
          lines: coming.sort((a, b) => (b.status === 'certified') - (a.status === 'certified')).map((d) => {
            const w = where('dv', d);
            const h = w ? w.hours : hoursSince((d.status === 'certified' && d.certifiedBy?.at) || d.createdAt);
            const detail = [fx.cardName(d.payeeId), netOf(d), d.mode === 'ada' ? 'LDDAP-ADA' : d.mode === 'check' || d.mode === 'bank' ? `${fx.cashAccount(d.fund, d.mode, d.bankId) === ACCT.cashMds ? 'MDS check' : 'check'}` : d.mode].filter(Boolean).join(' · ');
            return { id: `incoming-${d.id}`, quiet: true, one: true, amount: d.net, fig: peso(d.net), title: d.no ? `DV ${d.no}` : 'Voucher not yet numbered', ...passedLine(h, detail, w ? withWhom(w.office) : d.status === 'certified' ? 'for approval' : 'for certification'), href: `#/dvs/${d.id}` };
          }),
        });
      } else if (!toPay.length && offices.length === 1) {
        notes.push({ office: 'cash', text: 'No approved voucher is waiting to be paid, and none is on its way.' });
      }
      if (lapseSoon) notes.push({ office: 'cash', warn: true, tone: lapseTone, strong: lapseWords, text: 'Checks and ADAs paid from it must be issued before then.', key: 'nca' });
    }
    cashToSettle = toSettle;
  }

  // Cash advances past their liquidation date: the disbursing and the accounting office settle them.
  if (advances.length) {
    for (const a of advances.filter((x) => x.overdue)) {
      const late = daysBetween(a.due, t);
      if (offices.includes('cash')) cashToSettle += a.outstanding;
      add({
        id: `adv-${a.id}`, office: may('finance.accounts') && !offices.includes('cash') ? 'accounts' : 'cash', kind: 'advance', bucket: 'late', sort: -late, days: late,
        amount: a.outstanding, fig: peso(a.outstanding), title: 'Cash advance to liquidate',
        detail: `${a.payee} · ${lower1(a.particulars || a.typeLabel || 'cash advance')}, granted ${dayMonth(a.paidDate)}`, // no new advance until it is settled: said in its side sheet
        when: plural(late, 'day'), whenNote: `due ${dayMonth(a.due)}`, tone: 'late', href: '#/advances', panel: `adv-${a.id}`,
      });
      const days = addDays(a.paidDate, S.liquidationDays?.[a.advanceType] || 0) === a.due ? S.liquidationDays[a.advanceType] : 0;
      panels.push({
        id: `adv-${a.id}`, fig: peso(a.outstanding), title: `Cash advance of ${a.payee}`,
        why: `${plural(late, 'day')} past its liquidation date, ${dayMonth(a.due)}${days ? `: an advance for ${lower1(a.typeLabel || 'this purpose')} is liquidated within ${plural(days, 'day')}` : ''}.`, whyLate: true,
        context: `Until it is settled, no new advance can be given to ${a.payee}.`,
        parts: [
          { kv: [['Voucher', a.no ? `DV ${a.no}` : 'not numbered'], ['For', a.particulars || a.typeLabel || ''], ['Paid', dayMonth(a.paidDate)], ['Amount', peso(a.amount)], ['Liquidated', a.liquidated ? peso(a.liquidated) : 'nothing yet'], ['Refunded', a.refunded ? peso(a.refunded) : 'nothing yet'], ['Still out', peso(a.outstanding)]] },
          { h: 'To settle it' },
          { say: { text: `${a.payee} hands in a liquidation report with the receipts and refunds what was not spent; the cashier issues an official receipt for the refund, and ${may('finance.accounts') ? 'you post' : 'the accounting office posts'} the liquidation on Cash advances.` } },
        ],
        actions: [{ label: may('finance.accounts') ? 'Post the liquidation' : 'Open Cash advances', href: '#/advances', primary: true }, { label: 'Open the voucher', href: `#/dvs/${a.id}` }],
      });
    }
  }

  if (cashToSettle) sums.unshift({ office: 'cash', text: `${peso(round2(cashToSettle))} to settle` });

  // ===== Accounts: the Chief Accountant =====
  if (offices.includes('accounts')) {
    const toCertify = D.finDvs.filter((d) => d.status === 'draft' && d.submitted);
    for (const d of toCertify) {
      const w = where('dv', d);
      const h = w && w.state === 'with' && w.office === 'ACCOUNTING' ? w.hours : hoursSince(d.createdAt);
      const late = h > limitDays * 24;
      add({
        id: `boxc-${d.id}`, office: 'accounts', kind: 'certify', bucket: late ? 'late' : 'waiting', sort: -h, days: h / 24 - limitDays,
        amount: d.gross, fig: peso(d.gross), title: 'Voucher to certify, Box C', detail: `${fx.cardName(d.payeeId)} · ${lower1(d.particulars)}`,
        when: heldFor(h), whenNote: sinceOf(h), tone: late ? 'late' : '', href: `#/dvs/${d.id}`, panel: `boxc-${d.id}`,
      });
      panels.push(boxCPanel(d, h));
    }
    const drafts = D.finJournals.filter((j) => j.status === 'draft');
    for (const j of drafts) {
      const amt = round2(sum(j.lines, (l) => l.debit || 0));
      const h = ageOf(j.createdAt, j.date);
      // The entry's own date is said only when the age counts from another day ("since 16 December" says it already).
      const dated = sinceOf(h) === `since ${dayMonth(j.date)}` ? '' : `, dated ${dayMonth(j.date)}`;
      add({
        id: `jev-${j.id}`, office: 'accounts', kind: 'journal', bucket: 'waiting', sort: -h,
        amount: amt, fig: peso(amt), title: 'Draft journal entry to post', detail: `${j.particulars}${dated} · post it or delete it`,
        when: heldFor(h), whenNote: sinceOf(h), href: `#/journals/${j.id}`,
      });
    }
    // Month-end: the last month before this one, if it is not closed yet.
    const lastMonth = prevMonth(t.slice(0, 7));
    if (!S.lockedThrough || S.lockedThrough < lastMonth) {
      const accts = S.bankAccounts;
      const done = accts.filter((b) => D.finBankRecons.some((r) => r.code === b.code && r.fund === b.fund && r.month === lastMonth));
      const open = accts.filter((b) => !done.includes(b));
      if (open.length) {
        add({
          id: 'recon', office: 'accounts', kind: 'recon', bucket: 'close', sort: 0,
          amount: null, fig: plural(open.length, 'account'), title: 'Bank accounts to reconcile',
          detail: open.length > 2 ? `Enter each account's statement balance for ${monthOf(lastMonth)}` : `${open.map((b) => b.name).join(' and ')} · enter each statement balance for ${monthOf(lastMonth)}`,
          when: `${done.length} of ${accts.length} done`, href: `#/bank-recon?month=${lastMonth}`,
        });
      }
      const far4 = D.finCashReports.filter((r) => r.kind === 'far4' && r.params?.from?.startsWith(lastMonth));
      if (!far4.length) {
        const paid = round2(sum(D.finDvs.filter((d) => d.status === 'paid' && d.paidDate?.startsWith(lastMonth)), (d) => d.net));
        add({
          id: 'far4', office: 'accounts', kind: 'report', bucket: 'close', sort: 1,
          amount: paid, fig: peso(paid), title: 'Report of disbursements, FAR No. 4, to prepare',
          detail: `${monthOf(lastMonth)} · the disbursements of the month, by fund`, href: '#/cash-reports?tab=far4',
        });
      }
    }
    // Certified, not yet paid: where each voucher is now.
    const out = D.finDvs.filter((d) => d.status === 'certified' || d.status === 'approved');
    if (out.length) {
      passed.push({
        office: 'accounts', strong: '', intro: 'Certified by your office, not yet paid:',
        lines: out.map((d) => {
          const w = where('dv', d);
          const certified = leftOffice('dv', d, 'ACCOUNTING', d.certifiedBy?.at || d.date);
          const h = w ? w.hours : hoursSince(d.approvedBy?.at || certified);
          return { id: `out-${d.id}`, quiet: true, one: true, amount: d.gross, fig: peso(d.gross), title: `DV ${d.no}`, ...passedLine(h, `${fx.cardName(d.payeeId)} · certified ${dayMonth(localDay(certified))}`, w ? withWhom(w.office) : d.status === 'approved' ? 'with the cashier, to pay' : 'for approval'), href: `#/dvs/${d.id}` };
        }),
      });
    }
    const own = items.filter((i) => i.office === 'accounts' && i.amount != null && i.kind !== 'report');
    if (own.length) sums.push({ office: 'accounts', text: `${peso(sum(own, (i) => i.amount))} in ${plural(own.length, 'document')}` });
    const steps = items.filter((i) => i.office === 'accounts' && i.bucket === 'close').length;
    if (steps) sums.push({ office: 'accounts', text: `${plural(steps, 'step')} to close ${monthOf(prevMonth(t.slice(0, 7)))}` });
  }

  function boxCPanel(d, hours) {
    const ors = fx.byId(D.finObligations, d.orsId);
    const cashNow = fx.cashAvailable(d.fund, d.mode, d.bankId, d.id, d.officerId);
    const list = routing.checklist(d);
    const covers = d.net <= cashNow.available;
    const taxed = round2(d.gross - d.taxTotal - sum(d.deductions || [], (x) => x.amount));
    return {
      id: `boxc-${d.id}`, fig: peso(d.gross), title: 'Voucher to certify, Box C',
      why: `With your office for ${heldFor(hours)}${sinceOf(hours) ? `, ${sinceOf(hours)}` : ''}${hours > limitDays * 24 ? `; the limit is ${plural(limitDays, 'day')}.` : `: within the ${limitDays}-day limit.`}`, whyLate: hours > limitDays * 24,
      context: `Prepared by ${d.createdBy}${d.officeName || d.office ? ` for ${officeName(d.office)}` : ''}.`,
      parts: [
        { kv: [['Payee', fx.cardName(d.payeeId)], ['For', d.particulars], ['Amount', peso(d.gross)], ['Tax withheld', d.taxTotal ? peso(d.taxTotal) : 'none'], ['Net to pay', `${peso(d.net)}, ${d.mode === 'ada' ? 'by LDDAP-ADA' : d.mode === 'cash' ? 'in cash' : 'by check'}`], ors ? ['Charged to', `${ors.form} ${ors.no || '(not yet numbered)'} · Fund ${d.fund}, ${ors.lines.map((l) => l.cls).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`] : null].filter(Boolean) },
        { h: 'What Box C certifies' },
        {
          rows: [
            { title: 'Cash is available', detail: `${cashNow.title}: ${peso(cashNow.available)} free after the vouchers already approved`, n: covers ? 'covers it' : `short ${peso(round2(d.net - cashNow.available))}`, tone: covers ? '' : 'late' },
            { title: 'The amount is right', detail: `${peso(d.gross)} less ${peso(round2(d.gross - taxed))} withheld and deducted is ${peso(taxed)}`, n: Math.abs(taxed - d.net) < 0.005 ? 'matches' : 'check it', tone: Math.abs(taxed - d.net) < 0.005 ? '' : 'late' },
            { title: 'Supporting documents', detail: list.missing.length ? `Missing: ${list.missing.join(', ')}` : `${plural(list.items.filter((i) => i.met).length, 'requirement')} of ${list.typeLabel.toLowerCase()} met`, n: list.missing.length ? `${list.missing.length} missing` : 'yours to check' },
          ],
        },
        { h: 'After you certify' },
        { say: { text: `It is numbered and goes to the ${headTitle} for approval (Box D), then to the cashier to pay.` } },
      ],
      actions: [{ label: 'Certify on the voucher', href: `#/dvs/${d.id}`, primary: true }, { label: 'Close', close: true }],
    };
  }

  // ===== Budget: Box B, plans over their allocation, realignments sent =====
  let planBudget = null;
  const plans = () => (planBudget ||= ctx.invoke(user, 'GET', '/api/finance/planning/budget'));
  if (offices.includes('budget')) {
    const pending = D.finObligations.filter((o) => o.status === 'draft' && o.submitted);
    for (const o of pending) {
      const cover = ctx.financeBudget.coverage(o);
      const ok = cover.every((c) => c.covered);
      const w = where('ors', o);
      const h = w && w.state === 'with' && w.office === 'BUDGET' ? w.hours : hoursSince(o.createdAt);
      const first = cover[0];
      const late = h > limitDays * 24;
      // The age first; whether the allotment covers it is said in the detail (red, and said "Not covered", when it does not).
      add({
        id: `boxb-${o.id}`, office: 'budget', kind: 'obligate', bucket: late ? 'late' : 'waiting', sort: -h, days: h / 24 - limitDays,
        amount: o.amount, fig: peso(o.amount), title: `Obligation request to certify, Box B`,
        detail: `${fx.cardName(o.payeeId)} · ${lower1(o.particulars)}${!ok ? ` · ${peso(sum(cover, (c) => c.short))} short: the allotment does not cover it` : first ? (first.share ? ` · the ${first.share.officeName}'s share of Fund ${first.fund}, ${first.cls} has ${peso(first.share.balance)} free` : ` · Fund ${first.fund}, ${first.cls} has ${peso(first.free)} free`) : ''}`,
        when: heldFor(h), whenNote: sinceOf(h), tone: late || !ok ? 'late' : '', said: !ok && !late ? 'Not covered' : null, href: `#/obligations/${o.id}`, panel: `boxb-${o.id}`,
      });
      panels.push(boxBPanel(o, cover, h));
    }
    for (const of of plans().offices.filter((x) => x.over.length)) {
      const over = round2(sum(of.over, (x) => x.amount));
      add({
        id: `over-${of.office}`, office: 'budget', kind: 'plan', bucket: 'plans', sort: -over,
        amount: over, fig: peso(over), title: `${of.officeName} plans more than it was given`,
        detail: `Procurement plan ${peso(of.planned)} against ${peso(of.allocated)} allocated · ${of.obligated ? `${peso(of.obligated)} obligated so far` : 'nothing obligated yet'} · realign, or ask the office to trim`,
        when: of.allocated > 0 ? `${pct1(over, of.allocated)}% over` : 'nothing allocated', href: `#/plan-budget?office=${of.office}`,
      });
    }
    const sent = D.finRealignments.filter((r) => r.status === 'submitted' && r.preparedBy?.userId === user.id);
    if (sent.length) {
      passed.push({
        office: 'budget', strong: '', intro: 'Sent by you, not yet approved:',
        lines: sent.map((r) => ({ id: `sent-${r.id}`, quiet: true, one: true, amount: r.amount, fig: peso(r.amount), title: `Realignment ${r.no}`, ...passedLine(ageOf(r.createdAt, r.date), `To ${r.to.papName} ${r.to.cls}, for ${lower1(r.reason)}`, withWhom('HEAD')), href: `#/realignments/${r.id}` })),
      });
    }
    if (lapseSoon && !notes.some((n) => n.key === 'nca')) {
      const paidOut = round2(nca.received - sum(nca.open, (n) => n.left));
      notes.push({ office: 'budget', warn: true, tone: lapseTone, strong: lapseWords, text: `Of ${peso(nca.received)} received this year, ${peso(Math.max(0, paidOut))} has been paid out; what is unpaid goes back to the Treasury.`, key: 'nca', link: { href: '#/budget?tab=ncas', label: 'What can still be paid' } });
    }
    const n1 = pending.length;
    const n2 = items.filter((i) => i.kind === 'plan').length;
    if (n1) sums.push({ office: 'budget', text: `${plural(n1, 'request')} to certify` });
    if (n2) sums.push({ office: 'budget', text: `${plural(n2, 'plan')} over ${n2 === 1 ? 'its' : 'their'} allocation` });
  }

  function boxBPanel(o, cover, hours) {
    const ok = cover.every((c) => c.covered);
    const parts = [{ kv: [['Payee', fx.cardName(o.payeeId)], ['For', o.particulars], ['Office', officeName(o.office) || 'none given'], ...cover.map((c) => ['Charged to', `${c.ref || 'Allotment'} · Fund ${c.fund}, ${c.cls}${c.papName ? `, ${c.papName}` : ''}`])] }];
    for (const c of cover) {
      parts.push({ h: 'Does the allotment cover it?' });
      parts.push({ split: { used: c.obligated, adds: c.amount, whole: c.allotment, label: `${peso(c.obligated)} obligated so far and ${peso(c.amount)} for this request, of ${peso(c.allotment)}` } });
      parts.push({
        rows: [
          { key: 0, title: 'Obligated so far', n: peso(c.obligated) },
          { key: 1, title: 'This request', n: peso(c.amount) },
          { title: c.covered ? 'Free after it' : 'Short', n: c.covered ? peso(round2(c.free - c.amount)) : peso(c.short), tone: c.covered ? '' : 'late', strong: true },
        ],
      });
      if (c.share) parts.push({ say: { text: `${c.share.officeName} has ${peso(c.share.balance)} left of the ${peso(c.share.allocated)} allocated to it from this allotment.`, tone: c.share.balance >= c.amount ? '' : 'late' } });
    }
    return {
      id: `boxb-${o.id}`, fig: peso(o.amount), title: 'Obligation request to certify, Box B',
      why: `With you for ${heldFor(hours)}${sinceOf(hours) ? `, ${sinceOf(hours)}` : ''}. ${ok ? 'The allotment covers it.' : `The allotment does not cover it: ${peso(sum(cover, (c) => c.short))} short.`}`, whyLate: !ok || hours > limitDays * 24,
      context: `Prepared by ${o.createdBy}${o.requestedBy?.name ? `, requested by ${o.requestedBy.name}` : ''}.`,
      parts,
      actions: ok
        ? [{ label: 'Certify and obligate…', post: `/api/finance/obligations/${o.id}/obligate`, body: {}, primary: true, done: `Certified and obligated {form} {no} · ${peso(o.amount)}.`, doneElse: `Certified and obligated the request for ${fx.cardName(o.payeeId)} · ${peso(o.amount)}.`, confirm: { title: 'Certify and obligate', ok: 'Certify and obligate', text: `Certify Box B and obligate ${peso(o.amount)} for ${fx.cardName(o.payeeId)}? It is charged against the allotment at once.` } }, { label: 'Open the request', href: `#/obligations/${o.id}` }]
        : [{ label: 'Open the request', href: `#/obligations/${o.id}`, primary: true }, { label: 'Close', close: true }],
    };
  }

  // ===== Supply and property =====
  if (offices.includes('supply')) {
    const procure = may('finance.procure');
    const inventory = may('finance.inventory');
    // Orders past their delivery date with something still owed.
    if (procure || inventory) {
      for (const o of D.finPos.filter((x) => ['approved', 'partial'].includes(x.status) && x.deliveryDate < t)) {
        const owed = o.items.map((l, i) => ({ ...l, i, left: round2(l.qty - (l.delivered || 0)) })).filter((l) => l.left > 0);
        if (!owed.length) continue;
        const value = round2(sum(owed, (l) => l.left * l.unitCost));
        const late = daysBetween(o.deliveryDate, t);
        const iars = fx.live(D.finIars).filter((x) => x.poId === o.id).sort((a, b) => a.date.localeCompare(b.date));
        const supplier = fx.cardName(o.supplierId);
        const one = owed.length === 1 ? owed[0] : null;
        const delivered = one ? round2(one.qty - one.left) : 0;
        add({
          id: `po-${o.id}`, office: 'supply', kind: 'late-po', bucket: 'late', sort: -1000 - late, days: late, // damages run: first
          amount: value, fig: peso(value), title: one ? `${plural(one.left, one.unit)} of ${lower1(one.description.split(',')[0])} still owed on PO ${o.no}` : `${plural(owed.length, 'item')} still owed on PO ${o.no}`,
          detail: `${supplier}${iars.length ? ` delivered ${one ? `${delivered} of ${one.qty} ${units(one.unit)}` : 'part of it'} on ${dayMonth(iars.at(-1).date)}` : ' has delivered nothing'} · damages run each day until the rest comes`,
          when: plural(late, 'day'), whenNote: `due ${dayMonth(o.deliveryDate)}`, tone: 'late', href: `#/pos/${o.id}`, panel: `po-${o.id}`,
        });
        panels.push(poPanel(o, owed, value, late, iars));
      }
    }
    if (procure) {
      for (const o of D.finPos.filter((x) => x.status === 'draft')) {
        const ors = fx.byId(D.finObligations, o.orsId);
        if (ors?.status === 'obligated') continue; // with the approving officer: on its way, below
        const days = daysBetween(o.date, t);
        add({
          id: `draft-${o.id}`, office: 'supply', kind: 'draft-po', bucket: days > limitDays ? 'late' : 'waiting', sort: -days, days: days - limitDays,
          amount: o.total, fig: peso(o.total), title: `PO ${o.no} has no obligation yet`,
          detail: `${fx.cardName(o.supplierId)}${o.deliveryDate ? ` · delivery due ${dayMonth(o.deliveryDate)}` : ''} · next: ${ors ? 'the budget office obligates it' : 'request the obligation'}, so the ${headTitle} can approve the order`,
          when: days > 0 ? plural(days, 'day') : 'today', whenNote: days > 0 ? `since ${dayMonth(o.date)}` : '', tone: days > limitDays ? 'late' : '', href: `#/pos/${o.id}`,
        });
      }
      const rfqs = D.finRfqs.filter((r) => r.status === 'issued' && r.deadline < t && r.quotes.length);
      if (rfqs.length) {
        add({ id: 'rfqs', office: 'supply', kind: 'rfq', bucket: 'today', sort: 5, amount: null, fig: plural(rfqs.length, 'RFQ'), title: 'Quotations to compare', detail: `${rfqs.map((r) => `RFQ ${r.no}`).join(', ')} · past the deadline: prepare the abstract of quotations`, when: `closed ${dayWord(rfqs.map((r) => r.deadline).sort()[0], t)}`, href: '#/rfqs?status=issued' });
      }
    }
    const items2 = D.finItems.filter((i) => i.active !== false).map((i) => ctx.financeSupply.itemView(i));
    if (inventory) {
      const ris = D.finRis.filter((x) => ['requested', 'approved'].includes(x.status)).sort((a, b) => a.date.localeCompare(b.date));
      if (ris.length) {
        const r = ris[0];
        const lines = r.items.map((l) => ({ ...l, item: items2.find((i) => i.id === l.itemId) || fx.byId(D.finItems, l.itemId) }));
        const short = lines.filter((l) => (l.item?.onHand ?? 0) < l.qty - (l.issued || 0));
        add({
          id: 'ris', office: 'supply', kind: 'ris', bucket: 'today', sort: -daysBetween(r.date, t),
          amount: null, fig: plural(ris.length, 'request'), title: ris.length === 1 ? 'Requisition to issue' : 'Requisitions to issue',
          detail: `${officeName(r.office)} · ${lines.map((l) => `${plural(l.qty, l.item?.unit || 'unit')} of ${lower1(l.item?.description || 'an item')}`).join(' and ')}${r.purpose ? ` for ${lower1(r.purpose)}` : ''} · ${short.length ? `${short.map((l) => lower1(l.item?.description || '')).join(', ')} not enough in stock` : lines.length > 1 ? 'all are in stock' : 'in stock'}`,
          when: r.date < t ? plural(daysBetween(r.date, t), 'day') : 'today', whenNote: r.date < t ? `since ${dayMonth(r.date)}` : '', href: ris.length === 1 ? `#/ris/${r.id}` : '#/ris?status=open',
        });
      }
    }
    const low = items2.filter((i) => i.low);
    if ((inventory || procure) && low.length) {
      const out = low.filter((i) => i.onHand <= 0);
      const rest = low.filter((i) => i.onHand > 0);
      add({
        id: 'low', office: 'supply', kind: 'low', bucket: 'today', sort: 6, amount: null, fig: plural(low.length, 'item'), title: 'Stock at or below the reorder point',
        detail: `${out.length ? `${out.map((i) => i.description).join(', ')} ${out.length === 1 ? 'is' : 'are'} out` : ''}${out.length && rest.length ? ' · ' : ''}${rest.length ? `${rest.map((i) => lower1(i.description.split(',')[0])).join(' and ')} ${rest.length === 1 ? 'is' : 'are'} low` : ''} · next: a purchase request`,
        when: out.length ? `${out.length} out of stock` : '', tone: out.length ? 'late' : '', said: '', href: '#/items?low=1',
      });
    }
    if (may('finance.property')) {
      const due = ctx.financeSupply.depreciationDue();
      if (due) {
        const m = prevMonth(t.slice(0, 7));
        add({ id: 'dep', office: 'supply', kind: 'depreciation', bucket: 'today', sort: 7, amount: null, fig: plural(due, 'item'), title: `Depreciation for ${monthOf(m)} to run`, detail: 'Property whose monthly depreciation is not yet booked', href: '#/depreciation' });
      }
    }
    // Sent up, not yet approved: requests, orders waiting for approval, disposal reports.
    const up = [];
    if (procure) {
      for (const p of D.finPrs.filter((x) => x.status === 'submitted')) {
        const w = where('pr', p);
        up.push({ id: `up-pr-${p.id}`, amount: p.total, title: `PR ${p.no}`, detail: `${officeName(p.office)} · ${lower1(p.purpose)}`, w, h: w ? w.hours : hoursSince(p.createdAt), href: `#/prs/${p.id}` });
      }
      for (const o of D.finPos.filter((x) => x.status === 'draft' && fx.byId(D.finObligations, x.orsId)?.status === 'obligated')) {
        const w = where('po', o);
        up.push({ id: `up-po-${o.id}`, amount: o.total, title: `PO ${o.no}`, detail: `${fx.cardName(o.supplierId)} · obligated, for approval`, w, h: w ? w.hours : hoursSinceDay(o.date), href: `#/pos/${o.id}` });
      }
    }
    if (may('finance.property')) {
      for (const r of D.finIirusps.filter((x) => x.status === 'reported')) {
        const items3 = r.items.filter((i) => i.status === 'reported');
        up.push({ id: `up-ii-${r.id}`, amount: round2(sum(items3, (i) => i.cost)), title: `IIRUSP ${r.no}`, detail: `${plural(items3.length, 'unserviceable item')}: ${items3.map((i) => lower1(i.description.split(',')[0])).join(' and ')}`, w: null, h: ageOf(r.reportedAt || r.createdAt, r.date), href: `#/iirusps/${r.id}` });
      }
    }
    if (up.length) {
      passed.push({
        office: 'supply', strong: '', introSum: 'Sent up, not yet approved, {sum} in all:',
        lines: up.sort((a, b) => b.h - a.h).map((u) => ({ id: u.id, quiet: true, one: true, amount: u.amount, fig: peso(u.amount), title: u.title, ...passedLine(u.h, u.detail, u.w && u.w.office !== 'SUPPLY' ? withWhom(u.w.office) : withWhom('HEAD')), href: u.href })),
      });
    }
    const lateN = items.filter((i) => i.office === 'supply' && (i.kind === 'late-po' || (i.kind === 'draft-po' && i.bucket === 'late'))).length;
    const risN = D.finRis.filter((x) => ['requested', 'approved'].includes(x.status)).length;
    if (lateN) sums.push({ office: 'supply', text: `${plural(lateN, 'order')} late` });
    if (inventory && risN) sums.push({ office: 'supply', text: plural(risN, 'requisition') });
    if (low.length && (inventory || procure)) sums.push({ office: 'supply', text: `${plural(low.length, 'item')} to reorder` });
  }

  function poPanel(o, owed, value, late, iars) {
    const ld = ctx.financeSupply.damages(o, value, late);
    const supplier = fx.cardName(o.supplierId);
    const dvs = D.finDvs.filter((d) => iars.some((i) => i.id === d.iarId) && d.status !== 'cancelled');
    return {
      id: `po-${o.id}`, fig: peso(value), title: `Still owed on PO ${o.no}`,
      why: `${plural(late, 'day')} past the delivery date, ${dayMonth(o.deliveryDate)}.`, whyLate: true,
      context: `${supplier} · ${o.mode} · ordered ${dayMonth(o.date)} for ${officeName(o.office)}.`,
      parts: [
        { h: 'What is owed' },
        { rows: owed.map((l) => ({ title: `${plural(l.left, l.unit)} of ${lower1(l.description)}`, detail: `${l.delivered || 0} of ${l.qty} delivered · ${peso(l.unitCost)} each`, n: peso(round2(l.left * l.unitCost)) })) },
        { h: 'Deliveries' },
        iars.length ? { rows: iars.map((i) => ({ title: `IAR ${i.no}, ${dayMonth(i.date)}`, detail: `Invoice ${i.invoiceNo}${i.daysLate ? ` · ${plural(i.daysLate, 'day')} late` : ' · on time'}`, n: peso(i.total) })) } : { say: { text: 'Nothing delivered yet.' } },
        { h: 'Liquidated damages' },
        { say: { text: `${peso(ld.amount)} if the rest came today: one tenth of 1% of ${peso(value)}, ${peso(ld.perDay)} a day for ${plural(late, 'day')}${ld.capReached ? ', which reaches the 10% limit of the order' : ''}. It is deducted when the rest is accepted.`, tone: 'late' } },
        ...(dvs.length ? [{ h: 'Paid on the delivered part' }, { rows: dvs.map((d) => { const w = where('dv', d); return { title: d.no ? `DV ${d.no}` : 'Voucher not yet numbered', detail: `${d.status === 'paid' ? `paid ${dayMonth(d.paidDate)}` : w ? `${withWhom(w.office)} for ${ageWords(w.hours)}` : d.status}`, n: peso(d.gross) }; }) }] : []),
      ],
      // One way in: the order's screen, where the delivery is inspected and accepted (it has no link straight to that form).
      actions: [{ label: may('finance.inventory') ? 'Receive the delivery' : 'Open the order', href: `#/pos/${o.id}`, primary: true }, { label: 'Close', close: true }],
    };
  }

  // ===== Approving officer: every approval, against the routing limit =====
  if (offices.includes('approve')) {
    const ap = [];
    const push = (x) => ap.push({ late: x.hours > limitDays * 24, ...x });
    for (const d of D.finDvs.filter((x) => x.status === 'certified' && x.createdById !== user.id && x.certifiedBy?.id !== user.id)) {
      const w = where('dv', d);
      const h = w && w.office === 'HEAD' ? w.hours : hoursSince(d.certifiedBy?.at || d.createdAt);
      push({ kind: 'dv', doc: d, hours: h, amount: d.gross, title: `Voucher DV ${d.no}, Box D`, detail: `${fx.cardName(d.payeeId)} · ${lower1(d.particulars)} · certified by the accountant on ${dayMonth(localDay(leftOffice('dv', d, 'ACCOUNTING', d.certifiedBy?.at || d.date)))}`, href: `#/dvs/${d.id}` });
    }
    for (const p of D.finPrs.filter((x) => x.status === 'submitted' && x.requestedBy?.userId !== user.id)) {
      const w = where('pr', p);
      push({ kind: 'pr', doc: p, hours: w ? w.hours : hoursSince(p.createdAt), amount: p.total, title: `Purchase request PR ${p.no}`, detail: `${officeName(p.office)} · ${lower1(p.purpose)} · in the approved procurement plan`, href: `#/prs/${p.id}` });
    }
    for (const p of ctx.invoke(user, 'GET', '/api/finance/ppmps?status=submitted').filter((x) => x.preparedBy?.userId !== user.id)) {
      const pv = plans().offices.find((x) => x.office === p.office);
      push({ kind: 'ppmp', doc: p, hours: hoursSince(p.submittedAt || p.createdAt), amount: p.total, title: `Procurement plan of the ${p.officeName.replace(/^(The|Office of the) /, (m) => (m === 'The ' ? '' : m))}`.replace('of the Office of the', 'of the Office of the'), detail: `${p.no}, ${p.typeLabel.toLowerCase()} · ${pv ? `the office was allocated ${peso(pv.allocated)}` : `${p.lines} lines`}`, href: `#/ppmp/${p.id}` });
    }
    for (const r of D.finRealignments.filter((x) => x.status === 'submitted' && x.preparedBy?.userId !== user.id)) {
      push({ kind: 'realignment', doc: r, hours: ageOf(r.createdAt, r.date), amount: r.amount, title: `Realignment ${r.no}`, detail: `From ${r.from.papName} ${r.from.cls} to ${r.to.papName} ${r.to.cls}, for ${lower1(r.reason)}${r.basis?.label ? ` · ${lower1(r.basis.label)}` : ''}`, href: `#/realignments/${r.id}` });
    }
    for (const o of D.finPos.filter((x) => x.status === 'draft' && fx.byId(D.finObligations, x.orsId)?.status === 'obligated' && !fx.ownPo(x, user))) {
      const w = where('po', o);
      push({ kind: 'po', doc: o, hours: w && w.office === 'HEAD' ? w.hours : hoursSinceDay(fx.byId(D.finObligations, o.orsId)?.obligatedDate || o.date), amount: o.total, title: `Purchase order PO ${o.no}`, detail: `${fx.cardName(o.supplierId)} · ${officeName(o.office)} · funds obligated`, href: `#/pos/${o.id}` });
    }
    for (const a of D.finAbstracts.filter((x) => x.status === 'draft' && x.preparedById !== user.id)) {
      push({ kind: 'abstract', doc: a, hours: hoursSince(a.createdAt || `${a.date}T00:00:00`), amount: null, title: `Abstract of quotations ${a.no} to award`, detail: `Recommended: ${(a.recommended || []).map(fx.cardName).join(', ') || 'see the abstract'}`, href: `#/abstracts/${a.id}` });
    }
    for (const r of D.finIirusps.filter((x) => x.status === 'reported' && x.reportedById !== user.id)) {
      const its = r.items.filter((i) => i.status === 'reported');
      push({ kind: 'iirusp', doc: r, hours: ageOf(r.reportedAt || r.createdAt, r.date), amount: round2(sum(its, (i) => i.cost)), title: `Disposal report IIRUSP ${r.no}`, detail: `Supply office · ${plural(its.length, 'unserviceable item')}, ${its.map((i) => lower1(i.description.split(',')[0])).join(' and ')} · ${lower1(r.reason)}`, href: `#/iirusps/${r.id}` });
    }
    for (const p of D.finProperty.filter((x) => x.disposalProposal && !x.disposalProposal.iiruspId && x.disposalProposal.byId !== user.id)) {
      push({ kind: 'disposal', doc: p, hours: hoursSince(p.disposalProposal.at || `${p.disposalProposal.date || t}T00:00:00`), amount: p.cost, title: `Disposal of ${p.propertyNo}`, detail: `${p.description} · ${lower1(p.disposalProposal.mode || 'disposal')}`, href: `#/property/${p.id}` });
    }
    const app = D.finApps.find((x) => x.status === 'draft' && x.preparedBy?.userId !== user.id);
    if (app) push({ kind: 'app', doc: app, hours: hoursSince(app.createdAt), amount: app.total ?? null, title: `Annual procurement plan, version ${app.version}`, detail: 'Consolidated by the supply office from the approved PPMPs', href: `#/app-plan/${app.id}` });
    // Each age says what it counts from: the day the document reached the approver (the caption says the limit).
    for (const x of ap) {
      const id = `ap-${x.kind}-${x.doc.id}`;
      add({
        id, office: 'approve', kind: `approve-${x.kind}`, bucket: x.late ? 'late' : 'waiting', sort: -x.hours, days: x.hours / 24 - limitDays,
        amount: x.amount, fig: x.amount != null ? peso(x.amount) : '1', title: x.title, detail: x.detail,
        when: heldFor(x.hours), whenNote: sinceOf(x.hours), tone: x.late ? 'late' : '', href: x.href, panel: id,
      });
      panels.push(approvalPanel(x, id));
    }
    if (ap.length) {
      const total = sum(ap.filter((x) => x.amount != null), (x) => x.amount);
      sums.push({ office: 'approve', text: `${peso(total)} in ${plural(ap.length, 'document')}` });
    }
    // Where other offices hold documents past the limit (Document tracking).
    const track = ctx.invoke(user, 'GET', '/api/finance/tracking');
    const others = track.summary.filter((s) => s.code !== 'HEAD' && s.holding);
    const overdue = track.rows.filter((r) => r.where.overdue && r.where.office !== 'HEAD');
    const held = others.map((s) => {
      const rows = track.rows.filter((r) => r.where.office === s.code && r.where.state === 'with');
      const longest = rows.reduce((m, r) => Math.max(m, r.where.hours), 0);
      return `${s.name.replace(/ Office$/, '').replace(/^Office of the /, '')} has held ${plural(s.holding, rows[0]?.kindLabel?.toLowerCase().startsWith('dv') ? 'voucher' : 'document')} for ${ageWords(longest)}`;
    });
    notes.push({ office: 'approve', strong: overdue.length ? `${plural(overdue.length, 'document')} ${overdue.length === 1 ? 'is' : 'are'} past the limit in other offices.` : 'No other office is past the limit.', text: held.length ? `${held.join(', ')}.` : '', link: { href: '#/tracking', label: 'Document tracking' }, rule: true });
  }

  function approvalPanel(x, id) {
    const d = x.doc;
    const late = x.late;
    const since = sinceOf(x.hours);
    const why = `With you for ${heldFor(x.hours)}${since ? `, ${since}` : ''}${late ? `; the limit is ${plural(limitDays, 'day')}.` : `: within the ${limitDays}-day limit.`}`;
    const base = { id, fig: x.amount != null ? peso(x.amount) : '', title: x.title.replace(/, Box D$/, ''), whyLate: late };
    if (x.kind === 'dv') {
      const ors = fx.byId(D.finObligations, d.orsId);
      const iar = fx.byId(D.finIars, d.iarId);
      const po = iar ? fx.byId(D.finPos, iar.poId) : null;
      const owed = po ? po.items.map((l) => ({ ...l, left: round2(l.qty - (l.delivered || 0)) })).filter((l) => l.left > 0) : [];
      const mds = fx.cashAccount(d.fund, d.mode, d.bankId) === ACCT.cashMds;
      return {
        ...base, why: `${why} Until you approve, the cashier cannot ${d.mode === 'ada' ? 'pay it' : 'issue the check'}.`,
        parts: [
          { kv: [['Payee', fx.cardName(d.payeeId)], ['For', d.particulars], ['Tax withheld', d.taxTotal ? peso(d.taxTotal) : 'none'], ['Net to pay', `${peso(d.net)}, ${d.mode === 'ada' ? 'by LDDAP-ADA' : d.mode === 'cash' ? 'in cash' : mds ? 'by MDS check' : 'by check'}`], ors ? ['Charged to', `${ors.form} ${ors.no} · Fund ${d.fund}, ${[...new Set(ors.lines.map((l) => l.cls))].join(', ')}`] : null].filter(Boolean) },
          { h: 'Signed before you' },
          {
            rows: [
              ors?.certifiedBy ? { title: `${ors.certifiedBy.name}, ${ors.certifiedBy.title || 'Budget Officer'} · Box B`, detail: `The allotment covers it: obligated as ${ors.form} ${ors.no}`, n: dayMonth(ors.obligatedDate || ors.date) } : null,
              d.certifiedBy ? { title: `${d.certifiedBy.name}, ${d.certifiedBy.title || 'Chief Accountant'} · Box C`, detail: d.docsComplete === false ? 'Cash is available and the amount is right; supporting documents certified as lacking' : 'Cash is available, the documents are complete, the amount is right', n: dayMonth(localDay(leftOffice('dv', d, 'ACCOUNTING', d.certifiedBy.at))) } : null,
            ].filter(Boolean),
          },
          ...(owed.length ? [{ h: 'Not in this voucher' }, { say: { text: `${owed.map((l) => `${plural(l.left, l.unit)} of ${lower1(l.description.split(',')[0])}, ${peso(round2(l.left * l.unitCost))}`).join('; ')}, ${owed.length === 1 && owed[0].left !== 1 ? 'are' : 'is'} still owed by the supplier and will be paid on a later voucher.` } }] : []),
          ...(mds && lapseSoon ? [{ h: 'If it waits' }, { say: { text: `It is paid from the NCA that lapses on ${dayMonth(lapse.until)}, ${dueWords(lapse.days)}; what is not paid by then goes back to the Treasury.`, tone: lapseTone } }] : []),
        ],
        actions: [{ label: 'Approve for payment…', post: `/api/finance/dvs/${d.id}/approve`, body: {}, primary: true, done: `Approved DV ${d.no} · ${peso(d.gross)}. The cashier can now ${d.mode === 'ada' ? 'pay it' : 'issue the check'}.`, confirm: { title: 'Approve for payment', ok: 'Approve for payment', text: `Approve DV ${d.no} for payment: ${peso(d.gross)} to ${fx.cardName(d.payeeId)}${d.net !== d.gross ? `, ${peso(d.net)} net` : ''}? The cashier can then ${d.mode === 'ada' ? 'pay it' : 'issue the check'}.` } }, { label: 'Open the voucher', href: `#/dvs/${d.id}` }],
      };
    }
    if (x.kind === 'pr') {
      const pv = plans().offices.find((o) => o.office === d.office);
      const over = pv ? round2(sum(pv.over, (o) => o.amount)) : 0;
      return {
        ...base, why,
        context: `${d.requestedBy?.name ? `Requested by ${d.requestedBy.name}, ` : ''}${officeName(d.office)}.`,
        parts: [
          { kv: [['For', d.purpose], ['In the plan', d.appRef ? `APP ${d.appRef.replace(/APP-/g, '')}` : 'the office\'s approved PPMP'], ['Fund', `${d.fund}, ${fundName(d.fund)}`]] },
          { h: 'What is asked for' },
          { rows: d.items.map((i) => ({ title: i.description, detail: `${i.qty} ${i.unit} at ${peso(i.unitCost)}`, n: peso(i.amount) })) },
          ...(over ? [{ h: 'The office\'s plan' }, { say: { text: `The whole plan of ${officeName(d.office)}, ${peso(pv.planned)}, is ${peso(over)} over its allocation of ${peso(pv.allocated)}. This request is within its approved PPMP.` } }] : []),
        ],
        actions: [{ label: 'Approve the request…', post: `/api/finance/prs/${d.id}/approve`, body: {}, primary: true, done: `Approved PR ${d.no} · ${peso(d.total)}. The supply office can now buy what it asks for.`, confirm: { title: 'Approve the purchase request', ok: 'Approve', text: `Approve PR ${d.no}, ${peso(d.total)} for ${officeName(d.office)}? The supply office can then buy what it asks for.` } }, { label: 'Open the request', href: `#/prs/${d.id}` }],
      };
    }
    if (x.kind === 'ppmp') {
      const pv = plans().offices.find((o) => o.office === d.office);
      const full = ctx.invoke(user, 'GET', `/api/finance/ppmps/${d.id}`);
      return {
        ...base, why,
        context: `Prepared by ${d.preparedBy?.name || 'the office'}${d.reason ? `: ${d.reason}` : ''}.`,
        parts: [
          { kv: [['Plan', `${d.no}, ${d.typeLabel}`], ['Lines', String(d.lines)], ['Total', peso(d.total)], pv ? ['Allocated', peso(pv.allocated)] : null].filter(Boolean) },
          ...(pv && pv.allocated && d.total > pv.allocated ? [{ say: { text: `${peso(round2(d.total - pv.allocated))} more than the office was allocated: it cannot all be obligated.` } }] : []),
          ...(full?.items?.length ? [{ h: 'What is in it' }, { rows: full.items.map((i) => ({ title: i.description, detail: `${i.qty} ${i.qty === 1 ? i.unit : units(i.unit)} · ${i.mode || 'mode not set'}${i.quarter ? ` · quarter ${i.quarter}` : ''}`, n: peso(i.amount) })) }] : []),
          { h: 'If it waits' },
          { say: { text: 'The office cannot raise purchase requests against this plan, and the supply office cannot put it in the annual procurement plan, until you approve it.' } },
        ],
        actions: [{ label: 'Approve the plan…', post: `/api/finance/ppmps/${d.id}/approve`, body: {}, primary: true, done: `Approved ${d.no} of ${theOffice(d.officeName)} · ${peso(d.total)}. The office can now raise purchase requests against it.`, confirm: { title: 'Approve the procurement plan', ok: 'Approve', text: `Approve ${d.no} of ${d.officeName}, ${peso(d.total)}? The office can then raise purchase requests against it.` } }, { label: 'Return with a note…', post: `/api/finance/ppmps/${d.id}/return`, ask: { name: 'reason', label: 'What is to be corrected?', title: `Return ${d.no}`, text: `It goes back to ${d.preparedBy?.name || d.officeName} as a draft, with your note, to correct and send again.`, ok: 'Return with the note' }, done: `Returned ${d.no} · back to ${d.preparedBy?.name || theOffice(d.officeName)} as a draft, with your note.` }],
      };
    }
    if (x.kind === 'realignment') {
      return {
        ...base, why,
        context: `Prepared by ${d.preparedBy?.name || 'the budget office'}.`,
        parts: [{ kv: [['From', `${d.from.ref} · ${d.from.papName}, ${d.from.cls}`], ['To', `${d.to.ref} · ${d.to.papName}, ${d.to.cls}`], ['Amount', peso(d.amount)], ['Why', d.reason], d.basis?.label ? ['Basis', d.authority || d.basis.label] : null].filter(Boolean) }],
        actions: [{ label: 'Approve the realignment…', post: `/api/finance/realignments/${d.id}/approve`, body: {}, primary: true, done: `Approved realignment ${d.no} · ${peso(d.amount)}.`, confirm: { title: 'Approve the realignment', ok: 'Approve', text: `Approve realignment ${d.no}? ${peso(d.amount)} moves from ${d.from.papName} ${d.from.cls} to ${d.to.papName} ${d.to.cls}.` } }, { label: 'Open it', href: `#/realignments/${d.id}` }],
      };
    }
    if (x.kind === 'po') {
      return {
        ...base, why,
        parts: [{ kv: [['Supplier', fx.cardName(d.supplierId)], ['For', officeName(d.office)], ['Mode', d.mode], ['Delivery', d.deliveryDate ? `by ${dayMonth(d.deliveryDate)}` : 'not set']] }, { h: 'What is ordered' }, { rows: d.items.map((i) => ({ title: i.description, detail: `${i.qty} ${i.unit} at ${peso(i.unitCost)}`, n: peso(i.amount) })) }],
        actions: [{ label: 'Approve the order…', post: `/api/finance/pos/${d.id}/approve`, body: {}, primary: true, done: `Approved PO ${d.no} · ${peso(d.total)}. It can now be served on the supplier.`, confirm: { title: 'Approve the purchase order', ok: 'Approve', text: `Approve PO ${d.no}, ${peso(d.total)} to ${fx.cardName(d.supplierId)}? The order can then be served on the supplier.` } }, { label: 'Open the order', href: `#/pos/${d.id}` }],
      };
    }
    if (x.kind === 'iirusp') {
      const its = d.items.filter((i) => i.status === 'reported');
      return {
        ...base, why,
        context: `Reported by ${d.reportedBy || 'the supply office'}; inspected by ${d.inspectedBy || 'the inspection committee'}${d.inspectedOn ? ` on ${dayMonth(d.inspectedOn)}` : ''}.`,
        parts: [{ say: { text: d.reason } }, { h: 'The items' }, { rows: its.map((i) => ({ title: `${i.propertyNo} · ${i.description}`, detail: `${i.modeLabel}${i.appraised ? `, appraised ${peso(i.appraised)}` : ''} · ${i.remarks || `acquired ${dayMonth(i.acquired)}`}`, n: peso(i.cost) })) }],
        actions: [{ label: 'Approve the disposal…', post: `/api/finance/iirusps/${d.id}/approve`, body: {}, primary: true, done: `Approved IIRUSP ${d.no} · ${peso(round2(sum(its, (i) => i.cost)))} at cost.`, confirm: { title: 'Approve the disposal', ok: 'Approve', text: `Approve IIRUSP ${d.no}: ${plural(its.length, 'item')}, ${peso(round2(sum(its, (i) => i.cost)))} at cost, to be disposed of? They leave the property records once disposed.` } }, { label: 'Do not approve…', post: `/api/finance/iirusps/${d.id}/reject`, ask: { name: 'reason', label: 'Why is it not approved?', title: `Do not approve IIRUSP ${d.no}`, text: `The ${plural(its.length, 'item')} stay on the property records, and your reason is kept on the report.`, ok: 'Do not approve' }, done: `Did not approve IIRUSP ${d.no} · the ${plural(its.length, 'item')} stay on the property records. Your reason is kept on the report.` }],
      };
    }
    return { ...base, why, parts: [{ say: { text: x.detail } }], actions: [{ label: 'Open it', href: x.href, primary: true }, { label: 'Close', close: true }] };
  }

  // ===== The desk: blocks beside the sheet (rail) and under it =====
  const util = ctx.financeBudget.utilization(year);
  const allot = sum(util, (r) => r.allotment);
  const obl = sum(util, (r) => r.obligations);
  const yearDays = daysBetween(`${year}-01-01`, `${year + 1}-01-01`);
  const yearGone = Math.min(100, Math.max(0, Math.round((daysBetween(`${year}-01-01`, t) / yearDays) * 100)));
  const revenue = ctx.financeCash.revenueByMonth(year);
  // The share of the year gone beside the share obligated: red, with the rule said, when obligations are more than
  // 25 points behind the year.
  const yearSay = (tail) => {
    const gap = Math.round(yearGone - pct1(obl, allot));
    return { say: { text: `${yearGone}% of the year has passed${gap > 25 ? `; what is obligated is ${gap} points behind it` : ''}.${tail}`, tone: gap > 25 ? 'late' : '' } };
  };

  if (offices.includes('cash')) {
    if (may('finance.collect')) {
      // The office's collections (every collector's receipts, as Official receipts lists them); when others collect too,
      // the person's own share is said under it, so "Collected today" is never read as one person's figure.
      const issued = D.finReceipts.filter((r) => r.status === 'issued');
      const today = issued.filter((r) => r.date === t).sort((a, b) => b.no.localeCompare(a.no));
      const mineToday = today.filter((r) => r.collectorId === user.id);
      const others = today.some((r) => r.collectorId !== user.id);
      const prevDay = issued.filter((r) => r.date < t).map((r) => r.date).sort().at(-1);
      const prev = prevDay ? issued.filter((r) => r.date === prevDay) : [];
      const modes = [...new Set(today.map((r) => r.mode))];
      // "All N": the day's receipts as Official receipts lists them for the date (cancelled ones included).
      const listed = D.finReceipts.filter((r) => r.date === t).length;
      rail.push({
        office: 'cash', rank: 1, block: {
          id: 'collected', title: 'Collected today', link: listed ? { href: `#/receipts?date=${t}`, label: `All ${listed}` } : { href: '#/receipts', label: 'Official receipts' },
          parts: [
            { val: { value: peso(sum(today, (r) => r.total)), unit: today.length ? `${plural(today.length, 'receipt')}${modes.length === 1 ? `, ${modes[0] === 'cash' ? 'cash' : modes[0]}` : ''}` : 'no receipts yet' } },
            others ? { say: { text: mineToday.length ? `By you: ${peso(sum(mineToday, (r) => r.total))} on ${plural(mineToday.length, 'receipt')}.` : 'By you: none yet.' } } : null,
            prevDay ? { say: { text: `${prevDay === addDays(t, -1) ? 'Yesterday' : `On ${dayMonth(prevDay)}`} ${peso(sum(prev, (r) => r.total))} on ${plural(prev.length, 'receipt')}.` } } : null,
            today.length ? { rows: today.slice(0, offices.length > 1 ? 3 : 5).map((r) => ({ title: `O.R. ${r.no}`, detail: `${r.payorName} · ${feeWords(r.lines[0]?.description || '')}`, n: peso(r.total), href: `#/print/or/${r.id}` })) } : null,
          ].filter(Boolean),
        },
      });
      const booklets = D.finBooklets.filter((b) => b.status === 'active' && b.collectorId === user.id);
      if (booklets.length) {
        rail.push({
          office: 'cash', rank: 3, block: {
            id: 'booklets', title: 'Receipt booklets', link: { href: '#/booklets', label: 'Booklets' },
            parts: booklets.sort((a, b) => (a.to - a.next) - (b.to - b.next)).flatMap((b) => {
              const left = b.to - b.next + 1;
              const qty = b.to - b.from + 1;
              return [{ meter: { title: `AF ${b.form}, Fund ${b.fund}`, detail: `Next O.R. ${b.next}`, n: `${left} of ${qty} left`, part: left, whole: qty, label: `${left} of ${qty} receipts left` } }, left <= qty / 4 ? { say: { text: 'Ask for a new booklet before this one runs out.' } } : null].filter(Boolean);
            }),
          },
        });
      }
    }
    if (may('finance.disburse')) {
      const chk = ctx.invoke(user, 'GET', '/api/finance/unreleased-checks');
      const oldest = chk.rows[0];
      rail.push({
        office: 'cash', rank: 2, block: {
          id: 'checks', title: 'Checks not yet released', link: { href: '#/unreleased-checks', label: chk.rows.length ? `All ${chk.rows.length}` : 'Unreleased checks' },
          parts: chk.rows.length
            ? [{ val: { value: String(chk.rows.length), unit: peso(chk.total) } }, { say: { text: `The check to ${oldest.payee} has waited ${plural(oldest.age, 'day')}, since ${dayMonth(oldest.date)}${oldest.stale ? ', and is stale' : `; it goes stale on ${dayMonth(addDays(oldest.date, 180))}`}.`, tone: oldest.stale ? 'late' : dueTone(daysBetween(t, addDays(oldest.date, 180))) } }]
            : [{ val: { value: 'None' } }, { say: { text: 'Every check issued has been received by its payee.' } }],
        },
      });
    }
    below.push(cashBlock(1, 'cash', { href: '#/cash-reports', label: 'Cash reports' }));
  }

  if (offices.includes('accounts')) {
    const lm = S.lockedThrough;
    const month = t.slice(0, 7);
    const posted = D.finJournals.filter((j) => j.status === 'posted' && j.date.startsWith(month) && j.source?.kind !== 'closing');
    const prevPosted = D.finJournals.filter((j) => j.status === 'posted' && j.date.startsWith(prevMonth(month)) && j.source?.kind !== 'closing');
    const draftN = D.finJournals.filter((j) => j.status === 'draft').length;
    const tb = fx.balances({ to: t });
    const dr = round2(sum(Object.values(tb), (b) => b.debit));
    const cr = round2(sum(Object.values(tb), (b) => b.credit));
    const firstMonth = D.finJournals.filter((j) => j.status === 'posted' && j.date.startsWith(String(year))).map((j) => j.date.slice(0, 7)).sort()[0];
    rail.push({
      office: 'accounts', rank: 1, block: {
        id: 'books', title: 'Books closed through', link: { href: '#/control', label: 'Close a month' },
        parts: [
          { val: { value: lm ? `${monthOf(lm)} ${lm.slice(0, 4)}` : 'No month yet' } },
          { say: { text: lm ? `Entries can be dated from ${dayMonth(`${nextMonth(lm)}-01`)} on.` : `Entries can still be dated in any month${firstMonth ? ` from ${monthOf(firstMonth)}` : ''}; close a month once its entries are posted and its bank accounts reconciled.` } },
        ],
      },
    });
    rail.push({
      office: 'accounts', rank: 2, block: {
        id: 'entries', title: `Entries posted in ${monthOf(month)}`, link: { href: '#/journals', label: 'Journal entries' },
        parts: [{ val: { value: String(posted.length), unit: draftN ? `and ${plural(draftN, 'draft')}` : '' } }, { say: { text: `${monthOf(prevMonth(month))} had ${prevPosted.length}. ${Math.abs(dr - cr) < 0.005 ? 'The trial balance is in balance.' : `The trial balance is off by ${peso(Math.abs(round2(dr - cr)))}.`}`, tone: Math.abs(dr - cr) < 0.005 ? '' : 'late' } }],
      },
    });
    const tax = ctx.invoke(user, 'GET', `/api/finance/taxes?month=${month}`);
    const dates = [
      { date: `${year}-12-31`, title: 'Fiscal year ends', detail: `${monthOf(`${year}-12`)} depreciation and reconciliation follow` },
      tax?.dueDate ? { date: tax.dueDate, title: `Taxes withheld in ${monthOf(month)}`, detail: `Remittance to the BIR · ${dueWords(daysBetween(t, tax.dueDate))}`, soon: dueTone(daysBetween(t, tax.dueDate)) !== '' } : null,
    ].filter((x) => x && x.date >= t).sort((a, b) => a.date.localeCompare(b.date));
    if (dates.length) rail.push({ office: 'accounts', rank: 3, block: { id: 'coming', title: 'Coming up', link: { href: '#/taxes', label: 'Taxes withheld' }, parts: [{ dates }] } });
    // Month-end closing, month by month, from the first month with entries to last month.
    const months = [];
    for (let m = firstMonth; m && m < month; m = nextMonth(m)) months.push(m);
    const open = months.filter((m) => !lm || m > lm);
    if (open.length) {
      const stepOf = (m) => {
        const recon = S.bankAccounts.filter((b) => D.finBankRecons.some((r) => r.code === b.code && r.fund === b.fund && r.month === m)).length;
        const dr2 = D.finJournals.filter((j) => j.status === 'draft' && j.date.startsWith(m)).length;
        const ent = D.finJournals.filter((j) => j.status === 'posted' && j.date.startsWith(m)).length;
        const far = D.finCashReports.some((r) => r.kind === 'far4' && r.params?.from?.startsWith(m));
        const left = (recon < S.bankAccounts.length ? 1 : 0) + (dr2 ? 1 : 0) + (far ? 0 : 1);
        return { m, recon, dr2, ent, far, left };
      };
      const st = open.map(stepOf);
      // Months in the same state read as one fold: "January to October, 2 steps left".
      const sig = (x) => `${x.left}|${x.recon}|${x.dr2 ? 1 : 0}|${x.far ? 1 : 0}`;
      const runs = [];
      for (const x of st) {
        const last = runs.at(-1);
        if (last && sig(last.at(-1)) === sig(x)) last.push(x);
        else runs.push([x]);
      }
      const nAcc = S.bankAccounts.length;
      const folds = runs.map((r) => {
        const s0 = r[0];
        const many = r.length > 1;
        const ent = sum(r, (x) => x.ent);
        const dr2 = sum(r, (x) => x.dr2);
        return {
          id: `close-${s0.m}`, label: many ? `${monthOf(s0.m)} to ${monthOf(r.at(-1).m)}` : monthOf(s0.m), detail: s0.left ? `${plural(s0.left, 'step')} left${many ? ' in each' : ''}` : 'every step done', n: s0.left ? 'open' : 'ready to close',
          rows: [
            { title: 'Entries posted', detail: dr2 ? `${plural(dr2, 'draft')} still to post` : 'no drafts', n: String(ent) },
            { title: 'Bank accounts reconciled', detail: many ? 'in each month' : '', n: `${s0.recon} of ${nAcc}`, meter: { part: s0.recon, whole: nAcc, label: `${s0.recon} of ${nAcc} bank accounts reconciled` } },
            { title: 'Report of disbursements, FAR No. 4', n: s0.far ? 'certified' : 'not yet' },
          ],
        };
      });
      const cur = D.finJournals.filter((j) => j.date.startsWith(month));
      folds.push({
        id: `close-${month}`, label: monthOf(month), detail: 'in progress', n: 'open',
        rows: [{ title: 'Entries posted', detail: cur.some((j) => j.status === 'draft') ? `${plural(cur.filter((j) => j.status === 'draft').length, 'draft')} still to post` : 'no drafts', n: String(cur.filter((j) => j.status === 'posted').length) }],
      });
      below.push({
        office: 'accounts', rank: 0, where: 'below', block: {
          id: 'closing', title: 'Month-end closing', total: `${st.filter((x) => !x.left).length} of ${plural(st.length, 'month')} ready`, link: { href: '#/control', label: 'Close a month' },
          parts: [{ folds }],
        },
      });
    }
    below.push(cashBlock(2, 'accounts', { href: '#/bank-recon', label: 'Bank reconciliation' }));
  }

  if (offices.includes('budget')) {
    const pendingAmt = sum(D.finObligations.filter((o) => o.status === 'draft' && o.submitted), (o) => o.amount);
    const free = round2(allot - obl);
    const unpaid = D.finObligations.filter((o) => o.status === 'obligated').map((o) => fx.obligationView(o)).filter((o) => o.unpaid > 0).sort((a, b) => b.unpaid - a.unpaid);
    const unpaidTotal = round2(sum(unpaid, (o) => o.unpaid));
    const paidTotal = sum(util, (r) => r.disbursements);
    rail.push({
      office: 'budget', rank: 1, block: {
        id: 'obligated', title: 'Obligated this year', link: { href: '#/budget-reports', label: 'Budget reports' },
        parts: [{ val: { value: `${pct1(obl, allot)}%`, unit: `${peso(obl)} of ${peso(allot)}` } }, { meter: { part: obl, whole: allot, label: `${pct1(obl, allot)} percent of the allotments obligated` } }, yearSay('')],
      },
    });
    rail.push({
      office: 'budget', rank: 2, block: {
        id: 'free', title: 'Still free to obligate', link: { href: '#/budget', label: 'Allotments' },
        parts: [
          { val: { value: peso(free) } },
          pendingAmt ? { say: { text: `${peso(round2(free - pendingAmt))} once the ${pendingAmt === sum(D.finObligations.filter((o) => o.status === 'draft' && o.submitted).slice(0, 1), (o) => o.amount) ? 'request' : 'requests'} waiting ${pendingAmt === sum(D.finObligations.filter((o) => o.status === 'draft' && o.submitted).slice(0, 1), (o) => o.amount) ? 'is' : 'are'} certified.` } } : null,
          { rows: util.filter((r) => r.allotment).map((r) => ({ title: r.label, detail: r.obligations ? `${pct1(r.obligations, r.allotment)}% obligated` : 'Nothing obligated this year', n: peso(r.unobligated) })) },
        ].filter(Boolean),
      },
    });
    rail.push({
      office: 'budget', rank: 3, block: {
        id: 'unpaid', title: 'Obligated, not yet paid', link: { href: '#/obligations?status=unpaid', label: 'Unpaid obligations' },
        parts: [
          { val: { value: peso(unpaidTotal), unit: plural(unpaid.length, 'obligation') } },
          { say: { text: obl ? `${Math.round((paidTotal / obl) * 100)}% of what is obligated this year has been paid.` : 'Nothing is obligated yet this year.' } },
          unpaid.length ? { rows: unpaid.slice(0, 3).map((o) => ({ title: `${o.form} ${o.no}`, detail: `${o.payeeName} · ${daysBetween(o.obligatedDate || o.date, t) > 0 ? `${plural(daysBetween(o.obligatedDate || o.date, t), 'day')}, obligated ${dayMonth(o.obligatedDate || o.date)}` : 'obligated today'}`, n: peso(o.unpaid), href: `#/obligations/${o.id}` })) } : null,
        ].filter(Boolean),
      },
    });
    const fundBars = S.funds.flatMap((f) => ctx.financeBudget.utilization(year, f).filter((r) => r.allotment).map((r) => ({ label: r.label, detail: `Fund ${f}`, value: pct1(r.obligations, r.allotment), shown: `${pct1(r.obligations, r.allotment)}% of ${peso(r.allotment)}`, none: !r.obligations })));
    const ps = util.find((r) => r.cls === 'PS');
    below.push({
      office: 'budget', rank: 0, where: 'below', block: {
        id: 'utilization', title: 'Allotment obligated, by fund and class', total: `${yearGone}% of the year has passed`, link: { href: '#/budget', label: 'Budget and allotments' },
        parts: [{ bars: fundBars, max: 100 }, { say: { text: `Each bar is the share of that allotment obligated so far.${ps && ps.allotment && !ps.obligations ? ' Nothing is obligated under Personnel Services: if salaries are paid from this allotment, obligate the payrolls from ATLAS People.' : ''}` } }],
      },
    });
  }

  if (offices.includes('supply')) {
    const its = D.finItems.filter((i) => i.active !== false).map((i) => ctx.financeSupply.itemView(i));
    if (may('finance.inventory') || may('finance.procure')) {
      const value = round2(sum(its, (i) => i.value));
      const ris = D.finRis.filter((x) => ['requested', 'approved'].includes(x.status)).sort((a, b) => a.date.localeCompare(b.date))[0];
      let effect = '';
      if (ris) {
        const hit = ris.items.map((l) => ({ l, i: its.find((x) => x.id === l.itemId) })).find(({ l, i }) => i && i.reorderPoint > 0 && i.onHand - (l.qty - (l.issued || 0)) <= i.reorderPoint);
        if (hit) effect = `The requisition waiting takes ${lower1(hit.i.description)} from ${hit.i.onHand} ${units(hit.i.unit)} to ${hit.i.onHand - (hit.l.qty - (hit.l.issued || 0))}. It reorders at ${hit.i.reorderPoint}.`;
      }
      rail.push({ office: 'supply', rank: 1, block: { id: 'storeroom', title: 'In the storeroom', link: { href: '#/items', label: 'Stock' }, parts: [{ val: { value: peso(value), unit: plural(its.length, 'item') } }, effect ? { say: { text: effect } } : null].filter(Boolean) } });
    }
    if (may('finance.procure')) {
      const rfqs = D.finRfqs.filter((r) => r.status === 'issued');
      const last = D.finRfqs.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
      const next = rfqs.map((r) => r.deadline).filter((d) => d >= t).sort()[0];
      rail.push({
        office: 'supply', rank: 2, block: {
          id: 'rfqs', title: 'Quotations', link: { href: '#/rfqs', label: 'Requests for quotation' },
          parts: rfqs.length
            ? [{ val: { value: String(rfqs.length), unit: rfqs.length === 1 ? 'request out' : 'requests out' } }, { say: { text: next ? `The next deadline is ${dayWord(next, t)}.` : 'Every deadline has passed: compare the quotations.' } }]
            : [{ val: { value: 'None out' } }, { say: { text: last ? `The last, RFQ ${last.no}, was ${last.status === 'awarded' ? 'awarded' : last.status === 'cancelled' ? 'cancelled' : lower1(last.status.replace('-', ' '))}.` : 'No request for quotation yet.' } }],
        },
      });
    }
    const coming = [];
    if (may('finance.property')) coming.push({ date: `${t.slice(0, 7)}-${String(new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)), 0).getDate()).padStart(2, '0')}`, title: `${monthOf(t.slice(0, 7))} depreciation falls due`, detail: D.finDepRuns?.length ? `Booked through ${monthOf(D.finDepRuns.map((r) => r.month).sort().at(-1))}` : 'Not yet booked this year' });
    for (const o of D.finPos.filter((x) => ['approved', 'partial', 'draft'].includes(x.status) && x.deliveryDate >= t).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate)).slice(0, 2)) {
      coming.push({ date: o.deliveryDate, title: `Delivery due, PO ${o.no}`, detail: `${fx.cardName(o.supplierId)} · ${dueWords(daysBetween(t, o.deliveryDate))}`, soon: dueTone(daysBetween(t, o.deliveryDate)) !== '' });
    }
    if (coming.length) rail.push({ office: 'supply', rank: 3, block: { id: 'supply-dates', title: 'Coming up', link: { href: '#/pos', label: 'Purchase orders' }, parts: [{ dates: coming.sort((a, b) => a.date.localeCompare(b.date)) }] } });
    if (may('finance.inventory') || may('finance.procure')) {
      const low = its.filter((i) => i.low).sort((a, b) => a.onHand / (a.reorderPoint || 1) - b.onHand / (b.reorderPoint || 1));
      const fine = its.filter((i) => !i.low);
      const owedOf = (i) => sum(D.finPos.filter((o) => ['approved', 'partial'].includes(o.status)).flatMap((o) => o.items.filter((l) => l.itemId === i.id)), (l) => Math.max(0, l.qty - (l.delivered || 0)));
      const lift = low.map((i) => ({ i, owed: owedOf(i) })).find((x) => x.owed > 0);
      below.push({
        office: 'supply', rank: 0, where: 'below', block: {
          id: 'stock', title: 'Stock at or below the reorder point', total: `${low.length} of ${its.length} items`, link: may('finance.procure') ? { href: '#/prs', label: 'New purchase request' } : { href: '#/items', label: 'Stock' },
          parts: [
            low.length ? { bars: low.map((i) => ({ label: i.description, detail: `reorders at ${i.reorderPoint} ${units(i.unit)}`, value: Math.max(0, Math.min(100, (i.onHand / i.reorderPoint) * 100)), shown: i.onHand <= 0 ? `0 ${units(i.unit)} · out of stock` : i.onHand < i.reorderPoint ? `${i.onHand} ${units(i.unit)} · ${i.reorderPoint - i.onHand} short` : `${i.onHand} ${units(i.unit)} · at the point`, tone: i.onHand <= 0 ? 'late' : '' })), max: 100 } : { say: { text: 'Every item is above its reorder point.' } },
            low.length ? { say: { text: `Each bar is the stock on hand as a share of that item's reorder point.${lift ? ` The ${plural(lift.owed, lift.i.unit)} still owed on a purchase order would lift ${lower1(lift.i.description.split(',')[0])} to ${lift.i.onHand + lift.owed}.` : ''}` } } : null,
            fine.length ? { folds: [{ id: 'above', label: `${plural(fine.length, 'item')} above ${fine.length === 1 ? 'its' : 'their'} reorder point`, n: 'none low', rows: fine.map((i) => ({ title: i.description, detail: i.reorderPoint ? `reorders at ${i.reorderPoint} ${units(i.unit)}` : 'no reorder point', n: `${i.onHand} ${units(i.unit)}`, href: `#/items/${i.id}` })) }] } : null,
          ].filter(Boolean),
        },
      });
    }
  }

  if (offices.includes('approve')) {
    const ps = util.find((r) => r.cls === 'PS');
    rail.push({
      office: 'approve', rank: 1, block: {
        id: 'budget-used', title: 'Budget obligated', link: { href: '#/budget-reports', label: 'Budget reports' },
        parts: [{ val: { value: `${pct1(obl, allot)}%`, unit: `of ${peso(allot)}` } }, { meter: { part: obl, whole: allot, label: `${pct1(obl, allot)} percent of the allotments obligated` } }, yearSay(ps && ps.allotment && !ps.obligations ? ' Nothing is obligated under Personnel Services.' : '')],
      },
    });
    const total = round2(sum(cash, (f) => f.total));
    rail.push({ office: 'approve', rank: 2, block: { id: 'cash-all', title: 'Cash, all funds', link: { href: '#/statements', label: 'Statements' }, parts: [{ val: { value: peso(total) } }, lapseSoon ? { say: { text: `${peso(lapse.left)} of it is NCA that lapses on ${dayMonth(lapse.until)}, ${dueWords(lapse.days)}.`, tone: lapseTone } } : { say: { text: cash.map((f) => `Fund ${f.fund} ${peso(f.total)}`).join(', ') + '.' } }] } });
    const target = Number(revenue.target) || 0;
    rail.push({
      office: 'approve', rank: 3, block: {
        id: 'collected-year', title: 'Collected this year', link: { href: '#/revenue', label: 'Revenue' },
        parts: [{ val: { value: peso(revenue.total), unit: target ? `${Math.round((revenue.total / target) * 100)}% of the target` : 'no target set' } }, target ? { meter: { part: revenue.total, whole: target, label: `${Math.round((revenue.total / target) * 100)} percent of the collection target` } } : null, target ? { say: { text: revenue.total >= target ? `Above the target of ${peso(target)}.` : `${peso(round2(target - revenue.total))} short of ${peso(target)}.` } } : null].filter(Boolean),
      },
    });
  }

  // ----- One sheet for everyone: the offices' lines grouped by time; the rail at most three blocks -----
  const order = { late: 0, today: 1, waiting: 2, plans: 3, close: 4 };
  const several = offices.length > 1;
  // Late work from several offices reads as one list: deposits first (collections go in intact), then the longest past its date.
  const across = (a, b) => (several && a.bucket === 'late' ? (b.kind === 'deposit') - (a.kind === 'deposit') || (b.days ?? 0) - (a.days ?? 0) : 0);
  items.sort((a, b) => order[a.bucket] - order[b.bucket] || across(a, b) || a.sort - b.sort || offices.indexOf(a.office) - offices.indexOf(b.office));
  // A document the person also approves is said once: on the sheet, not again as work passed on.
  const onSheet = new Set(items.map((i) => i.id.slice(-36)));
  const passedOut = passed.map((p) => {
    const lines = p.lines.filter((l) => !onSheet.has(l.id.slice(-36)));
    return { ...p, lines, intro: p.introSum ? p.introSum.replace('{sum}', peso(round2(sum(lines, (l) => l.amount)))) : p.intro };
  }).filter((p) => {
    if (p.lines.length) return true;
    // "No approved voucher is waiting to be paid." is the cashier's own sheet's sentence (not said on a sheet of several offices).
    if (p.strong && p.office === 'cash' && !several) notes.unshift({ office: 'cash', text: p.strong });
    return false;
  });
  const OFFICE_WHERE = { cash: 'Cashier', accounts: 'Accounting', budget: 'Budget', supply: 'Supply', approve: 'To approve' };
  const OFFICE_TITLE = { cash: 'Waiting at the cashier', accounts: 'Waiting in accounting', budget: 'Waiting in the budget office', supply: 'Waiting in supply and property', approve: 'Waiting for your approval' };
  if (several) for (const i of items) i.where = OFFICE_WHERE[i.office];
  // The sheet stays short enough to read in one window: the most urgent lines (late first), at most two from each
  // office when there are several, and "All N in <office>" for the rest (a side sheet lists each office's lines).
  const MAX_LINES = several ? 5 : 8;
  const PER_OFFICE = several ? 2 : Infinity;
  const shownOf = {};
  let shownN = 0;
  for (const i of items) {
    const k = shownOf[i.office] || 0;
    i.folded = !(shownN < MAX_LINES && k < PER_OFFICE);
    if (!i.folded) {
      shownN++;
      shownOf[i.office] = k + 1;
    }
  }
  const more = !items.some((i) => i.folded) ? [] : several
    ? offices.filter((o) => items.some((i) => i.office === o && i.folded)).map((o) => {
      const mine = items.filter((i) => i.office === o);
      return { id: `more-${o}`, office: o, n: mine.length, late: mine.filter((i) => i.bucket === 'late').length, label: o === 'approve' ? `All ${mine.length} to approve` : `All ${mine.length} in ${OFFICE_WHERE[o]}`, title: OFFICE_TITLE[o] };
    })
    : [{ id: 'more-all', office: '', n: items.length, late: items.filter((i) => i.bucket === 'late').length, label: `All ${items.length} waiting`, title: 'Waiting for you' }];
  const onlyApprove = offices.length === 1 && offices[0] === 'approve';
  const caps = onlyApprove
    ? { late: `Past the ${limitDays}-day limit`, waiting: 'Within the limit' }
    : {
      late: 'Late', // due today included (the deposit says "due today" in red)
      today: 'Today',
      waiting: items.filter((i) => i.bucket === 'waiting').every((i) => i.kind === 'obligate') ? 'To certify' : 'Waiting',
      plans: 'Plans above their allocation',
      close: `To close ${monthOf(prevMonth(t.slice(0, 7)))}`,
    };
  const railBlocks = [];
  for (let rank = 1; rank <= 3 && railBlocks.length < 3; rank++) for (const o of offices) for (const r of rail.filter((x) => x.office === o && x.rank === rank)) if (railBlocks.length < 3) railBlocks.push(r.block);
  const seen = new Set();
  const belowBlocks = below.sort((a, b) => offices.indexOf(a.office) - offices.indexOf(b.office) || a.rank - b.rank).map((b) => b.block).filter((b) => !seen.has(b.id) && seen.add(b.id));
  // Lapsing NCA said once: on the sheet when it is the person's work (cash, budget), on the desk otherwise.
  const noteSeen = new Set();
  const sheetNotes = notes.filter((n) => !n.key || (!noteSeen.has(n.key) && noteSeen.add(n.key)));
  const sum2 = sums.filter((s, i) => sums.findIndex((x) => x.text === s.text) === i).slice(0, 3).map((s) => s.text).join(' · ');

  // What comes next when nothing waits: the earliest date on the desk.
  const nextThing = (() => {
    const ds = railBlocks.flatMap((b) => b.parts.flatMap((p) => p.dates || [])).filter((d) => d.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
    return ds ? `The next thing due is ${lower1(ds.title)} on ${dayMonth(ds.date)}.` : '';
  })();

  const role = ROLES[user.role]?.label || '';
  const campus = (campusId && fx.byId(D.campuses || [], campusId)?.name) || '';
  return {
    who: { name: user.name, role, campus }, now: nowIso, offices, limitDays,
    head: headAction(offices, may),
    sheet: {
      title: onlyApprove ? 'Waiting for your approval' : 'Waiting for you', sum: sum2, amounts: items.some((i) => i.amount != null) || passed.some((p) => p.lines.length),
      caps, items, more, passed: passedOut.map(({ introSum, ...p }) => p), notes: sheetNotes, next: nextThing,
      // Amounts of a million pesos or more need the wider margin column.
      wide: [...items.filter((i) => !i.folded), ...passedOut.flatMap((p) => p.lines)].some((i) => Math.abs(Number(i.amount) || 0) >= 1e6),
      empty: onlyApprove ? { title: 'Nothing waits for your approval.', text: nextThing || 'When an office sends you a document to approve, it shows here, oldest first.' } : null,
    },
    rail: railBlocks, below: belowBlocks, panels,
  };
}

// The one primary action of the window, from the person's first office.
function headAction(offices, may) {
  const o = offices[0];
  if (o === 'cash') return may('finance.collect') ? { label: 'Issue a receipt', href: '#/receipts', primary: true } : { label: 'New voucher', href: '#/dvs/new', primary: true };
  if (o === 'accounts') return { label: 'New journal entry', href: '#/journals/new', primary: true };
  if (o === 'budget') return { label: 'Record an allotment or NCA', href: '#/budget', primary: false };
  if (o === 'supply') return may('finance.inventory') ? { label: 'Receive a delivery', href: '#/pos?status=open', primary: true } : { label: 'New purchase order', href: '#/pos/new', primary: true };
  return null;
}


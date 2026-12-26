// ATLAS Finance – Cash reports (Finance → Cash reports): the cashier's and the accountant's registers
// of what was paid out, each with a period picker, a print laid out after the COA form, CSV and Excel.
//   rci    Report of Checks Issued (GAM Appendix 35; PL-36), per bank account: checks issued, the
//          cancelled ones marked, and a recap by UACS object code.
//   radai  Report of ADA Issued (PL-39, PL-41), per bank account: the vouchers paid on LDDAP-ADAs.
//   acic   Advice of Checks Issued and Cancelled (App. 39; PL-47–PL-51), per MDS sub-account only: every
//          prescribed field filled in (ACIC no. from its series, NCA no., object codes, the bank's
//          Received / Verified / Posted lines). A field is left off the print only under a written
//          agreement of the COA auditor AND the bank, recorded by the Chief Accountant (locked switches).
//   far4   Monthly Report of Disbursements (FAR No. 4, App. 23; PL-54), per fund and month.
//   raaf   Monthly Report of Accountability for Accountable Forms (App. 67; PL-46) for O.R. booklets.
// Certifying a report freezes it: the document, with the names and titles of who certified and who
// noted it, is kept as it was signed (finCashReports). A correction is a new version with a reason;
// the earlier version stays, marked replaced. The head of office appears as "Noted by" only (owner
// decision 2026-12-12), beside the officer the form names, never in that officer's place, and never
// the same person: the head is the Head of the office picked in Finance settings → Signatories
// ("Noted by on the cashier's reports"), from Finance settings → Funds & offices.
import { randomUUID, createHash } from 'node:crypto';
import { text, DATE_RE } from './util.js';
import { userCan } from '../shared/roles.js';
import { round2, sum, classOf, coObject, fundName, amountInWords, ALLOTMENT_CLASSES, ACCT, manilaDate } from '../shared/finance.js';
import { docRows, docFileName } from '../shared/report-doc.js';
import { xlsx, XLSX_TYPE } from './xlsx.js';

export const MDS_CODES = ['10104040', '10104050', '10104060'];
export const bankKind = (b) => (b.kind === 'mds' || b.kind === 'commercial' ? b.kind : MDS_CODES.includes(b.code) ? 'mds' : 'commercial');
// The demo's MDS sub-account (addCashReportsDemo); finance-demo.js knows it by these values too.
export const DEMO_MDS = { name: 'DBP Naga Branch – MDS sub-account', number: '0731-0021-90', fund: '01', code: '10104040', kind: 'mds' };
export const BANK_KINDS = [['mds', 'Government servicing bank – MDS sub-account'], ['commercial', 'Commercial or other bank account']];
// The fields of the ACIC that CBSUA asked to remove (PL-47–PL-50). Each can be left off the print only
// under a recorded written agreement of the COA auditor and the bank.
export const ACIC_FIELDS = [
  ['acicNo', 'ACIC No.', 'PL-47'],
  ['allocationNo', 'NCA / allocation no.', 'PL-48'],
  ['bankLines', '"Received by", "Verified by" and "Posted by" (the bank\'s lines)', 'PL-49'],
  ['objectCode', 'UACS object code column', 'PL-50'],
];
const KINDS = {
  rci: { title: 'Report of Checks Issued', short: 'RCI', appendix: 'Appendix 35', perm: 'finance.disburse', periods: ['month', 'day', 'year', 'range'], noted: true },
  radai: { title: 'Report of ADA Issued', short: 'Report of ADA Issued', appendix: '', perm: 'finance.disburse', periods: ['month', 'day', 'year', 'range'], noted: true },
  acic: { title: 'Advice of Checks Issued and Cancelled', short: 'ACIC', appendix: 'Appendix 39', perm: 'finance.disburse', periods: ['day', 'range'], noted: false },
  far4: { title: 'Monthly Report of Disbursements', short: 'FAR No. 4', appendix: 'FAR No. 4 · Appendix 23', perm: 'finance.accounts', periods: ['month'], noted: false, lastMonth: true },
  raaf: { title: 'Monthly Report of Accountability for Accountable Forms', short: 'RAAF', appendix: 'Appendix 67', perm: 'finance.collect', periods: ['month'], noted: true, lastMonth: true },
};
export const CASH_REPORT_KINDS = Object.keys(KINDS);

export function registerCashReportRoutes(route, fx) {
  const { data, save, fail, iso } = fx;
  const D = () => data();
  const S = () => fx.S();
  const kindOf = (k) => KINDS[k] || fail('Unknown report.', 404);
  const long = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' }) : '');
  const entityName = () => S().entity.name || D().settings.schoolName;
  const sig = (k) => fx.signatory(k);

  // ----- The period: a day, a month, a year or a range (at most a year) -----
  const prevMonthOf = (m) => { const [y, n] = m.split('-').map(Number); return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}`; };
  // A monthly report made after the month closes (FAR No. 4, RAAF) opens on last month.
  function periodOf(q, allowed, lastMonth = false) {
    const period = allowed.includes(q.period) ? q.period : allowed[0];
    const t = fx.today();
    if (period === 'day') {
      const d = DATE_RE.test(q.date || '') ? q.date : t;
      return { period, from: d, to: d, label: long(d), date: d };
    }
    if (period === 'month') {
      const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || '') ? q.month : lastMonth ? prevMonthOf(t.slice(0, 7)) : t.slice(0, 7);
      return { period, from: `${m}-01`, to: fx.monthEnd(m), label: fx.monthLabel(m), month: m };
    }
    if (period === 'year') {
      const y = /^\d{4}$/.test(q.year || '') && Number(q.year) >= 2000 && Number(q.year) <= 2100 ? q.year : t.slice(0, 4);
      return { period, from: `${y}-01-01`, to: `${y}-12-31`, label: `Calendar year ${y}`, year: y };
    }
    const from = DATE_RE.test(q.from || '') ? q.from : `${t.slice(0, 7)}-01`;
    const to = DATE_RE.test(q.to || '') ? q.to : t;
    if (from > to) fail('The period starts after it ends.');
    if (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`) > 366 * 86400000) fail('Pick a period of at most a year.');
    return { period: 'range', from, to, label: from === to ? long(from) : `${long(from)} to ${long(to)}` };
  }

  // ----- Bank accounts: the recorded ones, or the ledger account a payment went through -----
  const banks = () => S().bankAccounts;
  const pseudoId = (fund, code) => `ledger:${fund}:${code}`;
  // The account a check or an ADA was drawn on: the voucher's own bank account, else the fund's account
  // for that cash ledger (MDS for funds 01 and 07), else the ledger account itself.
  function accountOf(fund, mode, bankId) {
    if (bankId && banks().some((b) => b.id === bankId)) return bankId;
    const code = fx.cashAccount(fund, mode, null);
    const same = banks().filter((b) => b.fund === fund && b.code === code);
    const b = same.find((x) => bankKind(x) === 'mds') || same[0];
    return b ? b.id : pseudoId(fund, code);
  }
  function accountInfo(id) {
    const b = banks().find((x) => x.id === id);
    if (b) return { id: b.id, name: b.name, number: b.number, fund: b.fund, code: b.code, kind: bankKind(b) };
    const m = /^ledger:(\d{2}):(\d{8})$/.exec(String(id || ''));
    if (!m || !S().funds.includes(m[1]) || !/^1010/.test(m[2])) fail('Pick a bank account.');
    return { id, name: fx.accountTitle(m[2]), number: '', fund: m[1], code: m[2], kind: MDS_CODES.includes(m[2]) ? 'mds' : 'commercial', ledgerOnly: true };
  }
  const accountLabel = (a) => `${a.name}${a.number ? ` · ${a.number}` : ''}`;

  // ----- What a voucher was charged to: object codes and allotment classes, with its share of the net -----
  function split(d) {
    const ors = fx.byId(D().finObligations, d.orsId);
    const parts = ors && d.charges?.length
      ? d.charges.map((c) => ({ code: ors.lines[c.line]?.code || '', gross: c.amount }))
      : d.debits.map((x) => ({ code: x.code, gross: x.amount }));
    const by = {};
    for (const p of parts) by[p.code] = round2((by[p.code] || 0) + p.gross);
    const list = Object.entries(by).map(([code, gross]) => ({ code, uacs: coObject(code), cls: ors ? classOf(code) || 'Others' : 'Others', gross }));
    const gross = sum(list, (x) => x.gross) || 1;
    let left = d.net;
    list.forEach((x, i) => {
      x.net = i === list.length - 1 ? round2(left) : round2((d.net * x.gross) / gross);
      left = round2(left - x.net);
    });
    return { ors, list };
  }
  const uacsOf = (d) => [...new Set(split(d).list.map((x) => x.uacs))].join(', ');

  // ----- Checks: issued (paid by check) and cancelled (voided), with the account drawn on -----
  function voidDate(d, v) {
    if (v.on) return v.on;
    // Voids recorded before 2026-12 keep no date: the reversing entry has it.
    const j = D().finJournals.find((x) => x.source?.kind === 'dv' && x.source.id === d.id && x.reversedBy && x.particulars.includes(`check ${v.checkNo}`));
    return fx.byId(D().finJournals, j?.reversedBy)?.date || v.date;
  }
  function checks() {
    const out = [];
    for (const d of D().finDvs) {
      if (!['check', 'bank'].includes(d.mode)) continue;
      const base = { dv: d, account: accountOf(d.fund, d.mode, d.bankId) };
      if (d.status === 'paid' && d.checkNo && !d.lddapId) out.push({ ...base, checkNo: d.checkNo, date: d.paidDate, amount: d.net, voidedOn: null });
      for (const v of d.voided || []) if (v.checkNo) out.push({ ...base, account: accountOf(d.fund, d.mode, v.bankId !== undefined ? v.bankId : d.bankId), checkNo: v.checkNo, date: v.date, amount: v.amount ?? d.net, voidedOn: voidDate(d, v), reason: v.reason });
    }
    const n = (s) => (/^\d+$/.test(s) ? s.padStart(20, '0') : s);
    return out.sort((a, b) => a.date.localeCompare(b.date) || n(a.checkNo).localeCompare(n(b.checkNo)));
  }
  const checkKey = (c) => `${c.dv.id}|${c.checkNo}`;

  // The accounts the reports can be run for: every recorded bank account, and any ledger account
  // that has payments but no bank account recorded for it.
  function accountChoices(kind) {
    const list = banks().map((b) => accountInfo(b.id));
    const seen = new Set(list.map((a) => a.id));
    const used = kind === 'radai' ? D().finLddaps.map((l) => accountOf(l.fund, 'ada', l.bankId)) : checks().map((c) => c.account);
    for (const id of used) if (!seen.has(id)) {
      seen.add(id);
      list.push(accountInfo(id));
    }
    const usedSet = new Set(used);
    return (kind === 'acic' ? list.filter((a) => a.kind === 'mds' && !a.ledgerOnly) : list).map((a) => ({ ...a, label: accountLabel(a), used: usedSet.has(a.id) }));
  }

  // ----- "Noted by": the head of the office picked in Finance settings → Signatories -----
  function notedBy() {
    const code = S().notedByOffice;
    const o = code ? fx.office(code) : null;
    return o ? { label: 'Noted by:', name: o.head || '', title: `Head, ${o.name}`, officeCode: o.code } : null;
  }
  // Two names for the same person? (Titles, initials and post-nominals aside.)
  const person = (s) => String(s || '').toLowerCase().split(',')[0].replace(/\b(dr|mr|mrs|ms|engr|atty|prof|hon)\.?\s/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1).join(' ');
  const samePerson = (a, b) => {
    const x = person(a).split(' ');
    const y = person(b).split(' ');
    return Boolean(x[0] && y[0]) && x[0] === y[0] && x.at(-1) === y.at(-1);
  };

  // ----- The ACIC: agreements to leave a field off, and the switches that rest on them -----
  const agreements = () => D().finAcicAgreements;
  const activeAgreement = (id, field) => {
    const a = agreements().find((x) => x.id === id);
    return a && !a.revoked && a.fields.includes(field) ? a : null;
  };
  // The fields left off now, each with the agreement it rests on (a switch whose agreement was revoked is off).
  function acicHidden() {
    const out = {};
    for (const [field] of ACIC_FIELDS) {
      const a = activeAgreement(S().acicHidden?.[field], field);
      if (a) out[field] = a;
    }
    return out;
  }
  const agreementLine = (a) => `COA auditor: ${a.coaRef}, ${long(a.coaDate)}${a.coaAuditor ? ` (${a.coaAuditor})` : ''}; bank: ${a.bankRef}, ${long(a.bankDate)}${a.bankName ? ` (${a.bankName})` : ''}; recorded by ${a.recordedBy} on ${long(manilaDate(a.at))}`;

  // Checks already advised on an ACIC that stands (not replaced), for an account: issued and cancelled.
  function advised(accountId, exceptKey) {
    const issued = new Set();
    const cancelled = new Set();
    for (const r of D().finCashReports) {
      if (r.kind !== 'acic' || r.supersededBy || r.key === exceptKey || r.params.account !== accountId) continue;
      (r.checkKeys?.issued || []).forEach((k) => issued.add(k));
      (r.checkKeys?.cancelled || []).forEach((k) => cancelled.add(k));
    }
    return { issued, cancelled };
  }

  // ----- The reports -----
  const certText = {
    rci: (from, to) => `I hereby certify on my official oath that this Report of Checks Issued is a full, true and correct statement of all checks issued by me during the period stated above${from ? `, for which check nos. ${from} to ${to}, inclusive, were actually issued by me` : ''} in payment for obligations shown in the attached disbursement vouchers/payrolls.`,
    radai: () => 'I hereby certify on my official oath that this Report of ADA Issued is a full, true and correct statement of all Advices to Debit Account issued during the period stated above in payment for obligations shown in the attached disbursement vouchers/payrolls.',
    raaf: () => 'I hereby certify that the foregoing is a true statement of all accountable forms received, issued and on hand during the period stated above.',
  };
  const officerTitle = (kind) => (kind === 'far4' ? sig('accountant').title || 'Chief Accountant' : kind === 'raaf' ? sig('cashier').title || 'Collecting Officer' : sig('cashier').title || 'Disbursing Officer');

  function buildRci(p, per) {
    const a = accountInfo(p.account);
    const rows = checks().filter((c) => c.account === a.id && c.date >= per.from && c.date <= per.to);
    const recap = {};
    const out = rows.map((c) => {
      const d = c.dv;
      const cancelled = Boolean(c.voidedOn && c.voidedOn <= per.to);
      const { ors, list } = split(d);
      if (!cancelled) for (const x of list) recap[x.uacs] = round2((recap[x.uacs] || 0) + x.net);
      return {
        ref: { kind: 'dv', id: d.id }, cancelled,
        cells: [c.date, c.checkNo, d.no, ors?.no || '', d.office || '', cancelled ? `CANCELLED – ${fx.cardName(d.payeeId)}` : fx.cardName(d.payeeId), [...new Set(list.map((x) => x.uacs))].join(', '), cancelled ? `Cancelled ${long(c.voidedOn)}: ${c.reason || ''} (₱${c.amount.toLocaleString('en-PH', { minimumFractionDigits: 2 })})` : text(d.particulars, 160), cancelled ? 0 : c.amount],
      };
    });
    const total = round2(sum(out, (r) => r.cells[8]));
    const nos = rows.map((c) => String(c.checkNo)).sort((x, y) => x.localeCompare(y, 'en', { numeric: true }));
    return {
      key: `rci|${a.id}|${per.from}|${per.to}`, params: { account: a.id, fund: a.fund },
      doc: {
        title: KINDS.rci.title, appendix: KINDS.rci.appendix,
        header: [['Entity name', entityName()], ['Fund cluster', `${a.fund} · ${fundName(a.fund)}`], ['Bank name / account', accountLabel(a)], ['Period', per.label]],
        tables: [
          { columns: [{ label: 'Date' }, { label: 'Check no.' }, { label: 'DV/payroll no.' }, { label: 'ORS/BURS no.' }, { label: 'Responsibility center' }, { label: 'Payee', wrap: true }, { label: 'UACS object code' }, { label: 'Nature of payment', wrap: true }, { label: 'Amount', money: true }], rows: out, foot: [{ cells: ['Total', '', '', '', '', `${rows.length} check${rows.length === 1 ? '' : 's'}${out.some((r) => r.cancelled) ? `, ${out.filter((r) => r.cancelled).length} cancelled` : ''}`, '', '', total] }] },
          { title: 'Recapitulation', columns: [{ label: 'UACS object code' }, { label: 'Account title' }, { label: 'Amount', money: true }], rows: Object.entries(recap).sort().map(([u, v]) => ({ cells: [u, fx.accountTitle(u.slice(0, 8)), v] })), foot: [{ cells: ['Total', '', total] }] },
        ],
        certs: [{ role: 'certified', label: 'Certified correct:', text: certText.rci(nos[0], nos.at(-1)) }, { role: 'accounting', label: 'Received by (Accounting):', name: '', title: 'Signature over printed name, date and JEV no.' }],
        total,
      },
    };
  }

  function buildRadai(p, per) {
    const a = accountInfo(p.account);
    const recap = {};
    const out = [];
    for (const l of D().finLddaps.filter((x) => accountOf(x.fund, 'ada', x.bankId) === a.id && x.date >= per.from && x.date <= per.to).sort((x, y) => x.date.localeCompare(y.date) || x.no.localeCompare(y.no))) {
      for (const id of l.dvIds) {
        const d = fx.byId(D().finDvs, id);
        if (!d) continue;
        const { ors, list } = split(d);
        for (const x of list) recap[x.uacs] = round2((recap[x.uacs] || 0) + x.net);
        out.push({ ref: { kind: 'dv', id: d.id }, cells: [l.date, l.no, d.no, ors?.no || '', d.office || '', fx.cardName(d.payeeId), [...new Set(list.map((x) => x.uacs))].join(', '), text(d.particulars, 160), d.net] });
      }
    }
    const total = round2(sum(out, (r) => r.cells[8]));
    return {
      key: `radai|${a.id}|${per.from}|${per.to}`, params: { account: a.id, fund: a.fund },
      doc: {
        title: KINDS.radai.title, appendix: KINDS.radai.appendix,
        header: [['Entity name', entityName()], ['Fund cluster', `${a.fund} · ${fundName(a.fund)}`], ['Bank name / account', accountLabel(a)], ['Period', per.label]],
        tables: [
          { columns: [{ label: 'Date' }, { label: 'LDDAP-ADA no.' }, { label: 'DV/payroll no.' }, { label: 'ORS/BURS no.' }, { label: 'Responsibility center' }, { label: 'Payee', wrap: true }, { label: 'UACS object code' }, { label: 'Nature of payment', wrap: true }, { label: 'Amount', money: true }], rows: out, foot: [{ cells: ['Total', '', '', '', '', `${out.length} payment${out.length === 1 ? '' : 's'}`, '', '', total] }] },
          { title: 'Recapitulation', columns: [{ label: 'UACS object code' }, { label: 'Account title' }, { label: 'Amount', money: true }], rows: Object.entries(recap).sort().map(([u, v]) => ({ cells: [u, fx.accountTitle(u.slice(0, 8)), v] })), foot: [{ cells: ['Total', '', total] }] },
        ],
        certs: [{ role: 'certified', label: 'Certified correct:', text: certText.radai() }, { role: 'accounting', label: 'Received by (Accounting):', name: '', title: 'Signature over printed name, date and JEV no.' }],
        total,
      },
    };
  }

  function buildAcic(p, per, { no = '' } = {}) {
    const a = accountInfo(p.account);
    if (a.kind !== 'mds' || a.ledgerOnly) fail('The ACIC is for MDS sub-accounts only. Mark the account as an MDS sub-account in Finance settings → Banks & fees.');
    const key = `acic|${a.id}|${per.from}|${per.to}`;
    const done = advised(a.id, key);
    const issuedKeys = [];
    const cancelledKeys = [];
    const rows = [];
    for (const c of checks().filter((x) => x.account === a.id)) {
      const k = checkKey(c);
      const issued = c.date >= per.from && c.date <= per.to && !done.issued.has(k);
      // Cancelled in the period, or earlier but after the check was advised as issued (a cancellation dated
      // back into a period whose ACIC already went to the bank): the bank is told on the next ACIC.
      const cancelled = Boolean(c.voidedOn && c.voidedOn <= per.to && (c.voidedOn >= per.from || done.issued.has(k)) && !done.cancelled.has(k));
      if (!issued && !cancelled) continue;
      if (issued) issuedKeys.push(k);
      if (cancelled) cancelledKeys.push(k);
      const d = c.dv;
      rows.push({ ref: { kind: 'dv', id: d.id }, cancelled, issued, cells: [c.checkNo, c.date, fx.cardName(d.payeeId), uacsOf(d), c.amount, cancelled ? `${issued ? 'Issued and cancelled' : 'Cancelled'} ${long(c.voidedOn)}` : ''] });
    }
    const hidden = acicHidden();
    const ncas = a.fund === '01' ? fx.live(D().finNcas, per.to).filter((n) => n.date <= per.to && (n.validUntil || `${n.date.slice(0, 4)}-12-31`) >= per.from).map((n) => n.no) : [];
    const valid = rows.filter((r) => !r.cancelled);
    const total = round2(sum(valid, (r) => r.cells[4]));
    const totalCancelled = round2(sum(rows.filter((r) => r.cancelled), (r) => r.cells[4]));
    let columns = [{ label: 'Check no.' }, { label: 'Date of issue' }, { label: 'Payee', wrap: true }, { label: 'UACS object code', field: 'objectCode' }, { label: 'Amount', money: true }, { label: 'Remarks', wrap: true }];
    let tableRows = rows;
    // The counts are numbers (Excel adds them up); counts: their cells, which the fingerprint reads as
    // before, when they were text, so an ACIC certified then does not show as changed.
    let foot = [{ cells: ['Total, checks issued', valid.length, '', '', total, ''], counts: [1] }, { cells: ['Total, checks cancelled', rows.length - valid.length, '', '', totalCancelled, ''], counts: [1] }];
    if (hidden.objectCode) {
      const keep = (cells) => cells.filter((_, i) => i !== 3);
      columns = keep(columns);
      tableRows = rows.map((r) => ({ ...r, cells: keep(r.cells) }));
      foot = foot.map((r) => ({ cells: keep(r.cells), counts: r.counts }));
    }
    const header = [['Entity name', entityName()], ['Fund cluster', `${a.fund} · ${fundName(a.fund)}`]];
    if (!hidden.acicNo) header.push(['ACIC no.', no || '(given when issued)']);
    header.push(['Date', long(per.to)], ['MDS-GSB branch', a.name], ['MDS sub-account no.', a.number || '']);
    if (!hidden.allocationNo) header.push(['NCA / allocation no.', ncas.join(', ') || (a.fund === '01' ? '(no NCA recorded for the period)' : 'Not applicable')]);
    header.push(['Period of checks', per.label]);
    const used = [...new Set(Object.values(hidden).map((x) => x.id))].map((id) => agreements().find((x) => x.id === id));
    return {
      key, params: { account: a.id, fund: a.fund }, checkKeys: { issued: issuedKeys, cancelled: cancelledKeys },
      doc: {
        title: KINDS.acic.title, appendix: KINDS.acic.appendix,
        header,
        tables: [{ columns, rows: tableRows, foot }],
        notes: [
          `Total amount of checks issued: ${amountInWords(total)}.`,
          ...used.map((x) => `Left off this advice (${ACIC_FIELDS.filter(([f]) => hidden[f]?.id === x.id).map(([, l]) => l).join('; ')}) under the written agreement of ${agreementLine(x)}.`),
        ],
        certs: [
          { role: 'certified', label: 'Certified correct:', name: sig('accountant').name, title: sig('accountant').title || 'Chief Accountant' },
          { role: 'approved', label: 'Approved:', name: sig('head').name, title: sig('head').title || 'Head of Agency' },
          ...(hidden.bankLines ? [] : [{ role: 'bank', label: 'Received by (MDS-GSB):', name: '', title: 'Signature over printed name / date' }, { role: 'bank', label: 'Verified by (MDS-GSB):', name: '', title: 'Signature over printed name / date' }, { role: 'bank', label: 'Posted by (MDS-GSB):', name: '', title: 'Signature over printed name / date' }]),
        ],
        hidden: Object.keys(hidden),
        total,
      },
    };
  }

  // FAR No. 4 counts what left the fund's cash in the month, once. Rows: the current year's obligations
  // by allotment class, prior years' obligations (accounts payable), and payments with no obligation
  // (trust liabilities and others). Columns: how it was paid, the Tax Remittance Advices issued among them.
  // - A voucher counts its net paid; its taxes withheld count when they are remitted (TRA or bank), never twice.
  // - Cash paid by a special disbursing officer is left out: it spends an advance, and the check or ADA that
  //   paid the advance was already counted.
  const FAR4_COLS = [['check', 'MDS checks'], ['bank', 'Commercial bank'], ['ada', 'ADA (LDDAP-ADA)'], ['tra', 'Tax Remittance Advice']];
  const FAR4_ROWS = [...ALLOTMENT_CLASSES.map((c) => [c.id, `${c.id} · ${c.label}`]), ['PY', 'Prior years\' obligations (accounts payable)'], ['Others', 'Trust liabilities and other payments with no obligation']];
  function far4Flows(fund, from, to) {
    const yearStart = `${from.slice(0, 4)}-01-01`;
    const grid = Object.fromEntries(FAR4_ROWS.map(([r]) => [r, { check: 0, bank: 0, ada: 0, tra: 0 }]));
    const rowOf = (ors, x) => (!ors ? 'Others' : (ors.obligatedDate || ors.date) < yearStart ? 'PY' : grid[x.cls] && x.cls !== 'PY' ? x.cls : 'Others');
    const rowLabel = (r) => (r === 'PY' ? 'Prior years' : r);
    const detail = [];
    const add = (d, sign, date, ref, note) => {
      const { ors, list } = split(d);
      const rows = new Set();
      for (const x of list) {
        const r = rowOf(ors, x);
        rows.add(rowLabel(r));
        grid[r][d.mode] = round2(grid[r][d.mode] + sign * x.net);
      }
      detail.push({ ref: { kind: 'dv', id: d.id }, cancelled: sign < 0, cells: [date, d.no, ref, fx.cardName(d.payeeId), [...rows].join(', '), FAR4_COLS.find(([k]) => k === d.mode)?.[1] || d.mode, sign * d.gross, round2(sign * (d.gross - d.net)), sign * d.net, note || ''] });
    };
    for (const d of D().finDvs.filter((x) => x.fund === fund && ['check', 'bank', 'ada'].includes(x.mode))) {
      if (d.status === 'paid' && d.paidDate >= from && d.paidDate <= to) add(d, 1, d.paidDate, d.checkNo || fx.byId(D().finLddaps, d.lddapId)?.no || '');
      for (const v of d.voided || []) {
        const on = voidDate(d, v);
        const issuedIn = v.date >= from && v.date <= to;
        const voidIn = on >= from && on <= to;
        if (issuedIn && !voidIn) add(d, 1, v.date, v.checkNo, `Cancelled ${long(on)}`);
        if (voidIn && !issuedIn) add(d, -1, on, v.checkNo, `Check of ${long(v.date)} cancelled`);
      }
    }
    detail.sort((x, y) => x.cells[0].localeCompare(y.cells[0]));
    // A remittance is shared over the rows of the vouchers whose taxes it remits, in proportion to them.
    const remits = D().finRemittances.filter((r) => r.fund === fund && r.date >= from && r.date <= to);
    const remitRows = remits.map((r) => {
      const col = r.mode === 'tra' ? 'tra' : 'bank';
      const w = {};
      for (const d of D().finDvs.filter((x) => x.fund === fund && x.status === 'paid' && (x.paidDate || '').startsWith(r.month) && x.taxTotal > 0)) {
        const { ors, list } = split(d);
        for (const x of list) {
          const k = rowOf(ors, x);
          w[k] = round2((w[k] || 0) + x.gross - x.net);
        }
      }
      const parts = Object.entries(w).filter(([, v]) => v > 0);
      if (!parts.length) parts.push(['Others', 1]);
      const whole = sum(parts, ([, v]) => v);
      let left = r.amount;
      parts.forEach(([k, v], i) => {
        const share = i === parts.length - 1 ? round2(left) : round2((r.amount * v) / whole);
        left = round2(left - share);
        grid[k][col] = round2(grid[k][col] + share);
      });
      return { cells: [r.date, r.mode === 'tra' ? 'Tax Remittance Advice' : 'Bank / eFPS', r.ref || '', fx.monthLabel(r.month), parts.map(([k]) => rowLabel(k)).join(', '), r.amount] };
    });
    const rowTotal = (g) => round2(g.check + g.bank + g.ada + g.tra);
    const col = (k) => round2(sum(Object.values(grid), (g) => g[k]));
    const totals = Object.fromEntries(FAR4_COLS.map(([k]) => [k, col(k)]));
    return { grid, rowTotal, totals, total: round2(sum(Object.values(grid), rowTotal)), detail, remitRows, tra: round2(sum(remits, (r) => r.amount)) };
  }
  // The same payments and remittances as the ledger has them: net credits to the fund's cash accounts
  // (cash in bank, MDS and Cash–Tax Remittance Advice) by voucher payments, remittances and their reversals.
  function far4Ledger(fund, from, to) {
    const J = D().finJournals;
    const kindOf = (j) => (j.source?.kind === 'reversal' ? fx.byId(J, j.source.id)?.source?.kind : j.source?.kind);
    let t = 0;
    for (const j of J) {
      if (j.status !== 'posted' || j.fund !== fund || j.date < from || j.date > to || !['dv', 'remittance'].includes(kindOf(j))) continue;
      for (const l of j.lines) {
        if (!/^1010/.test(l.code)) continue;
        // Cash–TRA is debited and credited in the same entry; what was remitted is its credit.
        if (l.code === ACCT.cashTra) t += j.source.kind === 'reversal' ? -(l.debit || 0) : l.credit || 0;
        else t += (l.credit || 0) - (l.debit || 0);
      }
    }
    return round2(t);
  }

  function buildFar4(p, per) {
    const fund = fx.fund(String(p.fund || ''));
    const m = per.month;
    const f = far4Flows(fund, per.from, per.to);
    const summary = FAR4_ROWS.map(([r, label]) => ({ cells: [label, ...FAR4_COLS.map(([k]) => f.grid[r][k]), f.rowTotal(f.grid[r])] })).filter((r) => r.cells.slice(1).some((v) => v));
    const ledger = far4Ledger(fund, per.from, per.to);
    const diff = round2(f.total - ledger);
    const ncaMonth = fund === '01' ? round2(sum(fx.live(D().finNcas, per.to).filter((n) => n.date >= per.from && n.date <= per.to), (n) => n.amount)) : null;
    const ncaYear = fund === '01' ? round2(sum(fx.live(D().finNcas, per.to).filter((n) => n.date >= `${m.slice(0, 4)}-01-01` && n.date <= per.to), (n) => n.amount)) : null;
    // The NCA is spent through the MDS: checks and ADAs. What is left of it at the end of the month.
    const ytd = fund === '01' ? far4Flows(fund, `${m.slice(0, 4)}-01-01`, per.to).totals : null;
    const mdsYear = ytd ? round2(ytd.check + ytd.ada) : null;
    return {
      key: `far4|${fund}|${per.from}|${per.to}`, params: { fund },
      doc: {
        title: KINDS.far4.title, appendix: KINDS.far4.appendix,
        header: [['Entity name', entityName()], ['Fund cluster', `${fund} · ${fundName(fund)}`], ['For the month of', per.label],
          ...(ncaMonth !== null ? [['NCA received this month', ncaMonth], ['NCA received, year to date', ncaYear], ['Paid through the MDS (checks and ADA), year to date', mdsYear], ['NCA not yet used, year to date', round2(ncaYear - mdsYear)]] : []),
          ['Total disbursements this month', f.total],
          ['Per the cash ledgers (credits for these payments and remittances)', ledger]],
        tables: [
          { title: 'Disbursements by allotment class and mode of payment', columns: [{ label: 'Allotment class', wrap: true }, ...FAR4_COLS.map(([, label]) => ({ label, money: true })), { label: 'Total', money: true }], rows: summary, foot: [{ cells: ['Total', ...FAR4_COLS.map(([k]) => f.totals[k]), f.total] }] },
          { title: 'Taxes withheld remitted this month (included above)', columns: [{ label: 'Date' }, { label: 'Mode' }, { label: 'Reference' }, { label: 'Taxes of the month' }, { label: 'Charged to' }, { label: 'Amount', money: true }], rows: f.remitRows, foot: [{ cells: ['Total', '', '', '', '', f.tra] }] },
          { title: 'Vouchers paid (net of taxes withheld; the taxes count when remitted)', columns: [{ label: 'Date' }, { label: 'DV no.' }, { label: 'Check / LDDAP-ADA no.' }, { label: 'Payee', wrap: true }, { label: 'Class' }, { label: 'Mode' }, { label: 'Gross', money: true }, { label: 'Taxes withheld', money: true }, { label: 'Net paid', money: true }, { label: 'Remarks', wrap: true }], rows: f.detail, foot: [{ cells: ['Total net paid', '', '', '', '', '', '', '', round2(sum(f.detail, (r) => r.cells[8])), ''] }] },
        ],
        notes: [
          diff === 0 ? 'Agrees with the books: the cash ledgers show the same total for these payments and remittances.' : `Does not agree with the books: the cash ledgers show ₱${ledger.toLocaleString('en-PH', { minimumFractionDigits: 2 })}, a difference of ₱${diff.toLocaleString('en-PH', { minimumFractionDigits: 2 })}. Look for a payment or remittance posted in another month or corrected by a journal entry.`,
          'Laid out after FAR No. 4 of the COA-DBM joint circular on budget and financial accountability reports; the Chief Accountant confirms the layout against the current circular. Amounts by class follow each voucher\'s obligation lines; an obligation of an earlier year is a prior year\'s account payable. Cash paid by special disbursing officers is not listed: the advance that funded it was.',
        ],
        certs: [{ role: 'certified', label: 'Certified correct:' }, { role: 'approved', label: 'Approved:', name: sig('head').name, title: sig('head').title || 'Head of Agency' }],
        ledger: { amount: ledger, agrees: diff === 0, difference: diff },
        total: f.total,
      },
    };
  }

  function buildRaaf(p, per) {
    const collector = p.collectorId ? fx.byId(D().users, p.collectorId) || fail('Collecting officer not found.') : null;
    const pad = (n) => (n ? String(n).padStart(7, '0') : '');
    const rows = [];
    const list = D().finBooklets.filter((b) => (!collector || b.collectorId === collector.id) && b.issuedDate <= per.to).sort((a, b) => (a.form || '').localeCompare(b.form || '') || a.from - b.from);
    const t = { begin: 0, received: 0, issued: 0, end: 0 };
    for (const b of list) {
      const used = D().finReceipts.filter((r) => r.bookletId === b.id).map((r) => ({ serial: Number(r.no), date: r.date }));
      const before = used.filter((r) => r.date < per.from);
      const inMonth = used.filter((r) => r.date >= per.from && r.date <= per.to);
      const through = used.filter((r) => r.date <= per.to);
      const qty = b.to - b.from + 1;
      const nextAfter = (rs) => (rs.length ? Math.max(...rs.map((r) => r.serial)) + 1 : b.from);
      const begin = b.issuedDate < per.from ? qty - before.length : 0;
      const received = b.issuedDate >= per.from ? qty : 0;
      const issued = inMonth.length;
      const end = begin + received - issued;
      if (!begin && !received && !issued) continue;
      t.begin += begin;
      t.received += received;
      t.issued += issued;
      t.end += end;
      const name = `AF ${b.form} · Official Receipt${collector ? '' : ` · ${fx.byId(D().users, b.collectorId)?.name || ''}`}`;
      rows.push({ cells: [name, begin || '', begin ? pad(nextAfter(before)) : '', begin ? pad(b.to) : '', received || '', received ? pad(b.from) : '', received ? pad(b.to) : '', issued || '', issued ? pad(Math.min(...inMonth.map((r) => r.serial))) : '', issued ? pad(Math.max(...inMonth.map((r) => r.serial))) : '', end || '', end ? pad(nextAfter(through)) : '', end ? pad(b.to) : ''] });
    }
    return {
      key: `raaf|${collector?.id || 'all'}|${per.from}|${per.to}`, params: { collectorId: collector?.id || '' }, collector,
      doc: {
        title: KINDS.raaf.title, appendix: KINDS.raaf.appendix,
        header: [['Entity name', entityName()], ['Accountable officer', collector ? collector.name : 'All collecting officers'], ['For the month of', per.label]],
        tables: [{ columns: [{ label: 'Name of form and no.', wrap: true }, { label: 'Beginning qty' }, { label: 'From' }, { label: 'To' }, { label: 'Received qty' }, { label: 'From' }, { label: 'To' }, { label: 'Issued qty' }, { label: 'From' }, { label: 'To' }, { label: 'Ending qty' }, { label: 'From' }, { label: 'To' }], rows, foot: [{ cells: ['Total', t.begin, '', '', t.received, '', '', t.issued, '', '', t.end, '', ''] }] }],
        notes: ['Official receipt booklets (Accountable Form 51). Checks are not yet kept as accountable forms in ATLAS.'],
        certs: [{ role: 'certified', label: 'Certified correct:', text: certText.raaf() }],
        total: t.end,
      },
    };
  }

  const BUILD = { rci: buildRci, radai: buildRadai, acic: buildAcic, far4: buildFar4, raaf: buildRaaf };
  // The live report for a query: its key, parameters and document (as a draft: no names frozen yet).
  function live(kind, q, extra) {
    const k = kindOf(kind);
    const per = periodOf(q, k.periods, k.lastMonth);
    const p = { account: String(q.account || ''), fund: String(q.fund || ''), collectorId: String(q.collectorId || '') };
    if (['rci', 'radai', 'acic'].includes(kind) && !p.account) p.account = (accountChoices(kind).find((a) => a.used && a.kind === 'mds') || accountChoices(kind).find((a) => a.used) || accountChoices(kind)[0])?.id || fail(kind === 'acic' ? 'No bank account is marked as an MDS sub-account yet (Finance settings → Banks & fees).' : 'Add the bank accounts in Finance settings → Banks & fees.');
    if (kind === 'far4' && !p.fund) p.fund = S().funds[0];
    const r = BUILD[kind](p, per, extra);
    r.doc.fileName = `${KINDS[kind].short} ${r.params.fund ? `fund ${r.params.fund} ` : ''}${per.from === per.to ? per.from : `${per.from} to ${per.to}`}`;
    return { ...r, period: per, params: { ...r.params, period: per.period, from: per.from, to: per.to, ...(per.date ? { date: per.date } : {}), ...(per.month ? { month: per.month } : {}), ...(per.year ? { year: per.year } : {}) } };
  }
  // The officer's and the head's lines as they read on a draft (the names come from today's settings).
  function draftCerts(kind, doc, r) {
    const officer = kind === 'raaf' && r.collector ? { name: r.collector.name, title: 'Collecting Officer' } : kind === 'far4' ? sig('accountant') : sig('cashier');
    const certs = doc.certs.map((c) => (c.role === 'certified' && c.name === undefined ? { ...c, name: officer.name, title: officer.title || officerTitle(kind) } : c));
    const n = KINDS[kind].noted ? notedBy() : null;
    if (n) certs.splice(1, 0, { role: 'noted', ...n });
    return certs;
  }
  const fingerprint = (doc) => createHash('sha256').update(JSON.stringify((doc.tables || []).map((t) => [t.rows.map((r) => r.cells), (t.foot || []).map((r) => (r.counts ? r.cells.map((c, i) => (r.counts.includes(i) ? String(c) : c)) : r.cells))]))).digest('hex').slice(0, 20);
  const versionSummary = (r) => ({ id: r.id, kind: r.kind, title: KINDS[r.kind].title, no: r.no || '', version: r.version, label: r.periodLabel, from: r.params.from, to: r.params.to, account: r.params.account || '', fund: r.params.fund || '', collectorId: r.params.collectorId || '', accountLabel: r.accountLabel || '', certifiedBy: r.certifiedBy, reason: r.reason || '', supersededBy: r.supersededBy || null, supersededAt: r.supersededAt || null, total: r.doc.total ?? null });
  const current = (key) => D().finCashReports.filter((r) => r.key === key && !r.supersededBy).at(-1) || null;
  const statusLine = (r) => `Certified${r.version > 1 ? ` (version ${r.version})` : ''} by ${r.certifiedBy.name} on ${long(r.certifiedBy.date || manilaDate(r.certifiedBy.at))}${r.supersededBy ? ' · REPLACED by a later version' : ''}`;
  const frozen = (r) => ({ ...r.doc, status: statusLine(r) });

  // GET: the report as it stands now, with its certified versions (if any).
  route('GET', '/api/finance/cash-reports/:kind', 'finance:finance.view', ({ user, params, query }) => {
    const r = live(params.kind, query);
    const cur = current(r.key);
    const doc = { ...r.doc, certs: draftCerts(params.kind, r.doc, r), status: 'DRAFT – not certified' };
    return {
      kind: params.kind, title: KINDS[params.kind].title, params: r.params, period: r.period, doc,
      accounts: ['rci', 'radai', 'acic'].includes(params.kind) ? accountChoices(params.kind) : [],
      versions: D().finCashReports.filter((x) => x.key === r.key).map(versionSummary).reverse(),
      current: cur ? { ...versionSummary(cur), doc: frozen(cur) } : null,
      changed: cur ? cur.fingerprint !== fingerprint(r.doc) : false,
      canCertify: userCan(user, KINDS[params.kind].perm),
      notOver: r.period.to > fx.today(), // certified once the period ends
      notedBy: KINDS[params.kind].noted ? notedBy() : null,
      ...(params.kind === 'acic' ? { hidden: Object.keys(acicHidden()), empty: !r.doc.tables[0].rows.length } : {}),
    };
  });
  // The register: certified reports of one kind, newest first.
  route('GET', '/api/finance/cash-reports', 'finance:finance.view', ({ query }) => {
    const kind = KINDS[query.kind] ? query.kind : '';
    return D().finCashReports.filter((r) => (!kind || r.kind === kind) && (!query.account || r.params.account === query.account)).slice(-200).reverse().map(versionSummary);
  });
  route('GET', '/api/finance/cash-report-versions/:id', 'finance:finance.view', ({ params }) => {
    const r = fx.byId(D().finCashReports, params.id) || fail('Report not found.', 404);
    return { ...versionSummary(r), doc: frozen(r) };
  });

  // Certify (for the ACIC: issue): the document is frozen with the names and titles of the day.
  route('POST', '/api/finance/cash-reports/:kind/certify', 'finance:finance.view', ({ user, params, body }) => {
    const k = kindOf(params.kind);
    if (!userCan(user, k.perm)) fail(`Your account cannot certify the ${k.short}.`, 403);
    const q = { ...body, period: String(body.period || '') };
    const probe = live(params.kind, q);
    // A report is certified for a period that is over (or ends today): never for days still to come.
    if (probe.period.to > fx.today()) fail(`${probe.period.label} is not over yet: certify the ${k.short} on or after ${long(probe.period.to)}.${k.periods.includes('range') ? ' For the days so far, pick From – to, ending today.' : ''}`);
    const prev = current(probe.key);
    const reason = text(body.reason, 300);
    if (prev && reason.length < 5) fail(`This ${k.short} was already certified (version ${prev.version}). To certify it again, give the reason for the new version.`);
    const no = params.kind === 'acic' ? prev?.no || '' : '';
    const r = live(params.kind, q, { no: no || 'pending' });
    if (params.kind === 'acic' && !r.doc.tables[0].rows.length) fail('No checks to advise for this account and period: every check in it is already on an ACIC, or none was issued or cancelled.');
    if (params.kind === 'raaf' && r.collector && r.collector.id !== user.id) fail(`Only ${r.collector.name} certifies their own RAAF. Leave the officer as "All collecting officers" to certify the office's report.`);
    // The accountable officer certifies in their own name; the head of office only notes.
    const officerName = params.kind === 'acic' ? sig('accountant').name : user.name;
    if (params.kind === 'acic' && (!sig('accountant').name || !sig('head').name)) fail('Put the Chief Accountant\'s and the head of agency\'s names in Finance settings → Signatories first.');
    const certs = r.doc.certs.map((c) => (c.role === 'certified' && c.name === undefined ? { ...c, name: user.name, title: params.kind === 'raaf' && r.collector ? 'Collecting Officer' : officerTitle(params.kind) } : c));
    const n = k.noted ? notedBy() : null;
    if (n) {
      if (!n.name) fail(`The office picked for "Noted by" (${fx.office(n.officeCode)?.name}) has no head. Put the head's name in Finance settings → Funds & offices.`);
      if (samePerson(n.name, officerName)) fail(`${n.name} would sign twice: as the certifying officer and as "Noted by". The head of office only notes another officer's report; pick another office for "Noted by" in Finance settings → Signatories.`);
      certs.splice(1, 0, { role: 'noted', ...n });
    }
    let finalNo = no;
    if (params.kind === 'acic' && !finalNo) finalNo = fx.nextNo('acic', { fund: r.params.fund, date: r.period.to });
    if (params.kind === 'acic') {
      const hdr = r.doc.header.find((h) => h[0] === 'ACIC no.');
      if (hdr) hdr[1] = finalNo;
    }
    const acct = r.params.account ? accountInfo(r.params.account) : null;
    const rec = {
      id: randomUUID(), kind: params.kind, key: r.key, params: r.params, version: (prev?.version || 0) + 1, no: finalNo,
      periodLabel: r.period.label, accountLabel: acct ? accountLabel(acct) : r.collector ? r.collector.name : r.params.fund ? `Fund ${r.params.fund}` : 'All collecting officers',
      doc: { ...r.doc, certs }, fingerprint: fingerprint(r.doc), ...(r.checkKeys ? { checkKeys: r.checkKeys } : {}),
      certifiedBy: { id: user.id, name: user.name, at: iso(), date: manilaDate(iso()) }, reason: prev ? reason : '', supersedes: prev?.id || null, supersededBy: null, createdAt: iso(),
    };
    if (prev) Object.assign(prev, { supersededBy: rec.id, supersededAt: iso() });
    D().finCashReports.push(rec);
    fx.audit(user, `${params.kind === 'acic' ? `Issued ACIC ${finalNo}` : `Certified the ${k.title}`}, ${rec.accountLabel}, ${rec.periodLabel}${prev ? ` (version ${rec.version}, replaces version ${prev.version}: ${reason})` : ''}${n ? `; noted by ${n.name}` : ''}`, { kind: 'cash-report', ref: rec.id });
    save();
    return { ...versionSummary(rec), doc: frozen(rec) };
  });

  // Excel: the report as it stands (a draft), or a certified version as it was signed.
  const excel = (doc, sheet) => {
    const buf = xlsx([{ name: sheet, rows: docRows(doc) }]);
    return { raw: buf, type: XLSX_TYPE, headers: { 'Content-Type': XLSX_TYPE, 'Content-Disposition': `attachment; filename="${docFileName(doc, 'xlsx')}"`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } };
  };
  route('GET', '/api/finance/cash-reports/:kind/xlsx', 'finance:finance.view', ({ params, query }) => {
    const r = live(params.kind, query);
    return excel({ ...r.doc, certs: draftCerts(params.kind, r.doc, r), status: 'DRAFT – not certified' }, KINDS[params.kind].short);
  });
  route('GET', '/api/finance/cash-report-versions/:id/xlsx', 'finance:finance.view', ({ params }) => {
    const r = fx.byId(D().finCashReports, params.id) || fail('Report not found.', 404);
    return excel(frozen(r), KINDS[r.kind].short);
  });

  // ----- ACIC layout agreements (PL-47–PL-50) -----
  const agreementView = (a) => ({ ...a, fieldLabels: a.fields.map((f) => ACIC_FIELDS.find(([k]) => k === f)?.[1] || f), line: agreementLine(a) });
  route('GET', '/api/finance/acic/agreements', 'finance:finance.view', ({ user }) => {
    const hidden = acicHidden();
    return {
      fields: ACIC_FIELDS.map(([key, label, row]) => ({ key, label, row, hidden: Boolean(hidden[key]), agreementId: hidden[key]?.id || null, covered: agreements().some((a) => !a.revoked && a.fields.includes(key)) })),
      agreements: agreements().slice().reverse().map(agreementView),
      canEdit: userCan(user, 'finance.accounts'),
    };
  });
  route('POST', '/api/finance/acic/agreements', 'finance:finance.accounts', ({ user, body }) => {
    const fields = [...new Set(Array.isArray(body.fields) ? body.fields.map(String) : [])].filter((f) => ACIC_FIELDS.some(([k]) => k === f));
    if (!fields.length) fail('Tick the field(s) the agreement allows to leave off the ACIC.');
    const coaRef = text(body.coaRef, 120) || fail('Give the reference of the COA auditor\'s written agreement (letter or memorandum no.).');
    const bankRef = text(body.bankRef, 120) || fail('Give the reference of the bank\'s written agreement. Both the COA auditor and the bank must agree.');
    const coaDate = fx.date(body.coaDate, 'Date of the COA auditor\'s agreement');
    const bankDate = fx.date(body.bankDate, 'Date of the bank\'s agreement');
    if (coaDate > fx.today() || bankDate > fx.today()) fail('An agreement cannot be dated in the future.');
    const a = {
      id: randomUUID(), fields, coaRef, coaDate, coaAuditor: text(body.coaAuditor, 120), bankRef, bankDate, bankName: text(body.bankName, 120), note: text(body.note, 300),
      recordedBy: user.name, recordedById: user.id, at: iso(), revoked: null,
    };
    agreements().push(a);
    fx.audit(user, `Recorded a written agreement to leave off the ACIC: ${fields.map((f) => ACIC_FIELDS.find(([k]) => k === f)[1]).join('; ')} (${agreementLine(a)})`, { kind: 'acic-agreement', ref: a.id });
    save();
    return agreementView(a);
  });
  route('POST', '/api/finance/acic/agreements/:id/revoke', 'finance:finance.accounts', ({ user, params, body }) => {
    const a = agreements().find((x) => x.id === params.id) || fail('Agreement not found.', 404);
    if (a.revoked) fail('This agreement was already withdrawn.');
    const reason = text(body.reason, 300);
    if (reason.length < 5) fail('Give the reason the agreement is withdrawn.');
    a.revoked = { by: user.name, byId: user.id, at: iso(), reason };
    const h = S().acicHidden || {};
    const off = Object.keys(h).filter((f) => h[f] === a.id);
    for (const f of off) delete h[f];
    S().acicHidden = h;
    fx.audit(user, `Withdrew the ACIC agreement ${a.coaRef} / ${a.bankRef}: ${reason}${off.length ? `. Printed again: ${off.map((f) => ACIC_FIELDS.find(([k]) => k === f)[1]).join('; ')}` : ''}`, { kind: 'acic-agreement', ref: a.id });
    save();
    return agreementView(a);
  });
  // A switch: leave a field off the ACIC print (only under an agreement that covers it), or print it again.
  route('PUT', '/api/finance/acic/layout', 'finance:finance.accounts', ({ user, body }) => {
    const field = ACIC_FIELDS.find(([k]) => k === body.field) || fail('Unknown ACIC field.');
    const h = { ...(S().acicHidden || {}) };
    if (body.hide) {
      const a = body.agreementId ? activeAgreement(String(body.agreementId), field[0]) : agreements().filter((x) => !x.revoked && x.fields.includes(field[0])).at(-1);
      if (!a) fail(`The ${field[1]} is prescribed (GAM Appendix 39). It can be left off only under a written agreement of the COA auditor and the bank that covers it: record the agreement first.`, 403);
      h[field[0]] = a.id;
      fx.audit(user, `ACIC: left off the ${field[1]} (${field[2]}) under the agreement of ${agreementLine(a)}`, { kind: 'acic-layout', ref: a.id });
    } else {
      if (!h[field[0]]) fail(`The ${field[1]} is already printed.`);
      delete h[field[0]];
      fx.audit(user, `ACIC: the ${field[1]} is printed again`, { kind: 'acic-layout' });
    }
    S().acicHidden = h;
    save();
    return { hidden: Object.keys(acicHidden()) };
  });

  // A certified report stands as it was signed: a payment, a voided check, an LDDAP-ADA, a tax remittance,
  // a receipt or a booklet dated into the period of a certified report, that would change it, is refused
  // (owner decision 2026-12-16: refuse, never re-certify on the fly). It is dated in a period not yet
  // certified instead; a correction of a certified period goes on the next one (a cancelled check is on the
  // next ACIC). watch(date) is called before the change, and what it returns after it (the request then
  // fails and Finance's records are put back, server/api.js).
  function watch(date) {
    const list = D().finCashReports.filter((r) => !r.supersededBy && r.params.to >= date);
    const now = (r) => {
      try {
        return fingerprint(live(r.kind, r.params).doc);
      } catch {
        return null; // a report that cannot be built now (e.g. its account is gone) is not compared
      }
    };
    const before = list.map(now);
    return () => list.forEach((r, i) => {
      if (before[i] === null || now(r) === before[i]) return;
      const k = KINDS[r.kind];
      fail(`The ${r.kind === 'acic' ? `ACIC ${r.no}` : k.short} for ${r.accountLabel}, ${r.periodLabel}, is certified${r.version > 1 ? ` (version ${r.version})` : ''}, and this would change it. A certified period is closed: date this after ${long(r.params.to)}, in a period not yet certified.`);
    });
  }

  // For the settings, the demo, and the payments (watch).
  fx.cashReports = { accountChoices, bankKind, live, watch };
}

// ----- Demo (server/finance-demo.js calls this last): the MDS sub-account, the head who notes, one
// cancelled and reissued check, a certified Report of Checks Issued and an issued ACIC. -----
export function addCashReportsDemo(data, { A, C, today }) {
  const s = A.get('/api/finance/settings');
  A.put('/api/finance/settings', {
    bankAccounts: [...s.bankAccounts.map((b) => ({ ...b, kind: bankKind(b) })), { ...DEMO_MDS }],
    notedByOffice: s.offices.some((o) => o.code === 'ADM') ? 'ADM' : '',
  });
  const mdsChecks = () => data.finDvs.filter((d) => d.demo !== false && d.fund === '01' && d.mode === 'check' && d.status === 'paid' && d.checkNo);
  // A spoiled check, cancelled and replaced the same day by the next one (a cash advance: no taxes).
  const spoiled = mdsChecks().filter((d) => d.kind === 'advance' && !data.finLiquidations.some((l) => l.dvId === d.id)).at(-1);
  if (spoiled) {
    const next = String(Math.max(...data.finDvs.map((d) => Number(d.checkNo) || 0), ...data.finDvs.flatMap((d) => (d.voided || []).map((v) => Number(v.checkNo) || 0))) + 1);
    const day = spoiled.paidDate;
    A.post(`/api/finance/dvs/${spoiled.id}/void-payment`, { reason: 'Spoiled: the amount in words was misprinted', date: day });
    C.post(`/api/finance/dvs/${spoiled.id}/pay`, { checkNo: next, date: day });
  }
  const mds = A.get('/api/finance/settings').bankAccounts.find((b) => b.kind === 'mds');
  const months = [...new Set(mdsChecks().map((d) => d.paidDate.slice(0, 7)))].filter((m) => m < today.slice(0, 7)).sort();
  if (mds && months.length) C.post('/api/finance/cash-reports/rci/certify', { account: mds.id, period: 'month', month: months.at(-1) });
  const first = mdsChecks().map((d) => d.paidDate).sort()[0];
  if (mds && first && A.get('/api/finance/settings').signatories.head.name) C.post('/api/finance/cash-reports/acic/certify', { account: mds.id, period: 'day', date: first });
}

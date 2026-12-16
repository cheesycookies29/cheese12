// The next number in a series an administrator can format (Settings → Numbering):
// student numbers, employee numbers, document requests, appointment papers, MERFs and training applications. A series restarts each year
// (or month) when its format has {YYYY}/{YY} ({MM}); numbers already in use are skipped,
// so changing the format never hands out a number twice.
import { DEFAULT_NUMBERING, formatSerial, seriesKey } from '../shared/numbering.js';
import { localDate } from './util.js';

const trailing = (no) => Number((String(no ?? '').match(/(\d+)$/) || [])[1]) || 0;

// What each series has already used, and where a series with no counter yet starts.
const SERIES = {
  studentNo: (data) => ({ used: new Set(data.users.map((u) => u.studentNo).filter(Boolean)), seed: () => 0 }),
  // Continues after the highest employee number already given (EMP-0042 → 43).
  employeeNo: (data) => ({ used: new Set(data.employees.map((e) => e.employeeNo).filter(Boolean)), seed: () => data.employees.reduce((m, e) => Math.max(m, trailing(e.employeeNo)), 0) }),
  // Continues after this year's requests.
  documentRequest: (data, date) => ({ used: new Set(data.documentRequests.map((r) => r.refNo)), seed: () => data.documentRequests.filter((r) => String(r.refNo || '').includes(date.slice(0, 4))).length }),
  // Orders of payment (server/fees.js): continue after this year's.
  orderOfPayment: (data, date) => {
    const refs = (data.ordersOfPayment || []).map((o) => o.no).filter(Boolean);
    return { used: new Set(refs), seed: () => refs.filter((r) => String(r).includes(date.slice(0, 4))).length };
  },
  // Appointment papers (People, server/appointment.js): each issued paper has its own number.
  appointment: (data, date) => {
    const refs = (data.appointments || []).flatMap((a) => (a.papers || []).map((p) => p.refNo)).filter(Boolean);
    return { used: new Set(refs), seed: () => refs.filter((r) => String(r).includes(date.slice(0, 4))).length };
  },
  // MERFs (People, server/hris-merf.js): continue after the highest of this year's.
  merf: (data, date) => {
    const refs = (data.requests || []).filter((r) => r.kind === 'merf').map((r) => r.no).filter(Boolean);
    return { used: new Set(refs), seed: () => refs.filter((r) => String(r).includes(date.slice(0, 4))).reduce((m, r) => Math.max(m, trailing(r)), 0) };
  },
  // Training applications (People → Learning & development, server/hris-ld.js): continue after the highest of this year's.
  ldApplication: (data, date) => {
    const refs = (data.ldApplications || []).map((a) => a.no).filter(Boolean);
    return { used: new Set(refs), seed: () => refs.filter((r) => String(r).includes(date.slice(0, 4))).reduce((m, r) => Math.max(m, trailing(r)), 0) };
  },
  // Old-records batches (Academic, server/academic-records.js): a batch number is never given twice,
  // even after batches are removed (the demo's, say). Continues after the highest of this year's.
  legacyBatch: (data, date) => {
    const refs = (data.legacyBatches || []).map((b) => b.no).filter(Boolean);
    return { used: new Set(refs), seed: () => refs.filter((r) => String(r).includes(date.slice(0, 4))).reduce((m, r) => Math.max(m, trailing(r)), 0) };
  },
};
// A series with a fixed format (not one of Settings → Numbering).
const FIXED_FORMATS = { legacyBatch: 'OR-{YYYY}-{N4}' };

export function nextNumber(data, kind, { date = localDate(), format = FIXED_FORMATS[kind] || data.settings?.numbering?.[kind] || DEFAULT_NUMBERING[kind] } = {}) {
  const { used, seed } = SERIES[kind](data, date);
  const key = seriesKey(format, date);
  data.counters ||= {};
  const c = (data.counters[kind] ||= {});
  let n = c[key] ?? seed();
  let no;
  do no = formatSerial(format, { date, serial: ++n });
  while (used.has(no));
  c[key] = n;
  return no;
}

// The number the next record would get with `format`, without using it up (the Settings preview).
export function previewNumber(data, kind, format, date = localDate()) {
  const copy = { ...data, counters: structuredClone(data.counters || {}) };
  return nextNumber(copy, kind, { date, format });
}

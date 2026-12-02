// Performance (IPCR ratings) and rewards in ATLAS People (HRIS requests PL-056 "Link the IPCR to L&D when the
// required rating is not met" and PL-058 "Improve rewards and recognition";
// docs/council/2026-11-cbsua-requests/analysis/2026-12-02-hris-pl056-pl058-pl060.md).
// Shared by the server (server/hris-perf.js) and the browser (People → Performance (IPCR), Rewards &
// recognition, the employee record, My development and My HR record), so it stays free of Node and DOM APIs.
//
//  - The IPCR itself is CBSUA's form, filled and rated by the supervisor. HR records its final numerical rating
//    for each rating period, with the signed form attached; ATLAS works out the adjectival rating.
//  - A rating below the required rating (a setting) adds a development need to the employee's IDP for the year
//    the next rating period starts (server/hris-perf.js; the IDP is L&D's, server/hris-ld.js).
//  - Rewards: a register of awards per employee (kind from a list HR keeps).

// ----- The rating scale (CSC SPMS, MC No. 6, s. 2012): the lowest rating of each adjectival rating -----
export const ADJECTIVAL = [
  ['outstanding', 'Outstanding', 4.5],
  ['very-satisfactory', 'Very Satisfactory', 3.5],
  ['satisfactory', 'Satisfactory', 2.5],
  ['unsatisfactory', 'Unsatisfactory', 1.5],
  ['poor', 'Poor', 1],
];
export const RATING_MIN = 1;
export const RATING_MAX = 5;
// A rating as the form gives it: three decimals at most (4.125), never float noise.
export const roundRating = (r) => Math.round(((Number(r) || 0) + Number.EPSILON) * 1000) / 1000;
// Two decimals (4.10), or three when the third is used (4.125).
export const ratingText = (r) => (r !== '' && r != null && Number.isFinite(Number(r)) ? Number(r).toFixed(Math.round(Number(r) * 1000) % 10 ? 3 : 2) : '');
export function adjectivalOf(rating) {
  const r = roundRating(rating);
  return ADJECTIVAL.find(([, , min]) => r >= min) || ADJECTIVAL.at(-1);
}
export const adjectivalKey = (rating) => adjectivalOf(rating)[0];
export const adjectivalLabel = (rating) => adjectivalOf(rating)[1];

// ----- The required rating (setting): a rating below it calls for a development need -----
// 'off': no rating adds one.
export const REQUIRED_CHOICES = [
  ['very-satisfactory', 'Very Satisfactory'],
  ['satisfactory', 'Satisfactory'],
  ['unsatisfactory', 'Unsatisfactory'],
  ['off', 'Off: ratings add no development need'],
];
export const requiredLabel = (k) => REQUIRED_CHOICES.find(([id]) => id === k)?.[1] || k;
const minOf = (k) => ADJECTIVAL.find(([id]) => id === k)?.[2] ?? null;
// Whether a rating is below the required rating (false when the rule is off).
export function belowRequired(rating, required) {
  const min = minOf(required);
  return min != null && roundRating(rating) < min;
}

// ----- Rating periods -----
// Semestral (the default): "2026-1" is January to June 2026, "2026-2" July to December. Yearly: "2026".
export const PERIOD_KINDS = [
  ['semester', 'Twice a year (January–June, July–December)'],
  ['year', 'Once a year (January–December)'],
];
const PERIOD_RE = /^(\d{4})(?:-([12]))?$/;
export const isPeriod = (p) => PERIOD_RE.test(String(p || '')) && Number(String(p).slice(0, 4)) >= 2000 && Number(String(p).slice(0, 4)) <= 2100;
export function periodRange(p) {
  const m = PERIOD_RE.exec(String(p || ''));
  if (!m) return null;
  const y = m[1];
  if (!m[2]) return { start: `${y}-01-01`, end: `${y}-12-31` };
  return m[2] === '1' ? { start: `${y}-01-01`, end: `${y}-06-30` } : { start: `${y}-07-01`, end: `${y}-12-31` };
}
export function periodLabel(p) {
  const m = PERIOD_RE.exec(String(p || ''));
  if (!m) return String(p || '');
  if (!m[2]) return `January–December ${m[1]}`;
  return m[2] === '1' ? `January–June ${m[1]}` : `July–December ${m[1]}`;
}
// The period a date falls in.
export function periodOf(date, kind = 'semester') {
  const y = String(date).slice(0, 4);
  if (kind === 'year') return y;
  return `${y}-${Number(String(date).slice(5, 7)) <= 6 ? 1 : 2}`;
}
// The period after p (of the same kind as p).
export function nextPeriod(p) {
  const m = PERIOD_RE.exec(String(p || ''));
  if (!m) return null;
  const y = Number(m[1]);
  if (!m[2]) return String(y + 1);
  return m[2] === '1' ? `${y}-2` : `${y + 1}-1`;
}
// The periods HR may record: the current one and the `back` before it, newest first.
export function recentPeriods(today, kind = 'semester', back = 4) {
  const out = [periodOf(today, kind)];
  while (out.length <= back) {
    const m = PERIOD_RE.exec(out.at(-1));
    const y = Number(m[1]);
    out.push(kind === 'year' ? String(y - 1) : m[2] === '2' ? `${y}-1` : `${y - 1}-2`);
  }
  return out;
}
// The IDP year a development need goes to: the year the next rating period starts.
export const idpYearFor = (p) => Number(String(nextPeriod(p) || '').slice(0, 4)) || null;

// ----- Rewards -----
export const DEFAULT_AWARD_KINDS = [
  'Loyalty award',
  'Best employee',
  'Superior accomplishment',
  'Suggestion or innovation',
  'Gantimpala Agad (on the spot)',
  'Honor Awards Program (CSC)',
  'Other',
];

// ----- Settings (People → Performance (IPCR) → Settings; Rewards & recognition → Settings; Settings center) -----
export const PERF_LIMITS = { kinds: 30, kind: 80, title: 200, text: 600, note: 500, amount: 10000000, ratings: 5000, awards: 5000 };
export const DEFAULT_PERF_SETTINGS = { periods: 'semester', requiredRating: 'satisfactory', awardKinds: [...DEFAULT_AWARD_KINDS] };
export function mergePerfSettings(s = {}) {
  const v = s && typeof s === 'object' ? s : {};
  const kinds = Array.isArray(v.awardKinds)
    ? [...new Set(v.awardKinds.map((k) => String(k ?? '').trim().slice(0, PERF_LIMITS.kind)).filter(Boolean))].slice(0, PERF_LIMITS.kinds)
    : [...DEFAULT_AWARD_KINDS];
  return {
    periods: PERIOD_KINDS.some(([k]) => k === v.periods) ? v.periods : 'semester',
    requiredRating: REQUIRED_CHOICES.some(([k]) => k === v.requiredRating) ? v.requiredRating : 'satisfactory',
    awardKinds: kinds.length ? kinds : [...DEFAULT_AWARD_KINDS],
  };
}

// The objective written on a development need's IDP item.
export const needObjective = (required, period) => `Reach at least ${requiredLabel(required)} in the next rating period (${periodLabel(nextPeriod(period))})`;

// ----- Reports (CSV; the server adds the byte-order mark) -----
const esc = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
export const toCsv = (columns, rows) => `${[columns.map(([, l]) => esc(l)).join(','), ...rows.map((r) => columns.map(([k]) => esc(r[k])).join(','))].join('\r\n')}\r\n`;
export const RATING_COLUMNS = [
  ['employeeNo', 'Employee no.'], ['name', 'Name'], ['department', 'Office or department'], ['position', 'Position'],
  ['period', 'Rating period'], ['rating', 'Numerical rating'], ['adjectival', 'Adjectival rating'], ['rater', 'Rated by'], ['ratedOn', 'Date rated'],
  ['need', 'Development need'],
];
export const AWARD_COLUMNS = [
  ['employeeNo', 'Employee no.'], ['name', 'Name'], ['department', 'Office or department'], ['kind', 'Kind'], ['title', 'Award'],
  ['date', 'Date given'], ['conferredBy', 'Conferred by'], ['basis', 'Basis'], ['amount', 'Cash amount'],
];

// An account that goes (server/notifications.js forgetUser): no longer named by id on these rows.
export function forgetPerfUser(data, userId) {
  if (!userId) return;
  const clear = (o, k = 'by') => {
    if (o && o[k] === userId) o[k] = null;
  };
  for (const x of data.perfRatings || []) (clear(x.recorded), clear(x.updated), (x.history || []).forEach((h) => clear(h)));
  for (const x of data.rewards || []) (clear(x.recorded), clear(x.updated));
}

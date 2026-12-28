// The path of an application, and the processing clock of Republic Act No. 11032.
export const TYPES = {
  new: { label: 'New business permit', short: 'New' },
  renewal: { label: 'Permit renewal', short: 'Renewal' },
  amendment: { label: 'Amendment', short: 'Amendment' },
  retirement: { label: 'Business retirement', short: 'Retirement' },
};

export const STATUSES = {
  draft: { label: 'Draft', tone: 'muted' },
  submitted: { label: 'Submitted', tone: 'info' },
  returned: { label: 'Returned to applicant', tone: 'warn' },
  review: { label: 'Under review', tone: 'info' },
  assessment: { label: 'Fees being computed', tone: 'info' },
  payment: { label: 'Waiting for payment', tone: 'warn' },
  approval: { label: "For the Mayor's approval", tone: 'info' },
  released: { label: 'Released', tone: 'ok' },
  disapproved: { label: 'Disapproved', tone: 'bad' },
};
export const OPEN = ['submitted', 'returned', 'review', 'assessment', 'payment', 'approval'];

export const OFFICES = {
  bplo: { short: 'BPLO', name: 'Business Permits and Licensing Office' },
  mpdo: { short: 'MPDO', name: 'Municipal Planning and Development Office', review: 'Zoning' },
  mho: { short: 'MHO', name: 'Municipal Health Office', review: 'Sanitary' },
  meo: { short: 'MEO', name: 'Municipal Engineering Office', review: 'Building' },
  menro: { short: 'MENRO', name: 'Municipal Environment and Natural Resources Office', review: 'Environment' },
  bfp: { short: 'BFP', name: 'Bureau of Fire Protection', review: 'Fire safety' },
  treasury: { short: 'Treasury', name: "Municipal Treasurer's Office" },
  mayor: { short: 'Mayor', name: 'Office of the Municipal Mayor' },
};
export const REVIEWERS = ['mpdo', 'mho', 'meo', 'menro', 'bfp'];

// Working days allowed, RA 11032 Sec. 9(b).
export const COMPLEXITY = {
  simple: { label: 'Simple', days: 3 },
  complex: { label: 'Complex', days: 7 },
  technical: { label: 'Highly technical', days: 20 },
};

export const AMENDMENTS = { name: 'Business name', address: 'Business address', line: 'Line of business', ownership: 'Ownership' };

// Which offices review what; an administrator can change it (Settings → Routing).
export const DEFAULT_ROUTING = {
  new: ['mpdo', 'mho', 'meo', 'menro', 'bfp'],
  renewal: ['mho', 'bfp'],
  'amendment:name': [],
  'amendment:address': ['mpdo', 'meo', 'bfp'],
  'amendment:line': ['mpdo', 'mho', 'menro', 'bfp'],
  'amendment:ownership': [],
  retirement: [],
};
export const routeKey = (app) => (app.type === 'amendment' ? `amendment:${app.form.amend?.kind || 'name'}` : app.type);

const parse = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d); };
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isWorkingDay = (date, holidays = []) => { const w = parse(date).getDay(); return w !== 0 && w !== 6 && !holidays.includes(date); };

// Working days after `from`, up to and including `to` (the day of acceptance is day zero).
export function workingDays(from, to, holidays = []) {
  let n = 0;
  const d = parse(from);
  for (d.setDate(d.getDate() + 1); ymd(d) <= to; d.setDate(d.getDate() + 1)) if (isWorkingDay(ymd(d), holidays)) n += 1;
  return n;
}
export function addWorkingDays(from, n, holidays = []) {
  const d = parse(from);
  let left = n;
  while (left > 0) { d.setDate(d.getDate() + 1); if (isWorkingDay(ymd(d), holidays)) left -= 1; }
  return ymd(d);
}

// The clock is a list of stretches the application was with the offices; it stops while it is with the
// applicant (returned, or waiting for payment) and for good once decided.
export const startClock = (clock, date) => { if (!clock.runs.length || clock.runs.at(-1).to) clock.runs.push({ from: date, to: null }); };
export const stopClock = (clock, date) => { const r = clock.runs.at(-1); if (r && !r.to) r.to = date; };
export function readClock(clock, today, holidays = []) {
  if (!clock?.runs?.length) return null;
  const used = clock.runs.reduce((s, r) => s + workingDays(r.from, r.to || today, holidays), 0);
  const limit = clock.limit + (clock.extended || 0);
  const running = !clock.runs.at(-1).to;
  const share = used / limit;
  const level = used > limit ? 'late' : share >= 0.8 ? 'due' : share >= 0.5 ? 'half' : 'ok';
  return { used, limit, left: limit - used, running, level, due: running ? addWorkingDays(today, Math.max(0, limit - used), holidays) : null };
}

// Learning and development in ATLAS People (HRIS requests PL-054 "Link IDP in application of training" and
// PL-055 "No L&D module presented"; docs/council/2026-11-cbsua-requests/analysis/2026-12-01-hris-pl047-pl054-pl055.md).
// Shared by the server (server/hris-ld.js) and the browser (People → Learning & development, Me → My
// development), so this file stays free of Node and DOM APIs.
//
// The CSC PRIME-HRM L&D pattern:
//  1. a yearly Individual Development Plan (IDP) per employee: items (competency, objective, development
//     activity, target date). Draft → Submitted → Approved, or Returned with a note;
//  2. training applications that cite an IDP item (with "Training needs an IDP item" on, an item of the
//     employee's APPROVED IDP for the year the training starts);
//  3. HR's decision: approve (slots checked), return with a note, or disapprove;
//  4. attendance (Attended / Did not attend) and completion (the hours, the training's by default, and an
//     optional certificate). Completion writes a training record;
//  5. the training records (PDS Section VII), and the hours per employee per year (verified records only,
//     counted in the year the training started).

// ----- Trainings -----
// The PDS types of learning and development.
export const TRAINING_TYPES = ['Managerial', 'Supervisory', 'Technical', 'Foundation', 'Other'];
export const TRAINING_MODES = [
  ['in-person', 'In person'],
  ['online', 'Online'],
];
export const modeLabel = (k) => TRAINING_MODES.find(([id]) => id === k)?.[1] || k || '';
// Open: employees may apply. Closed: no more applications (HR still decides those waiting). Done: held.
// Cancelled: not held (the applications still open are cancelled with it).
export const TRAINING_STATUSES = [
  ['open', 'Open'],
  ['closed', 'Closed'],
  ['done', 'Done'],
  ['cancelled', 'Cancelled'],
];
export const trainingStatusLabel = (k) => TRAINING_STATUSES.find(([id]) => id === k)?.[1] || k;

// ----- The IDP -----
export const IDP_STATUSES = [
  ['draft', 'Draft'],
  ['submitted', 'Submitted'],
  ['approved', 'Approved'],
  ['returned', 'Returned'],
];
export const idpStatusLabel = (k) => IDP_STATUSES.find(([id]) => id === k)?.[1] || k;
// The employee changes the IDP only while it is a draft or returned to them.
export const IDP_EDITABLE = ['draft', 'returned'];

// ----- Training applications -----
//  pending      waiting for HR's decision
//  returned     sent back with a note: the employee corrects and resubmits it, or withdraws it
//  approved     a place in the training
//  disapproved  closed by HR
//  cancelled    withdrawn by the employee, or the training was cancelled
//  attended / not-attended   HR's attendance of an approved participant
//  completed    the hours are on the employee's training record
export const APPLICATION_STATUSES = [
  ['pending', 'Pending'],
  ['returned', 'Returned'],
  ['approved', 'Approved'],
  ['disapproved', 'Disapproved'],
  ['cancelled', 'Cancelled'],
  ['attended', 'Attended'],
  ['not-attended', 'Did not attend'],
  ['completed', 'Completed'],
];
export const applicationStatusLabel = (k) => APPLICATION_STATUSES.find(([id]) => id === k)?.[1] || k;
// The statuses that hold a place in a training: approved + attended + completed ≤ the slots.
export const SLOT_STATUSES = ['approved', 'attended', 'completed'];
// Still alive (one per employee per training; an IDP item they cite cannot be removed).
export const ACTIVE_STATUSES = ['pending', 'returned', 'approved', 'attended', 'completed'];

// ----- Settings (People → Learning & development → Settings; Settings center) -----
// requireIdp: "Training needs an IDP item" (on by default, PL-054).
export const DEFAULT_LD_SETTINGS = { requireIdp: true };
export const mergeLdSettings = (s = {}) => ({ requireIdp: s?.requireIdp !== false });

// ----- Limits -----
export const LD_LIMITS = { items: 20, title: 200, provider: 200, venue: 200, text: 500, note: 500, hours: 2000, slots: 1000, cost: 10000000 };

// ----- The rules (each used by the server and the screens) -----
// The year a training (or a record) counts in: the year of its start date.
export const yearOf = (startDate) => Number(String(startDate || '').slice(0, 4)) || null;

// Places taken in a training: approved, attended and completed applications.
export const slotsTaken = (applications, trainingId) => applications.filter((a) => a.trainingId === trainingId && SLOT_STATUSES.includes(a.status)).length;

// What an application is for: the training's details (ATLAS's own training), or the outside training
// the employee described.
export function trainingOf(app, trainings) {
  if (app.trainingId) return trainings.find((t) => t.id === app.trainingId) || null;
  return app.outside || null;
}

// The completed application linked to an IDP item, or null: an item is Done only by one.
export const itemDoneBy = (applications, idpId, itemId) => applications.find((a) => a.status === 'completed' && a.idpId === idpId && a.idpItemId === itemId) || null;

// Hours rounded to hundredths (1.5 + 2.25 = 3.75, never 3.7499999; 1.005 → 1.01, not 1 through float
// error). Every rounding of hours goes through it.
export const roundHours = (h) => Math.round(((Number(h) || 0) + Number.EPSILON) * 100) / 100;

// The days of a span, start to end inclusive (a one-day training is 1), and the most hours it can hold:
// 24 a day. Hours above that (100 h on a one-day training) are a typing error.
export function spanDays(startDate, endDate) {
  const a = Date.parse(`${String(startDate || '').slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(endDate || startDate || '').slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return 1;
  return Math.round((b - a) / 86400000) + 1;
}
export const maxHoursFor = (startDate, endDate) => 24 * spanDays(startDate, endDate);

// The hours report: per employee, the verified records whose training started in `year`.
// Returns Map employeeId → { trainings, hours, byType: { Managerial: h, … } }.
export function hoursByEmployee(records, year) {
  const y = String(year);
  const out = new Map();
  for (const r of records) {
    if (!r.verified || String(r.startDate || '').slice(0, 4) !== y) continue;
    const row = out.get(r.employeeId) || { trainings: 0, hours: 0, byType: Object.fromEntries(TRAINING_TYPES.map((t) => [t, 0])) };
    row.trainings += 1;
    row.hours = roundHours(row.hours + r.hours);
    const type = TRAINING_TYPES.includes(r.type) ? r.type : 'Other';
    row.byType[type] = roundHours(row.byType[type] + r.hours);
    out.set(r.employeeId, row);
  }
  return out;
}

// The report's columns, shared by the screen and the CSV.
export const REPORT_COLUMNS = [
  ['employeeNo', 'Employee no.'],
  ['name', 'Name'],
  ['department', 'Office or department'],
  ['position', 'Position'],
  ['trainings', 'Trainings'],
  ['hours', 'Hours'],
  ...TRAINING_TYPES.map((t) => [`type:${t}`, `${t} hours`]),
];
const cell = (row, key) => (key.startsWith('type:') ? row.byType[key.slice(5)] : row[key]);
// CSV text (the server adds the byte-order mark). A cell that looks like a formula gets a leading apostrophe.
export function reportCsv(rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines = [REPORT_COLUMNS.map(([, label]) => esc(label)).join(',')];
  for (const r of rows) lines.push(REPORT_COLUMNS.map(([k]) => esc(cell(r, k))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}
export const reportCell = cell;

// An account that goes (server/notifications.js forgetUser): it is no longer named by id on the L&D
// rows (who decided, verified, recorded); the names written at the time stay.
export function forgetLdUser(data, userId) {
  if (!userId) return;
  const clear = (o, k = 'by') => {
    if (o && o[k] === userId) o[k] = null;
  };
  for (const x of data.ldTrainings || []) (clear(x, 'createdBy'), clear(x, 'updatedBy'));
  for (const x of data.ldIdps || []) (clear(x.decided), (x.history || []).forEach((h) => clear(h)));
  for (const x of data.ldApplications || []) (clear(x, 'filedBy'), clear(x.decided), clear(x.attendance), clear(x.completion), (x.history || []).forEach((h) => clear(h)));
  for (const x of data.ldRecords || []) (clear(x, 'createdBy'), clear(x.verified));
}

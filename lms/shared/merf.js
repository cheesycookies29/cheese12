// The MERF (request for missing time entries, HRIS request PL-040) and the reminders on requests waiting
// for a decision (PL-041). Shared by the server and the browser, so this file stays free of Node and
// DOM APIs.
//
//  - The DTR records one time in and one time out a day, or, with HR settings → Record the lunch break
//    (four entries a day) on, also lunch out and lunch in, as on CS Form 48 (AM arrival and departure,
//    PM arrival and departure). Off by default.
//  - A MERF names the day, which of that mode's entries are missing, their times and a reason. Approval
//    writes them into the DTR, and the day keeps the trail (server/hris-merf.js).
//  - Requests are never approved automatically: after some days the approvers are reminded, and after
//    more the HR managers are told (escalated).
import { currentPeriod, toMinutes } from './calc.js';

// The entries of a day, in order: [key, label, as on CS Form 48].
export const ENTRY_FIELDS = [
  ['timeIn', 'Time in', 'AM arrival'],
  ['lunchOut', 'Lunch out', 'AM departure'],
  ['lunchIn', 'Lunch in', 'PM arrival'],
  ['timeOut', 'Time out', 'PM departure'],
];
export const ENTRY_KEYS = ENTRY_FIELDS.map(([k]) => k);
export const entryLabel = (key) => ENTRY_FIELDS.find(([k]) => k === key)?.[1] || key;
// The entries the DTR records with these HR settings: two, or four with the lunch break.
export const entryFields = (settings) => (settings?.recordLunch ? ENTRY_FIELDS : ENTRY_FIELDS.filter(([k]) => k === 'timeIn' || k === 'timeOut'));

export const MERF_KIND_LABEL = 'Missing time entries (MERF)';
export const MERF_REASON_MAX = 500;

// The defaults (HR settings; to confirm with HR): a MERF for the current and the previous pay period;
// a reminder to the approvers after 3 days waiting, and the HR managers told after 5.
export const DEFAULT_MERF_PERIODS_BACK = 1;
export const MERF_PERIODS_BACK_MAX = 6;
export const DEFAULT_REMINDERS = { remindDays: 3, escalateDays: 5 };
export const REMINDER_LIMITS = { remindMax: 30, escalateMax: 60 };
export const mergeReminders = (r = {}) => {
  const n = (v, d) => (Number.isInteger(Number(v)) && Number(v) >= 1 ? Number(v) : d);
  return { remindDays: n(r?.remindDays, DEFAULT_REMINDERS.remindDays), escalateDays: n(r?.escalateDays, DEFAULT_REMINDERS.escalateDays) };
};

const addDay = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
// The first day a MERF may be filed for: the start of the pay period `back` periods before today's
// (0: only the current pay period).
export function merfWindowStart(today, frequency, back = DEFAULT_MERF_PERIODS_BACK) {
  let p = currentPeriod(today, frequency);
  for (let i = 0; i < back; i++) p = currentPeriod(addDay(p.start, -1), frequency);
  return p.start;
}

// Whole calendar days from one date (YYYY-MM-DD) to another.
export function daysFrom(a, b) {
  const t = (ymd) => Date.UTC(...ymd.split('-').map((x, i) => Number(x) - (i === 1 ? 1 : 0)));
  return Math.round((t(b) - t(a)) / 86400000);
}

// What is wrong with the order of a day's entries (time in, lunch out, lunch in, time out), or null.
// Only the entries present are compared; a day may cross midnight (each entry is counted from the first).
export function entryOrderProblem(entry) {
  const present = ENTRY_FIELDS.filter(([k]) => entry[k]);
  if (present.length < 2) return null;
  const base = toMinutes(entry[present[0][0]]);
  let prev = -1;
  let prevText = '';
  for (const [k, label] of present) {
    let m = toMinutes(entry[k]) - base;
    if (m < 0) m += 1440;
    if (m <= prev) return `${label} (${entry[k]}) must be after ${prevText}.`;
    prev = m;
    prevText = `${label.toLowerCase()} (${entry[k]})`;
  }
  return null;
}

// The waiting state of a pending request, for the lists: days since it was (re)submitted, and
// whether the approvers were reminded and the HR managers told.
export function waitingOf(req, today) {
  if (req.status !== 'pending') return null;
  const since = String(req.submittedAt || req.filedAt || '').slice(0, 10);
  return { days: since ? Math.max(0, daysFrom(since, today)) : 0, remindedAt: req.remindedAt || null, escalatedAt: req.escalatedAt || null };
}

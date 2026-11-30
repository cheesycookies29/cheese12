// The MERF in ATLAS People (HRIS request PL-040): a request for missing time entries, filed by the employee
// under Leave & requests → File a request, beside leave and remote work, and decided on the same
// approvals screen (People → Leave & approvals → Requests) by the same approvers (leave.approve at the
// employee's campus; PL-042's approval routes are not built).
//
//  - The employee picks the day, which of the DTR's entries are missing (time in and time out, or with
//    HR settings → Record the lunch break, also lunch out and lunch in), their times and a reason, with
//    an optional attachment (the medical-certificate rules: PDF or a photo, up to 5 MB).
//  - One MERF waiting per day (pending or returned); for the current pay period and the ones HR allows
//    before it (HR settings; the current and previous by default); never for a day in a finalized
//    payroll run (HR adjusts the payroll instead); only for entries the DTR does not have yet.
//  - Approve writes the times into the DTR. The day keeps a trail (entry.corrections): the MERF number,
//    each entry before (missing) and after, who filed and approved it and when. HR still edits the DTR
//    directly. Return sends it back with a note (the employee corrects and resubmits, or withdraws);
//    Disapprove closes it.
//  - Each MERF has a number (Settings → Numbering, MERF{YYYY}-{N4} by default).
//
// PL-041: requests are never approved automatically (unreviewed time would go into payroll). Instead a
// sweep, when the server starts and every six hours, reminds the approvers of a request (MERF, leave or
// remote work) pending for N days, and after M days tells the HR managers and marks it Escalated (HR
// settings; 3 and 5 by default). Each is sent once per submission, kept on the request (remindedAt,
// escalatedAt), so a restart never sends it again; a returned request that is resubmitted waits anew.
import { randomUUID } from 'node:crypto';
import { HttpError, localDate, localTime, text } from './util.js';
import { decidersFor, accountOfEmployee, fmtDay, fmtRange, plural, EMPLOYEE_ROLES } from './notifications.js';
import { inCampus } from './campus.js';
import { ENTRY_KEYS, entryFields, entryLabel, entryOrderProblem, merfWindowStart, mergeReminders, daysFrom, MERF_REASON_MAX } from '../shared/merf.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

// "lunch in 13:00 and time out 17:05": the entries a MERF gives.
export const entriesText = (req) => (req.missing || []).map((k) => `${entryLabel(k).toLowerCase()} ${req.entries?.[k] || ''}`.trim()).join(' and ');

// What a request is about, for the bell: "2 days of Vacation Leave", "missing time entries on Nov 24, 2026".
export function requestWhat(data, req) {
  if (req.kind === 'merf') return `missing time entries on ${fmtDay(req.date || req.startDate)}`;
  const type = req.kind === 'leave' ? data.leaveTypes.find((x) => x.id === req.leaveTypeId)?.name || 'leave' : 'remote work';
  return `${plural(req.days, 'day')} of ${type}`;
}
export const requestWhen = (req) => (req.kind === 'merf' ? `${req.no || 'MERF'} · ${entriesText(req).replace(/^./, (c) => c.toUpperCase())}` : fmtRange(req.startDate, req.endDate));

// Whether the DTR can take these entries on that day: not a leave or full remote day, none of them
// recorded already, a time in at the end, and in order. Returns the day's record (or null).
export function dtrCheck(data, emp, date, entries, { self = true } = {}) {
  const your = self ? 'your' : `${emp.firstName}'s`;
  const entry = data.timeEntries.find((e) => e.employeeId === emp.id && e.date === date) || null;
  if (entry?.type === 'leave') fail(`${fmtDay(date)} is recorded as leave in ${your} DTR, so it has no time entries. ${self ? 'Ask HR if that is wrong.' : ''}`.trim());
  if (entry?.remote && !entry.timeIn) fail(`${fmtDay(date)} is a full remote-work day in ${your} DTR, so it needs no time entries.`);
  const there = Object.keys(entries).filter((k) => entry?.[k]);
  if (there.length) fail(`${self ? 'Your' : `${emp.firstName}'s`} DTR already has ${there.map((k) => `${entryLabel(k).toLowerCase()} ${entry[k]}`).join(' and ')} on ${fmtDay(date)}. A MERF is for missing entries${self ? '; ask HR to correct a wrong one' : ' (it may have been corrected since): return or disapprove this MERF'}.`);
  const next = { ...(entry || {}), ...entries };
  if (!next.timeIn) fail(`There is no time in on ${fmtDay(date)} in ${your} DTR: include the time in.`);
  const order = entryOrderProblem(next);
  if (order) fail(order);
  return entry;
}

// The MERF the employee filed (or corrected), checked: { date, entries, missing, reason }.
// helpers: today, now (Date), finalizedOn(campusId, dates), exceptId (the MERF being resubmitted).
export function cleanMerf(data, emp, body, { today, now, finalizedOn, exceptId = null }) {
  const s = data.hrSettings;
  const date = String(body.date || '');
  if (!DATE_RE.test(date)) fail('Pick the day with the missing entries.');
  if (date > today) fail('A MERF is for today or a day that has passed, not a future day.');
  if (emp.hireDate && date < emp.hireDate) fail(`That day is before your date hired (${fmtDay(emp.hireDate)}).`);
  const back = s.merfPeriodsBack ?? 1;
  const from = merfWindowStart(today, s.payFrequency, back);
  if (date < from) fail(`A MERF can be filed for ${fmtDay(from)} onward (the current pay period${back ? ` and the ${back === 1 ? 'previous one' : `${back} before it`}` : ''}). For an earlier day, ask HR to correct your DTR.`);
  const runs = finalizedOn(emp.campusId, [date]);
  if (runs.length) fail(`Payroll for ${fmtRange(runs[0].periodStart, runs[0].periodEnd)} is already finalized, so a MERF can no longer change ${fmtDay(date)}. Ask HR for an adjustment in the next payroll.`);
  // Only the entries the DTR records here (time in and out, or four with the lunch break).
  const allowed = entryFields(s).map(([k]) => k);
  const given = body.entries && typeof body.entries === 'object' && !Array.isArray(body.entries) ? body.entries : {};
  const keys = ENTRY_KEYS.filter((k) => given[k] != null && String(given[k]).trim() !== '');
  if (!keys.length) fail('Tick at least one missing entry and give its time.');
  const notHere = keys.filter((k) => !allowed.includes(k));
  if (notHere.length) fail(`${notHere.map(entryLabel).join(' and ')} ${notHere.length === 1 ? 'is' : 'are'} not recorded here: the DTR has ${allowed.map((k) => entryLabel(k).toLowerCase()).join(', ')}.`);
  const entries = {};
  for (const k of keys) {
    const v = String(given[k]).trim();
    if (!TIME_RE.test(v)) fail(`${entryLabel(k)}: give the time as HH:MM.`);
    entries[k] = v;
  }
  if (date === today) {
    const later = keys.find((k) => entries[k] > localTime(now));
    if (later) fail(`${entryLabel(later)} (${entries[later]}) is later than now.`);
  }
  dtrCheck(data, emp, date, entries);
  const dup = data.requests.find((r) => r.id !== exceptId && r.employeeId === emp.id && r.kind === 'merf' && r.date === date && ['pending', 'returned'].includes(r.status));
  if (dup) {
    fail(dup.status === 'pending'
      ? `You already have a MERF waiting for approval for ${fmtDay(date)} (${dup.no}). Withdraw it first to file another.`
      : `Your MERF ${dup.no} for ${fmtDay(date)} was returned to you: correct and resubmit it, or withdraw it.`);
  }
  const reason = text(body.reason, MERF_REASON_MAX);
  if (!reason) fail('Say why the entries are missing (e.g. "Forgot to clock in after lunch; I was at the faculty meeting").');
  return { date, entries, missing: keys, reason };
}

// Approval: the entries go into the DTR, and the day keeps the trail. The caller marks it approved.
export function writeMerf(data, req, user, { finalizedOn, at }) {
  const emp = data.employees.find((e) => e.id === req.employeeId) || fail('The employee record no longer exists.');
  const runs = finalizedOn(emp.campusId, [req.date]);
  if (runs.length) fail(`Payroll for ${fmtRange(runs[0].periodStart, runs[0].periodEnd)} is already finalized: approving would change a paid day. Disapprove or return this MERF, and correct the payroll with an adjustment.`);
  const existing = dtrCheck(data, emp, req.date, req.entries, { self: false });
  let entry = existing;
  if (!entry) {
    entry = { id: randomUUID(), employeeId: emp.id, date: req.date, type: 'work', timeIn: null, timeOut: null, lunchOut: null, lunchIn: null, otApproved: false, remote: false, notes: '', ...(req.demo ? { demo: true } : {}) };
    data.timeEntries.push(entry);
  }
  const fields = req.missing.map((k) => ({ field: k, label: entryLabel(k), from: entry[k] || null, to: req.entries[k] }));
  for (const k of req.missing) entry[k] = req.entries[k];
  entry.corrections = [...(entry.corrections || []), {
    requestId: req.id, no: req.no, newRecord: !existing, fields,
    filedAt: req.filedAt, filedByName: req.filedByName || '', approvedAt: at, approvedBy: user.id, approvedByName: user.name,
  }];
  req.entryId = entry.id;
  return entry;
}

// ----- PL-041: reminders and escalation (never approval) -----
// The HR managers of a campus (HR Manager accounts there); administrators when it has none.
export function hrManagersFor(data, campusId, exclude = []) {
  const out = new Set(exclude.filter(Boolean));
  const ok = (u) => u.status === 'active' && !out.has(u.id);
  const hr = data.users.filter((u) => u.role === 'hr' && ok(u) && inCampus(u, campusId));
  return (hr.length ? hr : data.users.filter((u) => u.role === 'admin' && ok(u))).map((u) => u.id);
}
export const approversOf = (data, req) => {
  const e = data.employees.find((x) => x.id === req.employeeId);
  return decidersFor(data, 'leave.approve', { campusId: e?.campusId || null, exclude: [accountOfEmployee(data, req.employeeId)?.id], roles: EMPLOYEE_ROLES });
};

// Pending requests waiting long enough: the approvers reminded once, the HR managers told once
// (Escalated). Never changes a request's status. Returns true when something was sent. The audit
// trail records each (not the demo school's: the trail is never rewritten when the demo goes).
export function sweepRequestReminders(data, now, { notify, audit = () => {} }) {
  const { remindDays, escalateDays } = mergeReminders(data.hrSettings?.requestReminders);
  const today = localDate(now);
  const at = now.toISOString();
  let changed = false;
  for (const req of data.requests || []) {
    if (req.status !== 'pending' || (req.remindedAt && req.escalatedAt)) continue;
    const since = req.submittedAt || req.filedAt;
    if (!since) continue;
    const days = daysFrom(localDate(new Date(since)), today);
    const emp = data.employees.find((e) => e.id === req.employeeId);
    if (!emp) continue;
    const demo = Boolean(req.demo || emp.demo);
    const name = `${emp.firstName} ${emp.lastName}`;
    const what = requestWhat(data, req);
    const label = req.kind === 'merf' ? `${name}'s request for ${what} (${req.no})` : `${name}'s request for ${what}`;
    const link = '/hris/#/leave?tab=requests';
    const escalate = days >= escalateDays && !req.escalatedAt;
    const remind = days >= remindDays && !req.remindedAt;
    if (!escalate && !remind) continue;
    const managers = escalate ? hrManagersFor(data, emp.campusId, [accountOfEmployee(data, emp.id)?.id]) : [];
    if (remind) {
      // Told in the same sweep as the escalation: the HR managers get that one only.
      const to = approversOf(data, req).filter((id) => !managers.includes(id));
      notify(to, { system: 'hris', kind: 'request.reminder', title: `Reminder: ${label} has waited ${plural(days, 'day')}`, body: `${requestWhen(req)} · Waiting for your decision · Requests are never approved automatically`, link }, { demo });
      req.remindedAt = at;
      if (!demo) audit({ kind: 'change', system: 'people', action: 'Request reminder sent to the approvers', target: { id: req.id, name: req.no || label }, detail: `${label} · pending ${plural(days, 'day')} · ${plural(to.length, 'approver')} told` });
    }
    if (escalate) {
      notify(managers, { system: 'hris', kind: 'request.escalated', title: `Escalated: ${label} has waited ${plural(days, 'day')}`, body: `${requestWhen(req)} · No approver has decided it. See that it is decided: it is never approved automatically`, link }, { demo });
      req.escalatedAt = at;
      if (!demo) audit({ kind: 'change', system: 'people', action: 'Request escalated to the HR managers', target: { id: req.id, name: req.no || label }, detail: `${label} · pending ${plural(days, 'day')} · ${plural(managers.length, 'HR manager')} told` });
    }
    changed = true;
  }
  return changed;
}

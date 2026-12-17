// Learning and development in ATLAS People (HRIS requests PL-054 and PL-055): trainings, the yearly
// Individual Development Plan (IDP), training applications that cite an IDP item, attendance and
// completion, the training records and the hours report. The rules are in shared/ld.js; the design is
// docs/council/2026-11-cbsua-requests/analysis/2026-12-01-hris-pl047-pl054-pl055.md.
//
//  - Permission hris.ld (HR managers by default) runs it at the campus HR is looking at: the trainings
//    recorded there, and the IDPs, applications and records of the employees there. Anything at another
//    campus is "not found". Nobody decides on their own IDP, application or record.
//  - Each employee keeps their own: their IDP (draft, submit), applications (apply, correct a returned
//    one, withdraw), the open trainings at their campus, and their records (with "add a past training",
//    Not verified until HR verifies it). Anyone else's is "not found".
//  - With ldSettings.requireIdp (Training needs an IDP item, on by default) an application cites an item
//    of the employee's APPROVED IDP for the year the training starts; with it off, citing is optional,
//    and an item cited must still be one of that IDP. The rule is checked on applying, on resubmitting
//    and again on approving.
//  - Slots: approved + attended + completed applications never exceed the training's slots (checked on
//    approving, on marking a "did not attend" participant attended, and when HR lowers the slots).
//  - Completion takes the hours (the training's by default) and an optional certificate (PDF or picture,
//    checked from its content, stored privately like leave certificates), writes a verified training
//    record, and so marks the cited IDP item Done (an item is Done only by a completed application).
//  - The report counts only verified records, in the year the training started.
//  - The bell both ways (the employee hears of HR's decisions; HR hears of submissions), and every change
//    in the audit log (People), with the application's number.
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { t } from './validate.js';
import { campusName } from './campus.js';
import { decidersFor, accountOfEmployee, EMPLOYEE_ROLES, fmtDay, fmtRange, plural } from './notifications.js';
import { nextNumber } from './numbering.js';
import { parseCertificate } from './hris-leave.js';
import { formatSerial, DEFAULT_NUMBERING } from '../shared/numbering.js';
import { periodLabel } from '../shared/perf.js';
import {
  TRAINING_TYPES, TRAINING_MODES, TRAINING_STATUSES, IDP_STATUSES, IDP_EDITABLE, APPLICATION_STATUSES, ACTIVE_STATUSES,
  LD_LIMITS, mergeLdSettings, yearOf, slotsTaken, itemDoneBy, roundHours, spanDays, maxHoursFor, hoursByEmployee, reportCsv,
  trainingStatusLabel, idpStatusLabel, applicationStatusLabel, modeLabel,
} from '../shared/ld.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export const LD_COLLECTIONS = ['ldTrainings', 'ldIdps', 'ldApplications', 'ldRecords'];
const rows = (data, k) => (data[k] ||= []);
const fullName = (e) => (e ? `${e.lastName}, ${e.firstName}` : '(deleted employee)');
const plainName = (e) => (e ? `${e.firstName} ${e.lastName}` : 'An employee');

// ----- Bodies (server/validate.js) -----
const CERTIFICATE = t.obj({ name: t.str(300), data: t.str(8 * 1024 * 1024) });
const OUTSIDE = {
  title: t.str(400), type: t.str(40), provider: t.str(400), mode: t.str(20), venue: t.str(400),
  startDate: t.str(20), endDate: t.str(20), hours: t.num(-1e7, 1e7), cost: t.num(-1e10, 1e10),
};
export const TRAINING_BODY = { ...OUTSIDE, slots: t.num(-1e7, 1e7), status: t.str(20), description: t.str(2000) };
const ITEM = t.obj({ id: t.str(100), competency: t.str(600), objective: t.str(1000), activity: t.str(1000), targetDate: t.str(20) });
const NOTE_BODY = { note: t.str(1000) };
// The words of a Done IDP item, which stay as they were when the training was completed.
const LOCKED_ITEM_FIELDS = [['competency', 'competency'], ['objective', 'objective'], ['activity', 'development activity']];
const APPLY_BODY = { trainingId: t.str(100), outside: t.obj(OUTSIDE), idpItemId: t.str(100), reason: t.str(1000) };
const RECORD_BODY = { title: t.str(400), type: t.str(40), provider: t.str(400), startDate: t.str(20), endDate: t.str(20), hours: t.num(-1e7, 1e7), certificate: CERTIFICATE, removeCertificate: t.bool() };

// ----- Cleaning what people type -----
function cleanDates(m, what) {
  const startDate = text(m.startDate, 10);
  const endDate = text(m.endDate, 10) || startDate;
  if (!DATE_RE.test(startDate) || Number.isNaN(Date.parse(startDate))) fail(`Pick the date the ${what} starts.`);
  if (!DATE_RE.test(endDate) || Number.isNaN(Date.parse(endDate))) fail(`Pick the date the ${what} ends.`);
  if (endDate < startDate) fail('The end date must be on or after the start date.');
  if (daysBetween(startDate, endDate) > 366) fail(`A ${what} lasts a year at most.`);
  return { startDate, endDate };
}
// Hours: more than 0, two decimals, and at most 24 a day of the span (start to end, inclusive), so
// 100 hours on a one-day training is refused.
function cleanHours(v, span = null, what = 'Hours') {
  const hours = roundHours(v);
  if (v === '' || v == null || !(Number(v) > 0) || hours <= 0) fail(`${what}: give the number of hours (more than 0).`);
  if (hours > LD_LIMITS.hours) fail(`${what}: at most ${LD_LIMITS.hours}.`);
  if (span) {
    const days = spanDays(span.startDate, span.endDate);
    const max = maxHoursFor(span.startDate, span.endDate);
    if (hours > max) fail(`${what}: at most ${max} for ${days === 1 ? 'a training of 1 day' : `a training of ${days} days`} (24 hours a day, from the start date to the end date). Check the hours, or the dates.`);
  }
  return hours;
}
function cleanCost(v) {
  if (v === '' || v == null) return 0;
  const cost = Math.round(Number(v) * 100) / 100;
  if (!(cost >= 0) || cost > LD_LIMITS.cost) fail('Cost per participant: an amount in pesos, 0 or more.');
  return cost;
}
const cleanType = (v) => (TRAINING_TYPES.includes(v) ? v : fail(`Pick the type: ${TRAINING_TYPES.join(', ')}.`));
const cleanMode = (v) => (v == null || v === '' ? 'in-person' : TRAINING_MODES.some(([k]) => k === v) ? v : fail('Pick the mode: in person or online.'));

// A training HR records (or an outside training an employee describes, without slots and status).
export function cleanTraining(m, { outside = false } = {}) {
  const title = text(m.title, LD_LIMITS.title);
  if (!title) fail('Give the title of the training.');
  const provider = text(m.provider, LD_LIMITS.provider);
  if (!provider) fail('Say who conducts or sponsors the training.');
  const dates = cleanDates(m, 'training');
  const out = {
    title, type: cleanType(m.type), provider, mode: cleanMode(m.mode), venue: text(m.venue, LD_LIMITS.venue),
    ...dates, hours: cleanHours(m.hours, dates), cost: cleanCost(m.cost),
  };
  if (outside) return out;
  const slots = Number(m.slots);
  if (!Number.isInteger(slots) || slots < 1 || slots > LD_LIMITS.slots) fail(`Slots: the number of places, a whole number from 1 to ${LD_LIMITS.slots}.`);
  const status = m.status == null || m.status === '' ? 'open' : m.status;
  if (!TRAINING_STATUSES.some(([k]) => k === status)) fail('Pick the status: Open, Closed, Done or Cancelled.');
  return { ...out, slots, status, description: text(m.description, 1000) };
}
// The items of an IDP: competency to develop, objective, development activity and target date.
function cleanItems(items, existing = []) {
  if (!Array.isArray(items)) fail('The IDP needs its items.');
  if (items.length > LD_LIMITS.items) fail(`An IDP has at most ${LD_LIMITS.items} items.`);
  const ids = new Set(existing.map((i) => i.id));
  const seen = new Set(); // an id given twice: the second is a new item (and never a locked one)
  return items.map((raw, n) => {
    const i = raw || {};
    const competency = text(i.competency, 300);
    const activity = text(i.activity, LD_LIMITS.text);
    if (!competency) fail(`Item ${n + 1}: say which competency to develop.`);
    if (!activity) fail(`Item ${n + 1}: say which development activity (e.g. a training, coaching, a course).`);
    const targetDate = text(i.targetDate, 10);
    if (targetDate && (!DATE_RE.test(targetDate) || Number.isNaN(Date.parse(targetDate)))) fail(`Item ${n + 1}: the target date is not a date.`);
    // An item added from an IPCR rating (server/hris-perf.js, PL-056) keeps its mark.
    const repeat = seen.has(i.id);
    seen.add(i.id);
    const was = repeat ? null : existing.find((x) => x.id === i.id);
    return { id: ids.has(i.id) && !repeat ? i.id : randomUUID(), competency, objective: text(i.objective, LD_LIMITS.text), activity, targetDate, ...(was?.fromRating ? { fromRating: was.fromRating } : {}) };
  });
}

// ----- Tidying -----
// Employee records being removed (server/hris.js deleteEmployees): their IDPs, applications and
// records go, with the certificates' files.
export function forgetLdEmployees(data, gone, removeFile = () => {}) {
  for (const r of rows(data, 'ldRecords')) if (gone.has(r.employeeId) && r.certificate?.id) removeFile(r.certificate.id);
  for (const k of ['ldIdps', 'ldApplications', 'ldRecords']) data[k] = rows(data, k).filter((x) => !gone.has(x.employeeId));
}
// The demo school's trainings (demo: true); its employees' rows go with the demo employees.
// A demo training the school's own applications use is kept as an ordinary record (keptFromDemo).
export function removeLdDemo(data, files = null) {
  for (const r of rows(data, 'ldRecords')) if (r.demo && r.certificate?.id) files?.remove(r.certificate.id);
  const used = new Set(rows(data, 'ldApplications').filter((a) => !a.demo && a.trainingId).map((a) => a.trainingId));
  for (const x of rows(data, 'ldTrainings')) if (x.demo && used.has(x.id)) (delete x.demo, (x.keptFromDemo = true));
  for (const k of LD_COLLECTIONS) data[k] = rows(data, k).filter((x) => !x.demo);
}

// A backup's L&D rows: only those of the right shape, for employees (and campuses) in it.
export function restoreLd(data) {
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const okId = (x) => typeof x === 'string' && ID_RE.test(x);
  const okDate = (x) => typeof x === 'string' && DATE_RE.test(x);
  const okIso = (x) => x == null || (typeof x === 'string' && ISO_RE.test(x));
  const str = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
  const by = (x) => (okId(x) ? x : null);
  const cert = (c) => (isObj(c) && okId(c.id) ? { id: c.id, name: str(c.name, 200) || 'certificate', type: str(c.type, 80), size: Number(c.size) || 0, uploadedAt: okIso(c.uploadedAt) ? c.uploadedAt : null } : null);
  const stamp = (s) => (isObj(s) && okIso(s.at) ? { at: s.at, by: by(s.by), byName: str(s.byName, 200) } : null);
  const hist = (h) => (Array.isArray(h) ? h.filter((x) => isObj(x) && typeof x.action === 'string' && okIso(x.at)).slice(-200).map((x) => ({ action: str(x.action, 60), at: x.at, by: by(x.by), byName: str(x.byName, 200), note: str(x.note, 500) })) : []);
  const unique = (list) => {
    const seen = new Set();
    return list.filter((x) => !seen.has(x.id) && seen.add(x.id));
  };
  const employees = new Set((data.employees || []).map((e) => e.id));
  const campuses = new Set((data.campuses || []).map((c) => c.id));
  const demo = (x) => (x.demo === true ? { demo: true } : {});
  const course = (x) => {
    const h = Number(x.hours);
    return typeof x.title === 'string' && x.title.trim() && okDate(x.startDate) && (x.endDate == null || okDate(x.endDate)) && h > 0 && h <= LD_LIMITS.hours;
  };
  const courseFields = (x) => ({
    title: str(x.title, LD_LIMITS.title), type: TRAINING_TYPES.includes(x.type) ? x.type : 'Other', provider: str(x.provider, LD_LIMITS.provider),
    mode: TRAINING_MODES.some(([k]) => k === x.mode) ? x.mode : 'in-person', venue: str(x.venue, LD_LIMITS.venue),
    startDate: x.startDate, endDate: okDate(x.endDate) && x.endDate >= x.startDate ? x.endDate : x.startDate, hours: roundHours(x.hours),
    cost: Number(x.cost) >= 0 ? Math.round(Number(x.cost) * 100) / 100 : 0,
  });
  data.ldTrainings = unique((Array.isArray(data.ldTrainings) ? data.ldTrainings : []).filter((x) => isObj(x) && okId(x.id) && campuses.has(x.campusId) && course(x)
    && Number.isInteger(x.slots) && x.slots >= 1 && x.slots <= LD_LIMITS.slots && TRAINING_STATUSES.some(([k]) => k === x.status)))
    .map((x) => ({ id: x.id, campusId: x.campusId, ...courseFields(x), slots: x.slots, status: x.status, description: str(x.description, 1000), createdAt: okIso(x.createdAt) ? x.createdAt : null, createdBy: by(x.createdBy), createdByName: str(x.createdByName, 200), updatedAt: okIso(x.updatedAt) ? x.updatedAt : null, updatedBy: by(x.updatedBy), updatedByName: str(x.updatedByName, 200), ...(x.keptFromDemo === true ? { keptFromDemo: true } : {}), ...demo(x) }));
  const trainings = new Set(data.ldTrainings.map((x) => x.id));
  const pairs = new Set();
  data.ldIdps = unique((Array.isArray(data.ldIdps) ? data.ldIdps : []).filter((x) => isObj(x) && okId(x.id) && employees.has(x.employeeId) && Number.isInteger(x.year) && x.year >= 2000 && x.year <= 2100
    && IDP_STATUSES.some(([k]) => k === x.status) && Array.isArray(x.items) && !pairs.has(`${x.employeeId}|${x.year}`) && pairs.add(`${x.employeeId}|${x.year}`)))
    .map((x) => ({
      id: x.id, employeeId: x.employeeId, year: x.year, status: x.status,
      items: unique(x.items.filter((i) => isObj(i) && okId(i.id) && typeof i.competency === 'string' && i.competency.trim()).slice(0, LD_LIMITS.items))
        .map((i) => ({ id: i.id, competency: str(i.competency, 300), objective: str(i.objective, LD_LIMITS.text), activity: str(i.activity, LD_LIMITS.text), targetDate: okDate(i.targetDate) ? i.targetDate : '', ...(okId(i.fromRating) ? { fromRating: i.fromRating } : {}) })),
      submittedAt: okIso(x.submittedAt) ? x.submittedAt : null, decided: stamp(x.decided), decisionNote: str(x.decisionNote, 500), history: hist(x.history),
      createdAt: okIso(x.createdAt) ? x.createdAt : null, updatedAt: okIso(x.updatedAt) ? x.updatedAt : null, ...demo(x),
    }));
  const items = new Map(data.ldIdps.flatMap((i) => i.items.map((it) => [it.id, i])));
  data.ldRecords = unique((Array.isArray(data.ldRecords) ? data.ldRecords : []).filter((x) => isObj(x) && okId(x.id) && employees.has(x.employeeId) && course(x)))
    .map((x) => ({
      id: x.id, employeeId: x.employeeId, ...courseFields(x), source: x.source === 'atlas' ? 'atlas' : 'employee',
      applicationId: okId(x.applicationId) ? x.applicationId : null, trainingId: okId(x.trainingId) && trainings.has(x.trainingId) ? x.trainingId : null,
      certificate: cert(x.certificate), verified: stamp(x.verified), createdAt: okIso(x.createdAt) ? x.createdAt : null, createdBy: by(x.createdBy), createdByName: str(x.createdByName, 200), ...demo(x),
    }));
  const records = new Set(data.ldRecords.map((r) => r.id));
  data.ldApplications = unique((Array.isArray(data.ldApplications) ? data.ldApplications : []).filter((x) => isObj(x) && okId(x.id) && employees.has(x.employeeId)
    && APPLICATION_STATUSES.some(([k]) => k === x.status) && (x.trainingId ? trainings.has(x.trainingId) : isObj(x.outside) && course(x.outside))))
    .map((x) => {
      const idp = okId(x.idpItemId) ? items.get(x.idpItemId) : null;
      const cite = idp && idp.employeeId === x.employeeId ? { idpId: idp.id, idpItemId: x.idpItemId } : { idpId: null, idpItemId: null };
      return {
        id: x.id, no: str(x.no, 40), employeeId: x.employeeId, trainingId: x.trainingId || null, outside: x.trainingId ? null : courseFields(x.outside), ...cite,
        reason: str(x.reason, LD_LIMITS.text), status: x.status, filedAt: okIso(x.filedAt) ? x.filedAt : null, submittedAt: okIso(x.submittedAt) ? x.submittedAt : null,
        filedBy: by(x.filedBy), filedByName: str(x.filedByName, 200), decided: stamp(x.decided), decisionNote: str(x.decisionNote, 500), attendance: stamp(x.attendance),
        completion: isObj(x.completion) && Number(x.completion.hours) > 0 ? { ...stamp(x.completion), hours: roundHours(x.completion.hours) } : null,
        recordId: okId(x.recordId) && records.has(x.recordId) ? x.recordId : null, history: hist(x.history), ...demo(x),
      };
    });
  data.ldSettings = mergeLdSettings(data.ldSettings);
}

// ----- Routes -----
export function registerLdRoutes(route, ctx) {
  const data = () => ctx.db.data;
  const save = () => ctx.db.save();
  const today = () => ctx.today();
  const iso = () => ctx.now().toISOString();
  const thisYear = () => Number(today().slice(0, 4));
  const settings = () => mergeLdSettings(data().ldSettings);
  const trainings = () => rows(data(), 'ldTrainings');
  const idps = () => rows(data(), 'ldIdps');
  const apps = () => rows(data(), 'ldApplications');
  const records = () => rows(data(), 'ldRecords');
  const employee = (id) => data().employees.find((e) => e.id === id) || null;

  // ----- Scope -----
  const atCampus = (campusId) => new Set(data().employees.filter((e) => e.campusId === campusId).map((e) => e.id));
  const inScope = (list, campusId, id, what) => {
    const x = list.find((r) => r.id === id);
    if (!x || employee(x.employeeId)?.campusId !== campusId) fail(`${what} not found at this campus.`, 404);
    return x;
  };
  const trainingAt = (campusId, id) => trainings().find((x) => x.id === id && x.campusId === campusId) || fail('Training not found at this campus.', 404);
  function linkedEmployee(user) {
    const emp = user.employeeId && employee(user.employeeId);
    if (!emp) fail('Your account is not linked to an employee record yet. Ask HR to link it.');
    return emp;
  }
  const own = (list, user, id, what) => {
    const emp = linkedEmployee(user);
    return list.find((x) => x.id === id && x.employeeId === emp.id) || fail(`${what} not found.`, 404);
  };
  // Nobody decides on their own IDP, application or record: another officer or an administrator does.
  const notOwn = (user, employeeId, what) => {
    if (user.role !== 'admin' && user.employeeId && user.employeeId === employeeId) fail(`You cannot ${what} on your own record. Another HR officer or an administrator must do it.`, 403);
  };

  // ----- Views -----
  const empFields = (e) => ({ employeeName: fullName(e), employeeNo: e?.employeeNo || '', department: e?.department || '', position: e?.position || '' });
  const trainingView = (x) => {
    const taken = slotsTaken(apps(), x.id);
    const mine = apps().filter((a) => a.trainingId === x.id);
    return {
      ...x, statusLabel: trainingStatusLabel(x.status), modeLabel: modeLabel(x.mode), campusName: campusName(data(), x.campusId), year: yearOf(x.startDate),
      taken, free: Math.max(0, x.slots - taken), pending: mine.filter((a) => a.status === 'pending').length, applications: mine.filter((a) => ACTIVE_STATUSES.includes(a.status)).length,
    };
  };
  const courseOf = (a) => {
    if (!a.trainingId) return a.outside ? { ...a.outside, outside: true, modeLabel: modeLabel(a.outside.mode) } : null;
    const x = trainings().find((r) => r.id === a.trainingId);
    return x ? { id: x.id, title: x.title, type: x.type, provider: x.provider, mode: x.mode, modeLabel: modeLabel(x.mode), venue: x.venue, startDate: x.startDate, endDate: x.endDate, hours: x.hours, cost: x.cost, slots: x.slots, taken: slotsTaken(apps(), x.id), status: x.status, statusLabel: trainingStatusLabel(x.status), outside: false } : null;
  };
  const itemOf = (a) => {
    const idp = a.idpId && idps().find((i) => i.id === a.idpId);
    const item = idp?.items.find((i) => i.id === a.idpItemId);
    return item ? { ...item, idpId: idp.id, idpYear: idp.year, idpStatus: idp.status, idpStatusLabel: idpStatusLabel(idp.status) } : null;
  };
  const appView = (a) => {
    const course = courseOf(a);
    const item = itemOf(a);
    // What the PL-054 rule says now (HR sees it before approving).
    let idpProblem = '';
    if (a.status === 'pending' || a.status === 'returned') {
      try {
        checkIdp(employee(a.employeeId), a.idpItemId, yearOf(course?.startDate), { self: false });
      } catch (err) {
        idpProblem = err.message;
      }
    }
    const rec = a.recordId && records().find((r) => r.id === a.recordId);
    return { ...a, ...empFields(employee(a.employeeId)), statusLabel: applicationStatusLabel(a.status), training: course, idpItem: item, idpProblem, certificate: rec?.certificate || null };
  };
  const idpView = (i) => ({
    ...i, ...empFields(employee(i.employeeId)), statusLabel: idpStatusLabel(i.status),
    items: i.items.map((it) => {
      const done = itemDoneBy(apps(), i.id, it.id);
      const cited = apps().filter((a) => a.idpId === i.id && a.idpItemId === it.id && ACTIVE_STATUSES.includes(a.status));
      const rating = it.fromRating && (data().perfRatings || []).find((r) => r.id === it.fromRating);
      return { ...it, done: Boolean(done), doneBy: done ? { applicationId: done.id, no: done.no, at: done.completion?.at || null } : null, citedBy: cited.map((a) => ({ id: a.id, no: a.no, status: a.status, title: courseOf(a)?.title || '' })), fromIpcr: rating ? periodLabel(rating.period) : '' };
    }),
  });
  const recordView = (r) => ({ ...r, ...empFields(employee(r.employeeId)), year: yearOf(r.startDate), sourceLabel: r.source === 'atlas' ? 'Through ATLAS' : 'Added by the employee', application: r.applicationId ? apps().find((a) => a.id === r.applicationId)?.no || '' : '' });
  const newestFirst = (a, b) => String(b.filedAt || b.createdAt || '').localeCompare(String(a.filedAt || a.createdAt || ''));

  // ----- The PL-054 rule -----
  // The IDP item an application cites: of the employee's approved IDP for the year the training starts.
  // Returns { idpId, idpItemId } (both null when nothing is cited and the setting allows it).
  function checkIdp(emp, idpItemId, year, { self = true } = {}) {
    const your = self ? 'your' : `${emp?.firstName || 'the employee'}'s`;
    if (!idpItemId) {
      if (!settings().requireIdp) return { idpId: null, idpItemId: null };
      const has = idps().some((i) => i.employeeId === emp?.id && i.year === year && i.status === 'approved');
      fail(has
        ? `Training needs an IDP item: cite the item of ${your} approved IDP for ${year} that this training serves.`
        : `Training needs an IDP item, and ${your} IDP for ${year} is not approved yet. ${self ? `Write your IDP for ${year} under My development and submit it to HR; once HR approves it, cite its item here.` : 'Return this application, or approve the IDP first.'}`);
    }
    const idp = idps().find((i) => i.employeeId === emp?.id && i.items.some((it) => it.id === idpItemId));
    if (!idp) fail(`That IDP item is not in ${your} IDP.`);
    if (idp.year !== year) fail(`The training starts in ${year}: cite an item of ${your} IDP for ${year}, not ${idp.year}.`);
    if (idp.status !== 'approved') fail(`${self ? 'Your' : `${emp.firstName}'s`} IDP for ${year} is ${idpStatusLabel(idp.status).toLowerCase()}, not approved: only an item of an approved IDP can be cited.`);
    return { idpId: idp.id, idpItemId };
  }

  // ----- History, audit, the bell -----
  const history = (x, user, action, note = '') => {
    x.history = [...(x.history || []), { action, at: iso(), by: user?.id || null, byName: user?.name || 'ATLAS', note: String(note || '').slice(0, 500) }].slice(-200);
  };
  const stampOf = (user) => ({ at: iso(), by: user.id, byName: user.name });
  const log = (user, action, target, { ip = '', agent = '', detail = '' } = {}) => ctx.audit?.({ kind: 'change', system: 'people', action: `L&D: ${action}`, actor: user, target, ip, agent, detail: String(detail || '').slice(0, 400) });
  const appTarget = (a) => ({ id: a.id, name: `${a.no} · ${plainName(employee(a.employeeId))} · ${courseOf(a)?.title || 'training'}` });
  // HR (hris.ld at the employee's campus, never the employee themselves).
  const toHr = (emp, user, kind, title, body, tab) => ctx.notify?.(decidersFor(data(), 'hris.ld', { campusId: emp.campusId, exclude: [accountOfEmployee(data(), emp.id)?.id], roles: EMPLOYEE_ROLES }), {
    system: 'hris', kind: `ld.${kind}`, title, body, link: `/hris/#/ld?tab=${tab}`,
  }, { actorId: user.id });
  const toEmployee = (employeeId, user, kind, title, body) => {
    const acct = accountOfEmployee(data(), employeeId);
    if (acct) ctx.notify?.([acct.id], { system: 'hris', kind: `ld.${kind}`, title, body, link: '/hris/#/me/development' }, { actorId: user.id });
  };
  const when = (c) => (c ? `${fmtRange(c.startDate, c.endDate)} · ${plural(c.hours, 'hour')}` : '');

  // ----- Certificates (PDF or picture, checked from the content; private, like leave certificates) -----
  const certificates = {
    save(input, user) {
      const meta = ctx.files.save(parseCertificate(input), { owner: user });
      meta.private = true;
      meta.purpose = 'ld-certificate';
      return { id: meta.id, name: meta.name, type: meta.mime, size: meta.size, uploadedAt: meta.createdAt };
    },
    read(meta) {
      if (!meta?.id) fail('No certificate is attached.', 404);
      const { bytes } = ctx.files.read(meta.id);
      return { name: meta.name, type: meta.type, size: meta.size, data: bytes.toString('base64') };
    },
    remove(meta) {
      if (meta?.id) ctx.files.remove(meta.id);
    },
  };

  // ----- Settings (People → Learning & development → Settings; the Settings center) -----
  route('GET', '/api/hris/ld/settings', 'hris', () => settings());
  route('PUT', '/api/hris/ld/settings', 'hris:hris.ld', ({ body }) => {
    const next = settings();
    if (typeof body.requireIdp === 'boolean') next.requireIdp = body.requireIdp;
    data().ldSettings = next;
    save();
    return next;
  }, { body: { requireIdp: t.bool() } });

  // ----- HR: what waits (the sidebar's badge) -----
  route('GET', '/api/hris/ld/summary', 'hris:hris.ld', ({ campusId }) => {
    const mine = atCampus(campusId);
    const idp = idps().filter((i) => mine.has(i.employeeId) && i.status === 'submitted').length;
    const applications = apps().filter((a) => mine.has(a.employeeId) && a.status === 'pending').length;
    const unverified = records().filter((r) => mine.has(r.employeeId) && !r.verified).length;
    return { idps: idp, applications, records: unverified, total: idp + applications + unverified };
  });

  // ----- HR: trainings -----
  route('GET', '/api/hris/ld/trainings', 'hris:hris.ld', ({ campusId }) => ({
    trainings: trainings().filter((x) => x.campusId === campusId).map(trainingView).sort((a, b) => b.startDate.localeCompare(a.startDate) || a.title.localeCompare(b.title)),
    campusName: campusName(data(), campusId), today: today(),
  }));
  route('GET', '/api/hris/ld/trainings/:id', 'hris:hris.ld', ({ params, campusId }) => {
    const x = trainingAt(campusId, params.id);
    return { ...trainingView(x), participants: apps().filter((a) => a.trainingId === x.id).sort(newestFirst).map(appView), today: today() };
  });
  route('POST', '/api/hris/ld/trainings', 'hris:hris.ld', ({ body, user, campusId, ip, agent }) => {
    const fields = cleanTraining(body);
    if (fields.status !== 'open' && fields.status !== 'closed') fail('A new training is Open (employees may apply) or Closed.');
    const x = { id: randomUUID(), campusId, ...fields, createdAt: iso(), createdBy: user.id, createdByName: user.name };
    trainings().push(x);
    log(user, 'recorded a training', { id: x.id, name: x.title }, { ip, agent, detail: `${fmtRange(x.startDate, x.endDate)} · ${x.hours} hours · ${x.slots} slots · ${campusName(data(), campusId)}` });
    save();
    return trainingView(x);
  }, { audit: false, body: TRAINING_BODY });
  route('PUT', '/api/hris/ld/trainings/:id', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const x = trainingAt(campusId, params.id);
    const fields = cleanTraining({ ...x, ...body });
    const taken = slotsTaken(apps(), x.id);
    if (fields.slots < taken) fail(`${plural(taken, 'participant is', 'participants are')} approved, attended or completed: the slots cannot be fewer than ${taken}.`);
    const cancelling = fields.status === 'cancelled' && x.status !== 'cancelled';
    const changes = Object.keys(fields).filter((k) => String(fields[k]) !== String(x[k] ?? '')).join(', ');
    Object.assign(x, fields, { updatedAt: iso(), updatedBy: user.id, updatedByName: user.name });
    // A cancelled training: the applications still open are cancelled with it, and their employees told.
    if (cancelling) {
      for (const a of apps().filter((r) => r.trainingId === x.id && ['pending', 'returned', 'approved'].includes(r.status))) {
        a.status = 'cancelled';
        a.decided = stampOf(user);
        a.decisionNote = 'The training was cancelled.';
        history(a, user, 'cancelled', 'The training was cancelled.');
        toEmployee(a.employeeId, user, 'cancelled', `${x.title} was cancelled`, `${a.no} · ${when(x)} · Your application is cancelled with it`);
      }
    }
    log(user, cancelling ? 'cancelled a training' : 'changed a training', { id: x.id, name: x.title }, { ip, agent, detail: changes ? `Changed: ${changes}` : '' });
    save();
    return trainingView(x);
  }, { audit: false, body: TRAINING_BODY });
  route('DELETE', '/api/hris/ld/trainings/:id', 'hris:hris.ld', ({ params, user, campusId, ip, agent }) => {
    const x = trainingAt(campusId, params.id);
    const n = apps().filter((a) => a.trainingId === x.id).length;
    if (n) fail(`${plural(n, 'application')} ${n === 1 ? 'was' : 'were'} made for this training: set it to Cancelled instead, so its history is kept.`);
    data().ldTrainings = trainings().filter((r) => r.id !== x.id);
    log(user, 'removed a training', { id: x.id, name: x.title }, { ip, agent });
    save();
    return { ok: true };
  }, { audit: false });

  // ----- HR: applications -----
  route('GET', '/api/hris/ld/applications', 'hris:hris.ld', ({ query, campusId }) => {
    const mine = atCampus(campusId);
    return apps().filter((a) => mine.has(a.employeeId) && (!query.status || a.status === query.status) && (!query.trainingId || a.trainingId === query.trainingId))
      .sort((a, b) => (b.status === 'pending') - (a.status === 'pending') || newestFirst(a, b)).map(appView);
  });
  const pendingApp = (campusId, id, user) => {
    const a = inScope(apps(), campusId, id, 'Application');
    if (a.status !== 'pending') fail(`This application is ${a.status === 'returned' ? 'with the employee (returned)' : applicationStatusLabel(a.status).toLowerCase()}.`);
    notOwn(user, a.employeeId, 'decide a training application');
    return a;
  };
  route('POST', '/api/hris/ld/applications/:id/approve', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const a = pendingApp(campusId, params.id, user);
    const emp = employee(a.employeeId);
    const course = courseOf(a) || fail('The training no longer exists.');
    if (a.trainingId) {
      const x = trainings().find((r) => r.id === a.trainingId);
      if (x.status === 'cancelled' || x.status === 'done') fail(`${x.title} is ${trainingStatusLabel(x.status).toLowerCase()}: disapprove this application instead.`);
      const taken = slotsTaken(apps(), x.id);
      if (taken + 1 > x.slots) fail(`All ${plural(x.slots, 'slot')} of ${x.title} are taken (approved, attended or completed). Raise the slots, or disapprove or return this application.`);
    }
    // The PL-054 rule again: the IDP may have been returned since the employee applied.
    const cite = checkIdp(emp, a.idpItemId, yearOf(course.startDate), { self: false });
    const note = text(body.note, 500);
    Object.assign(a, cite, { status: 'approved', decided: stampOf(user), decisionNote: note });
    history(a, user, 'approved', note);
    log(user, 'approved a training application', appTarget(a), { ip, agent, detail: note ? `Remarks: ${note}` : '' });
    toEmployee(a.employeeId, user, 'approved', `${user.name} approved your application for ${course.title}`, `${a.no} · ${when(course)}${note ? ` · Remarks: ${note}` : ''}`);
    save();
    return appView(a);
  }, { audit: false, body: NOTE_BODY });
  route('POST', '/api/hris/ld/applications/:id/return', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const a = pendingApp(campusId, params.id, user);
    const note = text(body.note, 500);
    if (!note) fail('Say what the employee should correct (e.g. "Cite the IDP item on research writing").');
    Object.assign(a, { status: 'returned', decided: stampOf(user), decisionNote: note });
    history(a, user, 'returned', note);
    log(user, 'returned a training application', appTarget(a), { ip, agent, detail: `Note: ${note}` });
    toEmployee(a.employeeId, user, 'returned', `${user.name} returned your application for ${courseOf(a)?.title || 'a training'}`, `${a.no} · Correct it and resubmit, or withdraw it · Note: ${note}`);
    save();
    return appView(a);
  }, { audit: false, body: NOTE_BODY });
  route('POST', '/api/hris/ld/applications/:id/disapprove', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const a = pendingApp(campusId, params.id, user);
    const note = text(body.note, 500);
    Object.assign(a, { status: 'disapproved', decided: stampOf(user), decisionNote: note });
    history(a, user, 'disapproved', note);
    log(user, 'disapproved a training application', appTarget(a), { ip, agent, detail: note ? `Reason: ${note}` : '' });
    toEmployee(a.employeeId, user, 'disapproved', `${user.name} disapproved your application for ${courseOf(a)?.title || 'a training'}`, `${a.no}${note ? ` · Reason: ${note}` : ''}`);
    save();
    return appView(a);
  }, { audit: false, body: NOTE_BODY });
  // Attendance of an approved participant, once the training has started.
  const startedApp = (campusId, id, user, verb) => {
    const a = inScope(apps(), campusId, id, 'Application');
    notOwn(user, a.employeeId, verb);
    const course = courseOf(a) || fail('The training no longer exists.');
    if (course.startDate > today()) fail(`${course.title} starts on ${fmtDay(course.startDate)}: attendance and completion are recorded from that day.`);
    return { a, course };
  };
  route('POST', '/api/hris/ld/applications/:id/attendance', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const { a, course } = startedApp(campusId, params.id, user, 'record attendance');
    if (!['approved', 'attended', 'not-attended'].includes(a.status)) fail(`Attendance is recorded for approved participants; this application is ${applicationStatusLabel(a.status).toLowerCase()}.`);
    if (typeof body.attended !== 'boolean') fail('Say whether the employee attended.');
    const next = body.attended ? 'attended' : 'not-attended';
    if (next === a.status) return appView(a);
    // A "did not attend" marked attended takes a place again.
    if (next === 'attended' && a.status === 'not-attended' && a.trainingId) {
      const x = trainings().find((r) => r.id === a.trainingId);
      if (slotsTaken(apps(), x.id) + 1 > x.slots) fail(`All ${plural(x.slots, 'slot')} of ${x.title} are taken: raise the slots first.`);
    }
    a.status = next;
    a.attendance = stampOf(user);
    history(a, user, body.attended ? 'attended' : 'did not attend');
    log(user, body.attended ? 'marked a participant attended' : 'marked a participant did not attend', appTarget(a), { ip, agent, detail: course.title });
    save();
    return appView(a);
  }, { audit: false, body: { attended: t.bool() } });
  // Completed: the hours (the training's unless HR gives others) and an optional certificate. Writes a
  // verified training record; the IDP item the application cites is then Done.
  route('POST', '/api/hris/ld/applications/:id/complete', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const { a, course } = startedApp(campusId, params.id, user, 'complete a training');
    if (!['approved', 'attended'].includes(a.status)) fail(`Only an approved participant who attended can complete the training; this application is ${applicationStatusLabel(a.status).toLowerCase()}.`);
    const hours = body.hours === '' || body.hours == null ? course.hours : cleanHours(body.hours, course);
    const certificate = body.certificate ? certificates.save(body.certificate, user) : null;
    const done = stampOf(user);
    const rec = {
      id: randomUUID(), employeeId: a.employeeId, title: course.title, type: course.type, provider: course.provider, mode: course.mode, venue: course.venue || '',
      startDate: course.startDate, endDate: course.endDate, hours, cost: course.cost || 0, source: 'atlas', applicationId: a.id, trainingId: a.trainingId || null,
      certificate, verified: done, createdAt: done.at, createdBy: user.id, createdByName: user.name, ...(a.demo ? { demo: true } : {}),
    };
    records().push(rec);
    Object.assign(a, { status: 'completed', completion: { ...done, hours }, recordId: rec.id });
    if (!a.attendance) a.attendance = done;
    history(a, user, 'completed', `${hours} hours`);
    const item = itemOf(a);
    log(user, 'completed a training', appTarget(a), { ip, agent, detail: `${hours} hours${certificate ? ` · Certificate: ${certificate.name}` : ''}${item ? ` · IDP item done: ${item.competency}` : ''}` });
    toEmployee(a.employeeId, user, 'completed', `${course.title} is on your training record`, `${a.no} · ${plural(hours, 'hour')}${item ? ` · IDP item done: ${item.competency}` : ''}`);
    save();
    return appView(a);
  }, { audit: false, body: { hours: t.num(-1e7, 1e7), certificate: CERTIFICATE } });
  // A completed application HR corrects: its hours (the completion's and the training record's), or the
  // completion itself, undone when it was entered by mistake.
  const completedApp = (campusId, id, user, verb) => {
    const a = inScope(apps(), campusId, id, 'Application');
    notOwn(user, a.employeeId, verb);
    if (a.status !== 'completed') fail(`Only a completed training can be corrected; this application is ${applicationStatusLabel(a.status).toLowerCase()}.`);
    const rec = a.recordId ? records().find((r) => r.id === a.recordId) || null : null;
    const course = courseOf(a) || rec || fail('The training no longer exists.');
    return { a, rec, course };
  };
  route('POST', '/api/hris/ld/applications/:id/hours', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const { a, rec, course } = completedApp(campusId, params.id, user, 'correct a completion');
    const hours = cleanHours(body.hours, course);
    const was = a.completion?.hours ?? rec?.hours ?? 0;
    const note = text(body.note, 500);
    if (hours === was) return appView(a);
    a.completion = { ...(a.completion || stampOf(user)), hours };
    if (rec) Object.assign(rec, { hours, updatedAt: iso() });
    history(a, user, 'hours corrected', `${was} → ${hours} hours${note ? ` · ${note}` : ''}`);
    log(user, 'corrected the hours of a completed training', appTarget(a), { ip, agent, detail: `${was} → ${hours} hours${note ? ` · Reason: ${note}` : ''}` });
    toEmployee(a.employeeId, user, 'hours.corrected', `${user.name} corrected the hours of ${course.title}`, `${a.no} · ${plural(was, 'hour')} → ${plural(hours, 'hour')} on your training record${note ? ` · Reason: ${note}` : ''}`);
    save();
    return appView(a);
  }, { audit: false, body: { hours: t.num(-1e7, 1e7), note: t.str(1000) } });
  route('POST', '/api/hris/ld/applications/:id/undo-completion', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const { a, rec, course } = completedApp(campusId, params.id, user, 'undo a completion');
    const note = text(body.note, 500);
    const was = a.completion?.hours ?? rec?.hours ?? 0;
    const item = itemOf(a);
    // The record the completion wrote goes, with its certificate's file; the item it made Done is no
    // longer Done (Done is computed from the completed application).
    if (rec) {
      certificates.remove(rec.certificate);
      data().ldRecords = records().filter((r) => r.id !== rec.id);
    }
    Object.assign(a, { status: 'attended', completion: null, recordId: null });
    if (!a.attendance) a.attendance = stampOf(user);
    history(a, user, 'completion undone', `${was} hours taken off the training record${note ? ` · ${note}` : ''}`);
    log(user, 'undid the completion of a training', appTarget(a), { ip, agent, detail: `${was} hours${rec?.certificate ? ` · Certificate removed: ${rec.certificate.name}` : ''}${item ? ` · IDP item no longer done: ${item.competency}` : ''}${note ? ` · Reason: ${note}` : ''}` });
    toEmployee(a.employeeId, user, 'completion.undone', `${user.name} undid the completion of ${course.title}`, `${a.no} · It is no longer on your training record; your application is back to Attended${item ? ` · IDP item no longer done: ${item.competency}` : ''}${note ? ` · Reason: ${note}` : ''}`);
    save();
    return appView(a);
  }, { audit: false, body: NOTE_BODY });

  // ----- HR: IDPs -----
  route('GET', '/api/hris/ld/idps', 'hris:hris.ld', ({ query, campusId }) => {
    const mine = atCampus(campusId);
    const year = Number(query.year) || null;
    return idps().filter((i) => mine.has(i.employeeId) && (!year || i.year === year) && (!query.status || i.status === query.status))
      .sort((a, b) => (b.status === 'submitted') - (a.status === 'submitted') || b.year - a.year || fullName(employee(a.employeeId)).localeCompare(fullName(employee(b.employeeId))))
      .map(idpView);
  });
  route('GET', '/api/hris/ld/idps/:id', 'hris:hris.ld', ({ params, campusId }) => idpView(inScope(idps(), campusId, params.id, 'IDP')));
  route('POST', '/api/hris/ld/idps/:id/approve', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const i = inScope(idps(), campusId, params.id, 'IDP');
    notOwn(user, i.employeeId, 'approve an IDP');
    if (i.status !== 'submitted') fail(`This IDP is ${idpStatusLabel(i.status).toLowerCase()}: only a submitted IDP is approved.`);
    const note = text(body.note, 500);
    Object.assign(i, { status: 'approved', decided: stampOf(user), decisionNote: note, updatedAt: iso() });
    history(i, user, 'approved', note);
    log(user, 'approved an IDP', { id: i.id, name: `IDP ${i.year} · ${plainName(employee(i.employeeId))}` }, { ip, agent, detail: `${plural(i.items.length, 'item')}${note ? ` · Remarks: ${note}` : ''}` });
    toEmployee(i.employeeId, user, 'idp.approved', `${user.name} approved your IDP for ${i.year}`, `${plural(i.items.length, 'item')} · You can apply for trainings that serve them${note ? ` · Remarks: ${note}` : ''}`);
    save();
    return idpView(i);
  }, { audit: false, body: NOTE_BODY });
  route('POST', '/api/hris/ld/idps/:id/return', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const i = inScope(idps(), campusId, params.id, 'IDP');
    notOwn(user, i.employeeId, 'return an IDP');
    if (!['submitted', 'approved'].includes(i.status)) fail(`This IDP is ${idpStatusLabel(i.status).toLowerCase()}: only a submitted or approved IDP is returned.`);
    const note = text(body.note, 500);
    if (!note) fail('Say what the employee should change in the IDP.');
    Object.assign(i, { status: 'returned', decided: stampOf(user), decisionNote: note, updatedAt: iso() });
    history(i, user, 'returned', note);
    log(user, 'returned an IDP', { id: i.id, name: `IDP ${i.year} · ${plainName(employee(i.employeeId))}` }, { ip, agent, detail: `Note: ${note}` });
    toEmployee(i.employeeId, user, 'idp.returned', `${user.name} returned your IDP for ${i.year}`, `Change it and submit it again · Note: ${note}`);
    save();
    return idpView(i);
  }, { audit: false, body: NOTE_BODY });

  // ----- HR: records and the report -----
  route('GET', '/api/hris/ld/records', 'hris:hris.ld', ({ query, campusId }) => {
    const mine = atCampus(campusId);
    const year = Number(query.year) || null;
    const verified = query.verified === 'yes' ? true : query.verified === 'no' ? false : null;
    return records().filter((r) => mine.has(r.employeeId) && (!year || yearOf(r.startDate) === year) && (verified == null || Boolean(r.verified) === verified) && (!query.employeeId || r.employeeId === query.employeeId))
      .sort((a, b) => Boolean(a.verified) - Boolean(b.verified) || b.startDate.localeCompare(a.startDate)).map(recordView);
  });
  route('GET', '/api/hris/ld/records/:id/certificate', 'hris:hris.ld', ({ params, campusId }) => certificates.read(inScope(records(), campusId, params.id, 'Record').certificate));
  route('POST', '/api/hris/ld/records/:id/verify', 'hris:hris.ld', ({ params, body, user, campusId, ip, agent }) => {
    const r = inScope(records(), campusId, params.id, 'Record');
    notOwn(user, r.employeeId, 'verify a training record');
    if (typeof body.verified !== 'boolean') fail('Say whether the record is verified.');
    if (!body.verified && r.source === 'atlas') fail('A record from a training completed in ATLAS stays verified.');
    if (Boolean(r.verified) === body.verified) return recordView(r);
    r.verified = body.verified ? stampOf(user) : null;
    log(user, body.verified ? 'verified a training record' : 'took back the verification of a training record', { id: r.id, name: `${plainName(employee(r.employeeId))} · ${r.title}` }, { ip, agent, detail: `${fmtRange(r.startDate, r.endDate)} · ${r.hours} hours` });
    if (body.verified) toEmployee(r.employeeId, user, 'record.verified', `${user.name} verified your training record: ${r.title}`, `${when(r)} · It counts in your hours for ${yearOf(r.startDate)}`);
    save();
    return recordView(r);
  }, { audit: false, body: { verified: t.bool() } });
  // Hours per employee for a year: the verified records whose training started that year.
  const report = (campusId, year) => {
    const hours = hoursByEmployee(records(), year);
    const list = data().employees.filter((e) => e.campusId === campusId && (e.status === 'Active' || hours.has(e.id)))
      .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName))
      .map((e) => ({ employeeId: e.id, employeeNo: e.employeeNo || '', name: fullName(e), department: e.department || '', position: e.position || '', status: e.status, ...(hours.get(e.id) || { trainings: 0, hours: 0, byType: Object.fromEntries(TRAINING_TYPES.map((x) => [x, 0])) }) }));
    return {
      year, rows: list,
      totals: { employees: list.length, trained: list.filter((r) => r.trainings).length, trainings: list.reduce((n, r) => n + r.trainings, 0), hours: roundHours(list.reduce((n, r) => n + r.hours, 0)) },
      unverified: records().filter((r) => !r.verified && yearOf(r.startDate) === year && employee(r.employeeId)?.campusId === campusId).length,
    };
  };
  const yearParam = (q) => {
    const y = Number(q.year) || thisYear();
    if (!(y >= 2000 && y <= 2100)) fail('Pick a valid year.');
    return y;
  };
  route('GET', '/api/hris/ld/report', 'hris:hris.ld', ({ query, campusId }) => ({ ...report(campusId, yearParam(query)), campusName: campusName(data(), campusId) }));
  route('GET', '/api/hris/ld/report/export', 'hris:hris.ld', ({ query, campusId }) => {
    const year = yearParam(query);
    const code = (data().campuses.find((c) => c.id === campusId)?.code || 'campus').toLowerCase().replace(/[^a-z0-9-]/g, '');
    return { raw: `﻿${reportCsv(report(campusId, year).rows)}`, type: 'text/csv', headers: { 'Content-Disposition': `attachment; filename="ld-hours-${code}-${year}.csv"` } };
  });

  // ----- The employee: My development -----
  const myYear = (v) => {
    const y = Number(v);
    if (!Number.isInteger(y) || y < thisYear() - 1 || y > thisYear() + 1) fail(`An IDP is for last year, this year or next year (${thisYear() - 1} to ${thisYear() + 1}).`);
    return y;
  };
  const openTrainings = (emp) => trainings().filter((x) => x.campusId === emp.campusId && x.status === 'open' && x.startDate >= today())
    .sort((a, b) => a.startDate.localeCompare(b.startDate)).map((x) => {
      const mine = apps().find((a) => a.trainingId === x.id && a.employeeId === emp.id && ACTIVE_STATUSES.includes(a.status));
      const { createdBy, createdByName, updatedBy, updatedByName, ...rest } = trainingView(x);
      return { ...rest, mine: mine ? { id: mine.id, no: mine.no, status: mine.status, statusLabel: applicationStatusLabel(mine.status) } : null };
    });
  route('GET', '/api/hris/me/ld', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    const hours = hoursByEmployee(records(), thisYear()).get(emp.id);
    return {
      year: thisYear(), today: today(), settings: settings(), campusName: campusName(data(), emp.campusId),
      idps: idps().filter((i) => i.employeeId === emp.id).sort((a, b) => b.year - a.year).map(idpView),
      applications: apps().filter((a) => a.employeeId === emp.id).sort(newestFirst).map(appView),
      trainings: openTrainings(emp),
      records: records().filter((r) => r.employeeId === emp.id).sort((a, b) => b.startDate.localeCompare(a.startDate)).map(recordView),
      hours: { year: thisYear(), hours: hours?.hours || 0, trainings: hours?.trainings || 0 },
    };
  });
  route('GET', '/api/hris/me/ld/trainings', 'hris', ({ user }) => openTrainings(linkedEmployee(user)));

  // My IDP for a year: written and changed while a draft or returned; submitted to HR.
  route('GET', '/api/hris/me/ld/idps', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return idps().filter((i) => i.employeeId === emp.id).sort((a, b) => b.year - a.year).map(idpView);
  });
  route('PUT', '/api/hris/me/ld/idps/:year', 'hris', ({ user, params, body, ip, agent }) => {
    const emp = linkedEmployee(user);
    const year = myYear(params.year);
    let i = idps().find((x) => x.employeeId === emp.id && x.year === year);
    if (i && !IDP_EDITABLE.includes(i.status)) fail(i.status === 'submitted' ? `Your IDP for ${year} is with HR. Wait for their decision; if it is returned, you can change it.` : `Your IDP for ${year} is approved. Ask HR to return it if it must change.`);
    const items = cleanItems(body.items, i?.items || []);
    // An item a training application cites stays.
    if (i) {
      const kept = new Set(items.map((x) => x.id));
      // A development need from an IPCR rating (PL-056) stays, with its competency and objective.
      const need = i.items.find((it) => it.fromRating && !kept.has(it.id));
      if (need) fail(`"${need.competency}" is a development need from your IPCR rating: HR added it, so it stays in the IDP. You can change its development activity and target date.`);
      for (const it of items) {
        const was = i.items.find((x) => x.id === it.id);
        if (was?.fromRating && (it.competency !== was.competency || it.objective !== was.objective)) fail(`"${was.competency}" is a development need from your IPCR rating: its competency and objective stay as HR wrote them. You can change its development activity and target date.`);
      }
      const cited = i.items.filter((it) => !kept.has(it.id) && apps().some((a) => a.idpItemId === it.id && ACTIVE_STATUSES.includes(a.status)));
      if (cited.length) fail(`"${cited[0].competency}" is cited by a training application, so it stays in the IDP. Change its words instead, or withdraw the application.`);
      // A Done item (a completed application cites it) keeps its words: the completion was for that
      // competency, objective and activity. Its target date may change.
      for (const it of items) {
        const was = i.items.find((x) => x.id === it.id);
        const done = was && itemDoneBy(apps(), i.id, was.id);
        if (!done) continue;
        const changed = LOCKED_ITEM_FIELDS.find(([k]) => it[k] !== was[k]);
        if (changed) fail(`"${was.competency}" is Done (${done.no} was completed for it): its ${changed[1]} cannot change. Only its target date can; for another goal, add an item.`);
      }
    }
    const at = iso();
    if (!i) {
      i = { id: randomUUID(), employeeId: emp.id, year, status: 'draft', items, submittedAt: null, decided: null, decisionNote: '', history: [], createdAt: at, updatedAt: at };
      idps().push(i);
      history(i, user, 'drafted');
      log(user, 'started an IDP', { id: i.id, name: `IDP ${year} · ${plainName(emp)}` }, { ip, agent, detail: plural(items.length, 'item') });
    } else {
      Object.assign(i, { items, updatedAt: at });
      log(user, 'changed an IDP', { id: i.id, name: `IDP ${year} · ${plainName(emp)}` }, { ip, agent, detail: plural(items.length, 'item') });
    }
    save();
    return idpView(i);
  }, { audit: false, body: { items: t.arr(ITEM, 100) } });
  route('POST', '/api/hris/me/ld/idps/:year/submit', 'hris', ({ user, params, ip, agent }) => {
    const emp = linkedEmployee(user);
    const year = myYear(params.year);
    const i = idps().find((x) => x.employeeId === emp.id && x.year === year) || fail(`Write your IDP for ${year} first.`, 404);
    if (!IDP_EDITABLE.includes(i.status)) fail(`Your IDP for ${year} is already ${idpStatusLabel(i.status).toLowerCase()}.`);
    if (!i.items.length) fail('Add at least one item (a competency to develop and its development activity) before submitting.');
    const again = i.status === 'returned';
    Object.assign(i, { status: 'submitted', submittedAt: iso(), updatedAt: iso() });
    history(i, user, again ? 'resubmitted' : 'submitted');
    log(user, again ? 'resubmitted an IDP' : 'submitted an IDP', { id: i.id, name: `IDP ${year} · ${plainName(emp)}` }, { ip, agent, detail: plural(i.items.length, 'item') });
    toHr(emp, user, 'idp.submitted', `${plainName(emp)} ${again ? 'resubmitted' : 'submitted'} their IDP for ${year}`, `${plural(i.items.length, 'item')} · Waiting for your approval`, 'idps');
    save();
    return idpView(i);
  }, { audit: false });

  // My applications: apply (an open training at my campus, or an outside one described), correct a
  // returned one, withdraw.
  function cleanApplication(emp, body, existing = null) {
    let course;
    let trainingId = null;
    let outside = null;
    const id = existing ? existing.trainingId : text(body.trainingId, 100);
    if (id) {
      const x = trainings().find((r) => r.id === id && r.campusId === emp.campusId) || fail('Training not found at your campus.', 404);
      const okStatus = existing ? ['open', 'closed'] : ['open'];
      if (!okStatus.includes(x.status)) fail(`${x.title} is ${trainingStatusLabel(x.status).toLowerCase()}${existing ? '' : ': it takes no applications'}.`);
      const dup = apps().find((a) => a.id !== existing?.id && a.trainingId === x.id && a.employeeId === emp.id && ACTIVE_STATUSES.includes(a.status));
      if (dup) fail(`You already applied for ${x.title} (${dup.no}, ${applicationStatusLabel(dup.status).toLowerCase()}).`);
      course = x;
      trainingId = x.id;
    } else {
      if (!body.outside || typeof body.outside !== 'object') fail('Pick an open training, or describe the outside training (title, provider, dates, hours and cost).');
      outside = cleanTraining(body.outside, { outside: true });
      course = outside;
    }
    if (course.startDate < today()) fail(`${course.title} started on ${fmtDay(course.startDate)}. Apply before a training starts; for one you already attended, add it to your records as a past training.`);
    const cite = checkIdp(emp, text(body.idpItemId, 100), yearOf(course.startDate));
    const reason = text(body.reason, LD_LIMITS.text);
    if (!reason) fail('Say why you want to attend (how it serves your work and your IDP).');
    return { trainingId, outside, ...cite, reason, course };
  }
  route('GET', '/api/hris/me/ld/applications', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return apps().filter((a) => a.employeeId === emp.id).sort(newestFirst).map(appView);
  });
  route('POST', '/api/hris/me/ld/applications', 'hris', ({ user, body, ip, agent }) => {
    const emp = linkedEmployee(user);
    if (emp.status !== 'Active') fail('Inactive employees cannot apply for trainings.');
    const { course, ...fields } = cleanApplication(emp, body);
    const at = iso();
    const a = { id: randomUUID(), no: nextNumber(data(), 'ldApplication', { date: today() }), employeeId: emp.id, ...fields, status: 'pending', filedAt: at, submittedAt: at, filedBy: user.id, filedByName: user.name, decided: null, decisionNote: '', attendance: null, completion: null, recordId: null, history: [] };
    history(a, user, 'filed');
    apps().push(a);
    log(user, 'applied for a training', appTarget(a), { ip, agent, detail: `${when(course)}${a.outside ? ' · outside training' : ''}${a.idpItemId ? ` · IDP item: ${itemOf(a)?.competency}` : ' · no IDP item'}` });
    toHr(emp, user, 'filed', `${plainName(emp)} applied for ${course.title}`, `${a.no} · ${when(course)} · Waiting for your approval`, 'applications');
    save();
    return appView(a);
  }, { audit: false, body: APPLY_BODY });
  route('POST', '/api/hris/me/ld/applications/:id/resubmit', 'hris', ({ user, params, body, ip, agent }) => {
    const a = own(apps(), user, params.id, 'Application');
    if (a.status !== 'returned') fail(a.status === 'pending' ? 'This application is already waiting for HR.' : `This application is ${applicationStatusLabel(a.status).toLowerCase()}.`);
    const emp = linkedEmployee(user);
    const { course, ...fields } = cleanApplication(emp, { ...body, outside: a.outside ? { ...a.outside, ...(body.outside || {}) } : null }, a);
    Object.assign(a, fields, { status: 'pending', submittedAt: iso(), decided: null, decisionNote: '' });
    history(a, user, 'resubmitted');
    log(user, 'corrected and resubmitted a training application', appTarget(a), { ip, agent });
    toHr(emp, user, 'resubmitted', `${plainName(emp)} corrected and resubmitted an application for ${course.title}`, `${a.no} · ${when(course)} · Waiting for your approval`, 'applications');
    save();
    return appView(a);
  }, { audit: false, body: APPLY_BODY });
  route('POST', '/api/hris/me/ld/applications/:id/cancel', 'hris', ({ user, params, ip, agent }) => {
    const a = own(apps(), user, params.id, 'Application');
    const course = courseOf(a);
    if (!['pending', 'returned', 'approved'].includes(a.status)) fail(`This application is ${applicationStatusLabel(a.status).toLowerCase()}: it can no longer be withdrawn.`);
    if (a.status === 'approved' && course && course.startDate <= today()) fail(`${course.title} has started: ask HR to record your attendance instead.`);
    const was = a.status;
    a.status = 'cancelled';
    history(a, user, 'withdrawn');
    log(user, 'withdrew a training application', appTarget(a), { ip, agent, detail: `It was ${applicationStatusLabel(was).toLowerCase()}` });
    const emp = linkedEmployee(user);
    if (was !== 'returned') toHr(emp, user, 'withdrawn', `${plainName(emp)} withdrew an application for ${course?.title || 'a training'}`, `${a.no} · ${was === 'approved' ? 'A slot is free again' : 'It no longer needs your approval'}`, 'applications');
    save();
    return appView(a);
  }, { audit: false });

  // My records: those from trainings completed in ATLAS (verified), and past trainings I add (Not
  // verified until HR verifies them; I change or remove them until then).
  route('GET', '/api/hris/me/ld/records', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return records().filter((r) => r.employeeId === emp.id).sort((a, b) => b.startDate.localeCompare(a.startDate)).map(recordView);
  });
  route('GET', '/api/hris/me/ld/records/:id/certificate', 'hris', ({ user, params }) => certificates.read(own(records(), user, params.id, 'Record').certificate));
  const cleanPast = (body) => {
    const fields = cleanTraining({ ...body, mode: 'in-person' }, { outside: true });
    if (fields.endDate > today()) fail('A past training has ended: for one still to come, apply for it instead.');
    return { title: fields.title, type: fields.type, provider: fields.provider, startDate: fields.startDate, endDate: fields.endDate, hours: fields.hours };
  };
  route('POST', '/api/hris/me/ld/records', 'hris', ({ user, body, ip, agent }) => {
    const emp = linkedEmployee(user);
    if (records().filter((r) => r.employeeId === emp.id).length >= 500) fail('At most 500 training records.');
    const fields = cleanPast(body);
    const certificate = body.certificate ? certificates.save(body.certificate, user) : null;
    const r = { id: randomUUID(), employeeId: emp.id, ...fields, mode: 'in-person', venue: '', cost: 0, source: 'employee', applicationId: null, trainingId: null, certificate, verified: null, createdAt: iso(), createdBy: user.id, createdByName: user.name };
    records().push(r);
    log(user, 'added a past training', { id: r.id, name: `${plainName(emp)} · ${r.title}` }, { ip, agent, detail: `${fmtRange(r.startDate, r.endDate)} · ${r.hours} hours` });
    toHr(emp, user, 'record.added', `${plainName(emp)} added a past training to verify`, `${r.title} · ${when(r)}`, 'records');
    save();
    return recordView(r);
  }, { audit: false, body: RECORD_BODY });
  const ownUnverified = (user, id) => {
    const r = own(records(), user, id, 'Record');
    if (r.verified) fail('HR has verified this record: ask HR to correct it.');
    return r;
  };
  route('PUT', '/api/hris/me/ld/records/:id', 'hris', ({ user, params, body, ip, agent }) => {
    const r = ownUnverified(user, params.id);
    const fields = cleanPast({ ...r, ...body });
    if (body.certificate) {
      const old = r.certificate;
      r.certificate = certificates.save(body.certificate, user);
      certificates.remove(old);
    } else if (body.removeCertificate) {
      certificates.remove(r.certificate);
      r.certificate = null;
    }
    Object.assign(r, fields, { updatedAt: iso() });
    log(user, 'changed a past training', { id: r.id, name: `${plainName(linkedEmployee(user))} · ${r.title}` }, { ip, agent });
    save();
    return recordView(r);
  }, { audit: false, body: RECORD_BODY });
  route('DELETE', '/api/hris/me/ld/records/:id', 'hris', ({ user, params, ip, agent }) => {
    const r = ownUnverified(user, params.id);
    certificates.remove(r.certificate);
    data().ldRecords = records().filter((x) => x.id !== r.id);
    log(user, 'removed a past training', { id: r.id, name: `${plainName(linkedEmployee(user))} · ${r.title}` }, { ip, agent });
    save();
    return { ok: true };
  }, { audit: false });

  return { certificates };
}

// ----- The demo school: a few trainings at Main Campus (and one at Sipocot), IDPs in each state,
// applications in each status, and training records (verified and not). Every row is demo: true and
// goes with the demo (the employees' rows with the demo employees; server/hris.js deleteEmployees).
export function addLdDemo(data, today) {
  removeLdDemo(data);
  const emp = (first, last) => data.employees.find((e) => e.demo && e.firstName === first && e.lastName === last);
  const main = emp('Maria', 'Santos')?.campusId;
  if (!main) return;
  const sipocot = emp('Elena', 'Bonifacio')?.campusId;
  const hrUser = data.users.find((u) => u.demo && u.username === 'hr.demo');
  const hrName = hrUser?.name || 'HR';
  const addDays = (ymd, n) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  const at = (ymd, hour = 9) => new Date(`${ymd}T${String(hour).padStart(2, '0')}:00:00`).toISOString();
  const by = (ymd) => ({ at: at(ymd, 14), by: hrUser?.id || null, byName: hrName });
  const year = (ymd) => Number(ymd.slice(0, 4));

  // Trainings
  const trainings = rows(data, 'ldTrainings');
  const training = (campusId, f) => {
    const x = { id: randomUUID(), demo: true, campusId, mode: 'in-person', venue: '', cost: 0, description: '', createdAt: at(addDays(today, -60)), createdBy: hrUser?.id || null, createdByName: hrName, ...f };
    trainings.push(x);
    return x;
  };
  const privacy = training(main, { title: 'Records management and the Data Privacy Act', type: 'Foundation', provider: 'Human Resources office', venue: 'Audio-visual room, Administration building', startDate: addDays(today, -40), endDate: addDays(today, -39), hours: 16, slots: 30, status: 'done' });
  const obtl = training(main, { title: 'Outcomes-based teaching and learning', type: 'Technical', provider: 'Commission on Higher Education Regional Office V', venue: 'CHED RO V, Legazpi City', startDate: addDays(today, 12), endDate: addDays(today, 14), hours: 24, slots: 3, cost: 1500, status: 'open', description: 'Writing course outcomes, aligning assessment, and the OBE syllabus.' });
  const lead = training(main, { title: 'Leadership for first-level supervisors', type: 'Supervisory', provider: 'Civil Service Commission Regional Office V', mode: 'online', venue: 'Video conference', startDate: addDays(today, 20), endDate: addDays(today, 21), hours: 16, slots: 10, status: 'open' });
  const service = training(main, { title: 'Customer service for frontline offices', type: 'Foundation', provider: 'Human Resources office', venue: 'Function hall', startDate: addDays(today, 8), endDate: addDays(today, 8), hours: 8, slots: 20, status: 'closed' });
  if (sipocot) training(sipocot, { title: 'Basic laboratory safety', type: 'Technical', provider: 'College of Agriculture', venue: 'Science laboratory', startDate: addDays(today, 15), endDate: addDays(today, 15), hours: 8, slots: 15, status: 'open' });

  // IDPs: one per employee and year (the year each training of theirs starts in).
  const idpList = rows(data, 'ldIdps');
  const ITEMS = {
    Maria: [['Outcomes-based education', 'Write OBE syllabi for my courses', 'Training on outcomes-based teaching and learning'], ['Research writing', 'Submit a paper to a refereed journal', 'Writeshop with the research office']],
    Nestor: [['Records and data privacy', 'Handle library patron records as the Data Privacy Act requires', 'Training on records management and data privacy'], ['First aid', 'Respond to emergencies in the library', 'Basic first aid course']],
    Grace: [['Outcomes-based education', 'Align my general education courses with the outcomes', 'Training on outcomes-based teaching and learning']],
    Leo: [['Classroom management', 'Handle large classes', 'Mentoring by a senior faculty member'], ['Supervision', 'Lead the laboratory assistants', 'Training for first-level supervisors']],
    Ana: [['Records and data privacy', 'Keep student records as the law requires', 'Training on records management and data privacy']],
    Juan: [['Records and data privacy', 'Keep the department\'s records as the law requires', 'Training on records management and data privacy'], ['Customer service', 'Serve students at the department office well', 'Training on customer service']],
    Liza: [['Customer service', 'Answer business students\' inquiries promptly', 'Training on customer service']],
    Ramon: [['Records and data privacy', 'Keep research data as the law requires', 'Training on records management and data privacy']],
    Mark: [['Assessment', 'Write fair and valid tests', 'Training on test construction']],
    Rhea: [['Instructional technology', 'Use the learning management system in every class', 'Coaching by the ICT office']],
    Paulo: [['E-learning design', 'Design online modules', 'An e-learning conference']],
    Rosa: [['Records and data privacy', 'Keep the students\' records as the Data Privacy Act requires', 'Training on records management and data privacy'], ['Leading a team', 'Lead the registrar\'s staff through the enrollment peaks', 'Training for first-level supervisors']],
    Josefina: [['Leading a team', 'Coach the HR staff', 'Training for first-level supervisors'], ['Strategic HR', 'Write the school\'s HR plan for the next three years', 'A course on strategic HR management']],
    Benjamin: [['Customer service', 'Answer employees\' payroll questions promptly', 'Training on customer service'], ['Tax rules', 'Withhold tax as the new rules require', 'BIR seminar on withholding tax']],
    Teresita: [['Public financial management', 'Prepare the financial statements under the revised chart of accounts', 'COA seminar on the revised chart of accounts']],
    Lorna: [['Records and data privacy', 'Keep payors\' records as the law requires', 'Training on records management and data privacy']],
    Ramil: [['Budgeting', 'Prepare the budget proposal on the new forms', 'DBM training on the budget forms']],
    Edgar: [['Procurement', 'Run procurement under the new procurement law', 'Training on the New Government Procurement Act']],
  };
  const idpOf = (e, y, status, note = '') => {
    if (!e) return null;
    let i = idpList.find((x) => x.employeeId === e.id && x.year === y);
    if (i) return i;
    const filed = addDays(`${y}-01-15` < today ? `${y}-01-15` : today, 0);
    i = {
      id: randomUUID(), demo: true, employeeId: e.id, year: y, status,
      items: (ITEMS[e.firstName] || [['Job knowledge', 'Know the work better', 'A training']]).map(([competency, objective, activity], n) => ({ id: randomUUID(), competency, objective, activity, targetDate: `${y}-${n ? '10' : '06'}-30` })),
      submittedAt: status === 'draft' ? null : at(filed), decided: ['approved', 'returned'].includes(status) ? by(filed) : null, decisionNote: note,
      history: [{ action: 'drafted', at: at(filed, 8), by: null, byName: `${e.firstName} ${e.lastName}`, note: '' }, ...(status === 'draft' ? [] : [{ action: 'submitted', at: at(filed), by: null, byName: `${e.firstName} ${e.lastName}`, note: '' }]), ...(['approved', 'returned'].includes(status) ? [{ action: status, at: by(filed).at, by: hrUser?.id || null, byName: hrName, note }] : [])],
      createdAt: at(filed, 8), updatedAt: at(filed),
    };
    idpList.push(i);
    return i;
  };
  const people = Object.fromEntries(['Maria Santos', 'Nestor Abello', 'Grace Aquino', 'Leo Mercado', 'Ana Ramos', 'Juan Dela Cruz', 'Liza Gonzales', 'Ramon Villareal', 'Mark Torres', 'Rhea Manalastas', 'Paulo Sison']
    .map((n) => [n.split(' ')[0], emp(n.split(' ')[0], n.split(' ').slice(1).join(' '))]));
  const thisYear = year(today);
  idpOf(people.Mark, thisYear, 'submitted');
  idpOf(people.Rhea, thisYear, 'draft');
  idpOf(people.Paulo, thisYear, 'returned', 'Name the competency the conference develops, and add a target date.');

  // Applications, numbered as the school's series would (without using the series up).
  const appList = rows(data, 'ldApplications');
  const format = data.settings?.numbering?.ldApplication || DEFAULT_NUMBERING.ldApplication;
  const serials = {};
  const numberFor = (date) => {
    const y = date.slice(0, 4);
    serials[y] ??= appList.filter((a) => String(a.no || '').includes(y)).reduce((m, a) => Math.max(m, Number((String(a.no).match(/(\d+)$/) || [])[1]) || 0), 0);
    return formatSerial(format, { date, serial: ++serials[y] });
  };
  const recList = rows(data, 'ldRecords');
  // decider: who decides, when not HR (HR's own application; by(), with another name).
  const apply = (e, course, status, { item = 0, reason = 'It serves my IDP and my work.', note = '', filedDaysBefore = 20, hours = null, decider = null } = {}) => {
    if (!e) return null;
    const x = course.id ? course : null;
    const start = course.startDate;
    const idp = idpOf(e, year(start), 'approved');
    const filed = addDays(start < today ? start : today, -filedDaysBefore);
    const stampOf = (ymd) => (decider ? { ...by(ymd), by: decider.by, byName: decider.byName } : by(ymd));
    const decided = ['approved', 'returned', 'disapproved', 'attended', 'not-attended', 'completed'].includes(status) ? stampOf(addDays(filed, 2)) : null;
    const a = {
      id: randomUUID(), demo: true, no: numberFor(filed), employeeId: e.id, trainingId: x?.id || null, outside: x ? null : course,
      idpId: idp.id, idpItemId: idp.items[Math.min(item, idp.items.length - 1)].id, reason, status, filedAt: at(filed), submittedAt: at(filed), filedBy: null, filedByName: `${e.firstName} ${e.lastName}`,
      decided, decisionNote: note, attendance: ['attended', 'not-attended', 'completed'].includes(status) ? stampOf(course.endDate) : null, completion: null, recordId: null,
      history: [{ action: 'filed', at: at(filed), by: null, byName: `${e.firstName} ${e.lastName}`, note: '' }, ...(decided ? [{ action: status === 'returned' || status === 'disapproved' ? status : 'approved', at: decided.at, by: decided.by, byName: decided.byName, note }] : [])],
    };
    if (status === 'completed') {
      const h = hours ?? course.hours;
      const done = stampOf(course.endDate);
      const rec = { id: randomUUID(), demo: true, employeeId: e.id, title: course.title, type: course.type, provider: course.provider, mode: course.mode, venue: course.venue || '', startDate: course.startDate, endDate: course.endDate, hours: h, cost: course.cost || 0, source: 'atlas', applicationId: a.id, trainingId: x?.id || null, certificate: null, verified: done, createdAt: done.at, createdBy: done.by, createdByName: done.byName };
      recList.push(rec);
      Object.assign(a, { completion: { ...done, hours: h }, recordId: rec.id });
      a.history.push({ action: 'completed', at: done.at, by: done.by, byName: done.byName, note: `${h} hours` });
    }
    appList.push(a);
    return a;
  };
  apply(people.Nestor, privacy, 'completed');
  apply(people.Ana, privacy, 'completed', { hours: 12, note: 'Attended the first day and half of the second.' });
  apply(people.Ramon, privacy, 'attended');
  apply(people.Juan, privacy, 'not-attended');
  apply(people.Maria, obtl, 'approved');
  apply(people.Grace, obtl, 'pending');
  apply(people.Leo, lead, 'returned', { item: 0, note: 'Cite your IDP item on supervision: this training serves that one.' });
  apply(people.Liza, service, 'disapproved', { note: 'The training is for frontline offices this time; you are in the next batch.' });
  const withdrawn = apply(people.Juan, service, 'pending', { item: 1 });
  if (withdrawn) Object.assign(withdrawn, { status: 'cancelled', history: [...withdrawn.history, { action: 'withdrawn', at: at(addDays(today, -3)), by: null, byName: 'Juan Dela Cruz', note: '' }] });
  apply(people.Leo, { title: 'Philippine e-Learning Society national conference', type: 'Technical', provider: 'Philippine e-Learning Society', mode: 'in-person', venue: 'Manila', startDate: addDays(today, 30), endDate: addDays(today, 31), hours: 16, cost: 4500 }, 'pending', { item: 1, reason: 'Learn how other schools supervise their laboratory assistants online.' });

  // Records the employees added themselves: one verified, one waiting for HR.
  const past = (e, f, verified, verifier = null) => {
    if (!e) return;
    recList.push({ id: randomUUID(), demo: true, employeeId: e.id, mode: 'in-person', venue: '', cost: 0, source: 'employee', applicationId: null, trainingId: null, certificate: null, verified: verified ? { ...by(addDays(f.endDate, 5)), ...(verifier || {}) } : null, createdAt: at(addDays(f.endDate, 2)), createdBy: null, createdByName: `${e.firstName} ${e.lastName}`, ...f });
  };
  past(people.Maria, { title: 'Writeshop on research proposals', type: 'Technical', provider: 'University research office', startDate: addDays(today, -95), endDate: addDays(today, -94), hours: 16 }, true);
  past(people.Nestor, { title: 'Basic first aid and life support', type: 'Foundation', provider: 'Philippine Red Cross, Camarines Sur chapter', startDate: addDays(today, -20), endDate: addDays(today, -19), hours: 16 }, false);
  past(people.Ana, { title: 'Gender and development sensitivity', type: 'Foundation', provider: 'Gender and Development office', startDate: `${thisYear - 1}-09-15`, endDate: `${thisYear - 1}-09-15`, hours: 8 }, true);

  // The registrar, HR, payroll and the officials (their own My development): an approved IDP, trainings
  // completed through ATLAS, one waiting, one approved to come, and records they added. HR's own are
  // decided by an administrator (HR does not decide their own).
  const admin = data.users.find((u) => u.role === 'admin' && u.status === 'active');
  const notHr = { by: admin?.id || null, byName: admin?.name || 'Administrator' };
  const rosa = emp('Rosa', 'Villanueva');
  const josefina = emp('Josefina', 'Dimaculangan');
  const benjamin = emp('Benjamin', 'Soriano');
  const outside = (f) => ({ mode: 'in-person', venue: '', cost: 0, ...f });
  apply(rosa, privacy, 'completed');
  apply(rosa, lead, 'pending', { item: 1, reason: 'I lead the registrar\'s staff: this serves my IDP item on leading a team.' });
  past(rosa, { title: 'Annual convention of registrars', type: 'Technical', provider: 'Philippine Association of Collegiate Registrars', startDate: addDays(today, -150), endDate: addDays(today, -148), hours: 24 }, true);
  apply(josefina, lead, 'approved', { decider: notHr });
  apply(josefina, outside({ title: 'Strategic human resource management in the public sector', type: 'Managerial', provider: 'Civil Service Commission Regional Office V', venue: 'Legazpi City', startDate: addDays(today, -120), endDate: addDays(today, -118), hours: 24, cost: 3500 }), 'completed', { item: 1, decider: notHr });
  past(josefina, { title: 'Orientation on the Revised Omnibus Rules on Appointments', type: 'Technical', provider: 'Civil Service Commission Field Office', startDate: `${thisYear - 1}-08-12`, endDate: `${thisYear - 1}-08-12`, hours: 8 }, true, notHr);
  apply(benjamin, service, 'approved');
  apply(benjamin, outside({ title: 'Withholding tax on compensation: the new rules', type: 'Technical', provider: 'Bureau of Internal Revenue, Revenue District Office 66', venue: 'Naga City', startDate: addDays(today, -75), endDate: addDays(today, -75), hours: 8 }), 'completed', { item: 1 });
  past(benjamin, { title: 'Government accounting for non-accountants', type: 'Technical', provider: 'Commission on Audit Regional Office V', startDate: `${thisYear - 1}-05-20`, endDate: `${thisYear - 1}-05-22`, hours: 24 }, true);
  apply(emp('Lorna', 'Esguerra'), privacy, 'completed');
  apply(emp('Teresita', 'Lopez'), outside({ title: 'The revised chart of accounts for government', type: 'Technical', provider: 'Commission on Audit Regional Office V', venue: 'Legazpi City', startDate: addDays(today, -95), endDate: addDays(today, -94), hours: 16, cost: 2500 }), 'completed');
  apply(emp('Ramil', 'Ortega'), outside({ title: 'Budget preparation on the new forms', type: 'Technical', provider: 'Department of Budget and Management Regional Office V', venue: 'Legazpi City', startDate: addDays(today, -110), endDate: addDays(today, -109), hours: 16 }), 'completed');
  apply(emp('Edgar', 'Manalo'), outside({ title: 'The New Government Procurement Act and its rules', type: 'Technical', provider: 'Government Procurement Policy Board', mode: 'online', venue: 'Video conference', startDate: addDays(today, -60), endDate: addDays(today, -58), hours: 24 }), 'completed');
  apply(emp('Elena', 'Cruz'), obtl, 'approved');
  // HR's own IDP was approved by an administrator too.
  for (const i of idpList.filter((x) => x.demo && x.employeeId === josefina?.id && x.decided)) {
    Object.assign(i.decided, notHr);
    for (const h of i.history) if (h.action === 'approved') Object.assign(h, notHr);
  }
  past(emp('Alicia', 'Bautista'), { title: 'Executive course on higher education governance', type: 'Managerial', provider: 'Development Academy of the Philippines', startDate: `${thisYear - 1}-10-06`, endDate: `${thisYear - 1}-10-10`, hours: 40 }, true);
}

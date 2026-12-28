// HRIS leave: leave types, credits and balances, and leave / remote-work requests with
// approval. Ported from the Lancaster ERP (server/leave.js there); the rules are the
// same. What changed for the school: routes live under /api/hris, HR sees the
// employees of the campus they are looking at, and medical certificates are kept in
// the LMS file store (data/files), never reachable from a class.
import { randomUUID } from 'node:crypto';
import { HttpError } from './util.js';
import { workDates, genderAllows, needsCertificate, LEAVE_GENDERS, DEFAULT_LEAVE_TYPES, ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '../shared/leave.js';
import { userCan } from '../shared/roles.js';
import { accountOfEmployee, fmtRange, fmtDay } from './notifications.js';
import { nextNumber } from './numbering.js';
import { cleanMerf, writeMerf, requestWhat, requestWhen, entriesText, approversOf, sweepRequestReminders } from './hris-merf.js';
import { ENTRY_KEYS, MERF_KIND_LABEL, waitingOf } from '../shared/merf.js';
import { holidaysAt } from '../shared/holidays.js';

// An employee's scheduled work days in a range, less the holidays at their campus (HR settings → Holidays).
const leaveDates = (data, employee, start, end) => workDates(employee, data.hrSettings, start, end, holidaysAt(data.holidays, employee.campusId));

// Officers cannot change their own leave or pay: another officer or an administrator does (separation of duties).
export function notOwnRecord(user, employeeId, what) {
  if (user && user.role !== 'admin' && user.employeeId && user.employeeId === employeeId) {
    throw new HttpError(403, `You cannot ${what} on your own record. Ask another officer or an administrator.`);
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REQUEST_DAYS = 180;

export function findLeaveType(data, id) {
  const type = data.leaveTypes.find((t) => t.id === id);
  if (!type) throw new HttpError(404, 'Leave type not found.');
  return type;
}

// Leave types saved without the gender and certificate rules take them from the built-in
// defaults (Maternity: women, Paternity: men, Sick Leave: over 3 days).
export function migrateLeaveTypes(data) {
  for (const t of data.leaveTypes) {
    const builtIn = DEFAULT_LEAVE_TYPES.find((d) => d.id === t.id);
    for (const k of ['gender', 'certificateAfterDays']) if (!(k in t)) t[k] = builtIn ? builtIn[k] : null;
  }
}

const firstName = (emp) => emp?.firstName || 'this employee';
// Why an employee can't have a gender-limited leave type, or null if they can.
export function genderBlock(type, emp, { self = false } = {}) {
  if (genderAllows(type, emp)) return null;
  const rule = `${type.name} is for ${type.gender.toLowerCase()} employees only`;
  if (!emp?.gender) return self ? `${rule}, and your record has no gender. Ask HR to update your profile.` : `${rule}. Set the gender on ${firstName(emp)}'s employee record first.`;
  return self ? `${rule}.` : `${rule}; ${firstName(emp)}'s record says ${emp.gender}.`;
}

function validateLeaveType(input, data, existingId) {
  const t = {
    code: String(input.code || '').trim().toUpperCase(),
    name: String(input.name || '').trim().slice(0, 80),
    paid: input.paid !== false,
    annualCredits: input.annualCredits === '' || input.annualCredits == null ? null : Number(input.annualCredits),
    active: input.active !== false,
    // 'all' = every employee unless HR removes it for someone; 'selected' = only employees HR adds.
    appliesTo: input.appliesTo === 'selected' ? 'selected' : 'all',
    gender: LEAVE_GENDERS[input.gender] ? input.gender : null,
    certificateAfterDays: input.certificateAfterDays === '' || input.certificateAfterDays == null ? null : Number(input.certificateAfterDays),
  };
  if (!/^[A-Z0-9]{1,8}$/.test(t.code)) throw new HttpError(400, 'Code must be 1–8 letters or digits.');
  if (!t.name) throw new HttpError(400, 'Name is required.');
  if (t.annualCredits !== null && !(t.annualCredits >= 0 && t.annualCredits <= 366)) throw new HttpError(400, 'Annual credits must be between 0 and 366, or blank for no limit.');
  if (t.certificateAfterDays !== null && !(Number.isInteger(t.certificateAfterDays) && t.certificateAfterDays >= 0 && t.certificateAfterDays <= 365)) {
    throw new HttpError(400, 'Medical certificate: enter a whole number of days (0 = always required), or leave it blank.');
  }
  if (data.leaveTypes.some((x) => x.code === t.code && x.id !== existingId)) throw new HttpError(400, `Code ${t.code} is already used.`);
  return t;
}

// Whether an employee gets a leave type: never if the type is limited to another gender;
// otherwise HR's choice for that person, else the type's default.
export function offeredTo(data, employeeId, type) {
  if (!genderAllows(type, data.employees.find((e) => e.id === employeeId))) return false;
  const access = data.leaveAccess.find((a) => a.employeeId === employeeId && a.leaveTypeId === type.id);
  return access ? access.offered : type.appliesTo !== 'selected';
}

// Everyone's attendance in one pass: id => that employee's entries. For a payroll run or a list of balances,
// where looking through every entry again for each person held the server up for seconds.
export function entriesByEmployee(data) {
  const map = new Map();
  for (const e of data.timeEntries) {
    const id = e.employeeId;
    const own = map.get(id);
    if (own) own.push(e);
    else map.set(id, [e]);
  }
  return (id) => map.get(id) || [];
}

// Credits, adjustments, used and pending days per leave type for one employee and calendar year.
// Used days are counted from leave entries in the DTR, so leave recorded by HR counts too.
// entries: the person's own attendance, from entriesByEmployee, when many people are worked out at once.
export function leaveBalances(data, employeeId, year, entries = data.timeEntries) {
  const y = String(year);
  const usedDays = new Map(); // leave type → days
  for (const e of entries) if (e.employeeId === employeeId && e.type === 'leave' && e.date.startsWith(y)) usedDays.set(e.leaveTypeId, (usedDays.get(e.leaveTypeId) || 0) + 1);
  const emp = data.employees.find((e) => e.id === employeeId);
  return data.leaveTypes.map((t) => {
    const override = data.leaveCredits.find((c) => c.employeeId === employeeId && c.year === Number(year) && c.leaveTypeId === t.id);
    const credits = override ? override.credits : t.annualCredits;
    const adjusted = data.leaveAdjustments
      .filter((a) => a.employeeId === employeeId && a.year === Number(year) && a.leaveTypeId === t.id)
      .reduce((sum, a) => sum + a.days, 0);
    const used = usedDays.get(t.id) || 0;
    const pending = data.requests
      .filter((r) => r.employeeId === employeeId && r.status === 'pending' && r.kind === 'leave' && r.leaveTypeId === t.id && r.startDate.startsWith(y))
      .reduce((a, r) => a + r.days, 0);
    return {
      leaveTypeId: t.id, code: t.code, name: t.name, paid: t.paid, active: t.active, offered: offeredTo(data, employeeId, t),
      gender: t.gender || null, eligible: genderAllows(t, emp), certificateAfterDays: t.certificateAfterDays ?? null,
      credits, overridden: Boolean(override), adjusted, used, pending, remaining: credits == null ? null : credits + adjusted - used - pending,
    };
  });
}

// today: for how long a pending request has waited (PL-041: reminded, escalated).
function withEmployee(data, req, today = null) {
  const emp = data.employees.find((e) => e.id === req.employeeId);
  const type = req.leaveTypeId && data.leaveTypes.find((t) => t.id === req.leaveTypeId);
  return {
    ...req,
    employeeName: emp ? `${emp.lastName}, ${emp.firstName}` : '(deleted employee)',
    employeeNo: emp?.employeeNo || '',
    department: emp?.department || '',
    typeName: req.kind === 'remote' ? 'Remote work' : req.kind === 'merf' ? MERF_KIND_LABEL : type?.name || 'Leave',
    certificateRequired: req.kind === 'leave' && needsCertificate(type, req.days),
    waiting: today ? waitingOf(req, today) : null,
  };
}

const overlaps = (a, b) => a.startDate <= b.endDate && b.startDate <= a.endDate;

function buildRequest(data, employee, user, body, upload, now = new Date()) {
  const kind = body.kind === 'remote' ? 'remote' : 'leave';
  const { startDate, endDate } = body;
  if (!DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '')) throw new HttpError(400, 'Pick a start and end date.');
  if (endDate < startDate) throw new HttpError(400, 'The end date must be on or after the start date.');
  const dates = leaveDates(data, employee, startDate, endDate);
  if (!dates.length) throw new HttpError(400, 'There are no scheduled work days in that range (rest days and holidays are not counted).');
  if (dates.length > MAX_REQUEST_DAYS) throw new HttpError(400, `A request can cover at most ${MAX_REQUEST_DAYS} work days.`);
  const reason = String(body.reason || '').trim().slice(0, 500);

  let leaveTypeId = null;
  if (kind === 'leave') {
    const type = findLeaveType(data, body.leaveTypeId);
    if (!type.active) throw new HttpError(400, `${type.name} is no longer offered.`);
    const block = genderBlock(type, employee, { self: true });
    if (block) throw new HttpError(400, block);
    if (!offeredTo(data, employee.id, type)) throw new HttpError(400, `${type.name} is not available to you. Ask HR if you think it should be.`);
    leaveTypeId = type.id;
    const bal = leaveBalances(data, employee.id, startDate.slice(0, 4)).find((b) => b.leaveTypeId === type.id);
    if (bal.remaining !== null && dates.length > bal.remaining) {
      throw new HttpError(400, `Not enough ${type.name} credits: ${Math.max(0, bal.remaining)} day(s) left, ${dates.length} requested.`);
    }
    if (needsCertificate(type, dates.length) && !upload) {
      throw new HttpError(400, `${type.name} of more than ${type.certificateAfterDays} day${type.certificateAfterDays === 1 ? '' : 's'} needs a medical certificate. This request is ${dates.length} work days; attach the certificate (PDF or photo) and submit again.`);
    }
  }
  // A MERF (missing time entries) is about a day worked, so it never clashes with leave or remote work.
  const clash = data.requests.find((r) => r.employeeId === employee.id && r.kind !== 'merf' && ['pending', 'approved'].includes(r.status) && overlaps(r, { startDate, endDate }));
  if (clash) throw new HttpError(400, `This overlaps another ${clash.status} request (${clash.startDate} to ${clash.endDate}).`);

  return {
    id: randomUUID(), employeeId: employee.id, kind, leaveTypeId, startDate, endDate, days: dates.length, reason,
    status: 'pending', filedAt: now.toISOString(), submittedAt: now.toISOString(), filedBy: user.id,
  };
}

function decide(req, user, status, note, at = new Date().toISOString()) {
  Object.assign(req, { status, decidedAt: at, decidedBy: user.id, decidedByName: user.name, decisionNote: String(note || '').trim().slice(0, 500) });
}

// Approving writes the request into the DTR: one leave entry, or one remote-work entry, per scheduled day.
function approve(data, req, user, note) {
  if (req.status !== 'pending') throw new HttpError(400, `This request is already ${req.status}.`);
  if (user.employeeId && user.employeeId === req.employeeId) throw new HttpError(403, 'You cannot approve your own request. Another approver must do it.');
  const employee = data.employees.find((e) => e.id === req.employeeId);
  if (!employee) throw new HttpError(400, 'The employee record no longer exists.');
  const dates = leaveDates(data, employee, req.startDate, req.endDate);
  const existing = data.timeEntries.filter((e) => e.employeeId === employee.id && dates.includes(e.date));

  if (req.kind === 'leave') {
    if (existing.length) {
      throw new HttpError(400, `Attendance is already recorded on ${existing.map((e) => e.date).sort().join(', ')}. Edit or remove those records first.`);
    }
    const type = findLeaveType(data, req.leaveTypeId);
    const block = genderBlock(type, employee);
    if (block) throw new HttpError(400, `Cannot approve: ${block}`);
    if (needsCertificate(type, req.days) && !req.attachment) {
      throw new HttpError(400, `Cannot approve yet: ${type.name} of more than ${type.certificateAfterDays} days needs a medical certificate, and none is attached. The employee can attach it under Leave & requests.`);
    }
    const bal = leaveBalances(data, employee.id, req.startDate.slice(0, 4)).find((b) => b.leaveTypeId === type.id);
    if (bal.remaining !== null && bal.remaining < 0) throw new HttpError(400, `Not enough ${type.name} credits left to approve this request.`);
    for (const date of dates) {
      data.timeEntries.push({
        id: randomUUID(), employeeId: employee.id, date, type: 'leave', leaveTypeId: type.id, paid: type.paid,
        timeIn: null, timeOut: null, otApproved: false, remote: false, notes: `${type.name} (approved request)`, requestId: req.id,
      });
    }
  } else {
    const onLeave = existing.filter((e) => e.type === 'leave');
    if (onLeave.length) throw new HttpError(400, `The employee is on leave on ${onLeave.map((e) => e.date).join(', ')}.`);
    for (const date of dates) {
      const entry = existing.find((e) => e.date === date);
      if (entry) Object.assign(entry, { remote: true, remoteRequestId: req.id });
      else {
        data.timeEntries.push({
          id: randomUUID(), employeeId: employee.id, date, type: 'work', timeIn: null, timeOut: null,
          otApproved: false, remote: true, notes: 'Remote work (approved request)', requestId: req.id,
        });
      }
    }
  }
  decide(req, user, 'approved', note);
}

// Undo what approval wrote. Remote days the employee already clocked on are kept as normal work days.
function cancel(data, req, user, note) {
  if (!['pending', 'approved', ...(req.kind === 'merf' ? ['returned'] : [])].includes(req.status)) throw new HttpError(400, `This request is already ${req.status}.`);
  // An approved MERF's times are in the DTR: HR corrects the DTR itself (the day keeps the trail).
  if (req.kind === 'merf' && req.status === 'approved') throw new HttpError(400, `MERF ${req.no} is approved and its times are in the DTR. To change them, edit the day under Attendance (DTR); the day keeps the MERF's trail.`);
  if (req.status === 'approved') {
    data.timeEntries = data.timeEntries.filter((e) => {
      if (e.requestId === req.id && (e.type === 'leave' || !e.timeIn)) return false;
      if (e.requestId === req.id || e.remoteRequestId === req.id) {
        e.remote = false;
        delete e.requestId;
        delete e.remoteRequestId;
      }
      return true;
    });
  }
  Object.assign(req, { status: 'cancelled', cancelledAt: new Date().toISOString(), cancelledBy: user.id, cancelledByName: user.name });
  if (note) req.decisionNote = String(note).trim().slice(0, 500);
}

// ----- Medical certificates -----
// The real type, from the first bytes of the file rather than what the browser claims.
function sniff(buf) {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// { name, data: base64 } from the browser -> what the file store saves, or a 400 explaining what's wrong.
export function parseCertificate(input) {
  if (!input || typeof input.data !== 'string') throw new HttpError(400, 'The attached file could not be read. Please choose it again.');
  const data = input.data.replace(/^data:[^,]*,/, '');
  const buffer = Buffer.from(data, 'base64');
  if (!buffer.length) throw new HttpError(400, 'The attached file is empty.');
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw new HttpError(400, `The file is too large (${(buffer.length / 1048576).toFixed(1)} MB). The limit is ${MAX_ATTACHMENT_BYTES / 1048576} MB.`);
  const type = sniff(buffer);
  if (!ATTACHMENT_TYPES[type]) throw new HttpError(400, 'Attach a PDF or a photo (JPEG, PNG or WebP).');
  return { name: String(input.name || 'certificate').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120) || 'certificate', type, data };
}

// helpers (from server/hris.js):
//   linkedEmployee(user)            the signed-in person's employee record
//   employeeIn(campusId, id)        an employee at that campus (404 otherwise)
//   campusEmployees(campusId)       every employee at that campus
//   finalizedOn(campusId, dates)    finalized payroll runs covering any of the dates
//   paidWarning(employeeId, dates)  what to say when days already paid to them change, or null
export function registerLeaveRoutes(route, ctx, { linkedEmployee, employeeIn, campusEmployees, finalizedOn, paidWarning }) {
  const { db, files } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const thisYear = () => Number(ctx.today().slice(0, 4));
  // Pending first, then newest filed first.
  const sortRequests = (list) => list.sort((a, b) => (b.status === 'pending') - (a.status === 'pending') || b.filedAt.localeCompare(a.filedAt));
  const atCampus = (campusId) => new Set(campusEmployees(campusId).map((e) => e.id));
  const findRequest = (id, campusId) => {
    const req = data().requests.find((r) => r.id === id);
    if (!req || (campusId !== undefined && !atCampus(campusId).has(req.employeeId))) throw new HttpError(404, 'Request not found.');
    return req;
  };
  // ----- The bell (server/notifications.js) -----
  // HR (leave.approve at the employee's campus) hears of a new request, and of one withdrawn while it
  // waited; the employee hears of the decision. Approvers see the kind, dates and days, never the
  // reason (the requests list shows it only to them, and the bell can be read over a shoulder).
  const nameOf = (req) => {
    const e = data().employees.find((x) => x.id === req.employeeId);
    return e ? `${e.firstName} ${e.lastName}` : 'An employee';
  };
  const what = (req) => requestWhat(data(), req);
  // how: 'filed' or 'resubmitted' (by the employee), 'withdrawn' (by the employee), 'cancelled' (by another approver).
  const toApprovers = (req, user, how) => ctx.notify?.(approversOf(data(), req), {
    system: 'hris', kind: `request.${how}`,
    title: {
      filed: `${nameOf(req)} asked for ${what(req)}`, resubmitted: `${nameOf(req)} corrected and resubmitted a request for ${what(req)}`,
      withdrawn: `${nameOf(req)} withdrew a request for ${what(req)}`, cancelled: `${user.name} cancelled ${nameOf(req)}'s request for ${what(req)}`,
    }[how],
    body: `${requestWhen(req)} · ${['filed', 'resubmitted'].includes(how) ? 'Waiting for your approval' : 'It no longer needs your approval'}`,
    link: '/hris/#/leave?tab=requests',
  }, { actorId: user.id });
  const toEmployee = (req, user, outcome) => {
    const acct = accountOfEmployee(data(), req.employeeId);
    if (!acct) return;
    const when = requestWhen(req);
    const note = req.decisionNote || '';
    const merf = req.kind === 'merf';
    const body = {
      approved: `${when} · ${merf ? 'The times are in your attendance' : req.kind === 'leave' ? 'The days are in your attendance' : 'The days are marked remote in your attendance'}${note ? ` · Remarks: ${note}` : ''}`,
      rejected: `${when}${note ? ` · Reason: ${note}` : ''}`,
      cancelled: `${when}${note ? ` · Reason: ${note}` : ''}`,
      returned: `${when} · Correct it and resubmit, or withdraw it${note ? ` · Note: ${note}` : ''}`,
    }[outcome];
    const verb = merf && outcome === 'rejected' ? 'disapproved' : outcome;
    ctx.notify?.([acct.id], { system: 'hris', kind: `request.${outcome}`, title: `${user.name} ${verb} your request for ${what(req)}`, body, link: '/hris/#/me/requests' }, { actorId: user.id });
  };
  // Every step of a request is in the audit trail: a MERF's with its number (filing, return,
  // resubmission, decisions), leave and remote work's with the kind and dates.
  const auditMerf = (req, user, action, { ip = '', agent = '', detail = '' } = {}) => {
    if (req.kind === 'merf') {
      ctx.audit?.({ kind: 'change', system: 'people', action: `MERF ${action}`, actor: user, target: { id: req.id, name: `${req.no} · ${nameOf(req)}` }, ip, agent, detail: [`${fmtDay(req.date)}: ${entriesText(req)}`, detail].filter(Boolean).join(' · ').slice(0, 400) });
      return;
    }
    const kind = req.kind === 'remote' ? 'Remote-work request' : 'Leave request';
    const verb = action.replace(/^approved: the times are written into the DTR$/, 'approved').replace(/^disapproved$/, 'rejected');
    ctx.audit?.({ kind: 'change', system: 'people', action: `${kind} ${verb}`, actor: user, target: { id: req.id, name: `${nameOf(req)} · ${what(req)}` }, ip, agent, detail: [fmtRange(req.startDate, req.endDate), detail].filter(Boolean).join(' · ').slice(0, 400) });
  };
  const stamp = () => ctx.now().toISOString();
  const history = (req, user, action, note = '') => {
    req.history = [...(req.history || []), { action, at: stamp(), by: user?.id || null, byName: user?.name || 'ATLAS', note: String(note || '').slice(0, 500) }];
  };

  // ----- PL-041: reminders and escalation, never approval (server/hris-merf.js) -----
  function sweepReminders() {
    const changed = sweepRequestReminders(data(), ctx.now(), { notify: (ids, entry, opts) => ctx.notify?.(ids, entry, opts), audit: (e) => ctx.audit?.(e) });
    if (changed) save();
    return changed;
  }
  sweepReminders();
  setInterval(sweepReminders, 6 * 60 * 60 * 1000).unref?.(); // four times a day, as the due dates

  const certificates = {
    save(input, user) {
      const meta = files.save(parseCertificate(input), { owner: user });
      meta.private = true;
      meta.purpose = 'hr-certificate';
      return { id: meta.id, name: meta.name, type: meta.mime, size: meta.size, uploadedAt: meta.createdAt };
    },
    // As JSON (base64), so the browser shows it in a window with a Download button.
    read(meta) {
      if (!meta?.id) throw new HttpError(404, 'No file is attached.');
      const { bytes } = files.read(meta.id);
      return { name: meta.name, type: meta.type, size: meta.size, data: bytes.toString('base64') };
    },
    remove(meta) {
      if (meta?.id) files.remove(meta.id);
    },
  };

  // ----- Leave types (school-wide) -----
  route('GET', '/api/hris/leave-types', 'hris', () => data().leaveTypes);
  route('POST', '/api/hris/leave-types', 'hris:leave.adjust', ({ body }) => {
    const type = { id: randomUUID(), ...validateLeaveType(body, data()) };
    data().leaveTypes.push(type);
    save();
    return type;
  });
  route('PUT', '/api/hris/leave-types/:id', 'hris:leave.adjust', ({ params, body }) => {
    const type = findLeaveType(data(), params.id);
    Object.assign(type, validateLeaveType(body, data(), type.id));
    // Keep the paid flag on future leave entries in step with the type.
    for (const e of data().timeEntries) if (e.leaveTypeId === type.id && e.date >= ctx.today()) e.paid = type.paid;
    save();
    return type;
  });
  route('DELETE', '/api/hris/leave-types/:id', 'hris:leave.adjust', ({ params }) => {
    const type = findLeaveType(data(), params.id);
    const used = data().timeEntries.some((e) => e.leaveTypeId === type.id) || data().requests.some((r) => r.leaveTypeId === type.id);
    if (used) throw new HttpError(400, `${type.name} has been used. Mark it inactive instead of deleting it.`);
    data().leaveTypes = data().leaveTypes.filter((t) => t.id !== type.id);
    for (const k of ['leaveCredits', 'leaveAccess', 'leaveAdjustments']) data()[k] = data()[k].filter((c) => c.leaveTypeId !== type.id);
    save();
    return { ok: true };
  });

  // ----- Credits and balances -----
  route('GET', '/api/hris/leave-balances', 'hris:leave.manage', ({ query, campusId }) => {
    const year = Number(query.year) || thisYear();
    const entriesOf = entriesByEmployee(data());
    return campusEmployees(campusId)
      .filter((e) => e.status === 'Active')
      .sort((a, b) => a.lastName.localeCompare(b.lastName))
      .map((e) => ({ employeeId: e.id, employeeNo: e.employeeNo, name: `${e.lastName}, ${e.firstName}`, department: e.department || '', balances: leaveBalances(data(), e.id, year, entriesOf(e.id)) }));
  });
  route('PUT', '/api/hris/leave-credits', 'hris:leave.adjust', ({ body, user, campusId }) => {
    const year = Number(body.year);
    if (!(year >= 2000 && year <= 2100)) throw new HttpError(400, 'Pick a valid year.');
    const emp = employeeIn(campusId, body.employeeId);
    notOwnRecord(user, emp.id, 'set leave credits');
    const type = findLeaveType(data(), body.leaveTypeId);
    data().leaveCredits = data().leaveCredits.filter((c) => !(c.employeeId === emp.id && c.year === year && c.leaveTypeId === type.id));
    if (body.credits !== null && body.credits !== '') {
      const credits = Number(body.credits);
      if (!(credits >= 0 && credits <= 366)) throw new HttpError(400, 'Credits must be between 0 and 366.');
      data().leaveCredits.push({ employeeId: emp.id, year, leaveTypeId: type.id, credits, updatedAt: new Date().toISOString() });
    }
    save();
    return leaveBalances(data(), emp.id, year);
  });

  // ----- One employee's leave, adjusted by HR -----
  const yearOf = (v) => {
    const year = Number(v);
    if (!(year >= 2000 && year <= 2100)) throw new HttpError(400, 'Pick a valid year.');
    return year;
  };
  const typeName = (id) => data().leaveTypes.find((t) => t.id === id)?.name || '(deleted leave type)';
  const employeeLeave = (emp, year) => ({
    employee: { id: emp.id, name: `${emp.firstName} ${emp.lastName}`, employeeNo: emp.employeeNo, department: emp.department || '', status: emp.status, hireDate: emp.hireDate || null, gender: emp.gender || '' },
    year,
    balances: leaveBalances(data(), emp.id, year),
    // Reversed first so adjustments saved in the same instant stay newest first.
    adjustments: data().leaveAdjustments.filter((a) => a.employeeId === emp.id && a.year === year).reverse().sort((a, b) => b.at.localeCompare(a.at))
      .map((a) => ({ ...a, typeName: typeName(a.leaveTypeId) })),
    leaveDays: data().timeEntries.filter((e) => e.employeeId === emp.id && e.type === 'leave' && e.date.startsWith(String(year))).sort((a, b) => b.date.localeCompare(a.date))
      .map((e) => ({ id: e.id, date: e.date, leaveTypeId: e.leaveTypeId, typeName: typeName(e.leaveTypeId), paid: e.paid !== false, notes: e.notes || '',
        source: e.requestId ? 'request' : e.manualLeave ? 'admin' : 'attendance', requestId: e.requestId || null })),
  });

  route('GET', '/api/hris/employees/:id/leave', 'hris:leave.adjust', ({ params, query, campusId }) =>
    employeeLeave(employeeIn(campusId, params.id), yearOf(query.year || thisYear())));

  // Give or take away a leave type for one employee; offered = null goes back to the type's default.
  route('PUT', '/api/hris/employees/:id/leave-access', 'hris:leave.adjust', ({ params, body, user, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'change which leave you get');
    const type = findLeaveType(data(), body.leaveTypeId);
    const block = body.offered === true && genderBlock(type, emp);
    if (block) throw new HttpError(400, block);
    data().leaveAccess = data().leaveAccess.filter((a) => !(a.employeeId === emp.id && a.leaveTypeId === type.id));
    if (body.offered === true || body.offered === false) {
      data().leaveAccess.push({ employeeId: emp.id, leaveTypeId: type.id, offered: body.offered, updatedAt: new Date().toISOString(), updatedBy: user.name });
    }
    save();
    return employeeLeave(emp, yearOf(body.year || thisYear()));
  });

  // Add or take away days, with a reason (carry-over, correction, offset…).
  route('POST', '/api/hris/employees/:id/leave-adjustments', 'hris:leave.adjust', ({ params, body, user, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'adjust leave');
    const type = findLeaveType(data(), body.leaveTypeId);
    const year = yearOf(body.year);
    const days = Number(body.days);
    if (!days || Math.abs(days) > 366 || Math.round(days * 2) !== days * 2) throw new HttpError(400, 'Enter the number of days to add or take away, in half days (e.g. 2, -1 or 0.5).');
    const reason = String(body.reason || '').trim().slice(0, 300);
    if (!reason) throw new HttpError(400, 'Say why, e.g. "carry-over from last year" or "correction".');
    const bal = leaveBalances(data(), emp.id, year).find((b) => b.leaveTypeId === type.id);
    if (bal.credits == null) throw new HttpError(400, `${type.name} has no day limit, so there is no balance to adjust. Set credits for this employee first if you want to track it.`);
    data().leaveAdjustments.push({ id: randomUUID(), employeeId: emp.id, leaveTypeId: type.id, year, days, reason, at: new Date().toISOString(), by: user.name });
    save();
    return employeeLeave(emp, year);
  });
  route('DELETE', '/api/hris/employees/:id/leave-adjustments/:adjId', 'hris:leave.adjust', ({ params, user, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'adjust leave');
    const adj = data().leaveAdjustments.find((a) => a.id === params.adjId && a.employeeId === emp.id);
    if (!adj) throw new HttpError(404, 'Adjustment not found.');
    data().leaveAdjustments = data().leaveAdjustments.filter((a) => a.id !== adj.id);
    save();
    return employeeLeave(emp, adj.year);
  });

  // Record leave the employee took (e.g. filed on paper): one DTR leave entry per scheduled work day.
  route('POST', '/api/hris/employees/:id/leave-days', 'hris:leave.adjust', ({ params, body, user, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'record leave days');
    const type = findLeaveType(data(), body.leaveTypeId);
    const block = genderBlock(type, emp);
    if (block) throw new HttpError(400, block);
    const { startDate, endDate } = body;
    if (!DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '')) throw new HttpError(400, 'Pick a start and end date.');
    if (endDate < startDate) throw new HttpError(400, 'The end date must be on or after the start date.');
    if (startDate.slice(0, 4) !== endDate.slice(0, 4)) throw new HttpError(400, 'Record leave one calendar year at a time.');
    const dates = leaveDates(data(), emp, startDate, endDate);
    if (!dates.length) throw new HttpError(400, 'There are no scheduled work days in that range (rest days and holidays are not counted).');
    if (dates.length > MAX_REQUEST_DAYS) throw new HttpError(400, `At most ${MAX_REQUEST_DAYS} work days at a time.`);
    const taken = data().timeEntries.filter((e) => e.employeeId === emp.id && dates.includes(e.date));
    if (taken.length) throw new HttpError(400, `Attendance is already recorded on ${taken.map((e) => e.date).sort().join(', ')}. Edit or remove those days in the DTR first.`);
    const year = Number(startDate.slice(0, 4));
    const bal = leaveBalances(data(), emp.id, year).find((b) => b.leaveTypeId === type.id);
    if (bal.remaining !== null && dates.length > bal.remaining && !body.allowOverdraw) {
      throw new HttpError(400, `That is ${dates.length} day(s) but only ${Math.max(0, bal.remaining)} ${type.name} day(s) are left. Tick "Allow going over the balance" to record it anyway.`);
    }
    const note = String(body.note || '').trim().slice(0, 200);
    for (const date of dates) {
      data().timeEntries.push({
        id: randomUUID(), employeeId: emp.id, date, type: 'leave', leaveTypeId: type.id, paid: type.paid,
        timeIn: null, timeOut: null, otApproved: false, remote: false, manualLeave: true,
        notes: `${type.name} (recorded by ${user.name})${note ? `: ${note}` : ''}`,
      });
    }
    save();
    const runs = finalizedOn(emp.campusId, dates);
    return { ...employeeLeave(emp, year), recorded: dates.length, warning: runs.length ? `Payroll for ${runs.map((r) => `${r.periodStart} to ${r.periodEnd}`).join(', ')} is already finalized, so those payslips are unchanged.` : null };
  });
  route('DELETE', '/api/hris/employees/:id/leave-days/:entryId', 'hris:leave.adjust', ({ params, user, campusId }) => {
    const emp = employeeIn(campusId, params.id);
    notOwnRecord(user, emp.id, 'remove leave days');
    const entry = data().timeEntries.find((e) => e.id === params.entryId && e.employeeId === emp.id && e.type === 'leave');
    if (!entry) throw new HttpError(404, 'Leave day not found.');
    if (entry.requestId) throw new HttpError(400, 'This day comes from an approved request. Cancel the request under Leave & requests instead, so the employee sees it.');
    data().timeEntries = data().timeEntries.filter((e) => e.id !== entry.id);
    save();
    const runs = finalizedOn(emp.campusId, [entry.date]);
    return { ...employeeLeave(emp, Number(entry.date.slice(0, 4))), warning: runs.length ? 'Payroll for that date is already finalized, so the payslip is unchanged.' : null };
  });

  // ----- Requests (HR and payroll see them; HR decides) -----
  // The reason and the medical certificate are health information: only those who decide on
  // leave (leave.approve) see them. Payroll sees what it needs to pay: the type, dates, days and status.
  const forReader = (user, view) => (userCan(user, 'leave.approve') ? view : { ...view, reason: '', decisionNote: '', attachment: view.attachment ? { withheld: true } : null, detailsWithheld: true });
  route('GET', '/api/hris/requests', 'hris:leave.manage', ({ query, campusId, user }) => {
    const mine = atCampus(campusId);
    const today = ctx.today();
    return sortRequests(data().requests.filter((r) => mine.has(r.employeeId) && (!query.status || r.status === query.status) && (!query.kind || r.kind === query.kind)).map((r) => forReader(user, withEmployee(data(), r, today))));
  });
  route('GET', '/api/hris/requests/summary', 'hris:leave.manage', ({ campusId }) => {
    const mine = atCampus(campusId);
    return { pending: data().requests.filter((r) => r.status === 'pending' && mine.has(r.employeeId)).length };
  });
  route('GET', '/api/hris/requests/:id/attachment', 'hris:leave.approve', ({ params, campusId }) => certificates.read(findRequest(params.id, campusId).attachment));
  // What the HR dashboard's side sheet showed, checked before its approval (as Finance's server/finance-expect.js):
  // the request may have been withdrawn, decided by someone else or changed since the page was read. `expect` is
  // optional (Leave & approvals sends none); each field given is checked, and nothing is done when one differs.
  const STATUS_NOW = { approved: 'approved', rejected: 'not approved', withdrawn: 'withdrawn', cancelled: 'cancelled', returned: 'with the employee (returned)' };
  const checkSeen = (req, expect) => {
    if (!expect || typeof expect !== 'object') return;
    const start = req.startDate || req.date;
    const end = req.endDate || req.date;
    const typeName = req.kind === 'remote' ? 'Remote work' : req.kind === 'merf' ? null : data().leaveTypes.find((t) => t.id === req.leaveTypeId)?.name || 'Leave';
    const differs = (k, now) => k in expect && expect[k] != null && now != null && String(expect[k]) !== String(now);
    // A MERF: the times it writes into the DTR, as they were shown.
    const times = (e) => JSON.stringify(ENTRY_KEYS.map((k) => e?.[k] || ''));
    let now = '';
    if (differs('status', req.status)) now = `it is now ${STATUS_NOW[req.status] || req.status}`;
    else if (differs('startDate', start) || differs('endDate', end) || differs('days', req.days ?? null) || differs('typeName', typeName)) {
      const dm = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
      const dates = start === end ? dm(start) : `${dm(start)} to ${dm(end)}`;
      now = `it is now ${req.days != null ? `${req.days} ${Number(req.days) === 1 ? 'day' : 'days'}` : 'for'}${typeName && req.kind === 'leave' ? ` of ${typeName.toLowerCase()}` : ''}, ${dates}`;
    }
    else if (req.kind === 'merf' && expect.entries && times(expect.entries) !== times(req.entries)) now = `it is now for ${entriesText(req)}`;
    if (now) throw new HttpError(409, `This request changed since you opened it: ${now}. Check it before you decide.`);
  };
  // The days of the request that a finalized run already paid: the payslips stay, and whoever decides is told.
  const paidDays = (req) => {
    const emp = data().employees.find((e) => e.id === req.employeeId);
    return emp ? paidWarning(emp.id, leaveDates(data(), emp, req.startDate, req.endDate)) : null;
  };
  // A MERF is approved by a person, never by ATLAS: approval writes its times into the DTR (server/hris-merf.js).
  route('POST', '/api/hris/requests/:id/approve', 'hris:leave.approve', ({ params, body, user, campusId, ip, agent }) => {
    const req = findRequest(params.id, campusId);
    checkSeen(req, body.expect);
    if (req.kind === 'merf') {
      if (req.status !== 'pending') throw new HttpError(400, `This request is ${req.status === 'returned' ? 'with the employee (returned)' : `already ${req.status}`}.`);
      if (user.employeeId && user.employeeId === req.employeeId) throw new HttpError(403, 'You cannot approve your own request. Another approver must do it.');
      const at = stamp();
      writeMerf(data(), req, user, { finalizedOn, at });
      decide(req, user, 'approved', body.note, at);
      history(req, user, 'approved', req.decisionNote);
      auditMerf(req, user, 'approved: the times are written into the DTR', { ip, agent, detail: req.decisionNote ? `Remarks: ${req.decisionNote}` : '' });
    } else {
      approve(data(), req, user, body.note);
      auditMerf(req, user, 'approved', { ip, agent, detail: req.decisionNote ? `Remarks: ${req.decisionNote}` : '' });
    }
    toEmployee(req, user, 'approved');
    save();
    return { ...withEmployee(data(), req, ctx.today()), warning: paidDays(req) };
  }, { audit: false });
  // Reject (Disapprove, for a MERF): closed; nothing is written.
  route('POST', '/api/hris/requests/:id/reject', 'hris:leave.approve', ({ params, body, user, campusId, ip, agent }) => {
    const req = findRequest(params.id, campusId);
    if (req.status !== 'pending') throw new HttpError(400, `This request is ${req.status === 'returned' ? 'with the employee (returned)' : `already ${req.status}`}.`);
    if (user.employeeId && user.employeeId === req.employeeId) throw new HttpError(403, 'You cannot decide on your own request.');
    decide(req, user, 'rejected', body.note, stamp());
    history(req, user, 'disapproved', req.decisionNote);
    auditMerf(req, user, 'disapproved', { ip, agent, detail: req.decisionNote ? `Reason: ${req.decisionNote}` : '' });
    toEmployee(req, user, 'rejected');
    save();
    return withEmployee(data(), req, ctx.today());
  }, { audit: false });
  // Return with a note (a MERF): back to the employee, who corrects and resubmits it, or withdraws it.
  route('POST', '/api/hris/requests/:id/return', 'hris:leave.approve', ({ params, body, user, campusId, ip, agent }) => {
    const req = findRequest(params.id, campusId);
    if (req.kind !== 'merf') throw new HttpError(400, 'Only a MERF can be returned. Approve or reject this request.');
    if (req.status !== 'pending') throw new HttpError(400, `This request is ${req.status === 'returned' ? 'with the employee already (returned)' : `already ${req.status}`}.`);
    if (user.employeeId && user.employeeId === req.employeeId) throw new HttpError(403, 'You cannot decide on your own request.');
    const note = String(body.note || '').trim().slice(0, 500);
    if (!note) throw new HttpError(400, 'Say what the employee should correct (e.g. "The guard\'s log shows 13:10, not 13:00").');
    Object.assign(req, { status: 'returned', returnedAt: stamp(), returnedBy: user.id, returnedByName: user.name, decisionNote: note, decidedByName: user.name });
    history(req, user, 'returned', note);
    auditMerf(req, user, 'returned to the employee', { ip, agent, detail: `Note: ${note}` });
    toEmployee(req, user, 'returned');
    save();
    return withEmployee(data(), req, ctx.today());
  }, { audit: false });
  route('POST', '/api/hris/requests/:id/cancel', 'hris:leave.approve', ({ params, body, user, campusId, ip, agent }) => {
    const req = findRequest(params.id, campusId);
    // As with approving: another approver handles your own request (withdraw a pending one under Leave & requests).
    if (user.employeeId && user.employeeId === req.employeeId) throw new HttpError(403, 'You cannot cancel your own request here. Another approver must do it.');
    const waiting = req.status === 'pending';
    const warning = waiting ? null : paidDays(req);
    cancel(data(), req, user, body.note);
    history(req, user, 'cancelled', body.note);
    auditMerf(req, user, 'cancelled', { ip, agent });
    toEmployee(req, user, 'cancelled');
    if (waiting) toApprovers(req, user, 'cancelled');
    save();
    return { ...withEmployee(data(), req, ctx.today()), warning };
  }, { audit: false });

  // ----- Employee self-service -----
  route('GET', '/api/hris/me/requests', 'hris', ({ user }) => {
    const emp = linkedEmployee(user);
    return sortRequests(data().requests.filter((r) => r.employeeId === emp.id).map((r) => withEmployee(data(), r, ctx.today())));
  });
  // Leave, remote work, or a MERF (kind 'merf': the day, its missing entries and a reason; server/hris-merf.js).
  const merfHelpers = (exceptId = null) => ({ today: ctx.today(), now: ctx.now(), finalizedOn, exceptId });
  route('POST', '/api/hris/me/requests', 'hris', ({ user, body, ip, agent }) => {
    const emp = linkedEmployee(user);
    if (emp.status !== 'Active') throw new HttpError(400, 'Inactive employees cannot file requests.');
    const upload = body.kind !== 'remote' && body.attachment ? parseCertificate(body.attachment) : null;
    let req;
    if (body.kind === 'merf') {
      const m = cleanMerf(data(), emp, body, merfHelpers());
      const at = stamp();
      req = {
        id: randomUUID(), no: nextNumber(data(), 'merf', { date: ctx.today() }), employeeId: emp.id, kind: 'merf', leaveTypeId: null,
        date: m.date, startDate: m.date, endDate: m.date, days: 0, entries: m.entries, missing: m.missing, reason: m.reason,
        status: 'pending', filedAt: at, submittedAt: at, filedBy: user.id, filedByName: user.name,
      };
      history(req, user, 'filed');
    } else req = buildRequest(data(), emp, user, body, upload, ctx.now());
    if (upload) req.attachment = certificates.save(body.attachment, user);
    data().requests.push(req);
    auditMerf(req, user, 'filed', { ip, agent, detail: req.attachment ? `Attachment: ${req.attachment.name}` : '' });
    toApprovers(req, user, 'filed');
    save();
    return withEmployee(data(), req, ctx.today());
  }, { audit: false });
  // A returned MERF, corrected (the entries, times and reason) and sent back for approval.
  route('POST', '/api/hris/me/requests/:id/resubmit', 'hris', ({ user, params, body, ip, agent }) => {
    const req = ownRequest(user, params.id);
    if (req.kind !== 'merf') throw new HttpError(400, 'Only a returned MERF can be resubmitted.');
    if (req.status !== 'returned') throw new HttpError(400, req.status === 'pending' ? 'This MERF is already waiting for approval.' : `This MERF is ${req.status}.`);
    const emp = linkedEmployee(user);
    const m = cleanMerf(data(), emp, { date: req.date, entries: body.entries, reason: body.reason }, merfHelpers(req.id));
    const at = stamp();
    // A new wait: the approvers are reminded and the HR managers told afresh if it waits again.
    // The return note stays in the history; the request no longer shows it as a decision.
    Object.assign(req, { entries: m.entries, missing: m.missing, reason: m.reason, status: 'pending', submittedAt: at, resubmittedAt: at, remindedAt: null, escalatedAt: null, decisionNote: '', decidedByName: '' });
    history(req, user, 'resubmitted');
    auditMerf(req, user, 'corrected and resubmitted', { ip, agent });
    toApprovers(req, user, 'resubmitted');
    save();
    return withEmployee(data(), req, ctx.today());
  }, { audit: false });
  route('POST', '/api/hris/me/requests/:id/cancel', 'hris', ({ user, params, ip, agent }) => {
    const req = ownRequest(user, params.id);
    const open = req.kind === 'merf' ? ['pending', 'returned'] : ['pending'];
    if (!open.includes(req.status)) throw new HttpError(400, req.kind === 'merf' ? 'Only a MERF waiting for approval or returned to you can be withdrawn.' : 'Only pending requests can be withdrawn. Ask HR to cancel an approved one.');
    const waiting = req.status === 'pending';
    cancel(data(), req, user);
    history(req, user, 'withdrawn');
    auditMerf(req, user, 'withdrawn by the employee', { ip, agent });
    if (waiting) toApprovers(req, user, 'withdrawn');
    save();
    return withEmployee(data(), req, ctx.today());
  }, { audit: false });
  const ownRequest = (user, id) => {
    const emp = linkedEmployee(user);
    const req = findRequest(id);
    if (req.employeeId !== emp.id) throw new HttpError(404, 'Request not found.');
    return req;
  };
  route('GET', '/api/hris/me/requests/:id/attachment', 'hris', ({ user, params }) => certificates.read(ownRequest(user, params.id).attachment));
  // Attach or replace the medical certificate on a pending leave request.
  route('PUT', '/api/hris/me/requests/:id/attachment', 'hris', ({ user, params, body }) => {
    const req = ownRequest(user, params.id);
    if (req.kind === 'remote') throw new HttpError(400, 'Files can only be attached to leave requests and MERFs.');
    if (!['pending', ...(req.kind === 'merf' ? ['returned'] : [])].includes(req.status)) throw new HttpError(400, 'The attachment can only be changed while the request is pending.');
    const old = req.attachment;
    req.attachment = certificates.save(body.attachment, user);
    certificates.remove(old);
    save();
    return withEmployee(data(), req);
  });
  route('GET', '/api/hris/me/leave-balances', 'hris', ({ user, query }) => {
    const emp = linkedEmployee(user);
    return leaveBalances(data(), emp.id, Number(query.year) || thisYear()).filter((b) => b.active && b.offered);
  });

  return { certificates, sweepReminders };
}

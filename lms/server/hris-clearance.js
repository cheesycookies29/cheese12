// Offboarding clearance in ATLAS People: HRIS request PL-060 ("Allow uploads of supporting documents such as the
// clearance"). The rules are in shared/clearance.js; the design is
// docs/council/2026-11-cbsua-requests/analysis/2026-12-02-hris-pl056-pl058-pl060.md.
//
//  - HR (employees.edit) starts a clearance from the employee record: the separation date and reason, and the
//    offices that must clear the person (the list in the settings; HR adds or drops one for this person).
//    One open clearance per employee. Nobody works on their own clearance.
//  - Each office: Cleared (who signed for it, the date) or Pending (a remark, e.g. an unliquidated cash advance).
//  - Files: the signed clearance (CS Form No. 7) and supporting documents, PDF or pictures, checked from their
//    content and stored privately (like leave certificates).
//  - Completed only when every office has cleared and at least one file is attached. Completing writes the
//    separation date on the employee record, and makes it Inactive once the date has come. While a clearance is
//    open, the record cannot be set to Inactive by Edit (server/hris.js). Cancelled with a reason when the
//    separation does not happen.
//  - Seen by HR at the campus (employees.view) and by the employee (their own, on My HR record).
import { randomUUID } from 'node:crypto';
import { HttpError, text } from './util.js';
import { t } from './validate.js';
import { campusName } from './campus.js';
import { accountOfEmployee, fmtDay } from './notifications.js';
import { parseCertificate } from './hris-leave.js';
import { CLEARANCE_STATUSES, CLEARANCE_LIMITS, mergeClearanceSettings, whatIsLeft, progressOf, clearanceStatusLabel } from '../shared/clearance.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const okDate = (d) => typeof d === 'string' && DATE_RE.test(d) && !Number.isNaN(Date.parse(d));
const rows = (data) => (data.clearances ||= []);
const fullName = (e) => (e ? `${e.lastName}, ${e.firstName}` : '(deleted employee)');
const plainName = (e) => (e ? `${e.firstName} ${e.lastName}` : 'An employee');

// The open clearance of an employee, or null (server/hris.js: no Inactive by Edit while one is open).
export const openClearanceOf = (data, employeeId) => rows(data).find((c) => c.employeeId === employeeId && c.status === 'open') || null;

// A completed clearance whose date of separation (the last day of service) has passed: the record becomes Inactive
// the day after, so the person still clocks in and is paid for that day (checked by the
// due-dates sweep four times a day, and whenever the clearances are looked at). Returns how many changed.
export function sweepSeparations(data, today, at = new Date().toISOString()) {
  let n = 0;
  for (const c of rows(data)) {
    if (c.status !== 'completed' || c.separationDate >= today) continue;
    const emp = (data.employees || []).find((e) => e.id === c.employeeId);
    if (!emp || emp.status !== 'Active' || emp.separationDate !== c.separationDate) continue;
    emp.status = 'Inactive';
    emp.updatedAt = at;
    c.history = [...(c.history || []), { action: 'record closed', at, by: null, byName: 'ATLAS', note: `The last day of service (${c.separationDate}) has passed: the employee record is now Inactive.` }].slice(-200);
    n += 1;
  }
  return n;
}

// ----- Tidying -----
export function forgetClearanceEmployees(data, gone, removeFile = () => {}) {
  for (const c of rows(data)) if (gone.has(c.employeeId)) for (const f of c.files || []) removeFile(f.id);
  data.clearances = rows(data).filter((c) => !gone.has(c.employeeId));
}
export function removeClearanceDemo(data, files = null) {
  for (const c of rows(data)) if (c.demo) for (const f of c.files || []) files?.remove(f.id);
  data.clearances = rows(data).filter((c) => !c.demo);
}
// A backup's clearances: only those of the right shape, for employees in it; one open per employee.
export function restoreClearances(data) {
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const okId = (x) => typeof x === 'string' && ID_RE.test(x);
  const okIso = (x) => typeof x === 'string' && ISO_RE.test(x);
  const str = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
  const by = (x) => (okId(x) ? x : null);
  const stamp = (s) => (isObj(s) && okIso(s.at) ? { at: s.at, by: by(s.by), byName: str(s.byName, 200) } : null);
  const employees = new Set((data.employees || []).map((e) => e.id));
  const seen = new Set();
  const open = new Set();
  data.clearances = (Array.isArray(data.clearances) ? data.clearances : []).filter((c) => isObj(c) && okId(c.id) && !seen.has(c.id) && employees.has(c.employeeId) && okDate(c.separationDate)
    && CLEARANCE_STATUSES.some(([k]) => k === c.status) && Array.isArray(c.offices) && seen.add(c.id))
    .map((c) => {
      const ids = new Set();
      // A second open clearance for one employee, or an open one without a valid office, is kept as Cancelled
      // (with its files), never dropped and never completable.
      const validOffices = c.offices.filter((o) => isObj(o) && okId(o.id) && typeof o.office === 'string' && o.office.trim()).length;
      const extra = c.status === 'open' && (open.has(c.employeeId) || !validOffices);
      if (c.status === 'open' && !extra) open.add(c.employeeId);
      return {
        id: c.id, employeeId: c.employeeId, separationDate: c.separationDate, reason: str(c.reason, CLEARANCE_LIMITS.reason), status: c.status,
        offices: c.offices.filter((o) => isObj(o) && okId(o.id) && typeof o.office === 'string' && o.office.trim() && !ids.has(o.id) && ids.add(o.id)).slice(0, CLEARANCE_LIMITS.offices).map((o) => ({
          id: o.id, office: str(o.office, CLEARANCE_LIMITS.office), status: o.status === 'cleared' ? 'cleared' : 'pending', signedBy: str(o.signedBy, CLEARANCE_LIMITS.name),
          date: okDate(o.date) ? o.date : '', remarks: str(o.remarks, CLEARANCE_LIMITS.remarks), recorded: stamp(o.recorded),
        })),
        files: (Array.isArray(c.files) ? c.files : []).filter((f) => isObj(f) && okId(f.id)).slice(0, CLEARANCE_LIMITS.files).map((f) => ({ id: f.id, name: str(f.name, 200) || 'file', type: str(f.type, 80), size: Number(f.size) || 0, label: str(f.label, 120), uploadedAt: okIso(f.uploadedAt) ? f.uploadedAt : null, uploadedBy: by(f.uploadedBy), uploadedByName: str(f.uploadedByName, 200) })),
        started: stamp(c.started), closed: extra ? null : stamp(c.closed), closeNote: extra ? 'Restored from a backup as cancelled: another clearance of this employee was open, or it had no office.' : str(c.closeNote, CLEARANCE_LIMITS.note),
        ...(extra ? { status: 'cancelled' } : {}),
        history: (Array.isArray(c.history) ? c.history : []).filter((h) => isObj(h) && typeof h.action === 'string' && okIso(h.at)).slice(-200).map((h) => ({ action: str(h.action, 60), at: h.at, by: by(h.by), byName: str(h.byName, 200), note: str(h.note, 500) })),
        ...(c.demo === true ? { demo: true } : {}),
      };
    });
  data.clearanceSettings = mergeClearanceSettings(data.clearanceSettings);
}

const FILE = t.obj({ name: t.str(300), data: t.str(8 * 1024 * 1024) });
const START_BODY = { separationDate: t.str(20), reason: t.str(300), offices: t.arr(t.str(300), 60), note: t.str(1000) };

export function registerClearanceRoutes(route, ctx) {
  const data = () => ctx.db.data;
  const save = () => ctx.db.save();
  const today = () => ctx.today();
  const iso = () => ctx.now().toISOString();
  const settings = () => mergeClearanceSettings(data().clearanceSettings);
  const employee = (id) => data().employees.find((e) => e.id === id) || null;
  const employeeAt = (campusId, id) => {
    const e = employee(id);
    if (!e || e.campusId !== campusId) fail('Employee not found at this campus.', 404);
    return e;
  };
  const clearanceAt = (campusId, id) => {
    const c = rows(data()).find((x) => x.id === id);
    if (!c || employee(c.employeeId)?.campusId !== campusId) fail('Clearance not found at this campus.', 404);
    return c;
  };
  const openAt = (campusId, id, user) => {
    const c = clearanceAt(campusId, id);
    notOwn(user, c.employeeId);
    if (c.status !== 'open') fail(`This clearance is ${clearanceStatusLabel(c.status).toLowerCase()}.`);
    return c;
  };
  const notOwn = (user, employeeId) => {
    if (user.role !== 'admin' && user.employeeId && user.employeeId === employeeId) fail('You cannot work on your own clearance. Another HR officer or an administrator must do it.', 403);
  };
  const stampOf = (user) => ({ at: iso(), by: user.id, byName: user.name });
  const history = (c, user, action, note = '') => {
    c.history = [...(c.history || []), { action, at: iso(), by: user?.id || null, byName: user?.name || 'ATLAS', note: String(note || '').slice(0, 500) }].slice(-200);
  };
  const target = (c) => ({ id: c.id, name: `Clearance · ${plainName(employee(c.employeeId))}` });
  const log = (user, action, c, { ip = '', agent = '', detail = '' } = {}) => ctx.audit?.({ kind: 'change', system: 'people', action: `Clearance: ${action}`, actor: user, target: target(c), ip, agent, detail: String(detail || '').slice(0, 400) });
  const tell = (employeeId, user, kind, title, body) => {
    const acct = accountOfEmployee(data(), employeeId);
    if (acct) ctx.notify?.([acct.id], { system: 'hris', kind: `clearance.${kind}`, title, body, link: '/hris/#/me/profile' }, { actorId: user.id });
  };
  const view = (c) => {
    const e = employee(c.employeeId);
    return {
      ...c, employeeName: fullName(e), employeeNo: e?.employeeNo || '', department: e?.department || '', position: e?.position || '', employeeStatus: e?.status || '',
      statusLabel: clearanceStatusLabel(c.status), progress: progressOf(c), left: c.status === 'open' ? whatIsLeft(c) : [],
    };
  };

  // ----- Cleaning -----
  function cleanStart(body, emp, existing = null) {
    const s = settings();
    const separationDate = text(body.separationDate ?? existing?.separationDate, 10);
    if (!okDate(separationDate)) fail('Pick the date of separation (the last day of service).');
    if (emp.hireDate && separationDate < emp.hireDate) fail(`The date of separation must be on or after the date hired (${fmtDay(emp.hireDate)}).`);
    if (separationDate > '2100-12-31') fail('Pick a valid date of separation.');
    const reason = text(body.reason ?? existing?.reason, CLEARANCE_LIMITS.reason);
    if (!reason || (!s.reasons.includes(reason) && reason !== existing?.reason)) fail(`Pick the reason: ${s.reasons.join(', ')}.`);
    return { separationDate, reason };
  }
  // The offices: names as given (each once). Offices kept keep their id and what was recorded.
  function cleanOffices(list, existing = []) {
    if (!Array.isArray(list)) fail('Pick the offices that must clear the employee.');
    const names = [...new Set(list.map((x) => text(x, CLEARANCE_LIMITS.office)).filter(Boolean))];
    if (!names.length) fail('Pick at least one office that must clear the employee.');
    if (names.length > CLEARANCE_LIMITS.offices) fail(`At most ${CLEARANCE_LIMITS.offices} offices.`);
    const dropped = existing.filter((o) => !names.includes(o.office));
    const cleared = dropped.find((o) => o.status === 'cleared');
    if (cleared) fail(`${cleared.office} has already cleared the employee, so it stays on the clearance.`);
    return names.map((office) => existing.find((o) => o.office === office) || { id: randomUUID(), office, status: 'pending', signedBy: '', date: '', remarks: '', recorded: null });
  }

  // ----- Files -----
  const fileOf = (c, fileId) => (c.files || []).find((f) => f.id === fileId) || fail('File not found.', 404);
  const readFile = (f) => {
    const { bytes } = ctx.files.read(f.id);
    return { name: f.name, type: f.type, size: f.size, data: bytes.toString('base64') };
  };

  // ----- Settings -----
  route('GET', '/api/hris/clearance-settings', 'hris', () => settings());
  route('PUT', '/api/hris/clearance-settings', 'hris:hris.settings', ({ body }) => {
    const next = settings();
    for (const [k, what, max, len] of [['offices', 'office', CLEARANCE_LIMITS.offices, CLEARANCE_LIMITS.office], ['reasons', 'reason for separation', CLEARANCE_LIMITS.reasons, CLEARANCE_LIMITS.reason]]) {
      if (body[k] == null) continue;
      const list = [...new Set(body[k].map((x) => text(x, len)).filter(Boolean))];
      if (!list.length) fail(`Keep at least one ${what}.`);
      if (list.length > max) fail(`At most ${max} in the list of ${what}s.`);
      next[k] = list;
    }
    data().clearanceSettings = next;
    save();
    return next;
  }, { body: { offices: t.arr(t.str(300), 60), reasons: t.arr(t.str(300), 60) } });

  // ----- HR -----
  const settle = () => {
    if (sweepSeparations(data(), today(), iso())) save();
  };
  route('GET', '/api/hris/clearances', 'hris:employees.view', ({ query, campusId }) => {
    settle();
    const all = rows(data()).filter((c) => employee(c.employeeId)?.campusId === campusId);
    const status = CLEARANCE_STATUSES.some(([k]) => k === query.status) ? query.status : '';
    return {
      rows: all.filter((c) => !status || c.status === status).sort((a, b) => (b.status === 'open') - (a.status === 'open') || b.separationDate.localeCompare(a.separationDate)).map(view),
      counts: Object.fromEntries(CLEARANCE_STATUSES.map(([k]) => [k, all.filter((c) => c.status === k).length])), campusName: campusName(data(), campusId), today: today(), settings: settings(),
    };
  });
  route('GET', '/api/hris/employees/:id/clearance', 'hris:employees.view', ({ params, campusId }) => {
    settle();
    const emp = employeeAt(campusId, params.id);
    const mine = rows(data()).filter((c) => c.employeeId === emp.id).sort((a, b) => (b.status === 'open') - (a.status === 'open') || String(b.started?.at || '').localeCompare(String(a.started?.at || '')));
    return { clearances: mine.map(view), settings: settings(), today: today(), employeeStatus: emp.status, separationDate: emp.separationDate || '' };
  });
  route('POST', '/api/hris/employees/:id/clearance', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const emp = employeeAt(campusId, params.id);
    notOwn(user, emp.id);
    if (openClearanceOf(data(), emp.id)) fail(`${plainName(emp)} already has an open clearance.`);
    const fields = cleanStart(body, emp);
    const offices = cleanOffices(body.offices ?? settings().offices);
    const c = { id: randomUUID(), employeeId: emp.id, ...fields, status: 'open', offices, files: [], started: stampOf(user), closed: null, closeNote: '', history: [] };
    history(c, user, 'started', `${fields.reason} · separation on ${fmtDay(fields.separationDate)} · ${offices.length === 1 ? '1 office' : `${offices.length} offices`}`);
    rows(data()).push(c);
    log(user, 'started a clearance', c, { ip, agent, detail: `${fields.reason} · ${fields.separationDate} · Offices: ${offices.map((o) => o.office).join(', ')}` });
    tell(emp.id, user, 'started', 'HR started your clearance', `${fields.reason} · Separation on ${fmtDay(fields.separationDate)} · ${offices.length === 1 ? '1 office' : `${offices.length} offices`} to clear you · My HR record shows which are left`);
    save();
    return view(c);
  }, { audit: false, body: START_BODY });
  route('PUT', '/api/hris/clearances/:id', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const c = openAt(campusId, params.id, user);
    const emp = employee(c.employeeId);
    const fields = cleanStart(body, emp, c);
    const offices = body.offices ? cleanOffices(body.offices, c.offices) : c.offices;
    const added = offices.filter((o) => !c.offices.includes(o)).map((o) => o.office);
    const dropped = c.offices.filter((o) => !offices.includes(o)).map((o) => o.office);
    const changes = [
      fields.separationDate !== c.separationDate ? `separation ${fmtDay(c.separationDate)} → ${fmtDay(fields.separationDate)}` : '',
      fields.reason !== c.reason ? `reason ${c.reason} → ${fields.reason}` : '',
      added.length ? `added ${added.join(', ')}` : '', dropped.length ? `dropped ${dropped.join(', ')}` : '',
    ].filter(Boolean);
    if (!changes.length) return view(c);
    Object.assign(c, fields, { offices });
    history(c, user, 'changed', changes.join(' · '));
    log(user, 'changed a clearance', c, { ip, agent, detail: changes.join(' · ') });
    save();
    return view(c);
  }, { audit: false, body: START_BODY });
  route('POST', '/api/hris/clearances/:id/offices/:officeId', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const c = openAt(campusId, params.id, user);
    const o = c.offices.find((x) => x.id === params.officeId) || fail('Office not found on this clearance.', 404);
    const status = body.status === 'cleared' ? 'cleared' : body.status === 'pending' ? 'pending' : fail('Say whether the office cleared the employee.');
    const remarks = text(body.remarks, CLEARANCE_LIMITS.remarks);
    if (status === 'cleared') {
      const signedBy = text(body.signedBy, CLEARANCE_LIMITS.name);
      if (!signedBy) fail(`Who signed for ${o.office}? Write the name as signed on the clearance.`);
      const date = text(body.date, 10);
      if (!okDate(date)) fail('Pick the date the office signed.');
      if (date > today()) fail('The date signed cannot be in the future.');
      const emp = employee(c.employeeId);
      if (emp?.hireDate && date < emp.hireDate) fail(`The date signed cannot be before the date hired (${fmtDay(emp.hireDate)}).`);
      Object.assign(o, { status, signedBy, date, remarks, recorded: stampOf(user) });
      history(c, user, 'office cleared', `${o.office} · ${signedBy} · ${fmtDay(date)}${remarks ? ` · ${remarks}` : ''}`);
      log(user, 'an office cleared the employee', c, { ip, agent, detail: `${o.office} · signed by ${signedBy} on ${date}` });
    } else {
      if (o.status === 'cleared' && !remarks) fail(`Say why ${o.office} is pending again (e.g. "Signed by mistake").`);
      const was = o.status;
      Object.assign(o, { status, signedBy: '', date: '', remarks, recorded: stampOf(user) });
      history(c, user, was === 'cleared' ? 'office pending again' : 'office remark', `${o.office}${remarks ? ` · ${remarks}` : ''}`);
      log(user, was === 'cleared' ? 'set an office back to pending' : 'wrote an office remark', c, { ip, agent, detail: `${o.office}${remarks ? ` · ${remarks}` : ''}` });
    }
    save();
    return view(c);
  }, { audit: false, body: { status: t.str(20), signedBy: t.str(400), date: t.str(20), remarks: t.str(1000) } });
  route('POST', '/api/hris/clearances/:id/files', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const c = openAt(campusId, params.id, user);
    if ((c.files || []).length >= CLEARANCE_LIMITS.files) fail(`At most ${CLEARANCE_LIMITS.files} files on a clearance.`);
    if (!body.file) fail('Choose the file to attach.');
    const meta = ctx.files.save(parseCertificate(body.file), { owner: user });
    meta.private = true;
    meta.purpose = 'clearance';
    const f = { id: meta.id, name: meta.name, type: meta.mime, size: meta.size, label: text(body.label, 120) || 'Supporting document', uploadedAt: meta.createdAt, uploadedBy: user.id, uploadedByName: user.name };
    c.files = [...(c.files || []), f];
    history(c, user, 'file attached', `${f.label}: ${f.name}`);
    log(user, 'attached a file', c, { ip, agent, detail: `${f.label}: ${f.name}` });
    save();
    return view(c);
  }, { audit: false, body: { file: FILE, label: t.str(300) } });
  route('DELETE', '/api/hris/clearances/:id/files/:fileId', 'hris:employees.edit', ({ params, user, campusId, ip, agent }) => {
    const c = openAt(campusId, params.id, user);
    const f = fileOf(c, params.fileId);
    ctx.files.remove(f.id);
    c.files = c.files.filter((x) => x.id !== f.id);
    history(c, user, 'file removed', `${f.label}: ${f.name}`);
    log(user, 'removed a file', c, { ip, agent, detail: `${f.label}: ${f.name}` });
    save();
    return view(c);
  }, { audit: false });
  route('GET', '/api/hris/clearances/:id/files/:fileId', 'hris:employees.view', ({ params, campusId }) => readFile(fileOf(clearanceAt(campusId, params.id), params.fileId)));
  route('POST', '/api/hris/clearances/:id/complete', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const c = openAt(campusId, params.id, user);
    const left = whatIsLeft(c);
    if (left.length) fail(`The clearance cannot be completed yet: ${left.join('; ')}.`);
    const emp = employee(c.employeeId);
    const note = text(body.note, CLEARANCE_LIMITS.note);
    Object.assign(c, { status: 'completed', closed: stampOf(user), closeNote: note });
    // The employee record: the separation date, and Inactive once that day has passed.
    const was = `${emp.status}${emp.separationDate ? `, separated ${emp.separationDate}` : ''}`;
    emp.separationDate = c.separationDate;
    if (c.separationDate < today()) emp.status = 'Inactive';
    emp.updatedAt = iso();
    history(c, user, 'completed', `${note ? `${note} · ` : ''}The record: separated on ${fmtDay(c.separationDate)}${emp.status === 'Inactive' ? ', Inactive' : ' (Active up to that day; ATLAS makes it Inactive the day after)'}`);
    log(user, 'completed a clearance', c, { ip, agent, detail: `${c.reason} · ${c.separationDate} · record was ${was}, now ${emp.status}${note ? ` · ${note}` : ''}` });
    tell(emp.id, user, 'completed', 'Your clearance is complete', `Every office has cleared you · Separation on ${fmtDay(c.separationDate)}`);
    save();
    return view(c);
  }, { audit: false, body: { note: t.str(1000) } });
  route('POST', '/api/hris/clearances/:id/cancel', 'hris:employees.edit', ({ params, body, user, campusId, ip, agent }) => {
    const c = openAt(campusId, params.id, user);
    const note = text(body.note, CLEARANCE_LIMITS.note);
    if (!note) fail('Say why the clearance is cancelled (e.g. "The resignation was withdrawn").');
    Object.assign(c, { status: 'cancelled', closed: stampOf(user), closeNote: note });
    history(c, user, 'cancelled', note);
    log(user, 'cancelled a clearance', c, { ip, agent, detail: note });
    tell(c.employeeId, user, 'cancelled', 'HR cancelled your clearance', `Reason: ${note}`);
    save();
    return view(c);
  }, { audit: false, body: { note: t.str(1000) } });

  // ----- The employee: my clearance (My HR record) -----
  route('GET', '/api/hris/me/clearance', 'hris', ({ user }) => {
    const emp = user.employeeId && employee(user.employeeId);
    if (!emp) return { clearance: null };
    const c = openClearanceOf(data(), emp.id) || rows(data()).filter((x) => x.employeeId === emp.id && x.status === 'completed').sort((a, b) => String(b.closed?.at || '').localeCompare(String(a.closed?.at || '')))[0];
    if (!c) return { clearance: null };
    const { history: _h, started, closed, ...rest } = view(c);
    return { clearance: { ...rest, startedAt: started?.at || null, closedAt: closed?.at || null, offices: c.offices.map(({ recorded, ...o }) => o), files: c.files.map(({ uploadedBy, ...f }) => f) } };
  });
  route('GET', '/api/hris/me/clearance/:id/files/:fileId', 'hris', ({ user, params }) => {
    const c = rows(data()).find((x) => x.id === params.id && user.employeeId && x.employeeId === user.employeeId && x.status !== 'cancelled') || fail('Clearance not found.', 404);
    return readFile(fileOf(c, params.fileId));
  });
}

// ----- The demo school: one open clearance (a resignation, some offices cleared) at Main Campus -----
export function addClearanceDemo(data, today, { files = null, demoPdf = null } = {}) {
  removeClearanceDemo(data, files);
  const e = data.employees.find((x) => x.demo && x.firstName === 'Paulo' && x.lastName === 'Sison') || data.employees.find((x) => x.demo && x.status === 'Active' && x.firstName !== 'Maria');
  if (!e) return;
  const hrUser = data.users.find((u) => u.demo && u.username === 'hr.demo');
  const hrName = hrUser?.name || 'HR';
  const addDays = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const at = (d) => new Date(`${d}T10:00:00`).toISOString();
  const by = (d) => ({ at: at(d), by: hrUser?.id || null, byName: hrName });
  const s = mergeClearanceSettings(data.clearanceSettings);
  const signed = { 'Immediate supervisor or head of office': ['Dean, College of Education', -6], Library: ['Chief Librarian', -5], Records: ['Records Officer', -5], ICT: ['ICT Office head', -4] };
  const offices = s.offices.map((office) => {
    const sign = signed[office];
    return sign
      ? { id: randomUUID(), office, status: 'cleared', signedBy: sign[0], date: addDays(sign[1]), remarks: '', recorded: by(addDays(sign[1])) }
      : { id: randomUUID(), office, status: 'pending', signedBy: '', date: '', remarks: office === 'Accounting' ? 'Unliquidated cash advance for the e-learning conference' : '', recorded: office === 'Accounting' ? by(addDays(-3)) : null };
  });
  rows(data).push({
    id: randomUUID(), demo: true, employeeId: e.id, separationDate: addDays(14), reason: s.reasons.includes('Resignation') ? 'Resignation' : s.reasons[0], status: 'open', offices, files: [],
    started: by(addDays(-8)), closed: null, closeNote: '',
    history: [{ action: 'started', at: at(addDays(-8)), by: hrUser?.id || null, byName: hrName, note: `Resignation · ${offices.length} offices` }],
  });

  // Completed: Rosalinda Pascual, who retired on 30 June (her record is Inactive), every office cleared and
  // the signed clearance (CS Form No. 7) attached.
  const retiree = data.employees.find((x) => x.demo && x.firstName === 'Rosalinda' && x.lastName === 'Pascual' && x.separationDate);
  if (retiree) {
    const sep = retiree.separationDate;
    const day = (n) => new Date(Date.parse(`${sep}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    const SIGNERS = { 'Immediate supervisor or head of office': 'Chief Accountant', Accounting: 'Chief Accountant', Cashier: 'Cashier III', 'Supply and property': 'Supply Officer III', Library: 'College Librarian', Records: 'Records Officer', ICT: 'ICT Office head', 'Human Resources': 'HR Management Officer' };
    const done = s.offices.map((office, i) => ({ id: randomUUID(), office, status: 'cleared', signedBy: SIGNERS[office] || `Head, ${office}`, date: day(-12 + i), remarks: office === 'Supply and property' ? 'Returned the office laptop and filing cabinet keys (PAR 2019-0112).' : '', recorded: by(day(-12 + i)) }));
    const fileList = [];
    if (files && demoPdf) {
      const meta = files.save({ name: 'CS-Form-7-Clearance-Pascual.pdf', type: 'application/pdf', data: demoPdf('CLEARANCE (CS Form No. 7)', [`Name: ${retiree.firstName} ${retiree.lastName}`, `Position: ${retiree.position}`, 'Purpose: compulsory retirement', 'Cleared by every office (demo document)']).toString('base64') }, { owner: { id: hrUser?.id || 'demo' } });
      Object.assign(meta, { private: true, purpose: 'clearance', demo: true });
      fileList.push({ id: meta.id, name: meta.name, type: meta.mime, size: meta.size, label: 'Signed clearance (CS Form No. 7)', uploadedAt: at(day(-1)), uploadedBy: hrUser?.id || null, uploadedByName: hrName });
    }
    const closed = by(day(-1));
    rows(data).push({
      id: randomUUID(), demo: true, employeeId: retiree.id, separationDate: sep, reason: s.reasons.includes('Compulsory retirement') ? 'Compulsory retirement' : s.reasons[0], status: fileList.length ? 'completed' : 'open', offices: done, files: fileList,
      started: by(day(-45)), closed: fileList.length ? closed : null, closeNote: fileList.length ? 'Retirement papers sent to GSIS.' : '',
      history: [
        { action: 'started', at: at(day(-45)), by: hrUser?.id || null, byName: hrName, note: `Compulsory retirement · ${done.length} offices` },
        ...(fileList.length ? [{ action: 'file attached', at: at(day(-1)), by: hrUser?.id || null, byName: hrName, note: `Signed clearance (CS Form No. 7): ${fileList[0].name}` }, { action: 'completed', at: closed.at, by: hrUser?.id || null, byName: hrName, note: `Retirement papers sent to GSIS. · The record: separated on ${sep}, Inactive` }] : []),
      ],
    });
  }

  // Cancelled: Josephine Cabrera's resignation, withdrawn after two offices had cleared her.
  const stayed = data.employees.find((x) => x.demo && x.firstName === 'Josephine' && x.lastName === 'Cabrera' && x.status === 'Active');
  if (stayed) {
    const offices2 = s.offices.map((office) => (office === 'Library' || office === 'Records'
      ? { id: randomUUID(), office, status: 'cleared', signedBy: office === 'Library' ? 'College Librarian' : 'Records Officer', date: addDays(-52), remarks: '', recorded: by(addDays(-52)) }
      : { id: randomUUID(), office, status: 'pending', signedBy: '', date: '', remarks: '', recorded: null }));
    const note = 'The resignation was withdrawn: she accepted the college\'s offer of a full teaching load.';
    rows(data).push({
      id: randomUUID(), demo: true, employeeId: stayed.id, separationDate: addDays(-30), reason: s.reasons.includes('Resignation') ? 'Resignation' : s.reasons[0], status: 'cancelled', offices: offices2, files: [],
      started: by(addDays(-60)), closed: by(addDays(-45)), closeNote: note,
      history: [
        { action: 'started', at: at(addDays(-60)), by: hrUser?.id || null, byName: hrName, note: `Resignation · ${offices2.length} offices` },
        { action: 'cancelled', at: at(addDays(-45)), by: hrUser?.id || null, byName: hrName, note },
      ],
    });
  }
}

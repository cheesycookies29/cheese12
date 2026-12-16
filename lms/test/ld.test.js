// Learning and development in ATLAS People (HRIS requests PL-054 and PL-055; server/hris-ld.js, shared/ld.js):
// trainings, the yearly IDP, training applications that cite an IDP item (with "Training needs an IDP
// item" on: an item of the employee's APPROVED IDP for the year the training starts, checked on applying
// and again on approving), slots (approved + attended + completed ≤ slots), attendance and completion
// (hours default to the training's; an optional certificate checked by its content), the training
// records and the hours report (verified records only, in the year the training started), who sees and
// does what, the bell, the Settings center, backups, deletion and the demo school.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { hoursByEmployee, slotsTaken, itemDoneBy, mergeLdSettings, reportCsv, roundHours, spanDays, maxHoursFor } from '../shared/ld.js';
import { restoreLd } from '../server/hris-ld.js';

const PW = 'password123';
const DAY = 86400000;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n').toString('base64');

// 1 December 2026, a Tuesday, 10:00.
async function school({ at = '2026-12-01T10:00:00' } = {}) {
  let now = Date.parse(at);
  const env = setup({ clock: () => new Date(now), options: { rateLimits: 'off' } });
  const clock = { days: (n) => (now += n * DAY), set: (local) => (now = Date.parse(local)) };
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const other = await admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const employee = (extra = {}) => admin.post('/api/hris/employees', { firstName: 'Nora', lastName: 'Staff', gender: 'Female', hireDate: '2025-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar', ...extra });
  const account = async (emp, role, username) => {
    await admin.post(`/api/hris/employees/${emp.id}/account`, { role, username, password: PW, mustChangePassword: false });
    return signIn(username);
  };
  const hrEmp = await employee({ firstName: 'Hana', lastName: 'Reyes', position: 'HRMO III', department: 'Human Resources' });
  const hr = await account(hrEmp, 'hr', 'hana');
  const noraEmp = await employee();
  const nora = await account(noraEmp, 'staff', 'nora');
  const benEmp = await employee({ firstName: 'Ben', lastName: 'Cruz', department: 'Library' });
  const ben = await account(benEmp, 'staff', 'ben');
  const nilsEmp = await employee({ firstName: 'Nils', lastName: 'North' });
  await admin.post(`/api/hris/employees/${nilsEmp.id}/account`, { role: 'hr', username: 'nils', password: PW, mustChangePassword: false });
  await admin.put(`/api/hris/employees/${nilsEmp.id}`, { campusId: other.id });
  const nils = await signIn('nils');
  const data = env.db.data;
  const user = (username) => data.users.find((u) => u.username === username);
  const bell = (username, kind = null) => data.notifications.filter((n) => n.userId === user(username).id && (!kind || n.kind === kind));
  const training = (extra = {}) => hr.post('/api/hris/ld/trainings', { title: 'Records management', type: 'Foundation', provider: 'HR office', startDate: '2026-12-10', endDate: '2026-12-11', hours: 16, slots: 2, ...extra });
  const items = [{ competency: 'Records management', objective: 'Keep records well', activity: 'A training on records', targetDate: '2026-12-31' }, { competency: 'Customer service', activity: 'Coaching' }];
  // An employee's IDP for a year, written, submitted and (unless told otherwise) approved by HR.
  const idp = async (c, year = 2026, { approve = true } = {}) => {
    let i = await c.put(`/api/hris/me/ld/idps/${year}`, { items });
    i = await c.post(`/api/hris/me/ld/idps/${year}/submit`);
    if (approve) i = await hr.post(`/api/hris/ld/idps/${i.id}/approve`, { note: 'Good plan.' });
    return i;
  };
  const apply = (c, body) => c.post('/api/hris/me/ld/applications', { reason: 'It serves my work.', ...body });
  const trail = (re) => env.api.audit.entries().filter((e) => re.test(e.action));
  return { env, clock, admin, other, hr, nora, ben, nils, hrEmp, noraEmp, benEmp, data, user, bell, training, idp, apply, trail, signIn, items };
}

test('trainings: HR records, validates and changes them at its campus; lowering the slots below those taken is refused', async () => {
  const s = await school();
  await assert.rejects(s.training({ title: '' }), /Give the title/);
  await assert.rejects(s.training({ type: 'Fun' }), /Pick the type: Managerial, Supervisory, Technical, Foundation, Other/);
  await assert.rejects(s.training({ provider: ' ' }), /Say who conducts or sponsors/);
  await assert.rejects(s.training({ endDate: '2026-12-09' }), /end date must be on or after the start date/);
  await assert.rejects(s.training({ hours: 0 }), /Hours: give the number of hours/);
  await assert.rejects(s.training({ slots: 0 }), /Slots: the number of places, a whole number from 1/);
  await assert.rejects(s.training({ slots: 2.5 }), /Slots/);
  await assert.rejects(s.training({ cost: -1 }), /Cost per participant/);
  await assert.rejects(s.training({ status: 'done' }), /A new training is Open/);
  await assert.rejects(s.training({ hours: 'many' }), /hours must be a number/); // server/validate.js
  const x = await s.training({ cost: 1500.5, mode: 'online' });
  assert.deepEqual([x.status, x.slots, x.taken, x.free, x.cost, x.modeLabel, x.year], ['open', 2, 0, 2, 1500.5, 'Online', 2026]);
  assert.equal(s.trail(/^L&D: recorded a training$/).length, 1);
  // Another campus's HR does not see it, and cannot change it.
  assert.equal((await s.nils.get('/api/hris/ld/trainings')).trainings.length, 0);
  await assert.rejects(s.nils.put(`/api/hris/ld/trainings/${x.id}`, { title: 'Mine now' }), (e) => e.status === 404);
  await assert.rejects(s.nils.del(`/api/hris/ld/trainings/${x.id}`), (e) => e.status === 404);
  // Staff without hris.ld reach none of HR's routes.
  for (const [m, p] of [['get', '/api/hris/ld/trainings'], ['get', '/api/hris/ld/applications'], ['get', '/api/hris/ld/idps'], ['get', '/api/hris/ld/report'], ['get', '/api/hris/ld/records'], ['put', '/api/hris/ld/settings']]) {
    await assert.rejects(s.nora[m](p, {}), (e) => e.status === 403, `${m} ${p}`);
  }
  // Removed while nobody applied; with an application it is cancelled instead.
  const y = await s.training({ title: 'Spare' });
  await s.hr.del(`/api/hris/ld/trainings/${y.id}`);
  assert.equal(s.data.ldTrainings.length, 1);
  await s.idp(s.nora);
  await s.apply(s.nora, { trainingId: x.id, idpItemId: s.data.ldIdps[0].items[0].id });
  await assert.rejects(s.hr.del(`/api/hris/ld/trainings/${x.id}`), /1 application was made for this training: set it to Cancelled instead/);
});

test('the IDP: the employee writes and submits it; HR approves or returns it; nobody else sees it', async () => {
  const s = await school();
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2030', { items: s.items }), /last year, this year or next year \(2025 to 2027\)/);
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items: [{ competency: '', activity: 'x' }] }), /Item 1: say which competency/);
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items: [{ competency: 'x', activity: '' }] }), /Item 1: say which development activity/);
  await assert.rejects(s.nora.post('/api/hris/me/ld/idps/2026/submit'), /Write your IDP for 2026 first/);
  await s.nora.put('/api/hris/me/ld/idps/2026', { items: [] });
  await assert.rejects(s.nora.post('/api/hris/me/ld/idps/2026/submit'), /Add at least one item/);
  let i = await s.nora.put('/api/hris/me/ld/idps/2026', { items: s.items });
  assert.deepEqual([i.status, i.items.length, i.year], ['draft', 2, 2026]);
  // Item ids stay when it is saved again.
  const ids = i.items.map((x) => x.id);
  i = await s.nora.put('/api/hris/me/ld/idps/2026', { items: i.items.map((x) => ({ ...x, objective: 'Changed' })) });
  assert.deepEqual(i.items.map((x) => x.id), ids);
  i = await s.nora.post('/api/hris/me/ld/idps/2026/submit');
  assert.equal(i.status, 'submitted');
  assert.equal(s.bell('hana', 'ld.idp.submitted').length, 1);
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items: s.items }), /is with HR/);
  // HR at another campus does not find it; Ben does not see it; staff cannot approve.
  await assert.rejects(s.nils.post(`/api/hris/ld/idps/${i.id}/approve`, {}), (e) => e.status === 404);
  assert.equal((await s.nils.get('/api/hris/ld/idps?year=2026')).length, 0);
  assert.deepEqual(await s.ben.get('/api/hris/me/ld/idps'), []);
  await assert.rejects(s.ben.post(`/api/hris/ld/idps/${i.id}/approve`, {}), (e) => e.status === 403);
  // Return needs a note; the employee changes it and submits again; HR approves.
  await assert.rejects(s.hr.post(`/api/hris/ld/idps/${i.id}/return`, { note: '' }), /Say what the employee should change/);
  i = await s.hr.post(`/api/hris/ld/idps/${i.id}/return`, { note: 'Add target dates.' });
  assert.deepEqual([i.status, i.decisionNote], ['returned', 'Add target dates.']);
  assert.match(s.bell('nora', 'ld.idp.returned')[0].title, /Hana Reyes returned your IDP for 2026/);
  await s.nora.put('/api/hris/me/ld/idps/2026', { items: s.items });
  await s.nora.post('/api/hris/me/ld/idps/2026/submit');
  i = await s.hr.post(`/api/hris/ld/idps/${i.id}/approve`, {});
  assert.equal(i.status, 'approved');
  assert.equal(s.bell('nora', 'ld.idp.approved').length, 1);
  await assert.rejects(s.hr.post(`/api/hris/ld/idps/${i.id}/approve`, {}), /only a submitted IDP is approved/);
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items: s.items }), /is approved\. Ask HR to return it/);
  // HR's own IDP is decided by another officer or an administrator.
  const own = await s.idp(s.hr, 2026, { approve: false });
  await assert.rejects(s.hr.post(`/api/hris/ld/idps/${own.id}/approve`, {}), (e) => e.status === 403 && /your own record/.test(e.message));
  assert.equal((await s.admin.post(`/api/hris/ld/idps/${own.id}/approve`, {})).status, 'approved');
});

test('PL-054: with "Training needs an IDP item" on, an application cites an item of the APPROVED IDP for the year the training starts', async () => {
  const s = await school();
  const dec = await s.training();
  const jan = await s.training({ title: 'Year-end retreat', startDate: '2026-12-30', endDate: '2027-01-02', hours: 24, slots: 10 });
  assert.equal(mergeLdSettings({}).requireIdp, true);
  // No IDP at all.
  await assert.rejects(s.apply(s.nora, { trainingId: dec.id }), /Training needs an IDP item, and your IDP for 2026 is not approved yet/);
  // A submitted IDP is not enough, even when its item is cited.
  const sub = await s.idp(s.nora, 2026, { approve: false });
  await assert.rejects(s.apply(s.nora, { trainingId: dec.id, idpItemId: sub.items[0].id }), /Your IDP for 2026 is submitted, not approved/);
  const i26 = await s.hr.post(`/api/hris/ld/idps/${sub.id}/approve`, {});
  // Approved, but nothing cited.
  await assert.rejects(s.apply(s.nora, { trainingId: dec.id }), /Training needs an IDP item: cite the item of your approved IDP for 2026/);
  // Someone else's item.
  const ben26 = await s.idp(s.ben);
  await assert.rejects(s.apply(s.nora, { trainingId: dec.id, idpItemId: ben26.items[0].id }), /That IDP item is not in your IDP/);
  // A training that starts in 2026 and ends in 2027 is in 2026; a 2027 item would be the wrong year.
  const i27 = await s.idp(s.nora, 2027);
  await assert.rejects(s.apply(s.nora, { trainingId: dec.id, idpItemId: i27.items[0].id }), /The training starts in 2026: cite an item of your IDP for 2026, not 2027/);
  const a = await s.apply(s.nora, { trainingId: jan.id, idpItemId: i26.items[1].id });
  assert.equal(a.idpId, i26.id);
  // An outside training starting in 2027 cites the 2027 IDP.
  const outside = { title: 'National conference', type: 'Technical', provider: 'A society', startDate: '2027-01-20', endDate: '2027-01-21', hours: 16, cost: 4500 };
  await assert.rejects(s.apply(s.nora, { outside, idpItemId: i26.items[0].id }), /starts in 2027: cite an item of your IDP for 2027, not 2026/);
  const o = await s.apply(s.nora, { outside, idpItemId: i27.items[0].id });
  assert.deepEqual([o.trainingId, o.training.outside, o.training.cost, o.status], [null, true, 4500, 'pending']);
  await assert.rejects(s.apply(s.nora, { outside: { ...outside, hours: 0 }, idpItemId: i27.items[0].id }), /Hours: give the number/);
  await assert.rejects(s.apply(s.nora, { trainingId: jan.id, idpItemId: i26.items[1].id }), /You already applied for Year-end retreat \(LD2026-0001, pending\)/);
  await assert.rejects(s.apply(s.nora, { trainingId: dec.id, idpItemId: i26.items[0].id, reason: ' ' }), /Say why you want to attend/);
  // A training that has started, or is not open, takes no applications.
  const past = await s.training({ title: 'Started', startDate: '2026-11-30', endDate: '2026-12-02' });
  await assert.rejects(s.apply(s.nora, { trainingId: past.id, idpItemId: i26.items[0].id }), /started on Nov 30, 2026/);
  const closed = await s.training({ title: 'Closed one', status: 'closed' });
  await assert.rejects(s.apply(s.nora, { trainingId: closed.id, idpItemId: i26.items[0].id }), /is closed: it takes no applications/);
  // Another campus's training is not found from here.
  const north = await s.nils.post('/api/hris/ld/trainings', { title: 'North only', type: 'Technical', provider: 'X', startDate: '2026-12-10', endDate: '2026-12-10', hours: 8, slots: 5 });
  await assert.rejects(s.apply(s.nora, { trainingId: north.id, idpItemId: i26.items[0].id }), (e) => e.status === 404);
  // Re-checked on approval: HR returned the IDP since.
  const b = await s.apply(s.nora, { trainingId: dec.id, idpItemId: i26.items[0].id });
  await s.hr.post(`/api/hris/ld/idps/${i26.id}/return`, { note: 'Redo it.' });
  const pending = (await s.hr.get('/api/hris/ld/applications?status=pending')).find((x) => x.id === b.id);
  assert.match(pending.idpProblem, /Nora's IDP for 2026 is returned, not approved/);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${b.id}/approve`, {}), /Nora's IDP for 2026 is returned, not approved/);
  // An item an application cites stays in the IDP.
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items: [s.items[1]] }), /"Records management" is cited by a training application, so it stays/);
  await s.nora.post('/api/hris/me/ld/idps/2026/submit');
  await s.hr.post(`/api/hris/ld/idps/${i26.id}/approve`, {});
  assert.equal((await s.hr.post(`/api/hris/ld/applications/${b.id}/approve`, {})).status, 'approved');
  // Off: citing is optional; an item cited must still be of an approved IDP.
  await s.hr.put('/api/hris/ld/settings', { requireIdp: false });
  assert.equal((await s.ben.get('/api/hris/ld/settings')).requireIdp, false);
  const free = await s.training({ title: 'Free for all', slots: 5 });
  const c = await s.apply(s.ben, { trainingId: free.id });
  assert.deepEqual([c.idpId, c.idpItemId, c.status], [null, null, 'pending']);
  const mark = await s.admin.post('/api/hris/employees', { firstName: 'Mark', lastName: 'New', gender: 'Male', hireDate: '2025-01-06', payType: 'monthly', rate: 26100 });
  await s.admin.post(`/api/hris/employees/${mark.id}/account`, { role: 'staff', username: 'mark', password: PW, mustChangePassword: false });
  const markC = await s.signIn('mark');
  const draft = await markC.put('/api/hris/me/ld/idps/2026', { items: s.items });
  await assert.rejects(s.apply(markC, { trainingId: free.id, idpItemId: draft.items[0].id }), /is draft, not approved/);
  assert.equal((await s.hr.post(`/api/hris/ld/applications/${c.id}/approve`, {})).status, 'approved');
});

test('slots: approved + attended + completed never exceed them; did-not-attend frees a place; HR decides, returns and disapproves', async () => {
  const s = await school();
  const x = await s.training({ slots: 2 });
  const emps = [];
  for (const [first, u] of [['Ann', 'annlee'], ['Bo', 'bolee'], ['Cy', 'cylee']]) {
    const e = await s.admin.post('/api/hris/employees', { firstName: first, lastName: 'Lee', gender: 'Female', hireDate: '2025-01-06', payType: 'monthly', rate: 26100 });
    await s.admin.post(`/api/hris/employees/${e.id}/account`, { role: 'staff', username: u, password: PW, mustChangePassword: false });
    const c = await s.signIn(u);
    const i = await s.idp(c);
    emps.push({ c, app: await s.apply(c, { trainingId: x.id, idpItemId: i.items[0].id }) });
  }
  assert.match(s.bell('hana', 'ld.filed')[0].title, /Ann Lee applied for Records management/);
  assert.equal((await s.hr.get('/api/hris/ld/summary')).applications, 3);
  const [a, b, c] = emps.map((e) => e.app);
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  await s.hr.post(`/api/hris/ld/applications/${b.id}/approve`, { note: 'See you there.' });
  assert.equal(slotsTaken(s.data.ldApplications, x.id), 2);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${c.id}/approve`, {}), /All 2 slots of Records management are taken \(approved, attended or completed\)/);
  await assert.rejects(s.hr.put(`/api/hris/ld/trainings/${x.id}`, { slots: 1 }), /2 participants are approved, attended or completed: the slots cannot be fewer than 2/);
  assert.match(s.bell('bolee', 'ld.approved')[0].body, /Remarks: See you there/);
  // Return (with a note) and resubmit; disapprove.
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${c.id}/return`, { note: '' }), /Say what the employee should correct/);
  await s.hr.post(`/api/hris/ld/applications/${c.id}/return`, { note: 'Cite the other item.' });
  assert.equal(s.bell('cylee', 'ld.returned').length, 1);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${c.id}/approve`, {}), /with the employee \(returned\)/);
  const cIdp = s.data.ldIdps.find((i) => i.employeeId === c.employeeId);
  const re = await emps[2].c.post(`/api/hris/me/ld/applications/${c.id}/resubmit`, { idpItemId: cIdp.items[1].id, reason: 'Corrected.' });
  assert.deepEqual([re.status, re.idpItemId, re.reason], ['pending', cIdp.items[1].id, 'Corrected.']);
  assert.equal(s.bell('hana', 'ld.resubmitted').length, 1);
  // Attendance waits for the training to start.
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: false }), /starts on Dec 10, 2026: attendance and completion are recorded from that day/);
  s.clock.set('2026-12-10T09:00:00');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: false });
  assert.equal(slotsTaken(s.data.ldApplications, x.id), 1);
  assert.equal((await s.hr.post(`/api/hris/ld/applications/${c.id}/approve`, {})).status, 'approved');
  // The place is taken again: Ann cannot be marked attended now.
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: true }), /All 2 slots of Records management are taken: raise the slots first/);
  await s.hr.put(`/api/hris/ld/trainings/${x.id}`, { slots: 3 });
  assert.equal((await s.hr.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: true })).status, 'attended');
  assert.equal(slotsTaken(s.data.ldApplications, x.id), 3);
  // A disapproved application closes; it can no longer be withdrawn.
  const d = await s.training({ title: 'Other', slots: 5, startDate: '2026-12-20', endDate: '2026-12-20' });
  const di = s.data.ldIdps.find((i) => i.employeeId === a.employeeId);
  const dApp = await s.apply(emps[0].c, { trainingId: d.id, idpItemId: di.items[1].id });
  await s.hr.post(`/api/hris/ld/applications/${dApp.id}/disapprove`, { note: 'Next batch.' });
  assert.match(s.bell('annlee', 'ld.disapproved')[0].body, /Reason: Next batch/);
  await assert.rejects(emps[0].c.post(`/api/hris/me/ld/applications/${dApp.id}/cancel`), /disapproved: it can no longer be withdrawn/);
  // Cancelling a training cancels the applications still open, and tells the employees.
  const e = await s.training({ title: 'To cancel', slots: 5, startDate: '2026-12-21', endDate: '2026-12-21' });
  const eApp = await s.apply(emps[1].c, { trainingId: e.id, idpItemId: s.data.ldIdps.find((i) => i.employeeId === b.employeeId).items[1].id });
  await s.hr.put(`/api/hris/ld/trainings/${e.id}`, { status: 'cancelled' });
  assert.equal(s.data.ldApplications.find((r) => r.id === eApp.id).status, 'cancelled');
  assert.match(s.bell('bolee', 'ld.cancelled')[0].title, /To cancel was cancelled/);
});

test('completion: hours default to the training\'s, a certificate is checked by content, a verified record is written, and only then is the IDP item Done', async () => {
  const s = await school();
  const x = await s.training({ slots: 5 });
  const i = await s.idp(s.nora);
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  const b = await s.apply(s.ben, { trainingId: x.id, idpItemId: (await s.idp(s.ben)).items[1].id });
  await s.hr.post(`/api/hris/ld/applications/${b.id}/approve`, {});
  // Approved is not Done.
  const doneOf = async (c, n = 0) => (await c.get('/api/hris/me/ld/idps'))[0].items[n].done;
  assert.equal(await doneOf(s.nora), false);
  assert.equal(itemDoneBy(s.data.ldApplications, i.id, i.items[0].id), null);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, {}), /starts on Dec 10, 2026/);
  s.clock.set('2026-12-11T16:00:00');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: true });
  assert.equal(await doneOf(s.nora), false); // attended is not Done either
  // A file that is not a PDF or a picture is refused, by its content (the name says .pdf).
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { certificate: { name: 'cert.pdf', data: Buffer.from('MZ not really a pdf').toString('base64') } }), /Attach a PDF or a photo/);
  assert.equal(s.data.ldApplications.find((r) => r.id === a.id).status, 'attended');
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { hours: -2 }), /Hours: give the number/);
  // Default hours: the training's 16.
  const done = await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { certificate: { name: 'certificate.pdf', data: PDF } });
  assert.deepEqual([done.status, done.completion.hours], ['completed', 16]);
  const rec = s.data.ldRecords.find((r) => r.applicationId === a.id);
  assert.deepEqual([rec.hours, rec.title, rec.type, rec.provider, rec.startDate, rec.source, Boolean(rec.verified), rec.certificate.type], [16, 'Records management', 'Foundation', 'HR office', '2026-12-10', 'atlas', true, 'application/pdf']);
  assert.equal(await doneOf(s.nora), true);
  assert.equal(await doneOf(s.nora, 1), false);
  assert.match(s.bell('nora', 'ld.completed')[0].body, /16 hours · IDP item done: Records management/);
  // The certificate: the employee and HR read it; nobody else does.
  assert.equal((await s.nora.get(`/api/hris/me/ld/records/${rec.id}/certificate`)).data, PDF);
  assert.equal((await s.hr.get(`/api/hris/ld/records/${rec.id}/certificate`)).type, 'application/pdf');
  await assert.rejects(s.ben.get(`/api/hris/me/ld/records/${rec.id}/certificate`), (e) => e.status === 404);
  await assert.rejects(s.nils.get(`/api/hris/ld/records/${rec.id}/certificate`), (e) => e.status === 404);
  const file = s.data.files.find((f) => f.id === rec.certificate.id);
  assert.deepEqual([file.private, file.purpose, file.sectionId], [true, 'ld-certificate', null]);
  // HR's own hours: Ben attended part of it (straight from approved).
  const bDone = await s.hr.post(`/api/hris/ld/applications/${b.id}/complete`, { hours: 6.5 });
  assert.equal(bDone.completion.hours, 6.5);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${b.id}/complete`, {}), /this application is completed/);
  // A record from ATLAS stays verified.
  await assert.rejects(s.hr.post(`/api/hris/ld/records/${rec.id}/verify`, { verified: false }), /stays verified/);
  // Not attended: never completed.
  const c = await s.training({ title: 'Third', slots: 5, startDate: '2026-12-11', endDate: '2026-12-11' });
  const cApp = await s.apply(s.nora, { trainingId: c.id, idpItemId: i.items[1].id });
  await s.hr.post(`/api/hris/ld/applications/${cApp.id}/approve`, {});
  await s.hr.post(`/api/hris/ld/applications/${cApp.id}/attendance`, { attended: false });
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${cApp.id}/complete`, {}), /this application is did not attend/);
  assert.equal(await doneOf(s.nora, 1), false);
  assert.ok(s.trail(/^L&D: completed a training$/).length === 2);
});

test('the report: hours per employee per year, verified records only, counted in the year the training started; CSV', async () => {
  const s = await school();
  // A training from Dec 30, 2026 to Jan 2, 2027 counts in 2026.
  const x = await s.training({ title: 'Year-end retreat', startDate: '2026-12-30', endDate: '2027-01-02', hours: 24, slots: 5 });
  const i = await s.idp(s.nora);
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  s.clock.set('2027-01-03T10:00:00');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { hours: 20 });
  // A past training Nora adds: not verified, so it does not count.
  await assert.rejects(s.nora.post('/api/hris/me/ld/records', { title: 'Future', type: 'Technical', provider: 'X', startDate: '2027-02-01', endDate: '2027-02-01', hours: 8 }), /A past training has ended/);
  const past = await s.nora.post('/api/hris/me/ld/records', { title: 'First aid', type: 'Foundation', provider: 'Red Cross', startDate: '2026-06-01', endDate: '2026-06-02', hours: 8.25 });
  assert.equal(past.verified, null);
  assert.match(s.bell('hana', 'ld.record.added')[0].title, /Nora Staff added a past training to verify/);
  let r26 = await s.hr.get('/api/hris/ld/report?year=2026');
  const nora = (rep) => rep.rows.find((r) => r.employeeId === s.noraEmp.id);
  assert.deepEqual([nora(r26).hours, nora(r26).trainings], [20, 1]);
  assert.equal(r26.unverified, 1);
  assert.equal(nora(await s.hr.get('/api/hris/ld/report?year=2027')).hours, 0);
  // Nora can change or remove her unverified record; HR verifies it; then it counts and is locked.
  await s.nora.put(`/api/hris/me/ld/records/${past.id}`, { hours: 8.5 });
  await assert.rejects(s.nils.post(`/api/hris/ld/records/${past.id}/verify`, { verified: true }), (e) => e.status === 404);
  await assert.rejects(s.ben.put(`/api/hris/me/ld/records/${past.id}`, { hours: 1 }), (e) => e.status === 404);
  await s.hr.post(`/api/hris/ld/records/${past.id}/verify`, { verified: true });
  assert.match(s.bell('nora', 'ld.record.verified')[0].title, /verified your training record: First aid/);
  await assert.rejects(s.nora.del(`/api/hris/me/ld/records/${past.id}`), /HR has verified this record/);
  r26 = await s.hr.get('/api/hris/ld/report?year=2026');
  assert.deepEqual([nora(r26).hours, nora(r26).trainings, nora(r26).byType.Foundation], [28.5, 2, 28.5]);
  assert.deepEqual([r26.totals.hours, r26.totals.trained, r26.unverified], [28.5, 1, 0]);
  // Taking the verification back takes the hours out again.
  await s.hr.post(`/api/hris/ld/records/${past.id}/verify`, { verified: false });
  assert.equal(nora(await s.hr.get('/api/hris/ld/report?year=2026')).hours, 20);
  // The rule itself.
  const rows = hoursByEmployee([
    { employeeId: 'e', startDate: '2026-12-31', hours: 1.1, type: 'Technical', verified: { at: 'x' } },
    { employeeId: 'e', startDate: '2026-01-01', hours: 2.2, type: 'Other', verified: { at: 'x' } },
    { employeeId: 'e', startDate: '2027-01-01', hours: 50, type: 'Technical', verified: { at: 'x' } },
    { employeeId: 'e', startDate: '2026-05-05', hours: 50, type: 'Technical', verified: null },
  ], 2026);
  assert.deepEqual(rows.get('e'), { trainings: 2, hours: 3.3, byType: { Managerial: 0, Supervisory: 0, Technical: 1.1, Foundation: 0, Other: 2.2 } });
  // The CSV: the same rows; formula-like cells are neutralised.
  const csv = await s.hr.get('/api/hris/ld/report/export?year=2026');
  assert.match(csv.headers['Content-Disposition'], /ld-hours-.*-2026\.csv/);
  assert.match(csv.raw, /^﻿"Employee no\.","Name","Office or department","Position","Trainings","Hours","Managerial hours"/);
  assert.match(csv.raw, /"Staff, Nora","Registrar","Clerk","1","20"/);
  assert.match(reportCsv([{ employeeNo: '=1+1', name: 'x', department: '', position: '', trainings: 0, hours: 0, byType: {} }]), /"'=1\+1"/);
  // Another campus's HR sees nobody of this campus.
  assert.ok(!(await s.nils.get('/api/hris/ld/report?year=2026')).rows.some((r) => r.employeeId === s.noraEmp.id));
});

test('who sees what: an employee sees only their own; HR of another campus cannot act; nobody decides their own', async () => {
  const s = await school();
  const x = await s.training({ slots: 5 });
  const i = await s.idp(s.nora);
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  // Ben: none of Nora's.
  const benView = await s.ben.get('/api/hris/me/ld');
  assert.deepEqual([benView.idps.length, benView.applications.length, benView.records.length], [0, 0, 0]);
  assert.deepEqual(await s.ben.get('/api/hris/me/ld/applications'), []);
  await assert.rejects(s.ben.post(`/api/hris/me/ld/applications/${a.id}/cancel`), (e) => e.status === 404);
  await assert.rejects(s.ben.post(`/api/hris/me/ld/applications/${a.id}/resubmit`, { reason: 'x' }), (e) => e.status === 404);
  await assert.rejects(s.ben.post(`/api/hris/ld/applications/${a.id}/approve`, {}), (e) => e.status === 403);
  // Ben cannot cite Nora's IDP item.
  await s.idp(s.ben);
  await assert.rejects(s.apply(s.ben, { trainingId: x.id, idpItemId: i.items[0].id }), /not in your IDP/);
  // HR of North: not found, for every decision.
  for (const act of ['approve', 'return', 'disapprove']) await assert.rejects(s.nils.post(`/api/hris/ld/applications/${a.id}/${act}`, { note: 'x' }), (e) => e.status === 404, act);
  await assert.rejects(s.nils.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: true }), (e) => e.status === 404);
  await assert.rejects(s.nils.post(`/api/hris/ld/applications/${a.id}/complete`, {}), (e) => e.status === 404);
  assert.deepEqual(await s.nils.get('/api/hris/ld/applications?status='), []);
  assert.equal((await s.nils.get('/api/hris/ld/summary')).total, 0);
  // HR's own application is decided by someone else.
  const hi = await s.idp(s.hr, 2026, { approve: false });
  await s.admin.post(`/api/hris/ld/idps/${hi.id}/approve`, {});
  const own = await s.apply(s.hr, { trainingId: x.id, idpItemId: hi.items[0].id });
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${own.id}/approve`, {}), (e) => e.status === 403 && /your own record/.test(e.message));
  assert.equal((await s.admin.post(`/api/hris/ld/applications/${own.id}/approve`, {})).status, 'approved');
  // HR is told of applications, but not about their own; the employee hears of decisions.
  assert.equal(s.bell('hana', 'ld.filed').length, 1);
  // Withdrawing: pending or approved before the start; HR hears of it.
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  const w = await s.nora.post(`/api/hris/me/ld/applications/${a.id}/cancel`);
  assert.equal(w.status, 'cancelled');
  assert.match(s.bell('hana', 'ld.withdrawn')[0].body, /A slot is free again/);
  // The employee's own screen: open trainings at their campus, with their own application's status.
  const me = await s.nora.get('/api/hris/me/ld');
  assert.deepEqual(me.trainings.map((t) => [t.title, t.mine]), [['Records management', null]]);
  assert.equal(me.settings.requireIdp, true);
  // An account not linked to an employee record has nothing here.
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Reg', password: PW, mustChangePassword: false });
  const reg = s.env.client();
  await reg.post('/api/admin/auth/login', { username: 'reg', password: PW });
  await assert.rejects(reg.get('/api/hris/me/ld'), /not linked to an employee record/);
  // Every change is in the audit log.
  for (const re of [/^L&D: applied for a training$/, /^L&D: approved a training application$/, /^L&D: withdrew a training application$/, /^L&D: submitted an IDP$/, /^L&D: approved an IDP$/]) assert.ok(s.trail(re).length, String(re));
});

test('settings, deletion, backups and the demo school', async () => {
  const s = await school();
  // The Settings center lists the setting and saves it through the module's own route.
  const center = await s.admin.get('/api/admin/config');
  const row = center.settings.find((x) => x.area === 'ld' && x.path === 'requireIdp');
  assert.ok(row && row.value === true);
  await s.hr.put('/api/hris/ld/settings', { requireIdp: false });
  assert.equal(s.data.ldSettings.requireIdp, false);
  const hist = await s.admin.get('/api/admin/config/history?area=ld');
  assert.deepEqual([hist.entries[0].changes[0].label, hist.entries[0].changes[0].from, hist.entries[0].changes[0].to], ['Training needs an IDP item', true, false]);
  await s.admin.post('/api/admin/config/reset', { area: 'ld' });
  assert.equal(s.data.ldSettings.requireIdp, true);
  await assert.rejects(s.hr.put('/api/hris/ld/settings', { requireIdp: 'perhaps' }), /requireIdp must be yes or no/);
  // Numbering: a series of its own.
  const x = await s.training({ slots: 5 });
  const i = await s.idp(s.nora);
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  assert.equal(a.no, 'LD2026-0001');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  s.clock.set('2026-12-11T10:00:00');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { certificate: { name: 'c.pdf', data: PDF } });
  // A backup's rows: only well-formed ones, for employees in it, are kept.
  const backup = structuredClone(s.data);
  backup.ldTrainings.push({ id: 'bad-1', campusId: 'nowhere', title: 'X', type: 'Technical', startDate: '2026-01-01', hours: 1, slots: 1, status: 'open' }, 'junk', null);
  backup.ldIdps.push({ id: 'bad-2', employeeId: 'ghost', year: 2026, status: 'approved', items: [] }, { ...backup.ldIdps[0], id: 'dup-year' });
  backup.ldApplications.push({ id: 'bad-3', employeeId: s.noraEmp.id, status: 'flying', trainingId: x.id }, { id: 'bad-4', employeeId: s.noraEmp.id, status: 'pending', trainingId: 'gone' }, { id: '<script>', employeeId: s.noraEmp.id, status: 'pending', trainingId: x.id });
  backup.ldRecords.push({ id: 'bad-5', employeeId: s.noraEmp.id, title: 'X', startDate: 'soon', hours: 1 }, { id: 'bad-6', employeeId: s.noraEmp.id, title: 'X', startDate: '2026-01-01', hours: 99999 });
  backup.ldSettings = { requireIdp: false, extra: 'x' };
  await s.admin.post('/api/admin/restore', backup);
  const d = s.env.db.data;
  assert.deepEqual([d.ldTrainings.length, d.ldIdps.length, d.ldApplications.length, d.ldRecords.length], [1, 1, 1, 1]);
  assert.deepEqual(d.ldSettings, { requireIdp: false });
  assert.equal(d.ldApplications[0].idpItemId, i.items[0].id);
  // restoreLd on its own: an application whose IDP item is not the employee's loses the citation.
  const copy = structuredClone(d);
  copy.ldApplications[0].employeeId = s.benEmp.id;
  restoreLd(copy);
  assert.deepEqual([copy.ldApplications[0].idpId, copy.ldApplications[0].idpItemId], [null, null]);
  // A record with history is never deleted (it is separated and archived); removing records (the demo
  // school's) takes their IDPs, applications and records, with the certificate file.
  const certId = d.ldRecords[0].certificate.id;
  await assert.rejects(s.admin.del(`/api/hris/employees/${s.noraEmp.id}`), /Separate and archive/);
  const { deleteEmployees } = await import('../server/hris.js');
  deleteEmployees(d, [s.noraEmp.id], (id) => (d.files = d.files.filter((f) => f.id !== id)));
  assert.deepEqual([d.ldIdps.length, d.ldApplications.length, d.ldRecords.length, d.ldTrainings.length], [0, 0, 0, 1]);
  assert.ok(!d.files.some((f) => f.id === certId));
  // Deleting an account: it is no longer named by id on the rows.
  const t2 = await s.training({ title: 'Kept', slots: 3 });
  assert.equal(d.ldTrainings.find((r) => r.id === t2.id).createdBy, s.user('hana').id);
  const hanaId = s.user('hana').id;
  const { forgetUser } = await import('../server/notifications.js');
  forgetUser(d, hanaId);
  assert.equal(d.ldTrainings.find((r) => r.id === t2.id).createdBy, null);
  assert.equal(d.ldTrainings.find((r) => r.id === t2.id).createdByName, 'Hana Reyes');
});

test('the demo school: trainings, IDPs and applications in every status, records; all removed with the demo', async () => {
  const env = setup({ today: '2026-12-01', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  assert.ok(d.ldTrainings.length >= 4 && d.ldTrainings.every((x) => x.demo));
  assert.deepEqual([...new Set(d.ldApplications.map((a) => a.status))].sort(), ['approved', 'attended', 'cancelled', 'completed', 'disapproved', 'not-attended', 'pending', 'returned']);
  assert.deepEqual([...new Set(d.ldIdps.map((i) => i.status))].sort(), ['approved', 'draft', 'returned', 'submitted']);
  assert.ok(d.ldRecords.some((r) => r.verified) && d.ldRecords.some((r) => !r.verified));
  assert.ok([...d.ldIdps, ...d.ldApplications, ...d.ldRecords].every((x) => x.demo));
  // The rules hold in the demo: slots, IDP items of approved IDPs of the training's year, Done by completion.
  for (const x of d.ldTrainings) assert.ok(slotsTaken(d.ldApplications, x.id) <= x.slots, x.title);
  for (const a of d.ldApplications.filter((r) => r.idpItemId)) {
    const idp = d.ldIdps.find((i) => i.id === a.idpId);
    const start = a.trainingId ? d.ldTrainings.find((x) => x.id === a.trainingId).startDate : a.outside.startDate;
    assert.equal(idp.year, Number(start.slice(0, 4)));
    assert.equal(idp.status, 'approved');
  }
  // HR (hr.demo) sees the waiting ones; the teacher sees their own.
  const hr = env.client();
  await hr.post('/api/hub/login', { username: 'hr.demo', password: 'demo1234' });
  const sum = await hr.get('/api/hris/ld/summary');
  assert.ok(sum.idps >= 1 && sum.applications >= 1 && sum.records >= 1);
  const teacher = env.client();
  await teacher.post('/api/hub/login', { username: 'teacher.demo', password: 'demo1234' });
  const me = await teacher.get('/api/hris/me/ld');
  assert.ok(me.idps.length && me.applications.length && me.records.length);
  await admin.del('/api/admin/demo');
  assert.deepEqual([d.ldTrainings.length, d.ldIdps.length, d.ldApplications.length, d.ldRecords.length], [0, 0, 0, 0]);
});

test('QA L1: hours are capped at 24 a day of the span (trainings, past records, completion)', async () => {
  const s = await school();
  // A training of 1 day holds at most 24 hours; of 2 days, 48.
  await assert.rejects(s.training({ startDate: '2026-12-10', endDate: '2026-12-10', hours: 2000 }), /Hours: at most 24 for a training of 1 day \(24 hours a day, from the start date to the end date\)/);
  await assert.rejects(s.training({ hours: 48.01 }), /Hours: at most 48 for a training of 2 days/);
  const x = await s.training({ hours: 48, slots: 5 });
  assert.equal(x.hours, 48);
  // Changing the dates re-checks the hours it has.
  await assert.rejects(s.hr.put(`/api/hris/ld/trainings/${x.id}`, { endDate: '2026-12-10' }), /at most 24 for a training of 1 day/);
  await s.hr.put(`/api/hris/ld/trainings/${x.id}`, { hours: 16 });
  // An outside training an employee describes.
  const i = await s.idp(s.nora);
  await assert.rejects(s.apply(s.nora, { outside: { title: 'Seminar', type: 'Technical', provider: 'X', startDate: '2026-12-20', endDate: '2026-12-20', hours: 100 }, idpItemId: i.items[0].id }), /at most 24 for a training of 1 day/);
  // A past record: 500 hours for one day is refused, on adding and on changing.
  const past = { title: 'First aid', type: 'Foundation', provider: 'Red Cross', startDate: '2026-06-01', endDate: '2026-06-01' };
  await assert.rejects(s.nora.post('/api/hris/me/ld/records', { ...past, hours: 500 }), /at most 24 for a training of 1 day/);
  const r = await s.nora.post('/api/hris/me/ld/records', { ...past, hours: 24 });
  await assert.rejects(s.nora.put(`/api/hris/me/ld/records/${r.id}`, { hours: 24.5 }), /at most 24/);
  // Completion: 100 hours on a 2-day training is refused; 48 is the most.
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  s.clock.set('2026-12-11T16:00:00');
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { hours: 100 }), /Hours: at most 48 for a training of 2 days/);
  assert.equal(s.data.ldApplications.find((r2) => r2.id === a.id).status, 'approved');
  assert.equal((await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { hours: 48 })).completion.hours, 48);
});

test('QA L2: hours are rounded to hundredths without float error (1.005 → 1.01)', async () => {
  assert.equal(roundHours(1.005), 1.01);
  assert.equal(roundHours(8.125), 8.13);
  assert.equal(roundHours(0.1 + 0.2), 0.3);
  assert.equal(roundHours('2.675'), 2.68);
  assert.deepEqual([spanDays('2026-12-30', '2027-01-02'), spanDays('2026-12-10', '2026-12-10'), maxHoursFor('2026-12-10', '2026-12-11')], [4, 1, 48]);
  const s = await school();
  const r = await s.nora.post('/api/hris/me/ld/records', { title: 'First aid', type: 'Foundation', provider: 'Red Cross', startDate: '2026-06-01', endDate: '2026-06-01', hours: 1.005 });
  assert.equal(r.hours, 1.01);
});

test('QA L3: a Done IDP item keeps its competency, objective and activity after the IDP is returned; its target date may change', async () => {
  const s = await school();
  const x = await s.training({ slots: 5 });
  const i = await s.idp(s.nora);
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  s.clock.set('2026-12-11T16:00:00');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, {});
  await s.hr.post(`/api/hris/ld/idps/${i.id}/return`, { note: 'Add an item.' });
  const mine = (await s.nora.get('/api/hris/me/ld/idps'))[0];
  assert.deepEqual([mine.items[0].done, mine.items[0].doneBy.no], [true, a.no]);
  const base = mine.items.map(({ id, competency, objective, activity, targetDate }) => ({ id, competency, objective, activity, targetDate }));
  for (const [k, label] of [['competency', 'competency'], ['objective', 'objective'], ['activity', 'development activity']]) {
    const items = base.map((it, n) => (n === 0 ? { ...it, [k]: 'Something else entirely' } : it));
    await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items }), new RegExp(`"Records management" is Done \\(${a.no} was completed for it\\): its ${label} cannot change\\. Only its target date can`), k);
  }
  assert.equal(s.data.ldIdps[0].items[0].competency, 'Records management');
  // The target date, and the items not Done, may change.
  const ok = await s.nora.put('/api/hris/me/ld/idps/2026', { items: base.map((it, n) => (n === 0 ? { ...it, targetDate: '2026-12-15' } : { ...it, competency: 'Client service' })) });
  assert.deepEqual([ok.items[0].targetDate, ok.items[0].done, ok.items[1].competency], ['2026-12-15', true, 'Client service']);
  // Nor can it be removed.
  await assert.rejects(s.nora.put('/api/hris/me/ld/idps/2026', { items: [base[1]] }), /is cited by a training application, so it stays/);
});

test('QA L4: HR corrects a completion\'s hours, or undoes a completion entered by mistake', async () => {
  const s = await school();
  const x = await s.training({ slots: 5 });
  const i = await s.idp(s.nora);
  const a = await s.apply(s.nora, { trainingId: x.id, idpItemId: i.items[0].id });
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  // Only a completed application.
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: 8 }), /Only a completed training can be corrected; this application is approved/);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/undo-completion`, {}), /Only a completed training can be corrected/);
  s.clock.set('2026-12-11T16:00:00');
  await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { certificate: { name: 'certificate.pdf', data: PDF } });
  const rec = () => s.data.ldRecords.find((r) => r.applicationId === a.id);
  const certId = rec().certificate.id;
  // Correct hours: the completion's and the record's; history, audit, bell.
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: 100 }), /at most 48 for a training of 2 days/);
  await assert.rejects(s.hr.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: 0 }), /give the number of hours/);
  await assert.rejects(s.nils.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: 8 }), (e) => e.status === 404);
  await assert.rejects(s.nora.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: 8 }), (e) => e.status === 403);
  const c = await s.hr.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: 12.5, note: 'Left at noon on day 2.' });
  assert.deepEqual([c.status, c.completion.hours, rec().hours], ['completed', 12.5, 12.5]);
  assert.deepEqual([c.history.at(-1).action, c.history.at(-1).note], ['hours corrected', '16 → 12.5 hours · Left at noon on day 2.']);
  assert.match(s.trail(/^L&D: corrected the hours of a completed training$/)[0].detail, /16 → 12\.5 hours · Reason: Left at noon/);
  assert.match(s.bell('nora', 'ld.hours.corrected')[0].body, /16 hours → 12\.5 hours on your training record/);
  assert.equal((await s.hr.get('/api/hris/ld/report?year=2026')).rows.find((r) => r.employeeId === s.noraEmp.id).hours, 12.5);
  // Undo: back to Attended, the record and its certificate file gone, the IDP item no longer Done.
  assert.equal((await s.nora.get('/api/hris/me/ld/idps'))[0].items[0].done, true);
  const u = await s.hr.post(`/api/hris/ld/applications/${a.id}/undo-completion`, { note: 'Wrong employee.' });
  assert.deepEqual([u.status, u.completion, u.recordId, u.certificate], ['attended', null, null, null]);
  assert.equal(rec(), undefined);
  assert.ok(!s.data.files.some((f) => f.id === certId));
  assert.equal((await s.nora.get('/api/hris/me/ld/idps'))[0].items[0].done, false);
  assert.equal(itemDoneBy(s.data.ldApplications, i.id, i.items[0].id), null);
  assert.equal((await s.hr.get('/api/hris/ld/report?year=2026')).rows.find((r) => r.employeeId === s.noraEmp.id).hours, 0);
  assert.equal(slotsTaken(s.data.ldApplications, x.id), 1); // attended still holds its place
  assert.equal(u.history.at(-1).action, 'completion undone');
  assert.match(s.trail(/^L&D: undid the completion of a training$/)[0].detail, /12\.5 hours · Certificate removed: certificate\.pdf · IDP item no longer done: Records management · Reason: Wrong employee/);
  assert.match(s.bell('nora', 'ld.completion.undone')[0].body, /back to Attended · IDP item no longer done: Records management/);
  // It can be completed again, with the right hours.
  assert.equal((await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, { hours: 8 })).completion.hours, 8);
  assert.equal(s.data.ldRecords.filter((r) => r.applicationId === a.id).length, 1);
});

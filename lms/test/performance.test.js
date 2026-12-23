// Performance (IPCR ratings) linked to the IDP, rewards, and offboarding clearance in ATLAS People
// (HRIS requests PL-056, PL-058 and PL-060; server/hris-perf.js, server/hris-clearance.js, shared/perf.js,
// shared/clearance.js): the rating scale and periods, the rule that a rating below the required one adds a
// development need to the IDP for the year the next period starts (and takes it off again when corrected), the
// rewards register, the clearance (offices, files, completing it closes the record), who sees and does what, the
// bell, backups, deletion and the demo school.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { adjectivalOf, belowRequired, periodOf, periodLabel, nextPeriod, recentPeriods, idpYearFor, ratingText, mergePerfSettings } from '../shared/perf.js';
import { whatIsLeft, mergeClearanceSettings } from '../shared/clearance.js';
import { restorePerf } from '../server/hris-perf.js';
import { restoreLd } from '../server/hris-ld.js';
import { restoreClearances } from '../server/hris-clearance.js';

const PW = 'password123';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n').toString('base64');
const EXE = Buffer.from('MZ\x90\x00\x03\x00\x00\x00').toString('base64');

// 1 December 2026, 10:00: the current rating period is July–December 2026.
async function school() {
  let now = Date.parse('2026-12-01T10:00:00');
  const env = setup({ clock: () => new Date(now), options: { rateLimits: 'off' } });
  const clock = { set: (local) => (now = Date.parse(local)) };
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const other = await admin.post('/api/admin/campuses', { name: 'North Campus', code: 'NOR' });
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    return c;
  };
  const employee = (extra = {}) => admin.post('/api/hris/employees', { firstName: 'Nora', lastName: 'Staff', gender: 'Female', hireDate: '2020-01-06', payType: 'monthly', rate: 26100, position: 'Clerk', department: 'Registrar', ...extra });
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
  const rate = (emp, extra = {}) => hr.post('/api/hris/perf/ratings', { employeeId: emp.id, period: '2026-1', rating: 4.25, rater: 'Dean of the college', ratedOn: '2026-07-15', ...extra });
  const trail = (re) => env.api.audit.entries().filter((e) => re.test(e.action));
  return { env, clock, admin, other, hr, nora, ben, nils, hrEmp, noraEmp, benEmp, nilsEmp, data, user, bell, rate, trail, signIn };
}

test('the rating scale and periods (CSC SPMS)', () => {
  assert.deepEqual([5, 4.5, 4.499, 3.5, 2.5, 2.499, 1.5, 1.2].map((r) => adjectivalOf(r)[1]), ['Outstanding', 'Outstanding', 'Very Satisfactory', 'Very Satisfactory', 'Satisfactory', 'Unsatisfactory', 'Unsatisfactory', 'Poor']);
  assert.equal(belowRequired(2.49, 'satisfactory'), true);
  assert.equal(belowRequired(2.5, 'satisfactory'), false);
  assert.equal(belowRequired(3.4, 'very-satisfactory'), true);
  assert.equal(belowRequired(1, 'off'), false);
  assert.deepEqual([ratingText(4.1), ratingText(4.125), ratingText(3)], ['4.10', '4.125', '3.00']);
  assert.deepEqual([periodOf('2026-06-30'), periodOf('2026-07-01'), periodOf('2026-07-01', 'year')], ['2026-1', '2026-2', '2026']);
  assert.deepEqual([nextPeriod('2026-1'), nextPeriod('2026-2'), nextPeriod('2026')], ['2026-2', '2027-1', '2027']);
  assert.deepEqual([idpYearFor('2026-1'), idpYearFor('2026-2'), idpYearFor('2026')], [2026, 2027, 2027]);
  assert.equal(periodLabel('2026-1'), 'January–June 2026');
  assert.deepEqual(recentPeriods('2026-12-01', 'semester', 4), ['2026-2', '2026-1', '2025-2', '2025-1', '2024-2']);
  assert.deepEqual(mergePerfSettings({ periods: 'month', requiredRating: 'great', awardKinds: [' ', 'A', 'A'] }), { periods: 'semester', requiredRating: 'satisfactory', awardKinds: ['A'] });
});

test('ratings: HR records them at its campus; checked; one per period; nobody rates themselves; staff and other campuses reach none', async () => {
  const s = await school();
  await assert.rejects(s.rate(s.noraEmp, { rating: 5.2 }), /a number from 1 to 5/);
  await assert.rejects(s.rate(s.noraEmp, { rating: 0.5 }), /a number from 1 to 5/);
  await assert.rejects(s.rate(s.noraEmp, { rating: 4.1234 }), /three decimals at most/);
  await assert.rejects(s.rate(s.noraEmp, { rater: '' }), /Say who rated/);
  await assert.rejects(s.rate(s.noraEmp, { ratedOn: '2026-12-02' }), /cannot be in the future/);
  await assert.rejects(s.rate(s.noraEmp, { period: '2024-1' }), /Ratings are recorded for these rating periods/);
  await assert.rejects(s.rate(s.noraEmp, { period: '2027-1' }), /Ratings are recorded for these rating periods|has not started/);
  await assert.rejects(s.rate(s.noraEmp, { form: { name: 'x.exe', data: EXE } }), /Attach a PDF or a photo/);
  const r = await s.rate(s.noraEmp, { form: { name: 'ipcr.pdf', data: PDF } });
  assert.deepEqual([r.ratingText, r.adjectivalLabel, r.periodLabel, r.below, r.need], ['4.25', 'Very Satisfactory', 'January–June 2026', false, null]);
  await assert.rejects(s.rate(s.noraEmp, { rating: 3 }), /already has a rating for January–June 2026/);
  assert.equal(s.trail(/^Performance: recorded an IPCR rating$/).length, 1);
  assert.equal(s.bell('nora', 'perf.rated').length, 1);
  // The list for the period: every active employee, rated or not.
  const l = await s.hr.get('/api/hris/perf/ratings?period=2026-1');
  assert.equal(l.rows.find((x) => x.employeeId === s.noraEmp.id).rating.ratingText, '4.25');
  assert.equal(l.rows.find((x) => x.employeeId === s.benEmp.id).rating, null);
  assert.equal(l.counts['very-satisfactory'], 1);
  const csv = await s.hr.get('/api/hris/perf/ratings/export?period=2026-1');
  assert.match(csv.headers['Content-Disposition'], /ipcr-ratings-.*-2026-1\.csv/);
  assert.match(csv.raw, /"Staff, Nora","Registrar","Clerk","January–June 2026","4.25","Very Satisfactory","Dean of the college"/);
  assert.match(csv.raw, /"Not rated"/);
  // The signed IPCR: HR and the employee herself.
  assert.equal((await s.hr.get(`/api/hris/perf/ratings/${r.id}/form`)).type, 'application/pdf');
  assert.equal((await s.nora.get(`/api/hris/me/performance/ratings/${r.id}/form`)).type, 'application/pdf');
  await assert.rejects(s.ben.get(`/api/hris/me/performance/ratings/${r.id}/form`), (e) => e.status === 404);
  // Nobody rates themselves; another campus's HR finds nothing; staff reach none of HR's routes.
  await assert.rejects(s.rate(s.hrEmp), (e) => e.status === 403 && /own record/.test(e.message));
  await assert.rejects(s.nils.put(`/api/hris/perf/ratings/${r.id}`, { rating: 1, note: 'x' }), (e) => e.status === 404);
  await assert.rejects(s.nils.post('/api/hris/perf/ratings', { employeeId: s.noraEmp.id, period: '2026-1', rating: 3, rater: 'x', ratedOn: '2026-07-01' }), (e) => e.status === 404);
  for (const [m, p] of [['get', '/api/hris/perf/ratings'], ['post', '/api/hris/perf/ratings'], ['get', '/api/hris/rewards'], ['post', '/api/hris/rewards'], ['put', '/api/hris/perf/settings'], ['get', `/api/hris/employees/${s.noraEmp.id}/performance`]]) {
    await assert.rejects(s.nora[m](p, {}), (e) => e.status === 403, `${m} ${p}`);
  }
  // Each employee sees only their own ratings.
  assert.equal((await s.nora.get('/api/hris/me/performance')).ratings.length, 1);
  assert.equal((await s.ben.get('/api/hris/me/performance')).ratings.length, 0);
});

test('PL-056: a rating below the required one adds a development need to the IDP for the year the next period starts', async () => {
  const s = await school();
  // Below Satisfactory without a development need is refused.
  await assert.rejects(s.rate(s.noraEmp, { rating: 2.3 }), /below the required rating \(Satisfactory\): say which competency/);
  await assert.rejects(s.rate(s.noraEmp, { rating: 2.3, need: { competency: 'Records management' } }), /development activity/);
  // Nora has an approved IDP for 2026: January–June 2026 → the item goes to the 2026 IDP, which stays approved.
  let idp = await s.nora.put('/api/hris/me/ld/idps/2026', { items: [{ competency: 'Customer service', activity: 'Coaching' }] });
  await s.nora.post('/api/hris/me/ld/idps/2026/submit');
  await s.hr.post(`/api/hris/ld/idps/${idp.id}/approve`, {});
  const r = await s.rate(s.noraEmp, { rating: 2.3, need: { competency: 'Records management', activity: 'Coaching, then a training on records' } });
  assert.equal(r.below, true);
  assert.deepEqual([r.idpItem.year, r.idpItem.idpStatus, r.idpItem.competency], [2026, 'approved', 'Records management']);
  idp = s.data.ldIdps.find((i) => i.id === idp.id);
  const item = idp.items.find((it) => it.fromRating === r.id);
  assert.equal(item.objective, 'Reach at least Satisfactory in the next rating period (July–December 2026)');
  assert.equal(idp.history.at(-1).action, 'development need added');
  assert.match(s.bell('nora', 'perf.rated')[0].body, /A development need was added to your IDP for 2026: Records management/);
  // The employee sees it marked as coming from the IPCR.
  const mine = await s.nora.get('/api/hris/me/ld');
  assert.equal(mine.idps.find((i) => i.year === 2026).items.find((it) => it.id === item.id).fromIpcr, 'January–June 2026');

  // Ben has no IDP for 2027: July–December 2026 → a draft IDP for 2027 is started with the item.
  const rb = await s.rate(s.benEmp, { period: '2026-2', rating: 1.8, ratedOn: '2026-11-30', need: { competency: 'Cataloguing', activity: 'Mentoring by the chief librarian', targetDate: '2027-05-31' } });
  const draft = s.data.ldIdps.find((i) => i.employeeId === s.benEmp.id && i.year === 2027);
  assert.deepEqual([draft.status, draft.items.length, draft.items[0].fromRating], ['draft', 1, rb.id]);
  // Ben cannot remove it or change its competency or objective; he can change the activity and add items.
  const keep = { ...draft.items[0] };
  await assert.rejects(s.ben.put('/api/hris/me/ld/idps/2027', { items: [] }), /development need from your IPCR rating: HR added it/);
  await assert.rejects(s.ben.put('/api/hris/me/ld/idps/2027', { items: [{ ...keep, competency: 'Something else' }] }), /competency and objective stay/);
  const changed = await s.ben.put('/api/hris/me/ld/idps/2027', { items: [{ ...keep, activity: 'A cataloguing course' }, { competency: 'Customer service', activity: 'Coaching' }] });
  assert.equal(changed.items[0].fromRating, rb.id);
  assert.equal(changed.items[0].activity, 'A cataloguing course');

  // Corrected to a rating that meets Satisfactory (with a reason): the item comes off again.
  await assert.rejects(s.hr.put(`/api/hris/perf/ratings/${rb.id}`, { rating: 3.2 }), /Say why the rating/);
  const fixed = await s.hr.put(`/api/hris/perf/ratings/${rb.id}`, { rating: 3.2, note: 'Corrected from the signed form' });
  assert.deepEqual([fixed.need, fixed.below], [null, false]);
  assert.equal(s.data.ldIdps.find((i) => i.id === draft.id).items.some((it) => it.fromRating), false);
  assert.equal(s.data.ldIdps.find((i) => i.id === draft.id).items.length, 1);
  assert.match(s.bell('ben', 'perf.changed')[0].body, /The development need was taken off the IDP/);

  // A need a training application cites stays when the rating is removed, as an ordinary item.
  const x = await s.hr.post('/api/hris/ld/trainings', { title: 'Records management', type: 'Foundation', provider: 'HR office', startDate: '2026-12-10', endDate: '2026-12-11', hours: 16, slots: 5 });
  await s.nora.post('/api/hris/me/ld/applications', { trainingId: x.id, idpItemId: item.id, reason: 'My development need.' });
  await assert.rejects(s.hr.post(`/api/hris/perf/ratings/${r.id}/remove`, {}), /Say why the rating is removed/);
  await s.hr.post(`/api/hris/perf/ratings/${r.id}/remove`, { note: 'Recorded for the wrong period' });
  const still = s.data.ldIdps.find((i) => i.id === idp.id).items.find((it) => it.id === item.id);
  assert.ok(still);
  assert.equal(still.fromRating, undefined);
  assert.equal(s.data.perfRatings.some((x2) => x2.id === r.id), false);
  assert.equal(s.trail(/^Performance: removed an IPCR rating$/).length, 1);
});

test('PL-056 settings: the required rating (or off) and yearly periods; the Settings center', async () => {
  const s = await school();
  await assert.rejects(s.hr.put('/api/hris/perf/settings', { requiredRating: 'great' }), /Required rating/);
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'off' });
  const r = await s.rate(s.noraEmp, { rating: 1.2 });
  assert.deepEqual([r.adjectivalLabel, r.need, r.below], ['Poor', null, false]);
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'very-satisfactory', periods: 'year' });
  await assert.rejects(s.rate(s.benEmp, { period: '2025', rating: 3.4, ratedOn: '2026-01-20' }), /below the required rating \(Very Satisfactory\)/);
  const rb = await s.rate(s.benEmp, { period: '2025', rating: 3.4, ratedOn: '2026-01-20', need: { competency: 'Cataloguing', activity: 'Coaching' } });
  assert.equal(rb.idpItem.year, 2026);
  const list = await s.hr.get('/api/hris/perf/ratings');
  assert.equal(list.period, '2025', 'by default, the last period that ended');
  // The Settings center lists them and saves through the module's own route.
  const center = await s.admin.get('/api/admin/config');
  assert.equal(center.settings.find((x) => x.area === 'performance' && x.path === 'requiredRating').value, 'very-satisfactory');
  assert.deepEqual(center.settings.find((x) => x.area === 'clearance' && x.path === 'offices').value.length, 8);
  await s.admin.post('/api/admin/config/reset', { area: 'performance' });
  assert.deepEqual([s.data.perfSettings.requiredRating, s.data.perfSettings.periods], ['satisfactory', 'semester']);
});

test('PL-058 rewards: recorded with a kind from the list, a certificate; the employee sees and is told; CSV; scoped to the campus', async () => {
  const s = await school();
  const award = (extra = {}) => s.hr.post('/api/hris/rewards', { employeeId: s.noraEmp.id, kind: 'Loyalty award', title: 'Loyalty award, 10 years of service', date: '2026-09-15', conferredBy: 'Office of the President', amount: 3000, ...extra });
  await assert.rejects(award({ kind: 'Medal of honor' }), /Pick the kind of award/);
  await assert.rejects(award({ title: '' }), /Give the award/);
  await assert.rejects(award({ date: 'soon' }), /Pick the date the award was given/);
  await assert.rejects(award({ amount: -5 }), /Cash amount/);
  const a = await award({ certificate: { name: 'cert.pdf', data: PDF } });
  assert.equal(a.amount, 3000);
  assert.match(s.bell('nora', 'reward.recorded')[0].title, /Congratulations: Loyalty award, 10 years/);
  const mine = await s.nora.get('/api/hris/me/performance');
  assert.equal(mine.awards[0].title, 'Loyalty award, 10 years of service');
  assert.equal((await s.nora.get(`/api/hris/me/rewards/${a.id}/certificate`)).type, 'application/pdf');
  await assert.rejects(s.ben.get(`/api/hris/me/rewards/${a.id}/certificate`), (e) => e.status === 404);
  // A kind HR adds to the list can be used; one taken off the list stays on the awards that have it.
  await s.hr.put('/api/hris/perf/settings', { awardKinds: ['Best employee', 'Other'] });
  const b = await award({ employeeId: s.benEmp.id, kind: 'Best employee', title: 'Best employee 2026', amount: '' });
  assert.equal(b.amount, 0);
  const kept = await s.hr.put(`/api/hris/rewards/${a.id}`, { title: 'Loyalty award, 10 years' });
  assert.equal(kept.kind, 'Loyalty award');
  const list = await s.hr.get('/api/hris/rewards?year=2026');
  assert.deepEqual([list.totals.awards, list.totals.people, list.totals.amount], [2, 2, 3000]);
  assert.equal((await s.hr.get('/api/hris/rewards?kind=Best%20employee')).rows.length, 1);
  const csv = await s.hr.get('/api/hris/rewards/export?year=2026');
  assert.match(csv.raw, /"Loyalty award","Loyalty award, 10 years","2026-09-15","Office of the President","","3000"/);
  await assert.rejects(s.nils.put(`/api/hris/rewards/${a.id}`, { title: 'x' }), (e) => e.status === 404);
  assert.equal((await s.nils.get('/api/hris/rewards')).rows.length, 0);
  await assert.rejects(s.hr.post('/api/hris/rewards', { employeeId: s.hrEmp.id, kind: 'Other', title: 'Me', date: '2026-01-01' }), (e) => e.status === 403);
  await s.hr.del(`/api/hris/rewards/${b.id}`);
  assert.equal(s.data.rewards.length, 1);
  assert.equal(s.trail(/^Rewards: /).length, 4);
});

test('PL-060 clearance: offices, files, completing it closes the record; no Inactive by Edit while open; cancel; the employee sees it', async () => {
  const s = await school();
  const start = (extra = {}) => s.hr.post(`/api/hris/employees/${s.noraEmp.id}/clearance`, { separationDate: '2026-12-15', reason: 'Resignation', offices: ['Accounting', 'Library'], ...extra });
  await assert.rejects(start({ reason: 'Bored' }), /Pick the reason/);
  await assert.rejects(start({ separationDate: '2019-01-01' }), /on or after the date hired/);
  await assert.rejects(start({ offices: [] }), /at least one office/);
  let c = await start();
  assert.deepEqual([c.status, c.progress, c.offices.map((o) => o.status)], ['open', { cleared: 0, total: 2 }, ['pending', 'pending']]);
  await assert.rejects(start(), /already has an open clearance/);
  assert.match(s.bell('nora', 'clearance.started')[0].body, /2 offices to clear you/);
  // While open, Edit cannot make the record Inactive.
  await assert.rejects(s.hr.put(`/api/hris/employees/${s.noraEmp.id}`, { status: 'Inactive' }), /has an open clearance/);
  // Offices: cleared needs who signed and the date; pending again needs a remark.
  const [acc, lib] = c.offices;
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/offices/${acc.id}`, { status: 'cleared', date: '2026-11-30' }), /Who signed for Accounting/);
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/offices/${acc.id}`, { status: 'cleared', signedBy: 'Chief Accountant', date: '2026-12-05' }), /cannot be in the future/);
  c = await s.hr.post(`/api/hris/clearances/${c.id}/offices/${acc.id}`, { status: 'pending', remarks: 'Unliquidated cash advance' });
  c = await s.hr.post(`/api/hris/clearances/${c.id}/offices/${acc.id}`, { status: 'cleared', signedBy: 'Chief Accountant', date: '2026-11-30' });
  // A cleared office cannot be dropped; one still pending can; one can be added.
  await assert.rejects(s.hr.put(`/api/hris/clearances/${c.id}`, { offices: ['Library'] }), /Accounting has already cleared/);
  c = await s.hr.put(`/api/hris/clearances/${c.id}`, { offices: ['Accounting', 'Records'] });
  assert.deepEqual(c.offices.map((o) => [o.office, o.status]), [['Accounting', 'cleared'], ['Records', 'pending']]);
  assert.ok(lib);
  // Completing waits for every office and a file.
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/complete`, {}), /1 office still to clear: Records; attach the signed clearance/);
  c = await s.hr.post(`/api/hris/clearances/${c.id}/offices/${c.offices[1].id}`, { status: 'cleared', signedBy: 'Records Officer', date: '2026-12-01' });
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/complete`, {}), /attach the signed clearance/);
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/files`, { file: { name: 'x.exe', data: EXE } }), /Attach a PDF or a photo/);
  c = await s.hr.post(`/api/hris/clearances/${c.id}/files`, { file: { name: 'cs-form-7.pdf', data: PDF }, label: 'Signed clearance (CS Form No. 7)' });
  assert.equal((await s.hr.get(`/api/hris/clearances/${c.id}/files/${c.files[0].id}`)).type, 'application/pdf');
  // The employee sees her own clearance and its files; another employee does not.
  const mine = await s.nora.get('/api/hris/me/clearance');
  assert.deepEqual([mine.clearance.status, mine.clearance.progress.cleared, mine.clearance.files.length], ['open', 2, 1]);
  assert.equal((await s.nora.get(`/api/hris/me/clearance/${c.id}/files/${c.files[0].id}`)).type, 'application/pdf');
  await assert.rejects(s.ben.get(`/api/hris/me/clearance/${c.id}/files/${c.files[0].id}`), (e) => e.status === 404);
  assert.equal((await s.ben.get('/api/hris/me/clearance')).clearance, null);
  // Another campus, staff, and the employee herself cannot work on it.
  await assert.rejects(s.nils.post(`/api/hris/clearances/${c.id}/complete`, {}), (e) => e.status === 404);
  await assert.rejects(s.nora.post(`/api/hris/clearances/${c.id}/complete`, {}), (e) => e.status === 403);
  // Completed: the separation date goes on the record; it stays Active until that date comes.
  c = await s.hr.post(`/api/hris/clearances/${c.id}/complete`, { note: 'All accountabilities settled.' });
  assert.equal(c.status, 'completed');
  const emp = s.data.employees.find((e) => e.id === s.noraEmp.id);
  assert.deepEqual([emp.separationDate, emp.status], ['2026-12-15', 'Active']);
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/files`, { file: { name: 'a.pdf', data: PDF } }), /is completed/);
  assert.match(s.bell('nora', 'clearance.completed')[0].title, /complete/);
  // A clearance with a separation date that has come makes the record Inactive.
  let d = await s.hr.post(`/api/hris/employees/${s.benEmp.id}/clearance`, { separationDate: '2026-11-30', reason: 'Compulsory retirement', offices: ['Library'] });
  d = await s.hr.post(`/api/hris/clearances/${d.id}/offices/${d.offices[0].id}`, { status: 'cleared', signedBy: 'Chief Librarian', date: '2026-11-30' });
  d = await s.hr.post(`/api/hris/clearances/${d.id}/files`, { file: { name: 'form.pdf', data: PDF } });
  await s.hr.post(`/api/hris/clearances/${d.id}/complete`, {});
  assert.equal(s.data.employees.find((e) => e.id === s.benEmp.id).status, 'Inactive');
  // Cancelled with a reason.
  const nilsC = await s.nils.post(`/api/hris/employees/${s.nilsEmp.id}/clearance`, { separationDate: '2026-12-31', reason: 'Resignation' }).catch((e) => e);
  assert.equal(nilsC.status, 403); // his own record
  const e2 = await s.admin.post('/api/hris/employees', { firstName: 'Tess', lastName: 'Temp', gender: 'Female', hireDate: '2024-01-06', payType: 'monthly', rate: 20000 });
  const t2 = await s.hr.post(`/api/hris/employees/${e2.id}/clearance`, { separationDate: '2026-12-31', reason: 'Resignation' });
  assert.equal(t2.offices.length, 8); // the default list
  await assert.rejects(s.hr.post(`/api/hris/clearances/${t2.id}/cancel`, {}), /Say why the clearance is cancelled/);
  assert.equal((await s.hr.post(`/api/hris/clearances/${t2.id}/cancel`, { note: 'The resignation was withdrawn' })).status, 'cancelled');
  const list = await s.hr.get('/api/hris/clearances');
  assert.deepEqual(list.counts, { open: 0, completed: 2, cancelled: 1 });
  assert.equal(s.trail(/^Clearance: completed a clearance$/).length, 2);
  // Settings: the lists, kept by HR settings.
  await assert.rejects(s.hr.put('/api/hris/clearance-settings', { offices: [] }), /Keep at least one office/);
  assert.deepEqual((await s.hr.put('/api/hris/clearance-settings', { offices: ['Accounting', 'Accounting', 'Library'] })).offices, ['Accounting', 'Library']);
  await assert.rejects(s.nora.put('/api/hris/clearance-settings', { offices: ['x'] }), (e) => e.status === 403);
  assert.deepEqual(whatIsLeft({ offices: [{ office: 'A', status: 'cleared' }], files: [{}] }), []);
  assert.deepEqual(mergeClearanceSettings({ offices: [] }).offices.length, 8);
});

test('backups keep only well-formed rows; deleting an employee removes their ratings, awards and clearances with the files; the demo school has them', async () => {
  const s = await school();
  const r = await s.rate(s.noraEmp, { rating: 2, need: { competency: 'Filing', activity: 'Coaching' }, form: { name: 'f.pdf', data: PDF } });
  await s.hr.post('/api/hris/rewards', { employeeId: s.noraEmp.id, kind: 'Other', title: 'Thanks', date: '2026-10-01', certificate: { name: 'c.pdf', data: PDF } });
  const c = await s.hr.post(`/api/hris/employees/${s.noraEmp.id}/clearance`, { separationDate: '2026-12-31', reason: 'Resignation', offices: ['Library'] });
  await s.hr.post(`/api/hris/clearances/${c.id}/files`, { file: { name: 'x.pdf', data: PDF } });
  // restore: bad rows go; a second open clearance for one employee is kept as cancelled; an IDP item of a rating not kept is unmarked.
  const copy = structuredClone(s.data);
  copy.perfRatings.push({ id: 'bad', employeeId: s.noraEmp.id, period: '2026-1', rating: 4 }, { id: 'x2', employeeId: 'nobody', period: '2026-2', rating: 3 }, { id: 'x3', employeeId: s.benEmp.id, period: 'soon', rating: 3 });
  copy.clearances.push({ ...structuredClone(copy.clearances[0]), id: 'second' });
  copy.rewards.push({ id: 'r2', employeeId: s.benEmp.id, title: '', date: '2026-01-01' });
  restoreLd(copy);
  restorePerf(copy);
  restoreClearances(copy);
  assert.deepEqual([copy.perfRatings.length, copy.clearances.length, copy.rewards.length], [1, 2, 1]);
  assert.deepEqual(copy.clearances.map((c) => c.status), ['open', 'cancelled'], 'a second open clearance is kept, cancelled');
  const lost = structuredClone(s.data);
  lost.perfRatings = [];
  restorePerf(lost);
  assert.equal(lost.ldIdps.flatMap((i) => i.items).some((it) => it.fromRating), false);
  // A record with history is never deleted (it is separated and archived); removing records (the demo
  // school's) takes everything of theirs, files too.
  const ids = [r.form.id, s.data.rewards[0].certificate.id, s.data.clearances[0].files[0].id];
  await assert.rejects(s.admin.del(`/api/hris/employees/${s.noraEmp.id}`), /Separate and archive/);
  const { deleteEmployees } = await import('../server/hris.js');
  deleteEmployees(s.data, [s.noraEmp.id], (id) => (s.data.files = s.data.files.filter((f) => f.id !== id)));
  assert.deepEqual([s.data.perfRatings.length, s.data.rewards.length, s.data.clearances.length], [0, 0, 0]);
  for (const id of ids) assert.ok(!s.data.files.some((f) => f.id === id));
  // Deleting an account: it is no longer named by id on the rows; the names stay.
  const { forgetUser } = await import('../server/notifications.js');
  const r2 = await s.rate(s.benEmp, { rating: 4 });
  forgetUser(s.data, s.user('hana').id);
  const kept = s.data.perfRatings.find((x) => x.id === r2.id);
  assert.deepEqual([kept.recorded.by, kept.recorded.byName], [null, 'Hana Reyes']);
});

test('the demo school: last period\'s ratings (one with a development need in the IDP), awards and an open clearance; all go with the demo', async () => {
  const env = setup({ today: '2026-12-01', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await admin.post('/api/admin/demo');
  const d = env.db.data;
  // The last period for everyone on a plantilla appointment (two still to come), and the period before.
  assert.ok(d.perfRatings.length >= 5 && d.perfRatings.every((x) => x.demo && ['2026-1', '2025-2'].includes(x.period)));
  assert.ok(d.perfRatings.filter((x) => x.period === '2026-1').length >= 20);
  const hrEmpId = d.users.find((u) => u.username === 'hr.demo').employeeId;
  assert.ok(d.perfRatings.filter((x) => x.employeeId === hrEmpId).every((x) => x.recorded.byName === 'Ada Admin'), 'HR does not record their own rating');
  const low = d.perfRatings.find((x) => x.need);
  const idp = d.ldIdps.find((i) => i.id === low.need.idpId);
  assert.equal(idp.items.find((it) => it.id === low.need.itemId).fromRating, low.id);
  assert.ok(d.rewards.length >= 3 && d.rewards.every((x) => x.demo && x.date <= '2026-12-01'));
  assert.equal(d.clearances.filter((x) => x.demo && x.status === 'open').length, 1);
  // A retiree's completed clearance, with the signed form, and a cancelled one (the resignation withdrawn).
  const done = d.clearances.find((x) => x.status === 'completed');
  assert.equal(d.employees.find((e) => e.id === done.employeeId).status, 'Inactive');
  assert.equal(done.files.length, 1);
  assert.ok(d.files.some((f) => f.id === done.files[0].id), 'the signed clearance is in the file store');
  assert.equal(d.clearances.filter((x) => x.status === 'cancelled').length, 1);
  const hr = env.client();
  await hr.post('/api/hub/login', { username: 'hr.demo', password: 'demo1234' });
  const list = await hr.get('/api/hris/perf/ratings?period=2026-1');
  assert.ok(list.rated >= 5 && list.below >= 1);
  assert.equal((await hr.get('/api/hris/clearances')).counts.open, 1);
  await admin.del('/api/admin/demo');
  assert.deepEqual([d.perfRatings.length, d.rewards.length, d.clearances.length], [0, 0, 0]);
  assert.equal(d.files.some((f) => f.id === done.files[0].id), false, 'and its file goes with it');
});

test('PL-058 loyalty award due date: 10 years of service, then every 5; the next milestone or the last for a year; off by default', async () => {
  const { occurrencesOf, mergeDueSettings } = await import('../shared/due-dates.js');
  const on = mergeDueSettings({ loyalty: { on: true } });
  assert.equal(mergeDueSettings({}).loyalty.on, false);
  const loyalty = (emp, today) => occurrencesOf({ id: 'e', status: 'Active', appointment: 'Permanent', employmentStatus: 'Permanent', ...emp }, on, { today }).list.find((o) => o.kind === 'loyalty');
  assert.equal(loyalty({ hireDate: '2020-01-06' }, '2026-12-01').due, '2030-01-06');
  assert.equal(loyalty({ hireDate: '2016-03-01' }, '2026-12-01').due, '2026-03-01', 'passed 9 months ago: still shown');
  assert.equal(loyalty({ hireDate: '2015-06-01' }, '2026-12-01').due, '2030-06-01', 'more than a year past: the next one');
  assert.equal(loyalty({ hireDate: '2015-06-01', originalAppointmentDate: '2001-01-15' }, '2026-12-01').due, '2026-01-15', 'from the original appointment');
  assert.equal(loyalty({ hireDate: '2020-01-06' }, ''), undefined, 'without today: nothing');
  assert.equal(occurrencesOf({ id: 'e', status: 'Active' }, on, { today: '2026-12-01' }).missing.some((m) => m.kind === 'loyalty'), true);
});

test('after the QA check: a refused change changes nothing; the employee\'s activity and a Done item survive HR\'s edits; no overlapping periods; the rule applies only when the rating or need changes; repeated item ids', async () => {
  const s = await school();
  const r = await s.rate(s.benEmp, { period: '2026-2', rating: 2, ratedOn: '2026-11-30', need: { competency: 'Filing', activity: 'Mentoring' } });
  const idpOf = () => s.data.ldIdps.find((i) => i.id === r.need.idpId);
  // A bad file: refused, and the rating, its need and the IDP are as they were, with nothing in the audit log.
  await assert.rejects(s.hr.put(`/api/hris/perf/ratings/${r.id}`, { rating: 4, note: 'fix', form: { name: 'x.exe', data: EXE } }), /Attach a PDF or a photo/);
  const stored = s.data.perfRatings.find((x) => x.id === r.id);
  assert.deepEqual([stored.rating, Boolean(stored.need), idpOf().items.length, stored.updated], [2, true, 1, null]);
  assert.equal(s.trail(/^Performance: changed/).length, 0);
  // The employee changes the activity; HR's edit of the remarks leaves it (and sends the old need back harmlessly).
  const item = idpOf().items[0];
  await s.ben.put('/api/hris/me/ld/idps/2027', { items: [{ ...item, activity: 'A cataloguing course' }] });
  let v = await s.hr.put(`/api/hris/perf/ratings/${r.id}`, { remarks: 'Seen', need: { competency: 'Filing', activity: 'A cataloguing course', targetDate: '' } });
  assert.equal(idpOf().items[0].activity, 'A cataloguing course');
  assert.equal(v.need.activity, 'A cataloguing course', 'the rating shows the need as it is in the IDP');
  v = await s.hr.put(`/api/hris/perf/ratings/${r.id}`, { rater: 'Chief Librarian' });
  assert.equal(idpOf().items[0].activity, 'A cataloguing course');
  // The rule off, then a form-only edit: the need stays; raised again, a remarks edit of a rating with no need works.
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'off' });
  await s.hr.put(`/api/hris/perf/ratings/${r.id}`, { form: { name: 'f.pdf', data: PDF } });
  assert.equal(idpOf().items.length, 1);
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'very-satisfactory' });
  const r2 = await s.rate(s.noraEmp, { rating: 3.6 });
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'outstanding' }).catch(() => null);
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'satisfactory' });
  const r3 = await s.rate(s.hrEmp.id === s.noraEmp.id ? s.benEmp : s.noraEmp, { period: '2025-2', rating: 3.2, ratedOn: '2026-01-10' });
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'very-satisfactory' });
  assert.equal((await s.hr.put(`/api/hris/perf/ratings/${r3.id}`, { remarks: 'Noted', need: { competency: '', activity: '', targetDate: '' } })).need, null);
  assert.ok(r2);
  // No overlapping periods: a yearly rating over a half-year one is refused (and yearly mode offers only years).
  await s.hr.put('/api/hris/perf/settings', { periods: 'year', requiredRating: 'satisfactory' });
  await assert.rejects(s.rate(s.benEmp, { period: '2026', rating: 4, ratedOn: '2026-11-30' }), /overlaps 2026|already has a rating for July–December 2026, which overlaps/);
  await assert.rejects(s.rate(s.benEmp, { period: '2023', rating: 4, ratedOn: '2026-11-30' }), /Ratings are recorded for these rating periods/);
  // An id given twice by the employee: the second is a new, ordinary item.
  const locked = idpOf().items[0];
  const twice = await s.ben.put('/api/hris/me/ld/idps/2027', { items: [locked, { ...locked, activity: 'Copy' }] });
  assert.equal(new Set(twice.items.map((x) => x.id)).size, 2);
  assert.deepEqual(twice.items.map((x) => Boolean(x.fromRating)), [true, false]);
  // Awards are not dated in the future; an office does not sign before the date hired.
  await assert.rejects(s.hr.post('/api/hris/rewards', { employeeId: s.noraEmp.id, kind: 'Other', title: 'Soon', date: '2027-01-01' }), /cannot be in the future/);
  const c = await s.hr.post(`/api/hris/employees/${s.noraEmp.id}/clearance`, { separationDate: '2027-01-31', reason: 'Resignation', offices: ['Library'] });
  await assert.rejects(s.hr.post(`/api/hris/clearances/${c.id}/offices/${c.offices[0].id}`, { status: 'cleared', signedBy: 'X', date: '2019-05-01' }), /before the date hired/);
});

test('after the QA check: a Done item does not block HR\'s other edits; a completed clearance with a future date closes the record the day after it; restore checks a rating and its item point at each other', async () => {
  const s = await school();
  // Done: Nora's need is cited by a training that is completed.
  let idp = await s.nora.put('/api/hris/me/ld/idps/2026', { items: [{ competency: 'Customer service', activity: 'Coaching' }] });
  await s.nora.post('/api/hris/me/ld/idps/2026/submit');
  await s.hr.post(`/api/hris/ld/idps/${idp.id}/approve`, {});
  const r = await s.rate(s.noraEmp, { rating: 2, need: { competency: 'Filing', activity: 'Coaching' } });
  const x = await s.hr.post('/api/hris/ld/trainings', { title: 'Filing', type: 'Foundation', provider: 'HR', startDate: '2026-12-01', endDate: '2026-12-01', hours: 8, slots: 5 });
  const a = await s.nora.post('/api/hris/me/ld/applications', { trainingId: x.id, idpItemId: r.need.itemId, reason: 'Need.' });
  await s.hr.post(`/api/hris/ld/applications/${a.id}/approve`, {});
  await s.hr.post(`/api/hris/ld/applications/${a.id}/complete`, {});
  idp = s.data.ldIdps.find((i) => i.id === idp.id);
  const objective = idp.items.find((it) => it.id === r.need.itemId).objective;
  await s.hr.put('/api/hris/perf/settings', { requiredRating: 'very-satisfactory' });
  const v = await s.hr.put(`/api/hris/perf/ratings/${r.id}`, { remarks: 'Trained', need: { competency: 'Filing', activity: 'Coaching', targetDate: '2026-12-31' } });
  assert.equal(v.idpItem.done, true);
  assert.equal(idp.items.find((it) => it.id === r.need.itemId).objective, objective, 'a Done item keeps its objective');
  // A clearance completed before its date: Active up to and on the date, then Inactive (the sweep, or looking at it).
  let c = await s.hr.post(`/api/hris/employees/${s.benEmp.id}/clearance`, { separationDate: '2026-12-31', reason: 'Resignation', offices: ['Library'] });
  c = await s.hr.post(`/api/hris/clearances/${c.id}/offices/${c.offices[0].id}`, { status: 'cleared', signedBy: 'Chief Librarian', date: '2026-12-01' });
  c = await s.hr.post(`/api/hris/clearances/${c.id}/files`, { file: { name: 'f.pdf', data: PDF } });
  await s.hr.post(`/api/hris/clearances/${c.id}/complete`, {});
  const ben = () => s.data.employees.find((e) => e.id === s.benEmp.id);
  assert.equal(ben().status, 'Active');
  s.clock.set('2026-12-31T08:00:00');
  await s.hr.get('/api/hris/clearances');
  assert.equal(ben().status, 'Active', 'the last day of service is still served');
  s.clock.set('2027-01-01T08:00:00');
  await s.hr.get('/api/hris/clearances');
  assert.deepEqual([ben().status, ben().separationDate], ['Inactive', '2026-12-31']);
  assert.equal(s.data.clearances.find((y) => y.id === c.id).history.at(-1).action, 'record closed');
  // Restore: a need is kept only when its item points back; a stray fromRating is unmarked; a second open clearance is cancelled.
  const copy = structuredClone(s.data);
  copy.perfRatings.push({ ...structuredClone(copy.perfRatings[0]), id: 'twin', period: '2025-2' });
  const benIdp = { id: 'benidp', employeeId: s.benEmp.id, year: 2026, status: 'draft', items: [{ id: 'stray', competency: 'X', activity: 'Y', fromRating: r.id }] };
  copy.ldIdps.push(benIdp);
  copy.clearances.push({ ...structuredClone(copy.clearances[0]), id: 'open1', status: 'open' }, { ...structuredClone(copy.clearances[0]), id: 'open2', status: 'open' });
  restoreLd(copy);
  restorePerf(copy);
  restoreClearances(copy);
  assert.equal(copy.perfRatings.find((y) => y.id === r.id).need.itemId, r.need.itemId);
  assert.equal(copy.perfRatings.find((y) => y.id === 'twin').need.itemId, null);
  assert.equal(copy.ldIdps.find((i) => i.id === 'benidp').items[0].fromRating, undefined);
  assert.deepEqual(copy.clearances.filter((y) => y.id.startsWith('open')).map((y) => y.status), ['open', 'cancelled']);
});

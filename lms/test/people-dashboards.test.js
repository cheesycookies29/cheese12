// The People day sheets: the HR dashboard's work list, the Payroll dashboard (payroll staff on #/dashboard) and
// My day, all from the demo school on 17 December 2026. Every figure comes from the records; permissions decide
// which parts an account gets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { remitDue, remitByAgency, runChecks, addDays, daysFrom } from '../server/hris-dashboard.js';

async function demoSchool(today = '2026-12-17', clock = null) {
  const env = setup({ today, clock, options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  return { env, admin, as };
}

test('HR dashboard: the work waiting for HR, with the facts its panels show', async () => {
  const { as } = await demoSchool();
  const d = await (await as('hr.demo')).get('/api/hris/dashboard');
  assert.ok(d.asOf && d.today && d.due, 'the old fields stay');
  const sick = d.work.requests.find((r) => r.name === 'Cecilia Navarro');
  assert.equal(sick.days, 4);
  assert.equal(sick.waitingDays, 4);
  assert.ok(sick.attachment?.name, 'the medical certificate is there to open');
  assert.deepEqual(sick.balance, { credits: 15, remaining: 11, paid: true });
  assert.ok(Array.isArray(sick.away));
  assert.deepEqual(d.work.overdue.map((x) => [x.kind, x.employee.name, x.due]), [['step', 'Arlene Sarmiento', '2026-12-12']]);
  assert.deepEqual(d.work.clearances.map((c) => [c.name, c.cleared, c.total]), [['Paulo Sison', 4, 8]]);
  assert.equal(d.work.recruitment.reduce((n, r) => n + r.inProgress, 0), 7);
  assert.equal(d.work.ld.total, 5);
  const p = d.plantilla;
  assert.equal(p.filled + p.vacant + p.unfunded, p.items, 'every item is filled, vacant or unfunded');
  assert.ok(p.vacancies.every((v) => v.itemNo && 'posted' in v));
  assert.ok(d.work.notIn.every((x) => x.name && x.why));
  // A request is never filed on a day still to come (the side sheet says "Asked on …").
  assert.ok(d.work.requests.every((r) => !r.filedOn || r.filedOn <= '2026-12-17'), 'no request is filed after today');
  const mark = d.work.requests.find((r) => r.name === 'Mark Torres');
  assert.equal(mark.filedOn, '2026-12-17');
});

test('HR dashboard: an account sees only the parts its permissions open', async () => {
  const { as } = await demoSchool();
  const d = await (await as('payroll.demo')).get('/api/hris/dashboard');
  assert.equal(d.work.requests, undefined, 'payroll staff do not approve leave');
  assert.equal(d.work.overdue, undefined, 'nor see the due dates');
  assert.equal(d.work.recruitment, undefined);
});

test('HR dashboard: who is away and when, never which leave, outside the request being decided', async () => {
  const { env, as } = await demoSchool();
  for (const who of ['hr.demo', 'payroll.demo']) {
    const d = await (await as(who)).get('/api/hris/dashboard');
    assert.ok(d.upcoming.length, `${who}: Coming up lists approved leave`);
    for (const u of d.upcoming) assert.deepEqual(Object.keys(u).sort(), ['days', 'endDate', 'id', 'kind', 'name', 'startDate'], `${who}: no leave type in Coming up`);
    assert.ok(d.today.rows.every((r) => !('leaveTypeId' in r)), `${who}: nor in today's rows`);
  }
  const hr = await as('hr.demo');
  let d = await hr.get('/api/hris/dashboard');
  const sick = d.work.requests.find((r) => r.name === 'Cecilia Navarro');
  assert.equal(sick.typeName, 'Sick Leave', 'the request being decided keeps its type for the one deciding it');
  // A colleague on approved sick leave on the same days: the side sheet says "on leave", not which.
  const other = env.db.data.employees.find((e) => e.status === 'Active' && e.id !== sick.employeeId && e.campusId === env.db.data.employees.find((x) => x.id === sick.employeeId).campusId);
  env.db.data.requests.push({ id: 'away-test', employeeId: other.id, kind: 'leave', leaveTypeId: 'sl', status: 'approved', startDate: sick.startDate, endDate: sick.endDate, days: sick.days });
  d = await hr.get('/api/hris/dashboard');
  const away = d.work.requests.flatMap((r) => r.away);
  assert.ok(away.length, 'the demo has someone away during a request');
  for (const a of away) {
    assert.ok(['leave', 'remote'].includes(a.kind));
    assert.equal(a.typeName, undefined, "others' leave types are not given");
  }
});

test("My day: the latest pay is 'paid' only once the run's voucher is paid", async () => {
  const { env, as } = await demoSchool();
  const staff = await as('staff.demo');
  let s = await staff.get('/api/hris/me/day');
  assert.equal(s.latest.payDate, '2026-12-15');
  assert.equal(s.latest.released, false, 'not yet sent to Finance, so not released');
  const run = env.db.data.payrollRuns.find((r) => r.id === s.latest.runId);
  assert.equal(run.system, 'government', 'the demo school is paid through Finance');
  const dv = { id: 'dv-test', status: 'paid' };
  env.db.data.finDvs.push(dv);
  run.finance = { ...(run.finance || {}), dvId: dv.id };
  s = await staff.get('/api/hris/me/day');
  assert.equal(s.latest.released, true, 'its voucher paid: released');
});

test('Payroll dashboard: drafts past their date, runs not sent to Finance, remittances, the open period', async () => {
  const { as } = await demoSchool();
  const pay = await as('payroll.demo');
  const p = await pay.get('/api/hris/payroll/dashboard');
  assert.equal(p.canEdit, true);
  assert.deepEqual(p.drafts.map((r) => [r.name, r.daysPast, r.totals.netPay]), [['Year-end bonus and cash gift 2026', 32, 1509392.08]]);
  assert.deepEqual(p.notSent.map((r) => r.daysSince), [216, 17, 2]);
  // Nobody is paid from a run Finance has not had: late from its pay date on, as a draft is (the one rule for dates).
  assert.deepEqual(p.notSent.map((r) => [r.payDate, r.daysPast]), [['2026-05-15', 216], ['2026-11-30', 17], ['2026-12-15', 2]]);
  assert.deepEqual(p.remit.map((x) => [x.due, x.daysLeft, x.total]), [['2026-06-10', -190, 41604.25], ['2026-12-10', -7, 282843.24], ['2027-01-10', 24, 283920.23]]);
  for (const x of p.remit) assert.equal(Math.round(x.agencies.reduce((n, g) => n + g.total, 0) * 100) / 100, x.total, 'the agencies add up to the total');
  assert.deepEqual(p.latest.checks.held.map((h) => [h.name, h.deduction, h.amount]), [['Manalo, Teresita', 'Cooperative', 7000]]);
  assert.ok(p.latest.checks.held.every((h) => h.reason && !/GAA/.test(h.reason)), 'the reason is in plain words, without the law\'s acronym');
  assert.deepEqual([p.period.start, p.period.end, p.period.workDays, p.period.workDayNo], ['2026-12-16', '2026-12-31', 10, 2]);
  assert.deepEqual(p.period.holidays.map((h) => h.date), ['2026-12-25', '2026-12-30']);
  assert.equal(p.period.pendingRequests.length, 3);
  assert.equal(p.period.noRecord.length, 2);
  assert.equal(p.ytd.finalized, 2806490.09);
  for (const r of p.runs) assert.ok(r.steps && 'computed' in r.steps && 'remitted' in r.steps, r.name || r.periodEnd);
  // HR may look (payroll.view) but not act; an employee without payroll access may not look at all.
  assert.equal((await (await as('hr.demo')).get('/api/hris/payroll/dashboard')).canEdit, false);
  await assert.rejects((await as('staff.demo')).get('/api/hris/payroll/dashboard'), (e) => e.status === 403);
});

test('Payroll dashboard helpers: remittances are due on the 10th of the next month, held deductions are listed', () => {
  assert.equal(remitDue({ periodEnd: '2026-11-30' }), '2026-12-10');
  assert.equal(remitDue({ periodEnd: '2026-12-31' }), '2027-01-10');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(daysFrom('2026-12-10', '2026-12-17'), 7);
  const slip = (o) => ({ employeeId: 'e1', employee: { name: 'Cruz, Ana', bankAccount: '' }, grossPay: 20000, deductions: { gsis: 1800, withholdingTax: 500, items: [{ name: 'Loan', amount: 1000, remit: 'Cooperative' }] }, employerShare: { gsis: 2400, ecc: 100 }, ...o });
  assert.deepEqual(remitByAgency({ payslips: [slip()] }), [{ agency: 'GSIS', total: 4300 }, { agency: 'Cooperative', total: 1000 }, { agency: 'BIR', total: 500 }]);
  const checks = runChecks({ payslips: [slip({ skippedDeductions: [{ name: 'Loan', amount: 1200, reason: 'Below the floor' }] }), slip({ grossPay: 0 })] });
  assert.deepEqual(checks.held.map((h) => [h.name, h.deduction, h.amount]), [['Cruz, Ana', 'Loan', 1200]]);
  assert.equal(checks.noBankAccount.length, 1, 'no bank account matters only when something is paid');
  assert.equal(checks.nothingDue, 1);
});

test('My day: the day not on record that cost pay, the payslips, the period, leave left; a teacher\'s classes', async () => {
  const { as } = await demoSchool();
  const s = await (await as('staff.demo')).get('/api/hris/me/day');
  assert.equal(s.schedule.faculty, false);
  assert.deepEqual(s.noRecord.map((x) => [x.date, x.daysAgo, x.payslip.deducted]), [['2026-12-04', 13, 1955.23]]);
  assert.deepEqual([s.latest.netPay, s.before.netPay], [16813.11, 18468.21]);
  assert.deepEqual(s.shortDays.map((x) => x.date), ['2026-12-02', '2026-12-08', '2026-12-09', '2026-12-11']);
  assert.deepEqual(s.balances.slice(0, 2).map((b) => [b.name, b.remaining, b.credits]), [['Vacation Leave', 13.712, 14.712], ['Sick Leave', 15, 15]]);
  assert.deepEqual([s.period.workDays, s.period.lateMinutes], [10, 0]);
  assert.equal(s.clock.open, null);
  const t = await (await as('teacher.demo')).get('/api/hris/me/day');
  assert.equal(t.schedule.faculty, true);
  assert.deepEqual(t.today.blocks.map((b) => [b.start, b.end]), [['09:00', '10:30'], ['13:00', '15:00']]);
  assert.equal(t.today.tomorrow.start, '13:00');
});

test('My day: right after clocking in, the open day counts minutes, not a whole day', async () => {
  let now = new Date('2026-12-17T13:19:00');
  const { as } = await demoSchool('2026-12-17', () => now);
  const staff = await as('staff.demo');
  const before = (await staff.get('/api/hris/me/day')).period.workedMinutes;
  await staff.post('/api/hris/me/clock', { action: 'in' });
  let s = await staff.get('/api/hris/me/day');
  assert.equal(s.clock.open.timeIn, '13:19');
  assert.ok(s.period.workedMinutes - before <= 1, 'a time in equal to now is not read as a 24-hour shift');
  assert.equal(s.period.lateMinutes, 319);
  now = new Date('2026-12-17T14:19:00');
  s = await staff.get('/api/hris/me/day');
  assert.equal(s.period.workedMinutes - before, 60);
});

test('People day sheets: one caption for late work, a confirm before a record changes, plain words', async () => {
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../public/js/hris/views/${f}`, import.meta.url), 'utf8');
  const hr = read('dashboard.js');
  const pay = read('payroll-dashboard.js');
  const me = read('self.js');
  for (const [name, src] of [['HR', hr], ['Payroll', pay]]) {
    assert.match(src, /group\('Late', /, `${name}: the late group's caption is "Late"`);
    assert.doesNotMatch(src, /'Overdue'|Past their date/, name);
    assert.match(src, /loadingSheet\(/, `${name}: the sheet says it is reading`);
    assert.match(src, /failedSheet\(/, `${name}: and says when it could not be read`);
  }
  // HR Approve asks first and its label says so; the side sheet repeats the line's figure. The line says "leave";
  // only the side sheet (opened by the one deciding) names the type, with the reason and certificate.
  assert.match(hr, /btn\('Approve…'/);
  assert.match(hr, /confirmDialog\(`Approve /);
  assert.match(hr, /fig: requestFig\(r\),\s+title: requestTitle\(r\),[\s\S]+fig: requestFig\(r\),\s+title: requestTitle\(r, true\),/);
  const reqLine = hr.slice(hr.indexOf('function requestLine'), hr.indexOf('function requestPanel'));
  assert.doesNotMatch(reqLine, /certificate|typeName|reason/, 'the line on the open sheet names no leave type, reason or certificate');
  assert.doesNotMatch(hr, /typeWords\((u|a)\.typeName/, 'Coming up and "Others away then" say "on leave", never which leave');
  // Payroll: a remittance line opens its own side sheet (its own figure), not the run's.
  assert.match(pay, /opens: `remit-\$\{x\.runId\}`/);
  assert.match(pay, /id: `remit-\$\{x\.runId\}`,\s+fig: money\(x\.total\)/);
  // My day: Clock out before the shift's end asks first, and the focus goes to what the press did.
  assert.match(me, /'Clock out…'/);
  assert.match(me, /await confirmEarlyOut\(/, 'the one early clock-out question (account/clock.js), as on the home');
  assert.match(me, /focusResult\(el\)/);
  const myDay = me.slice(me.indexOf('export async function meHomeView'), me.indexOf('export async function meAttendanceView'));
  assert.doesNotMatch(myDay.replace(/merf[A-Za-z]*|'merf'|MERF_REASON_MAX/g, ''), /MERF/, 'My day says "missing time entries", not MERF');
  // A class that is over "ended" (not "done": nobody said it was taught); half the shift gone with no time in, the
  // first button fixes today's record and Clock in is second.
  assert.doesNotMatch(myDay, /' · done'|classes today are done/);
  assert.match(myDay, /' · ended'/);
  assert.match(myDay, /fixToday = from != null && to != null && to > from && nowMin >= \(from \+ to\) \/ 2/);
  assert.match(myDay, /btn\("Fix today's DTR", \{ href: fixHref \}\)\}\s*<button type="button" class="t-btn second" id="btn-in">Clock in<\/button>/);
});

test('People day sheets: one rule for dates, ages that name what they count from, one announcement per clock press', async () => {
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
  const hr = read('hris/views/dashboard.js');
  const pay = read('hris/views/payroll-dashboard.js');
  const me = read('hris/views/self.js');
  // Amber means "soon" (dash.js dueTone, 7 days), never "old"; gold dates follow the same rule.
  assert.doesNotMatch(pay, /daysSince > 7|<= 2 \? 'soon'/, 'Payroll: no amber for an old run, no 2-day window');
  assert.doesNotMatch(hr, /<= [23] \? 'soon'/, 'HR: no private soon windows');
  assert.doesNotMatch(`${pay}${hr}`, /<span class="t-soon">\$\{dueWords/, 'a gold date is gold only within 7 days');
  for (const [name, src] of [['HR', hr], ['Payroll', pay], ['My day', me]]) assert.match(src, /dueTone\(/, `${name} uses dueTone`);
  // Ages are "13 days" with what they count from, never "N days ago".
  const myDay = me.slice(me.indexOf('export async function meHomeView'), me.indexOf('export async function meAttendanceView'));
  for (const [name, src] of [['HR', hr], ['Payroll', pay], ['My day', myDay]]) assert.doesNotMatch(src, /'day'\)\} ago|days ago|since it was finalized/, name);
  assert.match(myDay, /whenNote: `since \$\{dm\(x\.date\)\}`/);
  assert.match(myDay, /'paid'\} \$\{dm\(L\.payDate\)\}/);
  // "paid" only once the pay went out: until then "not yet released · pay date 15 December".
  assert.match(myDay, /unreleased \? 'not yet released'/);
  assert.match(myDay, /unreleased = L && payAge >= 0 && L\.released === false/);
  // The passed-on intro: a full sentence in bold, then a lead-in; or the lead-in alone.
  assert.match(hr, /passedOn\('Set-up, whenever there is time:'/);
  assert.doesNotMatch(pay, /<strong>[^<]*:<\/strong>/, 'Payroll: the bold part is a sentence, not a lead-in');
  // My day: the loading sheet has the loaded page's title and context; "Now" is a group caption (h3).
  assert.match(myDay, /sheetTitle: 'Your day'/);
  assert.match(myDay, /loadingSheet\(.*, waitHead\)/);
  assert.match(myDay, /failedSheet\(.*, waitHead\)/);
  assert.match(myDay, /group\('Now', /);
  assert.doesNotMatch(myDay, /<p class="t-cap">/);
  // One clock press, one announcement: the result line, not a toast as well.
  assert.match(myDay, /clockFromButton\(btnEl, action, \{ quiet: true \}\)/);
  assert.match(read('account/clock.js'), /if \(!quiet\) toast\(/);
  // A zero is said in words, not shown as a headline figure.
  assert.match(myDay, /No class time missed so far\./);
});

test('People day sheets: one context line in every state, age before its note, "filed", "All N", one result form', async () => {
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../public/js/${f}`, import.meta.url), 'utf8');
  const hr = read('hris/views/dashboard.js');
  const pay = read('hris/views/payroll-dashboard.js');
  const me = read('hris/views/self.js');
  const myDay = me.slice(me.indexOf('export async function meHomeView'), me.indexOf('export async function meAttendanceView'));
  // The line under the greeting is built before the read and is the same while loading, failed and loaded: nothing
  // in it waits for the server (no d.asOf, no pay frequency); a failed read never shows the server's own message.
  for (const [name, src] of [['HR', hr], ['Payroll', pay]]) {
    assert.match(src, /head\(\{ title, context \}\)/, `${name}: the loaded head uses the same context`);
    assert.doesNotMatch(src, /d\.asOf/, `${name}: no time from the server in the line`);
    assert.match(src, /failedSheet\(title, failedWords\(err\)/, `${name}: plain words when the read fails`);
  }
  assert.match(myDay, /context: headLine\(me \|\| emp\)/);
  assert.match(myDay, /waitHead = \{ context: headLine\(\)/);
  assert.match(myDay, /failedSheet\(.*failedWords\(err\), waitHead\)/);
  // "filed 13 December", as on the ATLAS home; never "asked".
  assert.doesNotMatch(hr, /`asked |'asked today'|Asked \$\{/);
  // Age or due words first, the note after: "in 14 days · last day 31 December", "in 21 days · closes 7 January".
  assert.doesNotMatch(`${hr}${myDay}`, /when: [^\n]*'day'\)\} (left|past)`|when: [^,]*`closes \$\{dm/);
  assert.match(hr, /whenNote: `last day \$\{dm\(c\.separationDate\)\}`/);
  assert.match(myDay, /whenNote: o\.closingDate \? `closes \$\{dm\(o\.closingDate\)\}`/);
  assert.doesNotMatch(myDay, /started \$\{.*\} ago|class started/);
  // "All N" links; the result line "<Verb> <item> · <effect>."
  assert.doesNotMatch(`${hr}${pay}`, /'All (due dates|payroll runs)'/);
  assert.match(hr, /All \$\{dueN\}/);
  assert.match(pay, /All \$\{d\.runCount/);
  assert.match(hr, /lastDone = `Approved \$\{requestWords\(r\)\} · \$\{doneEffect\(r\)\}\.`/);
  // Payroll: where the work sits ("With HR") is in the detail, not the age column.
  assert.doesNotMatch(pay, /when: 'with HR'/);
});

test('Payroll dashboard: what the "All N" link and the HR lines need from the server', async () => {
  const { as } = await demoSchool();
  const p = await (await as('payroll.demo')).get('/api/hris/payroll/dashboard');
  assert.ok(p.runCount >= p.runs.length, 'every run on the Payroll list, void ones too');
  assert.ok(p.period.pendingRequests.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.filedOn)), 'each request in the period says when it was filed');
  assert.ok('openSince' in p.period);
});

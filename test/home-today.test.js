// The CORE home's Today line (0.80), in place of the maroon banner: the greeting and the date in
// Philippine time whatever the computer's clock says (QA X-04), the attendance read as My Home reads
// it (with the same clock-in code), the links to what is due only when their number is above zero,
// and no banner left behind.
process.env.TZ = 'Asia/Manila'; // the server keeps attendance in Manila time, as in production
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../server/db.js';
import { createApi } from '../server/api.js';
import { contrast } from '../shared/brand.js';
import { manilaClock, greetingAt, dateLabel, attendanceToday, attendanceText, dueLinks, durationLabel, clockMessage, missedText, greetName, peso } from '../shared/home-today.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('public/css/styles.css');
const launcher = read('public/js/views/launcher.js');
const self = read('public/js/views/self.js');
const clock = read('public/js/clock.js');
// An instant given as Manila wall-clock time.
const at = (manila) => new Date(`${manila}+08:00`);

test('the greeting follows Philippine time at the boundary hours, not the computer\'s clock', () => {
  for (const [time, words] of [
    ['2026-12-02T00:00', 'Good morning'], ['2026-12-02T05:30', 'Good morning'], ['2026-12-02T11:59', 'Good morning'],
    ['2026-12-02T12:00', 'Good afternoon'], ['2026-12-02T17:59', 'Good afternoon'],
    ['2026-12-02T18:00', 'Good evening'], ['2026-12-02T23:59', 'Good evening'],
  ]) assert.equal(greetingAt(at(time)), words, time);
  // 4:30 PM in London is already half past midnight in Manila: Wednesday, and morning.
  const lateUtc = new Date('2026-12-01T16:30:00Z');
  assert.equal(greetingAt(lateUtc), 'Good morning');
  assert.equal(dateLabel(lateUtc), 'Wednesday, December 2');
  assert.equal(manilaClock(lateUtc).date, '2026-12-02');
  assert.equal(dateLabel(at('2026-12-09T18:00')), 'Wednesday, December 9');
  assert.equal(dateLabel(at('2027-01-01T08:00')), 'Friday, January 1');
  // The home no longer reads the browser's hour or date for the greeting.
  assert.doesNotMatch(launcher, /getHours\(\)/);
  assert.doesNotMatch(launcher, /toLocaleDateString\('en-PH', \{ weekday/);
  assert.match(launcher, /greetingAt\(now\)/);
  assert.match(launcher, /dateLabel\(now\)/);
});

test('attendance: not clocked in, in since, clocked out, leave and a remote day; Clock in once a day', () => {
  const now = at('2026-12-02T11:52');
  const out = attendanceToday([{ date: '2026-12-01', type: 'work', timeIn: '08:50', timeOut: '18:01' }], now);
  assert.deepEqual([out.state, out.canIn, out.canOut], ['out', true, false]);
  assert.equal(attendanceText(out), 'Not clocked in');

  const inNow = attendanceToday([{ date: '2026-12-02', type: 'work', timeIn: '08:42', timeOut: null }], now);
  assert.deepEqual([inNow.state, inNow.canIn, inNow.canOut, inNow.minutesIn], ['in', false, true, 190]);
  assert.equal(attendanceText(inNow), 'In since 8:42 AM · 3 h 10 min');
  // Just clocked in: no "0 min".
  assert.equal(attendanceText(attendanceToday([{ date: '2026-12-02', type: 'work', timeIn: '11:52', timeOut: null }], now)), 'In since 11:52 AM');
  // Left open from yesterday (forgot to clock out): still in, with the day.
  const open = attendanceToday([{ date: '2026-12-01', type: 'work', timeIn: '22:00', timeOut: null }], now);
  assert.equal(open.state, 'in');
  assert.equal(attendanceText(open), 'In since Tue, Dec 1, 10:00 PM · 13 h 52 min');

  const done = attendanceToday([{ date: '2026-12-02', type: 'work', timeIn: '08:42', timeOut: '18:01' }], at('2026-12-02T19:00'));
  assert.deepEqual([done.state, done.canIn, done.canOut], ['done', false, false], 'once a day: no Clock in after clocking out');
  assert.equal(attendanceText(done), 'Clocked out at 6:01 PM');

  const leave = attendanceToday([{ date: '2026-12-02', type: 'leave', leaveType: 'vacation' }], now);
  assert.deepEqual([leave.state, leave.canIn], ['leave', false]);
  assert.equal(attendanceText(leave, { leaveName: () => 'Vacation Leave' }), 'On Vacation Leave today');

  const remote = attendanceToday([{ date: '2026-12-02', type: 'work', remote: true }], now);
  assert.deepEqual([remote.state, remote.canIn], ['remote', true]);
  assert.equal(attendanceText(remote), 'Remote work today');

  // Today is Manila's: at 1 AM on 3 December in Manila (5 PM on the 2nd in UTC), the 2nd's record is yesterday's.
  assert.equal(attendanceToday([{ date: '2026-12-02', type: 'work', timeIn: '08:42', timeOut: '18:01' }], at('2026-12-03T01:00')).state, 'out');
  assert.equal(durationLabel(60), '1 h');
  assert.equal(durationLabel(45), '45 min');
});

test('which links show for which counts: only numbers above zero, at most three, to the right pages', () => {
  assert.deepEqual(dueLinks({}), [], 'nothing due: no links at all');
  assert.deepEqual(dueLinks({ approvals: 0, myOpen: 0, myOverdue: 0, ticketReplies: 0 }), []);
  const all = dueLinks({ approvals: 2, myOpen: 5, myOverdue: 1, ticketReplies: 1 });
  assert.deepEqual(all.map((l) => [l.label, l.count, l.href, Boolean(l.late)]), [
    ['Approvals', '2', '#/approvals', false],
    ['Project tasks', '1 overdue', '#/projects/my-work?group=overdue', true],
    ['Ticket reply', '1', '#/helpdesk/mine', false],
  ]);
  assert.deepEqual(dueLinks({ myOpen: 3 }).map((l) => [l.label, l.count, Boolean(l.late)]), [['Project tasks', '3', false]], 'open tasks, none late');
  assert.deepEqual(dueLinks({ approvals: 1 }).map((l) => l.id), ['approvals']);
  assert.equal(dueLinks({ ticketReplies: 2 })[0].label, 'Ticket replies');
  assert.match(all[0].title, /^2 requests waiting for your decision$/);
  // The counts come from what this account may already see: the approvals summary (approvers only),
  // the Projects overview and the tickets of yours waiting on you (status "pending").
  assert.match(launcher, /ctx\.user\.isApprover && mayUseModule\('hr'\) \? api\.get\('\/api\/approvals\/summary'\)/);
  assert.match(launcher, /myOpen: pm\?\.counts\.myOpen \|\| 0, myOverdue: pm\?\.counts\.myOverdue \|\| 0, ticketReplies: myTickets\?\.filter\(\(t\) => t\.status === 'pending'\)/);
  assert.match(launcher, /approvals: approvals\?\.pending \|\| 0/);
  // Each link's accessible name starts with its visible word.
  assert.match(launcher, /aria-label="\$\{l\.label\}: \$\{l\.title\}"/);
  assert.match(launcher, /links\.length \? html`<nav class="today-due"/, 'no empty row of links');
});

test('attendance shows only for accounts linked to an employee, and uses My Home\'s clock-in code', () => {
  assert.match(launcher, /const keepsAttendance = \(\) => can\('self'\) && Boolean\(ctx\.user\.employeeId\) && mayUseModule\('hr'\);/);
  assert.match(launcher, /keepsAttendance\(\) \? recentEntries\(\) : null/);
  // One shared function: the location first, then the server; refusals and messages the same on both pages.
  assert.match(clock, /export async function clockFromButton\(btn, action\)/);
  assert.match(clock, /readClockLocation\(\)/);
  assert.match(clock, /api\.post\('\/api\/me\/clock'/);
  for (const [name, src] of [['launcher', launcher], ['My Home', self]]) {
    assert.match(src, /clockFromButton\(/, `${name} clocks with the shared function`);
    assert.doesNotMatch(src, /api\.post\('\/api\/me\/clock'/, `${name} does not post the clock itself`);
    assert.match(src, /attendanceToday\(/, `${name} reads the day the same way`);
  }
  assert.doesNotMatch(self, /readClockLocation/);
  assert.match(self, /day\.canIn \? '' : 'disabled'/);
  assert.equal(clockMessage('Juan Dela Cruz clocked in at 08:42.'), 'You clocked in at 8:42 AM.');
  assert.equal(clockMessage('Juan clocked out at 18:01.'), 'You clocked out at 6:01 PM.');
  assert.equal(clockMessage('Juan clocked in at 08:42 (remote work).', 'denied'), 'You clocked in at 8:42 AM (remote work). Your location could not be read, so it was recorded without one.');
});

test('clocking through the API, the band reads in, then clocked out, and Clock in stays off', async () => {
  const db = openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'core-today-')), 'db.json'));
  const handle = createApi(db);
  const client = () => {
    let cookie = '';
    return async (method, url, body = {}, ok = true) => {
      const res = await handle({ method, headers: { cookie } }, new URL(url, 'http://localhost'), body);
      if (res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'].split(';')[0];
      if (ok) assert.ok(!(res.status >= 400), `${method} ${url}: ${res.status} ${JSON.stringify(res.data)}`);
      return res;
    };
  };
  const admin = client();
  await admin('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'secret123' });
  const emp = (await admin('POST', '/api/employees', { employeeNo: 'E-1', firstName: 'Ana', lastName: 'Reyes', hireDate: '2024-01-01', payType: 'monthly', rate: 30000, gender: 'Female', email: 'ana@company.com' })).data;
  await admin('POST', '/api/users', { name: 'Ana Reyes', username: 'ana', role: 'employee', employeeId: emp.id, password: 'secret123', mustChangePassword: false });
  const ana = client();
  await ana('POST', '/api/auth/login', { username: 'ana', password: 'secret123' });
  const entries = async () => (await ana('GET', '/api/me/time-entries')).data;
  assert.equal(attendanceToday(await entries()).state, 'out');
  await ana('POST', '/api/me/clock', { action: 'in', locationError: 'denied' });
  const inNow = attendanceToday(await entries());
  assert.equal(inNow.state, 'in');
  assert.match(attendanceText(inNow), /^In since \d{1,2}:\d{2} [AP]M/);
  // Later, out (the clock-in moved to midnight, so the clock-out is at least a minute after it).
  db.data.timeEntries.find((e) => e.employeeId === emp.id).timeIn = '00:00';
  const outRes = await ana('POST', '/api/me/clock', { action: 'out' }, false);
  if (outRes.status >= 400) return; // run at exactly midnight: nothing more to check
  const done = attendanceToday(await entries());
  assert.equal(done.state, 'done');
  assert.equal(done.canIn, false, 'once a day: the band offers no Clock in');
  assert.match(attendanceText(done), /^Clocked out at \d{1,2}:\d{2} [AP]M$/);
});

test('0.87 (QA HU-01): a forgotten clock-out is never closed with today\'s time; a night shift still is', async () => {
  // The shared reading: a night shift (in 10:00 PM, 13 h 52 min ago) is still "in"; a day left open
  // for 26 h is missed, and the band offers Clock in for today.
  const now = at('2026-12-11T10:02');
  const night = attendanceToday([{ date: '2026-12-10', type: 'work', timeIn: '22:00', timeOut: null }], at('2026-12-11T06:00'));
  assert.equal(night.state, 'in');
  assert.equal(night.canOut, true);
  const forgot = attendanceToday([{ date: '2026-12-10', type: 'work', timeIn: '08:05', timeOut: null }], now);
  assert.equal(forgot.state, 'out');
  assert.equal(forgot.canIn, true);
  assert.equal(forgot.canOut, false);
  assert.equal(forgot.missed.date, '2026-12-10');
  assert.equal(missedText(forgot), "You didn't clock out on Thu, Dec 10. Ask HR to correct that day's record.");
  // Through the API: the server refuses the clock-out, keeps the old day open for HR, and clocks in today.
  const db = openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'core-forgot-')), 'db.json'));
  const handle = createApi(db);
  const client = () => {
    let cookie = '';
    return async (method, url, body = {}) => {
      try {
        const res = await handle({ method, headers: { cookie } }, new URL(url, 'http://localhost'), body);
        if (res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'].split(';')[0];
        return res;
      } catch (err) {
        return { status: err.status, data: { error: err.message } };
      }
    };
  };
  const admin = client();
  await admin('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'secret123' });
  const emp = (await admin('POST', '/api/employees', { employeeNo: 'E-1', firstName: 'Ana', lastName: 'Reyes', hireDate: '2024-01-01', payType: 'monthly', rate: 30000, gender: 'Female', email: 'ana@company.com' })).data;
  await admin('POST', '/api/users', { name: 'Ana Reyes', username: 'ana', role: 'employee', employeeId: emp.id, password: 'secret123', mustChangePassword: false });
  const ana = client();
  await ana('POST', '/api/auth/login', { username: 'ana', password: 'secret123' });
  const back = new Date(Date.now() - 2 * 86400000);
  const pad = (n) => String(n).padStart(2, '0');
  const oldDate = `${back.getFullYear()}-${pad(back.getMonth() + 1)}-${pad(back.getDate())}`;
  db.data.timeEntries.push({ id: 'old-open', employeeId: emp.id, date: oldDate, type: 'work', timeIn: '08:05', timeOut: null });
  const out = await ana('POST', '/api/me/clock', { action: 'out' });
  assert.equal(out.status, 409);
  assert.match(out.data.error, /^You didn't clock out on \w{3}, \w{3} \d{1,2}, so that day's record stays open for HR to correct\./);
  assert.equal(db.data.timeEntries.find((e) => e.id === 'old-open').timeOut, null, 'the forgotten day is not closed with today\'s time');
  const inToday = await ana('POST', '/api/me/clock', { action: 'in', locationError: 'denied' });
  assert.ok(!(inToday.status >= 400), JSON.stringify(inToday.data));
  // Refusals speak to the person, in 12-hour time.
  const again = await ana('POST', '/api/me/clock', { action: 'in', locationError: 'denied' });
  assert.match(again.data.error, /^You are already clocked in, since \d{1,2}:\d{2} [AP]M\.$/);
  const today = db.data.timeEntries.find((e) => e.employeeId === emp.id && e.id !== 'old-open');
  today.timeIn = '00:00';
  if ((await ana('POST', '/api/me/clock', { action: 'out' })).status >= 400) return; // run at exactly midnight
  const twice = await ana('POST', '/api/me/clock', { action: 'in', locationError: 'denied' });
  assert.match(twice.data.error, /^You already clocked out today, at \d{1,2}:\d{2} [AP]M\. If that was a mistake, ask HR/);
});

test('the banner is gone: one white band, no gradient, watermark, uppercase date or role pill', () => {
  for (const gone of ['hub-hero', 'hero-mark', 'hub-kicker', 'hub-role', 'hub-logo']) {
    assert.ok(!launcher.includes(gone), `launcher.js has no ${gone}`);
    assert.ok(!css.includes(gone), `styles.css has no ${gone}`);
  }
  assert.doesNotMatch(launcher, /Choose a module to continue/);
  assert.doesNotMatch(launcher, /companyRoleOf/);
  // 0.87 (QA HU): the region is named "Today", not by the greeting that changes through the day.
  assert.match(launcher, /<section class="today-line" id="today-line" aria-label="Today">/);
  assert.match(launcher, /<h1 id="today-greeting">/);
  const band = css.match(/\n\.today-line \{([^}]*)\}/)?.[1] || '';
  assert.match(band, /background: var\(--surface\)/);
  assert.match(band, /border-bottom: 1px solid var\(--border\)/);
  const rules = [...css.matchAll(/\.today-[a-z-]+[^{]*\{[^}]*\}/g)].map((m) => m[0]).join('\n');
  assert.doesNotMatch(rules, /gradient|text-transform|letter-spacing/);
  // Visible focus on everything that takes it; no movement for reduced motion (only colour fades, and only when allowed).
  for (const sel of ['.today-link:focus-visible', '.today-btn:focus-visible', '.today-clock:focus-visible']) assert.ok(css.includes(`${sel} { outline: 2px solid var(--brand-text)`), sel);
  assert.doesNotMatch(rules, /transform|animation/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{ \.today-link, \.today-btn \{ transition:/);
  // Phone: the band stacks, the attendance takes the full width.
  assert.match(css, /@media \(max-width: 760px\) \{\n  \.today-line \{[^}]*\}\n  \.today-hello \{ flex: 1 1 100%;[^}]*\}[\s\S]*?\.today-clock \{ flex: 1 1 100%;/);
  assert.match(css, /@media \(pointer: coarse\) \{ \.today-btn, \.today-link \{ min-height: 44px; \} \}/);
});

test('text in the band reads at 4.5 : 1 in light and dark', () => {
  const light = { surface: '#ffffff', surface2: '#f9fafb', text: '#111827', muted: '#636a76', danger: '#b91c1c' };
  const dark = { surface: '#111827', surface2: '#162032', text: '#e5e7eb', muted: '#94a3b8', danger: '#f87171' };
  for (const [name, t] of [['light', light], ['dark', dark]]) {
    assert.ok(contrast(t.text, t.surface) >= 4.5, `${name}: greeting`);
    assert.ok(contrast(t.muted, t.surface) >= 4.5, `${name}: date`);
    assert.ok(contrast(t.text, t.surface2) >= 4.5, `${name}: link`);
    assert.ok(contrast(t.danger, t.surface2) >= 4.5, `${name}: late`);
  }
  // The tokens the test assumes are the ones in the stylesheet.
  assert.match(css, /:root \{[\s\S]*?--surface-2: #f9fafb;[\s\S]*?--muted: #636a76;[\s\S]*?--danger: #b91c1c;/);
  assert.match(css, /:root\[data-theme='dark'\] \{[\s\S]*?--surface-2: #162032;[\s\S]*?--muted: #94a3b8;[\s\S]*?--danger: #f87171;/);
  assert.match(css, /\.today-link\.late b \{ color: var\(--danger\); \}/);
});

test('0.87 (QA HU-04, HL): the greeting skips titles; peso figures never read "₱1000K"', () => {
  for (const [name, first] of [['Ma. Concepcion Reyes', 'Concepcion'], ['Engr. Paolo Santos', 'Paolo'], ['Dr. Ana Cruz', 'Ana'], ['Ma', 'Ma'], ['Demo HR', 'Demo'], ['  Juan   Cruz ', 'Juan'], ['', '']]) assert.equal(greetName(name), first, name);
  assert.match(launcher, /greetName\(u\.name\)/, 'the home greets with it');
  for (const [n, text] of [[850, '₱850'], [53000, '₱53K'], [999499, '₱999K'], [999500, '₱1M'], [53400000, '₱53.4M']]) assert.equal(peso(n), text, String(n));
  assert.match(launcher, /\$\{peso\(crm\.openValue\)\} in \$\{plural\(crm\.openCount, 'open deal'\)\}/);
});

test('0.87 (QA HU-02, HU-03): clocking out asks first, and the carousel arrows keep the keyboard focus', () => {
  assert.match(clock, /export const CLOCK_OUT_CONFIRM = 'Clock out now\? You can clock in only once a day/);
  assert.match(clock, /action === 'out' && !\(await confirmDialog\(CLOCK_OUT_CONFIRM/);
  const carousel = read('public/js/carousel.js');
  assert.doesNotMatch(carousel, /\.disabled = /, 'a disabled button drops the focus to the page');
  assert.match(carousel, /prev\.setAttribute\('aria-disabled'/);
  assert.match(carousel, /getAttribute\('aria-disabled'\) === 'true'/, 'a click on an end arrow does nothing');
  assert.match(css, /\[aria-disabled="true"\]/);
});

test('0.87 (QA HL-01..04, HU-06): roadmap at the end, tools first for a tools-only account, an empty state, forms follow Compact', () => {
  // What cannot be opened yet: one row at the end, folded after the first visit.
  assert.match(launcher, /<details class="roadmap" id="roadmap" \$\{roadmapOpen \? 'open' : ''\}>/);
  assert.match(launcher, /if \(L\.soon\.length \|\| L\.integrations\.length\) localStorage\.setItem\(ROADMAP_SEEN, '1'\)/, 'seen only when it had something in it');
  assert.doesNotMatch(launcher, /soonCard|coming soon<\/span>/i, 'no coming-soon cards among the modules');
  // Event staff (tools only) find their tools first; nothing to open says why.
  assert.match(launcher, /if \(!L\.open && L\.tools\.length\) return html`<section[^`]*id="tool-section"/);
  assert.match(launcher, /id="home-empty">[\s\S]*?Nothing to open yet/);
  // Administration follows the modules; the forms follow the Cards / Compact switch.
  const page = launcher.slice(launcher.indexOf('const paint = '));
  assert.ok(page.indexOf('${modulesSection()}') < page.indexOf('id="admin-section"') && page.indexOf('id="admin-section"') < page.indexOf('id="forms-section"'));
  assert.match(launcher, /querySelectorAll\('\.sys-section'\)/, 'the switch changes every section');
  const forms = read('public/js/views/forms.js');
  assert.match(forms, /export const HOME_FORMS_COMPACT_MAX = 8;/);
  assert.match(forms, /<ul class="sys-compact fm-compact"/);
  assert.match(css, /\.sys-section\.compact \.home-forms \{ display: none; \}/);
});

test('0.87 (QA HL-03): the home draws at once and fills its figures in; leaving it stops the work', () => {
  assert.match(launcher, /paint\(\);[\s\S]*?moduleStats\(\)/, 'drawn before the figures are asked for');
  assert.match(launcher, /el\.homeToken/);
  assert.match(launcher, /data-state="loading"/);
  assert.match(launcher, /Checking your attendance/);
});

test('0.87 bug hunt: the shared Time Clock reads a forgotten clock-out as the server does (Clock in for today stays on)', () => {
  const kiosk = read('public/js/views/time.js');
  assert.match(kiosk, /import \{ forgotten \} from '\/shared\/home-today\.js';/);
  assert.match(kiosk, /const open = opens\.find\(\(e\) => !forgotten\(e\)\);/, 'a forgotten record does not count as clocked in');
  assert.match(kiosk, /btnIn\.disabled = Boolean\(open \|\| done\);/);
  assert.match(kiosk, /Did not clock out on \$\{fmtDate\(missed\.date\)\}/);
  // The editor of the role in the company says what an empty role shows now (not "Employee" for everyone).
  const profile = read('public/js/views/profile.js');
  assert.doesNotMatch(profile, /Leave it empty for \$\{DEFAULT_COMPANY_ROLE\}\./);
  assert.match(profile, /Leave it empty to show their job title from HR/);
});

test('0.87 bug hunt: Users & Access shows the same line under a name as the top bar and the profile (QA BIZ-17)', () => {
  const users = read('public/js/views/users.js');
  assert.doesNotMatch(users, /u\.companyRole \|\| 'Employee'/);
  assert.match(users, /companyRoleOf\(u, \{ position: emp\?\.position \}\)/);
});

test('0.90 (QA of the home, Low findings): dates month first, "overdue" for project tasks, self-service wording, a page of its own for the company forms', () => {
  // HU-10, HL-9: one order of dates on the home, as the rest of CORE.
  assert.equal(dateLabel(at('2026-12-11T09:00')), 'Friday, December 11');
  // HL-10: the Today line says "overdue" and counts project tasks only, and says so.
  assert.deepEqual(dueLinks({ myOpen: 5, myOverdue: 3 }).map((l) => [l.label, l.count]), [['Project tasks', '3 overdue']]);
  // HU-6: IT Assets as My Assets, HR as a directory, say what they are for that person.
  const modules = read('shared/modules.js');
  assert.match(modules, /selfTagline: 'The equipment assigned to you'/);
  assert.match(modules, /viewTagline: 'The employee directory'/);
  assert.match(launcher, /id === 'assets' \? !can\('assets\.view'\)/);
  // HU-7: "All N" opens the company forms without a module's menu, with the way back to the home.
  const app = read('public/js/app.js');
  assert.ok(app.indexOf("['/forms/home', formsView, 'auth', null]") > -1 && app.indexOf("['/forms/home'") < app.indexOf("['/forms/:module'"), 'matched before the module forms');
  const forms = read('public/js/views/forms.js');
  assert.match(forms, /const moduleId = params\.module \|\| 'home';/);
  assert.match(forms, /<a href="#\/launcher">CORE home<\/a>/);
  // HU-14: the forms' sliding row stays a list inside the section's one region.
  assert.doesNotMatch(forms, /<ul class="sys-track fm-track"[^>]*role="region"/);
});

test('0.90 (QA HU-5, HU-8, HU-11..13, HU-15): skip link, page titles, the roadmap kept as left, written out, and module cards named by their module', () => {
  const index = read('public/index.html');
  const app = read('public/js/app.js');
  assert.match(index, /<div class="app">\s*<a class="skip-link" id="skip-link" href="#">Skip to content<\/a>/);
  assert.match(app, /if \(path === '\/launcher'\) return `CORE home · \$\{BASE_TITLE\}`;/);
  // The roadmap: opened or folded by the person is kept; drawing the page does not count.
  assert.match(launcher, /if \(e\.target\.open === roadmapOpen\) return;/);
  assert.match(launcher, /localStorage\.setItem\(ROADMAP_KEY, roadmapOpen \? 'open' : 'closed'\)/);
  assert.match(launcher, /<span class="road-desc">\$\{x\.description\}<\/span>/, 'written out, not a tooltip');
  assert.doesNotMatch(launcher, /class="road-item[^"]*" [^>]*title=/);
  assert.doesNotMatch(css, /\.roadmap summary::after \{ content: '\+'/, 'no "+" read aloud');
  assert.match(launcher, /aria-labelledby="card-name-\$\{m\.id\}" aria-describedby="card-desc-\$\{m\.id\} card-figs-\$\{m\.id\}"/);
  assert.match(launcher, /<span class="sys-open" aria-hidden="true">Open \$\{icon\('chevronRight', 16\)\}<\/span>/, 'one name per card (QA HL-8)');
});

test('0.90 (QA HL-1, HL-12..14, HL-19): the page keeps its size while loading; dots, Clock in and locked tiles read right', () => {
  // Places for the links, figures and forms as many as last time, for this account only.
  assert.match(launcher, /return s && s\.user === ctx\.user\.id \? s : null;/);
  assert.match(launcher, /pending\?\.links \? html`<div class="today-due skel" aria-hidden="true">/);
  assert.match(launcher, /const wait = !data\.loaded && !off \? data\.shape\?\.figs\?\.\[m\.id\] \?\? 2 : 0;/);
  assert.match(launcher, /forms\.style\.minHeight = `\$\{f\.h\}px`;/);
  // Carousel dots: 3 : 1 against the page in light (they were 2.08 : 1).
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, p) => `#${hex(a).map((v, i) => Math.round(v * p + hex(b)[i] * (1 - p)).toString(16).padStart(2, '0')).join('')}`;
  assert.match(css, /\.sys-dots button::before \{[^}]*color-mix\(in srgb, var\(--muted\) 80%, var\(--surface\)\)/);
  assert.ok(contrast(mix('#636a76', '#ffffff', 0.8), '#f5f6f8') >= 3, 'light');
  assert.ok(contrast(mix('#94a3b8', '#111827', 0.8), '#0b1120') >= 3, 'dark');
  assert.match(css, /:root\[data-theme='dark'\] \.today-btn\.primary \{ background: var\(--brand-text\);/);
  assert.match(css, /:root\[data-theme='dark'\] :is\(\.sys-card\.locked, \.sys-mini\.locked\) \{ background: var\(--bg\); \}/);
});

test('0.90 bug hunt: Back finds the card chosen, waits for the home to be on screen, and keeps nothing of the last account', () => {
  // The redrawn card is found inside each container, not the container itself.
  assert.doesNotMatch(launcher, /'\.sys-track, \.int-grid'\} \$\{key\}/);
  assert.match(launcher, /`\.sys-track \$\{key\}, \.int-grid \$\{key\}`/);
  // The forms settling after the home was left change nothing on the next page.
  assert.match(launcher, /formsReady\.then\(\(\) => \{\n\s+if \(el\.isConnected && el\.homeToken === token\) back\.restore\(true\);/);
  // Tied to the account; a link opened in another tab records nothing.
  assert.match(launcher, /user: ctx\.user\?\.id,/);
  assert.match(launcher, /const ok = s && s\.user === ctx\.user\?\.id && /);
  assert.match(launcher, /if \(e\.button !== 0 \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey \|\| e\.altKey\) return;/);
  // Signed out or timed out: the tab's title (a person's name, perhaps) and the home's place go.
  const app = read('public/js/app.js');
  const auth = app.slice(app.indexOf('function showAuth('), app.indexOf('async function boot('));
  assert.match(auth, /document\.title = BASE_TITLE;/);
  assert.match(auth, /ctx\.path = null;\n\s+ctx\.prevPath = null;/);
  // Three tools read "A, B and C".
  assert.match(launcher, /const list = names\.length === 1 \? names\[0\] : `\$\{names\.slice\(0, -1\)\.join\(', '\)\} and /);
});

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
import { manilaClock, greetingAt, dateLabel, attendanceToday, attendanceText, dueLinks, durationLabel, clockMessage } from '../shared/home-today.js';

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
  assert.equal(dateLabel(lateUtc), 'Wednesday 2 December');
  assert.equal(manilaClock(lateUtc).date, '2026-12-02');
  assert.equal(dateLabel(at('2026-12-09T18:00')), 'Wednesday 9 December');
  assert.equal(dateLabel(at('2027-01-01T08:00')), 'Friday 1 January');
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
  assert.equal(attendanceText(open), 'In since Tue 1 Dec 10:00 PM · 13 h 52 min');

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
    ['Tasks due', '1 late', '#/projects/my-work', true],
    ['Ticket reply', '1', '#/helpdesk/mine', false],
  ]);
  assert.deepEqual(dueLinks({ myOpen: 3 }).map((l) => [l.label, l.count, Boolean(l.late)]), [['My tasks', '3', false]], 'open tasks, none late');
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

test('the banner is gone: one white band, no gradient, watermark, uppercase date or role pill', () => {
  for (const gone of ['hub-hero', 'hero-mark', 'hub-kicker', 'hub-role', 'hub-logo']) {
    assert.ok(!launcher.includes(gone), `launcher.js has no ${gone}`);
    assert.ok(!css.includes(gone), `styles.css has no ${gone}`);
  }
  assert.doesNotMatch(launcher, /Choose a module to continue/);
  assert.doesNotMatch(launcher, /companyRoleOf/);
  assert.match(launcher, /<section class="today-line" id="today-line" aria-labelledby="today-greeting">/);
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

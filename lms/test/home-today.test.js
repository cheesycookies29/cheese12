// The ATLAS home's Today line (as Lancaster CORE 0.80), in place of the banner: the greeting and the date in
// Philippine time, the attendance read as People's My day reads it (with Clock in or Clock out), and up to three
// links to what is due, each from what the person may see and only above zero. And Chat on phones (as CORE
// 0.80.1): the conversation list is never wider than the screen, so New chat stays on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './support.js';
import { manilaClock, greetingAt, dateLabel, timeLabel, durationLabel, minutesSince, attendanceToday, attendanceText, dueLinks, clockMessage, DUE_MAX } from '../shared/home-today.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const at = (iso) => new Date(iso);

test('Philippine time, whatever the computer\'s clock: the date, the greeting and the times', () => {
  // 23:30 UTC on 2 December is 7:30 AM on 3 December in Manila.
  assert.equal(manilaClock(at('2026-12-02T23:30:00Z')).date, '2026-12-03');
  assert.equal(dateLabel(at('2026-12-02T23:30:00Z')), 'Thursday 3 December');
  assert.deepEqual(['2026-12-03T03:59:00Z', '2026-12-03T04:00:00Z', '2026-12-03T09:59:00Z', '2026-12-03T10:00:00Z'].map((t) => greetingAt(at(t))), ['Good morning', 'Good afternoon', 'Good afternoon', 'Good evening']);
  assert.deepEqual([timeLabel('00:05'), timeLabel('08:42'), timeLabel('12:00'), timeLabel('17:30')], ['12:05 AM', '8:42 AM', '12:00 PM', '5:30 PM']);
  assert.deepEqual([durationLabel(45), durationLabel(180), durationLabel(190)], ['45 min', '3 h', '3 h 10 min']);
  assert.equal(minutesSince('2026-12-03', '08:00', at('2026-12-03T01:30:00Z')), 90, '8:00 Manila is 00:00 UTC');
});

test('the attendance, read as My day reads it; Clock in once a day', () => {
  const now = at('2026-12-03T03:10:00Z'); // 11:10 AM Manila
  const out = attendanceToday([], now);
  assert.deepEqual([out.state, out.canIn, out.canOut, attendanceText(out)], ['out', true, false, 'Not clocked in']);
  const inn = attendanceToday([{ date: '2026-12-03', type: 'work', timeIn: '08:00' }], now);
  assert.deepEqual([inn.state, inn.canIn, inn.canOut, attendanceText(inn)], ['in', false, true, 'In since 8:00 AM · 3 h 10 min']);
  const lunch = attendanceToday([{ date: '2026-12-03', type: 'work', timeIn: '08:00', lunchOut: '11:58' }], now);
  assert.equal(attendanceText(lunch), 'On lunch break since 11:58 AM');
  const yesterday = attendanceToday([{ date: '2026-12-02', type: 'work', timeIn: '19:00' }], now);
  assert.match(attendanceText(yesterday), /^In since Wed 2 Dec 7:00 PM/, 'an open record from an earlier day');
  const done = attendanceToday([{ date: '2026-12-03', type: 'work', timeIn: '07:00', timeOut: '10:00' }], now);
  assert.deepEqual([done.state, done.canIn, attendanceText(done)], ['done', false, 'Clocked out at 10:00 AM']);
  assert.equal(attendanceText(attendanceToday([{ date: '2026-12-03', type: 'leave' }], now), { leaveName: () => 'Vacation Leave' }), 'On Vacation Leave today');
  const remote = attendanceToday([{ date: '2026-12-03', type: 'work', remote: true }], now);
  assert.deepEqual([remote.state, remote.canIn], ['remote', true]);
});

test('links to what is due: at most three, only above zero; the server\'s clock message in the person\'s words', () => {
  const links = dueLinks([{ id: 'approvals', label: 'Approvals', count: 0, href: '/hris/' }, { id: 'due', label: 'Work due', count: 2, late: true, href: '/lms/' }, { id: 'a', count: 1, href: '/x' }, { id: 'b', count: 1, href: '/y' }, { id: 'c', count: 1, href: '/z' }]);
  assert.equal(links.length, DUE_MAX);
  assert.deepEqual(links.map((l) => [l.id, l.countText]), [['due', '2 late'], ['a', '1'], ['b', '1']]);
  assert.equal(clockMessage('Juan clocked in at 08:42.', null), 'You clocked in at 8:42 AM.');
  assert.match(clockMessage('Juan clocked out at 17:05.', 'denied'), /^You clocked out at 5:05 PM\. Your location could not be read/);
});

test('the home: each account type gets its own links, from what it may see', async () => {
  const env = setup({ today: '2026-12-03', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const due = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return Object.fromEntries((await c.get('/api/hub/figures')).due.map((d) => [d.id, d]));
  };
  const hr = await due('hr.demo');
  assert.ok(hr.approvals?.count > 0 && hr.approvals.href === '/hris/#/leave?tab=requests', 'HR: requests waiting for their decision');
  const teacher = await due('teacher.demo');
  assert.ok(teacher.grade?.count > 0 && !teacher.approvals, 'a teacher: work to grade, no approvals');
  const student = await due('student.demo');
  assert.ok(student.due?.count > 0 && !student.grade && !student.approvals && !student.enrollment, 'a student: their own work only');
  const registrar = await due('registrar.demo');
  assert.ok(registrar.enrollment?.count > 0 || registrar.sheets?.count > 0, 'the registrar: enrollment or grade sheets');
  for (const set of [hr, teacher, student, registrar]) for (const d of Object.values(set)) assert.ok(d.count > 0 && d.href.startsWith('/'), d.id);
});

test('the banner is gone; the Today line is in its place; the home and My day share one clock', () => {
  const hub = read('public/js/hub/app.js');
  assert.doesNotMatch(hub, /hub-hero|hub-kicker|hub-role|Choose a system to continue/);
  assert.match(hub, /<section class="today-line" id="today-line" aria-labelledby="today-greeting">/);
  assert.match(hub, /greetingAt\(now\)/, 'the greeting in Philippine time');
  assert.doesNotMatch(hub, /new Date\(\)\.getHours\(\)/);
  assert.match(read('public/js/hris/views/self.js'), /import \{ clockFromButton \} from '\.\.\/\.\.\/account\/clock\.js';[\s\S]*clockFromButton\(btnEl, action\)/, 'My day clocks through the home\'s clock');
  assert.match(read('public/js/hris/views/day-words.js'), /greetingAt\(new Date\(\)\)/, 'My day and the People dashboards greet in Philippine time too');
  const css = read('public/css/styles.css');
  assert.doesNotMatch(css, /\.hub-hero/);
  assert.match(css, /\.today-line \{ background: var\(--surface\); border-bottom: 1px solid var\(--border\);/);
  assert.match(css, /@media \(pointer: coarse\) \{ \.today-btn, \.today-link \{ min-height: 44px; \} \}/);
});

test('Chat on phones: the list is never wider than the screen (as CORE 0.80.1)', () => {
  const css = read('public/css/styles.css');
  assert.match(css, /\.chat-page \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /\.chat-side, \.chat-main \{ min-width: 0; \}/);
  assert.match(css, /\.chat-app \.chat-page \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.doesNotMatch(css, /\.chat-page \{ grid-template-columns: 1fr;/);
});

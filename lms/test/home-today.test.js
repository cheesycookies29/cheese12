// The ATLAS home's head (once the Today line, as Lancaster CORE 0.80): the greeting and the date in Philippine
// time, and the attendance read as People's My day reads it, with one next action (Clock in or Clock out). What is
// waiting for the person is the day sheet below it (test/home-wait.test.js). And Chat on phones (as CORE 0.80.1):
// the conversation list is never wider than the screen, so New chat stays on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from './support.js';
import { manilaClock, greetingAt, dateLabel, timeLabel, durationLabel, minutesSince, attendanceToday, attendanceText, clockMessage, startWords } from '../shared/home-today.js';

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

test('the server\'s clock message in the person\'s words', () => {
  assert.equal(clockMessage('Juan clocked in at 08:42.', null), 'You clocked in at 8:42 AM.');
  assert.match(clockMessage('Juan clocked out at 17:05.', 'denied'), /^You clocked out at 5:05 PM\. Your location could not be read/);
});

test('not clocked in yet: the head says when the day starts, as My day\'s clock line does', () => {
  const day = (faculty, blocks = [{ start: '09:00', end: '10:30' }], extra = {}) => ({ schedule: { workDay: true, faculty, flex: false, ...extra }, today: { blocks, start: { time: '09:00' } } });
  const at2pm = at('2026-12-17T06:42:00Z'); // 2:42 PM Manila
  assert.deepEqual(startWords(day(true), at2pm), { when: '5 hours', whenNote: 'since 9:00 AM', tone: 'late' });
  assert.deepEqual(startWords(day(false), at2pm), { when: '5 hours', whenNote: 'since 9:00 AM', tone: 'late' }, 'as My day says it');
  assert.deepEqual(startWords(day(true), at('2026-12-17T00:20:00Z')), { when: 'in 40 minutes', whenNote: 'starts 9:00 AM', tone: 'soon' }); // 8:20 AM
  assert.deepEqual(startWords(day(true), at('2026-12-17T01:00:00Z')), { when: 'now', whenNote: 'starts 9:00 AM', tone: 'soon' });
  assert.equal(startWords(day(true, []), at2pm), null, 'a teacher with no class today');
  assert.equal(startWords(day(false, [], { workDay: false }), at2pm), null, 'a day off');
  assert.equal(startWords(null, at2pm), null, 'My day could not be read');
  const hub = read('public/js/hub/app.js');
  assert.match(hub, /att\.state === 'out' \? startWords\(day\)/, 'only while not clocked in');
});

test('the banner is gone; the home\'s head has the greeting and one clock action; the home and My day share one clock', () => {
  const hub = read('public/js/hub/app.js');
  assert.doesNotMatch(hub, /hub-hero|hub-kicker|hub-role|Choose a system to continue/);
  assert.match(hub, /<header class="t-head hub-head">/);
  assert.match(hub, /<h1 id="today-greeting">\$\{greetingAt\(now\)\}/, 'the greeting in Philippine time');
  assert.doesNotMatch(hub, /new Date\(\)\.getHours\(\)/);
  assert.match(hub, /clockFromButton/, 'Clock in and Clock out through the shared clock');
  assert.match(read('public/js/hris/views/self.js'), /import \{ clockFromButton, confirmEarlyOut \} from '\.\.\/\.\.\/account\/clock\.js';[\s\S]*confirmEarlyOut\([\s\S]*clockFromButton\(btnEl, action[,)]/, 'My day clocks through the home\'s clock, and asks the same question before an early clock out');
  assert.match(hub, /confirmEarlyOut\(/, 'the home asks the shared early clock-out question');
  assert.match(read('public/js/account/clock.js'), /title: 'Clock out before the end of your day\?', confirmLabel: 'Clock out', cancelLabel: 'Stay clocked in'/);
  assert.match(read('public/js/hris/views/day-words.js'), /greetingAt\(new Date\(\)\)/, 'My day and the People dashboards greet in Philippine time too');
  const css = read('public/css/styles.css');
  assert.doesNotMatch(css, /\.hub-hero|\.today-line/);
  assert.match(css, /\.hub-head \.t-head-act \{ min-height: 40px; \}/);
});

test('Chat on phones: the list is never wider than the screen (as CORE 0.80.1)', () => {
  const css = read('public/css/styles.css');
  assert.match(css, /\.chat-page \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /\.chat-side, \.chat-main \{ min-width: 0; \}/);
  assert.match(css, /\.chat-app \.chat-page \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.doesNotMatch(css, /\.chat-page \{ grid-template-columns: 1fr;/);
});

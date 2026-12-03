// The ATLAS home's Today line (as Lancaster CORE 0.80): what the band at the top of the home says, worked out here
// so the browser and the tests agree. The greeting and the date follow Philippine time (Asia/Manila, UTC+8, no
// daylight saving), not the computer's clock; the attendance is the same reading of the day's records as People's
// My day; the links to what is due show only a number above zero.

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');

// The wall clock in Manila at an instant: { date: 'YYYY-MM-DD', hour, minute, weekday, day, month }.
export function manilaClock(now = new Date()) {
  const d = new Date(now.getTime() + MANILA_OFFSET_MS);
  return {
    date: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    hour: d.getUTCHours(), minute: d.getUTCMinutes(), weekday: d.getUTCDay(), day: d.getUTCDate(), month: d.getUTCMonth(),
  };
}

// Good morning until noon, good afternoon until 6 PM, then good evening (Manila time).
export function greetingAt(now = new Date()) {
  const h = manilaClock(now).hour;
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// "Thursday 3 December" (Manila time).
export function dateLabel(now = new Date()) {
  const c = manilaClock(now);
  return `${WEEKDAYS[c.weekday]} ${c.day} ${MONTHS[c.month]}`;
}

// "Wed 2 Dec": for a clock-in that is not today's.
export function shortDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[w].slice(0, 3)} ${d} ${MONTHS[m - 1].slice(0, 3)}`;
}

// "8:42 AM" from "08:42".
export function timeLabel(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

// Minutes from a record's date and time (Manila wall clock, as the server keeps them) to now.
export function minutesSince(date, hhmm, now = new Date()) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  const at = Date.UTC(y, mo - 1, d, h, mi) - MANILA_OFFSET_MS;
  return Math.max(0, Math.floor((now.getTime() - at) / 60000));
}

// "3 h 10 min", "3 h", "45 min".
export function durationLabel(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

// Today's attendance from the employee's own records (newest first, as /api/hris/me/time-entries gives them),
// read as My day reads them: clocked in (an open record, even from an earlier day; on a lunch break when lunch out
// is recorded without lunch in), on leave, a remote-work day not clocked yet, done for the day, or not clocked in.
// Once a day: after a clock-out, Clock in stays off until tomorrow.
export function attendanceToday(entries = [], now = new Date()) {
  const date = manilaClock(now).date;
  const open = entries.find((e) => e.type === 'work' && e.timeIn && !e.timeOut) || null;
  const todays = entries.find((e) => e.date === date) || null;
  const remoteToday = Boolean(todays?.remote && !todays.timeIn);
  const state = open ? (open.lunchOut && !open.lunchIn ? 'lunch' : 'in') : todays?.type === 'leave' ? 'leave' : remoteToday ? 'remote' : todays ? 'done' : 'out';
  return {
    state, open, todays, today: date,
    canIn: !open && (!todays || remoteToday),
    canOut: Boolean(open),
    minutesIn: open ? minutesSince(open.date, open.timeIn, now) : 0,
  };
}

// What the band says about attendance, in words: "In since 8:42 AM · 3 h 10 min".
export function attendanceText(a, { leaveName = () => 'leave' } = {}) {
  const since = (time) => `${a.open.date === a.today ? '' : `${shortDate(a.open.date)} `}${timeLabel(time)}`;
  if (a.state === 'in') return `In since ${since(a.open.timeIn)}${a.minutesIn ? ` · ${durationLabel(a.minutesIn)}` : ''}`;
  if (a.state === 'lunch') return `On lunch break since ${since(a.open.lunchOut)}`;
  if (a.state === 'leave') return `On ${leaveName(a.todays)} today`;
  if (a.state === 'remote') return 'Remote work today';
  if (a.state === 'done') return a.todays.timeOut ? `Clocked out at ${timeLabel(a.todays.timeOut)}` : 'Done for today';
  return 'Not clocked in';
}

// The links to what is due: the server lists what this person may see ({ id, label, count, late, href, title },
// most pressing first; server/api.js figuresFor); the band shows at most three, each only above zero.
export const DUE_MAX = 3;
export function dueLinks(items = []) {
  return items.filter((x) => x && Number(x.count) > 0 && x.href).slice(0, DUE_MAX).map((x) => ({ ...x, countText: x.late ? `${x.count} late` : String(x.count) }));
}

// The server says "Juan clocked in at 08:42."; the person reads "You clocked in at 8:42 AM." (My day and the Today
// line say it the same way), and is told when the location could not be read.
export const clockMessage = (message, locationError) =>
  String(message || '').replace(/^.*?\bclocked (in|out)\b/, 'You clocked $1').replace(/\b(\d{2}:\d{2})\b/, (t) => timeLabel(t)) +
  (locationError ? ' Your location could not be read, so it was recorded without one.' : '');

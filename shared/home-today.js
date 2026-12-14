// The CORE home's Today line (0.80): what the band at the top of the home says, worked out here so
// the browser and the tests agree. The greeting and the date follow Philippine time (Asia/Manila,
// UTC+8, no daylight saving), not the computer's clock (QA finding X-04); the attendance is the same
// reading of the day's records as My Home's clock; the links to what is due show only a number
// above zero.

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

// The name in the greeting (0.87, QA HU-10): the first name, past a title or an abbreviation that
// comes first in Philippine names ("Ma. Concepcion" reads "Concepcion", "Engr. Paolo" reads "Paolo").
const NAME_PREFIXES = new Set(['ma.', 'ma', 'mª', 'm.', 'mr.', 'ms.', 'mrs.', 'dr.', 'dra.', 'engr.', 'atty.', 'arch.', 'hon.', 'sr.', 'sra.', 'fr.', 'sis.', 'prof.']);
export function greetName(name = '') {
  const words = String(name).trim().split(/\s+/).filter(Boolean);
  const first = words.find((w, i) => i === words.length - 1 || !NAME_PREFIXES.has(w.toLowerCase()));
  return first || '';
}

// Peso amounts on the home's cards: ₱850, ₱53K, ₱53.4M. From ₱999,500 it reads in millions, so it
// never shows "₱1000K" (0.87, QA HL).
export const peso = (n) => (n >= 999500 ? `₱${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1000 ? `₱${Math.round(n / 1000)}K` : `₱${Math.round(n)}`);

// "Wednesday, December 2" (Manila time). Month first, as every other date in CORE (0.90, QA HU-10:
// the home said "Wednesday 2 December" next to forms dated "Nov 21, 2026").
export function dateLabel(now = new Date()) {
  const c = manilaClock(now);
  return `${WEEKDAYS[c.weekday]}, ${MONTHS[c.month]} ${c.day}`;
}

// "Tue, Dec 1": for a clock-in that is not today's.
export function shortDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[w].slice(0, 3)}, ${MONTHS[m - 1].slice(0, 3)} ${d}`;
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

// The longest a clock-in stays open as one shift (0.87): 16 hours, enough for a night shift that
// crosses midnight (in at 10:00 PM, out at 6:00 AM). A record from an earlier day open longer than
// that is a clock-out that was forgotten: it is left for HR to correct, and the person clocks in for
// today as usual (QA HU-01: closing it with today's time turned a forgotten day into a short one).
export const SHIFT_LIMIT_MIN = 16 * 60;
export const forgotten = (e, now = new Date(), today = manilaClock(now).date) => e.date !== today && minutesSince(e.date, e.timeIn, now) > SHIFT_LIMIT_MIN;

// Today's attendance from the employee's own records (newest first, as /api/me/time-entries gives
// them), read as My Home reads them: clocked in (an open record, from an earlier day only for a
// shift that crosses midnight), on leave, a remote or official-business day not clocked yet, done for
// the day, or not clocked in. missed: a record from an earlier day never clocked out (for HR).
// Once a day: after a clock-out, Clock in stays off until tomorrow.
export function attendanceToday(entries = [], now = new Date()) {
  const date = manilaClock(now).date;
  const opens = entries.filter((e) => e.type === 'work' && e.timeIn && !e.timeOut);
  const open = opens.find((e) => !forgotten(e, now, date)) || null;
  const missed = opens.find((e) => forgotten(e, now, date)) || null;
  const todays = entries.find((e) => e.date === date) || null;
  const remoteToday = Boolean(todays?.remote && !todays.timeIn);
  const state = open ? 'in' : todays?.type === 'leave' ? 'leave' : remoteToday ? 'remote' : todays ? 'done' : 'out';
  return {
    state, open, todays, missed, today: date,
    canIn: !open && (!todays || remoteToday),
    canOut: Boolean(open),
    minutesIn: open ? minutesSince(open.date, open.timeIn, now) : 0,
  };
}

// A forgotten clock-out, in words (the Today line and My Home).
export const missedText = (a) => (a.missed ? `You didn't clock out on ${shortDate(a.missed.date)}. Ask HR to correct that day's record.` : '');

// What the band says about attendance, in words: "In since 8:42 AM · 3 h 10 min".
export function attendanceText(a, { leaveName = () => 'leave' } = {}) {
  if (a.state === 'in') return `In since ${a.open.date === a.today ? '' : `${shortDate(a.open.date)}, `}${timeLabel(a.open.timeIn)}${a.minutesIn ? ` · ${durationLabel(a.minutesIn)}` : ''}`;
  if (a.state === 'leave') return `On ${leaveName(a.todays)} today`;
  if (a.state === 'remote') return 'Remote work today';
  if (a.state === 'done') return a.todays.timeOut ? `Clocked out at ${timeLabel(a.todays.timeOut)}` : 'Done for today';
  return 'Not clocked in';
}

// The links to what is due, at most three, each only when its number is above zero:
// approvals waiting for this person's decision, their project tasks (late ones in red), their sales
// tasks due (0.93, QA HU-6), the Service Desk tickets assigned to them waiting on their reply (an
// agent: 0.93, QA HU-6), and their own tickets waiting on their reply.
// failed: the counts that could not be read (QA HU-2: their links vanished without a word); each is
// a plain link, with no number, so the way there stays.
export function dueLinks({ approvals = 0, myOpen = 0, myOverdue = 0, salesDue = 0, salesOverdue = 0, awaiting = 0, ticketReplies = 0, failed = [] } = {}) {
  const out = [];
  const unknown = (id, label, href, what) => out.push({ id, label, count: '', unknown: true, href, title: `Couldn't count your ${what} just now: open them to see` });
  if (failed.includes('approvals')) unknown('approvals', 'Approvals', '#/approvals', 'requests waiting for your decision');
  else if (approvals > 0) out.push({ id: 'approvals', label: 'Approvals', count: String(approvals), href: '#/approvals', title: `${approvals} request${approvals === 1 ? '' : 's'} waiting for your decision` });
  // "Project tasks" and "overdue", as the Projects card says it (0.90, QA HL-10: "Tasks due 3 late"
  // next to "3 overdue").
  if (failed.includes('tasks')) unknown('tasks', 'Project tasks', '#/projects/my-work', 'project tasks');
  else if (myOverdue > 0) out.push({ id: 'tasks', label: 'Project tasks', count: `${myOverdue} overdue`, late: true, href: '#/projects/my-work?group=overdue', title: `${myOverdue} of your project tasks ${myOverdue === 1 ? 'is' : 'are'} past the due date` });
  else if (myOpen > 0) out.push({ id: 'tasks', label: 'Project tasks', count: String(myOpen), href: '#/projects/my-work', title: `${myOpen} open project task${myOpen === 1 ? '' : 's'} of yours` });
  // Sales tasks due today or earlier, the late ones in red (as the CRM's My tasks lists them).
  if (failed.includes('sales')) unknown('sales', 'Sales tasks', '#/crm/activities?view=mine', 'sales tasks');
  else if (salesOverdue > 0) out.push({ id: 'sales', label: 'Sales tasks', count: `${salesOverdue} overdue`, late: true, href: '#/crm/activities?view=mine', title: `${salesOverdue} of your sales tasks ${salesOverdue === 1 ? 'is' : 'are'} past the due date${salesDue > salesOverdue ? `, ${salesDue - salesOverdue} more due today` : ''}` });
  else if (salesDue > 0) out.push({ id: 'sales', label: 'Sales tasks', count: String(salesDue), href: '#/crm/activities?view=mine', title: `${salesDue} sales task${salesDue === 1 ? '' : 's'} of yours due today` });
  if (failed.includes('awaiting')) unknown('awaiting', 'Tickets for you', '#/helpdesk/tickets?view=mine', 'tickets waiting on your reply');
  else if (awaiting > 0) out.push({ id: 'awaiting', label: 'Tickets for you', count: String(awaiting), href: '#/helpdesk/tickets?view=mine', title: `${awaiting} ticket${awaiting === 1 ? '' : 's'} assigned to you ${awaiting === 1 ? 'is' : 'are'} waiting on your reply` });
  if (failed.includes('tickets')) unknown('tickets', 'Ticket replies', '#/helpdesk/mine', 'tickets waiting on your reply');
  else if (ticketReplies > 0) out.push({ id: 'tickets', label: ticketReplies === 1 ? 'Ticket reply' : 'Ticket replies', count: String(ticketReplies), href: '#/helpdesk/mine', title: `${ticketReplies} of your tickets ${ticketReplies === 1 ? 'is' : 'are'} waiting on your reply` });
  return out.slice(0, 3);
}

// The server says "Juan clocked in at 08:42."; the person reads "You clocked in at 8:42 AM." (My Home
// and the Today line say it the same way), and is told when the location could not be read.
export const clockMessage = (message, locationError) =>
  message.replace(/^.*?\bclocked (in|out)\b/, 'You clocked $1').replace(/\b(\d{2}:\d{2})\b/, (t) => timeLabel(t)) +
  (locationError ? ' Your location could not be read, so it was recorded without one.' : '');

// A clock-in or clock-out that did not happen, in words (0.93, QA HU-7: "Failed to fetch" or
// "Request failed (500)", and nothing said whether it had worked). A refusal from the server (already
// clocked in, a closed day) is its own message; anything else says plainly where things stand.
export function clockFailText(err, action) {
  if (err?.status >= 400 && err.status < 500 && err.message && !/^Request failed/.test(err.message)) return err.message;
  const what = action === 'out' ? 'out' : 'in';
  const how = err?.code === 'offline' ? 'check your connection and try again' : 'try again in a moment';
  return `Couldn't clock you ${what}: ${how}. ${action === 'out' ? 'You are still clocked in.' : 'You are not clocked in.'}`;
}

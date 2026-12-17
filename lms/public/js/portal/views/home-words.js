// Words of the Learn home that depend only on its data (no page around them), so they can be tested on their own.

// The teacher's "Today" block, on the week's attendance: rolls missing from earlier this week (missedRolls, before
// today) and today's rolls still on the sheet (untaken), said together, so the block never says "all in" while the
// sheet asks for a roll.
export function rollWords({ classes = [], rolls = null, missedRolls = [], untaken = [] }) {
  if (!rolls || !classes.length) return '';
  const earlier = missedRolls.length;
  const todayLeft = untaken.length ? `today\u2019s ${untaken.length === 1 ? 'roll is' : 'rolls are'} still to take` : '';
  if (earlier) return `Attendance is missing for ${earlier} meeting${earlier === 1 ? '' : 's'} earlier this week${todayLeft ? `, and ${todayLeft}` : ''}.`;
  if (todayLeft) return `Attendance is in for every meeting before today; ${todayLeft}.`;
  return 'Attendance is in for every meeting this week.';
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const clock = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const and = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

// A class's meetings in words, days in full and one AM/PM when both times share it:
// [{ day: 1, start: '09:00', end: '10:30' }, { day: 3, ... }] → "Monday and Wednesday, 9:00 to 10:30 AM".
// Days with different times are said one after the other: "Monday, 9:00 to 10:30 AM; Friday, 1:00 to 4:00 PM".
export function meetsWords(meetings = []) {
  const groups = new Map();
  for (const m of [...meetings].sort((a, b) => a.day - b.day || String(a.start).localeCompare(String(b.start)))) {
    const key = `${m.start}-${m.end}`;
    if (!groups.has(key)) groups.set(key, { start: m.start, end: m.end, days: [] });
    groups.get(key).days.push(DAY_NAMES[m.day]);
  }
  return [...groups.values()].map((g) => {
    const [a, b] = [clock(g.start), clock(g.end)];
    return `${and(g.days)}, ${a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`}`;
  }).join('; ');
}

// The month (or months) a list of gold dates falls in, for the block's head: the numerals carry the weekday under
// them, so the month is said once above them. ['2026-12-24', '2027-01-04'] → "December and January".
export function monthsWords(ymds = []) {
  const months = [...new Set(ymds.filter(Boolean).map((d) => String(d).slice(0, 7)))].sort();
  const names = months.map((ym) => MONTH_NAMES[Number(ym.slice(5, 7)) - 1]);
  return names.length > 2 ? `${names[0]} to ${names.at(-1)}` : and(names);
}

// "Saturday 5 December"; "once", "twice", "3 times".
const longDay = (ymd) => `${DAY_NAMES[new Date(`${String(ymd).slice(0, 10)}T00:00:00Z`).getUTCDay()]} ${Number(String(ymd).slice(8, 10))} ${MONTH_NAMES[Number(String(ymd).slice(5, 7)) - 1]}`;
const timesWord = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// The parent's "Worth a look": the closing sentence, what is clear, said once and only when it is true. One entry
// per linked student: { who, late } where late is the number of activities past the due date and not handed in
// (null when activities are not shared), and absent the number of absences (null when attendance is not shared).
// Times late to class are not "late work": the sentence speaks of hand-ins and absences only, so it never denies a
// line above it ("Times late to class 2" stays true beside "nobody was absent").
export function clearWords(children = []) {
  const parts = [];
  const work = children.filter((c) => c.late != null);
  if (work.length && work.every((c) => !c.late)) {
    parts.push(work.length === children.length
      ? (children.length === 1 ? `${children[0].who} has handed in every activity due so far` : 'every activity due so far is handed in')
      : `${and(work.map((c) => c.who))} ${work.length > 1 ? 'have' : 'has'} handed in every activity due so far`);
  }
  const att = children.filter((c) => c.absent != null);
  if (att.length && att.every((c) => !c.absent)) {
    parts.push(att.length === children.length
      ? (children.length === 1 ? `${children[0].who} was never absent` : 'nobody was absent')
      : `${and(att.map((c) => c.who))} ${att.length > 1 ? 'were' : 'was'} never absent`);
  }
  // One student, both clear: the name once ("Kevin has handed in every activity due so far and was never absent.").
  if (children.length === 1 && work.length && att.length && parts.length === 2) return `${parts[0]} and was never absent.`;
  return parts.length ? `${parts.join(', and ').replace(/^./, (x) => x.toUpperCase())}.` : '';
}

// The reason at the top of a class's attendance side sheet (the parent's "Absences from class", "Times late to
// class"): how often, in which class, on which days, oldest first.
// ('PE101 A', [{ date: '2026-11-28', status: 'late' }, { date: '2026-12-05', status: 'late' }])
//   → "Late twice in PE101 A, on Saturday 28 November and Saturday 5 December; never absent."
export function attendanceWhy(label, days = []) {
  const on = (status) => days.filter((x) => x.status === status).map((x) => x.date).sort();
  const absent = on('absent');
  const late = on('late');
  const dates = (list) => and(list.map(longDay));
  if (absent.length) return `Absent ${timesWord(absent.length)} in ${label}, on ${dates(absent)}; ${late.length ? `late ${timesWord(late.length)}, on ${dates(late)}` : 'never late'}.`;
  if (late.length) return `Late ${timesWord(late.length)} in ${label}, on ${dates(late)}; never absent.`;
  return `Never absent or late in ${label}.`;
}

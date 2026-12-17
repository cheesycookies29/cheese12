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

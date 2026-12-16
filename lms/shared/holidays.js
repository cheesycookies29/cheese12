// The school's holiday list (People → HR settings → Holidays). Shared by the server (payroll, leave
// day counts, the attendance dashboard) and the browser (the leave form's day count), so no Node or
// DOM APIs here.
//
// A holiday on a scheduled work day is not an absence and is not charged as leave. A monthly salary
// already pays it. Each holiday is for every campus (campusId null) or for one campus (a local holiday).
//
// Regular holidays are fixed by law (RA 9492 as amended). Maundy Thursday and Good Friday follow
// Easter, and National Heroes Day is the last Monday of August. Eid'l Fitr and Eid'l Adha are
// proclaimed each year once their dates are known, and special non-working days are proclaimed each
// year too: HR adds those. Every date here can be changed on the list.

export const HOLIDAY_TYPES = { regular: 'Regular holiday', special: 'Special non-working day' };
export const HOLIDAY_NAME_MAX = 80;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

// Easter Sunday (Gregorian calendar), as a UTC date.
function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

// The last Monday of August.
function lastMondayOfAugust(year) {
  const d = new Date(Date.UTC(year, 7, 31));
  return addDays(d, -((d.getUTCDay() + 6) % 7));
}

// The regular holidays of a year, as the law sets them (without Eid'l Fitr and Eid'l Adha, which are
// proclaimed each year). The dates to load and check against the year's proclamation.
export function regularHolidays(year) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return [];
  const e = easter(y);
  return [
    [`${y}-01-01`, "New Year's Day"],
    [ymd(addDays(e, -3)), 'Maundy Thursday'],
    [ymd(addDays(e, -2)), 'Good Friday'],
    [`${y}-04-09`, 'Araw ng Kagitingan'],
    [`${y}-05-01`, 'Labor Day'],
    [`${y}-06-12`, 'Independence Day'],
    [ymd(lastMondayOfAugust(y)), 'National Heroes Day'],
    [`${y}-11-30`, 'Bonifacio Day'],
    [`${y}-12-25`, 'Christmas Day'],
    [`${y}-12-30`, 'Rizal Day'],
  ].map(([date, name]) => ({ date, name, type: 'regular' }));
}

// The holidays that apply at a campus: those for every campus and that campus's own.
export const holidaysAt = (list, campusId) => (Array.isArray(list) ? list : []).filter((h) => h && typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && (!h.campusId || h.campusId === campusId));

// The dates of a list of holidays (or of dates), for the day counts.
export function holidayDates(list) {
  if (list instanceof Set) return list;
  return new Set((Array.isArray(list) ? list : []).map((h) => (typeof h === 'string' ? h : h?.date)).filter(Boolean));
}

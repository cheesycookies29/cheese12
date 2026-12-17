// Words shared by the People day sheets (HR dashboard, payroll dashboard, My day): dates as "17 December",
// ranges as "16 to 31 December", the greeting, and minutes as "42 min" or "1h 05m".
import { ctx } from '../../shell.js';
import { greetingAt } from '/shared/home-today.js';

export const dm = (ymd, o = {}) => (ymd ? new Date(`${ymd}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...o }) : '');
export const wdm = (ymd) => dm(ymd, { weekday: 'long' });
export function range(a, b) {
  if (!b || a === b) return dm(a);
  const [ya, ma] = a.split('-');
  const [yb, mb] = b.split('-');
  return ya === yb && ma === mb ? `${Number(a.slice(8))} to ${dm(b)}` : `${dm(a)} to ${dm(b)}`;
}
// Several dates of one month read "2, 8 and 9 December".
export function dayList(list) {
  const ds = [...list].sort();
  if (!ds.length) return '';
  const sameMonth = ds.every((d) => d.slice(0, 7) === ds[0].slice(0, 7));
  const words = sameMonth ? [...ds.slice(0, -1).map((d) => String(Number(d.slice(8)))), dm(ds.at(-1))] : ds.map((d) => dm(d));
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}
export const listWords = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
// The greeting in Philippine time, as on the ATLAS home.
export const greeting = () => greetingAt(new Date());
export const firstName = () => ctx.info?.employee?.firstName || String(ctx.user?.name || '').split(' ')[0] || '';
export const minutes = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`);
// "1h 54m", "24m", "0m": an amount of time worked or missed.
export const hmWords = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`);
// A leave type's name in sentence case: "Vacation Leave" reads "Vacation leave"; acronyms such as VAWC stay.
export const typeWords = (name = '', lower = false) => {
  const words = String(name).split(' ').map((w, i) => (/^[A-Z][a-z]/.test(w) && (i > 0 || lower) ? w.toLowerCase() : w));
  return words.join(' ');
};
// The due-date rules write their base date as "Dec 12, 2023"; the day sheets read "12 December 2023".
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const ukDates = (text = '') => String(text).replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}), (\d{4})\b/g, (_, m, d, y) => `${Number(d)} ${MONTH[MON3.indexOf(m)]} ${y}`);

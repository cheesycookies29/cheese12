// Rules for the registrar's permanent records beyond the grade sheets, shared by the server and
// the browser: the graduation record and its remark on the TOR (UIS-PL-21), and old records
// imported or typed from paper (UIS-PL-35). The basic-education rules are in shared/basic-ed.js.
import { parseCsv } from './csv.js';
import { gwa, PASSING_GRADE, DEFAULT_GRADUATION } from './academic.js';

// ----- Graduation (UIS-PL-21) -----
// The remark printed on the TOR comes from this template only: there is no free text. A part in
// square brackets is left out when a value inside it is empty (no honors, no major, no date of the
// authority). The authority a state university cites is usually its Board of Regents' resolution
// approving the list of graduates (a CHED special order is for private schools): to confirm with the school.
export const GRADUATION_FIELDS = [
  ['degree', 'the degree (the program\'s name)'],
  ['major', 'the major, if the curriculum has one'],
  ['honors', 'the honors, if any'],
  ['date', 'the date of graduation'],
  ['authority', 'the authority (the wording below)'],
  ['number', 'the number of the resolution or special order'],
  ['authorityDate', 'the date of the resolution or special order'],
];
export { DEFAULT_GRADUATION } from './academic.js';
export const GRADUATION_STATUS = { recorded: 'Waiting for confirmation', returned: 'Returned to the registrar', confirmed: 'Confirmed', cancelled: 'Cancelled' };

// Problems with a remark template, or [] when it is fine.
export function remarkProblems(template) {
  const out = [];
  const tpl = String(template || '');
  if (!tpl.trim()) return ['Write the wording of the graduation remark.'];
  if (tpl.length > 400) out.push('The wording is at most 400 characters.');
  const known = new Set(GRADUATION_FIELDS.map(([k]) => k));
  for (const m of tpl.matchAll(/\{([^{}]*)\}/g)) if (!known.has(m[1])) out.push(`{${m[1]}} is not a value ATLAS can fill in. Use ${[...known].map((k) => `{${k}}`).join(', ')}.`);
  if (/[{}]/.test(tpl.replace(/\{[^{}]*\}/g, ''))) out.push('A { or } is not closed.');
  let depth = 0;
  for (const ch of tpl) {
    if (ch === '[') depth++;
    if (ch === ']') depth--;
    if (depth < 0) break;
  }
  if (depth !== 0) out.push('A [ or ] is not closed.');
  for (const need of ['degree', 'date']) if (!tpl.includes(`{${need}}`)) out.push(`The wording must have {${need}}.`);
  return [...new Set(out)];
}

// The remark, from the template and the record's values (all text). Bracketed parts with an empty value are dropped.
export function renderRemark(template, values) {
  const val = (k) => String(values[k] ?? '').trim();
  const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => val(k));
  let tpl = String(template || '');
  for (let i = 0; i < 20 && /\[[^[\]]*\]/.test(tpl); i++) {
    tpl = tpl.replace(/\[([^[\]]*)\]/g, (_, inner) => ([...inner.matchAll(/\{(\w+)\}/g)].every((m) => val(m[1])) ? fill(inner) : ''));
  }
  return fill(tpl).replace(/\s+/g, ' ').replace(/\s+([,.;])/g, '$1').trim();
}

// "2026-03-28" → "March 28, 2026" (the same on the server and in the browser, whatever the time zone).
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function longDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}` : '';
}

// The honors a record earns under the school's rules: a suggestion the registrar confirms.
// Credited subjects carry no grade here (as in the GWA); a failed, incomplete or dropped subject rules honors out.
export function honorsSuggestion(records, rules = DEFAULT_GRADUATION.honors) {
  const graded = records.filter((r) => r.grade != null && r.source !== 'credited');
  const g = gwa(records);
  if (g == null) return { label: '', gwa: null, why: 'No grades on the record.' };
  const bad = records.filter((r) => ['failed', 'inc', 'dropped'].includes(r.remark));
  if (bad.length) return { label: '', gwa: g, why: `No honors: ${bad.length === 1 ? 'a subject' : `${bad.length} subjects`} failed, incomplete or dropped (${bad.slice(0, 4).map((r) => r.courseCode).join(', ')}).` };
  const worst = Math.max(...graded.map((r) => Number(r.grade)));
  const rule = [...rules].sort((a, b) => a.maxGwa - b.maxGwa).find((h) => g <= h.maxGwa && worst <= h.worstGrade);
  if (rule) return { label: rule.label, gwa: g, why: `GWA ${g.toFixed(4)}, lowest grade ${worst.toFixed(2)}.` };
  return { label: '', gwa: g, why: `No honors under the school's rules: GWA ${g.toFixed(4)}, lowest grade ${worst.toFixed(2)}.` };
}

// ----- Old records (UIS-PL-35) -----
export const LEGACY_MAX_BYTES = 1024 * 1024; // one file
export const LEGACY_MAX_ROWS = 5000; // one batch
export const LEGACY_STATUS = { pending: 'Waiting for approval', approved: 'Approved', rejected: 'Rejected', reversed: 'Reversed' };
// The columns of the file, with the headings ATLAS also understands.
export const LEGACY_COLUMNS = [
  ['studentNo', 'student_no', ['student no', 'student no.', 'student number', 'id number', 'id no', 'student id']],
  ['termName', 'term', ['semester', 'school term', 'term name', 'sy/term']],
  ['code', 'subject_code', ['subject code', 'course code', 'code', 'subject', 'course no', 'course no.']],
  ['title', 'subject_title', ['subject title', 'descriptive title', 'title', 'description', 'course title']],
  ['units', 'units', ['unit', 'credit', 'credits', 'credit units']],
  ['grade', 'grade', ['final grade', 'rating', 'final rating', 'final']],
];
export const LEGACY_TEMPLATE = `${LEGACY_COLUMNS.map((c) => c[1]).join(',')}\n2019-0456,First Semester 2019-2020,ENGL 1,Communication Arts 1,3,1.75\n2019-0456,First Semester 2019-2020,MATH 1,College Algebra,3,INC\n`;

// A grade as old records write it → what goes on the record, or { error }.
// Numbers are on the 1.00–5.00 scale; INC, DRP (also W) and P (passed, no grade) are the marks ATLAS keeps.
export function legacyGrade(value, passing = PASSING_GRADE) {
  const v = String(value ?? '').trim().toUpperCase();
  if (!v) return { error: 'The grade is empty.' };
  if (/^\d+([.,]\d{1,2})?$/.test(v)) {
    const g = Number(v.replace(',', '.'));
    if (!(g >= 1 && g <= 5)) return { error: `Grade ${v} is not between 1.00 and 5.00.` };
    return { grade: g, remark: g <= passing ? 'passed' : 'failed', passed: g <= passing };
  }
  if (['INC', 'INCOMPLETE'].includes(v)) return { grade: null, remark: 'inc', passed: false };
  if (['DRP', 'DROPPED', 'W', 'WITHDRAWN', 'OD', 'UD'].includes(v)) return { grade: null, remark: 'dropped', passed: false };
  if (['P', 'PASSED', 'PASS'].includes(v)) return { grade: null, remark: 'passed', passed: true };
  if (['F', 'FAILED', 'FAIL'].includes(v)) return { grade: null, remark: 'failed', passed: false };
  return { error: `"${String(value).trim().slice(0, 20)}" is not a grade ATLAS knows (1.00 to 5.00, INC, DRP, P or F).` };
}

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[_\s]+/g, ' ');
// A CSV file of old grades → rows as typed ({ row, studentNo, termName, code, title, units, grade }), or { error }.
// row is the row in the spreadsheet (the headings are row 1).
export function parseLegacyCsv(text) {
  const { rows, error } = parseCsv(text);
  if (error) return { rows: [], error };
  if (!rows.length) return { rows: [], error: 'The file is empty.' };
  const head = rows[0].map(norm);
  const at = {};
  for (const [key, name, also] of LEGACY_COLUMNS) at[key] = head.findIndex((h) => h === norm(name) || also.includes(h));
  const missing = LEGACY_COLUMNS.filter(([key]) => key !== 'title' && at[key] < 0).map(([, name]) => name);
  if (missing.length) return { rows: [], error: `The first row must name the columns. Missing: ${missing.join(', ')}. Download the template to see them.` };
  if (rows.length - 1 > LEGACY_MAX_ROWS) return { rows: [], error: `The file has ${rows.length - 1} rows; one batch takes at most ${LEGACY_MAX_ROWS}. Split it (for example by school year).` };
  return {
    rows: rows.slice(1).map((r, i) => Object.fromEntries([['row', i + 2], ...LEGACY_COLUMNS.map(([key]) => [key, at[key] < 0 ? '' : String(r[at[key]] ?? '').trim()])])),
    error: null,
  };
}

// One typed row → its values checked (no look-ups): { termName, code, title, units, grade, remark, passed } or { error }.
export function checkLegacyRow(r, passing = PASSING_GRADE) {
  const termName = String(r.termName || '').trim();
  const code = String(r.code || '').trim();
  if (!termName) return { error: 'The term is empty (write it as the old record does, e.g. "First Semester 2019-2020").' };
  if (termName.length > 60) return { error: 'The term is longer than 60 characters.' };
  if (!code) return { error: 'The subject code is empty.' };
  if (code.length > 30) return { error: 'The subject code is longer than 30 characters.' };
  const units = Number(String(r.units ?? '').replace(',', '.'));
  if (String(r.units ?? '').trim() === '' || !Number.isFinite(units) || units < 0 || units > 12) return { error: `Units "${String(r.units ?? '').slice(0, 10)}" must be a number from 0 to 12.` };
  const g = legacyGrade(r.grade, passing);
  if (g.error) return { error: g.error };
  return { termName, code, title: String(r.title || '').trim().slice(0, 160), units, ...g };
}

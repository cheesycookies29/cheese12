// The dean's side sheet on a grade sheet (dashboard.js), without the page around it, so it can be tested on its own.

// The grade sheet's grades in bands (best first), the pass count, the average, and what is worth a look before
// approving: how close the failing grades are to passing, and students not officially enrolled.
export function sheetFindings(rowsIn, passPercent) {
  const graded = rowsIn.filter((r) => r.grade != null);
  const bands = [
    ['1.00 to 1.75', (g) => g <= 1.75],
    ['2.00 to 2.50', (g) => g > 1.75 && g <= 2.5],
    ['2.75 to 3.00', (g) => g > 2.5 && g <= 3],
    ['Failed', (g) => g > 3],
  ].map(([label, test]) => ({ label, n: graded.filter((r) => test(Number(r.grade))).length }));
  const failing = graded.filter((r) => Number(r.grade) > 3);
  if (failing.length && failing.every((r) => Number(r.grade) === 5)) bands[3].label = '5.00, failed';
  const failed = rowsIn.filter((r) => r.remark === 'failed');
  const percents = graded.map((r) => Number(r.percent)).filter((p) => Number.isFinite(p));
  const average = percents.length ? Math.round(percents.reduce((a, b) => a + b, 0) / percents.length) : null;
  const near = passPercent != null && failed.length && failed.every((r) => r.percent != null && passPercent - Number(r.percent) <= 2);
  const byPercent = new Map();
  for (const r of failed) byPercent.set(r.percent, [...(byPercent.get(r.percent) || []), r.name]);
  return {
    bands: bands.filter((b, i) => b.n || i < 3),
    passed: rowsIn.filter((r) => r.remark === 'passed').length,
    failed: failed.length,
    inc: rowsIn.filter((r) => r.remark === 'inc').length,
    average, near,
    failingByPercent: [...byPercent].sort((a, b) => Number(a[0]) - Number(b[0])),
    notOfficial: rowsIn.filter((r) => r.official === false && !r.posted).length,
  };
}

// A student's general average in "Students in trouble": 5.00 is failing (red); worse than passing but better than
// 5.00 is below passing, in plain ink (amber means only "due within 7 days"). The words say it, not only the colour.
export function averageWords(gwa, fmt = (g) => Number(g).toFixed(2)) {
  return Number(gwa) >= 5 ? { n: `${fmt(gwa)}, failing`, tone: 'late' } : { n: `${fmt(gwa)}, below passing`, tone: '' };
}

// The result line after a decision from a side sheet, in the one form of every dashboard: "<Verb, past> <item> ·
// <figure or effect>." and, only when useful, one sentence on what happens next.
const plural = (n, one) => `${Number(n).toLocaleString('en-PH')} ${n === 1 ? one : `${one}s`}`;
export const doneWords = {
  // "Approved the grade sheet of GE101 A · 63 students. The registrar can now post it."
  approveSheet: (label, students) => `Approved the grade sheet of ${label} · ${plural(students, 'student')}. The registrar can now post it.`,
  // "Returned the grade sheet of GE101 A to Ana Ramos · with your note." (the question said what follows)
  returnSheet: (label, teacher) => `Returned the grade sheet of ${label} to ${teacher || 'the teacher'} · with your note.`,
  // "Approved the INC completion for Ivan Ramirez, BA101 · INC to 2.25." / "Rejected … · the record stays INC."
  change: (approve, what, label, from, to) => (approve
    ? `Approved the ${what} for ${label} · ${from && to ? `${from} to ${to}` : 'the new grade is on the record'}.`
    : `Rejected the ${what} for ${label} · the record stays ${from || 'as it was'}.`),
};

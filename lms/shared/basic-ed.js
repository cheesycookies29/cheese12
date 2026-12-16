// Basic education records (the laboratory high school, Grades 7 to 12), shared by the server and the
// browser: the DepEd grading rules and the parts of the SF10 (Learner's Permanent Academic Record).
// A module that is off until an administrator switches it on (UIS-PL-33, UIS-PL-44): whether ATLAS
// keeps these records is the school's decision.
//
// DepEd Order No. 8, s. 2015 (Classroom Assessment for the K to 12 Basic Education Program):
//  - a quarterly grade is a whole number from 60 to 100 (the transmuted grade);
//  - the final grade of a learning area is the average of its quarterly grades, as a whole number;
//  - MAPEH's quarterly grade is the average of Music, Arts, Physical Education and Health;
//  - the general average is the sum of the final grades divided by the number of learning areas
//    (each with the same weight), as a whole number;
//  - 75 passes. Grades 7 to 10: promoted with every learning area at 75 or more; one or two below 75
//    means remedial classes in those; three or more means retained. Grades 11 and 12 (by semester):
//    any subject below 75 means remedial classes in it.

export const GRADE_LEVELS = [7, 8, 9, 10, 11, 12];
export const isSeniorHigh = (level) => Number(level) >= 11;
export const quartersOf = (level) => (isSeniorHigh(level) ? 2 : 4);
export const PASSING = 75;
export const MIN_GRADE = 60;

export const DESCRIPTORS = [
  [90, 'Outstanding'],
  [85, 'Very Satisfactory'],
  [80, 'Satisfactory'],
  [75, 'Fairly Satisfactory'],
  [0, 'Did Not Meet Expectations'],
];
export const descriptor = (grade) => (grade == null ? '' : DESCRIPTORS.find(([min]) => grade >= min)[1]);

// Learning areas of Grades 7 to 10 (K to 12 curriculum). Senior high subjects differ by track and
// strand, so the registrar types them on each record.
export const DEFAULT_AREAS = [
  { area: 'Filipino' },
  { area: 'English' },
  { area: 'Mathematics' },
  { area: 'Science' },
  { area: 'Araling Panlipunan (AP)' },
  { area: 'Edukasyon sa Pagpapakatao (EsP)' },
  { area: 'Technology and Livelihood Education (TLE)' },
  { area: 'MAPEH', components: ['Music', 'Arts', 'Physical Education', 'Health'] },
];
export const SHS_TYPES = ['Core', 'Applied', 'Specialized'];
export const ELIGIBILITY = [
  ['elementary', 'Elementary school completer'],
  ['jhs', 'Junior high school completer'],
  ['pept', 'PEPT passer'],
  ['als', 'ALS A&E passer'],
  ['other', 'Other'],
];
export const BASIC_ED_STATUS = { promoted: 'Promoted', remedial: 'Remedial classes', retained: 'Retained', incomplete: 'Grades not complete' };
export const DEFAULT_BASIC_ED_SETTINGS = { enabled: false, areas: DEFAULT_AREAS, school: { name: '', schoolId: '', district: '', division: '', region: '' } };

// Half up, on numbers that may carry a float's dust (84.5 stays 84.5: averages of whole numbers).
export const roundGrade = (n) => Math.round(n + 1e-9);
const whole = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
// A quarterly grade as typed: a whole number 60–100, or empty. Returns { value } or { error }.
export function checkQuarterGrade(v) {
  if (v === '' || v == null) return { value: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n < MIN_GRADE || n > 100) return { error: `A quarterly grade is a whole number from ${MIN_GRADE} to 100.` };
  return { value: n };
}

// The average of grades as a whole number, or null unless every one is there.
export function average(grades) {
  const list = grades.map(whole);
  if (!list.length || list.some((g) => g == null)) return null;
  return roundGrade(list.reduce((a, g) => a + g, 0) / list.length);
}

// One row of a record (a learning area) with its quarterly grades, final grade and remark.
// row: { area, type?, q: [..], components?: [{ area, q: [..] }], remedial? }
export function areaResult(row, quarters = 4) {
  const idx = Array.from({ length: quarters }, (_, i) => i);
  const comps = (row.components || []).map((c) => ({ area: c.area, q: idx.map((i) => whole(c.q?.[i])), final: average(idx.map((i) => c.q?.[i])) }));
  // With components (MAPEH), each quarter is their average.
  const q = idx.map((i) => (comps.length ? average(comps.map((c) => c.q[i])) : whole(row.q?.[i])));
  const final = average(q);
  const remedial = whole(row.remedial);
  // After remedial classes: the recomputed final grade is the average of the final grade and the remedial class mark.
  const recomputed = final != null && final < PASSING && remedial != null ? roundGrade((final + remedial) / 2) : null;
  const passed = final == null ? null : (recomputed ?? final) >= PASSING;
  return { area: row.area, type: row.type || '', q, components: comps, final, remedial: final != null && final < PASSING ? remedial : null, recomputed, descriptor: descriptor(final), passed, remark: passed == null ? '' : passed ? 'Passed' : 'Failed' };
}

// A year's (or a semester's) record: every area, the general average and the promotion status.
export function summarize(record) {
  const quarters = quartersOf(record.gradeLevel);
  const rows = (record.rows || []).map((r) => areaResult(r, quarters));
  const finals = rows.map((r) => r.final);
  const generalAverage = rows.length ? average(finals) : null;
  let status = 'incomplete';
  const senior = isSeniorHigh(record.gradeLevel);
  if (generalAverage != null) {
    const failed = rows.filter((r) => r.final < PASSING);
    const still = failed.filter((r) => !r.passed); // not made up in remedial classes
    if (!failed.length) status = 'promoted';
    else if (!senior && failed.length >= 3) status = 'retained';
    else if (!still.length) status = 'promoted';
    else status = still.some((r) => r.remedial != null) ? 'retained' : 'remedial';
  }
  const failedAreas = rows.filter((r) => r.final != null && r.final < PASSING).map((r) => r.area);
  return { quarters, rows, generalAverage, descriptor: descriptor(generalAverage), status, statusLabel: senior && status === 'retained' ? 'To retake the failed subjects' : BASIC_ED_STATUS[status], failedAreas };
}

export const SCHOOL_YEAR_RE = /^(\d{4})-(\d{4})$/;
export const validSchoolYear = (sy) => {
  const m = SCHOOL_YEAR_RE.exec(String(sy || ''));
  return Boolean(m) && Number(m[2]) === Number(m[1]) + 1 && Number(m[1]) >= 1990 && Number(m[1]) <= 2100;
};
export const gradeLabel = (level) => `Grade ${level}`;
export const semesterLabel = (s) => (Number(s) === 2 ? 'Second Semester' : 'First Semester');
export const LRN_RE = /^\d{12}$/;

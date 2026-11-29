// Student self-registration: "Register account" on the ATLAS home page's sign-in card opens
// "Create student account". The form (public/js/hub/app.js) and the server (POST /api/auth/register
// in server/api.js) share these lists and rules, so both say the same thing about the same answer.
// The account waits as an applicant (status "pending") until the registrar admits it.

// The titles the form offers. Still to be confirmed with the school (e.g. whether to add "Dr." or
// a gender-neutral choice such as "Mx."); add or remove here and both sides follow.
export const TITLES = ['Mr.', 'Ms.', 'Mrs.'];

export const NAME_MAX = 60; // each of first, middle and last name
export const EMAIL_MAX = 160; // as an account's email anywhere in ATLAS (server/admin.js)
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A name: letters (any alphabet, with accents such as ñ), spaces, periods, apostrophes and hyphens,
// with at least one letter ("Ma. Cristina", "Dela Cruz", "Niño", "O'Neil").
const NAME_CHARS = /^[\p{L}\p{M} .'’-]+$/u;
const LETTER = /\p{L}/u;
export const cleanName = (v) => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();

// A Philippine mobile number, typed 09XXXXXXXXX or +639XXXXXXXXX (spaces, dashes, dots and brackets
// are ignored), kept in one form: +639XXXXXXXXX. Anything else: null.
export function normaliseMobile(v) {
  const s = String(v ?? '').replace(/[\s\-.()]/g, '');
  if (/^09\d{9}$/.test(s)) return `+63${s.slice(1)}`;
  if (/^\+639\d{9}$/.test(s)) return s;
  return null;
}
// +639171234567 → 0917 123 4567 (how people write it).
export const formatMobile = (v) => (/^\+639\d{9}$/.test(String(v || '')) ? `0${v.slice(3, 6)} ${v.slice(6, 9)} ${v.slice(9)}` : String(v || ''));

// The name shown everywhere: first name, middle initial, last name ("Juan D. Dela Cruz").
export function composeName({ firstName = '', middleName = '', lastName = '' }) {
  const initial = cleanName(middleName).replace(/[^\p{L}]/gu, '').slice(0, 1).toUpperCase();
  return [cleanName(firstName), initial ? `${initial}.` : '', cleanName(lastName)].filter(Boolean).join(' ');
}

const nameProblem = (label, value, required) => {
  if (!value) return required ? `Type your ${label.toLowerCase()}.` : '';
  if (value.length > NAME_MAX) return `${label}: at most ${NAME_MAX} characters.`;
  if (!NAME_CHARS.test(value) || !LETTER.test(value)) return `${label}: use letters, with spaces, periods, apostrophes or hyphens if your name has them.`;
  return '';
};

// ----- The fields the school asks for besides the name and contact (E1; like the applicant sign-up
// fields, PL-016): each Hidden, Optional or Required (settings.registration.fields). Defaults: what
// free higher education and UniFAST Form 2 need is Required; the rest Optional. To confirm with the
// school (the registrar and the data protection officer): ask only what admission needs.
export const FIELD_RULES = [
  ['hidden', 'Hidden'],
  ['optional', 'Optional'],
  ['required', 'Required'],
];
// notice: how the privacy notice names it ("collects … your <notice> …").
export const REGISTRATION_FIELDS = [
  { id: 'program', label: 'Program applied for', notice: 'the program you apply for', default: 'required' },
  { id: 'studentType', label: 'Student type and year level', notice: 'student type and year level', default: 'required' },
  { id: 'sex', label: 'Sex', notice: 'sex', default: 'required' },
  { id: 'birthDate', label: 'Birth date', notice: 'birth date', default: 'required' },
  { id: 'citizenship', label: 'Citizenship', notice: 'citizenship', default: 'required' },
  { id: 'lrn', label: 'Learner reference number (LRN)', notice: 'learner reference number (LRN)', default: 'optional' },
  { id: 'address', label: 'Home address', notice: 'home address', default: 'optional' },
  { id: 'firstDegree', label: 'First undergraduate degree?', notice: 'whether this is your first undergraduate degree', default: 'optional' },
];
export const DEFAULT_REGISTRATION_FIELDS = Object.freeze(Object.fromEntries(REGISTRATION_FIELDS.map((f) => [f.id, f.default])));
export function mergeRegistrationFields(v) {
  const rules = new Set(FIELD_RULES.map(([k]) => k));
  return Object.fromEntries(REGISTRATION_FIELDS.map((f) => [f.id, v && rules.has(v[f.id]) ? v[f.id] : f.default]));
}
// The fields the form shows (Optional or Required), in order: [{ id, label, required }].
export const shownRegistrationFields = (cfg) => {
  const c = mergeRegistrationFields(cfg);
  return REGISTRATION_FIELDS.filter((f) => c[f.id] !== 'hidden').map((f) => ({ id: f.id, label: f.label, required: c[f.id] === 'required' }));
};
// The student types a new registration can be (a continuing student does not register again).
export const ENTRY_TYPES = [
  ['new', 'New student'], // first year, from senior high school
  ['transferee', 'Transferee'], // from another college or university
  ['returnee', 'Returnee'], // coming back to this school after a break
  ['cross', 'Cross-enrollee'], // enrolled at another school, taking subjects here
];
export const SEXES = ['Male', 'Female']; // as on the PSA birth certificate (the student record's values)
// Stored as typed on the student's record; free higher education reads "Filipino" in it.
export const CITIZENSHIPS = ['Filipino', 'Filipino (dual citizen)', 'Foreign national'];
export const LRN_RE = /^\d{12}$/; // DepEd's learner reference number: 12 digits
export const ADDRESS_MAX = 300;
export const EARLIEST_BIRTH = '1900-01-01';
const realDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// The answers, cleaned: { fields } when they are all right, else { problem } (the first one, in the
// order of the form). The campus list, the program's campus, the email's uniqueness, the password
// rules and the password confirmation are the server's to check (it knows the school's accounts,
// programs and password settings). cfg: settings.registration.fields; today: YYYY-MM-DD.
export function checkRegistration(v = {}, cfg = DEFAULT_REGISTRATION_FIELDS, today = todayYmd()) {
  const rule = mergeRegistrationFields(cfg);
  const asked = (id) => rule[id] !== 'hidden';
  const f = {
    campusId: String(v.campusId ?? '').trim(),
    title: String(v.title ?? '').trim(),
    firstName: cleanName(v.firstName),
    middleName: cleanName(v.middleName),
    lastName: cleanName(v.lastName),
    email: String(v.email ?? '').trim().toLowerCase(),
    mobile: normaliseMobile(v.mobile),
  };
  const problem = (msg) => ({ problem: msg });
  if (!f.campusId) return problem('Choose your preferred campus.');
  if (!f.title) return problem('Choose your title.');
  if (!TITLES.includes(f.title)) return problem(`Choose a title from the list: ${TITLES.join(', ')}.`);
  for (const [label, key, required] of [['First name', 'firstName', true], ['Middle name', 'middleName', false], ['Last name', 'lastName', true]]) {
    const p = nameProblem(label, f[key], required);
    if (p) return problem(p);
  }
  if (!f.email) return problem('Type your email address.');
  if (f.email.length > EMAIL_MAX || !EMAIL_RE.test(f.email)) return problem('That email address does not look right.');
  if (!String(v.mobile ?? '').trim()) return problem('Type your mobile number.');
  if (!f.mobile) return problem('Type a Philippine mobile number: 09XXXXXXXXX or +639XXXXXXXXX.');
  const need = (id) => rule[id] === 'required';
  const val = (k) => String(v[k] ?? '').trim();
  // The school's fields, in the order of the form; a hidden field is ignored even when sent.
  if (asked('program')) {
    f.programId = val('programId');
    if (!f.programId && need('program')) return problem('Choose the program you apply for.');
  }
  if (asked('studentType')) {
    f.studentType = val('studentType');
    if (!f.studentType && need('studentType')) return problem('Choose what kind of student you are (new, transferee, returnee or cross-enrollee).');
    if (f.studentType && !ENTRY_TYPES.some(([k]) => k === f.studentType)) return problem('Choose a student type from the list.');
    if (f.studentType === 'new' || !f.studentType) f.yearLevel = 1;
    else {
      const y = Number(val('yearLevel') || 1);
      if (!Number.isInteger(y) || y < 1 || y > 6) return problem('Choose the year level you enter (1st to 6th year).');
      f.yearLevel = y;
    }
  }
  if (asked('sex')) {
    f.sex = val('sex');
    if (!f.sex && need('sex')) return problem('Choose your sex, as on your PSA birth certificate.');
    if (f.sex && !SEXES.includes(f.sex)) return problem('Sex is Male or Female, as on your PSA birth certificate.');
  }
  if (asked('birthDate')) {
    f.birthDate = val('birthDate');
    if (!f.birthDate && need('birthDate')) return problem('Type your birth date.');
    if (f.birthDate) {
      if (!realDate(f.birthDate)) return problem('Birth date: pick a real date.');
      if (f.birthDate >= today) return problem('Birth date must be in the past.');
      if (f.birthDate < EARLIEST_BIRTH) return problem('Birth date: check the year.');
    }
  }
  if (asked('citizenship')) {
    f.citizenship = val('citizenship');
    if (!f.citizenship && need('citizenship')) return problem('Choose your citizenship.');
    if (f.citizenship && !CITIZENSHIPS.includes(f.citizenship)) return problem('Choose your citizenship from the list.');
  }
  if (asked('lrn')) {
    f.lrn = val('lrn').replace(/[\s-]/g, '');
    if (!f.lrn && need('lrn')) return problem('Type your learner reference number (LRN), the 12 digits on your senior high school report card.');
    if (f.lrn && !LRN_RE.test(f.lrn)) return problem('The learner reference number (LRN) has 12 digits.');
  }
  if (asked('address')) {
    f.address = String(v.address ?? '').replace(/\s+/g, ' ').trim();
    if (!f.address && need('address')) return problem('Type your home address.');
    if (f.address.length > ADDRESS_MAX) return problem(`Home address: at most ${ADDRESS_MAX} characters.`);
  }
  if (asked('firstDegree')) {
    f.firstDegree = val('firstDegree');
    if (!f.firstDegree && need('firstDegree')) return problem('Say whether this is your first undergraduate degree.');
    if (f.firstDegree && !['yes', 'no'].includes(f.firstDegree)) return problem('Answer yes or no: is this your first undergraduate degree?');
  }
  return { fields: f };
}
export const PASSWORDS_DIFFER = 'The passwords do not match. Type the same password in both boxes.';

// A username for the account, from the email (the student never needs it: they sign in with their
// email). Lowercase letters, digits, dots, dashes and underscores, 3 to 40 of them, and not taken:
// "juan.delacruz@mail.com" → "juan.delacruz", then "juan.delacruz2", "juan.delacruz3"…
export function usernameFromEmail(email, taken) {
  let base = String(email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]+/g, '').replace(/^[._-]+|[._-]+$/g, '').slice(0, 34);
  if (!base) base = 'student';
  if (base.length < 3) base = `${base}.student`;
  if (!taken(base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base}${n}`;
    if (!taken(name)) return name;
  }
}

// The privacy notice students read when the school has not written its own: exactly what the form
// collects (the school's fields as set: hidden ones are not named), why, how long it is kept and
// whom to ask.
const inWords = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export function collectedRegistration(cfg) {
  const shown = new Set(shownRegistrationFields(cfg).map((f) => f.id));
  return ['your preferred campus', 'title', 'first, middle and last name', 'email address', 'mobile number', ...REGISTRATION_FIELDS.filter((f) => shown.has(f.id)).map((f) => f.notice)];
}
export function defaultPrivacyText(school, cfg = DEFAULT_REGISTRATION_FIELDS) {
  const name = school || 'The school';
  return [
    `${name} collects what you type in this form: ${inWords(collectedRegistration(cfg))}, and the password you choose (kept only in a scrambled form that nobody can read back).`,
    'They are used for two things only: to consider your registration for admission (and, once you are admitted, your enrollment, fees and free higher education), and to contact you about it. The registrar\'s office sees them.',
    'Once you are admitted, they become part of your student records and are kept as the school keeps student records. If you are not admitted, the registrar keeps them on record with the decision.',
    'To see, correct or ask about your information, or to withdraw your registration, contact the registrar\'s office (Data Privacy Act of 2012).',
  ].join('\n\n');
}

// What administrators see in the empty Terms of Use box. Students never see it: without the school's
// own terms, the form shows no Terms of Use link at all.
export const TERMS_PLACEHOLDER = 'Placeholder, to replace: write your school\'s Terms of Use for its online services here, or give the address of the page where they are published. Until you do, students see no Terms of Use link.';

export const POLICY_TEXT_MAX = 20000;
export const POLICY_URL_MAX = 500;

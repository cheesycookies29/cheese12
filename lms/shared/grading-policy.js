// The school's grading policy for ATLAS Learn (LMS-PL-10), shared by the server (enforcement) and the
// browser (the same checks as the teacher types).
//
// Two ways:
//  - 'school' (the default, as before): one list of activity types and weights for every class
//    (Admin panel → Activity types & grading).
//  - 'class': each teacher may set their class's activity types and weights, within the school's
//    limits: the weights add up to 100%; each school type has a lowest and highest share; some types
//    are required (e.g. the examination, at least 30%); teachers pick from the school's types, and
//    may add their own only if the school allows it (each within its own range).
//
// A term keeps the policy it started with (server/learn-grading.js freezes it on the first day of
// classes), so a later change never re-weights a running class.

export const POLICY_MODES = {
  school: 'The school sets the activity types and weights (the same for every class)',
  class: 'Teachers set their class\'s activity types and weights, within the school\'s limits',
};

export const DEFAULT_GRADING_POLICY = {
  mode: 'school',
  limits: {}, // { [typeId]: { min, max, required } } for the school's types (class mode)
  allowFree: false, // teachers may add types of their own (each between freeMin and freeMax)
  freeMin: 5,
  freeMax: 30,
  maxTypes: 8, // at most this many types in one class
};

const num = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d);
const round1 = (n) => Math.round(n * 10) / 10;

// A stored policy with every field present (older or partial records get the defaults).
export function mergePolicy(p = {}) {
  const src = p && typeof p === 'object' ? p : {};
  const out = { ...DEFAULT_GRADING_POLICY, ...src };
  out.mode = src.mode === 'class' ? 'class' : 'school';
  out.limits = {};
  for (const [id, l] of Object.entries(src.limits && typeof src.limits === 'object' ? src.limits : {})) {
    out.limits[id] = { min: num(l?.min, 0), max: num(l?.max, 100), required: Boolean(l?.required) };
  }
  out.allowFree = Boolean(src.allowFree);
  out.freeMin = num(src.freeMin, DEFAULT_GRADING_POLICY.freeMin);
  out.freeMax = num(src.freeMax, DEFAULT_GRADING_POLICY.freeMax);
  out.maxTypes = num(src.maxTypes, DEFAULT_GRADING_POLICY.maxTypes);
  return out;
}

// A type's allowed share in a class under `policy` (a term's frozen policy or the school's).
export const limitOf = (policy, typeId) => policy.limits?.[typeId] || { min: 0, max: 100, required: false };

// The id a teacher's own type gets: "c-" and its name in lower case (one id per name in a class).
export const freeTypeId = (name) => `c-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'type'}`;

// A class's types and weights checked against a policy. `schoolTypes`: the school's types as the
// policy has them (a term's frozen copy). Returns the cleaned list and every problem, in words.
export function checkClassTypes(policy, schoolTypes, list) {
  const problems = [];
  const types = [];
  const p = mergePolicy(policy);
  if (!Array.isArray(list) || !list.length) return { types, problems: ['Add at least one activity type.'], total: 0 };
  if (list.length > p.maxTypes) problems.push(`A class can have at most ${p.maxTypes} activity types.`);
  const names = new Set();
  const ids = new Set();
  for (const raw of list.slice(0, 20)) {
    const school = schoolTypes.find((t) => t.id === raw?.id && t.active !== false);
    const name = school ? school.name : String(raw?.name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60);
    if (!name) {
      problems.push('Every activity type needs a name.');
      continue;
    }
    const weight = Number(raw?.weight);
    const id = school ? school.id : freeTypeId(name);
    if (!school) {
      const sameName = schoolTypes.find((t) => t.active !== false && t.name.toLowerCase() === name.toLowerCase());
      if (sameName) {
        problems.push(`${name} is one of the school's types: pick it from the list.`);
        continue;
      }
      if (!p.allowFree) {
        problems.push(`${name} is not one of the school's activity types. The school's policy lets teachers pick from its list only.`);
        continue;
      }
    }
    if (names.has(name.toLowerCase()) || ids.has(id)) {
      problems.push(`${name} is in the list twice.`);
      continue;
    }
    names.add(name.toLowerCase());
    ids.add(id);
    const { min, max } = school ? limitOf(p, id) : { min: p.freeMin, max: p.freeMax };
    if (!Number.isFinite(weight) || weight < 0 || weight > 100) problems.push(`${name}: the weight must be between 0 and 100%.`);
    else if (Math.round(weight * 10) !== weight * 10) problems.push(`${name}: use at most one decimal place.`);
    else if (weight < min || weight > max) problems.push(`${name}: the school allows ${min}–${max}%${school ? '' : ' for a type a teacher adds'}; this is ${weight}%.`);
    types.push({ id, name, weight: Number.isFinite(weight) ? weight : 0, own: !school });
  }
  for (const t of schoolTypes.filter((x) => x.active !== false && limitOf(p, x.id).required)) {
    if (!types.some((x) => x.id === t.id)) problems.push(`${t.name} is required by the school (at least ${limitOf(p, t.id).min}%).`);
  }
  const total = round1(types.reduce((s, t) => s + t.weight, 0));
  if (total !== 100) problems.push(`The weights add up to ${total}%. Make them add up to 100%.`);
  return { types, problems, total };
}

// The policy's limits in a sentence or two, for teachers and the dean.
export function describeLimits(policy, schoolTypes) {
  const p = mergePolicy(policy);
  if (p.mode !== 'class') return 'The school sets the activity types and weights for every class.';
  const required = schoolTypes.filter((t) => t.active !== false && limitOf(p, t.id).required).map((t) => `${t.name} (at least ${limitOf(p, t.id).min}%)`);
  return [
    'Teachers set their class\'s weights; they must add up to 100%.',
    required.length ? `Required: ${required.join(', ')}.` : '',
    p.allowFree ? `Teachers may add types of their own, each ${p.freeMin}–${p.freeMax}%.` : 'Types come from the school\'s list.',
    `At most ${p.maxTypes} types in a class.`,
  ].filter(Boolean).join(' ');
}

// The demo school with awkward but real names, titles and amounts: what a person could type and a tidy demo never
// shows. scripts/worst-case-check.mjs opens every page with it; test/worst-case.test.js sends the same values
// through ATLAS's own forms. Addresses use example.com and .test, so nothing points at a real inbox or site.
export const PEOPLE = [
  ['Maria Consolacion Encarnacion', 'Villanueva-Dimaculangan de los Santos'], // long, compound, a hyphen
  ['Jo', 'Uy'], // very short
  ['María José', "D'Señorán y Peñaflor"], // accents, ñ, an apostrophe, a lowercase particle
  ['Đặng Thị', 'Ngọc Hân'], // stacked marks: cut off by a tight line
  ['秀英', '王'], // no spaces, no capitals
  ['نور الهدى', 'عبد الرحمن'], // right to left
  ['Christopher Alexander', 'Montgomery III'],
  ['Wolfeschlegelsteinhausenbergerdorff', 'Oberhauser-Wettstein'], // one word wider than a phone's column
  ['🦊 Fox', 'O’Brien'], // an emoji first: half a character as initials
  ['dana', 'cruz'],
];
export const NAMES = PEOPLE.map((p) => p.join(' '));
export const TITLES = [
  'Interdisciplinary Perspectives on Sustainable Agriculture, Agrarian Reform and Community-Based Rural Development in the Bicol Region',
  'Q', // one letter
  '<b class="worst-tag">Bold</b> & "quoted" <script>worst()</script>', // shown as typed, never as markup
  'Pneumonoultramicroscopicsilicovolcanoconiosis_and_other_words_without_a_single_space_in_them_v12', // nowhere to break
  '**Not bold** — 100% “done” · ½ of ₱1,000,000.00',
];
export const FILES = [
  'Q3 Board Deck — FINAL (revised) v12 [approved by legal, for signature of the University President].pdf',
  'IMG_20250914_183022_HDR_portrait_edited_edited_edited_edited_edited_edited_edited.pdf',
];
export const COMPANIES = [
  'Bicol Regional Integrated Agricultural Machinery, Laboratory Equipment and General Merchandise Corporation (Naga City Branch)',
  'A',
  'Peñafrancia & Sons “Sari-Sari” Enterprises <Main>',
];
export const EMAIL = 'maria.consolacion.villanueva-dimaculangan@northwind-industries-holdings.example.com';
export const URL_LONG = 'https://example.com/workspaces/registrar/projects/first-semester-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved&assignee=nobody';
export const PARAGRAPH = `${'A long pasted description that goes on without saying much, as pasted descriptions do. '.repeat(20)}\n\n${URL_LONG}\nLine two`;
// Amounts of a large university: ₱1,205,600,000.00 beside ₱0.01.
export const SCALE = 137;

const MONEY = /^(amount|gross|net|debit|credit|cost|unitCost|unitPrice|total|taxTotal|depBooked|residual|original|adjusted|estimate|abc|price|balance|begin|ending)$/;
const scale = (x) => {
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) {
    if (typeof v === 'number' && MONEY.test(k)) x[k] = Math.round(v * SCALE * 100) / 100;
    else scale(v);
  }
};

// Changes the demo's records in place. The accounts keep their usernames, so everyone signs in as before.
export function makeAwkward(data) {
  const pick = (list, i) => list[i % list.length];
  const demo = (k) => (data[k] || []).filter((x) => x.demo);
  data.settings.schoolName = 'Lancaster Polytechnic State University of Agriculture, Arts, Sciences and Technology – Camarines Sur';
  data.campuses[0].name = 'Main Campus and Institute of Continuing Education, San Jose';
  const renamed = new Map();
  demo('users').forEach((u, i) => {
    renamed.set(u.id, pick(NAMES, i));
    Object.assign(u, { name: pick(NAMES, i), email: i % 2 ? EMAIL.replace('maria', `m${i}`) : 'a@b.test' });
  });
  demo('employees').forEach((e, i) => {
    const [firstName, lastName] = pick(PEOPLE, i);
    Object.assign(e, { firstName, lastName, middleName: i % 3 ? '' : 'Concepcion', email: EMAIL, position: i % 2 ? 'Associate Professor V, Program Chair and Officer-in-Charge, Research and Extension' : 'I', department: i % 2 ? e.department : TITLES[0] });
  });
  demo('courses').forEach((c, i) => Object.assign(c, { title: pick(TITLES, i), description: pick([PARAGRAPH, ''], i) }));
  demo('programs').forEach((p, i) => Object.assign(p, { name: pick(TITLES, i) }));
  demo('sections').forEach((s, i) => Object.assign(s, { name: pick(['BSIT-2A-Evening-Irregular', 'A', s.name], i), room: pick(['Engineering and Agricultural Science Building, Room 1204-B (Annex)', '', '1'], i) }));
  for (const k of ['assignments', 'announcements', 'news', 'events', 'lessons', 'resources', 'jobOpenings', 'ldTrainings']) demo(k).forEach((x, i) => {
    if (typeof x.title === 'string') x.title = pick(TITLES, i);
    for (const f of ['body', 'instructions', 'description']) if (typeof x[f] === 'string') x[f] = pick([PARAGRAPH, '', '<b class="worst-tag">x</b>'], i);
  });
  for (const d of demo('documents')) d.versions?.forEach((v, i) => { v.name = pick(FILES, i + d.versions.length); });
  demo('chatMessages').forEach((m, i) => { if (typeof m.text === 'string') m.text = pick([m.text, URL_LONG, '👍', TITLES[2], PARAGRAPH], i); });
  demo('finCards').forEach((c, i) => Object.assign(c, { name: c.kind === 'supplier' ? pick(COMPANIES, i) : renamed.get(c.userId) || pick(NAMES, i), email: EMAIL }));
  for (const k of ['finObligations', 'finDvs', 'finPrs', 'finJournals']) demo(k).forEach((x, i) => {
    for (const f of ['particulars', 'purpose']) if (typeof x[f] === 'string') x[f] = pick([x[f], PARAGRAPH, TITLES[3], TITLES[2]], i);
  });
  for (const k of Object.keys(data)) if (/^fin[A-Z]/.test(k) && Array.isArray(data[k])) scale(data[k]);
  // Nothing at all, where that is allowed.
  data.finRfqs = [];
  return data;
}

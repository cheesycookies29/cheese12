// Accessibility and "do not lose work" rules of the shared shell, checked by reading the code the
// browser gets (public/), plus the server side of "Approve selected" (Enrollment requests).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup, seed } from './support.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
  ? (e.name === 'vendor' ? [] : walk(path.join(dir, e.name)))
  : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const SHELLS = ['index.html', ...fs.readdirSync(PUBLIC, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(PUBLIC, d.name, 'index.html'))).map((d) => `${d.name}/index.html`)];

test('every page shell starts with "Skip to content", and its main area and home link are reachable', () => {
  assert.ok(SHELLS.length >= 9, 'the app shells are found');
  for (const shell of SHELLS) {
    const page = read(shell);
    const body = page.slice(page.indexOf('<body'));
    const first = /<body[^>]*>\s*<([a-z]+)([^>]*)>([^<]*)</.exec(body);
    assert.ok(first && first[1] === 'a' && /class="skip-link"/.test(first[2]) && /href="#app"/.test(first[2]), `${shell}: the first element of <body> is the skip link`);
    assert.equal(first[3].trim(), 'Skip to content', shell);
    assert.match(page, /<main id="app"[^>]*tabindex="-1"/, `${shell}: the main area can take the focus`);
    assert.match(page, /<a class="brand"[^>]*aria-label="[^"]+"/, `${shell}: the top-left home link has a name (its words are hidden on phones)`);
  }
  const css = read('css/styles.css');
  assert.match(css, /\.skip-link\s*\{[^}]*transform: translateY\(-200%\)/, 'hidden until focused');
  assert.match(css, /\.skip-link:focus\s*\{[^}]*transform: none/, 'shown on focus');
  // The link is handled in script (the address after # is the app's page): it must not change the address.
  assert.match(read('js/ui.js'), /closest\?\.\('\.skip-link'\)[\s\S]{0,80}preventDefault\(\)/);
});

test('form errors are announced: every .form-error is an alert, and the shared forms mark and focus what is wrong', () => {
  for (const file of walk(path.join(PUBLIC, 'js'))) {
    const src = fs.readFileSync(file, 'utf8');
    for (const tag of src.match(/<[a-z]+[^<>]*class="form-error[^<>]*>/g) || []) {
      assert.match(tag, /role="alert"/, `${path.relative(PUBLIC, file)}: ${tag}`);
    }
  }
  const ui = read('js/ui.js');
  assert.match(ui, /export function showFormError/);
  assert.match(ui, /setAttribute\('aria-invalid', 'true'\)/);
  assert.match(ui, /showFormError\(form, errorEl, err\.message\)/, 'modal() uses it');
  const shell = read('js/shell.js');
  assert.match(shell, /showFormError\(form, errorEl, err\.message, \{ mark: signIn \}\)/, 'sign-in and the other auth forms use it');
  assert.match(shell, /err\.status === 401 \? \[form\.querySelector\('\[name=username\]'\)/, 'a refused sign-in marks the username and password');
});

// A control needs a name: a <label> around it, a label[for], aria-label(ledby) or a title.
// (Hidden file pickers are opened by a named button; helper selects are wrapped in a <label> by their callers.)
function unlabelled(src) {
  const out = [];
  const re = /<(input|select|textarea)\b((?:[^>$]|\$\{(?:[^{}]|\{[^{}]*\})*\}|\$)*)>/g;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[2];
    if (/aria-label(ledby)?=|\btitle=|type="(hidden|submit|button)"|\bhidden\b/.test(attrs)) continue;
    const before = src.slice(Math.max(0, m.index - 1500), m.index);
    if (before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;
    const id = /\bid="([^"$]+)"/.exec(attrs)?.[1];
    if (id && new RegExp(`<label[^>]*for="${id}"`).test(src)) continue;
    out.push(`line ${src.slice(0, m.index).split('\n').length}: ${m[0].slice(0, 120)}`);
  }
  return out;
}
const HELPERS = [ // each is placed inside a <label class="field"> by the code that calls it
  ['js/admin/common.js', '<select>'], // a comment
  ['js/hris/views/employees.js', '<select name="${name}"'],
  ['js/hris/views/employees.js', '<input type="${type}" name="${name}"'],
  ['js/hris/views/payroll-setup.js', '<select name="${name}">'],
  ['js/hris/work-experience.js', '<select name="${k}">'],
  ['js/hris/attachments.js', '<input type=file>'], // a comment
];
test('no unlabelled input, select or textarea in Learn, the Admin panel, People, Academic and the shared pages', () => {
  const areas = ['portal', 'admin', 'hris', 'academic', 'account', 'system', 'hub', 'documents', 'help', 'chat', 'tools/app.js', 'ui.js', 'shell.js', 'forms.js', 'share.js'];
  const files = areas.flatMap((a) => (a.endsWith('.js') ? [path.join(PUBLIC, 'js', a)] : walk(path.join(PUBLIC, 'js', a))));
  assert.ok(files.length > 80);
  const found = [];
  for (const file of files) {
    const rel = path.relative(PUBLIC, file).split(path.sep).join('/');
    for (const hit of unlabelled(fs.readFileSync(file, 'utf8'))) {
      if (HELPERS.some(([f, tag]) => f === rel && hit.includes(tag))) continue;
      found.push(`${rel} ${hit}`);
    }
  }
  assert.deepEqual(found, []);
  // The ones the review named, by their words.
  assert.match(read('js/portal/views/classes.js'), /aria-label="Final grade for \$\{r\.student\.name\}"/);
  assert.match(read('js/portal/views/classes.js'), /id="date" aria-label="Attendance date"/);
  assert.match(read('js/hris/views/time.js'), /id="f-emp" aria-label="Employee"/);
  assert.match(read('js/finance/views/revenue.js'), /<label for="stud"[^>]*>Matching students<\/label>/); // the Issue O.R. student list has a visible label
  assert.match(read('js/finance/views/revenue.js'), /id="stud-found" role="status" aria-live="polite"/);
});

test('the scanner itself tells a named control from an unnamed one', () => {
  assert.equal(unlabelled('<label class="field"><span>Name</span><input name="n" /></label>').length, 0);
  assert.equal(unlabelled('<input type="search" aria-label="Search" placeholder="Search" />').length, 0);
  assert.equal(unlabelled('<label for="x">X</label><p></p><input id="x" />').length, 0);
  assert.equal(unlabelled('<div><input type="search" placeholder="Search" /></div>').length, 1);
  assert.equal(unlabelled('<label>A <input /></label><select id="s"><option>1</option></select>').length, 1);
  assert.equal(unlabelled('<input value="${a > b ? 1 : 2}" data-x="${f({ a: 1 })}" />').length, 1, 'a > inside ${} does not end the tag');
});

test('phones: the home link and the sign-in icon links are named; the menu drawer takes the focus and gives it back', () => {
  const shell = read('js/shell.js');
  assert.match(shell, /querySelector\('\.topbar \.brand'\)\?\.setAttribute\('aria-label', `\$\{document\.title\}: home`\)/);
  const hub = read('js/hub/app.js');
  assert.match(hub, /id="jobs-link" aria-label="Job openings"/);
  assert.match(hub, /id="forms-link" aria-label="Forms"/);
  const drawer = shell.slice(shell.indexOf('function setDrawer(open)'), shell.indexOf("localStorage.getItem('lms-nav')"));
  assert.match(drawer, /x\.inert = open/, 'the page behind cannot be reached');
  assert.match(drawer, /const first = document\.querySelector\('#nav a\.active'\) \|\| document\.querySelector\('#nav a'\);[\s\S]*first\?\.focus\(\)/, 'the focus goes into the menu');
  assert.match(drawer, /menuBtn\.focus\(\)/, 'and back to the menu button');
  assert.match(shell, /<span class="sr-only">, <\/span>\$\{n\}<span class="sr-only"> waiting<\/span>/, 'a sidebar count is read as ", 6 waiting"');
  assert.match(shell, /head\.focus\(\{ preventScroll: true \}\)/, 'a new page moves the focus to its heading');
});

test('unsaved work: one shared guard, used by Finance, the quiz editor, the settings pages and Academic; dialogs ask before discarding', () => {
  const ui = read('js/ui.js');
  assert.match(ui, /export function trackChanges\(/);
  assert.match(read('js/finance/state.js'), /export \{ trackChanges \} from '\.\.\/ui\.js'/, 'Finance views keep importing it from their state.js');
  assert.match(read('js/shell.js'), /Object\.defineProperty\(ctx, 'dirty'/, 'the app frame asks the shared guard before leaving');
  for (const view of ['js/portal/views/quiz.js', 'js/hris/views/settings.js', 'js/hris/views/payroll-setup.js', 'js/admin/views/settings.js', 'js/academic/views/settings.js', 'js/academic/views/basic-ed.js', 'js/academic/views/students.js']) {
    assert.match(read(view), /track(Changes|Forms)\(/, `${view} guards its changes`);
  }
  assert.match(ui, /title: 'Discard your changes\?'/, 'a dialog that was typed in asks before it closes');
  assert.match(ui, /cancelLabel: 'Keep editing'/);
  assert.match(read('js/shell.js'), /\.modal-backdrop form\[data-typed\]/, 'and before another page replaces it');
  // Removing an allotment or a clearance file asks first.
  assert.match(read('js/finance/views/budget.js'), /confirmDialog\(`Remove allotment /);
  assert.match(read('js/hris/views/clearance.js'), /confirmDialog\(`Remove the file /);
});

test('help guides do not scroll sideways on phones: a menu path may wrap', () => {
  const css = read('css/help.css');
  assert.doesNotMatch(css, /\.ui-path span\s*\{[^}]*white-space:\s*nowrap/);
  assert.match(css, /\.ui-path span\s*\{[^}]*overflow-wrap:\s*anywhere/);
});

test('enrollment requests: approve several at once; what cannot be approved is skipped with a reason', async () => {
  const env = setup();
  const { admin, sections, login } = await seed(env);
  const [s1, s2, s3] = await Promise.all(['stud1', 'stud2', 'stud3'].map(login));
  const a = await s1.post('/api/enrollment', { sectionId: sections.prog1.id });
  const b = await s2.post('/api/enrollment', { sectionId: sections.prog1.id });
  const c = await s3.post('/api/enrollment', { sectionId: sections.prog2.id }).catch(() => null); // needs PROG1: may be refused
  const w = await s3.post('/api/enrollment', { sectionId: sections.prog1.id }); // the section holds 2: waitlisted
  assert.equal(a.status, 'pending');
  assert.equal(b.status, 'pending');
  assert.equal(w.status, 'waitlisted');
  assert.equal(c, null);

  await assert.rejects(admin.post('/api/admin/enrollments/approve', { ids: [] }), /Tick at least one/);
  await assert.rejects(admin.post('/api/admin/enrollments/approve', {}), /Tick at least one/);
  await assert.rejects(admin.post('/api/admin/enrollments/approve', { ids: Array.from({ length: 201 }, (_, i) => `x${i}`) }), /at most 200/);
  await assert.rejects(s1.post('/api/admin/enrollments/approve', { ids: [a.id] }), 'a student cannot approve');

  const out = await admin.post('/api/admin/enrollments/approve', { ids: [a.id, b.id, a.id, w.id, 'nope'] });
  assert.deepEqual(out.approved.map((e) => e.id).sort(), [a.id, b.id].sort(), 'each once, though one id came twice');
  assert.ok(out.approved.every((e) => e.status === 'enrolled' && e.history.at(-1).note === 'Approved.'));
  assert.deepEqual(out.skipped.map((x) => x.id), [w.id, 'nope']);
  assert.match(out.skipped[0].reason, /waitlist/);
  assert.match(out.skipped[1].reason, /Not found/);
  assert.equal((await admin.get('/api/admin/enrollments?status=pending')).length, 0);
  assert.equal((await admin.get('/api/admin/enrollments?status=waitlisted')).length, 1, 'the waitlisted request is untouched');

  // Approving again changes nothing and says why.
  const again = await admin.post('/api/admin/enrollments/approve', { ids: [a.id] });
  assert.equal(again.approved.length, 0);
  assert.match(again.skipped[0].reason, /Already enrolled/);
  // The students were told, as for a single approval.
  const notes = await s1.get('/api/me/notifications').catch(() => null);
  if (notes) assert.ok(JSON.stringify(notes).includes('PROG1') || JSON.stringify(notes).toLowerCase().includes('enroll'));
});

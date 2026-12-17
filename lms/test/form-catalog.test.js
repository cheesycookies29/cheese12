// The built-in forms catalog of Document circulation (shared/form-catalog.js, server/forms.js): every
// form the modules ask for, listed once as "Awaiting file" until the school uploads its copy; the tag
// that names a form across versions; GET /api/forms/by-tag/:tag behind "Get the form" on the screens
// (public/js/forms.js formLink); Not used here; the decisions kept; the demo filling some of them; the
// applicants' checklist items naming a form; and every tag the code uses being in the catalog.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './support.js';
import { createApi } from '../server/api.js';
import { hashPassword } from '../server/auth.js';
import { demoPdf } from '../server/demo.js';
import { FORM_CATALOG, CATALOG_TAGS, MODULE_OFFICES, catalogEntry, normalizeTag, TAG_RE } from '../shared/form-catalog.js';
import { FORM_MODULES, FORM_MODULE_IDS } from '../shared/forms.js';
import { DEFAULT_CHECKLISTS, SUGGESTED_ITEMS, mergeApplicantDocs } from '../shared/recruitment-docs.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW = 'password123';
const PDF = demoPdf('Leave application', ['The school\'s own copy. Marker CATALOG-LEAVE']);
const fails = (promise, status, re) => assert.rejects(promise, (err) => {
  assert.equal(err.status, status, `${err.status}: ${err.message}`);
  if (re) assert.match(err.message, re);
  return true;
});

async function school(env = setup({ options: { rateLimits: 'off' } })) {
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  const campusIds = [(await admin.get('/api/admin/campuses'))[0].id];
  const hash = hashPassword(PW);
  for (const [role, username, name] of [['teacher', 'tess', 'Tess Teacher'], ['student', 'sam', 'Sam Student'], ['registrar', 'rita', 'Rita Registrar'], ['hr', 'hana', 'Hana HR'], ['accountant', 'alma', 'Alma Accountant'], ['staff', 'lito', 'Lito Staff'], ['guardian', 'gina', 'Gina Guardian']]) {
    env.db.data.users.push({ id: `u-${username}`, role, username, name, status: 'active', passwordHash: hash, mustChangePassword: false, campusIds, createdAt: new Date().toISOString() });
  }
  const P = {};
  for (const u of ['tess', 'sam', 'rita', 'hana', 'alma', 'lito', 'gina']) {
    P[u] = env.client();
    await P[u].post('/api/hub/login', { username: u, password: PW });
  }
  return { env, admin, P, anon: env.client() };
}
async function upload(c, name, buf, extra = {}) {
  const { id, chunkBytes } = await c.post('/api/forms/manage/uploads', { name, size: buf.length });
  for (let at = 0; at < buf.length; at += chunkBytes) await c.put(`/api/forms/manage/uploads/${id}`, { offset: at, data: buf.subarray(at, at + chunkBytes).toString('base64') });
  return c.post(`/api/forms/manage/uploads/${id}/finish`, extra);
}
const byTag = (env, tag) => env.db.data.forms.filter((f) => f.tag === tag);
const rowOf = async (c, tag) => (await c.get('/api/forms/manage')).forms.find((f) => f.tag === tag && f.status !== 'retired');
const cleanup = (env) => {
  fs.rmSync(env.api.forms.dir, { recursive: true, force: true });
  fs.rmSync(env.api.documents.dir, { recursive: true, force: true });
};

// ----- The catalog itself -----
test('the catalog: 60 forms, one per tag of the workbook, neutral, each with module, kind, audience and office', () => {
  assert.equal(FORM_CATALOG.length, 60);
  assert.equal(new Set(CATALOG_TAGS).size, 60, 'one entry per tag');
  // The same numbers as the workbook's list of forms (scripts/*-requests-workbook.py FORM_TEMPLATES),
  // and the same kind: a blank form people fill, or one ATLAS prints (the uploaded copy is the layout).
  const workbook = fs.readdirSync(path.join(ROOT, 'scripts')).find((f) => f.endsWith('-requests-workbook.py'));
  const py = fs.readFileSync(path.join(ROOT, 'scripts', workbook), 'utf8');
  const rows = [...py.matchAll(/^ {4}\('[A-Z]+-(T-\d{2})', .*?, (FORM_BLANK|FORM_PRINTS), /gm)].map((m) => [m[1], m[2] === 'FORM_BLANK' ? 'fill' : 'reference']);
  assert.equal(rows.length, 60);
  assert.deepEqual(Object.fromEntries(rows), Object.fromEntries(FORM_CATALOG.map((e) => [e.tag, e.kind])));
  for (const e of FORM_CATALOG) {
    assert.match(e.tag, TAG_RE);
    assert.ok(FORM_MODULE_IDS.includes(e.module) && e.module !== 'dms', `${e.tag}: ${e.module}`);
    assert.ok(e.title && e.category && e.office, e.tag);
    assert.ok(['fill', 'reference'].includes(e.kind), e.tag);
    const allowed = FORM_MODULES.find((m) => m.id === e.module).audience;
    assert.ok(e.audience.length && e.audience.every((r) => allowed.includes(r)), `${e.tag}: every account type is one its module is for`);
    // A reference layout is for the module's offices only, never public.
    if (e.kind === 'reference') assert.deepEqual([e.audience, e.public], [MODULE_OFFICES[e.module], false], e.tag);
    assert.ok(Array.isArray(e.usedAt) && e.usedAt.every((u) => /^\/(?:[a-z]+\/)?(?:#\/?[a-z/-]*|#register)?$/.test(u)), `${e.tag}: ${e.usedAt}`);
  }
  // Public: the forms people outside the school need (the PDS applicants send, a job application, the
  // enrollment form, a request for a document).
  assert.deepEqual(FORM_CATALOG.filter((e) => e.public).map((e) => e.tag), ['T-01', 'T-17', 'T-49', 'T-60']);
  // Ranges: People T-01 to T-19, T-70 and T-71; Finance T-20 to T-39; Academic T-40 to T-49 and T-60 to T-64.
  assert.deepEqual(FORM_CATALOG.filter((e) => e.module === 'fmis').map((e) => e.tag), Array.from({ length: 20 }, (_, i) => `T-${20 + i}`));
  // Neutral: tags without a school's prefix, and no school's name in the titles or offices.
  const text = fs.readFileSync(path.join(ROOT, 'shared', 'form-catalog.js'), 'utf8');
  assert.doesNotMatch(text, /[A-Z]{3,}-T-\d/);
  assert.ok(FORM_CATALOG.every((e) => !/\b(?:university|college of|state)\b/i.test(`${e.title} ${e.office}`)), 'neutral titles and offices');
  assert.equal(normalizeTag(' t-01 '), 'T-01');
  assert.equal(catalogEntry('t-10').title, 'Application for Leave (CSC Form 6)');
});

// ----- The migration -----
test('the migration: one record Awaiting file per catalog form, once; a second start makes nothing; one audit entry', async () => {
  const { env, admin, P } = await school();
  const catalog = env.db.data.forms.filter((f) => f.origin === 'catalog');
  assert.equal(catalog.length, 60);
  assert.ok(catalog.every((f) => f.status === 'awaiting' && f.versions.length === 0 && f.currentVersion === 0 && !f.everPublished && !f.demo));
  assert.deepEqual(catalog.map((f) => f.tag), CATALOG_TAGS);
  const pds = catalog.find((f) => f.tag === 'T-01');
  assert.deepEqual([pds.module, pds.category, pds.office, pds.public], ['hris', 'Personnel records', 'HR office', true]);
  assert.ok(pds.audience.includes('teacher') && !pds.audience.includes('student'));
  assert.equal(Object.keys(env.db.data.formCatalog.seeded).length, 60);
  const summary = () => env.api.audit.entries().filter((e) => e.system === 'forms' && e.action === 'Listed the built-in forms catalog');
  assert.equal(summary().length, 1, 'one summary entry');
  assert.match(summary()[0].detail, /^60 forms awaiting a file \(.*People 21.*Finance 20.*\): T-01, T-02/);
  // A restart (the same data): nothing new.
  createApi(env.db, { clock: () => new Date('2026-08-10T10:00:00'), rateLimits: 'off' });
  assert.equal(env.db.data.forms.length, 60);
  assert.equal(summary().length, 1);
  // Managers see Awaiting file in their modules' counts.
  const counts = (await admin.get('/api/forms/manage')).modules.find((m) => m.id === 'hris').counts;
  assert.deepEqual([counts.awaiting, counts.published, counts.total], [21, 0, 21]);
  assert.equal((await P.hana.get('/api/forms/manage')).forms.filter((f) => f.status === 'awaiting').length, 21);
  cleanup(env);
});

test('the migration respects what the school decided: a form deleted, marked Not used or retagged is never made again', async () => {
  const { env, admin } = await school();
  const t11 = await rowOf(admin, 'T-11');
  const t09 = await rowOf(admin, 'T-09');
  const t14 = await rowOf(admin, 'T-14');
  assert.equal(t11.deletable, true, 'a form awaiting its file may be deleted');
  await admin.del(`/api/forms/manage/${t11.id}`);
  await admin.post(`/api/forms/manage/${t09.id}/not-used`, {});
  await admin.put(`/api/forms/manage/${t14.id}`, { tag: 'HR-IDP' });
  const decisions = env.db.data.formCatalog.decisions;
  assert.deepEqual(decisions.map((d) => [d.tag, d.decision, d.byName]), [['T-11', 'deleted', 'Ada Admin'], ['T-09', 'notused', 'Ada Admin']]);
  // Restarts: none of the three comes back.
  createApi(env.db, { clock: () => new Date('2026-08-10T10:00:00'), rateLimits: 'off' });
  createApi(env.db, { clock: () => new Date('2026-08-10T10:00:00'), rateLimits: 'off' });
  assert.deepEqual(byTag(env, 'T-11'), []);
  assert.deepEqual(byTag(env, 'T-09').map((f) => f.status), ['notused']);
  assert.deepEqual(byTag(env, 'T-14'), []);
  assert.equal(env.db.data.forms.length, 59);
  // A school whose forms had tags before the catalog came: those are kept, the others are made.
  const env2 = setup();
  const school2 = env2.db.data;
  school2.forms = [{ id: 'own-pds', title: 'Our PDS', tag: 'T-01', module: 'hris', category: '', code: '', description: '', audience: ['staff'], public: false, status: 'draft', everPublished: false, versions: [], currentVersion: 0 }];
  delete school2.formCatalog;
  createApi(env2.db, { clock: () => new Date('2026-08-10T10:00:00') });
  assert.deepEqual(byTag(env2, 'T-01').map((f) => f.id), ['own-pds']);
  assert.equal(env2.db.data.forms.length, 60);
  cleanup(env);
  cleanup(env2);
});

// ----- Who sees the forms awaiting a file -----
test('awaiting and Not used forms: never shown to users or the public; managers see their modules\' only', async () => {
  const { env, admin, P, anon } = await school();
  for (const [who, module] of [['tess', 'hris'], ['lito', 'hris'], ['sam', 'uis'], ['tess', 'lms'], ['gina', 'lms'], ['lito', 'fmis'], ['sam', 'home']]) {
    assert.equal((await P[who].get(`/api/forms?module=${module}`)).total, 0, `${who} in ${module}`);
  }
  assert.equal((await anon.get('/api/public/forms')).total, 0);
  // Each manager: their modules' forms awaiting a file, none of the others.
  const mine = async (c) => [...new Set((await c.get('/api/forms/manage')).forms.filter((f) => f.status === 'awaiting').map((f) => f.module))].sort();
  assert.deepEqual(await mine(P.hana), ['hris']);
  assert.deepEqual(await mine(P.alma), ['fmis']);
  assert.deepEqual(await mine(P.rita), ['lms', 'uis']);
  assert.deepEqual(await mine(admin), ['fmis', 'home', 'hris', 'lms', 'uis']);
  // Another module's catalog form: as if it were not there.
  const t21 = env.db.data.forms.find((f) => f.tag === 'T-21');
  await fails(P.hana.post(`/api/forms/manage/${t21.id}/not-used`, {}), 404);
  await fails(P.hana.put(`/api/forms/manage/${t21.id}`, { title: 'x' }), 404);
  // Users may not manage at all.
  await fails(P.tess.post(`/api/forms/manage/${t21.id}/not-used`, {}), 403);
  // Not used: hidden and skipped; Used here again puts it back; both in the audit log.
  const t12 = await rowOf(P.hana, 'T-12');
  const nu = await P.hana.post(`/api/forms/manage/${t12.id}/not-used`, {});
  assert.deepEqual([nu.status, nu.statusLabel, nu.deletable], ['notused', 'Not used here', true]);
  await fails(upload(P.hana, 'wfh.pdf', PDF, { formId: t12.id }), 400, /Not used here.*Used here again/);
  await fails(P.hana.post(`/api/forms/manage/${t12.id}/publish`, {}), 400, /Not used here/);
  assert.equal((await P.hana.get('/api/forms/manage')).modules[0].counts.notused, 1);
  const back = await P.hana.post(`/api/forms/manage/${t12.id}/used-again`, {});
  assert.equal(back.status, 'awaiting');
  await fails(P.hana.post(`/api/forms/manage/${t12.id}/used-again`, {}), 400, /not marked/);
  const trail = env.api.audit.entries().filter((e) => e.system === 'forms').map((e) => e.action);
  assert.ok(trail.includes('Marked a form Not used here') && trail.includes('Marked a form used here again'));
  assert.deepEqual(env.db.data.formCatalog.decisions.map((d) => [d.tag, d.decision]), [['T-12', 'notused'], ['T-12', 'used']]);
  // A published form cannot be marked Not used (it is retired instead), and an awaiting one cannot be published or retired.
  const t13 = await rowOf(P.hana, 'T-13');
  await fails(P.hana.post(`/api/forms/manage/${t13.id}/publish`, {}), 400, /Upload the file first/);
  await fails(P.hana.post(`/api/forms/manage/${t13.id}/retire`, {}), 400, /Upload the file first/);
  cleanup(env);
});

// ----- Upload the file -----
test('Upload the file: the first version publishes the catalog form at once; its users get it', async () => {
  const { env, P } = await school();
  const leave = await rowOf(P.hana, 'T-10');
  assert.equal(leave.catalog.kind, 'fill');
  const row = await upload(P.hana, 'Leave form.pdf', PDF, { formId: leave.id });
  assert.deepEqual([row.id, row.status, row.everPublished, row.current.no, row.current.note, row.tag, row.deletable], [leave.id, 'published', true, 1, 'First version', 'T-10', false]);
  const list = await P.tess.get('/api/forms?module=hris');
  assert.deepEqual(list.categories.flatMap((c) => c.forms.map((f) => [f.title, f.tag])), [['Application for Leave (CSC Form 6)', 'T-10']]);
  assert.deepEqual((await P.tess.get(`/api/forms/${leave.id}/file`)).raw, PDF);
  assert.ok(env.api.audit.entries().some((e) => e.action === 'Uploaded the file of a catalog form and published it' && /T-10/.test(e.detail)));
  // The next upload is a new version, as for any form; the tag stays.
  const v2 = await upload(P.hana, 'Leave form v2.pdf', PDF, { formId: leave.id, note: 'Signatories' });
  assert.deepEqual([v2.current.no, v2.status, v2.tag], [2, 'published', 'T-10']);
  cleanup(env);
});

// ----- Tags -----
test('tags: short codes in capitals, one per form that is not retired, kept across versions; changes are audited', async () => {
  const { env, admin, P } = await school();
  await fails(upload(P.hana, 'Leave.pdf', PDF, { title: 'Our leave form', module: 'hris', tag: 't-10', audience: ['staff'] }), 400, /T-10 is on “Application for Leave \(CSC Form 6\)” \(Awaiting file\) already.*Upload the file on that form/);
  await fails(upload(P.hana, 'Leave.pdf', PDF, { title: 'x', module: 'hris', tag: 'not a tag!', audience: ['staff'] }), 400, /letters, digits and dashes/);
  // Another module's form with the tag: named by its module only.
  await fails(upload(P.hana, 'x.pdf', PDF, { title: 'x', module: 'hris', tag: 'T-21', audience: ['staff'] }), 400, /T-21 is on a form of ATLAS Finance already/);
  const own = await upload(P.hana, 'Memo.pdf', PDF, { title: 'Office memo form', module: 'hris', tag: 'hr-m-1', audience: ['staff'], status: 'published' });
  assert.equal(own.tag, 'HR-M-1');
  const v2 = await upload(P.hana, 'Memo 2.pdf', PDF, { formId: own.id });
  assert.equal(v2.tag, 'HR-M-1', 'kept across versions');
  // Search finds it by tag in the manager's list; the user's row carries it.
  assert.equal((await P.lito.get('/api/forms?module=hris')).categories[0].forms[0].tag, 'HR-M-1');
  // A change of tag: refused if taken, else audited on its own.
  await fails(P.hana.put(`/api/forms/manage/${own.id}`, { tag: 'T-01' }), 400, /T-01 is on/);
  await P.hana.put(`/api/forms/manage/${own.id}`, { tag: 'HR-M-2' });
  const tagEntry = env.api.audit.entries().find((e) => e.action === 'Changed the tag of a form');
  assert.equal(tagEntry.detail, 'HR-M-1 → HR-M-2 · ATLAS People');
  // A retired form keeps its tag beside a new one; bringing it back while the tag is taken is refused.
  await P.hana.post(`/api/forms/manage/${own.id}/retire`, {});
  const newer = await upload(P.hana, 'Memo 3.pdf', PDF, { title: 'Office memo form (new)', module: 'hris', tag: 'HR-M-2', audience: ['staff'], status: 'published' });
  assert.equal(newer.tag, 'HR-M-2');
  await fails(P.hana.post(`/api/forms/manage/${own.id}/unretire`, {}), 400, /HR-M-2 is on/);
  // A form marked Not used here keeps its tag (it can be used again).
  const t19 = await rowOf(admin, 'T-19');
  await admin.post(`/api/forms/manage/${t19.id}/not-used`, {});
  await fails(upload(admin, 'Training.pdf', PDF, { title: 'Our training form', module: 'hris', tag: 'T-19', audience: ['staff'] }), 400, /T-19 is on “Application for training \(with the IDP\)” \(Not used here\)/);
  cleanup(env);
});

// ----- By tag -----
test('by tag: the published version the viewer may see, else "not uploaded yet" with the office; hidden ones 404', async () => {
  const { env, admin, P, anon } = await school();
  // Awaiting: those it is for are told; others (and signed out, unless public) get 404.
  const leave = await P.tess.get('/api/forms/by-tag/T-10');
  assert.deepEqual([leave.available, leave.status, leave.moduleName, leave.office, leave.message], [false, 'awaiting', 'ATLAS People', 'HR office', 'Form not uploaded yet (ask the HR office)']);
  assert.ok(!('url' in leave));
  await fails(P.sam.get('/api/forms/by-tag/T-10'), 404, /not there/);
  await fails(anon.get('/api/forms/by-tag/T-10'), 404);
  await fails(P.tess.get('/api/forms/by-tag/T-99'), 404);
  await fails(P.tess.get('/api/forms/by-tag/..%2Fx'), 404);
  // Public and awaiting: signed out too.
  assert.deepEqual([(await anon.get('/api/forms/by-tag/T-49')).available, (await anon.get('/api/forms/by-tag/t-49')).message], [false, 'Form not uploaded yet (ask the registrar\'s office)']);
  // A reference layout: its module's offices only.
  assert.equal((await P.rita.get('/api/forms/by-tag/T-63')).available, false);
  await fails(P.tess.get('/api/forms/by-tag/T-63'), 404);
  // Uploaded: the current version, for those it is for.
  const t10 = await rowOf(P.hana, 'T-10');
  await upload(P.hana, 'Leave.pdf', PDF, { formId: t10.id });
  const got = await P.tess.get('/api/forms/by-tag/T-10');
  assert.deepEqual([got.available, got.id, got.url, got.version, got.ext, got.office], [true, t10.id, `/api/forms/${t10.id}/file`, 1, 'pdf', 'HR office']);
  assert.deepEqual((await P.tess.get(got.url)).raw, PDF);
  await fails(P.sam.get('/api/forms/by-tag/T-10'), 404, null);
  await fails(anon.get('/api/forms/by-tag/T-10'), 404);
  // A public form signed out: the public download.
  const t49 = await rowOf(P.rita, 'T-49');
  await upload(P.rita, 'Enrollment.pdf', PDF, { formId: t49.id });
  const pub = await anon.get('/api/forms/by-tag/T-49');
  assert.deepEqual([pub.available, pub.url], [true, `/api/public/forms/${t49.id}/file`]);
  assert.deepEqual((await anon.get(pub.url)).raw, PDF);
  assert.equal((await P.sam.get('/api/forms/by-tag/T-49')).url, `/api/forms/${t49.id}/file`);
  // Not used, deleted: told it is not uploaded; a draft: not published yet; retired: not available.
  await admin.post(`/api/forms/manage/${(await rowOf(admin, 'T-09')).id}/not-used`, {});
  assert.equal((await P.lito.get('/api/forms/by-tag/T-09')).message, 'Form not uploaded yet (ask the HR office)');
  await admin.del(`/api/forms/manage/${(await rowOf(admin, 'T-11')).id}`);
  assert.deepEqual([(await P.lito.get('/api/forms/by-tag/T-11')).available, (await P.lito.get('/api/forms/by-tag/T-11')).status], [false, 'notused']);
  await upload(P.hana, 'Memo.pdf', PDF, { title: 'Memo', module: 'hris', tag: 'HR-9', audience: ['staff'], office: 'Records unit' });
  assert.equal((await P.lito.get('/api/forms/by-tag/HR-9')).message, 'Form not published yet (ask the Records unit)');
  await P.hana.post(`/api/forms/manage/${t10.id}/retire`, {});
  assert.deepEqual([(await P.tess.get('/api/forms/by-tag/T-10')).available, (await P.tess.get('/api/forms/by-tag/T-10')).status], [false, 'retired']);
  cleanup(env);
});

// ----- Applicants' checklists -----
test('checklist items name a form by tag: the PDS T-01 and the performance rating T-13 by default; HR sets one per item', async () => {
  for (const list of Object.values(DEFAULT_CHECKLISTS)) {
    assert.equal(list.find((x) => x.id === 'pds').formTag, 'T-01');
    assert.equal(list.find((x) => x.id === 'performance').formTag, 'T-13');
  }
  assert.deepEqual(SUGGESTED_ITEMS.map((x) => [x.name, x.formTag]), [['Job application form or letter of application', 'T-17']]);
  assert.equal(mergeApplicantDocs({ checklists: { faculty: [{ id: 'a', name: 'A', formTag: 't-05' }, { id: 'b', name: 'B', formTag: '!!' }] } }).checklists.faculty.map((x) => x.formTag).join(','), 'T-05,');
  const { env, P } = await school();
  const o = await P.hana.post('/api/hris/recruitment/openings', { title: 'Instructor I', salaryGrade: 12, education: "Master's degree", vacancies: 1, closingDate: '2026-12-20', audience: 'all', status: 'open', categoryId: 'faculty' });
  assert.equal(o.requirements.find((r) => r.id === 'pds').formTag, 'T-01');
  // HR adds the job application form with its tag, and a bad tag is refused.
  const reqs = [...o.requirements, { name: SUGGESTED_ITEMS[0].name, note: '', required: false, formTag: 't-17' }];
  const edited = await P.hana.put(`/api/hris/recruitment/openings/${o.id}`, { requirements: reqs });
  assert.equal(edited.requirements.at(-1).formTag, 'T-17');
  await fails(P.hana.put(`/api/hris/recruitment/openings/${o.id}`, { requirements: [...o.requirements, { name: 'Other', formTag: 'bad tag!' }] }), 400, /form tag/);
  // The applicant's checklist carries the tag; the PDS (public) answers them by tag.
  const app = env.client();
  await app.post('/api/jobs/signup', { name: 'Carla Applicant', email: 'carla@example.com', username: 'carla', password: 'longenough1', consent: true });
  await app.post('/api/hub/login', { username: 'carla', password: 'longenough1' });
  const v = await app.get(`/api/hris/jobs/${o.id}/documents`);
  assert.deepEqual(v.requirements.filter((r) => r.formTag).map((r) => [r.id, r.formTag]), [['pds', 'T-01'], ['performance', 'T-13'], [edited.requirements.at(-1).id, 'T-17']]);
  assert.equal((await app.get('/api/forms/by-tag/T-01')).message, 'Form not uploaded yet (ask the HR office)');
  await fails(app.get('/api/forms/by-tag/T-13'), 404, null); // not public: an applicant outside the school gets no link
  const pds = await rowOf(P.hana, 'T-01');
  await upload(P.hana, 'PDS.pdf', PDF, { formId: pds.id });
  const got = await app.get('/api/forms/by-tag/T-01');
  assert.equal(got.available, true);
  assert.deepEqual((await app.get(got.url)).raw, PDF);
  // HR settings: the default checklists keep the tags they are given.
  const s = await P.hana.get('/api/hris/recruitment/documents-settings');
  const faculty = s.checklists.faculty.map((x) => (x.id === 'training' ? { ...x, formTag: 'T-19' } : x));
  const saved = await P.hana.put('/api/hris/recruitment/documents-settings', { checklists: { ...s.checklists, faculty } });
  assert.equal(saved.checklists.faculty.find((x) => x.id === 'training').formTag, 'T-19');
  cleanup(env);
});

// ----- The demo -----
test('the demo fills some catalog forms and leaves the rest awaiting; removing it puts them back, never deleting them', async () => {
  const { env, admin } = await school();
  const before = Object.fromEntries(env.db.data.forms.map((f) => [f.tag, f.id]));
  await admin.post('/api/admin/demo', {});
  const forms = env.db.data.forms;
  // Every state in the demo: most catalog forms filled, a few awaiting their file, one not used here.
  const filled = forms.filter((f) => f.demoFill && f.status !== 'notused');
  assert.equal(filled.length, 53);
  for (const tag of ['T-10', 'T-16', 'T-17', 'T-32', 'T-34', 'T-49', 'T-50', 'T-51', 'T-52', 'T-60', 'T-61', 'T-62', 'T-01', 'T-40']) assert.ok(filled.some((f) => f.tag === tag), tag);
  assert.ok(filled.every((f) => f.id === before[f.tag] && f.versions.length && f.versions.every((v) => v.demo)), 'the catalog\'s own records, filled');
  assert.equal(forms.find((f) => f.tag === 'T-61').status, 'draft', 'the shifting form is still a draft');
  assert.deepEqual(forms.filter((f) => f.status === 'awaiting').map((f) => f.tag).sort(), ['T-03', 'T-26', 'T-28', 'T-31', 'T-64', 'T-71']);
  assert.deepEqual(forms.filter((f) => f.status === 'notused').map((f) => [f.tag, Boolean(f.demoFill), f.versions.length]).sort(), [['T-45', true, 0]]);
  // The old travel order is a retired demo form beside the catalog's travel order, which the demo publishes.
  assert.deepEqual(forms.filter((f) => f.tag === 'T-53').map((f) => [f.status, Boolean(f.demo)]).sort(), [['published', false], ['retired', true]]);
  assert.match(forms.find((f) => f.tag === 'T-53' && f.demo).description, /current travel order form/);
  assert.doesNotMatch(JSON.stringify(forms.map((f) => f.description)), /travel request in Finance|upload it with your application/);
  // Users see the filled ones; managers see the rest awaiting.
  assert.ok((await admin.get('/api/forms/manage')).forms.some((f) => f.tag === 'T-10' && f.status === 'published' && f.demo));
  // A manager uploads a real version on a filled form: it stays when the demo goes.
  const t34 = forms.find((f) => f.tag === 'T-34');
  await upload(admin, 'Cash advance.pdf', PDF, { formId: t34.id, note: 'Our own' });
  const blobs = filled.flatMap((f) => f.versions.filter((v) => v.demo).map((v) => v.blobId));
  await admin.del('/api/admin/demo');
  const after = env.db.data.forms;
  assert.equal(after.length, 60, 'the catalog\'s records stay');
  assert.deepEqual(Object.fromEntries(after.map((f) => [f.tag, f.id])), before);
  assert.ok(after.filter((f) => f.tag !== 'T-34').every((f) => f.status === 'awaiting' && !f.versions.length && !f.demoFill));
  const t10 = after.find((f) => f.tag === 'T-10');
  assert.deepEqual([t10.title, t10.code, t10.category, t10.public], ['Application for Leave (CSC Form 6)', '', 'Leave', false]);
  const kept = after.find((f) => f.tag === 'T-34');
  assert.deepEqual([kept.status, kept.versions.map((v) => v.note), kept.currentVersion], ['published', ['Our own'], 2]);
  assert.ok(blobs.every((b) => !env.api.forms.blobs.exists(b)), 'the demo\'s files are gone');
  // Adding the demo again works the same.
  await admin.post('/api/admin/demo', {});
  assert.equal(env.db.data.forms.filter((f) => f.demoFill).length, 53, 'T-34 has the school\'s own file now: the demo adds its copy as a form of its own');
  assert.ok(env.db.data.forms.some((f) => f.demo && f.title === 'Cash advance request' && !f.tag));
  await admin.del('/api/admin/demo');
  assert.equal(env.db.data.forms.length, 60);
  cleanup(env);
});

// ----- Every tag the code uses -----
test('every form tag the screens and defaults use is in the catalog, and formLink names forms by tag only', () => {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'vendor') walk(p);
      } else if (e.name.endsWith('.js') && !p.endsWith(path.join('shared', 'form-catalog.js'))) files.push(p);
    }
  };
  for (const d of ['public/js', 'server', 'shared']) walk(path.join(ROOT, d));
  const used = new Map();
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/formLink\(\s*'([^']*)'/g)) used.set(m[1], [...(used.get(m[1]) || []), path.relative(ROOT, f)]);
    for (const m of src.matchAll(/(?:formTag:\s*|, (?:true|false), )'(T-\d+)'/g)) used.set(m[1], [...(used.get(m[1]) || []), path.relative(ROOT, f)]);
    for (const m of src.matchAll(/\btag: '(T-\d+)'/g)) used.set(m[1], [...(used.get(m[1]) || []), path.relative(ROOT, f)]);
    // formLink with anything but a literal tag (a title, a variable other than a checklist item's).
    for (const m of src.matchAll(/formLink\(\s*([^'\s)][^,)]*)/g)) assert.ok(['it.formTag', 'tag'].includes(m[1].trim()) || /function formLink/.test(src.slice(Math.max(0, m.index - 20), m.index + 10)), `${path.relative(ROOT, f)}: formLink(${m[1]})`);
  }
  assert.ok(used.size >= 20, `${used.size} tags found`);
  for (const [tag, where] of used) assert.ok(catalogEntry(tag), `${tag} (${where.join(', ')}) is not in the catalog`);
  // The screens named in the plan have their link.
  for (const tag of ['T-01', 'T-10', 'T-12', 'T-21', 'T-22', 'T-32', 'T-33', 'T-34', 'T-35', 'T-36', 'T-49', 'T-50', 'T-60', 'T-62', 'T-63']) assert.ok(used.has(tag), `${tag} has a Get the form link`);
});

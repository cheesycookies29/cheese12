// Importing course content into a class (LMS-PL-06): a teacher brings in content made elsewhere,
// as drafts their students do not see until they publish it.
//
//   questions  a Moodle XML question file → one draft quiz (more if over 200 questions)
//   mbz        a Moodle course backup (.mbz) → topics and pages as lessons, links and files as
//              resources, assignments and quizzes as drafts (server/moodle-formats.js)
//   csv        a CSV of lessons and links (type, title, text, link)
//
// As UniFAST's file (server/fees.js): the teacher previews (what will be made, what is left out and
// why), then imports the same file. Nothing of the people in a backup is imported (accounts,
// enrolments, submissions, attempts, posts, grades, their files): the preview says it was left out.
// Each import is logged in db.data.courseImports (file name and fingerprint, who, when, what was made
// and left out) and in the audit trail, and can be undone while its activities have no student work.
import { randomUUID, createHash } from 'node:crypto';
import { HttpError, text } from './util.js';
import { t } from './validate.js';
import { parseCsv } from '../shared/csv.js';
import { validateQuestions, quizPoints } from './quiz.js';
import { parseMoodleXml, readMbz, mbzPlan } from './moodle-formats.js';
import { effectiveTypes } from './learn-grading.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
export const IMPORT_LIMITS = { mbzBytes: 12 * 1024 * 1024, xmlBytes: 5 * 1024 * 1024, csvBytes: 2 * 1024 * 1024, csvRows: 500, logKept: 500 };
const KINDS = { questions: 'Moodle XML questions', mbz: 'Moodle course backup', csv: 'CSV of lessons and links' };
const KIND_LABEL = { lesson: 'Lesson', link: 'Link', file: 'File', task: 'Assignment', quiz: 'Quiz' };
const GROUP = { lesson: 'lessons', link: 'resources', file: 'resources', task: 'activities', quiz: 'activities' };
const mb = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// The CSV's columns, found by their headings.
const CSV_COLUMNS = [
  { id: 'type', guess: /^(type|kind|item)$/i },
  { id: 'title', guess: /^(title|name|lesson|heading)$/i },
  { id: 'text', guess: /^(text|body|content|description|notes?)$/i },
  { id: 'link', guess: /^(link|url|address|web ?address)$/i },
];

function csvPlan(csv) {
  const { rows, error } = parseCsv(csv);
  if (error) fail(error);
  if (rows.length < 2) fail('The file has no rows under its heading row (type, title, text, link).');
  if (rows.length - 1 > IMPORT_LIMITS.csvRows) fail(`The file has ${rows.length - 1} rows; at most ${IMPORT_LIMITS.csvRows} at a time.`);
  const head = rows[0].map((h) => text(h, 80));
  const col = {};
  for (const c of CSV_COLUMNS) {
    const i = head.findIndex((h) => c.guess.test(h));
    if (i >= 0) col[c.id] = i;
  }
  if (col.title === undefined) fail('The file needs a column headed "title" (the others: type, text, link). Download the template to see the layout.');
  const plan = { title: 'CSV file', items: [], skipped: [], notes: [], studentData: { found: false, notes: [] } };
  rows.slice(1).forEach((cells, k) => {
    const get = (id) => (col[id] === undefined ? '' : String(cells[col[id]] ?? '').trim());
    const row = k + 2;
    const title = text(get('title'), 200);
    const link = text(get('link'), 1000);
    const type = (get('type') || (link && !get('text') ? 'link' : 'lesson')).toLowerCase();
    if (!title) return plan.skipped.push({ what: `Row ${row}`, why: 'it has no title' });
    if (link && !/^https?:\/\//i.test(link)) return plan.skipped.push({ what: `Row ${row}: ${title}`, why: 'its link does not start with http:// or https://' });
    if (['lesson', 'lessons', 'topic', 'page'].includes(type)) plan.items.push({ kind: 'lesson', title, section: '', body: text(get('text'), 20000), link });
    else if (['link', 'url', 'resource', 'website'].includes(type)) {
      if (!link) return plan.skipped.push({ what: `Row ${row}: ${title}`, why: 'a link needs an address in the link column' });
      plan.items.push({ kind: 'link', title, section: '', url: link, description: text(get('text'), 2000) });
    } else plan.skipped.push({ what: `Row ${row}: ${title}`, why: `the type "${text(type, 30)}" is not lesson or link` });
  });
  return plan;
}

function questionsPlan(xml, title, fileName) {
  const r = parseMoodleXml(xml);
  const base = text(title, 200) || (r.categories.length === 1 ? r.categories[0] : '') || fileName.replace(/\.xml$/i, '') || 'Imported questions';
  const plan = { title: base, items: [], skipped: r.skipped, notes: r.notes, studentData: { found: false, notes: [] } };
  for (let i = 0; i < r.questions.length; i += 200) {
    const part = r.questions.slice(i, i + 200);
    plan.items.push({ kind: 'quiz', title: r.questions.length > 200 ? `${base} (part ${i / 200 + 1})` : base, section: '', body: '', questions: part, quiz: { timeLimit: 0, attempts: 1, shuffle: false } });
  }
  if (!r.questions.length) plan.notes.push('None of the questions in this file can be read by ATLAS: see what was left out.');
  return plan;
}

// The file as bytes, within its kind's limit.
function fileBytes(kind, body) {
  const f = body.file;
  if (!f || typeof f.data !== 'string' || !f.data) fail('Choose the file to import.');
  const bytes = Buffer.from(f.data.replace(/^data:[^,]*,/, ''), 'base64');
  const max = kind === 'mbz' ? IMPORT_LIMITS.mbzBytes : kind === 'questions' ? IMPORT_LIMITS.xmlBytes : IMPORT_LIMITS.csvBytes;
  if (!bytes.length) fail('That file is empty.');
  if (bytes.length > max) fail(`${KINDS[kind]} files can be at most ${mb(max)}; this one is ${mb(bytes.length)}.${kind === 'mbz' ? ' Make the backup without large files (upload those under Resources).' : ''}`);
  return bytes;
}

export function registerLearnImportRoutes(route, ctx, { access }) {
  const { db } = ctx;
  const data = () => db.data;
  const save = () => db.save();
  const iso = () => new Date().toISOString();
  const teacherOf = (user, sectionId) => {
    const a = access(user, sectionId);
    if (!a.teacher) fail('Only the teacher of this class can import into it.', 403);
    return a;
  };
  const label = (s) => `${data().courses.find((c) => c.id === s.courseId)?.code || '?'} ${s.name}`;

  // Read and plan the file (the same for the preview and the import).
  function planFor(kind, body) {
    if (!KINDS[kind]) fail('Pick what kind of file to import.');
    const bytes = fileBytes(kind, body);
    const fileName = text(body.file?.name, 200).replace(/[\\/:*?"<>|]+/g, '_') || 'file';
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    let plan;
    let files = null;
    if (kind === 'mbz') {
      files = readMbz(bytes);
      plan = mbzPlan(files);
    } else if (kind === 'questions') plan = questionsPlan(bytes.toString('utf8'), body.title, fileName);
    else plan = csvPlan(bytes.toString('utf8'));
    return { plan, files, fileName, size: bytes.length, sha256 };
  }
  // Questions are checked as the quiz builder checks them: any it refuses are left out, with why.
  function checkQuizzes(plan) {
    for (const item of plan.items.filter((x) => x.kind === 'quiz')) {
      const ok = [];
      for (const q of item.questions) {
        try {
          validateQuestions([q]);
          ok.push(q);
        } catch (err) {
          plan.skipped.push({ what: `${item.title}: ${q.source || 'a question'}`, why: err.message.replace(/^Question 1: /, '') });
        }
      }
      item.questions = ok;
    }
    const empty = plan.items.filter((x) => x.kind === 'quiz' && !x.questions.length);
    for (const x of empty) plan.skipped.push({ what: x.title, why: 'none of its questions can be used' });
    plan.items = plan.items.filter((x) => !(x.kind === 'quiz' && !x.questions.length));
  }
  const include = (body) => {
    const v = body.include && typeof body.include === 'object' ? body.include : {};
    return { lessons: v.lessons !== false, resources: v.resources !== false, activities: v.activities !== false };
  };
  const counts = (items) => ({
    lessons: items.filter((x) => x.kind === 'lesson').length, links: items.filter((x) => x.kind === 'link').length, files: items.filter((x) => x.kind === 'file').length,
    tasks: items.filter((x) => x.kind === 'task').length, quizzes: items.filter((x) => x.kind === 'quiz').length, questions: items.filter((x) => x.kind === 'quiz').reduce((s, x) => s + x.questions.length, 0),
  });
  const previewOf = (kind, { plan, fileName, size }, inc) => ({
    kind, kindLabel: KINDS[kind], fileName, size, title: plan.title, release: plan.release || '', include: inc, counts: counts(plan.items),
    items: plan.items.slice(0, 400).map((x) => ({
      kind: x.kind, kindLabel: KIND_LABEL[x.kind], group: GROUP[x.kind], title: x.title, section: x.section || '', included: inc[GROUP[x.kind]],
      detail: x.kind === 'quiz' ? `${x.questions.length} question${x.questions.length === 1 ? '' : 's'} · ${quizPoints(x.questions)} points` : x.kind === 'task' ? `${x.points} points` : x.kind === 'file' ? `${x.file.name} · ${mb(x.file.size)}` : x.kind === 'link' ? x.url : (x.body || '').length > 140 ? `${x.body.slice(0, 139).trimEnd()}…` : x.body || '',
    })),
    skipped: plan.skipped.slice(0, 300), notes: [...new Set(plan.notes)].slice(0, 100), studentData: plan.studentData,
  });

  route('POST', '/api/classes/:id/import/preview', 'teacher', ({ user, params, body }) => {
    teacherOf(user, params.id);
    const kind = String(body.kind || '');
    const p = planFor(kind, body);
    checkQuizzes(p.plan);
    return previewOf(kind, p, include(body));
  }, { module: 'lessons', audit: false, body: IMPORT_BODY });

  route('POST', '/api/classes/:id/import', 'teacher', ({ user, params, body, ip, agent }) => {
    const a = teacherOf(user, params.id);
    const d = data();
    const kind = String(body.kind || '');
    const p = planFor(kind, body);
    checkQuizzes(p.plan);
    const inc = include(body);
    const items = p.plan.items.filter((x) => inc[GROUP[x.kind]]);
    if (!items.length) fail('Nothing to import: everything in this file is left out, or you unticked it.');
    const sectionId = a.section.id;
    const types = effectiveTypes(d, sectionId, ctx.today()).filter((x) => x.active !== false);
    const typeFor = (want) => (types.find((x) => x.id === want) || types.find((x) => x.id === 'task') || types[0])?.id || '';
    const nextOrder = (list) => Math.max(0, ...list.filter((x) => x.sectionId === sectionId).map((x) => x.order || 0)) + 1;
    const created = { lessons: [], resources: [], assignments: [], files: [] };
    const skipped = [...p.plan.skipped];
    const importId = randomUUID();
    const stamp = { importId, createdAt: iso() };
    for (const x of items) {
      const where = x.section ? `${x.section}: ` : '';
      if (x.kind === 'lesson') {
        const l = { id: randomUUID(), sectionId, title: text(x.title, 200), body: text(x.body, 20000), link: /^https?:\/\//i.test(x.link || '') ? text(x.link, 500) : '', published: false, order: nextOrder(d.lessons), ...stamp };
        d.lessons.push(l);
        created.lessons.push(l.id);
      } else if (x.kind === 'link') {
        const r = { id: randomUUID(), sectionId, title: text(x.title, 200), description: text(x.description, 2000), published: false, createdBy: user.name, order: nextOrder(d.resources), kind: 'link', url: text(x.url, 1000), category: /youtu\.?be|vimeo/.test(x.url) ? 'video' : 'link', ...stamp };
        d.resources.push(r);
        created.resources.push(r.id);
      } else if (x.kind === 'file') {
        let f;
        try {
          f = ctx.files.save({ name: x.file.name, type: x.file.mime, data: p.files.get(x.file.path).toString('base64') }, { sectionId, owner: user });
        } catch (err) {
          skipped.push({ what: `${where}${x.file.name}`, why: err.message });
          continue;
        }
        const r = { id: randomUUID(), sectionId, title: text(x.title, 200) || f.name, description: text(x.description, 2000), published: false, createdBy: user.name, order: nextOrder(d.resources), kind: 'file', fileId: f.id, category: f.category, ...stamp };
        d.resources.push(r);
        created.resources.push(r.id);
        created.files.push(f.id);
      } else if (x.kind === 'task') {
        const task = { id: randomUUID(), sectionId, kind: 'task', typeId: typeFor('task'), title: text(x.title, 200), instructions: text(x.body, 20000), opensAt: '', dueAt: '', points: Math.min(1000, Math.max(1, Number(x.points) || 100)), allowLate: false, inClass: false, published: false, ...stamp };
        d.assignments.push(task);
        created.assignments.push(task.id);
      } else if (x.kind === 'quiz') {
        const questions = validateQuestions(x.questions);
        const quiz = {
          id: randomUUID(), sectionId, kind: 'quiz', typeId: typeFor('short-quiz'), title: text(x.title, 200), instructions: text(x.body, 20000), opensAt: '', dueAt: '', allowLate: false, inClass: false, published: false,
          quiz: { timeLimit: x.quiz?.timeLimit || 0, attempts: x.quiz?.attempts ?? 1, shuffle: Boolean(x.quiz?.shuffle), showResults: 'after_close' }, questions, points: quizPoints(questions), ...stamp,
        };
        d.assignments.push(quiz);
        created.assignments.push(quiz.id);
      }
    }
    const made = counts(items);
    const log = {
      id: importId, sectionId, termId: a.section.termId, campusId: a.section.campusId, kind, fileName: p.fileName, size: p.size, sha256: p.sha256, title: text(p.plan.title, 200),
      at: iso(), by: user.name, byId: user.id, include: inc, counts: { ...made, files: created.files.length }, created,
      skipped: skipped.slice(0, 300), notes: [...new Set(p.plan.notes)].slice(0, 100), studentData: p.plan.studentData.notes, undoneAt: null,
    };
    d.courseImports.push(log);
    if (d.courseImports.length > IMPORT_LIMITS.logKept) d.courseImports.splice(0, d.courseImports.length - IMPORT_LIMITS.logKept);
    ctx.audit({ kind: 'change', system: 'learn', action: `Imported ${KINDS[kind].replace(/^M/, 'a M').replace(/^CSV/, 'a CSV')} into a class`, actor: user, target: { id: sectionId, name: label(a.section) }, ip, agent, detail: `${p.fileName} (${mb(p.size)}, sha256 ${p.sha256.slice(0, 16)}…): ${made.lessons} lessons, ${made.links + created.files.length} resources, ${made.tasks} assignments, ${made.quizzes} quizzes (${made.questions} questions), all as drafts; ${skipped.length} left out${p.plan.studentData.found ? '; student data in the file not imported' : ''}`.slice(0, 400) });
    save();
    return { ...logView(log), imported: true };
  }, { module: 'lessons', audit: false, body: IMPORT_BODY });

  const logView = (l) => ({ id: l.id, kind: l.kind, kindLabel: KINDS[l.kind], fileName: l.fileName, size: l.size, sha256: l.sha256, title: l.title, at: l.at, by: l.by, counts: l.counts, skipped: l.skipped, notes: l.notes, studentData: l.studentData, undoneAt: l.undoneAt, undoneBy: l.undoneBy || '', kept: l.kept || [] });
  route('GET', '/api/classes/:id/imports', 'teacher', ({ user, params }) => {
    const a = teacherOf(user, params.id);
    return {
      limits: { mbz: IMPORT_LIMITS.mbzBytes, questions: IMPORT_LIMITS.xmlBytes, csv: IMPORT_LIMITS.csvBytes, csvRows: IMPORT_LIMITS.csvRows },
      imports: data().courseImports.filter((x) => x.sectionId === a.section.id).sort((x, y) => y.at.localeCompare(x.at)).map(logView),
    };
  }, { module: 'lessons' });

  // Undo: what the import made goes, except activities students have already worked on (kept, named).
  route('DELETE', '/api/imports/:id', 'teacher', ({ user, params, ip, agent }) => {
    const d = data();
    const log = d.courseImports.find((x) => x.id === params.id) || fail('Import not found.', 404);
    const a = teacherOf(user, log.sectionId);
    if (log.undoneAt) fail('This import was undone already.');
    const kept = [];
    d.lessons = d.lessons.filter((x) => !(log.created.lessons.includes(x.id) && x.sectionId === log.sectionId));
    for (const r of d.resources.filter((x) => log.created.resources.includes(x.id) && x.sectionId === log.sectionId)) {
      d.resources.splice(d.resources.indexOf(r), 1);
      if (r.fileId) ctx.files.remove(r.fileId);
    }
    for (const x of d.assignments.filter((y) => log.created.assignments.includes(y.id) && y.sectionId === log.sectionId)) {
      if (d.submissions.some((s) => s.assignmentId === x.id) || d.attempts.some((s) => s.assignmentId === x.id)) {
        kept.push(x.title);
        continue;
      }
      d.assignments.splice(d.assignments.indexOf(x), 1);
    }
    Object.assign(log, { undoneAt: iso(), undoneBy: user.name, kept });
    ctx.audit({ kind: 'change', system: 'learn', action: 'Undid an import into a class', actor: user, target: { id: log.sectionId, name: label(a.section) }, ip, agent, detail: `${log.fileName}${kept.length ? ` · kept (students' work in them): ${kept.join(', ')}` : ''}`.slice(0, 400) });
    save();
    return logView(log);
  }, { module: 'lessons', audit: false });
}

const IMPORT_BODY = {
  kind: t.oneOf('questions', 'mbz', 'csv'), title: t.str(200),
  file: t.obj({ name: t.str(300), type: t.str(200), data: t.str(Math.ceil((IMPORT_LIMITS.mbzBytes * 4) / 3) + 2 * 1024 * 1024) }), // a little over the limit, so its own message is shown
  include: t.obj({ lessons: t.bool(), resources: t.bool(), activities: t.bool() }),
};

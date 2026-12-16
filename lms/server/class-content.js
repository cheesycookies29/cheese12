// Copy and back up a class's content (LMS-PL-11).
//
// A teacher brings the content of a class they taught into another of their classes, or saves one
// class's content as a file and brings that file into a class (an administrator or registrar can do the
// same for any section, e.g. when a course changes hands). What travels is the content only:
//
//   lessons · resources (links, and files as new copies) · assignments · quizzes with their questions,
//   settings and pools · rubrics attached to assignments and essay questions
//
// Never student data: no submissions, scores, attempts, comments, attendance, class list or announcements,
// and no quiz access codes. Everything arrives as a draft (students cannot see it) until the teacher
// publishes it. Dates are moved by the days between the two terms' first day of classes, or cleared.
//
// The file is JSON: { format: 'atlas-class-content', version: 1, … }. A file is checked as strictly as
// anything typed on a screen (the same checks), is limited in size, and is brought in whole or not at all.
import { randomUUID } from 'node:crypto';
import { HttpError, text, DATETIME_RE, DATE_RE, localDateTime } from './util.js';
import { findById } from './enrollment.js';
import { moduleOn } from '../shared/modules.js';
import { cleanRubric, snapshotOf } from './rubrics.js';

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
export const PACKAGE_FORMAT = 'atlas-class-content';
export const PACKAGE_VERSION = 1;
export const MAX_PACKAGE_BYTES = 16 * 1024 * 1024; // a file brought in (requests stop at 20 MB)
const MAX_EXPORT_FILE_BYTES = 10 * 1024 * 1024; // resource files put inside an exported file, in all
const LIMITS = { lessons: 300, resources: 200, activities: 300 };
const PARTS = ['lessons', 'resources', 'activities'];
const PART_MODULE = { lessons: 'lessons', resources: 'resources', activities: 'assignments' };
const TOP_KEYS = ['format', 'version', 'exportedAt', 'source', 'lessons', 'resources', 'activities'];

// 'YYYY-MM-DDTHH:MM' moved by whole days (the time of day stays).
export function shiftDateTime(value, days) {
  if (!value || !DATETIME_RE.test(value)) return '';
  const d = new Date(`${value}:00`);
  d.setDate(d.getDate() + days);
  return localDateTime(d);
}
// Whole days from one 'YYYY-MM-DD' to another; null when either is missing.
export function daysBetween(from, to) {
  if (!DATE_RE.test(from || '') || !DATE_RE.test(to || '')) return null;
  const day = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((day(to) - day(from)) / 86400000);
}

export function registerClassContentRoutes(route, ctx, { access, assignmentFields, lessonFields, typesOf = () => ctx.db.data.activityTypes }) {
  const { db, files } = ctx;
  const data = () => db.data;
  const iso = () => ctx.now().toISOString();

  const labelOf = (s) => `${findById(data().courses, s.courseId)?.code || '?'} ${s.name}`;
  const termOf = (s) => findById(data().terms, s.termId);
  const counts = (sectionId) => ({
    lessons: data().lessons.filter((l) => l.sectionId === sectionId).length,
    resources: data().resources.filter((r) => r.sectionId === sectionId).length,
    activities: data().assignments.filter((x) => x.sectionId === sectionId && x.kind !== 'quiz').length,
    quizzes: data().assignments.filter((x) => x.sectionId === sectionId && x.kind === 'quiz').length,
  });

  // ----- A class's content as a package -----
  // inline: file bytes go inside the package as base64 (an exported file), up to MAX_EXPORT_FILE_BYTES in all;
  // otherwise a file is named by its id (a copy inside this server).
  function buildPackage(section, { inline }) {
    const course = findById(data().courses, section.courseId);
    const term = termOf(section);
    let budget = MAX_EXPORT_FILE_BYTES;
    const resources = data().resources.filter((r) => r.sectionId === section.id).sort((a, b) => a.order - b.order).map((r) => {
      const out = { kind: r.kind === 'link' ? 'link' : 'file', title: r.title, description: r.description || '' };
      if (out.kind === 'link') return { ...out, url: r.url };
      const meta = data().files.find((f) => f.id === r.fileId);
      if (!meta) return { ...out, file: null, omitted: 'The file is missing from the server.' };
      if (!inline) return { ...out, fileId: meta.id };
      if (meta.size > budget) return { ...out, file: null, omitted: `${meta.name} was left out: the file would be too large. Upload it again in the new class.` };
      let bytes;
      try {
        ({ bytes } = files.read(meta.id));
      } catch {
        return { ...out, file: null, omitted: `${meta.name} is missing from the server.` };
      }
      budget -= meta.size;
      return { ...out, file: { name: meta.name, type: meta.mime, data: bytes.toString('base64') } };
    });
    const activities = data().assignments.filter((x) => x.sectionId === section.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((x) => {
      // The class's own types (a teacher's weights under the grading policy), else the school's.
      const type = typesOf(section.id).find((t) => t.id === x.typeId);
      const out = { kind: x.kind === 'quiz' ? 'quiz' : 'task', typeId: x.typeId || '', typeName: type?.name || '', title: x.title, instructions: x.instructions || '', opensAt: x.opensAt || '', dueAt: x.dueAt || '', points: x.points };
      if (out.kind === 'task') Object.assign(out, { allowLate: Boolean(x.allowLate), inClass: Boolean(x.inClass) }, x.rubric ? { rubric: rubricOut(x.rubric), rubricScale: x.rubric.scale !== false } : {});
      else {
        const { timeLimit, attempts, shuffle, showResults, shuffleChoices, oneAtATime, noBack, fullScreen, logLeaving, pools } = x.quiz || {};
        out.quiz = { timeLimit, attempts, shuffle, showResults, shuffleChoices, oneAtATime, noBack, fullScreen, logLeaving, pools: (pools || []).map((p) => ({ id: p.id, name: p.name, draw: p.draw })) };
        out.questions = (x.questions || []).map((q) => {
          const o = { type: q.type, prompt: q.prompt, points: q.points };
          if (q.options) o.options = q.options.map((c) => ({ text: c.text, correct: Boolean(c.correct) }));
          if (q.type === 'truefalse') o.answer = q.answer;
          if (q.type === 'short') o.answers = q.answers;
          if (q.rubric) o.rubric = rubricOut(q.rubric);
          if (q.explanation) o.explanation = q.explanation;
          if (q.pool) o.pool = q.pool;
          return o;
        });
      }
      return out;
    });
    return {
      format: PACKAGE_FORMAT, version: PACKAGE_VERSION, exportedAt: iso(),
      source: { course: { code: course?.code || '', title: course?.title || '' }, section: section.name, term: { name: term?.name || '', startDate: term?.startDate || '' } },
      lessons: data().lessons.filter((l) => l.sectionId === section.id).sort((a, b) => a.order - b.order).map((l) => ({ title: l.title, body: l.body || '', link: l.link || '' })),
      resources,
      activities,
    };
  }
  const rubricOut = (r) => ({ rubricId: r.rubricId || null, title: r.title, description: r.description || '', criteria: r.criteria.map((c) => ({ title: c.title, description: c.description || '', levels: c.levels.map((l) => ({ title: l.title, points: l.points, description: l.description || '' })) })) });

  // ----- Bringing a package into a class -----
  // Everything is checked and built first; only then are files saved and records added, so a package
  // that fails any check changes nothing. trusted: made by this server just now (a copy), so files are
  // named by id; otherwise (an uploaded file) only what the format allows is accepted.
  function applyPackage(section, pkg, { user, include, dates, trusted = false }) {
    if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) fail('This is not a class content file.');
    if (pkg.format !== PACKAGE_FORMAT) fail('This is not a class content file made by ATLAS.');
    if (pkg.version !== PACKAGE_VERSION) fail(`This file is version ${text(pkg.version, 10) || '?'} of the format; this ATLAS reads version ${PACKAGE_VERSION}. Export it again from an up-to-date ATLAS.`);
    const extra = Object.keys(pkg).filter((k) => !TOP_KEYS.includes(k));
    if (extra.length) fail(`The file has a part ATLAS does not know (${text(extra[0], 40)}). Nothing was brought in.`);
    for (const k of PARTS) {
      if (pkg[k] == null) continue;
      if (!Array.isArray(pkg[k])) fail(`The file's ${k} are not a list.`);
      if (pkg[k].length > LIMITS[k]) fail(`The file has too many ${k} (${LIMITS[k]} at most).`);
    }
    const want = Object.fromEntries(PARTS.map((k) => [k, include?.[k] !== false && moduleOn(data().modules, PART_MODULE[k], 'teacher')]));
    if (!PARTS.some((k) => want[k])) fail('Choose what to bring in: lessons, resources or activities.');
    const obj = (x, what) => (x && typeof x === 'object' && !Array.isArray(x) ? x : fail(`${what} in the file is not in the expected form.`));

    // Dates: moved by the days between the two terms' first day of classes, or cleared.
    const days = dates === 'shift' ? daysBetween(obj(pkg.source ?? {}, 'The source').term?.startDate, termOf(section)?.startDate) : null;
    if (dates === 'shift' && days == null) fail('The dates cannot be moved: one of the two terms has no first day of classes. Choose "Clear the dates" instead.');
    const move = (v) => (days == null ? '' : shiftDateTime(typeof v === 'string' ? v : '', days));

    const now = iso();
    const made = { lessons: [], resources: [], assignments: [] };
    const skipped = [];
    const toSave = []; // [resource, { name, type, data }] saved only once everything has passed

    if (want.lessons) {
      let order = Math.max(0, ...data().lessons.filter((l) => l.sectionId === section.id).map((l) => l.order));
      for (const [i, raw] of (pkg.lessons || []).entries()) {
        const l = obj(raw, `Lesson ${i + 1}`);
        made.lessons.push({ id: randomUUID(), sectionId: section.id, ...lessonFields({ title: l.title, body: l.body, link: l.link }), published: false, order: ++order, createdAt: now });
      }
    }
    if (want.resources) {
      let order = Math.max(0, ...data().resources.filter((r) => r.sectionId === section.id).map((r) => r.order));
      const maxBytes = Math.min(15, Math.max(1, Number(data().settings?.learn?.maxUploadMb) || 10)) * 1024 * 1024;
      for (const [i, raw] of (pkg.resources || []).entries()) {
        const r = obj(raw, `Resource ${i + 1}`);
        const rec = { id: randomUUID(), sectionId: section.id, title: text(r.title, 200), description: text(r.description, 2000), published: false, createdAt: now, createdBy: user.name };
        if (r.kind === 'link') {
          rec.kind = 'link';
          rec.url = text(r.url, 1000);
          if (!/^https?:\/\//i.test(rec.url)) fail(`Resource ${i + 1}: links must start with http:// or https://`);
          rec.category = /youtu\.?be|vimeo/.test(rec.url) ? 'video' : 'link';
          rec.title ||= rec.url.replace(/^https?:\/\//, '').slice(0, 80);
        } else if (r.kind === 'file') {
          let input = null;
          if (trusted && r.fileId) {
            try {
              const { meta, bytes } = files.read(r.fileId);
              input = { name: meta.name, type: meta.mime, data: bytes.toString('base64') };
            } catch {
              input = null;
            }
          } else if (r.file != null) {
            const f = obj(r.file, `The file of resource ${i + 1}`);
            if (typeof f.name !== 'string' || typeof f.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.data)) fail(`Resource ${i + 1}: its file is damaged.`);
            if (Math.floor((f.data.length * 3) / 4) > maxBytes) fail(`Resource ${i + 1}: ${text(f.name, 80)} is larger than this school allows (${maxBytes / 1048576} MB).`);
            input = { name: f.name, type: typeof f.type === 'string' ? f.type : '', data: f.data };
          }
          if (!input) {
            skipped.push(rec.title || text(r.omitted, 200) || `Resource ${i + 1}`);
            continue;
          }
          rec.kind = 'file';
          toSave.push([rec, input]);
        } else fail(`Resource ${i + 1}: it is neither a file nor a link.`);
        rec.order = ++order;
        made.resources.push(rec);
      }
    }
    if (want.activities) {
      const types = typesOf(section.id).filter((t) => t.active !== false); // the types of the class it goes into
      for (const [i, raw] of (pkg.activities || []).entries()) {
        const a = obj(raw, `Activity ${i + 1}`);
        const kind = a.kind === 'quiz' ? 'quiz' : a.kind === 'task' ? 'task' : fail(`Activity ${i + 1}: it is neither an assignment nor a quiz.`);
        // The same type here: by id, else by name (another school's types have other ids).
        const typeId = types.find((t) => t.id === a.typeId)?.id || types.find((t) => t.name.toLowerCase() === String(a.typeName || '').trim().toLowerCase())?.id || '';
        const body = { kind, typeId, title: a.title, instructions: a.instructions, opensAt: move(a.opensAt), dueAt: move(a.dueAt), points: a.points, allowLate: a.allowLate, inClass: a.inClass, published: false };
        if (kind === 'quiz') {
          const q = obj(a.quiz ?? {}, `The settings of activity ${i + 1}`);
          if (!Array.isArray(a.questions)) fail(`Activity ${i + 1}: the quiz has no questions.`);
          // New ids for the pools (and so for the questions in them); questions and choices get new ids from the checks.
          const poolIds = new Map((Array.isArray(q.pools) ? q.pools : []).filter((p) => p && typeof p.id === 'string').map((p) => [p.id, randomUUID()]));
          body.quiz = { ...q, pools: (Array.isArray(q.pools) ? q.pools : []).filter((p) => p && poolIds.has(p.id)).map((p) => ({ id: poolIds.get(p.id), name: p.name, draw: p.draw })) };
          body.questions = a.questions.map((raw2, j) => {
            const x = obj(raw2, `Question ${j + 1} of activity ${i + 1}`);
            return {
              type: x.type, prompt: x.prompt, points: x.points, answer: x.answer, answers: x.answers, explanation: typeof x.explanation === 'string' ? x.explanation : '',
              options: Array.isArray(x.options) ? x.options.map((o) => ({ text: o?.text, correct: Boolean(o?.correct) })) : undefined,
              ...(x.rubric ? { rubric: { ...cleanRubric(x.rubric, { freshIds: true, label: `The rubric of question ${j + 1}` }), rubricId: x.rubric.rubricId } } : {}),
              ...(poolIds.has(x.pool) ? { pool: poolIds.get(x.pool) } : {}),
            };
          });
        }
        let fields;
        try {
          fields = assignmentFields(body, section.id);
        } catch (err) {
          if (err instanceof HttpError) fail(`Activity ${i + 1} (${text(a.title, 60) || 'no title'}): ${err.message}`);
          throw err;
        }
        const rec = { id: randomUUID(), sectionId: section.id, ...fields, published: false, createdAt: now };
        if (kind === 'task' && a.rubric) {
          const scale = a.rubricScale !== false;
          const snap = snapshotOf({ ...cleanRubric(a.rubric, { freshIds: true, label: `The rubric of activity ${i + 1}` }), rubricId: a.rubric.rubricId }, { scale, attachedAt: now, attachedBy: user.name });
          if (!scale && snap.total > rec.points) fail(`Activity ${i + 1}: its rubric gives more points than the activity is worth.`);
          rec.rubric = snap;
        }
        made.assignments.push(rec);
      }
    }
    if (!made.lessons.length && !made.resources.length && !made.assignments.length && !skipped.length) fail('There is nothing to bring in: the source has no content of the kinds you chose.');

    // Passed every check: save the files (undone if one fails), then add the records.
    const saved = [];
    try {
      for (const [rec, input] of toSave) {
        const f = files.save(input, { sectionId: section.id, owner: user });
        saved.push(f.id);
        rec.fileId = f.id;
        rec.category = f.category;
        rec.title ||= f.name;
      }
    } catch (err) {
      for (const id of saved) files.remove(id);
      throw err;
    }
    data().lessons.push(...made.lessons);
    data().resources.push(...made.resources);
    data().assignments.push(...made.assignments);
    db.save();
    return {
      lessons: made.lessons.length, resources: made.resources.length,
      activities: made.assignments.filter((x) => x.kind !== 'quiz').length, quizzes: made.assignments.filter((x) => x.kind === 'quiz').length,
      skippedFiles: skipped, dates: days == null ? 'cleared' : 'shifted', shiftDays: days,
    };
  }

  const sourceView = (s, target) => {
    const term = termOf(s);
    return { id: s.id, label: labelOf(s), course: findById(data().courses, s.courseId)?.title || '', term: term?.name || '', startDate: term?.startDate || '', teacher: findById(data().users, s.teacherId)?.name || '', sameCourse: s.courseId === target.courseId, shiftDays: daysBetween(term?.startDate, termOf(target)?.startDate), ...counts(s.id) };
  };
  const bySource = (a, b) => Number(b.sameCourse) - Number(a.sameCourse) || (b.startDate || '').localeCompare(a.startDate || '') || a.label.localeCompare(b.label);
  const hasContent = (v) => v.lessons + v.resources + v.activities + v.quizzes > 0;
  const record = (user, action, section, detail, { ip, agent }, system = 'learn') => ctx.audit?.({ kind: 'data', system, action, actor: user, target: { id: section.id, name: labelOf(section) }, ip, agent, detail });
  const summary = (r) => `${r.lessons} lessons, ${r.resources} resources, ${r.activities} assignments, ${r.quizzes} quizzes; dates ${r.dates}${r.shiftDays != null ? ` by ${r.shiftDays} days` : ''}`;
  const packageOf = (body) => {
    const pkg = body.package;
    if (!pkg || typeof pkg !== 'object') fail('Choose a class content file.');
    if (Buffer.byteLength(JSON.stringify(pkg)) > MAX_PACKAGE_BYTES) fail(`The file is too large (${MAX_PACKAGE_BYTES / 1048576} MB at most).`);
    return pkg;
  };
  const datesOf = (body) => (body.dates === 'shift' ? 'shift' : 'clear');
  const exportOf = (section) => {
    const pkg = buildPackage(section, { inline: true });
    return { name: `${labelOf(section)} ${termOf(section)?.name || ''} content.json`.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim(), package: pkg, omitted: pkg.resources.filter((r) => r.omitted).map((r) => r.title) };
  };

  // ----- Teachers: between the classes they teach -----
  const teaching = (user, id) => {
    const a = access(user, id);
    if (!a.teacher) fail('Only the teacher of this class can do this.', 403);
    return a.section;
  };
  // The other classes this teacher teaches or taught, any term, with what each holds.
  route('GET', '/api/classes/:id/content/sources', 'teacher', ({ user, params }) => {
    const target = teaching(user, params.id);
    return {
      target: { id: target.id, label: labelOf(target), term: termOf(target)?.name || '', startDate: termOf(target)?.startDate || '', ...counts(target.id) },
      sources: data().sections.filter((s) => s.teacherId === user.id && s.id !== target.id && s.status !== 'cancelled').map((s) => sourceView(s, target)).filter(hasContent).sort(bySource),
    };
  });
  route('POST', '/api/classes/:id/content/copy', 'teacher', ({ user, params, body, ip, agent }) => {
    const target = teaching(user, params.id);
    if (body.fromSectionId === target.id) fail('Choose another class to copy from.');
    const from = teaching(user, text(body.fromSectionId, 64));
    const r = applyPackage(target, buildPackage(from, { inline: false }), { user, include: body.include, dates: datesOf(body), trusted: true });
    record(user, 'Copied class content from another class', target, `From ${labelOf(from)} (${termOf(from)?.name || 'no term'}): ${summary(r)}`, { ip, agent });
    return { ...r, from: labelOf(from) };
  }, { audit: false });
  route('GET', '/api/classes/:id/content/export', 'teacher', ({ user, params, ip, agent }) => {
    const section = teaching(user, params.id);
    const out = exportOf(section);
    record(user, 'Exported class content as a file', section, `${out.package.lessons.length} lessons, ${out.package.resources.length} resources, ${out.package.activities.length} activities`, { ip, agent });
    return out;
  });
  route('POST', '/api/classes/:id/content/import', 'teacher', ({ user, params, body, ip, agent }) => {
    const target = teaching(user, params.id);
    const r = applyPackage(target, packageOf(body), { user, include: body.include, dates: datesOf(body) });
    record(user, 'Imported class content from a file', target, summary(r), { ip, agent });
    return r;
  }, { audit: false });

  // ----- Administrators and registrars (catalog.manage): any section at their campus -----
  const sectionHere = (id, campusId) => {
    const s = findById(data().sections, id);
    if (!s || s.status === 'cancelled' || s.campusId !== campusId) fail('Section not found at this campus.', 404);
    return s;
  };
  // Sections of the same course at this campus, any term (a course that changes hands). Another campus's
  // content is not offered or copied: it comes as an exported file from someone who has access there.
  route('GET', '/api/admin/sections/:id/content/sources', 'admin:catalog.manage', ({ params, campusId }) => {
    const target = sectionHere(params.id, campusId);
    return {
      target: { id: target.id, label: labelOf(target), term: termOf(target)?.name || '', startDate: termOf(target)?.startDate || '', ...counts(target.id) },
      sources: data().sections.filter((s) => s.courseId === target.courseId && s.campusId === campusId && s.id !== target.id && s.status !== 'cancelled').map((s) => sourceView(s, target)).filter(hasContent).sort(bySource),
    };
  });
  route('POST', '/api/admin/sections/:id/content/copy', 'admin:catalog.manage', ({ user, params, body, campusId, ip, agent }) => {
    const target = sectionHere(params.id, campusId);
    const from = findById(data().sections, text(body.fromSectionId, 64));
    if (!from || from.status === 'cancelled' || from.id === target.id || from.campusId !== campusId) fail('Choose another section to copy from.');
    if (from.courseId !== target.courseId) fail('Content is copied between sections of the same course.');
    const r = applyPackage(target, buildPackage(from, { inline: false }), { user, include: body.include, dates: datesOf(body), trusted: true });
    record(user, 'Copied class content from another section', target, `From ${labelOf(from)} (${termOf(from)?.name || 'no term'}): ${summary(r)}`, { ip, agent }, 'admin');
    return { ...r, from: labelOf(from) };
  }, { audit: false });
  route('GET', '/api/admin/sections/:id/content/export', 'admin:catalog.manage', ({ user, params, campusId, ip, agent }) => {
    const section = sectionHere(params.id, campusId);
    const out = exportOf(section);
    record(user, 'Exported class content as a file', section, `${out.package.lessons.length} lessons, ${out.package.resources.length} resources, ${out.package.activities.length} activities`, { ip, agent }, 'admin');
    return out;
  });
  route('POST', '/api/admin/sections/:id/content/import', 'admin:catalog.manage', ({ user, params, body, campusId, ip, agent }) => {
    const target = sectionHere(params.id, campusId);
    const r = applyPackage(target, packageOf(body), { user, include: body.include, dates: datesOf(body) });
    record(user, 'Imported class content from a file', target, summary(r), { ip, agent }, 'admin');
    return r;
  }, { audit: false });
}

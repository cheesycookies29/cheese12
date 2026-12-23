// Reading Moodle's formats with Node's standard library only (LMS-PL-06): a small XML reader, a tar
// reader and writer, and the conversions of Moodle XML question files and Moodle course backups
// (.mbz, a gzip-compressed tar) into what ATLAS Learn makes: lessons, resources, assignments and
// quizzes. Nothing here touches the database; server/learn-import.js previews and imports the plan.
//
// Safety: the XML reader never expands entities other than the five standard ones and numeric
// references, and refuses a DOCTYPE with an internal subset (no "billion laughs", no external
// entities). Sizes, depth and element counts are limited. Archive paths are only looked up, never
// written to disk. Student data in a backup (users, submissions, attempts, posts, grades, files
// people handed in) is never read: only counted, to say it was left out.
import { gunzipSync, gzipSync } from 'node:zlib';
import { inTags, replaceElements, replaceLinks, stripTags } from './text-scan.js';
import { HttpError } from './util.js';

const bad = (msg) => {
  throw new HttpError(400, msg);
};

// ----- XML -----
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
// The HTML names question text often uses (only in HTML; XML itself knows the five above and nbsp).
const HTML_ENT = {
  ...ENT, hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»',
  bull: '•', middot: '·', deg: '°', times: '×', divide: '÷', plusmn: '±', le: '≤', ge: '≥', ne: '≠', copy: '©', reg: '®',
  trade: '™', eacute: 'é', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Ntilde: 'Ñ', pi: 'π', sup2: '²', sup3: '³', frac12: '½',
};
export function decodeEntities(s, html = false) {
  const table = html ? HTML_ENT : ENT;
  return String(s).replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z][a-z0-9]{1,7});/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    }
    return Object.hasOwn(table, e) ? table[e] : Object.hasOwn(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
  });
}

// The attributes of a tag, from what follows its name: name = "value" or name = 'value'.
const SPACE = /\s/;
function attributes(s) {
  const attrs = {};
  let p = 0;
  for (let eq = s.indexOf('='); eq >= 0; eq = s.indexOf('=', p)) {
    let e = eq;
    while (e > p && SPACE.test(s[e - 1])) e--;
    let b = e;
    while (b > p && !SPACE.test(s[b - 1])) b--;
    const name = s.slice(b, e);
    let v = eq + 1;
    while (v < s.length && SPACE.test(s[v])) v++;
    p = eq + 1;
    if (s[v] !== '"' && s[v] !== "'") continue;
    const end = s.indexOf(s[v], v + 1);
    if (end < 0) continue;
    if (name && !['__proto__', 'constructor', 'prototype'].includes(name)) attrs[name] = decodeEntities(s.slice(v + 1, end));
    p = end + 1;
  }
  return attrs;
}

// An element tree: { name, attrs, children, text } (text: the element's own text and CDATA).
export function parseXml(src, { maxNodes = 300000, maxDepth = 128, what = 'The file' } = {}) {
  const s = String(src).replace(/^﻿/, '');
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  let nodes = 0;
  const broken = (why) => bad(`${what} is not well-formed XML (${why}).`);
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) {
      if (s.slice(i).trim()) top().text += decodeEntities(s.slice(i));
      break;
    }
    if (lt > i && stack.length > 1) top().text += decodeEntities(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) {
      const e = s.indexOf('-->', lt + 4);
      if (e < 0) broken('a comment is never closed');
      i = e + 3;
    } else if (s.startsWith('<![CDATA[', lt)) {
      const e = s.indexOf(']]>', lt + 9);
      if (e < 0) broken('a CDATA section is never closed');
      top().text += s.slice(lt + 9, e);
      i = e + 3;
    } else if (s.startsWith('<?', lt)) {
      const e = s.indexOf('?>', lt + 2);
      if (e < 0) broken('a processing instruction is never closed');
      i = e + 2;
    } else if (s.startsWith('<!', lt)) {
      const e = s.indexOf('>', lt);
      if (e < 0) broken('a declaration is never closed');
      if (s.slice(lt, e).includes('[')) bad(`${what} declares its own entities (a DOCTYPE with an internal subset), which ATLAS does not read.`);
      i = e + 1;
    } else if (s[lt + 1] === '/') {
      const e = s.indexOf('>', lt);
      if (e < 0) broken('an end tag is never closed');
      const name = s.slice(lt + 2, e).trim();
      const el = stack.pop();
      if (stack.length < 1 || el.name !== name) broken(`</${name.slice(0, 40)}> does not match <${String(el?.name).slice(0, 40)}>`);
      i = e + 1;
    } else {
      let j = lt + 1;
      let q = '';
      for (; j < s.length; j++) {
        const c = s[j];
        if (q) {
          if (c === q) q = '';
        } else if (c === '"' || c === "'") q = c;
        else if (c === '>') break;
      }
      if (j >= s.length) broken('a tag is never closed');
      let body = s.slice(lt + 1, j);
      const selfClosing = body.endsWith('/');
      if (selfClosing) body = body.slice(0, -1);
      const name = /^[^\s/>]+/.exec(body)?.[0];
      if (!name) broken('a tag has no name');
      const attrs = attributes(body.slice(name.length));
      const el = { name, attrs, children: [], text: '' };
      top().children.push(el);
      if (++nodes > maxNodes) bad(`${what} is too large: more than ${maxNodes} XML elements.`);
      if (!selfClosing) {
        stack.push(el);
        if (stack.length > maxDepth) broken('it is nested too deeply');
      }
      i = j + 1;
    }
  }
  if (stack.length !== 1) broken(`<${top().name.slice(0, 40)}> is never closed`);
  return root;
}
export const kid = (el, name) => el?.children.find((c) => c.name === name) || null;
export const kids = (el, name) => el?.children.filter((c) => c.name === name) || [];
// The text at a path of child names: textAt(q, 'name', 'text').
export function textAt(el, ...path) {
  let cur = el;
  for (const p of path) cur = kid(cur, p);
  return cur ? cur.text.trim() : '';
}
const nul = (v) => (v === '$@NULL@$' ? '' : v);

// ----- HTML to plain text (Learn's lessons and questions are plain text) -----
export function htmlToText(html, format = 'html') {
  const info = { images: 0, embedded: 0 };
  let s = String(html || '');
  if (format !== 'html' && !/<[a-z]/i.test(s.slice(0, Math.max(0, s.lastIndexOf('>'))))) return { text: decodeEntities(s, true).trim(), ...info };
  // The tags are found in one pass (server/text-scan.js), however the text is written.
  s = replaceElements(s, ['script', 'style', 'head'], () => '');
  s = inTags(s, (x) => x.replace(/<img\b[^>]*>/gi, () => {
    info.images += 1;
    return '';
  }));
  s = replaceElements(s, ['iframe', 'object', 'embed', 'video', 'audio'], () => {
    info.embedded += 1;
    return '';
  }, { toEnd: true });
  s = replaceLinks(s, (address, inner) => {
    const href = decodeEntities(address, true).trim();
    const label = decodeEntities(stripTags(inner), true).trim();
    if (!/^https?:\/\//i.test(href)) return label;
    return label && label !== href ? `${label} (${href})` : href;
  });
  s = inTags(s, (x) => x.replace(/<br\s*\/?>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/(p|div|h[1-6]|li|tr|table|ul|ol|blockquote|pre|section|article)\s*>/gi, '\n').replace(/<(td|th)\b[^>]*>/gi, ' '));
  s = decodeEntities(stripTags(s), true).replace(/@@PLUGINFILE@@\/\S*/g, '');
  s = s.replace(/ /g, ' ').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text: s, ...info };
}

// ----- Questions: one shape for both Moodle formats, then ATLAS's -----
// q: { qtype, name, text, format, points, feedback, answers: [{ text, format, fraction (0–100), feedback, tolerance }],
//      single, subs: [{ text, format, answer }] }. Returns { questions: [...], note } or { skip: why }.
const TYPE_NAMES = { multichoice: 'Multiple choice', truefalse: 'True/false', shortanswer: 'Short answer', essay: 'Essay', match: 'Matching', matching: 'Matching', numerical: 'Numerical', description: 'Description', multianswer: 'Embedded answers (Cloze)', cloze: 'Embedded answers (Cloze)', calculated: 'Calculated', calculatedsimple: 'Calculated', calculatedmulti: 'Calculated multichoice', ddwtos: 'Drag and drop into text', gapselect: 'Select missing words', ddmarker: 'Drag and drop markers', ddimageortext: 'Drag and drop onto image', randomsamatch: 'Random short-answer matching', random: 'Random question' };
export const typeName = (t) => TYPE_NAMES[t] || t;
const clampPoints = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(100, Math.max(0.5, Math.round(n * 100) / 100));
};
export function toAtlasQuestion(q) {
  const t = (x, f) => htmlToText(x, f);
  const prompt = t(q.text, q.format);
  const notes = [];
  if (prompt.images || prompt.embedded) notes.push('pictures or media in it are left out');
  const label = q.name || prompt.text.slice(0, 60) || 'A question';
  if (!prompt.text && q.qtype !== 'match' && q.qtype !== 'matching') return { skip: 'it has no question text' };
  const fb = [t(q.feedback, 'html').text];
  const points = clampPoints(q.points);
  const answers = (q.answers || []).map((a) => ({ ...a, text: t(a.text, a.format).text, fb: t(a.feedback, 'html').text }));
  const explain = () => [...fb, ...answers.filter((a) => a.fb).map((a) => `${a.text}: ${a.fb}`)].filter(Boolean).join('\n').slice(0, 2000);
  const base = { prompt: prompt.text.slice(0, 5000), points, source: label };
  switch (q.qtype) {
    case 'multichoice':
    case 'multichoiceset': {
      const options = answers.filter((a) => a.text).slice(0, 20);
      if (options.length < 2) return { skip: 'it has fewer than two choices' };
      const single = q.qtype === 'multichoice' && q.single;
      if (single) {
        const full = options.filter((a) => a.fraction >= 99.99);
        if (full.length > 1) return { skip: 'more than one choice gives full marks; a one-answer question in ATLAS has one correct choice' };
        const best = full[0] || options.slice().sort((x, y) => y.fraction - x.fraction)[0];
        if (!(best.fraction > 0)) return { skip: 'no choice is marked correct' };
        if (!full.length || options.some((a) => a.fraction > 0 && a !== best)) notes.push('partial credit is not kept: only the best choice scores');
        return { questions: [{ ...base, type: 'single', options: options.map((a) => ({ text: a.text.slice(0, 1000), correct: a === best })), explanation: explain() }], note: notes.join('; ') };
      }
      const correct = options.filter((a) => a.fraction > 0);
      if (!correct.length) return { skip: 'no choice is marked correct' };
      if (new Set(correct.map((a) => Math.round(a.fraction))).size > 1) notes.push('choices of different value count the same in ATLAS');
      return { questions: [{ ...base, type: 'multiple', options: options.map((a) => ({ text: a.text.slice(0, 1000), correct: a.fraction > 0 })), explanation: explain() }], note: notes.join('; ') };
    }
    case 'truefalse': {
      const right = answers.find((a) => a.fraction >= 99.99);
      const v = right?.text.trim().toLowerCase();
      if (v !== 'true' && v !== 'false') return { skip: 'it does not say whether true or false is right' };
      return { questions: [{ ...base, type: 'truefalse', answer: v === 'true', explanation: explain() }], note: notes.join('; ') };
    }
    case 'shortanswer':
    case 'numerical': {
      if (q.qtype === 'numerical' && answers.some((a) => a.fraction >= 99.99 && Number(a.tolerance) > 0)) return { skip: 'it accepts any number within a tolerance, which ATLAS cannot check' };
      const accepted = [...new Set(answers.filter((a) => a.fraction >= 99.99 && a.text && a.text !== '*').map((a) => a.text.slice(0, 200)))];
      if (!accepted.length) return { skip: 'no answer gives full marks' };
      if (answers.some((a) => a.fraction > 0 && a.fraction < 99.99)) notes.push('answers for part of the marks are left out');
      if (accepted.some((a) => a.includes('*'))) notes.push('* (any text) is taken literally');
      if (q.usecase) notes.push('ATLAS ignores capitals in answers');
      return { questions: [{ ...base, type: 'short', answers: accepted, explanation: explain() }], note: notes.join('; ') };
    }
    case 'essay':
      return { questions: [{ ...base, type: 'essay', explanation: fb.filter(Boolean).join('\n').slice(0, 2000) }], note: notes.join('; ') };
    case 'match':
    case 'matching': {
      const subs = (q.subs || []).map((x) => ({ text: t(x.text, x.format).text, answer: t(x.answer, 'plain').text })).filter((x) => x.answer);
      const pairs = subs.filter((x) => x.text);
      const choices = [...new Set(subs.map((x) => x.answer))].slice(0, 20);
      if (pairs.length < 1 || choices.length < 2) return { skip: 'it has fewer than two items to match' };
      const each = Math.max(0.5, Math.round((points / pairs.length) * 100) / 100);
      const intro = prompt.text ? `${prompt.text}\n\n` : '';
      return {
        questions: pairs.map((p) => ({ prompt: `${intro}${p.text}`.slice(0, 5000), points: each, source: label, type: 'single', options: choices.map((c) => ({ text: c.slice(0, 1000), correct: c === p.answer })), explanation: fb.filter(Boolean).join('\n').slice(0, 2000) })),
        note: [`split into ${pairs.length} one-answer questions`, ...notes].join('; '),
      };
    }
    case 'description':
      return { skip: 'it is text only, with no answer: put it in the quiz\'s instructions' };
    default:
      return { skip: `ATLAS has no ${typeName(q.qtype)} questions` };
  }
}

// ----- Moodle XML question files (Moodle → Question bank → Export → Moodle XML format) -----
export const QUESTIONS_MAX = 500;
export function parseMoodleXml(xml) {
  const root = parseXml(xml, { what: 'The question file' });
  const quiz = kid(root, 'quiz');
  if (!quiz) bad('This is not a Moodle XML question file: it has no <quiz> element. In Moodle, export the questions in "Moodle XML format".');
  const out = { questions: [], skipped: [], notes: [], categories: [] };
  let category = '';
  let n = 0;
  for (const q of kids(quiz, 'question')) {
    const qtype = q.attrs.type || '';
    if (qtype === 'category') {
      category = textAt(q, 'category', 'text').replace(/^\$(course|system|module|cat\d*)\$\/?(top\/)?/i, '').trim();
      if (category && !out.categories.includes(category)) out.categories.push(category);
      continue;
    }
    n += 1;
    if (n > QUESTIONS_MAX) {
      out.skipped.push({ what: `Questions after the ${QUESTIONS_MAX}th`, why: `at most ${QUESTIONS_MAX} questions from one file` });
      break;
    }
    const name = textAt(q, 'name', 'text') || `Question ${n}`;
    const qt = kid(q, 'questiontext');
    const single = textAt(q, 'single').toLowerCase();
    const r = toAtlasQuestion({
      qtype, name, text: textAt(qt, 'text'), format: qt?.attrs.format || 'html', points: textAt(q, 'defaultgrade') || 1,
      feedback: textAt(q, 'generalfeedback', 'text'), single: single === '' ? qtype === 'multichoice' : ['true', '1'].includes(single), usecase: textAt(q, 'usecase') === '1',
      answers: kids(q, 'answer').map((a) => ({ text: textAt(a, 'text'), format: a.attrs.format || 'plain_text', fraction: Number(a.attrs.fraction) || 0, feedback: textAt(a, 'feedback', 'text'), tolerance: textAt(a, 'tolerance') })),
      subs: kids(q, 'subquestion').map((x) => ({ text: textAt(x, 'text'), format: x.attrs.format || 'html', answer: textAt(x, 'answer', 'text') })),
    });
    if (r.skip) out.skipped.push({ what: `${name} (${typeName(qtype)})`, why: r.skip });
    else {
      for (const x of r.questions) out.questions.push({ ...x, category });
      if (r.note) out.notes.push(`${name}: ${r.note}`);
    }
  }
  if (!n) bad('The file has no questions.');
  return out;
}

// ----- tar (POSIX ustar, with GNU long names and pax paths) -----
const cstr = (buf, start, len) => {
  const end = buf.indexOf(0, start);
  return buf.toString('utf8', start, end < 0 || end > start + len ? start + len : end);
};
const octal = (buf, start, len) => parseInt(cstr(buf, start, len).trim() || '0', 8);
const cleanPath = (p) => {
  const parts = String(p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.');
  return parts.includes('..') ? null : parts.join('/');
};
export function readTar(buf, { maxEntries = 20000 } = {}) {
  const files = new Map();
  let off = 0;
  let longName = null;
  let entries = 0;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    let sum = 0;
    for (let k = 0; k < 512; k++) sum += k >= 148 && k < 156 ? 32 : h[k];
    if (sum !== octal(h, 148, 8)) bad(off ? 'The archive is damaged (a header does not check out).' : 'This is not a tar archive.');
    const size = octal(h, 124, 12);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = h.toString('latin1', 257, 262) === 'ustar' ? cstr(h, 345, 155) : '';
    const name = longName || (prefix ? `${prefix}/${cstr(h, 0, 100)}` : cstr(h, 0, 100));
    longName = null;
    const start = off + 512;
    if (!Number.isFinite(size) || size < 0 || start + size > buf.length) bad('The archive is cut short: is the file complete?');
    const body = buf.subarray(start, start + size);
    if (type === 'L') longName = body.toString('utf8').replace(/\0+$/, '');
    else if (type === 'x') {
      const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'));
      if (m) longName = m[1];
    } else if (type === '0' || type === '\0' || type === '7') {
      if (++entries > maxEntries) bad(`The archive has more than ${maxEntries} files.`);
      const p = cleanPath(name);
      if (p) files.set(p, body);
    }
    off = start + Math.ceil(size / 512) * 512;
  }
  return files;
}
export function writeTar(entries) {
  const blocks = [];
  for (const { path: p, data } of entries) {
    const body = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const h = Buffer.alloc(512);
    let name = p;
    let prefix = '';
    if (Buffer.byteLength(name) > 100) {
      const cut = p.lastIndexOf('/', 154);
      prefix = p.slice(0, cut);
      name = p.slice(cut + 1);
    }
    h.write(name, 0, 100, 'utf8');
    h.write('0000644\0', 100, 'latin1');
    h.write('0000000\0', 108, 'latin1');
    h.write('0000000\0', 116, 'latin1');
    h.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124, 'latin1');
    h.write(`${Math.floor(Date.UTC(2026, 0, 1) / 1000).toString(8).padStart(11, '0')}\0`, 136, 'latin1');
    h.write('        ', 148, 'latin1');
    h.write('0', 156, 'latin1');
    h.write('ustar\0', 257, 'latin1');
    h.write('00', 263, 'latin1');
    h.write(prefix, 345, 155, 'utf8');
    let sum = 0;
    for (const b of h) sum += b;
    h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
    blocks.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}
export const gzipTar = (entries) => gzipSync(writeTar(entries));

// ----- Moodle course backups (.mbz) -----
export const MBZ_LIMITS = { unpackedBytes: 150 * 1024 * 1024, entries: 20000, items: 400, quizzes: 60, filesBytes: 60 * 1024 * 1024, xmlBytes: 16 * 1024 * 1024 };
// Components of files people (not the teacher) made: never imported.
const PEOPLES_FILES = /^(user|assignsubmission_|assignfeedback_|mod_forum|mod_glossary|mod_data|mod_workshop|mod_wiki|question$|mod_quiz$|block_)/;
const SKIP_WHY = {
  forum: 'Forums are not imported: their posts are students\' data. Use Announcements or the class chat.',
  glossary: 'Glossaries are not imported (their entries may be students\').',
  wiki: 'Wikis are not imported (their pages may be students\').',
  workshop: 'Workshops (peer assessment) have no place in ATLAS Learn.',
  data: 'Databases are not imported (their entries are students\').',
  chat: 'Moodle chats are not imported: classes have their own chat in ATLAS.',
  choice: 'Choices (polls) have no place in ATLAS Learn.',
  feedback: 'Feedback surveys have no place in ATLAS Learn.',
  survey: 'Surveys have no place in ATLAS Learn.',
  lesson: 'Moodle lessons with branching pages are not imported: copy their pages into lessons.',
  scorm: 'SCORM packages cannot run in ATLAS Learn.',
  h5pactivity: 'H5P activities cannot run in ATLAS Learn.',
  lti: 'External tools (LTI) are not connected to ATLAS Learn.',
  imscp: 'IMS content packages are not imported.',
  bigbluebuttonbn: 'Video meetings are not imported: share the meeting link as a resource.',
  attendance: 'Attendance sessions are not imported: attendance is taken in ATLAS.',
};

export function readMbz(buf) {
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) bad('This backup is a ZIP file, as older Moodle versions made them. Make the backup again in Moodle 2.6 or later (it is then a .mbz that ATLAS reads), or export the questions as Moodle XML.');
  if (!(buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b)) bad('This is not a Moodle course backup (.mbz). In Moodle: the course → Backup, then download the .mbz file.');
  let tar;
  try {
    tar = gunzipSync(buf, { maxOutputLength: MBZ_LIMITS.unpackedBytes });
  } catch (err) {
    if (err?.code === 'ERR_BUFFER_TOO_LARGE' || err instanceof RangeError) bad(`The backup is larger than ${MBZ_LIMITS.unpackedBytes / 1024 / 1024} MB when unpacked. Make a backup without the large files (upload those under Resources), or one topic at a time.`);
    bad('The backup could not be unpacked: is the file complete?');
  }
  const files = readTar(tar, { maxEntries: MBZ_LIMITS.entries });
  if (!files.has('moodle_backup.xml')) bad('This archive has no moodle_backup.xml, so it is not a Moodle course backup.');
  return files;
}

// What a backup would make in a class: { title, items, skipped, notes, studentData }.
// items: { kind: 'lesson'|'link'|'file'|'task'|'quiz', title, section, body?, url?, description?, file?, points?, questions?, quiz? }.
// file: { name, mime, size, path } (the bytes stay in `files`, read at import).
export function mbzPlan(files) {
  // The XML read from one backup is bounded as a whole, so one upload cannot keep the server reading for long.
  let xmlRead = 0;
  const xml = (p, what) => {
    if (!files.has(p)) return null;
    xmlRead += files.get(p).length;
    if (xmlRead > MBZ_LIMITS.xmlBytes) bad(`The backup's course data is larger than ${MBZ_LIMITS.xmlBytes / 1024 / 1024} MB. Make a backup of fewer topics at a time, or without the question bank's unused questions.`);
    return parseXml(files.get(p).toString('utf8'), { what });
  };
  const info = kid(kid(xml('moodle_backup.xml', 'moodle_backup.xml'), 'moodle_backup'), 'information');
  if (!info) bad('moodle_backup.xml has no <information>: this is not a Moodle course backup.');
  const plan = { title: nul(textAt(info, 'original_course_fullname')) || 'Moodle course', release: textAt(info, 'moodle_release'), items: [], skipped: [], notes: [], studentData: { found: false, notes: [] } };
  if (textAt(info, 'type') && textAt(info, 'type') !== 'course') plan.notes.push(`This backup is of one ${textAt(info, 'type')}, not a whole course.`);
  const contents = kid(info, 'contents');
  const activities = kids(kid(contents, 'activities'), 'activity').map((a) => ({ moduleid: textAt(a, 'moduleid'), sectionid: textAt(a, 'sectionid'), modulename: textAt(a, 'modulename'), title: textAt(a, 'title'), directory: cleanPath(textAt(a, 'directory')) }));
  const sections = kids(kid(contents, 'sections'), 'section').map((s) => ({ sectionid: textAt(s, 'sectionid'), title: textAt(s, 'title'), directory: cleanPath(textAt(s, 'directory')) }));

  // ----- Student data: counted, never read -----
  const settings = kids(kid(info, 'settings'), 'setting');
  const rootSetting = (name) => settings.find((x) => textAt(x, 'level') === 'root' && textAt(x, 'name') === name)?.children.find((c) => c.name === 'value')?.text.trim();
  const sd = plan.studentData;
  if (rootSetting('users') === '1') sd.notes.push('The backup was made with users included. ATLAS does not import people, enrolments, submissions, quiz attempts, posts, grades or logs: only the teacher\'s content.');
  if (files.has('users.xml')) {
    const count = (files.get('users.xml').toString('utf8').match(/<user\s+id=/g) || []).length;
    if (count) sd.notes.push(`${count} user account${count === 1 ? '' : 's'} (users.xml): not read, not imported.`);
  }
  for (const [p, label] of [['gradebook.xml', 'the gradebook'], ['course/enrolments.xml', 'enrolments'], ['course/logs.xml', 'logs'], ['groups.xml', 'groups']]) {
    if (files.has(p) && /<(grade_grade|user_enrolment|log|group_member)\b/.test(files.get(p).toString('utf8'))) sd.notes.push(`People's records in ${label}: not imported.`);
  }
  const fileRows = files.has('files.xml') ? kids(kid(xml('files.xml', 'files.xml'), 'files'), 'file') : [];
  const peoples = fileRows.filter((f) => PEOPLES_FILES.test(textAt(f, 'component')) && textAt(f, 'filename') !== '.');
  if (peoples.length) sd.notes.push(`${peoples.length} file${peoples.length === 1 ? '' : 's'} that people handed in, posted or keep privately: not imported.`);
  sd.found = sd.notes.length > 0;
  const fileById = new Map(fileRows.map((f) => [f.attrs.id, f]));

  // ----- Questions of the course (questions.xml), for its quizzes -----
  const questionById = new Map();
  const entryToQuestion = new Map(); // Moodle 4: question bank entry → its latest version's question
  if (files.has('questions.xml')) {
    const qroot = kid(xml('questions.xml', 'questions.xml'), 'question_categories');
    for (const cat of kids(qroot, 'question_category')) {
      for (const q of kids(kid(cat, 'questions'), 'question')) questionById.set(q.attrs.id, q);
      for (const entry of kids(kid(cat, 'question_bank_entries'), 'question_bank_entry')) {
        let best = null;
        let bestVersion = -1;
        for (const v of kids(kid(entry, 'question_version'), 'question_versions')) {
          const version = Number(textAt(v, 'version')) || 0;
          const q = kid(kid(v, 'questions'), 'question');
          if (q) questionById.set(q.attrs.id, q);
          if (q && version >= bestVersion) (best = q), (bestVersion = version);
        }
        if (best) entryToQuestion.set(entry.attrs.id, best);
      }
    }
  }
  const backupQuestion = (q, mark) => {
    const qtype = textAt(q, 'qtype');
    const plugin = q.children.find((c) => c.name === `plugin_qtype_${qtype}_question`);
    const answers = kids(kid(plugin, 'answers'), 'answer').map((a) => ({ text: textAt(a, 'answertext'), format: Number(textAt(a, 'answerformat')) === 1 ? 'html' : 'plain_text', fraction: (Number(textAt(a, 'fraction')) || 0) * 100, feedback: textAt(a, 'feedback') }));
    const numerical = kids(kid(plugin, 'numerical_records'), 'numerical_record');
    numerical.forEach((r, i) => answers[i] && (answers[i].tolerance = textAt(r, 'tolerance')));
    const mc = kid(plugin, 'multichoice');
    const matches = kids(kid(plugin, 'matches'), 'match').map((m) => ({ text: textAt(m, 'questiontext'), format: 'html', answer: textAt(m, 'answertext') }));
    return toAtlasQuestion({
      qtype, name: textAt(q, 'name'), text: textAt(q, 'questiontext'), format: Number(textAt(q, 'questiontextformat')) === 1 ? 'html' : 'plain_text',
      points: mark ?? textAt(q, 'defaultmark'), feedback: textAt(q, 'generalfeedback'), single: mc ? textAt(mc, 'single') === '1' : true,
      usecase: textAt(kid(plugin, 'shortanswer'), 'usecase') === '1', answers, subs: matches,
    });
  };

  // ----- Topics, in order, with their activities -----
  const byModule = new Map(activities.map((a) => [a.moduleid, a]));
  const used = new Set();
  const sectionRows = sections.map((s) => {
    const el = kid(xml(`${s.directory}/section.xml`, `${s.directory}/section.xml`), 'section');
    return { ...s, number: Number(textAt(el, 'number')) || 0, name: nul(textAt(el, 'name')), summary: htmlToText(nul(textAt(el, 'summary')), Number(textAt(el, 'summaryformat')) === 1 ? 'html' : 'plain_text').text, sequence: nul(textAt(el, 'sequence')).split(',').map((x) => x.trim()).filter(Boolean) };
  }).sort((a, b) => a.number - b.number);
  let filesBytes = 0;
  let quizzes = 0;
  const push = (item) => {
    if (plan.items.length >= MBZ_LIMITS.items) {
      if (!plan.skipped.some((x) => x.what === 'The rest of the course')) plan.skipped.push({ what: 'The rest of the course', why: `at most ${MBZ_LIMITS.items} lessons, resources and activities from one backup` });
      return;
    }
    plan.items.push(item);
  };
  const fileItem = (f, title, section, description) => {
    const hash = textAt(f, 'contenthash');
    const p = `files/${hash.slice(0, 2)}/${hash}`;
    const name = textAt(f, 'filename');
    if (!files.has(p)) return plan.skipped.push({ what: `${name} (${section})`, why: 'the file itself is not in the backup' });
    const size = files.get(p).length;
    if (filesBytes + size > MBZ_LIMITS.filesBytes) return plan.skipped.push({ what: `${name} (${section})`, why: `the files of one backup are kept to ${MBZ_LIMITS.filesBytes / 1024 / 1024} MB together` });
    filesBytes += size;
    push({ kind: 'file', title: title || name, section, description, file: { name, mime: textAt(f, 'mimetype') || 'application/octet-stream', size, path: p } });
  };
  const activityFiles = (a, component) => {
    const ids = files.has(`${a.directory}/inforef.xml`) ? kids(kid(kid(xml(`${a.directory}/inforef.xml`, 'inforef.xml'), 'inforef'), 'fileref'), 'file').map((f) => textAt(f, 'id')) : [];
    return ids.map((id) => fileById.get(id)).filter((f) => f && textAt(f, 'component') === component && textAt(f, 'filearea') === 'content' && textAt(f, 'filename') !== '.');
  };

  for (const s of sectionRows) {
    const title = s.name || (s.number === 0 ? 'General' : `Topic ${s.number}`);
    const body = [s.summary];
    const listed = [];
    const ordered = [...s.sequence.map((id) => byModule.get(id)).filter(Boolean), ...activities.filter((a) => a.sectionid === s.sectionid && !s.sequence.includes(a.moduleid))];
    for (const a of ordered) {
      if (used.has(a.moduleid)) continue;
      used.add(a.moduleid);
      const el = kid(kid(xml(`${a.directory}/${a.modulename}.xml`, `${a.directory}/${a.modulename}.xml`), 'activity'), a.modulename);
      const name = nul(textAt(el, 'name')) || a.title || a.modulename;
      const intro = htmlToText(nul(textAt(el, 'intro')), Number(textAt(el, 'introformat')) === 1 ? 'html' : 'plain_text');
      const what = `${name} (${title})`;
      if (!el) {
        plan.skipped.push({ what, why: 'its details are not in the backup' });
        continue;
      }
      switch (a.modulename) {
        case 'label':
          if (intro.text) body.push(intro.text);
          break;
        case 'page': {
          const content = htmlToText(nul(textAt(el, 'content')), Number(textAt(el, 'contentformat')) === 1 ? 'html' : 'plain_text');
          push({ kind: 'lesson', title: name, section: title, body: [intro.text, content.text].filter(Boolean).join('\n\n') });
          if (content.images || content.embedded) plan.notes.push(`${name}: pictures and media in the page are left out (upload them under Resources).`);
          listed.push(`${name} (a lesson)`);
          break;
        }
        case 'book': {
          const chapters = kids(kid(el, 'chapters'), 'chapter').filter((c) => textAt(c, 'hidden') !== '1').sort((x, y) => Number(textAt(x, 'pagenum')) - Number(textAt(y, 'pagenum')));
          if (!chapters.length) plan.skipped.push({ what, why: 'the book has no chapters' });
          for (const c of chapters) push({ kind: 'lesson', title: `${name}: ${nul(textAt(c, 'title'))}`.slice(0, 200), section: title, body: htmlToText(nul(textAt(c, 'content')), Number(textAt(c, 'contentformat')) === 1 ? 'html' : 'plain_text').text });
          if (chapters.length) listed.push(`${name} (${chapters.length} lesson${chapters.length === 1 ? '' : 's'})`);
          break;
        }
        case 'url': {
          const url = nul(textAt(el, 'externalurl')).trim();
          if (!/^https?:\/\//i.test(url)) plan.skipped.push({ what, why: 'its address does not start with http:// or https://' });
          else {
            push({ kind: 'link', title: name, section: title, url: url.slice(0, 1000), description: intro.text });
            listed.push(`${name} (a link under Resources)`);
          }
          break;
        }
        case 'resource':
        case 'folder': {
          const list = activityFiles(a, `mod_${a.modulename}`);
          if (!list.length) plan.skipped.push({ what, why: 'no file of it is in the backup' });
          for (const f of list) fileItem(f, a.modulename === 'folder' ? `${name}: ${textAt(f, 'filename')}` : name, title, intro.text);
          if (list.length) listed.push(`${name} (under Resources)`);
          break;
        }
        case 'assign': {
          const grade = Number(textAt(el, 'grade'));
          const points = grade > 0 && grade <= 1000 ? Math.round(grade) : 100;
          if (!(grade > 0)) plan.notes.push(`${name}: it was graded on a scale in Moodle; it gets 100 points here.`);
          push({ kind: 'task', title: name, section: title, body: intro.text, points });
          listed.push(`${name} (a draft assignment)`);
          break;
        }
        case 'quiz': {
          if (quizzes >= MBZ_LIMITS.quizzes) {
            plan.skipped.push({ what, why: `at most ${MBZ_LIMITS.quizzes} quizzes from one backup` });
            break;
          }
          const questions = [];
          const notes = [];
          let skipped = 0;
          for (const inst of kids(kid(el, 'question_instances'), 'question_instance')) {
            const ref = kid(inst, 'question_reference');
            const q = ref ? entryToQuestion.get(textAt(ref, 'questionbankentryid')) : questionById.get(textAt(inst, 'questionid') || textAt(inst, 'question'));
            const mark = textAt(inst, 'maxmark') || textAt(inst, 'grade') || undefined;
            if (!q) {
              skipped += 1;
              notes.push(kid(inst, 'question_set_reference') ? 'random questions drawn from a category are not imported' : 'a question is missing from the backup');
              continue;
            }
            const r = backupQuestion(q, mark);
            if (r.skip) {
              skipped += 1;
              plan.skipped.push({ what: `${name}: ${textAt(q, 'name') || 'a question'} (${typeName(textAt(q, 'qtype'))})`, why: r.skip });
            } else {
              questions.push(...r.questions);
              if (r.note) notes.push(`${textAt(q, 'name')}: ${r.note}`);
            }
          }
          if (!questions.length) {
            plan.skipped.push({ what, why: skipped ? 'none of its questions can be read by ATLAS' : 'it has no questions' });
            break;
          }
          quizzes += 1;
          const limit = Number(textAt(el, 'timelimit')) || 0;
          push({
            kind: 'quiz', title: name, section: title, body: intro.text, questions: questions.slice(0, 200),
            quiz: { timeLimit: Math.min(600, Math.round(limit / 60)), attempts: Math.min(20, Math.max(0, Number(textAt(el, 'attempts_number')) || 0)), shuffle: textAt(el, 'shuffleanswers') === '1' },
          });
          if (questions.length > 200) plan.notes.push(`${name}: only its first 200 questions are kept (the most a quiz can have).`);
          for (const x of [...new Set(notes)]) plan.notes.push(`${name}: ${x}.`);
          listed.push(`${name} (a draft quiz, ${Math.min(200, questions.length)} questions)`);
          break;
        }
        default:
          plan.skipped.push({ what, why: SKIP_WHY[a.modulename] || `ATLAS Learn has no "${a.modulename}" activity.` });
      }
    }
    const text = body.filter(Boolean).join('\n\n');
    if (text || listed.length) {
      // The topic itself: its summary and labels, and where its activities went.
      const lesson = { kind: 'lesson', title, section: title, body: [text, listed.length ? `From this topic in the old course: ${listed.join('; ')}.` : ''].filter(Boolean).join('\n\n'), topic: true };
      const first = plan.items.findIndex((x) => x.section === title);
      if (first >= 0 && plan.items.length < MBZ_LIMITS.items) plan.items.splice(first, 0, lesson);
      else push(lesson);
    }
  }
  for (const a of activities.filter((x) => !used.has(x.moduleid))) plan.skipped.push({ what: a.title || a.modulename, why: 'it belongs to no topic in the backup' });
  return plan;
}

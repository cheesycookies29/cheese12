// A class → Import content (LMS-PL-06): questions from a Moodle XML file into a quiz, a Moodle
// course backup (.mbz: topics as lessons, pages, links and files as resources, assignments and
// quizzes), or a CSV of lessons and links. The teacher sees everything first; it all comes in as
// drafts; nothing about students is ever imported; each import is logged and can be undone.
import { api } from '../../api.js';
import { html, mount, toast, fmtDateTime, fmtSize, readFile, confirmDialog, downloadFile, toCsv } from '../../ui.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { classLabel } from '../common.js';

const KINDS = {
  questions: { label: 'Questions (Moodle XML)', accept: '.xml,text/xml,application/xml', what: 'Multiple choice, true/false, short answer, matching and essay questions, with their feedback and points, become one quiz (a draft).' },
  mbz: { label: 'A Moodle course backup (.mbz)', accept: '.mbz,application/gzip,application/x-gzip,application/vnd.moodle.backup', what: 'Topics become lessons; pages, labels and books become lessons too; links and files become resources; assignments and quizzes become drafts. Take the backup without users in Moodle if you can: anything about students in it is left out either way.' },
  csv: { label: 'A CSV of lessons and links', accept: '.csv,text/csv', what: 'One row per lesson or link, with the columns type, title, text and link. Download the template to start.' },
};
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const madeText = (k) => `${many(k.lessons, 'lesson')}, ${many(k.links + k.files, 'resource')}, ${many(k.tasks, 'assignment')}, ${many(k.quizzes, 'quiz', 'quizzes')}`;
const GROUPS = [['lessons', 'Lessons'], ['resources', 'Links and files (Resources)'], ['activities', 'Assignments and quizzes (Activities)']];

export async function classImportView(el, { id }) {
  const [c, log] = await Promise.all([api.get(`/api/classes/${id}`), api.get(`/api/classes/${id}/imports`)]);
  const st = { kind: 'mbz', file: null, title: '', include: { lessons: true, resources: true, activities: true }, preview: null, busy: false, done: null };
  const limitOf = (k) => log.limits[k];

  function render() {
    const k = KINDS[st.kind];
    const pr = st.preview;
    const groups = pr ? GROUPS.filter(([g]) => pr.items.some((x) => x.group === g)) : [];
    mount(el, html`
      ${pageHead('Import content', html`${c.course.title} · everything comes in as a draft, for you to check and publish`, '', [['/classes', 'My sections'], [`/classes/${c.id}/lessons`, classLabel(c)]])}
      <section class="card" id="pick">
        <h2>1. Choose the file</h2>
        <fieldset class="brand-modes"><legend>What are you importing?</legend>
          ${Object.entries(KINDS).map(([key, x]) => html`<label class="brand-mode"><input type="radio" name="kind" value="${key}" ${st.kind === key ? 'checked' : ''} /><span><strong>${x.label}</strong><small>${x.what} Up to ${fmtSize(limitOf(key))}.</small></span></label>`)}
        </fieldset>
        <div class="grid two" style="margin-top:12px">
          <label class="field"><span>File</span><input type="file" id="file" accept="${k.accept}" />${st.file ? html`<span class="hint">${st.file.name} · ${fmtSize(st.file.size)}</span>` : ''}</label>
          ${st.kind === 'questions' ? html`<label class="field"><span>Quiz title (optional)</span><input id="title" maxlength="200" value="${st.title}" placeholder="The question category's name, or the file's" /></label>` : ''}
        </div>
        ${st.kind === 'csv' ? html`<p style="margin-top:8px"><button type="button" class="btn sm" id="template">${icon('download', 15)} Download the CSV template</button></p>` : ''}
        <div class="notice info" style="margin-top:12px">${icon('shield')}<p>Students' names, accounts, submissions, grades, forum posts and logs are never imported, even when the file holds them.</p></div>
      </section>
      ${st.busy ? html`<section class="card" style="margin-top:16px"><p class="muted">Reading the file…</p></section>` : ''}
      ${st.done ? html`<section class="card" style="margin-top:16px" id="done"><div class="notice ok">${icon('checkCircle')}<p>Imported from ${st.done.fileName}: ${madeText(st.done.counts)}, all as <strong>drafts</strong>. Check each one, then publish it.</p></div>
        <div class="actions"><a class="btn" href="#/classes/${c.id}/lessons">Open Lessons</a><a class="btn" href="#/classes/${c.id}/resources">Open Resources</a><a class="btn" href="#/classes/${c.id}/activities">Open Activities</a></div></section>` : ''}
      ${pr && !st.done ? html`<section class="card" style="margin-top:16px" id="preview">
        <h2>2. Check what comes in</h2>
        <p class="muted">${pr.kindLabel}: <strong>${pr.title}</strong>${pr.release ? ` (Moodle ${pr.release})` : ''} · ${pr.fileName}, ${fmtSize(pr.size)}</p>
        <div class="stats">
          <div class="card"><small>Lessons</small><strong>${pr.counts.lessons}</strong></div>
          <div class="card"><small>Links and files</small><strong>${pr.counts.links + pr.counts.files}</strong></div>
          <div class="card"><small>Assignments</small><strong>${pr.counts.tasks}</strong></div>
          <div class="card"><small>Quizzes</small><strong>${pr.counts.quizzes}</strong>${pr.counts.questions ? html`<small>${pr.counts.questions} questions</small>` : ''}</div>
        </div>
        ${pr.already?.length ? html`<div class="notice">${icon('alert')}<p><strong>This same file was already imported into this class</strong> (${fmtDateTime(pr.already[0].at)}, by ${pr.already[0].by}). Importing it again makes a second copy of everything. Undo the earlier import below first, unless you want it twice.</p></div>` : ''}
        ${pr.studentData.found ? html`<div class="notice">${icon('shield')}<p><strong>This file holds students' data, which is left out.</strong> ${pr.studentData.notes.join(' ')}</p></div>` : ''}
        ${groups.length > 1 ? html`<fieldset class="field" style="margin-bottom:12px"><legend>Bring in</legend>${groups.map(([g, label]) => html`<label class="field check"><input type="checkbox" data-inc="${g}" ${st.include[g] ? 'checked' : ''} /> <span>${label}</span></label>`)}</fieldset>` : ''}
        <div class="scroll-x"><table class="table">
          <thead><tr><th>Comes in as</th><th>Title</th><th>Detail</th></tr></thead>
          <tbody>${pr.items.length ? pr.items.map((x) => html`<tr class="${st.include[x.group] ? '' : 'muted'}"><td>${x.kindLabel}${st.include[x.group] ? '' : ' (left out)'}</td><td><strong>${x.title}</strong>${x.section && x.section !== x.title ? html`<small>${x.section}</small>` : ''}</td><td class="small">${x.detail}</td></tr>`) : html`<tr><td colspan="3" class="muted">Nothing in this file can be imported.</td></tr>`}</tbody>
        </table></div>
        ${pr.notes.length ? html`<h3 style="margin-top:14px">Good to know</h3><ul class="small">${pr.notes.map((n) => html`<li>${n}</li>`)}</ul>` : ''}
        ${pr.skipped.length ? html`<h3 style="margin-top:14px">Left out (${pr.skipped.length})</h3><ul class="small">${pr.skipped.map((s) => html`<li><strong>${s.what}</strong>: ${s.why}</li>`)}</ul>` : ''}
        <div class="actions" style="margin-top:12px"><span class="spacer"></span><button class="btn primary" id="go" ${pr.items.some((x) => st.include[x.group]) ? '' : 'disabled'}>${icon('upload', 16)} Import as drafts</button></div>
      </section>` : ''}
      <section class="card" style="margin-top:16px" id="log">
        <h2>Imports into this class</h2>
        <div class="scroll-x"><table class="table">
          <thead><tr><th>When</th><th>File</th><th>What came in</th><th></th></tr></thead>
          <tbody>${log.imports.length ? log.imports.map((x) => html`<tr>
            <td>${fmtDateTime(x.at)}<small>${x.by}</small></td>
            <td>${x.fileName}<small>${x.kindLabel} · ${fmtSize(x.size)}</small></td>
            <td class="small">${madeText(x.counts)}${x.skipped.length ? `; ${x.skipped.length} left out` : ''}${x.studentData?.found ? '; students\' data left out' : ''}${x.undoneAt ? html`<br /><strong>Undone</strong> ${fmtDateTime(x.undoneAt)} by ${x.undoneBy}${x.kept.length ? ` (kept, students have worked on them: ${x.kept.join(', ')})` : ''}` : ''}</td>
            <td class="row-actions">${x.undoneAt ? '' : html`<button class="btn sm danger ghost" data-undo="${x.id}">Undo</button>`}</td></tr>`) : html`<tr><td colspan="4" class="muted">Nothing imported yet.</td></tr>`}</tbody>
        </table></div>
      </section>`);

    el.querySelectorAll('[name=kind]').forEach((r) => r.addEventListener('change', () => {
      Object.assign(st, { kind: r.value, file: null, preview: null, done: null });
      render();
    }));
    el.querySelector('#file').addEventListener('change', (e) => {
      st.file = e.target.files[0] || null;
      st.done = null;
      check();
    });
    el.querySelector('#title')?.addEventListener('change', (e) => {
      st.title = e.target.value;
      if (st.file) check();
    });
    el.querySelector('#template')?.addEventListener('click', () => downloadFile('lessons-template.csv', toCsv([
      ['type', 'title', 'text', 'link'],
      ['lesson', 'Week 1: Introduction', 'What we cover this week, and what to read first.', ''],
      ['link', 'Course reading list', 'The library\'s list for this subject.', 'https://example.org/reading-list'],
    ])));
    el.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('change', () => { st.include[b.dataset.inc] = b.checked; render(); }));
    el.querySelector('#go')?.addEventListener('click', async (e) => {
      const again = Boolean(st.preview?.already?.length);
      if (again && !(await confirmDialog('This same file was already imported into this class. Import it again? Everything in it comes in a second time.', { confirmLabel: 'Import again' }))) return;
      e.target.disabled = true;
      try {
        st.done = await api.post(`/api/classes/${c.id}/import`, { ...(await payload()), include: st.include, ...(again ? { again: true } : {}) });
        st.preview = null;
        toast('Imported as drafts.');
        Object.assign(log, await api.get(`/api/classes/${id}/imports`));
        render();
      } catch (err) {
        e.target.disabled = false;
        toast(err.message, 'error');
      }
    });
    el.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmDialog('Undo this import? The lessons, resources and activities it made are deleted, except activities students have already worked on.', { confirmLabel: 'Undo import' }))) return;
      try {
        const r = await api.del(`/api/imports/${b.dataset.undo}`);
        toast(r.kept.length ? `Undone. Kept, as students have worked on them: ${r.kept.join(', ')}.` : 'Undone.');
        Object.assign(log, await api.get(`/api/classes/${id}/imports`));
        st.done = null;
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    }));
  }

  async function payload() {
    if (st.file.size > limitOf(st.kind)) throw new Error(`${st.file.name} is ${fmtSize(st.file.size)}: at most ${fmtSize(limitOf(st.kind))} for this kind of file.`);
    return { kind: st.kind, title: st.title, file: await readFile(st.file) };
  }
  async function check() {
    st.preview = null;
    if (!st.file) return render();
    st.busy = true;
    render();
    try {
      st.preview = await api.post(`/api/classes/${c.id}/import/preview`, { ...(await payload()), include: st.include });
      Object.assign(st.include, st.preview.include); // what a switched-off module leaves out shows as left out
    } catch (err) {
      toast(err.message, 'error');
    }
    st.busy = false;
    render();
  }
  render();
}

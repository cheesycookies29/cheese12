// Copy or back up a class's content (LMS-PL-11): bring in the lessons, resources, assignments and
// quizzes of another class, save a class's content as a file, or bring a file in. Used by the teacher
// in Learn (base '/api/classes') and by the registrar's office in the Admin panel (base '/api/admin/sections').
// Everything arrives as a draft; no student data is ever copied.
import { api } from './api.js';
import { html, mount, modal, toast, downloadFile, fmtDate } from './ui.js';
import { icon } from './icons.js';

const MAX_FILE = 16 * 1024 * 1024;
const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const holds = (x) => [x.lessons && n(x.lessons, 'lesson'), x.resources && n(x.resources, 'resource'), x.activities && n(x.activities, 'assignment'), x.quizzes && n(x.quizzes, 'quiz', 'quizzes')].filter(Boolean).join(' · ') || 'nothing yet';
const days = (d) => (d == null ? null : d === 0 ? 'the same dates' : `${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'later' : 'earlier'}`);

const includeFields = () => html`<div class="field spaced"><span>Bring in</span>
  <label class="field check"><input type="checkbox" name="lessons" checked /> <span>Lessons</span></label>
  <label class="field check"><input type="checkbox" name="resources" checked /> <span>Resources (links, and files as new copies)</span></label>
  <label class="field check"><input type="checkbox" name="activities" checked /> <span>Assignments and quizzes, with their questions, settings and rubrics</span></label></div>`;
const datesField = (shift) => html`<div class="field spaced"><span>Dates of assignments and quizzes</span>
  <label class="field check"><input type="radio" name="dates" value="shift" ${shift == null ? 'disabled' : 'checked'} /> <span id="shift-label">${shift == null ? 'Move them to this term (not possible: a term has no first day of classes)' : `Move them to this term (${days(shift)})`}</span></label>
  <label class="field check"><input type="radio" name="dates" value="clear" ${shift == null ? 'checked' : ''} /> <span>Clear them: I will set new dates</span></label></div>`;
const readChoice = (form) => ({
  include: { lessons: form.querySelector('[name=lessons]').checked, resources: form.querySelector('[name=resources]').checked, activities: form.querySelector('[name=activities]').checked },
  dates: form.querySelector('[name=dates]:checked')?.value || 'clear',
});
const said = (r) => `Brought in ${[n(r.lessons, 'lesson'), n(r.resources, 'resource'), n(r.activities, 'assignment'), n(r.quizzes, 'quiz', 'quizzes')].join(', ')} as drafts.${r.skippedFiles?.length ? ` ${n(r.skippedFiles.length, 'file')} could not be copied (${r.skippedFiles.slice(0, 3).join(', ')}): upload ${r.skippedFiles.length === 1 ? 'it' : 'them'} again.` : ''}`;
const SAFE = html`<p class="hint">${icon('lock', 13)} Only content travels: never students' work, scores, quiz attempts, attendance, announcements or access codes. Everything arrives as a <strong>draft</strong>, hidden from students until you publish it.</p>`;

// base: '/api/classes' or '/api/admin/sections'. id: the class to work on. onDone: called after content was brought in.
export async function classContentDialog(base, id, onDone = () => {}) {
  const { target, sources } = await api.get(`${base}/${id}/content/sources`);
  const admin = base.includes('/admin/');
  const { form, close } = modal({
    title: `Copy or back up content: ${target.label}`,
    subtitle: `${target.term || 'No term'} · this class has ${holds(target)}`,
    wide: true,
    submitLabel: null,
    body: html`<div class="stack tight">
      <nav class="tabs" id="cc-tabs"><a href="#" data-tab="copy" class="active">${icon('layers', 15)} Copy from a class</a><a href="#" data-tab="export">${icon('download', 15)} Save as a file</a><a href="#" data-tab="import">${icon('upload', 15)} Bring in a file</a></nav>
      <div id="cc-body"></div>
    </div>`,
  });
  const body = form.querySelector('#cc-body');
  const done = (r) => {
    toast(said(r));
    close();
    onDone(r);
  };
  const busy = async (btn, run) => {
    btn.disabled = true;
    try {
      await run();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  };
  const tabs = {
    copy() {
      mount(body, sources.length ? html`
        <div class="field"><span>${admin ? 'Other sections of this course' : 'Your other classes'}</span>
          ${sources.map((s, i) => html`<label class="copy-source"><input type="radio" name="from" value="${s.id}" ${i === 0 ? 'checked' : ''} /><span><strong>${s.label}</strong> · ${s.term || 'no term'}${s.startDate ? ` (from ${fmtDate(s.startDate)})` : ''}${admin && s.teacher ? ` · ${s.teacher}` : ''}${s.sameCourse ? '' : html` <span class="badge gray">another course</span>`}<small>${holds(s)}</small></span></label>`)}</div>
        ${includeFields()}${datesField(sources[0].shiftDays)}${SAFE}
        <div class="actions end"><button type="button" class="btn primary" id="go">${icon('layers', 16)} Copy into this class</button></div>`
        : html`<div class="card empty"><h2>Nothing to copy from yet</h2><p>${admin ? 'No other section of this course has content.' : 'None of your other classes has lessons, resources or activities. If another teacher taught this course, ask them for a content file, or ask the registrar to copy it for you.'}</p></div>`);
      body.querySelectorAll('[name=from]').forEach((r) => r.addEventListener('change', () => {
        const s = sources.find((x) => x.id === r.value);
        const shift = body.querySelector('[name=dates][value=shift]');
        shift.disabled = s.shiftDays == null;
        if (shift.disabled) body.querySelector('[name=dates][value=clear]').checked = true;
        body.querySelector('#shift-label').textContent = s.shiftDays == null ? 'Move them to this term (not possible: a term has no first day of classes)' : `Move them to this term (${days(s.shiftDays)})`;
      }));
      body.querySelector('#go')?.addEventListener('click', (e) => busy(e.currentTarget, async () => done(await api.post(`${base}/${id}/content/copy`, { fromSectionId: body.querySelector('[name=from]:checked').value, ...readChoice(body) }))));
    },
    export() {
      mount(body, html`
        <p>Save everything in this class as one file: ${holds(target)}. Keep it as a backup, use it next school year, or give it to another teacher.</p>
        <p class="hint">Resource files are put inside the file up to 10 MB in all; larger ones are named in the file and uploaded again by hand. The file holds the answer keys of your quizzes: keep it where students cannot reach it.</p>
        ${SAFE}
        <div class="actions end"><button type="button" class="btn primary" id="go">${icon('download', 16)} Save as a file</button></div>`);
      body.querySelector('#go').addEventListener('click', (e) => busy(e.currentTarget, async () => {
        const out = await api.get(`${base}/${id}/content/export`);
        downloadFile(out.name, JSON.stringify(out.package), 'application/json');
        toast(out.omitted.length ? `Saved. ${n(out.omitted.length, 'file')} too large to put inside: ${out.omitted.slice(0, 3).join(', ')}.` : 'Saved to your downloads.', out.omitted.length ? 'error' : 'ok');
      }));
    },
    import() {
      let pkg = null;
      mount(body, html`
        <label class="field"><span>Class content file</span><input type="file" id="cc-file" accept=".json,application/json" /><span class="hint">A file saved from ATLAS with <strong>Save as a file</strong> (ends in .json, up to 16 MB).</span></label>
        <div id="cc-found"></div>`);
      body.querySelector('#cc-file').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        const found = body.querySelector('#cc-found');
        pkg = null;
        if (!file) return mount(found, '');
        try {
          if (file.size > MAX_FILE) throw new Error('This file is larger than 16 MB.');
          const parsed = JSON.parse(await file.text());
          if (parsed?.format !== 'atlas-class-content') throw new Error('not ours');
          pkg = parsed;
        } catch (err) {
          return mount(found, html`<div class="notice bad">${icon('alert')}<p>${/16 MB/.test(err.message) ? err.message : 'This is not a class content file made by ATLAS.'}</p></div>`);
        }
        const quizzes = (pkg.activities || []).filter((a) => a.kind === 'quiz').length;
        const inside = { lessons: (pkg.lessons || []).length, resources: (pkg.resources || []).length, activities: (pkg.activities || []).length - quizzes, quizzes };
        const from = pkg.source?.term?.startDate && target.startDate ? Math.round((Date.parse(`${target.startDate}T00:00:00Z`) - Date.parse(`${pkg.source.term.startDate}T00:00:00Z`)) / 86400000) : null;
        mount(found, html`<div class="notice info">${icon('file')}<p><strong>${pkg.source?.course?.code || 'A class'} ${pkg.source?.section || ''}</strong>${pkg.source?.term?.name ? ` · ${pkg.source.term.name}` : ''}${pkg.exportedAt ? ` · saved ${fmtDate(String(pkg.exportedAt).slice(0, 10))}` : ''}<br />${holds(inside)}</p></div>
          ${includeFields()}${datesField(Number.isFinite(from) ? from : null)}${SAFE}
          <div class="actions end"><button type="button" class="btn primary" id="go">${icon('upload', 16)} Bring into this class</button></div>`);
        found.querySelector('#go').addEventListener('click', (ev) => busy(ev.currentTarget, async () => done(await api.post(`${base}/${id}/content/import`, { package: pkg, ...readChoice(found) }))));
      });
    },
  };
  form.querySelectorAll('[data-tab]').forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    form.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === a));
    tabs[a.dataset.tab]();
  }));
  tabs.copy();
}

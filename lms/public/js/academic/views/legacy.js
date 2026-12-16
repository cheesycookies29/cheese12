// Old records (UIS-PL-35): grades from before ATLAS. A batch is a CSV file, or one student's paper
// record typed into a grid. The preview says which rows are fine and why the others are not; a
// second person approves the batch before its grades count. Every batch stays in the log.
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, option, badge, modal, toast, formData, downloadFile, fmtDateTime } from '../../ui.js';
import { fmtGrade } from '/shared/academic.js';
import { LEGACY_STATUS, LEGACY_TEMPLATE, LEGACY_MAX_BYTES, LEGACY_MAX_ROWS } from '/shared/academic-records.js';
import { can, clickableRows } from '../state.js';

const KIND = { pending: 'amber', approved: 'green', rejected: 'red', reversed: 'gray' };
const statusBadge = (s) => badge(LEGACY_STATUS[s] || s, KIND[s]);
const gradeOf = (r) => (r.grade != null ? fmtGrade(r.grade) : { inc: 'INC', dropped: 'DRP', passed: 'P', failed: 'F' }[r.remark] || '');
// makers: the account, or every account, that prepared or changed the batch (none of them is its second person).
const canCheck = (makers) => ctx.user?.role !== 'admin' && (can('grades.approve') || can('academic.records')) && ![makers].flat().includes(ctx.user?.id);
const makersOf = (b) => [...(b.preparedByIds || []), b.createdById];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ----- The log: every batch, whatever became of it -----
export async function legacyListView(el) {
  const list = await api.get('/api/academic/legacy/batches');
  const edit = can('academic.records');
  mount(el, html`
    ${pageHead('Old records', 'Grades from before ATLAS, brought onto the students\' records in batches. Each batch is checked by a second person before it counts.',
      edit ? html`<a class="btn" href="#/old-records/type">${icon('edit', 16)} Type a paper record</a><a class="btn primary" href="#/old-records/import">${icon('upload', 16)} Import a file</a>` : '')}
    <div class="card" id="list">${list.length ? html`<div class="table-scroll"><table class="table clickable">
      <thead><tr><th>Batch</th><th>Source</th><th class="num">Grades</th><th class="num">Students</th><th>Prepared by</th><th>Status</th></tr></thead>
      <tbody>${list.map((b) => html`<tr data-href="#/old-records/${b.id}">
        <td><strong>${b.no}</strong><small>${fmtDateTime(b.createdAt)}</small></td>
        <td>${b.note}<small>${b.kind === 'typed' ? 'Typed from a paper record' : b.fileName || 'CSV file'}${b.skippedCount ? ` · ${plural(b.skippedCount, 'row')} left out` : ''}</small></td>
        <td class="num">${b.counts.rows}</td><td class="num">${b.counts.students}</td>
        <td>${b.createdBy}${b.decidedBy ? html`<small>${b.status === 'rejected' ? 'Rejected' : 'Approved'} by ${b.decidedBy}</small>` : ''}</td>
        <td>${statusBadge(b.status)}</td></tr>`)}</tbody></table></div>`
      : html`<div class="empty">${icon('clock', 40)}<h2>No old records yet</h2><p>Import a CSV file of old grades, or type one student's paper record. Nothing counts until a second person approves the batch.</p></div>`}</div>
    <p class="hint">An old grade shows on the student's Grades tab as <strong>Old record</strong>, under the term as the old record names it, and prints on the transcript. Once approved it counts for the evaluation and for prerequisites.</p>`);
  clickableRows(el.querySelector('#list'));
}

// ----- What the check found: used by the import page and the typing grid -----
function previewPart(p, courses, mapping) {
  return html`
    <div class="stats small">
      <div><small>Rows in ${p.kind === 'typed' ? 'the grid' : 'the file'}</small><strong>${p.total}</strong></div>
      <div><small>Ready to import</small><strong>${p.ok}</strong><span class="muted small">${plural(p.counts.students, 'student')} · ${plural(p.counts.terms, 'term')}</span></div>
      <div><small>With errors</small><strong>${p.errorCount}</strong><span class="muted small">${p.errorCount ? 'not imported' : 'none'}</span></div>
      <div><small>Subjects not in the catalog</small><strong>${p.unmapped.length}</strong></div>
    </div>
    ${p.errorCount ? html`<section class="card"><div class="card-head"><h2>${icon('flag')} Rows with errors</h2><span class="muted">${p.errorCount}${p.errorCount > p.errors.length ? ` (first ${p.errors.length} shown)` : ''}</span></div>
      <div class="table-scroll"><table class="table compact"><thead><tr><th class="num">Row</th><th>Student no.</th><th>Subject</th><th>Why it cannot be imported</th></tr></thead>
      <tbody>${p.errors.map((e) => html`<tr><td class="num">${e.row}</td><td>${e.studentNo}</td><td>${e.code}</td><td>${e.why}</td></tr>`)}</tbody></table></div></section>` : ''}
    ${p.unmapped.length ? html`<section class="card"><div class="card-head"><h2>${icon('layers')} Subjects not in the catalog</h2></div>
      <p class="muted small">These codes are not in today's catalog. Match each to the subject it is here, so it counts for the curriculum and for prerequisites; or keep it as the old record has it (it shows on the record and the transcript, outside the evaluation).</p>
      <div class="table-scroll"><table class="table compact no-stack"><thead><tr><th>Code on the old record</th><th class="num">Rows</th><th>Subject here</th></tr></thead>
      <tbody>${p.unmapped.map((u) => html`<tr><td><strong>${u.code}</strong><small>${u.title}</small></td><td class="num">${u.rows}</td><td><select data-map="${u.code}" aria-label="Subject here for ${u.code}">${option('', 'Keep as on the old record')}${courses.map((c) => option(c.id, `${c.code} · ${c.title}`, mapping[u.code] === c.id))}</select></td></tr>`)}</tbody></table></div></section>` : ''}
    ${p.sample.length ? html`<section class="card"><div class="card-head"><h2>${icon('checkCircle')} Ready to import</h2><span class="muted">${p.ok > p.sample.length ? `first ${p.sample.length} of ${p.ok}` : p.ok}</span></div>
      ${rowsTable(p.sample)}</section>` : ''}`;
}
const rowsTable = (rows) => html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Student</th><th>Term</th><th>Subject</th><th class="num">Units</th><th class="num">Grade</th><th>Counts as</th></tr></thead>
  <tbody>${rows.map((r) => html`<tr><td>${r.student}<small>${r.studentNo}</small></td><td>${r.termName}</td><td><strong>${r.code}</strong><small>${r.title}</small></td><td class="num">${r.units}</td><td class="num">${gradeOf(r)}</td><td>${r.mapped ? r.mapped : html`<span class="muted small">Not in the catalog</span>`}</td></tr>`)}</tbody></table></div>`;

// The note and the button that send a checked batch to a second person.
const sendPart = (p) => html`<section class="card" id="send-card"><div class="card-head"><h2>${icon('inbox')} Send for approval</h2></div>
  <label class="field"><span>Where these grades come from</span><input id="note" maxlength="300" placeholder="e.g. Registrar's ledger, school year 2019-2020, book 3" /><span class="hint">The second person checks the batch against this source.</span></label>
  ${p.errorCount && p.kind !== 'typed' ? html`<label class="field check"><input type="checkbox" id="skip" /> <span><strong>Leave out the ${plural(p.errorCount, 'row')} with errors.</strong> They are listed in the batch's log; correct them and import them in another batch.</span></label>` : ''}
  <div class="actions end"><button class="btn primary" id="send" ${p.ok ? '' : 'disabled'}>Send ${plural(p.ok, 'grade')} for approval</button></div></section>`;

// ----- Import a CSV file -----
export async function legacyImportView(el) {
  const courses = await api.get('/api/academic/courses');
  let file = null; // { name, content }
  const mapping = {};
  mount(el, html`
    ${pageHead('Import old records', 'A CSV file of old grades: one row for each subject a student took.', '', ['/old-records', 'Old records'])}
    <section class="card">
      <div class="card-head"><h2>${icon('upload')} The file</h2><button class="btn sm" id="template">${icon('download', 14)} Download the template</button></div>
      <p class="muted small">Columns: <strong>student_no, term, subject_code, subject_title, units, grade</strong>. The term is written as the old record has it (e.g. "First Semester 2019-2020"). A grade is 1.00 to 5.00, or INC, DRP, P (passed, no grade) or F. The student must already have an account with that student number.</p>
      <p class="muted small">From Excel: <strong>File → Save As → CSV UTF-8 (.csv)</strong>. ATLAS reads the CSV file, so each grade is taken exactly as typed. At most ${LEGACY_MAX_ROWS.toLocaleString('en-US')} rows and ${LEGACY_MAX_BYTES / 1024 / 1024} MB a file.</p>
      <label class="field"><span>CSV file</span><input type="file" id="file" accept=".csv,text/csv" /></label>
    </section>
    <div id="preview"></div>`);
  const out = el.querySelector('#preview');
  el.querySelector('#template').addEventListener('click', () => downloadFile('old-records-template.csv', LEGACY_TEMPLATE));
  async function check() {
    if (!file) return;
    try {
      const p = await api.post('/api/academic/legacy/preview', { fileName: file.name, content: file.content, mapping });
      mount(out, html`${previewPart(p, courses, mapping)}${sendPart(p)}`);
      out.querySelectorAll('[data-map]').forEach((sel) => sel.addEventListener('change', () => {
        mapping[sel.dataset.map] = sel.value;
        check();
      }));
      out.querySelector('#send').addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          const b = await api.post('/api/academic/legacy/batches', { fileName: file.name, content: file.content, mapping, note: out.querySelector('#note').value, skipErrors: Boolean(out.querySelector('#skip')?.checked) });
          toast(`Batch ${b.no} is waiting for a second person.`);
          location.hash = `#/old-records/${b.id}`;
        } catch (err) {
          toast(err.message, 'error');
          e.target.disabled = false;
        }
      });
    } catch (err) {
      mount(out, html`<div class="notice bad">${icon('flag')}<p><strong>ATLAS could not read the file.</strong> ${err.message}</p></div>`);
    }
  }
  el.querySelector('#file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) return mount(out, html`<div class="notice bad">${icon('flag')}<p><strong>${f.name} is not a CSV file.</strong> In Excel, choose File → Save As → CSV UTF-8 (.csv), then choose that file here.</p></div>`);
    if (f.size > LEGACY_MAX_BYTES) return mount(out, html`<div class="notice bad">${icon('flag')}<p><strong>${f.name} is larger than ${LEGACY_MAX_BYTES / 1024 / 1024} MB.</strong> Split it, for example by school year.</p></div>`);
    file = { name: f.name, content: await f.text() };
    for (const k of Object.keys(mapping)) delete mapping[k];
    check();
  });
}

// ----- Type one student's paper record -----
export async function legacyTypeView(el, _params, query) {
  const courses = await api.get('/api/academic/courses');
  if (!query.studentId) {
    mount(el, html`
      ${pageHead('Type a paper record', 'Choose the student whose old record you are typing.', '', ['/old-records', 'Old records'])}
      <section class="card"><label class="field"><span>Student</span><input type="search" id="q" placeholder="Search name or student no." /></label><div id="found"></div></section>`);
    let timer;
    el.querySelector('#q').addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = e.target.value.trim();
        const rows = q.length < 2 ? [] : (await api.get(`/api/academic/students?q=${encodeURIComponent(q)}`)).slice(0, 12);
        mount(el.querySelector('#found'), rows.length ? html`<div class="list">${rows.map((r) => html`<a class="list-item" href="#/old-records/type?studentId=${r.id}"><span class="item-ic">${icon('user', 16)}</span><span class="grow"><strong>${r.name}</strong><small>${r.studentNo || 'No student no.'} · ${r.program}</small></span></a>`)}</div>` : q.length < 2 ? '' : html`<p class="muted">No student matches.</p>`);
      }, 250);
    });
    return;
  }
  const rec = await api.get(`/api/academic/students/${query.studentId}`);
  const s = rec.student;
  const blank = (termName = '') => ({ termName, code: '', title: '', units: '', grade: '' });
  let rows = [blank(), blank(), blank(), blank(), blank(), blank()];
  mount(el, html`
    ${pageHead(`Old records of ${s.name}`, `${s.studentNo || 'No student no.'}${s.program ? ` · ${s.program.code}` : ''} · typed from the paper record`, '', [`/students/${s.id}?tab=grades`, s.name])}
    <section class="card">
      <p class="muted small">One row for each subject, as the paper record has it. A subject code in today's catalog fills in its title and units; change them if the old record differs. Grade: 1.00 to 5.00, or INC, DRP, P or F. Rows left empty are ignored.</p>
      <div class="table-scroll"><table class="table compact no-stack legacy-grid"><thead><tr><th>Term (as on the record)</th><th>Subject code</th><th>Descriptive title</th><th class="num">Units</th><th class="num">Grade</th><th></th></tr></thead><tbody id="grid"></tbody></table></div>
      <datalist id="codes">${courses.map((c) => html`<option value="${c.code}">${c.title}</option>`)}</datalist>
      <div class="actions"><button class="btn" id="add">${icon('plus', 14)} Add a row</button><span class="spacer"></span><button class="btn primary" id="check">Check</button></div>
    </section>
    <div id="preview"></div>`);
  const grid = el.querySelector('#grid');
  const out = el.querySelector('#preview');
  const draw = () => mount(grid, rows.map((r, i) => html`<tr data-i="${i}">
    <td><input data-f="termName" value="${r.termName}" placeholder="First Semester 2019-2020" aria-label="Term, row ${i + 1}" /></td>
    <td><input data-f="code" value="${r.code}" list="codes" aria-label="Subject code, row ${i + 1}" style="max-width:130px" /></td>
    <td><input data-f="title" value="${r.title}" aria-label="Descriptive title, row ${i + 1}" /></td>
    <td class="num"><input data-f="units" value="${r.units}" inputmode="decimal" aria-label="Units, row ${i + 1}" style="max-width:70px" /></td>
    <td class="num"><input data-f="grade" value="${r.grade}" aria-label="Grade, row ${i + 1}" style="max-width:80px" /></td>
    <td><button type="button" class="icon-btn danger" data-del="${i}" aria-label="Remove row ${i + 1}">${icon('x', 16)}</button></td></tr>`));
  draw();
  grid.addEventListener('input', (e) => {
    const i = Number(e.target.closest('tr')?.dataset.i);
    const f = e.target.dataset.f;
    if (!f) return;
    rows[i][f] = e.target.value;
    mount(out, '');
  });
  // A code of the catalog fills in the title and the units, when they are still empty.
  grid.addEventListener('change', (e) => {
    if (e.target.dataset.f !== 'code') return;
    const tr = e.target.closest('tr');
    const r = rows[Number(tr.dataset.i)];
    const c = courses.find((x) => x.code.toLowerCase().replace(/\s+/g, '') === r.code.toLowerCase().replace(/\s+/g, ''));
    if (!c) return;
    if (!r.title) tr.querySelector('[data-f=title]').value = r.title = c.title;
    if (!r.units) tr.querySelector('[data-f=units]').value = r.units = String(c.units);
  });
  grid.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del]');
    if (!del) return;
    rows.splice(Number(del.dataset.del), 1);
    if (!rows.length) rows = [blank()];
    draw();
    mount(out, '');
  });
  el.querySelector('#add').addEventListener('click', () => {
    rows.push(blank(rows.at(-1)?.termName || '')); // the next subject is usually in the same term
    draw();
    grid.querySelector('tr:last-child [data-f=code]').focus();
  });
  const typed = () => rows.filter((r) => r.code.trim() || r.grade.trim() || r.title.trim());
  el.querySelector('#check').addEventListener('click', async () => {
    try {
      const p = await api.post('/api/academic/legacy/preview', { studentId: s.id, rows: typed() });
      mount(out, html`${previewPart(p, courses, {})}${p.errorCount ? html`<div class="notice">${icon('flag')}<p>Correct the rows with errors above (the row number counts the filled rows), then choose <strong>Check</strong> again.</p></div>` : sendPart(p)}`);
      out.querySelectorAll('[data-map]').forEach((sel) => (sel.closest('td').innerHTML = '<span class="muted small">Match it on the batch page, after sending</span>'));
      out.querySelector('#send')?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        try {
          const b = await api.post('/api/academic/legacy/batches', { studentId: s.id, rows: typed(), note: out.querySelector('#note').value });
          toast(`Batch ${b.no} is waiting for a second person.`);
          location.hash = `#/old-records/${b.id}`;
        } catch (err) {
          toast(err.message, 'error');
          e.target.disabled = false;
        }
      });
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----- One batch: its rows, its log, and the decision -----
export async function legacyBatchView(el, params) {
  const [b, courses] = await Promise.all([api.get(`/api/academic/legacy/batches/${params.id}`), api.get('/api/academic/courses')]);
  const reload = () => legacyBatchView(el, params);
  const edit = can('academic.records');
  const pending = b.status === 'pending';
  const SHOWN = 300;
  mount(el, html`
    ${pageHead(`Old records ${b.no}`, html`${statusBadge(b.status)} · ${b.kind === 'typed' ? 'typed from a paper record' : b.fileName || 'CSV file'} · prepared by ${(b.preparedBy?.length ? b.preparedBy : [b.createdBy]).join(' and ')}, ${fmtDateTime(b.createdAt)}`,
      html`${pending && canCheck(makersOf(b)) ? html`<button class="btn" id="reject">Reject</button><button class="btn primary" id="approve">${icon('check', 16)} Approve</button>` : ''}${b.status === 'approved' && edit ? html`<button class="btn danger" id="reverse">Reverse the batch</button>` : ''}`, ['/old-records', 'Old records'])}
    ${pending && !canCheck(makersOf(b)) ? html`<div class="notice info">${icon('clock')}<p><strong>Waiting for a second person.</strong> ${ctx.user?.role === 'admin' ? 'An administrator\'s account holds every permission, so it cannot be the second person: the dean or another registrar approves.' : makersOf(b).includes(ctx.user?.id) ? 'You prepared this batch or changed it, so someone else approves it: the dean or another registrar who has not changed it. Until then these grades do not count.' : 'The dean or a registrar approves it.'}</p></div>` : ''}
    ${b.status === 'rejected' ? html`<div class="notice bad">${icon('flag')}<p><strong>Rejected by ${b.decidedBy}:</strong> ${b.rejectReason} Nothing from this batch is on any record.</p></div>` : ''}
    ${b.status === 'reversed' ? html`<div class="notice bad">${icon('flag')}<p><strong>Reversed by ${b.reversedBy}:</strong> ${b.reverseReason} Its grades were taken off the records.</p></div>` : ''}
    ${b.checksumOk ? '' : html`<div class="notice bad">${icon('lock')}<p><strong>This batch no longer matches its checksum.</strong> Its rows were changed outside ATLAS. Reject it and prepare it again.</p></div>`}
    <div class="stats small">
      <div><small>Grades</small><strong>${b.counts.rows}</strong><span class="muted small">${b.skippedCount ? `${plural(b.skippedCount, 'row')} of ${b.total} left out` : `all ${b.total} rows`}</span></div>
      <div><small>Students</small><strong>${b.counts.students}</strong><span class="muted small">${plural(b.counts.terms, 'term')}</span></div>
      <div><small>Checksum</small><strong title="${b.checksum}">${b.checksum.slice(0, 12)}…</strong><span class="muted small">of the rows (sealed with the server's key)</span></div>
    </div>
    <p class="legacy-source"><span class="muted">Source:</span> ${b.note}</p>
    ${b.unmapped.length ? html`<section class="card" id="mapping"><div class="card-head"><h2>${icon('layers')} Subjects not in the catalog</h2></div>
      <p class="muted small">${pending && edit ? 'Match each to the subject it is here, so it counts for the curriculum and for prerequisites; or leave it as the old record has it. Whoever changes the batch cannot also approve it.' : 'Kept as the old record has them: on the record and the transcript, outside the evaluation.'}</p>
      <div class="table-scroll"><table class="table compact no-stack"><thead><tr><th>Code on the old record</th><th class="num">Rows</th>${pending && edit ? html`<th>Subject here</th>` : ''}</tr></thead>
      <tbody>${b.unmapped.map((u) => html`<tr><td><strong>${u.code}</strong><small>${u.title}</small></td><td class="num">${u.rows}</td>${pending && edit ? html`<td><select data-map="${u.code}" aria-label="Subject here for ${u.code}">${option('', 'Keep as on the old record')}${courses.map((c) => option(c.id, `${c.code} · ${c.title}`))}</select></td>` : ''}</tr>`)}</tbody></table></div></section>` : ''}
    <section class="card"><div class="card-head"><h2>${icon('clipboard')} Grades in this batch</h2><span class="muted">${b.rows.length > SHOWN ? `first ${SHOWN} of ${b.rows.length}` : b.rows.length}</span></div>
      ${rowsTable(b.rows.slice(0, SHOWN))}</section>
    ${b.skipped.length ? html`<section class="card"><details><summary><strong>${plural(b.skippedCount, 'row')} left out with errors</strong></summary>
      <div class="table-scroll"><table class="table compact"><thead><tr><th class="num">Row</th><th>Student no.</th><th>Subject</th><th>Why</th></tr></thead>
      <tbody>${b.skipped.map((e) => html`<tr><td class="num">${e.row}</td><td>${e.studentNo}</td><td>${e.code}</td><td>${e.why}</td></tr>`)}</tbody></table></div></details></section>` : ''}
    <section class="card"><div class="card-head"><h2>${icon('clock')} Log</h2></div>
      <div class="list">${[...b.log].reverse().map((l) => html`<div class="list-item"><span class="item-ic">${icon('edit', 16)}</span><span class="grow"><strong>${l.action}</strong><small>${l.by} · ${fmtDateTime(l.at)}</small></span></div>`)}</div>
      ${b.fileChecksum ? html`<p class="muted small legacy-checksum">File checksum (SHA-256): ${b.fileChecksum}</p>` : ''}</section>`);

  el.querySelectorAll('[data-map]').forEach((sel) => sel.addEventListener('change', async () => {
    if (!sel.value) return;
    try {
      await api.put(`/api/academic/legacy/batches/${b.id}/mapping`, { mapping: { [sel.dataset.map]: sel.value } });
      toast('Matched.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  }));
  el.querySelector('#approve')?.addEventListener('click', () => modal({
    title: `Approve old records ${b.no}`, submitLabel: 'Approve',
    body: html`<p><strong>${plural(b.counts.rows, 'grade')}</strong> of ${plural(b.counts.students, 'student')} ${b.counts.rows === 1 ? 'goes' : 'go'} on the permanent record, prepared by ${b.createdBy} from: ${b.note}.</p>
      <p class="muted small">Check the rows against that source first. Once approved, the grades count for the evaluation, prerequisites and the transcript. The batch can be reversed only whole, and only until a transcript is issued from it.</p>`,
    async onSubmit() {
      await api.post(`/api/academic/legacy/batches/${b.id}/approve`);
      toast('Approved. The grades are on the record.');
      reload();
    },
  }));
  const withReason = (id, title, label, placeholder, submitLabel, action, message) => el.querySelector(id)?.addEventListener('click', () => modal({
    title, submitLabel,
    body: html`<label class="field"><span>${label}</span><textarea name="reason" rows="3" required placeholder="${placeholder}"></textarea></label>`,
    async onSubmit(f) {
      await api.post(`/api/academic/legacy/batches/${b.id}/${action}`, formData(f));
      toast(message);
      reload();
    },
  }));
  withReason('#reject', `Reject old records ${b.no}`, 'Why', 'e.g. Rows 12 to 20 do not match the ledger', 'Reject', 'reject', 'Rejected. Nothing went on the record.');
  withReason('#reverse', `Reverse old records ${b.no}`, 'Reason', 'e.g. The file was another campus\'s ledger', 'Reverse the whole batch', 'reverse', 'Reversed. Its grades are off the records.');
}

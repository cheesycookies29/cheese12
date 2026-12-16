// Basic education records (UIS-PL-33, UIS-PL-44): the laboratory high school's learners (Grades 7 to
// 12), their quarterly grades on the DepEd scale, and the SF10. The screens exist only while an
// administrator has the module switched on, and only for accounts with "Basic education records".
import { api } from '../../api.js';
import { ctx, pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, option, badge, modal, toast, formData, fmtDate, trackForms } from '../../ui.js';
import { GRADE_LEVELS, ELIGIBILITY, SHS_TYPES, isSeniorHigh, quartersOf, summarize, gradeLabel, semesterLabel, descriptor } from '/shared/basic-ed.js';
import { longDate } from '/shared/academic-records.js';
import { clickableRows } from '../state.js';

const STATUS_KIND = { promoted: 'green', remedial: 'amber', retained: 'red', incomplete: 'gray' };
const classHref = (c, quarter = 1) => `#/basic-ed/class?${new URLSearchParams({ schoolYear: c.schoolYear, gradeLevel: c.gradeLevel, section: c.section, ...(c.semester ? { semester: c.semester } : {}), quarter })}`;
const thisSchoolYear = () => {
  const d = new Date();
  const y = d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1; // the school year opens in June
  return `${y}-${y + 1}`;
};

function learnerFields(l = {}) {
  const e = l.eligibility || {};
  return html`<div class="grid two">
    <label class="field"><span>LRN (12 digits)</span><input name="lrn" value="${l.lrn || ''}" inputmode="numeric" maxlength="12" required /></label>
    <label class="field"><span>Sex</span><select name="sex" required>${option('', 'Choose…')}${['Male', 'Female'].map((x) => option(x, x, x === l.sex))}</select></label>
    <label class="field"><span>Last name</span><input name="lastName" value="${l.lastName || ''}" required /></label>
    <label class="field"><span>First name</span><input name="firstName" value="${l.firstName || ''}" required /></label>
    <label class="field"><span>Middle name</span><input name="middleName" value="${l.middleName || ''}" /></label>
    <label class="field"><span>Name extension (Jr., III)</span><input name="extension" value="${l.extension || ''}" maxlength="10" /></label>
    <label class="field"><span>Date of birth</span><input type="date" name="birthDate" value="${l.birthDate || ''}" required /></label>
    <label class="field"><span>Eligibility for enrolment</span><select name="e-kind">${ELIGIBILITY.map(([k, label]) => option(k, label, k === (e.kind || 'elementary')))}</select></label>
    <label class="field"><span>School completed</span><input name="e-school" value="${e.school || ''}" /></label>
    <label class="field"><span>Its school ID</span><input name="e-schoolId" value="${e.schoolId || ''}" /></label>
    <label class="field span-2"><span>Its address</span><input name="e-schoolAddress" value="${e.schoolAddress || ''}" /></label>
    <label class="field"><span>General average (or rating)</span><input type="number" name="e-generalAverage" value="${e.generalAverage ?? ''}" min="60" max="100" step="0.01" /></label>
    <label class="field"><span>Date of completion or examination</span><input type="date" name="e-date" value="${e.date || ''}" /></label>
    <label class="field span-2"><span>Other credential, if any</span><input name="e-other" value="${e.other || ''}" /></label>
  </div>`;
}
const learnerBody = (form) => {
  const v = formData(form);
  return { ...Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('e-'))), eligibility: Object.fromEntries(Object.entries(v).filter(([k]) => k.startsWith('e-')).map(([k, x]) => [k.slice(2), x])) };
};

// ----- Home: classes and learners -----
export async function basicEdView(el, _params, query) {
  const home = await api.get('/api/academic/basic-ed');
  const q = query.q || '';
  mount(el, html`
    ${pageHead('Basic education records', 'The laboratory high school: learners of Grades 7 to 12, their quarterly grades and the SF10. Learners are minors: only accounts given these records see them, and every SF10 opened is in the audit trail.',
      html`<a class="btn" href="#/basic-ed/setup">${icon('settings', 16)} Setup</a><button class="btn primary" id="add">${icon('plus', 16)} Add a learner</button>`)}
    <section class="card"><div class="card-head"><h2>${icon('table')} Classes</h2><span class="muted">${home.classes.length}</span></div>
      ${home.classes.length ? html`<div class="table-scroll"><table class="table compact clickable" id="classes"><thead><tr><th>School year</th><th>Grade and section</th><th class="num">Learners</th><th>Finalized</th></tr></thead>
        <tbody>${home.classes.map((c) => html`<tr data-href="${classHref(c)}"><td>${c.schoolYear}</td><td><strong>${gradeLabel(c.gradeLevel)} · ${c.section}</strong>${c.semester ? html`<small>${semesterLabel(c.semester)}</small>` : ''}</td><td class="num">${c.learners}</td><td>${c.final === c.learners ? badge('All', 'green') : `${c.final} of ${c.learners}`}</td></tr>`)}</tbody></table></div>
        <p class="hint">Choose a class to type one quarter's grades for all its learners.</p>`
      : html`<p class="muted">A class appears here once a learner has a record in its section and school year.</p>`}</section>
    <section class="card"><div class="card-head"><h2>${icon('users')} Learners</h2><span class="muted">${home.learners}</span></div>
      <div class="toolbar"><input type="search" id="q" aria-label="Search name or LRN" placeholder="Search name or LRN" value="${q}" /></div><div id="learners"></div></section>`);
  clickableRows(el);
  async function load(term) {
    const rows = await api.get(`/api/academic/basic-ed/learners?q=${encodeURIComponent(term)}`);
    mount(el.querySelector('#learners'), rows.length ? html`<div class="table-scroll"><table class="table clickable"><thead><tr><th>Learner</th><th>LRN</th><th>Sex</th><th>Latest record</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr data-href="#/basic-ed/learners/${r.id}"><td><strong>${r.name}</strong><small>Born ${fmtDate(r.birthDate)}</small></td><td>${r.lrn}</td><td>${r.sex}</td><td>${r.gradeLevel ? html`${gradeLabel(r.gradeLevel)} · ${r.section}<small>SY ${r.schoolYear}</small>` : html`<span class="muted">No record yet</span>`}</td></tr>`)}</tbody></table></div>`
      : html`<p class="muted">${term ? 'No learner matches.' : 'No learners yet. Choose Add a learner.'}</p>`);
  }
  let timer;
  el.querySelector('#q').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => load(e.target.value.trim()), 250); });
  el.querySelector('#add').addEventListener('click', () => modal({
    title: 'Add a learner', subtitle: 'As on the PSA birth certificate and the learner\'s earlier school record.', submitLabel: 'Add', wide: true, body: learnerFields(),
    async onSubmit(form) {
      const l = await api.post('/api/academic/basic-ed/learners', learnerBody(form));
      toast('Learner added.');
      location.hash = `#/basic-ed/learners/${l.id}`;
    },
  }));
  await load(q);
}

// ----- Setup: learning areas and the school's details on the SF10 -----
export async function basicEdSetupView(el) {
  const { settings: s } = await api.get('/api/academic/basic-ed');
  mount(el, html`
    ${pageHead('Basic education setup', 'The learning areas of Grades 7 to 10 and the school details printed on the SF10.', '', ['/basic-ed', 'Basic education'])}
    <form class="card" id="school"><div class="card-head"><h2>${icon('building')} School</h2></div>
      <div class="grid two">
        <label class="field"><span>Name of school (on the SF10)</span><input name="name" value="${s.school.name}" placeholder="Leave empty to use the school's name" /></label>
        <label class="field"><span>School ID</span><input name="schoolId" value="${s.school.schoolId}" /></label>
        <label class="field"><span>District</span><input name="district" value="${s.school.district}" /></label>
        <label class="field"><span>Division</span><input name="division" value="${s.school.division}" /></label>
        <label class="field"><span>Region</span><input name="region" value="${s.school.region}" /></label>
      </div><div class="actions end"><button class="btn primary" type="submit">Save</button></div></form>
    <form class="card" id="areas"><div class="card-head"><h2>${icon('layers')} Learning areas (Grades 7 to 10)</h2></div>
      <p class="muted small">One per line, in the order of the SF10. An area graded by its parts lists them after a colon: <code>MAPEH: Music, Arts, Physical Education, Health</code> (each quarter's grade is the average of its parts). A new record starts with these; records already opened keep theirs. Grades 11 and 12 list their subjects on each record.</p>
      <label class="field"><span>Learning areas</span><textarea name="areas" rows="10">${s.areas.map((a) => `${a.area}${a.components?.length ? `: ${a.components.join(', ')}` : ''}`).join('\n')}</textarea></label>
      <div class="actions end"><button class="btn primary" type="submit">Save</button></div></form>
    <section class="card"><h2>${icon('chart')} How grades are computed</h2>
      <p class="muted small">DepEd Order No. 8, s. 2015. A quarterly grade is a whole number from 60 to 100. The final grade of a learning area is the average of its quarterly grades, and the general average is the average of the final grades; both are rounded to whole numbers. 75 passes. Grades 7 to 10: one or two learning areas below 75 mean remedial classes in them; three or more, the learner is retained. Grades 11 and 12 are by semester, with two quarters each.</p>
      <table class="table compact"><thead><tr><th>Descriptor</th><th>Grade</th></tr></thead><tbody>${[['Outstanding', '90–100'], ['Very Satisfactory', '85–89'], ['Satisfactory', '80–84'], ['Fairly Satisfactory', '75–79'], ['Did Not Meet Expectations', 'Below 75']].map(([d, g]) => html`<tr><td>${d}</td><td>${g}</td></tr>`)}</tbody></table></section>`);
  const forms = trackForms(el); // unsaved work: leaving the page asks first
  const save = async (body, form) => {
    try {
      await api.put('/api/academic/basic-ed/settings', body);
      forms.saved(form);
      toast('Saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  el.querySelector('#school').addEventListener('submit', (e) => { e.preventDefault(); save({ school: formData(e.target) }, e.target); });
  el.querySelector('#areas').addEventListener('submit', (e) => {
    e.preventDefault();
    save({ areas: formData(e.target).areas.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
      const [area, parts] = line.split(':');
      return { area: area.trim(), components: (parts || '').split(',').map((x) => x.trim()).filter(Boolean) };
    }) }, e.target);
  });
}

// ----- One learner: details, each school year's grades, the SF10 -----
const cell = (name, v, dis, label) => html`<input class="q-in" name="${name}" value="${v ?? ''}" inputmode="numeric" maxlength="3" ${dis ? 'disabled' : ''} aria-label="${label}" />`;
function gradesTable(r, editable) {
  const sum = r.summary;
  const senior = isSeniorHigh(r.gradeLevel);
  const qs = Array.from({ length: sum.quarters }, (_, i) => i);
  const qLabel = (i) => (senior && r.semester === 2 ? i + 3 : i + 1);
  return html`<div class="table-scroll"><table class="table compact no-stack be-grades" data-record="${r.id}">
    <thead><tr>${senior ? html`<th>Type</th>` : ''}<th>${senior ? 'Subject' : 'Learning area'}</th>${qs.map((i) => html`<th class="num">Q${qLabel(i)}</th>`)}<th class="num">Final</th><th>Remarks</th><th class="num">Remedial</th>${editable ? html`<th></th>` : ''}</tr></thead>
    <tbody>${r.rows.map((row, k) => {
      const res = sum.rows[k];
      const parts = row.components || [];
      return html`<tr data-row="${k}">
        ${senior ? html`<td><select name="type-${k}" ${editable ? '' : 'disabled'} aria-label="Type">${SHS_TYPES.map((t) => option(t, t, t === row.type))}</select></td>` : ''}
        <td>${editable ? html`<input name="area-${k}" value="${row.area}" aria-label="Learning area" />` : html`<strong>${row.area}</strong>`}</td>
        ${qs.map((i) => html`<td class="num">${parts.length ? html`<strong>${res.q[i] ?? ''}</strong>` : cell(`q-${k}-${i}`, row.q[i], !editable, `${row.area}, quarter ${qLabel(i)}`)}</td>`)}
        <td class="num"><strong>${res.final ?? ''}</strong></td><td>${res.final == null ? '' : html`${res.remark}<small>${res.descriptor}</small>`}</td>
        <td class="num">${res.final != null && res.final < 75 ? html`${cell(`rem-${k}`, row.remedial, !editable, `${row.area}, remedial class mark`)}${res.recomputed != null ? html`<small>Recomputed ${res.recomputed}</small>` : ''}` : ''}</td>
        ${editable ? html`<td><button type="button" class="icon-btn danger" data-del-row="${k}" aria-label="Remove ${row.area}">${icon('x', 16)}</button></td>` : ''}</tr>
        ${parts.map((c, j) => html`<tr class="be-part" data-row="${k}">${senior ? html`<td></td>` : ''}<td class="muted">&nbsp;&nbsp;${c.area}</td>${qs.map((i) => html`<td class="num">${cell(`c-${k}-${j}-${i}`, c.q[i], !editable, `${c.area}, quarter ${qLabel(i)}`)}</td>`)}<td class="num muted">${res.components[j]?.final ?? ''}</td><td></td><td></td>${editable ? html`<td></td>` : ''}</tr>`)}`;
    })}</tbody>
    <tfoot><tr><td colspan="${(senior ? 2 : 1) + sum.quarters}"><strong>General average${senior ? ' for the semester' : ''}</strong></td><td class="num"><strong>${sum.generalAverage ?? '—'}</strong></td><td colspan="${editable ? 3 : 2}">${sum.generalAverage != null ? html`${sum.descriptor} · ` : ''}${badge(sum.statusLabel, STATUS_KIND[sum.status])}</td></tr></tfoot>
  </table></div>`;
}
// A correction of a finalized record that waits for a second person: what would change, and who decides.
function correctionNotice(r) {
  const c = r.correction;
  if (!c) return '';
  const line = (x) => [(x.q || []).map((g) => g ?? '–').join(', '), ...(x.components || []).map((p) => `${p.area} ${(p.q || []).map((g) => g ?? '–').join(', ')}`), x.remedial != null ? `remedial ${x.remedial}` : ''].filter(Boolean).join(' · ');
  const changes = [];
  for (const [k, label] of [['section', 'Section'], ['adviser', 'Adviser'], ['school', 'School'], ['trackStrand', 'Track and strand']]) if (c.head && (c.head[k] ?? '') !== (r[k] ?? '')) changes.push(`${label}: ${r[k] || '(empty)'} → ${c.head[k] || '(empty)'}`);
  for (const x of c.rows || []) {
    const old = r.rows.find((y) => y.area === x.area);
    if (!old) changes.push(`${x.area}: added (${line(x)})`);
    else if (line(old) !== line(x)) changes.push(`${x.area}: ${line(old)} → ${line(x)}`);
  }
  for (const y of c.rows ? r.rows : []) if (!c.rows.some((x) => x.area === y.area)) changes.push(`${y.area}: removed`);
  const mine = c.requestedById === ctx.user?.id;
  const admin = ctx.user?.role === 'admin';
  return html`<div class="notice info" data-correction="${r.id}">${icon('clock')}<div><p><strong>A correction is waiting for a second person.</strong> Asked by ${c.requestedBy}, ${new Date(c.at).toLocaleString('en-PH')}: ${c.reason}. Until it is approved the record and the SF10 stay as finalized.</p>
    ${changes.length ? html`<ul class="hint" style="margin:6px 0 0;padding-left:18px">${changes.map((t) => html`<li>${t}</li>`)}</ul>` : ''}
    <p class="actions" style="margin-top:8px">${mine ? html`<span class="muted small">Someone else who keeps basic education records approves it.</span><button type="button" class="btn sm" data-decide="withdraw">Withdraw</button>`
      : admin ? html`<span class="muted small">An administrator's account holds every permission, so it cannot be the second person.</span>`
        : html`<button type="button" class="btn sm" data-decide="reject">Reject</button><button type="button" class="btn sm primary" data-decide="approve">${icon('check', 14)} Approve the correction</button>`}</p></div></div>`;
}

// The rows of a record's table as typed.
function readRows(form, r) {
  const v = formData(form);
  const n = quartersOf(r.gradeLevel);
  const qs = Array.from({ length: n }, (_, i) => i);
  return r.rows.map((row, k) => ({
    area: v[`area-${k}`] ?? row.area, type: v[`type-${k}`] || row.type,
    q: qs.map((i) => v[`q-${k}-${i}`] ?? row.q[i] ?? ''),
    components: (row.components || []).map((c, j) => ({ area: c.area, q: qs.map((i) => v[`c-${k}-${j}-${i}`] ?? '') })),
    remedial: v[`rem-${k}`] ?? row.remedial ?? '',
  }));
}

export async function basicEdLearnerView(el, params) {
  const l = await api.get(`/api/academic/basic-ed/learners/${params.id}`);
  const reload = () => basicEdLearnerView(el, params);
  const e = l.eligibility || {};
  const hasJhs = l.records.some((r) => !isSeniorHigh(r.gradeLevel));
  const hasShs = l.records.some((r) => isSeniorHigh(r.gradeLevel));
  const correcting = new Set(basicEdLearnerView.correcting?.[l.id] || []);
  mount(el, html`
    ${pageHead(l.name, `LRN ${l.lrn} · ${l.sex} · born ${longDate(l.birthDate)}`,
      html`${hasJhs || !hasShs ? html`<a class="btn" href="#/basic-ed/learners/${l.id}/sf10">${icon('file', 16)} SF10 (Junior high)</a>` : ''}${hasShs ? html`<a class="btn" href="#/basic-ed/learners/${l.id}/sf10?form=shs">${icon('file', 16)} SF10 (Senior high)</a>` : ''}<button class="btn" id="edit">${icon('edit', 16)} Edit details</button><button class="btn primary" id="add-year">${icon('plus', 16)} Add a school year</button>`, ['/basic-ed', 'Basic education'])}
    <section class="card"><div class="card-head"><h2>${icon('inbox')} Eligibility for enrolment</h2></div>
      <p>${ELIGIBILITY.find(([k]) => k === e.kind)?.[1] || ''}${e.school ? ` · ${e.school}${e.schoolId ? ` (school ID ${e.schoolId})` : ''}` : ''}${e.generalAverage != null ? ` · general average ${e.generalAverage}` : ''}${e.date ? ` · ${longDate(e.date)}` : ''}${e.other ? ` · ${e.other}` : ''}</p></section>
    ${l.records.length ? l.records.map((r) => {
      const editable = r.status !== 'final' || correcting.has(r.id);
      return html`<form class="card be-record" data-id="${r.id}">
        <div class="card-head"><h2>${r.label}</h2><span>${r.status === 'final' ? badge('Finalized', 'green') : badge('Open', 'blue')}</span></div>
        <div class="grid three">
          <label class="field"><span>Section</span><input name="section" value="${r.section}" ${editable ? '' : 'disabled'} /></label>
          <label class="field"><span>Adviser</span><input name="adviser" value="${r.adviser}" ${editable ? '' : 'disabled'} /></label>
          ${isSeniorHigh(r.gradeLevel) ? html`<label class="field"><span>Track and strand</span><input name="trackStrand" value="${r.trackStrand}" ${editable ? '' : 'disabled'} /></label>` : html`<label class="field"><span>School</span><input name="school" value="${r.school}" ${editable ? '' : 'disabled'} /></label>`}
        </div>
        ${correctionNotice(r)}
        ${gradesTable(r, editable)}
        ${r.status === 'final' && correcting.has(r.id) ? html`<label class="field"><span>Reason for the correction</span><input name="reason" required placeholder="e.g. The fourth quarter was encoded wrong" /><span class="hint">Kept on the record with the grades as they were. A second person who keeps these records approves the correction before anything changes.</span></label>` : ''}
        <div class="actions">
          ${editable ? html`<button type="button" class="btn sm" data-add-row="${r.id}">${icon('plus', 14)} Add a ${isSeniorHigh(r.gradeLevel) ? 'subject' : 'learning area'}</button>` : ''}
          <span class="spacer"></span>
          ${r.status === 'final' && !correcting.has(r.id) ? html`<span class="muted small">Finalized by ${r.finalizedBy}${r.history.length ? ` · corrected ${r.history.length}×` : ''}</span>${r.correction ? '' : html`<button type="button" class="btn sm" data-correct="${r.id}">Correct</button>`}` : ''}
          ${editable ? html`<button class="btn primary" type="submit">Save</button>` : ''}
          ${r.status !== 'final' ? html`<button type="button" class="btn" data-finalize="${r.id}">Finalize</button>` : ''}
        </div></form>`;
    }) : html`<div class="card empty">${icon('clipboard', 40)}<h2>No school year yet</h2><p>Choose <strong>Add a school year</strong> to open the learner's record for a grade level, then type the quarterly grades.</p></div>`}
    <section class="card"><div class="card-head"><h2>${icon('clock')} History</h2></div><p class="muted small">Every change to this learner's records, and every time the SF10 was opened.</p>
      ${l.history.length ? html`<div class="list">${l.history.map((a) => html`<div class="list-item"><span class="item-ic">${icon('edit', 16)}</span><span class="grow"><strong>${a.action}</strong><small>${a.by} · ${new Date(a.at).toLocaleString('en-PH')}</small></span></div>`)}</div>` : html`<p class="muted">Nothing yet.</p>`}</section>`);

  const setCorrecting = (id, on) => {
    basicEdLearnerView.correcting = { [l.id]: on ? [...correcting, id] : [...correcting].filter((x) => x !== id) };
    reload();
  };
  el.querySelector('#edit').addEventListener('click', () => modal({
    title: 'Edit the learner\'s details', submitLabel: 'Save', wide: true, body: learnerFields(l),
    async onSubmit(form) {
      await api.put(`/api/academic/basic-ed/learners/${l.id}`, learnerBody(form));
      toast('Saved.');
      reload();
    },
  }));
  el.querySelector('#add-year').addEventListener('click', () => {
    const last = l.records.at(-1);
    const next = last ? Math.min(12, last.gradeLevel + (isSeniorHigh(last.gradeLevel) && last.semester === 1 ? 0 : 1)) : 7;
    const { form } = modal({
      title: 'Add a school year', submitLabel: 'Open the record',
      body: html`<div class="grid two">
        <label class="field"><span>Grade level</span><select name="gradeLevel">${GRADE_LEVELS.map((g) => option(String(g), gradeLabel(g), g === next))}</select></label>
        <label class="field"><span>School year</span><input name="schoolYear" value="${thisSchoolYear()}" placeholder="2025-2026" required /></label>
        <label class="field" id="sem"><span>Semester (Grades 11 and 12)</span><select name="semester">${option('1', 'First Semester', !(last && isSeniorHigh(last.gradeLevel) && last.semester === 1))}${option('2', 'Second Semester', Boolean(last && isSeniorHigh(last.gradeLevel) && last.semester === 1))}</select></label>
        <label class="field"><span>Section</span><input name="section" value="${last && next === last.gradeLevel ? last.section : ''}" required /></label>
        <label class="field"><span>Adviser</span><input name="adviser" /></label>
        <label class="field" id="strand"><span>Track and strand</span><input name="trackStrand" value="${last?.trackStrand || ''}" placeholder="e.g. Academic / STEM" /></label>
      </div><p class="hint">Grades 7 to 10 start with the learning areas of Setup. For Grades 11 and 12, add the semester's subjects on the record.</p>`,
      async onSubmit(f) {
        await api.post(`/api/academic/basic-ed/learners/${l.id}/records`, formData(f));
        toast('Record opened.');
        reload();
      },
    });
    const show = () => {
      const senior = isSeniorHigh(form.gradeLevel.value);
      form.querySelector('#sem').hidden = !senior;
      form.querySelector('#strand').hidden = !senior;
    };
    form.gradeLevel.addEventListener('change', show);
    show();
  });
  trackForms(el); // typed grades are not lost by a stray click on the sidebar (the page redraws after a save)
  el.querySelectorAll('form.be-record').forEach((form) => {
    const r = l.records.find((x) => x.id === form.dataset.id);
    const put = (rows, extra = {}) => api.put(`/api/academic/basic-ed/records/${r.id}`, { ...Object.fromEntries(['section', 'adviser', 'school', 'trackStrand'].filter((k) => form[k]).map((k) => [k, form[k].value])), rows, reason: form.reason?.value || '', ...extra });
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await put(readRows(form, r));
        toast(correcting.has(r.id) ? 'The correction waits for a second person. Nothing has changed yet.' : 'Saved.');
        if (correcting.has(r.id)) setCorrecting(r.id, false);
        else reload();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    form.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      try {
        if (b.dataset.addRow) {
          await put([...readRows(form, r), { area: isSeniorHigh(r.gradeLevel) ? `Subject ${r.rows.length + 1}` : `Learning area ${r.rows.length + 1}`, type: 'Core', q: [] }]);
          reload();
        }
        if (b.dataset.delRow) {
          await put(readRows(form, r).filter((_, k) => k !== Number(b.dataset.delRow)));
          reload();
        }
        if (b.dataset.correct) setCorrecting(r.id, true);
        if (b.dataset.decide) {
          const decision = b.dataset.decide;
          const send = async (note = '') => {
            await api.post(`/api/academic/basic-ed/records/${r.id}/correction/${decision}`, { note });
            toast(decision === 'approve' ? 'Correction approved: the record is changed.' : decision === 'reject' ? 'Correction rejected: the record stays as finalized.' : 'Correction withdrawn.');
            reload();
          };
          if (decision === 'reject') modal({ title: 'Reject the correction', body: html`<label class="field"><span>Why it is rejected</span><input name="note" required minlength="5" maxlength="300" /></label>`, submitLabel: 'Reject', onSubmit: (f) => send(f.querySelector('[name=note]').value) });
          else await send();
        }
        if (b.dataset.finalize) {
          await put(readRows(form, r));
          const done = await api.post(`/api/academic/basic-ed/records/${r.id}/finalize`);
          toast(`Finalized: general average ${done.summary.generalAverage} (${done.summary.statusLabel}).`);
          reload();
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// ----- A class: one quarter's grades for every learner of a section -----
export async function basicEdClassView(el, _params, query) {
  const qs = new URLSearchParams({ schoolYear: query.schoolYear || '', gradeLevel: query.gradeLevel || '', section: query.section || '', ...(query.semester ? { semester: query.semester } : {}) });
  const c = await api.get(`/api/academic/basic-ed/classes?${qs}`);
  const quarter = Math.min(c.quarters, Math.max(1, Number(query.quarter) || 1));
  const qi = quarter - 1;
  const qName = (n) => (c.semester === 2 ? n + 2 : n);
  // One column for each learning area; an area graded by its parts (MAPEH) has one for each part.
  const cols = c.areas.flatMap((a) => (a.components.length ? a.components.map((p) => ({ key: `${a.area} / ${p}`, label: p, group: a.area })) : [{ key: a.area, label: a.area }]));
  const valueOf = (r, col) => {
    const [area, part] = col.key.split(' / ');
    const row = r.rows.find((x) => x.area === area);
    return (part ? row?.components?.find((p) => p.area === part)?.q[qi] : row?.q[qi]) ?? '';
  };
  const has = (r, col) => {
    const [area, part] = col.key.split(' / ');
    const row = r.rows.find((x) => x.area === area);
    return Boolean(part ? row?.components?.some((p) => p.area === part) : row && !row.components?.length);
  };
  mount(el, html`
    ${pageHead(`${gradeLabel(c.gradeLevel)} · ${c.section}`, `SY ${c.schoolYear}${c.semester ? ` · ${semesterLabel(c.semester)}` : ''} · ${c.rows.length} learner${c.rows.length === 1 ? '' : 's'}`, '', ['/basic-ed', 'Basic education'])}
    <nav class="tabs">${Array.from({ length: c.quarters }, (_, i) => i + 1).map((n) => html`<a href="${classHref(c, n)}" class="${n === quarter ? 'active' : ''}">Quarter ${qName(n)}</a>`)}</nav>
    ${c.rows.length ? html`<form class="card" id="grid">
      <p class="muted small">Type each learner's grade for quarter ${qName(quarter)}: a whole number from 60 to 100. Leave a cell empty if there is no grade yet. A finalized learner is corrected on their own record.</p>
      <div class="table-scroll"><table class="table compact no-stack be-class"><thead><tr><th>Learner</th>${cols.map((col) => html`<th class="num" title="${col.group ? `${col.group}: ` : ''}${col.label}">${col.label}${col.group ? html`<small>${col.group}</small>` : ''}</th>`)}<th class="num">Gen. ave.</th></tr></thead>
        <tbody>${c.rows.map((r, i) => html`<tr><td><a href="#/basic-ed/learners/${r.learner.id}">${r.learner.name}</a><small>${r.learner.lrn}${r.status === 'final' ? ' · finalized' : ''}</small></td>
          ${cols.map((col, j) => html`<td class="num">${has(r, col) ? html`<input class="q-in" name="g-${i}-${j}" value="${valueOf(r, col)}" inputmode="numeric" maxlength="3" ${r.status === 'final' ? 'disabled' : ''} aria-label="${r.learner.name}: ${col.label}" />` : ''}</td>`)}
          <td class="num"><strong>${r.summary.generalAverage ?? '—'}</strong></td></tr>`)}</tbody></table></div>
      <div class="actions end"><button class="btn primary" type="submit">Save quarter ${qName(quarter)}</button></div></form>`
    : html`<div class="card empty"><h2>No learners in this class</h2><p>Add a school year with this section on a learner's record.</p></div>`}`);
  trackForms(el);
  el.querySelector('#grid')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = formData(e.target);
    const entries = c.rows.map((r, i) => ({ recordId: r.id, grades: Object.fromEntries(cols.map((col, j) => [col.key, v[`g-${i}-${j}`]]).filter(([, x]) => x !== undefined)) })).filter((x, i) => c.rows[i].status !== 'final' && Object.keys(x.grades).length);
    try {
      const out = await api.put('/api/academic/basic-ed/classes/grades', { quarter, entries });
      toast(`Saved ${out.saved} grade${out.saved === 1 ? '' : 's'}.`);
      basicEdClassView(el, _params, query);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----- SF10: the Learner's Permanent Academic Record, in DepEd's layout -----
const line = (label, value, cls = '') => html`<span class="sf-field ${cls}"><em>${label}</em><b>${value || ''}</b></span>`;
const box = (on) => (on ? '☑' : '☐');
function scholastic(r, senior) {
  const sum = summarize(r);
  const qs = Array.from({ length: sum.quarters }, (_, i) => i);
  const qLabel = (i) => (senior && r.semester === 2 ? i + 3 : i + 1);
  const remedial = sum.rows.filter((x) => x.remedial != null);
  return html`<section class="sf-record">
    <div class="sf-line">${line('School', r.school, 'grow')}${line('School ID', r.schoolId)}</div>
    ${senior ? html`<div class="sf-line">${line('Grade level', r.gradeLevel)}${line('SY', r.schoolYear)}${line('Sem', r.semester === 2 ? '2nd' : '1st')}</div><div class="sf-line">${line('Track/Strand', r.trackStrand, 'grow')}${line('Section', r.section)}</div>`
      : html`<div class="sf-line">${line('District', r.district)}${line('Division', r.division)}${line('Region', r.region)}</div><div class="sf-line">${line('Classified as Grade', r.gradeLevel)}${line('Section', r.section)}${line('School Year', r.schoolYear)}</div><div class="sf-line">${line('Name of Adviser/Teacher', r.adviser, 'grow')}${line('Signature', '')}</div>`}
    <table class="sf-table"><thead>
      <tr>${senior ? html`<th rowspan="2">Core, Applied or Specialized</th>` : ''}<th rowspan="2">${senior ? 'Subjects' : 'Learning areas'}</th><th colspan="${sum.quarters}">${senior ? 'Quarter' : 'Quarterly rating'}</th><th rowspan="2">${senior ? 'Sem final grade' : 'Final rating'}</th><th rowspan="2">${senior ? 'Action taken' : 'Remarks'}</th></tr>
      <tr>${qs.map((i) => html`<th>${qLabel(i)}</th>`)}</tr></thead>
      <tbody>${sum.rows.map((x) => html`<tr>${senior ? html`<td>${x.type}</td>` : ''}<td class="l">${x.area}</td>${qs.map((i) => html`<td>${x.q[i] ?? ''}</td>`)}<td><b>${x.final ?? ''}</b></td><td>${x.final == null ? '' : x.final >= 75 ? 'Passed' : 'Failed'}</td></tr>
        ${x.components.map((p) => html`<tr class="part">${senior ? html`<td></td>` : ''}<td class="l">&nbsp;&nbsp;&nbsp;${p.area}</td>${qs.map((i) => html`<td>${p.q[i] ?? ''}</td>`)}<td>${p.final ?? ''}</td><td></td></tr>`)}`)}
        ${!sum.rows.length ? html`<tr><td colspan="${(senior ? 4 : 3) + sum.quarters}">&nbsp;</td></tr>` : ''}</tbody>
      <tfoot><tr><td colspan="${(senior ? 2 : 1) + sum.quarters}" class="l"><b>General Average${senior ? ' for the Semester' : ''}</b></td><td><b>${sum.generalAverage ?? ''}</b></td><td>${sum.generalAverage == null ? '' : sum.status === 'promoted' ? 'Promoted' : sum.statusLabel}</td></tr></tfoot></table>
    <table class="sf-table sf-remedial"><thead><tr><th class="l">Remedial classes</th><th>Final rating</th><th>Remedial class mark</th><th>Recomputed final grade</th><th>Remarks</th></tr></thead>
      <tbody>${remedial.length ? remedial.map((x) => html`<tr><td class="l">${x.area}</td><td>${x.final}</td><td>${x.remedial}</td><td>${x.recomputed}</td><td>${x.passed ? 'Passed' : 'Failed'}</td></tr>`) : html`<tr><td class="l">&nbsp;</td><td></td><td></td><td></td><td></td></tr>`}</tbody></table>
    ${senior ? html`<div class="sf-line sf-signs">${line('Prepared by (adviser)', r.adviser, 'grow')}${line('Certified true and correct', '', 'grow')}${line('Date checked', '')}</div>` : ''}
    ${r.status !== 'final' ? html`<p class="sf-note">Not finalized: grades as entered so far.</p>` : ''}
  </section>`;
}

export async function basicEdSf10View(el, params, query) {
  const senior = query.form === 'shs';
  const d = await api.get(`/api/academic/basic-ed/learners/${params.id}/sf10${senior ? '?form=shs' : ''}`);
  const l = d.learner;
  const e = l.eligibility || {};
  const last = d.records.at(-1);
  mount(el, html`
    <div class="no-print">${pageHead(`${d.form} · ${l.name}`, 'Opening this record is kept in the audit trail.', html`<button class="btn primary" id="print">${icon('file', 16)} Print</button>`, [[`/basic-ed`, 'Basic education'], [`/basic-ed/learners/${l.id}`, l.name]])}
      ${d.other ? html`<p class="muted small">This learner also has a ${senior ? 'junior' : 'senior'} high school record: <a href="#/basic-ed/learners/${l.id}/sf10${senior ? '' : '?form=shs'}">open the ${senior ? 'SF10-JHS' : 'SF10-SHS'}</a>.</p>` : ''}</div>
    <article class="document sf10">
      <header class="sf-head"><span class="sf-code">${d.form}</span>
        <div><span>Republic of the Philippines</span><span>Department of Education</span><strong>${d.title}</strong><span>(Formerly Form 137)</span></div></header>
      <h2 class="sf-band">Learner's information</h2>
      <div class="sf-line">${line('Last name', l.lastName, 'grow')}${line('First name', l.firstName, 'grow')}${line('Name ext. (Jr., I, II)', l.extension)}${line('Middle name', l.middleName, 'grow')}</div>
      <div class="sf-line">${line('Learner Reference Number (LRN)', l.lrn, 'grow')}${line('Birthdate (mm/dd/yyyy)', l.birthDate ? `${l.birthDate.slice(5, 7)}/${l.birthDate.slice(8, 10)}/${l.birthDate.slice(0, 4)}` : '')}${line('Sex', l.sex)}</div>
      <h2 class="sf-band">Eligibility for ${senior ? 'SHS' : 'JHS'} enrolment</h2>
      <div class="sf-line"><span class="sf-check">${box(e.kind === (senior ? 'jhs' : 'elementary'))} ${senior ? 'Junior High School Completer' : 'Elementary School Completer'}</span>${line('General average', e.kind === (senior ? 'jhs' : 'elementary') ? e.generalAverage : '')}${line(senior ? 'Date of completion' : 'Citation (if any)', senior && e.date ? longDate(e.date) : '')}</div>
      <div class="sf-line">${line(`Name of ${senior ? 'school' : 'elementary school'}`, e.school, 'grow')}${line('School ID', e.schoolId)}${line('Address of school', e.schoolAddress, 'grow')}</div>
      <div class="sf-line"><em>Other credential presented:</em> <span class="sf-check">${box(e.kind === 'pept')} PEPT Passer</span><span class="sf-check">${box(e.kind === 'als')} ALS A&amp;E Passer</span><span class="sf-check">${box(e.kind === 'other')} Others</span>${line('Rating', ['pept', 'als', 'other'].includes(e.kind) ? e.generalAverage : '')}${line('Specify', e.other, 'grow')}</div>
      <div class="sf-line">${line('Date of examination/assessment (mm/dd/yyyy)', ['pept', 'als', 'other'].includes(e.kind) && e.date ? `${e.date.slice(5, 7)}/${e.date.slice(8, 10)}/${e.date.slice(0, 4)}` : '')}${line('Name and address of testing center', '', 'grow')}</div>
      <h2 class="sf-band">Scholastic record</h2>
      ${d.records.length ? html`<div class="sf-records">${d.records.map((r) => scholastic(r, senior))}</div>` : html`<p class="sf-note">No ${senior ? 'senior' : 'junior'} high school record on file.</p>`}
      <h2 class="sf-band">Certification</h2>
      <p class="sf-cert">I CERTIFY that this is a true record of <b>${l.firstName} ${l.middleName ? `${l.middleName} ` : ''}${l.lastName}${l.extension ? ` ${l.extension}` : ''}</b> with LRN <b>${l.lrn}</b>${senior ? '' : html` and that he/she is eligible for admission to Grade <b class="blank"></b>`}.</p>
      <div class="sf-line">${line('Name of school', d.school.name, 'grow')}${line('School ID', d.school.schoolId)}${line('Last school year attended', last?.schoolYear || '')}</div>
      <div class="sf-line sf-signs">${line('Date', '')}${line('Signature of Principal/School Head over printed name', '', 'grow')}<span class="sf-seal">(Affix school seal here)</span></div>
      <p class="sf-note">Grades follow DepEd Order No. 8, s. 2015: ${[90, 85, 80, 75, 74].map((g) => `${descriptor(g)} ${g === 90 ? '90–100' : g === 74 ? 'below 75' : `${g}–${g + 4}`}`).join('; ')}. May be reproduced for a school's request only; not valid without the school head's signature and the school seal.</p>
    </article>`);
  el.querySelector('#print').addEventListener('click', () => window.print());
}

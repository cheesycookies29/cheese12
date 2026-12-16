// People → Learning & development (server/hris-ld.js; shared/ld.js; HRIS requests PL-054 and PL-055):
// trainings, training applications (approve, return, disapprove; attendance and completion), employees'
// IDPs, training records with the hours report, and the module's setting (Training needs an IDP item).
// Permission hris.ld; everything is for the campus HR is looking at.
import { api } from '../../api.js';
import { pageHead, badgesChanged } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, fmtDate, money, badge, toast, modal, confirmDialog, option, formData, today } from '../../ui.js';
import { clickableRows } from '../state.js';
import { prepareUpload, viewAttachment, ACCEPT } from '../attachments.js';
import {
  TRAINING_TYPES, TRAINING_MODES, TRAINING_STATUSES, IDP_STATUSES, APPLICATION_STATUSES, REPORT_COLUMNS, reportCell, trainingStatusLabel, roundHours, maxHoursFor,
} from '/shared/ld.js';

const BACK = ['/ld', 'Learning & development'];
const TABS = [
  ['trainings', 'Trainings'],
  ['applications', 'Applications'],
  ['idps', 'IDPs'],
  ['records', 'Records and report'],
  ['settings', 'Settings'],
];
const TRAINING_KIND = { open: 'green', closed: 'amber', done: 'blue', cancelled: 'gray' };
const APP_KIND = { pending: 'amber', returned: 'blue', approved: 'green', disapproved: 'gray', cancelled: 'gray', attended: 'green', 'not-attended': 'red', completed: 'blue' };
const IDP_KIND = { draft: 'gray', submitted: 'amber', approved: 'green', returned: 'blue' };
export const trainingBadge = (x) => badge(trainingStatusLabel(x.status), TRAINING_KIND[x.status]);
export const appBadge = (a) => badge(a.statusLabel, APP_KIND[a.status]);
export const idpBadge = (i) => badge(i.statusLabel, IDP_KIND[i.status]);
export const range = (a, b) => (!b || a === b ? fmtDate(a) : `${fmtDate(a, { month: 'short', day: 'numeric' })} – ${fmtDate(b)}`);
export const hoursText = (h) => `${h} hour${Number(h) === 1 ? '' : 's'}`;
const when = (iso) => (iso ? fmtDate(String(iso).slice(0, 10)) : '');
const thisYear = () => Number(today().slice(0, 4));
const yearOptions = (selected, extra = []) => [...new Set([thisYear() + 1, thisYear(), thisYear() - 1, thisYear() - 2, ...extra])].sort((a, b) => b - a).map((y) => option(y, y, Number(selected) === y));

export async function ldView(el, _params, query) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : 'trainings';
  const sum = await api.get('/api/hris/ld/summary').catch(() => ({}));
  const count = { applications: sum.applications, idps: sum.idps, records: sum.records };
  mount(el, html`
    ${pageHead('Learning & development', 'Trainings, employees\' IDPs and training applications at this campus, attendance and completion, and the training records with the hours per employee.', tab === 'trainings' ? html`<button class="btn primary" id="new-training">${icon('plus', 16)} Record a training</button>` : '')}
    <nav class="tabs">${TABS.map(([k, label]) => html`<a href="#/ld?tab=${k}" class="${k === tab ? 'active' : ''}">${label}${count[k] ? html` <span class="badge amber">${count[k]}</span>` : ''}</a>`)}</nav>
    <div id="tab-body"></div>`);
  const body = el.querySelector('#tab-body');
  el.querySelector('#new-training')?.addEventListener('click', () => trainingForm(null, () => ldView(el, _params, query)));
  if (tab === 'applications') return applicationsTab(body, query);
  if (tab === 'idps') return idpsTab(body, query);
  if (tab === 'records') return recordsTab(body, query);
  if (tab === 'settings') return settingsTab(body);
  return trainingsTab(body, query);
}

// ---------- Trainings ----------

async function trainingsTab(el, query) {
  const res = await api.get('/api/hris/ld/trainings');
  const all = res.trainings;
  const f = { q: query.q || '', status: query.status || '', year: query.year || '' };
  const years = [...new Set(all.map((x) => x.year))].sort((a, b) => b - a);
  function render() {
    const q = f.q.trim().toLowerCase();
    const list = all.filter((x) => (!f.status || x.status === f.status) && (!f.year || x.year === Number(f.year)) && (!q || `${x.title} ${x.provider} ${x.type} ${x.venue}`.toLowerCase().includes(q)));
    mount(el.querySelector('#tr-stats'), html`
      <div class="card"><small>Open for applications</small><strong>${all.filter((x) => x.status === 'open').length}</strong></div>
      <div class="card"><small>Coming up</small><strong>${all.filter((x) => x.startDate >= res.today && !['cancelled', 'done'].includes(x.status)).length}</strong></div>
      <div class="card"><small>Applications waiting</small><strong>${all.reduce((n, x) => n + x.pending, 0)}</strong></div>
      <div class="card accent"><small>Places taken</small><strong>${all.reduce((n, x) => n + x.taken, 0)}</strong><span class="muted small">Approved, attended and completed</span></div>`);
    mount(el.querySelector('#tr-table'), list.length
      ? html`<table class="table clickable">
          <thead><tr><th>Training</th><th>Dates and hours</th><th>Mode and venue</th><th class="num">Slots</th><th>Status</th></tr></thead>
          <tbody>${list.map((x) => html`<tr data-href="#/ld/trainings/${x.id}" class="${x.status === 'cancelled' ? 'muted-row' : ''}">
            <td><strong>${x.title}</strong><small class="block muted">${x.type} · ${x.provider}</small></td>
            <td>${range(x.startDate, x.endDate)}<small class="block muted">${hoursText(x.hours)}${x.cost ? ` · ${money(x.cost)} each` : ''}</small></td>
            <td>${x.modeLabel}${x.venue ? html`<small class="block muted">${x.venue}</small>` : ''}</td>
            <td class="num">${x.taken} of ${x.slots}${x.pending ? html`<small class="block muted">${x.pending} waiting</small>` : ''}</td>
            <td>${trainingBadge(x)}</td>
          </tr>`)}</tbody>
        </table>`
      : html`<p class="muted" style="margin:12px 0">No trainings match.</p>`);
  }
  mount(el, html`
    <div class="stats" id="tr-stats"></div>
    ${all.length ? html`<section class="card">
      <div class="toolbar">
        <input type="search" id="q" placeholder="Search title, provider, type…" value="${f.q}" aria-label="Search" />
        <select id="status" aria-label="Status"><option value="">All statuses</option>${TRAINING_STATUSES.map(([k, l]) => option(k, l, f.status === k))}</select>
        <select id="year" aria-label="Year"><option value="">All years</option>${years.map((y) => option(y, y, Number(f.year) === y))}</select>
      </div>
      <div id="tr-table" class="scroll-x"></div>
    </section>` : html`<div class="card empty">${icon('book', 40)}<h2>No trainings yet</h2><p>Record each training the school runs or sponsors at ${res.campusName}: its type, provider, dates, hours and slots. Open trainings appear under My development, where employees apply for them with the IDP item they serve.</p></div>`}`);
  if (!all.length) return mount(el.querySelector('#tr-stats'), '');
  for (const k of ['q', 'status', 'year']) {
    const input = el.querySelector(`#${k}`);
    input.addEventListener(k === 'q' ? 'input' : 'change', () => ((f[k] = input.value), render()));
  }
  clickableRows(el.querySelector('#tr-table'));
  render();
}

// Record or change a training.
export function trainingForm(x, done) {
  const v = x || { type: 'Technical', mode: 'in-person', status: 'open', slots: 20, cost: 0 };
  modal({
    title: x ? 'Edit training' : 'Record a training',
    subtitle: x ? '' : 'Open: employees at this campus may apply under My development. Closed: no more applications.',
    submitLabel: x ? 'Save' : 'Record',
    wide: true,
    body: html`<div class="grid two">
      <label class="field" style="grid-column:1/-1"><span>Title</span><input name="title" value="${v.title || ''}" maxlength="200" required /></label>
      <label class="field"><span>Type (as on the PDS)</span><select name="type">${TRAINING_TYPES.map((k) => option(k, k, v.type === k))}</select></label>
      <label class="field"><span>Conducted or sponsored by</span><input name="provider" value="${v.provider || ''}" maxlength="200" required /></label>
      <label class="field"><span>Mode</span><select name="mode">${TRAINING_MODES.map(([k, l]) => option(k, l, v.mode === k))}</select></label>
      <label class="field"><span>Venue (or platform)</span><input name="venue" value="${v.venue || ''}" maxlength="200" /></label>
      <label class="field"><span>Start date</span><input type="date" name="startDate" value="${v.startDate || ''}" required /></label>
      <label class="field"><span>End date</span><input type="date" name="endDate" value="${v.endDate || ''}" required /></label>
      <label class="field"><span>Hours</span><input type="number" name="hours" value="${v.hours ?? ''}" min="0.01" step="0.01" required /><span class="hint">The hours each participant gets when they complete it (HR can give others at completion). At most 24 a day, from the start date to the end date.</span></label>
      <label class="field"><span>Slots</span><input type="number" name="slots" value="${v.slots ?? ''}" min="1" step="1" required /><span class="hint">Places: approved, attended and completed participants never exceed it.</span></label>
      <label class="field"><span>Cost per participant (₱)</span><input type="number" name="cost" value="${v.cost ?? 0}" min="0" step="0.01" /></label>
      <label class="field"><span>Status</span><select name="status">${TRAINING_STATUSES.filter(([k]) => x || ['open', 'closed'].includes(k)).map(([k, l]) => option(k, l, v.status === k))}</select>${x && x.status !== 'cancelled' ? html`<span class="hint">Cancelled: the applications still open are cancelled with it, and the employees told.</span>` : ''}</label>
      <label class="field" style="grid-column:1/-1"><span>Description (optional)</span><textarea name="description" rows="2" maxlength="1000">${v.description || ''}</textarea></label>
    </div>`,
    async onSubmit(form) {
      const d = formData(form);
      const saved = x ? await api.put(`/api/hris/ld/trainings/${x.id}`, d) : await api.post('/api/hris/ld/trainings', d);
      toast(x ? 'Training saved.' : 'Training recorded.');
      done?.(saved);
    },
  });
}

// One training: its details and participants.
export async function ldTrainingView(el, { id }) {
  const x = await api.get(`/api/hris/ld/trainings/${id}`);
  const reload = () => ldTrainingView(el, { id });
  const info = (label, value) => html`<div class="info"><dt>${label}</dt><dd>${value || value === 0 ? value : html`<span class="muted">—</span>`}</dd></div>`;
  mount(el, html`
    ${pageHead(html`${x.title} ${trainingBadge(x)}`, `${x.type} · ${x.provider} · ${range(x.startDate, x.endDate)}`, html`
      <button class="btn" id="edit">${icon('edit', 16)} Edit</button>
      ${x.applications ? '' : html`<button class="btn danger ghost" id="remove">${icon('trash', 16)} Remove</button>`}`, [BACK])}
    <div class="stats">
      <div class="card"><small>Places taken</small><strong>${x.taken} of ${x.slots}</strong><span class="muted small">${x.free} free</span></div>
      <div class="card"><small>Waiting for a decision</small><strong>${x.pending}</strong></div>
      <div class="card"><small>Hours</small><strong>${x.hours}</strong></div>
      <div class="card"><small>Cost per participant</small><strong class="amount-stat">${money(x.cost)}</strong></div>
    </div>
    <section class="card">
      <dl class="info-grid">
        ${info('Dates', range(x.startDate, x.endDate))}${info('Mode', x.modeLabel)}${info('Venue', x.venue)}${info('Campus', x.campusName)}
        ${info('Recorded', `${x.createdByName || ''}${x.createdAt ? ` · ${when(x.createdAt)}` : ''}`)}${x.updatedByName ? info('Last changed', `${x.updatedByName} · ${when(x.updatedAt)}`) : ''}
      </dl>
      ${x.description ? html`<p style="margin-top:12px">${x.description}</p>` : ''}
    </section>
    <section class="card">
      <h2>${icon('users')} Applications and participants</h2>
      <div id="participants"></div>
    </section>`);
  mount(el.querySelector('#participants'), applicationsTable(x.participants, { training: false, today: x.today }));
  wireApplications(el.querySelector('#participants'), x.participants, reload);
  el.querySelector('#edit').addEventListener('click', () => trainingForm(x, reload));
  el.querySelector('#remove')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Remove ${x.title}? Nobody has applied for it.`, { confirmLabel: 'Remove' }))) return;
    await api.del(`/api/hris/ld/trainings/${id}`);
    toast('Training removed.');
    location.hash = '#/ld';
  });
}

// ---------- Applications (here and on a training's page) ----------

const idpCell = (a) => (a.idpItem
  ? html`${a.idpItem.competency}<small class="block muted">IDP ${a.idpItem.idpYear}${a.idpItem.idpStatus !== 'approved' ? ` · ${a.idpItem.idpStatusLabel.toLowerCase()}` : ''}</small>`
  : html`<span class="muted">No IDP item</span>`);

function applicationsTable(list, { training = true, today: day = today() } = {}) {
  if (!list.length) return html`<p class="muted" style="margin:12px 0">No applications.</p>`;
  return html`<div class="scroll-x"><table class="table">
    <thead><tr><th>Employee</th>${training ? html`<th>Training</th>` : ''}<th>IDP item</th><th>Reason</th><th>Status</th><th></th></tr></thead>
    <tbody>${list.map((a) => {
      const c = a.training || {};
      const started = c.startDate && c.startDate <= day;
      return html`<tr>
      <td><strong>${a.employeeName}</strong><small class="block muted">${a.no} · ${a.employeeNo}${a.department ? ` · ${a.department}` : ''}</small></td>
      ${training ? html`<td>${c.outside ? html`${badge('Outside', 'blue')} ${c.title}` : c.id ? html`<a href="#/ld/trainings/${c.id}">${c.title}</a>` : '—'}<small class="block muted">${c.startDate ? range(c.startDate, c.endDate) : ''}${c.hours ? ` · ${hoursText(c.hours)}` : ''}${c.outside ? ` · ${c.provider}${c.cost ? ` · ${money(c.cost)}` : ''}` : c.slots ? ` · ${c.taken} of ${c.slots} places` : ''}</small></td>` : ''}
      <td>${idpCell(a)}${a.idpProblem ? html`<small class="block warn-text">${a.idpProblem}</small>` : ''}</td>
      <td class="notes">${a.reason}</td>
      <td>${appBadge(a)}${a.decided?.byName && a.status !== 'pending' ? html`<small class="block muted">by ${a.decided.byName}${a.decisionNote ? html`: “${a.decisionNote}”` : ''}</small>` : ''}${a.completion ? html`<small class="block muted">${hoursText(a.completion.hours)}</small>` : ''}</td>
      <td class="row-actions">${a.status === 'pending'
        ? html`<button class="btn primary sm" data-act="approve" data-id="${a.id}">Approve</button> <button class="btn sm" data-act="return" data-id="${a.id}">Return</button> <button class="btn sm" data-act="disapprove" data-id="${a.id}">Disapprove</button>`
        : ['approved', 'attended', 'not-attended'].includes(a.status) && started
          ? html`${a.status !== 'attended' ? html`<button class="btn sm" data-act="attended" data-id="${a.id}">Attended</button> ` : ''}${a.status !== 'not-attended' ? html`<button class="btn sm" data-act="absent" data-id="${a.id}">Did not attend</button> ` : ''}${a.status !== 'not-attended' ? html`<button class="btn primary sm" data-act="complete" data-id="${a.id}">Complete</button>` : ''}`
          : a.status === 'completed' ? html`${a.certificate ? html`<button class="link" data-act="cert" data-id="${a.id}">${icon('paperclip', 14)} Certificate</button> ` : ''}<button class="btn sm" data-act="hours" data-id="${a.id}">Correct hours</button> <button class="link danger" data-act="undo" data-id="${a.id}">Undo completion</button>` : ''}</td>
    </tr>`;
    })}</tbody>
  </table></div>`;
}

function wireApplications(root, list, reload) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    const a = b && list.find((x) => x.id === b.dataset.id);
    if (!a) return;
    const act = b.dataset.act;
    const title = a.training?.title || 'the training';
    if (act === 'cert') return viewAttachment(`/api/hris/ld/records/${a.recordId}/certificate`, 'Certificate').catch((err) => toast(err.message, 'error'));
    if (act === 'attended' || act === 'absent') {
      try {
        await api.post(`/api/hris/ld/applications/${a.id}/attendance`, { attended: act === 'attended' });
        toast(act === 'attended' ? `${a.employeeName}: attended.` : `${a.employeeName}: did not attend.`);
        return reload();
      } catch (err) {
        return toast(err.message, 'error');
      }
    }
    const maxHours = a.training?.startDate ? maxHoursFor(a.training.startDate, a.training.endDate) : '';
    if (act === 'hours') {
      return modal({
        title: 'Correct the hours',
        subtitle: `${a.employeeName} · ${title} · ${a.no}`,
        submitLabel: 'Save hours',
        body: html`<label class="field"><span>Hours</span><input type="number" name="hours" value="${a.completion?.hours ?? ''}" min="0.01" step="0.01" max="${maxHours}" required /><span class="hint">Now ${hoursText(a.completion?.hours ?? 0)}.${maxHours ? ` At most ${maxHours} (24 a day of the training).` : ''}</span></label>
          <label class="field"><span>Reason (optional)</span><input name="note" maxlength="500" placeholder="e.g. They left after the first day" /></label>
          <p class="muted small">The hours change on the completion and on ${a.employeeName}'s training record. The change is kept in the application's history, and the employee is told.</p>`,
        async onSubmit(form) {
          const d = new FormData(form);
          await api.post(`/api/hris/ld/applications/${a.id}/hours`, { hours: d.get('hours'), note: d.get('note') });
          toast('Hours corrected.');
          reload();
        },
      });
    }
    if (act === 'undo') {
      const { form } = modal({
        title: 'Undo the completion',
        subtitle: `${a.employeeName} · ${title} · ${a.no}`,
        submitLabel: 'Undo completion',
        body: html`<p>For a completion entered by mistake. The application goes back to <strong>Attended</strong>, and the training record it wrote is removed${a.certificate ? ', with its certificate' : ''}${a.idpItem ? html`; the IDP item <strong>${a.idpItem.competency}</strong> is no longer Done` : ''}. The employee is told.</p>
          <label class="field"><span>Reason (optional)</span><input name="note" maxlength="500" /></label>`,
        async onSubmit(f) {
          await api.post(`/api/hris/ld/applications/${a.id}/undo-completion`, { note: new FormData(f).get('note') });
          toast('Completion undone: the application is back to Attended.');
          reload();
        },
      });
      form.querySelector('[type=submit]').classList.add('danger');
      return;
    }
    if (act === 'complete') {
      return modal({
        title: 'Complete the training',
        subtitle: `${a.employeeName} · ${title}`,
        submitLabel: 'Complete',
        body: html`<label class="field"><span>Hours</span><input type="number" name="hours" value="${a.training?.hours ?? ''}" min="0.01" step="0.01" max="${maxHours}" /><span class="hint">The training's hours unless you give others (e.g. they attended part of it).${maxHours ? ` At most ${maxHours} (24 a day of the training).` : ''}</span></label>
          <label class="field"><span>Certificate (optional)</span><input type="file" name="file" accept="${ACCEPT}" /><span class="hint">A PDF or a photo, up to 5 MB.</span></label>
          <p class="muted small">This writes a verified training record for ${a.employeeName}${a.idpItem ? html`, and marks the IDP item <strong>${a.idpItem.competency}</strong> Done` : ''}.</p>`,
        async onSubmit(form) {
          const file = form.querySelector('[name=file]').files[0];
          await api.post(`/api/hris/ld/applications/${a.id}/complete`, { hours: form.querySelector('[name=hours]').value, ...(file ? { certificate: await prepareUpload(file) } : {}) });
          toast('Completed: the hours are on the training record.');
          reload();
        },
      });
    }
    const { form } = modal({
      title: { approve: 'Approve application', return: 'Return application to the employee', disapprove: 'Disapprove application' }[act],
      submitLabel: { approve: 'Approve', return: 'Return with this note', disapprove: 'Disapprove' }[act],
      body: html`<p><strong>${a.employeeName}</strong>: ${title}${a.training?.startDate ? `, ${range(a.training.startDate, a.training.endDate)}` : ''}</p>
        <p>IDP item: ${a.idpItem ? html`<strong>${a.idpItem.competency}</strong> (${a.idpItem.activity})` : html`<span class="muted">none cited</span>`}</p>
        ${a.idpProblem && act === 'approve' ? html`<div class="notice"><p>${a.idpProblem}</p></div>` : ''}
        ${a.reason ? html`<p class="muted">“${a.reason}”</p>` : ''}
        <p class="muted small">${{ approve: a.training?.slots ? `A place is taken (${a.training.taken} of ${a.training.slots} taken now). The employee is told.` : 'The employee is told.', return: 'The application goes back to the employee with your note. They correct and resubmit it, or withdraw it.', disapprove: 'It is closed. The employee sees your note.' }[act]}</p>
        <label class="field"><span>${act === 'return' ? 'What to correct (required)' : 'Note to the employee (optional)'}</span><input name="note" maxlength="500" ${act === 'return' ? 'required' : ''} /></label>`,
      async onSubmit(f) {
        await api.post(`/api/hris/ld/applications/${a.id}/${act}`, { note: new FormData(f).get('note') });
        toast({ approve: 'Application approved.', return: 'Application returned to the employee.', disapprove: 'Application disapproved.' }[act]);
        badgesChanged();
        reload();
      },
    });
    if (act !== 'approve') form.querySelector('[type=submit]').classList.add('danger');
  });
}

async function applicationsTab(el, query) {
  const state = { status: query.status ?? 'pending' };
  async function load() {
    const list = await api.get(`/api/hris/ld/applications${state.status ? `?status=${state.status}` : ''}`);
    mount(el, html`<section class="card">
      <div class="toolbar">
        <select id="f-status" aria-label="Status">${[...APPLICATION_STATUSES, ['', 'All']].map(([k, l]) => option(k, l, state.status === k))}</select>
        <span class="muted small">${list.length} application${list.length === 1 ? '' : 's'}</span>
      </div>
      <div id="apps"></div>
    </section>`);
    mount(el.querySelector('#apps'), applicationsTable(list));
    wireApplications(el.querySelector('#apps'), list, load);
    el.querySelector('#f-status').addEventListener('change', (e) => ((state.status = e.target.value), load()));
  }
  await load();
}

// ---------- IDPs ----------

export const idpItemsTable = (items) => html`<div class="scroll-x"><table class="table compact">
  <thead><tr><th>Competency to develop</th><th>Objective</th><th>Development activity</th><th>Target date</th><th>Done</th></tr></thead>
  <tbody>${items.map((it) => html`<tr>
    <td><strong>${it.competency}</strong>${it.fromRating ? html`<small class="block">${badge('From the IPCR', 'amber')}${it.fromIpcr ? html` <span class="muted">${it.fromIpcr}</span>` : ''}</small>` : ''}</td><td>${it.objective || html`<span class="muted">—</span>`}</td><td>${it.activity}</td>
    <td class="nowrap">${it.targetDate ? fmtDate(it.targetDate) : html`<span class="muted">—</span>`}</td>
    <td>${it.done ? html`${badge('Done', 'green')}<small class="block muted">${it.doneBy?.no || ''}</small>` : it.citedBy?.length ? html`<small class="muted">${it.citedBy.map((c) => `${c.no} (${c.status})`).join(', ')}</small>` : html`<span class="muted">—</span>`}</td>
  </tr>`)}</tbody>
</table></div>`;
export const historyList = (h = []) => (h.length ? html`<ul class="link-list">${h.slice().reverse().map((x) => html`<li><strong>${x.action}</strong> · ${x.byName} · ${new Date(x.at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}${x.note ? html`<small class="block muted">“${x.note}”</small>` : ''}</li>`)}</ul>` : '');

async function idpsTab(el, query) {
  const state = { year: query.year || String(thisYear()), status: query.status ?? '' };
  async function load() {
    const list = await api.get(`/api/hris/ld/idps?year=${state.year}${state.status ? `&status=${state.status}` : ''}`);
    mount(el, html`<section class="card">
      <div class="toolbar">
        <select id="f-year" aria-label="Year">${yearOptions(state.year)}</select>
        <select id="f-status" aria-label="Status"><option value="">All statuses</option>${IDP_STATUSES.map(([k, l]) => option(k, l, state.status === k))}</select>
        <span class="muted small">${list.length} IDP${list.length === 1 ? '' : 's'}</span>
      </div>
      ${list.length ? html`<div class="scroll-x"><table class="table clickable">
        <thead><tr><th>Employee</th><th>Year</th><th class="num">Items</th><th class="num">Done</th><th>Status</th><th></th></tr></thead>
        <tbody>${list.map((i) => html`<tr data-idp="${i.id}">
          <td><strong>${i.employeeName}</strong><small class="block muted">${i.employeeNo}${i.department ? ` · ${i.department}` : ''}</small></td>
          <td>${i.year}</td><td class="num">${i.items.length}</td><td class="num">${i.items.filter((x) => x.done).length}</td>
          <td>${idpBadge(i)}${i.submittedAt && i.status === 'submitted' ? html`<small class="block muted">since ${when(i.submittedAt)}</small>` : ''}</td>
          <td class="row-actions"><button class="btn sm ${i.status === 'submitted' ? 'primary' : ''}" data-idp="${i.id}">${i.status === 'submitted' ? 'Review' : 'Open'}</button></td>
        </tr>`)}</tbody></table></div>` : html`<p class="muted" style="margin:12px 0">No IDPs for ${state.year}${state.status ? ' with that status' : ''}. Employees write theirs under My development.</p>`}
    </section>`);
    el.querySelector('#f-year').addEventListener('change', (e) => ((state.year = e.target.value), load()));
    el.querySelector('#f-status').addEventListener('change', (e) => ((state.status = e.target.value), load()));
    el.querySelector('tbody')?.addEventListener('click', (e) => {
      const tr = e.target.closest('[data-idp]');
      const i = tr && list.find((x) => x.id === tr.dataset.idp);
      if (i) openIdp(i, load);
    });
  }
  await load();
}

function openIdp(i, reload) {
  const decide = i.status === 'submitted' || i.status === 'approved';
  const { form } = modal({
    title: `IDP ${i.year}: ${i.employeeName} (${i.statusLabel})`,
    subtitle: `${i.position || ''}${i.department ? ` · ${i.department}` : ''}`,
    wide: true,
    submitLabel: i.status === 'submitted' ? 'Approve' : null,
    body: html`${idpItemsTable(i.items)}
      ${i.decisionNote ? html`<p class="muted small">Note: “${i.decisionNote}”</p>` : ''}
      ${decide ? html`<label class="field"><span>${i.status === 'submitted' ? 'Note (required to return; optional to approve)' : 'Note to return it (required)'}</span><input name="note" maxlength="500" /></label>` : ''}
      <details><summary class="muted small">History</summary>${historyList(i.history)}</details>`,
    async onSubmit(f) {
      await api.post(`/api/hris/ld/idps/${i.id}/approve`, { note: new FormData(f).get('note') });
      toast('IDP approved.');
      badgesChanged();
      reload();
    },
  });
  if (decide) {
    const ret = Object.assign(document.createElement('button'), { type: 'button', className: 'btn danger', textContent: 'Return' });
    form.querySelector('footer').insertBefore(ret, form.querySelector('footer [type=submit]'));
    ret.addEventListener('click', async () => {
      const err = form.querySelector('.form-error');
      try {
        await api.post(`/api/hris/ld/idps/${i.id}/return`, { note: form.querySelector('[name=note]').value });
        toast('IDP returned to the employee.');
        form.closest('.modal-backdrop').remove();
        badgesChanged();
        reload();
      } catch (e) {
        err.textContent = e.message;
        err.hidden = false;
      }
    });
  }
}

// ---------- Records and the hours report ----------

async function recordsTab(el, query) {
  const state = { year: query.year || String(thisYear()), verified: query.verified ?? '' };
  async function load() {
    const [rep, recs] = await Promise.all([api.get(`/api/hris/ld/report?year=${state.year}`), api.get(`/api/hris/ld/records?year=${state.year}${state.verified ? `&verified=${state.verified}` : ''}`)]);
    const t = rep.totals;
    const cols = REPORT_COLUMNS.filter(([k]) => !['employeeNo', 'position'].includes(k));
    mount(el, html`
      <div class="stats">
        <div class="card"><small>Employees trained in ${rep.year}</small><strong>${t.trained} of ${t.employees}</strong></div>
        <div class="card"><small>Trainings</small><strong>${t.trainings}</strong></div>
        <div class="card accent"><small>Hours</small><strong>${t.hours}</strong><span class="muted small">Verified records only</span></div>
        <div class="card"><small>Records to verify</small><strong>${rep.unverified}</strong></div>
      </div>
      <section class="card">
        <div class="toolbar">
          <select id="f-year" aria-label="Year">${yearOptions(state.year)}</select>
          <span class="muted small">Hours per employee: verified records only, each counted in the year its training started.</span>
          <a class="btn" href="/api/hris/ld/report/export?year=${state.year}" download>${icon('download', 16)} Export CSV</a>
        </div>
        <div class="scroll-x"><table class="table compact">
          <thead><tr>${cols.map(([k, l]) => html`<th class="${['trainings', 'hours'].includes(k) || k.startsWith('type:') ? 'num' : ''}">${l}</th>`)}</tr></thead>
          <tbody>${rep.rows.map((r) => html`<tr class="${r.trainings ? '' : 'muted-row'}">${cols.map(([k]) => (k === 'name' ? html`<td><strong>${r.name}</strong><small class="block muted">${r.employeeNo}${r.position ? ` · ${r.position}` : ''}</small></td>` : html`<td class="${['trainings', 'hours'].includes(k) || k.startsWith('type:') ? 'num' : ''}">${reportCell(r, k) || (k === 'department' ? '' : html`<span class="muted">0</span>`)}</td>`))}</tr>`)}</tbody>
          <tfoot><tr><td><strong>Total</strong> · ${t.employees} employees</td><td></td><td class="num"><strong>${t.trainings}</strong></td><td class="num"><strong>${t.hours}</strong></td>${cols.filter(([k]) => k.startsWith('type:')).map(([k]) => html`<td class="num">${roundHours(rep.rows.reduce((n, r) => n + reportCell(r, k), 0))}</td>`)}</tr></tfoot>
        </table></div>
      </section>
      <section class="card">
        <h2>${icon('book')} Training records, ${rep.year}</h2>
        <div class="toolbar">
          <select id="f-verified" aria-label="Verified">${[['', 'All records'], ['no', 'Not verified'], ['yes', 'Verified']].map(([k, l]) => option(k, l, state.verified === k))}</select>
          <span class="muted small">${recs.length} record${recs.length === 1 ? '' : 's'}</span>
        </div>
        ${recs.length ? html`<div class="scroll-x"><table class="table">
          <thead><tr><th>Employee</th><th>Training</th><th>Dates</th><th class="num">Hours</th><th>Source</th><th>Verified</th><th></th></tr></thead>
          <tbody>${recs.map((r) => html`<tr>
            <td><strong>${r.employeeName}</strong><small class="block muted">${r.employeeNo}</small></td>
            <td>${r.title}<small class="block muted">${r.type} · ${r.provider}</small></td>
            <td>${range(r.startDate, r.endDate)}</td><td class="num">${r.hours}</td>
            <td>${r.sourceLabel}${r.application ? html`<small class="block muted">${r.application}</small>` : ''}</td>
            <td>${r.verified ? html`${badge('Verified', 'green')}<small class="block muted">${r.verified.byName}, ${when(r.verified.at)}</small>` : badge('Not verified', 'amber')}</td>
            <td class="row-actions">${r.certificate ? html`<button class="link" data-cert="${r.id}">${icon('paperclip', 14)} Certificate</button> ` : ''}${!r.verified ? html`<button class="btn primary sm" data-verify="${r.id}">Verify</button>` : r.source !== 'atlas' ? html`<button class="link danger" data-unverify="${r.id}">Take back</button>` : ''}</td>
          </tr>`)}</tbody></table></div>` : html`<p class="muted" style="margin:12px 0">No records.</p>`}
      </section>`);
    el.querySelector('#f-year').addEventListener('change', (e) => ((state.year = e.target.value), load()));
    el.querySelector('#f-verified').addEventListener('change', (e) => ((state.verified = e.target.value), load()));
    el.querySelector('section:last-of-type')?.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-cert], [data-verify], [data-unverify]');
      if (!b) return;
      if (b.dataset.cert) return viewAttachment(`/api/hris/ld/records/${b.dataset.cert}/certificate`, 'Certificate').catch((err) => toast(err.message, 'error'));
      const r = recs.find((x) => x.id === (b.dataset.verify || b.dataset.unverify));
      if (b.dataset.unverify && !(await confirmDialog(`Take back the verification of ${r.employeeName}'s record "${r.title}"? Its hours no longer count until it is verified again.`, { confirmLabel: 'Take back' }))) return;
      try {
        await api.post(`/api/hris/ld/records/${r.id}/verify`, { verified: Boolean(b.dataset.verify) });
        toast(b.dataset.verify ? 'Record verified: its hours count.' : 'Verification taken back.');
        badgesChanged();
        load();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }
  await load();
}

// ---------- Settings ----------

async function settingsTab(el) {
  const s = await api.get('/api/hris/ld/settings');
  mount(el, html`<section class="card">
    <h2>${icon('settings')} Learning and development settings</h2>
    <form id="ld-settings">
      <label class="field check"><input type="checkbox" name="requireIdp" ${s.requireIdp ? 'checked' : ''} /><span><strong>Training needs an IDP item</strong> ${badge('School-wide', 'gray')}<small class="block muted">School-wide: this setting applies to every campus, and HR at any campus can change it. On: a training application must cite an item of the employee's approved IDP for the year the training starts (checked when they apply and again when you approve). Off: citing an item is optional.</small></span></label>
      <div class="actions" style="margin-top:12px"><button class="btn primary" type="submit">Save</button></div>
    </form>
    <p class="hint-line">Also in the Settings center (Admin panel), with its change history.</p>
  </section>`);
  el.querySelector('#ld-settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.put('/api/hris/ld/settings', { requireIdp: e.target.requireIdp.checked });
      toast('Saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

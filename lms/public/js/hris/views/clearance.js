// Offboarding clearance (server/hris-clearance.js; shared/clearance.js; HRIS request PL-060): People → Clearances (the
// open and closed clearances at this campus, and the lists of offices and reasons), the Separation & clearance card
// on the employee record, and the employee's own clearance on My HR record.
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, fmtDate, badge, toast, modal, option, formData, confirmDialog } from '../../ui.js';
import { can } from '../state.js';
import { prepareUpload, viewAttachment, ACCEPT } from '../attachments.js';

const KIND = { open: 'amber', completed: 'green', cancelled: 'gray' };
const statusBadge = (c) => badge(c.statusLabel, KIND[c.status]);
const progressText = (c) => `${c.progress.cleared} of ${c.progress.total} offices cleared`;
const TABS = [
  ['list', 'Clearances'],
  ['settings', 'Settings'],
];

// ---------- People → Clearances ----------
export async function clearancesView(el, _params, query) {
  const tab = TABS.some(([k]) => k === query.tab) && (query.tab !== 'settings' || can('hris.settings')) ? query.tab : 'list';
  mount(el, html`
    ${pageHead('Clearances', 'Separating employees\' clearances at this campus: which offices have cleared them, and the signed clearance. Start one from the employee record (Separation & clearance).')}
    ${can('hris.settings') ? html`<nav class="tabs">${TABS.map(([k, label]) => html`<a href="#/clearances?tab=${k}" class="${k === tab ? 'active' : ''}">${label}</a>`)}</nav>` : ''}
    <div id="tab-body"></div>`);
  const body = el.querySelector('#tab-body');
  if (tab === 'settings') return settingsTab(body);
  const status = ['open', 'completed', 'cancelled'].includes(query.status) ? query.status : '';
  const res = await api.get(`/api/hris/clearances${status ? `?status=${status}` : ''}`);
  mount(body, html`
    <div class="stats">
      <div class="card ${res.counts.open ? 'accent' : ''}"><small>Open</small><strong>${res.counts.open}</strong></div>
      <div class="card"><small>Completed</small><strong>${res.counts.completed}</strong></div>
      <div class="card"><small>Cancelled</small><strong>${res.counts.cancelled}</strong></div>
    </div>
    <div class="toolbar"><select id="status" aria-label="Status"><option value="">All</option>${[['open', 'Open'], ['completed', 'Completed'], ['cancelled', 'Cancelled']].map(([k, l]) => option(k, l, status === k))}</select></div>
    <section class="card">
      ${res.rows.length ? html`<div class="scroll-x"><table class="table">
        <thead><tr><th>Employee</th><th>Separation</th><th>Offices</th><th>Files</th><th>Status</th></tr></thead>
        <tbody>${res.rows.map((c) => html`<tr>
          <td><a href="#/employees/${c.employeeId}"><strong>${c.employeeName}</strong></a><small class="block muted">${[c.position, c.department].filter(Boolean).join(' · ')}</small></td>
          <td>${fmtDate(c.separationDate)}<small class="block muted">${c.reason}</small></td>
          <td>${progressText(c)}${c.status === 'open' && c.progress.cleared < c.progress.total ? html`<small class="block muted">Left: ${c.offices.filter((o) => o.status !== 'cleared').map((o) => o.office).join(', ')}</small>` : ''}</td>
          <td>${c.files.length || html`<span class="warn-text">None</span>`}</td>
          <td>${statusBadge(c)}</td>
        </tr>`)}</tbody></table></div>`
        : html`<div class="empty">${icon('flag', 40)}<h2>No clearances${status ? ' match' : ' yet'}</h2><p>When an employee resigns, retires or leaves, start their clearance from their employee record: the offices that must clear them, and the signed clearance attached. The record closes when it is complete.</p></div>`}
    </section>`);
  body.querySelector('#status').addEventListener('change', (e) => (location.hash = `#/clearances?status=${e.target.value}`));
}

async function settingsTab(el) {
  const s = await api.get('/api/hris/clearance-settings');
  mount(el, html`<section class="card">
    <h2>${icon('settings')} Clearance settings ${badge('School-wide', 'gray')}</h2>
    <form id="cl-settings"><div class="grid two">
      <label class="field"><span>Offices that clear a separating employee (one per line)</span><textarea name="offices" rows="10">${s.offices.join('\n')}</textarea><span class="hint">Offered when a clearance is started; HR can add or drop an office for one person.</span></label>
      <label class="field"><span>Reasons for separation (one per line)</span><textarea name="reasons" rows="10">${s.reasons.join('\n')}</textarea></label>
    </div>
    <div class="actions" style="margin-top:12px"><button class="btn primary" type="submit">Save</button></div></form>
    <p class="hint-line">These apply to every campus and are also in the Settings center (Admin panel), with their change history. To confirm with the school's clearance form.</p>
  </section>`);
  el.querySelector('#cl-settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    const lines = (v) => v.split('\n').map((x) => x.trim()).filter(Boolean);
    try {
      await api.put('/api/hris/clearance-settings', { offices: lines(d.offices), reasons: lines(d.reasons) });
      toast('Saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- The employee record: Separation & clearance ----------
export async function clearanceCard(box, emp) {
  const v = await api.get(`/api/hris/employees/${emp.id}/clearance`);
  const editable = can('employees.edit');
  const c = v.clearances.find((x) => x.status === 'open') || v.clearances[0] || null;
  const past = v.clearances.filter((x) => x !== c);
  const reload = () => clearanceCard(box, emp);
  const open = c?.status === 'open';
  mount(box, html`
    <div class="card-head"><h2>${icon('flag')} Separation &amp; clearance</h2>
      ${editable && !open ? html`<button class="btn sm" id="cl-start">${icon('plus', 14)} Start a clearance</button>` : ''}
      ${editable && open ? html`<div class="actions"><button class="btn sm" id="cl-edit">${icon('edit', 14)} Change</button><button class="btn sm primary" id="cl-complete" ${c.left.length ? 'disabled' : ''}>Complete</button></div>` : ''}</div>
    ${!c ? html`<p class="muted">No clearance. When ${emp.firstName} resigns, retires or leaves, start one: the separation date and reason, and the offices that must clear them. The record closes when every office has cleared and the signed clearance is attached.</p>` : html`
      <p>${statusBadge(c)} <strong>${c.reason}</strong> · separation on ${fmtDate(c.separationDate)} · ${progressText(c)}</p>
      ${c.status === 'open' && c.left.length ? html`<div class="notice">${icon('alert', 18)}<p>To complete it: ${c.left.join('; ')}.</p></div>` : ''}
      ${c.status !== 'open' ? html`<p class="muted small">${c.statusLabel} by ${c.closed?.byName || 'HR'} on ${fmtDate(String(c.closed?.at || '').slice(0, 10))}${c.closeNote ? ` · ${c.closeNote}` : ''}</p>` : ''}
      <div class="scroll-x"><table class="table compact">
        <thead><tr><th>Office</th><th>Status</th><th>Signed by</th><th>Remarks</th>${editable && open ? html`<th></th>` : ''}</tr></thead>
        <tbody>${c.offices.map((o) => html`<tr>
          <td>${o.office}</td>
          <td>${o.status === 'cleared' ? badge('Cleared', 'green') : badge('Pending', 'amber')}</td>
          <td>${o.signedBy ? html`${o.signedBy}<small class="block muted">${fmtDate(o.date)}</small>` : html`<span class="muted">—</span>`}</td>
          <td>${o.remarks || html`<span class="muted">—</span>`}</td>
          ${editable && open ? html`<td class="row-actions"><button class="btn sm" data-office="${o.id}">${o.status === 'cleared' ? 'Change' : 'Mark cleared'}</button></td>` : ''}
        </tr>`)}</tbody></table></div>
      <h3>Files</h3>
      ${c.files.length ? html`<ul class="link-list">${c.files.map((f) => html`<li><button type="button" class="link" data-file="${f.id}">${f.label}: ${f.name}</button>
          <small class="muted"> · ${f.uploadedByName || ''} · ${fmtDate(String(f.uploadedAt || '').slice(0, 10))}</small>
          ${editable && open ? html` <button type="button" class="link danger" data-unfile="${f.id}" aria-label="Remove ${f.label}: ${f.name}">Remove</button>` : ''}</li>`)}</ul>`
        : html`<p class="muted">None attached yet.</p>`}
      ${editable && open ? html`<div class="actions"><button class="btn sm" id="cl-attach">${icon('upload', 14)} Attach a file</button><button class="btn sm danger ghost" id="cl-cancel">Cancel the clearance</button></div>` : ''}`}
    ${past.length ? html`<details><summary class="muted small">Earlier clearances (${past.length})</summary><ul class="link-list">${past.map((x) => html`<li>${statusBadge(x)} ${x.reason} · ${fmtDate(x.separationDate)}${x.closeNote ? html`<small class="block muted">${x.closeNote}</small>` : ''}</li>`)}</ul></details>` : ''}`);

  box.querySelector('#cl-start')?.addEventListener('click', () => startForm(emp, v.settings, null, reload));
  box.querySelector('#cl-edit')?.addEventListener('click', () => startForm(emp, v.settings, c, reload));
  box.querySelector('#cl-attach')?.addEventListener('click', () => modal({
    title: 'Attach a file',
    subtitle: 'The signed clearance (CS Form No. 7) or a supporting document: a PDF or a photo.',
    submitLabel: 'Attach',
    body: html`<label class="field"><span>What it is</span><input name="label" maxlength="120" value="${c.files.length ? 'Supporting document' : 'Signed clearance (CS Form No. 7)'}" /></label>
      <label class="field"><span>File</span><input type="file" name="file" accept="${ACCEPT}" required /></label>`,
    async onSubmit(f) {
      const file = f.file.files[0];
      if (!file) throw new Error('Choose the file to attach.');
      await api.post(`/api/hris/clearances/${c.id}/files`, { file: await prepareUpload(file), label: f.label.value });
      toast('File attached.');
      reload();
    },
  }));
  box.querySelector('#cl-complete')?.addEventListener('click', () => modal({
    title: 'Complete the clearance',
    subtitle: `Every office has cleared ${emp.firstName}. The separation date (${fmtDate(c.separationDate)}) goes on the record, which becomes Inactive ${c.separationDate <= v.today ? 'now' : 'on that date'}.`,
    submitLabel: 'Complete',
    body: html`<label class="field"><span>Note (optional)</span><input name="note" maxlength="500" placeholder="e.g. All accountabilities settled" /></label>`,
    async onSubmit(f) {
      await api.post(`/api/hris/clearances/${c.id}/complete`, { note: f.note.value });
      toast('Clearance completed.');
      location.reload();
    },
  }));
  box.querySelector('#cl-cancel')?.addEventListener('click', () => modal({
    title: 'Cancel the clearance',
    subtitle: 'For a separation that does not happen. The clearance is kept, marked Cancelled.',
    submitLabel: 'Cancel the clearance',
    cancelLabel: 'Keep it',
    body: html`<label class="field"><span>Reason</span><input name="note" maxlength="500" required placeholder="e.g. The resignation was withdrawn" /></label>`,
    async onSubmit(f) {
      await api.post(`/api/hris/clearances/${c.id}/cancel`, { note: f.note.value });
      toast('Clearance cancelled.');
      reload();
    },
  }));
  box.onclick = async (e) => {
    const file = e.target.closest('[data-file]');
    if (file) return viewAttachment(`/api/hris/clearances/${c.id}/files/${file.dataset.file}`, 'Clearance file');
    const un = e.target.closest('[data-unfile]');
    if (un) {
      const f = c.files.find((x) => x.id === un.dataset.unfile);
      if (!(await confirmDialog(`Remove the file “${f ? `${f.label}: ${f.name}` : 'this file'}” from this clearance? It cannot be brought back.`, { confirmLabel: 'Remove', title: 'Remove this file?' }))) return;
      await api.del(`/api/hris/clearances/${c.id}/files/${un.dataset.unfile}`);
      toast('File removed.');
      return reload();
    }
    const ob = e.target.closest('[data-office]');
    if (ob) officeForm(c, c.offices.find((o) => o.id === ob.dataset.office), v.today, reload);
  };
}

function startForm(emp, settings, c, done) {
  const chosen = new Set(c ? c.offices.map((o) => o.office) : settings.offices);
  const offices = [...new Set([...settings.offices, ...(c ? c.offices.map((o) => o.office) : [])])];
  const cleared = new Set(c ? c.offices.filter((o) => o.status === 'cleared').map((o) => o.office) : []);
  const reasons = c && !settings.reasons.includes(c.reason) ? [c.reason, ...settings.reasons] : settings.reasons;
  modal({
    title: c ? 'Change the clearance' : `Start a clearance: ${emp.firstName} ${emp.lastName}`,
    subtitle: c ? '' : `${emp.firstName} is told on the bell and can follow it on My HR record. While it is open, the record cannot be set to Inactive by Edit.`,
    wide: true,
    submitLabel: c ? 'Save' : 'Start',
    body: html`<div class="grid two">
      <label class="field"><span>Date of separation (last day of service)</span><input type="date" name="separationDate" value="${c?.separationDate || ''}" required /></label>
      <label class="field"><span>Reason</span><select name="reason">${reasons.map((r) => option(r, r, c?.reason === r))}</select></label>
    </div>
    <fieldset class="chat-kinds"><legend>Offices that must clear ${emp.firstName}</legend>
      ${offices.map((o) => html`<label class="check-inline"><input type="checkbox" name="office" value="${o}" ${chosen.has(o) ? 'checked' : ''} ${cleared.has(o) ? 'disabled' : ''} /><span>${o}${cleared.has(o) ? ' (cleared)' : ''}</span></label>`)}
    </fieldset>
    <label class="field"><span>Another office (optional)</span><input name="extra" maxlength="120" placeholder="e.g. Research office" /></label>`,
    async onSubmit(f) {
      const list = [...f.querySelectorAll('[name=office]')].filter((x) => x.checked).map((x) => x.value);
      if (f.extra.value.trim()) list.push(f.extra.value.trim());
      const body = { separationDate: f.separationDate.value, reason: f.reason.value, offices: list };
      if (c) await api.put(`/api/hris/clearances/${c.id}`, body);
      else await api.post(`/api/hris/employees/${emp.id}/clearance`, body);
      toast(c ? 'Clearance saved.' : 'Clearance started.');
      done();
    },
  });
}

function officeForm(c, o, todayYmd, done) {
  const { form } = modal({
    title: o.office,
    subtitle: 'As signed on the clearance form: the name of who signed for the office and the date. Pending: write what is still owed.',
    submitLabel: 'Save',
    body: html`
      <label class="field"><span>Status</span><select name="status">${[['cleared', 'Cleared'], ['pending', 'Pending']].map(([k, l]) => option(k, l, (o.status === 'cleared' ? 'cleared' : o.remarks ? 'pending' : 'cleared') === k))}</select></label>
      <div id="signed"><label class="field"><span>Signed by</span><input name="signedBy" value="${o.signedBy || ''}" maxlength="200" placeholder="e.g. Chief Accountant" /></label>
      <label class="field"><span>Date signed</span><input type="date" name="date" value="${o.date || todayYmd}" max="${todayYmd}" /></label></div>
      <label class="field"><span>Remarks</span><input name="remarks" value="${o.remarks || ''}" maxlength="500" placeholder="e.g. Unliquidated cash advance" /></label>`,
    async onSubmit(f) {
      const d = formData(f);
      await api.post(`/api/hris/clearances/${c.id}/offices/${o.id}`, d);
      toast('Saved.');
      done();
    },
  });
  const sync = () => (form.querySelector('#signed').hidden = form.status.value !== 'cleared');
  form.status.addEventListener('change', sync);
  sync();
}

// ---------- The employee: my clearance (My HR record) ----------
export async function myClearanceCard(box) {
  const { clearance: c } = await api.get('/api/hris/me/clearance');
  if (!c) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  mount(box, html`
    <h2>${icon('flag')} My clearance</h2>
    <p>${statusBadge(c)} ${c.reason} · separation on ${fmtDate(c.separationDate)} · ${progressText(c)}</p>
    <ul class="link-list">${c.offices.map((o) => html`<li>${o.status === 'cleared' ? badge('Cleared', 'green') : badge('Pending', 'amber')} ${o.office}${o.status === 'cleared' ? html` <small class="muted">· ${fmtDate(o.date)}</small>` : ''}${o.remarks ? html`<small class="block muted">${o.remarks}</small>` : ''}</li>`)}</ul>
    ${c.files.length ? html`<p class="small">Files: ${c.files.map((f, i) => html`${i ? ', ' : ''}<button type="button" class="link" data-file="${f.id}">${f.label}</button>`)}</p>` : ''}
    ${c.status === 'open' ? html`<p class="hint-line">Go to each office still pending to settle what is left; HR records their signatures here.</p>` : ''}`);
  box.onclick = (e) => {
    const b = e.target.closest('[data-file]');
    if (b) viewAttachment(`/api/hris/me/clearance/${c.id}/files/${b.dataset.file}`, 'Clearance file');
  };
}

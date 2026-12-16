// Student holds (server/academic.js): the accounting office (and any office given "Holds on
// students") puts a hold on a student who owes it something, with the reason, and lifts it once
// settled. While a hold is active, the registrar does not release documents or print transcripts
// (unless overridden with a reason), and the student is told which office to see.
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, modal, toast, formData, option, fmtDate, badge } from '../../ui.js';
import { can } from '../state.js';

const TABS = [['active', 'Active'], ['lifted', 'Lifted'], ['all', 'All']];

export async function holdsView(el, _p, query) {
  const status = TABS.some(([k]) => k === query.status) ? query.status : 'active';
  const d = await api.get(`/api/holds?${new URLSearchParams({ status, q: query.q || '' })}`);
  const reload = () => holdsView(el, _p, query);
  mount(el, html`
    ${pageHead('Student holds', 'A hold stops the registrar from releasing a student\'s documents until it is lifted. The student sees the office and the reason.', can('academic.holds') ? html`<button class="btn primary" id="add">${icon('plus', 16)} Put a hold</button>` : '')}
    <nav class="tabs">${TABS.map(([k, l]) => html`<a href="#/holds?status=${k}" class="${k === status ? 'active' : ''}">${l}</a>`)}</nav>
    <form class="toolbar" id="f"><input type="hidden" name="status" value="${status}" /><input type="search" name="q" value="${query.q || ''}" placeholder="Student, number, office or reason" aria-label="Search by student, number, office or reason" /><button class="btn">Show</button></form>
    ${d.rows.length ? html`<div class="card"><div class="table-scroll"><table class="table"><thead><tr><th>Student</th><th>Office</th><th>Reason</th><th>Put</th><th>Status</th><th></th></tr></thead>
      <tbody>${d.rows.map((h) => html`<tr><td><strong>${h.student.name}</strong><small>${h.student.studentNo}</small></td><td>${h.office}</td><td>${h.reason}</td>
        <td>${fmtDate(h.placedAt.slice(0, 10))}<small>${h.placedBy}</small></td>
        <td>${h.status === 'active' ? badge('Active', 'red') : html`${badge('Lifted', 'gray')}<small>${fmtDate(h.liftedAt.slice(0, 10))} · ${h.liftedBy}${h.liftNote ? ` · ${h.liftNote}` : ''}</small>`}</td>
        <td>${h.status === 'active' && can('academic.holds') ? html`<button class="btn sm" data-lift="${h.id}">Lift</button>` : ''}</td></tr>`)}</tbody></table></div></div>`
      : html`<div class="card empty">${icon('lock', 40)}<h2>${status === 'active' ? 'No active holds' : 'None'}</h2><p>Put a hold on a student who has not settled what they owe the office; lift it once they have.</p></div>`}`);
  el.querySelector('#f').onsubmit = (e) => {
    e.preventDefault();
    location.hash = `#/holds?${new URLSearchParams(formData(e.target))}`;
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-lift]');
    if (!b) return;
    modal({
      title: 'Lift the hold', submitLabel: 'Lift',
      body: html`<label class="field"><span>Note (optional)</span><input name="note" placeholder="e.g. Balance paid, O.R. 1234" /></label>`,
      async onSubmit(form) {
        await api.post(`/api/holds/${b.dataset.lift}/lift`, formData(form));
        toast('Hold lifted.');
        reload();
      },
    });
  };
  el.querySelector('#add')?.addEventListener('click', () => {
    const m = modal({
      title: 'Put a hold on a student', submitLabel: 'Put the hold',
      body: html`<label class="field"><span>Student</span><input type="search" name="find" placeholder="Name or student number (at least 2 letters)" autocomplete="off" /></label>
        <div id="picks" class="list"></div><input type="hidden" name="studentId" />
        <label class="field"><span>Office</span><select name="office" required>${d.offices.map((o) => option(o, o, o === 'Accounting'))}</select></label>
        <label class="field"><span>Reason</span><textarea name="reason" rows="2" required placeholder="e.g. Unsettled balance from last term"></textarea><span class="hint">The student sees the office and this reason, and is told on the bell.</span></label>`,
      async onSubmit(form) {
        const v = formData(form);
        if (!v.studentId) throw new Error('Pick the student from the list.');
        await api.post('/api/holds', { studentId: v.studentId, office: v.office, reason: v.reason });
        toast('Hold put on the record.');
        reload();
      },
    });
    let timer;
    m.form.find.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const list = await api.get(`/api/holds/students?q=${encodeURIComponent(m.form.find.value)}`);
        mount(m.form.querySelector('#picks'), list.map((s) => html`<button type="button" class="list-item pick" data-pick="${s.id}" data-name="${s.name}"><span class="grow"><strong>${s.name}</strong><small>${s.studentNo}${s.holds ? ` · ${s.holds} active hold${s.holds === 1 ? '' : 's'}` : ''}</small></span></button>`));
      }, 250);
    });
    m.form.querySelector('#picks').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pick]');
      if (!b) return;
      m.form.studentId.value = b.dataset.pick;
      m.form.find.value = b.dataset.name;
      mount(m.form.querySelector('#picks'), '');
    });
  });
}

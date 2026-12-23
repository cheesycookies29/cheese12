// Reports → Graduation: the candidates for graduation, and each student's graduation record
// (UIS-PL-21). The registrar records it; a second person (the dean or another registrar) confirms it;
// only then does the transcript print its remark, in the wording of Settings → Graduation.
import { api } from '../../api.js';
import { ctx } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, option, downloadFile, toCsv, badge, modal, toast, formData } from '../../ui.js';
import { renderRemark, longDate, GRADUATION_STATUS } from '/shared/academic-records.js';
import { can, gwaText } from '../state.js';

const KIND = { recorded: 'amber', returned: 'red', confirmed: 'green', cancelled: 'gray' };
// The second person is never an administrator, and never the one who prepared it (the server checks both).
const canCheck = (makerId) => ctx.user?.role !== 'admin' && (can('grades.approve') || can('academic.records')) && makerId !== ctx.user?.id;

// The form for recording, editing before confirmation, or correcting a confirmed record.
async function recordForm({ studentId, record = null, correct = false, done }) {
  const hint = await api.get(`/api/academic/graduations/suggest/${studentId}`);
  const v = record || { date: '', honors: hint.honors.label, authorityNo: '', authorityDate: '' };
  const { form } = modal({
    title: correct ? `Correct the graduation record of ${hint.student.name}` : `${record ? 'Edit' : 'Record'} the graduation of ${hint.student.name}`,
    subtitle: `${hint.degree}${hint.major ? `, major in ${hint.major}` : ''} · GWA ${gwaText(hint.honors.gwa)}`,
    submitLabel: correct ? 'Ask for the correction' : record ? 'Save and send for confirmation' : 'Record and send for confirmation',
    wide: true,
    body: html`<div class="grid two">
      <label class="field"><span>Date of graduation</span><input type="date" name="date" value="${v.date}" required /></label>
      <label class="field"><span>Honors</span><select name="honors">${option('', 'None', !v.honors)}${hint.rules.map((r) => option(r.label, r.label, r.label === v.honors))}</select>
        <span class="hint">The school's rules give <strong>${hint.honors.label || 'no honors'}</strong>. ${hint.honors.why}</span></label>
      <label class="field span-2"><span>Reason, if the honors differ from what the rules give</span><input name="honorsReason" value="${record?.honorsReason || ''}" placeholder="e.g. Decision of the honors committee, 12 March 2026" /></label>
      <label class="field"><span>${hint.authority}</span><input name="authorityNo" value="${v.authorityNo}" placeholder="e.g. 14, s. 2026" /><span class="hint">The number of the resolution or special order that approved the graduates.</span></label>
      <label class="field"><span>Its date</span><input type="date" name="authorityDate" value="${v.authorityDate}" /></label>
      ${correct ? html`<label class="field span-2"><span>Reason for the correction</span><textarea name="reason" rows="2" required placeholder="e.g. The resolution number was mistyped"></textarea><span class="hint">Kept on the record. A second person approves it; until then the transcript prints the record as it is.</span></label>` : ''}
      <div class="span-2 notice info">${icon('file')}<p><strong>On the transcript:</strong> <span id="remark-preview"></span><br /><span class="small muted">The wording comes from Settings → Graduation. Nothing else can be typed onto the transcript.</span></p></div>
    </div>`,
    async onSubmit(f) {
      const body = formData(f);
      if (correct) await api.post(`/api/academic/graduations/${record.id}/corrections`, body);
      else if (record) await api.put(`/api/academic/graduations/${record.id}`, body);
      else await api.post('/api/academic/graduations', { ...body, studentId });
      toast(correct ? 'Correction sent to a second person.' : 'Recorded. A second person confirms it before it prints on the transcript.');
      done();
    },
  });
  const preview = () => {
    const b = formData(form);
    form.querySelector('#remark-preview').textContent = renderRemark(hint.template, { degree: hint.degree, major: hint.major, honors: b.honors, date: longDate(b.date) || '(date)', authority: hint.authority, number: b.authorityNo, authorityDate: longDate(b.authorityDate) });
  };
  form.addEventListener('input', preview);
  preview();
}

const reasonModal = ({ title, label, placeholder, submitLabel, send, done, message }) => modal({
  title, submitLabel,
  body: html`<label class="field"><span>${label}</span><textarea name="reason" rows="3" required placeholder="${placeholder}"></textarea></label>`,
  async onSubmit(f) {
    await send(formData(f).reason);
    toast(message);
    done();
  },
});

// Where a candidate's subjects stand: all on the record, grades still to post, or being taken now.
const subjectWords = (x) => (x.complete ? 'All passed' : [x.toPost && `${x.toPost} to post`, x.remaining && `${x.remaining} being taken`].filter(Boolean).join(', '));
const subjects = (x) => badge(subjectWords(x), x.complete ? 'green' : x.remaining ? 'blue' : 'amber');

export async function graduationReport(out, el, { head }) {
  const [d, grads] = await Promise.all([api.get('/api/academic/reports/graduation'), api.get('/api/academic/graduations')]);
  const reload = () => graduationReport(out, el, { head });
  const live = new Map(grads.filter((g) => g.status !== 'cancelled').map((g) => [g.studentId, g]));
  const edit = can('academic.records');
  const waiting = grads.filter((g) => g.status === 'recorded' || g.correction);
  const confirmed = grads.filter((g) => g.status === 'confirmed').sort((a, b) => b.date.localeCompare(a.date) || a.student.name.localeCompare(b.student.name));

  const action = (x) => {
    const g = live.get(x.studentId);
    if (!g) return edit && x.complete ? html`<button class="btn sm" data-record="${x.studentId}">${icon('plus', 14)} Record graduation</button>` : x.complete ? html`<span class="muted small">Not recorded</span>` : html`<span class="muted small">After the last grades are posted</span>`;
    return html`${badge(g.correction ? 'Correction waiting' : GRADUATION_STATUS[g.status], g.correction ? 'amber' : KIND[g.status])}
      ${g.status === 'returned' ? html`<small>${g.returnReason}</small>` : ''}
      ${edit && ['recorded', 'returned'].includes(g.status) ? html`<button class="btn sm" data-edit="${g.id}">Edit</button> <button class="btn sm" data-withdraw="${g.id}">Cancel</button>` : ''}
      ${edit && g.status === 'confirmed' && !g.correction ? html`<button class="btn sm" data-correct="${g.id}">Correct</button>` : ''}`;
  };

  mount(out, html`
    <p class="muted small no-print">Students whose curriculum is complete, or who are taking their last subjects now. A graduation is recorded once every subject is passed and its grade is posted, and prints on the transcript after a second person confirms it.</p>
    ${waiting.length ? html`<section class="card no-print" id="waiting"><div class="card-head"><h2>${icon('clock')} Waiting for a second person</h2><span class="muted">${waiting.length}</span></div>
      <div class="list">${waiting.map((g) => {
        const c = g.correction;
        const mine = canCheck(c ? c.requestedById : g.recordedById);
        return html`<div class="list-item"><span class="item-ic">${icon(c ? 'edit' : 'cap', 16)}</span><span class="grow"><strong><a href="#/students/${g.studentId}?tab=evaluation">${g.student.name}</a></strong> · ${g.programCode}
          <small>${c ? html`${c.cancel ? 'Cancel the record' : html`Correct to: ${longDate(c.to.date)}${c.to.honors ? `, ${c.to.honors}` : ''}${c.to.authorityNo ? `, no. ${c.to.authorityNo}` : ''}`} · Reason: ${c.reason} · asked by ${c.requestedBy}` : html`“${g.remark}” · recorded by ${g.recordedBy}${g.honorsReason ? ` · honors: ${g.honorsReason}` : ''}`}</small></span>
          ${mine ? (c ? html`<button class="btn sm primary" data-capprove="${g.id}">Approve</button><button class="btn sm" data-creject="${g.id}">Reject</button>` : html`<button class="btn sm primary" data-confirm="${g.id}">Confirm</button><button class="btn sm" data-return="${g.id}">Return</button>`) : html`<span class="muted small">${ctx.user?.role === 'admin' ? 'For the dean or another registrar' : 'Someone else decides'}</span>`}
        </div>`;
      })}</div>
      <p class="muted small">Check each against the resolution or order it cites. The dean or another registrar confirms: never the person who recorded it, and never an administrator's account.</p></section>` : ''}
    <div class="card">${head('Candidates for graduation', 'from each student\'s evaluation')}
      <div class="card-head no-print"><h2>${icon('cap')} Candidates for graduation</h2></div>
      ${d.rows.length ? html`<div class="table-scroll"><table class="table compact"><thead><tr><th>Student</th><th>Program</th><th>Curriculum</th><th class="num">GWA</th><th>Subjects</th><th>Requirements</th><th>Graduation record</th></tr></thead>
        <tbody>${d.rows.map((x) => html`<tr><td><a href="#/students/${x.studentId}?tab=evaluation">${x.name}</a><small>${x.studentNo}</small></td><td>${x.program}</td><td>${x.curriculum}</td><td class="num">${gwaText(x.gwa)}</td><td>${subjects(x)}</td><td>${x.requirementsDone ? badge('Complete', 'green') : badge('Missing', 'amber')}</td><td class="grad-cell">${action(x)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">No candidates yet. Students need a curriculum, and all its subjects passed or being taken.</p>`}
    </div>
    ${confirmed.length ? html`<div class="card"><div class="card-head"><h2>${icon('checkCircle')} Graduates</h2><span class="muted">${confirmed.length} confirmed</span></div>
      <div class="table-scroll"><table class="table compact"><thead><tr><th>Student</th><th>Degree</th><th>Date</th><th>Honors</th><th>Remark on the transcript</th><th class="no-print"></th></tr></thead>
        <tbody>${confirmed.map((g) => html`<tr><td><a href="#/students/${g.studentId}?tab=documents">${g.student.name}</a><small>${g.student.studentNo}</small></td><td>${g.degree}${g.major ? html`<small>${g.major}</small>` : ''}</td><td>${longDate(g.date)}</td><td>${g.honors || '—'}</td><td class="small">${g.remark}<small>Confirmed by ${g.confirmedBy}${g.history.length ? ` · corrected ${g.history.filter((h) => h.decision === 'approve').length}×` : ''}</small></td><td class="row-actions no-print">${g.history.length ? html`<button class="btn sm" data-history="${g.id}">History</button>` : ''}</td></tr>`)}</tbody></table></div></div>` : ''}`);

  const find = (id) => grads.find((g) => g.id === id);
  out.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const ds = b.dataset;
    try {
      if (ds.record) await recordForm({ studentId: ds.record, done: reload });
      if (ds.edit) await recordForm({ studentId: find(ds.edit).studentId, record: find(ds.edit), done: reload });
      if (ds.correct) {
        const g = find(ds.correct);
        modal({
          title: `Correct the graduation record of ${g.student.name}`, submitLabel: 'Continue', cancelLabel: 'Close',
          body: html`<p>The transcript prints: “${g.remark}”</p>
            <label class="field check"><input type="radio" name="what" value="fix" checked /> <span><strong>Correct a value</strong> (the date, the honors, the number or date of the resolution).</span></label>
            <label class="field check"><input type="radio" name="what" value="cancel" /> <span><strong>Cancel the record</strong> (recorded for the wrong student, or the graduation did not happen). The record is kept, marked cancelled.</span></label>
            <p class="hint">Either way you give a reason, and a second person approves before anything changes.</p>`,
          async onSubmit(f) {
            if (formData(f).what === 'cancel') reasonModal({ title: 'Cancel the confirmed graduation record', label: 'Reason', placeholder: 'e.g. Recorded for the wrong student', submitLabel: 'Ask to cancel it', message: 'Sent to a second person.', done: reload, send: (reason) => api.post(`/api/academic/graduations/${g.id}/corrections`, { cancel: true, reason }) });
            else await recordForm({ studentId: g.studentId, record: g, correct: true, done: reload });
          },
        });
      }
      if (ds.withdraw) reasonModal({ title: 'Cancel this graduation record', label: 'Reason', placeholder: 'e.g. Recorded for the wrong student', submitLabel: 'Cancel the record', message: 'Record cancelled.', done: reload, send: (reason) => api.post(`/api/academic/graduations/${ds.withdraw}/withdraw`, { reason }) });
      if (ds.confirm) {
        const g = find(ds.confirm);
        modal({
          title: `Confirm the graduation of ${g.student.name}`, submitLabel: 'Confirm',
          body: html`<p>The transcript will print:</p><p><strong>“${g.remark}”</strong></p>
            <p class="muted small">Recorded by ${g.recordedBy}. GWA ${gwaText(g.gwa)}; the rules give ${g.honorsSuggested || 'no honors'}${g.honorsReason ? `; reason for the difference: ${g.honorsReason}` : ''}. Check the name, the date and the number against the resolution or order before you confirm. After this it changes only by a correction with a reason.</p>`,
          async onSubmit() {
            await api.post(`/api/academic/graduations/${g.id}/confirm`);
            toast('Confirmed. The transcript now prints the graduation remark.');
            reload();
          },
        });
      }
      if (ds.return) reasonModal({ title: 'Return to the registrar', label: 'What is to be corrected', placeholder: 'e.g. The resolution is no. 15, not 14', submitLabel: 'Return', message: 'Returned to the registrar.', done: reload, send: (reason) => api.post(`/api/academic/graduations/${ds.return}/return`, { reason }) });
      if (ds.capprove || ds.creject) {
        const id = ds.capprove || ds.creject;
        await api.post(`/api/academic/graduations/${id}/corrections/${ds.capprove ? 'approve' : 'reject'}`, {});
        toast(ds.capprove ? 'Correction approved.' : 'Correction rejected.');
        reload();
      }
      if (ds.history) {
        const g = find(ds.history);
        modal({
          title: `Corrections of ${g.student.name}'s graduation record`, submitLabel: null,
          body: html`<div class="list">${g.history.map((h) => html`<div class="list-item"><span class="item-ic">${icon('edit', 16)}</span><span class="grow"><strong>${h.cancel ? 'Cancellation' : 'Correction'} ${h.decision === 'approve' ? 'approved' : 'rejected'}</strong>: ${h.reason}
            <small>${h.to ? html`From “${h.from.remark}” to “${h.to.remark}” · ` : ''}asked by ${h.requestedBy}, decided by ${h.decidedBy} · ${new Date(h.at).toLocaleString('en-PH')}</small></span></div>`)}</div>`,
        });
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  el.querySelector('#csv').onclick = () => (downloadFile('graduation-candidates.csv', toCsv([
    ['Student No', 'Name', 'Program', 'Curriculum', 'GWA', 'Status', 'Requirements', 'Graduation record', 'Date of graduation', 'Honors', 'Authority', 'Remark'],
    ...d.rows.map((x) => {
      const g = live.get(x.studentId);
      return [x.studentNo, x.name, x.program, x.curriculum, x.gwa ?? '', subjectWords(x), x.requirementsDone ? 'Complete' : 'Missing', g ? GRADUATION_STATUS[g.status] : '', g?.date || '', g?.honors || '', g ? `${g.authority} ${g.authorityNo}`.trim() : '', g?.status === 'confirmed' ? g.remark : ''];
    }),
  ])));
}

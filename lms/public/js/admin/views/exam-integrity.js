// Admin panel → Settings & branding: two cards under the settings form.
//   Exam integrity   the page-leave log for quizzes (LMS-PL-14). It records how students behave, so it
//                    is off until an administrator switches it on with the Data Protection Officer's
//                    approval reference; who switched it on, and when, is kept and shown.
//   Rubrics shared with every teacher   rubrics teachers offered to the school (LMS-PL-16).
import { api } from '../../api.js';
import { html, mount, toast, confirmDialog, fmtDateTime, modal } from '../../ui.js';
import { icon } from '../../icons.js';

export async function examIntegrityCards(el, q = {}) {
  const host = document.createElement('div');
  host.className = 'stack';
  host.style.marginTop = '16px';
  el.appendChild(host);
  await draw(host);
  if (q.section === 'exam-integrity' || q.section === 'shared-rubrics') host.querySelector(`#${q.section}`)?.scrollIntoView({ block: 'start' });
}

async function draw(host) {
  const [s, rubrics] = await Promise.all([api.get('/api/admin/exam-integrity'), api.get('/api/admin/rubrics')]);
  const redraw = () => draw(host);
  mount(host, html`
    <section class="card" id="exam-integrity"><div class="card-head"><h2>${icon('shield')} Exam integrity</h2>${s.pageLeaveLog ? html`<span class="badge amber">Page-leave log is on</span>` : html`<span class="badge gray">Page-leave log is off</span>`}</div>
      <p class="muted" style="margin-top:-6px">Teachers can always shuffle questions and choices, draw questions from pools, show one question at a time, ask for full screen and set an access code. None of these stops a student from opening another application: no web page can.</p>
      <div class="notice ${s.pageLeaveLog ? '' : 'info'}">${icon('eye')}<p><strong>The page-leave log needs the Data Protection Officer's approval.</strong> When it is on, a teacher may choose, quiz by quiz, to record the times a student switches to another tab or window or leaves full screen during an attempt. That is personal data about how students behave. Switch it on only after the school's Data Protection Officer has approved it (a privacy impact assessment and a notice to students are the usual steps under the Data Privacy Act of 2012). Students are told on the quiz's start page before they begin. It records times only: never the screen, the camera, keys typed or what was opened.</p></div>
      <form id="ei" class="grid" style="margin-top:12px">
        <label class="field check span-3"><input type="checkbox" name="pageLeaveLog" ${s.pageLeaveLog ? 'checked' : ''} /> <span><strong>Let teachers record when students leave the quiz page.</strong> Off: nothing is recorded, whatever a quiz asks for.</span></label>
        <label class="field"><span>DPO approval reference<em>*</em></span><input name="dpoReference" value="${s.dpoReference}" maxlength="120" placeholder="e.g. DPO Memo 2026-014" /><span class="hint">The memo or approval number, at least 6 characters. Required to switch the log on.</span></label>
        <label class="field"><span>Data Protection Officer<em>*</em></span><input name="dpoName" value="${s.dpoName}" maxlength="120" placeholder="Name of the officer who approved" /><span class="hint">The officer's full name. It is kept with your name and the time.</span></label>
        <label class="field"><span>Keep the log for (days)</span><input type="number" name="retentionDays" min="30" max="730" value="${s.retentionDays}" /><span class="hint">Older entries are deleted every day. 30 to 730.</span></label>
        <div class="span-3 actions"><button class="btn primary" type="submit">Save exam integrity</button>${!s.pageLeaveLog && s.events ? html`<button class="btn danger ghost" type="button" id="ei-delete">Delete what was recorded (${s.events})</button>` : ''}</div>
      </form>
      <p class="hint" style="margin-top:10px">${s.switchedOnAt && s.pageLeaveLog ? `Switched on by ${s.switchedOnBy}, ${fmtDateTime(s.switchedOnAt)}, under ${s.dpoReference}. ` : ''}${s.switchedOffAt && !s.pageLeaveLog ? `Switched off by ${s.switchedOffBy}, ${fmtDateTime(s.switchedOffAt)}. ` : ''}${!s.pageLeaveLog && s.events ? `${s.events} entr${s.events === 1 ? 'y' : 'ies'} recorded earlier ${s.events === 1 ? 'is' : 'are'} still kept, hidden from teachers, until ${s.keptUntil ? fmtDateTime(s.keptUntil) : 'the end of the period above'} unless you delete ${s.events === 1 ? 'it' : 'them'} now. ` : ''}${s.pageLeaveLog ? `${s.quizzes} quiz${s.quizzes === 1 ? '' : 'zes'} record leaving the page; ${s.events} entr${s.events === 1 ? 'y' : 'ies'} kept. ` : ''}Every change here is in the audit log.</p>
    </section>
    <section class="card" id="shared-rubrics"><div class="card-head"><h2>${icon('table')} Rubrics shared with every teacher</h2></div>
      <p class="muted" style="margin-top:-6px">Teachers build rubrics in Learn and may offer one to the school. Share it here and every teacher can use it, or copy it to change it.</p>
      ${rubrics.length ? html`<div class="scroll-x"><table class="table"><thead><tr><th>Rubric</th><th>By</th><th>Points</th><th>Status</th><th></th></tr></thead>
        <tbody>${rubrics.map((r) => html`<tr><td><strong>${r.title}</strong>${r.description ? html`<small>${r.description}</small>` : ''}</td><td>${r.ownerName}</td><td>${r.total}</td>
          <td>${r.share === 'school' ? html`<span class="badge green">Shared</span>${r.sharedBy ? html`<small>by ${r.sharedBy}</small>` : ''}` : html`<span class="badge amber">Offered</span>`}</td>
          <td class="row-actions"><button class="btn sm" type="button" data-see="${r.id}">View</button><button class="btn sm ${r.share === 'school' ? '' : 'primary'}" type="button" data-share="${r.id}">${r.share === 'school' ? 'Stop sharing' : 'Share with every teacher'}</button></td></tr>`)}</tbody></table></div>`
        : html`<p class="muted">No teacher has offered a rubric yet. (In Learn: <strong>Rubrics</strong>, then tick <em>Offer this rubric to the school</em> on a rubric.)</p>`}
    </section>`);

  host.querySelector('#ei').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const on = f.querySelector('[name=pageLeaveLog]').checked;
    if (on && (f.querySelector('[name=dpoReference]').value.trim().length < 6 || f.querySelector('[name=dpoName]').value.trim().length < 5)) return toast('Type the Data Protection Officer\'s approval reference (at least 6 characters) and full name first: the log cannot be switched on without them.', 'error');
    // Switching off: teachers stop seeing what was recorded; offer to delete it now.
    let deleteLogs = false;
    if (!on && s.pageLeaveLog && s.events) deleteLogs = await confirmDialog(`Switch off the page-leave log. Nothing more is recorded and teachers can no longer open what was recorded. Also delete the ${s.events} recorded entr${s.events === 1 ? 'y' : 'ies'} now? Cancel switches the log off and keeps ${s.events === 1 ? 'it' : 'them'} hidden until the retention period ends.`, { confirmLabel: 'Delete now', title: 'Page-leave log' });
    if (on && !s.pageLeaveLog && !(await confirmDialog('Switch on the page-leave log? Teachers will be able to record when students leave a quiz page. Your name, the time and the approval reference are kept.', { confirmLabel: 'Switch on', danger: false, title: 'Page-leave log' }))) return;
    try {
      await api.put('/api/admin/exam-integrity', { pageLeaveLog: on, dpoReference: f.querySelector('[name=dpoReference]').value, dpoName: f.querySelector('[name=dpoName]').value, retentionDays: Number(f.querySelector('[name=retentionDays]').value), ...(deleteLogs ? { deleteLogs: true } : {}) });
      toast(on === s.pageLeaveLog ? 'Saved.' : on ? 'The page-leave log is on.' : deleteLogs ? 'The page-leave log is off and what it recorded was deleted.' : 'The page-leave log is off. Nothing more is recorded, and teachers no longer see what was recorded.');
      redraw();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  host.querySelector('#ei-delete')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Delete the ${s.events} recorded entr${s.events === 1 ? 'y' : 'ies'}? This cannot be undone.`))) return;
    await api.put('/api/admin/exam-integrity', { deleteLogs: true });
    toast('Deleted.');
    redraw();
  });
  host.querySelectorAll('[data-share]').forEach((b) => b.addEventListener('click', async () => {
    const r = rubrics.find((x) => x.id === b.dataset.share);
    try {
      await api.put(`/api/admin/rubrics/${r.id}/share`, { share: r.share !== 'school' });
      toast(r.share === 'school' ? 'No longer shared. Teachers who copied it keep their copy.' : 'Shared with every teacher.');
      redraw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }));
  host.querySelectorAll('[data-see]').forEach((b) => b.addEventListener('click', () => {
    const r = rubrics.find((x) => x.id === b.dataset.see);
    modal({ title: r.title, subtitle: `${r.total} points · by ${r.ownerName}`, wide: true, submitLabel: null, body: html`<div class="rubric">${r.criteria.map((c) => html`<div class="rubric-crit"><div class="rubric-what"><strong>${c.title}</strong>${c.description ? html`<small>${c.description}</small>` : ''}</div>
      <div class="rubric-levels">${c.levels.map((l) => html`<div class="rubric-level"><span class="rl-head"><strong>${l.title}</strong><em>${l.points} pt${l.points === 1 ? '' : 's'}</em></span>${l.description ? html`<small>${l.description}</small>` : ''}</div>`)}</div></div>`)}</div>` });
  }));
}

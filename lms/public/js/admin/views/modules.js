// Turn learning-portal modules on or off for students, teachers and parents & guardians.
import { api } from '../../api.js';
import { html, mount, toast } from '../../ui.js';
import { pageHead, ctx } from '../../shell.js';
import { userCan } from '/shared/roles.js';

const toggle = (id, role, on, disabled) => html`
  <label class="switch"><input type="checkbox" data-module="${id}" data-role="${role}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''} /><span class="track"></span><span class="state">${on ? 'On' : 'Off'}</span></label>`;

export async function modulesView(el) {
  const { modules, config } = await api.get('/api/admin/modules');
  const basicEd = await api.get('/api/admin/basic-ed'); // a module of Academic, off until the school decides (server/basic-ed.js)
  const editable = userCan(ctx.user, 'modules.config');
  mount(el, html`
    ${pageHead('Modules', 'Choose what students, teachers and parents & guardians get in Learn. A module that is off disappears from their menu and the server refuses it.')}
    ${!editable ? html`<div class="notice"><p>Only administrators can change these.</p></div>` : ''}
    <div class="card scroll-x"><table class="table">
      <thead><tr><th>Module</th><th>Students</th><th>Teachers</th><th>Parents &amp; guardians</th></tr></thead>
      <tbody>${modules.map((m) => html`<tr class="module-row">
        <td><strong>${m.label}</strong></td>
        <td>${toggle(m.id, 'student', config[m.id]?.student !== false, !editable)}<div class="desc">${m.student}</div></td>
        <td>${toggle(m.id, 'teacher', config[m.id]?.teacher !== false, !editable)}<div class="desc">${m.teacher}</div></td>
        <td>${m.guardian ? html`${toggle(m.id, 'guardian', config[m.id]?.guardian !== false, !editable)}<div class="desc">${m.guardian}</div>` : html`<span class="muted small">Not offered to parents</span>`}</td>
      </tr>`)}</tbody>
    </table></div>
    <p class="hint">Parents and guardians also only see what each link to a student allows (under Parents & guardians). Changes apply the next time someone opens a page. Turning a module off never deletes anything; turning it back on shows everything again.</p>
    <h2 class="sub-h">Academic</h2>
    <div class="card"><table class="table no-stack"><thead><tr><th>Module</th><th>For the registrar's office</th></tr></thead>
      <tbody><tr class="module-row"><td><strong>Basic education records</strong></td>
        <td><label class="switch"><input type="checkbox" id="basic-ed" ${basicEd.enabled ? 'checked' : ''} ${editable ? '' : 'disabled'} /><span class="track"></span><span class="state">${basicEd.enabled ? 'On' : 'Off'}</span></label>
          <div class="desc">The laboratory high school in Academic: learners of Grades 7 to 12, quarterly grades on the DepEd scale, and the SF10 (Learner's Permanent Academic Record, formerly Form 137). Off until the school decides that ATLAS keeps these records. The learners are minors: only accounts with <strong>Basic education records</strong> (the registrar; Roles &amp; permissions) see them, and every SF10 opened is in the audit trail.${basicEd.learners ? ` ${basicEd.learners} learner record${basicEd.learners === 1 ? ' is' : 's are'} kept.` : ''}</div></td></tr></tbody>
    </table></div>
    <p class="hint">Tip: switch <strong>Enrollment</strong> off for students outside enrollment season so only the registrar can add or drop classes.</p>`);

  el.querySelector('#basic-ed').addEventListener('change', async (e) => {
    const input = e.target;
    try {
      const saved = await api.put('/api/admin/basic-ed', { enabled: input.checked });
      input.parentElement.querySelector('.state').textContent = saved.enabled ? 'On' : 'Off';
      toast(`Basic education records are now ${saved.enabled ? 'on: the registrar sees Basic education in Academic' : 'off. Nothing was deleted'}.`);
    } catch (err) {
      input.checked = !input.checked;
      toast(err.message, 'error');
    }
  });
  el.querySelectorAll('input[data-module]').forEach((input) => input.addEventListener('change', async () => {
    const next = structuredClone(config);
    next[input.dataset.module] = { ...next[input.dataset.module], [input.dataset.role]: input.checked };
    try {
      const saved = await api.put('/api/admin/modules', { config: next });
      Object.assign(config, saved.config);
      input.parentElement.querySelector('.state').textContent = input.checked ? 'On' : 'Off';
      const m = modules.find((x) => x.id === input.dataset.module);
      toast(`${m.label} is now ${input.checked ? 'on' : 'off'} for ${input.dataset.role === 'guardian' ? 'parents & guardians' : `${input.dataset.role}s`}.`);
    } catch (err) {
      input.checked = !input.checked;
      toast(err.message, 'error');
    }
  }));
}

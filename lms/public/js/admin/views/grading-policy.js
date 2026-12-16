// Admin panel → Activity types & grading: the school's activity types and weights (settings.js),
// and the grading policy (LMS-PL-10): whether the school sets the weights for every class or each
// teacher sets their class's within limits, and the policy each term keeps from its first day.
import { api } from '../../api.js';
import { html, mount, toast, modal, fmtDate, fmtDateTime, badge } from '../../ui.js';
import { icon } from '../../icons.js';
import { gradingView } from './settings.js';

export async function gradingPolicyView(el) {
  mount(el, html`<div id="gp-types"></div><div id="gp-policy"></div>`);
  await gradingView(el.querySelector('#gp-types'));
  await policyPart(el.querySelector('#gp-policy'));
}

async function policyPart(el) {
  const v = await api.get('/api/admin/grading-policy');
  const dis = v.canEdit ? '' : 'disabled';
  const p = structuredClone(v.policy);
  const active = v.types.filter((x) => x.active !== false);
  const lim = (id) => (p.limits[id] ||= { min: 0, max: 100, required: false });
  const render = () => {
    const needed = active.filter((x) => p.limits[x.id]?.required).reduce((s, x) => s + (Number(p.limits[x.id].min) || 0), 0);
    mount(el, html`
      <section class="card" style="margin-top:16px" id="policy">
        <h2>Who sets the weights</h2>
        <fieldset class="brand-modes"><legend>Grading policy</legend>
          ${Object.entries(v.modes).map(([k, label]) => html`<label class="brand-mode"><input type="radio" name="mode" value="${k}" ${p.mode === k ? 'checked' : ''} ${dis} /><span><strong>${k === 'school' ? 'The school (default)' : 'Each teacher, within limits'}</strong><small>${label}.</small></span></label>`)}
        </fieldset>
        ${p.mode === 'class' ? html`
          <h3 style="margin-top:16px">Limits for each type</h3>
          <p class="muted small">A class's weights must add up to 100%. Each type a teacher keeps must be within its range; a required type must be in every class. The school's own weights above are what a class gets until its teacher sets its own, so they must be within the ranges too.</p>
          <div class="scroll-x"><table class="table" id="limits">
            <thead><tr><th>Activity type</th><th class="num">School weight</th><th>Lowest %</th><th>Highest %</th><th>Required</th></tr></thead>
            <tbody>${active.map((x) => html`<tr data-id="${x.id}">
              <td>${x.name}</td><td class="num">${x.weight}%</td>
              <td><input type="number" data-l="min" min="0" max="100" step="0.5" value="${lim(x.id).min}" style="width:90px" aria-label="${x.name}: lowest %" ${dis} /></td>
              <td><input type="number" data-l="max" min="0" max="100" step="0.5" value="${lim(x.id).max}" style="width:90px" aria-label="${x.name}: highest %" ${dis} /></td>
              <td><label class="switch"><input type="checkbox" data-l="required" ${lim(x.id).required ? 'checked' : ''} ${dis} /><span class="track"></span>${lim(x.id).required ? 'Required' : 'Optional'}</label></td></tr>`)}</tbody>
            <tfoot><tr><td colspan="5" class="muted">${needed ? `Required types need at least ${needed}% together.` : 'No type is required.'}</td></tr></tfoot>
          </table></div>
          <div class="grid" style="margin-top:12px">
            <label class="field check"><input type="checkbox" id="allowFree" ${p.allowFree ? 'checked' : ''} ${dis} /> <span>Teachers may add types of their own (e.g. Laboratory, Recitation)</span></label>
            ${p.allowFree ? html`
              <label class="field"><span>Their lowest share %</span><input type="number" id="freeMin" min="0" max="100" step="0.5" value="${p.freeMin}" ${dis} /></label>
              <label class="field"><span>Their highest share %</span><input type="number" id="freeMax" min="0" max="100" step="0.5" value="${p.freeMax}" ${dis} /></label>` : ''}
            <label class="field"><span>Most types in one class</span><input type="number" id="maxTypes" min="2" max="12" step="1" value="${p.maxTypes}" ${dis} /></label>
          </div>` : html`<p class="muted" style="margin-top:12px">Every class uses the types and weights above. Teachers see them in each class's Grades tab and cannot change them.</p>`}
        <div class="notice" style="margin-top:12px">${icon('lock')}<p>A term keeps the policy (and the types and weights) in force on its <strong>first day of classes</strong>: a change here applies to terms that have not started. A class's own weights lock when its teacher gives the first final grade or submits the grade sheet.</p></div>
        ${v.canEdit ? html`<div class="actions" style="margin-top:12px"><span class="spacer"></span><button class="btn primary" id="save-policy">Save policy</button></div>` : html`<div class="notice">${icon('shield')}<p>Only administrators who can change settings can change the policy.</p></div>`}
      </section>
      <section class="card" style="margin-top:16px" id="terms">
        <h2>The policy each term keeps</h2>
        <div class="scroll-x"><table class="table">
          <thead><tr><th>Term</th><th>Classes start</th><th>Policy</th><th class="num">Classes with own weights</th><th></th></tr></thead>
          <tbody>${v.terms.length ? v.terms.map((t) => html`<tr>
            <td>${t.name} ${t.current ? badge('Current', 'ok') : ''}</td>
            <td>${t.startDate ? fmtDate(t.startDate) : '—'}</td>
            <td>${t.kept ? html`<strong>${t.kept.mode === 'class' ? 'Teachers set weights' : 'School sets weights'}</strong><br /><span class="muted small">Kept from ${t.kept.frozenOn ? fmtDate(t.kept.frozenOn) : 'its start'}. ${t.kept.mode === 'class' ? t.kept.describe : ''} Weights: ${t.kept.weights}.</span>${t.kept.history.length ? html`<br /><span class="muted small">Re-applied ${t.kept.history.length}×, last ${fmtDateTime(t.kept.history.at(-1).at)} by ${t.kept.history.at(-1).by}: ${t.kept.history.at(-1).reason}</span>` : ''}` : html`<span class="muted">Not started: takes the policy in force on its first day of classes.</span>`}</td>
            <td class="num">${t.ownWeights}</td>
            <td class="row-actions">${v.canEdit && t.started ? (t.lockedSheets ? html`<span class="muted small">${t.lockedSheets} grade sheet${t.lockedSheets === 1 ? '' : 's'} submitted</span>` : html`<button class="btn sm" data-reapply="${t.id}">Re-apply current policy</button>`) : ''}</td></tr>`) : html`<tr><td colspan="5" class="muted">No terms yet.</td></tr>`}</tbody>
        </table></div>
      </section>`);
    el.querySelectorAll('[name=mode]').forEach((r) => r.addEventListener('change', () => {
      p.mode = r.value;
      render();
    }));
    el.querySelectorAll('[data-l]').forEach((input) => input.addEventListener(input.type === 'checkbox' ? 'change' : 'input', () => {
      const l = lim(input.closest('[data-id]').dataset.id);
      if (input.type === 'checkbox') {
        l.required = input.checked;
        render();
      } else l[input.dataset.l] = input.value === '' ? '' : Number(input.value);
    }));
    el.querySelector('#allowFree')?.addEventListener('change', (e) => {
      p.allowFree = e.target.checked;
      render();
    });
    for (const k of ['freeMin', 'freeMax', 'maxTypes']) el.querySelector(`#${k}`)?.addEventListener('input', (e) => (p[k] = e.target.value === '' ? '' : Number(e.target.value)));
    el.querySelector('#save-policy')?.addEventListener('click', async () => {
      try {
        const limits = Object.fromEntries(Object.entries(p.limits).filter(([id]) => active.some((x) => x.id === id)));
        await api.put('/api/admin/grading-policy', { mode: p.mode, allowFree: p.allowFree, freeMin: p.freeMin, freeMax: p.freeMax, maxTypes: p.maxTypes, limits });
        toast('Grading policy saved. Terms that have not started will use it.');
        policyPart(el);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    el.querySelectorAll('[data-reapply]').forEach((b) => b.addEventListener('click', () => {
      const t = v.terms.find((x) => x.id === b.dataset.reapply);
      modal({
        title: `Re-apply the policy to ${t.name}`,
        subtitle: 'For a term that started before the policy was set up, or when the school decides to change it mid-term.',
        body: html`<p>${t.name} has kept the policy in force when its classes started. Re-applying puts the school's <strong>current</strong> policy, types and weights in its place. A class whose own weights do not fit goes back to the school's weights, and its teacher is told.</p>
          <label class="field"><span>Why (kept in the audit trail and shown here)</span><textarea name="reason" rows="3" required minlength="10" maxlength="500" placeholder="e.g. Academic Council resolution of 12 August"></textarea></label>`,
        submitLabel: 'Re-apply',
        onSubmit: async (form) => {
          const r = await api.post(`/api/admin/grading-policy/terms/${t.id}/reapply`, { reason: form.reason.value });
          toast(r.reset ? `Re-applied. ${r.reset} class${r.reset === 1 ? '' : 'es'} went back to the school's weights.` : 'Re-applied.');
          policyPart(el);
        },
      });
    }));
  };
  render();
}

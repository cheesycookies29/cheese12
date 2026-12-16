// A class's Grades tab: how the grade is weighted (LMS-PL-10). Students see each activity type's
// weight and their own percentage in it; the teacher sees the same and, when the term's policy lets
// teachers set weights, sets the class's own within the school's limits (checked here as they type
// with the same rules the server applies).
import { api } from '../../api.js';
import { html, mount, modal, toast, fmtDate, fmtDateTime, confirmDialog } from '../../ui.js';
import { icon } from '../../icons.js';
import { checkClassTypes } from '/shared/grading-policy.js';

// Puts the card at the top of the Grades tab (`el`), above what the tab already shows.
export async function classWeights(el, c, onChange) {
  let g;
  try {
    g = await api.get(`/api/classes/${c.id}/grading`);
  } catch {
    return; // the Grades tab still works without it
  }
  const box = document.createElement('section');
  box.className = 'card';
  box.id = 'class-weights';
  box.style.marginBottom = '16px';
  el.prepend(box);
  const teacher = c.role === 'teacher';
  const by = g.source === 'class' ? (teacher ? `Set by you${g.setAt ? ` on ${fmtDate(g.setAt.slice(0, 10))}` : ''}` : 'Set by your teacher, within the school\'s limits') : 'Set by the school';
  const pct = (id) => g.mine?.[id]?.percent;
  mount(box, html`
    <h2>How ${teacher ? 'the' : 'your'} grade is weighted</h2>
    <p class="muted small">${by}. ${g.weighted ? 'Each activity type\'s percentage is worked out from its scored work, then combined by weight; a type with no scored work yet is left out and the other weights are scaled up.' : 'Every point counts the same: the running grade is points scored ÷ points possible.'}</p>
    ${g.weighted ? html`<div class="scroll-x"><table class="table">
      <thead><tr><th>Activity type</th><th class="num">Weight</th><th class="num">${teacher ? 'Activities' : 'Your score so far'}</th></tr></thead>
      <tbody>${g.types.map((x) => html`<tr><td>${x.name}${x.own ? html` <span class="badge quiet">This class</span>` : ''}</td><td class="num"><strong>${x.weight}%</strong></td>
        <td class="num">${teacher ? g.used?.[x.id] || 0 : pct(x.id) != null ? `${pct(x.id)}%` : html`<span class="muted">nothing scored yet</span>`}</td></tr>`)}</tbody>
    </table></div>` : ''}
    ${teacher ? html`
      <p class="muted small" style="margin-top:8px">${g.policy.mode === 'class' ? g.policy.describe : 'The school sets the activity types and weights for this term.'}${g.policy.frozenOn ? ` The term keeps this policy from ${fmtDate(g.policy.frozenOn)}.` : ''}</p>
      ${g.lock ? html`<p class="notice">${icon('lock', 15)} ${g.lock}</p>` : ''}
      ${g.canEdit ? html`<div class="actions" style="margin-top:8px">
        <button class="btn" id="set-weights">${icon('edit', 15)} Set this class's weights</button>
        ${g.source === 'class' ? html`<button class="btn ghost" id="school-weights">Use the school's weights</button>` : ''}</div>` : ''}
      ${g.history?.length ? html`<details style="margin-top:10px"><summary>Changes (${g.history.length})</summary><ul class="small">${g.history.map((h) => html`<li>${fmtDateTime(h.at)} · ${h.by}: ${h.from} → ${h.to}${h.scoresBefore ? html` · <strong>after ${h.scoresBefore} scores</strong>: ${h.reason}` : ''}</li>`)}</ul></details>` : ''}` : ''}`);
  if (!teacher) return;
  const saved = (msg) => {
    toast(msg);
    onChange?.();
  };
  box.querySelector('#set-weights')?.addEventListener('click', () => weightsDialog(c, g, () => saved('Weights saved.')));
  box.querySelector('#school-weights')?.addEventListener('click', async () => {
    if (g.scores) {
      modal({
        title: 'Use the school\'s weights',
        body: html`<p>${g.scores} scores are already recorded: say why the weights change. Your students are told, and the dean sees it on the grade sheet.</p><label class="field"><span>Reason</span><textarea name="reason" rows="3" required minlength="10" maxlength="500"></textarea></label>`,
        submitLabel: 'Use the school\'s weights',
        onSubmit: async (f) => {
          await api.put(`/api/classes/${c.id}/grading`, { reset: true, reason: f.reason.value });
          saved('The class now uses the school\'s weights.');
        },
      });
      return;
    }
    if (!(await confirmDialog('Use the school\'s activity types and weights in this class again?', { confirmLabel: 'Use the school\'s weights', danger: false }))) return;
    try {
      await api.put(`/api/classes/${c.id}/grading`, { reset: true });
      saved('The class now uses the school\'s weights.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function weightsDialog(c, g, onDone) {
  const pol = g.policy;
  const policy = { mode: 'class', limits: Object.fromEntries(pol.schoolTypes.map((x) => [x.id, { min: x.min, max: x.max, required: x.required }])), allowFree: pol.allowFree, freeMin: pol.freeMin, freeMax: pol.freeMax, maxTypes: pol.maxTypes };
  const school = pol.schoolTypes.map((x) => ({ ...x, active: true }));
  const current = new Map(g.types.map((x) => [x.id, x]));
  const rows = [
    ...school.map((x) => ({ id: x.id, name: x.name, on: x.required || current.has(x.id), weight: current.get(x.id)?.weight ?? x.weight, min: x.min, max: x.max, required: x.required, used: g.used?.[x.id] || 0 })),
    ...g.types.filter((x) => x.own).map((x) => ({ own: true, name: x.name, on: true, weight: x.weight, used: g.used?.[x.id] || 0 })),
  ];
  let reason = '';
  const list = () => rows.filter((r) => r.on).map((r) => (r.own ? { name: r.name, weight: r.weight } : { id: r.id, weight: r.weight }));
  const { form } = modal({
    title: `Weights for ${c.course.code} ${c.name}`,
    subtitle: 'Within the school\'s limits. The weights must add up to 100%.',
    wide: true,
    body: html`<div id="w-body"></div>`,
    submitLabel: 'Save weights',
    onSubmit: async () => {
      const check = checkClassTypes(policy, school, list());
      if (check.problems.length) throw new Error(check.problems.join(' '));
      await api.put(`/api/classes/${c.id}/grading`, { types: list(), reason });
      onDone();
    },
  });
  const bodyEl = form.querySelector('#w-body');
  const draw = () => {
    const check = checkClassTypes(policy, school, list());
    mount(bodyEl, html`
      <div class="scroll-x"><table class="table">
        <thead><tr><th>Use</th><th>Activity type</th><th>Weight %</th><th>Allowed</th></tr></thead>
        <tbody>${rows.map((r, i) => html`<tr data-i="${i}">
          <td><input type="checkbox" data-on ${r.on ? 'checked' : ''} ${r.required || r.used ? 'disabled' : ''} aria-label="Use ${r.name || 'this type'}" /></td>
          <td>${r.own ? html`<input data-name value="${r.name}" maxlength="60" placeholder="e.g. Laboratory" aria-label="Type name" ${r.used ? 'disabled' : ''} />` : r.name}${r.required ? html` <span class="badge quiet">Required</span>` : ''}${r.used ? html`<br /><small class="muted">${r.used} activit${r.used === 1 ? 'y' : 'ies'}</small>` : ''}</td>
          <td><input type="number" data-w min="0" max="100" step="0.5" value="${r.weight}" style="width:90px" aria-label="${r.name || 'Type'}: weight %" ${r.on ? '' : 'disabled'} /></td>
          <td class="muted small">${r.own ? `${pol.freeMin}–${pol.freeMax}%` : `${r.min}–${r.max}%`}${r.own && !r.used ? html` <button type="button" class="icon-btn danger" data-rm aria-label="Remove">${icon('trash', 14)}</button>` : ''}</td></tr>`)}</tbody>
        <tfoot><tr><td></td><td><strong>Total</strong></td><td><strong class="${check.total === 100 ? '' : 'warn'}">${check.total}%</strong></td><td></td></tr></tfoot>
      </table></div>
      ${pol.allowFree ? html`<button type="button" class="btn sm" id="add-own" style="margin-top:8px">${icon('plus', 15)} Add a type of your own</button>` : ''}
      ${check.problems.length ? html`<ul role="alert" class="form-error" style="display:block;margin-top:10px">${check.problems.map((p) => html`<li>${p}</li>`)}</ul>` : html`<p class="notice ok" style="margin-top:10px">${icon('check', 15)} Within the school's limits.</p>`}
      ${g.scores ? html`<label class="field" style="margin-top:10px"><span>Why the weights change (${g.scores} scores are already recorded)</span><textarea name="reason" rows="2" required minlength="10" maxlength="500" placeholder="Your students are told, and the dean sees it on the grade sheet.">${reason}</textarea></label>` : ''}`);
    bodyEl.querySelector('[name=reason]')?.addEventListener('input', (e) => (reason = e.target.value));
    bodyEl.querySelectorAll('[data-on]').forEach((b) => b.addEventListener('change', () => { rows[Number(b.closest('[data-i]').dataset.i)].on = b.checked; draw(); }));
    bodyEl.querySelectorAll('[data-w]').forEach((b) => b.addEventListener('change', () => { rows[Number(b.closest('[data-i]').dataset.i)].weight = b.value === '' ? '' : Number(b.value); draw(); }));
    bodyEl.querySelectorAll('[data-name]').forEach((b) => b.addEventListener('change', () => { rows[Number(b.closest('[data-i]').dataset.i)].name = b.value; draw(); }));
    bodyEl.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { rows.splice(Number(b.closest('[data-i]').dataset.i), 1); draw(); }));
    bodyEl.querySelector('#add-own')?.addEventListener('click', () => { rows.push({ own: true, name: '', on: true, weight: pol.freeMin, used: 0 }); draw(); });
  };
  draw();
}

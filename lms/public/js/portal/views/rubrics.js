// Rubrics (LMS-PL-16): the teacher's rubric bank and builder, the rubric as students see it, and the
// marking grid (a level per criterion, a comment for any). Used by assignments and essay questions.
import { api } from '../../api.js';
import { html, mount, modal, toast, confirmDialog, empty, fmtDate } from '../../ui.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { rubricTotal, rubricPoints, RUBRIC_LIMITS } from '/shared/rubric.js';

const pts = (n) => `${n} pt${n === 1 ? '' : 's'}`;
const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const blankLevels = () => [['Excellent', 4], ['Good', 3], ['Fair', 2], ['Needs work', 1]].map(([title, points]) => ({ id: newId(), title, points, description: '' }));
const blankCriterion = () => ({ id: newId(), title: '', description: '', levels: blankLevels() });

// ----- Showing and marking -----
// marks: { levels, comments } already given (shown ticked). name: makes it a form (radio buttons and a
// comment box per criterion), named `${name}-<criterion id>` and `${name}-c-<criterion id>`.
export function rubricGrid(rubric, { marks = null, name = '' } = {}) {
  const chosen = marks?.levels || {};
  return html`<div class="rubric" ${name ? html`data-rubric="${name}"` : ''}>
    ${rubric.criteria.map((c) => html`<div class="rubric-crit">
      <div class="rubric-what"><strong>${c.title}</strong>${c.description ? html`<small>${c.description}</small>` : ''}</div>
      <div class="rubric-levels" role="${name ? 'radiogroup' : 'list'}" aria-label="${c.title}">${c.levels.map((l) => (name
        ? html`<label class="rubric-level pick"><input type="radio" name="${name}-${c.id}" value="${l.id}" ${chosen[c.id] === l.id ? 'checked' : ''} /><span class="rl-head"><strong>${l.title}</strong><em>${pts(l.points)}</em></span>${l.description ? html`<small>${l.description}</small>` : ''}</label>`
        : html`<div class="rubric-level ${chosen[c.id] === l.id ? 'on' : ''}" role="listitem"><span class="rl-head"><strong>${l.title}</strong><em>${pts(l.points)}</em></span>${l.description ? html`<small>${l.description}</small>` : ''}${chosen[c.id] === l.id ? html`<span class="badge green">${icon('check', 12)} Given</span>` : ''}</div>`))}</div>
      ${name ? html`<input class="rubric-note" name="${name}-c-${c.id}" value="${marks?.comments?.[c.id] || ''}" placeholder="Comment on ${c.title.toLowerCase()} (optional)" aria-label="Comment on ${c.title}" maxlength="1000" />`
        : marks?.comments?.[c.id] ? html`<p class="rubric-said">${icon('comment', 14)} ${marks.comments[c.id]}</p>` : ''}
    </div>`)}
  </div>`;
}

// What the teacher chose in a marking grid: { levels, comments }.
export function readMarks(root, rubric, name) {
  const levels = {};
  const comments = {};
  for (const c of rubric.criteria) {
    const v = root.querySelector(`input[name="${name}-${c.id}"]:checked`)?.value;
    if (v) levels[c.id] = v;
    const note = root.querySelector(`[name="${name}-c-${c.id}"]`)?.value.trim();
    if (note) comments[c.id] = note;
  }
  return { levels, comments };
}

// "17 of 20 rubric points → 42.5 of 50", kept current as levels are chosen. onChange(result) is told too.
export function watchMarks(root, rubric, name, { points, scale, out, onChange = () => {} }) {
  const show = () => {
    const r = rubricPoints(rubric, readMarks(root, rubric, name).levels, points, scale);
    const picked = Object.keys(readMarks(root, rubric, name).levels).length;
    if (out) out.textContent = !picked ? `Choose a level for each of the ${rubric.criteria.length} criteria.` : `${r.raw} of ${r.total} rubric points${scale && r.total !== points ? ` = ${r.score} of ${points}` : ''}${r.complete ? '' : ` · ${rubric.criteria.length - picked} still to choose`}`;
    onChange(r, picked);
  };
  root.querySelectorAll(`[data-rubric="${name}"] input[type=radio]`).forEach((i) => i.addEventListener('change', show));
  show();
}

// The rubric as a card: for students before handing in, and marked once their work is scored.
export const rubricCard = (rubric, { marks = null, points = null, heading = 'Rubric' } = {}) => html`<section class="card rubric-card">
  <div class="card-head"><h2>${icon('table')} ${heading}: ${rubric.title}</h2>
    <span class="muted">${marks ? html`<strong>${marks.raw} of ${marks.total}</strong> rubric points` : html`${rubric.total ?? rubricTotal(rubric)} rubric points`}${points != null && rubric.scale !== false && (rubric.total ?? rubricTotal(rubric)) !== points ? ` · counted out of ${points}` : ''}</span></div>
  ${rubric.description ? html`<p class="muted" style="margin-top:-4px">${rubric.description}</p>` : ''}
  ${rubricGrid(rubric, { marks })}
  ${marks ? '' : html`<p class="hint" style="margin-top:10px">Your teacher marks one level for each criterion. Read them before you start.</p>`}
</section>`;

// ----- The builder -----
export function rubricDialog(existing, onDone) {
  const state = existing
    ? { title: existing.title, description: existing.description || '', offer: existing.share !== 'private', criteria: structuredClone(existing.criteria) }
    : { title: '', description: '', offer: false, criteria: [blankCriterion(), blankCriterion()] };
  const { form } = modal({
    title: existing ? 'Edit rubric' : 'New rubric',
    subtitle: 'Criteria down the page, levels across. Each level has points and says what work at that level looks like.',
    wide: true,
    className: 'rubric-modal',
    body: html`<div class="stack tight">
      <div class="grid two">
        <label class="field"><span>Title<em>*</em></span><input name="title" value="${state.title}" maxlength="200" placeholder="e.g. Written reflection" required /></label>
        <label class="field"><span>What it is for</span><input name="description" value="${state.description}" maxlength="2000" /></label>
      </div>
      <div id="crits"></div>
      <div class="actions"><button type="button" class="btn sm" id="add-crit">${icon('plus', 14)} Add a criterion</button><span class="spacer"></span><strong id="rubric-total"></strong></div>
      <label class="field check"><input type="checkbox" name="offer" ${state.offer ? 'checked' : ''} /> <span>Offer this rubric to the school. An administrator decides whether every teacher gets it.${existing?.share === 'school' ? ' It is shared with every teacher now.' : ''}</span></label>
      ${existing?.uses ? html`<p class="hint">Used on ${existing.uses} activit${existing.uses === 1 ? 'y' : 'ies'}. Those keep the rubric as it was when it was attached: changes here are for new uses.</p>` : ''}
    </div>`,
    submitLabel: existing ? 'Save rubric' : 'Create rubric',
    async onSubmit(f) {
      const body = { title: f.querySelector('[name=title]').value, description: f.querySelector('[name=description]').value, offer: f.querySelector('[name=offer]').checked, criteria: state.criteria };
      const saved = await (existing ? api.put(`/api/rubrics/${existing.id}`, body) : api.post('/api/rubrics', body));
      toast('Rubric saved.');
      onDone?.(saved);
    },
  });
  const box = form.querySelector('#crits');
  const total = () => (form.querySelector('#rubric-total').textContent = `${rubricTotal(state)} points in all`);
  function render() {
    mount(box, html`${state.criteria.map((c, i) => html`<section class="rubric-edit" data-c="${i}">
      <header><span class="qn">${i + 1}</span>
        <input data-f="title" value="${c.title}" placeholder="Criterion, e.g. Organization" aria-label="Criterion ${i + 1}" maxlength="200" />
        <button type="button" class="icon-btn" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up', 15)}</button>
        <button type="button" class="icon-btn" data-act="down" ${i === state.criteria.length - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down', 15)}</button>
        <button type="button" class="icon-btn danger" data-act="del" ${state.criteria.length === 1 ? 'disabled' : ''} aria-label="Remove criterion">${icon('trash', 15)}</button></header>
      <input data-f="description" value="${c.description}" placeholder="What you look for (optional)" aria-label="About criterion ${i + 1}" maxlength="1000" />
      <div class="rubric-edit-levels">${c.levels.map((l, j) => html`<div class="rubric-edit-level" data-l="${j}">
        <div class="rel-top"><input data-f="l-title" value="${l.title}" placeholder="Level" aria-label="Level ${j + 1} name" maxlength="100" /><input type="number" data-f="l-points" value="${l.points}" min="0" max="${RUBRIC_LIMITS.points}" step="0.5" aria-label="Points for level ${j + 1}" />
          <button type="button" class="icon-btn danger" data-act="del-level" ${c.levels.length <= 2 ? 'disabled' : ''} aria-label="Remove level">${icon('x', 14)}</button></div>
        <textarea data-f="l-description" placeholder="What work at this level looks like" aria-label="Level ${j + 1} description" maxlength="1000">${l.description}</textarea>
      </div>`)}</div>
      <button type="button" class="link" data-act="add-level" ${c.levels.length >= RUBRIC_LIMITS.levels ? 'disabled' : ''}>${icon('plus', 13)} Add a level</button>
    </section>`)}`);
    total();
  }
  render();
  box.addEventListener('input', (e) => {
    const card = e.target.closest('[data-c]');
    if (!card) return;
    const c = state.criteria[Number(card.dataset.c)];
    const f = e.target.dataset.f;
    const level = e.target.closest('[data-l]');
    if (f === 'title' || f === 'description') c[f] = e.target.value;
    else if (level) {
      const l = c.levels[Number(level.dataset.l)];
      if (f === 'l-points') {
        l.points = e.target.value === '' ? '' : Number(e.target.value);
        total();
      } else l[f.slice(2)] = e.target.value;
    }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const i = Number(b.closest('[data-c]').dataset.c);
    const c = state.criteria[i];
    const act = b.dataset.act;
    if (act === 'up' || act === 'down') {
      const j = act === 'up' ? i - 1 : i + 1;
      [state.criteria[i], state.criteria[j]] = [state.criteria[j], state.criteria[i]];
    } else if (act === 'del') state.criteria.splice(i, 1);
    else if (act === 'add-level') c.levels.push({ id: newId(), title: '', points: 0, description: '' });
    else if (act === 'del-level') c.levels.splice(Number(b.closest('[data-l]').dataset.l), 1);
    render();
  });
  form.querySelector('#add-crit').addEventListener('click', () => {
    if (state.criteria.length >= RUBRIC_LIMITS.criteria) return toast(`A rubric can have at most ${RUBRIC_LIMITS.criteria} criteria.`, 'error');
    // A new criterion starts with the same levels as the one above it (teachers usually keep one scale).
    const above = state.criteria.at(-1);
    state.criteria.push({ ...blankCriterion(), levels: above ? above.levels.map((l) => ({ id: newId(), title: l.title, points: l.points, description: '' })) : blankLevels() });
    render();
    box.lastElementChild?.querySelector('input')?.focus();
  });
}

// A read-only look at a rubric.
export const rubricPreview = (r) => modal({ title: r.title, subtitle: `${r.total ?? rubricTotal(r)} points${r.ownerName && !r.mine ? ` · by ${r.ownerName}` : ''}`, wide: true, submitLabel: null, body: html`${r.description ? html`<p class="muted">${r.description}</p>` : ''}${rubricGrid(r)}` });

// ----- The bank (My sections → Rubrics) -----
export async function rubricsView(el) {
  const list = await api.get('/api/rubrics');
  const mine = list.filter((r) => r.mine);
  const school = list.filter((r) => !r.mine);
  const redraw = () => rubricsView(el);
  const shareBadge = (r) => (r.share === 'school' ? html`<span class="badge green">Shared with every teacher</span>` : r.share === 'offered' ? html`<span class="badge amber" title="An administrator decides whether every teacher gets it.">Offered to the school</span>` : '');
  const row = (r) => html`<tr>
    <td><strong>${r.title}</strong>${r.description ? html`<small>${r.description}</small>` : ''}</td>
    <td>${r.criteria.length} × ${Math.max(...r.criteria.map((c) => c.levels.length))}</td>
    <td>${r.total}</td>
    <td>${r.mine ? html`${shareBadge(r)}${r.uses ? html`<small>On ${r.uses} activit${r.uses === 1 ? 'y' : 'ies'}</small>` : ''}` : html`${r.ownerName}`}</td>
    <td>${fmtDate((r.updatedAt || '').slice(0, 10))}</td>
    <td class="row-actions"><button class="btn sm" data-view="${r.id}">View</button>${r.mine ? html`<button class="btn sm" data-edit="${r.id}">Edit</button>` : ''}<button class="btn sm" data-copy="${r.id}">${r.mine ? 'Duplicate' : 'Copy to my rubrics'}</button>${r.mine ? html`<button class="icon-btn danger" data-del="${r.id}" aria-label="Delete ${r.title}">${icon('trash', 15)}</button>` : ''}</td></tr>`;
  const table = (rows, who) => html`<div class="card scroll-x"><table class="table"><thead><tr><th>Rubric</th><th>Criteria × levels</th><th>Points</th><th>${who}</th><th>Changed</th><th></th></tr></thead><tbody>${rows.map(row)}</tbody></table></div>`;
  mount(el, html`
    ${pageHead('Rubrics', 'Your rubric bank: build a rubric once, then attach it to assignments and essay questions.', html`<button class="btn primary" id="new">${icon('plus', 16)} New rubric</button>`)}
    ${mine.length ? table(mine, 'Sharing') : empty('No rubrics yet', 'Choose New rubric to build your first: criteria, levels, and the points for each level.')}
    ${school.length ? html`<h3>Shared by the school</h3>${table(school, 'By')}<p class="hint">Shared rubrics cannot be changed. Copy one to your rubrics to adapt it.</p>` : ''}
    <p class="hint" style="margin-top:12px">Attaching a rubric copies it into the activity. Changing or deleting a rubric here never changes work already graded with it.</p>`);
  const find = (id) => list.find((r) => r.id === id);
  el.querySelector('#new').addEventListener('click', () => rubricDialog(null, redraw));
  el.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => rubricPreview(find(b.dataset.view))));
  el.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => rubricDialog(find(b.dataset.edit), redraw)));
  el.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api.post(`/api/rubrics/${b.dataset.copy}/copy`);
      toast('Copied to your rubrics.');
      redraw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }));
  el.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const r = find(b.dataset.del);
    if (!(await confirmDialog(`Delete “${r.title}” from your rubrics?${r.uses ? ' Activities that use it keep their copy.' : ''}`))) return;
    await api.del(`/api/rubrics/${r.id}`);
    redraw();
  }));
}

// ----- Attaching to an assignment -----
export async function attachRubricDialog(a, onDone) {
  const list = await api.get('/api/rubrics');
  if (!list.length && !a.rubric) {
    if (await confirmDialog('You have no rubrics yet. Build one under Rubrics, then come back to attach it.', { confirmLabel: 'Open Rubrics', danger: false, title: 'No rubrics yet' })) location.hash = '#/rubrics';
    return;
  }
  const { form } = modal({
    title: a.rubric ? 'Change the rubric' : 'Attach a rubric',
    subtitle: 'The rubric is copied into this activity. Students see it before they hand in, and their marked copy once you score them.',
    wide: true,
    body: html`<div class="stack tight">
      <label class="field"><span>Rubric</span><select name="rubricId">
        <option value="">${a.rubric ? 'No rubric (remove it)' : 'Choose a rubric…'}</option>
        ${a.rubric && !list.some((r) => r.id === a.rubric.rubricId) ? html`<option value="${a.rubric.rubricId || '-'}" selected>${a.rubric.title} (attached)</option>` : ''}
        ${list.map((r) => html`<option value="${r.id}" ${r.id === a.rubric?.rubricId ? 'selected' : ''}>${r.title} · ${r.total} points${r.mine ? '' : ` · ${r.ownerName}`}</option>`)}
      </select></label>
      <label class="field check"><input type="checkbox" name="scale" ${a.rubric?.scale === false ? '' : 'checked'} /> <span>Scale to the activity's points (${a.points}). Unticked, the rubric's own points are the score.</span></label>
      <div id="rubric-peek"></div>
    </div>`,
    submitLabel: 'Save',
    async onSubmit(f) {
      const rubricId = f.querySelector('[name=rubricId]').value;
      if (rubricId === (a.rubric?.rubricId || '-') && !list.some((r) => r.id === rubricId) && a.rubric) return; // kept as it is
      await api.put(`/api/assignments/${a.id}/rubric`, { rubricId: rubricId || null, scale: f.querySelector('[name=scale]').checked });
      toast(rubricId ? 'Rubric attached.' : 'Rubric removed.');
      onDone?.();
    },
  });
  const peek = () => {
    const r = list.find((x) => x.id === form.querySelector('[name=rubricId]').value) || (form.querySelector('[name=rubricId]').value ? a.rubric : null);
    mount(form.querySelector('#rubric-peek'), r ? rubricGrid(r) : '');
  };
  form.querySelector('[name=rubricId]').addEventListener('change', peek);
  peek();
}

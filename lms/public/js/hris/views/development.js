// Me → My development (server/hris-ld.js; shared/ld.js; HRIS requests PL-054 and PL-055): my yearly IDP
// (write, submit to HR), the open trainings at my campus and applying for one (or for an outside
// training) with the IDP item it serves, my applications (correct a returned one, withdraw), and my
// training records with "Add a past training" (Not verified until HR verifies it).
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, raw, mount, fmtDate, money, badge, toast, modal, confirmDialog, option, formData } from '../../ui.js';
import { prepareUpload, viewAttachment, ACCEPT } from '../attachments.js';
import { TRAINING_TYPES, TRAINING_MODES, IDP_EDITABLE, yearOf } from '/shared/ld.js';
import { appBadge, idpBadge, idpItemsTable, historyList, range, hoursText } from './ld.js';
import { myRatingsCard } from './performance.js';

export async function myDevelopmentView(el, _params, query) {
  const me = await api.get('/api/hris/me/ld');
  const years = [me.year, me.year + 1, me.year - 1];
  const year = years.includes(Number(query.year)) ? Number(query.year) : me.year;
  const idp = me.idps.find((i) => i.year === year) || null;
  const reload = () => myDevelopmentView(el, _params, query);
  const approvedIdp = (y) => me.idps.find((i) => i.year === y && i.status === 'approved') || null;
  const open = (a) => ['pending', 'returned', 'approved'].includes(a.status);

  mount(el, html`
    ${pageHead('My development', `Your Individual Development Plan (IDP), training applications and training records. ${me.settings.requireIdp ? 'A training application cites an item of your approved IDP for the year the training starts.' : ''}`, html`
      <button class="btn" id="add-past">${icon('plus', 16)} Add a past training</button>
      <button class="btn primary" id="apply">${icon('plus', 16)} Apply for a training</button>`)}
    <div id="dev">
    <div class="stats">
      <div class="card"><small>My IDP ${year}</small><strong>${idp ? idp.statusLabel : 'Not written'}</strong>${idp ? html`<span class="muted small">${idp.items.filter((x) => x.done).length} of ${idp.items.length} items done</span>` : ''}</div>
      <div class="card"><small>Applications open</small><strong>${me.applications.filter(open).length}</strong></div>
      <div class="card accent"><small>Training hours ${me.hours.year}</small><strong>${me.hours.hours}</strong><span class="muted small">${me.hours.trainings} verified record${me.hours.trainings === 1 ? '' : 's'}</span></div>
    </div>

    <section class="card">
      <div class="toolbar">
        <h2 style="margin:0">${icon('flag')} My IDP</h2>
        <select id="idp-year" aria-label="Year">${years.slice().sort().map((y) => option(y, y, y === year))}</select>
        ${idp ? idpBadge(idp) : ''}
      </div>
      ${idp?.status === 'returned' && idp.decisionNote ? html`<div class="notice"><p><strong>Returned by ${idp.decided?.byName || 'HR'}:</strong> ${idp.decisionNote}</p></div>` : ''}
      ${idp?.items.length ? idpItemsTable(idp.items) : html`<p class="muted">${idp ? 'No items yet.' : `You have no IDP for ${year} yet. Write it: the competencies you will develop, the objective, the development activity and a target date for each. Then submit it to HR.`}</p>`}
      <div class="actions" style="margin-top:12px">
        ${!idp || IDP_EDITABLE.includes(idp.status) ? html`<button class="btn" id="edit-idp">${icon('edit', 16)} ${idp ? 'Edit my IDP' : 'Write my IDP'}</button>` : ''}
        ${idp && IDP_EDITABLE.includes(idp.status) && idp.items.length ? html`<button class="btn primary" id="submit-idp">Submit to HR</button>` : ''}
      </div>
      ${idp?.status === 'submitted' ? html`<p class="hint-line">With HR since ${fmtDate(String(idp.submittedAt).slice(0, 10))}. You can change it again if HR returns it.</p>` : ''}
      ${idp?.status === 'approved' ? html`<p class="hint-line">Approved by ${idp.decided?.byName || 'HR'}. An item is Done when a training application that cites it is completed. To change an approved IDP, ask HR to return it.</p>` : ''}
      ${idp?.history?.length ? html`<details><summary class="muted small">History</summary>${historyList(idp.history)}</details>` : ''}
    </section>

    <section class="card" id="my-ratings"></section>

    <section class="card">
      <h2>${icon('calendar')} Open trainings at ${me.campusName}</h2>
      ${me.trainings.length ? html`<div class="scroll-x"><table class="table">
        <thead><tr><th>Training</th><th>Dates and hours</th><th>Mode and venue</th><th class="num">Places</th><th></th></tr></thead>
        <tbody>${me.trainings.map((x) => html`<tr>
          <td><strong>${x.title}</strong><small class="block muted">${x.type} · ${x.provider}</small>${x.description ? html`<small class="block muted">${x.description}</small>` : ''}</td>
          <td>${range(x.startDate, x.endDate)}<small class="block muted">${hoursText(x.hours)}${x.cost ? ` · ${money(x.cost)}` : ''}</small></td>
          <td>${x.modeLabel}${x.venue ? html`<small class="block muted">${x.venue}</small>` : ''}</td>
          <td class="num">${x.free} of ${x.slots} free</td>
          <td class="row-actions">${x.mine ? html`${badge(x.mine.statusLabel, 'blue')}<small class="block muted">${x.mine.no}</small>` : html`<button class="btn primary sm" data-apply="${x.id}">Apply</button>`}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="muted">No trainings are open at your campus now. For a training outside the school, choose <strong>Apply for a training</strong> and describe it.</p>`}
    </section>

    <section class="card">
      <h2>${icon('inbox')} My applications</h2>
      ${me.applications.length ? html`<div class="scroll-x"><table class="table">
        <thead><tr><th>Training</th><th>IDP item</th><th>Reason</th><th>Status</th><th></th></tr></thead>
        <tbody>${me.applications.map((a) => html`<tr>
          <td>${a.training?.outside ? html`${badge('Outside', 'blue')} ` : ''}<strong>${a.training?.title || '—'}</strong><small class="block muted">${a.no}${a.training?.startDate ? ` · ${range(a.training.startDate, a.training.endDate)}` : ''}${a.training?.hours ? ` · ${hoursText(a.training.hours)}` : ''}</small></td>
          <td>${a.idpItem ? html`${a.idpItem.competency}<small class="block muted">IDP ${a.idpItem.idpYear}</small>` : html`<span class="muted">None</span>`}${a.idpProblem && a.status === 'returned' ? html`<small class="block warn-text">${a.idpProblem}</small>` : ''}</td>
          <td class="notes">${a.reason}</td>
          <td>${appBadge(a)}${a.decided?.byName && a.status !== 'pending' ? html`<small class="block muted">by ${a.decided.byName}${a.decisionNote ? html`: “${a.decisionNote}”` : ''}</small>` : ''}${a.completion ? html`<small class="block muted">${hoursText(a.completion.hours)} on your record</small>` : ''}</td>
          <td class="row-actions">${a.status === 'returned' ? html`<button class="link" data-resubmit="${a.id}">Correct and resubmit</button> ` : ''}${open(a) && !(a.status === 'approved' && a.training?.startDate <= me.today) ? html`<button class="link danger" data-withdraw="${a.id}">Withdraw</button>` : ''}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="muted">You have not applied for a training yet.</p>`}
    </section>

    <section class="card">
      <h2>${icon('book')} My training records</h2>
      ${me.records.length ? html`<div class="scroll-x"><table class="table">
        <thead><tr><th>Training</th><th>Dates</th><th class="num">Hours</th><th>Type</th><th>Source</th><th>Verified</th><th></th></tr></thead>
        <tbody>${me.records.map((r) => html`<tr>
          <td><strong>${r.title}</strong><small class="block muted">${r.provider}</small></td>
          <td>${range(r.startDate, r.endDate)}</td><td class="num">${r.hours}</td><td>${r.type}</td>
          <td>${r.source === 'atlas' ? 'Through ATLAS' : 'Added by you'}</td>
          <td>${r.verified ? badge('Verified', 'green') : badge('Not verified', 'amber')}</td>
          <td class="row-actions">${r.certificate ? html`<button class="link" data-cert="${r.id}">${icon('paperclip', 14)} Certificate</button> ` : ''}${!r.verified ? html`<button class="link" data-edit-record="${r.id}">Edit</button> <button class="link danger" data-remove-record="${r.id}">Remove</button>` : ''}</td>
        </tr>`)}</tbody></table></div>` : html`<p class="muted">No training records yet. Completed trainings appear here; add those you attended before with <strong>Add a past training</strong>.</p>`}
      <p class="hint-line">Hours count in the year the training started, once HR has verified the record.</p>
    </section>
    </div>`);

  myRatingsCard(el.querySelector('#my-ratings')).catch((err) => mount(el.querySelector('#my-ratings'), html`<p class="muted">${err.message}</p>`));
  el.querySelector('#idp-year').addEventListener('change', (e) => (location.hash = `#/me/development?year=${e.target.value}`));
  el.querySelector('#edit-idp')?.addEventListener('click', () => idpForm(year, idp, reload));
  el.querySelector('#submit-idp')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Submit your IDP for ${year} to HR? You cannot change it while HR reviews it.`, { confirmLabel: 'Submit', danger: false }))) return;
    try {
      await api.post(`/api/hris/me/ld/idps/${year}/submit`);
      toast('IDP submitted to HR.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  el.querySelector('#apply').addEventListener('click', () => applyForm({ me, approvedIdp, done: reload }));
  el.querySelector('#add-past').addEventListener('click', () => recordForm(null, reload));
  el.querySelector('#dev').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-apply], [data-resubmit], [data-withdraw], [data-cert], [data-edit-record], [data-remove-record]');
    if (!b) return;
    const d = b.dataset;
    if (d.apply) return applyForm({ me, approvedIdp, trainingId: d.apply, done: reload });
    if (d.resubmit) return applyForm({ me, approvedIdp, app: me.applications.find((a) => a.id === d.resubmit), done: reload });
    if (d.cert) return viewAttachment(`/api/hris/me/ld/records/${d.cert}/certificate`, 'Certificate').catch((err) => toast(err.message, 'error'));
    if (d.editRecord) return recordForm(me.records.find((r) => r.id === d.editRecord), reload);
    try {
      if (d.withdraw) {
        if (!(await confirmDialog('Withdraw this application?', { confirmLabel: 'Withdraw' }))) return;
        await api.post(`/api/hris/me/ld/applications/${d.withdraw}/cancel`);
        toast('Application withdrawn.');
      } else if (d.removeRecord) {
        if (!(await confirmDialog('Remove this training record?', { confirmLabel: 'Remove' }))) return;
        await api.del(`/api/hris/me/ld/records/${d.removeRecord}`);
        toast('Record removed.');
      }
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ----- My IDP: its items (competency, objective, development activity, target date) -----
// A Done item (a completed training application cites it) is locked: its competency, objective and
// activity stay as they were when the training was completed; only its target date can change.
function idpForm(year, idp, done) {
  const itemHtml = (it = {}) => {
    const lock = it.done ? 'readonly aria-readonly="true"' : '';
    // A development need from an IPCR rating (PL-056): its competency and objective are HR's, and it stays.
    const need = it.fromRating && !it.done ? 'readonly aria-readonly="true"' : lock;
    return html`<fieldset class="card idp-item" data-id="${it.id || ''}">
    ${it.done ? html`<p class="small">${badge('Done', 'green')} ${icon('lock', 14)} <span class="muted">Locked: ${it.doneBy?.no || 'a training'} was completed for this item, so its competency, objective and activity stay as they are. You can change its target date.</span></p>` : ''}
    ${it.fromRating && !it.done ? html`<p class="small">${badge('From the IPCR', 'amber')} ${icon('lock', 14)} <span class="muted">A development need HR added from your IPCR rating${it.fromIpcr ? ` for ${it.fromIpcr}` : ''}: it stays in your IDP, with its competency and objective. You can change its development activity and target date.</span></p>` : ''}
    <div class="grid two">
      <label class="field"><span>Competency to develop</span><input name="competency" value="${it.competency || ''}" maxlength="300" required ${raw(need)} /></label>
      <label class="field"><span>Target date</span><input type="date" name="targetDate" value="${it.targetDate || ''}" /></label>
      <label class="field"><span>Objective</span><input name="objective" value="${it.objective || ''}" maxlength="500" ${raw(need)} /></label>
      <label class="field"><span>Development activity</span><input name="activity" value="${it.activity || ''}" maxlength="500" placeholder="e.g. a training, coaching, a course" required ${raw(lock)} /></label>
    </div>
    ${it.done || it.fromRating ? '' : html`<div class="actions"><button type="button" class="link danger" data-remove-item>Remove this item</button></div>`}
  </fieldset>`;
  };
  const { form } = modal({
    title: `My IDP for ${year}`,
    subtitle: 'One item per competency you will develop this year. Save it as a draft; submit it to HR when it is ready.',
    wide: true,
    submitLabel: 'Save draft',
    body: html`<div id="idp-items">${(idp?.items?.length ? idp.items : [{}]).map(itemHtml)}</div>
      <button type="button" class="btn sm" id="add-item">${icon('plus', 14)} Add an item</button>`,
    async onSubmit(f) {
      const items = [...f.querySelectorAll('.idp-item')].map((x) => ({
        id: x.dataset.id || undefined,
        ...Object.fromEntries(['competency', 'objective', 'activity', 'targetDate'].map((k) => [k, x.querySelector(`[name=${k}]`).value])),
      }));
      await api.put(`/api/hris/me/ld/idps/${year}`, { items });
      toast('IDP saved as a draft.');
      done();
    },
  });
  const list = form.querySelector('#idp-items');
  form.querySelector('#add-item').addEventListener('click', () => list.insertAdjacentHTML('beforeend', String(itemHtml())));
  list.addEventListener('click', (e) => {
    if (e.target.closest('[data-remove-item]')) e.target.closest('.idp-item').remove();
  });
}

// ----- Apply (an open training, or an outside one), or correct a returned application -----
function applyForm({ me, approvedIdp, trainingId = '', app = null, done }) {
  const outsideApp = app && !app.trainingId;
  const v = app?.outside || {};
  const { form } = modal({
    title: app ? `Correct application ${app.no}` : 'Apply for a training',
    subtitle: me.settings.requireIdp ? 'Cite the item of your approved IDP that this training serves (for the year the training starts).' : 'Citing an item of your approved IDP is optional.',
    wide: true,
    submitLabel: app ? 'Resubmit' : 'Apply',
    body: html`
      ${app?.decisionNote ? html`<div class="notice"><p><strong>HR's note:</strong> ${app.decisionNote}</p></div>` : ''}
      ${app ? html`<p><strong>${app.training?.title}</strong> · ${app.training?.startDate ? range(app.training.startDate, app.training.endDate) : ''}</p>` : html`
      <label class="field"><span>Training</span><select name="trainingId">${me.trainings.filter((x) => !x.mine).map((x) => option(x.id, `${x.title} (${range(x.startDate, x.endDate)})`, x.id === trainingId))}<option value="" ${!trainingId && !me.trainings.some((x) => !x.mine) ? 'selected' : ''}>An outside training (describe it)</option></select></label>`}
      <div id="outside" ${outsideApp || (!app && !trainingId && !me.trainings.some((x) => !x.mine)) ? '' : 'hidden'}>
        <div class="grid two">
          <label class="field" style="grid-column:1/-1"><span>Title</span><input name="title" value="${v.title || ''}" maxlength="200" /></label>
          <label class="field"><span>Type</span><select name="type">${TRAINING_TYPES.map((k) => option(k, k, (v.type || 'Technical') === k))}</select></label>
          <label class="field"><span>Conducted or sponsored by</span><input name="provider" value="${v.provider || ''}" maxlength="200" /></label>
          <label class="field"><span>Mode</span><select name="mode">${TRAINING_MODES.map(([k, l]) => option(k, l, (v.mode || 'in-person') === k))}</select></label>
          <label class="field"><span>Venue (or platform)</span><input name="venue" value="${v.venue || ''}" maxlength="200" /></label>
          <label class="field"><span>Start date</span><input type="date" name="startDate" value="${v.startDate || ''}" /></label>
          <label class="field"><span>End date</span><input type="date" name="endDate" value="${v.endDate || ''}" /></label>
          <label class="field"><span>Hours</span><input type="number" name="hours" value="${v.hours ?? ''}" min="0.01" step="0.01" /></label>
          <label class="field"><span>Cost (₱)</span><input type="number" name="cost" value="${v.cost ?? 0}" min="0" step="0.01" /></label>
        </div>
      </div>
      <label class="field"><span>IDP item${me.settings.requireIdp ? '' : ' (optional)'}</span><select name="idpItemId" id="idp-item"></select><span class="hint" id="idp-hint"></span></label>
      <label class="field"><span>Why you want to attend</span><textarea name="reason" rows="3" maxlength="500" required>${app?.reason || ''}</textarea></label>`,
    async onSubmit(f) {
      const d = formData(f);
      const outside = !f.querySelector('#outside').hidden ? Object.fromEntries(['title', 'type', 'provider', 'mode', 'venue', 'startDate', 'endDate', 'hours', 'cost'].map((k) => [k, d[k]])) : null;
      const body = { idpItemId: d.idpItemId, reason: d.reason, ...(app ? (outside ? { outside } : {}) : d.trainingId ? { trainingId: d.trainingId } : { outside }) };
      await api.post(app ? `/api/hris/me/ld/applications/${app.id}/resubmit` : '/api/hris/me/ld/applications', body);
      toast(app ? 'Application resubmitted to HR.' : 'Application sent to HR.');
      done();
    },
  });
  // The IDP items offered: those of my approved IDP for the year the chosen training starts.
  const pick = form.querySelector('#idp-item');
  const hint = form.querySelector('#idp-hint');
  const startOf = () => {
    if (app?.training?.startDate && !outsideApp) return app.training.startDate;
    const sel = form.querySelector('[name=trainingId]');
    if (sel && sel.value) return me.trainings.find((x) => x.id === sel.value)?.startDate || '';
    return form.querySelector('[name=startDate]').value;
  };
  function fillItems() {
    const y = yearOf(startOf());
    const idp = y ? approvedIdp(y) : null;
    const current = pick.value || app?.idpItemId || '';
    mount(pick, html`${me.settings.requireIdp && idp ? '' : html`<option value="">${me.settings.requireIdp ? 'Pick an item' : 'No IDP item'}</option>`}${(idp?.items || []).map((it) => option(it.id, `${it.competency}: ${it.activity}${it.done ? ' (done)' : ''}`, it.id === current))}`);
    hint.textContent = !y ? 'Pick the training (or its start date) first.' : idp ? `From your approved IDP for ${y}.` : `You have no approved IDP for ${y}.${me.settings.requireIdp ? ' Write it under My IDP and submit it to HR; once approved, apply.' : ''}`;
  }
  form.querySelector('[name=trainingId]')?.addEventListener('change', (e) => {
    form.querySelector('#outside').hidden = Boolean(e.target.value);
    fillItems();
  });
  form.querySelector('[name=startDate]').addEventListener('change', fillItems);
  fillItems();
}

// ----- A past training I attended (Not verified until HR verifies it) -----
function recordForm(r, done) {
  const v = r || { type: 'Technical' };
  modal({
    title: r ? 'Edit past training' : 'Add a past training',
    subtitle: 'A training you attended before (PDS Section VII). HR verifies it; until then its hours do not count.',
    wide: true,
    submitLabel: r ? 'Save' : 'Add',
    body: html`<div class="grid two">
      <label class="field" style="grid-column:1/-1"><span>Title</span><input name="title" value="${v.title || ''}" maxlength="200" required /></label>
      <label class="field"><span>Type</span><select name="type">${TRAINING_TYPES.map((k) => option(k, k, v.type === k))}</select></label>
      <label class="field"><span>Conducted or sponsored by</span><input name="provider" value="${v.provider || ''}" maxlength="200" required /></label>
      <label class="field"><span>Start date</span><input type="date" name="startDate" value="${v.startDate || ''}" required /></label>
      <label class="field"><span>End date</span><input type="date" name="endDate" value="${v.endDate || ''}" required /></label>
      <label class="field"><span>Hours</span><input type="number" name="hours" value="${v.hours ?? ''}" min="0.01" step="0.01" required /><span class="hint">At most 24 a day, from the start date to the end date.</span></label>
      <label class="field"><span>Certificate (optional)</span><input type="file" name="file" accept="${ACCEPT}" />${r?.certificate ? html`<span class="hint">On file: ${r.certificate.name}. Choose a file to replace it.</span>` : html`<span class="hint">A PDF or a photo, up to 5 MB.</span>`}</label>
    </div>`,
    async onSubmit(f) {
      const d = formData(f);
      const file = f.querySelector('[name=file]').files[0];
      const body = { title: d.title, type: d.type, provider: d.provider, startDate: d.startDate, endDate: d.endDate, hours: d.hours, ...(file ? { certificate: await prepareUpload(file) } : {}) };
      if (r) await api.put(`/api/hris/me/ld/records/${r.id}`, body);
      else await api.post('/api/hris/me/ld/records', body);
      toast(r ? 'Record saved.' : 'Past training added. HR will verify it.');
      done();
    },
  });
}

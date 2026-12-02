// People → Performance (IPCR) and Rewards & recognition (server/hris-perf.js; shared/perf.js; HRIS requests PL-056
// and PL-058), the Performance and rewards card on the employee record, and the employee's own: My IPCR ratings
// (My development) and My awards (My HR record). Permission hris.performance; everything is for the campus HR is
// looking at.
//
// The IPCR is CBSUA's form, filled and rated by the supervisor. HR records its final rating here, with the signed
// form; a rating below the required rating needs a development need, which goes to the employee's IDP.
import { api } from '../../api.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';
import { html, mount, fmtDate, money, badge, toast, modal, confirmDialog, option, formData } from '../../ui.js';
import { prepareUpload, viewAttachment, ACCEPT } from '../attachments.js';
import { ADJECTIVAL, belowRequired, adjectivalOf, ratingText, requiredLabel, periodLabel, nextPeriod, idpYearFor } from '/shared/perf.js';

const ADJ_KIND = { outstanding: 'green', 'very-satisfactory': 'blue', satisfactory: 'gray', unsatisfactory: 'amber', poor: 'red' };
export const ratingBadge = (r) => badge(`${r.ratingText} · ${r.adjectivalLabel}`, ADJ_KIND[r.adjectival] || 'gray');
const fileInput = (name, label, current, hint) => html`<label class="field"><span>${label}</span><input type="file" name="${name}" accept="${ACCEPT}" />
  <span class="hint">${current ? html`Attached: ${current.name}. Choose a file to replace it. ` : ''}${hint}</span></label>`;
const readFile = async (form, name) => {
  const f = form.querySelector(`[name=${name}]`)?.files?.[0];
  return f ? prepareUpload(f) : null;
};
const TABS = [
  ['ratings', 'Ratings'],
  ['settings', 'Settings'],
];

// ---------- People → Performance (IPCR) ----------
export async function performanceView(el, _params, query) {
  const tab = TABS.some(([k]) => k === query.tab) ? query.tab : 'ratings';
  mount(el, html`
    ${pageHead('Performance (IPCR)', 'The final rating of each employee\'s IPCR for a rating period, with the signed form. A rating below the required rating adds a development need to the employee\'s IDP.')}
    <nav class="tabs">${TABS.map(([k, label]) => html`<a href="#/performance?tab=${k}" class="${k === tab ? 'active' : ''}">${label}</a>`)}</nav>
    <div id="tab-body"></div>`);
  const body = el.querySelector('#tab-body');
  if (tab === 'settings') return perfSettingsTab(body);
  return ratingsTab(body, query, () => performanceView(el, _params, query));
}

async function ratingsTab(el, query, reload) {
  const res = await api.get(`/api/hris/perf/ratings${query.period ? `?period=${encodeURIComponent(query.period)}` : ''}`);
  const f = { show: ['all', 'not-rated', 'below'].includes(query.show) ? query.show : 'all', q: query.q || '' };
  const go = (patch) => {
    const q = new URLSearchParams({ tab: 'ratings', period: res.period, show: f.show, ...patch });
    location.hash = `#/performance?${q}`;
  };
  function render() {
    const q = f.q.trim().toLowerCase();
    const list = res.rows.filter((r) => (f.show === 'all' || (f.show === 'not-rated' ? !r.rating : r.rating?.below)) && (!q || `${r.employeeName} ${r.employeeNo} ${r.department} ${r.position}`.toLowerCase().includes(q)));
    mount(el.querySelector('#pr-table'), list.length
      ? html`<table class="table">
          <thead><tr><th>Employee</th><th>Rating</th><th>Rated by</th><th>Development need</th><th></th></tr></thead>
          <tbody>${list.map((r) => html`<tr>
            <td><a href="#/employees/${r.employeeId}"><strong>${r.employeeName}</strong></a><small class="block muted">${[r.position, r.department].filter(Boolean).join(' · ')}</small></td>
            <td>${r.rating ? html`${ratingBadge(r.rating)}${r.rating.below ? html`<small class="block warn-text">Below ${res.requiredLabel}</small>` : ''}` : html`<span class="muted">Not rated</span>`}</td>
            <td>${r.rating ? html`${r.rating.rater}<small class="block muted">${fmtDate(r.rating.ratedOn)}${r.rating.form ? html` · <button type="button" class="link" data-form="${r.rating.id}">Signed IPCR</button>` : ' · no signed form'}</small>` : ''}</td>
            <td>${r.rating?.need ? html`${r.rating.need.competency}<small class="block muted">${r.rating.idpItem ? `IDP ${r.rating.idpItem.year}${r.rating.idpItem.done ? ' · Done' : ''}` : 'No longer in the IDP'}</small>` : html`<span class="muted">—</span>`}</td>
            <td class="row-actions"><button class="btn sm ${r.rating ? '' : 'primary'}" data-rate="${r.employeeId}">${r.rating ? 'Change' : 'Record'}</button></td>
          </tr>`)}</tbody>
        </table>`
      : html`<p class="muted" style="margin:12px 0">${res.rows.length ? 'No employees match.' : 'No active employees at this campus.'}</p>`);
  }
  mount(el, html`
    <div class="stats">
      <div class="card"><small>Rated</small><strong>${res.rated} of ${res.rows.length}</strong><span class="muted small">${res.periodLabel}</span></div>
      <div class="card"><small>Not rated</small><strong>${res.notRated}</strong></div>
      <div class="card ${res.below ? 'accent' : ''}"><small>Below ${res.requiredLabel}</small><strong>${res.settings.requiredRating === 'off' ? '—' : res.below}</strong><span class="muted small">${res.settings.requiredRating === 'off' ? 'The rule is off (Settings)' : `${res.withNeed} with a development need in the IDP`}</span></div>
    </div>
    <section class="card">
      <div class="toolbar">
        <select id="period" aria-label="Rating period">${res.periods.map((p) => option(p.id, p.label, p.id === res.period))}</select>
        <select id="show" aria-label="Show">${[['all', 'Everyone'], ['not-rated', 'Not rated'], ['below', `Below ${res.requiredLabel}`]].map(([k, l]) => option(k, l, f.show === k))}</select>
        <input type="search" id="q" placeholder="Search name, office, position…" value="${f.q}" aria-label="Search" />
        <a class="btn" href="/api/hris/perf/ratings/export?period=${res.period}" download>${icon('download', 16)} Export CSV</a>
      </div>
      <p class="muted small">${ADJECTIVAL.map(([k, label]) => `${label} ${res.counts[k]}`).join(' · ')}</p>
      <div id="pr-table" class="scroll-x"></div>
    </section>`);
  el.querySelector('#period').addEventListener('change', (e) => go({ period: e.target.value }));
  el.querySelector('#show').addEventListener('change', (e) => ((f.show = e.target.value), render()));
  el.querySelector('#q').addEventListener('input', (e) => ((f.q = e.target.value), render()));
  el.querySelector('#pr-table').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rate]');
    if (b) {
      const row = res.rows.find((r) => r.employeeId === b.dataset.rate);
      return ratingForm({ employee: { id: row.employeeId, name: row.employeeName }, rating: row.rating, period: res.period, periods: res.periods, settings: res.settings, done: reload });
    }
    const v = e.target.closest('[data-form]');
    if (v) viewAttachment(`/api/hris/perf/ratings/${v.dataset.form}/form`, 'Signed IPCR');
  });
  render();
}

// Record or change a rating. A rating below the required rating asks for the development need.
export function ratingForm({ employee, rating = null, period, periods, settings, done }) {
  const need = rating?.need || {};
  const { form, close } = modal({
    title: rating ? `IPCR rating: ${employee.name}` : `Record an IPCR rating: ${employee.name}`,
    subtitle: 'The final rating of the IPCR as signed by the rater. The adjectival rating is worked out from it.',
    wide: true,
    submitLabel: rating ? 'Save' : 'Record',
    body: html`<div class="grid two">
      <label class="field"><span>Rating period</span>${rating ? html`<input value="${rating.periodLabel}" readonly />` : html`<select name="period">${periods.map((p) => option(p.id, p.label, p.id === period))}</select>`}</label>
      <label class="field"><span>Final rating (1 to 5)</span><input type="number" name="rating" min="1" max="5" step="0.001" value="${rating?.rating ?? ''}" required /><span class="hint" id="adj">${rating ? `${rating.ratingText}: ${rating.adjectivalLabel}` : 'e.g. 4.25'}</span></label>
      <label class="field"><span>Rated by</span><input name="rater" value="${rating?.rater || ''}" maxlength="200" placeholder="The immediate supervisor, as signed" required /></label>
      <label class="field"><span>Date rated</span><input type="date" name="ratedOn" value="${rating?.ratedOn || ''}" required /></label>
      <label class="field" style="grid-column:1/-1"><span>Remarks (optional)</span><textarea name="remarks" rows="2" maxlength="600">${rating?.remarks || ''}</textarea></label>
      ${fileInput('form', 'Signed IPCR (PDF or photo)', rating?.form, 'The form as signed by the rater and the employee.')}
      ${rating?.form ? html`<label class="field check"><input type="checkbox" name="removeForm" /> <span>Remove the signed IPCR</span></label>` : html`<span></span>`}
    </div>
    <fieldset class="card" id="need" hidden>
      <legend>Development need</legend>
      <p class="muted small" id="need-why"></p>
      <div class="grid two">
        <label class="field"><span>Competency to develop</span><input name="competency" value="${need.competency || ''}" maxlength="300" /></label>
        <label class="field"><span>Target date (optional)</span><input type="date" name="targetDate" value="${need.targetDate || ''}" /></label>
        <label class="field" style="grid-column:1/-1"><span>Development activity</span><input name="activity" value="${need.activity || ''}" maxlength="500" placeholder="e.g. coaching by the supervisor, then a training on it" /></label>
      </div>
    </fieldset>
    ${rating ? html`<label class="field"><span>Reason for the change</span><input name="note" maxlength="500" placeholder="e.g. Corrected from the signed form" /><span class="hint">Needed when the rating or the development need changes. The employee is told.</span></label>` : ''}
    ${rating ? html`<p><button type="button" class="link danger" id="remove-rating">Remove this rating</button></p>` : ''}`,
    async onSubmit(f) {
      const d = formData(f);
      const body = { rating: d.rating, rater: d.rater, ratedOn: d.ratedOn, remarks: d.remarks, note: d.note || '' };
      if (!rating) Object.assign(body, { employeeId: employee.id, period: d.period });
      if (!f.querySelector('#need').hidden) body.need = { competency: d.competency, activity: d.activity, targetDate: d.targetDate };
      const file = await readFile(f, 'form');
      if (file) body.form = file;
      if (f.removeForm?.checked) body.removeForm = true;
      const saved = rating ? await api.put(`/api/hris/perf/ratings/${rating.id}`, body) : await api.post('/api/hris/perf/ratings', body);
      toast(saved.need ? `Rating saved. The development need is in ${employee.name.split(', ').reverse().join(' ')}'s IDP for ${saved.idpItem?.year || idpYearFor(saved.period)}.` : 'Rating saved.');
      done?.(saved);
    },
  });
  const sync = () => {
    const v = form.rating.value;
    const p = rating?.period || form.period?.value;
    const box = form.querySelector('#need');
    if (v === '' || !Number.isFinite(Number(v))) {
      box.hidden = true;
      form.querySelector('#adj').textContent = 'e.g. 4.25';
      return;
    }
    form.querySelector('#adj').textContent = `${ratingText(v)}: ${adjectivalOf(v)[1]}`;
    box.hidden = !belowRequired(v, settings.requiredRating);
    if (!box.hidden) {
      form.querySelector('#need-why').textContent = `Below the required rating (${requiredLabel(settings.requiredRating)}): the competency to develop and the activity go to the employee's IDP for ${idpYearFor(p)} (the year ${periodLabel(nextPeriod(p))} starts), marked From the IPCR. They are told on the bell.`;
      form.competency.required = true;
      form.activity.required = true;
    } else {
      form.competency.required = false;
      form.activity.required = false;
    }
  };
  form.rating.addEventListener('input', sync);
  form.period?.addEventListener('change', sync);
  sync();
  form.querySelector('#remove-rating')?.addEventListener('click', () => {
    modal({
      title: 'Remove the rating',
      subtitle: `${employee.name} · ${rating.periodLabel} · ${rating.ratingText}. ${rating.need ? 'Its development need comes off the IDP, unless a training application cites it.' : ''}`,
      submitLabel: 'Remove',
      body: html`<label class="field"><span>Reason</span><input name="note" maxlength="500" required placeholder="e.g. Recorded for the wrong employee" /></label>`,
      async onSubmit(f2) {
        await api.post(`/api/hris/perf/ratings/${rating.id}/remove`, { note: f2.note.value });
        toast('Rating removed.');
        close();
        done?.();
      },
    });
  });
}

async function perfSettingsTab(el) {
  const s = await api.get('/api/hris/perf/settings');
  mount(el, html`<section class="card">
    <h2>${icon('settings')} Performance and rewards settings ${badge('School-wide', 'gray')}</h2>
    <form id="perf-settings">
      <div class="grid two">
        <label class="field"><span>Rating periods</span><select name="periods">${s.choices.periods.map(([k, l]) => option(k, l, s.periods === k))}</select><span class="hint">The periods offered when HR records a rating.</span></label>
        <label class="field"><span>Required rating</span><select name="requiredRating">${s.choices.required.map(([k, l]) => option(k, l, s.requiredRating === k))}</select><span class="hint">A rating below it needs a development need, which goes to the employee's IDP for the year the next rating period starts.</span></label>
      </div>
      <label class="field"><span>Kinds of award (one per line)</span><textarea name="awardKinds" rows="7">${s.awardKinds.join('\n')}</textarea><span class="hint">Offered in Rewards & recognition. An award keeps its kind if the kind is later taken off this list.</span></label>
      <div class="actions" style="margin-top:12px"><button class="btn primary" type="submit">Save</button></div>
    </form>
    <p class="hint-line">These apply to every campus, and are also in the Settings center (Admin panel), with their change history. To confirm with CBSUA's SPMS guidelines and PRAISE policy.</p>
  </section>`);
  el.querySelector('#perf-settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    try {
      await api.put('/api/hris/perf/settings', { periods: d.periods, requiredRating: d.requiredRating, awardKinds: d.awardKinds.split('\n').map((x) => x.trim()).filter(Boolean) });
      toast('Saved.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- People → Rewards & recognition ----------
export async function rewardsView(el, _params, query) {
  const params = new URLSearchParams();
  if (query.year) params.set('year', query.year);
  if (query.kind) params.set('kind', query.kind);
  const res = await api.get(`/api/hris/rewards${params.size ? `?${params}` : ''}`);
  const reload = () => rewardsView(el, _params, query);
  const go = (patch) => {
    const q = new URLSearchParams({ year: query.year || '', kind: query.kind || '', ...patch });
    location.hash = `#/rewards?${q}`;
  };
  mount(el, html`
    ${pageHead('Rewards & recognition', 'Awards given to employees at this campus: loyalty awards, PRAISE awards and others, with the certificate. Each shows on the employee\'s HR record.', html`<button class="btn primary" id="add">${icon('plus', 16)} Record an award</button>`)}
    <div class="stats">
      <div class="card"><small>Awards</small><strong>${res.totals.awards}</strong></div>
      <div class="card"><small>Employees awarded</small><strong>${res.totals.people}</strong></div>
      <div class="card accent"><small>Cash awards</small><strong>${money(res.totals.amount)}</strong></div>
    </div>
    <section class="card">
      <div class="toolbar">
        <select id="year" aria-label="Year"><option value="">All years</option>${[...new Set([Number(res.today.slice(0, 4)), ...res.years])].sort((a, b) => b - a).map((y) => option(y, y, Number(query.year) === y))}</select>
        <select id="kind" aria-label="Kind"><option value="">All kinds</option>${res.settings.awardKinds.map((k) => option(k, k, query.kind === k))}</select>
        <a class="btn" href="/api/hris/rewards/export?${params}" download>${icon('download', 16)} Export CSV</a>
      </div>
      ${res.rows.length ? html`<div class="scroll-x"><table class="table">
        <thead><tr><th>Employee</th><th>Award</th><th>Date</th><th>Conferred by</th><th class="num">Cash</th><th></th></tr></thead>
        <tbody>${res.rows.map((a) => html`<tr>
          <td><a href="#/employees/${a.employeeId}"><strong>${a.employeeName}</strong></a><small class="block muted">${a.department || ''}</small></td>
          <td>${a.title}<small class="block muted">${a.kind}${a.basis ? ` · ${a.basis}` : ''}</small></td>
          <td class="nowrap">${fmtDate(a.date)}</td>
          <td>${a.conferredBy || html`<span class="muted">—</span>`}</td>
          <td class="num">${a.amount ? money(a.amount) : html`<span class="muted">—</span>`}</td>
          <td class="row-actions">${a.certificate ? html`<button class="btn sm" data-cert="${a.id}">Certificate</button>` : ''}<button class="btn sm" data-edit="${a.id}">Edit</button></td>
        </tr>`)}</tbody></table></div>`
        : html`<div class="empty">${icon('star', 40)}<h2>No awards ${query.year || query.kind ? 'match' : 'yet'}</h2><p>Record each award given to an employee: the kind, the award as written on the certificate, the date, who conferred it and its basis.</p></div>`}
    </section>`);
  el.querySelector('#year').addEventListener('change', (e) => go({ year: e.target.value }));
  el.querySelector('#kind').addEventListener('change', (e) => go({ kind: e.target.value }));
  el.querySelector('#add').addEventListener('click', () => awardForm({ employees: res.employees, kinds: res.settings.awardKinds, done: reload }));
  el.querySelector('section.card').addEventListener('click', (e) => {
    const c = e.target.closest('[data-cert]');
    if (c) return viewAttachment(`/api/hris/rewards/${c.dataset.cert}/certificate`, 'Certificate');
    const b = e.target.closest('[data-edit]');
    if (b) awardForm({ award: res.rows.find((a) => a.id === b.dataset.edit), kinds: res.settings.awardKinds, done: reload });
  });
}

// Record or change an award (from the list, or for one employee from their record).
export function awardForm({ award = null, employee = null, employees = [], kinds, done }) {
  const v = award || { kind: kinds[0], date: '' };
  const kindList = v.kind && !kinds.includes(v.kind) ? [v.kind, ...kinds] : kinds;
  const { form, close } = modal({
    title: award ? `Award: ${award.employeeName}` : employee ? `Record an award: ${employee.name}` : 'Record an award',
    subtitle: award ? '' : 'The employee is told on the bell, and the award shows on their HR record.',
    wide: true,
    submitLabel: award ? 'Save' : 'Record',
    body: html`<div class="grid two">
      ${award || employee ? '' : html`<label class="field" style="grid-column:1/-1"><span>Employee</span><select name="employeeId" required><option value="">Choose…</option>${employees.map((e) => option(e.id, `${e.name}${e.employeeNo ? ` (${e.employeeNo})` : ''}`, false))}</select></label>`}
      <label class="field"><span>Kind</span><select name="kind">${kindList.map((k) => option(k, k, v.kind === k))}</select></label>
      <label class="field"><span>Date given</span><input type="date" name="date" value="${v.date || ''}" required /></label>
      <label class="field" style="grid-column:1/-1"><span>Award (as on the certificate)</span><input name="title" value="${v.title || ''}" maxlength="200" required placeholder="e.g. Loyalty award, 15 years of service" /></label>
      <label class="field"><span>Conferred by</span><input name="conferredBy" value="${v.conferredBy || ''}" maxlength="200" placeholder="e.g. PRAISE Committee" /></label>
      <label class="field"><span>Cash amount (₱, if any)</span><input type="number" name="amount" min="0" step="0.01" value="${v.amount || ''}" /></label>
      <label class="field" style="grid-column:1/-1"><span>Basis</span><textarea name="basis" rows="2" maxlength="600" placeholder="What it was given for">${v.basis || ''}</textarea></label>
      ${fileInput('certificate', 'Certificate (PDF or photo, optional)', award?.certificate, '')}
      ${award?.certificate ? html`<label class="field check"><input type="checkbox" name="removeCertificate" /> <span>Remove the certificate</span></label>` : html`<span></span>`}
    </div>
    ${award ? html`<p><button type="button" class="link danger" id="remove-award">Remove this award</button></p>` : ''}`,
    async onSubmit(f) {
      const d = formData(f);
      const body = { kind: d.kind, title: d.title, date: d.date, conferredBy: d.conferredBy, basis: d.basis, amount: d.amount };
      if (!award) body.employeeId = employee?.id || d.employeeId;
      const file = await readFile(f, 'certificate');
      if (file) body.certificate = file;
      if (f.removeCertificate?.checked) body.removeCertificate = true;
      if (award) await api.put(`/api/hris/rewards/${award.id}`, body);
      else await api.post('/api/hris/rewards', body);
      toast(award ? 'Award saved.' : 'Award recorded.');
      done?.();
    },
  });
  form.querySelector('#remove-award')?.addEventListener('click', async () => {
    if (!(await confirmDialog(`Remove "${award.title}" from ${award.employeeName}'s record?`))) return;
    await api.del(`/api/hris/rewards/${award.id}`);
    toast('Award removed.');
    close();
    done?.();
  });
}

// ---------- The employee record: Performance and rewards ----------
export async function performanceCard(box, emp) {
  const v = await api.get(`/api/hris/employees/${emp.id}/performance`);
  const name = `${emp.lastName}, ${emp.firstName}`;
  const reload = () => performanceCard(box, emp);
  mount(box, html`
    <div class="card-head"><h2>${icon('star')} Performance and rewards</h2>
      <div class="actions"><button class="btn sm" id="pf-rate">${icon('plus', 14)} IPCR rating</button><button class="btn sm" id="pf-award">${icon('plus', 14)} Award</button></div></div>
    <div class="cols">
      <div>
        <h3>IPCR ratings</h3>
        ${v.ratings.length ? html`<ul class="link-list">${v.ratings.map((r) => html`<li>
          <button type="button" class="link" data-rating="${r.id}">${r.periodLabel}</button> ${ratingBadge(r)}
          <small class="block muted">${r.rater} · ${fmtDate(r.ratedOn)}${r.need ? ` · Development need: ${r.need.competency} (IDP ${r.idpItem?.year || idpYearFor(r.period)})` : ''}</small></li>`)}</ul>`
          : html`<p class="muted">No IPCR ratings recorded.</p>`}
      </div>
      <div>
        <h3>Rewards and recognition</h3>
        ${v.awards.length ? html`<ul class="link-list">${v.awards.map((a) => html`<li><button type="button" class="link" data-award="${a.id}">${a.title}</button><small class="block muted">${a.kind} · ${fmtDate(a.date)}${a.amount ? ` · ${money(a.amount)}` : ''}</small></li>`)}</ul>`
          : html`<p class="muted">No awards recorded.</p>`}
      </div>
    </div>`);
  box.querySelector('#pf-rate').addEventListener('click', () => ratingForm({ employee: { id: emp.id, name }, period: (v.periods[1] || v.periods[0]).id, periods: v.periods, settings: v.settings, done: reload }));
  box.querySelector('#pf-award').addEventListener('click', () => awardForm({ employee: { id: emp.id, name }, kinds: v.settings.awardKinds, done: reload }));
  box.onclick = (e) => {
    const r = e.target.closest('[data-rating]');
    if (r) return ratingForm({ employee: { id: emp.id, name }, rating: v.ratings.find((x) => x.id === r.dataset.rating), periods: v.periods, settings: v.settings, done: reload });
    const a = e.target.closest('[data-award]');
    if (a) awardForm({ award: v.awards.find((x) => x.id === a.dataset.award), kinds: v.settings.awardKinds, done: reload });
  };
}

// ---------- The employee: My IPCR ratings (My development) and My awards (My HR record) ----------
export async function myRatingsCard(box) {
  const me = await api.get('/api/hris/me/performance');
  mount(box, html`
    <h2>${icon('chart')} My IPCR ratings</h2>
    ${me.ratings.length ? html`<div class="scroll-x"><table class="table compact">
      <thead><tr><th>Rating period</th><th>Rating</th><th>Rated by</th><th>Development need</th><th></th></tr></thead>
      <tbody>${me.ratings.map((r) => html`<tr>
        <td>${r.periodLabel}</td><td>${ratingBadge(r)}</td><td>${r.rater}<small class="block muted">${fmtDate(r.ratedOn)}</small></td>
        <td>${r.need ? html`${r.need.competency}<small class="block muted">In your IDP for ${r.idpItem?.year || idpYearFor(r.period)}${r.idpItem?.done ? ' · Done' : ''}</small>` : html`<span class="muted">—</span>`}</td>
        <td class="row-actions">${r.form ? html`<button class="btn sm" data-form="${r.id}">Signed IPCR</button>` : ''}</td>
      </tr>`)}</tbody></table></div>
      <p class="hint-line">HR records the final rating of your IPCR. ${me.requiredRating === 'off' ? '' : `A rating below ${me.requiredLabel} adds a development need to your IDP, marked From the IPCR.`}</p>`
      : html`<p class="muted">No IPCR ratings recorded yet. HR records the final rating of your IPCR each rating period.</p>`}`);
  box.onclick = (e) => {
    const b = e.target.closest('[data-form]');
    if (b) viewAttachment(`/api/hris/me/performance/ratings/${b.dataset.form}/form`, 'Signed IPCR');
  };
}
export async function myAwardsCard(box) {
  const me = await api.get('/api/hris/me/performance');
  if (!me.awards.length) return mount(box, html`<h2>${icon('star')} My awards</h2><p class="muted">No awards recorded yet.</p>`);
  mount(box, html`
    <h2>${icon('star')} My awards</h2>
    <ul class="link-list">${me.awards.map((a) => html`<li><strong>${a.title}</strong>${a.certificate ? html` <button type="button" class="link" data-cert="${a.id}">Certificate</button>` : ''}
      <small class="block muted">${a.kind} · ${fmtDate(a.date)}${a.conferredBy ? ` · ${a.conferredBy}` : ''}${a.amount ? ` · ${money(a.amount)}` : ''}${a.basis ? ` · ${a.basis}` : ''}</small></li>`)}</ul>`);
  box.onclick = (e) => {
    const b = e.target.closest('[data-cert]');
    if (b) viewAttachment(`/api/hris/me/rewards/${b.dataset.cert}/certificate`, 'Certificate');
  };
}

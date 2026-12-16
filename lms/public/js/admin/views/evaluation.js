// Admin panel → Faculty evaluation export (LMS-PL-15): a term's evaluation roster (sections,
// subjects, teachers and their officially enrolled students) as CSV or JSON for the faculty
// evaluation system, with the columns mapped to its layout and kept as a profile. Registrar and
// administrators only; every export is logged with its purpose. Nothing is sent anywhere by ATLAS.
import { api } from '../../api.js';
import { html, mount, toast, modal, option, downloadFile, fmtDateTime, confirmDialog, badge } from '../../ui.js';
import { pageHead } from '../../shell.js';
import { icon } from '../../icons.js';

export async function evaluationExportView(el) {
  const v = await api.get('/api/admin/evaluation-export');
  const byKey = new Map(v.columns.map((c) => [c.key, c]));
  const st = {
    termId: (v.terms.find((x) => x.current) || v.terms[0])?.id || '',
    profileId: '', layout: 'pairs', format: 'csv', officialOnly: true,
    columns: v.defaults.pairs.map((key) => ({ key, header: byKey.get(key).header })),
    preview: null, error: '',
  };
  const useProfile = (p) => {
    Object.assign(st, { profileId: p?.id || '', layout: p?.layout || 'pairs', format: p?.format || 'csv', officialOnly: p ? p.officialOnly !== false : true });
    st.columns = p ? p.columns.map((c) => ({ ...c })) : v.defaults[st.layout].map((key) => ({ key, header: byKey.get(key).header }));
  };
  const demoProfile = v.profiles.find((p) => p.name.startsWith('FTEES'));
  if (demoProfile) useProfile(demoProfile);
  const body = () => ({ termId: st.termId, layout: st.layout, format: st.format, officialOnly: st.officialOnly, columns: st.columns, profileId: st.profileId || undefined });

  async function preview() {
    try {
      st.preview = st.termId ? await api.post('/api/admin/evaluation-export/preview', body()) : null;
      st.error = '';
    } catch (err) {
      st.preview = null;
      st.error = err.message;
    }
    render();
  }

  function render() {
    const free = v.columns.filter((c) => (c.layout === 'both' || c.layout === st.layout) && !st.columns.some((x) => x.key === c.key));
    const pr = st.preview;
    const profile = v.profiles.find((p) => p.id === st.profileId);
    mount(el, html`
      ${pageHead('Faculty evaluation export', 'Who evaluates whom, for the faculty evaluation system: each section and subject, its teacher, and its officially enrolled students. Download it as CSV or JSON and load it into the evaluation system; ATLAS sends nothing by itself.')}
      <section class="card" id="what">
        <h2>What to export</h2>
        <div class="grid">
          <label class="field"><span>Term</span><select id="termId">${v.terms.map((t) => option(t.id, `${t.name}${t.current ? ' (current)' : ''}`, t.id === st.termId))}</select></label>
          <label class="field"><span>Column profile</span><select id="profileId">${option('', 'ATLAS standard columns', !st.profileId)}${v.profiles.map((p) => option(p.id, p.name, p.id === st.profileId))}</select><span class="hint">A profile keeps the columns, their headings, the layout and the format the evaluation system expects.</span></label>
          <label class="field"><span>Format</span><select id="format">${option('csv', 'CSV (spreadsheet)', st.format === 'csv')}${option('json', 'JSON', st.format === 'json')}</select></label>
        </div>
        <fieldset class="brand-modes" style="margin-top:12px"><legend>Layout</legend>
          ${Object.entries(v.layouts).map(([k, label]) => html`<label class="brand-mode"><input type="radio" name="layout" value="${k}" ${st.layout === k ? 'checked' : ''} /><span><strong>${k === 'pairs' ? 'Student and teacher pairs' : 'Sections only'}</strong><small>${label}.</small></span></label>`)}
        </fieldset>
        <label class="field check" style="margin-top:12px"><input type="checkbox" id="officialOnly" ${st.officialOnly ? 'checked' : ''} /> <span>Only officially enrolled students (registration complete for the term)</span></label>
      </section>
      <section class="card" style="margin-top:16px" id="columns">
        <h2>Columns${profile ? html` · ${profile.name}` : ''}</h2>
        <p class="muted small">Give each column the heading the evaluation system expects. The evaluator token is a code for each student that stays the same for the term and does not show the student number.</p>
        <div class="scroll-x"><table class="table">
          <thead><tr><th>ATLAS field</th><th>Heading in the file</th><th></th></tr></thead>
          <tbody>${st.columns.map((c, i) => html`<tr data-i="${i}">
            <td>${byKey.get(c.key)?.header || c.key}</td>
            <td><input data-h value="${c.header}" maxlength="60" aria-label="${byKey.get(c.key)?.header}: heading" /></td>
            <td class="row-actions">
              <button class="icon-btn" data-move="-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
              <button class="icon-btn" data-move="1" aria-label="Move down" ${i === st.columns.length - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>
              <button class="icon-btn danger" data-rm aria-label="Remove" ${st.columns.length === 1 ? 'disabled' : ''}>${icon('trash', 16)}</button></td></tr>`)}</tbody>
        </table></div>
        <div class="actions" style="margin-top:12px">
          ${free.length ? html`<select id="add-col" aria-label="Add a column">${option('', 'Add a column…', true)}${free.map((c) => option(c.key, c.header))}</select>` : ''}
          <span class="spacer"></span>
          ${profile ? html`<button class="btn danger ghost" id="del-profile">${icon('trash', 16)} Delete profile</button><button class="btn" id="update-profile">Update ${profile.name}</button>` : ''}
          <button class="btn" id="new-profile">${icon('plus', 16)} Save as a profile</button>
        </div>
      </section>
      <section class="card" style="margin-top:16px" id="preview">
        <h2>Preview</h2>
        ${st.error ? html`<div class="notice bad">${icon('alert')}<p>${st.error}</p></div>` : ''}
        ${pr ? html`
          <div class="stats">
            <div class="card"><small>Sections</small><strong>${pr.counts.sections}</strong></div>
            <div class="card"><small>Teachers</small><strong>${pr.counts.teachers}</strong></div>
            <div class="card"><small>Students</small><strong>${pr.counts.students}</strong></div>
            <div class="card"><small>Rows</small><strong>${pr.counts.rows}</strong></div>
          </div>
          ${pr.counts.noTeacher ? html`<div class="notice">${icon('alert')}<p>${pr.counts.noTeacher} section${pr.counts.noTeacher === 1 ? ' has' : 's have'} no teacher yet: ${pr.counts.noTeacher === 1 ? 'it is' : 'they are'} left out. Give ${pr.counts.noTeacher === 1 ? 'it' : 'them'} a teacher under Sections.</p></div>` : ''}
          ${pr.counts.notOfficial ? html`<p class="muted small">${pr.counts.notOfficial} enrolled student${pr.counts.notOfficial === 1 ? ' is' : 's are'} not officially enrolled yet and ${st.officialOnly ? (pr.counts.notOfficial === 1 ? 'is' : 'are') + ' left out' : (pr.counts.notOfficial === 1 ? 'is' : 'are') + ' included'}.</p>` : ''}
          <div class="scroll-x"><table class="table">
            <thead><tr>${pr.headers.map((h) => html`<th>${h}</th>`)}</tr></thead>
            <tbody>${pr.rows.length ? pr.rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`) : html`<tr><td colspan="${pr.headers.length}" class="muted">No rows: no sections with ${st.officialOnly ? 'officially enrolled ' : ''}students in this term at this campus.</td></tr>`}</tbody>
          </table></div>
          ${pr.counts.rows > pr.rows.length ? html`<p class="muted small">The first ${pr.rows.length} of ${pr.counts.rows} rows.</p>` : ''}` : st.error ? '' : html`<p class="muted">Pick a term.</p>`}
        <div class="actions" style="margin-top:12px"><span class="spacer"></span><button class="btn primary" id="export" ${pr?.counts.rows ? '' : 'disabled'}>${icon('download', 16)} Export ${st.format.toUpperCase()}</button></div>
      </section>
      <section class="card" style="margin-top:16px" id="log">
        <h2>Exports made</h2>
        <p class="muted small">Every export is kept here and in the audit trail: who, when, for what, and a fingerprint of the file.</p>
        <div class="scroll-x"><table class="table">
          <thead><tr><th>When</th><th>By</th><th>Term</th><th>File</th><th class="num">Rows</th><th>Purpose</th></tr></thead>
          <tbody>${v.exports.length ? v.exports.map((x) => html`<tr><td>${fmtDateTime(x.at)}</td><td>${x.by}</td><td>${x.termName}</td><td>${x.format.toUpperCase()}${x.profile ? html` · ${x.profile}` : ''} ${x.officialOnly ? '' : badge('All enrolled', 'warn')}<br /><span class="muted small">${x.fingerprint}</span></td><td class="num">${x.rows}</td><td>${x.purpose}${x.recipient ? html`<br /><span class="muted small">For: ${x.recipient}</span>` : ''}</td></tr>`) : html`<tr><td colspan="6" class="muted">No exports yet.</td></tr>`}</tbody>
        </table></div>
      </section>`);

    el.querySelector('#termId')?.addEventListener('change', (e) => { st.termId = e.target.value; preview(); });
    el.querySelector('#format').addEventListener('change', (e) => { st.format = e.target.value; render(); });
    el.querySelector('#officialOnly').addEventListener('change', (e) => { st.officialOnly = e.target.checked; preview(); });
    el.querySelector('#profileId').addEventListener('change', (e) => { useProfile(v.profiles.find((p) => p.id === e.target.value)); preview(); });
    el.querySelectorAll('[name=layout]').forEach((r) => r.addEventListener('change', () => {
      st.layout = r.value;
      st.columns = st.columns.filter((c) => ['both', st.layout].includes(byKey.get(c.key).layout));
      if (st.layout === 'sections' && !st.columns.some((c) => c.key === 'students')) st.columns.push({ key: 'students', header: 'Students' });
      if (!st.columns.length) st.columns = v.defaults[st.layout].map((key) => ({ key, header: byKey.get(key).header }));
      preview();
    }));
    el.querySelectorAll('[data-h]').forEach((input) => input.addEventListener('change', () => { st.columns[Number(input.closest('[data-i]').dataset.i)].header = input.value; preview(); }));
    el.querySelectorAll('[data-move]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.closest('[data-i]').dataset.i);
      const j = i + Number(b.dataset.move);
      [st.columns[i], st.columns[j]] = [st.columns[j], st.columns[i]];
      preview();
    }));
    el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { st.columns.splice(Number(b.closest('[data-i]').dataset.i), 1); preview(); }));
    el.querySelector('#add-col')?.addEventListener('change', (e) => {
      if (!e.target.value) return;
      st.columns.push({ key: e.target.value, header: byKey.get(e.target.value).header });
      preview();
    });
    const profileBody = (name) => ({ name, layout: st.layout, format: st.format, officialOnly: st.officialOnly, columns: st.columns });
    el.querySelector('#new-profile').addEventListener('click', () => modal({
      title: 'Save the columns as a profile',
      body: html`<label class="field"><span>Name</span><input name="name" required maxlength="60" placeholder="e.g. FTEES" /></label><p class="muted small">The registrar's office and administrators share profiles.</p>`,
      onSubmit: async (form) => {
        const p = await api.post('/api/admin/evaluation-profiles', profileBody(form.name.value));
        v.profiles.push(p);
        st.profileId = p.id;
        toast(`Profile ${p.name} saved.`);
        render();
      },
    }));
    el.querySelector('#update-profile')?.addEventListener('click', async () => {
      try {
        const p = await api.put(`/api/admin/evaluation-profiles/${profile.id}`, profileBody(profile.name));
        v.profiles.splice(v.profiles.indexOf(profile), 1, p);
        toast(`Profile ${p.name} updated.`);
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    el.querySelector('#del-profile')?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Delete the profile ${profile.name}? Exports already made are not affected.`))) return;
      try {
        await api.del(`/api/admin/evaluation-profiles/${profile.id}`);
        v.profiles.splice(v.profiles.indexOf(profile), 1);
        useProfile(null);
        preview();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    el.querySelector('#export').addEventListener('click', () => modal({
      title: 'Export the evaluation list',
      subtitle: `${pr.counts.rows} rows · ${st.format.toUpperCase()}`,
      body: html`<div class="notice">${icon('shield')}<p>The file holds students' and teachers' personal data. Keep it only as long as the evaluation needs it, and share it only with the office running the evaluation.</p></div>
        <label class="field"><span>What is it for?</span><textarea name="purpose" rows="3" required minlength="10" maxlength="300" placeholder="e.g. Faculty evaluation, 1st semester, for the evaluation office"></textarea><span class="hint">Kept in the log of exports and the audit trail.</span></label>
        <label class="field"><span>Who receives the file?</span><input name="recipient" required minlength="3" maxlength="160" placeholder="e.g. FTEES office, the evaluation coordinator" /><span class="hint">The office or system, and the person. Kept in the log with the purpose.</span></label>`,
      submitLabel: 'Export',
      onSubmit: async (form) => {
        const r = await api.post('/api/admin/evaluation-export', { ...body(), purpose: form.purpose.value, recipient: form.recipient.value });
        downloadFile(r.fileName, r.content, `${r.mime};charset=utf-8`);
        toast(`Exported ${r.rows} rows.`);
        evaluationExportView(el);
      },
    }));
  }
  await preview();
}

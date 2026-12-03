// Admin panel → Sign-in & security → Microsoft sign-in (0.83): the company's Microsoft Entra app
// (directory, application, client secret), the email domains, the redirect URI to enter in Entra, Test
// the connection, Off or On (always alongside username and password), and "Fill sign-in emails from HR
// work emails" (a preview the administrator ticks, then applies). The client secret is sent once and
// never comes back: the screen shows "Set, ending …1234" with Replace.
import { api } from '../../api.js';
import { html, mount, toast, formErrors, modal } from '../../ui.js';

const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export async function microsoftSection(box) {
  const s = await api.get('/api/security-settings/microsoft');
  const secretLine = s.secret.set
    ? html`<span class="ms-secret-set">${s.secret.readable ? html`Set, ending <strong>…${s.secret.hint}</strong>${s.secret.setAt ? ` (added ${fmtDay(s.secret.setAt)})` : ''}` : html`<strong style="color: var(--danger)">Saved on another server and cannot be read here: enter it again.</strong>`}</span>
       <button type="button" class="btn ghost sm" id="ms-replace">Replace</button>`
    : '';
  mount(box, html`
    <form id="ms-form" class="card" novalidate>
      <div class="card-head"><h2>Microsoft sign-in</h2></div>
      <p class="muted small">People can sign in to CORE with their company Microsoft 365 account, or with their username and password as before. CORE signs in the existing account whose <strong>Sign-in email</strong> (Users &amp; Access) is the Microsoft account's sign-in name; it creates no accounts. Register CORE in Microsoft Entra first: see <a href="/help/#/admin#set-up-microsoft-sign-in" target="_blank" rel="noopener">Set up Microsoft sign-in</a> in the administrator's guide.</p>
      <div class="grid">
        <label class="field span-3"><span>Microsoft sign-in</span>
          <select name="mode">${Object.entries(s.modes).map(([k, v]) => html`<option value="${k}" ${s.mode === k ? 'selected' : ''}>${v}</option>`)}</select>
          <small class="muted">Always optional: everyone can still sign in with their username and password. A Microsoft sign-in does not ask for CORE's 2-step code: Microsoft's own checks count.</small></label>
        <label class="field"><span>Directory (tenant) ID</span><input name="tenantId" value="${s.tenantId}" placeholder="e.g. 1b2c3d4e-5f60-4a1b-9c2d-3e4f5a6b7c8d" autocomplete="off" spellcheck="false" />
          <small class="muted">From the app's Overview page in Microsoft Entra. Your company's own directory only.</small></label>
        <label class="field"><span>Application (client) ID</span><input name="clientId" value="${s.clientId}" placeholder="e.g. 9a8b7c6d-…" autocomplete="off" spellcheck="false" />
          <small class="muted">From the same Overview page.</small></label>
        <div class="field"><span id="ms-secret-label">Client secret</span>
          <div class="ms-secret">${secretLine}
            <input name="clientSecret" type="password" autocomplete="new-password" spellcheck="false" aria-labelledby="ms-secret-label" ${s.secret.set && s.secret.readable ? 'hidden' : ''} placeholder="Paste the secret's Value" /></div>
          <small class="muted">The secret's <strong>Value</strong> from Certificates &amp; secrets. Kept encrypted; never shown again. Note when it expires: add a new one before then.</small></div>
        <label class="field span-2"><span>Allowed email domains</span><input name="domains" value="${s.domains.join(', ')}" placeholder="e.g. lancastertechdev.com" autocomplete="off" spellcheck="false" />
          <small class="muted">Only Microsoft accounts whose sign-in name is in these domains are matched to CORE accounts. Separate several with commas.</small></label>
        <div class="field span-3"><span id="ms-redirect-label">Redirect URI (enter this in Microsoft Entra)</span>
          <div class="ms-copy"><input id="ms-redirect" value="${s.redirectUri}" readonly aria-labelledby="ms-redirect-label" /><button type="button" class="btn ghost" id="ms-copy">Copy</button></div>
          <small class="muted">CORE's address followed by /api/auth/microsoft/callback. In Entra: Authentication → Add a platform → Web.</small></div>
      </div>
      <p class="muted small">${s.accounts.linked} account${s.accounts.linked === 1 ? '' : 's'} linked to Microsoft. ${s.accounts.noEmail ? html`<a href="#/admin/users?filter=no-email">${s.accounts.noEmail} active account${s.accounts.noEmail === 1 ? ' has' : 's have'} no sign-in email</a> and cannot use Microsoft sign-in yet.` : 'Every active account has a sign-in email.'}</p>
      <div class="ms-fill"><button type="button" class="btn ghost" id="ms-fill">Fill sign-in emails from HR work emails…</button>
        <small class="muted">${s.accounts.fillable ? `${s.accounts.fillable} account${s.accounts.fillable === 1 ? '' : 's'} can take the work email on ${s.accounts.fillable === 1 ? 'its' : 'their'} employee record.` : 'No account can take a work email from its employee record now.'} You see the list and choose before anything changes.</small></div>
      <div class="ms-test" role="status" aria-live="polite"></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="actions end"><button type="button" class="btn ghost" id="ms-test">Test the connection</button><button class="btn primary" type="submit">Save Microsoft sign-in</button></div>
    </form>`);
  const form = box.querySelector('#ms-form');
  const errors = formErrors(form);
  const secretInput = form.querySelector('[name=clientSecret]');
  form.querySelector('#ms-replace')?.addEventListener('click', (e) => {
    secretInput.hidden = false;
    secretInput.focus();
    e.target.hidden = true;
  });
  form.querySelector('#ms-copy').addEventListener('click', async () => {
    const input = form.querySelector('#ms-redirect');
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Redirect URI copied.');
    } catch {
      input.select();
      toast('Press Ctrl+C (⌘C on a Mac) to copy it.');
    }
  });
  form.querySelector('#ms-fill').addEventListener('click', () => fillFromHr(() => microsoftSection(box)).catch((err) => toast(err.message, 'error')));
  const values = () => ({ mode: form.mode.value, tenantId: form.tenantId.value.trim(), clientId: form.clientId.value.trim(), domains: form.domains.value, ...(secretInput.value.trim() ? { clientSecret: secretInput.value.trim() } : {}) });
  form.querySelector('#ms-test').addEventListener('click', async (e) => {
    const out = form.querySelector('.ms-test');
    e.target.disabled = true;
    mount(out, html`<p class="muted small">Testing…</p>`);
    try {
      const r = await api.post('/api/security-settings/microsoft/test', values());
      mount(out, html`<ul class="ms-checks">${r.checks.map((c) => html`<li class="${c.ok ? 'ok' : 'bad'}"><strong>${c.ok ? 'OK' : 'Problem'}:</strong> ${c.message}</li>`)}</ul>
        <p class="small"><strong>${r.ok ? 'The connection works.' : 'Fix the problem above, then test again.'}</strong></p>`);
    } catch (err) {
      mount(out, html`<p class="form-error">${err.message}</p>`);
    } finally {
      e.target.disabled = false;
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api.put('/api/security-settings/microsoft', values());
      errors.clear();
      toast('Microsoft sign-in saved.');
      microsoftSection(box);
    } catch (err) {
      errors.server(err);
    }
  });
}

// Fill sign-in emails from HR work emails: the accounts that would get their employee record's work
// email as their Sign-in email (each with a tick box, none ticked), and those left as they are, with
// why. Only the ticked rows are sent; the server applies those still exactly as shown.
async function fillFromHr(done) {
  const plan = await api.get('/api/security-settings/microsoft/sign-in-emails');
  const rowsTable = plan.rows.length
    ? html`<table class="table ms-fill-table">
        <thead><tr><th><input type="checkbox" id="ms-fill-all" aria-label="Tick every account" /></th><th>Account</th><th>Sign-in email now</th><th>HR work email</th></tr></thead>
        <tbody>${plan.rows.map((r) => html`<tr>
          <td><input type="checkbox" name="pick" value="${r.id}" data-email="${r.proposed}" aria-label="Fill in ${r.proposed} for ${r.name}" /></td>
          <td>${r.name}<small>${r.username}${r.active ? '' : ' (disabled)'}${r.linked ? ' · linked to Microsoft' : ''}</small></td>
          <td><span class="muted">none</span></td>
          <td>${r.proposed}</td></tr>`)}</tbody></table>`
    : html`<p class="muted">No account can take a work email from its employee record now.</p>`;
  const skippedList = plan.skipped.length
    ? html`<details class="ms-fill-skipped"><summary>${plan.skipped.length} account${plan.skipped.length === 1 ? '' : 's'} left as they are</summary>
        <table class="table"><thead><tr><th>Account</th><th>Sign-in email now</th><th>HR work email</th><th>Why</th></tr></thead>
        <tbody>${plan.skipped.map((r) => html`<tr><td>${r.name}<small>${r.username}</small></td><td>${r.current || html`<span class="muted">none</span>`}</td><td>${r.proposed || html`<span class="muted">none</span>`}</td><td>${r.reason}</td></tr>`)}</tbody></table></details>`
    : '';
  const { form } = modal({
    title: 'Fill sign-in emails from HR work emails',
    subtitle: 'Microsoft sign-in matches an account only by its Sign-in email. Tick the accounts to copy the work email from their employee record.',
    wide: true,
    body: html`<p class="muted small">Only accounts without a sign-in email are offered; administrators' accounts never (type theirs in Users &amp; Access). Check each address: whoever has it at Microsoft can sign in to that account. Each one is in the audit log.</p>
      ${rowsTable}${skippedList}`,
    submitLabel: plan.rows.length ? 'Fill in the ticked accounts' : null,
    onSubmit: async (f) => {
      const accounts = [...f.querySelectorAll('[name=pick]:checked')].map((c) => ({ id: c.value, email: c.dataset.email }));
      if (!accounts.length) throw new Error('Tick at least one account, or Cancel.');
      const r = await api.post('/api/security-settings/microsoft/sign-in-emails', { accounts });
      toast(`${r.applied} sign-in email${r.applied === 1 ? '' : 's'} filled in.${r.notApplied.length ? ` ${r.notApplied.length} changed since the list was shown and ${r.notApplied.length === 1 ? 'was' : 'were'} left as ${r.notApplied.length === 1 ? 'it was' : 'they were'}.` : ''}`, r.notApplied.length ? 'error' : undefined);
      done();
    },
  });
  form.querySelector('#ms-fill-all')?.addEventListener('change', (e) => {
    for (const c of form.querySelectorAll('[name=pick]')) c.checked = e.target.checked;
  });
}

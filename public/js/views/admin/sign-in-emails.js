// Fill sign-in emails from HR work emails (0.83), for Keycloak sign-in (and the parked Microsoft
// sign-in): the accounts that would get their employee record's work email as their Sign-in email
// (each with a tick box, none ticked), and those left as they are, with why. Only the ticked rows are
// sent; the server applies those still exactly as shown. endpoint: the provider's preview and apply
// address; provider: its name in the words.
import { api } from '../../api.js';
import { html, toast, modal } from '../../ui.js';

export async function fillFromHr(done, { endpoint, provider }) {
  const plan = await api.get(endpoint);
  const rowsTable = plan.rows.length
    ? html`<table class="table ms-fill-table">
        <thead><tr><th><input type="checkbox" id="ms-fill-all" aria-label="Tick every account" /></th><th>Account</th><th>Sign-in email now</th><th>HR work email</th></tr></thead>
        <tbody>${plan.rows.map((r) => html`<tr>
          <td><input type="checkbox" name="pick" value="${r.id}" data-email="${r.proposed}" aria-label="Fill in ${r.proposed} for ${r.name}" /></td>
          <td>${r.name}<small>${r.username}${r.active ? '' : ' (disabled)'}${r.linked ? ` · linked to ${provider}` : ''}</small></td>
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
    subtitle: `${provider} sign-in matches an account only by its Sign-in email. Tick the accounts to copy the work email from their employee record.`,
    wide: true,
    body: html`<p class="muted small">Only accounts without a sign-in email are offered; administrators' accounts never (type theirs in Users &amp; Access). Check each address: whoever has it at ${provider} can sign in to that account. Each one is in the audit log.</p>
      ${rowsTable}${skippedList}`,
    submitLabel: plan.rows.length ? 'Fill in the ticked accounts' : null,
    onSubmit: async (f) => {
      const accounts = [...f.querySelectorAll('[name=pick]:checked')].map((c) => ({ id: c.value, email: c.dataset.email }));
      if (!accounts.length) throw new Error('Tick at least one account, or Cancel.');
      const r = await api.post(endpoint, { accounts });
      toast(`${r.applied} sign-in email${r.applied === 1 ? '' : 's'} filled in.${r.notApplied.length ? ` ${r.notApplied.length} changed since the list was shown and ${r.notApplied.length === 1 ? 'was' : 'were'} left as ${r.notApplied.length === 1 ? 'it was' : 'they were'}.` : ''}`, r.notApplied.length ? 'error' : undefined);
      done();
    },
  });
  form.querySelector('#ms-fill-all')?.addEventListener('change', (e) => {
    for (const c of form.querySelectorAll('[name=pick]')) c.checked = e.target.checked;
  });
}

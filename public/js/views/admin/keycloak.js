// Admin panel → Sign-in & security → Keycloak sign-in (0.83): the company's Keycloak realm (Issuer
// URL), CORE's client in it (Client ID, client secret), the optional email domains, the button's words,
// the redirect URI to enter in Keycloak, Test the connection, Off or On (always alongside username and
// password), and "Fill sign-in emails from HR work emails" (a preview the administrator ticks, then
// applies). The client secret is sent once and never comes back: the screen shows "Set, ending …1234"
// with Replace.
import { api } from '../../api.js';
import { html, mount, toast, formErrors } from '../../ui.js';
import { ctx } from '../../state.js';
import { KC_BUTTON_DEFAULT, KC_BUTTON_MAX } from '/shared/keycloak.js';
import { fillFromHr } from './sign-in-emails.js';

const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function keycloakSection(box) {
  const s = await api.get('/api/security-settings/keycloak');
  const secretLine = s.secret.set
    ? html`<span class="kc-secret-set">${s.secret.readable ? html`Set, ending <strong>…${s.secret.hint}</strong>${s.secret.setAt ? ` (added ${fmtDay(s.secret.setAt)})` : ''}` : html`<strong class="kc-warn">Saved on another server and cannot be read here: enter it again.</strong>`}</span>
       <button type="button" class="btn ghost sm" id="kc-replace">Replace</button>`
    : '';
  mount(box, html`
    <form id="kc-form" class="card" novalidate>
      <div class="card-head"><h2>Keycloak sign-in</h2></div>
      <p class="muted small">People can sign in to CORE with their company account in Keycloak (single sign-on), or with their username and password as before. CORE signs in the existing account whose <strong>Sign-in email</strong> (Users &amp; Access) is the person's verified email in Keycloak; it creates no accounts. Create CORE's client in your Keycloak realm first: see <a href="/help/#/admin#set-up-keycloak-sign-in" target="_blank" rel="noopener">Set up Keycloak sign-in</a> in the administrator's guide.</p>
      <div class="grid">
        <label class="field span-3"><span>Keycloak sign-in</span>
          <select name="mode">${Object.entries(s.modes).map(([k, v]) => html`<option value="${k}" ${s.mode === k ? 'selected' : ''}>${v}</option>`)}</select>
          <small class="muted">Always optional: everyone can still sign in with their username and password. A Keycloak sign-in does not ask for CORE's 2-step code: Keycloak's own checks (its multi-factor authentication) count.</small></label>
        <label class="field span-2"><span>Issuer URL</span><input name="issuer" value="${s.issuer}" placeholder="e.g. https://sso.lancastertechdev.com/realms/lancaster" autocomplete="off" spellcheck="false" inputmode="url" />
          <small class="muted">The realm's address: https://, then your Keycloak server, then /realms/ and the realm's name. Keycloak shows it as <strong>issuer</strong> under Realm settings → Endpoints.</small></label>
        <label class="field"><span>Client ID</span><input name="clientId" value="${s.clientId}" placeholder="e.g. core-erp" autocomplete="off" spellcheck="false" />
          <small class="muted">The client's name in the realm (Clients).</small></label>
        <div class="field span-2"><span id="kc-secret-label">Client secret</span>
          <div class="kc-secret">${secretLine}
            <input name="clientSecret" type="password" autocomplete="new-password" spellcheck="false" aria-labelledby="kc-secret-label" ${s.secret.set && s.secret.readable ? 'hidden' : ''} placeholder="Paste the Client Secret" /></div>
          <small class="muted">From the client's <strong>Credentials</strong> tab in Keycloak. Kept encrypted; never shown again.</small></div>
        <label class="field"><span>Button text</span><input name="buttonText" value="${s.buttonText}" maxlength="${KC_BUTTON_MAX}" placeholder="${KC_BUTTON_DEFAULT}" autocomplete="off" />
          <small class="muted">On the sign-in page, e.g. “Sign in with LTDC ID”. Empty: “${KC_BUTTON_DEFAULT}”.</small></label>
        <label class="field span-3"><span>Allowed email domains <small class="muted">(optional)</small></span><input name="domains" value="${s.domains.join(', ')}" placeholder="e.g. lancastertechdev.com" autocomplete="off" spellcheck="false" />
          <small class="muted">When set, only Keycloak users whose verified email is in these domains are matched to CORE accounts. Separate several with commas.</small></label>
        <div class="field span-3"><span id="kc-redirect-label">Redirect URI (enter this in Keycloak)</span>
          <div class="kc-copy"><input id="kc-redirect" value="${s.redirectUri}" readonly aria-labelledby="kc-redirect-label" /><button type="button" class="btn ghost" id="kc-copy">Copy</button></div>
          <small class="muted">CORE's address followed by /api/auth/keycloak/callback. In Keycloak: the client → Settings → <strong>Valid redirect URIs</strong>.</small></div>
      </div>
      <p class="muted small">${plural(s.accounts.linked, 'account')} linked to Keycloak. ${s.accounts.noEmail ? html`<a href="#/admin/users?filter=no-email">${s.accounts.noEmail} active account${s.accounts.noEmail === 1 ? ' has' : 's have'} no sign-in email</a> and cannot use Keycloak sign-in yet.` : 'Every active account has a sign-in email.'}</p>
      <div class="kc-fill"><button type="button" class="btn ghost" id="kc-fill">Fill sign-in emails from HR work emails…</button>
        <small class="muted">${s.accounts.fillable ? `${plural(s.accounts.fillable, 'account')} can take the work email on ${s.accounts.fillable === 1 ? 'its' : 'their'} employee record.` : 'No account can take a work email from its employee record now.'} You see the list and choose before anything changes.</small></div>
      <div class="kc-test" role="status" aria-live="polite"></div>
      <p class="form-error" role="alert" hidden></p>
      <div class="actions end"><button type="button" class="btn ghost" id="kc-test">Test the connection</button><button class="btn primary" type="submit">Save Keycloak sign-in</button></div>
    </form>`);
  const form = box.querySelector('#kc-form');
  const errors = formErrors(form);
  const secretInput = form.querySelector('[name=clientSecret]');
  form.querySelector('#kc-replace')?.addEventListener('click', (e) => {
    secretInput.hidden = false;
    secretInput.focus();
    e.target.hidden = true;
  });
  form.querySelector('#kc-copy').addEventListener('click', async () => {
    const input = form.querySelector('#kc-redirect');
    try {
      await navigator.clipboard.writeText(input.value);
      toast('Redirect URI copied.');
    } catch {
      input.select();
      toast('Press Ctrl+C (⌘C on a Mac) to copy it.');
    }
  });
  form.querySelector('#kc-fill').addEventListener('click', () => fillFromHr(() => keycloakSection(box), { endpoint: '/api/security-settings/keycloak/sign-in-emails', provider: 'Keycloak' }).catch((err) => toast(err.message, 'error')));
  const values = () => ({
    mode: form.mode.value, issuer: form.issuer.value.trim(), clientId: form.clientId.value.trim(), domains: form.domains.value, buttonText: form.buttonText.value,
    ...(secretInput.value.trim() ? { clientSecret: secretInput.value.trim() } : {}),
  });
  form.querySelector('#kc-test').addEventListener('click', async (e) => {
    const out = form.querySelector('.kc-test');
    e.target.disabled = true;
    mount(out, html`<p class="muted small">Testing…</p>`);
    try {
      const r = await api.post('/api/security-settings/keycloak/test', values());
      mount(out, html`<ul class="kc-checks">${r.checks.map((c) => html`<li class="${c.ok ? 'ok' : 'bad'}"><strong>${c.ok ? 'OK' : 'Problem'}:</strong> ${c.message}</li>`)}</ul>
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
      await api.put('/api/security-settings/keycloak', values());
      errors.clear();
      toast('Keycloak sign-in saved.');
      // The Users & Access column follows whether it is on.
      await ctx.refreshStatus().catch(() => {});
      keycloakSection(box);
    } catch (err) {
      errors.server(err);
    }
  });
}

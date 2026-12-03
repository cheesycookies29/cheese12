import { api } from '../api.js';
import { ctx } from '../state.js';
import { html, mount, modal, toast } from '../ui.js';
import { twoFactorSetup } from './security.js';
import { ssoErrorMessage, SSO_START_PATH } from '/shared/sso.js';

const DEFAULT_COMPANY = 'Lancaster Technology and Development Corporation';

// The sign-in screens (Ink frame, 0.82): the same Ink bar as inside CORE across the top, the light grey
// page, and one white card in the middle with the form; under it a help line where there is one, and
// the company's copyright at the foot. On a phone the card loses its border and fills the width. The
// button and links take the company colour (Admin panel → Settings & branding), and the company's
// logo, when it has one, sits at the top of the card.
function authScreen(el, card, { help = '' } = {}) {
  const b = ctx.brand || {};
  const company = b.companyName || DEFAULT_COMPANY;
  mount(el, html`
    <div class="auth-screen">
      <header class="auth-bar">
        <img class="auth-bar-mark" src="/img/core-mark.svg" alt="" />
        <span class="auth-bar-word"><strong>CORE</strong><em>ERP by Lancaster</em></span>
      </header>
      <main class="auth-main">
        ${card}
        ${help}
      </main>
      <footer class="auth-legal">© ${new Date().getFullYear()} ${company}</footer>
    </div>`);
  const form = el.querySelector('.auth-card');
  if (b.logo) form.insertAdjacentHTML('afterbegin', html`<img class="auth-logo" src="${b.logo}" alt="${company}" />`.toString());
  // The first field is ready to type in (the code field on the code screen).
  form.querySelector('input')?.focus();
  // Show / Hide: named for what it does, and pressed while the password shows (QA: it was read as "Password Show").
  form.querySelectorAll('[data-toggle-pw]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const input = btn.previousElementSibling;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(show));
    }),
  );
  return form;
}

// The company name under "Sign in", as the page shows it everywhere else.
const companyLine = () => html`<p class="auth-sub">${(ctx.brand || {}).companyName || DEFAULT_COMPANY}</p>`;

const passwordField = (label, name, autocomplete) => html`
  <label class="field"><span>${label}</span>
    <div class="pw-wrap"><input type="password" name="${name}" autocomplete="${autocomplete}" required /><button type="button" class="link" data-toggle-pw aria-label="Show password" aria-pressed="false">Show</button></div>
  </label>`;

// The form's message: announced by screen readers (role="alert"), under the button so nothing above it
// moves when it appears, and left on screen until the next answer replaces it.
const formError = html`<p class="form-error" role="alert" hidden></p>`;
function showError(errorEl, message) {
  // The same message again (another wrong password) is announced again: a zero-width space alternates.
  const again = errorEl.textContent.replace(/\u200b$/, '') === message && !errorEl.textContent.endsWith('\u200b');
  errorEl.textContent = again ? `${message}\u200b` : message;
  errorEl.hidden = false;
}

function onSubmit(form, handler) {
  const errorEl = form.querySelector('.form-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await handler(Object.fromEntries(new FormData(form)));
    } catch (err) {
      showError(errorEl, err.message);
      btn.disabled = false;
    }
  });
}

// Under the sign-in card: who to ask, and the IT Service Desk's public form when the company has it on
// (the same public answer the /support page reads; nothing is shown about it when it is off).
function helpLine(el) {
  const p = el.querySelector('.auth-help');
  api.get('/api/public/helpdesk').then((cfg) => {
    if (!cfg?.enabled || !p.isConnected) return;
    mount(p, html`Can't sign in? Ask your administrator to reset your password, or <a href="/support">contact the IT Service Desk</a>.`);
  }).catch(() => {});
}

// Microsoft's four-square logo, as its sign-in button guidance draws it.
const MS_LOGO = html`<svg viewBox="0 0 21 21" aria-hidden="true" focusable="false"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>`;

// A Microsoft sign-in that did not work comes back as /?sso_error=<code>: its sentence, once (the
// address is cleaned so a reload does not show it again).
function ssoErrorFromAddress() {
  const params = new URLSearchParams(location.search);
  const code = params.get('sso_error');
  if (!code) return '';
  params.delete('sso_error');
  const rest = params.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  return ssoErrorMessage(code);
}

export function loginView(el, { onSignedIn, error = '' }) {
  // Sign in with Microsoft (0.83): its button above the form when the company has it on; when it is
  // required for everyone but administrators, the password form is folded away behind a link.
  const sso = ctx.microsoftSignIn || {};
  const folded = sso.enabled && sso.mode === 'required';
  const fields = html`
      <label class="field"><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required /></label>
      ${passwordField('Password', 'password', 'current-password')}
      <button class="btn primary block" type="submit">Sign in</button>`;
  const form = authScreen(el, html`
    <form class="auth-card" novalidate>
      <h1>Sign in</h1>
      ${companyLine()}
      ${sso.enabled ? html`<a class="ms-signin" id="ms-signin" href="${SSO_START_PATH}">${MS_LOGO}<span>Sign in with Microsoft</span></a>` : ''}
      ${sso.enabled && !folded ? html`<p class="auth-or" aria-hidden="true">or</p>` : ''}
      ${folded ? html`<p class="auth-foot"><button type="button" class="link" id="show-password" aria-expanded="false" aria-controls="pw-fold">Administrator? Sign in with a password</button></p>
        <div class="pw-fold" id="pw-fold" hidden>${fields}</div>` : fields}
      ${formError}
    </form>`, { help: sso.enabled ? html`<p class="auth-help">Can't sign in? Ask your administrator.</p>` : html`<p class="auth-help">Can't sign in? Ask your administrator to reset your password.</p>` });
  helpLine(el);
  // The Microsoft button is where to start; the cursor is not put in a folded-away field.
  if (sso.enabled) form.querySelector('#ms-signin').focus();
  if (folded) {
    form.querySelector('#show-password').addEventListener('click', (e) => {
      form.querySelector('#pw-fold').hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
      e.target.closest('.auth-foot').hidden = true;
      form.querySelector('[name=username]').focus();
    });
  }
  const shown = error || ssoErrorFromAddress();
  if (shown) showError(form.querySelector('.form-error'), shown);
  onSubmit(form, async ({ username, password }) => {
    if (!username || !password) throw new Error('Enter your username and password.');
    const res = await api.post('/api/auth/login', { username, password });
    // With 2-step verification on, the code from the authenticator app comes next.
    if (res.twoFactorRequired) return codeView(el, { challenge: res.challenge, onSignedIn });
    onSignedIn();
  });
}

// The second step of signing in: the 6-digit code from the authenticator app, or a recovery code.
function codeView(el, { challenge, onSignedIn }) {
  const form = authScreen(el, html`
    <form class="auth-card" novalidate>
      <h1>Enter your code</h1>
      <p class="auth-sub code-hint">Open your authenticator app and enter the 6&#8209;digit code for <strong>CORE ERP</strong>.</p>
      <label class="field"><span class="code-label">Code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required /></label>
      <button class="btn primary block" type="submit">Verify and sign in</button>
      ${formError}
      <p class="auth-foot"><button type="button" class="link" id="use-recovery">Lost your phone? Use a recovery code</button></p>
      <p class="auth-foot"><button type="button" class="link" id="start-over">Back to sign in</button></p>
    </form>`);
  const input = form.querySelector('[name=code]');
  form.querySelector('#use-recovery').addEventListener('click', (e) => {
    input.setAttribute('inputmode', 'text');
    input.removeAttribute('maxlength');
    input.setAttribute('autocomplete', 'off');
    form.querySelector('.code-label').textContent = 'Recovery code';
    form.querySelector('.code-hint').textContent = 'Enter one of the recovery codes you saved, for example K7QPM-2XW4D. Each works once.';
    e.target.closest('.auth-foot').hidden = true;
    // The old error said to use a recovery code: it no longer applies.
    const err = form.querySelector('.form-error');
    err.hidden = true;
    err.textContent = '';
    input.value = '';
    input.focus();
  });
  form.querySelector('#start-over').addEventListener('click', () => loginView(el, { onSignedIn }));
  onSubmit(form, async ({ code }) => {
    if (!String(code || '').trim()) throw new Error('Enter the code.');
    try {
      await api.post('/api/auth/2fa', { challenge, code });
    } catch (err) {
      // The sign-in expired or too many wrong codes: back to the password, with the reason on the form.
      if (/username and password again/.test(err.message)) return loginView(el, { onSignedIn, error: err.message });
      throw err;
    }
    onSignedIn();
  });
}

// The company requires 2-step verification for this account and it is not set up yet.
export function forceTwoFactorView(el, { onSignedIn, onSignOut }) {
  const card = authScreen(el, html`
    <div class="auth-card">
      <h1>Set up 2-step verification</h1>
      <p class="auth-sub">Your company requires 2-step verification for your account. It takes a minute, with an app on your phone.</p>
      <div class="tfa-box"></div>
      <p class="auth-foot"><button type="button" class="link" id="sign-out-link">Sign out</button></p>
    </div>`);
  card.querySelector('#sign-out-link').addEventListener('click', onSignOut);
  twoFactorSetup(card.querySelector('.tfa-box'), { onDone: () => onSignedIn() });
}

export function setupView(el, { onSignedIn }) {
  const form = authScreen(el, html`
    <form class="auth-card" novalidate>
      <h1>Welcome! Let's get set up</h1>
      <p class="auth-sub">Create the first <strong>Administrator</strong> account. You can add HR, payroll, IT and employee accounts after signing in.</p>
      <label class="field"><span>Your full name</span><input name="name" autocomplete="name" required /></label>
      <label class="field"><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="e.g. admin" required /></label>
      ${passwordField('Password (at least 8 characters)', 'password', 'new-password')}
      ${passwordField('Confirm password', 'confirm', 'new-password')}
      <button class="btn primary block" type="submit">Create account and sign in</button>
      ${formError}
    </form>`);
  onSubmit(form, async ({ name, username, password, confirm }) => {
    if (password !== confirm) throw new Error('The passwords do not match.');
    await api.post('/api/auth/setup', { name, username, password });
    toast('Administrator account created.');
    onSignedIn();
  });
}

export function forcePasswordView(el, { onSignedIn, onSignOut }) {
  const form = authScreen(el, html`
    <form class="auth-card" novalidate>
      <h1>Choose a new password</h1>
      <p class="auth-sub">Hi ${ctx.user.name}. Your password was set by an administrator, so please replace it before continuing.</p>
      ${passwordField('Current (temporary) password', 'currentPassword', 'current-password')}
      ${passwordField('New password (at least 8 characters)', 'newPassword', 'new-password')}
      ${passwordField('Confirm new password', 'confirm', 'new-password')}
      <button class="btn primary block" type="submit">Save and continue</button>
      ${formError}
      <p class="auth-foot"><button type="button" class="link" id="sign-out-link">Sign out</button></p>
    </form>`);
  form.querySelector('#sign-out-link').addEventListener('click', onSignOut);
  onSubmit(form, async ({ currentPassword, newPassword, confirm }) => {
    if (newPassword !== confirm) throw new Error('The new passwords do not match.');
    await api.post('/api/auth/change-password', { currentPassword, newPassword });
    toast('Password changed.');
    onSignedIn();
  });
}

export function openChangePassword() {
  modal({
    title: 'Change password',
    submitLabel: 'Change password',
    body: html`<div class="stack tight">
      <label class="field"><span>Current password</span><input type="password" name="currentPassword" autocomplete="current-password" required /></label>
      <label class="field"><span>New password (at least 8 characters)</span><input type="password" name="newPassword" autocomplete="new-password" required /></label>
      <label class="field"><span>Confirm new password</span><input type="password" name="confirm" autocomplete="new-password" required /></label>
    </div>`,
    onSubmit: async (f) => {
      const { currentPassword, newPassword, confirm } = Object.fromEntries(new FormData(f));
      if (newPassword !== confirm) throw new Error('The new passwords do not match.');
      await api.post('/api/auth/change-password', { currentPassword, newPassword });
      toast('Password changed. Other devices have been signed out.');
    },
  });
}

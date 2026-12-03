// The sign-in screens (0.82, "Ink frame"): the Ink bar of the app, the light grey page and one white
// card; the button reads "Sign in" (the guides say "choose Sign in", QA X-24); the QA accessibility
// fixes (the error announced and left on screen, the Show button named and pressed, the first field
// focused, focus rings of at least 3 : 1); the help line and the IT Service Desk link; and what
// password managers and the 2-step flow rely on, unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THEMES, contrast } from '../shared/brand.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const login = read('public/js/views/login.js');
const css = read('public/css/styles.css');
// The sign-in rules: from the Sign-in heading to the shared password box rules.
const authCss = css.slice(css.indexOf('/* ===== Sign-in ===== */'), css.indexOf('.pw-wrap { position: relative; }'));
const rule = (sel) => authCss.match(new RegExp(`\\n${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] || '';

test('the old landing page is gone: no stage, slogan, kicker, gold shapes, module list or cream panel', () => {
  for (const gone of ['auth-stage', 'auth-intro', 'auth-kicker', 'auth-modules', 'auth-panel', 'auth-wordmark', 'core-mark-line.svg', 'headline', 'MODULES']) {
    assert.ok(!login.includes(gone), `login.js no longer has ${gone}`);
  }
  assert.doesNotMatch(css, /\.auth-(stage|intro|kicker|modules|panel|wordmark)\b/, 'their styles are gone too, dark-mode overrides included');
  assert.doesNotMatch(authCss, /#fbf7f0|#f2c373|var\(--accent\)/, 'no cream or gold on the sign-in screens');
});

test('the Ink frame: the bar of the app, the grey page, one white card, the company footer', () => {
  assert.match(login, /<header class="auth-bar">\s*<img class="auth-bar-mark" src="\/img\/core-mark\.svg" alt="" \/>\s*<span class="auth-bar-word"><strong>CORE<\/strong><em>ERP by Lancaster<\/em><\/span>/);
  assert.match(login, /<footer class="auth-legal">© \$\{new Date\(\)\.getFullYear\(\)\} \$\{company\}<\/footer>/);
  assert.match(rule('.auth-bar'), /height: 56px;.*background: var\(--hd-bg\)/, 'the bar takes the Ink colour, light and dark');
  assert.match(rule('.auth-bar-word strong'), /letter-spacing: 0\.14em;.*color: var\(--hd-strong\)/);
  assert.match(rule('.auth-screen'), /background: var\(--bg\)/);
  const card = rule('.auth-card');
  assert.match(card, /max-width: 400px/);
  assert.match(card, /background: var\(--surface\)/);
  assert.match(card, /border: 1px solid/);
  assert.match(card, /border-radius: 12px/);
  assert.match(rule('.auth-card input:not([type=\'checkbox\']):not([type=\'radio\'])'), /height: 46px;.*border-radius: 8px/);
  const btn = rule('.auth-card .btn.primary.block');
  assert.match(btn, /border-radius: 8px/);
  assert.doesNotMatch(btn, /letter-spacing|box-shadow/, 'a plain button: no gold stripe, no letter-spacing');
  // Every screen is drawn in the frame, with its heading.
  for (const h of ['Sign in', 'Enter your code', 'Set up 2-step verification', "Welcome! Let's get set up", 'Choose a new password']) {
    assert.ok(login.includes(`<h1>${h}</h1>`), `${h} is the card's heading`);
  }
  assert.equal(login.match(/authScreen\(el, html`/g).length, 5, 'sign in, the code, 2-step setup, first-run setup and the new password');
  assert.match(login, /const companyLine = \(\) => html`<p class="auth-sub">\$\{\(ctx\.brand \|\| \{\}\)\.companyName \|\| DEFAULT_COMPANY\}<\/p>`/, 'the company under Sign in');
});

test('the button reads "Sign in", as the guides say (QA X-24)', () => {
  assert.match(login, /<button class="btn primary block" type="submit">Sign in<\/button>/);
  assert.ok(!login.includes('Sign in to CORE'));
  assert.match(read('docs/guides/getting-started.md'), /then choose \*\*Sign in\*\*/);
});

test('the error is announced, stays on screen and does not move the form', () => {
  assert.match(login, /const formError = html`<p class="form-error" role="alert" hidden><\/p>`;/);
  // On every form, under the button: nothing above it moves when it appears.
  const forms = login.split('<form class="auth-card"').slice(1).map((f) => f.slice(0, f.indexOf('</form>')));
  assert.equal(forms.length, 4);
  for (const f of forms) assert.ok(f.indexOf('${formError}') > f.indexOf('type="submit"'), 'the message comes after the button');
  // Not hidden while the next try is sent; the same message again is announced again.
  const submit = login.slice(login.indexOf('function onSubmit'), login.indexOf('function helpLine'));
  assert.doesNotMatch(submit, /errorEl\.hidden = true/);
  assert.match(login, /errorEl\.textContent = again \? `\$\{message\}\\u200b` : message;/);
  // Too many wrong codes: back to the password with the reason on the form, not in a toast that goes.
  assert.match(login, /return loginView\(el, \{ onSignedIn, error: err\.message \}\)/);
  assert.match(rule('.auth-main'), /padding: clamp\(24px, 11vh, 112px\)/, 'the card sits from the top, not centred, so it does not shift when it grows');
});

test('Show is named "Show password" and pressed while the password shows', () => {
  assert.match(login, /<button type="button" class="link" data-toggle-pw aria-label="Show password" aria-pressed="false">Show<\/button>/);
  assert.match(login, /btn\.setAttribute\('aria-label', show \? 'Hide password' : 'Show password'\);/);
  assert.match(login, /btn\.setAttribute\('aria-pressed', String\(show\)\);/);
});

test('focus: the first field on load (the code field on the code screen), and rings of at least 3 : 1', () => {
  assert.match(login, /form\.querySelector\('input'\)\?\.focus\(\);/);
  const code = login.slice(login.indexOf('function codeView'), login.indexOf('export function forceTwoFactorView'));
  assert.ok(code.indexOf('name="code"') < code.indexOf('type="submit"') && !/<input[^>]*name="(?!code)/.test(code.slice(0, code.indexOf('name="code"'))), 'the code is the first field there');
  assert.match(rule('.auth-card input:focus'), /outline: 2px solid var\(--brand-text\)/);
  assert.match(authCss, /\.auth-card \.btn:focus-visible, \.auth-card \.link:focus-visible, \.auth-help a:focus-visible \{ outline: 2px solid var\(--brand-text\)/);
  const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, pa, b) => hex(rgb(a).map((v, i) => v * pa + rgb(b)[i] * (1 - pa)));
  for (const { brand } of Object.values(THEMES)) {
    // Light: the ring is the brand colour on white and on the grey page; dark: its light tint on the card and page.
    for (const bg of ['#ffffff', '#f5f6f8']) assert.ok(contrast(brand, bg) >= 3, `${brand} ring on ${bg}`);
    for (const bg of ['#111827', '#0b1120']) assert.ok(contrast(mix(brand, 0.45, '#ffffff'), bg) >= 3, `${brand} dark ring on ${bg}`);
  }
});

test('help: ask the administrator, and the IT Service Desk form when the company has it on', () => {
  assert.match(login, /<p class="auth-help">Can't sign in\? Ask your administrator to reset your password\.<\/p>/);
  // The public answer the /support page reads; no new endpoint, and nothing when it is off.
  assert.match(login, /api\.get\('\/api\/public\/helpdesk'\)\.then\(\(cfg\) => \{\s*if \(!cfg\?\.enabled/);
  assert.match(login, /or <a href="\/support">contact the IT Service Desk<\/a>\./);
  assert.match(read('public/js/support.js'), /api\.get\('\/api\/public\/helpdesk'\)/);
  assert.match(rule('.auth-help a'), /text-decoration: underline/, 'a link told apart from the text around it by more than colour');
});

test('phones, dark mode and reduced motion', () => {
  const phone = authCss.slice(authCss.indexOf('@media (max-width: 600px)'));
  assert.match(phone, /\.auth-card \{ max-width: none; padding: 0; border: 0;/, 'the card fills the width without a border');
  assert.match(rule('.auth-card input:not([type=\'checkbox\']):not([type=\'radio\'])'), /scroll-margin-bottom: 96px/, 'a field scrolled into view above the keyboard brings the button with it');
  assert.match(rule('.auth-screen'), /min-height: 100dvh/);
  assert.match(authCss, /@media \(prefers-reduced-motion: reduce\) \{ \.auth-screen \*/);
  assert.match(authCss, /:root\[data-theme='dark'\] \.auth-logo \{/);
});

test('what password managers and the 2-step flow rely on is unchanged', () => {
  for (const attr of ['name="username" autocomplete="username"', "passwordField('Password', 'password', 'current-password')", 'name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7"',
    "passwordField('Current (temporary) password', 'currentPassword', 'current-password')", "passwordField('New password (at least 8 characters)', 'newPassword', 'new-password')",
    'name="name" autocomplete="name"', 'id="use-recovery"', 'id="start-over">Back to sign in', 'Verify and sign in', 'Save and continue', 'Create account and sign in', "api.post('/api/auth/login'", "api.post('/api/auth/2fa'"]) {
    assert.ok(login.includes(attr), `login.js keeps ${attr}`);
  }
});

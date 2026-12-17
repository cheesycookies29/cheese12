// ATLAS home (/): one sign-in, then the day sheet: what waits for this person in every system (Academic, Learn,
// People, Finance, Documents), the systems as a strip of names, and the school's dates, news and forms on the desk.
// Systems that are not built yet are named as "Coming soon".
import { api } from '../api.js';
import { html, mount, option, fmtDate, fmtMinutes, toast, money, today, modal, confirmDialog } from '../ui.js';
import { ctx, applyBranding, failureNotice, authPlate, toastOnNextPage, atlasWord, markSrc, BYLINE, poweredBy, ssoBlock, passwordFields, showSsoError, passwordField, onFormSubmit, forcePasswordView, openChangePassword, setTheme, isDark, renderThemeButton, campusMenu, wireCampusMenu } from '../shell.js';
import { icon, iconSvg, glyph } from '../icons.js';
import { mountUserMenu, mountQuick, mountSystems, accountHref } from '../account/topbar.js';
import { mountBell } from '../account/notifications.js';
import { mountChat } from '../account/chat.js';
import { orderSystems, canOpen } from '/shared/systems.js';
import { codeStep, forceTwoFactorView } from '../account/two-factor.js';
import { schoolBrand, brand, brandText } from '../brand.js';
import { SEXES, EDUCATION_LEVELS, ADDRESS_MAX, EARLIEST_BIRTH_DATE, listInWords } from '/shared/recruitment.js';
import { poolTickText, poolPrivacyText } from '/shared/recruitment-assess.js';
import { NAME_MAX, EMAIL_MAX, PASSWORDS_DIFFER, formatMobile, ADDRESS_MAX as REG_ADDRESS_MAX } from '/shared/registration.js';
import { formsCss, formGroups, wireSearch, formLink } from '../forms.js';
import { greetingAt, dateLabel, attendanceToday, attendanceText, manilaClock, startWords } from '/shared/home-today.js';
import { dash, wrap, grid, rail, sheet, group, line, empty, passedOn, block, say, rows, dates, bars, fold, btn, popover, panel, scrim, wireLayers, daysBetween, SOON_DAYS } from '../dash.js';
import { clockFromButton, confirmEarlyOut } from '../account/clock.js';

const authEl = document.getElementById('auth');
const appEl = document.getElementById('app');
const NEXT_OK = { portal: ['/lms/', '/hris/', '/academic/', '/finance/', '/tools/', '/documents/', '/help/', '/chat/'], admin: ['/admin', '/hris/', '/academic/', '/finance/', '/tools/', '/documents/', '/help/', '/chat/'], hris: ['/hris/', '/finance/', '/tools/', '/documents/', '/help/', '/chat/'] };
const next = new URLSearchParams(location.search).get('next');

document.getElementById('theme-btn').addEventListener('click', () => setTheme(!isDark()));

function showAuth(render) {
  document.body.classList.add('auth-mode');
  document.body.classList.remove('booting');
  render(authEl);
}

// ----- Signed out -----
// jobs: open job openings anyone may apply for; the bar at the top then links to them.
// publicForms: forms anyone may download (Document circulation); the bar then links to them.
let jobsOpen = 0;
let publicForms = 0;
function hubScreen(card, systems, line, { wide = false } = {}) {
  const form = authPlate(authEl, {
    line,
    card,
    wide,
    links: html`${jobsOpen ? html`<a href="#jobs" id="jobs-link" aria-label="Job openings">${icon('briefcase', 16)} <span>Job openings</span></a>` : ''}${publicForms ? html`<a href="#forms" id="forms-link" aria-label="Forms">${icon('download', 16)} <span>Forms</span></a>` : ''}`,
    ledger: [...systems.filter((s) => s.status === 'live'), ...systems.filter((s) => s.status !== 'live')].map((s) => [s.product, s.status !== 'live']),
  });
  return form;
}

function signInView(status) {
  if (status.setupRequired) {
    return hubScreen(html`<div class="auth-card"><h2>Not set up yet</h2><p class="muted">An administrator needs to set up the system first: create the administrator account and name the school.</p><a class="btn primary block" href="/admin">Set up in the admin panel</a></div>`, status.systems);
  }
  const form = hubScreen(html`
    <form class="auth-card" novalidate>
      <h2 class="sr-only">Sign in</h2>
      ${ssoBlock(status.sso, next || '/')}
      ${passwordFields(status.sso, html`<label class="field"><span>Username or email</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required /></label>
      ${passwordField('Password', 'password', 'current-password')}
      <button class="btn ${status.sso?.enabled ? '' : 'primary'} block" type="submit">Sign in</button>`)}
      <p role="alert" class="form-error" hidden></p>
      ${status.registrationOpen ? html`<div class="auth-or"><span>New student?</span></div>
      <button type="button" class="btn block register-btn" id="register">${icon('userPlus', 18)} Register account</button>` : ''}
      ${status.jobs ? html`<p class="auth-switch">Looking for a job? <a href="#jobs" id="see-jobs">See job openings</a></p>` : ''}
      ${status.publicForms ? html`<p class="auth-switch">Need a form? <a href="#forms" id="see-forms">Download forms</a> without signing in.</p>` : ''}
      <p class="auth-foot">${status.sso?.enabled && !status.sso.passwords ? 'Trouble signing in? Ask the registrar or your administrator.' : 'Forgot your password? Ask the registrar or your administrator to reset it.'}</p>
    </form>`, status.systems, brandText('ATLAS · Sign in'));
  form.querySelector('#register')?.addEventListener('click', () => {
    history.replaceState(null, '', `${location.pathname}${location.search}#register`);
    registerView(status);
  });
  showSsoError(form);
  onFormSubmit(form, async ({ username, password }) => {
    if (!username || !password) throw new Error('Enter your username or email, and your password.');
    const res = await api.post('/api/hub/login', { username, password });
    // With 2-step verification on, the code from the authenticator app comes next.
    if (res.twoFactorRequired) {
      return codeStep({ render: (card) => hubScreen(card, status.systems, brandText('ATLAS · Sign in')), verifyUrl: '/api/hub/login/verify', challenge: res.challenge, onSignedIn: boot, onBack: () => signInView(status) });
    }
    boot();
  });
}

// ----- Forms anyone may download (Document circulation, server/forms.js): signed out, no account -----
async function publicFormsView(status) {
  formsCss();
  const line = brandText('ATLAS · Forms');
  hubScreen(html`<div class="auth-card forms-card"><h2>Forms</h2><p class="muted">Loading…</p></div>`, status.systems, line);
  let d;
  try {
    d = await api.get('/api/public/forms');
  } catch (err) {
    d = { total: 0, modules: [], error: err.message };
  }
  hubScreen(html`<div class="auth-card forms-card">
      <h2>Forms</h2>
      <p class="muted">${d.total ? `Forms of ${status.branding.schoolName} you can download without an account, always the latest version.` : d.error || 'There are no forms to download here right now.'}</p>
      ${d.total > 6 ? html`<input type="search" data-form-search placeholder="Search forms…" aria-label="Search forms" />` : ''}
      ${d.modules.map((m) => html`${d.modules.length > 1 ? html`<h3 class="form-module">${m.name}</h3>` : ''}<div class="form-groups">${formGroups(m.categories, (f) => `/api/public/forms/${f.id}/file`)}</div>`)}
      <p class="muted" data-form-none hidden>No form matches.</p>
      <p class="auth-switch">Have an account? <button type="button" class="link" id="back">Sign in</button> for the forms of your systems.</p>
    </div>`, status.systems, line);
  wireSearch(authEl);
  authEl.querySelector('#back').addEventListener('click', () => {
    history.replaceState(null, '', location.pathname + location.search);
    signInView(status);
  });
}

// ----- Job openings and signing up as a job applicant (People → Recruitment; server/recruitment.js) -----
// Signed out, anyone may read the openings that are Open to all, then sign up with basic information
// only: that makes a temporary applicant account, which opens People's jobs area.
const localDay = (iso) => today(new Date(iso));
const jobLine = (o) => [o.office, o.campusName].filter(Boolean).join(' · ');
const salaryOf = (o) => (o.salaryGrade ? `SG ${o.salaryGrade}${o.monthlySalary ? ` · ${money(o.monthlySalary)} a month` : ''}` : '');
async function jobsView(status) {
  const back = () => {
    history.replaceState(null, '', location.pathname + location.search);
    signInView(status);
  };
  hubScreen(html`<div class="auth-card jobs-card"><h2>Job openings</h2><p class="muted">Loading…</p></div>`, status.systems, brandText('ATLAS · Job openings'));
  let d;
  try {
    d = await api.get('/api/jobs/openings');
  } catch (err) {
    d = { openings: [], signUpOpen: false, error: err.message };
  }
  hubScreen(html`<div class="auth-card jobs-card">
      <h2>Job openings</h2>
      <p class="muted">${d.openings.length ? `Positions open at ${status.branding.schoolName}. Choose one to read its qualification standards.` : d.error || 'There are no openings right now. Please check again later.'}</p>
      ${d.openings.length ? html`<div class="job-list">${d.openings.map((o) => html`<details class="job-item">
        <summary><strong>${o.title}</strong><small>${jobLine(o)}</small><small>${[salaryOf(o), `${o.vacancies} vacanc${o.vacancies === 1 ? 'y' : 'ies'}`, `apply by ${fmtDate(o.closingDate)}`].filter(Boolean).join(' · ')}</small></summary>
        ${o.description ? html`<p class="small pre">${o.description}</p>` : ''}
        <dl class="job-qs">${[['Education', o.education], ['Training', o.training], ['Experience', o.experience], ['Eligibility', o.eligibility]].map(([k, v]) => html`<dt>${k}</dt><dd>${v || '—'}</dd>`)}</dl>
      </details>`)}</div>` : ''}
      ${d.signUpOpen ? html`<button type="button" class="btn primary block" id="signup">Sign up to apply</button>` : ''}
      <p class="auth-switch">Signed up already, or work at the school? <button type="button" class="link" id="back">Sign in</button></p>
      <p class="auth-foot">Employees apply with their own account, from People → Job openings.</p>
    </div>`, status.systems, brandText('ATLAS · Job openings'));
  authEl.querySelector('#back').addEventListener('click', back);
  authEl.querySelector('#signup')?.addEventListener('click', () => signUpView(status, d));
}

// The sign-up form: the fixed fields (always required), then the fields HR shows (PL-016), each marked
// required or optional, and a privacy notice that lists exactly what this form collects.
const req = (required) => (required ? html`<em aria-hidden="true">*</em>` : html` <span class="muted">(optional)</span>`);
const flag = (required) => (required ? 'required' : '');
function signUpField(f, form) {
  switch (f.id) {
    case 'phone':
      return html`<label class="field"><span>Mobile number${req(f.required)}</span><input type="tel" name="phone" autocomplete="tel" placeholder="09xx xxx xxxx" ${flag(f.required)} /></label>`;
    case 'sex':
      return html`<label class="field"><span>Sex${req(f.required)}</span><select name="sex" ${flag(f.required)}>${option('', f.required ? 'Choose…' : '—')}${SEXES.map(([k, l]) => option(k, l))}</select></label>`;
    case 'birthDate':
      return html`<label class="field"><span>Date of birth${req(f.required)}</span><input type="date" name="birthDate" autocomplete="bday" min="${EARLIEST_BIRTH_DATE}" max="${form.latestBirthDate}" ${flag(f.required)} /><span class="hint" id="dob-hint">You must be at least ${form.minAge} years old.</span></label>`;
    case 'address':
      return html`<label class="field"><span>Home address${req(f.required)}</span><textarea name="address" rows="2" maxlength="${ADDRESS_MAX}" autocomplete="street-address" placeholder="House no., street, barangay, town or city, province" ${flag(f.required)}></textarea></label>`;
    case 'education':
      return html`<label class="field"><span>Highest educational attainment${req(f.required)}</span><select name="education" ${flag(f.required)}>${option('', f.required ? 'Choose…' : '—')}${EDUCATION_LEVELS.map(([k, l]) => option(k, l))}</select><span class="hint">The highest level you have reached, finished or not.</span></label>`;
    case 'campus':
      return html`<label class="field"><span>Preferred campus or place of assignment${req(f.required)}</span><select name="campus" ${flag(f.required)}>${option('', f.required ? 'Choose…' : 'No preference')}${form.campuses.map((c) => option(c.id, c.name))}</select></label>`;
    default:
      return '';
  }
}
function signUpView(status, jobs) {
  const closes = fmtDate(localDay(new Date(Date.now() + jobs.accountDays * 86400000).toISOString()));
  const form = jobs.signUp;
  const aboutYou = form.fields.some((f) => f.id !== 'phone');
  const el = hubScreen(html`
    <form class="auth-card" novalidate>
      <h2>Sign up to apply</h2>
      <p class="muted">Basic information only: your name, how to reach you${aboutYou ? ', a few details about you' : ''} and a password. Documents come later, with each application. Fields marked <em class="req">*</em> are required.</p>
      <label class="field"><span>Full name${req(true)}</span><input name="name" autocomplete="name" required /></label>
      <label class="field"><span>Email${req(true)}</span><input type="email" name="email" autocomplete="email" required /></label>
      ${form.fields.map((f) => signUpField(f, form))}
      <label class="field"><span>Choose a username${req(true)}</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required /><span class="hint">3 to 40 lowercase letters, numbers, dots, dashes or underscores.</span></label>
      ${passwordField(html`Choose a password (at least 8 characters)${req(true)}`, 'password', 'new-password')}
      <div class="privacy-notice" role="note">
        <strong>${icon('shield', 15)} Your privacy</strong>
        <p>${status.branding.schoolName} keeps what you give here (your ${listInWords(form.collects)}) and your applications, only to consider you for its job openings and to contact you about them. The school's HR staff see them; other applicants never do.</p>
        <p>Your applicant account is open for ${jobs.accountDays} days, until ${closes}. ${jobs.purgeDays ? `${jobs.purgeDays} days after it closes, the account and the personal details in your applications are removed.` : 'Once it closes, HR removes the account and the personal details in your applications.'} You can ask HR to remove them sooner (Data Privacy Act of 2012).</p>
        <p id="pool-notice" hidden><strong>Pool of applicants:</strong> ${poolPrivacyText(jobs.poolMonths)}</p>
      </div>
      <label class="check-row"><input type="checkbox" name="pool" value="yes" id="pool-tick" /> <span>${poolTickText(jobs.poolMonths)} <span class="muted">(optional)</span></span></label>
      <label class="check-row"><input type="checkbox" name="consent" value="yes" /> <span>I have read this notice and agree to it.</span></label>
      <p role="alert" class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Create my applicant account</button>
      <p class="auth-switch"><button type="button" class="link" id="back">← Back to job openings</button></p>
    </form>`, status.systems, brandText('ATLAS · Job openings'));
  el.querySelector('#back').addEventListener('click', () => jobsView(status));
  // The privacy notice names the pool only when the box is ticked.
  el.querySelector('#pool-tick').addEventListener('change', (e) => (el.querySelector('#pool-notice').hidden = !e.target.checked));
  // The date as ATLAS shows it, under the date box: the box itself follows the browser's language.
  const dob = el.querySelector('[name=birthDate]');
  dob?.addEventListener('change', () => {
    el.querySelector('#dob-hint').textContent = dob.value ? `${fmtDate(dob.value)}. You must be at least ${form.minAge} years old.` : `You must be at least ${form.minAge} years old.`;
  });
  onFormSubmit(el, async (v) => {
    const answers = Object.fromEntries(form.fields.map((f) => [f.id, v[f.id] ?? '']));
    const out = await api.post('/api/jobs/signup', { name: v.name, email: v.email, username: v.username, password: v.password, ...answers, pool: v.pool === 'yes', consent: v.consent === 'yes' });
    // Signed in at once, and on to People's Job openings (boot sends applicants there).
    const res = await api.post('/api/hub/login', { username: out.username, password: v.password });
    if (res.twoFactorRequired) {
      return codeStep({ render: (card) => hubScreen(card, status.systems, brandText('ATLAS · Sign in')), verifyUrl: '/api/hub/login/verify', challenge: res.challenge, onSignedIn: boot, onBack: () => signInView(status) });
    }
    toastOnNextPage('Your applicant account is ready. Choose an opening to apply.', 'ok');
    boot();
  });
}

// ----- Create student account ("Register account" on the sign-in card; shared/registration.js) -----
// New students register themselves: campus, title, name, email, mobile number and a password. The
// account waits for the registrar (Admin panel → Applicants); once admitted, they sign in with the email.
const REG_LINE = 'Create Student Account';
const regTitle = (what) => `${what} · ${brand()}`; // the short name in school mode (brand.js)
// What the agreement line calls the school: its short name when its brand leads, else its name.
const schoolCalled = (b) => (schoolBrand() && b.shortName ? b.shortName : b.schoolName);
function backToSignIn(status) {
  history.replaceState(null, '', location.pathname + location.search);
  document.title = `${brand()} · ${status.branding.schoolName}`;
  signInView(status);
}
// A password box with an eye button that shows or hides what was typed.
const eyeField = (label, name, hint = '') => html`<label class="field"><span>${label}</span>
  <div class="pw-wrap eye"><input type="password" name="${name}" autocomplete="new-password" maxlength="200" required /><button type="button" class="pw-eye" data-eye aria-label="Show password" aria-pressed="false" title="Show password">${icon('eye', 18)}</button></div>
  ${hint ? html`<span class="hint">${hint}</span>` : ''}</label>`;
// The Terms of Use or Privacy Policy: a link to the school's page, or its text in a window.
function policyLink(policy, label, id) {
  if (!policy) return '';
  return policy.url
    ? html`<a href="${policy.url}" target="_blank" rel="noopener">${label}</a>`
    : html`<button type="button" class="link" id="${id}">${label}</button>`;
}
function showPolicy(title, policy) {
  modal({ title, wide: true, submitLabel: null, body: html`<div class="policy-text">${policy.text}</div>` });
}

async function registerView(status) {
  const b = status.branding;
  const plate = (card) => hubScreen(card, status.systems, REG_LINE, { wide: true });
  document.title = regTitle(REG_LINE);
  plate(html`<div class="auth-card"><p class="muted">Loading…</p></div>`);
  let f;
  try {
    f = await api.get('/api/auth/register');
  } catch (err) {
    plate(html`<div class="auth-card"><h2>Registration is closed</h2><p class="muted">${err.status === 403 ? 'New student accounts cannot be created here right now. Contact the registrar\'s office.' : err.message}</p><button type="button" class="btn primary block" id="back">Back to sign in</button></div>`);
    return authEl.querySelector('#back').addEventListener('click', () => backToSignIn(status));
  }
  const one = f.campuses.length === 1 ? f.campuses[0] : null;
  const rule = `At least ${f.password.min} characters${f.password.lettersAndDigits ? ', with letters and digits' : ''}.`;
  const form = plate(html`
    <form class="auth-card reg-card" novalidate>
      <h2 class="sr-only">${REG_LINE}</h2>
      <p class="muted">For new students. The registrar reviews your registration; once you are admitted, you sign in with your email.</p>
      ${formLink('T-49', { lead: 'The enrollment form, to bring to the registrar with your requirements:', block: true })}
      ${one
        ? html`<label class="field"><span>Preferred Campus</span><input value="${one.name}" readonly required aria-describedby="campus-hint" /><input type="hidden" name="campusId" value="${one.id}" /><span class="hint" id="campus-hint">The school's only campus.</span></label>`
        : html`<label class="field"><span>Preferred Campus</span><select name="campusId" required>${option('', 'Select Option')}${f.campuses.map((c) => option(c.id, c.name))}</select></label>`}
      <div class="reg-pair">
        <label class="field"><span>Title</span><select name="title" autocomplete="honorific-prefix" required>${option('', 'Select Option')}${f.titles.map((t) => option(t, t))}</select></label>
        <label class="field"><span>First Name</span><input name="firstName" autocomplete="given-name" maxlength="${NAME_MAX}" required /></label>
      </div>
      <div class="reg-pair">
        <label class="field"><span>Middle Name <span class="muted field-optional">(optional)</span></span><input name="middleName" autocomplete="additional-name" maxlength="${NAME_MAX}" /></label>
        <label class="field"><span>Last Name</span><input name="lastName" autocomplete="family-name" maxlength="${NAME_MAX}" required /></label>
      </div>
      <div class="reg-pair">
        <label class="field"><span>Email Address</span><input type="email" name="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="${EMAIL_MAX}" required /><span class="hint">You sign in with it.</span></label>
        <label class="field"><span>Mobile Number</span><input type="tel" name="mobile" autocomplete="tel" inputmode="tel" maxlength="20" placeholder="09XX XXX XXXX" required /><span class="hint">09XXXXXXXXX or +639XXXXXXXXX.</span></label>
      </div>
      ${schoolFields(f, one)}
      <div class="reg-pair">
        ${eyeField('Password', 'password', rule)}
        ${eyeField('Confirm Password', 'confirmPassword')}
      </div>
      <p role="alert" class="form-error" hidden></p>
      <button class="btn primary block" type="submit">Register student account</button>
      <p class="auth-switch">Already have an account? <button type="button" class="link" id="to-sign-in">Click here</button> to sign in</p>
      <p class="auth-foot reg-agree">By using this service, you understand and agree to the ${schoolCalled(b)} online services ${f.terms ? html`${policyLink(f.terms, 'Terms of Use', 'terms-link')} and ` : ''}${policyLink(f.privacy, 'Privacy Policy', 'privacy-link')}.</p>
    </form>`);
  // The programs follow the campus; the year level shows for a student who does not start in first year.
  const programBox = form.querySelector('[name=programId]');
  const fillPrograms = () => {
    if (!programBox) return;
    const campusId = form.querySelector('[name=campusId]').value;
    const keep = programBox.value;
    const list = programsAt(f.programs, campusId);
    programBox.innerHTML = '';
    programBox.append(new Option(campusId ? (list.length ? 'Select Option' : 'No program is open for registration here') : 'Choose the campus first', ''));
    for (const p of list) programBox.append(new Option(`${p.code} · ${p.name}`, p.id, false, p.id === keep));
  };
  form.querySelector('[name=campusId]')?.addEventListener('change', fillPrograms);
  fillPrograms();
  const typeBox = form.querySelector('[name=studentType]');
  const yearField = form.querySelector('#reg-year');
  const showYear = () => {
    if (yearField) yearField.hidden = !typeBox?.value || typeBox.value === 'new';
  };
  typeBox?.addEventListener('change', showYear);
  showYear();
  // The form starts at the top: the first box is the campus (or the title when there is one campus).
  (one ? form.querySelector('[name=title]') : form.querySelector('[name=campusId]'))?.focus();
  form.querySelector('#to-sign-in').addEventListener('click', () => backToSignIn(status));
  form.querySelector('#terms-link')?.addEventListener('click', () => showPolicy('Terms of Use', f.terms));
  form.querySelector('#privacy-link')?.addEventListener('click', () => showPolicy('Privacy Policy', f.privacy));
  form.querySelectorAll('[data-eye]').forEach((btn) => btn.addEventListener('click', () => {
    const input = btn.previousElementSibling;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    const label = show ? 'Hide password' : 'Show password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.innerHTML = iconSvg(show ? 'eyeOff' : 'eye', 18);
  }));
  onFormSubmit(form, async (v) => {
    if (v.password && v.confirmPassword && v.password !== v.confirmPassword) throw new Error(PASSWORDS_DIFFER);
    const out = await api.post('/api/auth/register', {
      campusId: v.campusId, title: v.title, firstName: v.firstName, middleName: v.middleName, lastName: v.lastName,
      email: v.email, mobile: v.mobile, password: v.password, confirmPassword: v.confirmPassword,
      ...Object.fromEntries(['programId', 'studentType', 'yearLevel', 'sex', 'birthDate', 'citizenship', 'lrn', 'address', 'firstDegree'].filter((k) => v[k] !== undefined).map((k) => [k, v[k]])),
    });
    registeredView(status, out);
  });
}

// The programs a campus offers (a program with no campuses listed: every campus).
const programsAt = (programs, campusId) => (campusId ? programs.filter((p) => !p.campusIds.length || p.campusIds.includes(campusId)) : []);
// The school's fields (Admin panel → Settings → Registration): each shown Optional or Required, in
// the order of shared/registration.js. Labels say "(optional)" as the middle name does.
function schoolFields(f, one) {
  const shown = new Map((f.fields || []).map((x) => [x.id, x]));
  if (!shown.size) return '';
  const label = (id, text) => html`<span>${text}${shown.get(id).required ? '' : html` <span class="muted field-optional">(optional)</span>`}</span>`;
  const req = (id) => (shown.get(id).required ? 'required' : '');
  const max = new Date().toISOString().slice(0, 10);
  const rows = [];
  const pair = (...cells) => {
    const list = cells.filter(Boolean);
    if (list.length) rows.push(list.length > 1 || list[0].wide ? html`<div class="reg-pair">${list.map((c) => c.html)}</div>` : list[0].html);
  };
  const cell = (id, markup) => (shown.has(id) ? { html: markup } : null);
  if (shown.has('program')) {
    const list = one ? programsAt(f.programs, one.id) : [];
    pair(cell('program', html`<label class="field">${label('program', 'Program Applied For')}<select name="programId" ${req('program')}>${option('', one ? 'Select Option' : 'Choose the campus first')}${list.map((p) => option(p.id, `${p.code} · ${p.name}`))}</select></label>`));
  }
  pair(
    cell('studentType', html`<label class="field">${label('studentType', 'Student Type')}<select name="studentType" ${req('studentType')}>${option('', 'Select Option')}${f.studentTypes.map(([k, l]) => option(k, l))}</select><span class="hint">New: first year, from senior high school. Transferee: from another college. Returnee: back after a break. Cross-enrollee: from another school, for some subjects.</span></label>`),
    cell('studentType', html`<label class="field" id="reg-year" hidden><span>Year Level You Enter</span><select name="yearLevel">${[1, 2, 3, 4, 5, 6].map((y) => option(String(y), `${y}${({ 1: 'st', 2: 'nd', 3: 'rd' })[y] || 'th'} Year`))}</select><span class="hint">The registrar confirms it when you are admitted.</span></label>`),
  );
  pair(
    cell('sex', html`<label class="field">${label('sex', 'Sex')}<select name="sex" ${req('sex')}>${option('', 'Select Option')}${f.sexes.map((x) => option(x, x))}</select><span class="hint">As on your PSA birth certificate.</span></label>`),
    cell('birthDate', html`<label class="field">${label('birthDate', 'Birth Date')}<input type="date" name="birthDate" autocomplete="bday" max="${max}" min="1900-01-01" ${req('birthDate')} /></label>`),
  );
  pair(
    cell('citizenship', html`<label class="field">${label('citizenship', 'Citizenship')}<select name="citizenship" ${req('citizenship')}>${option('', 'Select Option')}${f.citizenships.map((x) => option(x, x))}</select></label>`),
    cell('lrn', html`<label class="field">${label('lrn', 'Learner Reference Number (LRN)')}<input name="lrn" inputmode="numeric" maxlength="14" autocomplete="off" ${req('lrn')} /><span class="hint">12 digits, on your senior high school report card (Form 138).</span></label>`),
  );
  if (shown.has('address')) rows.push(html`<label class="field">${label('address', 'Home Address')}<input name="address" autocomplete="street-address" maxlength="${REG_ADDRESS_MAX}" placeholder="House no., street, barangay, town or city, province" ${req('address')} /></label>`);
  if (shown.has('firstDegree')) {
    rows.push(html`<fieldset class="field reg-radio"><legend>${label('firstDegree', 'Is this your first undergraduate degree?')}</legend>
      <label class="check-row"><input type="radio" name="firstDegree" value="yes" ${req('firstDegree')} /><span>Yes, I have no bachelor's degree yet</span></label>
      <label class="check-row"><input type="radio" name="firstDegree" value="no" /><span>No, I already have a bachelor's degree</span></label>
      <span class="hint">Free higher education covers a first undergraduate degree.</span></fieldset>`);
  }
  return html`<h3 class="reg-section">About your application</h3>${rows}`;
}

// After registering: what happens next. The account waits for the registrar.
function registeredView(status, out) {
  history.replaceState(null, '', location.pathname + location.search);
  document.title = regTitle('Registration received');
  hubScreen(html`<div class="auth-card reg-done" role="status">
      <span class="reg-done-ic" aria-hidden="true">${icon('checkCircle', 30)}</span>
      <h2>Registration received</h2>
      <p class="muted">Thank you, ${out.name}. If this email can be used for a new student account at ${out.campusName}, the registrar will review your request.</p>
      <h3>What happens next</h3>
      <ol class="reg-steps">
        <li><strong>The registrar reviews your registration.</strong> They may contact you at ${out.email} or ${formatMobile(out.mobile)}. You do not need to register again.</li>
        <li><strong>You are admitted.</strong> You get a student number, and your account opens.</li>
        <li><strong>You sign in with your email</strong>, <span class="mono">${out.email}</span>, and the password you chose. Until you are admitted, signing in shows that your registration is still being reviewed.</li>
      </ol>
      <p class="auth-foot">Already have an ATLAS account with this email? No second account is made: sign in with the one you have. Questions about your registration? Contact the registrar's office.</p>
      <button type="button" class="btn primary block" id="ok">Back to sign in</button>
    </div>`, status.systems, 'Registration received');
  authEl.querySelector('#ok').addEventListener('click', () => backToSignIn(status));
  authEl.querySelector('#ok').focus();
}

// ----- Signed in -----
// The menu under your name and Quick access, as in every system (public/js/account/topbar.js).
function userMenu(status) {
  mountUserMenu(document.getElementById('user-box'), status.user, {
    info: status,
    here: '/',
    onPassword: () => openChangePassword(status.authBase),
    onSignOut: signOut,
    onTheme: () => setTheme(!isDark()),
    campusMenu: campusMenu(status),
    wireCampus: (root) => wireCampusMenu(root, status.authBase),
  });
  if (document.getElementById('quick-btn')) return;
  mountSystems(document.getElementById('help-btn'));
  mountQuick(document.getElementById('help-btn'), {
    user: status.user,
    current: () => null, // the home page itself is one click away (the mark in the top bar)
    suggestions: () => [
      ...status.systems.filter((s) => s.status === 'live' && s.url && !s.external).map((s) => ({ href: s.url, label: s.product, icon: s.icon })),
      ...(status.tools || []).map((t) => ({ href: t.path, label: t.product, icon: t.icon })),
      { href: accountHref(status.user, 'profile'), label: 'My profile', icon: 'user' },
      { href: accountHref(status.user, 'security'), label: 'My security', icon: 'shield' },
    ],
  });
  mountChat(document.getElementById('help-btn'), { user: status.user, here: '/' }); // Chat, then the bell
  mountBell(document.getElementById('help-btn'), { user: status.user, here: '/' }); // after Quick access
}

// ----- The home: the day sheet (Direction "Taste"; css/dashboard.css, js/dash.js) -----
// The head (greeting, the date · term · campus with Switch campus, and the time clock as the one next action), the
// systems as a strip of names, then one white sheet, "Waiting for you": every queue this person has in any system,
// grouped by time, each line opening a side sheet that says why (server/home-wait.js). Coming up, Announcements and
// Forms lie on the desk beside it as text.

// Attendance is People's self-service: for an account linked to an employee record, where People is open to it.
const keepsAttendance = (status) => Boolean(status.user.employeeId) && !['student', 'guardian', 'applicant'].includes(status.user.role)
  && status.systems.some((s) => s.id === 'hris' && canOpen(s));
// Their own records of the last few weeks: today's, and one left open (not clocked out).
const recentEntries = () => {
  const from = new Date(Date.now() - 35 * 86400000).toISOString().slice(0, 10);
  return api.get(`/api/hris/me/time-entries?from=${from}`).catch(() => null);
};
// My day's schedule (GET /api/hris/me/day), for when today's work starts and ends; false when it could not be read
// (then Clock out still asks first: the end of the day is not known, so clocking out might count as undertime).
const myDay = () => api.get('/api/hris/me/day').catch(() => false);
// When today's work ends: the shift's end, or a teacher's last class; none on flexible time or a day off. Clocking
// out before it counts as undertime, so Clock out asks first then.
const workEnds = (d) => {
  const s = d?.schedule;
  if (!s || s.flex || !s.workDay) return null;
  return s.faculty ? (d.today.blocks || []).map((b) => b.end).sort().at(-1) || null : s.shiftEnd || null;
};
const nowMinutes = () => {
  const n = manilaClock(new Date());
  return n.hour * 60 + n.minute;
};
const toMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const timeWords = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
// Minutes of undertime if the person clocked out now (0 at or after the end, or with no end).
const earlyBy = (end) => (end ? Math.max(0, toMinutes(end) - nowMinutes()) : 0);
// Clock out asks first before the end of the work day, and also when My day could not be read (day === false): the
// end is not known then, so it never clocks out without a word.
const asksFirst = (end, day) => day === false || earlyBy(end) > 0;
// The attendance in words, with its time in bold ("In since **8:42 AM** · 3h 10m"). Not clocked in yet on a work
// day, it says what My day's clock line says, in its words: "7 hours · since 8:00 AM" once the day has begun (the age
// red), "in 40 minutes · starts 8:00 AM" before (amber), with Late or Soon in words for a screen reader.
const attWords = (att, day = null) => {
  const text = att.state === 'in' && att.minutesIn ? `${attendanceText({ ...att, minutesIn: 0 })} · ${fmtMinutes(att.minutesIn)}` : attendanceText(att);
  const [before, time, after] = text.split(/(\d{1,2}:\d{2} [AP]M)/);
  const start = att.state === 'out' ? startWords(day) : null;
  const tail = start ? html` · <span class="t-when ${start.tone}"><span class="sr-only">${start.tone === 'late' ? 'Late: ' : 'Soon: '}</span>${start.when}</span> · ${start.whenNote}` : '';
  return time ? html`${before}<b>${time}</b>${after}${tail}` : html`${before}${tail}`;
};
// The clock: what the attendance is, and the one button that can be pressed now (Clock in is the page's primary).
// Clock out before the end of the work day asks first, so its label ends with "…".
function clockPart(entries, end = null, day = null) {
  const att = entries ? attendanceToday(entries, new Date()) : null;
  if (!att) return html`<span class="t-clock" id="home-att" tabindex="-1">Reading your attendance…</span>`;
  const button = att.canOut
    ? btn(asksFirst(end, day) ? 'Clock out…' : 'Clock out', { second: true, attrs: 'id="home-clock-btn" data-action="out"' })
    : att.canIn ? btn('Clock in', { attrs: 'id="home-clock-btn" data-action="in"' }) : '';
  return html`<span class="t-clock" id="home-att" tabindex="-1" data-state="${att.state}">${attWords(att, day)}</span>${button}`;
}

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayMonth = (ymd) => {
  const [, m, d] = String(ymd).split('-').map(Number);
  return m ? `${d} ${MON[m - 1]}` : '';
};
const weekday = (ymd) => WEEKDAY[new Date(`${ymd}T00:00:00Z`).getUTCDay()];

// The head: the greeting, one context line, and the clock. The campus switch is a popover with radio items.
function homeHead(status, now) {
  const u = status.user;
  const where = [status.branding.termName, status.campusName].filter(Boolean);
  const campuses = status.campuses?.length > 1 ? status.campuses : [];
  return html`<header class="t-head hub-head">
    <div>
      ${schoolBrand() && status.branding.logo ? html`<img class="hub-seal" src="${status.branding.logo}" alt="${status.branding.schoolName}" />` : ''}
      <h1 id="today-greeting">${greetingAt(now)}, ${u.name.split(' ')[0]}</h1>
      <div class="t-context"><span id="today-date">${dateLabel(now)}</span>${where.length ? ` · ${where.join(' · ')}` : ''}${campuses.length ? html` · ${popover({
        id: 'campus', title: 'Work in',
        button: html`<button type="button" class="t-link hub-switch" data-toggle="campus" aria-haspopup="menu" aria-expanded="false" aria-controls="pop-campus">Switch campus${icon('chevronDown', 14)}</button>`,
        items: campuses.map((c) => ({ label: c.name, checked: c.id === status.activeCampusId, attrs: `data-campus-id="${escapeAttr(c.id)}"` })),
      })}` : ''}</div>
    </div>
    ${keepsAttendance(status) ? html`<div class="t-head-act" id="home-clock">${clockPart(null)}</div>` : ''}
  </header>`;
}
const escapeAttr = (v) => String(v).replace(/[^A-Za-z0-9_-]/g, '');

// The systems this account may open, as a strip of names (pinned first: the Systems menu pins them), then the tools,
// in one row on a laptop. What is coming soon is one quiet sentence: in the Pin menu on a wide screen (so the strip
// stays one row), under the strip on a phone.
function systemsStrip(status) {
  const pinned = (status.user.favoriteSystems || []).filter((id) => status.systems.some((s) => s.id === id && canOpen(s)));
  const all = orderSystems(status.systems, pinned);
  const live = all.filter(canOpen);
  const soon = all.filter((s) => !canOpen(s));
  // The admin panel is where the registrar's office runs Learn: the strip names what the link opens.
  const label = (s) => (s.id === 'lms' && status.side === 'admin' ? 'Admin panel' : s.product);
  return html`<nav class="t-systems" aria-label="Your systems">
    ${live.map((s) => html`<a class="t-sys" href="${s.url}" data-system="${s.id}" title="${s.title}" ${s.external ? html`target="_blank" rel="noopener"` : ''}>${glyph(s.glyph, 24)}<span>${noBreak(label(s))}</span></a>`)}
    ${(status.tools || []).map((t) => html`<a class="t-sys" href="${t.path}" data-tool="${t.id}" title="${t.title}">${glyph(t.glyph, 24)}<span>${t.product}</span></a>`)}
    ${soon.length ? html`<span class="t-sys-note ${live.length > 1 ? 'hub-soon' : ''}">Coming soon: ${soon.map((s) => noBreak(s.product)).join(', ')}</span>` : ''}
    ${live.length > 1 ? pinMenu(live, pinned, label, soon) : ''}
  </nav>`;
}
// Pin a system to the front: a quiet menu at the end of the strip, one tick per system (saved on the account, so the
// strip and the Systems menu follow on every device). Same markup as dash.js's popover, with check-box items.
function pinMenu(live, pinned, label, soon = []) {
  return html`<div class="t-pop-wrap hub-pins">
    <button type="button" class="t-link hub-pin" data-toggle="pins" aria-haspopup="menu" aria-expanded="false" aria-controls="pop-pins">${icon('star', 14)}Pin</button>
    <div class="t-pop end" id="pop-pins" data-pop="pins" hidden>
      <p class="t-pop-title" id="pop-pins-t">Pin to the front</p>
      <div role="menu" aria-labelledby="pop-pins-t">
      ${live.map((s) => html`<button type="button" role="menuitemcheckbox" aria-checked="${pinned.includes(s.id) ? 'true' : 'false'}" data-pin-id="${s.id}"><span>${noBreak(label(s))}</span>${pinned.includes(s.id) ? html`<span class="t-check">${icon('check', 16)}</span>` : ''}</button>`)}
      </div>
      ${soon.length ? html`<p class="hub-pop-soon">Coming soon: ${soon.map((s) => noBreak(s.product)).join(', ')}</p>` : ''}
    </div>
  </div>`;
}
// A name never breaks at its hyphen ("e-Reader" stays whole): the hyphens become non-breaking ones.
const noBreak = (name) => String(name).replace(/-/g, '\u2011');

// Which system a line belongs to, to say "in 3 systems" (a class or a child counts as Learn).
const SYSTEM_OF = { 'Admin panel': 'lms', Learn: 'lms', Academic: 'uis', People: 'hris', Finance: 'fmis', Documents: 'dms' };
// The groups, in order (server/home-wait.js): late, costing pay (My day's red group), due, waiting, last month's
// closing (Finance's "To close November"), new.
const CAPTION = { late: ['Late', true], pay: ['Costing you pay', true], due: ['Due', false], waiting: ['Waiting', false], close: ['To close', false], new: ['New', false] };
// The lines under their captions, in order: a line whose module states its rule in the caption ("Late: waiting more
// than two weeks", "To close November") goes under that caption, as in the module, after the group's plain lines.
const captioned = (list) => Object.entries(CAPTION).flatMap(([g, [caption, late]]) => {
  const mine = list.filter((x) => x.group === g);
  const names = [...new Set([...mine.filter((x) => !x.caption).map(() => caption), ...mine.map((x) => x.caption || caption)])];
  return names.map((name) => [name, late, mine.filter((x) => (x.caption || caption) === name)]);
});
// The sheet ends inside a laptop's screen (1440×900): it shows what fits in about nine lines' height, late first (a
// group's caption costs most of a line, the rule over work passed on a line), and past that "All N" opens a
// side sheet with every line. So at most eight lines of work show, and the phone's page stays short too.
const SHEET_ROOM = 9;
const CAPTION_ROOM = 0.8;
const layerId = (item) => `w-${item.id}`;
const figOf = (item) => item.fig ?? (item.count != null ? Number(item.count).toLocaleString('en-PH') : '');
const sheetLine = (item, quiet = false) => line({
  fig: figOf(item), title: item.title, where: item.system, detail: item.detail, when: item.when, whenNote: item.whenNote, tone: item.tone, said: item.said ?? null,
  href: item.href, opens: item.panel ? layerId(item) : '', quiet, one: !item.detail && !item.whenNote,
});

// "The next date on the calendar is Christmas Eve, on 24 December." A parent hears of the children's next activity
// first (server/home-wait.js next); a calendar that could not be read is not said to be empty.
function nextThing(feed, next) {
  if (next) return ` Next: ${next.child}\u2019s ${next.title} ${next.verb} ${next.when === 'today' ? 'today' : `on ${weekday(next.date)} ${dayMonth(next.date)}`}.`;
  if (!feed) return ' Each system still opens from the strip above.';
  const first = upcoming(feed)[0];
  return first ? ` The next date on the calendar is ${first.title}, on ${dayMonth(first.date)}.` : ' Nothing is on the school calendar yet.';
}
// Coming up: the school calendar and the term's dates, soonest first. "in N days" is gold within SOON_DAYS (the one
// rule for dates), plain after.
function upcoming(feed) {
  const today = manilaClock().date;
  const list = [
    ...(feed.events || []).map((e) => ({ date: e.startDate < today ? today : e.startDate, end: e.endDate, title: e.title, location: e.location, noClasses: e.noClasses })),
    ...(feed.dates || []).map((x) => ({ date: x.date, title: x.title, term: x.termName, due: true })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  return list.map((x) => {
    const left = daysBetween(today, x.date);
    const words = left === 0 ? 'today' : left === 1 ? 'tomorrow' : left <= 14 ? `in ${left} days` : '';
    const when = words && left <= SOON_DAYS ? html`<span class="t-soon">${words}</span>` : words;
    const parts = x.due
      ? [when, x.term]
      : [x.end && x.end !== x.date ? `${dayMonth(x.date).split(' ')[0]} to ${dayMonth(x.end)}` : html`${weekday(x.date)}${when ? html`, ${when}` : ''}`, x.location, x.noClasses ? 'no classes' : ''];
    return { ...x, detail: html`${parts.filter(Boolean).map((p, i) => html`${i ? ' · ' : ''}${p}`)}` };
  });
}

// The lines the sheet shows, in the sheet's order (late first, each caption's lines together), and the work passed
// on, within SHEET_ROOM; when not all fit, one line's room is kept for "All N".
const capKey = (x) => `${x.group}|${x.caption || ''}`;
function shownLines(all, passed) {
  const wait = captioned(all).flatMap(([, , list]) => list);
  const cost = (list) => list.reduce((a, x, i) => a + 1 + (i === 0 || capKey(list[i - 1]) !== capKey(x) ? CAPTION_ROOM : 0), 0);
  const passedCost = (n) => (n ? 1 + n : 0);
  if (cost(wait) + passedCost(Math.min(2, passed.length)) <= SHEET_ROOM && passed.length <= 2) return { shown: wait, passedShown: passed };
  if (cost(wait) + 1 <= SHEET_ROOM) {
    let n = Math.min(2, passed.length);
    while (n && cost(wait) + passedCost(n) + 1 > SHEET_ROOM) n--;
    return { shown: wait, passedShown: passed.slice(0, n) };
  }
  let k = wait.length;
  while (k > 1 && cost(wait.slice(0, k)) + 1 > SHEET_ROOM) k--;
  return { shown: wait.slice(0, k), passedShown: [] };
}

// A module that could not be read just now is named, never taken for an empty queue: "People could not be read just
// now." (server/home-wait.js unread).
function unreadNote(unread, nothingElse) {
  if (!unread?.length) return '';
  const names = listOf(unread);
  return html`<p class="t-empty" role="status"><strong>${names} could not be read just now.</strong> ${nothingElse ? 'Nothing else waits for you; ' : 'What waits there is not on this list; '}open ${unread.length === 1 ? 'it' : 'each'} from the strip above, or reload the page to try again.</p>`;
}
function waitSheet(fig, feed, u) {
  const title = fig?.title || 'Waiting for you'; // a parent's: "Worth a look", as on Learn
  if (!fig) return sheet({ title, sum: '' }, html`<p class="t-empty" role="alert"><strong>What waits for you could not be read just now.</strong> Reload the page to try again; each system still opens from the strip above.</p>`);
  const wait = fig.wait || [];
  const passed = fig.passed || [];
  const unread = fig.unread || [];
  const total = wait.reduce((a, x) => a + (Number(x.count) || 0), 0);
  const systems = new Set(wait.map((x) => SYSTEM_OF[x.system] || 'lms')).size;
  // A parent's sheet counts things to look at, as Learn's ("3 things"); the others, decisions ("4 items").
  const sum = wait.length ? `${plural(total, u.role === 'guardian' ? 'thing' : 'item')}${systems > 1 ? ` in ${systems} systems` : ''}` : '';
  const school = ['student', 'guardian'].includes(u.role);
  const { shown, passedShown } = shownLines(wait, passed);
  const hidden = wait.filter((x) => !shown.includes(x));
  const more = hidden.length || passed.length > passedShown.length;
  const hiddenSystems = [...new Set(hidden.map((x) => x.system))];
  const passedRest = itemsOf(passed) - itemsOf(passedShown);
  // "All N": the link to every line, set apart from the groups and quiet (it is not one more piece of work). N counts
  // the items behind it, as the sheet's head does (the work passed on when nothing waits for the person).
  // A line whose module's figure is an amount (Finance's ₱18,500.00) keeps it; the margin then takes amounts, as on
  // Finance's own sheet, and the wider one from a million pesos.
  const pesos = [...shown, ...passedShown].map((x) => String(x.fig ?? '')).filter((f) => /^[−-]?₱/.test(f));
  return sheet({ title, sum, amounts: pesos.length > 0, wide: pesos.some((f) => f.replace(/[^\d.]/g, '') >= 1e6) },
    wait.length
      ? captioned(shown).map(([caption, late, list]) => group(caption, list.map((x) => sheetLine(x)), { late }))
      : unread.length ? '' : empty(u.role === 'guardian' ? 'Nothing needs a look.' : 'Nothing waits for you.', nextThing(feed, fig.next)),
    unreadNote(unread, !wait.length),
    // The administrator's home: System work only; each office's own queue stays on its dashboard.
    fig.scope === 'system' ? html`<p class="t-sub">Each office's own work is on its dashboard: open Finance, People, Academic or the Admin panel from the strip above.</p>` : '',
    more ? group('', [line({
      title: allTitle(fig), opens: 'w-all', quiet: true,
      detail: [hidden.length ? `${num(itemsOf(hidden))} more for you${hiddenSystems.length ? `, in ${listOf(hiddenSystems)}` : ''}` : '', passedRest ? `${num(passedRest)} with ${school ? 'the school' : 'others'}` : ''].filter(Boolean).join(' · '),
    })]) : '',
    // The full sentence only when nothing above is the person's; under their own lines, just the lead-in.
    passedOn(wait.length ? html`With ${school ? 'the school' : 'others'}:` : html`<strong>Nothing here is yours to do yet.</strong> With ${school ? 'the school' : 'others'}:`, passedShown.map((x) => sheetLine(x, true))));
}
const num = (n) => Number(n).toLocaleString('en-PH');
// The items in a list of lines: each line counts the decisions in it (count), not the records behind its figure (fig).
// 57 enrollment requests are 57 items (each is decided on its own); a grade sheet of 63 students is 1 item, its
// figure 63; a leave request is 1 item, its figure its days.
const itemsOf = (list) => list.reduce((a, x) => a + (Number(x.count) || 0), 0);
const allTitle = (fig) => `All ${num(itemsOf(fig?.wait || []) || itemsOf(fig?.passed || []))}`;
const listOf = (items) => (items.length <= 1 ? items[0] || '' : items.length > 3 ? `${items.slice(0, 2).join(', ')} and ${items.length - 2} more` : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

// The side sheet of a line: why, then what is inside it, and the one next action. Rows that are records of their own
// link to them; the others are plain rows (the footer's button opens the list).
function waitPanel(item) {
  const p = item.panel;
  return panel({
    id: layerId(item), fig: figOf(item), title: item.title,
    why: p.why, whyLate: p.whyLate, context: p.context,
    body: html`${p.bars?.items?.length ? html`<h3>${p.bars.title}</h3>${bars(p.bars.items)}${p.bars.more ? say(p.bars.more) : ''}` : ''}
      ${p.rows?.items?.length ? html`<h3>${p.rows.title}</h3>${rows(p.rows.items)}` : ''}`,
    foot: html`${btn(p.action.label, { href: p.action.href })}${btn('Close', { second: true, attrs: 'data-close' })}`,
  });
}
// "All N": every line of the sheet, by group, each row going where its line goes.
function allPanel(fig) {
  const wait = fig?.wait || [];
  const passed = fig?.passed || [];
  const asRow = (x) => ({ title: x.title, detail: [x.system, x.detail].filter(Boolean).join(' · '), n: figOf(x), nNote: [x.when, x.whenNote].filter(Boolean).join(', '), tone: x.tone || '', href: x.href });
  const groups = captioned(wait).map(([caption, , list]) => [caption, list]);
  const others = ['student', 'guardian'].includes(ctx.user?.role) ? 'the school' : 'others';
  return panel({
    id: 'w-all', title: allTitle(fig),
    context: `${wait.length ? `${plural(itemsOf(wait), 'item')} for you, in ${plural(wait.length, 'kind of work', 'kinds of work')}` : ''}${passed.length ? `${wait.length ? ', and ' : ''}${plural(itemsOf(passed), 'item')} with ${others}` : ''}. Each row opens where the work is done.`,
    body: html`${groups.map(([caption, list]) => html`<h3>${caption}</h3>${rows(list.map(asRow))}`)}${passed.length ? html`<h3>With ${others}</h3>${rows(passed.map(asRow))}` : ''}`,
    foot: btn('Close', { second: true, attrs: 'data-close' }),
  });
}

// feed null: the calendar and news could not be read (said in Coming up, never as an empty calendar).
function homeRail(fig, feed, forms, u) {
  const soon = feed ? upcoming(feed).slice(0, 4) : [];
  const news = (feed?.news || []).slice(0, 3);
  const formList = (forms?.categories || []).flatMap((c) => c.forms);
  const formRow = (f) => ({ title: f.title, detail: `${f.code ? `${f.code} · ` : ''}updated ${dayMonth(f.updatedAt.slice(0, 10))}`, n: String(f.ext || '').toUpperCase(), href: `/api/forms/${f.id}/file` });
  const firstLine = (body) => {
    const t = String(body || '').split('\n')[0].trim();
    return t.length > 90 ? `${t.slice(0, 88).replace(/\s+\S*$/, '')}…` : t;
  };
  return rail(
    fig?.children?.length ? block({ title: 'Your children', id: 'kids-h' }, rows(fig.children.map((c) => ({
      title: c.name, href: `/lms/#/children/${c.id}`,
      detail: [c.program, c.average != null ? `running grade ${c.average}%` : '', c.attendance != null ? `attendance ${c.attendance}%` : ''].filter(Boolean).join(' · '),
    })))) : '',
    block({ title: 'Coming up', id: 'up-h', link: feed?.links?.calendar ? { href: feed.links.calendar, label: 'Calendar' } : null },
      !feed ? say('The calendar and news could not be read just now. Reload the page to try again.') : soon.length ? dates(soon) : say('Nothing is on the school calendar yet.')),
    news.length ? block({ title: 'Announcements', id: 'news-h', link: feed.links?.news ? { href: feed.links.news, label: `All ${feed.newsTotal || news.length}` } : null }, rows(news.map((n) => ({
      title: n.title, href: feed.links?.news || '',
      detail: [n.authorName === u.name ? 'You' : n.authorName, n.pinned ? 'pinned' : postedWords(n.createdAt), firstLine(n.body)].filter(Boolean).join(' · '),
    })))) : '',
    formList.length ? block({ title: 'Forms', id: 'forms-h' }, rows(formList.slice(0, 3).map(formRow)),
      formList.length > 3 ? fold({ label: `${plural(formList.length - 3, 'more form')}` }, rows(formList.slice(3).map(formRow))) : '') : '',
  );
}
// When an announcement was posted, as Learn says it: "posted today", "posted yesterday", "posted 13 December".
const postedWords = (iso) => {
  const on = manilaClock(new Date(iso)).date;
  const n = daysBetween(on, manilaClock().date);
  return n <= 0 ? 'posted today' : n === 1 ? 'posted yesterday' : `posted ${dayMonth(on)}`;
};
const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-PH')} ${n === 1 ? one : many}`;

async function homeView(status) {
  const u = status.user;
  const query = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));
  const foot = html`<footer class="hub-foot"><span>© ${new Date().getFullYear()} ${status.branding.schoolName}</span>${schoolBrand() ? html`<span class="atlas-foot">${poweredBy()}</span>` : html`<span class="atlas-foot"><img src="${markSrc(isDark())}" alt="" />ATLAS · ${BYLINE}</span>`}</footer>`;
  mount(appEl, dash(wrap(homeHead(status, new Date()), systemsStrip(status),
    html`<div id="home-body">${grid(sheet({ sum: '' }, html`<p class="t-empty" role="status"><strong>Reading what waits for you…</strong></p>`), rail())}</div>`, foot),
    html`<div id="home-layers"></div>`, scrim()));
  const layers = wireLayers(appEl, { query: {} });

  // The clock: attendance arrives after the page; Clock in or out from its button (as My day's), then the head
  // shows the new state; the greeting, the date and the time since clocking in keep up while the page is open.
  // Clock out before the work day ends asks first, naming the undertime; after an action the focus goes to the
  // attendance line, which says what happened.
  const clockEl = appEl.querySelector('#home-clock');
  let latest = null;
  let end = null; // when today's work ends ("17:00"), or null
  let day = null; // My day's schedule for today, or null
  let busy = false;
  const drawClock = () => {
    if (!clockEl?.isConnected) return;
    const focused = clockEl.contains(document.activeElement);
    mount(clockEl, clockPart(latest || [], end, day));
    if (focused) (clockEl.querySelector('#home-clock-btn') || clockEl.querySelector('#home-att'))?.focus({ preventScroll: true });
  };
  if (clockEl) Promise.all([recentEntries(), myDay()]).then(([e, d]) => {
    latest = e || [];
    day = d;
    end = workEnds(d);
    drawClock();
  });
  appEl.addEventListener('click', async (e) => {
    const b = e.target.closest('#home-clock-btn');
    if (b && !busy) {
      busy = true;
      try {
        const early = b.dataset.action === 'out' ? earlyBy(end) : 0;
        const unknown = b.dataset.action === 'out' && day === false;
        if (early && !(await confirmEarlyOut({ endWords: timeWords(end), early }))) {
          b.focus({ preventScroll: true });
          return;
        }
        if (unknown && !(await confirmDialog('ATLAS could not read when your work day ends just now. If it has not ended yet, clocking out now counts the rest as undertime, charged to your vacation leave or your pay.', { title: 'Clock out now?', confirmLabel: 'Clock out', cancelLabel: 'Stay clocked in', danger: false }))) {
          b.focus({ preventScroll: true });
          return;
        }
        if (await clockFromButton(b, b.dataset.action)) {
          latest = (await recentEntries()) || latest;
          drawClock();
          clockEl.querySelector('#home-att')?.focus({ preventScroll: true });
        }
      } finally {
        busy = false;
      }
      return;
    }
    // Pin or unpin a system: saved on the account; the strip redraws in the new order, the Systems menu follows.
    const pin = e.target.closest('[data-pin-id]');
    if (pin && !busy) {
      busy = true;
      const id = pin.dataset.pinId;
      const was = status.user.favoriteSystems || [];
      const next = was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
      try {
        status.user.favoriteSystems = (await api.put('/api/me/favorite-systems', { systems: next })).favoriteSystems;
        window.dispatchEvent(new Event('systems:changed'));
        const strip = appEl.querySelector('.t-systems');
        strip?.insertAdjacentHTML('afterend', String(systemsStrip(status)));
        strip?.remove();
        toast(was.includes(id) ? 'Unpinned.' : 'Pinned to the front.');
        appEl.querySelector('[data-toggle="pins"]')?.focus({ preventScroll: true });
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        busy = false;
      }
      return;
    }
    // Switch campus: every list follows the campus, so the page reloads on it.
    const c = e.target.closest('[data-campus-id]');
    if (c && c.getAttribute('aria-checked') !== 'true') {
      try {
        const r = await api.post(`${status.authBase}/campus`, { campusId: c.dataset.campusId });
        try {
          sessionStorage.setItem('lms-campus-toast', `Switched to ${r.campusName}.`);
        } catch {}
        location.reload();
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });
  let lastDay = manilaClock().date;
  const tick = setInterval(() => {
    if (!appEl.contains(clockEl || appEl.querySelector('.t-head'))) return clearInterval(tick);
    const now = new Date();
    if (manilaClock(now).date !== lastDay) {
      lastDay = manilaClock(now).date;
      if (clockEl && !busy && !clockEl.contains(document.activeElement)) drawClock();
    }
    const g = appEl.querySelector('#today-greeting');
    if (g) g.textContent = `${greetingAt(now)}, ${u.name.split(' ')[0]}`;
    const d = appEl.querySelector('#today-date');
    if (d) d.textContent = dateLabel(now);
    const att = latest ? attendanceToday(latest, now) : null;
    if (att && appEl.querySelector('#home-att')) mount(appEl.querySelector('#home-att'), attWords(att, day));
    const out = appEl.querySelector('#home-clock-btn[data-action="out"]');
    if (out && !busy) out.textContent = asksFirst(end, day) ? 'Clock out…' : 'Clock out';
  }, 30000);

  // What waits (cached a minute on the server), the news and the forms, together.
  const [fig, feed, forms] = await Promise.all([
    api.get('/api/hub/figures').catch(() => null),
    api.get('/api/hub/feed').catch(() => null), // null: said as "could not be read", not as an empty calendar
    api.get('/api/forms?module=home').catch(() => null),
  ]);
  if (!appEl.contains(clockEl || appEl.querySelector('.t-head'))) return;
  mount(appEl.querySelector('#home-body'), grid(waitSheet(fig, feed, u), homeRail(fig, feed, forms, u)));
  mount(appEl.querySelector('#home-layers'), html`${(fig?.wait || []).filter((x) => x.panel).map(waitPanel)}${fig ? allPanel(fig) : ''}`);
  // A link to a side sheet that is no longer here (its work was done, or the list changed since): said, not silent.
  if (query.open && !layers.open(query.open)) toast('That is no longer waiting for you. The list shows what waits now.');
}

async function signOut() {
  const out = await api.post('/api/hub/logout').catch(() => ({}));
  location.href = out?.ssoLogout || '/'; // a Keycloak session ends at Keycloak, which comes back here
}

async function boot() {
  let status;
  try {
    status = await api.get('/api/hub/status');
  } catch (err) {
    return showAuth((el) => mount(el, failureNotice(err)));
  }
  ctx.info = status;
  ctx.user = status.user;
  applyBranding(status.branding);
  document.title = `${brand()} · ${status.branding.schoolName}`;
  jobsOpen = status.jobs || 0;
  publicForms = status.publicForms || 0;
  if (!status.user) {
    const view = location.hash === '#jobs' ? jobsView : location.hash === '#forms' && publicForms ? publicFormsView : location.hash === '#register' && status.registrationOpen ? registerView : signInView;
    return showAuth(() => view(status));
  }
  if (status.user.mustChangePassword) {
    return showAuth((el) => forcePasswordView(el, { admin: status.side === 'admin', authBase: status.authBase, onDone: boot, onSignOut: signOut }));
  }
  if (status.user.twoFactorSetupRequired) {
    return showAuth((el) => forceTwoFactorView(el, { render: (card) => hubScreen(card, status.systems, brandText('ATLAS · 2-step verification')), onDone: boot, onSignOut: signOut }));
  }
  // A job applicant has only People's jobs area (and Help).
  if (status.user.role === 'applicant') return location.replace(next === '/help/' ? next : '/hris/#/jobs');
  // Came from a system that needed a sign-in: go straight back there.
  // A chat conversation (/chat/#/<id>) is a return address too, for everyone who has chat.
  const chatNext = typeof next === 'string' && /^\/chat\/#\/[A-Za-z0-9-]{1,120}$/.test(next) && status.side;
  if (next && (NEXT_OK[status.side]?.includes(next) || chatNext)) return location.replace(next);
  document.body.classList.remove('auth-mode', 'booting');
  mount(authEl, '');
  mount(document.getElementById('school-name'), atlasWord());
  mount(document.getElementById('brand-sub'), html`${status.branding.schoolName}${status.campusName ? html` · <strong class="campus-name">${status.campusName}</strong>` : ''}${status.branding.termName ? ` · ${status.branding.termName}` : ''}`);
  renderThemeButton();
  const helpBtn = document.getElementById('help-btn');
  helpBtn.innerHTML = `${iconSvg('help', 18)}<span class="act-label">Help</span>`;
  helpBtn.hidden = false;
  userMenu(status);
  homeView(status);
}

window.addEventListener('auth:expired', () => boot());
// "Job openings" (the bar at the top, the sign-in card, or a link to /#jobs): the openings, signed out.
// "Register account" (or a link to /#register): Create student account, while registration is open.
window.addEventListener('hashchange', () => {
  if (ctx.user || !ctx.info) return;
  if (location.hash === '#jobs') jobsView(ctx.info);
  else if (location.hash === '#forms' && publicForms) publicFormsView(ctx.info);
  else if (location.hash === '#register' && ctx.info.registrationOpen) registerView(ctx.info);
});
boot();

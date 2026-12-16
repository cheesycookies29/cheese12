// Admin panel (/admin): Administrators and Registrars.
import { api } from '../api.js';
import { html, toast, mount } from '../ui.js';
import { icon } from '../icons.js';
import { ctx, startApp, authScreen, passwordField, onFormSubmit, ssoBlock, passwordFields, showSsoError } from '../shell.js';
import { userCan } from '/shared/roles.js';
import { codeStep } from '../account/two-factor.js';
import { dashboardView } from './views/dashboard.js';
import { enrollmentQueueView } from './views/enrollment.js';
import { peopleView, personView } from './views/people.js';
import { coursesView, programsView, termsView } from './views/catalog.js';
import { sectionsView, sectionView } from './views/sections.js';
import { modulesView } from './views/modules.js';
import { settingsView, dataView, gradingView } from './views/settings.js';
import { newsAdminView } from './views/news.js';
import { systemsView } from './views/systems.js';
import { campusesView } from './views/campuses.js';
import { ssoView } from './views/sso.js';
import { cloudflareView } from './views/cloudflare.js';
import { rolesView } from './views/roles.js';
import { signInView } from './views/signin.js';
import { systemRoutes, systemNav } from '../system/index.js';
import { guardiansView, guardianView } from './views/guardians.js';
import { configView } from './views/config.js';
import { schoolCalendarView } from './views/calendar.js';
import { documentControlView } from './views/documents.js';
import { brandHome, brandProduct } from '../brand.js';
import { gradingPolicyView } from './views/grading-policy.js';
import { evaluationExportView } from './views/evaluation.js';

const p = (permission) => (user) => userCan(user, permission);

const routes = [
  ['/dashboard', dashboardView, p('dashboard')],
  ['/enrollment', enrollmentQueueView, p('enrollment.manage')],
  ['/students', (el, params, q) => peopleView(el, { kind: 'student' }, q), p('students.manage')],
  ['/applicants', (el, params, q) => peopleView(el, { kind: 'applicant' }, q), p('students.manage')],
  ['/teachers', (el, params, q) => peopleView(el, { kind: 'teacher' }, q), p('teachers.view')],
  ['/staff', () => (location.hash = '#/system/users?role=staff'), p('admins.manage')], // now System → Users & Access
  ['/guardians', guardiansView, p('guardians.manage')],
  ['/guardians/:id', guardianView, p('guardians.manage')],
  ['/people/:id', personView, (u) => userCan(u, 'students.manage') || userCan(u, 'teachers.view')],
  ['/courses', coursesView, p('dashboard')],
  ['/sections', sectionsView, p('dashboard')],
  ['/sections/:id', sectionView, p('dashboard')],
  ['/terms', termsView, p('dashboard')],
  ['/programs', programsView, p('dashboard')],
  ['/modules', modulesView, p('dashboard')],
  ['/settings', settingsView, p('dashboard')],
  ['/grading', gradingPolicyView, p('dashboard')], // types and weights (gradingView) with the grading policy; matches first
  ['/grading', gradingView, p('dashboard')],
  ['/evaluation-export', evaluationExportView, p('enrollment.manage')],
  ['/news', newsAdminView, p('news.manage')],
  ['/calendar', schoolCalendarView, p('dashboard')],
  ['/systems', systemsView, p('dashboard')],
  ['/sso', ssoView, (u) => u.role === 'admin'],
  ['/cloudflare', cloudflareView, (u) => u.role === 'admin'],
  ['/sign-in', signInView, (u) => u.role === 'admin'],
  ['/campuses', campusesView, p('dashboard')],
  ['/data', dataView, p('data.manage')],
  ['/config', configView, p('settings.edit')],
  ['/roles', rolesView, (u) => u.role === 'admin'],
  ...systemRoutes(),
  ['/documents', documentControlView, p('docs.manage')],
  ['/elsewhere', elsewhereView],
];

// Deans (and anyone else here without the panel's pages) work in ATLAS Academic.
function elsewhereView(el) {
  mount(el, html`<div class="card empty">${icon('cap', 40)}<h2>The Admin panel is for administrators and registrars</h2>
    <p>Your work is in ${brandProduct('Academic')}: grade sheets, grade changes, curricula and your students' records.</p>
    <a class="btn primary" href="/academic/">Open ${brandProduct('Academic')}</a> <a class="btn" href="/">${brandHome()}</a></div>`);
}

function nav() {
  const c = (perm) => userCan(ctx.user, perm);
  if (!c('dashboard')) return [{ href: '/elsewhere', label: brandProduct('Academic'), icon: 'cap' }, { href: '/', label: brandHome(), icon: 'grid', external: true }];
  return [
    { href: '/dashboard', label: 'Dashboard', icon: 'home' },
    { heading: 'Enrollment' },
    c('enrollment.manage') && { href: '/enrollment', label: 'Enrollment requests', icon: 'clipboard', badge: 'enrollment' },
    c('students.manage') && { href: '/applicants', label: 'Applicants', icon: 'userPlus', badge: 'applicants' },
    c('students.manage') && { href: '/students', label: 'Students', icon: 'cap', also: ['/people'] },
    c('guardians.manage') && { href: '/guardians', label: 'Parents & guardians', icon: 'user' },
    c('teachers.view') && { href: '/teachers', label: 'Teachers', icon: 'users' },
    c('enrollment.manage') && { href: '/evaluation-export', label: 'Faculty evaluation export', icon: 'download' },
    { heading: 'Catalog' },
    { href: '/sections', label: 'Sections', icon: 'layers' },
    { href: '/courses', label: 'Courses', icon: 'book' },
    { href: '/terms', label: 'Terms', icon: 'calendar' },
    { href: '/programs', label: 'Programs', icon: 'folder' },
    { heading: 'Communication' },
    { href: '/calendar', label: 'School calendar', icon: 'calendar' },
    c('news.manage') && { href: '/news', label: 'News & events', icon: 'megaphone' },
    { heading: 'Configuration' },
    c('settings.edit') && { href: '/config', label: 'Settings center', icon: 'search' },
    { href: '/campuses', label: 'Campuses', icon: 'building' },
    { href: '/modules', label: 'Modules', icon: 'toggles' },
    { href: '/grading', label: 'Activity types & grading', icon: 'chart' },
    { href: '/settings', label: 'Settings & branding', icon: 'settings' },
    { href: '/systems', label: 'Home page & systems', icon: 'grid' },
    c('docs.manage') && { href: '/documents', label: 'Document control', icon: 'folder' },
    c('data.manage') && { href: '/data', label: 'Demo data & backup', icon: 'database' },
    ...systemNav([
      { href: '/roles', label: 'Roles & permissions', icon: 'lock' },
      { href: '/sign-in', label: 'Sign-in and passwords', icon: 'key' },
      { href: '/sso', label: 'Single sign-on', icon: 'link' },
      { href: '/cloudflare', label: 'Cloudflare', icon: 'cloud' },
    ]),
    { heading: 'Elsewhere' },
    { href: '/', label: brandHome(), icon: 'grid', external: true },
  ].filter(Boolean);
}

function signedOutView(el, { status, boot }) {
  if (status.setupRequired) {
    const form = authScreen(el, { admin: true }, html`
      <form class="auth-card" novalidate>
        <h2>Welcome! Let's set up ATLAS</h2>
        <p class="muted">Create the first <strong>Administrator</strong>. You can add registrars, teachers and students after signing in.</p>
        ${status.setupCodeRequired ? html`<label class="field"><span>Setup code</span><input name="setupCode" autocomplete="off" required /><span class="hint">The code chosen when this server was created.</span></label>` : ''}
        <label class="field"><span>School name</span><input name="schoolName" value="${status.schoolName}" required /></label>
        <label class="field"><span>Campus name</span><input name="campusName" value="Main Campus" required /><span class="hint">Add more campuses later under Campuses.</span></label>
        <label class="field"><span>Your full name</span><input name="name" autocomplete="name" required /></label>
        <label class="field"><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="e.g. admin" required /></label>
        ${passwordField('Password (at least 8 characters)', 'password', 'new-password')}
        ${passwordField('Confirm password', 'confirm', 'new-password')}
        <p role="alert" class="form-error" hidden></p>
        <button class="btn primary block" type="submit">Create account and sign in</button>
      </form>`);
    return onFormSubmit(form, async (v) => {
      if (v.password !== v.confirm) throw new Error('The passwords do not match.');
      await api.post('/api/admin/auth/setup', v);
      toast('Administrator account created.');
      boot();
    });
  }
  const form = authScreen(el, { admin: true }, html`
    <form class="auth-card" novalidate>
      <h2 class="sr-only">Sign in to the admin panel</h2>
      <p class="muted">For administrators and registrars.</p>
      ${ssoBlock(status.sso, '/admin')}
      ${passwordFields(status.sso, html`<label class="field"><span>Username</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required /></label>
      ${passwordField('Password', 'password', 'current-password')}
      <button class="btn ${status.sso?.enabled ? '' : 'primary'} block" type="submit">Sign in</button>`)}
      <p role="alert" class="form-error" hidden></p>
      <p class="auth-switch">Teacher, student or parent? <a href="/">Sign in on the ${brandHome()} page</a></p>
    </form>`);
  showSsoError(form);
  onFormSubmit(form, async ({ username, password }) => {
    if (!username || !password) throw new Error('Enter your username and password.');
    const res = await api.post('/api/admin/auth/login', { username, password });
    // With 2-step verification on, the code from the authenticator app comes next.
    if (res.twoFactorRequired) {
      return codeStep({ render: (card) => authScreen(el, { admin: true }, card), verifyUrl: '/api/admin/auth/login/verify', challenge: res.challenge, onSignedIn: boot, onBack: () => signedOutView(el, { status, boot }) });
    }
    boot();
  });
}

startApp({
  side: 'admin',
  authBase: '/api/admin/auth',
  product: 'Learn',
  routes,
  nav,
  home: () => (userCan(ctx.user, 'dashboard') ? '/dashboard' : '/elsewhere'),
  signedOutView,
  badges: {
    enrollment: () => api.get('/api/admin/enrollments/summary').then((s) => s.pending),
    applicants: () => api.get('/api/admin/enrollments/summary').then((s) => s.applicants),
  },
});

// Critical user journeys in a real browser (0.38), run before every deploy (.github/workflows/
// deploy-ec2.yml) and locally with `npm run journeys`. A throw-away CORE with the demo data; each
// journey is done through the screens, the way people do it, and its result checked:
//   1. Leave through three approval levels (supervisor, a named approver, HR) into attendance
//   2. A payroll run, created and finalized, and the employee's payslip
//   3. A service desk ticket from an employee, and one from the public support form
//   4. Feedback written in the visual editor, answered by an administrator
//   5. Every page in every role's menu at phone width: no page wider than the screen, no errors
//   Chat (0.77): two people chat, one sends a picture, the other sees it and reacts (live, no reload)
//   CUSTOM APP (0.72): the guest page in each state, the presence key, the event night on four
//   devices, the seating sheet, the room plan, and the import check blocking self check-in;
//   (0.73) groups, walk-ins and substitutes, email cut, and Event control; (0.74) an invitation sent,
//   opened, answered Yes with the seat reserved at once, both emails, and the door check-in by the link;
//   (0.75) Scan QR with Chromium's fake camera playing a QR code of an invited guest's link, once
//   through the BarcodeDetector path and once through jsQR in the worker (BarcodeDetector removed)
// Needs Playwright (the CI job installs it; never part of CORE itself). Exit code 1 on a failure;
// screenshots of failures go to journeys-output/.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'journeys-output');
const require = createRequire(path.join(ROOT, 'package.json'));
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
}
const ADMIN = { username: 'admin', password: 'Journeys-Check-2026' };
const DEMO_PW = 'demo1234';
const failures = [];
const passed = [];

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

// ----- A fake Keycloak (Sign in with Keycloak, 0.83) -----
// At "localhost", so it is another site than CORE at 127.0.0.1, as a real Keycloak is: the sign-in
// cookie (SameSite=Lax) and the session cookie (Strict) are checked as a browser treats them.
const { startFakeKeycloak } = await import('../test/support/fake-oidc.js');
const keycloak = await startFakeKeycloak({
  host: 'localhost',
  realm: 'lancaster',
  accounts: {
    juan: { sub: 'b7c1e0a2-5f43-4d8e-9a61-2c3d4e5f6a7b', email: 'Juan.DelaCruz@example.com', name: 'Juan Dela Cruz', username: 'juan' },
    stranger: { sub: '1d2e3f4a-5b6c-4d7e-8f90-a1b2c3d4e5f6', email: 'not.in.core@example.com', name: 'Not In Core', username: 'stranger' },
  },
});

// ----- A throw-away CORE with the demo data -----
const port = await freePort();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-journeys-'));
// The server runs in Philippine time, as production does (deploy/aws sets Asia/Manila): between
// midnight and 8 AM Manila a UTC server would still be on the previous day.
const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, TZ: 'Asia/Manila', PORT: String(port), HOST: '127.0.0.1', DB_FILE: path.join(dir, 'db.json'), RATE_LIMITS: 'off', OPEN_BROWSER: '', NODE_ENV: 'test', SSO_TEST_AUTHORITY: keycloak.base }, stdio: ['ignore', 'ignore', 'inherit'] });
const BASE = `http://127.0.0.1:${port}`;
for (let i = 0; i < 150; i++) {
  try {
    if ((await fetch(`${BASE}/api/public/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 100));
}
// The API as one account (for setting up and checking results; the journeys themselves use the screens).
function apiAs() {
  let cookie = '';
  const call = async (method, url, body) => {
    const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${data?.error || ''}`);
    return data;
  };
  call.login = (username, password = DEMO_PW) => call('POST', '/api/auth/login', { username, password });
  return call;
}
const admin = apiAs();
await admin('POST', '/api/auth/setup', { name: 'Ada Admin', ...ADMIN });
await admin('POST', '/api/admin/demo');
// CUSTOM APP (0.71) starts off; on here, so its pages (with the demo event) are checked too.
await admin('PUT', '/api/admin/modules', { modules: { customapp: true } });
const users = await admin('GET', '/api/users');
const idOf = (u) => users.find((x) => x.username === u).id;
// Three approval levels: the immediate supervisor, a named approver (the payroll officer), then HR.
await admin('PUT', '/api/approval-flow', { flow: 'sequential', levels: [{ type: 'supervisor' }, { type: 'users', userIds: [idOf('payroll.demo')] }, { type: 'hr' }], attachmentsToApprovers: false });
await admin('PUT', '/api/helpdesk/settings/public-form', { enabled: true, title: 'Contact our service desk', intro: 'Tell us what happened.', defaultPriority: 'normal', categories: ['Customer complaint', 'Other'], requirePhone: false, allowFiles: false });

// ----- The browser -----
const browser = await chromium.launch();
const DESK = { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
// One signed-in page per account; errors on it are collected.
async function signIn(username, password = DEMO_PW, opts = DESK, { using = browser, init = null } = {}) {
  const context = await using.newContext(opts);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(`console: ${m.text()}`);
  });
  await page.goto(`${BASE}/`);
  await page.fill('input[name=username]', username);
  await page.fill('input[name=password]', password);
  await page.press('input[name=password]', 'Enter');
  await page.waitForSelector('#user-btn', { state: 'attached', timeout: 15000 });
  await page.waitForTimeout(400);
  return page;
}
const go = async (page, hash) => {
  const url = `${BASE}/#${hash}`;
  // The same address again: reload, so the page shows what changed meanwhile.
  if (page.url() === url) await page.reload();
  else await page.goto(url);
  await page.waitForTimeout(600);
};
// The toast after an action: an error toast fails the journey.
async function noErrorToast(page, what) {
  const cls = await page.locator('#toast').getAttribute('class').catch(() => '');
  if (/\berror\b/.test(cls || '')) throw new Error(`${what}: ${await page.locator('#toast').textContent()}`);
}
async function submitModal(page, what) {
  await page.click('.modal button[type=submit]');
  await page.waitForTimeout(700);
  const err = await page.$eval('.modal .form-error:not([hidden])', (e) => e.textContent).catch(() => null);
  if (err && err.trim()) throw new Error(`${what}: ${err.trim()}`);
  await noErrorToast(page, what);
}
async function journey(name, fn) {
  // JOURNEYS_ONLY=<pattern> runs only the journeys whose name matches (while working on one).
  if (process.env.JOURNEYS_ONLY && !new RegExp(process.env.JOURNEYS_ONLY, 'i').test(name)) return;
  const pages = [];
  const t0 = Date.now();
  try {
    await fn(pages);
    const errs = pages.flatMap((p) => p.errors || []);
    if (errs.length) throw new Error(errs.slice(0, 3).join(' | '));
    passed.push(`${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    fs.mkdirSync(OUT, { recursive: true });
    const shots = [];
    for (const [i, p] of pages.entries()) {
      const file = path.join(OUT, `${name.replace(/\W+/g, '-').toLowerCase()}-${i + 1}.png`);
      await p.screenshot({ path: file, fullPage: true }).catch(() => {});
      shots.push(path.relative(ROOT, file));
    }
    failures.push(`${name}: ${err.message}${shots.length ? ` (screenshots: ${shots.join(', ')})` : ''}`);
  } finally {
    for (const p of pages) await p.context().close().catch(() => {});
  }
}
// A working day about two weeks ahead (the demo company works Monday to Friday).
// A work day two weeks ahead: not a weekend, and not a holiday on the company's calendar (the form
// refuses a range with no work days in it; 8 December, for one, is a holiday).
const day = await (async () => {
  const d = new Date(Date.now() + 14 * 86400000);
  const ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const holidays = new Set();
  for (const year of [d.getFullYear(), d.getFullYear() + 1]) {
    const list = await admin('GET', `/api/holidays?year=${year}`).catch(() => []);
    for (const h of Array.isArray(list) ? list : list?.holidays || []) if (h?.date) holidays.add(h.date);
  }
  while ([0, 6].includes(d.getDay()) || holidays.has(ymd(d))) d.setDate(d.getDate() + 1);
  return ymd(d);
})();

// Sign in on a phone (0.82, Ink frame): the username field is ready, nothing scrolls sideways, Show is
// named and pressed, a wrong password is announced (role="alert") under the Sign in button without
// moving it, and the right one signs in.
await journey('Sign in on a phone: wrong password announced, then Sign in', async (pages) => {
  const context = await browser.newContext(PHONE);
  const p = await context.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(`page error: ${e.message}`));
  pages.push(p);
  await p.goto(`${BASE}/`);
  await p.waitForSelector('.auth-card [name=username]');
  if ((await p.evaluate(() => document.activeElement?.name)) !== 'username') throw new Error('The username field is not focused on load.');
  const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) throw new Error(`The sign-in page scrolls ${wide} px sideways on a 390 px phone.`);
  if ((await p.getByRole('button', { name: 'Show password' }).getAttribute('aria-pressed')) !== 'false') throw new Error('Show password is not a toggle button.');
  await p.getByRole('button', { name: 'Show password' }).tap();
  const hide = p.getByRole('button', { name: 'Hide password' });
  if ((await hide.getAttribute('aria-pressed', { timeout: 3000 })) !== 'true' || (await p.getAttribute('[name=password]', 'type')) !== 'text') throw new Error('Hide password is not pressed, or the password is not shown.');
  await hide.tap();
  const signInBtn = p.getByRole('button', { name: 'Sign in', exact: true });
  await p.fill('[name=username]', 'nobody.journeys');
  await p.fill('[name=password]', 'not-the-password');
  const before = await signInBtn.boundingBox();
  await signInBtn.tap();
  const alert = p.getByRole('alert');
  await alert.waitFor({ timeout: 5000 });
  if (!(await alert.textContent()).trim()) throw new Error('The wrong-password message is empty.');
  if ((await signInBtn.boundingBox()).y !== before.y) throw new Error('The Sign in button moved when the message appeared.');
  await p.fill('[name=username]', 'employee.demo');
  await p.fill('[name=password]', DEMO_PW);
  await signInBtn.tap();
  await p.waitForSelector('#user-btn', { state: 'attached', timeout: 15000 });
});

// Sign in with Keycloak (0.83), against the fake Keycloak: off by default (no button, and never
// Microsoft's, which is parked); the administrator's settings section; the button with the company's
// words above the password form (always there); an administrator filling a sign-in email from HR work
// emails (only the ticked account); the round trip into CORE; the Keycloak column and Unlink in Users &
// Access; a refused account back on the sign-in page with the one generic message; the password still
// working. Off again after.
await journey('Sign in with Keycloak: button with the company\'s words, fill from HR, round trip, unlink, refusal', async (pages) => {
  const kcSettings = { issuer: keycloak.issuer(), clientId: keycloak.clientId, clientSecret: keycloak.secret, buttonText: 'Sign in with LTDC ID' };
  const open = async (opts = DESK) => {
    const context = await browser.newContext(opts);
    const p = await context.newPage();
    p.errors = [];
    p.on('pageerror', (e) => p.errors.push(`page error: ${e.message}`));
    pages.push(p);
    await p.goto(`${BASE}/`);
    return p;
  };
  try {
    // Off (the default): no button, Keycloak's or Microsoft's.
    const off = await open();
    await off.waitForSelector('.auth-card [name=username]');
    if (await off.locator('#kc-signin, #ms-signin, .auth-or').count()) throw new Error('A single sign-on button shows while it is off.');
    // The administrator's screen: the Keycloak section (Microsoft's is parked), Test the connection.
    const ad = await signIn(ADMIN.username, ADMIN.password);
    pages.push(ad);
    await go(ad, '/admin/security');
    await ad.waitForSelector('#kc-form');
    if (await ad.locator('#ms-form').count()) throw new Error('The Microsoft sign-in section shows; it is parked in this release.');
    await ad.fill('#kc-form [name=issuer]', kcSettings.issuer);
    await ad.fill('#kc-form [name=clientId]', kcSettings.clientId);
    await ad.fill('#kc-form [name=clientSecret]', kcSettings.clientSecret);
    await ad.fill('#kc-form [name=buttonText]', kcSettings.buttonText);
    await ad.getByRole('button', { name: 'Test the connection' }).click();
    await ad.locator('.kc-test').getByText('The connection works.').waitFor({ timeout: 10000 });
    await ad.selectOption('#kc-form [name=mode]', 'on');
    await ad.getByRole('button', { name: 'Save Keycloak sign-in' }).click();
    await ad.waitForTimeout(800);
    await noErrorToast(ad, 'Save Keycloak sign-in');
    const saved = await admin('GET', '/api/security-settings/keycloak');
    if (!saved.ready || saved.buttonText !== kcSettings.buttonText) throw new Error(`Keycloak sign-in was not saved on: ${JSON.stringify({ ready: saved.ready, buttonText: saved.buttonText })}`);
    // The administrator fills Juan's sign-in email from his HR work email, ticking only his row.
    await ad.waitForSelector('#kc-fill');
    await ad.getByRole('button', { name: 'Fill sign-in emails from HR work emails…' }).click();
    const tick = ad.getByRole('checkbox', { name: 'Fill in juan.delacruz@example.com for Juan Dela Cruz' });
    await tick.waitFor({ timeout: 5000 });
    if ((await ad.locator('.modal [name=pick]:checked').count()) !== 0) throw new Error('Rows are ticked before the administrator ticks them.');
    await tick.check();
    await submitModal(ad, 'Fill sign-in emails');
    const after = await admin('GET', '/api/users');
    const filled = after.filter((u) => u.email && u.username !== 'admin');
    if (filled.length !== 1 || filled[0].username !== 'employee.demo') throw new Error(`Filled: ${filled.map((u) => u.username).join(', ') || 'none'}; only employee.demo was ticked.`);
    // On: the button with the company's words, the "or" line, the form under it; the round trip signs Juan in.
    const p = await open();
    const btn = p.getByRole('link', { name: 'Sign in with LTDC ID' });
    await btn.waitFor({ timeout: 5000 });
    if (!(await p.locator('#kc-signin svg').count())) throw new Error('The Keycloak button has no key icon.');
    if (!(await p.locator('.auth-or').isVisible()) || !(await p.locator('[name=username]').isVisible())) throw new Error('With Keycloak sign-in on, the "or" line or the password form is missing.');
    if (await p.locator('#ms-signin').count()) throw new Error('The Microsoft button shows; it is parked.');
    await btn.click();
    await p.waitForURL(/localhost:\d+\/realms\/lancaster\/protocol\/openid-connect\/auth/, { timeout: 10000 });
    await p.click('#pick-juan');
    await p.waitForSelector('#user-btn', { state: 'attached', timeout: 15000 });
    const me = await p.evaluate(() => fetch('/api/auth/status').then((r) => r.json()));
    if (me.user?.username !== 'employee.demo') throw new Error(`Signed in as ${me.user?.username || 'nobody'}, not employee.demo.`);
    if (/kc_error|code=/.test(p.url())) throw new Error(`The address still carries the sign-in: ${p.url()}`);
    // Users & Access: the Keycloak column says Linked; Unlink signs Juan out.
    await go(ad, '/admin/users');
    await ad.getByRole('columnheader', { name: 'Keycloak' }).waitFor({ timeout: 5000 });
    const row = ad.locator('tr', { hasText: 'employee.demo' });
    if (!/Linked/.test(await row.textContent())) throw new Error('Users & Access does not show Juan as linked to Keycloak.');
    await row.getByRole('button', { name: 'Unlink Keycloak' }).click();
    await submitModal(ad, 'Unlink Keycloak');
    const juanNow = (await admin('GET', '/api/users')).find((u) => u.username === 'employee.demo');
    if (juanNow.keycloakLinked) throw new Error('Unlink Keycloak left the link.');
    const signedOut = await p.evaluate(() => fetch('/api/auth/status').then((r) => r.json()));
    if (signedOut.user) throw new Error('Unlinking did not sign Juan out.');
    // A Keycloak user with no CORE account: back on the sign-in page, the generic reason announced.
    const q = await open(PHONE);
    await q.getByRole('link', { name: 'Sign in with LTDC ID' }).tap();
    await q.waitForURL(/openid-connect\/auth/, { timeout: 10000 });
    await q.tap('#pick-stranger');
    const alert = q.getByRole('alert');
    await alert.waitFor({ timeout: 10000 });
    if (!/couldn't sign you in with single sign-on\. Ask your administrator/.test(await alert.textContent())) throw new Error(`The refusal says: ${await alert.textContent()}`);
    if (q.url().includes('kc_error')) throw new Error('The error code stays in the address after it is shown.');
    const wide = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) throw new Error(`The sign-in page with the Keycloak button scrolls ${wide} px sideways on a phone.`);
    // The password still works for everyone, Juan included.
    const e = await open();
    await e.fill('[name=username]', 'employee.demo');
    await e.fill('[name=password]', DEMO_PW);
    await e.getByRole('button', { name: 'Sign in', exact: true }).click();
    await e.waitForSelector('#user-btn', { state: 'attached', timeout: 15000 });
  } finally {
    await admin('PUT', '/api/security-settings/keycloak', { mode: 'off' });
  }
});

// 1. Leave through three approval levels
await journey('Leave through three approval levels', async (pages) => {
  const emp = await signIn('employee.demo');
  pages.push(emp);
  await go(emp, '/me/requests');
  await emp.click('#new-request');
  await emp.waitForSelector('.modal select[name=what]');
  const leave = await emp.locator('.modal select[name=what] option[value^="leave:"]').first().getAttribute('value');
  await emp.selectOption('.modal select[name=what]', leave);
  await emp.fill('.modal input[name=startDate]', day);
  await emp.fill('.modal input[name=endDate]', day);
  await emp.fill('.modal textarea[name=reason]', 'Journeys check: family errand');
  await submitModal(emp, 'Filing the request');
  const juan = apiAs();
  await juan.login('employee.demo');
  const req = (await juan('GET', '/api/me/requests')).find((r) => r.reason === 'Journeys check: family errand');
  if (!req) throw new Error('The filed request is not in My requests.');
  if (req.approvals?.length !== 3) throw new Error(`Expected 3 approval levels, got ${req.approvals?.length}.`);
  // Each level approves on the Approval Center, in turn.
  // Each approval is waited for on the server before the next approver looks (a slow machine can
  // take longer than the form's own pause), so the next level is really theirs by then.
  const approvedLevels = async () => ((await juan('GET', '/api/me/requests')).find((r) => r.id === req.id)?.approvals || []).filter((a) => a.status === 'approved').length;
  let level = 0;
  for (const [who, pw] of [['hr.demo', DEMO_PW], ['payroll.demo', DEMO_PW], [ADMIN.username, ADMIN.password]]) {
    const p = await signIn(who, pw);
    pages.push(p);
    await go(p, '/approvals');
    const btn = p.locator(`[data-act=approve][data-id="${req.id}"]`);
    await btn.first().waitFor({ timeout: 8000 }).catch(() => {});
    if (!(await btn.count())) throw new Error(`${who} does not see the request to approve.`);
    await btn.first().click();
    await submitModal(p, `${who} approving`);
    level += 1;
    const until = Date.now() + 10000;
    while ((await approvedLevels()) < level) {
      if (Date.now() > until) throw new Error(`${who}'s approval was not recorded.`);
      await p.waitForTimeout(250);
    }
  }
  const done = (await juan('GET', '/api/me/requests')).find((r) => r.id === req.id);
  if (done.status !== 'approved') throw new Error(`After three approvals the request is "${done.status}".`);
});

// 2. A payroll run, finalized, and the payslip
await journey('Payroll run and payslip', async (pages) => {
  const p = await signIn('payroll.demo');
  pages.push(p);
  await go(p, '/payroll');
  await p.click('#new-run');
  await p.waitForSelector('.modal input[name=periodStart]');
  await p.fill('.modal input[name=periodStart]', '2026-09-01');
  await p.fill('.modal input[name=periodEnd]', '2026-09-15');
  await p.fill('.modal input[name=payDate]', '2026-09-15');
  await submitModal(p, 'Creating the payroll run');
  await p.waitForSelector('#finalize', { timeout: 10000 });
  await p.click('#finalize');
  await submitModal(p, 'Finalizing the run');
  const officer = apiAs();
  await officer.login('payroll.demo');
  const run = (await officer('GET', '/api/payroll-runs')).find((r) => r.periodStart === '2026-09-01');
  if (!run || run.status !== 'finalized') throw new Error(`The run is ${run ? run.status : 'missing'}.`);
  const emp = await signIn('employee.demo');
  pages.push(emp);
  await go(emp, '/me/payslips');
  if (!(await emp.locator('main').textContent()).match(/Sep(tember)?\s+15|2026-09-15/)) throw new Error('The payslip for 15 September is not on My payslips.');
});

// Attendance (0.78.1): "+ Add record" saves for the employee chosen in the dialog, not for the
// first one in the list the dialog opened with.
await journey('Attendance record goes to the employee chosen in the dialog', async (pages) => {
  const p = await signIn('hr.demo');
  pages.push(p);
  await go(p, '/dtr');
  await p.click('#add');
  await p.waitForSelector('.modal select[name=employeeId]');
  const options = await p.$$eval('.modal select[name=employeeId] option', (os) => os.map((o) => ({ value: o.value, text: o.textContent, selected: o.selected })));
  const chosen = options.find((o) => !o.selected);
  if (!chosen) throw new Error('Only one employee to choose from.');
  await p.selectOption('.modal select[name=employeeId]', chosen.value);
  await p.fill('.modal input[name=date]', '2026-07-07');
  await p.fill('.modal input[name=timeIn]', '09:00');
  await p.fill('.modal input[name=timeOut]', '10:00');
  await submitModal(p, 'Adding the attendance record');
  const hr = apiAs();
  await hr.login('hr.demo');
  const saved = (await hr('GET', '/api/time-entries?from=2026-07-07&to=2026-07-07')).filter((e) => e.timeIn === '09:00' && e.timeOut === '10:00');
  if (saved.length !== 1 || saved[0].employeeId !== chosen.value) throw new Error(`Saved for ${saved.map((e) => e.employeeId).join(', ') || 'nobody'}, chosen ${chosen.text} (${chosen.value}).`);
});

// 3. Service desk: an employee's ticket and the public form
await journey('Service desk ticket and public form', async (pages) => {
  const emp = await signIn('employee.demo');
  pages.push(emp);
  await go(emp, '/helpdesk/mine');
  await emp.click('#new-ticket');
  await emp.fill('.modal input[name=subject]', 'Journeys check: printer offline');
  await emp.fill('.modal textarea[name=body]', 'The 3F printer shows offline since this morning.');
  await submitModal(emp, 'Submitting a ticket');
  const pub = await (await browser.newContext(DESK)).newPage();
  pub.errors = [];
  pub.on('pageerror', (e) => pub.errors.push(`page error: ${e.message}`));
  pages.push(pub);
  await pub.goto(`${BASE}/support`);
  await pub.waitForSelector('#sp-form');
  await pub.fill('#sp-form input[name=name]', 'Grace Lim');
  await pub.fill('#sp-form input[name=email]', 'grace@example.org');
  await pub.fill('#sp-form input[name=subject]', 'Journeys check: billing question');
  await pub.fill('#sp-form textarea[name=message]', 'Our invoice shows the wrong period. Please check.');
  // The form refuses what is sent faster than a person types (a guard against bots).
  await pub.waitForTimeout(3500);
  await pub.click('#sp-form button[type=submit]');
  await pub.waitForSelector('#track-url', { timeout: 10000 });
  const agent = await signIn('it.demo');
  pages.push(agent);
  await go(agent, '/helpdesk/tickets');
  const text = await agent.locator('main').textContent();
  for (const s of ['Journeys check: printer offline', 'Journeys check: billing question']) if (!text.includes(s)) throw new Error(`"${s}" is not in the agent's queue.`);
});

// The IT Service Desk overview (0.85.7), from made-up answers: counts beyond the 8 rows shown,
// overdue tickets past the 8th, a ticket with no due time, a mail error ending in a full stop.
await journey('Service desk overview: the strip and headings count every ticket, not the 8 shown', async (pages) => {
  const p = await signIn(ADMIN.username, ADMIN.password);
  pages.push(p);
  const me = await p.evaluate(async () => (await (await fetch('/api/auth/status')).json()).user?.id);
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();
  const ticket = (i, extra = {}) => ({ id: `t${i}`, ref: `HD-${String(900 + i).padStart(6, '0')}`, subject: `Made-up ticket ${i}`, status: 'open', priority: 'normal', requester: { name: `Requester ${i}` }, assignee: { id: me, name: 'Ada' }, createdAt: ago(30), updatedAt: ago(1), firstResponseAt: null, firstResponseDue: soon(5), resolutionDue: soon(40), sla: 'ok', awaitingAgent: false, lastActivity: null, ...extra });
  // 12 mine, the last three overdue; one with no due time.
  const open = Array.from({ length: 12 }, (_, i) => ticket(i + 1, i >= 9 ? { firstResponseDue: ago(50), sla: 'breached' } : {}));
  open[0] = ticket(1, { firstResponseDue: null, resolutionDue: null, sla: null, awaitingAgent: true });
  await p.route((u) => u.pathname === '/api/helpdesk/summary', (r) => r.fulfill({ json: { new: 0, unassigned: 0, mine: 12, overdue: 3, awaiting: 1, open: 12 } }));
  await p.route((u) => u.pathname === '/api/helpdesk/tickets' && u.searchParams.get('view') === 'open', (r) => r.fulfill({ json: open }));
  await p.route((u) => u.pathname === '/api/helpdesk/settings', (r) => r.fulfill({ json: { mailbox: { enabled: true, address: 'help@example.com' }, mailState: { lastError: 'Authentication failed.' } } }));
  const textOf = (page, sel) => page.locator(sel).first().textContent();
  await go(p, '/helpdesk');
  await p.waitForSelector('.hd-strip');
  const mineNote = await textOf(p, '.hd-strip li:last-child small');
  if (!/3 overdue/.test(mineNote)) throw new Error(`Assigned to me misses overdue tickets past the 8th: "${mineNote}"`);
  const heads = await p.$$eval('.hd-dash h2 span', (s) => s.map((x) => x.textContent.trim()));
  if (heads.join(',') !== '4,12') throw new Error(`The headings count only the rows shown: ${heads}`);
  if ((await p.locator('.hd-side .hd-row').count()) !== 8) throw new Error('Assigned to me does not stop at 8 rows.');
  const first = await textOf(p, '.hd-panel .hd-row');
  if (/late/.test(first) || !/No target/.test(first)) throw new Error(`A ticket with no due time reads: "${first}"`);
  const link = await p.getAttribute('.hd-panel header a', 'href');
  if (!/view=open$/.test(link)) throw new Error(`Needs attention links to a narrower list: ${link}`);
  const mail = await textOf(p, '.hd-mailline');
  if (/\.\./.test(mail) || !/Authentication failed\. Mail settings/.test(mail.replace(/\s+/g, ' '))) throw new Error(`The mail line reads: "${mail}"`);
});

// The ticket queue and ticket page (0.85.8), from made-up answers: status, priority and what is
// due in words (no pills), a dot on a ticket waiting on the desk, the thread with initials and the
// internal note marked.
await journey('Service desk queue and ticket page: words, not pills', async (pages) => {
  const p = await signIn(ADMIN.username, ADMIN.password);
  pages.push(p);
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();
  const base = { channel: 'portal', category: 'Hardware', requester: { name: 'Mark Bautista', email: 'mark@example.com' }, assignee: null, createdAt: ago(30), updatedAt: ago(1), firstResponseAt: null, resolutionDue: soon(40), sla: 'ok', awaitingAgent: false, lastActivity: null };
  const list = [
    { ...base, id: 't1', ref: 'HD-000901', subject: 'Late and waiting', status: 'open', priority: 'urgent', firstResponseDue: ago(50), sla: 'breached', awaitingAgent: true },
    { ...base, id: 't2', ref: 'HD-000902', subject: 'Due soon', status: 'new', priority: 'high', firstResponseDue: soon(1), sla: 'due_soon' },
    { ...base, id: 't3', ref: 'HD-000903', subject: 'Done already', status: 'resolved', priority: 'low', firstResponseDue: ago(60), firstResponseAt: ago(59), resolvedAt: ago(10), awaitingAgent: true },
  ];
  const one = { ...list[0], ccs: [], viewers: [], projectTasks: [], publicUrl: null, messages: [
    { id: 'm1', kind: 'message', author: { name: 'Mark Bautista', role: 'requester' }, body: 'The monitor flickers.', at: ago(52), attachments: [] },
    { id: 'm2', kind: 'note', author: { name: 'Ada Admin', role: 'agent' }, body: 'Spare in the store room.', at: ago(51), attachments: [] },
  ] };
  await p.route((u) => u.pathname === '/api/helpdesk/tickets', (r) => r.fulfill({ json: list }));
  await p.route((u) => u.pathname === '/api/helpdesk/tickets/t1', (r) => r.fulfill({ json: one }));
  const textOf = async (sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
  await go(p, '/helpdesk/tickets');
  await p.waitForSelector('.hd-table');
  if (await p.locator('.hd-table .badge, .hd-table .sla').count()) throw new Error('The queue still shows pills.');
  const rows = await p.$$eval('.hd-table tbody tr', (trs) => trs.map((tr) => ({ cls: tr.className, dot: Boolean(tr.querySelector('.hd-dot')), text: tr.textContent.replace(/\s+/g, ' ') })));
  if (!/waiting/.test(rows[0].cls) || !rows[0].dot || /unread/.test(rows[0].cls)) throw new Error(`A ticket waiting on the desk is not marked with the dot: ${JSON.stringify(rows[0])}`);
  if (!/Reply 2 days late/.test(rows[0].text) || !/Urgent/.test(rows[0].text)) throw new Error(`Late row reads: ${rows[0].text}`);
  if (!/Reply in 1 h/.test(rows[1].text) || !(await p.locator('.hd-table tbody tr:nth-child(2) .hd-due.soon').count())) throw new Error(`Due-soon row reads: ${rows[1].text}`);
  if (rows[2].dot || /waiting/.test(rows[2].cls) || !/Resolved/.test(rows[2].text) || !/—/.test(rows[2].text)) throw new Error(`A resolved ticket reads as waiting or due: ${rows[2].text}`);
  await go(p, '/helpdesk/tickets/t1');
  await p.waitForSelector('.hd-thread');
  if (await p.locator('.hd-page .badge').count()) throw new Error('The ticket page still shows pills.');
  const sub = await textOf('.hd-sub');
  if (!/^Open ?· ?Urgent ?· ?Reply 2 days late ?· ?Mark Bautista/.test(sub)) throw new Error(`The line under the title reads: "${sub}"`);
  if ((await p.locator('.hd-msg .hd-av').count()) !== 2) throw new Error('Messages have no picture or initials.');
  const note = await textOf('.hd-msg.note header');
  if (!/Internal note, agents only/.test(note)) throw new Error(`The note is not marked: "${note}"`);
  const stripe = await p.$eval('.hd-msg.note', (e) => getComputedStyle(e).borderLeftWidth);
  if (parseFloat(stripe) > 1) throw new Error(`The note has a side stripe: ${stripe}`);
  // The note is the last message: its tint keeps its inner padding (the thread's first/last rule must not squeeze it).
  const pad = await p.$eval('.hd-msg.note', (e) => [getComputedStyle(e).paddingTop, getComputedStyle(e).paddingBottom]);
  if (pad.some((x) => parseFloat(x) < 12)) throw new Error(`The last note's padding is squeezed: ${pad}`);
});

// The top bar's drop-downs (0.85.9): with a mouse they open on hover and close a moment after the
// pointer leaves; crossing the gap into the menu keeps it open; a click while hovered keeps it open;
// hovering never moves the focus; they fade in and out. On a phone a tap opens them, as before.
await journey('Top bar menus open on hover with a mouse, fade, and still open by tap and keyboard', async (pages) => {
  const p = await signIn('employee.demo');
  pages.push(p);
  const shown = (sel) => p.$eval(sel, (e) => !e.hidden);
  const box = async (sel) => p.locator(sel).first().boundingBox();
  const away = () => p.mouse.move(400, 820); // clear of every menu (the notifications panel is 400 px wide)
  const m = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  await go(p, '/me');
  // Something typed on the page keeps its focus while a menu opens under the pointer.
  await p.evaluate(() => {
    const i = Object.assign(document.createElement('input'), { id: 'jr-focus' });
    document.querySelector('main').prepend(i);
    i.focus();
  });
  const b = await box('#mod-btn');
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.waitForTimeout(60);
  if (await shown('#mod-pop')) throw new Error('Modules opened the moment the pointer passed over it (no pause).');
  await p.waitForTimeout(250);
  if (!(await shown('#mod-pop'))) throw new Error('Resting on Modules did not open it.');
  if ((await p.getAttribute('#mod-btn', 'aria-expanded')) !== 'true') throw new Error('aria-expanded is not true on hover.');
  if ((await p.evaluate(() => document.activeElement?.id)) !== 'jr-focus') throw new Error('Opening on hover moved the focus.');
  // Down across the gap to the first tile: it stays open.
  const tile = await box('#mod-pop .mod-tile');
  await p.mouse.move(b.x + b.width / 2, b.y + b.height + 3, { steps: 2 });
  await p.mouse.move(tile.x + 10, tile.y + 10, { steps: 4 });
  await p.waitForTimeout(450);
  if (!(await shown('#mod-pop'))) throw new Error('Moving from Modules into its menu closed it.');
  await away();
  await p.waitForTimeout(150);
  if (!(await shown('#mod-pop'))) throw new Error('Modules closed the instant the pointer left (no grace).');
  // Fading out: hidden, still drawn for a moment, takes no clicks, then gone.
  await p.waitForSelector('#mod-pop[hidden]', { timeout: 1000 });
  const mid = await p.$eval('#mod-pop', (e) => [getComputedStyle(e).display, getComputedStyle(e).pointerEvents]);
  await p.waitForTimeout(250);
  const end = await p.$eval('#mod-pop', (e) => getComputedStyle(e).display);
  if (mid[0] === 'none' || mid[1] !== 'none' || end !== 'none') throw new Error(`The menu does not fade out: right after closing ${mid}, then ${end}.`);
  // Hover your name: its menu opens; a click on the button keeps it open after the pointer leaves.
  const u = await box('#user-btn');
  await p.mouse.move(u.x + u.width / 2, u.y + u.height / 2);
  await p.waitForTimeout(300);
  if (!(await shown('#user-pop'))) throw new Error('Resting on your name did not open its menu.');
  const op = await p.$eval('#user-pop', (e) => Number(getComputedStyle(e).opacity));
  await p.mouse.down();
  await p.mouse.up();
  await p.waitForTimeout(100);
  await away();
  await p.waitForTimeout(600);
  if (!(await shown('#user-pop'))) throw new Error('A click on your name (opened by hover) closed it, or leaving closed it after the click.');
  if (!(op >= 0 && op <= 1)) throw new Error(`Opacity reads ${op}`);
  await p.mouse.click(640, 600);
  await p.waitForTimeout(250);
  if (await shown('#user-pop')) throw new Error('A click outside did not close the pinned menu.');
  // Notifications on hover: open without the focus jumping into the panel; one menu at a time.
  await p.focus('#jr-focus');
  const n = await box('#notif-btn');
  await p.mouse.move(m(n).x, m(n).y);
  await p.waitForTimeout(300);
  if (!(await shown('#notif-pop'))) throw new Error('Resting on Notifications did not open the panel.');
  if (await shown('#user-pop') || await shown('#mod-pop')) throw new Error('Two menus are open at once.');
  if ((await p.evaluate(() => document.activeElement?.id)) !== 'jr-focus') throw new Error('The notifications panel took the focus on hover.');
  await away();
  // Closed: hidden is set (state 'attached': the default waits for it to be drawn, which a closed
  // panel is only during its fade, so a slow run that starts waiting after the fade never sees it).
  await p.waitForSelector('#notif-pop[hidden]', { state: 'attached', timeout: 1500 });
  // The keyboard: Enter on Modules opens it and moves into the menu, as before.
  await p.focus('#mod-btn');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(150);
  if (!(await p.evaluate(() => document.activeElement?.closest('#mod-pop') !== null))) throw new Error('Enter on Modules did not go into the menu.');
  await p.keyboard.press('Escape');
  // A phone: no hover; a tap opens the menu under your name.
  const ph = await signIn('employee.demo', undefined, PHONE);
  pages.push(ph);
  await ph.tap('#user-btn');
  await ph.waitForTimeout(250);
  if (!(await ph.$eval('#user-pop', (e) => !e.hidden))) throw new Error('A tap no longer opens the menu on a phone.');
  await ph.tap('#user-btn');
  await ph.waitForTimeout(250);
  if (await ph.$eval('#user-pop', (e) => !e.hidden)) throw new Error('A second tap does not close it on a phone.');
});
// 4. Feedback in the visual editor, answered
await journey('Feedback written and answered', async (pages) => {
  const emp = await signIn('employee.demo');
  pages.push(emp);
  await go(emp, '/feedback');
  await emp.click('#new-feedback');
  await emp.fill('.modal input[name=subject]', 'Journeys check: payslip wording');
  await emp.locator('.modal .wys-area').click();
  await emp.keyboard.type('The payslip says ');
  await emp.keyboard.press('Control+b');
  await emp.keyboard.type('Net pay');
  await emp.keyboard.press('Control+b');
  await emp.keyboard.type(' twice on one line.');
  await submitModal(emp, 'Sending feedback');
  const adm = await signIn(ADMIN.username, ADMIN.password);
  pages.push(adm);
  await go(adm, '/admin/feedback');
  await adm.fill('#q', 'payslip wording');
  await adm.waitForTimeout(300);
  await adm.locator('[data-open-feedback], tbody tr').first().click();
  await adm.waitForSelector('#respond');
  if (!(await adm.locator('.fb-message strong').count())) throw new Error('The feedback did not keep its bold text.');
  await adm.click('#respond');
  await adm.locator('.modal .wys-area').click();
  await adm.keyboard.type('Thanks, fixed in the next update.');
  await submitModal(adm, 'Responding');
  await go(emp, '/feedback');
  await emp.locator('[data-open-feedback]').first().click();
  await emp.waitForTimeout(400);
  if (!(await emp.locator('.modal').textContent()).includes('Thanks, fixed in the next update.')) throw new Error('The sender does not see the response.');
});

// 5. Pin a module to the front of the CORE home (0.40); it stays first after signing in again
await journey('Module pinned to the front', async (pages) => {
  const order = (page) => page.$$eval('#sys-track > [data-module]', (els) => els.map((e) => e.dataset.module));
  const admin = await signIn(ADMIN.username, ADMIN.password);
  pages.push(admin);
  await go(admin, '/launcher');
  // The home starts in Compact (0.75.4); the pins are checked on the Cards row.
  await admin.click('[data-view=cards]');
  const before = await order(admin);
  // Coming soon (0.87, QA HL-01): in the roadmap row at the end, not among the modules, and never pinned.
  if (before.includes('csuite')) throw new Error('C-suite (coming soon) is among the modules.');
  if (!(await admin.locator('#roadmap .road-item[data-module=csuite]').count())) throw new Error('C-suite is not under Coming to CORE.');
  if (await admin.locator('[data-module=csuite] [data-pin]').count()) throw new Error('A module coming soon can be pinned.');
  const pinnable = await admin.$$eval('#sys-track > .sys-slot', (els) => els.map((e) => e.dataset.module));
  if (pinnable.length < 2) throw new Error('The administrator has fewer than two modules to pin.');
  const last = pinnable.at(-1);
  await admin.click(`[data-pin="${last}"]`);
  await admin.waitForTimeout(700);
  await noErrorToast(admin, 'Pinning a module');
  if ((await order(admin))[0] !== last) throw new Error(`${last} is not first after pinning it.`);
  if ((await admin.getAttribute(`[data-pin="${last}"]`, 'aria-pressed')) !== 'true') throw new Error('The star does not show the module as pinned.');
  if (!(await admin.evaluate((id) => document.activeElement?.dataset?.pin === id, last))) throw new Error('The focus left the star after pinning.');
  // Another sign-in (another device): still first.
  const again = await signIn(ADMIN.username, ADMIN.password);
  pages.push(again);
  await go(again, '/launcher');
  await again.click('[data-view=cards]');
  if ((await order(again))[0] !== last) throw new Error(`${last} is not first after signing in again.`);
  await again.click(`[data-pin="${last}"]`);
  await again.waitForTimeout(700);
  await noErrorToast(again, 'Unpinning a module');
  if ((await order(again)).join() !== before.join()) throw new Error('Unpinning did not put the modules back in their order.');
});

// Back to the CORE home (0.90, QA HU-3, HU-7, HU-16): an employee opens the company forms ("All N")
// from the home with the keyboard: a page of the home, without a module's menu; Back puts the home
// where it was, with the focus on that link. The roadmap stays as it was left (QA HU-11).
await journey('CORE home: back where you left it', async (pages) => {
  const emp = await signIn('employee.demo', DEMO_PW, DESK, { init: () => localStorage.setItem('core-home-view', 'cards') });
  pages.push(emp);
  await go(emp, '/launcher');
  await emp.waitForSelector('a[href="#/forms/home"]', { timeout: 15000 });
  await emp.focus('a[href="#/forms/home"]');
  const y = await emp.evaluate(() => Math.round(window.scrollY));
  await emp.keyboard.press('Enter');
  await emp.waitForSelector('.plain-page h1', { timeout: 15000 });
  if (await emp.locator('.sidebar').isVisible()) throw new Error('The company forms open inside a module\'s menu.');
  if (!/^Forms & downloads · /.test(await emp.title())) throw new Error(`Tab title: ${await emp.title()}`);
  await emp.goBack();
  await emp.waitForSelector('#today-greeting');
  await emp.waitForTimeout(2500);
  const back = await emp.evaluate(() => ({ y: Math.round(window.scrollY), href: document.activeElement?.getAttribute('href') }));
  if (back.href !== '#/forms/home') throw new Error(`After Back the focus is on ${back.href || 'the page'}, not the link left from.`);
  if (Math.abs(back.y - y) > 40) throw new Error(`After Back the page is at ${back.y}px, not ${y}px.`);
  // A module card the same way (0.90 bug hunt: the focus went to the first card once the figures came).
  await emp.focus('#sys-track a.sys-card[data-module=assets]');
  await emp.keyboard.press('Enter');
  await emp.waitForFunction(() => !location.hash.startsWith('#/launcher'), null, { timeout: 15000 });
  await emp.waitForTimeout(800);
  await emp.goBack();
  await emp.waitForSelector('#today-greeting');
  await emp.waitForTimeout(2500);
  const card = await emp.evaluate(() => document.activeElement?.dataset?.module);
  if (card !== 'assets') throw new Error(`After Back from IT Assets the focus is on ${card || 'the page'}.`);
  // The roadmap, folded by the person, stays folded.
  if (await emp.locator('#roadmap[open]').count()) await emp.click('#roadmap summary');
  await go(emp, '/launcher');
  if (await emp.locator('#roadmap[open]').count()) throw new Error('Coming to CORE opened again after being folded.');
  if (emp.errors.length) throw new Error(emp.errors.join('\n'));
});

// The Today line (0.80): an employee opens the CORE home, sees "Not clocked in", clocks in from the
// band (the browser shares its location) and the band says "In since"; My Home agrees.
await journey('Clock in from the CORE home', async (pages) => {
  // The demo data has Juan clocked in today: his records of the last days that are open or today's go.
  const empId = users.find((u) => u.username === 'employee.demo').employeeId;
  const ymd = (d) => d.toISOString().slice(0, 10);
  const days = new Set([ymd(new Date()), ymd(new Date(Date.now() + 8 * 3600000)), new Date().toLocaleDateString('en-CA')]);
  for (const e of await admin('GET', `/api/time-entries?employeeId=${empId}&from=${ymd(new Date(Date.now() - 3 * 86400000))}`)) {
    if (days.has(e.date) || (e.timeIn && !e.timeOut)) await admin('DELETE', `/api/time-entries/${e.id}`);
  }
  const emp = await signIn('employee.demo', DEMO_PW, { ...DESK, permissions: ['geolocation'], geolocation: { latitude: 14.5547, longitude: 121.0244, accuracy: 20 } });
  pages.push(emp);
  await go(emp, '/launcher');
  await emp.waitForSelector('#today-line #today-clock');
  if (await emp.locator('.hub-hero').count()) throw new Error('The old banner is still on the home.');
  if (!/^Good (morning|afternoon|evening), Juan$/.test((await emp.textContent('#today-greeting')).trim())) throw new Error(`Greeting: ${await emp.textContent('#today-greeting')}`);
  if ((await emp.textContent('#today-att')).trim() !== 'Not clocked in') throw new Error(`Before clocking in the band says "${await emp.textContent('#today-att')}".`);
  const btn = emp.locator('#today-clock-btn');
  if ((await btn.getAttribute('data-action')) !== 'in' || !/Clock in/.test(await btn.textContent())) throw new Error('No Clock in button on the band.');
  // Only numbers above zero: every link shows a count.
  for (const t of await emp.$$eval('#today-due a b', (bs) => bs.map((b) => b.textContent))) if (!/^[1-9]/.test(t)) throw new Error(`A link with no number: ${t}`);
  await btn.click();
  await emp.waitForSelector('#today-clock[data-state=in]', { timeout: 15000 });
  await noErrorToast(emp, 'Clocking in from the home');
  const said = (await emp.textContent('#today-att')).trim();
  if (!/^In since \d{1,2}:\d{2} [AP]M/.test(said)) throw new Error(`After clocking in the band says "${said}".`);
  if ((await emp.getAttribute('#today-clock-btn', 'data-action')) !== 'out') throw new Error('No Clock out button after clocking in.');
  if (!/^You clocked in at \d{1,2}:\d{2} [AP]M\.$/.test((await emp.textContent('#toast')).trim())) throw new Error(`Message: ${await emp.textContent('#toast')}`);
  // The focus stays on the band's button (0.87, QA HU-02: it fell to the top of the page).
  if (!(await emp.evaluate(() => document.activeElement?.id === 'today-clock-btn'))) throw new Error(`After clocking in the focus is on ${await emp.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))}.`);
  // Clock out asks first (QA HU-04); Cancel leaves the day as it is.
  await emp.click('#today-clock-btn');
  await emp.waitForSelector('.modal', { timeout: 5000 });
  if (!/You can clock in only once a day/.test(await emp.textContent('.modal'))) throw new Error('Clock out did not ask first.');
  await emp.keyboard.press('Escape');
  await emp.waitForSelector('.modal', { state: 'detached', timeout: 5000 });
  await emp.waitForTimeout(500);
  if ((await emp.getAttribute('#today-clock', 'data-state')) !== 'in') throw new Error('Cancelling Clock out clocked out.');
  // Recorded with the location the browser gave, as from My Home.
  const rec = (await admin('GET', `/api/time-entries?employeeId=${empId}`)).find((e) => e.timeIn && !e.timeOut);
  if (!rec) throw new Error('No open attendance record after clocking in.');
  if (rec.clockInLocation && rec.clockInLocation.status !== 'ok') throw new Error(`Location not recorded: ${rec.clockInLocation.status}`);
  await go(emp, '/me');
  if (!(await emp.locator('.clock-status').textContent()).includes('Working')) throw new Error('My Home does not show the clock-in.');
  if (!(await emp.isDisabled('#btn-in')) || (await emp.isDisabled('#btn-out'))) throw new Error('My Home buttons do not match the clock-in.');
});

// Chat (0.77): two people on their Chat pages; one sends a message and a picture, the other sees
// them (the chat button's count first), opens the picture and reacts; the first sees the reaction
// arrive by itself (the waiting request), without reloading.
// Chat on a phone (0.80.1): the conversation list fits the screen and New chat can be tapped
// (it was 646 px wide on a 390 px phone, with New chat off-screen).
await journey('Chat on a phone: New chat is on screen and opens', async (pages) => {
  const p = await signIn('employee.demo', DEMO_PW, PHONE);
  pages.push(p);
  await p.goto(`${BASE}/chat/`);
  await p.waitForSelector('#ch-new');
  const box = await p.evaluate(() => { const r = document.querySelector('#ch-new').getBoundingClientRect(); const side = document.querySelector('.chat-side').getBoundingClientRect(); return { right: r.right, side: side.width, vw: innerWidth }; });
  if (box.right > box.vw || box.side > box.vw) throw new Error(`New chat ends at ${Math.round(box.right)} px and the list is ${Math.round(box.side)} px wide on a ${box.vw} px screen.`);
  await p.tap('#ch-new');
  await p.waitForSelector('.modal #cn-q', { timeout: 5000 });
});

await journey('Chat: two people, a file and a reaction', async (pages) => {
  const juan = await signIn('employee.demo');
  pages.push(juan);
  await juan.goto(`${BASE}/chat/`);
  await juan.waitForSelector('#ch-new');
  await juan.click('#ch-new');
  await juan.fill('.modal #cn-q', 'Andrea');
  await juan.waitForSelector('.modal [data-to]:has-text("Andrea Villanueva")');
  await juan.click('.modal [data-to]:has-text("Andrea Villanueva")');
  await juan.waitForSelector('#ch-text');
  await juan.fill('#ch-text', 'Journeys check: here is the photo.');
  await juan.setInputFiles('#ch-file', path.join(ROOT, 'scripts', 'fixtures', 'profile-sample.jpg'));
  await juan.waitForSelector('.chat-chip-file:not(.bad) small:not(:has-text("Sending"))', { timeout: 15000 });
  await noErrorToast(juan, 'Attaching the photo');
  await juan.press('#ch-text', 'Enter');
  await juan.waitForSelector('.chat-msg.mine .chat-pic img', { timeout: 10000 });
  await noErrorToast(juan, 'Sending the message');
  const andrea = await signIn('pm.demo');
  pages.push(andrea);
  await andrea.waitForSelector('#chat-btn .notif-count:not([hidden])', { timeout: 10000 });
  await andrea.goto(`${BASE}/chat/`);
  await andrea.click('.chat-row a:has-text("Juan Dela Cruz")');
  await andrea.waitForSelector('.chat-msg:not(.mine) .chat-pic img');
  if (!(await andrea.locator('.chat-msg:not(.mine) .chat-bubble:has-text("here is the photo")').count())) throw new Error('The message did not reach Andrea.');
  const shown = await andrea.$eval('.chat-msg:not(.mine) .chat-pic img', (img) => img.decode().then(() => img.naturalWidth).catch(() => 0));
  if (!(shown > 0)) throw new Error('The picture does not show for Andrea.');
  const file = await andrea.evaluate(async () => {
    const r = await fetch(document.querySelector('.chat-msg:not(.mine) .chat-pic').getAttribute('href'));
    return { ok: r.ok, type: r.headers.get('content-type'), disposition: r.headers.get('content-disposition'), csp: r.headers.get('content-security-policy') };
  });
  if (!file.ok || file.type !== 'image/jpeg' || !/^attachment/.test(file.disposition) || !/sandbox/.test(file.csp)) throw new Error(`The picture is not served as a download that never runs: ${JSON.stringify(file)}`);
  const msg = andrea.locator('.chat-msg:not(.mine)').last();
  await msg.hover();
  await msg.locator('[data-pick]').click();
  await andrea.click('.chat-react-menu [data-react="👍"]');
  await andrea.waitForSelector('.chat-msg:not(.mine) .chat-react.mine');
  await noErrorToast(andrea, 'Reacting');
  // Juan's page shows the reaction by itself.
  await juan.waitForSelector('.chat-msg.mine .chat-react:has-text("1")', { timeout: 15000 });
});

await journey('Task link opened, files dropped on the task', async (pages) => {
  // The task's link (/t/KEY-n) after signing in, then files dropped on its Files card (0.52, 0.53).
  const pm = await signIn('pm.demo', 'demo1234');
  pages.push(pm);
  await pm.goto(`${BASE}/t/lea-8`);
  await pm.waitForSelector('#files-card.pm-dropzone', { timeout: 10000 });
  if ((await pm.textContent('.pm-task-key')).trim() !== 'LEA-8') throw new Error('The link /t/lea-8 did not open task LEA-8.');
  const before = await pm.locator('#files .pm-files li').count();
  const dt = await pm.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(['%PDF-1.4\n% acceptance\n'], 'Acceptance.pdf', { type: 'application/pdf' }));
    d.items.add(new File(['MZ program'], 'Setup.exe', { type: 'application/x-msdownload' }));
    return d;
  });
  await pm.dispatchEvent('#files-card', 'dragenter', { dataTransfer: dt });
  if (!(await pm.locator('#files-card.pm-drop-over').count())) throw new Error('The Files card does not show it takes the drop.');
  await pm.dispatchEvent('#files-card', 'drop', { dataTransfer: dt });
  await pm.waitForFunction((n) => document.querySelectorAll('#files .pm-files li').length === n + 1, before, { timeout: 8000 });
  const toastText = await pm.textContent('#toast');
  if (!/1 file added\. Not added: Setup\.exe/.test(toastText)) throw new Error(`Unexpected message after the drop: ${toastText}`);
  // Clean up: remove the file again.
  pm.once('dialog', (d) => d.accept());
  await pm.click('#files [data-del-file]');
  await pm.click('.modal footer .btn.primary, .modal footer .btn.danger').catch(() => {});
  await pm.waitForTimeout(600);
});

// ----- CUSTOM APP (0.72, Tier 1): the event night in a browser -----
// A live "Journey Gala" (a 5 x 5 room of 10, 250 chairs) next to the demo event, with three staff:
// eventlead.demo (its Super Administrator), event.demo (tables 3 to 5) and a new Maria (tables 6 to 8).
const EV_PW = 'Journeys-Staff-2026';
const evNow = Date.now();
await admin('POST', '/api/users', { name: 'Maria Reyes', username: 'maria.staff', role: 'eventstaff', password: EV_PW, mustChangePassword: false });
const lead = apiAs();
await lead.login('eventlead.demo');
const staffA = apiAs();
await staffA.login('event.demo');
const idOfUser = async (u) => (await admin('GET', '/api/users')).find((x) => x.username === u).id;
const [leadId, aId, mariaId] = [await idOfUser('eventlead.demo'), await idOfUser('event.demo'), await idOfUser('maria.staff')];
const csvRow = (r) => r.map((c) => (/[",]/.test(c) ? `"${c}"` : c)).join(',');
async function journeyEvent(name, rows, { live = true, opensInMs = -3600000, ack = true, open = true } = {}) {
  const ev = await admin('POST', '/api/customapp/events', { name, date: new Date(evNow).toISOString().slice(0, 10), superAdminUserId: leadId, industries: [{ name: 'Banking', related: ['Insurance'] }, { name: 'Insurance' }, { name: 'Retail' }, { name: 'Technology' }] });
  const base = `/api/customapp/events/${ev.id}`;
  let e = await lead('GET', base);
  e = await lead('PATCH', base, { rev: e.rev, staff: [{ userId: aId }, { userId: mariaId }], status: live ? 'live' : 'draft', window: { opensAt: new Date(evNow + opensInMs).toISOString(), closesAt: new Date(evNow + 6 * 3600000).toISOString() } });
  for (const t of e.tables) {
    const classification = t.number <= 2 ? 'preferred' : t.number === 25 ? 'employee' : 'regular';
    const ownerUserId = t.number >= 3 && t.number <= 5 ? aId : t.number >= 6 && t.number <= 8 ? mariaId : null;
    if (classification !== 'regular' || ownerUserId) await lead('POST', `${base}/commands`, { type: 'table.update', tableId: t.id, classification, ownerUserId });
  }
  if (rows.length) {
    const pv = await lead('POST', `${base}/import`, { format: 'csv', data: ['Ref,First name,Surname,Company,Industry,Email,Mobile,Classification,Personnel', ...rows.map(csvRow)].join('\n') });
    await lead('POST', `${base}/import/${pv.jobId}/apply`, {});
  }
  if (ack) await lead('POST', `${base}/commands`, { type: 'importAck' });
  if (open) await lead('POST', `${base}/commands`, { type: 'setFlag', flag: 'registrationOpen', value: true });
  const full = await lead('GET', base);
  const guests = (await lead('GET', `${base}/guests?limit=300`)).guests;
  const g = (ref) => guests.find((x) => x.externalKey === ref || x.ref === ref);
  const t = (n) => full.tables.find((x) => x.number === n);
  const cmd = (who, body) => who('POST', `${base}/commands`, body);
  return { id: ev.id, code: full.code, base, g, t, cmd };
}
const rows = [
  ['G1', 'Ana', 'Dela Cruz', 'Northbay Bank', 'Banking', 'g1@example.com', '0917 111 4417', 'regular', 'event.demo'],
  ['G2', 'Juan', 'Reyes', 'Palengke', 'Retail', 'g2@example.com', '0917 111 5501', 'regular', 'event.demo'],
  ['G3', 'Liza', 'Ocampo', 'Palengke', 'Retail', 'g3@example.com', '0917 111 5502', 'regular', 'event.demo'],
  ['G4', 'Paolo', 'Villareal', 'Bitwise', 'Technology', 'g4@example.com', '0917 111 5503', 'regular', 'event.demo'],
  ['W1', 'Wena', 'Uno', 'Palengke', 'Retail', 'w1@example.com', '0917 222 0001', 'regular', 'event.demo'],
  ['W2', 'Wally', 'Dos', 'Palengke', 'Retail', 'w2@example.com', '0917 222 0002', 'regular', 'event.demo'],
  ['W3', 'Wilma', 'Tres', 'Harbor Life', 'Insurance', 'w3@example.com', '0917 222 0003', 'regular', ''],
  ['W4', 'Wendell', 'Cuatro', 'Isla Savings', 'Banking', 'w4@example.com', '0917 222 0004', 'regular', 'maria.staff'],
  ['W5', 'Winnie', 'Cinco', 'Isla Savings', 'Banking', 'w5@example.com', '0917 222 0005', 'regular', 'maria.staff'],
  ['P1', 'Pia', 'Santos', 'Northbay Bank', 'Banking', 'p1@example.com', '0917 333 0001', 'preferred', ''],
  ...Array.from({ length: 27 }, (_, i) => [`F${i + 1}`, `Filler${i + 1}`, `Fill${String.fromCharCode(65 + (i % 26))}${i}`, 'Northbay Bank', 'Banking', `f${i + 1}@example.com`, `0917 444 ${String(1000 + i)}`, 'regular', 'event.demo']),
];
const J = await journeyEvent('Journey Gala', rows);
await J.cmd(lead, { type: 'reserve', guestId: J.g('P1').id, tableId: J.t(1).id, seatNo: 3, reason: 'Preferred' });
const guestPhone = async () => {
  const ctxt = await browser.newContext(PHONE);
  const p = await ctxt.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(`page error: ${e.message}`));
  return p;
};
const GUEST_NEVER = /not found|invalid|already checked in|\b429\b|too many|locked|countdown/i;
async function typeVerify(p, surname, last4) {
  await p.waitForSelector('#surname');
  await p.fill('#surname', surname);
  await p.fill('#last4', last4);
  await p.waitForTimeout(1600); // a person takes longer than the minimum fill time
  await p.click('#go');
  await p.waitForFunction(() => !document.querySelector('#go'), null, { timeout: 8000 });
}
const textOf = (p, sel = 'body') => p.locator(sel).first().textContent();

await journey('Event guest page: closed, verify, pending, seated, referred, offline', async (pages) => {
  // Closed: a live event whose window opens in two hours.
  const later = await journeyEvent('Later Gala', [rows[0]], { opensInMs: 2 * 3600000 });
  const closed = await guestPhone();
  pages.push(closed);
  await closed.goto(`${BASE}/event/${later.code}`);
  await closed.waitForSelector('#box h1');
  if (!/^Registration opens at \d{1,2}:\d{2}\s?[AP]M\.$/.test((await textOf(closed, '#box h1')).trim())) throw new Error(`Closed: "${await textOf(closed, '#box h1')}"`);
  if (await closed.locator('#box input').count()) throw new Error('The closed page has inputs.');
  // Verify, then pending.
  const p = await guestPhone();
  pages.push(p);
  await p.goto(`${BASE}/event/${J.code}`);
  await p.waitForSelector('#last4');
  if ((await p.getAttribute('#last4', 'inputmode')) !== 'numeric' || (await p.getAttribute('#surname', 'placeholder')) !== 'e.g. Dela Cruz') throw new Error('The verify form is not as designed.');
  await typeVerify(p, 'dela cruz', '4417');
  if (!/You're checked in, Ana\./.test(await textOf(p, '#box'))) throw new Error(`Pending: ${await textOf(p, '#box')}`);
  if (!/^#s=[A-Za-z0-9_-]{43}$/.test(new URL(p.url()).hash)) throw new Error('The token is not in the fragment.');
  if (!(await p.evaluate((c) => localStorage.getItem(`ca-ev:${c}`), J.code))) throw new Error('No localStorage copy of the token.');
  if ((await p.getAttribute('#box', 'aria-live')) !== 'polite') throw new Error('The status region is not aria-live polite.');
  // Seated by staff: the page updates by itself, announces it and moves focus to the heading.
  await J.cmd(staffA, { type: 'assign', guestId: J.g('G1').id, tableId: J.t(3).id, seatNo: 2 });
  await p.waitForSelector('#table-no', { timeout: 9000 });
  if ((await textOf(p, '#table-no')).trim() !== 'Table 3' || /seat 2/i.test(await textOf(p, '#box'))) throw new Error(`Seated: ${await textOf(p, '#box')}`);
  if (parseFloat(await p.$eval('#table-no', (e) => getComputedStyle(e).fontSize)) < 56) throw new Error('The table number is under 56 px.');
  if (!(await p.evaluate(() => document.activeElement?.tagName === 'H1'))) throw new Error('Focus did not move to the result heading.');
  if (!/^Updated \d{1,2}:\d{2}\s?[AP]M$/.test((await textOf(p, '#updated')).trim())) throw new Error(`Status line: ${await textOf(p, '#updated')}`);
  // Reload: from the fragment; a new tab without it: from localStorage.
  await p.reload();
  await p.waitForSelector('#table-no', { timeout: 8000 });
  const tab = await p.context().newPage();
  tab.errors = [];
  pages.push(tab);
  await tab.goto(`${BASE}/event/${J.code}`);
  await tab.waitForSelector('#table-no', { timeout: 8000 });
  // Offline: the last status stays, and says it will update.
  await p.context().setOffline(true);
  await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await p.waitForFunction(() => /Will update when you reconnect/.test(document.getElementById('updated').textContent), null, { timeout: 8000 });
  if (!(await p.locator('#table-no').count())) throw new Error('Offline: the last status is gone.');
  await p.context().setOffline(false);
  // Referred: a wrong number gets a code, the same for every failure.
  const r = await guestPhone();
  pages.push(r);
  await r.goto(`${BASE}/event/${J.code}`);
  // Checked before sending (0.78.1): 3 digits stay on the form with a message, and nothing is sent.
  await r.waitForSelector('#last4');
  await r.fill('#surname', 'Reyes');
  await r.fill('#last4', '999');
  await r.click('#go');
  await r.waitForSelector('#vf-err:not([hidden])', { timeout: 4000 });
  if (!/last 4 digits/.test(await textOf(r, '#vf-err')) || !(await r.locator('#last4').count())) throw new Error(`Short number: ${await textOf(r, '#box')}`);
  // Use email instead keeps the surname and says what to type; then back to the mobile number.
  await r.click('#swap');
  await r.waitForSelector('#email');
  if ((await r.inputValue('#surname')) !== 'Reyes' || !/email address/.test(await textOf(r, '#vf-intro'))) throw new Error('Switching to email lost the surname or kept the mobile wording.');
  await r.click('#swap');
  await r.waitForSelector('#last4');
  await typeVerify(r, 'Reyes', '9999');
  if (!/^Please see the registration desk and show this code: R-\d{4}$/.test((await textOf(r, '#box h1')).trim())) throw new Error(`Referred: ${await textOf(r, '#box h1')}`);
  for (const x of [closed, p, tab, r]) if (GUEST_NEVER.test(await textOf(x))) throw new Error(`The guest page said: ${(await textOf(x)).match(GUEST_NEVER)[0]}`);
});

await journey('Event guest page: the QR presence key is sent without typing', async (pages) => {
  const on = await lead('POST', `${J.base}/qr-key`, { on: true });
  try {
    const typed = await guestPhone();
    pages.push(typed);
    await typed.goto(`${BASE}/event/${J.code}`);
    await typeVerify(typed, 'Villareal', '5503');
    if (!/registration desk/.test(await textOf(typed, '#box h1'))) throw new Error('Without the key the guest should be sent to the desk.');
    const scanned = await guestPhone();
    pages.push(scanned);
    await scanned.goto(`${BASE}/event/${J.code}#k=${on.key}`);
    await scanned.waitForSelector('#surname');
    if (new URL(scanned.url()).hash) throw new Error('The key stays in the address bar.');
    await typeVerify(scanned, 'Villareal', '5503');
    if (!/You're checked in/.test(await textOf(scanned, '#box'))) throw new Error(`With the key: ${await textOf(scanned, '#box')}`);
  } finally {
    await lead('POST', `${J.base}/qr-key`, { on: false });
  }
});

await journey('Event night, four devices', async (pages) => {
  const q = (p) => `${BASE}/#/customapp/queue?e=${J.id}`;
  // Staff phone A lands on My queue.
  const a = await signIn('event.demo', DEMO_PW, PHONE);
  pages.push(a);
  if (!/#\/customapp\/queue/.test(a.url())) throw new Error(`Event staff landed on ${a.url()}`);
  await a.goto(q());
  await a.waitForSelector('[data-bar] [data-age]');
  await a.waitForFunction(() => /Last updated/.test(document.querySelector('[data-bar]').textContent), null, { timeout: 6000 });
  for (const h of ['Waiting for table', 'Checked in and seated', 'Find guest']) if (!(await textOf(a, 'main')).includes(h)) throw new Error(`My queue has no "${h}" section.`);
  // Staff phone B (Maria): nobody waiting for her yet.
  const b = await signIn('maria.staff', EV_PW, PHONE);
  pages.push(b);
  await b.goto(q());
  await b.waitForSelector('[data-waiting]');
  await b.waitForFunction(() => /No one is waiting for you/.test(document.querySelector('[data-waiting]').textContent), null, { timeout: 6000 });
  const empty = (await textOf(b, '[data-waiting]')).trim();
  if (empty !== 'No one is waiting for you. Your tables: 6, 7, 8 (30 seats left).') throw new Error(`Empty queue: "${empty}"`);
  // The guest's phone checks in: A's queue shows the card, oldest first, with its class in words and a wait timer.
  const guest = await guestPhone();
  pages.push(guest);
  await guest.goto(`${BASE}/event/${J.code}`);
  await typeVerify(guest, 'Reyes', '5501');
  const g2 = J.g('G2').id;
  await a.waitForSelector(`.ca-qcard[data-guest="${g2}"]`, { timeout: 8000 });
  const cardText = await textOf(a, `.ca-qcard[data-guest="${g2}"]`);
  for (const s of ['Juan Reyes', 'Palengke', 'Retail', 'Regular', 'Waiting']) if (!cardText.includes(s)) throw new Error(`The card lacks "${s}": ${cardText}`);
  // The wait timer turns amber at 4 minutes and red at 8.
  const colour = await a.evaluate(async () => {
    const w = document.querySelector('.ca-wait');
    const out = [];
    for (const m of [5, 9]) {
      w.dataset.since = new Date(Date.now() - m * 60000).toISOString();
      await new Promise((r) => setTimeout(r, 5500));
      out.push(w.className);
    }
    return out;
  });
  if (!/amber/.test(colour[0]) || !/red/.test(colour[1])) throw new Error(`Wait timer classes: ${colour}`);
  // A opens the sheet: up to 3 recommendations with why, other eligible tables collapsed, not yours read only.
  await a.click(`.ca-qcard[data-guest="${g2}"]`);
  await a.waitForSelector('.ca-sheet [data-recs]');
  const recs = await a.locator('.ca-sheet [data-recs] > li').count();
  if (recs < 1 || recs > 3) throw new Error(`${recs} recommendations.`);
  if (!(await a.locator('.ca-sheet [data-recs] .ca-why').first().textContent()).match(/seats? left/)) throw new Error('A recommendation has no reason line.');
  if (await a.locator('.ca-sheet [data-other-eligible][open]').count()) throw new Error('Other eligible tables are not collapsed.');
  if (!(await a.locator('.ca-sheet [data-not-yours] .ca-table:disabled').count())) throw new Error('No read-only Not yours list.');
  // A chooses a table (the sheet now waits on Confirm)…
  await a.click('.ca-sheet [data-recs] .ca-table');
  await a.waitForSelector('.ca-sheet [data-confirm]');
  // The Super Administrator's desk moves the guest to Maria.
  const desk = await signIn('eventlead.demo');
  pages.push(desk);
  await desk.goto(`${BASE}/#/customapp/find?e=${J.id}`);
  await desk.fill('#ca-q', 'Juan Reyes');
  await desk.click(`[data-guest="${g2}"]`);
  await desk.waitForSelector('.ca-sheet [data-owner]');
  await desk.selectOption('.ca-sheet [data-owner]', mariaId);
  await desk.waitForTimeout(800);
  await noErrorToast(desk, 'Moving the guest to Maria');
  // A: greyed out with who has them now, then a refused write shows a recovery screen.
  await a.waitForSelector(`[data-moved="${g2}"]`, { timeout: 8000 });
  if (!/Moved to Maria Reyes's queue by the Super Administrator, \d{1,2}:\d{2}\s?[AP]M/.test(await textOf(a, `[data-moved="${g2}"]`))) throw new Error(`Moved: ${await textOf(a, `[data-moved="${g2}"]`)}`);
  await a.click('.ca-sheet [data-confirm]');
  await a.waitForSelector('.ca-sheet .ca-notice', { timeout: 5000 });
  if (!/no longer yours/.test(await textOf(a, '.ca-sheet .ca-notice'))) throw new Error(`Recovery: ${await textOf(a, '.ca-sheet .ca-notice')}`);
  await a.keyboard.press('Escape');
  // B (Maria) now has the guest and seats them in two taps: a table, then Confirm.
  await b.waitForSelector(`.ca-qcard[data-guest="${g2}"]`, { timeout: 8000 });
  await b.click(`.ca-qcard[data-guest="${g2}"]`);
  await b.click('.ca-sheet [data-recs] .ca-table');
  const confirm = (await textOf(b, '.ca-sheet [data-confirm]')).trim();
  if (!/^Seat at Table 6/.test(confirm)) throw new Error(`Confirm reads "${confirm}"`);
  await b.click('.ca-sheet [data-confirm]');
  await b.waitForTimeout(700);
  await noErrorToast(b, 'Seating at table 6');
  await guest.waitForSelector('#table-no', { timeout: 9000 });
  if ((await textOf(guest, '#table-no')).trim() !== 'Table 6') throw new Error('The guest phone does not show table 6.');
  // The cap at the desk: 8 different wrong numbers, then even the right one is referred; one tap clears it.
  const capped = await guestPhone();
  pages.push(capped);
  await capped.goto(`${BASE}/event/${J.code}`);
  for (let i = 0; i < 8; i++) {
    await typeVerify(capped, 'Ocampo', String(6000 + i));
    await capped.click('#again');
  }
  await typeVerify(capped, 'Ocampo', '5502');
  const code = (await textOf(capped, '#box .code')).trim();
  if (!/^R-\d{4}$/.test(code)) throw new Error(`No code: ${await textOf(capped, '#box')}`);
  await desk.keyboard.press('Escape');
  await desk.goto(`${BASE}/#/customapp/find?e=${J.id}`);
  await desk.fill('#ca-q', code);
  await desk.waitForSelector(`.ca-ref [data-clear-checkin]`, { timeout: 6000 });
  const ref = await textOf(desk, '.ca-ref');
  if (!/soft cap/.test(ref) || !/“Ocampo”/.test(ref) || !/••02/.test(ref)) throw new Error(`Referral: ${ref}`);
  if (!/Clear cap and check in/.test(ref)) throw new Error('No "Clear cap and check in".');
  await desk.click('.ca-ref [data-clear-checkin]');
  await desk.waitForTimeout(800);
  await noErrorToast(desk, 'Clear cap and check in');
  const g3 = (await lead('GET', `${J.base}/guests/${J.g('G3').id}`)).guest;
  if (g3.arrival.state !== 'checked_in') throw new Error('Clear cap and check in did not check the guest in.');
  // Polling pauses while hidden; after 15 s without answers the bar says Reconnecting….
  let asks = 0;
  b.on('request', (r) => r.url().includes('/changes') && asks++);
  await b.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  asks = 0;
  await b.waitForTimeout(4500);
  if (asks) throw new Error(`${asks} polls while the tab was hidden.`);
  await b.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await b.context().setOffline(true);
  await b.waitForFunction(() => document.querySelector('[data-bar]').classList.contains('stale') && /Reconnecting…/.test(document.querySelector('[data-bar]').textContent), null, { timeout: 20000 });
  await b.context().setOffline(false);
  await b.waitForFunction(() => !document.querySelector('[data-bar]').classList.contains('stale'), null, { timeout: 40000 });
});

await journey('Event sheet: two taps, meter, last seat, phone floor (Tier 0 screens)', async (pages) => {
  // Table 3: 6 seated and 2 reserved; table 4 full; table 5 one chair left.
  const fill = (n, from, count) => Array.from({ length: count }, (_, i) => ({ guest: J.g(`F${from + i}`), table: J.t(n), seat: i + 1 }));
  const plan = [...fill(3, 1, 8), ...fill(4, 9, 10), ...fill(5, 19, 9)];
  const t3 = (await lead('GET', `${J.base}/room`)).tables.find((t) => t.number === 3);
  const taken3 = new Set(t3.chairs.filter((c) => c.taken).map((c) => c.seatNo));
  let s3 = 1;
  for (const x of plan) {
    let seat = x.seat;
    if (x.table.number === 3) {
      while (taken3.has(s3)) s3++;
      seat = s3++;
    }
    await J.cmd(lead, { type: 'reserve', guestId: x.guest.id, tableId: x.table.id, seatNo: seat });
  }
  // G1 sits at table 3 already (seated): 5 more reserved guests check in → 6 seated, 2 reserved.
  for (let i = 1; i <= 5; i++) await J.cmd(lead, { type: 'checkIn', guestId: J.g(`F${i}`).id });
  // Table 3 now holds 9 (G1 + 8): release one reservation to leave 6 seated, 2 reserved, 2 free.
  await J.cmd(lead, { type: 'release', guestId: J.g('F8').id, reason: 'Journey set-up' });
  for (const w of ['W1', 'W2']) await J.cmd(lead, { type: 'checkIn', guestId: J.g(w).id });
  const a = await signIn('event.demo', DEMO_PW, PHONE);
  pages.push(a);
  const b = await signIn('eventlead.demo', DEMO_PW, PHONE);
  pages.push(b);
  const open = async (p, ref, name) => {
    await p.goto(`${BASE}/#/customapp/find?e=${J.id}`);
    await p.fill('#ca-q', name);
    await p.click(`[data-guest="${J.g(ref).id}"]`);
    await p.waitForSelector('.ca-sheet .ca-table');
  };
  await open(a, 'W1', 'Wena Uno');
  // The meter: filled for seated, a ring for reserved, and the same in words.
  const t3btn = a.locator(`.ca-sheet .ca-table[data-table="${J.t(3).id}"]`);
  if (!/6 seated · 2 reserved · 2 free/.test(await t3btn.textContent())) throw new Error(`Table 3 meter: ${await t3btn.textContent()}`);
  if ((await t3btn.locator('.ca-meter i.on').count()) !== 6 || (await t3btn.locator('.ca-meter i.res').count()) !== 2) throw new Error('Meter dots are not 6 filled and 2 rings.');
  await a.click('.ca-sheet [data-other-eligible] summary');
  const full = a.locator(`.ca-sheet .ca-table[data-table="${J.t(4).id}"]`);
  if (!(await full.isDisabled()) || !/Full/.test(await full.textContent())) throw new Error('The full table can be chosen.');
  // Two taps: a table (its first free chair already chosen), then Confirm.
  await a.click(`.ca-sheet .ca-table[data-table="${J.t(5).id}"]`);
  if ((await a.textContent('.ca-sheet .ca-chair.on'))?.trim() !== '10') throw new Error('The first free chair is not preselected.');
  if (!(await a.locator('.ca-sheet .ca-chair:disabled').count())) throw new Error('Taken chairs are not disabled.');
  if (!/^Seat at Table 5, seat 10$/.test((await textOf(a, '.ca-sheet [data-confirm]')).trim())) throw new Error(`Confirm: ${await textOf(a, '.ca-sheet [data-confirm]')}`);
  // The other phone goes for the same last chair.
  await open(b, 'W2', 'Wally Dos');
  await b.click(`.ca-sheet .ca-table[data-table="${J.t(5).id}"]`);
  await a.click('.ca-sheet [data-confirm]');
  await a.waitForTimeout(700);
  await noErrorToast(a, 'Seating the last chair');
  await b.click('.ca-sheet [data-confirm]');
  await b.waitForSelector('.ca-sheet .ca-notice', { timeout: 5000 });
  if (!/^Table 5 just filled\. Updated options:$/.test((await textOf(b, '.ca-sheet .ca-notice')).trim())) throw new Error(`409 screen: ${await textOf(b, '.ca-sheet .ca-notice')}`);
  if ((await textOf(b, '.ca-sheet .modal-title h2')).trim() !== 'Wally Dos') throw new Error('The guest is no longer selected after the refusal.');
  // The phone floor (U6): 390 px, inputs 16 px, targets 48 px, badges and meters in words, keyboard,
  // contrast in both themes, reduced motion.
  const floor = await b.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > 391) out.push(`page ${document.documentElement.scrollWidth}px wide`);
    for (const el of document.querySelectorAll('.ca-sheet input, .ca-sheet select, #ca-q')) if (parseFloat(getComputedStyle(el).fontSize) < 16) out.push(`input font ${getComputedStyle(el).fontSize}`);
    for (const el of document.querySelectorAll('.ca-sheet .ca-big, .ca-sheet .ca-table, .ca-sheet .ca-chair')) if (el.getBoundingClientRect().height > 0 && el.getBoundingClientRect().height < 47.5) out.push(`${el.className} ${el.getBoundingClientRect().height}px tall`);
    for (const el of document.querySelectorAll('.ca-sheet .badge')) if (!el.textContent.trim()) out.push('an empty badge');
    for (const el of document.querySelectorAll('.ca-sheet .ca-meter')) if (!/seated · \d+ reserved · \d+ free/.test(el.parentElement.textContent)) out.push('a meter without words');
    return out;
  });
  if (floor.length) throw new Error(floor.slice(0, 4).join('; '));
  const contrast = (p) => p.evaluate(() => {
    const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
    const lum = ([r, g, b]) => [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const bgOf = (el) => {
      for (let e = el; e; e = e.parentElement) {
        const c = rgb(getComputedStyle(e).backgroundColor);
        if (c.length && (c[3] === undefined || c[3] > 0.9)) return c;
      }
      return [255, 255, 255];
    };
    const bad = [];
    for (const el of document.querySelectorAll('.ca-sheet .ca-tno, .ca-sheet .ca-count, .ca-sheet .badge, .ca-sheet .ca-notice, .ca-sheet h3, .ca-sheet .ca-why')) {
      const c = rgb(getComputedStyle(el).color);
      if (c[3] !== undefined && c[3] < 1) continue;
      const [l1, l2] = [lum(c), lum(bgOf(el))].sort((x, y) => y - x);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      if (ratio < 4.5) bad.push(`${el.className || el.tagName} ${ratio.toFixed(2)}`);
    }
    return bad;
  });
  let low = await contrast(b);
  if (low.length) throw new Error(`Contrast (light): ${low.slice(0, 3).join(', ')}`);
  await b.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  low = await contrast(b);
  if (low.length) throw new Error(`Contrast (dark): ${low.slice(0, 3).join(', ')}`);
  await b.evaluate(() => delete document.documentElement.dataset.theme);
  // Keyboard: Find guest results open with Enter; reduced motion: the sheet does not animate.
  await b.keyboard.press('Escape');
  await b.emulateMedia({ reducedMotion: 'reduce' });
  await b.focus(`[data-guest="${J.g('W2').id}"]`);
  await b.keyboard.press('Enter');
  await b.waitForSelector('.ca-sheet');
  if ((await b.$eval('.ca-sheet', (e) => getComputedStyle(e).animationName)) !== 'none') throw new Error('The sheet animates with reduced motion on.');
});

await journey('Room model: states, legend, recommendations, keyboard and zoom, timing', async (pages) => {
  await J.cmd(lead, { type: 'checkIn', guestId: J.g('W3').id });
  const desk = await signIn('eventlead.demo');
  pages.push(desk);
  await desk.goto(`${BASE}/#/customapp/room?e=${J.id}`);
  await desk.waitForSelector('[data-plan] .ca-tbl');
  await desk.waitForTimeout(400);
  // Timing: 250 chairs drawn in under 300 ms.
  const ms = Number(await desk.getAttribute('[data-room]', 'data-render-ms'));
  if (!(ms < 300)) throw new Error(`The plan took ${ms} ms to draw.`);
  if ((await desk.locator('[data-plan] .ca-chair').count()) !== 250) throw new Error('Not 250 chairs.');
  // States by fill and shape, a legend, FULL tables, table types.
  const legend = await textOf(desk, '.ca-legend');
  for (const s of ['Open chair', 'Reserved, not arrived', 'Seated', 'Chosen chair', 'Preferred table', 'Employee table', 'Recommended']) if (!legend.includes(s)) throw new Error(`Legend lacks "${s}".`);
  if (!(await desk.locator('[data-plan] .ca-c-res[fill^="url(#ca-h-"]').count())) throw new Error('No hatched reserved chair.');
  if (!(await desk.locator('[data-plan] .ca-c-seat').count()) || !(await desk.locator('[data-plan] .ca-c-ini').count())) throw new Error('No solid seated chair with initials.');
  if (!(await desk.locator(`[data-plan] .ca-tbl.full[data-table="${J.t(4).id}"] .ca-t-count`).textContent()).includes('FULL')) throw new Error('Table 4 does not say FULL.');
  if (!(await desk.locator('[data-plan] .ca-tbl.ca-type-preferred').count()) || !(await desk.locator('[data-plan] .ca-tbl.ca-type-employee').count())) throw new Error('Table types are not drawn.');
  // A waiting guest: three ranked tables, ineligible ones dimmed.
  await desk.click(`[data-guest="${J.g('W3').id}"]`);
  await desk.waitForFunction(() => document.querySelectorAll('[data-plan] .ca-tbl.rec').length === 3, null, { timeout: 5000 });
  const ranks = await desk.$$eval('[data-plan] .ca-tbl.rec .ca-rank-t', (els) => els.map((e) => e.textContent).sort());
  if (ranks.join() !== '1,2,3') throw new Error(`Ranks: ${ranks}`);
  if (!(await desk.locator(`[data-plan] .ca-tbl.out[data-table="${J.t(1).id}"]`).count())) throw new Error('A preferred table is not dimmed for a regular guest.');
  // Zoom and pan after n8n's canvas, arrows between tables, Enter opens.
  await desk.focus('[data-plan]');
  await desk.keyboard.press('+');
  if (!(Number(await desk.getAttribute('[data-room]', 'data-scale')) > 1)) throw new Error('+ did not zoom in.');
  await desk.keyboard.press('-');
  await desk.keyboard.press('+');
  await desk.keyboard.press('1');
  if (Number(await desk.getAttribute('[data-room]', 'data-scale')) !== 1) throw new Error('1 did not fit the room.');
  await desk.click('[data-z="in"]');
  await desk.click('[data-z="fit"]');
  const box = await desk.locator('[data-plan]').boundingBox();
  await desk.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await desk.keyboard.down('Control');
  await desk.mouse.wheel(0, -300);
  await desk.keyboard.up('Control');
  if (!(Number(await desk.getAttribute('[data-room]', 'data-scale')) > 1)) throw new Error('Ctrl+scroll did not zoom.');
  await desk.focus('[data-plan]');
  await desk.keyboard.press('1');
  await desk.keyboard.press('ArrowDown');
  await desk.keyboard.press('ArrowDown');
  await desk.keyboard.press('ArrowLeft');
  await desk.keyboard.press('Enter');
  await desk.waitForSelector('.ca-dial');
  const opened = (await textOf(desk, '.ca-tview-head strong')).trim();
  if (opened !== 'Table 8') throw new Error(`Arrows then Enter opened ${opened}, not table 8 (from table 1: down twice, then one column away from the stage).`);
  if ((await desk.locator('.ca-dial .ca-dchair').count()) !== 10) throw new Error('The table does not show its ten chairs.');
});

// 0.86.1: a table seats up to 12 (10 before), even in an event made under the old limit with a room
// of 10 chairs a table: its 12 chairs are spaced around it on the room plan and on the phone's dial,
// none on top of another (chair 11 used to be drawn on chair 1).
await journey('Room model: a table of 12 in a room of 10, on the plan and on the phone dial', async (pages) => {
  const room = await lead('GET', `${J.base}/room`);
  const t = room.tables.find((x) => x.active !== false && x.capacity === 10 && !x.chairs.some((c) => c.taken) && x.number > 20);
  if (!t) throw new Error('No empty table of 10 to make 12.');
  await J.cmd(lead, { type: 'table.update', tableId: t.id, capacity: 12 });
  try {
    const desk = await signIn('eventlead.demo', DEMO_PW, PHONE);
    pages.push(desk);
    await desk.goto(`${BASE}/#/customapp/room?e=${J.id}`);
    const g = desk.locator(`[data-plan] [data-table="${t.id}"]`);
    await g.waitFor({ state: 'attached' });
    // The how-to never gives one size for every table (bug hunt: it said the first table's, 10).
    if (/Each table holds \d/.test(await textOf(desk))) throw new Error('The room plan says every table holds one number of chairs.');
    const pts = await g.locator('.ca-chair').evaluateAll((cs) => cs.map((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy')), Number(c.getAttribute('r'))]));
    if (pts.length !== 12) throw new Error(`The plan draws ${pts.length} chairs for a table of 12.`);
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const d = Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
      if (d < pts[i][2] * 2) throw new Error(`On the plan, chairs ${i + 1} and ${j + 1} overlap (${d.toFixed(1)} apart).`);
    }
    // A tap on the table (the plan opens a table on pointer up, wherever the table is panned to).
    const top = g.locator('.ca-t-top');
    for (const type of ['pointerdown', 'pointerup']) await top.dispatchEvent(type, { bubbles: true, clientX: 10, clientY: 10, pointerId: 1, isPrimary: true });
    await desk.waitForSelector('.ca-dial');
    const boxes = await desk.locator('.ca-dial .ca-dchair').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height, b.textContent.trim()]; }));
    if (boxes.length !== 12) throw new Error(`The dial shows ${boxes.length} chairs for a table of 12.`);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]];
      // Round buttons: apart when their centres are at least a diameter apart (boxes meet on diagonals).
      const d = Math.hypot(a[0] + a[2] / 2 - (b[0] + b[2] / 2), a[1] + a[3] / 2 - (b[1] + b[3] / 2));
      if (d < a[2] + 4) throw new Error(`On the phone dial, chairs ${a[4]} and ${b[4]} touch (${d.toFixed(1)} px between centres).`);
    }
    if (!(await textOf(desk, '.ca-dial-top')).includes('/12')) throw new Error('The dial does not count 12 chairs.');
  } finally {
    await J.cmd(lead, { type: 'table.update', tableId: t.id, capacity: 10 });
  }
});

await journey('Room model: phone, keyboard, two devices and a chair taken meanwhile', async (pages) => {
  for (const w of ['W4', 'W5']) await J.cmd(lead, { type: 'checkIn', guestId: J.g(w).id });
  const desk = await signIn('eventlead.demo');
  pages.push(desk);
  await desk.goto(`${BASE}/#/customapp/room?e=${J.id}`);
  await desk.waitForSelector('[data-plan] .ca-tbl');
  const m = await signIn('maria.staff', EV_PW, PHONE);
  pages.push(m);
  await m.goto(`${BASE}/#/customapp/room?e=${J.id}`);
  await m.waitForSelector(`[data-guest="${J.g('W4').id}"]`, { timeout: 8000 });
  // Other people's tables: dimmed and Not yours.
  if (!(await m.locator(`[data-plan] .ca-tbl.out[data-table="${J.t(3).id}"] .ca-t-lock`).count())) throw new Error('Table 3 is not marked Not yours for Maria.');
  await m.click(`[data-guest="${J.g('W4').id}"]`);
  await m.waitForSelector('[data-rec]');
  await m.click('[data-rec] >> nth=0');
  await m.waitForSelector('.ca-dial');
  const chairs = await m.$$eval('.ca-dial .ca-dchair', (els) => els.map((e) => [e.getBoundingClientRect().width, e.getBoundingClientRect().height, e.getAttribute('aria-label')]));
  if (chairs.length !== 10 || chairs.some(([w, h]) => w < 47.5 || h < 47.5)) throw new Error(`Chair buttons: ${JSON.stringify(chairs.slice(0, 2))}`);
  if (!chairs.some(([, , l]) => /^Chair \d+: Juan Reyes, Palengke/.test(l))) throw new Error('A taken chair is not labelled with who sits there.');
  // Keyboard: focus an open chair, Enter, then Seat here.
  const open = await m.$eval('.ca-dial .ca-dchair:not(.seated):not(.reserved)', (e) => e.dataset.dchair);
  const tableName = (await textOf(m, '.ca-tview-head strong')).trim();
  await m.focus(`.ca-dial [data-dchair="${open}"]`);
  await m.keyboard.press('Enter');
  await m.waitForSelector('[data-act="seat"]');
  await m.focus('[data-act="seat"]');
  await m.keyboard.press('Enter');
  await m.waitForTimeout(900);
  await noErrorToast(m, 'Seating from the room plan');
  const tid = J.t(Number(tableName.replace('Table ', ''))).id;
  // The desk's plan shows it within one poll.
  await desk.waitForFunction(([t, n]) => {
    const g = document.querySelector(`[data-plan] [data-table="${t}"]`);
    return g && [...g.querySelectorAll('.ca-hit')].some((h) => h.dataset.chair === `${t}:${n}` && h.previousElementSibling?.classList.contains('ca-c-ini'));
  }, [tid, open], { timeout: 6000 });
  // A chair taken on another device while it was chosen here: the plan redraws and says so.
  await m.click(`[data-guest="${J.g('W5').id}"]`);
  await m.waitForSelector('[data-rec]');
  await m.click(`[data-rec="${tid}"]`).catch(() => m.click('[data-rec] >> nth=0'));
  const t2 = (await textOf(m, '.ca-tview-head strong')).trim();
  const tid2 = J.t(Number(t2.replace('Table ', ''))).id;
  const free = await m.$eval('.ca-dial .ca-dchair:not(.seated):not(.reserved)', (e) => e.dataset.dchair);
  await m.click(`.ca-dial [data-dchair="${free}"]`);
  await J.cmd(lead, { type: 'assign', guestId: J.g('W3').id, tableId: tid2, seatNo: Number(free) });
  await m.click('[data-act="seat"]');
  await m.waitForSelector('.ca-notice', { timeout: 5000 });
  if (!new RegExp(`Chair ${free} at table \\d+ was just taken`).test(await textOf(m, '[data-detail] .ca-notice'))) throw new Error(`409 on the plan: ${await textOf(m, '[data-detail] .ca-notice')}`);
  if (await m.evaluate(() => document.documentElement.scrollWidth) > 391) throw new Error('The room plan is wider than the phone.');
});

await journey('Room model: drag a name onto a table, seated at its next open chair (0.85.1)', async (pages) => {
  const D = await journeyEvent('Drop Gala', [
    ['D1', 'Dina', 'Uno', 'Isla Savings', 'Banking', 'd1@example.com', '0917 555 0001', 'regular', 'maria.staff'],
    ['D3', 'Dara', 'Tres', 'Harbor Life', 'Insurance', 'd3@example.com', '0917 555 0003', 'regular', ''],
    ['D4', 'Dante', 'Cuatro', 'Harbor Life', 'Insurance', 'd4@example.com', '0917 555 0004', 'regular', ''],
    ['D5', 'Delia', 'Cinco', 'Harbor Life', 'Insurance', 'd5@example.com', '0917 555 0005', 'regular', ''],
    ['D6', 'Dado', 'Seis', 'Harbor Life', 'Insurance', 'd6@example.com', '0917 555 0006', 'regular', ''],
  ]);
  // Table 10: chair 1 reserved, chair 2 seated. Table 11 holds one chair and it is taken.
  for (const r of ['D1', 'D3', 'D5', 'D6']) await D.cmd(lead, { type: 'checkIn', guestId: D.g(r).id });
  await D.cmd(lead, { type: 'reserve', guestId: D.g('D4').id, tableId: D.t(10).id, seatNo: 1, reason: 'Held' });
  await D.cmd(lead, { type: 'assign', guestId: D.g('D5').id, tableId: D.t(10).id, seatNo: 2 });
  await D.cmd(lead, { type: 'assign', guestId: D.g('D6').id, tableId: D.t(11).id, seatNo: 1 });
  await D.cmd(lead, { type: 'table.update', tableId: D.t(11).id, capacity: 1 });
  const desk = await signIn('eventlead.demo');
  pages.push(desk);
  await desk.goto(`${BASE}/#/customapp/room?e=${D.id}`);
  await desk.waitForSelector(`[data-guest="${D.g('D3').id}"][draggable="true"]`);
  if (!/Drag a name onto a table/.test(await textOf(desk, '.ca-drag-hint'))) throw new Error('The waiting list does not say names can be dragged.');
  const drag = async (p, gid, tid) => {
    const dt = await p.evaluateHandle(() => new DataTransfer());
    await p.dispatchEvent(`[data-guest="${gid}"]`, 'dragstart', { dataTransfer: dt });
    await p.waitForFunction(() => document.querySelectorAll('[data-plan] .ca-tbl.rec').length > 0, null, { timeout: 5000 });
    await p.dispatchEvent(`[data-plan] [data-table="${tid}"] .ca-t-top`, 'dragover', { dataTransfer: dt });
    if (!(await p.locator(`[data-plan] .ca-tbl.drop[data-table="${tid}"]`).count())) throw new Error('The table under the name is not marked as the drop target.');
    await p.dispatchEvent(`[data-plan] [data-table="${tid}"] .ca-t-top`, 'drop', { dataTransfer: dt });
    await p.dispatchEvent(`[data-guest="${gid}"]`, 'dragend', { dataTransfer: dt }).catch(() => {});
  };
  // A regular guest dropped on a preferred table: said before anything is sent.
  await drag(desk, D.g('D3').id, D.t(1).id);
  await desk.waitForSelector('[data-detail] .ca-notice');
  if (!/Dara Tres cannot sit at table 1: it is a preferred table/.test(await textOf(desk, '[data-detail] .ca-notice'))) throw new Error(`Ineligible drop: ${await textOf(desk, '[data-detail] .ca-notice')}`);
  // A full table.
  await drag(desk, D.g('D3').id, D.t(11).id);
  await desk.waitForFunction(() => /Table 11 is full\./.test(document.querySelector('[data-detail] .ca-notice')?.textContent || ''), null, { timeout: 5000 });
  if ((await lead('GET', `${D.base}/guests?limit=50`)).guests.find((g) => g.ref === D.g('D3').ref)?.seat) throw new Error('A refused drop seated the guest.');
  // Table 10: chair 1 is reserved and chair 2 taken, so the drop takes chair 3 (a real mouse drag).
  await desk.locator(`[data-guest="${D.g('D3').id}"]`).dragTo(desk.locator(`[data-plan] [data-table="${D.t(10).id}"]`));
  await desk.waitForFunction(() => /Dara Tres: table 10, chair 3\./.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 6000 });
  await noErrorToast(desk, 'Dropping a name on a table');
  const seat = (await lead('GET', `${D.base}/guests?limit=50`)).guests.find((g) => g.ref === D.g('D3').ref).seat;
  if (seat?.tableId !== D.t(10).id || seat?.seatNo !== 3) throw new Error(`Seated at ${JSON.stringify(seat)}, not table 10 chair 3.`);
  if (await desk.locator(`[data-guest="${D.g('D3').id}"]`).count()) throw new Error('The seated guest is still waiting.');
  // Staff: only onto their own tables. Maria's guest on table 3 (another staff member's) is refused; on table 6 (hers) it takes chair 1.
  const m = await signIn('maria.staff', EV_PW);
  pages.push(m);
  await m.goto(`${BASE}/#/customapp/room?e=${D.id}`);
  await m.waitForSelector(`[data-guest="${D.g('D1').id}"]`, { timeout: 8000 });
  await drag(m, D.g('D1').id, D.t(3).id);
  await m.waitForSelector('[data-detail] .ca-notice');
  if (!/Table 3 is .+'s\. Ask them, or the Super Administrator, to seat Dina Uno\./.test(await textOf(m, '[data-detail] .ca-notice'))) throw new Error(`Not-yours drop: ${await textOf(m, '[data-detail] .ca-notice')}`);
  await drag(m, D.g('D1').id, D.t(6).id);
  await m.waitForFunction(() => /Dina Uno: table 6, chair 1\./.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 6000 });
  if ((await lead('GET', `${D.base}/invariants`)).violations.length) throw new Error('Invariants broken after the drops.');
});

await journey('Import check blocks Open registration', async (pages) => {
  // Three issues: two guests the guest page cannot tell apart, one with no contact, one unknown industry.
  const C = await journeyEvent('Check Gala', [
    ['C1', 'Rosa', 'Lopez', 'Acme', 'Banking', '', '0917 555 1234', 'regular', ''],
    ['C2', 'Ramon', 'Lopez', 'Acme', 'Banking', '', '0918 555 1234', 'regular', ''],
    ['C3', 'Nina', 'Nocontact', 'Acme', 'Banking', '', '', 'regular', ''],
    ['C4', 'Ivan', 'Elsewhere', 'Acme', 'Shipping', 'c4@example.com', '0917 555 9999', 'regular', ''],
  ], { ack: false, open: false });
  const p = await signIn('eventlead.demo');
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/setup?e=${C.id}`);
  await p.waitForSelector('#ca-issues');
  const issues = await textOf(p, '#ca-issues');
  for (const s of ['3 issues to resolve', 'Same surname and last 4 digits (1)', 'No mobile and no email (1)', 'Industry not in the event\'s list (1)']) if (!issues.includes(s)) throw new Error(`Import check lacks "${s}": ${issues.slice(0, 200)}`);
  if (!(await p.locator('#ca-issues [data-fix="email"]').count()) || !(await p.locator('#ca-issues [data-fix="desk"]').count())) throw new Error('No fix actions.');
  await p.goto(`${BASE}/#/customapp/control?e=${C.id}`);
  await p.waitForSelector('[data-flag="registrationOpen"]');
  if (!(await p.isDisabled('[data-flag="registrationOpen"]')) || !/3 issues to resolve/.test(await textOf(p, '.ca-flags'))) throw new Error('Self check-in is not blocked by the import check.');
  // Fix one (desk only), then acknowledge the rest.
  await p.goto(`${BASE}/#/customapp/setup?e=${C.id}`);
  await p.click(`#ca-issues [data-fix="desk"][data-g="${C.g('C3').id}"]`);
  await p.waitForFunction(() => /2 issues to resolve/.test(document.querySelector('#ca-issues').textContent), null, { timeout: 5000 });
  await p.click('#ca-ack');
  await p.click('.modal button[type=submit]');
  await p.waitForTimeout(800);
  await p.goto(`${BASE}/#/customapp/control?e=${C.id}`);
  await p.waitForSelector('[data-flag="registrationOpen"]');
  if (await p.isDisabled('[data-flag="registrationOpen"]')) throw new Error('Self check-in stays blocked after the acknowledgement.');
});

// Delete an event (0.84.4): not for the event's Super Administrator (an Event staff account); an
// administrator sees it greyed while the event is live, then deletes it with its name typed.
await journey('Delete an event: not for event staff, greyed while live, name typed, gone from Events', async (pages) => {
  const D = await journeyEvent('Delete Me Gala', [['X1', 'Xena', 'Delete', 'Acme', 'Banking', 'x1@example.com', '0917 777 0001', 'regular', '']]);
  const p = await signIn('eventlead.demo');
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/setup?e=${D.id}`);
  await p.waitForSelector('#ca-issues');
  if (await p.locator('#ca-delete').count()) throw new Error('The event\'s Super Administrator (event staff) is offered Delete event.');
  const a = await signIn(ADMIN.username, ADMIN.password);
  pages.push(a);
  await a.goto(`${BASE}/#/customapp/setup?e=${D.id}`);
  await a.waitForSelector('#ca-delete');
  if (!(await a.isDisabled('#ca-delete-btn')) || !/This event is live: close it first/.test(await textOf(a, '#ca-delete'))) throw new Error('Delete event is not greyed while the event is live.');
  const e = await lead('GET', D.base);
  await lead('PATCH', D.base, { rev: e.rev, status: 'closed' });
  await a.reload();
  await a.waitForSelector('#ca-delete-btn:not([disabled])');
  await a.click('#ca-delete-btn');
  await a.fill('#ca-delete-name', 'Delete Me');
  await a.click('.modal button[type=submit]');
  await a.waitForSelector('.modal .form-error:not([hidden])');
  if (!/exactly as it is shown/.test(await textOf(a, '.modal .form-error'))) throw new Error('A wrong name is not refused in the dialog.');
  await a.fill('#ca-delete-name', 'Delete Me Gala');
  await a.click('.modal button[type=submit]');
  await a.waitForFunction(() => location.hash === '#/customapp', null, { timeout: 5000 });
  const list = await admin('GET', '/api/customapp/events');
  if (list.events.some((x) => x.id === D.id)) throw new Error('The event is still listed after Delete.');
  if ((await admin('GET', D.base).catch((err) => err))?.id) throw new Error('The event still opens after Delete.');
});

// Find guest scrolls (0.84.6): every guest can be reached; more load as the list is scrolled.
await journey('Find guest: a long list scrolls in its box and loads to the last guest', async (pages) => {
  const many = Array.from({ length: 130 }, (_, i) => [`L${i + 1}`, `Guest${i + 1}`, `Long${String(i + 1).padStart(3, '0')}`, 'Acme', 'Banking', '', `0917 800 ${String(1000 + i)}`, 'regular', '']);
  const L = await journeyEvent('Long List Gala', many);
  const p = await signIn('eventlead.demo');
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/find?e=${L.id}`);
  await p.waitForFunction(() => /Showing 100 of 130 guests/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 8000 });
  const box = await p.$eval('#ca-results', (b) => ({ scroll: b.scrollHeight > b.clientHeight, overflow: getComputedStyle(b).overflowY }));
  if (!box.scroll || box.overflow !== 'auto') throw new Error(`The list does not scroll in its box: ${JSON.stringify(box)}`);
  await p.$eval('#ca-results', (b) => { b.scrollTop = b.scrollHeight; });
  await p.waitForFunction(() => /All 130 guests shown/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 8000 });
  if ((await p.locator('#ca-results [data-guest]').count()) !== 130) throw new Error('Not every guest is in the list.');
  if (!(await p.locator('#ca-results [data-guest]', { hasText: 'Long130' }).count())) throw new Error('The last guest is not reachable.');
});

// Add, edit and remove a guest on Find guest (0.84.5): the Super Administrator only.
await journey('Find guest: the Super Administrator adds a guest, edits their details and removes them; staff see none of it', async (pages) => {
  const F = await journeyEvent('Edit Gala', [['E1', 'Elena', 'Edits', 'Acme', 'Banking', 'e1@example.com', '0917 777 1001', 'regular', 'event.demo']]);
  const s = await signIn('event.demo');
  pages.push(s);
  await s.goto(`${BASE}/#/customapp/find?e=${F.id}`);
  await s.waitForSelector('[data-walkin]');
  if (await s.locator('[data-add-guest], [data-select-mode]').count()) throw new Error('Staff are offered Add guest or Select.');
  await s.fill('#ca-q', 'Edits');
  await s.locator('#ca-results [data-guest]').first().click();
  await s.waitForSelector('.ca-sheet [data-checkin], .ca-sheet .ca-step');
  if (await s.locator('.ca-sheet [data-edit-guest], .ca-sheet [data-remove-guest]').count()) throw new Error('Staff are offered Edit details or Remove.');
  const p = await signIn('eventlead.demo');
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/find?e=${F.id}`);
  await p.click('[data-add-guest]');
  await p.fill('.modal [name=first]', 'Nico');
  await p.fill('.modal [name=last]', 'Nuevo');
  await p.fill('.modal [name=company]', 'Bitwise');
  await p.selectOption('.modal [name=classification]', 'preferred');
  await p.click('.modal button[type=submit]');
  await p.waitForSelector('.ca-sheet [data-edit-guest]');
  if ((await textOf(p, '.ca-sheet .modal-title h2')).trim() !== 'Nico Nuevo') throw new Error('The added guest\'s sheet did not open.');
  await p.click('.ca-sheet [data-edit-guest]');
  await p.fill('.modal-backdrop:last-child [name=company]', 'Bitwise Labs');
  await p.click('.modal-backdrop:last-child button[type=submit]');
  await p.waitForFunction(() => /Bitwise Labs/.test(document.querySelector('.ca-sheet .ca-who')?.textContent || ''), null, { timeout: 5000 });
  await p.click('.ca-sheet [data-remove-guest]');
  await p.click('.modal-backdrop:last-child button.danger, .modal-backdrop:last-child [data-confirm]');
  await p.waitForFunction(() => !document.querySelector('.ca-sheet'), null, { timeout: 5000 });
  const left = (await lead('GET', `${F.base}/guests?q=Nuevo`)).guests;
  if (left.length) throw new Error('The removed guest is still on the list.');
});

// Export the guest list (0.86): Excel and CSV at the foot of Find guest, the whole list whatever the
// search shows; the Super Administrator only.
await journey('Find guest: the Super Administrator exports the whole guest list to Excel and CSV; staff see neither', async (pages) => {
  const X = await journeyEvent('Export Gala', [['X1', 'Xena', 'Export', 'Acme', 'Banking', 'x1@example.com', '0917 777 2001', 'regular', ''], ['X2', 'Yuri', 'Sheet', '=1+1', 'Banking', '', '', 'preferred', '']]);
  const s = await signIn('event.demo');
  pages.push(s);
  await s.goto(`${BASE}/#/customapp/find?e=${X.id}`);
  await s.waitForSelector('[data-walkin]');
  if (await s.locator('[data-export]').count()) throw new Error('Staff are offered the export.');
  // On a phone, scrolled to the end, the round Scan QR button leaves the last row under the list clear.
  await s.setViewportSize({ width: 390, height: 844 });
  await s.waitForSelector('.ca-scan-fab');
  await s.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await s.waitForTimeout(300);
  const covered = await s.evaluate(() => {
    const f = document.querySelector('.ca-scan-fab').getBoundingClientRect();
    return [...[...document.querySelectorAll('.ca-walkin-row')].at(-1).querySelectorAll('.btn, small')].some((b) => { const r = b.getBoundingClientRect(); return r.right > f.left && r.left < f.right && r.bottom > f.top && r.top < f.bottom; });
  });
  if (covered) throw new Error('On a phone the Scan QR button covers the last row under the list.');
  const p = await signIn('eventlead.demo');
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/find?e=${X.id}`);
  await p.waitForSelector('[data-export=xlsx]');
  await p.fill('#ca-q', 'Xena');
  const [xl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export=xlsx]')]);
  if (!/\.guests\.xlsx$/.test(xl.suggestedFilename())) throw new Error(`Excel file named ${xl.suggestedFilename()}`);
  const { readXlsxRows } = await import('../server/customapp/events/io.js');
  const rows = readXlsxRows(fs.readFileSync(await xl.path()));
  const names = rows.slice(1).map((r) => `${r[1]} ${r[2]} · ${r[4]}`).sort().join('; ');
  if (rows[0][0] !== 'Ref' || names !== 'Xena Export · Acme; Yuri Sheet · =1+1') throw new Error(`The Excel file holds: ${rows[0].slice(0, 3)} / ${names}`);
  const [cv] = await Promise.all([p.waitForEvent('download'), p.click('[data-export=csv]')]);
  const csv = fs.readFileSync(await cv.path(), 'utf8');
  if (!csv.startsWith('\ufeffRef,First name,Surname') || csv.trim().split('\r\n').length !== 3 || !csv.includes(`"'=1+1"`)) throw new Error(`The CSV file: ${csv.slice(0, 200)}`);
  // A refused download says why on screen; nothing is saved.
  await p.$eval('[data-export=xlsx]', (a) => a.setAttribute('href', '/api/customapp/events/no-such-event/export.xlsx?kind=guests'));
  let saved = false;
  p.once('download', () => (saved = true));
  await p.click('[data-export=xlsx]');
  await p.waitForSelector('#toast.show.error', { timeout: 5000 });
  await p.waitForTimeout(500);
  if (saved) throw new Error('A refused export was saved as a file.');
});

// Select, then remove (0.85.6): tick guests, or Select all (loading the rest of a long list), then
// Remove selected, one confirm for all of them.
await journey('Find guest: the Super Administrator selects guests (a tap, Select all on a search, Select all of a long list) and removes them at once', async (pages) => {
  const many = Array.from({ length: 130 }, (_, i) => [`S${i + 1}`, `Guest${i + 1}`, `Sel${String(i + 1).padStart(3, '0')}`, 'Acme', 'Banking', '', `0917 810 ${String(1000 + i)}`, 'regular', '']);
  const S = await journeyEvent('Select Gala', many);
  const p = await signIn('eventlead.demo');
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/find?e=${S.id}`);
  await p.waitForFunction(() => /Showing 100 of 130 guests/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 8000 });
  const bar = () => textOf(p, '[data-removebar]');
  await p.click('[data-select-mode]');
  await p.waitForFunction(() => document.querySelectorAll('#ca-results [data-rm]').length === 100, null, { timeout: 5000 });
  if (!/Select all 130/.test(await bar())) throw new Error(`The bar does not offer Select all 130: ${await bar()}`);
  if (!(await p.locator('[data-rm-go]').isDisabled())) throw new Error('Remove selected is offered with nobody ticked.');
  // A tap on a guest ticks them; their sheet does not open.
  await p.locator('#ca-results [data-guest]').first().click();
  await p.waitForFunction(() => /1 guest selected/.test(document.querySelector('[data-removebar]')?.textContent || ''), null, { timeout: 4000 });
  if (await p.locator('.ca-sheet').count()) throw new Error('A tap while selecting opened the guest sheet.');
  // A search, Select all, Remove selected: only the guests found.
  await p.fill('#ca-q', 'Sel12');
  await p.waitForFunction(() => /All 10 guests shown/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 5000 });
  if (!/Tick the guests/.test(await bar())) throw new Error(`A guest the search hides is still ticked: ${await bar()}`);
  await p.click('[data-rm-all]');
  await p.waitForFunction(() => /10 guests selected/.test(document.querySelector('[data-removebar]')?.textContent || ''), null, { timeout: 4000 });
  // A removal that fails (bug hunt 0.85.6): the error is shown and the ticks stay, to try again.
  await p.route('**/commands', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Not saved: try again.', code: 'not_saved' }) }), { times: 1 });
  await p.click('[data-rm-go]');
  await p.click('.modal-backdrop:last-child button.danger');
  await p.waitForFunction(() => /Not saved/.test(document.getElementById('toast')?.textContent || ''), null, { timeout: 4000 });
  await p.waitForFunction(() => /10 guests selected/.test(document.querySelector('[data-removebar]')?.textContent || '') && document.querySelectorAll('#ca-results [data-rm]:checked').length === 10, null, { timeout: 4000 });
  await p.click('[data-rm-go]');
  const ask = await textOf(p, '.modal-backdrop:last-child');
  if (!/Remove 10 guests from the guest list/.test(ask)) throw new Error(`The confirm does not say how many: ${ask}`);
  await p.click('.modal-backdrop:last-child button.danger');
  await p.waitForFunction(() => /No guest matches/.test(document.querySelector('#ca-results')?.textContent || ''), null, { timeout: 5000 });
  const left = (await lead('GET', `${S.base}/guests?limit=300`)).guests;
  if (left.length !== 120 || left.some((g) => /Sel12\d/.test(g.displayName || ''))) throw new Error(`Not the 10 found were removed: ${left.length} left.`);
  // Select all on the whole list loads the guests past the first 100.
  await p.fill('#ca-q', '');
  await p.waitForFunction(() => /Showing 100 of 120 guests/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 5000 });
  // Select all overtaken by a search typed while the rest of the list loads: it ticks nobody.
  await p.route((u) => u.pathname.endsWith('/guests') && u.searchParams.get('limit') === '120', async (r) => {
    await new Promise((ok) => setTimeout(ok, 1200));
    await r.continue().catch(() => {});
  }, { times: 1 });
  await p.click('[data-rm-all]');
  await p.fill('#ca-q', 'Sel00');
  await p.waitForFunction(() => /All 9 guests shown/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 5000 });
  await p.waitForTimeout(1500);
  if (!/Tick the guests/.test(await bar())) throw new Error(`Select all ticked guests of a search typed meanwhile: ${await bar()}`);
  await p.fill('#ca-q', '');
  await p.waitForFunction(() => /Showing 100 of 120 guests/.test(document.querySelector('#ca-count')?.textContent || ''), null, { timeout: 5000 });
  // From the keyboard: Select all, and the focus stays on its button.
  await p.focus('[data-rm-all]');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => /120 guests selected/.test(document.querySelector('[data-removebar]')?.textContent || '') && document.querySelectorAll('#ca-results [data-rm]:checked').length === 120, null, { timeout: 8000 });
  if (!(await p.evaluate(() => document.activeElement?.hasAttribute('data-rm-all')))) throw new Error('Select all lost the keyboard focus.');
  await p.click('[data-rm-all]');
  await p.waitForFunction(() => /Tick the guests/.test(document.querySelector('[data-removebar]')?.textContent || ''), null, { timeout: 4000 });
  await p.click('[data-rm-done]');
  await p.waitForFunction(() => !document.querySelector('#ca-results [data-rm]') && document.querySelector('[data-removebar]')?.hidden, null, { timeout: 4000 });
  if ((await lead('GET', `${S.base}/guests?limit=300`)).guests.length !== 120) throw new Error('Clear or Done removed someone.');
});

// ----- CUSTOM APP (0.73, Tier 2): groups, walk-ins and substitutes, email cut, Event control -----
const evRow = (ref, first, last, owner, extra = {}) => [ref, first, last, extra.company || 'Isla Savings', extra.industry || 'Banking', extra.email ?? `${ref.toLowerCase()}@example.com`, extra.mobile || `0917 66${String(ref.charCodeAt(0)).padStart(2, '0')} ${String(1000 + Number(ref.slice(1) || 0))}`, extra.cls || 'regular', owner];
const guestOf = async (E, ref) => (await lead('GET', `${E.base}/guests?limit=300`)).guests.find((x) => x.externalKey === ref || x.ref === ref);
// Choose a table on the room plan (scrolled to the middle of the screen, clear of the sticky bars).
async function pickTable(page, tableId) {
  const n = page.locator(`[data-plan] [data-table="${tableId}"] .ca-t-num`);
  await n.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await n.click();
  await page.waitForFunction((id) => document.querySelector(`[data-plan] [data-table="${id}"]`)?.classList.contains('sel'), tableId, { timeout: 4000 });
}

await journey('Event groups: Seat together, Split group, Send group to Super Administrator', async (pages) => {
  const G = await journeyEvent('Group Gala', [
    ...['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'].map((r, i) => evRow(r, `Ana${i}`, `Grupo${i}`, 'event.demo')),
    evRow('M1', 'Mara', 'Otro', 'maria.staff'),
  ]);
  for (const r of ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'M1']) await G.cmd(lead, { type: 'checkIn', guestId: G.g(r).id });
  // Event Demo Staff's tables: 3 and 4 hold 2, table 5 holds 10.
  for (const n of [3, 4]) await G.cmd(lead, { type: 'table.update', tableId: G.t(n).id, capacity: 2 });
  const p = await signIn('event.demo', DEMO_PW, PHONE);
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/queue?e=${G.id}`);
  await p.waitForSelector('[data-pick]');
  for (const r of ['A1', 'A2', 'A3']) await p.check(`[data-pick="${G.g(r).id}"]`);
  await p.waitForSelector('[data-groupbar]:not([hidden])');
  if (!/3 guests selected/.test(await textOf(p, '[data-groupbar]'))) throw new Error(`Group bar: ${await textOf(p, '[data-groupbar]')}`);
  await p.click('[data-seat-group]');
  await p.waitForSelector('.ca-group-body [data-gt]');
  // Only tables with room for all three: table 5 (3 and 4 hold 2).
  const offered = await p.$$eval('.ca-group-body [data-gt] .ca-tno', (els) => els.map((e) => e.textContent.trim()));
  if (offered.join() !== 'Table 5') throw new Error(`Offered for a group of 3: ${offered}`);
  if (!(await textOf(p, '.ca-group-body')).includes('Tables with 3 free chairs together')) throw new Error('The group sheet does not say why these tables.');
  await p.click('.ca-group-body [data-gt]');
  await p.click('[data-seat-together]');
  await p.waitForTimeout(900);
  await noErrorToast(p, 'Seat together');
  const seated = await Promise.all(['A1', 'A2', 'A3'].map((r) => guestOf(G, r)));
  if (!seated.every((g) => g.seat?.number === 5)) throw new Error(`Not seated together: ${JSON.stringify(seated.map((g) => g.seat))}`);
  // Now table 5 holds 4 (one free), 3 and 4 hold 2 each: a group of three cannot sit together.
  await G.cmd(lead, { type: 'table.update', tableId: G.t(5).id, capacity: 4 });
  await go(p, `/customapp/queue?e=${G.id}`);
  await p.waitForSelector(`[data-pick="${G.g('A4').id}"]`);
  for (const r of ['A4', 'A5', 'A6']) await p.check(`[data-pick="${G.g(r).id}"]`);
  await p.click('[data-seat-group]');
  await p.waitForSelector('[data-split]');
  if (await p.locator('.ca-group-body [data-gt]').count()) throw new Error('A table that cannot take all three was offered.');
  const splitText = await textOf(p, '.ca-split');
  if (!/Table 3: 2 guests · Table 4: 1 guest/.test(splitText)) throw new Error(`Split suggestion: ${splitText}`);
  await p.click('[data-split]');
  await p.waitForSelector('.modal-backdrop:last-child .modal');
  const confirm = await textOf(p, '.modal-backdrop:last-child .modal');
  if (!/Split group/.test(confirm) || !/will not all sit together/.test(confirm)) throw new Error(`Split confirm: ${confirm}`);
  await p.click('.modal-backdrop:last-child button[type=submit]');
  await p.waitForTimeout(1000);
  await noErrorToast(p, 'Split group');
  const split = await Promise.all(['A4', 'A5', 'A6'].map((r) => guestOf(G, r)));
  if (split.map((g) => g.seat?.number).join() !== '3,3,4') throw new Error(`Split: ${split.map((g) => g.seat?.number)}`);
  // A group with guests of two owners: only the Super Administrator seats it.
  await go(p, `/customapp/find?e=${G.id}&status=waiting`);
  await p.waitForSelector(`[data-pick="${G.g('M1').id}"]`);
  await p.check(`[data-pick="${G.g('A7').id}"]`);
  await p.check(`[data-pick="${G.g('M1').id}"]`);
  await p.click('[data-seat-group]');
  await p.waitForSelector('[data-send-super]');
  if (await p.locator('.ca-group-body [data-gt]').count()) throw new Error('A mixed-owner group was offered tables.');
  await p.click('[data-send-super]');
  await p.waitForTimeout(800);
  await noErrorToast(p, 'Send group to Super Administrator');
  const inbox = (await lead('GET', `${G.base}/exceptions`)).items;
  if (!inbox.some((i) => i.kind === 'group' && i.guestIds.length === 2)) throw new Error('The group is not in the Super Administrator\'s inbox.');
  if (await p.evaluate(() => document.documentElement.scrollWidth) > 391) throw new Error('Wider than the phone.');
});

await journey('Event walk-in and substitute reach the Super Administrator\'s inbox', async (pages) => {
  const W = await journeyEvent('Walk-in Gala', [evRow('P1', 'Pedro', 'Reyes', 'event.demo', { cls: 'preferred' })]);
  await W.cmd(lead, { type: 'reserve', guestId: W.g('P1').id, tableId: W.t(1).id, seatNo: 4, reason: 'Preferred' });
  const p = await signIn('event.demo', DEMO_PW, PHONE);
  pages.push(p);
  await p.goto(`${BASE}/#/customapp/find?e=${W.id}`);
  await p.waitForSelector('[data-walkin]');
  await p.click('[data-walkin]');
  await p.fill('.modal input[name=first]', 'Lena');
  await p.fill('.modal input[name=last]', 'Walker');
  await p.fill('.modal input[name=company]', 'Northbay Bank');
  await p.fill('.modal input[name=note]', 'Says she was invited by Mr. Reyes');
  await submitModal(p, 'Add walk-in');
  // Record substitute on the invitee's sheet.
  await p.fill('#ca-q', 'Reyes');
  await p.waitForSelector(`[data-guest="${W.g('P1').id}"]`);
  await p.click(`[data-guest="${W.g('P1').id}"]`);
  await p.waitForSelector('[data-substitute]');
  await p.click('[data-substitute]');
  await p.fill('.modal-backdrop:last-child input[name=first]', 'Juan');
  await p.fill('.modal-backdrop:last-child input[name=last]', 'Reyes');
  await p.fill('.modal-backdrop:last-child input[name=note]', 'Pedro is unwell');
  await p.click('.modal-backdrop:last-child button[type=submit]');
  await p.waitForTimeout(800);
  await noErrorToast(p, 'Record substitute');
  // The Super Administrator's inbox has both; the substitute is one seat changing hands.
  const d = await signIn('eventlead.demo');
  pages.push(d);
  await d.goto(`${BASE}/#/customapp/control?e=${W.id}`);
  await d.waitForSelector('.ca-inbox-item');
  const inbox = await textOf(d, '[data-inbox]');
  for (const s of ['Walk-in: Lena Walker, Northbay Bank', 'Seat 1-4: Juan Reyes replaces Pedro Reyes']) if (!inbox.includes(s)) throw new Error(`Inbox lacks "${s}": ${inbox.slice(0, 300)}`);
  if (!/Needs approval\s*2/.test(await textOf(d, '[data-counts]'))) throw new Error(`Counts: ${await textOf(d, '[data-counts]')}`);
  // Approve the substitute from the inbox: the seat changes hands.
  await d.click('.ca-k-substitute [data-ia="approve"]');
  await submitModal(d, 'Approve substitute');
  const juan = (await lead('GET', `${W.base}/guests?q=Juan&limit=5`)).guests.find((g) => g.displayName === 'Juan Reyes');
  if (!(juan?.seat?.number === 1 && juan.seat.seatNo === 4)) throw new Error(`Juan's seat: ${JSON.stringify(juan?.seat)}`);
  if ((await guestOf(W, 'P1')).seat) throw new Error('Pedro still holds a seat.');
  await d.waitForFunction(() => !document.querySelector('.ca-k-substitute'), null, { timeout: 6000 });
});

await journey('Event email cut: Screenshot this screen, and no email parts for staff', async (pages) => {
  const E = await journeyEvent('Mail Gala', [evRow('E1', 'Elena', 'Correo', 'event.demo')]);
  const ph = await guestPhone();
  pages.push(ph);
  await ph.goto(`${BASE}/event/${E.code}`);
  await typeVerify(ph, 'Correo', '1001');
  await E.cmd(staffA, { type: 'assign', guestId: E.g('E1').id, tableId: E.t(3).id, seatNo: 2 });
  await ph.waitForSelector('#table-no', { timeout: 15000 });
  const line = (await textOf(ph, '#mail-line')).trim();
  if (line !== 'Screenshot this screen to show the usher.') throw new Error(`Guest page with email paused: "${line}"`);
  if (/emailed/i.test(await textOf(ph, '#box'))) throw new Error('The guest page mentions email while email is cut.');
  const s = await signIn('event.demo', DEMO_PW, PHONE);
  pages.push(s);
  await s.goto(`${BASE}/#/customapp/find?e=${E.id}&guest=${E.g('E1').id}`);
  await s.waitForSelector('.ca-sheet [data-email-line]');
  if (await s.locator('.ca-sheet [data-resend]').count()) throw new Error('Resend is shown while email is cut.');
  if (!/Email is paused: tell Elena their table/.test(await textOf(s, '.ca-sheet [data-email-line]'))) throw new Error(`Sheet: ${await textOf(s, '.ca-sheet [data-email-line]')}`);
  // Email on again (with the event's own address): the staff email parts are back.
  const ev = await lead('GET', E.base);
  await lead('PATCH', E.base, { rev: ev.rev, settings: { emailFrom: 'mail.gala@example.com' } });
  await E.cmd(lead, { type: 'setFlag', flag: 'emailPaused', value: false });
  await s.reload();
  await s.waitForSelector('.ca-sheet [data-email-line]');
  if (/Email is paused/.test(await textOf(s, '.ca-sheet [data-email-line]'))) throw new Error('The sheet still says email is paused.');
});

await journey('Event control: tables, workload moves, confirms, transfer, swap and release on every device', async (pages) => {
  const C = await journeyEvent('Control Gala', [
    evRow('P1', 'Pia', 'Santos', 'event.demo', { cls: 'preferred' }),
    ...['S1', 'S2', 'S3', 'S4'].map((r, i) => evRow(r, `Sam${i}`, `Seated${i}`, 'event.demo')),
    ...['Q1', 'Q2'].map((r, i) => evRow(r, `Wait${i}`, `Queue${i}`, 'event.demo')),
  ]);
  await C.cmd(lead, { type: 'reserve', guestId: C.g('P1').id, tableId: C.t(1).id, seatNo: 4, reason: 'Preferred' });
  await C.cmd(lead, { type: 'table.update', tableId: C.t(3).id, capacity: 2 });
  for (const [i, r] of ['S1', 'S2', 'S3', 'S4'].entries()) {
    await C.cmd(lead, { type: 'checkIn', guestId: C.g(r).id });
    await C.cmd(lead, { type: 'assign', guestId: C.g(r).id, tableId: C.t(i < 2 ? 3 : 4).id, seatNo: (i % 2) + 1 });
  }
  for (const r of ['Q1', 'Q2']) await C.cmd(lead, { type: 'checkIn', guestId: C.g(r).id });
  const d = await signIn('eventlead.demo');
  pages.push(d);
  await d.goto(`${BASE}/#/customapp/control?e=${C.id}`);
  await d.waitForSelector('[data-plan] .ca-tbl');
  await d.waitForSelector('.ca-work');
  // Every table on the plan with its number and count; a full table is dimmed and says FULL.
  if ((await d.locator('[data-plan] .ca-tbl').count()) !== 25) throw new Error('Not 25 tables on the plan.');
  if (!(await d.locator(`[data-plan] .ca-tbl.full[data-table="${C.t(3).id}"] .ca-t-count`).textContent()).includes('FULL')) throw new Error('Table 3 does not say FULL.');
  await d.click('.ca-tables-card summary');
  const t3row = d.locator('.ca-tables-card tr', { hasText: /^3/ }).first();
  const rowText = await t3row.textContent();
  if (!/Regular/.test(rowText) || !/2 of 2/.test(rowText) || !/Demo Event Staff|Event Staff/.test(rowText)) throw new Error(`Table 3's row: ${rowText}`);
  // Removing a table that has guests is disabled, with Move guests….
  if (!(await d.isDisabled(`[data-off="${C.t(3).id}"]`)) || !(await d.locator(`[data-move-guests="${C.t(3).id}"]`).count())) throw new Error('Table 3 with guests can be taken out of use, or has no Move guests….');
  // The workload: staffer, waiting, longest wait, last active; One by one moves a guest and a table.
  const head = await textOf(d, '.ca-work thead');
  for (const h of ['Staff', 'Waiting', 'Longest wait', 'Last active']) if (!head.includes(h)) throw new Error(`Workload lacks "${h}".`);
  await d.click(`[data-one-by-one="${aId}"]`);
  await d.waitForSelector(`.modal [data-mg="${C.g('Q1').id}"]`);
  await d.selectOption(`.modal [data-mg="${C.g('Q1').id}"]`, mariaId);
  await d.waitForTimeout(700);
  await d.selectOption(`.modal [data-mt="${C.t(5).id}"]`, mariaId);
  await d.waitForTimeout(700);
  await noErrorToast(d, 'One by one');
  await d.click('.modal [data-close] >> nth=0');
  if ((await guestOf(C, 'Q1')).ownerUserId !== mariaId) throw new Error('Q1 was not moved to Maria.');
  if ((await lead('GET', C.base)).tables.find((t) => t.number === 5).ownerUserId !== mariaId) throw new Error('Table 5 was not moved to Maria.');
  // A switch's confirm names its effect.
  await d.click('[data-flag="registrationOpen"]');
  await d.waitForSelector('.modal-backdrop:last-child .modal');
  const flagText = await textOf(d, '.modal-backdrop:last-child .modal');
  if (!flagText.includes('Turn off self check-in? Guests will be sent to the desk.')) throw new Error(`Flag confirm: ${flagText}`);
  await d.click('.modal-backdrop:last-child [data-close] >> nth=0');
  // A second device: Event Demo Staff's room plan.
  const s = await signIn('event.demo');
  pages.push(s);
  await s.goto(`${BASE}/#/customapp/room?e=${C.id}`);
  await s.waitForSelector('[data-plan] .ca-tbl');
  const countOn = (page, n) => page.$eval(`[data-plan] [data-table="${C.t(n).id}"] .ca-t-count`, (e) => e.textContent);
  // Transfer from Event control: S3 (table 4, chair 1) to table 6, chair 2; the other device shows it.
  await pickTable(d, C.t(4).id);
  await d.waitForSelector('.ca-dial');
  await d.click('.ca-dial [data-dchair="1"]');
  await d.click('[data-act="move"]');
  await pickTable(d, C.t(6).id);
  await d.waitForSelector('.ca-tview-head');
  await d.click('.ca-dial [data-dchair="2"]');
  await d.click('[data-act="move-here"]');
  await d.waitForTimeout(900);
  await noErrorToast(d, 'Transfer');
  if ((await guestOf(C, 'S3')).seat?.number !== 6) throw new Error('S3 was not moved to table 6.');
  await s.waitForFunction(([sel]) => document.querySelector(sel)?.textContent === '1/10', [`[data-plan] [data-table="${C.t(6).id}"] .ca-t-count`], { timeout: 8000 });
  if ((await countOn(s, 4)) !== '1/10') throw new Error(`Table 4 on the other device: ${await countOn(s, 4)}`);
  // Swap: S1 (table 3, chair 1) and S4 (table 4, chair 2).
  await pickTable(d, C.t(3).id);
  await d.waitForSelector('.ca-dial');
  await d.click('.ca-dial [data-dchair="1"]');
  await d.click('[data-act="move"]');
  await pickTable(d, C.t(4).id);
  await d.waitForFunction(() => /Table 4/.test(document.querySelector('.ca-tview-head')?.textContent || ''));
  await d.click('.ca-dial [data-dchair="2"]');
  await d.click('[data-act="swap"]');
  await d.waitForTimeout(900);
  await noErrorToast(d, 'Swap');
  const [s1, s4] = [await guestOf(C, 'S1'), await guestOf(C, 'S4')];
  if (!(s1.seat.number === 4 && s1.seat.seatNo === 2 && s4.seat.number === 3 && s4.seat.seatNo === 1)) throw new Error(`Swap: ${JSON.stringify([s1.seat, s4.seat])}`);
  // Release: the confirm names the guest, the table and the chair; every device sees the chair free.
  await pickTable(d, C.t(1).id);
  await d.waitForSelector('.ca-dial');
  await d.click('.ca-dial [data-dchair="4"]');
  await d.click('[data-act="release"]');
  await d.waitForSelector('.modal-backdrop:last-child input[name=reason]');
  const rel = await textOf(d, '.modal-backdrop:last-child .modal');
  if (!/Release table 1, chair 4, reserved for Pia Santos/.test(rel)) throw new Error(`Release confirm: ${rel}`);
  await d.fill('.modal-backdrop:last-child input[name=reason]', 'No-show');
  await d.click('.modal-backdrop:last-child button[type=submit]');
  await d.waitForTimeout(900);
  await noErrorToast(d, 'Release');
  await s.waitForFunction(([sel]) => document.querySelector(sel)?.textContent === '0/10', [`[data-plan] [data-table="${C.t(1).id}"] .ca-t-count`], { timeout: 8000 });
  // The counts on Event control follow on their next poll.
  await d.waitForFunction(() => /Seats left\s*\d+ of \d+/.test(document.querySelector('[data-counts]')?.textContent || ''), null, { timeout: 5000 });
});

// ----- CUSTOM APP (0.74): invitations, the guest's Yes, seat on confirmation, the door -----
// CORE's outgoing email pointed at a fake SMTP server (test/support/mail-servers.js) for this one
// journey, then turned off again.
await journey('Event check-in by name: the switch, a listed name checks in and staff seat them, a name not on the list gets the desk code, staff read "not on the guest list" and add a walk-in', async (pages) => {
  const N = await journeyEvent('Name Gala', [evRow('A1', 'Ana', 'Dela Cruz', 'event.demo'), evRow('A2', 'Liza', 'Ocampo', ''), evRow('A3', 'Liza', 'Ocampo', '', { company: 'Harbor Life' }), evRow('A4', 'Maya', 'Santos', '')]);
  // The Super Administrator switches Guest check-in to the name, with its consequence beside it.
  const d = await signIn('eventlead.demo');
  pages.push(d);
  await d.goto(`${BASE}/#/customapp/control?e=${N.id}`);
  await d.waitForSelector('[data-checkin-modes]');
  const modes = await textOf(d, '[data-checkin-modes]');
  for (const t of ['Guest check-in: Surname and mobile digits', 'First and last name (guest list)', 'Only names on the uploaded list check in; anyone else gets a code for the desk']) if (!modes.includes(t)) throw new Error(`The switch lacks "${t}": ${modes}`);
  if (/add themselves|anyone with the QR/i.test(modes)) throw new Error(`The switch still says anyone can add themselves: ${modes}`);
  await d.check('[data-checkin-mode][value="name"]');
  await d.waitForSelector('.modal-backdrop:last-child .modal');
  if (!/Only names on the uploaded list check in; anyone else, and two guests with the same name, get a code for the desk/.test(await textOf(d, '.modal-backdrop:last-child .modal'))) throw new Error('The confirm does not say who can check in.');
  await d.click('.modal-backdrop:last-child button[type=submit]');
  await d.waitForFunction(() => document.querySelector('[data-mode-state]')?.textContent === 'First and last name (guest list)', null, { timeout: 6000 });
  await noErrorToast(d, 'Guest check-in');
  if ((await lead('GET', N.base)).flags.guestCheckIn !== 'name') throw new Error('The switch was not saved.');
  // A phone at 390 px: two large, labelled fields with the browser's name autofill, and that the name is the guest list's.
  const p = await guestPhone();
  pages.push(p);
  await p.goto(`${BASE}/event/${N.code}`);
  await p.waitForSelector('#first');
  if (await p.locator('#surname, #last4').count()) throw new Error('The surname and digits form is shown in name mode.');
  if (!/Type your first and last name as they appear on your invitation \(the guest list\)\./.test(await textOf(p, '#nf-intro'))) throw new Error(`The intro: ${await textOf(p, '#nf-intro')}`);
  for (const [id, label, ac] of [['first', 'First name', 'given-name'], ['last', 'Last name', 'family-name']]) {
    if ((await textOf(p, `label[for="${id}"]`)).trim() !== label || (await p.getAttribute(`#${id}`, 'autocomplete')) !== ac) throw new Error(`#${id} is not labelled "${label}" with autocomplete ${ac}.`);
    if (parseFloat(await p.$eval(`#${id}`, (e) => getComputedStyle(e).fontSize)) < 16 || (await p.$eval(`#${id}`, (e) => e.getBoundingClientRect().height)) < 48) throw new Error(`#${id} is too small for a phone.`);
  }
  if (await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error('The name form scrolls sideways at 390 px.');
  // An empty field is pointed out on the page, not sent.
  await p.fill('#first', 'Maya');
  await p.click('#go');
  if (!/Type your last name\./.test(await textOf(p, '#nf-err'))) throw new Error('An empty last name is not pointed out.');
  // A name on the list (typed another way): checked in, waiting for a table.
  await p.fill('#first', 'MAYA ');
  await p.fill('#last', ' santos');
  await p.waitForTimeout(1600);
  await p.click('#go');
  await p.waitForFunction(() => /You're checked in, Maya\./.test(document.getElementById('box').textContent), null, { timeout: 8000 });
  // Staff: the Super Administrator's queue has her (nobody owns her), not marked Added at the door; they seat her in two taps.
  const maya = await guestOf(N, 'A4');
  if (maya.arrival?.state !== 'checked_in') throw new Error('The listed guest is not checked in.');
  await d.goto(`${BASE}/#/customapp/queue?e=${N.id}`);
  await d.waitForSelector(`.ca-qcard[data-guest="${maya.id}"]`, { timeout: 8000 });
  if (/Added at the door/.test(await textOf(d, `.ca-qcard[data-guest="${maya.id}"]`))) throw new Error('A guest on the list is marked Added at the door.');
  await d.click(`.ca-qcard[data-guest="${maya.id}"]`);
  await d.waitForSelector('.ca-sheet [data-recs] .ca-table');
  await d.click('.ca-sheet [data-recs] .ca-table');
  await d.waitForSelector('.ca-sheet [data-confirm]');
  const seatText = (await textOf(d, '.ca-sheet [data-confirm]')).trim();
  await d.click('.ca-sheet [data-confirm]');
  await d.waitForTimeout(700);
  await noErrorToast(d, 'Seating the guest checked in by name');
  await d.keyboard.press('Escape');
  // The phone shows the table by itself.
  await p.waitForSelector('#table-no', { timeout: 12000 });
  const table = (await textOf(p, '#table-no')).trim();
  if (!seatText.includes(table)) throw new Error(`The phone shows ${table}; staff chose "${seatText}".`);
  // A name not on the list: the desk's code, with words for a name the staff look up; nobody is added.
  const before = (await lead('GET', `${N.base}/guests?limit=300`)).total;
  const out = await guestPhone();
  pages.push(out);
  await out.goto(`${BASE}/event/${N.code}`);
  await out.waitForSelector('#first');
  await out.fill('#first', 'Maya');
  await out.fill('#last', 'Stranger');
  await out.waitForTimeout(1600);
  await out.click('#go');
  await out.waitForFunction(() => !document.querySelector('#go'), null, { timeout: 8000 });
  const h1 = (await textOf(out, '#box h1')).trim();
  if (!/^Please see the registration desk and show this code: R-\d{4}$/.test(h1)) throw new Error(`Not on the list: ${h1}`);
  if (!/We couldn't check you in with that name\. The registration staff will look you up on the guest list and help you\./.test(await textOf(out, '#ref-help'))) throw new Error(`The help line: ${await textOf(out, '#ref-help')}`);
  const code = h1.match(/R-\d{4}/)[0];
  if ((await lead('GET', `${N.base}/guests?limit=300`)).total !== before) throw new Error('A name not on the list was added.');
  if ((await lead('GET', `${N.base}/guests?source=door`)).total !== 0) throw new Error('Someone is Added at the door.');
  // Staff type the code in Find guest: the reason in plain words, what was typed, and Add walk-in.
  await d.goto(`${BASE}/#/customapp/find?e=${N.id}`);
  await d.waitForSelector('#ca-q');
  if (await d.locator('[data-door]').count()) throw new Error('Find guest offers Added at the door with nobody added.');
  await d.fill('#ca-q', code);
  await d.waitForSelector(`.ca-ref[data-ref="${code}"]`, { timeout: 8000 });
  const refText = await textOf(d, `.ca-ref[data-ref="${code}"]`);
  if (!/Name not on the guest list: check the spelling with the guest, look them up by name, or record them as a walk-in for approval\./.test(refText)) throw new Error(`The staff view of ${code}: ${refText}`);
  if (!/first name “Maya”, surname “Stranger”/.test(refText)) throw new Error(`What she typed: ${refText}`);
  await d.click('[data-walkin]');
  await d.fill('.modal input[name=first]', 'Maya');
  await d.fill('.modal input[name=last]', 'Stranger');
  await d.fill('.modal input[name=note]', 'Not on the guest list (code ' + code + '); says she was invited');
  await submitModal(d, 'Add walk-in');
  const walkin = (await lead('GET', `${N.base}/guests?q=Stranger`)).guests.find((x) => x.displayName === 'Maya Stranger');
  if (!walkin || walkin.classification !== 'unlisted' || walkin.addedAtDoor) throw new Error(`The walk-in: ${JSON.stringify(walkin)}`);
  // No "Added at the door" count on Event control.
  await d.goto(`${BASE}/#/customapp/control?e=${N.id}`);
  await d.waitForFunction(() => /Seats left/.test(document.querySelector('[data-counts]')?.textContent || ''), null, { timeout: 6000 });
  if (await d.locator('[data-door-count]').count()) throw new Error('Event control counts Added at the door with nobody added.');
  // A name two guests share: the desk's code, as for any failure.
  const two = await guestPhone();
  pages.push(two);
  await two.goto(`${BASE}/event/${N.code}`);
  await two.waitForSelector('#first');
  await two.fill('#first', 'liza');
  await two.fill('#last', 'OCAMPO');
  await two.waitForTimeout(1600);
  await two.click('#go');
  await two.waitForFunction(() => !document.querySelector('#go'), null, { timeout: 8000 });
  if (!/^Please see the registration desk and show this code: R-\d{4}$/.test((await textOf(two, '#box h1')).trim())) throw new Error(`Two of a name: ${await textOf(two, '#box h1')}`);
  // Switched back: the next phone asks for the surname and the digits again.
  await d.waitForSelector('[data-checkin-mode][value="mobile"]');
  await d.check('[data-checkin-mode][value="mobile"]');
  await d.click('.modal-backdrop:last-child button[type=submit]');
  await d.waitForFunction(() => document.querySelector('[data-mode-state]')?.textContent === 'Surname and mobile digits', null, { timeout: 6000 });
  const after = await guestPhone();
  pages.push(after);
  await after.goto(`${BASE}/event/${N.code}`);
  await after.waitForSelector('#surname');
  if (await after.locator('#first').count()) throw new Error('The name form is still shown after switching back.');
  for (const x of [p, out, two, after]) if (GUEST_NEVER.test(await textOf(x))) throw new Error(`The guest page said: ${(await textOf(x)).match(GUEST_NEVER)[0]}`);
});

await journey('Event pick your name (venue QR only): the switch needs the presence key, a phone finds its name by typing (0.84.8), PENDING SEATING, staff get the notification and seat the guest, the phone shows the table and never the chair; a walk-in fills the form and is seated', async (pages) => {
  const P = await journeyEvent('Pick Gala', [evRow('K1', 'Juan', 'Dela Cruz', 'event.demo', { company: 'Northbay Bank' }), evRow('K2', 'Ana', 'Delgado', ''), evRow('K3', 'Maria', 'Santos', '', { company: 'Acme Corp' }), evRow('K4', 'Maria', 'Santos', '', { company: 'Harbor Life', mobile: '0917 555 0404' })]);
  // The Super Administrator: the choice is greyed until the presence key is on.
  const d = await signIn('eventlead.demo');
  pages.push(d);
  await d.goto(`${BASE}/#/customapp/control?e=${P.id}`);
  await d.waitForSelector('[data-checkin-mode][value="pick"]');
  if (!(await d.isDisabled('[data-checkin-mode][value="pick"]'))) throw new Error('Pick your name can be chosen without the presence key.');
  if (!/Turn on the presence key below first/.test(await textOf(d, '[data-checkin-modes]'))) throw new Error('The switch does not say the key is needed.');
  const on = await lead('POST', `${P.base}/qr-key`, { on: true });
  await d.reload();
  await d.waitForSelector('[data-checkin-mode][value="pick"]:not([disabled])');
  await d.check('[data-checkin-mode][value="pick"]');
  await d.waitForSelector('.modal-backdrop:last-child .modal');
  if (!/Only phones that scanned the reception QR with the presence key can use it/.test(await textOf(d, '.modal-backdrop:last-child .modal'))) throw new Error('The confirm does not say it is for the venue QR only.');
  await d.click('.modal-backdrop:last-child button[type=submit]');
  await d.waitForFunction(() => document.querySelector('[data-mode-state]')?.textContent === 'Pick your name from the list (venue QR only)', null, { timeout: 6000 });
  await noErrorToast(d, 'Guest check-in: pick');
  // A phone without the key (the address typed): told to scan the reception QR, no form.
  const typed = await guestPhone();
  pages.push(typed);
  await typed.goto(`${BASE}/event/${P.code}`);
  await typed.waitForSelector('#box h1');
  if (!/Scan the QR code at the reception to check in\./.test(await textOf(typed, '#box h1')) || (await typed.locator('#pk-q').count())) throw new Error(`Without the key: ${await textOf(typed, '#box')}`);
  // A phone that scanned it (0.84.8): type, the list narrows, tap the name, Is this you?, Yes, this is me.
  const p = await guestPhone();
  pages.push(p);
  await p.goto(`${BASE}/event/${P.code}#k=${on.key}`);
  await p.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
  if (new URL(p.url()).hash) throw new Error('The key stays in the address bar.');
  if (!/Type your name, then tap it in the list\./.test(await textOf(p, '#pk-intro')) || (await textOf(p, 'label[for="pk-q"]')).trim() !== 'Your name') throw new Error('The name search is not as designed.');
  if ((await p.$eval('#pk-q', (e) => e.getBoundingClientRect().height)) < 52) throw new Error('The search box is under 52 px.');
  if (await p.locator('#pk-sel, #pk-next').count()) throw new Error('The old drop-down is still there.');
  if (await p.evaluate(() => document.activeElement?.id) !== 'pk-q') throw new Error('The search box does not have the focus.');
  if (!/Type the first letters of your surname or first name\./.test(await textOf(p, '#pk-help')) || (await p.locator('#pk-list li').count())) throw new Error('Names show before anything is typed.');
  const shown = async () => p.$$eval('#pk-list li', (ls) => ls.map((l) => l.textContent.trim()));
  // One letter narrows; two of a name show their company; accents, spaces and the first name work.
  await p.fill('#pk-q', 's');
  if (JSON.stringify(await shown()) !== JSON.stringify(['SANTOS, Maria (Acme Corp)', 'SANTOS, Maria (Harbor Life)'])) throw new Error(`"s": ${(await shown()).join(' | ')}`);
  if (!/2 names found\./.test(await textOf(p, '#pk-help')) || (await p.getAttribute('#pk-q', 'aria-expanded')) !== 'true') throw new Error(`The count line: ${await textOf(p, '#pk-help')}`);
  await p.fill('#pk-q', 'd');
  if (JSON.stringify(await shown()) !== JSON.stringify(['DELA CRUZ, Juan', 'DELGADO, Ana'])) throw new Error(`"d": ${(await shown()).join(' | ')}`);
  for (const q of ['delacruz', 'Dela Cruz', 'juan', 'cruz ju']) {
    await p.fill('#pk-q', q);
    if (JSON.stringify(await shown()) !== JSON.stringify(['DELA CRUZ, Juan'])) throw new Error(`"${q}": ${(await shown()).join(' | ')}`);
  }
  if ((await p.$eval('#pk-list li b', (b) => b.textContent)) !== 'CRUZ' || (await p.$eval('#pk-list li', (e) => e.getBoundingClientRect().height)) < 52) throw new Error('The typed letters are not marked, or the row is under 52 px.');
  await p.fill('#pk-q', 'zzz');
  if (!/No name matches\. Check the spelling, or tap I'm a walk-in\./.test(await textOf(p, '#pk-help')) || (await p.getAttribute('#pk-q', 'aria-expanded')) !== 'false') throw new Error(`No match: ${await textOf(p, '#pk-help')}`);
  // The keyboard: arrows move through the names, Enter opens the one marked.
  await p.fill('#pk-q', 'de');
  await p.press('#pk-q', 'ArrowDown');
  await p.press('#pk-q', 'ArrowDown');
  if ((await p.getAttribute('#pk-q', 'aria-activedescendant')) !== 'pk-o1' || (await p.getAttribute('#pk-o1', 'aria-selected')) !== 'true') throw new Error('The arrow keys do not move through the names.');
  await p.press('#pk-q', 'Enter');
  await p.waitForSelector('#pk-chosen');
  if ((await textOf(p, '#pk-chosen')).trim() !== 'DELGADO, Ana') throw new Error(`Enter chose: ${await textOf(p, '#pk-chosen')}`);
  // No, go back: what was typed is still there.
  await p.click('#pk-back');
  await p.waitForSelector('#pk-q:not([disabled])');
  if ((await p.inputValue('#pk-q')) !== 'de' || (await shown()).length !== 2) throw new Error('Go back lost what was typed.');
  if (await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error('The name search scrolls sideways at 390 px.');
  await p.fill('#pk-q', 'dela');
  await p.click('#pk-list li >> text=DELA CRUZ, Juan');
  await p.waitForSelector('#pk-chosen');
  if ((await textOf(p, '#pk-chosen')).trim() !== 'DELA CRUZ, Juan' || !/Is this you\?/.test(await textOf(p, '#box h1'))) throw new Error(`The confirm: ${await textOf(p, '#box')}`);
  await p.waitForTimeout(1200);
  await p.click('#go');
  await p.waitForFunction(() => /You're checked in, Juan\./.test(document.getElementById('box').textContent), null, { timeout: 8000 });
  if ((await textOf(p, '#st-tag')).trim() !== 'PENDING SEATING') throw new Error(`The tag: ${await textOf(p, '#st-tag')}`);
  if (!/We're choosing your table\. This page updates by itself and plays a sound when your table is ready\./.test(await textOf(p, '#st-line'))) throw new Error(`Pending: ${await textOf(p, '#box')}`);
  // 0.85.4: the chime on checking in, and Cancel my check-in while waiting.
  if (!/^done:/.test(await p.evaluate(() => document.documentElement.dataset.chime || ''))) throw new Error('No chime on checking in.');
  if ((await textOf(p, '#cancel-ci')).trim() !== 'Cancel my check-in') throw new Error(`The cancel link: ${await textOf(p, '#box')}`);
  // Staff: every staff member is told; Juan's owner opens it from the bell and seats him.
  for (const who of [lead, staffA]) {
    const n = (await who('GET', '/api/notifications')).items.find((x) => x.title === 'Juan DELA CRUZ (Northbay Bank) checked in on the guest page and is waiting for a table');
    if (!n || !n.link.includes(`guest=`)) throw new Error('A staff member was not told of Juan.');
  }
  const s = await signIn('event.demo');
  pages.push(s);
  await s.goto(`${BASE}/#/customapp/queue?e=${P.id}`);
  await s.waitForSelector('#notif-btn');
  await s.click('#notif-btn');
  await s.waitForSelector('#notif-pop .notif-open');
  const item = s.locator('#notif-pop .notif-open', { hasText: 'Juan DELA CRUZ' }).first();
  await item.click();
  await s.waitForSelector('.ca-sheet [data-recs] .ca-table', { timeout: 8000 });
  if (!/Dela Cruz/.test(await textOf(s, '.ca-sheet'))) throw new Error('The notification did not open Juan.');
  await s.click('.ca-sheet [data-recs] .ca-table');
  await s.waitForSelector('.ca-sheet [data-confirm]');
  const seatText = (await textOf(s, '.ca-sheet [data-confirm]')).trim();
  await s.click('.ca-sheet [data-confirm]');
  await s.waitForTimeout(700);
  await noErrorToast(s, 'Seating the guest who picked his name');
  await p.waitForSelector('#table-no', { timeout: 12000 });
  const table = (await textOf(p, '#table-no')).trim();
  if (!seatText.includes(table) || (await p.$eval('#table-no', (e) => getComputedStyle(e).textTransform)) !== 'uppercase') throw new Error(`The phone shows ${table}; staff chose "${seatText}".`);
  if (!/Your table:/.test(await textOf(p, '#box')) || (await textOf(p, '#st-tag')).trim() !== 'SEATED') throw new Error(`Seated: ${await textOf(p, '#box')}`);
  // 0.84.8: the chair is for staff: the guest's phone never shows it.
  if (/\bseat \d/i.test(await textOf(p, '#box'))) throw new Error(`The phone shows the chair: ${await textOf(p, '#box')}`);
  // 0.84.2: keep the page open for changes, and the quiet line at the bottom.
  if ((await textOf(p, '#keep-open')).trim() !== 'Keep this page open in your browser: if your table changes, it updates here.') throw new Error(`The keep-open note: ${await textOf(p, '#box')}`);
  // 0.85.2 (Legati look): Legati webapp powered by CORE at the bottom, and the kicker says Your table (0.84.8).
  if ((await textOf(p, 'footer .lock')).replace(/\s+/g, ' ').trim() !== 'Legati webapp powered by CORE' || (await p.locator('footer .lock svg use').count()) !== 2) throw new Error(`The footer lockup: ${await textOf(p, 'footer')}`);
  if (!(await p.evaluate(() => document.fonts.check('27px Gloock') && document.fonts.check('500 16px Oswald')))) throw new Error('The Legati fonts did not load.');
  if ((await textOf(p, '#ev-kicker')).trim() !== 'Your table') throw new Error(`The kicker on the seated screen: ${await textOf(p, '#ev-kicker')}`);
  // 0.85.4: the seated chime, no cancel once seated; then staff move him and the phone chimes and says so.
  if (!/^seated:/.test(await p.evaluate(() => document.documentElement.dataset.chime || ''))) throw new Error('No chime when the table came.');
  if (await p.locator('#cancel-ci').count()) throw new Error('Cancel my check-in shows after seating.');
  const juan = (await lead('GET', `${P.base}/guests?q=Dela Cruz`)).guests[0];
  if (!(await P.cmd(lead, { type: 'transfer', guestId: juan.id, tableId: P.t(14).id, seatNo: 1 })).ok) throw new Error('Juan could not be moved.');
  await p.waitForFunction(() => /^moved:/.test(document.documentElement.dataset.chime || ''), null, { timeout: 15000 });
  if ((await textOf(p, '#table-no')).trim() !== 'Table 14' || (await textOf(p, '#moved-line')).trim() !== 'Your table has changed.') throw new Error(`Moved: ${await textOf(p, '#box')}`);
  // 0.85.4: a guest cancels their own check-in while waiting, then checks in again.
  const m = await guestPhone();
  pages.push(m);
  await m.goto(`${BASE}/event/${P.code}#k=${on.key}`);
  await m.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
  await m.fill('#pk-q', 'santos');
  await m.click('#pk-list li >> text=SANTOS, Maria (Acme Corp)');
  await m.waitForSelector('#pk-chosen');
  await m.waitForTimeout(1200);
  await m.click('#go');
  await m.waitForSelector('#cancel-ci', { timeout: 8000 });
  await m.click('#cancel-ci');
  await m.waitForSelector('#cancel-yes');
  if (!/Keep me checked in/.test(await textOf(m, '#cancel-no'))) throw new Error(`The cancel confirm: ${await textOf(m, '#box')}`);
  await m.click('#cancel-no');
  await m.waitForSelector('#cancel-ci');
  await m.click('#cancel-ci');
  await m.click('#cancel-yes');
  await m.waitForFunction(() => /Your check-in is cancelled\./.test(document.getElementById('box').textContent), null, { timeout: 8000 }).catch(async () => {
    throw new Error(`After Yes, cancel my check-in: ${await textOf(m, '#box')}`);
  });
  const maria = (await lead('GET', `${P.base}/guests?q=Santos`)).guests.find((g) => g.company === 'Acme Corp');
  if (maria.arrival?.state !== 'expected') throw new Error(`Maria after cancelling: ${JSON.stringify(maria.arrival)}`);
  await m.click('#again');
  await m.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
  // Sound on the staff screen (0.85.4): the Super Administrator's queue chimes when the walk-in checks in.
  await d.goto(`${BASE}/#/customapp/queue?e=${P.id}`);
  await d.waitForSelector('[data-sound]');
  if ((await textOf(d, '[data-sound]')).trim() !== 'Sound on' || (await d.getAttribute('[data-sound]', 'aria-pressed')) !== 'true') throw new Error(`The sound button: ${await textOf(d, '[data-sound]')}`);
  await d.waitForTimeout(3500);
  // A walk-in: a name on the list is told to pick it; a new name is checked in, seated, and sees the table.
  const w = await guestPhone();
  pages.push(w);
  await w.goto(`${BASE}/event/${P.code}#k=${on.key}`);
  await w.waitForSelector('#walkin');
  await w.click('#walkin');
  await w.waitForSelector('#w-surname');
  for (const [id, label] of [['w-surname', 'Surname'], ['w-first', 'First name'], ['w-company', 'Company']]) if ((await textOf(w, `label[for="${id}"]`)).trim() !== label) throw new Error(`#${id} is not labelled ${label}.`);
  await w.click('#go');
  if (!/Type your surname\./.test(await textOf(w, '#wk-err'))) throw new Error('An empty surname is not pointed out.');
  await w.fill('#w-surname', 'Delgado');
  await w.fill('#w-first', 'Ana');
  await w.fill('#w-company', 'Isla Savings');
  await w.waitForTimeout(1600);
  await w.click('#go');
  await w.waitForSelector('#pk-find', { timeout: 8000 });
  if (!/Your name is on the guest list\./.test(await textOf(w, '#box h1'))) throw new Error(`A listed name as a walk-in: ${await textOf(w, '#box')}`);
  await w.click('#pk-find');
  await w.waitForSelector('#pk-q:not([disabled])', { timeout: 6000 });
  await w.fill('#pk-q', 'delgado');
  if (!(await w.$$eval('#pk-list li', (ls) => ls.map((l) => l.textContent.trim()))).includes('DELGADO, Ana')) throw new Error('Find my name does not find her name.');
  await w.click('#walkin');
  await w.waitForSelector('#w-surname');
  await w.fill('#w-surname', 'Domingo');
  await w.fill('#w-first', 'Rafael');
  await w.fill('#w-company', 'Acme Corp');
  await w.waitForTimeout(1600);
  await w.click('#go');
  await w.waitForFunction(() => /You're checked in, Rafael\./.test(document.getElementById('box').textContent), null, { timeout: 8000 });
  const rafael = (await lead('GET', `${P.base}/guests?q=Domingo`)).guests[0];
  if (!rafael || !rafael.addedAtDoor || rafael.company !== 'Acme Corp' || rafael.arrival?.state !== 'checked_in') throw new Error(`The walk-in: ${JSON.stringify(rafael)}`);
  if (!(await staffA('GET', '/api/notifications')).items.some((x) => x.title === 'Walk-in Rafael DOMINGO (Acme Corp) is waiting for a table')) throw new Error('Staff were not told of the walk-in.');
  await d.waitForFunction(() => /^arrival:/.test(document.documentElement.dataset.chime || ''), null, { timeout: 15000 });
  if (!(await P.cmd(lead, { type: 'assign', guestId: rafael.id, tableId: P.t(13).id, seatNo: 2 })).ok) throw new Error('The walk-in could not be seated.');
  await w.waitForSelector('#table-no', { timeout: 12000 });
  if ((await textOf(w, '#table-no')).trim() !== 'Table 13' || /seat 2/i.test(await textOf(w, '#box'))) throw new Error(`The walk-in's phone: ${await textOf(w, '#box')}`);
  for (const x of [typed, p, w, m]) if (GUEST_NEVER.test(await textOf(x))) throw new Error(`The guest page said: ${(await textOf(x)).match(GUEST_NEVER)[0]}`);
  // Generate QR with the key on (0.85; Reception QR sheet before): Event control links there; never the
  // plain address; a confirm, then a new key and its QR code, shown only now.
  await d.goto(`${BASE}/#/customapp/control?e=${P.id}`);
  await d.waitForSelector('#ca-qr');
  await d.click('#ca-qr');
  await d.waitForSelector('[data-generate-qr]');
  await d.click('[data-generate-qr]');
  await d.waitForSelector('.modal-backdrop:last-child .modal');
  if (!/every QR code and poster printed before stops working/.test(await textOf(d, '.modal-backdrop:last-child .modal')) || (await textOf(d, '.modal-backdrop:last-child button[type=submit]')).trim() !== 'Generate QR') throw new Error(`Generate QR with the key on: ${await textOf(d, '.modal-backdrop:last-child .modal')}`);
  const made = d.waitForResponse((r) => r.url().endsWith('/qr-key') && r.request().method() === 'POST');
  await d.click('.modal-backdrop:last-child button[type=submit]');
  const fresh = await (await made).json();
  await d.waitForSelector('#ca-qr-print .ca-qr svg');
  if (!/Shown only now/.test(await textOf(d, '#ca-qr-print'))) throw new Error('The new QR code does not say it is shown only now.');
  await noErrorToast(d, 'A new key from Generate QR');
  if (!fresh.key || fresh.key === on.key) throw new Error(`The new key: ${JSON.stringify(fresh)}`);
  const after = await lead('GET', P.base);
  if (after.qrKey !== true || after.flags.guestCheckIn !== 'pick') throw new Error('A new key changed the switches.');
  const old = await guestPhone();
  pages.push(old);
  await old.goto(`${BASE}/event/${P.code}#k=${on.key}`);
  // The old QR: the desk code at once, no surname box.
  await old.waitForFunction(() => /Please see the registration desk and show this code/.test(document.getElementById('box').textContent), null, { timeout: 8000 });
  if (await old.locator('#pk-q:not([disabled])').count()) throw new Error('The old QR still shows the name list.');
  const now = await guestPhone();
  pages.push(now);
  await now.goto(`${BASE}/event/${P.code}#k=${fresh.key}`);
  await now.waitForSelector('#pk-q:not([disabled])', { timeout: 6000 });
  // Find guest (0.84.2): the Super Administrator uploads guests there, as in Setup.
  await d.goto(`${BASE}/#/customapp/find?e=${P.id}`);
  await d.waitForSelector('[data-upload-guests]');
  await d.click('[data-upload-guests]');
  await d.waitForSelector('.modal-backdrop:last-child [data-import-file]', { state: 'attached' });
  await d.setInputFiles('.modal-backdrop:last-child [data-import-file]', { name: 'more.csv', mimeType: 'text/csv', buffer: Buffer.from('Ref,First name,Surname,Company,Email,Mobile,Classification\nK9,Lorna,Bautista,Acme Corp,lorna@example.com,0917 555 0909,regular\n') });
  await d.waitForSelector('.modal-backdrop:last-child #ca-apply:not([disabled])', { timeout: 8000 });
  if (!/1<\/strong> new guests|1 new guests/.test(await d.$eval('.modal-backdrop:last-child [data-import-preview]', (e) => e.innerHTML))) throw new Error(`The upload's check: ${await textOf(d, '.modal-backdrop:last-child [data-import-preview]')}`);
  await d.click('.modal-backdrop:last-child #ca-apply');
  await d.waitForFunction(() => !document.querySelector('[data-import-file]'), null, { timeout: 8000 });
  await noErrorToast(d, 'Upload guest list on Find guest');
  if (!(await lead('GET', `${P.base}/guests?q=Bautista`)).guests.some((g) => g.externalKey === 'K9')) throw new Error('The uploaded guest is not on the list.');
  const staffFind = await signIn('event.demo');
  pages.push(staffFind);
  await staffFind.goto(`${BASE}/#/customapp/find?e=${P.id}`);
  await staffFind.waitForSelector('[data-walkin]');
  if (await staffFind.locator('[data-upload-guests]').count()) throw new Error('Staff see Upload guest list.');
});

await journey('Event guest page after a check-in staff undid: the phone says see the desk once, and a reload (its address still carrying the old #s=) shows the name search again, never the desk for good', async (pages) => {
  const U = await journeyEvent('Undo Gala', [evRow('U1', 'Lara', 'Undo', ''), evRow('U2', 'Ben', 'Again', '')]);
  const on = await lead('POST', `${U.base}/qr-key`, { on: true });
  await U.cmd(lead, { type: 'setFlag', flag: 'guestCheckIn', value: 'pick' });
  const p = await guestPhone();
  pages.push(p);
  await p.goto(`${BASE}/event/${U.code}#k=${on.key}`);
  await p.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
  await p.fill('#pk-q', 'undo');
  await p.click('#pk-o0');
  await p.waitForSelector('#go');
  await p.waitForTimeout(1600);
  await p.click('#go');
  await p.waitForSelector('#st-tag', { timeout: 8000 });
  if (!/#s=/.test(p.url())) throw new Error('The status token is not in the address.');
  // Staff undo it (a wrong name picked): the phone says to see the desk.
  if (!(await U.cmd(lead, { type: 'undoCheckIn', guestId: U.g('U1').id, reason: 'Wrong name picked' })).ok) throw new Error('Undo failed.');
  await p.waitForFunction(() => /Please see the registration desk\./.test(document.getElementById('box').textContent), null, { timeout: 12000 });
  if (/#s=/.test(p.url())) throw new Error(`The old token stays in the address: ${p.url()}`);
  // A reload: the name search again (the key is kept for this tab), not the desk for good.
  await p.reload();
  await p.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
  // A phone that kept the old address (a bookmark or the history): the token is refused once, then the form.
  const old = await guestPhone();
  pages.push(old);
  await old.goto(`${BASE}/event/${U.code}#k=${on.key}`);
  await old.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
  await old.fill('#pk-q', 'again');
  await old.click('#pk-o0');
  await old.waitForSelector('#go');
  await old.waitForTimeout(1600);
  await old.click('#go');
  await old.waitForSelector('#st-tag', { timeout: 8000 });
  const withToken = old.url();
  await U.cmd(lead, { type: 'undoCheckIn', guestId: U.g('U2').id, reason: 'Wrong name picked' });
  const again = await guestPhone();
  pages.push(again);
  await again.goto(withToken);
  await again.waitForFunction(() => /Please see the registration desk\./.test(document.getElementById('box').textContent), null, { timeout: 12000 });
  if (/#s=/.test(again.url())) throw new Error('The refused token stays in the address.');
  // Scanning the reception QR again on that phone: the name search (a page load, not a hash change).
  await again.goto('about:blank');
  await again.goto(`${BASE}/event/${U.code}#k=${on.key}`);
  await again.waitForSelector('#pk-q:not([disabled])', { timeout: 8000 });
});

await journey('Generate QR (0.85): the guest page right now, the reception QR with the key off and on, and the sample guest page in each way, with nothing sent to CORE; staff see no Generate button', async (pages) => {
  const Q = await journeyEvent('QR Gala', [evRow('Q1', 'Quinn', 'Code', '')]);
  if ((await lead('GET', Q.base)).qrKey) await lead('POST', `${Q.base}/qr-key`, { on: false });
  const p = await signIn('eventlead.demo');
  pages.push(p);
  const sent = [];
  p.on('request', (r) => {
    if (r.url().includes('/api/public/event/sample')) sent.push(r.url());
  });
  await p.goto(`${BASE}/#/customapp/qr?e=${Q.id}`);
  await p.waitForSelector('#ca-page-now');
  if (!/Guest page right now: Open/.test(await textOf(p, '#ca-page-now'))) throw new Error(`The open event is not shown as open: ${await textOf(p, '#ca-page-now')}`);
  if (!(await p.locator('nav a[href="#/customapp/qr"]').count())) throw new Error('No Generate QR in the sidebar.');
  // Key off: the plain address, no confirm.
  await p.click('[data-generate-qr]');
  await p.waitForSelector('#ca-qr-print .ca-qr svg', { timeout: 5000 });
  if (await p.locator('.modal').count()) throw new Error('A confirm with the key off.');
  const plain = await textOf(p, '#ca-qr-print .ca-qr .mono');
  if (!plain.endsWith(`/event/${Q.code}`)) throw new Error(`The QR address is not the guest page: ${plain}`);
  if (!(await p.locator('[data-print-qr]').count()) || !(await p.locator('#ca-qr-print [data-poster="pdf"]').count())) throw new Error('No Print or poster buttons.');
  // 0.86.2: the preview, the print and the poster in the Legati look.
  const look = await p.evaluate(async () => {
    await document.fonts.ready;
    const band = document.querySelector('#ca-qr-print .ca-qr-band');
    return { band: band && getComputedStyle(band).backgroundColor, name: getComputedStyle(document.querySelector('#ca-qr-print .ca-qr-name')).fontFamily, gloock: document.fonts.check('400 24px Gloock') };
  });
  if (look.band !== 'rgb(10, 44, 45)' || !/Gloock/.test(look.name) || !look.gloock) throw new Error(`The QR preview is not in the Legati look: ${JSON.stringify(look)}`);
  // Print prints the poster itself (A4, Legati Green at its top) on A4 paper with no margins, and nothing else.
  await p.evaluate(() => { window.print = () => { window.__printed = true; }; });
  await p.click('[data-print-qr]');
  await p.waitForFunction(() => window.__printed, null, { timeout: 10000 });
  const printed = await p.evaluate(() => {
    const cv = document.querySelector('#ca-poster-print canvas');
    const c = cv.getContext('2d');
    return { cls: document.body.classList.contains('ca-print-poster'), page: document.getElementById('ca-poster-page')?.textContent, w: cv.width, h: cv.height, corner: [...c.getImageData(4, 4, 1, 1).data].slice(0, 3), foot: [...c.getImageData(4, cv.height - 4, 1, 1).data].slice(0, 3) };
  });
  if (!printed.cls || printed.w !== 1654 || printed.h !== 2339 || !/size: A4 portrait; margin: 0/.test(printed.page || '')) throw new Error(`Print did not prepare the A4 poster: ${JSON.stringify(printed)}`);
  if (printed.corner.some((v, i) => Math.abs(v - [10, 44, 45][i]) > 6) || printed.foot.some((v) => v < 240)) throw new Error(`The printed poster is not Legati Green over white: ${JSON.stringify(printed)}`);
  await p.emulateMedia({ media: 'print' });
  const onPaper = await p.evaluate(() => ({ app: getComputedStyle(document.querySelector('#ca-qr-print').closest('body > *')).display, poster: getComputedStyle(document.querySelector('#ca-poster-print canvas')).display }));
  await p.emulateMedia({ media: 'screen' });
  if (onPaper.app !== 'none' || onPaper.poster !== 'block') throw new Error(`On paper, the page shows more than the poster: ${JSON.stringify(onPaper)}`);
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  const left = () => p.evaluate(() => document.body.classList.contains('ca-print-poster') || !!document.querySelector('#ca-poster-print canvas, #ca-poster-page'));
  if (await left()) throw new Error('The print poster stays after printing.');
  // A5 prints on A5 paper; and where afterprint never comes, the poster still goes (a later print
  // elsewhere, a payslip, must not print the poster).
  await p.selectOption('#ca-qr-print [data-poster-size]', 'a5');
  await p.click('[data-print-qr]');
  if (!/size: A5 portrait/.test(await p.evaluate(() => document.getElementById('ca-poster-page')?.textContent || ''))) throw new Error('A5 does not print on A5 paper.');
  await p.waitForTimeout(1500);
  if (await left()) throw new Error('Without afterprint, the print poster stays.');
  await p.selectOption('#ca-qr-print [data-poster-size]', 'a4');
  const [pdf] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#ca-qr-print [data-poster="pdf"]')]);
  if (!/^reception-qr-.*-a4\.pdf$/.test(pdf.suggestedFilename())) throw new Error(`The poster PDF is named ${pdf.suggestedFilename()}.`);
  // The sample, surname and mobile digits (the way set now): made-up, and it stays at Pending
  // seating (0.85.3: nothing seats a guest by itself; on the night staff do).
  const frame = p.frameLocator('[data-sample]');
  const staysPending = async (what) => {
    await frame.locator('#st-tag.pending').waitFor({ timeout: 8000 });
    await p.waitForTimeout(3500);
    const box = await frame.locator('#box').textContent();
    if (!/PENDING SEATING/.test(box) || (await frame.locator('#table-no').count())) throw new Error(`The sample (${what}) did not stay at Pending seating: ${box}`);
  };
  await frame.locator('#surname').fill('Dela Cruz');
  await frame.locator('#last4').fill('1234');
  await frame.locator('#go').click();
  await staysPending('surname and mobile');
  // Pick your name: type, tap, confirm.
  await p.selectOption('[data-sample-way]', 'pick');
  await frame.locator('#pk-q:not([disabled])').waitFor({ timeout: 8000 });
  await frame.locator('#pk-q').fill('dela');
  if ((await frame.locator('#pk-list li').count()) !== 2) throw new Error('The sample name search does not narrow to the two DELA CRUZ.');
  await frame.locator('#pk-o0').click();
  await frame.locator('#go').click();
  await frame.locator('#st-tag.pending').waitFor({ timeout: 8000 });
  // First and last name.
  await p.selectOption('[data-sample-way]', 'name');
  await frame.locator('#first').fill('Ana');
  await frame.locator('#last').fill('Reyes');
  await frame.locator('#go').click();
  await frame.locator('#st-tag.pending').waitFor({ timeout: 8000 });
  // Start over: the form again.
  await p.click('[data-sample-reset]');
  await frame.locator('#first').waitFor({ timeout: 8000 });
  if (sent.length) throw new Error(`The sample reached CORE: ${sent.join(', ')}`);
  if ((await lead('GET', `${Q.base}/guests?limit=50`)).guests.some((g) => g.checkedInAt || g.state === 'pending')) throw new Error('The sample checked someone in.');
  // Key on: a confirm, a new key in the QR, shown only now.
  await lead('POST', `${Q.base}/qr-key`, { on: true });
  await p.reload();
  await p.waitForSelector('[data-generate-qr]');
  await p.click('[data-generate-qr]');
  await p.waitForSelector('.modal');
  await p.click('.modal button[type=submit]');
  await p.waitForSelector('#ca-qr-print .ca-qr svg', { timeout: 5000 });
  if (!/#k=…$/.test(await textOf(p, '#ca-qr-print .ca-qr .mono'))) throw new Error('The QR with the key on does not carry a key.');
  if (!/Shown only now/.test(await textOf(p, '#ca-qr-print'))) throw new Error('No "Shown only now".');
  // Closed: the reason and where to change it.
  await Q.cmd(lead, { type: 'setFlag', flag: 'registrationOpen', value: false });
  await p.reload();
  await p.waitForSelector('#ca-page-now.is-closed');
  if (!/Self check-in is off/.test(await textOf(p, '#ca-page-now')) || !(await p.locator(`#ca-page-now a[href="#/customapp/control?e=${Q.id}"]`).count())) throw new Error('The closed reason or its link is missing.');
  // Event control links here.
  await p.goto(`${BASE}/#/customapp/control?e=${Q.id}`);
  await p.waitForSelector('#ca-qr');
  if ((await p.getAttribute('#ca-qr', 'href')) !== `#/customapp/qr?e=${Q.id}`) throw new Error('Event control does not link to Generate QR.');
  // 0.86.2: turning the key on here shows the Reception QR sheet, the key shown only now. If printing
  // fails, the sheet stays open (closing it would lose the key); a print that works closes it.
  await lead('POST', `${Q.base}/qr-key`, { on: false });
  await p.reload();
  await p.waitForSelector('[data-qrkey]');
  await p.click('label:has([data-qrkey])');
  await p.waitForSelector('.modal-backdrop:last-child .modal');
  await p.click('.modal-backdrop:last-child button[type=submit]');
  await p.waitForFunction(() => /Reception QR sheet/.test(document.querySelector('.modal-backdrop:last-child .modal')?.textContent || ''), null, { timeout: 8000 });
  await p.evaluate(() => { window.print = () => { throw new Error('No printer'); }; });
  await p.click('.modal-backdrop:last-child button[type=submit]');
  await p.waitForSelector('#toast.show.error', { timeout: 5000 });
  await p.waitForTimeout(300);
  if (!/Reception QR sheet/.test(await textOf(p, '.modal-backdrop:last-child .modal'))) throw new Error('A failed print closed the Reception QR sheet (its key is lost).');
  if (await p.evaluate(() => document.body.classList.contains('ca-print-poster'))) throw new Error('A failed print left the print poster on.');
  await p.evaluate(() => { window.print = () => { window.__sheetPrinted = true; }; });
  await p.click('.modal-backdrop:last-child button[type=submit]');
  await p.waitForFunction(() => window.__sheetPrinted && !/Reception QR sheet/.test(document.querySelector('.modal-backdrop:last-child .modal')?.textContent || ''), null, { timeout: 8000 });
  // Staff: the page and the sample, no Generate button.
  const s = await signIn('event.demo');
  pages.push(s);
  await s.goto(`${BASE}/#/customapp/qr?e=${Q.id}`);
  await s.waitForSelector('#ca-sample [data-sample]');
  if (await s.locator('[data-generate-qr]').count()) throw new Error('Event staff are offered Generate QR.');
  if (!/Only the event's Super Administrator generates/.test(await textOf(s, '#ca-qr-card'))) throw new Error('Staff are not told who generates the QR.');
});

await journey('Event invitation: invite, open the link, Yes (no seat yet), a CORE administrator reserves, emails, door check-in by the link', async (pages) => {
  const { fakeSmtp } = await import('../test/support/mail-servers.js');
  const { parseMessage } = await import('../server/mail/mime.js');
  const smtp = await fakeSmtp();
  try {
    await admin('PUT', '/api/helpdesk/settings/mailbox', { enabled: false, address: 'helpdesk@company.com', displayName: 'IT Service Desk', host: '127.0.0.1', port: 993, security: 'none', user: 'helpdesk@company.com', password: 'app-pass', pollMinutes: 5, defaultCategory: 'Other' });
    await admin('PUT', '/api/helpdesk/settings/outgoing', { enabled: true, host: '127.0.0.1', port: smtp.port, security: 'none', sameLogin: true });
    // A live event whose doors open in two hours: replies are open, the door is not yet.
    const I = await journeyEvent('Invite Gala', [evRow('I1', 'Isabel', 'Invitado', 'event.demo', { company: 'Northbay Bank' }), evRow('I2', 'Ignacio', 'Invitado', 'maria.staff'), evRow('I3', 'Iris', 'Sinemail', '', { email: '' })], { opensInMs: 2 * 3600000 });
    let ev = await lead('GET', I.base);
    ev = await lead('PATCH', I.base, { rev: ev.rev, settings: { emailFrom: 'invite.gala@example.com', invitation: { subject: 'Invite Gala: you are invited', dressCode: 'Cocktail', time: '7:00 PM' } } });
    await I.cmd(lead, { type: 'setFlag', flag: 'emailPaused', value: false });
    // The Super Administrator sends the invitations from Event control.
    const d = await signIn('eventlead.demo');
    pages.push(d);
    await d.goto(`${BASE}/#/customapp/control?e=${I.id}`);
    await d.waitForSelector('[data-inv-send]:not([disabled])', { timeout: 10000 });
    if (!/Send invitations \(2\)/.test(await textOf(d, '[data-inv-send]'))) throw new Error(`Send button: ${await textOf(d, '[data-inv-send]')}`);
    if (!/No email address \(1\)/.test(await textOf(d, '#ca-invites'))) throw new Error('The guest without an email is not listed.');
    await d.click('[data-inv-send]');
    await d.waitForSelector('.modal-backdrop:last-child button[type=submit]');
    await submitModal(d, 'Send invitations');
    const mailTo = async (addr, n, what) => {
      for (let i = 0; i < 100 && smtp.sent.filter((m) => m.to.includes(addr)).length < n; i++) await d.waitForTimeout(100);
      const m = smtp.sent.filter((x) => x.to.includes(addr))[n - 1];
      if (!m) throw new Error(`No ${what} email to ${addr}.`);
      return m;
    };
    const invitation = await mailTo('i1@example.com', 1, 'invitation');
    if (invitation.from !== 'invite.gala@example.com') throw new Error(`From ${invitation.from}`);
    if (!/multipart\/related/.test(invitation.raw) || !/Content-ID: <qr\./.test(invitation.raw)) throw new Error('The invitation has no inline QR code.');
    const link = parseMessage(invitation.raw).text.match(/https?:\/\/\S+#i=[A-Za-z0-9_-]{43}/)?.[0];
    if (!link || !link.startsWith(`${BASE}/event/${I.code}#i=`)) throw new Error(`Link: ${link}`);
    // The guest opens their link on their phone and says Yes: no seat yet (0.85.3: CORE never
    // seats a guest by itself), "We will email your table".
    const ph = await guestPhone();
    pages.push(ph);
    await ph.goto(link);
    await ph.waitForSelector('#rsvp-yes', { timeout: 8000 });
    if (!/You're invited, Isabel Invitado\./.test(await textOf(ph, '#box h1'))) throw new Error(`Invite page: ${await textOf(ph, '#box h1')}`);
    if (!/Dress code: Cocktail/.test(await textOf(ph, '#ev-details'))) throw new Error('No event details.');
    await ph.click('#rsvp-yes');
    await ph.waitForSelector('#rsvp-status', { timeout: 8000 });
    if (!/We will email your table/.test(await textOf(ph, '#rsvp-status'))) throw new Error(`After Yes: ${await textOf(ph, '#box')}`);
    if (await ph.locator('#seat-line').count()) throw new Error('A table appeared on its own after Yes.');
    let g1 = await guestOf(I, 'I1');
    if (g1.seat || g1.arrival.state !== 'expected') throw new Error(`After Yes: ${JSON.stringify(g1.seat)} ${g1.arrival.state}`);
    const thanks = parseMessage((await mailTo('i1@example.com', 2, 'thank-you')).raw).text;
    if (!/We will email you your table/.test(thanks) || /Table \d/.test(thanks)) throw new Error(`Thank-you email: ${thanks.slice(0, 200)}`);
    // A CORE administrator (not on the event's staff) reserves the seat from Find guest.
    const ad = await signIn(ADMIN.username, ADMIN.password);
    pages.push(ad);
    await ad.goto(`${BASE}/#/customapp/find?e=${I.id}&rsvp=yes`);
    await ad.waitForSelector(`#ca-results [data-guest="${g1.id}"]`, { timeout: 8000 });
    await ad.click(`#ca-results [data-guest="${g1.id}"]`);
    await ad.waitForSelector('.ca-sheet [data-reserve]', { timeout: 8000 });
    if (!/Said Yes and has no seat yet/.test(await textOf(ad, '.ca-sheet'))) throw new Error('The sheet does not say the guest is waiting for a seat.');
    await ad.click('.ca-sheet [data-reserve]');
    await ad.waitForSelector('.ca-sheet .ca-table:not([disabled])');
    await ad.click('.ca-sheet .ca-table:not([disabled])');
    await ad.waitForSelector('.ca-sheet [data-confirm]');
    if (await ad.locator('.ca-sheet [data-confirm][disabled]').count()) await ad.click('.ca-sheet [data-chair]:not([disabled])');
    await ad.click('.ca-sheet [data-confirm]');
    await ad.waitForTimeout(700);
    await noErrorToast(ad, 'A CORE administrator reserving a seat');
    g1 = await guestOf(I, 'I1');
    if (g1.seat?.status !== 'reserved') throw new Error(`After the reservation: ${JSON.stringify(g1.seat)}`);
    const seatText = `Table ${g1.seat.number}`;
    // CORE emails the table (never the chair); the guest's page shows it.
    const reply = await mailTo('i1@example.com', 3, 'table');
    const replyText = parseMessage(reply.raw).text;
    if (!new RegExp(`${seatText}\\r?\\n`).test(replyText) || /, seat \d/.test(replyText)) throw new Error(`Table email: ${replyText.slice(0, 200)}`);
    await ph.reload();
    await ph.waitForSelector('#seat-line', { timeout: 8000 });
    if ((await textOf(ph, '#seat-line')).trim() !== seatText) throw new Error(`Seat line (the table only, 0.84.8): ${await textOf(ph, '#seat-line')}`);
    // Staff see it: Find guest's RSVP filter and the counts.
    await d.goto(`${BASE}/#/customapp/find?e=${I.id}&rsvp=yes`);
    await d.waitForSelector('#ca-results [data-guest]', { timeout: 8000 });
    if (!/Isabel Invitado/.test(await textOf(d, '#ca-results')) || /Ignacio/.test(await textOf(d, '#ca-results'))) throw new Error(`RSVP filter: ${await textOf(d, '#ca-results')}`);
    // The night: the doors open; the same link checks the guest in, with no surname to type.
    ev = await lead('GET', I.base);
    await lead('PATCH', I.base, { rev: ev.rev, window: { opensAt: new Date(Date.now() - 600000).toISOString(), closesAt: new Date(Date.now() + 4 * 3600000).toISOString() } });
    await ph.reload();
    await ph.waitForSelector('#checkin', { timeout: 8000 });
    if (await ph.locator('#surname').count()) throw new Error('The door asked for a surname.');
    await ph.click('#checkin');
    await ph.waitForSelector('#table-no', { timeout: 8000 });
    if ((await textOf(ph, '#table-no')).trim() !== `Table ${g1.seat.number}`) throw new Error(`Door: ${await textOf(ph, '#box')}`);
    const after = await guestOf(I, 'I1');
    if (after.arrival.state !== 'checked_in' || after.seat.status !== 'confirmed') throw new Error(`After the door: ${after.arrival.state} ${after.seat.status}`);
    if (GUEST_NEVER.test(await textOf(ph))) throw new Error(`The guest page said: ${(await textOf(ph)).match(GUEST_NEVER)[0]}`);
    // 0.85.4: a guest with no seat checks in by their link, waits, cancels, and can check in again.
    const link2 = parseMessage((await mailTo('i2@example.com', 1, 'invitation')).raw).text.match(/https?:\/\/\S+#i=[A-Za-z0-9_-]{43}/)?.[0];
    const ph2 = await guestPhone();
    pages.push(ph2);
    await ph2.goto(link2);
    await ph2.waitForSelector('#checkin', { timeout: 8000 });
    await ph2.click('#checkin');
    await ph2.waitForSelector('#cancel-ci', { timeout: 8000 });
    if (!/^done:/.test(await ph2.evaluate(() => document.documentElement.dataset.chime || ''))) throw new Error('No chime at the door.');
    await ph2.click('#cancel-ci');
    await ph2.click('#cancel-yes');
    await ph2.waitForFunction(() => /Your check-in is cancelled\./.test(document.getElementById('box').textContent), null, { timeout: 8000 }).catch(async () => {
      throw new Error(`Invitation cancel: ${await textOf(ph2, '#box')}`);
    });
    if ((await guestOf(I, 'I2')).arrival.state !== 'expected') throw new Error('I2 is still checked in after cancelling.');
    await ph2.click('#again');
    await ph2.waitForSelector('#checkin', { timeout: 8000 });
  } finally {
    smtp.server.close();
    await admin('PUT', '/api/helpdesk/settings/outgoing', { enabled: false, host: '', port: 587, security: 'starttls', sameLogin: true }).catch(() => {});
  }
});

// ----- Scan QR (0.75): a fake camera shows the QR code of the demo guest's invitation link -----
// Chromium plays a .y4m file as the camera (test/support/fake-camera.js): the code half outside the
// square for 1.5 s (aiming), then in the middle. Linux Chromium has no BarcodeDetector, so the first
// run gives the page one that reads with the same jsQR (the page's native path: formats, detect() on
// the frame, rawValue); the second deletes window.BarcodeDetector and must read in the worker.
{
  const { qrY4m, FAKE_CAMERA_FLAGS } = await import('../test/support/fake-camera.js');
  const { DEMO_INVITE_TOKEN } = await import('../server/customapp/events/demo.js');
  const demoId = (await lead('GET', '/api/customapp/events')).events.find((e) => e.demo)?.id;
  const demo = demoId ? await lead('GET', `/api/customapp/events/${demoId}`) : null;
  const link = demo ? `${BASE}/event/${demo.code}#i=${DEMO_INVITE_TOKEN}` : '';
  const camFile = path.join(dir, 'scan-camera.y4m');
  if (demo) qrY4m(link, camFile, { lead: 15 });
  let camBrowser = null;
  // The streams the page opened, to check every camera track is stopped afterwards.
  const watchStreams = () => {
    window.__streams = [];
    const gum = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    if (gum) navigator.mediaDevices.getUserMedia = async (c) => {
      const st = await gum(c);
      window.__streams.push(st);
      return st;
    };
  };
  const NATIVE = `(${watchStreams})();
    window.BarcodeDetector = class {
      static async getSupportedFormats() { return ['qr_code', 'ean_13']; }
      constructor(o) { if (!o?.formats?.includes('qr_code')) throw new TypeError('formats'); }
      async detect(canvas) {
        const { default: jsQR } = await import('/js/vendor/jsQR.js');
        const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        window.__detects = (window.__detects || 0) + 1;
        const r = jsQR(img.data, img.width, img.height);
        return r ? [{ rawValue: r.data, format: 'qr_code' }] : [];
      }
    };`;
  const WORKER = `(${watchStreams})(); delete window.BarcodeDetector;`;
  for (const [label, init, kind, keep, screen] of [['BarcodeDetector', NATIVE, 'native', false, 'find'], ['jsQR in the worker', WORKER, 'worker', true, 'queue']]) {
    await journey(`Event Scan QR with the camera (${label}): ${screen === 'find' ? 'Find guest' : 'My queue'}, Scan QR, the sheet, Check in${keep ? ', Keep scanning' : ''}`, async (pages) => {
      if (!demo) throw new Error('No demo event.');
      camBrowser ||= await chromium.launch({ args: FAKE_CAMERA_FLAGS(camFile) });
      // The guest the link belongs to, not arrived (the first run checked them in: undone here).
      const found = await lead('POST', `/api/customapp/events/${demoId}/scan`, { text: link });
      if (!found.found) throw new Error(`The demo link: ${JSON.stringify(found)}`);
      if (found.guest.arrival.state === 'checked_in') await lead('POST', `/api/customapp/events/${demoId}/commands`, { type: 'undoCheckIn', guestId: found.guestId, reason: 'Journey again' });
      const p = await signIn('event.demo', DEMO_PW, PHONE, { using: camBrowser, init });
      pages.push(p);
      await go(p, `/customapp/${screen}?e=${demoId}`);
      const before = p.url();
      await p.click('.ca-scan-fab');
      await p.waitForSelector(`.ca-scan-body[data-decoder="${kind}"]`, { timeout: 8000 });
      if (keep) await p.check('.ca-scan [data-keep]');
      await p.waitForSelector('.ca-sheet [data-checkin]', { timeout: 12000 });
      const title = (await textOf(p, '.ca-sheet .modal-title h2')).trim();
      if (title !== found.guest.displayName) throw new Error(`The sheet is for ${title}, not ${found.guest.displayName}.`);
      if (!/Not your guest/.test(await textOf(p, '.ca-sheet'))) throw new Error('event.demo should only check this guest in.');
      if (p.url() !== before || /#i=|\/event\//.test(p.url())) throw new Error(`The page moved to ${p.url()}`);
      if (kind === 'native' && !(await p.evaluate(() => window.__detects > 0))) throw new Error('BarcodeDetector was not used.');
      await p.click('.ca-sheet [data-checkin]');
      if (keep) {
        // Keep scanning: the sheet closes and the scanner is open again for the next guest.
        await p.waitForSelector('.ca-scan-body', { timeout: 8000 });
        await p.waitForFunction(() => !document.querySelector('.ca-sheet'), null, { timeout: 8000 });
        await p.keyboard.press('Escape');
        await p.waitForFunction(() => !document.querySelector('.ca-scan'), null, { timeout: 4000 });
      } else {
        await p.waitForFunction(() => /Checked in \d/.test(document.querySelector('.ca-sheet')?.innerText || ''), null, { timeout: 8000 });
      }
      await noErrorToast(p, 'Check in');
      const g = (await lead('GET', `/api/customapp/events/${demoId}/guests/${found.guestId}`)).guest;
      if (g.arrival.state !== 'checked_in') throw new Error(`After Check in: ${g.arrival.state}`);
      // Every camera the page opened is off again.
      await p.waitForTimeout(300);
      const live = await p.evaluate(() => window.__streams.flatMap((st) => st.getTracks()).filter((t) => t.readyState !== 'ended').length);
      if (live) throw new Error(`${live} camera track(s) still running.`);
    });
  }
  await camBrowser?.close();
  // No camera to be had (this browser has none, and no fake one): the reason in words, and Find
  // guest one tap away; the typed search was never blocked.
  await journey('Event Scan QR without a camera: the reason in plain words, then Find guest', async (pages) => {
    const p = await signIn('event.demo', DEMO_PW, PHONE);
    pages.push(p);
    await go(p, `/customapp/find?e=${demoId}`);
    await p.click('.ca-scan-fab');
    await p.waitForSelector('.ca-scan-body[data-problem]', { timeout: 8000 });
    const why = await p.$eval('.ca-scan-body', (e) => e.dataset.problem);
    const said = await textOf(p, '.ca-scan [data-msg]');
    if (!['denied', 'none', 'busy'].includes(why) || !/Find guest/.test(said)) throw new Error(`${why}: ${said}`);
    if (why === 'denied' && !/iPhone[\s\S]*Android/.test(said)) throw new Error(`No steps to allow the camera: ${said}`);
    await p.click('.ca-scan [data-find]');
    await p.waitForFunction(() => !document.querySelector('.ca-scan') && document.activeElement?.id === 'ca-q', null, { timeout: 4000 });
    await p.keyboard.type('Salazar');
    await p.waitForSelector('#ca-results [data-guest]', { timeout: 8000 });
  });
}

// 6. Every page in every role's menu at phone width
const ROLES = [['employee.demo'], ['hr.demo'], ['payroll.demo'], ['it.demo'], ['sales.demo'], ['pm.demo'], ['eventlead.demo'], ['event.demo'], [ADMIN.username, ADMIN.password]];
for (const [who, pw = DEMO_PW] of ROLES) {
  await journey(`Phone pages for ${who}`, async (pages) => {
    const p = await signIn(who, pw, PHONE);
    pages.push(p);
    // Every module the account opens (from CORE home), then every page in each module's menu.
    await go(p, '/launcher');
    // The modules' links (not the Today line's links to what is due, 0.80, which open inside a module).
    const homes = [...new Set(await p.$$eval('main a[href^="#/"]:not(#today-line a)', (as) => as.map((a) => a.getAttribute('href'))))].filter((h) => !/\/(launcher|feedback|profile)$/.test(h)).slice(0, 8);
    const found = new Set(['#/launcher', '#/feedback', '#/profile']);
    for (const h of homes) {
      await p.goto(`${BASE}/${h}`);
      await p.waitForTimeout(400);
      for (const a of await p.$$eval('#nav a[href^="#/"]', (as) => as.map((x) => x.getAttribute('href')))) found.add(a);
    }
    const hrefs = [...found].filter((h) => !/logout|sign-out/.test(h)).slice(0, 40);
    if (!hrefs.length) throw new Error('No menu links.');
    const wide = [];
    for (const h of hrefs) {
      await p.goto(`${BASE}/${h}`);
      await p.waitForTimeout(500);
      // Against the phone's own width: a phone browser widens its layout to fit a page that is too
      // wide (and zooms out), so innerWidth itself grows with the page (0.47).
      const over = await p.evaluate((w) => Math.max(document.documentElement.scrollWidth, window.innerWidth) - w, p.viewportSize().width);
      if (over > 1) wide.push(`${h} (${over}px wider)`);
      await noErrorToast(p, h);
    }
    if (wide.length) throw new Error(`Wider than a 390px phone: ${wide.join(', ')}`);
  });
}

await browser.close();
await keycloak.close();
// The server saves its last minute on the way out (data/monitor.json): remove its folder after it exits.
await new Promise((resolve) => {
  server.once('exit', resolve);
  server.kill();
});
try {
  fs.rmSync(dir, { recursive: true, force: true });
} catch {}
for (const p of passed) console.log(`  ok  ${p}`);
for (const f of failures) console.log(`  FAILED  ${f}`);
console.log(`\n${passed.length} passed, ${failures.length} failed.`);
process.exit(failures.length ? 1 : 0);

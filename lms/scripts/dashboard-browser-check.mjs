// The dashboards in a real browser: what the unit tests cannot see. `npm run test:browser` (Playwright and its
// Chromium only; not part of `npm test`, which needs no browser).
//
// For each dashboard, on a desk and on a phone, with the demo school:
//  - the page draws its sheet, with no page error, and a phone page does not scroll sideways;
//  - a line opens its side sheet, the address says ?open=<id>, and Back closes it (the address no longer does);
//  - the address with ?open=<id> opens that side sheet on arrival; one that is no longer there is said in a toast;
// and once, on HR's dashboard: an approval from the side sheet asks first, Cancel and Back keep the side sheet,
// and after it the page is drawn again with the result line at the top.
// Exits 1 with the failures listed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Playwright is not a dependency of ATLAS: an installed one is used (as scripts/guide-screenshots.mjs).
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is needed: npm i -D playwright (then npx playwright install chromium).');
  process.exit(1);
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DASHBOARDS = [
  ['ATLAS home (registrar)', '/', 'registrar.demo'],
  ['ATLAS home (cashier)', '/', 'cashier.demo'],
  ['Admin panel', '/admin#/dashboard', 'admin'],
  ['Academic (dean)', '/academic/#/dashboard', 'dean.demo'],
  ['Finance (cashier)', '/finance/#/dashboard', 'cashier.demo'],
  ['Finance (approving officer)', '/finance/#/dashboard', 'head.demo'],
  ['People (HR)', '/hris/#/dashboard', 'hr.demo'],
  ['People (payroll)', '/hris/#/dashboard', 'payroll.demo'],
  ['Learn (teacher)', '/lms/#/home', 'teacher.demo'],
  ['Learn (parent)', '/lms/#/home', 'parent.demo'],
];
const failures = [];
const fail = (where, what) => { failures.push(`${where}: ${what}`); console.log(`  ✗ ${what}`); };
const pass = (what) => console.log(`  ✓ ${what}`);

async function boot() {
  const port = 4600 + Math.floor(Math.random() * 300);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-browser-'));
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), DB_FILE: path.join(dir, 'db.json'), TZ: 'Asia/Manila' }, stdio: 'ignore' });
  const url = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${url}/healthz`)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  let cookie = '';
  const call = async (method, p, body) => {
    const r = await fetch(url + p, { method, headers: { 'Content-Type': 'application/json', cookie, origin: url }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return r.json();
  };
  await call('POST', '/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123', schoolName: 'Lancaster Academy', campusName: 'Main Campus' });
  await call('POST', '/api/admin/demo');
  return {
    url,
    stop: async () => {
      child.kill();
      await new Promise((r) => child.once('exit', r));
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* left for the system to clear */ }
    },
  };
}

async function signedIn(browser, url, user, phone) {
  const ctx = await browser.newContext({
    ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
    timezoneId: 'Asia/Manila',
  });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(`${url}/`);
  await page.fill('input[name=username]', user);
  await page.fill('input[name=password]', user === 'admin' ? 'password123' : 'demo1234');
  await page.click('button[type=submit]');
  await page.waitForTimeout(1000); // the bell keeps a request open, so the network is never idle
  return { ctx, page };
}
const openParam = (page) => new URL(page.url().replace('#', '#/').replace('#//', '#/')).hash.split('?')[1]?.match(/(?:^|&)open=([^&]+)/)?.[1] || null;
// The side sheet on show (it is fixed in place, so it is found by `hidden` and its box, not its offset parent).
const shownPanel = (page) => page.evaluate(() => [...document.querySelectorAll('.t-panel')].find((p) => !p.hidden && p.getBoundingClientRect().width > 0)?.dataset.layer || null);

async function checkDashboard(browser, url, [name, where, user], phone) {
  const label = `${name}, ${phone ? 'phone' : 'desk'}`;
  console.log(label);
  const { ctx, page } = await signedIn(browser, url, user, phone);
  try {
    await page.goto(`${url}${where}`);
    await page.waitForSelector('.t-sheet', { timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector('.t-sheet .t-empty[role="status"]'), null, { timeout: 15000 });
    const empty = await page.locator('.t-sheet .t-empty[role="alert"]').count();
    if (empty) fail(label, 'the sheet says it could not be read');
    else pass('the sheet is drawn');
    if (phone) {
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (wide > 1) fail(label, `the page scrolls sideways by ${wide}px`);
      else pass('no sideways scroll');
    }
    const opener = page.locator('.t-sheet [data-opens]').first();
    if (!(await opener.count())) { pass('(no line with a side sheet to open)'); return; }
    const id = await opener.getAttribute('data-opens');
    await opener.click();
    await page.waitForTimeout(300);
    if ((await shownPanel(page)) !== id) fail(label, `choosing the line did not open its side sheet (${id})`);
    else if (openParam(page) !== encodeURIComponent(id) && openParam(page) !== id) fail(label, 'the address does not say ?open= for the open side sheet');
    else pass('a line opens its side sheet, and the address says so');
    await page.goBack();
    await page.waitForTimeout(300);
    if (await shownPanel(page)) fail(label, 'Back did not close the side sheet');
    else if (openParam(page)) fail(label, 'after Back the address still says ?open=');
    else pass('Back closes it');
    const base = where.includes('#') ? where : `${where}#/`;
    const sep = base.includes('?') ? '&' : '?';
    await page.goto(`${url}${base}${sep}open=${encodeURIComponent(id)}`);
    await page.reload();
    await page.waitForSelector('.t-sheet', { timeout: 15000 });
    await page.waitForTimeout(500);
    if ((await shownPanel(page)) !== id) fail(label, `?open=${id} did not open the side sheet on arrival`);
    else pass('?open= opens it on arrival');
    await page.goto(`${url}${base}${sep}open=no-longer-here`);
    await page.reload();
    await page.waitForSelector('.t-sheet', { timeout: 15000 });
    await page.waitForTimeout(500);
    const said = await page.locator('#toast').textContent().catch(() => '');
    if (!/no longer waiting for you/.test(said || '')) fail(label, 'a side sheet that is no longer there is not said');
    else pass('a side sheet no longer there is said');
  } catch (e) {
    fail(label, e.message.split('\n')[0]);
  } finally {
    if (page.errors.length) fail(label, `page errors: ${page.errors.join(' | ')}`);
    await ctx.close();
  }
}

async function checkApproval(browser, url) {
  const label = 'HR approval from the side sheet';
  console.log(label);
  const { ctx, page } = await signedIn(browser, url, 'hr.demo', false);
  try {
    await page.goto(`${url}/hris/#/dashboard`);
    await page.waitForSelector('.t-sheet [data-opens^="req-"]', { timeout: 15000 });
    const id = await page.locator('.t-sheet [data-opens^="req-"]').first().getAttribute('data-opens');
    await page.locator(`.t-sheet [data-opens="${id}"]`).click();
    const approve = page.locator(`.t-panel[data-layer="${id}"] [data-approve]`);
    if (!(await approve.count())) { pass('(the first request has no Approve… here)'); return; }
    await approve.click();
    await page.waitForSelector('.modal-backdrop');
    await page.locator('.modal-backdrop [data-close]').last().click();
    await page.waitForTimeout(300);
    if ((await shownPanel(page)) !== id) fail(label, 'Cancel closed the side sheet');
    else pass('Cancel keeps the side sheet');
    await approve.click();
    await page.waitForSelector('.modal-backdrop');
    await page.goBack();
    await page.waitForTimeout(400);
    if (await page.locator('.modal-backdrop').count()) fail(label, 'Back left the question open');
    else if ((await shownPanel(page)) !== id) fail(label, 'Back while asking closed the side sheet');
    else pass('Back while asking keeps the side sheet');
    await approve.click();
    await page.waitForSelector('.modal-backdrop');
    await page.locator('.modal-backdrop button[type=submit]').click();
    await page.waitForSelector('.t-undo', { timeout: 10000 });
    const text = (await page.locator('.t-undo').first().textContent()) || '';
    if (!/^Approved /.test(text.trim())) fail(label, `the result line reads "${text.trim()}"`);
    else pass(`the result line: ${text.trim()}`);
    if (await shownPanel(page)) fail(label, 'the side sheet is still open after the approval');
    if (await page.locator(`.t-sheet [data-opens="${id}"]`).count()) fail(label, 'the approved request is still on the list');
    else pass('the page is drawn again without it');
  } catch (e) {
    fail(label, e.message.split('\n')[0]);
  } finally {
    if (page.errors.length) fail(label, `page errors: ${page.errors.join(' | ')}`);
    await ctx.close();
  }
}

const server = await boot();
const browser = await chromium.launch();
try {
  for (const d of DASHBOARDS) for (const phone of [false, true]) await checkDashboard(browser, server.url, d, phone);
  await checkApproval(browser, server.url);
} catch (e) {
  fail('the check itself', e.stack || e.message);
} finally {
  await browser.close();
  await server.stop();
}
console.log(failures.length ? `\n${failures.length} failed:\n${failures.map((f) => `- ${f}`).join('\n')}` : '\nAll dashboard browser checks passed.');
process.exit(failures.length ? 1 : 0);

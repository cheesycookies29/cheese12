// Every page with awkward names, titles and amounts, in a real browser: `npm run test:browser` runs it after the
// dashboards' check (Playwright and its Chromium only; not part of `npm test`).
//
// The demo school is made, its records get the worst-case values (fixtures/worst-case.mjs), and for each kind of
// user every page of the sidebar is opened, and the first record on it, at a desk's and a phone's width:
//  - no page error, and the page does not scroll sideways;
//  - nothing sticks out of its card or is cut off without "…" (a table that scrolls inside its card is fine);
//  - an ordinary word is never split over two lines;
//  - no "undefined", "NaN", "[object Object]" or half a character on the page, and typed markup stays text.
// Options: --only=<username,username>   --plain (the demo school as it is)   --shots=<folder> (a picture of each page with a finding)
// Exits 1 with the findings listed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { makeAwkward } from './fixtures/worst-case.mjs';

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is needed: npm i -D playwright (then npx playwright install chromium).');
  process.exit(1);
}
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const USERS = [
  ['admin', ['/admin/']], ['registrar.demo', ['/', '/academic/']], ['dean.demo', ['/academic/']], ['teacher.demo', ['/lms/', '/chat/']],
  ['student.demo', ['/', '/lms/', '/documents/']], ['parent.demo', ['/lms/']], ['hr.demo', ['/hris/']], ['payroll.demo', ['/hris/']],
  ['accountant.demo', ['/finance/']], ['budget.demo', ['/finance/']], ['cashier.demo', ['/finance/']], ['supply.demo', ['/finance/']], ['head.demo', ['/finance/']],
].filter(([u]) => !arg('only') || arg('only').split(',').includes(u));
const WIDTHS = [['desk', { viewport: { width: 1280, height: 900 } }], ['phone', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true }]];

const port = 4900 + Math.floor(Math.random() * 90);
const url = `http://localhost:${port}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-worst-'));
const DB_FILE = path.join(dir, 'db.json');
let child;
async function start() {
  child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), DB_FILE, TZ: 'Asia/Manila' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${url}/healthz`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('ATLAS did not start.');
}
const stop = () => new Promise((r) => { child.once('exit', r); child.kill(); });
async function makeSchool() {
  await start();
  let cookie = '';
  for (const [p, body] of [['/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123', schoolName: 'Lancaster Academy', campusName: 'Main Campus' }], ['/api/admin/demo', {}]]) {
    const r = await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie, origin: url }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${p}: ${(await r.json()).error}`);
    cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ') || cookie;
  }
  await stop();
  if (!process.argv.includes('--plain')) fs.writeFileSync(DB_FILE, JSON.stringify(makeAwkward(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')))));
  await start();
}

// In the page: what is wrong with it, in words.
const look = () => {
  const found = [];
  const name = (el) => `${el.tagName.toLowerCase()}${[...el.classList].slice(0, 2).map((c) => `.${c}`).join('')} "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX)) return true; if (s.overflowX === 'hidden' && s.textOverflow === 'ellipsis') return true; } return false; };
  const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (over > 1) {
    const wide = [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !scrolls(el));
    const outer = wide.find((el) => !wide.includes(el.parentElement));
    found.push(`the page scrolls sideways by ${over}px${outer ? ` (${name(outer)} in ${outer.parentElement.tagName.toLowerCase()}.${[...outer.parentElement.classList].join('.')})` : ''}`);
  }
  if (document.querySelector('.worst-tag')) found.push('typed markup was read as markup');
  const text = document.body.innerText;
  for (const bad of [/\bundefined\b/, /\bNaN\b/, /\[object Object\]/, /\uFFFD/, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/]) {
    const m = text.match(bad);
    if (m) found.push(`the page says ${JSON.stringify(text.slice(Math.max(0, m.index - 20), m.index + 20))}`);
  }
  const seen = new Set();
  const say = (kind, el) => { const k = `${kind}: ${name(el)}`; const at = `${kind}${el.className}`; if (!seen.has(at) && seen.size < 6) { seen.add(at); found.push(k); } };
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('svg, #toast, .topbar, [hidden], .skip-link, .sr-only, .visually-hidden') || !el.clientWidth) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (!own) continue;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.position === 'fixed' || s.clip !== 'auto' || s.clipPath !== 'none') continue;
    const range = document.createRange();
    for (const n of el.childNodes) if (n.nodeType === 3) for (const m of n.data.matchAll(/[^\s\/@_-]+/g)) {
      const word = n.data.slice(0, m.index).match(/\S*$/)[0] + n.data.slice(m.index).match(/^\S*/)[0];
      if (word.length > 18 || !/^[\p{L}\d]+[.,:;]?$/u.test(word)) continue; // a longer one, or a code, may break
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      if (new Set([...range.getClientRects()].filter((q) => q.width).map((q) => Math.round(q.top))).size > 1) { say(`"${m[0]}" is split over two lines`, el); break; }
    }
    // Its own words only: a screen reader's label inside it is one pixel wide on purpose.
    const boxes = [...el.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()]; }).filter((q) => q.width && q.height);
    if (!boxes.length) continue;
    const r = { right: Math.max(...boxes.map((q) => q.right)) };
    if (r.right < 0) continue; // off to the side: the phone's closed drawer
    if (el.closest('.sidebar') && el.closest('.sidebar').getBoundingClientRect().right <= 0) continue;
    if (s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 2) say('cut off', el);
    if (scrolls(el) || s.textOverflow === 'ellipsis') continue;
    const card = el.closest('.badge, .btn, .card, .tile, .t-sheet, .modal, main');
    if (card && r.right > card.getBoundingClientRect().right + 2) say(`sticks out of ${card.classList[0] || 'the page'}`, el);
  }
  return found;
};

const findings = [];
let pages = 0;
async function visit(page, who, width, where) {
  page.errors.length = 0;
  await page.goto(url + where);
  await page.waitForFunction(() => { const m = document.querySelector('#view, main'); return m && m.innerText.trim().length > 20 && !/^Loading/.test(m.innerText.trim()); }, null, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(150);
  pages++;
  const found = [...await page.evaluate(look), ...page.errors.map((e) => `page error: ${e}`)];
  if (!found.length) return;
  findings.push(...found.map((f) => `${who}, ${width}, ${where}: ${f}`));
  if (arg('shots')) await page.screenshot({ path: path.join(arg('shots'), `${who}-${width}-${where.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.png`) });
}
async function checkUser(browser, [who, apps], [width, view]) {
  const ctx = await browser.newContext({ ...view, timezoneId: 'Asia/Manila' });
  try {
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(`${url}/`);
    const status = await page.evaluate(async ([username, password]) => (await fetch('/api/hub/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })).status, [who, who === 'admin' ? 'password123' : 'demo1234']);
    if (status !== 200) return findings.push(`${who}: could not sign in (${status})`);
    for (const app of apps) {
      await page.goto('about:blank');
      await visit(page, who, width, app);
      const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('#nav a[href*="#/"]')].map((a) => a.getAttribute('href')))]);
      for (const href of links) {
        const where = href.startsWith('#') ? app + href : href;
        if (!where.startsWith(app)) continue;
        await visit(page, who, width, where);
        // The first record listed on the page.
        const record = await page.evaluate(() => [...document.querySelectorAll('main .table a[href^="#/"], main a.list-item[href^="#/"], main a.tile[href^="#/"]')].map((a) => a.getAttribute('href'))[0] || null);
        if (record && !links.includes(record)) await visit(page, who, width, app + record);
      }
    }
  } catch (e) {
    findings.push(`${who}, ${width}: the check stopped: ${e.message.split('\n')[0]}`);
  } finally {
    await ctx.close();
  }
}

let browser;
try {
  await makeSchool();
  browser = await chromium.launch();
  const jobs = USERS.flatMap((u) => WIDTHS.map((w) => [u, w]));
  await Promise.all([1, 2, 3].map(async () => { while (jobs.length) await checkUser(browser, ...jobs.shift()); }));
} catch (e) {
  findings.push(`the check itself: ${e.stack || e.message}`);
} finally {
  await browser?.close();
  if (child && child.exitCode === null) await stop();
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log(findings.length ? `${pages} pages opened, ${findings.length} findings:\n${findings.map((f) => `- ${f}`).join('\n')}` : `${pages} pages opened with the ${process.argv.includes('--plain') ? 'demo' : 'worst-case'} school: nothing broken.`);
process.exit(findings.length ? 1 : 0);

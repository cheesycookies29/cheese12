// The top bar (as Lancaster CORE 0.79, "words, not icons"): Systems, Quick access, Chat, Notifications and Help as
// an icon and its word, no circles; Dark mode in the menu under your name once signed in; Help reachable at every
// width (on a phone from that menu); the counts white on the deep red; the brand line and focus ring readable in
// light and dark and in every brand preset. And the three fixes of CORE 0.78.1 that ATLAS shared: a DTR record
// added from the dialog goes to the employee chosen there, an employee's payslip sends only what the payslip
// shows, and white text sits on a deep red in dark mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { THEMES, contrast, mix } from '../shared/themes.js';
import { setup } from './support.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('public/css/styles.css');
const topbar = read('public/js/account/topbar.js');
const chat = read('public/js/account/chat.js');
const notif = read('public/js/account/notifications.js');
const shell = read('public/js/shell.js');
const tagOf = (src, id) => src.match(new RegExp(`<(?:button|a)[^>]*id="${id}"[^>]*>`))?.[0] || '';

test('each action is an icon and its word, and keeps its name for screen readers and its tooltip', () => {
  for (const [src, id, word] of [[topbar, 'sys-btn', 'Systems'], [topbar, 'quick-btn', 'Quick access'], [chat, 'chat-btn', 'Chat'], [notif, 'notif-btn', 'Notifications'], [shell, 'help-btn', 'Help']]) {
    const tag = tagOf(src, id);
    assert.match(tag, /class="top-act/, `#${id} is an action`);
    assert.match(tag, /title="/, `#${id} keeps its tooltip`);
    assert.match(tag, /aria-label="/, `#${id} keeps its name`);
    assert.ok(src.includes(`<span class="act-label">${word}</span>`), `#${id} says ${word}`);
  }
  assert.match(chat, /<span class="act-label">Chat<\/span><span class="notif-count" hidden><\/span><\/button>/, 'the count follows the word');
  assert.match(notif, /<span class="act-label">Notifications<\/span><span class="notif-count" hidden><\/span><\/button>/);
  // Under 1180 px the words go.
  assert.match(css, /@media \(max-width: 1179px\) \{\n {2}\.top-act \{ padding: 0 12px; \}\n {2}\.top-act \.act-label \{ display: none; \}/);
});

test('no circles are left in the top bar of any page', () => {
  const pages = ['index.html', 'share.html', ...readdirSync(new URL('../public', import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `${d.name}/index.html`)];
  for (const p of pages) {
    let html;
    try {
      html = read(`public/${p}`);
    } catch {
      continue;
    }
    const bar = html.slice(html.indexOf('<header class="topbar">'), html.indexOf('</header>'));
    if (bar) assert.doesNotMatch(bar, /round-btn/, p);
  }
  for (const src of [topbar, chat, notif, shell]) assert.doesNotMatch(src, /class="round-btn(?: notif-btn)?" id="(sys|quick|chat|notif|help|theme)-btn/);
  const act = css.match(/\n\.top-act \{([^}]*)\}/)?.[1] || '';
  for (const rule of ['border: 0', 'border-radius: 0', 'background: none']) assert.ok(act.includes(rule), rule);
  assert.match(css, /\.topbar > \.top-pop-wrap \{ align-self: stretch;/, 'the full height of the bar');
});

test('Dark mode is in the menu under your name at every width; Help is there on a phone', () => {
  assert.match(topbar, /<button type="button" role="menuitem" id="theme-item">\$\{themeItem\(\)\}<\/button>/, 'not phone-only');
  assert.match(topbar, /id="help-item" class="phone-only">\$\{icon\('help'\)\} Help &amp; guides<\/a>/);
  assert.match(topbar, /document\.getElementById\('theme-btn'\)\?\.setAttribute\('hidden', ''\)/, 'the top bar\'s own button goes once signed in');
  assert.match(css, /@media \(max-width: 600px\) \{[^}]*#theme-btn \{ display: none; \}\n {2}\.topbar:has\(#user-box \.user-btn\) #help-btn \{ display: none; \}/);
  assert.match(css, /\.top-act \{ padding: 0 9px; min-width: 44px;/, '44 px targets on a phone');
});

test('hover and keyboard focus: a 2 px brand line at the bottom, a faint tint, a focus ring; no movement', () => {
  for (const on of [":is\\(:focus-visible, \\[aria-expanded='true'\\]\\)", ':hover']) assert.match(css, new RegExp(`\\.top-act${on} \\{[^}]*background: var\\(--brand-softer\\);[^}]*box-shadow: inset 0 -2px 0 var\\(--brand-text\\)`));
  assert.match(css, /\.top-act:focus-visible::after \{[^}]*border: 2px solid var\(--brand-text\)/);
  assert.match(css, /\.top-act:focus-visible \{ outline: 2px solid transparent;/, 'contrast themes still get an outline');
  assert.match(css, /\.topbar \.user-btn:focus-visible \{ outline: 2px solid var\(--brand-text\)/);
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{ \.top-act \{ transition:/, 'transitions only when motion is welcome');
});

test('the line, the ring and the words are readable in light and dark, in every brand preset; counts and danger fills too', () => {
  const light = { surface: '#ffffff', text: '#1e1e1e', text2: '#374151' };
  const dark = { surface: '#111827', text: '#e5e7eb', text2: '#cbd5e1' };
  for (const [name, { brand }] of Object.entries(THEMES)) {
    for (const [mode, t, brandText, tintShare] of [['light', light, brand, 0.04], ['dark', dark, mix(brand, '#ffffff', 0.55), 0.14]]) {
      const tint = mix(brand, t.surface, 1 - tintShare); // color-mix(in srgb, brand N%, surface)
      for (const bg of [t.surface, tint]) {
        assert.ok(contrast(brandText, bg) >= 3, `${name} ${mode}: line and ring ${brandText} on ${bg}`);
        assert.ok(contrast(t.text2, bg) >= 4.5 && contrast(t.text, bg) >= 4.5, `${name} ${mode}: words on ${bg}`);
      }
      assert.ok(contrast(brandText, tint) >= 4.5, `${name} ${mode}: an open action's word in the brand colour`);
    }
  }
  const fills = [...css.matchAll(/--danger-fill:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1]);
  assert.equal(fills.length, 2, 'light and dark');
  for (const f of fills) assert.ok(contrast('#ffffff', f) >= 4.5, f);
  for (const sel of ['.btn.danger', '#toast.error', '.notif-btn .notif-count']) assert.match(css, new RegExp(`${sel.replace(/[.#]/g, (c) => `\\${c}`)} \\{[^}]*background: var\\(--danger-fill\\)`), sel);
});

test('CORE 0.78.1 fixes: a DTR record goes to the employee chosen; a payslip sends only what it shows', async () => {
  assert.match(read('public/js/hris/views/time.js'), /employeeId: entry\.id \? entry\.employeeId : fd\.get\('employeeId'\) \|\| entry\.employeeId/);
  // The payslip: the run's totals, other employees' payslips and who finalized it stay with payroll.
  const env = setup({ today: '2026-11-20', options: { rateLimits: 'off' } });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const run = env.db.data.payrollRuns.find((r) => r.status === 'finalized' && r.payslips.length > 1);
  const teacher = env.client();
  await teacher.post('/api/hub/login', { username: 'teacher.demo', password: 'demo1234' });
  const mine = await teacher.get('/api/hris/me/payslips');
  const one = mine.find((p) => p.runId === run.id) || mine[0];
  const got = await teacher.get(`/api/hris/me/payslips/${one.runId}`);
  assert.deepEqual(Object.keys(got.run).sort(), ['campusName', 'id', 'kind', 'name', 'payDate', 'payFrequency', 'periodEnd', 'periodStart', 'status', 'system', 'year']);
  assert.equal(got.payslip.employeeId, env.db.data.users.find((u) => u.username === 'teacher.demo').employeeId);
});

// Ink (as CORE 0.81): the bar is a warm near-black (lighter than the page in dark mode); its words, the muted lines
// and the hover line stay readable on it, whatever the school's colour; the menus keep their own colours.
test('the Ink top bar: readable words on it in light and dark, a brand-tinted hover line for every preset', () => {
  const line = (sel) => css.split('\n').find((l) => l.startsWith(`${sel} { --hd-bg:`)) || '';
  const tok = (sel, name) => line(sel).match(new RegExp(`--${name}: (#[0-9a-f]{6})`, 'i'))?.[1];
  for (const sel of [':root', ":root[data-theme='dark']"]) {
    const bg = tok(sel, 'hd-bg');
    assert.ok(bg, `--hd-bg in ${sel}`);
    for (const name of ['hd-text', 'hd-muted']) {
      const fg = tok(sel, name) || tok(':root', name);
      assert.ok(contrast(fg, bg) >= 4.5, `${name} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
    }
    assert.ok(contrast('#ffffff', bg) >= 4.5, `white on ${bg}`);
    // The hover line: 35% of the school's colour with white, at least 3 : 1 on the bar.
    for (const { brand } of Object.values(THEMES)) assert.ok(contrast(mix(brand, '#ffffff', 0.65), bg) >= 3, `hover line for ${brand} on ${bg}`);
  }
  assert.doesNotMatch(css, /\.topbar \{ background: var\(--hd-bg\);[^}]*[;{] *color:/, 'nothing sets the bar\'s own text colour');
  assert.match(shell, /img\.src = seal \|\| markSrc\(true\);/, 'the ATLAS mark for dark backgrounds');
  for (const p of ['index.html', 'hris/index.html', 'lms/index.html', 'help/index.html', 'chat/index.html']) assert.match(read(`public/${p}`), /<img id="brand-logo" src="\/img\/brand\/atlas-mark-dark\.svg"/, p);
});

test('no system or tool codes on screen (as CORE 0.81): they stay in the data', () => {
  const hub = read('public/js/hub/app.js');
  assert.doesNotMatch(hub, /sys-code|tool-badge|\$\{s\.short\}|\$\{t\.code\}/);
});

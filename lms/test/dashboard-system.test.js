// The dashboards' design system stays one system: css/dashboard.css draws every .t-* component and js/dash.js
// writes its markup. A module that needs something new adds a component or a variant there, instead of restyling
// one in its own CSS or with an inline style (which the next dashboard would copy).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast, readableOn } from '../shared/themes.js';

const LMS = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(LMS, p), 'utf8');
const walk = (dir, ext) => readdirSync(join(LMS, dir), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (e.name === 'vendor' ? [] : walk(join(dir, e.name), ext)) : e.name.endsWith(ext) ? [join(dir, e.name)] : []);
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

// The dashboard views: every script that builds with dash.js.
const VIEWS = walk('public/js', '.js').filter((f) => !f.endsWith('dash.js') && /from '(?:\.\.\/)+dash\.js'/.test(read(f)));
const MODULE_CSS = walk('public/css', '.css').filter((f) => !f.endsWith('dashboard.css'));

test('the dashboard views are found', () => {
  for (const v of ['academic/views/dashboard.js', 'admin/views/dashboard.js', 'finance/views/dashboard-parts.js', 'hris/views/dashboard.js', 'hris/views/payroll-dashboard.js', 'hris/views/self.js', 'hub/app.js', 'portal/views/guardian.js', 'portal/views/home.js']) {
    assert.ok(VIEWS.some((f) => f.endsWith(v)), v);
  }
});

test('no inline style in dashboard markup but a width or a custom property', () => {
  // A line is dashboard markup when it carries a .t-* class or calls a dash.js helper.
  const dashLine = /\bt-[a-z]|\b(?:sheet|group|line|block|say|rows|row|dates|bars|meter|splitMeter|weight|stats|val|panel|clear|note|passedOn|undoLine|fold)\(/;
  const bad = [];
  for (const f of VIEWS) {
    read(f).split('\n').forEach((text, i) => {
      if (!dashLine.test(text)) return;
      for (const [, style] of text.matchAll(/style="([^"]*)"/g)) {
        const decls = style.split(';').map((d) => d.trim()).filter(Boolean);
        if (!decls.every((d) => /^(?:width|--[\w-]+)\s*:/.test(d))) bad.push(`${relative(LMS, join(LMS, f))}:${i + 1} style="${style}"`);
      }
    });
  }
  assert.deepEqual(bad, [], 'spacing and layout belong in css/dashboard.css (a rule between components, or a class)');
});

// Selectors in a module's CSS that may name a .t-* class: the ATLAS home's own pieces placed in its head and strip.
const ALLOWED = new Set(['.hub-main > .t-dash', '.hub-head .t-head-act', '.hub-head .t-head-act .t-btn', '.t-systems .hub-pin', '.t-systems .hub-soon']);
// Split a selector list on its top-level commas, and drop :not(…) (an exclusion styles nothing).
function selectors(prelude) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of prelude) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => {
    let t = s.trim();
    for (let at = t.indexOf(':not('); at >= 0; at = t.indexOf(':not(')) {
      let d = 0;
      let end = at + 4;
      for (; end < t.length; end++) {
        if (t[end] === '(') d++;
        if (t[end] === ')' && !--d) break;
      }
      t = t.slice(0, at) + t.slice(end + 1);
    }
    return t.replace(/\s+/g, ' ');
  });
}
const preludes = (css) => [...noComments(css).matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((p) => !p.startsWith('@') && !/^(?:from|to|\d+%)$/.test(p));

test('module CSS does not restyle the dashboard components', () => {
  const bad = [];
  for (const f of MODULE_CSS) {
    for (const p of preludes(read(f))) for (const s of selectors(p)) if (/\.t-[a-z]/.test(s) && !ALLOWED.has(s)) bad.push(`${f}: ${s}`);
  }
  assert.deepEqual(bad, [], 'make it a component or a variant in css/dashboard.css');
});

test('one sheet per dashboard view', () => {
  // A view draws one sheet; these files hold more than one view or state, each drawing one.
  const MORE = {
    'public/js/hub/app.js': 3, // the home: loaded, could not be read, and reading
    'public/js/portal/views/guardian.js': 2, // the parent's Learn: reading, and loaded
    'public/js/portal/views/home.js': 2, // Learn: the student's "To do", the teacher's "Waiting for you"
  };
  for (const f of VIEWS) {
    const n = (read(f).replace(/^\s*\/\/.*$/gm, '').match(/\bsheet\(/g) || []).length;
    assert.ok(n <= (MORE[f] ?? 1), `${f} calls sheet() ${n} times`);
  }
});

test('every .t-* class in the CSS is used by a page', () => {
  const css = [...MODULE_CSS, 'public/css/dashboard.css'].map((f) => noComments(read(f))).join('\n');
  const classes = new Set([...css.matchAll(/\.(t-[a-z0-9-]+)/g)].map((m) => m[1]));
  const pages = [...walk('public', '.js'), ...walk('public', '.html'), ...walk('server', '.js')].map(read).join('\n');
  const unused = [...classes].filter((c) => !new RegExp(`(^|[^\\w-])${c}(?![\\w-])`).test(pages));
  assert.deepEqual(unused, [], 'delete the rule, or use the class');
});

test('dashboard.css: one phone block, no rule written twice, every font size a type token', () => {
  const css = noComments(read('public/css/dashboard.css'));
  assert.equal((css.match(/@media \(max-width: 760px\)/g) || []).length, 1);
  // Rules outside any at-rule, and rules inside the phone block: no selector twice in either.
  const phone = css.slice(css.indexOf('@media (max-width: 760px)'));
  const top = css.replace(/@[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  for (const part of [top, phone.slice(phone.indexOf('{') + 1)]) {
    const seen = new Set();
    for (const p of preludes(part)) {
      assert.ok(!seen.has(p), `${p} is declared twice`);
      seen.add(p);
    }
  }
  const sizes = [...css.matchAll(/font(?:-size)?:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => v !== 'inherit');
  assert.ok(sizes.length > 30);
  for (const v of sizes) assert.match(v, /var\(--t-fs-[a-z-]+\)/, `font size ${v}`);
});

test('gold marks dates only: a true gold, apart from the amber of "soon", readable on the desk and the sheet', () => {
  const css = read('public/css/dashboard.css');
  const light = css.match(/--t-gold-ink: var\(--t-gold-light, (#[0-9a-f]{6})\)/)[1];
  const dark = css.match(/--t-gold-ink: var\(--t-gold-dark, (#[0-9a-f]{6})\)/)[1];
  for (const bg of ['#f5f5f5', '#ffffff']) assert.ok(contrast(light, bg) >= 4.5, `light gold on ${bg}`);
  for (const bg of ['#0b1120', '#162032', '#1f293a']) assert.ok(contrast(dark, bg) >= 4.5, `dark gold on ${bg}`);
  // "Soon" on a date list is amber with its word, never gold.
  assert.match(css, /\.t-date \.t-soon \{ color: var\(--warn\);/);
  assert.doesNotMatch(css, /\.t-soon[^{]*\{[^}]*--t-gold-ink/);
  // A school's own accent: the gold follows it by contrast (shell.js), for light and dark.
  const shell = read('public/js/shell.js');
  assert.match(shell, /setProperty\('--t-gold-light', readableOn\(b\.accent, GOLD_ON\.light, 4\.5\)\)/);
  assert.match(shell, /setProperty\('--t-gold-dark', readableOn\(b\.accent, GOLD_ON\.dark, 4\.5, true\)\)/);
  for (const accent of ['#ffd400', '#7dd3fc', '#f97316']) {
    assert.ok(contrast(readableOn(accent, '#f5f5f5', 4.5), '#f5f5f5') >= 4.5, accent);
    assert.ok(contrast(readableOn(accent, '#1f293a', 4.5, true), '#1f293a') >= 4.5, accent);
  }
});

test('dates(): the weekday under the numeral when the head names the month, the month when it does not or the list spans months', async () => {
  const { dates, monthOf } = await import('../public/js/dash.js');
  const dec = [{ date: '2026-12-18', title: 'A' }, { date: '2026-12-24', title: 'B' }];
  const span = [{ date: '2026-12-30', title: 'A' }, { date: '2027-01-04', title: 'B' }];
  const unders = (h) => [...String(h).matchAll(/<small><span class="sr-only"> <\/span>([^<]*)<\/small>/g)].map((m) => m[1]);
  assert.equal(monthOf(dec), 'December');
  assert.equal(monthOf(span), '');
  assert.deepEqual(unders(dates(dec, { monthInHead: true })), ['Fri', 'Thu']);
  assert.deepEqual(unders(dates(dec)), ['Dec', 'Dec']);
  assert.deepEqual(unders(dates(span, { monthInHead: true })), ['Dec', 'Jan']);
  // a time keeps what it is given
  assert.deepEqual(unders(dates([{ day: '9:30', sub: 'AM', time: true, title: 'Class' }])), ['AM']);
});

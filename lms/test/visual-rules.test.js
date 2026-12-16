// Visual rules that can be checked by reading the shipped CSS and browser code: printing from dark mode,
// one "on" colour, paper inks, dates that do not wrap, icons instead of "+" and emoji.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const css = read('public/css/styles.css');
const sheets = ['styles', 'finance', 'academic', 'hris', 'forms', 'documents', 'help', 'finance-routing'].map((n) => [n, read(`public/css/${n}.css`)]);
const jsFiles = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : jsFiles(`${dir}/${e.name}`)) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));

test('printing from dark mode: the dark theme is for screens only, so paper gets the light tokens', () => {
  // The dark token block sits inside @media screen; nothing outside it sets the theme tokens for dark.
  assert.match(css, /@media screen \{\n:root\[data-theme='dark'\] \{\n {2}--bg:/);
  const outside = css.replace(/@media screen \{\n:root\[data-theme='dark'\] \{[\s\S]*?\n\}\n\}/, '');
  assert.doesNotMatch(outside, /^:root\[data-theme='dark'\] \{[^}]*--(success|warn|danger|info|brand-text|brand-soft|surface|text):/m);
  // Scroll hints, buttons, filters and tabs stay on the screen.
  const print = css.slice(css.indexOf('/* Print: paper is always light'));
  assert.match(print, /\.btn:not\(\.print-keep\), \.toolbar, \.tabs, \.page-head \.actions, \.row-actions[^{]*\{ display: none !important; \}/);
  assert.match(print, /\.table-scroll, \.scroll-x \{ overflow: visible !important; background: none !important;/);
  assert.match(read('public/css/finance.css'), /@media print \{ \.finance-app \.table-scroll, :root\[data-theme='dark'\] \.finance-app \.table-scroll \{ background: none; \} \}/);
});

test('wide Finance reports print on A4 landscape', () => {
  assert.match(read('public/css/finance.css'), /\.f-landscape \{ page: f-landscape; \}[\s\S]*@page f-landscape \{ size: A4 landscape;/);
  assert.match(read('public/js/finance/views/planning.js'), /mount\(el, html`<div class="f-landscape">\n\s*\$\{pageHead\('Plan vs budget'/);
  assert.match(read('public/js/finance/views/print.js'), /doc\.tables\.some\(\(t\) => t\.columns\.length > 7\) \? 'f-landscape'/);
});

test('one "on" colour: filled states use --brand-fill, which dark mode lifts; the active tab line is readable in dark', () => {
  assert.match(css, /--brand-fill: var\(--brand\);/);
  assert.match(css, /--brand-fill: var\(--brand-btn-dark, /);
  assert.match(css, /\.btn\.primary \{ background: var\(--brand-fill\);/);
  for (const [name, text] of sheets) {
    const raw = text.split('\n').filter((l) => /background: var\(--brand\);[^}]*color: var\(--brand-ink\)/.test(l));
    assert.deepEqual(raw, [], `${name}.css: a filled state with --brand and --brand-ink (use --brand-fill and --brand-fill-ink)`);
  }
  assert.match(css, /\.tabs a\.active \{ color: var\(--brand-text\); border-bottom-color: var\(--brand-text\); \}/);
});

test('paper: forms shown on a card take the theme inks; documents keep one set of paper inks', () => {
  const fin = read('public/css/finance.css');
  for (const sel of ['.f-sub', '.f-small', '.f-appendix', '.f-head h1, .f-head h2']) { // a form's title is an h2 under the page's h1
    const rule = fin.split('\n').find((l) => l.startsWith(`${sel} {`));
    assert.ok(rule, sel);
    assert.doesNotMatch(rule, /color: #/, `${sel} has a fixed ink`);
  }
  assert.match(css, /--paper-ink: #1e1e1e;/);
  assert.match(css, /\.document \{\n[^}]*--text: var\(--paper-ink\);/);
  const paper = read('public/css/academic.css').split('\n').filter((l) => /^\.(document|doc-|sf-)/.test(l));
  assert.deepEqual(paper.filter((l) => /#(1e1e1e|333|555|d9d9d9)\b/i.test(l)), [], 'academic.css paper rules use the paper tokens');
});

test('dates never wrap in the middle; a wrapped link button keeps its alignment; a fieldset has no browser border', () => {
  assert.match(read('public/js/ui.js'), /toLocaleDateString\('en-PH', opts\)\.replace\(\/ \/g, '\\u00a0'\)/);
  assert.match(css, /^\.link \{[^}]*text-align: inherit;/m);
  assert.match(css, /fieldset\.plain, fieldset\.field \{ border: 0; padding: 0; margin: 0; min-width: 0; \}/);
});

test('icons, not characters: no "+ Add" buttons, no emoji in the views', () => {
  for (const f of jsFiles('public/js')) {
    const text = read(f);
    assert.doesNotMatch(text, /<button[^>]*class="btn[^"]*"[^>]*>\+ /, `${f}: a "+ " button (use icon('plus'))`);
    assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}]/u, `${f}: an emoji (use the icon set)`);
  }
});

// (Finance → Find a document is a search page, not a filter row: its button stays Find.)
test('list filters: the button that applies them is called Show', () => {
  for (const f of jsFiles('public/js').filter((x) => /\/views\//.test(x))) {
    const text = read(f);
    const m = text.match(/<form class="toolbar(?! find-bar)[^"]*"[^>]*>(?:(?!<\/form>)[\s\S])*?<button class="btn[^"]*">(?:\$\{icon\([^)]*\)\} )?(Find|Filter|Apply|Go)<\/button>/);
    assert.equal(m, null, `${f}: a filter button called ${m?.[1]}`);
  }
});

// The pictures of modules, tools, integrations and Admin tiles (0.78): Phosphor Icons in the duotone
// weight, vendored as data (public/js/vendor/phosphor-duotone.js, MIT), drawn by glyph() in icons.js
// with the outline in the text colour and the second tone in the company's accent; and the clean tiles
// (no coloured stripes, no gradient icon boxes, one hover that keyboard focus shares).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MODULES, TOOLS, INTEGRATIONS, ROADMAP } from '../shared/modules.js';
import { PH } from '../public/js/vendor/phosphor-duotone.js';
import { GLYPHS, glyphSvg, iconSvg } from '../public/js/icons.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const launcher = read('../public/js/views/launcher.js');
// The Admin tiles of the CORE home name their picture in the list `admin` (['/admin/users', 'user-gear', …]).
const adminTiles = [...launcher.matchAll(/\['\/admin\/[a-z]+', '([a-z-]+)', '([^']+)'/g)].map((m) => ({ glyph: m[1], name: m[2] }));
const roles = [...MODULES, ...TOOLS, ...INTEGRATIONS, ...ROADMAP];

test('GIVEN every module, tool, integration, roadmap item and Admin tile WHEN its picture is looked up THEN it is a vendored Phosphor duotone icon', () => {
  assert.equal(adminTiles.length, 4, 'the four Admin tiles of the CORE home');
  for (const r of [...roles, ...adminTiles, { name: 'Admin panel', glyph: 'shield-check' }]) {
    assert.ok(Object.hasOwn(PH, r.glyph), `${r.name}: ${r.glyph} is vendored`);
    assert.ok(GLYPHS.includes(r.glyph));
    const svg = glyphSvg(r.glyph, 20);
    assert.match(svg, /^<svg class="ic ic-duo" width="20" height="20" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false"><path class="t" d="/, r.glyph);
    assert.ok(svg.includes(PH[r.glyph]), `${r.glyph} draws its own picture, not the stand-in`);
  }
  // A name that is not vendored (CORE's old line-icon names) draws the stand-in, never markup from the name.
  assert.equal(glyphSvg('chart'), glyphSvg('squares-four'));
  assert.equal(glyphSvg('__proto__'), glyphSvg('squares-four'));
  // CORE's own line icons stay as they were for the UI: same names, still drawn with a stroke.
  for (const n of ['users', 'chart', 'layers', 'building', 'code', 'laptop']) assert.match(iconSvg(n), /stroke-width="1.75"/);
});

test('GIVEN the vendored file WHEN read THEN it is Phosphor 2.1.1 under its MIT licence, as data: two paths per icon, the tone marked class="t" first', () => {
  const src = read('../public/js/vendor/phosphor-duotone.js');
  assert.match(src, /Phosphor Icons 2\.1\.1/);
  assert.match(src, /https:\/\/github\.com\/phosphor-icons\/core/);
  assert.match(src, /MIT License/);
  const licence = read('../public/js/vendor/phosphor-duotone.LICENSE.txt');
  assert.match(licence, /^MIT License/);
  assert.match(licence, /Copyright \(c\) 2023 Phosphor Icons/);
  for (const [name, body] of Object.entries(PH)) {
    assert.match(name, /^[a-z]+(-[a-z]+)*$/, name);
    assert.match(body, /^<path class="t" d="[-0-9.MmLlHhVvCcSsQqTtAaZz ]+"\/><path d="[-0-9.MmLlHhVvCcSsQqTtAaZz ]+"\/>$/, `${name}: only two paths, tone first`);
  }
});

test('GIVEN the six new meanings WHEN the modules and integrations are read THEN each has its picture, and no two share one', () => {
  const by = Object.fromEntries(roles.map((r) => [r.id, r.glyph]));
  assert.deepEqual(
    [by.crm, by.projects, by.finance, by.procurement, by.coderabbit, by.philgeps],
    ['handshake', 'kanban', 'calculator', 'shopping-cart', 'git-pull-request', 'bank'],
  );
  assert.deepEqual([by.hr, by.assets, by.helpdesk, by.documents, by.csuite, by.pdf, by.customapp, by.microsoft365, by.googlecloud, by.replication],
    ['users', 'laptop', 'headset', 'folder-simple', 'gauge', 'file-pdf', 'confetti', 'envelope-simple', 'cloud', 'database']);
  const own = [...MODULES, ...TOOLS, ...INTEGRATIONS, ROADMAP.find((x) => x.id === 'replication')].map((r) => r.glyph);
  assert.equal(new Set(own).size, own.length, 'one picture per module, tool and integration');
  // Users & Access no longer repeats HR's picture; no Admin tile repeats a module's.
  assert.equal(adminTiles.find((t) => t.name === 'Users & Access').glyph, 'user-gear');
  for (const t of adminTiles) assert.ok(!own.includes(t.glyph), `${t.name} has a picture of its own`);
});

test('GIVEN the screens that draw a module, tool or integration WHEN read THEN they draw its picture with glyph(), never with a line icon', () => {
  const files = ['../public/js/app.js', '../public/js/views/launcher.js', '../public/js/views/profile.js', '../public/js/views/admin/modules.js', '../public/js/views/admin/dashboard.js', '../public/js/views/pdf-studio.js'];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /icon\([a-z]+\.glyph/, `${f}: a module glyph through icon()`);
    assert.match(src, /glyph\([a-z]+\.glyph|glyph\('[a-z-]+'/, `${f} uses glyph()`);
  }
  assert.match(read('../public/js/app.js'), /class="mod-ic">\$\{glyph\(m\.glyph, 18\)\}/, 'the side menu\'s module header');
  assert.match(read('../public/js/views/pdf-studio.js'), /class="ps-logo">\$\{glyph\('file-pdf', 22\)\}/, 'PDF Studio\'s title');
});

// Every rule of the stylesheet with one selector per entry (rules inside @media included), comments removed.
const rules = () => {
  const css = read('../public/css/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = m[1].trim().split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
    for (const sel of selectors) out.push({ sel, body: m[2] });
  }
  return out;
};
const TILE = /\.(sys-card|sys-mini|tile|fm-card|pm-fav-card|admin-tile|admin-panel-card|mod-tile|int-card|int-mini|tool-card|tool-mini)\b/;

test('GIVEN the stylesheet WHEN the tiles are read THEN none draws a coloured edge stripe, a gradient or a glow, and no icon box is a gradient', () => {
  const all = rules();
  for (const { sel, body } of all) {
    if (TILE.test(sel)) {
      assert.ok(!/::?(before|after)\b/.test(sel) || !/content:/.test(body), `${sel} draws a stripe`);
      assert.doesNotMatch(body, /gradient\(/, `${sel} has a gradient`);
      assert.doesNotMatch(body, /box-shadow:[^;]*(color-mix|var\(--accent|var\(--int)/, `${sel} has a coloured glow`);
    }
    if (/\.(sys-ic|mod-ic|ic-box|ps-logo)\b/.test(sel)) {
      assert.doesNotMatch(body, /gradient\(/, `${sel} is a gradient icon box`);
      assert.doesNotMatch(body, /box-shadow:[^;]*(color-mix|var\(--accent)/, `${sel} glows`);
    }
  }
  // The tone is the company's accent, in light and dark mode; the tiles' icon boxes a faint brand tint.
  const css = read('../public/css/styles.css');
  assert.match(css, /--ic-tone: var\(--accent\);/);
  assert.match(css, /\.ic-duo \.t \{ fill: var\(--ic-tone\); opacity: var\(--ic-tone-o\); \}/);
  assert.match(css, /\.sys-ic \{[^}]*background: var\(--tile-ic-bg\);[^}]*color: var\(--brand-text\);/);
});

test('GIVEN a tile that opens something WHEN it has keyboard focus THEN it gets the hover highlight and a focus ring, and reduced motion drops the lift', () => {
  const all = rules();
  const hasRule = (sel, re) => all.some((r) => r.sel === sel && re.test(r.body));
  for (const t of ['a.sys-card', 'a.sys-mini', '.admin-tile', '.admin-panel-card']) {
    assert.ok(hasRule(`${t}:focus-visible`, /outline: 2px solid/), `${t}: a focus ring`);
    assert.ok(hasRule(`${t}:focus-visible`, /border-color: var\(--tile-hover-line\)[\s\S]*transform: translateY\(-2px\)/), `${t}: the hover highlight on focus`);
    assert.ok(hasRule(`${t}:hover`, /border-color: var\(--tile-hover-line\)/), `${t}: the same on hover`);
  }
  assert.ok(hasRule('.menu-pop a.mod-tile:focus-visible', /outline: 2px solid/), 'the modules menu: a focus ring');
  assert.ok(all.some((r) => r.sel === '.menu-pop a.mod-tile:is(:hover, :focus-visible)' && /background: var\(--tile-hover-bg\)/.test(r.body)), 'the modules menu: the highlight');
  const css = read('../public/css/styles.css');
  const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join('\n');
  assert.match(reduced, /a\.sys-card:is\(:hover, :focus-visible\)[\s\S]*\{ transform: none; \}/, 'no lift when motion is reduced');
});

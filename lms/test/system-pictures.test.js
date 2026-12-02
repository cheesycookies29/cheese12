// The pictures of the systems, tools and Admin tiles (Phosphor duotone, as Lancaster CORE 0.78) and the clean tiles:
// every system and tool names a picture that exists, the vendored file carries its MIT licence, the second tone
// takes the school's accent, tiles have no coloured edge stripes or per-system colours, and hover and keyboard
// focus share one highlight (with a focus ring, and no lift under reduced motion).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SYSTEMS, TOOLS } from '../shared/systems.js';
import { FORMS_TOOL } from '../shared/forms.js';
import { PH } from '../public/js/vendor/phosphor-duotone.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../public/css/styles.css');

test('every system and tool names a picture that exists; each picture has its second tone', () => {
  for (const x of [...SYSTEMS, ...TOOLS, FORMS_TOOL]) assert.ok(Object.hasOwn(PH, x.glyph), `${x.id || x.product}: ${x.glyph}`);
  const names = [...SYSTEMS, ...TOOLS, FORMS_TOOL].map((x) => x.glyph);
  assert.equal(new Set(names).size, names.length, 'no two systems or tools share a picture');
  for (const [name, svg] of Object.entries(PH)) {
    assert.match(svg, /class="t"/, `${name}: the second tone`);
    assert.doesNotMatch(svg, /opacity|<script|href|on\w+=/i, name);
  }
  assert.ok(PH['squares-four'], 'the picture for an unknown name');
  // The Admin tiles on the home page and the Admin panel's shield.
  const hub = read('../public/js/hub/app.js');
  for (const name of [...hub.matchAll(/\['\/(?:admin|help)[^']*', '([a-z-]+)'/g)].map((m) => m[1]).concat('shield-check')) assert.ok(PH[name], name);
  assert.doesNotMatch(hub, /class="sys-ic">\$\{icon\(/, 'the home page draws systems with glyph()');
});

test('the vendored pictures carry the MIT licence of Phosphor Icons', () => {
  assert.match(read('../public/js/vendor/phosphor-duotone.LICENSE.txt'), /MIT License[\s\S]*Copyright \(c\) 2023 Phosphor Icons/);
  assert.match(read('../public/js/vendor/phosphor-duotone.js'), /^\/\*! Phosphor Icons 2\.1\.1[\s\S]*MIT License/);
});

test('clean tiles: no edge stripes or colours of their own; one hover and focus; the second tone in the accent', () => {
  for (const sel of ['.tile', '.sys-card', '.sys-mini', '.sys-card.tool-card', '.sys-mini.tool-mini', '.sys-card.soon', '.sys-mini.soon']) {
    assert.ok(!css.includes(`\n${sel}::before`), `${sel}::before`);
  }
  assert.doesNotMatch(css, /data-system='rex'|--int-deep|\.int-red|\.int-blue/);
  assert.match(css, /a\.sys-card:hover, a\.sys-card:focus-visible[\s\S]{0,300}border-color: var\(--tile-hover-line\)/);
  assert.match(css, /a\.sys-card:focus-visible, a\.sys-mini:focus-visible, a\.admin-tile:focus-visible[^{]*\{ outline: 2px solid var\(--brand-text\)/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n {2}\.sys-card, \.sys-mini, \.admin-tile[\s\S]{0,300}transform: none/);
  assert.match(css, /\.ic-duo \.t \{ fill: var\(--ic-tone\); opacity: var\(--ic-tone-o\); \}/);
  assert.match(css, /--ic-tone: var\(--accent\);/);
  // Light and dark both set the tile tokens.
  assert.equal((css.match(/--tile-hover-line:/g) || []).length, 2);
});

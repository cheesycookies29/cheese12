// Integrations on the CORE home (0.49): Microsoft 365, Google Cloud, CodeRabbit and (0.69) PhilGEPS, all coming soon,
// in their own area under Your modules; none can be opened, pinned or turned on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { INTEGRATIONS, MODULES, PINNABLE, SWITCHABLE } from '../shared/modules.js';
import { PH } from '../public/js/vendor/phosphor-duotone.js';

test('the integrations are Microsoft 365, Google Cloud, CodeRabbit and PhilGEPS, all coming soon', () => {
  assert.deepEqual(INTEGRATIONS.map((i) => i.name), ['Microsoft 365', 'Google Cloud', 'CodeRabbit', 'PhilGEPS']);
  assert.ok(INTEGRATIONS.every((i) => i.status === 'soon' && i.description && i.tagline && i.glyph));
  // The chips on each card (0.50). Since 0.78 they take the company's colours like every tile, with no
  // colour of their own (0.50 gave each a hue: blue, teal, orange, indigo).
  assert.ok(INTEGRATIONS.every((i) => Array.isArray(i.features) && i.features.length >= 2));
  assert.ok(INTEGRATIONS.every((i) => !('accent' in i)), 'no colour of their own');
  const css = fs.readFileSync(new URL('../public/css/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.int-(blue|teal|orange|indigo|red) \{|var\(--int[-)]/, 'no integration hues left in the stylesheet');
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.int-dot \{ animation: none/, 'the moving dot stops when motion is reduced');
  assert.equal(new Set(INTEGRATIONS.map((i) => i.code)).size, INTEGRATIONS.length, 'codes are unique');
  for (const i of INTEGRATIONS) {
    assert.ok(!MODULES.some((m) => m.id === i.id), `${i.id} is not a module`);
    assert.ok(!PINNABLE.includes(i.id) && !SWITCHABLE.includes(i.id));
  }
  // Each has its picture among the vendored Phosphor icons (0.78; test/module-icons.test.js checks them all).
  for (const i of INTEGRATIONS) assert.ok(Object.hasOwn(PH, i.glyph), `icon ${i.glyph}`);
});

test('the CORE home lists them in the roadmap row at the end, with nothing to open (0.87, QA HL-01)', () => {
  const home = fs.readFileSync(new URL('../public/js/views/launcher.js', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /id="int-section"|intCard|intMini/, 'no longer cards beside the modules');
  assert.match(home, /<details class="roadmap" id="roadmap"/);
  assert.ok(home.indexOf('${roadmap()}') > home.indexOf('id="forms-section"'), 'after the modules and forms');
  assert.match(home, /L\.integrations\.map\(\(i\) => roadItem\(i, 'integration'\)\)/, 'the integrations shown (an administrator can hide them, 0.63)');
  const item = home.slice(home.indexOf('const roadItem'), home.indexOf('const roadItem') + 500);
  assert.doesNotMatch(item, /<a |href=|<button/, 'nothing to open yet');
  assert.match(fs.readFileSync(new URL('../public/js/modules.js', import.meta.url), 'utf8'), /INTEGRATIONS/);
});

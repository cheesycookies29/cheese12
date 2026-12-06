// The menu under your name opens on hover with a mouse, and drop-down lists fade (as in CORE 0.85.9).
// The behaviour itself is checked in a browser; these guard the wiring so it is not lost in an edit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const helper = read('public/js/hover-menu.js');

test('hover opens only for a mouse on a device that can hover', () => {
  assert.match(helper, /matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)/);
  assert.match(helper, /e\.pointerType === 'mouse' && canHover\(\)/);
  // A click while it is open by hover keeps it open instead of toggling it shut.
  assert.match(helper, /if \(byHover && isOpen\(\)\) \{\s*e\.stopImmediatePropagation\(\);/);
  assert.match(helper, /capture: true/);
});

test('the helper is the same as CORE\'s', () => {
  const body = (s) => s.slice(s.indexOf('export const HOVER_OPEN_MS'));
  const core = path.join(__dirname, '..', '..', 'public', 'js', 'hover-menu.js');
  if (!fs.existsSync(core)) return; // ATLAS deployed on its own
  assert.equal(body(helper), body(fs.readFileSync(core, 'utf8')));
});

test('every ATLAS system and the ATLAS home use it, and Escape closes the menu', () => {
  for (const file of ['public/js/shell.js', 'public/js/hub/app.js']) {
    const src = read(file);
    assert.match(src, /import \{ hoverMenu \} from '\.\.?\/(\.\.\/)?hover-menu\.js';/, file);
    assert.match(src, /hoverMenu\(box, \{/, file);
    // Escape closes it from anywhere on the page, not only with the focus in the menu.
    assert.match(src, /document\.addEventListener\('keydown', \(e\) => \{\s*if \(e\.key !== 'Escape' \|\| pop\.hidden\) return;/, file);
  }
  // The home page's button says whether its menu is open.
  assert.match(read('public/js/hub/app.js'), /btn\.setAttribute\('aria-expanded', String\(open\)\)/);
});

test('drop-down lists fade, only when motion is allowed', () => {
  const css = read('public/css/styles.css');
  assert.match(css, /@keyframes pop-fade-in \{ from \{ opacity: 0; translate: 0 -4px; \} \}/);
  const at = css.indexOf('@media (prefers-reduced-motion: no-preference) {\n  .menu-pop {');
  assert.ok(at > 0, 'the fade sits in the motion query');
  const block = css.slice(at, css.indexOf('\n}\n', at));
  assert.match(block, /display 0\.1s allow-discrete/);
  assert.match(block, /\.menu-pop:not\(\[hidden\]\) \{ animation: pop-fade-in/);
  assert.match(block, /\.menu-pop\[hidden\] \{ opacity: 0; translate: 0 -2px; pointer-events: none; \}/);
});

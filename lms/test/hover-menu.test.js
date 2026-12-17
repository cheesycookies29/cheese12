// The top bar's drop-downs open on hover with a mouse, and drop-down lists fade (as in CORE 0.85.9).
// The behaviour itself is checked in a browser; these guard the wiring so it is not lost in an edit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const helper = read('public/js/hover-menu.js');
const topbar = read('public/js/account/topbar.js');

test('hover opens only for a mouse on a device that can hover; a click then keeps it open', () => {
  assert.match(helper, /matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)/);
  assert.match(helper, /e\.pointerType === 'mouse' && canHover\(\)/);
  assert.match(helper, /if \(byHover && isOpen\(\)\) \{\s*e\.stopImmediatePropagation\(\);/);
  assert.match(helper, /capture: true/);
});

test("the helper is the same as CORE's", () => {
  const body = (s) => s.slice(s.indexOf('export const HOVER_OPEN_MS'));
  const core = path.join(__dirname, '..', '..', 'public', 'js', 'hover-menu.js');
  if (!fs.existsSync(core)) return; // CORE without it (or ATLAS on its own)
  assert.equal(body(helper), body(fs.readFileSync(core, 'utf8')));
});

test('the top bar popovers open on hover; a menu still loading counts as open', () => {
  assert.match(topbar, /import \{ hoverMenu \} from '\.\.\/hover-menu\.js';/);
  assert.match(topbar, /const isOpen = \(\) => opening \|\| !pop\.hidden;/);
  assert.match(topbar, /if \(hover\) hoverMenu\(btn\.parentElement, \{ btn, pop, isOpen, open: \(\) => show\(true\)/);
  // Systems, Quick access and the menu under your name; the bell and Chat.
  assert.equal((topbar.match(/hover: true/g) || []).length, 3);
  for (const file of ['public/js/account/notifications.js', 'public/js/account/chat.js']) {
    const src = read(file);
    assert.match(src, /hover: true,\s*onOpen\(\{ byHover \} = \{\}\)/, file);
    assert.match(src, /!byHover/, file); // opened by hover, the focus stays where it is
  }
  // The Chat page's own menu stays click-only.
  assert.match(read('public/js/account/chat.js'), /popover\(menuBtn, menuPop, \{ onOpen:/);
});

test("reopening the bell from the keyboard keeps the focus in it when its list reloads", () => {
  const src = read('public/js/account/notifications.js');
  assert.match(src, /const hadFocus = pop\.querySelector\('\.notif-list'\)\.contains\(document\.activeElement\);/);
  assert.match(src, /if \(focusFirst \|\| \(hadFocus && !pop\.contains\(document\.activeElement\)\)\)/);
});

test("the home page's switch campus is a menu of its own that Escape closes (the dashboards' popover)", () => {
  const hub = read('public/js/hub/app.js');
  assert.match(hub, /data-toggle="campus" aria-haspopup="menu" aria-expanded="false" aria-controls="pop-campus"/);
  assert.match(hub, /wireLayers\(appEl, /);
  assert.match(read('public/js/dash.js'), /if \(e\.key === 'Escape'\)/);
});

test('Escape closes an open popover wherever the focus is', () => {
  assert.match(topbar, /document\.addEventListener\('keydown', \(e\) => e\.key === 'Escape' && \[\.\.\.open\]\.forEach\(\(close\) => close\(\)\)\);/);
});

test('drop-down lists and the bell and Chat panels fade, only when motion is allowed', () => {
  const css = read('public/css/styles.css');
  assert.match(css, /@keyframes pop-fade-in \{ from \{ opacity: 0; translate: 0 -4px; \} \}/);
  const at = css.indexOf('@media (prefers-reduced-motion: no-preference) {\n  .menu-pop, .notif-pop {');
  assert.ok(at > 0, 'the fade sits in the motion query');
  const block = css.slice(at, css.indexOf('\n}\n', at));
  assert.match(block, /display 0\.1s allow-discrete/);
  assert.match(block, /\.menu-pop:not\(\[hidden\]\), \.notif-pop:not\(\[hidden\]\) \{ animation: pop-fade-in/);
  assert.match(block, /\.menu-pop\[hidden\], \.notif-pop\[hidden\] \{ opacity: 0; translate: 0 -2px; pointer-events: none; \}/);
});

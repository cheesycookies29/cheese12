// How ATLAS answers a finger and a mouse (css/styles.css "Pressing"): hover colours only with a mouse, a pressed
// button gives a little, no grey tap flash, and nothing is taller than the part of a phone's screen that shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'css');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.css'));
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const styles = read('styles.css');
// Every rule of a stylesheet with the @media conditions around it: [{ selector, body, media }].
function rules(css) {
  const out = [];
  const media = [];
  let at = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '}') { media.pop(); at = i + 1; }
    if (css[i] !== '{') continue;
    const head = css.slice(at, i).trim();
    if (head.startsWith('@')) { media.push(head); at = i + 1; continue; }
    const end = css.indexOf('}', i);
    out.push({ selector: head, body: css.slice(i + 1, end), media: media.join(' ') });
    i = end; at = end + 1;
  }
  return out;
}

test('hover colours are for a mouse: every :hover rule is inside @media (hover: hover)', () => {
  const loose = FILES.flatMap((f) => rules(read(f)).filter((r) => r.selector.includes(':hover') && !/\(hover: hover\)/.test(r.media)).map((r) => `${f}: ${r.selector}`));
  assert.deepEqual(loose, [], 'on a touch screen the colour would stay on after the tap: write @media (hover: hover) { … }');
});

test('a pressed button gives a little, a pressed link dims, and the phone\'s own flash is off', () => {
  assert.match(styles, /html \{ -webkit-tap-highlight-color: transparent; \}/);
  const press = (css, sel, media) => rules(css).find((r) => r.selector.includes(':active') && r.selector.includes(sel) && (media ? r.media.includes(media) : !r.media));
  assert.match(press(styles, '.btn').body, /transform: scale\(0\.97\)/);
  assert.match(press(read('dashboard.css'), '.t-btn').body, /transform: scale\(0\.97\)/);
  assert.match(press(styles, 'summary', '(hover: none)').body, /opacity: 0\.6/);
  // Less motion asked for: it still answers, without moving.
  for (const [css, sel] of [[styles, '.btn'], [read('dashboard.css'), '.t-btn']]) assert.match(press(css, sel, 'prefers-reduced-motion: reduce').body, /transform: none; opacity: 0\.75/);
  assert.match(fs.readFileSync(path.join(DIR, '..', 'js', 'ui.js'), 'utf8'), /addEventListener\?\.\('touchstart', \(\) => \{\}, \{ passive: true \}\)/, 'Safari shows :active only with a touch listener');
});

test('what fills the screen uses the part that shows (dvh), with vh before it for older browsers', () => {
  for (const f of FILES) for (const r of rules(read(f))) {
    for (const [, prop] of r.body.matchAll(/((?:min-|max-)?height): [^;]*100vh/g)) assert.match(r.body, new RegExp(`${prop}: [^;]*100vh[^;]*; ${prop}: [^;]*100dvh`), `${f}: ${r.selector}`);
    if (/^\.modal\b/.test(r.selector) && /max-height/.test(r.body)) assert.match(r.body, /max-height: \d+vh; max-height: \d+dvh/, r.selector);
  }
});

test('nothing animates "all"; the pop-up message only fades and slides', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /transition: all\b/, f);
  assert.match(rules(styles).find((r) => r.selector === '#toast' && !r.media).body, /transition: opacity 0\.2s ease-out, transform 0\.2s ease-out/);
});

test('a long word breaks in its place; a table keeps its words whole and scrolls', () => {
  assert.match(styles, /\nbody \{ overflow-wrap: anywhere; \}/);
  assert.match(styles, /\nth, td, label\.inline \{ overflow-wrap: break-word; \}/);
});

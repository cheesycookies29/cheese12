// The top bar (0.79, "words, not icons"): Modules, Chat, Notifications and Help as an icon and its word,
// no circles; dark mode in the menu under your name at every width; Help reachable at every width
// (on a phone from that menu); the counts white on the deep red; the brand-colour line and focus ring
// readable in both themes and every preset; no movement with reduced motion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THEMES, contrast } from '../shared/brand.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('public/css/styles.css');
const index = read('public/index.html');
const app = read('public/js/app.js');
const chat = read('public/js/chat.js');
const notif = read('public/js/notifications.js');
const topbar = index.slice(index.indexOf('<header class="topbar">'), index.indexOf('</header>'));

// Every @media block: its condition and its body (braces matched).
function mediaBlocks(text) {
  const out = [];
  for (const m of text.matchAll(/@media([^{]+)\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    while (depth && i < text.length) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      i++;
    }
    out.push({ query: m[1].trim(), body: text.slice(m.index + m[0].length, i - 1), start: m.index, end: i });
  }
  return out;
}
const blocks = mediaBlocks(css);
// The CSS outside every @media block.
const topLevel = blocks.filter((b) => !blocks.some((o) => o !== b && o.start < b.start && o.end > b.end)).reduceRight((s, b) => s.slice(0, b.start) + s.slice(b.end), css);
// The button's markup: from its opening tag to its </button> or </a>.
const tagOf = (src, id) => {
  const at = src.indexOf(`id="${id}"`);
  assert.ok(at > 0, `#${id} is drawn`);
  const start = src.lastIndexOf('<', at);
  const end = src.indexOf(src.slice(start, start + 2) === '<a' ? '</a>' : '</button>', at);
  return src.slice(start, end);
};

test('the four actions are an icon and their word, and their accessible name holds the word', () => {
  for (const [src, id, word, label] of [[app, 'mod-btn', 'Modules', 'Modules'], [chat, 'chat-btn', 'Chat', 'Chat'], [notif, 'notif-btn', 'Notifications', 'Notifications'], [app, 'help-btn', 'Help', 'Help and guides']]) {
    const tag = tagOf(src, id);
    assert.match(tag, /class="top-act[ "]/, `#${id} is a top-bar action`);
    assert.doesNotMatch(tag, /round-btn/, `#${id} is no longer a circle`);
    assert.match(tag, /<svg|\$\{icon\(|\$\{iconSvg\(/, `#${id} keeps its icon`);
    assert.ok(tag.includes(`<span class="act-label">${word}</span>`), `#${id} shows the word ${word}`);
    assert.ok(tag.includes(`aria-label="${label}"`) && label.includes(word), `#${id}'s name holds ${word}`);
    assert.match(tag, /title="/, `#${id} keeps its tooltip for the icons-only widths`);
  }
  // The names with a count still start with the word.
  assert.match(chat, /setAttribute\('aria-label', unread \? `Chat, \$\{unread\} unread` : 'Chat'\)/);
  assert.match(notif, /setAttribute\('aria-label', n \? bellLabel\(n\) : 'Notifications'\)/);
  assert.match(read('public/js/notify-format.js'), /bellLabel = \(n\) => `Notifications, \$\{n\} unread`/);
  // What the popovers and journeys rely on stays.
  for (const [src, id, extra] of [[app, 'mod-btn', 'aria-haspopup="menu"'], [chat, 'chat-btn', 'aria-controls="chat-pop"'], [notif, 'notif-btn', 'aria-controls="notif-pop"']]) {
    const tag = tagOf(src, id);
    assert.ok(tag.includes(extra) && tag.includes('aria-expanded="false"'), `#${id} keeps ${extra} and aria-expanded`);
  }
  for (const src of [chat, notif]) assert.match(src, /<span class="notif-count" hidden><\/span><\/button>/, 'the count follows the word');
});

test('no circles are left in the top bar', () => {
  assert.doesNotMatch(topbar, /round-btn/);
  for (const src of [app, chat, notif]) assert.doesNotMatch(src, /class="round-btn/);
  assert.match(topbar, /<div class="top-acts" id="top-acts">\s*<div class="mod-switch" id="mod-switch"><\/div>\s*<button type="button" class="top-act" id="theme-btn"[^>]*\bhidden><\/button>\s*<\/div>/, 'the actions sit together; the theme button is hidden');
  const act = topLevel.match(/\n\.top-act \{([^}]*)\}/)?.[1] || '';
  assert.match(act, /border: 0/);
  assert.match(act, /border-radius: 0/);
  assert.match(act, /background: none/);
  assert.match(topLevel, /\.top-acts \{[^}]*align-self: stretch/, 'the full height of the bar');
});

test('hover and keyboard focus: a 2 px brand line at the bottom of the bar, a faint tint and a focus ring', () => {
  assert.match(topLevel, /\.top-act:is\(:hover, :focus-visible, \[aria-expanded='true'\]\) \{[^}]*background: var\(--brand-softer\);[^}]*box-shadow: inset 0 -2px 0 var\(--brand-text\)/);
  assert.match(topLevel, /\.top-act:focus-visible::after \{[^}]*border: 2px solid var\(--brand-text\)/);
  assert.match(topLevel, /\.top-act:focus-visible \{ outline: 2px solid transparent;/, 'contrast themes still get an outline');
  assert.match(topLevel, /\.topbar \.user-btn:focus-visible \{ outline: 2px solid var\(--brand-text\)/);
});

test('the line, the ring and the words are readable in light and dark, in every brand preset', () => {
  const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, pa, b) => hex(rgb(a).map((v, i) => v * pa + rgb(b)[i] * (1 - pa)));
  const light = { surface: '#ffffff', text: '#111827', text2: '#374151' };
  const dark = { surface: '#111827', text: '#e5e7eb', text2: '#cbd5e1' };
  assert.ok(css.includes(`--surface: ${light.surface}`) && css.includes(`--surface: ${dark.surface}`));
  assert.match(css, /--brand-softer: color-mix\(in srgb, var\(--brand\) 4%, var\(--surface\)\)/);
  assert.match(css, /--brand-softer: color-mix\(in srgb, var\(--brand\) 14%, var\(--surface\)\)/);
  assert.match(css, /--brand-text: color-mix\(in srgb, var\(--brand\) 45%, #fff\)/);
  for (const [name, { brand }] of Object.entries(THEMES)) {
    for (const [mode, t, brandText, tint] of [['light', light, brand, mix(brand, 0.04, light.surface)], ['dark', dark, mix(brand, 0.45, '#ffffff'), mix(brand, 0.14, dark.surface)]]) {
      for (const bg of [t.surface, tint]) {
        assert.ok(contrast(brandText, bg) >= 3, `${name} ${mode}: line and ring ${brandText} on ${bg}`);
        assert.ok(contrast(t.text2, bg) >= 4.5 && contrast(t.text, bg) >= 4.5, `${name} ${mode}: words on ${bg}`);
      }
      assert.ok(contrast(brandText, tint) >= 4.5, `${name} ${mode}: an open action's word in the brand colour`);
    }
  }
});

test('the counts are small square numbers, white on the deep red', () => {
  const rule = topLevel.match(/\.notif-btn \.notif-count \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /background: var\(--danger-fill\)/);
  assert.match(rule, /color: #fff/);
  assert.match(rule, /border-radius: 4px/);
  assert.doesNotMatch(rule, /position: absolute/, 'after the word, not on a circle\'s edge');
  for (const f of [...css.matchAll(/--danger-fill:\s*(#[0-9a-f]{6})/gi)].map((m) => m[1])) assert.ok(contrast('#ffffff', f) >= 4.5);
});

test('dark mode is in the menu under your name at every width; the top bar\'s button is hidden', () => {
  assert.match(app, /<button type="button" role="menuitem" id="theme-item">\$\{themeItem\(\)\}<\/button>/, 'not phone-only');
  assert.match(app, /querySelector\('#theme-item'\)\.addEventListener\('click', toggleTheme\)/);
  assert.match(index, /id="theme-btn"[^>]*\bhidden>/);
  assert.doesNotMatch(css, /#theme-item[^{]*\{[^}]*display: none/);
});

test('Help is reachable at every width: the button, or on a phone "Help & guides" in the menu under your name', () => {
  assert.match(app, /<a role="menuitem" href="\/help\/" target="_blank" rel="noopener" id="help-item" class="phone-only">\$\{icon\('help'\)\} Help &amp; guides<\/a>/);
  assert.match(app, /querySelector\('#help-item'\)\.addEventListener\('click', \(e\) => \{\s*e\.currentTarget\.href = helpHref\(\);/, 'opens the guide for the module, as the button does');
  assert.match(topLevel, /\.menu-pop \.phone-only \{ display: none; \}/);
  assert.doesNotMatch(topLevel, /#help-btn[^{]*\{[^}]*display: none/, 'the button shows outside phone widths');
  const hiding = blocks.filter((b) => /#help-btn[^{]*\{[^}]*display: none/.test(b.body));
  assert.ok(hiding.length, 'Help gives way on phones');
  for (const b of hiding) {
    assert.match(b.body, /\.menu-pop \.phone-only \{ display: flex; \}/, `where the button is hidden (${b.query}) the menu item shows`);
    assert.equal(b.query, '(max-width: 600px)');
  }
  const shows = blocks.filter((b) => /\.menu-pop \.phone-only \{ display: flex; \}/.test(b.body)).map((b) => b.query);
  assert.deepEqual(shows, ['(max-width: 600px)'], 'the menu item and the button change at the same width');
});

test('the words go below 1180 px; the picture is a rounded square in the top bar only, after a thin rule', () => {
  const narrow = blocks.find((b) => b.query === '(max-width: 1179px)');
  assert.ok(narrow && /\.top-act \.act-label \{ display: none; \}/.test(narrow.body), 'icons only below 1180 px');
  assert.match(topLevel, /\.topbar \.user-btn \.avatar \{[^}]*border-radius: 6px/);
  assert.match(topLevel, /\n\.avatar \{[^}]*border-radius: 50%/, 'other pictures stay round');
  assert.match(topLevel, /\.topbar \.user-menu::before \{[^}]*width: 1px/);
  // Phones keep their layout: the name and job title fold away, the narrowest drops the arrow.
  assert.ok(blocks.some((b) => b.query === '(max-width: 960px)' && /\.user-btn \.who-text \{ display: none; \}/.test(b.body)));
  assert.ok(blocks.some((b) => b.query === '(max-width: 360px)' && /\.user-btn > \.ic \{ display: none; \}/.test(b.body)));
  assert.ok(blocks.some((b) => b.query === '(pointer: coarse)' && /\.top-act \{ min-width: 44px;/.test(b.body)), '44 px to tap');
});

test('with reduced motion the actions do not animate', () => {
  assert.doesNotMatch(topLevel, /\.top-act[^{]*\{[^}]*transition/);
  const anim = blocks.filter((b) => /\.top-act[^{]*\{[^}]*transition/.test(b.body));
  assert.ok(anim.length);
  for (const b of anim) assert.equal(b.query, '(prefers-reduced-motion: no-preference)');
});

// Ink (0.81): the bar is a warm near-black (lighter than the page in dark mode); its words, the muted
// lines and the hover line stay readable on it, whatever the company colour.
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
  }
  // The hover line is 35% of the company colour mixed with white: at least 3 : 1 on the ink bar.
  const mix = (hex) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.35 + 255 * 0.65).toString(16).padStart(2, '0')).join('');
  const presets = Object.values(THEMES).map((t) => t.brand).filter(Boolean);
  assert.ok(presets.length > 0);
  for (const b of presets) assert.ok(contrast(mix(b), '#1f1b1d') >= 3, `hover line for ${b}`);
  // The menus opened from the bar keep their own colours: nothing sets the bar's text colour.
  assert.doesNotMatch(css, /\.topbar \{ background: var\(--hd-bg\);[^}]*[;{] *color:/);
  assert.match(css, /\.topbar \.brand img\.core-mark\.on-light \{ display: none; \}/);
});

// 0.85.9: with a mouse the four drop-downs open on hover (hover-menu.js), never on touch, and never
// move the focus when they do; the drop-down lists fade, only when motion is welcome.
test('the drop-downs open on hover with a mouse only, without taking the focus, and fade unless motion is reduced', () => {
  const hover = read('public/js/hover-menu.js');
  assert.match(hover, /matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)/, 'only a pointer that hovers');
  assert.match(hover, /e\.pointerType === 'mouse'/, 'not touch or pen');
  assert.match(hover, /live\.get\(wrap\)\?\.abort\(\)/, 'a menu drawn anew replaces its listeners');
  assert.match(hover, /HOVER_OPEN_MS = \d{3}/, 'a pause before opening');
  assert.match(hover, /HOVER_CLOSE_MS = \d{3}/, 'a moment before closing');
  assert.match(app, /hoverMenu\(root, \{/, 'Modules and the menu under your name');
  for (const [src, wrap] of [[notif, 'box'], [chat, 'wrap']]) {
    assert.ok(src.includes(`hoverMenu(${wrap}, { btn, pop, isOpen, open: () => show({ focus: false })`), 'opened by hover without the focus');
    assert.match(src, /render\(\{ focusFirst: focus \}\)/);
  }
  const motion = blocks.filter((b) => /prefers-reduced-motion:\s*no-preference/.test(b.query)).map((b) => b.body).join('\n');
  assert.match(motion, /\.menu-pop:not\(\[hidden\]\), \.notif-pop:not\(\[hidden\]\) \{ animation: pop-fade-in 0\.1\d+s ease-out; \}/, 'fades in');
  assert.match(motion, /display 0\.1s allow-discrete/, 'fades out');
  assert.match(motion, /\.menu-pop\[hidden\], \.notif-pop\[hidden\] \{ opacity: 0;[^}]*pointer-events: none; \}/, 'a menu fading out takes no clicks');
  assert.match(css, /@keyframes pop-fade-in \{ from \{ opacity: 0; translate: 0 -4px; \} \}/);
  assert.doesNotMatch(topLevel, /\.(menu|notif)-pop[^{]*\{[^}]*animation:/, 'no animation outside the motion query');
});

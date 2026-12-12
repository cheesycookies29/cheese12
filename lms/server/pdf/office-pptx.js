// PDF Studio (0.89): PowerPoint (.pptx) slides as they look. Each slide becomes a `slide` block the
// size of the slide (server/pdf/layout.js draws it on a page of its own): its background, the
// decorations of its master and layout (logos, bars, shapes), and its own shapes, text boxes,
// pictures and tables where the slide puts them, in the theme's fonts and colours. Text takes its
// look from the slide, its layout and master placeholders, the master's text styles and the
// presentation's defaults, as PowerPoint does. SmartArt is drawn from the picture of it PowerPoint
// keeps in the file; charts (kept as data, not pictures) are left out with a warning.
//
// A slide block: { type: 'slide', number, width, height (points), bg [r, g, b], bgImage (Buffer),
// shapes: [shape] } with, from the slide's top left, in points:
//   { kind: 'shape', x, y, w, h, rot (degrees), flipH, flipV, geom, adj, fill [r, g, b], fillAlpha,
//     line [r, g, b], lineWidth, text: { paras, inset [l, t, r, b], anchor ('t' | 'ctr' | 'b'), nowrap } }
//   { kind: 'picture', x, y, w, h, rot, flipH, flipV, geom, data (Buffer), crop [l, t, r, b] (0–1) }
//   { kind: 'table', x, y, w, h, table (a table block) }
// A paragraph: { runs, size (for an empty line), align, left, first, before, after, line, bullet
// { runs, at } }.
import {
  MAX_ROWS, ReadError, at, find, kid, kids, makeRun, mainPart, propsTitle, readRels, relOfType, safeLink, textOf, xmlPart,
} from './office-core.js';
import { rgbOf, picture, alternative } from './office-ooxml.js';
import { unwrapFontData, MAX_DOC_FONTS } from './fonts.js';

const EMU = 12700;
const num = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
const emu = (v, d = 0) => (Number.isFinite(num(v)) ? num(v) / EMU : d);
const on = (v) => v === '1' || v === 'true' || v === 'on';
const SLIDE_ALIGN = { l: 'left', ctr: 'center', r: 'right', just: 'justify', dist: 'justify', justLow: 'justify', thaiDist: 'justify' };

// ---------- Colours ----------
const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', darkGray: 'A9A9A9', lightGray: 'D3D3D3', orange: 'FFA500', navy: '000080' };
function toHsl([r, g, b]) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function fromHsl([h, s, l]) {
  if (!s) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    return u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const COLOR_TAGS = /^(\w+:)?(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
// Tints and shades work on light, not on sRGB numbers (as PowerPoint does them).
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const tintRgb = (rgb, v) => rgb.map((c) => toSrgb(clamp01(toLinear(c) * v + (1 - v))));
const shadeRgb = (rgb, v) => rgb.map((c) => toSrgb(clamp01(toLinear(c) * v)));
const round3 = (v) => Math.round(clamp01(v) * 1000) / 1000;
// A DrawingML colour (a:srgbClr, a:schemeClr… with its changes: lighter, darker, see-through) as
// { rgb, alpha }; `holder` is the element that holds it (a:solidFill, a:fillRef…) or the colour itself.
export function colorOf(holder, th, ph = null) {
  if (!holder) return null;
  const el = COLOR_TAGS.test(holder.name) ? holder : kids(holder).find((c) => COLOR_TAGS.test(c.name));
  if (!el) return null;
  const a = el.attrs;
  let rgb = null;
  let alpha = 1;
  switch (el.name.replace(/^\w+:/, '')) {
    case 'srgbClr': rgb = rgbOf(a.val); break;
    case 'sysClr': rgb = rgbOf(a.lastClr) || (a.val === 'window' ? [1, 1, 1] : [0, 0, 0]); break;
    case 'prstClr': rgb = rgbOf(PRESET[a.val]); break;
    case 'scrgbClr': rgb = [a.r, a.g, a.b].map((v) => clamp01(Math.max(0, num(v) || 0) / 100000) ** (1 / 2.2)); break;
    case 'hslClr': rgb = fromHsl([(num(a.hue) || 0) / 21600000, (num(a.sat) || 0) / 100000, (num(a.lum) || 0) / 100000]); break;
    case 'schemeClr': {
      if (a.val === 'phClr') {
        if (ph) ({ rgb, alpha } = ph);
      } else {
        const name = th?.map?.[a.val] || a.val;
        rgb = rgbOf(th?.colors?.[name]);
      }
      break;
    }
    default:
  }
  if (!rgb) return null;
  for (const m of kids(el)) {
    const v = (num(m.attrs.val) || 0) / 100000;
    switch (m.name.replace(/^\w+:/, '')) {
      case 'lumMod': { const h = toHsl(rgb); h[2] *= v; rgb = fromHsl(h); break; }
      case 'lumOff': { const h = toHsl(rgb); h[2] = clamp01(h[2] + v); rgb = fromHsl(h); break; }
      case 'satMod': { const h = toHsl(rgb); h[1] = clamp01(h[1] * v); rgb = fromHsl(h); break; }
      case 'tint': rgb = tintRgb(rgb, v); break;
      case 'shade': rgb = shadeRgb(rgb, v); break;
      case 'alpha': alpha = clamp01(v); break;
      case 'alphaMod': alpha = clamp01(alpha * v); break;
      default:
    }
  }
  return { rgb: rgb.map(round3), alpha };
}
// At most n of a list's items, spread over it (the first and the last kept).
const evenly = (list, n) => (list.length <= n ? list : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / (n - 1))]));
// What fills a shape, a background or a cell: { none } | { rgb, alpha } | { blip } | null (not said).
function fillOf(el, th, ctx = {}) {
  for (const c of kids(el)) {
    switch (c.name) {
      case 'a:noFill': return { none: true };
      case 'a:solidFill': return colorOf(c, th, ctx.ph) || null;
      case 'a:gradFill': {
        // A gradient: its middle colour.
        const stops = kids(kid(c, 'a:gsLst'), 'a:gs').map((g) => ({ pos: num(g.attrs.pos) || 0, c: colorOf(g, th, ctx.ph) })).filter((s) => s.c).sort((x, y) => x.pos - y.pos);
        if (!stops.length) return null;
        const hi = stops.find((s) => s.pos >= 50000) || stops[stops.length - 1];
        const lo = [...stops].reverse().find((s) => s.pos <= 50000) || stops[0];
        const k = hi.pos === lo.pos ? 0 : (50000 - lo.pos) / (hi.pos - lo.pos);
        const res = { rgb: lo.c.rgb.map((v, i) => round3(v + (hi.c.rgb[i] - v) * k)), alpha: (lo.c.alpha + hi.c.alpha) / 2 };
        // A straight gradient is drawn as one (a round one in its middle colour).
        const lin = kid(c, 'a:lin');
        if (!kid(c, 'a:path') && stops.length > 1) res.grad = { angle: lin ? (num(lin.attrs.ang) || 0) / 60000 : 90, stops: evenly(stops, 64).map((x) => ({ pos: Math.max(0, Math.min(1, x.pos / 100000)), rgb: x.c.rgb })) };
        return res;
      }
      case 'a:pattFill': return colorOf(kid(c, 'a:fgClr'), th, ctx.ph) || null;
      case 'a:blipFill': return { blip: c };
      case 'a:grpFill': return ctx.groupFill || null;
      default:
    }
  }
  return null;
}

// ---------- The theme ----------
function readTheme(root) {
  const colors = {};
  for (const c of kids(find(root, 'a:clrScheme'))) {
    const hex = kid(c, 'a:srgbClr')?.attrs.val || kid(c, 'a:sysClr')?.attrs.lastClr || (kid(c, 'a:sysClr') ? (kid(c, 'a:sysClr').attrs.val === 'window' ? 'FFFFFF' : '000000') : null);
    if (/^[0-9a-f]{6}$/i.test(hex || '')) colors[c.name.replace(/^a:/, '')] = hex;
  }
  const fonts = find(root, 'a:fontScheme');
  const fmt = find(root, 'a:fmtScheme');
  return {
    colors,
    major: at(fonts, 'a:majorFont', 'a:latin')?.attrs.typeface || null,
    minor: at(fonts, 'a:minorFont', 'a:latin')?.attrs.typeface || null,
    fills: kids(kid(fmt, 'a:fillStyleLst')),
    bgFills: kids(kid(fmt, 'a:bgFillStyleLst')),
    lines: kids(kid(fmt, 'a:lnStyleLst')).map((l) => emu(l.attrs.w, 0.75)),
    map: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' },
  };
}
const withMap = (th, el) => {
  const m = el?.attrs;
  if (!m || !Object.keys(m).length) return th;
  return { ...th, map: { ...th.map, ...m } };
};

// ---------- Text styles ----------
// A level's look: paragraph (algn, marL, indent, spacing, bullet) and its default run.
function levelLook(base, pPr, th, withRun = true) {
  if (!pPr) return base;
  const L = { ...base, run: { ...base.run }, bu: { ...base.bu } };
  const a = pPr.attrs;
  if (SLIDE_ALIGN[a.algn]) L.align = SLIDE_ALIGN[a.algn];
  if (Number.isFinite(num(a.marL))) L.marL = emu(a.marL);
  if (Number.isFinite(num(a.indent))) L.indent = emu(a.indent);
  const spacing = (el) => {
    if (!el) return undefined;
    const pts = kid(el, 'a:spcPts');
    if (pts) return { pts: (num(pts.attrs.val) || 0) / 100 };
    const pct = kid(el, 'a:spcPct');
    if (pct) return { pct: (num(pct.attrs.val) || 0) / 100000 };
    return undefined;
  };
  for (const [tag, key] of [['a:spcBef', 'before'], ['a:spcAft', 'after'], ['a:lnSpc', 'line']]) {
    const s = spacing(kid(pPr, tag));
    if (s) L[key] = s;
  }
  for (const c of kids(pPr)) {
    switch (c.name) {
      case 'a:buNone': L.bu.kind = 'none'; break;
      case 'a:buChar': L.bu.kind = 'char'; L.bu.char = c.attrs.char || '•'; break;
      case 'a:buAutoNum': L.bu.kind = 'auto'; L.bu.scheme = c.attrs.type || 'arabicPeriod'; L.bu.start = Number(c.attrs.startAt) || 1; break;
      case 'a:buBlip': L.bu.kind = 'char'; L.bu.char = '•'; break;
      case 'a:buClr': L.bu.color = colorOf(c, th)?.rgb || null; break;
      case 'a:buClrTx': L.bu.color = null; break;
      case 'a:buSzPct': L.bu.pct = (num(c.attrs.val) || 100000) / 100000; L.bu.pts = null; break;
      case 'a:buSzPts': L.bu.pts = (num(c.attrs.val) || 0) / 100; L.bu.pct = null; break;
      case 'a:buSzTx': L.bu.pct = null; L.bu.pts = null; break;
      case 'a:buFont': L.bu.font = c.attrs.typeface || null; break;
      case 'a:buFontTx': L.bu.font = null; break;
      default:
    }
  }
  if (withRun) L.run = runLook(kid(pPr, 'a:defRPr'), L.run, th);
  return L;
}
const BLANK_LEVEL = { run: {}, bu: {} };
// The nine levels of a list style (a:lstStyle, p:titleStyle…) on top of `base`.
function levels(el, base, th) {
  const out = [];
  for (let i = 0; i < 9; i++) out.push(levelLook(base[i] || BLANK_LEVEL, kid(el, `a:lvl${i + 1}pPr`), th));
  return out;
}
function themeFont(name, th) {
  if (!name) return null;
  if (/^\+mj-/.test(name)) return th.major;
  if (/^\+mn-/.test(name)) return th.minor;
  return name;
}
// A run's look on top of `base`: { bold, italic, underline, size, color, font, strike, script, caps, bg, link }.
function runLook(rPr, base, th, rels = null) {
  if (!rPr) return base;
  const f = { ...base };
  const a = rPr.attrs;
  if (a.b !== undefined) f.bold = on(a.b);
  if (a.i !== undefined) f.italic = on(a.i);
  if (a.u !== undefined) f.underline = a.u !== 'none';
  if (a.strike !== undefined) f.strike = a.strike !== 'noStrike';
  if (num(a.sz) > 0) f.size = num(a.sz) / 100;
  if (a.baseline !== undefined) f.script = num(a.baseline) > 0 ? 'sup' : num(a.baseline) < 0 ? 'sub' : null;
  if (a.cap !== undefined) f.caps = a.cap === 'all' || a.cap === 'small';
  for (const c of kids(rPr)) {
    if (c.name === 'a:solidFill' || c.name === 'a:gradFill') {
      const col = fillOf({ children: [c] }, th);
      if (col?.rgb) f.color = col.rgb;
      f.hidden = false; // its own colour shows a run a level above hid
    } else if (c.name === 'a:noFill') f.hidden = true;
    else if (c.name === 'a:highlight') f.bg = colorOf(c, th)?.rgb || null;
    else if (c.name === 'a:latin') f.font = themeFont(c.attrs.typeface, th) || f.font;
    else if (c.name === 'a:sym' && !f.font) f.font = c.attrs.typeface;
    else if (c.name === 'a:hlinkClick' && rels) {
      const rel = rels.get(c.attrs['r:id']);
      if (rel && rel.external) {
        f.link = safeLink(rel.target);
        // A link is in the theme's link colour, unless the run gives its own.
        if (!kid(rPr, 'a:solidFill')) f.color = rgbOf(th.colors[th.map.hlink || 'hlink']) || f.color;
        f.underline = true;
      }
    }
  }
  return f;
}
function toRun(text, f) {
  if (f.hidden) return null;
  const r = makeRun(text, { ...f, font: f.font });
  if (Array.isArray(f.color) && f.color.every((v) => v === 0)) r.color = [0, 0, 0];
  return r;
}

// Wingdings and Symbol bullets, as the Unicode characters they show.
const WINGDINGS = { l: '●', n: '■', q: '❑', u: '◆', v: '❖', 'Ø': '➢', 'ü': '✓', '§': '■', 'Ÿ': '•', 'w': '⬥', 'o': '□', 'p': '◻', 'Ð': '➔', 'à': '➔', 'è': '➔' };
function bulletChar(ch, font) {
  if (/wingdings|webdings/i.test(font || '')) return WINGDINGS[ch] || '•';
  if (/^symbol$/i.test(font || '')) return ch === '·' || ch === '\u00b7' ? '•' : ch === '-' ? '–' : ch;
  const code = ch.codePointAt(0) || 0;
  return code >= 0xf000 && code <= 0xf0ff ? (WINGDINGS[String.fromCharCode(code - 0xf000)] || '•') : ch || '•';
}
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function autoNumber(scheme, n) {
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain)?/.exec(scheme || '') || [null, 'arabic', 'Period'];
  let s = String(n);
  if (m[1].startsWith('alpha')) {
    s = '';
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s;
  } else if (m[1].startsWith('roman')) {
    s = '';
    let k = n;
    for (const [v, r] of ROMAN) while (k >= v) { s += r; k -= v; }
  }
  if (m[1].endsWith('Uc')) s = s.toUpperCase();
  return m[2] === 'ParenR' ? `${s})` : m[2] === 'ParenBoth' ? `(${s})` : m[2] === 'Plain' ? s : `${s}.`;
}

// The paragraphs of a text body, with `lv` the levels it inherits; `scale` from "shrink text on overflow".
function textParas(body, lv, th, rels, { scale = 1, lineCut = 0, fontRun = null } = {}) {
  const own = levels(kid(body, 'a:lstStyle'), lv, th);
  const counters = [];
  const paras = [];
  for (const p of kids(body, 'a:p')) {
    const pPr = kid(p, 'a:pPr');
    const level = Math.max(0, Math.min(8, Number(pPr?.attrs.lvl) || 0));
    const L = levelLook(own[level], pPr, th, false);
    const base = fontRun ? { ...L.run, ...fontRun(L.run) } : L.run;
    const runs = [];
    let firstSize = null;
    for (const c of kids(p)) {
      if (c.name === 'a:r' || c.name === 'a:fld') {
        const f = runLook(kid(c, 'a:rPr'), base, th, rels);
        const r = toRun(textOf(kid(c, 'a:t')), { ...f, size: (f.size || 18) * scale });
        if (r) runs.push(r);
        if (firstSize === null) firstSize = (f.size || 18) * scale;
      } else if (c.name === 'a:br') {
        const f = runLook(kid(c, 'a:rPr'), base, th, rels);
        runs.push(toRun('\n', { ...f, size: (f.size || 18) * scale }) || { text: '\n' });
      }
    }
    const end = runLook(kid(p, 'a:endParaRPr'), base, th);
    const size = (end.size || base.size || 18) * scale;
    const hasText = runs.some((r) => r.text.trim());
    const para = { runs, size };
    if (L.align && L.align !== 'left') para.align = L.align;
    const marL = Math.max(0, L.marL || 0);
    const indent = L.indent || 0;
    const lead = firstSize || size;
    const space = (s) => (!s ? 0 : s.pts !== undefined ? s.pts : s.pct * lead * 1.2);
    para.before = space(L.before);
    para.after = space(L.after);
    if (L.line) para.line = L.line.pts !== undefined ? { exact: L.line.pts } : { mult: Math.max(0.5, L.line.pct * (1 - lineCut)) };
    else if (lineCut) para.line = { mult: 1 - lineCut };
    // Bullets and numbers.
    for (let i = level + 1; i < counters.length; i++) counters[i] = 0;
    if (L.bu.kind === 'auto' && hasText) {
      counters[level] = (counters[level] || L.bu.start - 1) + 1;
    } else if (hasText) counters[level] = 0;
    if (hasText && (L.bu.kind === 'char' || L.bu.kind === 'auto')) {
      const text = L.bu.kind === 'auto' ? autoNumber(L.bu.scheme, counters[level]) : bulletChar(L.bu.char, L.bu.font);
      const first = runs.find((r) => r.text.trim()) || {};
      const bsize = L.bu.pts ? L.bu.pts * scale : (first.size || size) * (L.bu.pct || 1);
      const brun = { text, size: Math.round(bsize * 100) / 100 };
      const color = L.bu.color || first.color;
      if (color) brun.color = color;
      if (L.bu.kind === 'auto') {
        if (first.font) brun.font = first.font;
        if (first.bold) brun.bold = true;
      }
      para.bullet = { runs: [brun], at: Math.max(-marL, Math.min(0, indent)) };
      para.left = marL;
      para.first = 0;
    } else {
      para.left = marL;
      para.first = Math.max(-marL, indent);
    }
    paras.push(para);
  }
  return paras;
}

// ---------- Shapes ----------
// Where a shape is: { x, y, w, h, rot, flipH, flipV } in points on the slide, through the groups it is in.
function xfrmOf(x, tf) {
  if (!x) return null;
  const off = kid(x, 'a:off');
  const ext = kid(x, 'a:ext');
  if (!off || !ext) return null;
  const box = { x: emu(off.attrs.x), y: emu(off.attrs.y), w: emu(ext.attrs.cx), h: emu(ext.attrs.cy) };
  const mapped = tf ? tf(box) : box;
  const rot = (num(x.attrs.rot) || 0) / 60000;
  return { ...mapped, rot: rot % 360, flipH: on(x.attrs.flipH), flipV: on(x.attrs.flipV) };
}
function groupTransform(grpSpPr, tf) {
  const x = kid(grpSpPr, 'a:xfrm');
  const off = kid(x, 'a:off');
  const ext = kid(x, 'a:ext');
  const chOff = kid(x, 'a:chOff');
  const chExt = kid(x, 'a:chExt');
  if (!off || !ext || !chOff || !chExt) return tf;
  const sx = emu(chExt.attrs.cx) > 0 ? emu(ext.attrs.cx) / emu(chExt.attrs.cx) : 1;
  const sy = emu(chExt.attrs.cy) > 0 ? emu(ext.attrs.cy) / emu(chExt.attrs.cy) : 1;
  const [ox, oy, cx, cy] = [emu(off.attrs.x), emu(off.attrs.y), emu(chOff.attrs.x), emu(chOff.attrs.y)];
  return (b) => {
    const m = { x: ox + (b.x - cx) * sx, y: oy + (b.y - cy) * sy, w: b.w * sx, h: b.h * sy };
    return tf ? tf(m) : m;
  };
}
const placeholderOf = (sp) => at(sp, 'p:nvSpPr', 'p:nvPr', 'p:ph') || at(sp, 'p:nvPicPr', 'p:nvPr', 'p:ph') || at(sp, 'p:nvGraphicFramePr', 'p:nvPr', 'p:ph');
const MASTER_BODY = new Set(['obj', 'body', 'subTitle', 'pic', 'tbl', 'chart', 'media', 'clipArt', 'dgm', 'sldImg']);
// The placeholders of a slide layout or master: [{ type, idx, sp }].
function placeholders(spTree) {
  const list = [];
  for (const el of kids(spTree)) {
    const ph = placeholderOf(el);
    if (ph) list.push({ type: ph.attrs.type || 'obj', idx: ph.attrs.idx, sp: el });
  }
  return list;
}
function matchPlaceholder(list, ph, master) {
  if (!list || !ph) return null;
  const type = ph.attrs.type || 'obj';
  if (master) {
    const t = type === 'ctrTitle' ? 'title' : MASTER_BODY.has(type) ? 'body' : type;
    return list.find((p) => p.type === t)?.sp || null;
  }
  if (ph.attrs.idx !== undefined) {
    const m = list.find((p) => p.idx === ph.attrs.idx);
    if (m) return m.sp;
  }
  return (list.find((p) => p.type === type)
    || (type === 'ctrTitle' && list.find((p) => p.type === 'title'))
    || ((type === 'obj' || type === 'subTitle') && list.find((p) => p.type === 'body'))
    || null)?.sp || null;
}

// Built-in table styles PowerPoint does not always write out: the default one (Medium Style 2, Accent 1).
const DEFAULT_TABLE_STYLE = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}';

class SlideReader {
  constructor(zip, out, pres, presPath) {
    Object.assign(this, { zip, out, pres, presPath });
    this.masters = new Map();
    this.layouts = new Map();
    this.charts = 0;
    this.defaultText = null;
    this.tableStyles = null;
  }
  part(path) { return path ? xmlPart(this.zip, path, this.out) : null; }

  master(path) {
    if (this.masters.has(path)) return this.masters.get(path);
    const root = this.part(path);
    const rels = readRels(this.zip, path, this.out);
    const th0 = readTheme(this.part(relOfType(rels, 'theme')));
    const th = withMap(th0, kid(root, 'p:clrMap'));
    const tree = at(root, 'p:cSld', 'p:spTree');
    const styles = kid(root, 'p:txStyles');
    const deflt = this.defaultLevels(th);
    const m = {
      root, rels, th, path, tree,
      phs: placeholders(tree),
      title: levels(kid(styles, 'p:titleStyle'), deflt, th),
      body: levels(kid(styles, 'p:bodyStyle'), deflt, th),
      other: levels(kid(styles, 'p:otherStyle'), deflt, th),
      deflt,
      bg: kid(kid(root, 'p:cSld'), 'p:bg'),
    };
    this.masters.set(path, m);
    m.shapes = this.shapes(tree, { rels, th, path, decor: true, master: m });
    return m;
  }
  layout(path) {
    if (this.layouts.has(path)) return this.layouts.get(path);
    const root = this.part(path);
    const rels = readRels(this.zip, path, this.out);
    const master = this.master(relOfType(rels, 'slideMaster'));
    const th = withMap(master.th, at(root, 'p:clrMapOvr', 'a:overrideClrMapping'));
    const tree = at(root, 'p:cSld', 'p:spTree');
    const l = { root, rels, th, path, tree, master, phs: placeholders(tree), bg: kid(kid(root, 'p:cSld'), 'p:bg'), showMaster: root?.attrs.showMasterSp !== '0' };
    this.layouts.set(path, l);
    l.shapes = this.shapes(tree, { rels, th, path, decor: true, master, layout: l });
    return l;
  }
  defaultLevels(th) {
    const base = [];
    for (let i = 0; i < 9; i++) base.push({ run: { size: 18 }, bu: {} });
    return levels(kid(this.pres, 'p:defaultTextStyle'), base, th);
  }

  // A slide's background, from the slide, its layout or its master.
  background(list, th) {
    for (const bg of list) {
      if (!bg) continue;
      const pr = kid(bg, 'p:bgPr');
      if (pr) return fillOf(pr, th);
      const ref = kid(bg, 'p:bgRef');
      if (ref) {
        const idx = num(ref.attrs.idx) || 0;
        const phc = colorOf(ref, th);
        const style = idx >= 1001 ? th.bgFills[idx - 1001] : idx > 0 ? th.fills[idx - 1] : null;
        return (style && fillOf({ children: [style] }, th, { ph: phc })) || phc;
      }
    }
    return null;
  }

  // The shapes of a shape tree, in drawing order. ctx: { rels, th, path, decor (a master or layout:
  // placeholders are not drawn), master, layout, tf (group transform), groupFill }.
  shapes(tree, ctx, list = []) {
    for (const el of kids(tree)) {
      try {
        this.element(el, ctx, list);
      } catch (err) {
        if (!(err instanceof ReadError)) throw err;
        this.out.warn(err.message);
      }
    }
    return list;
  }
  element(el, ctx, list) {
    const name = el.name.replace(/^\w+:/, '');
    if (name === 'AlternateContent') return this.shapes(alternative(el), ctx, list);
    if (name === 'grpSp') {
      const pr = kid(el, 'p:grpSpPr') || kid(el, 'dsp:grpSpPr');
      const gf = fillOf(pr, ctx.th, { groupFill: ctx.groupFill });
      return this.shapes(el, { ...ctx, tf: groupTransform(pr, ctx.tf), groupFill: gf && !gf.none ? gf : ctx.groupFill }, list);
    }
    const ph = placeholderOf(el);
    if (ph && ctx.decor) return list;
    if (name === 'sp' || name === 'cxnSp') this.shape(el, ph, ctx, list);
    else if (name === 'pic') this.pic(el, ph, ctx, list);
    else if (name === 'graphicFrame') this.frame(el, ph, ctx, list);
    return list;
  }
  // The shapes a placeholder takes after: on the layout, then on the master.
  chain(sp, ph, ctx) {
    const chain = [sp];
    if (!ph || ctx.decor) return chain;
    const lsp = ctx.layout && matchPlaceholder(ctx.layout.phs, ph, false);
    if (lsp) chain.push(lsp);
    const lph = lsp ? placeholderOf(lsp) : ph;
    const msp = ctx.master && matchPlaceholder(ctx.master.phs, lph || ph, true);
    if (msp) chain.push(msp);
    return chain;
  }
  // Where a shape is: its own place, else its placeholder's.
  box(chain, ctx, prTag, ph) {
    for (const s of chain) {
      const x = xfrmOf(kid(kid(s, prTag) || kid(s, 'p:spPr'), 'a:xfrm') || kid(s, 'p:xfrm'), s === chain[0] ? ctx.tf : null);
      if (x && (x.w > 0 || x.h > 0)) return x;
    }
    // A file without layouts: the title along the top, the rest below it.
    const W = this.width;
    const H = this.height;
    const type = ph?.attrs.type;
    return type === 'title' || type === 'ctrTitle'
      ? { x: W * 0.05, y: H * 0.04, w: W * 0.9, h: H * 0.17, rot: 0 }
      : { x: W * 0.05, y: H * 0.24, w: W * 0.9, h: H * 0.7, rot: 0 };
  }
  shape(sp, ph, ctx, list) {
    const chain = this.chain(sp, ph, ctx);
    const pr = kid(sp, 'p:spPr') || kid(sp, 'dsp:spPr');
    const style = kid(sp, 'p:style') || kid(sp, 'dsp:style');
    const box = this.box(chain, ctx, 'dsp:spPr', ph);
    const geomEl = chain.map((s) => kid(kid(s, 'p:spPr'), 'a:prstGeom')).find(Boolean) || kid(pr, 'a:prstGeom');
    const geom = geomEl?.attrs.prst || (kid(pr, 'a:custGeom') ? 'rect' : 'rect');
    const gd = kid(kid(geomEl, 'a:avLst'), 'a:gd');
    const adj = gd && /^val (-?\d+)/.test(gd.attrs.fmla || '') ? Number(/^val (-?\d+)/.exec(gd.attrs.fmla)[1]) / 100000 : undefined;
    const th = ctx.th;
    // Fill and outline: the shape's own, else its placeholder's, else the shape style's.
    let fill = null;
    for (const s of chain) {
      fill = fillOf(kid(s, 'p:spPr') || kid(s, 'dsp:spPr'), th, { groupFill: ctx.groupFill });
      if (fill) break;
    }
    if (!fill && style) {
      const ref = kid(style, 'a:fillRef');
      const idx = num(ref?.attrs.idx) || 0;
      if (idx > 0) fill = colorOf(ref, th);
    }
    let lineEl = null;
    for (const s of chain) {
      lineEl = kid(kid(s, 'p:spPr') || kid(s, 'dsp:spPr'), 'a:ln');
      if (lineEl) break;
    }
    let line = null;
    let lineWidth = lineEl && Number.isFinite(num(lineEl.attrs.w)) ? emu(lineEl.attrs.w) : null;
    const lineFill = lineEl ? fillOf(lineEl, th) : null;
    const lnRef = kid(style, 'a:lnRef');
    if (lineFill?.rgb) line = lineFill;
    else if (!lineFill && lnRef && (num(lnRef.attrs.idx) || 0) > 0) {
      line = colorOf(lnRef, th);
      if (lineWidth === null) lineWidth = th.lines[(num(lnRef.attrs.idx) || 1) - 1] || 0.75;
    }
    const item = { kind: 'shape', ...box, geom };
    if (adj !== undefined) item.adj = adj;
    const cust = chain.map((s) => kid(kid(s, 'p:spPr'), 'a:custGeom')).find(Boolean);
    if (cust) {
      const paths = customPaths(cust, box);
      if (paths) item.paths = paths;
    }
    if (fill?.blip) {
      // A picture fill: the picture, in the shape.
      const pic = this.blip(fill.blip, ctx);
      if (pic) list.push({ kind: 'picture', ...box, geom, ...pic });
    } else if (fill?.rgb) {
      item.fill = fill.rgb;
      if (fill.grad) item.fillGrad = fill.grad;
      if (fill.alpha < 1) item.fillAlpha = fill.alpha;
    }
    if (line?.rgb && (lineWidth ?? 0.75) > 0) {
      item.line = line.rgb;
      item.lineWidth = lineWidth ?? 0.75;
    }
    // The text.
    const body = kid(sp, 'p:txBody') || kid(sp, 'dsp:txBody');
    if (body) {
      const text = this.text(body, chain, ph, ctx, style);
      if (text) {
        item.text = text;
        // SmartArt keeps where its text goes apart from the shape.
        const tx = xfrmOf(kid(sp, 'p:txXfrm'), ctx.tf);
        if (tx) item.textBox = { x: tx.x, y: tx.y, w: tx.w, h: tx.h };
      }
    }
    if (item.fill || item.line || item.text) list.push(item);
  }
  text(body, chain, ph, ctx, style) {
    const master = ctx.master;
    const type = ph?.attrs.type;
    // The levels the text inherits: the master's text styles, its placeholder, the layout's.
    let lv;
    if (!master) lv = this.defaultLevels(ctx.th);
    else if (ph && !ctx.decor) lv = type === 'title' || type === 'ctrTitle' ? master.title : ['dt', 'ftr', 'sldNum', 'hdr'].includes(type) ? master.other : master.body;
    else lv = master.deflt;
    for (const s of [...chain].reverse().slice(0, -1)) lv = levels(kid(kid(s, 'p:txBody'), 'a:lstStyle'), lv, ctx.th);
    // Insets, anchor and fitting, the most specific first.
    const bodyPrs = [...chain].reverse().map((s) => kid(kid(s, 'p:txBody') || kid(s, 'dsp:txBody'), 'a:bodyPr')).filter(Boolean);
    const a = Object.assign({}, ...bodyPrs.map((b) => b.attrs));
    const fit = [...bodyPrs].reverse().map((b) => kid(b, 'a:normAutofit')).find(Boolean);
    const scale = fit && num(fit.attrs.fontScale) > 0 ? num(fit.attrs.fontScale) / 100000 : 1;
    const lineCut = fit && num(fit.attrs.lnSpcReduction) > 0 ? num(fit.attrs.lnSpcReduction) / 100000 : 0;
    const fontRef = kid(style, 'a:fontRef');
    const fontRun = fontRef ? (run) => {
      const f = {};
      const col = colorOf(fontRef, ctx.th);
      if (col) f.color = col.rgb;
      const font = fontRef.attrs.idx === 'major' ? ctx.th.major : fontRef.attrs.idx === 'minor' ? ctx.th.minor : null;
      if (font) f.font = font;
      return f;
    } : null;
    const paras = textParas(body, lv, ctx.th, ctx.rels, { scale, lineCut, fontRun });
    if (!paras.some((p) => p.runs.some((r) => r.text.trim()))) return null;
    const ins = (k, d) => (Number.isFinite(num(a[k])) ? emu(a[k]) : d);
    return {
      paras,
      inset: [ins('lIns', 7.2), ins('tIns', 3.6), ins('rIns', 7.2), ins('bIns', 3.6)],
      anchor: a.anchor === 'ctr' || a.anchor === 'b' ? a.anchor : 't',
      nowrap: a.wrap === 'none',
      ...(a.vert && a.vert !== 'horz' ? { vert: a.vert } : {}),
    };
  }
  // A picture from a:blip: { data, crop }.
  blip(blipFill, ctx) {
    const b = kid(blipFill, 'a:blip');
    const rel = b && ctx.rels.get(b.attrs['r:embed']);
    if (!rel || rel.external) return null;
    const img = picture(this.zip, this.out, rel.path, {});
    if (!img) return null;
    const res = { data: img.data };
    const src = kid(blipFill, 'a:srcRect');
    if (src) {
      const c = ['l', 't', 'r', 'b'].map((k) => (num(src.attrs[k]) || 0) / 100000);
      if (c.some((v) => v) && c[0] + c[2] < 0.99 && c[1] + c[3] < 0.99) res.crop = c;
    }
    return res;
  }
  pic(el, ph, ctx, list) {
    const chain = this.chain(el, ph, ctx);
    const box = this.box(chain, ctx, 'p:spPr', ph);
    const fill = kid(el, 'p:blipFill');
    const pic = fill && this.blip(fill, ctx);
    if (!pic) return;
    const geom = at(el, 'p:spPr', 'a:prstGeom')?.attrs.prst || 'rect';
    const item = { kind: 'picture', ...box, geom, ...pic };
    const alt = at(el, 'p:nvPicPr', 'p:cNvPr')?.attrs.descr;
    if (alt) item.alt = String(alt).slice(0, 200);
    const ln = at(el, 'p:spPr', 'a:ln');
    const lf = ln && fillOf(ln, ctx.th);
    list.push(item);
    if (lf?.rgb) list.push({ kind: 'shape', ...box, geom, line: lf.rgb, lineWidth: emu(ln.attrs.w, 0.75) });
  }
  frame(el, ph, ctx, list) {
    const box = this.box([el], ctx, 'p:xfrm', ph);
    const data = kid(kid(el, 'a:graphic'), 'a:graphicData');
    const tbl = kid(data, 'a:tbl');
    if (tbl) {
      const table = this.table(tbl, ctx);
      if (table) list.push({ kind: 'table', ...box, table });
      return;
    }
    const uri = data?.attrs.uri || '';
    if (/diagram/.test(uri)) {
      if (this.diagram(data, box, ctx, list)) return;
    }
    // An embedded object or anything else that carries its own picture.
    const p = find(data, 'p:pic');
    if (p) {
      const fill = kid(p, 'p:blipFill');
      const pic = fill && this.blip(fill, ctx);
      if (pic) list.push({ kind: 'picture', ...box, geom: 'rect', ...pic });
      return;
    }
    if (/chart/.test(uri)) this.charts++;
  }
  // SmartArt: the drawing of it PowerPoint saves next to its data.
  diagram(data, box, ctx, list) {
    const ids = find(data, 'dgm:relIds');
    const dm = ids && ctx.rels.get(ids.attrs['r:dm']);
    if (!dm || dm.external) return false;
    const dataRoot = this.part(dm.path);
    const ext = find(dataRoot, 'dsp:dataModelExt');
    let drawing = ext && ctx.rels.get(ext.attrs.relId);
    if (!drawing) {
      for (const r of ctx.rels.values()) if (/\/diagramDrawing$/.test(r.type)) drawing = r;
    }
    if (!drawing || drawing.external) return false;
    const root = this.part(drawing.path);
    const tree = find(root, 'dsp:spTree');
    if (!tree) return false;
    const rels = readRels(this.zip, drawing.path, this.out);
    const tf = (b) => {
      const m = { x: box.x + b.x, y: box.y + b.y, w: b.w, h: b.h };
      return ctx.tf ? ctx.tf(m) : m;
    };
    const dctx = { ...ctx, rels, tf, decor: false };
    // The drawing's shapes are dsp:sp: read as slide shapes.
    for (const el of kids(tree)) {
      const name = el.name.replace(/^\w+:/, '');
      if (name === 'sp') this.shape(renamed(el), null, dctx, list);
      else if (name === 'grpSp') this.shapes(renamed(el), dctx, list);
    }
    return true;
  }

  // ----- Tables -----
  tableStyle(id, th) {
    if (!this.tableStyles) {
      this.tableStyles = new Map();
      const rels = readRels(this.zip, this.presPath, this.out);
      const root = this.part(relOfType(rels, 'tableStyles'));
      for (const s of kids(root, 'a:tblStyle')) this.tableStyles.set(s.attrs.styleId, s);
    }
    const el = this.tableStyles.get(id);
    const part = (tag) => {
      const p = kid(el, tag);
      if (!p) return null;
      const tx = kid(p, 'a:tcTxStyle');
      const fillEl = at(p, 'a:tcStyle', 'a:fill');
      const fill = fillEl ? fillOf(fillEl, th) : null;
      const bdr = at(p, 'a:tcStyle', 'a:tcBdr');
      const lnColor = bdr && kids(bdr).map((b) => fillOf(kid(b, 'a:ln'), th)).find((f) => f?.rgb);
      return {
        bold: tx ? (tx.attrs.b === 'on' ? true : tx.attrs.b === 'off' ? false : undefined) : undefined,
        color: tx ? colorOf(tx, th)?.rgb : undefined,
        font: themeFont({ major: '+mj-lt', minor: '+mn-lt' }[kid(tx, 'a:fontRef')?.attrs.idx], th) || undefined,
        fill: fill?.rgb || null,
        border: lnColor?.rgb || null,
      };
    };
    if (el) {
      return { whole: part('a:wholeTbl'), band1H: part('a:band1H'), band1V: part('a:band1V'), firstRow: part('a:firstRow'), lastRow: part('a:lastRow'), firstCol: part('a:firstCol'), lastCol: part('a:lastCol') };
    }
    if (id === DEFAULT_TABLE_STYLE) {
      const acc = rgbOf(th.colors.accent1) || [0.27, 0.45, 0.77];
      const tint = (k) => tintRgb(acc, k).map(round3);
      const lt = rgbOf(th.colors[th.map.bg1 || 'lt1']) || [1, 1, 1];
      const dk = rgbOf(th.colors[th.map.tx1 || 'dk1']) || [0, 0, 0];
      return {
        whole: { fill: tint(0.2), color: dk, border: lt, font: th.minor || undefined },
        band1H: { fill: tint(0.4) },
        firstRow: { fill: acc, color: lt, bold: true },
        lastRow: { fill: acc, color: lt, bold: true },
        firstCol: { bold: true },
        lastCol: { bold: true },
      };
    }
    return null;
  }
  table(tbl, ctx) {
    const th = ctx.th;
    const widths = kids(kid(tbl, 'a:tblGrid'), 'a:gridCol').map((g) => emu(g.attrs.w));
    const pr = kid(tbl, 'a:tblPr');
    const flags = pr?.attrs || {};
    const styleId = textOf(kid(pr, 'a:tableStyleId')).trim();
    const style = styleId ? this.tableStyle(styleId, th) : null;
    const lv = ctx.master ? ctx.master.deflt : this.defaultLevels(th);
    const trs = kids(tbl, 'a:tr').slice(0, MAX_ROWS);
    let border = null;
    const rows = trs.map((tr, ri) => {
      const cells = [];
      let ci = 0;
      for (const tc of kids(tr, 'a:tc')) {
        const span = Math.max(1, Number(tc.attrs.gridSpan) || 1);
        if (on(tc.attrs.hMerge) || on(tc.attrs.vMerge)) {
          // Merged into the cell before: an empty cell keeps the columns in place.
          if (on(tc.attrs.vMerge)) cells.push({ runs: [] });
          ci += span;
          continue;
        }
        // The table style's parts that apply to this cell, in order.
        const parts = [];
        if (style) {
          parts.push(style.whole);
          const body = ri - (on(flags.firstRow) ? 1 : 0);
          if (on(flags.bandRow) && body >= 0 && body % 2 === 0) parts.push(style.band1H);
          if (on(flags.bandCol) && ci % 2 === 0) parts.push(style.band1V);
          if (on(flags.firstCol) && ci === 0) parts.push(style.firstCol);
          if (on(flags.lastCol) && ci + span >= widths.length) parts.push(style.lastCol);
          if (on(flags.firstRow) && ri === 0) parts.push(style.firstRow);
          if (on(flags.lastRow) && ri === trs.length - 1) parts.push(style.lastRow);
        }
        const look = {};
        for (const p of parts.filter(Boolean)) {
          if (p.fill) look.fill = p.fill;
          if (p.color) look.color = p.color;
          if (p.bold !== undefined) look.bold = p.bold;
          if (p.font) look.font = p.font;
          if (p.border) border = border || p.border;
        }
        const tcPr = kid(tc, 'a:tcPr');
        const own = fillOf(tcPr, th);
        if (own?.rgb) look.fill = own.rgb;
        else if (own?.none) delete look.fill;
        for (const side of ['a:lnL', 'a:lnR', 'a:lnT', 'a:lnB']) {
          const f = fillOf(kid(tcPr, side), th);
          if (f?.rgb && !border) border = f.rgb;
        }
        const base = lv.map((l) => ({ ...l, run: { ...l.run, ...(look.color ? { color: look.color } : {}), ...(look.bold !== undefined ? { bold: look.bold } : {}), ...(look.font ? { font: look.font } : {}) } }));
        const paras = textParas(kid(tc, 'a:txBody'), base, th, ctx.rels);
        const runs = [];
        for (const p of paras) {
          if (runs.length) runs.push({ text: '\n', size: p.size });
          runs.push(...p.runs);
        }
        const cell = { runs };
        if (span > 1) cell.colspan = span;
        const align = paras[0]?.align;
        if (align && align !== 'left' && align !== 'justify') cell.align = align;
        if (look.fill) cell.bg = look.fill;
        cells.push(cell);
        ci += span;
      }
      const row = { cells };
      if (ri === 0 && on(flags.firstRow)) row.header = true;
      const h = emu(tr.attrs.h);
      if (h > 0) row.height = h;
      return row;
    }).filter((r) => r.cells.length);
    if (!rows.length) return null;
    const block = { type: 'table', own: true, rows, borders: border || false };
    if (widths.length && widths.every((w) => w > 0)) block.widthsPt = widths;
    return block;
  }

  slide(root, rels, number) {
    const layoutPath = relOfType(rels, 'slideLayout');
    const layout = layoutPath ? this.layout(layoutPath) : null;
    const master = layout?.master || null;
    const th = withMap(layout?.th || master?.th || this.bareTheme(), at(root, 'p:clrMapOvr', 'a:overrideClrMapping'));
    const cSld = kid(root, 'p:cSld');
    const bg = this.background([kid(cSld, 'p:bg'), layout?.bg, master?.bg], th);
    const block = { type: 'slide', number, width: this.width, height: this.height, shapes: [] };
    if (bg?.rgb) {
      block.bg = bg.rgb;
      if (bg.grad) block.bgGrad = bg.grad;
    }
    else if (bg?.blip) {
      const pic = this.blip(bg.blip, { rels: kid(cSld, 'p:bg') ? rels : layout?.bg ? layout.rels : master.rels });
      if (pic) block.bgImage = pic.data;
    }
    const showMaster = root.attrs.showMasterSp !== '0';
    if (master && showMaster && layout.showMaster) block.shapes.push(...master.shapes);
    if (layout && showMaster) block.shapes.push(...layout.shapes);
    block.shapes.push(...this.shapes(at(cSld, 'p:spTree'), { rels, th, master, layout }));
    return block;
  }
  bareTheme() {
    if (!this.bare) this.bare = { colors: { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', hlink: '0563C1' }, map: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' }, fills: [], bgFills: [], lines: [] };
    return this.bare;
  }
}
// A freeform outline (a:custGeom): [{ w, h, fill, stroke, cmds: [['M', x, y] | ['L', x, y] |
// ['C', x1, y1, x2, y2, x, y] | ['Q', x1, y1, x, y] | ['A', wR, hR, start, sweep (degrees)] | ['Z']] }],
// in the path's own units (w × h fills the shape's box), y downwards. Null when a point uses a formula.
const MAX_PATH_POINTS = 20000;
function customPaths(cust, box) {
  const paths = [];
  let points = 0;
  for (const p of kids(kid(cust, 'a:pathLst'), 'a:path')) {
    const w = num(p.attrs.w) > 0 ? num(p.attrs.w) : box.w * EMU;
    const h = num(p.attrs.h) > 0 ? num(p.attrs.h) : box.h * EMU;
    const cmds = [];
    const pts = (el) => kids(el, 'a:pt').flatMap((pt) => [num(pt.attrs.x), num(pt.attrs.y)]);
    for (const c of kids(p)) {
      let cmd = null;
      switch (c.name) {
        case 'a:moveTo': cmd = ['M', ...pts(c)]; break;
        case 'a:lnTo': cmd = ['L', ...pts(c)]; break;
        case 'a:cubicBezTo': cmd = ['C', ...pts(c)]; break;
        case 'a:quadBezTo': cmd = ['Q', ...pts(c)]; break;
        case 'a:arcTo': cmd = ['A', num(c.attrs.wR), num(c.attrs.hR), num(c.attrs.stAng) / 60000, num(c.attrs.swAng) / 60000]; break;
        case 'a:close': cmd = ['Z']; break;
        default:
      }
      if (!cmd) continue;
      if (cmd.slice(1).some((v) => !Number.isFinite(v))) return null;
      const need = { M: 3, L: 3, C: 7, Q: 5, A: 5, Z: 1 }[cmd[0]];
      if (cmd.length !== need) return null;
      points += cmd.length;
      if (points > MAX_PATH_POINTS) return null;
      cmds.push(cmd);
    }
    if (cmds.length) paths.push({ w, h, fill: p.attrs.fill !== 'none', stroke: p.attrs.stroke !== '0' && p.attrs.stroke !== 'false', cmds });
  }
  return paths.length ? paths : null;
}

// A SmartArt drawing's elements (dsp:sp) under the names of slide shapes (p:sp).
function renamed(el) {
  if (typeof el === 'string') return el;
  return { ...el, name: el.name.replace(/^dsp:/, 'p:'), children: el.children.map(renamed) };
}

// The fonts the presentation carries (saved with "Embed fonts in the file").
function presentationFonts(zip, out, pres, rels) {
  const fonts = [];
  for (const f of kids(kid(pres, 'p:embeddedFontLst'), 'p:embeddedFont')) {
    const family = kid(f, 'p:font')?.attrs.typeface;
    if (!family) continue;
    for (const [tag, bold, italic] of [['p:regular', false, false], ['p:bold', true, false], ['p:italic', false, true], ['p:boldItalic', true, true]]) {
      const rel = rels.get(kid(f, tag)?.attrs['r:id']);
      if (!rel || rel.external || !zip.has(rel.path) || fonts.length >= MAX_DOC_FONTS) continue;
      try {
        const data = unwrapFontData(zip.read(rel.path));
        if (data) fonts.push({ family, data, bold, italic });
        else out.fontsUnreadable = (out.fontsUnreadable || 0) + 1;
      } catch (err) {
        if (!(err instanceof ReadError)) throw err;
      }
    }
  }
  return fonts;
}

export function pptxToBlocks(zip, out, label) {
  const missing = `${label} is not a PowerPoint presentation ATLAS can read: its list of slides (ppt/presentation.xml) is missing. Open it in PowerPoint, save it as .pptx and try again.`;
  const main = mainPart(zip, out, 'ppt/presentation.xml');
  const pres = xmlPart(zip, main, out, missing);
  const rels = readRels(zip, main, out);
  out.title = propsTitle(zip, out);
  const size = kid(pres, 'p:sldSz');
  const W = emu(size?.attrs.cx, 720) || 720;
  const H = emu(size?.attrs.cy, 540) || 540;
  const reader = new SlideReader(zip, out, pres, main);
  reader.width = Math.max(72, Math.min(14400, W));
  reader.height = Math.max(72, Math.min(14400, H));
  out.landscape = reader.width >= reader.height;
  out.page = { width: reader.width, height: reader.height, margins: { top: 0, right: 0, bottom: 0, left: 0 }, header: 0, footer: 0 };
  out.fonts = presentationFonts(zip, out, pres, rels);
  let number = 0;
  let shown = 0;
  let hidden = 0;
  for (const s of kids(kid(pres, 'p:sldIdLst'), 'p:sldId')) {
    number++;
    const rel = rels.get(s.attrs['r:id']);
    const slide = rel?.path ? xmlPart(zip, rel.path, out) : null;
    if (!slide) {
      out.warn(`Slide ${number} could not be read and was left out.`);
      continue;
    }
    if (slide.attrs.show === '0' || slide.attrs.show === 'false') {
      hidden++;
      continue;
    }
    shown++;
    out.add(reader.slide(slide, readRels(zip, rel.path, out), number));
  }
  if (hidden) out.warn(hidden === 1 ? '1 hidden slide was left out.' : `${hidden} hidden slides were left out.`);
  if (reader.charts) out.warn(reader.charts === 1 ? 'A chart was left out: PowerPoint keeps charts as data, not as a picture. Copy it as a picture in PowerPoint to keep it.' : `${reader.charts} charts were left out: PowerPoint keeps charts as data, not as a picture. Copy them as pictures in PowerPoint to keep them.`);
  if (out.fontsUnreadable) out.warn('A font saved in this presentation is compressed in a way ATLAS cannot read: its text is shown in a font with the same letter widths.');
  if (!shown) out.paragraph([{ text: '(This presentation has no slides.)', italic: true }]);
}

// The words of a slide block, for search and captions.
export function slideText(b) {
  const parts = [];
  for (const s of b.shapes || []) {
    for (const p of s.text?.paras || []) parts.push(p.runs.map((r) => r.text).join(''));
    for (const r of s.table?.rows || []) for (const c of r.cells) parts.push(c.runs.map((x) => x.text).join(''));
  }
  return parts.join(' ');
}

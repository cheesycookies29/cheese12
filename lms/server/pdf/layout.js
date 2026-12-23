// PDF Studio (0.64): laying a document out on pages. A document is the block model that
// server/pdf/office.js makes from Word, Excel, PowerPoint, OpenDocument, text, Markdown, CSV and
// HTML files: headings, paragraphs of styled runs, lists, tables, pictures, code, rules and page
// breaks. This module wraps the text, flows it down the page and on to the next, repeats a table's
// header rows on each page, and scales pictures to fit. It also makes the one-page PDF of a picture
// (imageToPdf).
//
// 0.89: a document keeps its own look. Text is drawn in the document's fonts (embedded in the file,
// or a bundled font with the same letter widths; server/pdf/fonts.js), every character it can show,
// with its highlight, strike-through, superscript and subscript; paragraphs keep their spacing,
// indents, shading and justification; tables their column widths, cell colours and borders (or none);
// and the page its own size, margins, header and footer. What a block or run may say, beyond the
// basics office.js lists:
//   run:       font (a family name), strike, bg [r, g, b] (highlight), script ('sup' | 'sub'), caps,
//              field ('page' | 'pages': the page number or count, in headers and footers)
//   paragraph, heading: own (the file gives its look: no default spacing or heading style), left,
//              right, first (indents, points; first < 0 hangs), before, after (points), line
//              ({ mult } | { exact } | { atLeast }), bg
//   table:     own, borders (false: none; [r, g, b]), widthsPt (column widths in points), align;
//              cell.bg, cell.border (false: this cell has none)
//   image:     align ('left' | 'center' | 'right')
//   document:  page { width, height, margins { top, right, bottom, left }, header, footer } (points),
//              header / footer (blocks on every page), fonts [{ family, data, bold, italic }]
import { PdfWriter, Content, FONTS, PAGE_SIZES, encodeWinAnsi, widthOf, MISSING_NOTE } from './writer.js';
import { embedImage, embedImageObject, imageSize } from './images.js';
import { readTiff } from './tiff.js';
import { FontBook } from './fonts.js';
import { shape, cutSegs, shortSegs, drawSegs, segsText } from './shape.js';

// Page geometry from the options: size ('a4' | 'letter' | 'legal' | 'a5'), orientation
// ('portrait' | 'landscape' | 'auto' with the document's own preference), margin in millimetres.
export function pageGeometry({ size = 'a4', orientation = 'auto', margin = 18 } = {}, preferLandscape = false) {
  const [w, h] = PAGE_SIZES[size] || PAGE_SIZES.a4;
  const landscape = orientation === 'landscape' || (orientation === 'auto' && preferLandscape);
  const m = Math.max(0, Math.min(50, Number(margin) || 0)) * (72 / 25.4);
  return { width: landscape ? h : w, height: landscape ? w : h, margin: m };
}

// The page a document is laid out on (0.89): its own size and margins when the file gives them
// (unless options.own is false), else the options'. Box edges from the bottom left, in points.
export function docGeometry(doc, options = {}) {
  const p = doc.page;
  const okSize = (v) => Number.isFinite(v) && v >= 72 && v <= 14400;
  if (options.own !== false && p && okSize(p.width) && okSize(p.height)) {
    let { width, height } = p;
    const m = p.margins || {};
    let [mt, mr, mb, ml] = [m.top, m.right, m.bottom, m.left].map((v) => (Number.isFinite(v) ? Math.max(0, v) : 72));
    if ((options.orientation === 'landscape' && width < height) || (options.orientation === 'portrait' && width > height)) {
      [width, height] = [height, width];
      [mt, mr, mb, ml] = [ml, mt, mr, mb];
    }
    // At least a third of the page is left for text.
    const fit = (a, b, total) => {
      const room = total * (2 / 3);
      if (a + b <= room) return [a, b];
      const k = room / (a + b);
      return [a * k, b * k];
    };
    [ml, mr] = fit(ml, mr, width);
    [mt, mb] = fit(mt, mb, height);
    const hd = Number.isFinite(p.header) ? Math.max(0, Math.min(p.header, mt)) : Math.min(36, mt / 2);
    const fd = Number.isFinite(p.footer) ? Math.max(0, Math.min(p.footer, mb)) : Math.min(36, mb / 2);
    return { width, height, left: ml, right: width - mr, top: height - mt, bottom: mb, headerAt: height - hd, footerAt: fd, own: true };
  }
  const g = pageGeometry(options, Boolean(doc.landscape));
  return { width: g.width, height: g.height, left: g.margin, right: g.width - g.margin, top: g.height - g.margin, bottom: g.margin, headerAt: g.height - Math.min(g.margin, 36) / 2, footerAt: Math.min(g.margin, 36) / 2, own: false };
}

const HEADING = { 1: 20, 2: 16, 3: 13.5, 4: 12 };
const LINK = [0.05, 0.33, 0.66];
const isColor = (c) => Array.isArray(c) && c.length === 3 && c.every((v) => Number.isFinite(v));
const clampSize = (v) => Math.max(3, Math.min(160, v));

// ---------- Text into lines ----------
// Pieces of text, split at spaces so lines can break between them. A piece: { segs (shaped text),
// w, size (for the line), draw (the size drawn: smaller for superscript), rise, color, bg, underline,
// strike, space: true when it is a run of spaces, text } or { br: true, size } (a line break).
// `size` is for runs that do not give one; a run's own size is scaled by `scale` (the text size
// option against the usual 11 pt).
// A picture's size in pixels, or null when it cannot be read: a damaged picture is left out (and
// counted, for one sentence to the user) instead of stopping the whole document.
function pictureSize(data, ctx) {
  try {
    const size = imageSize(data);
    if (!size) (ctx.badPictures ||= new Set()).add(data);
    return size;
  } catch (err) {
    if (err?.status !== 400) throw err;
    (ctx.badPictures ||= new Set()).add(data);
    return null;
  }
}
function pieces(runs, base, ctx, scale = base / 11) {
  const out = [];
  for (const r of runs || []) {
    const size = r.size ? clampSize(r.size) * scale : base;
    const script = r.script === 'sup' || r.script === 'sub' ? r.script : null;
    const draw = script ? size * 0.65 : size;
    const rise = script === 'sup' ? size * 0.33 : script === 'sub' ? -size * 0.14 : 0;
    const color = isColor(r.color) && r.color.some((v) => v > 0) ? r.color : r.link ? LINK : null;
    const underline = Boolean(r.underline || (r.link && !isColor(r.color)));
    const bg = isColor(r.bg) ? r.bg : null;
    // A picture in the line (0.89): as wide and tall as the file says, at most the line's width.
    if (r.image) {
      const px = pictureSize(r.image.data, ctx);
      if (!px) continue;
      const w = (r.image.width || (px.width * 72) / 96) * scale;
      const h = (r.image.height || (px.height * 72) / 96) * scale;
      out.push({ img: r.image.data, w, h, size: base, draw: base, rise: 0, segs: [], text: '' });
      continue;
    }
    let text = r.field === 'page' ? String(ctx.pageNo || 1) : r.field === 'pages' ? String(ctx.pageCount || 1) : String(r.text ?? '');
    if (r.caps) text = text.toUpperCase();
    for (const part of text.split(/(\n| +)/)) {
      if (!part) continue;
      if (part === '\n') {
        out.push({ br: true, size });
        continue;
      }
      const sh = shape(part, r, ctx.book, draw);
      for (const m of sh.missing) ctx.missing.add(m);
      out.push({ segs: sh.segs, w: sh.w, size, draw, rise, color, bg, underline, strike: Boolean(r.strike), space: part[0] === ' ', text: part });
    }
  }
  return out;
}
// The height of a line of text of this size: { h, asc }.
function lineBox(size, gap) {
  if (gap && typeof gap === 'object') {
    if (gap.exact > 0) return { h: gap.exact, asc: Math.min(size * 0.8, gap.exact * 0.8) };
    const h = size * (gap.mult > 0 ? gap.mult * 1.17 : 1.17);
    return { h: Math.max(h, gap.atLeast || 0), asc: size * 0.8 + Math.max(0, (gap.atLeast || 0) - h) * 0.5 };
  }
  return { h: size * (gap || 1.3), asc: size * 0.8 };
}
// Lines no wider than `width` (the first `first` points narrower, or wider when it is negative):
// [{ items: [piece], w, h (line height), asc, last }]. A word wider than a whole line is cut.
function wrap(list, width, lineGap = 1.3, first = 0) {
  const lines = [];
  let cur = [];
  let w = 0;
  const room = () => width - (lines.length ? 0 : first);
  const fallback = list.find((p) => p.size)?.size || 11;
  const finish = (last = false) => {
    while (cur.length && cur[cur.length - 1].space) w -= cur.pop().w; // no trailing spaces
    const text = cur.filter((p) => !p.img);
    const size = text.reduce((m, p) => Math.max(m, p.size), text.length ? 0 : fallback) || fallback;
    const box = lineBox(size, lineGap);
    // A picture in the line makes it as tall as the picture, standing on the baseline.
    const img = cur.reduce((m, p) => Math.max(m, p.img ? p.h : 0), 0);
    if (img > box.asc) {
      box.h += img - box.asc;
      box.asc = img;
    }
    lines.push({ items: cur, w, ...box, last });
    cur = [];
    w = 0;
  };
  // A piece on the current line: a picture wider than the line is shrunk to fit, a word longer than
  // any line is cut where it fits (also when it comes after other words: it starts a new line).
  const place = (p) => {
    if (p.img && p.w > room()) {
      const k = Math.max(0.05, room() - w) / p.w;
      const part = { ...p, w: p.w * k, h: p.h * k };
      cur.push(part);
      w += part.w;
      return;
    }
    if (p.w > room() && !p.space && p.segs) {
      let rest = shortSegs(p.segs, p.draw);
      while (rest.length) {
        const { head, rest: more } = cutSegs(rest, room() - w, p.draw);
        const part = { ...p, segs: head, w: head.reduce((a, s) => a + s.w, 0) };
        cur.push(part);
        w += part.w;
        rest = more;
        if (rest.length) finish();
      }
      return;
    }
    cur.push(p);
    w += p.w;
  };
  for (const p of list) {
    if (p.br) {
      finish(true);
      continue;
    }
    if (p.space && !cur.length) continue; // no leading spaces on a wrapped line
    if (w + p.w <= room() + 0.01 || !cur.length) place(p);
    else {
      finish();
      if (!p.space) place(p);
    }
  }
  if (cur.length || !lines.length) finish(true);
  else if (lines.length) lines[lines.length - 1].last = true;
  return lines;
}
// Draws a line's pieces starting at x on the baseline y. place(data, x, y, w, h) draws a picture.
function drawLine(c, line, x, y, align = 'left', width = 0, place = null) {
  let gaps = 0;
  if (align === 'justify' && !line.last) {
    for (let i = 1; i < line.items.length - 1; i++) if (line.items[i].space) gaps++;
  }
  const extra = gaps ? Math.max(0, width - line.w) / gaps : 0;
  let at = align === 'center' ? x + (width - line.w) / 2 : align === 'right' ? x + width - line.w : x;
  line.items.forEach((p, i) => {
    const pw = p.w + (p.space && gaps && i > 0 && i < line.items.length - 1 ? extra : 0);
    if (p.img) {
      if (place) place(p.img, at, y, pw, p.h);
      at += pw;
      return;
    }
    if (p.bg) c.save().color(...p.bg).rect(at, y - p.size * 0.24, pw, p.size * 1.12, { fill: true, stroke: false }).restore();
    if (!p.space) {
      if (p.color) c.save().color(...p.color);
      drawSegs(c, p.segs, at, y + p.rise, p.draw);
      if (p.color) c.restore();
    }
    if (p.underline || p.strike) {
      const lw = Math.max(0.5, p.draw / 18);
      c.save().lineWidth(lw);
      if (p.color) c.stroke(...p.color);
      if (p.underline) c.line(at, y + p.rise - p.draw * 0.12, at + pw, y + p.rise - p.draw * 0.12);
      if (p.strike) c.line(at, y + p.rise + p.draw * 0.28, at + pw, y + p.rise + p.draw * 0.28);
      c.restore();
    }
    at += pw;
  });
}
const plainText = (runs) => (runs || []).map((r) => r.text || '').join('');
const lineText = (line) => line.items.map((p) => (p.space ? ' ' : segsText(p.segs))).join('');

const num = (v) => String(Math.round(v * 1000) / 1000);
// The words on a slide, for the page's caption.
const slideWords = (b) => (b.shapes || []).flatMap((s) => [
  ...(s.text?.paras || []).map((p) => plainText(p.runs.filter((r) => !r.field))),
  ...(s.table?.rows || []).flatMap((r) => r.cells.map((x) => plainText(x.runs))),
]).join(' ').replace(/\s+/g, ' ').trim();

// The outline of a slide shape (a PowerPoint preset: rectangle, rounded rectangle, oval, triangle…)
// as a path on content c, box x, y (bottom left), w, h; adj: the preset's first adjustment (0–1).
// Returns true for an open line (to stroke, not fill). Presets it does not know are rectangles.
function geomPath(c, geom, x, y, w, h, adj, paths = null) {
  if (Array.isArray(paths) && paths.length) return customPath(c, paths, x, y, w, h);
  const P = (pts) => c.raw(pts.map(([px, py], i) => `${num(px)} ${num(py)} ${i ? 'l' : 'm'}`).join(' ') + ' h');
  const K = 0.5523;
  const ellipse = (cx, cy, rx, ry) => c.raw([
    `${num(cx + rx)} ${num(cy)} m`,
    `${num(cx + rx)} ${num(cy + ry * K)} ${num(cx + rx * K)} ${num(cy + ry)} ${num(cx)} ${num(cy + ry)} c`,
    `${num(cx - rx * K)} ${num(cy + ry)} ${num(cx - rx)} ${num(cy + ry * K)} ${num(cx - rx)} ${num(cy)} c`,
    `${num(cx - rx)} ${num(cy - ry * K)} ${num(cx - rx * K)} ${num(cy - ry)} ${num(cx)} ${num(cy - ry)} c`,
    `${num(cx + rx * K)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ry * K)} ${num(cx + rx)} ${num(cy)} c h`,
  ].join(' '));
  const a = (d) => (Number.isFinite(adj) ? Math.max(0, Math.min(1, adj)) : d);
  const top = y + h;
  switch (geom) {
    case 'line': case 'straightConnector1': case 'bentConnector2': case 'bentConnector3': case 'curvedConnector3':
      c.raw(`${num(x)} ${num(top)} m ${num(x + w)} ${num(y)} l`);
      return true;
    case 'flowChartDocument': case 'wave': case 'flowChartTerminator': case 'plus': case 'star5': case 'pentagon': case 'octagon':
      customPath(c, [{ w: 21600, h: 21600, fill: true, cmds: PRESET_PATHS[geom] }], x, y, w, h);
      return false;
    case 'ellipse': case 'flowChartConnector':
      ellipse(x + w / 2, y + h / 2, w / 2, h / 2);
      return false;
    case 'roundRect': case 'flowChartAlternateProcess': {
      const r = Math.min(w, h) * a(0.16667);
      const q = r * (1 - K);
      c.raw([
        `${num(x + r)} ${num(y)} m ${num(x + w - r)} ${num(y)} l`,
        `${num(x + w - q)} ${num(y)} ${num(x + w)} ${num(y + q)} ${num(x + w)} ${num(y + r)} c`,
        `${num(x + w)} ${num(top - r)} l ${num(x + w)} ${num(top - q)} ${num(x + w - q)} ${num(top)} ${num(x + w - r)} ${num(top)} c`,
        `${num(x + r)} ${num(top)} l ${num(x + q)} ${num(top)} ${num(x)} ${num(top - q)} ${num(x)} ${num(top - r)} c`,
        `${num(x)} ${num(y + r)} l ${num(x)} ${num(y + q)} ${num(x + q)} ${num(y)} ${num(x + r)} ${num(y)} c h`,
      ].join(' '));
      return false;
    }
    case 'triangle': case 'flowChartExtract': P([[x, y], [x + w, y], [x + w * a(0.5), top]]); return false;
    case 'rtTriangle': P([[x, top], [x, y], [x + w, y]]); return false;
    case 'diamond': case 'flowChartDecision': P([[x + w / 2, top], [x + w, y + h / 2], [x + w / 2, y], [x, y + h / 2]]); return false;
    case 'parallelogram': case 'flowChartInputOutput': {
      const d = Math.min(w, h) * a(0.25);
      P([[x + d, top], [x + w, top], [x + w - d, y], [x, y]]);
      return false;
    }
    case 'trapezoid': {
      const d = Math.min(w, h) * a(0.25);
      P([[x + d, top], [x + w - d, top], [x + w, y], [x, y]]);
      return false;
    }
    case 'hexagon': {
      const d = Math.min(w, h) * a(0.25);
      P([[x + d, top], [x + w - d, top], [x + w, y + h / 2], [x + w - d, y], [x + d, y], [x, y + h / 2]]);
      return false;
    }
    case 'homePlate': {
      const d = Math.min(w, h) * a(0.5);
      P([[x, top], [x + w - d, top], [x + w, y + h / 2], [x + w - d, y], [x, y]]);
      return false;
    }
    case 'chevron': {
      const d = Math.min(w, h) * a(0.5);
      P([[x, top], [x + w - d, top], [x + w, y + h / 2], [x + w - d, y], [x, y], [x + d, y + h / 2]]);
      return false;
    }
    case 'rightArrow': {
      const t = h * a(0.5);
      const d = Math.min(w, h) * 0.5;
      const m = y + h / 2;
      P([[x, m + t / 2], [x + w - d, m + t / 2], [x + w - d, top], [x + w, m], [x + w - d, y], [x + w - d, m - t / 2], [x, m - t / 2]]);
      return false;
    }
    case 'leftArrow': {
      const t = h * a(0.5);
      const d = Math.min(w, h) * 0.5;
      const m = y + h / 2;
      P([[x + w, m + t / 2], [x + d, m + t / 2], [x + d, top], [x, m], [x + d, y], [x + d, m - t / 2], [x + w, m - t / 2]]);
      return false;
    }
    default:
      c.raw(`${num(x)} ${num(y)} ${num(w)} ${num(h)} re`);
      return false;
  }
}

// A straight gradient ({ angle (degrees, clockwise from left to right), stops }) over box x, y, w, h
// (inside the current clip).
function gradientIn(c, g, x, y, w, h) {
  const r = ((Number(g.angle) || 0) * Math.PI) / 180;
  const [dx, dy] = [Math.cos(r), -Math.sin(r)];
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const [cx, cy] = [x + w / 2, y + h / 2];
  c.gradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half, g.stops);
}
// Presets drawn from their outline in 21600ths of the box.
const PRESET_PATHS = {
  flowChartDocument: [['M', 0, 0], ['L', 21600, 0], ['L', 21600, 17322], ['C', 10800, 17322, 10800, 23922, 0, 20172], ['Z']],
  wave: [['M', 0, 2700], ['C', 7200, -2700, 14400, 8100, 21600, 2700], ['L', 21600, 18900], ['C', 14400, 24300, 7200, 13500, 0, 18900], ['Z']],
  flowChartTerminator: [['M', 3475, 0], ['L', 18125, 0], ['C', 22758, 0, 22758, 21600, 18125, 21600], ['L', 3475, 21600], ['C', -1158, 21600, -1158, 0, 3475, 0], ['Z']],
  plus: [['M', 5400, 0], ['L', 16200, 0], ['L', 16200, 5400], ['L', 21600, 5400], ['L', 21600, 16200], ['L', 16200, 16200], ['L', 16200, 21600], ['L', 5400, 21600], ['L', 5400, 16200], ['L', 0, 16200], ['L', 0, 5400], ['L', 5400, 5400], ['Z']],
  star5: [['M', 10800, 0], ['L', 13350, 8250], ['L', 21600, 8250], ['L', 14920, 13350], ['L', 17470, 21600], ['L', 10800, 16500], ['L', 4130, 21600], ['L', 6680, 13350], ['L', 0, 8250], ['L', 8250, 8250], ['Z']],
  pentagon: [['M', 10800, 0], ['L', 21600, 8250], ['L', 17470, 21600], ['L', 4130, 21600], ['L', 0, 8250], ['Z']],
  octagon: [['M', 6326, 0], ['L', 15274, 0], ['L', 21600, 6326], ['L', 21600, 15274], ['L', 15274, 21600], ['L', 6326, 21600], ['L', 0, 15274], ['L', 0, 6326], ['Z']],
};

// A freeform outline (office-pptx.js customPaths) in box x, y (bottom left), w, h. True when no part
// of it is filled (lines only).
function customPath(c, paths, x, y, w, h) {
  const ops = [];
  for (const p of paths) {
    const sx = p.w > 0 ? w / p.w : 0;
    const sy = p.h > 0 ? h / p.h : 0;
    const X = (v) => num(x + v * sx);
    const Y = (v) => num(y + h - v * sy);
    let cx = 0;
    let cy = 0;
    for (const m of p.cmds) {
      if (m[0] === 'M' || m[0] === 'L') {
        [cx, cy] = [m[1], m[2]];
        ops.push(`${X(cx)} ${Y(cy)} ${m[0] === 'M' ? 'm' : 'l'}`);
      } else if (m[0] === 'C') {
        ops.push(`${X(m[1])} ${Y(m[2])} ${X(m[3])} ${Y(m[4])} ${X(m[5])} ${Y(m[6])} c`);
        [cx, cy] = [m[5], m[6]];
      } else if (m[0] === 'Q') {
        // A quadratic curve as a cubic one.
        const [qx, qy, ex, ey] = m.slice(1);
        ops.push(`${X(cx + (2 / 3) * (qx - cx))} ${Y(cy + (2 / 3) * (qy - cy))} ${X(ex + (2 / 3) * (qx - ex))} ${Y(ey + (2 / 3) * (qy - ey))} ${X(ex)} ${Y(ey)} c`);
        [cx, cy] = [ex, ey];
      } else if (m[0] === 'A') {
        // An arc of an ellipse from the current point, in pieces of at most 90°.
        const [rx, ry, start, sweep] = m.slice(1);
        const rad = Math.PI / 180;
        const ox = cx - rx * Math.cos(start * rad);
        const oy = cy - ry * Math.sin(start * rad);
        const n = Math.max(1, Math.min(16, Math.ceil(Math.abs(sweep) / 90)));
        for (let i = 0; i < n; i++) {
          const a1 = (start + (sweep * i) / n) * rad;
          const a2 = (start + (sweep * (i + 1)) / n) * rad;
          const k = (4 / 3) * Math.tan((a2 - a1) / 4);
          ops.push(`${X(ox + rx * (Math.cos(a1) - k * Math.sin(a1)))} ${Y(oy + ry * (Math.sin(a1) + k * Math.cos(a1)))} ${X(ox + rx * (Math.cos(a2) + k * Math.sin(a2)))} ${Y(oy + ry * (Math.sin(a2) - k * Math.cos(a2)))} ${X(ox + rx * Math.cos(a2))} ${Y(oy + ry * Math.sin(a2))} c`);
        }
        cx = ox + rx * Math.cos((start + sweep) * rad);
        cy = oy + ry * Math.sin((start + sweep) * rad);
      } else if (m[0] === 'Z') ops.push('h');
    }
  }
  c.raw(ops.join(' '));
  return paths.every((p) => !p.fill);
}

// ---------- Blocks flowing down a page ----------
// One area text flows into: the body of the pages (paged: a new page when it is full), or a page's
// header or footer (not paged).
class Flow {
  constructor(ctx, { left, right, top, bottom, paged, page }) {
    Object.assign(this, { ctx, left, width: right - left, top, bottom, paged });
    this.page = page || null;
    this.y = top;
    if (paged) this.newPage();
  }
  get c() { return this.page.c; }
  // Draws a picture on this page (registered in its resources).
  // A picture on the page; `behind`: under everything else on it (a letterhead's background, drawn
  // with the header after the body), in the order such pictures come.
  place(data, x, y, w, h, behind = false) {
    const key = `Im${++this.ctx.imageNo}`;
    this.page.images[key] = this.ctx.embed(data);
    this.c.image(key, x, y, w, h);
    if (behind) {
      this.page.under = (this.page.under || 0) + 1;
      this.c.ops.splice(this.page.under - 1, 0, this.c.ops.pop());
    }
  }
  newPage() {
    this.page = { c: new Content(), images: {}, caption: '' };
    this.ctx.pages.push(this.page);
    this.y = this.top;
  }
  fresh() { return this.y === this.top; }
  // Room for h more points here, or a new page.
  need(h) {
    if (this.paged && this.y - h < this.bottom - 0.01 && !this.fresh()) this.newPage();
  }
  note(t) {
    if (this.paged && !this.page.caption && t.trim()) this.page.caption = t.trim().replace(/\s+/g, ' ').slice(0, 90);
  }
  paragraph(runs, { size = this.ctx.base, scale = size / 11, indent = 0, right = 0, first = 0, align = 'left', before = 0, after = this.ctx.base * 0.55, bullet = null, lineGap = 1.3, bg = null, nowrap = false } = {}) {
    const x = this.left + indent;
    const w = Math.max(24, this.width - indent - right);
    const list = pieces(runs, size, this.ctx, scale);
    // nowrap: one line per line break, however long (a slide's text box set not to wrap).
    const lines = wrap(list, nowrap ? 1e6 : w, lineGap, first);
    if (!this.fresh()) this.y -= before;
    lines.forEach((line, i) => {
      this.need(line.h);
      const lx = x + (i === 0 ? first : 0);
      if (bg) this.c.save().color(...bg).rect(x - 2, this.y - line.h, w + 4, line.h, { fill: true, stroke: false }).restore();
      if (i === 0 && bullet?.runs) {
        // A bullet of its own look (a slide's), at `at` from the text's left edge.
        const bl = wrap(pieces(bullet.runs, size, this.ctx, scale), 1e6, lineGap)[0];
        drawLine(this.c, bl, Number.isFinite(bullet.at) ? x + bullet.at : lx - bl.w - 4, this.y - line.asc);
      } else if (i === 0 && bullet) this.c.text(lx - bullet.w - 4, this.y - line.asc, bullet.buf, FONTS.regular, size);
      drawLine(this.c, line, lx, this.y - line.asc, align, w - (i === 0 ? first : 0), (...a) => this.place(...a));
      this.y -= line.h;
    });
    this.note(plainText(runs));
    this.y -= after;
  }
  // A paragraph's options from its block (0.89: the file's spacing and indents when it gives them).
  options(b, size) {
    const base = this.ctx.base;
    const k = base / 11;
    return {
      size,
      scale: k,
      indent: Number.isFinite(b.left) ? Math.max(0, b.left) : Math.min(6, b.indent || 0) * 18,
      right: Number.isFinite(b.right) ? Math.max(0, b.right) : 0,
      first: Number.isFinite(b.first) ? b.first : 0,
      align: ['left', 'center', 'right', 'justify'].includes(b.align) ? (b.align === 'justify' && !b.own ? 'left' : b.align) : 'left',
      before: Number.isFinite(b.before) ? Math.max(0, b.before) * k : 0,
      after: Number.isFinite(b.after) ? Math.max(0, b.after) * k : base * 0.55,
      lineGap: b.line && typeof b.line === 'object' ? { mult: b.line.mult, exact: b.line.exact ? b.line.exact * k : 0, atLeast: b.line.atLeast ? b.line.atLeast * k : 0 } : 1.3,
      bg: isColor(b.bg) ? b.bg : null,
    };
  }
  blocks(list) {
    for (const b of list || []) this.block(b);
  }
  block(b) {
    const { base } = this.ctx;
    if (b.type === 'pagebreak') {
      if (this.paged && !this.fresh()) this.newPage();
    } else if (b.type === 'heading') {
      if (b.own) {
        const size = (HEADING[b.level] || 12) * (base / 11);
        const runs = (b.runs || []).map((r) => (r.size ? r : { ...r, size: HEADING[b.level] || 12 }));
        const top = Math.max(...runs.map((r) => r.size), 1) * (base / 11);
        this.need(top * 1.3 + base * 2.6);
        this.paragraph(runs, this.options(b, size));
      } else {
        const size = (HEADING[b.level] || 12) * (base / 11);
        // A heading is not left alone at the bottom of a page.
        this.need(size * 1.3 + base * 2.6);
        this.paragraph((b.runs || []).map((r) => ({ ...r, bold: true, size: undefined })), { size, before: size * 0.7, after: size * 0.35 });
      }
    } else if (b.type === 'paragraph') {
      if (!(b.runs || []).some((r) => (r.text || '').trim() || r.field)) {
        if (b.own) {
          const o = this.options(b, base);
          const size = (b.size ? clampSize(b.size) : 11) * (base / 11);
          const h = lineBox(size, o.lineGap).h + o.before + o.after;
          if (!this.fresh()) this.y -= h;
        } else if (!this.fresh()) this.y -= base * 0.8;
        return;
      }
      this.paragraph(b.runs, this.options(b, base));
    } else if (b.type === 'list') {
      let n = Number.isInteger(b.start) ? b.start : 1;
      const counters = [];
      (b.items || []).forEach((item) => {
        const level = Math.max(0, Math.min(4, item.level || 0));
        counters.length = level + 1;
        counters[level] = (counters[level] || (level === 0 ? n - 1 : 0)) + 1;
        const label = b.ordered ? `${counters[level]}.` : level % 2 ? '–' : '•';
        const buf = encodeWinAnsi(label);
        this.paragraph(item.runs, { indent: 18 + level * 18, after: base * 0.25, bullet: { buf, w: widthOf(buf, FONTS.regular, base) } });
      });
      n = 1;
      this.y -= base * 0.3;
    } else if (b.type === 'code') {
      const size = base * 0.85;
      const lines = String(b.text || '').replace(/\t/g, '    ').split('\n');
      const charsPerLine = Math.max(10, Math.floor((this.width - 12) / (size * 0.6)));
      const wrapped = lines.flatMap((l) => (l.length ? [...l].reduce((a, ch, i) => (i % charsPerLine ? a[a.length - 1] += ch : a.push(ch), a), []) : ['']));
      const lh = size * 1.35;
      let i = 0;
      while (i < wrapped.length) {
        this.need(lh + 8);
        const fit = this.paged ? Math.max(1, Math.floor((this.y - this.bottom - 8) / lh)) : wrapped.length;
        const chunk = wrapped.slice(i, i + fit);
        const h = chunk.length * lh + 8;
        this.c.save().color(0.95, 0.95, 0.96).rect(this.left, this.y - h, this.width, h, { fill: true, stroke: false }).restore();
        chunk.forEach((l, k) => {
          const sh = shape(l, { mono: true }, this.ctx.book, size);
          for (const m of sh.missing) this.ctx.missing.add(m);
          drawSegs(this.c, sh.segs, this.left + 6, this.y - 4 - size * 0.85 - k * lh, size);
        });
        this.note(chunk.join(' '));
        this.y -= h;
        i += chunk.length;
      }
      this.y -= base * 0.55;
    } else if (b.type === 'rule') {
      this.need(base);
      this.y -= base * 0.4;
      this.c.save().stroke(0.75, 0.75, 0.78).lineWidth(0.75).line(this.left, this.y, this.left + this.width, this.y).restore();
      this.y -= base * 0.6;
    } else if (b.type === 'image') {
      const size = pictureSize(b.data, this.ctx);
      if (!size) return;
      // Its own size in points when known; else its pixels at 96 dpi; never wider or taller than the page.
      let w = b.width || (size.width * 72) / 96;
      let h = b.height || (size.height * 72) / 96;
      const maxH = this.paged ? this.top - this.bottom : Math.max(h, 1);
      const scale = Math.min(1, this.width / w, maxH / h);
      w *= scale;
      h *= scale;
      if (b.float && typeof b.float === 'object') {
        // Placed on the page where the document puts it (0.89); the text does not move for it.
        const f = b.float;
        const g = this.ctx.geom;
        const [x0, xw] = f.fromX === 'page' ? [0, g.width] : [g.left, g.right - g.left];
        const x = f.alignX === 'center' ? x0 + (xw - w) / 2 : f.alignX === 'right' || f.alignX === 'outside' ? x0 + xw - w : x0 + (Number(f.x) || 0);
        const [y0, yh] = f.fromY === 'page' ? [g.height, g.height] : f.fromY === 'para' ? [this.y, this.y - this.bottom] : [g.top, g.top - g.bottom];
        const top = f.alignY === 'center' ? y0 - (yh - h) / 2 : f.alignY === 'bottom' ? y0 - yh + h : y0 - (Number(f.y) || 0);
        this.place(b.data, x, top - h, w, h, f.behind === true);
        this.note(b.alt || '');
        return;
      }
      this.need(h + 4);
      const x = b.align === 'left' ? this.left : b.align === 'right' ? this.left + this.width - w : this.left + (this.width - w) / 2;
      this.place(b.data, x, this.y - h, w, h);
      this.y -= h + (b.after ?? base * 0.6);
      this.note(b.alt || '');
    } else if (b.type === 'table') {
      this.table(b);
    } else if (b.type === 'slide') {
      this.slide(b);
    }
  }

  // ----- Slides (0.89) -----
  // A slide on a page of its own, scaled to fit the page's text area (all of the page when the page
  // is the slide's own size); shapes, text, pictures and tables where the slide puts them.
  slide(b) {
    const W = b.width > 0 ? b.width : 720;
    const H = b.height > 0 ? b.height : 540;
    if (this.page.c.ops.length || !this.fresh()) this.newPage();
    const room = this.top - this.bottom;
    const k = Math.min(this.width / W, room / H);
    const { c } = this;
    const base = this.ctx.base;
    this.ctx.base = 11;
    // Slide numbers on the slide are the page's number.
    this.ctx.pageNo = this.ctx.pages.length;
    c.save().transform(k, 0, 0, k, this.left + (this.width - W * k) / 2, this.bottom + (room - H * k) / 2);
    c.raw(`0 0 ${num(W)} ${num(H)} re W n`);
    c.save().color(...(isColor(b.bg) ? b.bg : [1, 1, 1])).rect(0, 0, W, H, { fill: true, stroke: false }).restore();
    if (b.bgGrad) gradientIn(c, b.bgGrad, 0, 0, W, H);
    if (b.bgImage && pictureSize(b.bgImage, this.ctx)) this.place(b.bgImage, 0, 0, W, H);
    for (const s of b.shapes || []) {
      try {
        if (s.kind === 'picture') this.slidePicture(s, H);
        else if (s.kind === 'table') this.slideTable(s, H);
        else this.slideShape(s, H);
      } catch (err) {
        if (!(err instanceof RangeError)) throw err;
      }
    }
    c.restore();
    this.ctx.base = base;
    this.note(slideWords(b) || `Slide ${b.number || ''}`.trim());
    this.y = this.bottom;
  }
  // Turns (and flips) what follows about the centre of box s; true when it did (restore after).
  turn(s, H, { flips = true } = {}) {
    const rot = Number(s.rot) || 0;
    const fx = flips && s.flipH ? -1 : 1;
    const fy = flips && s.flipV ? -1 : 1;
    if (!rot && fx === 1 && fy === 1) return false;
    const cx = s.x + s.w / 2;
    const cy = H - s.y - s.h / 2;
    const r = (-rot * Math.PI) / 180;
    const [a, b, c, d] = [Math.cos(r) * fx, Math.sin(r) * fx, -Math.sin(r) * fy, Math.cos(r) * fy];
    this.c.save().transform(a, b, c, d, cx - (a * cx + c * cy), cy - (b * cx + d * cy));
    return true;
  }
  slideShape(s, H) {
    const { c } = this;
    const y0 = H - s.y - s.h;
    if (s.fill || s.line) {
      const turned = this.turn(s, H);
      c.save();
      if (s.fillAlpha < 1) c.opacity(Math.max(0, s.fillAlpha));
      if (s.fill) c.color(...s.fill);
      if (s.line) c.stroke(...s.line).lineWidth(Math.max(0.1, s.lineWidth || 0.75));
      if (s.fill && s.fillGrad) {
        // A gradient fills the outline; the line is drawn over it.
        c.save();
        if (!geomPath(c, s.geom, s.x, y0, s.w, s.h, s.adj, s.paths)) {
          c.raw('W n');
          gradientIn(c, s.fillGrad, s.x, y0, s.w, s.h);
        } else c.raw('n');
        c.restore();
        if (s.line) {
          geomPath(c, s.geom, s.x, y0, s.w, s.h, s.adj, s.paths);
          c.raw('S');
        }
      } else {
        const open = geomPath(c, s.geom, s.x, y0, s.w, s.h, s.adj, s.paths);
        c.raw(open ? (s.line ? 'S' : 'n') : s.fill && s.line ? 'B' : s.fill ? 'f' : 'S');
      }
      c.restore();
      if (turned) c.restore();
    }
    if (s.text) {
      const turned = this.turn(s, H, { flips: false });
      this.slideText(s.textBox ? { ...s, ...s.textBox } : s, H);
      if (turned) c.restore();
    }
  }
  slideText(s, H) {
    const t = s.text;
    const [l, tp, r, bt] = (t.inset || [7.2, 3.6, 7.2, 3.6]).map((v) => Math.max(0, Number(v) || 0));
    const left = s.x + l;
    const right = Math.max(left + 4, s.x + s.w - r);
    const run = (f) => {
      for (const p of t.paras || []) f.slidePara(p, t.nowrap);
    };
    // How tall the text is, to put it at the top, middle or bottom of its box.
    const scratch = new Flow(this.ctx, { left, right, top: 0, bottom: -1e9, paged: false, page: { c: new Content(), images: {}, caption: '' } });
    run(scratch);
    const textH = -scratch.y;
    const boxTop = H - s.y - tp;
    const boxH = s.h - tp - bt;
    const top = t.anchor === 'ctr' ? boxTop - (boxH - textH) / 2 : t.anchor === 'b' ? boxTop - (boxH - textH) : boxTop;
    run(new Flow(this.ctx, { left, right, top, bottom: -1e9, paged: false, page: this.page }));
  }
  slidePara(p, nowrap) {
    const size = p.size > 0 ? p.size : 18;
    const lineGap = p.line && typeof p.line === 'object' ? { mult: p.line.mult, exact: p.line.exact || 0, atLeast: 0 } : { mult: 1 };
    const before = Math.max(0, Number(p.before) || 0);
    const after = Math.max(0, Number(p.after) || 0);
    if (!(p.runs || []).some((x) => (x.text || '').trim())) {
      this.y -= (this.fresh() ? 0 : before) + lineBox(size, lineGap).h + after;
      return;
    }
    this.paragraph(p.runs, {
      size, scale: 1, indent: Math.max(0, Number(p.left) || 0), first: Number(p.first) || 0,
      align: ['center', 'right', 'justify'].includes(p.align) ? p.align : 'left',
      before, after, lineGap, bullet: p.bullet?.runs ? p.bullet : null, nowrap,
    });
  }
  slidePicture(s, H) {
    const { c } = this;
    const y0 = H - s.y - s.h;
    const turned = this.turn(s, H);
    c.save();
    if ((s.geom && s.geom !== 'rect') || s.paths) {
      if (!geomPath(c, s.geom, s.x, y0, s.w, s.h, s.adj, s.paths)) c.raw('W n');
    }
    let [x, y, w, h] = [s.x, y0, s.w, s.h];
    if (Array.isArray(s.crop)) {
      // Cropped: the whole picture is larger, and only the box shows.
      const [cl, ct, cr, cb] = s.crop;
      c.raw(`${num(s.x)} ${num(y0)} ${num(s.w)} ${num(s.h)} re W n`);
      w = s.w / (1 - cl - cr);
      h = s.h / (1 - ct - cb);
      x = s.x - cl * w;
      y = y0 - cb * h;
    }
    if (pictureSize(s.data, this.ctx)) this.place(s.data, x, y, w, h);
    c.restore();
    if (turned) c.restore();
  }
  slideTable(s, H) {
    new Flow(this.ctx, { left: s.x, right: s.x + Math.max(s.w, 24), top: H - s.y, bottom: -1e9, paged: false, page: this.page }).table(s.table);
  }

  // ----- Tables -----
  table(b) {
    const { base } = this.ctx;
    const rows = (b.rows || []).filter((r) => r.cells?.length);
    if (!rows.length) return;
    const cols = Math.max(...rows.map((r) => r.cells.reduce((n, cell) => n + Math.max(1, cell.colspan || 1), 0)));
    const size = b.own ? base : base * (cols > 8 ? 0.72 : cols > 5 ? 0.8 : 0.88);
    const padX = b.own ? 5 : 3;
    const padY = b.own ? 2 : 3;
    const width = this.width;
    let left = this.left;
    // Column widths: as the document says, else from the text (each column at least its longest
    // word, the rest shared by how much text each has).
    let widths;
    const pt = Array.isArray(b.widthsPt) && b.widthsPt.length === cols && b.widthsPt.every((x) => x > 0) ? b.widthsPt : null;
    const ptSum = pt ? pt.reduce((a, x) => a + x, 0) : 0;
    if (pt && ptSum <= width + 1) {
      widths = pt;
      if (b.align === 'center') left += (width - ptSum) / 2;
      else if (b.align === 'right') left += width - ptSum;
    } else if (Array.isArray(b.widths) && b.widths.length === cols && b.widths.every((x) => x > 0)) {
      const sum = b.widths.reduce((a, x) => a + x, 0);
      widths = b.widths.map((x) => (x / sum) * width);
    } else if (pt) {
      widths = pt.map((x) => (x / ptSum) * width);
    } else {
      const longest = Array(cols).fill(0);
      const total = Array(cols).fill(0);
      for (const r of rows) {
        let col = 0;
        for (const cell of r.cells) {
          const span = Math.max(1, cell.colspan || 1);
          if (span === 1 && col < cols) {
            const ps = pieces(cell.runs, size, this.ctx, b.own ? base / 11 : size / 11);
            const words = ps.filter((p) => p.segs && !p.space);
            longest[col] = Math.max(longest[col], ...words.map((p) => p.w), 12);
            total[col] = Math.max(total[col], ps.reduce((n, p) => n + (p.w || 0), 0));
          }
          col += span;
        }
      }
      const min = longest.map((x) => Math.min(x + 2 * padX, (width / cols) * 1.6));
      const want = total.map((x, i) => Math.max(min[i], x + 2 * padX));
      const wantSum = want.reduce((a, x) => a + x, 0);
      if (wantSum <= width) widths = want.map((x) => x * (width / wantSum));
      else {
        const minSum = min.reduce((a, x) => a + x, 0);
        if (minSum >= width) widths = min.map((x) => x * (width / minSum));
        else {
          const extra = width - minSum;
          const over = want.map((x, i) => x - min[i]);
          const overSum = over.reduce((a, x) => a + x, 0) || 1;
          widths = min.map((x, i) => x + (over[i] / overSum) * extra);
        }
      }
    }
    const tableW = widths.reduce((a, x) => a + x, 0);
    const borders = b.borders === false ? null : isColor(b.borders) ? b.borders : [0.72, 0.74, 0.78];
    const lay = (r) => {
      let col = 0;
      const cells = r.cells.map((cell) => {
        const span = Math.max(1, cell.colspan || 1);
        const w = widths.slice(col, col + span).reduce((a, x) => a + x, 0);
        const x = left + widths.slice(0, col).reduce((a, v) => a + v, 0);
        col += span;
        const runs = r.header && !b.own ? (cell.runs || []).map((x2) => ({ ...x2, bold: true })) : cell.runs;
        const lines = wrap(pieces(runs, size, this.ctx, b.own ? base / 11 : size / 11), Math.max(4, w - 2 * padX), b.own ? { mult: 1 } : 1.25);
        return { x, w, lines, align: cell.align || 'left', bg: isColor(cell.bg) ? cell.bg : null, frame: cell.border !== false, h: lines.reduce((a, l) => a + l.h, 0) + 2 * padY };
      });
      return { header: Boolean(r.header), cells, h: Math.max(size * 1.25 + 2 * padY, Number(r.height) > 0 ? Math.min(r.height, 2000) : 0, ...cells.map((x) => x.h)) };
    };
    const laid = rows.map(lay);
    const headers = [];
    for (const r of laid) {
      if (r.header) headers.push(r);
      else break;
    }
    const maxH = this.paged ? this.top - this.bottom : Infinity;
    const drawRow = (r) => {
      const { c } = this;
      // A row taller than a page keeps the lines that fit.
      const h = Math.min(r.h, maxH);
      if (r.header && !b.own) c.save().color(0.93, 0.94, 0.96).rect(left, this.y - h, tableW, h, { fill: true, stroke: false }).restore();
      for (const cell of r.cells) if (cell.bg) c.save().color(...cell.bg).rect(cell.x, this.y - h, cell.w, h, { fill: true, stroke: false }).restore();
      if (borders) {
        c.save().stroke(...borders).lineWidth(0.5);
        for (const cell of r.cells) if (cell.frame) c.rect(cell.x, this.y - h, cell.w, h);
        c.restore();
      }
      for (const cell of r.cells) {
        let ty = this.y - padY;
        for (const line of cell.lines) {
          if (ty - line.h < this.y - h - 0.01) break;
          drawLine(c, line, cell.x + padX, ty - line.asc, cell.align, cell.w - 2 * padX, (...a) => this.place(...a));
          ty -= line.h;
        }
      }
      this.note(r.cells.map((x) => x.lines.map(lineText).join(' ')).join(' '));
      this.y -= h;
    };
    if (!this.fresh()) this.y -= b.own ? 0 : base * 0.3;
    laid.forEach((r, i) => {
      const isHeader = i < headers.length;
      // Keep the header rows with the first body row.
      const first = isHeader ? headers.reduce((a, x) => a + x.h, 0) + (laid[headers.length]?.h || 0) : Math.min(r.h, maxH);
      if (this.paged && this.y - first < this.bottom - 0.01 && !this.fresh()) {
        this.newPage();
        if (!isHeader) headers.forEach(drawRow);
      }
      drawRow(r);
    });
    this.y -= b.own ? (Number.isFinite(b.after) ? b.after : 0) : base * 0.7;
  }
}

// ---------- A document on pages ----------
// doc: { title, blocks, landscape, page, header, footer, fonts }; options: page size, orientation,
// margin, fontSize (8–16), own (false: the options' page, not the document's). Returns { pdf: Buffer,
// pages: n, captions: [first words of each page], missing: [characters no font could show], notes:
// [sentences for the user about fonts replaced] }.
export function docToPdf(doc, options = {}, meta = {}) {
  const g = docGeometry(doc, options);
  const base = Math.max(8, Math.min(16, Number(options.fontSize) || 11));
  const writer = new PdfWriter({ title: meta.title || doc.title || '', author: meta.author || '' });
  const book = new FontBook(doc.fonts || []);
  const embedded = new Map();
  const ctx = {
    base, book, writer, pages: [], imageNo: 0, missing: new Set(), pageNo: 1, pageCount: 1, geom: g,
    // A picture used again (a logo in the header of every page) is written once.
    embed: (data) => {
      if (!embedded.has(data)) embedded.set(data, embedImage(writer, data).id);
      return embedded.get(data);
    },
  };
  const header = Array.isArray(doc.header) && doc.header.length ? doc.header : null;
  const footer = Array.isArray(doc.footer) && doc.footer.length ? doc.footer : null;
  // How tall a header or footer is, laid out on a page of its own (not kept).
  const measure = (blocks) => {
    const keep = ctx.pages;
    ctx.pages = [];
    const f = new Flow(ctx, { left: g.left, right: g.right, top: 10000, bottom: 0, paged: false, page: { c: new Content(), images: {}, caption: '' } });
    ctx.pageNo = 99;
    ctx.pageCount = 99;
    f.blocks(blocks);
    ctx.pages = keep;
    return Math.max(0, 10000 - f.y);
  };
  let top = g.top;
  let bottom = g.bottom;
  if (header) top = Math.min(top, g.headerAt - measure(header));
  const footH = footer ? measure(footer) : 0;
  if (footer) bottom = Math.max(bottom, g.footerAt + footH);
  if (top - bottom < 72) {
    top = g.top;
    bottom = g.bottom;
  }
  ctx.pageNo = 1;
  // A presentation: one page per slide, so its page count is known before it is laid out.
  const slides = (doc.blocks || []).filter((b) => b.type === 'slide').length;
  if (slides) ctx.pageCount = slides;
  const body = new Flow(ctx, { left: g.left, right: g.right, top, bottom, paged: true });
  body.blocks(doc.blocks);
  // A document with nothing on it still makes one page; empty pages at the end are dropped.
  const pages = ctx.pages.filter((p, i) => p.c.ops.length || i === 0);
  ctx.pageCount = pages.length;
  pages.forEach((p, i) => {
    ctx.pageNo = i + 1;
    if (header) new Flow(ctx, { left: g.left, right: g.right, top: g.headerAt, bottom: 0, paged: false, page: p }).blocks(header);
    if (footer) new Flow(ctx, { left: g.left, right: g.right, top: g.footerAt + footH, bottom: 0, paged: false, page: p }).blocks(footer);
  });
  const captions = [];
  for (const p of pages) {
    writer.addContentPage(p.c, [g.width, g.height], { images: p.images });
    captions.push(p.caption);
  }
  const notes = book.notes();
  const bad = ctx.badPictures?.size || 0;
  if (bad) notes.push(bad === 1 ? 'A picture in this file is damaged and was left out.' : `${bad} pictures in this file are damaged and were left out.`);
  return { pdf: writer.toBuffer(), pages: captions.length, captions, missing: [...ctx.missing], notes };
}
// The sentences for the user after laying a document out (0.89): fonts replaced, characters lost.
export function layoutNotes(out) {
  const notes = [...(out.notes || [])];
  if (out.missing?.length) notes.push(MISSING_NOTE(out.missing.slice(0, 8)).replace("the PDF's standard fonts", 'any font ATLAS has'));
  return notes;
}

// ---------- A picture on a page ----------
// fit: 'fit' (whole picture, within the margins), 'fill' (the whole page, cropped), 'actual' (its own
// size at 96 dpi, centred, shrunk only if larger than the page); size 'auto': the page is the
// picture's own size (at 96 dpi) plus the margin. Orientation 'auto' follows the picture.
export function imageToPdf(data, { size = 'a4', orientation = 'auto', margin = 10, fit = 'fit' } = {}, meta = {}) {
  const writer = new PdfWriter({ title: meta.title || '', author: meta.author || '' });
  const img = embedImage(writer, data);
  pictureOnPage(writer, img.id, (img.width * 72) / 96, (img.height * 72) / 96, { size, orientation, margin, fit });
  return { pdf: writer.toBuffer(), pages: 1, captions: [''], width: img.width, height: img.height };
}

// A page holding the picture (an XObject drawn in the unit square) whose own size is iw × ih points.
function pictureOnPage(writer, id, iw, ih, { size, orientation, margin, fit }) {
  let g;
  if (size === 'auto') {
    const m = Math.max(0, Math.min(50, Number(margin) || 0)) * (72 / 25.4);
    g = { width: iw + 2 * m, height: ih + 2 * m, margin: m };
  } else g = pageGeometry({ size, orientation, margin }, iw > ih);
  const c = new Content();
  const boxW = g.width - 2 * g.margin;
  const boxH = g.height - 2 * g.margin;
  let w;
  let h;
  if (fit === 'fill') {
    const s = Math.max(g.width / iw, g.height / ih);
    w = iw * s;
    h = ih * s;
    c.save().raw(`0 0 ${g.width} ${g.height} re W n`);
    c.image('Im1', (g.width - w) / 2, (g.height - h) / 2, w, h).restore();
  } else {
    const s = fit === 'actual' ? Math.min(1, boxW / iw, boxH / ih) : Math.min(boxW / iw, boxH / ih);
    w = iw * s;
    h = ih * s;
    c.image('Im1', g.margin + (boxW - w) / 2, g.margin + (boxH - h) / 2, w, h);
  }
  writer.addContentPage(c, [g.width, g.height], { images: { Im1: id } });
}

// ---------- A TIFF (0.66): each of its pages on a page ----------
// The same options as imageToPdf; a page's own size is its physical size from the TIFF's
// resolution (a 300 dpi A4 scan is A4; fax pages of 204 × 98 dpi are not stretched), or its pixels
// at 96 dpi when the file does not say. Returns { pdf, pages, captions, warnings }.
export function tiffToPdf(data, { size = 'a4', orientation = 'auto', margin = 10, fit = 'fit' } = {}, meta = {}) {
  const tiff = readTiff(Buffer.from(data));
  const writer = new PdfWriter({ title: meta.title || '', author: meta.author || '' });
  for (const page of tiff.pages) {
    const img = embedImageObject(writer, page.image);
    pictureOnPage(writer, img.id, (page.width * 72) / (page.xDpi || 96), (page.height * 72) / (page.yDpi || 96), { size, orientation, margin, fit });
  }
  const n = tiff.pages.length;
  return { pdf: writer.toBuffer(), pages: n, captions: Array(n).fill(''), warnings: tiff.warnings };
}

// PDF Studio (0.89): OpenDocument presentations (.odp, and drawings) slide by slide, as they look:
// the same `slide` blocks as PowerPoint files (server/pdf/office-pptx.js describes them). Each page
// keeps its size and background, its master page's shapes and pictures, and its own text boxes,
// shapes, pictures and tables where the page puts them, in their fonts, colours, bullets and
// spacing.
import { kid, kids } from './office-core.js';
import { len, odfColor, odfInline, odfPicture, odfTable, Parts } from './office-odf.js';

const ALIGN = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify' };
// LibreOffice's own shape names, as the presets the layout draws.
const SHAPES = {
  rectangle: 'rect', 'round-rectangle': 'roundRect', ellipse: 'ellipse', circle: 'ellipse', 'isosceles-triangle': 'triangle',
  'right-triangle': 'rtTriangle', diamond: 'diamond', parallelogram: 'parallelogram', trapezoid: 'trapezoid', hexagon: 'hexagon',
  octagon: 'octagon', pentagon: 'pentagon', star5: 'star5', 'right-arrow': 'rightArrow', 'left-arrow': 'leftArrow', cross: 'plus',
  'flowchart-process': 'rect', 'flowchart-alternate-process': 'roundRect', 'flowchart-decision': 'diamond', 'flowchart-document': 'flowChartDocument',
  'flowchart-terminator': 'flowChartTerminator', 'flowchart-connector': 'ellipse', 'round-quadrat': 'roundRect', quadrat: 'rect', ring: 'ellipse',
};
const DEFAULT_FILL = [0.447, 0.624, 0.812];
const MAX_PATH = 20000;

// The outline of a custom shape when its path is plain numbers: the same form as office-pptx.js
// customPaths. Paths with formulas fall back to the shape's kind.
function enhancedPath(geo) {
  const d = geo.attrs['draw:enhanced-path'];
  const box = String(geo.attrs['svg:viewBox'] || '').trim().split(/[\s,]+/).map(Number);
  if (!d || /[?$]/.test(d) || box.length !== 4 || !(box[2] > 0) || !(box[3] > 0) || d.length > MAX_PATH * 8) return null;
  const tokens = d.match(/[A-Za-z]|-?[\d.]+(?:e-?\d+)?/g) || [];
  const [x0, y0] = box;
  const paths = [];
  let cur = { w: box[2], h: box[3], fill: true, stroke: true, cmds: [] };
  let cmd = null;
  let i = 0;
  const take = (n) => {
    const v = tokens.slice(i, i + n).map(Number);
    if (v.length < n || v.some((x) => !Number.isFinite(x))) return null;
    i += n;
    return v.map((x, k) => x - (k % 2 ? y0 : x0));
  };
  const close = () => {
    if (cur.cmds.length) paths.push(cur);
    cur = { w: box[2], h: box[3], fill: true, stroke: true, cmds: [] };
  };
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) cmd = tokens[i++];
    const n = { M: 2, L: 2, C: 6, Q: 4 }[cmd];
    if (n) {
      const v = take(n);
      if (!v) return null;
      cur.cmds.push([{ M: 'M', L: 'L', C: 'C', Q: 'Q' }[cmd], ...v]);
      if (cmd === 'M') cmd = 'L';
    } else if (cmd === 'Z') cur.cmds.push(['Z']), cmd = null;
    else if (cmd === 'N') close(), cmd = null;
    else if (cmd === 'F') cur.fill = false, cmd = null;
    else if (cmd === 'S') cur.stroke = false, cmd = null;
    else return null; // arcs and the rest: the shape's kind instead
    if (paths.reduce((a, p) => a + p.cmds.length, cur.cmds.length) > MAX_PATH) return null;
  }
  close();
  return paths.length ? paths : null;
}

// A shape's place: svg:x/y/width/height, or draw:transform (rotate, then translate).
function placeOf(el) {
  const a = el.attrs;
  const w = len(a['svg:width']) || 0;
  const h = len(a['svg:height']) || 0;
  const t = String(a['draw:transform'] || '');
  const rot = /rotate\s*\(\s*(-?[\d.e-]+)\s*\)/.exec(t);
  const tr = /translate\s*\(\s*([-\d.a-z]+)[\s,]+([-\d.a-z]+)\s*\)/i.exec(t);
  if (rot && tr) {
    // Turned about its top left corner, then moved: the box before turning, and the turn.
    const th = Number(rot[1]) || 0;
    const [tx, ty] = [len(tr[1]) || 0, len(tr[2]) || 0];
    const cx = tx + (w / 2) * Math.cos(th) + (h / 2) * Math.sin(th);
    const cy = ty - (w / 2) * Math.sin(th) + (h / 2) * Math.cos(th);
    const r2 = (v) => Math.round(v * 100) / 100;
    return { x: r2(cx - w / 2), y: r2(cy - h / 2), w, h, rot: r2((-th * 180) / Math.PI) };
  }
  return { x: (len(a['svg:x']) || 0) + (tr ? len(tr[1]) || 0 : 0), y: (len(a['svg:y']) || 0) + (tr ? len(tr[2]) || 0 : 0), w, h, rot: 0 };
}

class OdpReader {
  constructor(ctx) {
    this.ctx = ctx;
    this.styles = ctx.styles;
    this.masters = new Map();
    for (const m of this.styles.masters) this.masters.set(m.attrs['style:name'], m);
    this.masterShapes = new Map();
    this.images = new Map();
  }
  graphic(el) {
    const name = el.attrs['presentation:style-name'];
    const s = name ? this.styles.get(name, 'presentation') : this.styles.get(el.attrs['draw:style-name'], 'graphic');
    return s || { g: {}, f: {}, look: {} };
  }
  // A picture in the package, by its path (fills, backgrounds).
  picture(href) {
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || !this.ctx.zip.has(href)) return null;
    if (!this.images.has(href)) {
      const img = odfPicture({ attrs: {}, children: [{ name: 'draw:image', attrs: { 'xlink:href': href }, children: [] }] }, this.ctx);
      this.images.set(href, img?.data || null);
    }
    return this.images.get(href);
  }
  fill(g) {
    const kind = g.fill;
    if (kind === 'solid') {
      const res = { rgb: odfColor(g.fillColor) || DEFAULT_FILL };
      if (/%$/.test(g.opacity || '')) res.alpha = Math.max(0, Math.min(1, parseFloat(g.opacity) / 100));
      return res;
    }
    if (kind === 'gradient') {
      const gr = this.styles.gradients.get(g.gradient);
      if (!gr) return { rgb: DEFAULT_FILL };
      const mid = gr.start.map((v, i) => Math.round(((v + gr.end[i]) / 2) * 1000) / 1000);
      const angle = 90 - gr.angle;
      if (gr.style === 'linear') return { rgb: mid, grad: { angle, stops: [{ pos: 0, rgb: gr.start }, { pos: 1, rgb: gr.end }] } };
      if (gr.style === 'axial') return { rgb: mid, grad: { angle, stops: [{ pos: 0, rgb: gr.end }, { pos: 0.5, rgb: gr.start }, { pos: 1, rgb: gr.end }] } };
      return { rgb: mid };
    }
    if (kind === 'bitmap') {
      const data = this.picture(this.styles.fillImages.get(g.image));
      return data ? { image: data } : null;
    }
    // Hatching: the colour under its lines, when it has one.
    if (kind === 'hatch') return g.hatchSolid === 'true' && odfColor(g.fillColor) ? { rgb: odfColor(g.fillColor) } : null;
    return null;
  }
  line(g) {
    if (!g.stroke || g.stroke === 'none') return null;
    return { rgb: odfColor(g.strokeColor) || [0, 0, 0], width: Math.max(0.5, len(g.strokeWidth) || 0) };
  }

  // ----- Text -----
  // The paragraphs in a text box or shape, from its style (fmt, look, list) down.
  paras(children, style, textStyle) {
    const base = this.styles.own(textStyle, 'paragraph', style.f, style.look);
    const listName = base.list || style.g?.list || style.inlineList || style.list;
    const out = [];
    const counters = [];
    const para = (p, level, list) => {
      const own = this.styles.own(p.attrs['text:style-name'], 'paragraph', base.f, base.look);
      const { hidden, ...fmt } = own.f;
      const parts = new Parts();
      odfInline(p.children, this.ctx, fmt, parts);
      const runs = parts.done().flatMap((x) => x.runs || []);
      const size = fmt.size > 0 ? fmt.size : 18;
      const l = own.look;
      const item = { runs, size };
      if (l.align && l.align !== 'left') item.align = l.align;
      item.before = Math.max(0, l.before || 0);
      item.after = Math.max(0, l.after || 0);
      if (l.line) item.line = l.line;
      item.left = Math.max(0, l.left || 0);
      item.first = l.first || 0;
      const hasText = runs.some((r) => r.text.trim());
      if (level >= 0 && hasText) {
        const levels = this.styles.lists.get(list) || this.styles.lists.get(listName);
        const L = levels?.get(level + 1) || (levels && [...levels.values()].pop());
        for (let k = level + 1; k < counters.length; k++) counters[k] = 0;
        counters[level] = (counters[level] || (L?.start || 1) - 1) + 1;
        const label = !L ? '•' : L.kind === 'number' ? numberLabel(L, counters[level]) : bulletChar(L.char);
        if (label) {
          const first = runs.find((r) => r.text.trim()) || {};
          const brun = { text: label, size: Math.round((first.size || size) * (L?.sizePct || 1) * 100) / 100 };
          const color = L?.color || first.color;
          if (color) brun.color = color;
          if (L?.kind === 'number' && first.font) brun.font = first.font;
          if (L && Number.isFinite(L.marginLeft)) {
            item.left = Math.max(0, L.marginLeft);
            item.bullet = { runs: [brun], at: Math.max(-item.left, Math.min(0, L.textIndent || 0)) };
          } else {
            const label = Math.max(0, L?.minLabel || 0);
            item.left = Math.max(0, (l.left || 0) + (L?.spaceBefore || 0) + label);
            item.bullet = { runs: [brun], at: -Math.min(label, item.left) };
          }
          item.first = 0;
        }
      } else if (hasText && level < 0) counters.length = 0;
      out.push(item);
    };
    const walk = (nodes, level, list) => {
      for (const el of nodes) {
        if (typeof el === 'string') continue;
        if (el.name === 'text:p' || el.name === 'text:h') para(el, level, list);
        else if (el.name === 'text:list') {
          const name = el.attrs['text:style-name'] || list;
          for (const item of kids(el)) {
            for (const c of kids(item)) {
              if (c.name === 'text:list') walk([c], level + 1, name);
              else if (c.name === 'text:p' || c.name === 'text:h') para(c, item.name === 'text:list-header' ? -1 : level + 1, name);
            }
          }
        }
      }
    };
    walk(children, -1, listName);
    return out;
  }
  textOf(el, style, nodes) {
    const paras = this.paras(nodes, style, el.attrs['draw:text-style-name']);
    if (!paras.some((p) => p.runs.some((r) => r.text.trim()))) return null;
    const g = style.g || {};
    const pad = (k, d) => (len(g[k]) !== undefined ? Math.max(0, len(g[k])) : d);
    return {
      paras,
      inset: [pad('padLeft', 7.09), pad('padTop', 3.54), pad('padRight', 7.09), pad('padBottom', 3.54)],
      anchor: g.vAlign === 'middle' ? 'ctr' : g.vAlign === 'bottom' ? 'b' : 't',
      nowrap: g.wrap === 'no-wrap',
    };
  }

  // ----- Shapes -----
  shapes(nodes, { master = false } = {}, list = []) {
    for (const el of nodes) {
      if (typeof el === 'string') continue;
      // A master page's placeholders (title, outline, footer…) are not drawn; empty ones neither.
      const cls = el.attrs['presentation:class'];
      if (cls === 'page-number' && master) {
        // The slide number, on the pages that show it.
        const numbers = [];
        this.frame(el, numbers);
        for (const s of numbers) list.push({ ...s, pageNumber: true });
        continue;
      }
      if (cls && (master || el.attrs['presentation:placeholder'] === 'true')) continue;
      const name = el.name;
      if (name === 'draw:g') this.shapes(el.children, { master }, list);
      else if (name === 'draw:frame') this.frame(el, list);
      else if (name === 'draw:custom-shape' || name === 'draw:rect' || name === 'draw:ellipse' || name === 'draw:circle') this.shape(el, list);
      else if (name === 'draw:line' || name === 'draw:connector') this.lineShape(el, list);
      else if (name === 'draw:polygon' || name === 'draw:polyline') this.polygon(el, list);
    }
    return list;
  }
  shape(el, list) {
    const style = this.graphic(el);
    const box = placeOf(el);
    const geo = kid(el, 'draw:enhanced-geometry');
    let geom = 'rect';
    let paths = null;
    if (el.name === 'draw:ellipse' || el.name === 'draw:circle') geom = 'ellipse';
    else if (el.name === 'draw:rect') geom = len(el.attrs['draw:corner-radius']) > 0 ? 'roundRect' : 'rect';
    else if (geo) {
      paths = enhancedPath(geo);
      const type = String(geo.attrs['draw:type'] || 'rect').replace(/^ooxml-/, '');
      geom = SHAPES[type] || type;
      if (geo.attrs['draw:mirror-horizontal'] === 'true') box.flipH = true;
      if (geo.attrs['draw:mirror-vertical'] === 'true') box.flipV = true;
    }
    this.push(el, style, { kind: 'shape', ...box, geom, ...(paths ? { paths } : {}) }, el.children, list);
  }
  polygon(el, list) {
    const vb = String(el.attrs['svg:viewBox'] || '').trim().split(/[\s,]+/).map(Number);
    const pts = String(el.attrs['draw:points'] || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0) || pts.length < 4 || pts.some((v) => !Number.isFinite(v)) || pts.length > MAX_PATH) return;
    const cmds = [];
    for (let i = 0; i + 1 < pts.length; i += 2) cmds.push([i ? 'L' : 'M', pts[i] - vb[0], pts[i + 1] - vb[1]]);
    const closed = el.name === 'draw:polygon';
    if (closed) cmds.push(['Z']);
    this.push(el, this.graphic(el), { kind: 'shape', ...placeOf(el), geom: 'rect', paths: [{ w: vb[2], h: vb[3], fill: closed, stroke: true, cmds }] }, el.children, list);
  }
  lineShape(el, list) {
    const a = el.attrs;
    const [x1, y1, x2, y2] = ['svg:x1', 'svg:y1', 'svg:x2', 'svg:y2'].map((k) => len(a[k]) || 0);
    const line = this.line({ stroke: 'solid', ...this.graphic(el).g });
    if (!line) return;
    const r2 = (v) => Math.round(v * 100) / 100;
    list.push({ kind: 'shape', x: Math.min(x1, x2), y: Math.min(y1, y2), w: r2(Math.abs(x2 - x1)), h: r2(Math.abs(y2 - y1)), rot: 0, flipH: x2 < x1, flipV: y2 < y1, geom: 'line', line: line.rgb, lineWidth: line.width });
  }
  // Fill, line and text of a shape.
  push(el, style, item, textNodes, list) {
    const fill = this.fill(style.g || {});
    if (fill?.image) list.push({ ...item, kind: 'picture', data: fill.image });
    else if (fill?.rgb) {
      item.fill = fill.rgb;
      if (fill.grad) item.fillGrad = fill.grad;
      if (fill.alpha < 1) item.fillAlpha = fill.alpha;
    }
    const line = this.line(style.g || {});
    if (line) {
      item.line = line.rgb;
      item.lineWidth = line.width;
    }
    const text = textNodes && this.textOf(el, style, textNodes);
    if (text) item.text = text;
    if (item.fill || item.line || item.text) list.push(item);
  }
  frame(el, list) {
    const style = this.graphic(el);
    const box = { ...placeOf(el), flipH: false, flipV: false };
    const table = kid(el, 'table:table');
    if (table) {
      const n = this.ctx.out.blocks.length;
      odfTable(table, this.ctx);
      const [block] = this.ctx.out.blocks.splice(n);
      if (block) list.push({ kind: 'table', ...box, table: block });
      return;
    }
    const textBox = kid(el, 'draw:text-box');
    if (textBox) {
      this.push(el, style, { kind: 'shape', ...box, geom: 'rect' }, textBox.children, list);
      return;
    }
    if (kid(el, 'draw:image')) {
      const img = odfPicture(el, this.ctx);
      if (img) {
        const item = { kind: 'picture', ...box, geom: 'rect', data: img.data };
        if (img.alt) item.alt = img.alt;
        list.push(item);
      } else if (kid(el, 'draw:object')) this.ctx.out.charts = (this.ctx.out.charts || 0) + 1;
      const line = this.line(style.g || {});
      if (img && line && el.attrs['presentation:style-name'] === undefined) list.push({ kind: 'shape', ...box, geom: 'rect', line: line.rgb, lineWidth: line.width });
    } else if (kid(el, 'draw:object')) this.ctx.out.charts = (this.ctx.out.charts || 0) + 1;
  }

  // ----- Pages -----
  master(name) {
    const m = this.masters.get(name);
    if (!m) return null;
    if (!this.masterShapes.has(name)) this.masterShapes.set(name, { el: m, shapes: this.shapes(m.children, { master: true }) });
    return this.masterShapes.get(name);
  }
  background(style) {
    const f = style ? this.fill(style.g || {}) : null;
    return f && (f.rgb || f.image) ? f : null;
  }
  page(page, number) {
    const m = this.master(page.attrs['draw:master-page-name']) || this.master([...this.masters.keys()][0]);
    const layout = m && this.styles.layouts.get(m.el.attrs['style:page-layout-name']);
    const width = layout?.width >= 72 ? Math.min(14400, layout.width) : 793.7;
    const height = layout?.height >= 72 ? Math.min(14400, layout.height) : 446.5;
    const own = this.styles.get(page.attrs['draw:style-name'], 'drawing-page');
    const g = own?.g || {};
    const block = { type: 'slide', number, width, height, shapes: [] };
    const bg = (g.fill && g.fill !== 'none' ? this.background(own) : null)
      || (g.bgVisible !== 'false' && m ? this.background(this.styles.get(m.el.attrs['draw:style-name'], 'drawing-page')) : null);
    if (bg?.image) block.bgImage = bg.image;
    else if (bg?.rgb) {
      block.bg = bg.rgb;
      if (bg.grad) block.bgGrad = bg.grad;
    }
    if (m && g.objectsVisible !== 'false') block.shapes.push(...m.shapes.filter((s) => !s.pageNumber));
    if (m && g.showPageNumber === 'true') block.shapes.push(...m.shapes.filter((s) => s.pageNumber).map(({ pageNumber, ...s }) => s));
    block.shapes.push(...this.shapes(page.children));
    return { block, width, height };
  }
}
// A bullet as it shows: LibreOffice's own symbol characters as the usual ones.
function bulletChar(ch) {
  const c = String(ch || '•');
  const code = c.codePointAt(0);
  if (code >= 0xe000 && code <= 0xf8ff) return { 0xe00a: '■', 0xe00c: '◆', 0xe012: '➢', 0xe021: '✓', 0xe017: '➔' }[code] || '•';
  return c;
}
function numberLabel(L, n) {
  const f = L.format || '1';
  let s = String(n);
  if (/^[aA]$/.test(f)) {
    s = '';
    for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) s = String.fromCharCode(97 + ((k - 1) % 26)) + s;
  } else if (/^[iI]$/.test(f)) {
    s = '';
    let k = n;
    for (const [v, r] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (k >= v) { s += r; k -= v; }
  } else if (f === '') return null;
  if (/^[AI]$/.test(f)) s = s.toUpperCase();
  return `${L.prefix}${s}${L.suffix}`;
}

// The pages of a presentation as slide blocks. Returns how many there were.
export function odpSlides(show, ctx) {
  const reader = new OdpReader(ctx);
  let n = 0;
  let size = null;
  for (const page of kids(show, 'draw:page')) {
    n++;
    const { block, width, height } = reader.page(page, n);
    size ||= { width, height };
    ctx.out.add(block);
  }
  if (size) {
    ctx.out.page = { width: size.width, height: size.height, margins: { top: 0, right: 0, bottom: 0, left: 0 }, header: 0, footer: 0 };
    ctx.out.landscape = size.width >= size.height;
  }
  if (ctx.out.charts) {
    ctx.out.warn(ctx.out.charts === 1 ? 'A chart was left out: the file keeps it as data, not as a picture.' : `${ctx.out.charts} charts were left out: the file keeps them as data, not as pictures.`);
  }
  return n;
}

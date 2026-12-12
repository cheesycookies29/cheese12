// PDF Studio (0.64): OpenDocument text (.odt), spreadsheet (.ods) and presentation (.odp) files, as
// LibreOffice and Google Docs save them, to the block model of server/pdf/layout.js. The content is
// in content.xml, the named styles in styles.xml and the title in meta.xml; pictures are in Pictures/.
import {
  MAX_COLS, MAX_ROWS, Out, ReadError, STOP, blockHasContent, cleanFontName, fail, finish, findAll, hexColor, isMonoFont,
  kid, kids, lengthToPt, makeRun, propsTitle, safeLink, sheetTable, sniffImage, spillText, styleSheetTable,
  textOf, xmlPart,
} from './office-core.js';
import { MAX_DOC_FONTS, unwrapFontData } from './fonts.js';
import { odpSlides } from './office-odp.js';

const ALIGN = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', justify: 'justify' };

// 0.89: a length (in, cm, mm, pt, pc, px) in points, also zero and negative ones (indents).
export const len = (v) => {
  const m = /^\s*(-?[\d.]+)\s*(in|cm|mm|pt|pc|px)?\s*$/i.exec(String(v ?? ''));
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  if (!Number.isFinite(n)) return undefined;
  const k = { in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pt: 1, pc: 12, px: 0.75 }[(m[2] || 'pt').toLowerCase()];
  return Math.round(n * k * 100) / 100;
};
// A colour ('#rrggbb'), or null for none or transparent.
export const odfColor = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? hexColor(v) : null);
// A border ('0.5pt solid #000000'): its colour, false for none, undefined when not given.
const odfBorder = (v) => {
  if (v === undefined) return undefined;
  if (/^\s*none\b/i.test(v) || /^\s*0(\.0+)?[a-z]*\s/i.test(v)) return false;
  const c = /#[0-9a-f]{6}/i.exec(v);
  return c ? hexColor(c[0]) : [0, 0, 0];
};

// The formatting a style:text-properties gives. Sizes in per cent are kept to apply to the size the
// style inherits.
function textProps(tp) {
  const f = {};
  if (!tp) return f;
  const a = tp.attrs;
  if (a['fo:font-weight']) f.bold = a['fo:font-weight'] === 'bold' || Number(a['fo:font-weight']) >= 600;
  if (a['fo:font-style']) f.italic = a['fo:font-style'] === 'italic' || a['fo:font-style'] === 'oblique';
  if (a['style:text-underline-style']) f.underline = a['style:text-underline-style'] !== 'none';
  if (a['style:text-line-through-style']) f.strike = a['style:text-line-through-style'] !== 'none';
  if (a['style:font-name'] || a['fo:font-family']) f.fontRef = a['style:font-name'] ? { name: a['style:font-name'] } : { family: a['fo:font-family'] };
  const size = a['fo:font-size'];
  if (/%$/.test(size || '')) f.sizePct = parseFloat(size) / 100;
  else if (len(size) > 0) f.size = len(size);
  if (a['fo:color']) f.color = odfColor(a['fo:color']) || [0, 0, 0];
  if (a['fo:background-color']) f.bg = odfColor(a['fo:background-color']);
  if (a['style:text-position']) {
    const pos = String(a['style:text-position']).trim().split(/\s+/)[0];
    const n = pos === 'super' ? 1 : pos === 'sub' ? -1 : parseFloat(pos);
    f.script = n > 0 ? 'sup' : n < 0 ? 'sub' : null;
  }
  if (a['fo:font-variant'] || a['fo:text-transform']) f.caps = a['fo:font-variant'] === 'small-caps' || a['fo:text-transform'] === 'uppercase';
  if (a['text:display']) f.hidden = a['text:display'] === 'none';
  return f;
}

// A paragraph's look from style:paragraph-properties: alignment, spacing, indents, line height,
// shading and page breaks.
function paraProps(pp) {
  const l = {};
  if (!pp) return l;
  const a = pp.attrs;
  if (ALIGN[a['fo:text-align']]) l.align = ALIGN[a['fo:text-align']];
  for (const [k, attr] of [['before', 'fo:margin-top'], ['after', 'fo:margin-bottom'], ['left', 'fo:margin-left'], ['right', 'fo:margin-right'], ['first', 'fo:text-indent']]) {
    const v = len(a[attr]);
    if (v !== undefined) l[k] = v;
  }
  const lh = a['fo:line-height'];
  if (/%$/.test(lh || '')) l.line = { mult: parseFloat(lh) / 100 };
  else if (len(lh) > 0) l.line = { exact: len(lh) };
  else if (len(a['style:line-height-at-least']) > 0) l.line = { atLeast: len(a['style:line-height-at-least']) };
  if (a['fo:background-color']) l.bg = odfColor(a['fo:background-color']);
  if (a['fo:break-before'] === 'page') l.breakBefore = true;
  return l;
}

// Styles by name and family, from styles.xml and content.xml: the formatting each gives, with what it
// inherits from its parent style and the family's default style, the list styles (numbered or
// bulleted, level by level), the fonts named in the file and the page layouts.
function odfStyles(roots) {
  const raw = new Map();
  const lists = new Map();
  const faces = new Map();
  const layouts = new Map();
  const masters = [];
  const gradients = new Map();
  const fillImages = new Map();
  const read = (s, key) => {
    const tp = kid(s, 'style:text-properties');
    const pp = kid(s, 'style:paragraph-properties');
    const tbl = kid(s, 'style:table-properties');
    const col = kid(s, 'style:table-column-properties');
    const cell = kid(s, 'style:table-cell-properties');
    // A presentation's table cells keep their borders with the paragraph (LibreOffice).
    const c = cell?.attrs || (s.attrs['style:family'] === 'table-cell' && pp?.attrs) || {};
    const border = {};
    for (const side of ['', '-top', '-bottom', '-left', '-right']) {
      const b = odfBorder(c[`fo:border${side}`]);
      if (b !== undefined) border[side || 'all'] = b;
    }
    const gp = kid(s, 'style:graphic-properties') || kid(s, 'loext:graphic-properties') || kid(s, 'style:drawing-page-properties');
    const inlineList = kid(gp, 'text:list-style');
    if (inlineList) lists.set(`@${key}`, listLevels(inlineList));
    raw.set(key, {
      g: graphicProps(gp),
      inlineList: inlineList ? `@${key}` : undefined,
      title: s.attrs['style:name'] === 'Title' || s.attrs['style:display-name'] === 'Title',
      parent: s.attrs['style:parent-style-name'],
      family: s.attrs['style:family'],
      f: textProps(tp),
      look: paraProps(pp),
      list: s.attrs['style:list-style-name'],
      master: s.attrs['style:master-page-name'],
      hidden: tbl?.attrs['table:display'] === 'false',
      table: tbl ? { width: len(tbl.attrs['style:width']), align: tbl.attrs['table:align'] } : null,
      column: len(col?.attrs['style:column-width']),
      rowHeight: len(kid(s, 'style:table-row-properties')?.attrs['style:row-height']) || len(kid(s, 'style:table-row-properties')?.attrs['style:min-row-height']),
      cell: cell || (s.attrs['style:family'] === 'table-cell' && (gp || pp)) ? { bg: c['fo:background-color'] ? odfColor(c['fo:background-color']) : gp?.attrs['draw:fill'] === 'solid' ? odfColor(gp.attrs['draw:fill-color']) || undefined : undefined, border } : null,
    });
  };
  for (const root of roots) {
    for (const f of kids(kid(root, 'office:font-face-decls'), 'style:font-face')) {
      const uris = findAll(f, 'svg:font-face-uri').map((u) => ({
        href: String(u.attrs['xlink:href'] || '').replace(/^\.\//, ''),
        bold: /bold|[6-9]00/.test(u.attrs['loext:font-weight'] || u.attrs['svg:font-weight'] || ''),
        italic: /italic|oblique/.test(u.attrs['loext:font-style'] || u.attrs['svg:font-style'] || ''),
      }));
      faces.set(f.attrs['style:name'], {
        family: cleanFontName(f.attrs['svg:font-family'] || f.attrs['style:name']),
        mono: f.attrs['style:font-pitch'] === 'fixed' || f.attrs['style:font-family-generic'] === 'modern',
        uris,
      });
    }
    for (const holder of [kid(root, 'office:styles'), kid(root, 'office:automatic-styles')]) {
      for (const s of kids(holder)) {
        if (s.name === 'style:default-style') {
          read(s, `${s.attrs['style:family']}:`);
          continue;
        }
        const name = s.attrs['style:name'] || s.attrs['draw:name'];
        if (!name) continue;
        if (s.name === 'text:list-style') {
          lists.set(name, listLevels(s));
        } else if (s.name === 'draw:gradient') {
          const a = s.attrs;
          gradients.set(name, { style: a['draw:style'] || 'linear', start: odfColor(a['draw:start-color']) || [0, 0, 0], end: odfColor(a['draw:end-color']) || [1, 1, 1], angle: odfAngle(a['draw:angle']) });
        } else if (s.name === 'draw:fill-image') {
          fillImages.set(name, String(s.attrs['xlink:href'] || '').replace(/^\.\//, ''));
        } else if (s.name === 'style:page-layout') {
          const pl = kid(s, 'style:page-layout-properties')?.attrs || {};
          const hf = (tag) => {
            const p = kid(kid(s, tag), 'style:header-footer-properties')?.attrs || {};
            return (len(p['fo:min-height']) || len(p['svg:height']) || 0) + (len(p[tag === 'style:header-style' ? 'fo:margin-bottom' : 'fo:margin-top']) || 0);
          };
          layouts.set(name, {
            width: len(pl['fo:page-width']), height: len(pl['fo:page-height']),
            top: len(pl['fo:margin-top']), bottom: len(pl['fo:margin-bottom']), left: len(pl['fo:margin-left']), right: len(pl['fo:margin-right']),
            header: hf('style:header-style'), footer: hf('style:footer-style'),
          });
        } else if (s.name === 'style:style') read(s, `${s.attrs['style:family'] || 'paragraph'}:${name}`);
      }
    }
    for (const m of kids(kid(root, 'office:master-styles'), 'style:master-page')) masters.push(m);
  }
  const fontOf = (ref) => {
    if (!ref) return {};
    if (ref.name) {
      const face = faces.get(ref.name);
      return face ? { font: face.family, mono: face.mono || isMonoFont(face.family) } : { font: cleanFontName(ref.name), mono: isMonoFont(ref.name) };
    }
    return { font: cleanFontName(ref.family), mono: isMonoFont(ref.family) };
  };
  const done = new Map();
  const resolve = (key, depth) => {
    if (!raw.has(key)) return null;
    if (done.has(key)) return done.get(key);
    const s = raw.get(key);
    const family = key.slice(0, key.indexOf(':'));
    const base = depth > 20 ? null : s.parent ? resolve(`${family}:${s.parent}`, depth + 1) || resolve(`${family}:`, depth + 1) : key.endsWith(':') ? null : resolve(`${family}:`, depth + 1);
    const { fontRef, sizePct, ...f } = s.f;
    const bf = base?.f || {};
    const style = {
      g: { ...(base?.g || {}), ...s.g },
      inlineList: s.inlineList || base?.inlineList,
      f: { ...bf, ...f, ...fontOf(fontRef) },
      look: { ...(base?.look || {}), ...s.look },
      list: s.list || base?.list,
      hidden: s.hidden,
      title: s.title || base?.title,
      master: s.master,
      table: s.table,
      column: s.column,
      rowHeight: s.rowHeight,
      cell: s.cell ? { bg: s.cell.bg !== undefined ? s.cell.bg : base?.cell?.bg, border: { ...(base?.cell?.border || {}), ...s.cell.border } } : base?.cell || null,
    };
    if (!fontRef && bf.font) Object.assign(style.f, { font: bf.font, mono: bf.mono });
    if (sizePct) style.f.size = (bf.size || 12) * sizePct;
    done.set(key, style);
    return style;
  };
  const get = (name, family = 'paragraph') => {
    const key = `${family}:${name ?? ''}`;
    if (raw.has(key)) return resolve(key, 0);
    // A paragraph with no style (or one not in the file) has the default style.
    return family !== 'text' && raw.has(`${family}:`) ? resolve(`${family}:`, 0) : null;
  };
  // A span's own formatting on top of the paragraph's (sizes in per cent of the paragraph's size).
  const span = (name, f) => {
    const s = raw.get(`text:${name}`);
    if (!s) return f;
    const chain = [];
    for (let k = s, n = 0; k && n < 20; k = k.parent ? raw.get(`text:${k.parent}`) : null, n++) chain.unshift(k);
    let out = { ...f };
    for (const k of chain) {
      const { fontRef, sizePct, ...rest } = k.f;
      out = { ...out, ...rest, ...fontOf(fontRef) };
      if (sizePct) out.size = (out.size || 12) * sizePct;
    }
    return out;
  };
  // A style's own formatting and look, with its parents' but not the family's default (0.89: the
  // paragraphs of a slide's text box start from the box's style).
  const own = (name, family, f = {}, look = {}) => {
    const chain = [];
    for (let k = raw.get(`${family}:${name}`), n = 0; k && n < 20; k = k.parent ? raw.get(`${family}:${k.parent}`) : null, n++) chain.unshift(k);
    let out = { ...f };
    let l = { ...look };
    for (const k of chain) {
      const { fontRef, sizePct, ...rest } = k.f;
      out = { ...out, ...rest, ...fontOf(fontRef) };
      if (sizePct) out.size = (out.size || 18) * sizePct;
      l = { ...l, ...k.look };
    }
    return { f: out, look: l, list: [...chain].reverse().find((k) => k.list)?.list };
  };
  return { get, span, own, lists, faces, layouts, masters, gradients, fillImages };
}

// 0.89: the levels of a list style: numbered or bulleted, the bullet or number format, and where the
// label and the text go.
function listLevels(s) {
  const levels = new Map();
  for (const l of kids(s)) {
    const a = l.attrs;
    const kind = l.name === 'text:list-level-style-number' ? 'number' : 'bullet';
    const lp = kid(l, 'style:list-level-properties');
    const align = kid(lp, 'style:list-level-label-alignment');
    const tp = kid(l, 'style:text-properties')?.attrs || {};
    levels.set(Number(a['text:level']) || 1, {
      kind,
      start: Number(a['text:start-value']) || 1,
      char: a['text:bullet-char'],
      format: a['style:num-format'],
      prefix: a['style:num-prefix'] || '',
      suffix: a['style:num-suffix'] || '',
      spaceBefore: len(lp?.attrs['text:space-before']),
      minLabel: len(lp?.attrs['text:min-label-width']),
      marginLeft: len(align?.attrs['fo:margin-left']),
      textIndent: len(align?.attrs['fo:text-indent']),
      color: tp['style:use-window-font-color'] === 'true' ? null : odfColor(tp['fo:color']),
      sizePct: /%$/.test(tp['fo:font-size'] || '') ? parseFloat(tp['fo:font-size']) / 100 : null,
      font: cleanFontName(tp['fo:font-family'] || tp['style:font-name']),
    });
  }
  return levels;
}
// An angle ('45deg', '1.2rad', or tenths of a degree) in degrees.
function odfAngle(v) {
  const m = /^\s*(-?[\d.]+)\s*(deg|rad|grad)?\s*$/i.exec(String(v ?? ''));
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return m[2] === 'rad' ? (n * 180) / Math.PI : m[2] === 'grad' ? n * 0.9 : m[2] === 'deg' ? n : n / 10;
}
// What a drawing style gives a shape or a slide: fill, line, text area. Only what the style says.
function graphicProps(gp) {
  const g = {};
  if (!gp) return g;
  const a = gp.attrs;
  const map = {
    fill: 'draw:fill', fillColor: 'draw:fill-color', gradient: 'draw:fill-gradient-name', image: 'draw:fill-image-name', opacity: 'draw:opacity',
    stroke: 'draw:stroke', strokeColor: 'svg:stroke-color', strokeWidth: 'svg:stroke-width', vAlign: 'draw:textarea-vertical-align',
    padTop: 'fo:padding-top', padBottom: 'fo:padding-bottom', padLeft: 'fo:padding-left', padRight: 'fo:padding-right', wrap: 'fo:wrap-option',
    bgVisible: 'presentation:background-visible', objectsVisible: 'presentation:background-objects-visible', list: 'style:list-style-name',
    showPageNumber: 'presentation:display-page-number', hatchSolid: 'draw:fill-hatch-solid',
  };
  for (const [k, attr] of Object.entries(map)) if (a[attr] !== undefined) g[k] = a[attr];
  return g;
}

// A picture of a draw:frame, from the package (Pictures/…). Links to pictures outside the file are
// never fetched.
export function odfPicture(frame, ctx) {
  const info = {
    width: lengthToPt(frame.attrs['svg:width']),
    height: lengthToPt(frame.attrs['svg:height']),
    alt: textOf(kid(frame, 'svg:title')) || textOf(kid(frame, 'svg:desc')),
  };
  // A frame may hold the same picture in several formats: the first a PDF can hold is used.
  let other = null;
  for (const img of kids(frame, 'draw:image')) {
    const href = String(img.attrs['xlink:href'] || '').replace(/^\.\//, '');
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || !ctx.zip.has(href)) continue;
    let data;
    try {
      data = ctx.zip.read(href);
    } catch (err) {
      if (!(err instanceof ReadError)) throw err;
      ctx.out.warn(`A picture could not be read and was left out. ${err.message}`);
      return null;
    }
    if (sniffImage(data)) return ctx.out.image(data, info);
    other = data;
  }
  return other ? ctx.out.image(other, info) : null; // counted as a picture a PDF cannot hold
}

// What a paragraph holds: runs, pictures, and text boxes kept to come after it.
export class Parts {
  constructor() {
    this.list = [];
    this.runs = [];
    this.after = [];
  }
  get last() {
    return this.runs.length ? this.runs[this.runs.length - 1].text : '';
  }
  text(text, f) {
    if (text && !f.hidden) this.runs.push(makeRun(text, f));
  }
  mark(part) {
    this.list.push({ runs: this.runs }, part);
    this.runs = [];
  }
  done() {
    const last = this.runs[this.runs.length - 1];
    if (last && !last.field) last.text = last.text.replace(/ +$/, '');
    this.list.push({ runs: this.runs });
    return this.list;
  }
}

// The inline contents of text:p and text:h. White space in the XML collapses to one space, as
// OpenDocument says; text:s, text:tab and text:line-break are the spaces and breaks meant.
export function odfInline(children, ctx, f, parts) {
  for (const c of children) {
    if (typeof c === 'string') {
      let t = c.replace(/[ \t\r\n]+/g, ' ');
      if (!parts.last || / $|\n$/.test(parts.last)) t = t.replace(/^ /, '');
      parts.text(t, f);
      continue;
    }
    switch (c.name) {
      case 'text:span': odfInline(c.children, ctx, ctx.styles.span(c.attrs['text:style-name'], f), parts); break;
      case 'text:a': {
        const link = safeLink(c.attrs['xlink:href']);
        odfInline(c.children, ctx, link ? { ...f, link } : f, parts);
        break;
      }
      case 'text:s': parts.text(' '.repeat(Math.min(200, Number(c.attrs['text:c']) || 1)), f); break;
      case 'text:tab': parts.text('    ', f); break;
      case 'text:line-break': parts.text('\n', f); break;
      case 'text:page-number': case 'text:page-count': {
        const field = c.name === 'text:page-number' ? 'page' : 'pages';
        parts.text(textOf(c).trim() || '1', { ...f, field });
        break;
      }
      case 'draw:frame': {
        const img = odfPicture(c, ctx);
        if (img) {
          img.inline = c.attrs['text:anchor-type'] === 'as-char';
          parts.mark({ image: img });
        }
        const box = kid(c, 'draw:text-box');
        if (box) parts.after.push(box);
        break;
      }
      case 'draw:a': odfInline(c.children, ctx, f, parts); break;
      case 'text:note': case 'office:annotation': case 'office:annotation-end': case 'text:bookmark':
      case 'text:bookmark-start': case 'text:bookmark-end': case 'text:soft-page-break': case 'text:change':
      case 'text:change-start': case 'text:change-end': case 'text:reference-mark': case 'text:toc-mark':
      case 'text:alphabetical-index-mark': case 'draw:g': case 'draw:custom-shape':
        break;
      default:
        // Fields (dates, sequences) and other inline elements: their displayed text.
        if (c.name.startsWith('text:')) odfInline(c.children, ctx, f, parts);
    }
  }
}

// A paragraph's style: the formatting its runs start from and its own look (0.89: spacing, indents,
// shading, as the file sets them; headings keep their style's size, weight and colour).
function odfParagraphParts(p, ctx) {
  const style = ctx.styles.get(p.attrs['text:style-name']);
  const parts = new Parts();
  // In a spreadsheet cell the cell's style gives the text its look.
  const { hidden, ...fmt } = ctx.cellF ? { ...(style?.f || {}), ...ctx.cellF } : style?.f || {};
  odfInline(p.children, ctx, fmt, parts);
  const l = style?.look || {};
  const look = { own: true, left: l.left, right: l.right, first: l.first, before: l.before, after: l.after, line: l.line, bg: l.bg, size: fmt.size || 12 };
  return { parts: parts.done(), after: parts.after, style, look };
}

// Runs of one or more paragraphs, joined by line breaks (table cells, titles, list items).
function odfRunsOf(children, ctx, images, info = {}) {
  const runs = [];
  const line = (more) => {
    if (!more.some((r) => r.text.trim() || r.field)) return;
    if (runs.length) {
      const { field, link, image, ...look } = runs[runs.length - 1];
      runs.push({ ...look, text: '\n' });
    }
    runs.push(...more);
  };
  for (const el of children) {
    if (typeof el === 'string') continue;
    if (el.name === 'text:p' || el.name === 'text:h') {
      const { parts, after, style } = odfParagraphParts(el, ctx);
      if (info.align === undefined) info.align = style?.look.align || null;
      for (const part of parts) {
        if (part.runs) line(part.runs);
        else if (part.image && images) images.push(part.image);
      }
      for (const box of after) line(odfRunsOf(box.children, ctx, images));
    } else if (el.name === 'text:list') {
      for (const item of kids(el)) line(odfRunsOf(item.children, ctx, images));
    } else if (el.name === 'text:section') line(odfRunsOf(el.children, ctx, images));
  }
  return runs;
}

function odfParagraph(p, ctx, emit) {
  let { parts, after, style, look } = odfParagraphParts(p, ctx);
  if (style?.look.breakBefore && ctx.out.blocks.length) ctx.out.pageBreak();
  const align = style?.look.align;
  // Pictures in a line of text (a logo beside a name) stay in the line.
  const hasText = parts.some((x) => x.runs?.some((r) => r.text.trim()));
  if (hasText && parts.some((x) => x.image?.inline)) {
    const runs = [];
    const rest = [];
    for (const x of parts) {
      if (x.runs) runs.push(...x.runs);
      else if (x.image?.inline) runs.push({ text: '￼', image: x.image });
      else rest.push(x);
    }
    parts = [{ runs }, ...rest];
  }
  let shown = false;
  for (const part of parts) {
    if (part.runs) {
      if (part.runs.some((r) => r.text.trim() || r.field)) {
        emit(part.runs, style, look);
        shown = true;
      }
    } else if (part.image) {
      delete part.image.inline;
      part.image.align = align === 'center' || align === 'right' ? align : 'left';
      ctx.out.add(part.image);
      shown = true;
    }
  }
  if (!shown && !emit.skipEmpty) ctx.out.paragraph([], look);
  for (const box of after) odfBody(box.children, ctx);
}

// A text:list: each item's paragraphs make one item; nested lists go one level deeper.
function odfList(list, ctx, level, inherited) {
  const name = list.attrs['text:style-name'] || inherited;
  const kind = (styleName) => {
    const levels = ctx.styles.lists.get(styleName);
    return levels?.get(Math.min(10, level + 1)) || levels?.get(1) || { kind: ctx.defaultList || 'bullet', start: 1 };
  };
  for (const item of kids(list)) {
    if (item.name !== 'text:list-item' && item.name !== 'text:list-header') continue;
    let runs = [];
    let styleName = name;
    const flush = () => {
      if (!runs.length) return;
      const k = kind(styleName);
      const start = Number(item.attrs['text:start-value']) || k.start;
      ctx.out.listItem(k.kind === 'number', runs, level, start);
      runs = [];
    };
    for (const el of kids(item)) {
      if (el.name === 'text:p' || el.name === 'text:h') {
        const { parts, after, style } = odfParagraphParts(el, ctx);
        if (!list.attrs['text:style-name'] && !inherited && style?.list) styleName = style.list;
        for (const part of parts) {
          if (part.runs && part.runs.some((r) => r.text.trim())) {
            if (runs.length) runs.push({ text: '\n' });
            runs.push(...part.runs);
          } else if (part.image) {
            flush();
            delete part.image.inline;
            ctx.out.add(part.image);
          }
        }
        for (const box of after) {
          flush();
          odfBody(box.children, ctx);
        }
      } else if (el.name === 'text:list') {
        flush();
        odfList(el, ctx, level + 1, styleName);
      } else if (el.name === 'table:table') {
        flush();
        odfTable(el, ctx);
      }
    }
    flush();
  }
}

// The rows of a table:table as a grid of cells; repeated rows and columns are written out, up to the
// limits (spreadsheets repeat empty cells to the end of the sheet).
function odfGrid(table, ctx, cellOf) {
  const grid = [];
  const heights = [];
  const headers = new Set();
  let cut = false;
  const rowsOf = (el, header) => {
    for (const r of kids(el)) {
      if (grid.length > MAX_ROWS) {
        cut = true;
        return;
      }
      if (r.name === 'table:table-header-rows') rowsOf(r, true);
      else if (r.name === 'table:table-rows' || r.name === 'table:table-row-group') rowsOf(r, header);
      else if (r.name === 'table:table-row') {
        const cells = [];
        for (const c of kids(r)) {
          if (c.name !== 'table:table-cell' && c.name !== 'table:covered-table-cell') continue;
          const times = Math.min(Number(c.attrs['table:number-columns-repeated']) || 1, MAX_COLS + 1 - cells.length);
          if (times <= 0) break;
          const cell = c.name === 'table:covered-table-cell' ? null : cellOf(c, cells.length, r.attrs['table:default-cell-style-name']);
          for (let n = 0; n < times; n++) cells.push(cell);
        }
        const empty = !cells.some((c) => c && (c.runs.some((x) => x.text.trim()) || c.bg));
        const times = Math.min(Number(r.attrs['table:number-rows-repeated']) || 1, MAX_ROWS + 1 - grid.length);
        const height = ctx.styles.get(r.attrs['table:style-name'], 'table-row')?.rowHeight;
        for (let n = 0; n < times; n++) {
          if (header) headers.add(grid.length);
          heights[grid.length] = height;
          grid.push(empty ? [] : cells);
        }
      }
    }
  };
  rowsOf(table, false);
  return { grid, headers, cut, heights };
}

// The column widths a table gives (points), column by column.
function odfColumns(table, ctx) {
  const widths = [];
  const walk = (el) => {
    for (const c of kids(el)) {
      if (c.name === 'table:table-column') {
        const w = ctx.styles.get(c.attrs['table:style-name'], 'table-column')?.column;
        const times = Math.min(Number(c.attrs['table:number-columns-repeated']) || 1, MAX_COLS + 1 - widths.length);
        for (let n = 0; n < times; n++) widths.push(w || 0);
      } else if (c.name === 'table:table-columns' || c.name === 'table:table-header-columns' || c.name === 'table:table-column-group') walk(c);
    }
  };
  walk(table);
  return widths;
}

function odfCell(c, ctx, images, rowStyle) {
  const info = {};
  const runs = odfRunsOf(c.children, ctx, images, info);
  const cell = { runs };
  const span = Number(c.attrs['table:number-columns-spanned']);
  if (span > 1) cell.colspan = span;
  if (info.align && info.align !== 'left' && info.align !== 'justify') cell.align = info.align;
  // A presentation's table gives its cells' style row by row.
  const look = ctx.styles.get(c.attrs['table:style-name'] || rowStyle, 'table-cell')?.cell;
  if (look?.bg) cell.bg = look.bg;
  if (look) {
    const b = look.border;
    const sides = [b.all, b['-top'], b['-bottom'], b['-left'], b['-right']].filter((x) => x !== undefined);
    const color = sides.find((x) => x);
    if (color && !ctx.border) ctx.border = color;
  }
  return cell;
}

// A table in a text document: its column widths, cell colours and borders (0.89).
export function odfTable(table, ctx) {
  const images = [];
  const outer = ctx.border;
  ctx.border = null;
  const { grid, headers, heights } = odfGrid(table, ctx, (c, i, rowStyle) => odfCell(c, ctx, images, rowStyle));
  const borders = ctx.border || false;
  ctx.border = outer;
  // The table's own columns (repeated empty cells past them, as some writers add, are dropped).
  const widths = odfColumns(table, ctx);
  let used = widths.length;
  for (const row of grid) row.forEach((c, k) => { if (c && (c.runs.some((x) => x.text.trim()) || c.bg)) used = Math.max(used, k + (c.colspan || 1)); });
  const rows = [];
  for (let r = 0; r < grid.length; r++) {
    const cells = (grid[r] || []).slice(0, used).filter((c) => c);
    if (!cells.length) continue;
    const row = headers.has(r) ? { header: true, cells } : { cells };
    if (heights[r] > 0) row.height = heights[r];
    rows.push(row);
  }
  if (rows.length) {
    const block = { type: 'table', rows, own: true, borders };
    const cols = Math.max(...rows.map((r) => r.cells.reduce((n, c) => n + (c.colspan || 1), 0)));
    if (widths.length === cols && widths.every((w) => w > 0)) {
      block.widths = widths;
      block.widthsPt = widths;
    }
    const t = ctx.styles.get(table.attrs['table:style-name'], 'table')?.table;
    if (t?.align === 'center' || t?.align === 'right') block.align = t.align;
    ctx.out.add(block);
  }
  for (const img of images) ctx.out.add(img);
}

function odfBody(children, ctx) {
  for (const el of children) {
    if (typeof el === 'string') continue;
    switch (el.name) {
      case 'text:h': {
        const level = Math.min(4, Math.max(1, Number(el.attrs['text:outline-level']) || 1));
        const emit = (runs, style, look) => ctx.out.heading(level, runs, { ...look, align: style?.look.align });
        emit.skipEmpty = true;
        odfParagraph(el, ctx, emit);
        break;
      }
      case 'text:p': {
        // A paragraph in the Title style is the document's main heading.
        const emit = (runs, style, look) => (style?.title
          ? ctx.out.heading(1, runs, { ...look, align: style?.look.align })
          : ctx.out.paragraph(runs, { ...look, align: style?.look.align }));
        odfParagraph(el, ctx, emit);
        break;
      }
      case 'text:list': odfList(el, ctx, 0, null); break;
      case 'table:table': odfTable(el, ctx); break;
      case 'draw:frame': {
        const img = odfPicture(el, ctx);
        if (img) ctx.out.add(img);
        const box = kid(el, 'draw:text-box');
        if (box) odfBody(box.children, ctx);
        break;
      }
      case 'text:section': case 'text:index-body': case 'text:index-title': case 'draw:text-box': case 'draw:a':
        odfBody(el.children, ctx);
        break;
      case 'text:table-of-content': case 'text:alphabetical-index': case 'text:illustration-index':
      case 'text:table-index': case 'text:object-index': case 'text:user-index': case 'text:bibliography':
        odfBody(kid(el, 'text:index-body')?.children || [], ctx);
        break;
      default: // tracked changes, forms, variable declarations: nothing to show
    }
  }
}

// A master page's header or footer, as blocks shown on every page.
function odfHeaderFooter(master, tag, ctx) {
  const el = kid(master, tag);
  if (!el || el.attrs['style:display'] === 'false') return null;
  const sub = new Out();
  try {
    odfBody(el.children, { ...ctx, out: sub });
  } catch (err) {
    if (err !== STOP) throw err;
  }
  ctx.out.absorb(sub);
  const blocks = finish(sub.blocks).filter((b) => b.type !== 'pagebreak').slice(0, 60);
  return blocks.length ? blocks : null;
}

// The page of a text document (its first page's master page), with its header and footer.
function odfPage(text, ctx) {
  const { styles, out } = ctx;
  const first = text.children.find((c) => typeof c !== 'string' && (c.name === 'text:p' || c.name === 'text:h' || c.name === 'table:table'));
  const wanted = first && styles.get(first.attrs['text:style-name'] || first.attrs['table:style-name'], first.name === 'table:table' ? 'table' : 'paragraph')?.master;
  const master = styles.masters.find((m) => m.attrs['style:name'] === wanted) || styles.masters.find((m) => m.attrs['style:name'] === 'Standard') || styles.masters[0];
  if (!master) return;
  const pl = styles.layouts.get(master.attrs['style:page-layout-name']);
  if (pl && pl.width > 0 && pl.height > 0) {
    out.landscape = pl.width > pl.height;
    const header = odfHeaderFooter(master, 'style:header', ctx);
    const footer = odfHeaderFooter(master, 'style:footer', ctx);
    const top = pl.top ?? 56.7;
    const bottom = pl.bottom ?? 56.7;
    // The header sits at the top margin and the text starts below it, as OpenDocument lays it out.
    out.page = {
      width: pl.width, height: pl.height,
      margins: { top: top + (header ? pl.header : 0), right: pl.right ?? 56.7, bottom: bottom + (footer ? pl.footer : 0), left: pl.left ?? 56.7 },
      header: top, footer: bottom,
    };
    out.header = header;
    out.footer = footer;
  }
}

// The fonts saved in the file (Fonts/…, named by svg:font-face-uri).
function odfFonts(zip, styles) {
  const fonts = [];
  for (const face of styles.faces.values()) {
    for (const u of face.uris) {
      if (!u.href || /^[a-z][a-z0-9+.-]*:/i.test(u.href) || !zip.has(u.href) || fonts.length >= MAX_DOC_FONTS) continue;
      try {
        const data = unwrapFontData(zip.read(u.href));
        if (data) fonts.push({ family: face.family, data, bold: u.bold, italic: u.italic });
      } catch (err) {
        if (!(err instanceof ReadError)) throw err;
      }
    }
  }
  return fonts;
}

// A sheet of a spreadsheet: displayed text of each cell, numbers aligned right.
function odsSheet(table, ctx) {
  const name = table.attrs['table:name'] || 'Sheet';
  const colStyles = [];
  for (const col of findAll(table, 'table:table-column')) {
    const times = Math.min(Number(col.attrs['table:number-columns-repeated']) || 1, MAX_COLS + 1 - colStyles.length);
    for (let n = 0; n < times; n++) colStyles.push(col.attrs['table:default-cell-style-name']);
    if (colStyles.length > MAX_COLS) break;
  }
  let border = null;
  const { grid, cut } = odfGrid(table, ctx, (c, k) => {
    const cellStyle = ctx.styles.get(c.attrs['table:style-name'] || colStyles[k] || 'Default', 'table-cell');
    const { hidden, ...cellF } = cellStyle?.f || {};
    ctx.cellF = cellF;
    let runs;
    try {
      runs = odfRunsOf(c.children, ctx, null);
    } finally {
      ctx.cellF = null;
    }
    const type = c.attrs['office:value-type'];
    if (!runs.length) {
      const v = c.attrs['office:date-value'] || c.attrs['office:time-value'] || c.attrs['office:value'] || c.attrs['office:boolean-value'] || c.attrs['office:string-value'];
      if (v) runs = [{ text: type === 'date' ? v.replace(/T00:00:00(\.0+)?$/, '') : v }];
    }
    const cell = { runs };
    const numeric = ['float', 'percentage', 'currency', 'date', 'time'].includes(type);
    const align = cellStyle?.look?.align;
    if (align === 'center' || align === 'right') cell.align = align;
    else if (numeric && align !== 'left') cell.align = 'right';
    if (cellStyle?.cell?.bg) cell.bg = cellStyle.cell.bg;
    const b = cellStyle?.cell?.border || {};
    const color = [b.all, b['-top'], b['-bottom'], b['-left'], b['-right']].find((x) => x);
    cell.border = !!color;
    if (color && !border) border = color;
    if (!numeric && !cell.align && runs.length) cell.spill = runs.reduce((n, r) => n + r.text.length * ((r.size || 10) / 10), 0);
    const span = Number(c.attrs['table:number-columns-spanned']);
    if (span > 1) cell.colspan = span;
    return cell;
  });
  // Column widths in points; spreadsheet text runs on over empty cells as LibreOffice shows it.
  const widths = odfColumns(table, ctx);
  for (const row of grid) {
    for (let k = 0; k < row.length; k++) if (row[k] && !row[k].runs.length && !row[k].bg && !row[k].border) row[k] = undefined;
  }
  spillText(grid, (k) => (widths[k] || 64) / 5.6);
  const t = sheetTable(grid, ctx.out, name);
  if (cut) ctx.out.warn(`Sheet ${name}: only the first ${MAX_ROWS.toLocaleString('en-US')} rows were kept.`);
  if (t) styleSheetTable(t, Array.from({ length: t.columns }, (_, i) => widths[t.first + i] || 64), border);
  return { name, t };
}

const NAMES = { odt: 'an OpenDocument text', ods: 'an OpenDocument spreadsheet', odp: 'an OpenDocument presentation' };

export function odfToBlocks(zip, out, label, kind) {
  const manifest = zip.has('META-INF/manifest.xml') ? zip.read('META-INF/manifest.xml').toString('utf8') : '';
  if (/encryption-data/.test(manifest)) fail(`${label} is protected with a password. Remove the password, save it again and upload that copy.`);
  const content = xmlPart(zip, 'content.xml', out, `${label} is not ${NAMES[kind]} ATLAS can read: its main part (content.xml) is missing. Open it, save it again and try once more.`);
  const styles = odfStyles([xmlPart(zip, 'styles.xml', out), content].filter(Boolean));
  out.title = propsTitle(zip, out, 'meta.xml');
  const ctx = { zip, out, styles };
  out.fonts = odfFonts(zip, styles);
  const body = kid(content, 'office:body');
  // The kind is taken from what the file holds, whatever its name says.
  const text = kid(body, 'office:text');
  const sheet = kid(body, 'office:spreadsheet');
  const show = kid(body, 'office:presentation') || kid(body, 'office:drawing');
  if (text) {
    odfPage(text, ctx);
    odfBody(text.children, ctx);
  }
  else if (sheet) {
    let shown = 0;
    let hidden = 0;
    for (const table of kids(sheet, 'table:table')) {
      if (styles.get(table.attrs['table:style-name'], 'table')?.hidden) {
        hidden++;
        continue;
      }
      if (shown++) out.pageBreak();
      const { name, t } = odsSheet(table, ctx);
      out.heading(2, [{ text: name }]);
      if (t) {
        out.add(t.block);
        if (t.columns > 6) out.landscape = true;
      } else out.paragraph([{ text: '(This sheet is empty.)', italic: true }]);
    }
    if (hidden) out.warn(hidden === 1 ? '1 hidden sheet was left out.' : `${hidden} hidden sheets were left out.`);
  } else if (show) {
    // 0.89: each page as it looks (server/pdf/office-odp.js).
    if (!odpSlides(show, ctx)) out.paragraph([{ text: '(This presentation has no slides.)', italic: true }]);
  } else fail(`${label} is not ${NAMES[kind]} ATLAS can read: it holds no text, sheets or slides.`);
}

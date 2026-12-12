// PDF Studio (0.64): Word (.docx), Excel (.xlsx) and PowerPoint (.pptx) files to the block model of
// server/pdf/layout.js. Each reads the parts it needs from the package (readZip) and adds blocks to
// an Out collector (server/pdf/office-core.js). What a PDF cannot show (headers and footers,
// comments, charts, speaker notes, field codes) is left out; text that was deleted with "track
// changes" on stays deleted and inserted text is kept.
import {
  MAX_ROWS, Out, ReadError, STOP, at, dropPrefixes, emuToPt, fail, find, findAll, finish, hexColor, isMonoFont, isOn, kid, kids,
  makeRun, mainPart, propsTitle, readRels, relOfType, safeLink, sheetTable, spillText, styleSheetTable, textOf, xmlPart, blockHasContent,
} from './office-core.js';
import { deobfuscateOdttf, unwrapFontData, MAX_DOC_FONTS } from './fonts.js';
import { formatExcel, BUILTIN_CODES } from './xlsx-format.js';

const dirOf = (part) => part.slice(0, part.lastIndexOf('/') + 1);

// A picture from the package (a path from the relationships), when it is JPEG or PNG.
export function picture(zip, out, path, info) {
  if (!path || !zip.has(path)) {
    out.warn('A picture this file refers to is missing from it and was left out.');
    return null;
  }
  try {
    return out.image(zip.read(path), info);
  } catch (err) {
    if (!(err instanceof ReadError)) throw err;
    out.warn(`A picture could not be read and was left out. ${err.message}`);
    return null;
  }
}
// mc:AlternateContent holds the same thing twice, for new and old programs: the first choice is used.
export const alternative = (el) => kid(el, 'mc:Choice') || kid(el, 'mc:Fallback') || { children: [] };

// =============================================================================================
// Word
//
// 0.89: a Word document keeps its look. Runs carry their font, size, colour, highlight, strike-
// through, superscript and subscript as the styles (document defaults, table style, paragraph style,
// character style) and the run itself give them; paragraphs their spacing, indents, shading and
// alignment; tables their column widths, borders and cell colours (also from the table style's first
// row and banded rows); and the document its page size, margins, header and footer, and the fonts
// it carries (word/fonts, saved with "Embed fonts in the file").

const ALIGN = { left: 'left', start: 'left', center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify', justify: 'justify' };
const HIGHLIGHT = {
  yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080',
  darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF',
};
// "1F4E79" → [r, g, b] (black too); null for "auto" and anything unreadable.
export function rgbOf(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round((v / 255) * 1000) / 1000);
}
const twip = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n / 20 : undefined;
};
const shading = (shd) => {
  const fill = shd?.attrs['w:fill'];
  return fill && fill !== 'auto' ? rgbOf(fill) : null;
};
// The font a w:rFonts names: the Latin one, or the theme's (minorHAnsi → the body font).
function rFont(el, theme) {
  const a = el.attrs;
  const named = a['w:ascii'] || a['w:hAnsi'];
  if (named) return named;
  const t = a['w:asciiTheme'] || a['w:hAnsiTheme'];
  if (t) return /^major/.test(t) ? theme.major : theme.minor;
  return a['w:cs'] || a['w:eastAsia'] || null;
}

// Run formatting from a w:rPr, on top of what the run inherits (f).
function wordRunFormat(rPr, ctx, f) {
  if (!rPr) return f;
  const g = { ...f };
  const charStyle = kid(rPr, 'w:rStyle');
  if (charStyle) Object.assign(g, ctx.style(charStyle.attrs['w:val'])?.rpr || {});
  let highlight = false;
  for (const c of rPr.children) {
    if (typeof c === 'string') continue;
    const v = c.attrs['w:val'];
    switch (c.name) {
      case 'w:b': g.bold = isOn(v); break;
      case 'w:i': g.italic = isOn(v); break;
      case 'w:u': g.underline = !!v ? v !== 'none' : true; break;
      case 'w:strike': case 'w:dstrike': g.strike = isOn(v); break;
      case 'w:caps': case 'w:smallCaps': g.caps = isOn(v); break;
      case 'w:vertAlign': g.script = v === 'superscript' ? 'sup' : v === 'subscript' ? 'sub' : null; break;
      case 'w:sz': if (Number(v) > 0) g.size = Number(v) / 2; break;
      case 'w:color': g.color = v === 'auto' ? null : hexColor(v); break;
      case 'w:highlight': g.bg = v && v !== 'none' ? rgbOf(HIGHLIGHT[v]) : null; highlight = true; break;
      case 'w:shd': if (!highlight) g.bg = shading(c); break;
      case 'w:rFonts': {
        const font = rFont(c, ctx.theme || {});
        if (font) {
          g.font = font;
          g.mono = isMonoFont(font);
        }
        break;
      }
      case 'w:vanish': g.hidden = isOn(v); break;
      default:
    }
  }
  return g;
}
// A paragraph's look from a w:pPr: alignment, spacing, indents and shading (points; only what it sets).
function wordParaLook(pPr) {
  const o = {};
  if (!pPr) return o;
  const jc = kid(pPr, 'w:jc')?.attrs['w:val'];
  if (jc) o.jc = jc;
  const sp = kid(pPr, 'w:spacing');
  if (sp) {
    const a = sp.attrs;
    if (a['w:beforeAutospacing'] && isOn(a['w:beforeAutospacing'])) o.before = 14;
    else if (a['w:before'] !== undefined) o.before = twip(a['w:before']);
    if (a['w:afterAutospacing'] && isOn(a['w:afterAutospacing'])) o.after = 14;
    else if (a['w:after'] !== undefined) o.after = twip(a['w:after']);
    const line = Number(a['w:line']);
    if (Number.isFinite(line) && line > 0) {
      const rule = a['w:lineRule'] || 'auto';
      o.line = rule === 'exact' ? { exact: line / 20 } : rule === 'atLeast' ? { atLeast: line / 20 } : { mult: line / 240 };
    }
  }
  const ind = kid(pPr, 'w:ind');
  if (ind) {
    const a = ind.attrs;
    const left = a['w:left'] ?? a['w:start'];
    const right = a['w:right'] ?? a['w:end'];
    if (left !== undefined) o.left = twip(left);
    if (right !== undefined) o.right = twip(right);
    if (a['w:hanging'] !== undefined) o.first = -twip(a['w:hanging']);
    else if (a['w:firstLine'] !== undefined) o.first = twip(a['w:firstLine']);
  }
  const shd = kid(pPr, 'w:shd');
  if (shd) o.bg = shading(shd);
  return o;
}
// Borders from a w:tblBorders: a colour when any is drawn, false when none is, undefined when it
// does not say.
function wordBorders(el) {
  if (!el) return undefined;
  const sides = kids(el).filter((b) => /^w:(top|left|bottom|right|start|end|insideH|insideV)$/.test(b.name));
  if (!sides.length) return undefined;
  const drawn = sides.filter((b) => !/^(nil|none)$/i.test(b.attrs['w:val'] || ''));
  if (!drawn.length) return false;
  const color = drawn.map((b) => b.attrs['w:color']).find((c) => c && c !== 'auto');
  return (color && rgbOf(color)) || [0, 0, 0];
}

// Paragraph, character and table styles (word/styles.xml): heading level, list numbering, and the
// run formatting and paragraph look each gives, with what it inherits from the style it is based on.
function wordStyles(root, theme) {
  const raw = new Map();
  let defaultPara = null;
  let defaultTable = null;
  for (const s of kids(root, 'w:style')) {
    const id = s.attrs['w:styleId'];
    if (!id) continue;
    const name = (kid(s, 'w:name')?.attrs['w:val'] || '').toLowerCase();
    const pPr = kid(s, 'w:pPr');
    let heading = 0;
    const m = /^heading\s*([1-9])$/.exec(name) || /^heading([1-9])$/i.exec(id);
    if (m) heading = Number(m[1]);
    else if (name === 'title' || id === 'Title') heading = 1;
    const outline = kid(pPr, 'w:outlineLvl')?.attrs['w:val'];
    if (!heading && outline !== undefined && Number(outline) < 9) heading = Number(outline) + 1;
    const numPr = kid(pPr, 'w:numPr');
    // "List Bullet 2", "List Number 3": built-in list styles one level deeper each.
    const listLevel = /^list (bullet|number)\s*([2-5])$/.exec(name);
    const conditional = new Map();
    for (const c of kids(s, 'w:tblStylePr')) conditional.set(c.attrs['w:type'], { rPr: kid(c, 'w:rPr'), shd: shading(at(c, 'w:tcPr', 'w:shd')) });
    raw.set(id, {
      basedOn: kid(s, 'w:basedOn')?.attrs['w:val'],
      heading,
      numId: kid(numPr, 'w:numId')?.attrs['w:val'],
      ilvl: kid(numPr, 'w:ilvl')?.attrs['w:val'] ?? (listLevel ? String(Number(listLevel[2]) - 1) : undefined),
      rPr: kid(s, 'w:rPr'),
      look: wordParaLook(pPr),
      borders: wordBorders(at(s, 'w:tblPr', 'w:tblBorders')),
      shd: shading(at(s, 'w:tcPr', 'w:shd')),
      conditional,
    });
    const isDefault = s.attrs['w:default'] !== undefined && isOn(s.attrs['w:default']);
    if (s.attrs['w:type'] === 'paragraph' && isDefault) defaultPara = id;
    if (s.attrs['w:type'] === 'table' && isDefault) defaultTable = id;
  }
  const plain = { style: () => null, theme };
  const done = new Map();
  // A built-in heading or title the file names but does not define (files made by other programs
  // often have no styles.xml): as Word shows it, its 2013+ look in the theme's heading font.
  const builtIn = (id) => {
    const m = /^(?:heading\s*([1-9])|(title))$/i.exec(String(id));
    if (!m) return null;
    const n = m[1] ? Number(m[1]) : 0;
    const hex = (h) => [0, 2, 4].map((i) => Math.round((parseInt(h.slice(i, i + 2), 16) / 255) * 1000) / 1000);
    const font = theme.major || 'Calibri Light';
    const rpr = n === 0 ? { size: 28, font } : { size: n === 1 ? 16 : n === 2 ? 13 : n === 3 ? 12 : 11, font, color: hex(n === 3 ? '1F3763' : '2F5496'), ...(n === 4 ? { italic: true } : {}) };
    return { heading: n || 1, rpr, look: n === 0 ? { after: 0, line: { mult: 1 } } : { before: n === 1 ? 12 : 2, after: 0 }, conditional: new Map(), shd: null };
  };
  const resolve = (id, depth = 0) => {
    if (!id) return null;
    if (!raw.has(id)) return builtIn(id);
    if (done.has(id)) return done.get(id);
    const s = raw.get(id);
    const base = depth < 20 ? resolve(s.basedOn, depth + 1) : null;
    const style = {
      heading: s.heading || base?.heading || 0,
      numId: s.numId ?? base?.numId,
      ilvl: s.ilvl ?? base?.ilvl,
      rpr: wordRunFormat(s.rPr, plain, { ...(base?.rpr || {}) }),
      look: { ...(base?.look || {}), ...s.look },
      borders: s.borders !== undefined ? s.borders : base?.borders,
      shd: s.shd || base?.shd || null,
      conditional: new Map([...(base?.conditional || []), ...s.conditional]),
    };
    style.jc = style.look.jc;
    done.set(id, style);
    return style;
  };
  // The document defaults (w:docDefaults): the formatting every run and paragraph starts from.
  const dd = kid(root, 'w:docDefaults');
  const defaults = {
    rpr: wordRunFormat(at(dd, 'w:rPrDefault', 'w:rPr'), plain, { size: 10, font: theme.minor || 'Times New Roman' }),
    look: wordParaLook(at(dd, 'w:pPrDefault', 'w:pPr')),
  };
  if (!root) {
    defaults.rpr = { size: 11, font: theme.minor || 'Calibri' };
    defaults.look = { after: 8, line: { mult: 259 / 240 } };
  }
  return { get: resolve, defaultPara, defaultTable, defaults };
}

// The theme's fonts (word/theme/theme1.xml): the heading (major) and body (minor) Latin fonts.
function themeFonts(root) {
  const scheme = find(root, 'a:fontScheme');
  return {
    major: at(scheme, 'a:majorFont', 'a:latin')?.attrs.typeface || null,
    minor: at(scheme, 'a:minorFont', 'a:latin')?.attrs.typeface || null,
  };
}

// Numbering (word/numbering.xml): whether a list is numbered or bulleted, and where it starts.
function wordNumbering(root) {
  const abstract = new Map();
  for (const a of kids(root, 'w:abstractNum')) {
    const levels = new Map();
    for (const l of kids(a, 'w:lvl')) {
      levels.set(Number(l.attrs['w:ilvl']) || 0, {
        fmt: kid(l, 'w:numFmt')?.attrs['w:val'] || 'decimal',
        start: Number(kid(l, 'w:start')?.attrs['w:val'] ?? 1),
      });
    }
    abstract.set(a.attrs['w:abstractNumId'], levels);
  }
  const nums = new Map();
  for (const n of kids(root, 'w:num')) {
    const overrides = new Map();
    for (const o of kids(n, 'w:lvlOverride')) {
      const s = kid(o, 'w:startOverride')?.attrs['w:val'];
      if (s !== undefined) overrides.set(Number(o.attrs['w:ilvl']) || 0, Number(s));
    }
    nums.set(n.attrs['w:numId'], { levels: abstract.get(kid(n, 'w:abstractNumId')?.attrs['w:val']), overrides });
  }
  return (numId, ilvl) => {
    const n = nums.get(numId);
    const lvl = n?.levels?.get(ilvl) || n?.levels?.get(0);
    const fmt = lvl?.fmt || 'bullet';
    return { kind: fmt === 'none' ? 'none' : fmt === 'bullet' ? 'bullet' : 'number', start: n?.overrides.get(ilvl) ?? lvl?.start ?? 1 };
  };
}

// What a paragraph holds, in order: runs of text, page breaks and pictures. Text boxes are kept to
// come after the paragraph.
class Parts {
  constructor() {
    this.list = [];
    this.runs = [];
    this.after = [];
  }
  text(text, f) {
    if (text && !f.hidden) this.runs.push(makeRun(text, f));
  }
  mark(part) {
    this.list.push({ runs: this.runs }, part);
    this.runs = [];
  }
  done() {
    this.list.push({ runs: this.runs });
    this.runs = [];
    return this.list;
  }
}

function wordDrawing(d, ctx, parts) {
  const holder = kid(d, 'wp:inline') || kid(d, 'wp:anchor');
  const ext = kid(holder, 'wp:extent');
  const docPr = kid(holder, 'wp:docPr');
  const blips = findAll(d, 'a:blip');
  for (const blip of blips) {
    const rel = ctx.rels.get(blip.attrs['r:embed']);
    if (!rel || rel.external) continue; // linked pictures live outside the file: never fetched
    const one = blips.length === 1;
    const img = picture(ctx.zip, ctx.out, rel.path, {
      width: one ? emuToPt(ext?.attrs.cx) : undefined,
      height: one ? emuToPt(ext?.attrs.cy) : undefined,
      alt: docPr?.attrs.descr || docPr?.attrs.title,
    });
    if (!img) continue;
    // 0.89: a picture placed on the page (a letterhead's logo, a picture behind the text) stays
    // where the document puts it; one that text wraps around flows with the text.
    const float = holder?.name === 'wp:anchor' ? wordAnchor(holder, ctx) : null;
    if (float) img.float = float;
    parts.mark({ image: img, inline: holder?.name === 'wp:inline' });
  }
  parts.after.push(...findAll(d, 'w:txbxContent'));
}
// Where an anchored picture goes: { x, y (points from the edge it is measured from), fromX ('page' |
// 'margin'), fromY ('page' | 'margin' | 'para'), alignX, alignY, behind } — or null when text wraps
// around it (it then flows with the text).
function wordAnchor(a, ctx) {
  const behind = isOn(a.attrs.behindDoc) && a.attrs.behindDoc !== undefined;
  const wrapNone = Boolean(kid(a, 'wp:wrapNone'));
  if (!behind && !wrapNone && !ctx.inHeader) return null;
  const axis = (el, from) => {
    const rel = el?.attrs.relativeFrom || from;
    const off = Number(textOf(kid(el, 'wp:posOffset')));
    const align = textOf(kid(el, 'wp:align')).trim();
    return { from: rel === 'page' ? 'page' : /paragraph|line/.test(rel) ? 'para' : 'margin', off: Number.isFinite(off) ? off / 12700 : 0, align: align || null };
  };
  const h = axis(kid(a, 'wp:positionH'), 'column');
  const v = axis(kid(a, 'wp:positionV'), 'paragraph');
  return { x: h.off, y: v.off, fromX: h.from === 'para' ? 'margin' : h.from, fromY: v.from, alignX: h.align, alignY: v.align, behind };
}
// Old-style (VML) pictures and text boxes: w:pict and w:object.
function wordVml(el, ctx, parts) {
  for (const img of findAll(el, 'v:imagedata')) {
    const rel = ctx.rels.get(img.attrs['r:id']);
    if (!rel || rel.external) continue;
    const shape = find(el, 'v:shape');
    const style = shape?.attrs.style || '';
    const size = (k) => {
      const m = new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([\\d.]+)(pt|in|px)?`, 'i').exec(style);
      return m ? Number(m[1]) * ({ in: 72, px: 0.75 }[(m[2] || 'pt').toLowerCase()] || 1) : undefined;
    };
    const b = picture(ctx.zip, ctx.out, rel.path, { width: size('width'), height: size('height'), alt: shape?.attrs.alt });
    if (b) parts.mark({ image: b });
  }
  parts.after.push(...findAll(el, 'w:txbxContent'));
}

// The contents of a w:r.
function wordRun(r, ctx, fmt, parts) {
  const f = wordRunFormat(kid(r, 'w:rPr'), ctx, fmt);
  const field = ctx.fields[ctx.fields.length - 1];
  const inCode = ctx.fields.some((x) => !x.result); // between a field's begin and separate: its code
  if (field && field.result && field.link && !f.link) f.link = field.link;
  const each = (children) => {
    for (const c of children) {
      if (typeof c === 'string') continue;
      switch (c.name) {
        case 'w:t':
          if (inCode) break;
          // A page number or count: one run the layout fills in on each page.
          if (field?.result && field.page) {
            if (!field.shown) parts.text(textOf(c) || '1', { ...f, field: field.page });
            field.shown = true;
          } else parts.text(textOf(c), f);
          break;
        case 'w:tab': case 'w:ptab': if (!inCode) parts.text('    ', f); break;
        case 'w:br':
          if (inCode) break;
          if (c.attrs['w:type'] === 'page') parts.mark({ pagebreak: true });
          else parts.text('\n', f);
          break;
        case 'w:cr': if (!inCode) parts.text('\n', f); break;
        case 'w:noBreakHyphen': if (!inCode) parts.text('-', f); break;
        case 'w:sym': {
          // A symbol from a symbol font (Wingdings, Symbol): kept when it is a plain character.
          const code = parseInt(c.attrs['w:char'] || '', 16);
          if (!inCode && Number.isFinite(code)) {
            const cp = code >= 0xf020 && code <= 0xf0ff ? code - 0xf000 : code;
            const font = c.attrs['w:font'] || '';
            if (/wingdings|webdings|symbol/i.test(font) && cp < 0x100) parts.text(cp === 0xfc || cp === 0xfe ? '✓' : '•', f);
            else if (cp >= 0x20) parts.text(String.fromCodePoint(cp), { ...f, font: font || f.font });
          }
          break;
        }
        case 'w:fldChar': {
          const type = c.attrs['w:fldCharType'];
          if (type === 'begin') ctx.fields.push({ code: '', result: false, link: null });
          else if (type === 'separate' && ctx.fields.length) {
            const top = ctx.fields[ctx.fields.length - 1];
            top.result = true;
            const m = /HYPERLINK\s+"([^"]+)"/i.exec(top.code);
            if (m && !/\\l\b/.test(top.code.slice(0, m.index))) top.link = safeLink(m[1]);
            top.page = pageField(top.code);
          } else if (type === 'end') ctx.fields.pop();
          break;
        }
        case 'w:instrText': if (field && !field.result) field.code += textOf(c); break;
        case 'w:drawing': if (!inCode) wordDrawing(c, ctx, parts); break;
        case 'w:pict': case 'w:object': if (!inCode) wordVml(c, ctx, parts); break;
        case 'mc:AlternateContent': each(alternative(c).children); break;
        default:
      }
    }
  };
  each(r.children);
}
// 'page' for a PAGE field, 'pages' for NUMPAGES or SECTIONPAGES, null for others.
const pageField = (code) => (/^\s*PAGE\b/i.test(code) ? 'page' : /^\s*(NUMPAGES|SECTIONPAGES)\b/i.test(code) ? 'pages' : null);

// The inline contents of a paragraph (runs, links, inserted text, content controls, simple fields).
function wordInline(children, ctx, fmt, parts) {
  for (const el of children) {
    if (typeof el === 'string') continue;
    switch (el.name) {
      case 'w:r': wordRun(el, ctx, fmt, parts); break;
      case 'w:hyperlink': {
        const rel = ctx.rels.get(el.attrs['r:id']);
        const link = rel && rel.external ? safeLink(rel.target) : null;
        wordInline(el.children, ctx, link ? { ...fmt, link } : fmt, parts);
        break;
      }
      case 'w:fldSimple': {
        const instr = el.attrs['w:instr'] || '';
        const m = /HYPERLINK\s+"([^"]+)"/i.exec(instr);
        const link = m ? safeLink(m[1]) : null;
        const page = pageField(instr);
        if (page) ctx.fields.push({ code: instr, result: true, link: null, page });
        wordInline(el.children, ctx, link ? { ...fmt, link } : fmt, parts);
        if (page) {
          const f = ctx.fields.pop();
          if (!f.shown) parts.text('1', { ...fmt, field: page });
        }
        break;
      }
      case 'w:sdt': wordInline(kid(el, 'w:sdtContent')?.children || [], ctx, fmt, parts); break;
      case 'w:ins': case 'w:moveTo': case 'w:smartTag': case 'w:customXml': case 'w:dir': case 'w:bdo':
        wordInline(el.children, ctx, fmt, parts);
        break;
      case 'mc:AlternateContent': wordInline(alternative(el).children, ctx, fmt, parts); break;
      case 'm:oMathPara': case 'm:oMath': parts.text(findAll(el, 'm:t').map(textOf).join(''), fmt); break;
      default: // w:del, w:moveFrom, bookmarks, comments: nothing to show
    }
  }
}

// How a paragraph is shown: heading level, list, alignment, spacing, indents and shading, and the
// formatting its runs start from.
function wordParagraphProps(p, ctx) {
  const pPr = kid(p, 'w:pPr');
  const style = ctx.style(kid(pPr, 'w:pStyle')?.attrs['w:val'] || ctx.defaultPara) || {};
  let level = style.heading || 0;
  const outline = kid(pPr, 'w:outlineLvl')?.attrs['w:val'];
  if (outline !== undefined) level = Number(outline) < 9 ? Number(outline) + 1 : 0;
  const numPr = kid(pPr, 'w:numPr');
  const numId = kid(numPr, 'w:numId')?.attrs['w:val'] ?? style.numId;
  const ilvl = Number(kid(numPr, 'w:ilvl')?.attrs['w:val'] ?? style.ilvl ?? 0) || 0;
  let list = null;
  if (numId !== undefined && numId !== '0' && !level) {
    const n = ctx.numbering(numId, ilvl);
    if (n.kind !== 'none') list = { ordered: n.kind === 'number', level: ilvl, start: n.start };
  }
  // Document defaults, then the table's style (in a table), then the paragraph's style, then itself.
  const look = { ...ctx.defaults.look, ...(ctx.table?.look || {}), ...(style.look || {}), ...wordParaLook(pPr) };
  const fmt = { ...ctx.defaults.rpr, ...(ctx.table?.rpr || {}), ...(style.rpr || {}) };
  delete fmt.hidden;
  const mark = wordRunFormat(kid(pPr, 'w:rPr'), ctx, fmt);
  const ind = kid(pPr, 'w:ind');
  const left = Number(ind?.attrs['w:left'] ?? ind?.attrs['w:start'] ?? 0);
  return {
    level: Math.min(4, level),
    list,
    align: ALIGN[look.jc] || undefined,
    indent: left > 0 ? Math.min(6, Math.round(left / 720)) : 0,
    fmt,
    look: { own: true, left: look.left, right: look.right, first: look.first, before: look.before, after: look.after, line: look.line, bg: look.bg, size: mark.size },
    breakBefore: isOn(kid(pPr, 'w:pageBreakBefore')?.attrs['w:val']) && !!kid(pPr, 'w:pageBreakBefore'),
  };
}

function wordParagraph(p, ctx) {
  const props = wordParagraphProps(p, ctx);
  const parts = new Parts();
  wordInline(p.children, ctx, props.fmt, parts);
  const { out } = ctx;
  if (props.breakBefore) out.pageBreak();
  const emit = (runs) => {
    if (props.level) out.heading(props.level, runs, { ...props.look, align: props.align });
    else if (props.list) out.listItem(props.list.ordered, runs, props.list.level, props.list.start);
    else out.paragraph(runs, { ...props.look, align: props.align, indent: props.indent });
  };
  let shown = false;
  let list = parts.done();
  // 0.89: pictures in a line of text (a logo beside a name) stay in the line.
  const hasText = list.some((x) => x.runs?.some((r) => r.text.trim()));
  if (hasText && list.some((x) => x.image && x.inline) && !list.some((x) => x.pagebreak)) {
    const runs = [];
    const rest = [];
    for (const x of list) {
      if (x.runs) runs.push(...x.runs);
      else if (x.image && x.inline) runs.push({ text: '\ufffc', image: x.image });
      else rest.push(x);
    }
    list = [{ runs }, ...rest];
  }
  for (const part of list) {
    if (part.runs) {
      if (part.runs.some((r) => r.text.trim() || r.field)) {
        emit(part.runs);
        shown = true;
      }
    } else if (part.pagebreak) {
      out.pageBreak();
      shown = true;
    } else if (part.image) {
      part.image.align = props.align === 'center' || props.align === 'right' ? props.align : 'left';
      out.add(part.image);
      shown = true;
    }
  }
  if (!shown && !props.level && !props.list) out.paragraph([], props.look);
  for (const box of parts.after) wordBody(box.children, ctx);
}

// The text of a table cell: its paragraphs joined by line breaks (nested tables row by row).
// Pictures in cells are kept to come after the table.
function wordCellRuns(children, ctx, images) {
  const runs = [];
  let align;
  const line = (more) => {
    if (!more.some((r) => r.text.trim())) return;
    if (runs.length) {
      const { field, link, ...look } = runs[runs.length - 1];
      runs.push({ ...look, text: '\n' });
    }
    runs.push(...more);
  };
  for (const el of children) {
    if (typeof el === 'string') continue;
    if (el.name === 'w:p') {
      const props = wordParagraphProps(el, ctx);
      if (align === undefined) align = props.align || null;
      const parts = new Parts();
      wordInline(el.children, ctx, props.fmt, parts);
      const prefix = props.list ? [{ text: props.list.ordered ? '' : '• ' }] : [];
      for (const part of parts.done()) {
        if (part.runs) line([...prefix, ...part.runs].filter((r) => r.text));
        else if (part.image) images.push(part.image);
      }
      for (const box of parts.after) line(wordCellRuns(box.children, ctx, images).runs);
    } else if (el.name === 'w:tbl') {
      for (const tr of wordRows(el)) {
        const cells = wordCells(tr).map((tc) => wordCellRuns(tc.children, ctx, images).runs);
        const row = [];
        cells.filter((c) => c.length).forEach((c, i) => row.push(...(i ? [{ text: ' | ' }] : []), ...c.map((r) => ({ ...r, text: r.text.replace(/\n/g, ' ') }))));
        line(row);
      }
    } else if (el.name === 'w:sdt' || el.name === 'w:customXml') {
      line(wordCellRuns(el.name === 'w:sdt' ? kid(el, 'w:sdtContent')?.children || [] : el.children, ctx, images).runs);
    }
  }
  return { runs, align: align === 'justify' ? null : align };
}
// Rows and cells, also when wrapped in content controls.
function wordRows(tbl) {
  const rows = [];
  for (const el of kids(tbl)) {
    if (el.name === 'w:tr') rows.push(el);
    else if (el.name === 'w:sdt') rows.push(...kids(kid(el, 'w:sdtContent'), 'w:tr'));
    else if (el.name === 'w:customXml') rows.push(...kids(el, 'w:tr'));
  }
  return rows;
}
function wordCells(tr) {
  const cells = [];
  for (const el of kids(tr)) {
    if (el.name === 'w:tc') cells.push(el);
    else if (el.name === 'w:sdt') cells.push(...kids(kid(el, 'w:sdtContent'), 'w:tc'));
    else if (el.name === 'w:customXml') cells.push(...kids(el, 'w:tc'));
  }
  return cells;
}

function wordTable(tbl, ctx) {
  const tblPr = kid(tbl, 'w:tblPr');
  const style = ctx.style(kid(tblPr, 'w:tblStyle')?.attrs['w:val'] || ctx.defaultTable) || {};
  // Which parts of the table style apply (w:tblLook): the first row, banded rows.
  const lookEl = kid(tblPr, 'w:tblLook');
  const lookVal = parseInt(lookEl?.attrs['w:val'] || '', 16);
  const flag = (name, bit, dflt) => {
    const v = lookEl?.attrs[`w:${name}`];
    if (v !== undefined) return isOn(v);
    return Number.isFinite(lookVal) ? Boolean(lookVal & bit) : dflt;
  };
  const firstRow = flag('firstRow', 0x20, true);
  const banded = !flag('noHBand', 0x200, false);
  const cond = (type) => (style.conditional?.get(type) || null);
  const firstRpr = firstRow && cond('firstRow') ? wordRunFormat(cond('firstRow').rPr, ctx, {}) : null;
  let borders = wordBorders(kid(tblPr, 'w:tblBorders')) ?? style.borders ?? false;
  // Borders set on the cells themselves (as LibreOffice and older Word files do).
  if (!borders) {
    for (const tc of findAll(tbl, 'w:tcBorders').slice(0, 50)) {
      const b = wordBorders(tc);
      if (b) {
        borders = b;
        break;
      }
    }
  }
  const outer = ctx.table;
  ctx.table = { look: style.look || {}, rpr: style.rpr || {} };
  const grid = kids(kid(tbl, 'w:tblGrid'), 'w:gridCol').map((g) => Number(g.attrs['w:w']) || 0);
  const images = [];
  const rows = [];
  let bodyRow = 0;
  try {
    for (const tr of wordRows(tbl)) {
      if (rows.length >= MAX_ROWS) {
        ctx.out.warn(`A table had more than ${MAX_ROWS.toLocaleString('en-US')} rows: only the first ${MAX_ROWS.toLocaleString('en-US')} were kept.`);
        break;
      }
      const header = kid(kid(tr, 'w:trPr'), 'w:tblHeader');
      const isFirst = rows.length === 0 && firstRow && cond('firstRow');
      const band = !isFirst && banded ? cond(bodyRow % 2 === 0 ? 'band1Horz' : 'band2Horz') : null;
      if (!isFirst) bodyRow++;
      ctx.table = { look: style.look || {}, rpr: { ...(style.rpr || {}), ...(isFirst ? firstRpr : band?.rPr ? wordRunFormat(band.rPr, ctx, {}) : {}) } };
      const cells = wordCells(tr).map((tc) => {
        const { runs, align } = wordCellRuns(tc.children, ctx, images);
        const cell = { runs };
        const span = Number(at(tc, 'w:tcPr', 'w:gridSpan')?.attrs['w:val']);
        if (span > 1) cell.colspan = span;
        if (align && align !== 'left') cell.align = align;
        const bg = shading(at(tc, 'w:tcPr', 'w:shd')) || (isFirst ? cond('firstRow').shd : band?.shd) || style.shd;
        if (bg) cell.bg = bg;
        return cell;
      });
      if (!cells.length) continue;
      rows.push(header && isOn(header.attrs['w:val']) ? { header: true, cells } : { cells });
    }
  } finally {
    ctx.table = outer;
  }
  if (rows.length) {
    const block = { type: 'table', rows, own: true, borders };
    if (grid.length && grid.every((w) => w > 0)) {
      block.widths = grid;
      block.widthsPt = grid.map((w) => w / 20);
    }
    const jc = ALIGN[kid(tblPr, 'w:jc')?.attrs['w:val']];
    if (jc === 'center' || jc === 'right') block.align = jc;
    ctx.out.add(block);
  }
  for (const img of images) ctx.out.add(img);
}

function wordBody(children, ctx) {
  for (const el of children) {
    if (typeof el === 'string') continue;
    switch (el.name) {
      case 'w:p': wordParagraph(el, ctx); break;
      case 'w:tbl': wordTable(el, ctx); break;
      case 'w:sdt': wordBody(kid(el, 'w:sdtContent')?.children || [], ctx); break;
      case 'w:customXml': case 'w:ins': case 'w:moveTo': wordBody(el.children, ctx); break;
      case 'mc:AlternateContent': wordBody(alternative(el).children, ctx); break;
      default:
    }
  }
}

// A header or footer (word/header1.xml…): its blocks, with its own pictures.
function wordHeaderFooter(ctx, sectPr, kind) {
  const refs = kids(sectPr, `w:${kind}Reference`);
  const ref = refs.find((r) => (r.attrs['w:type'] || 'default') === 'default') || refs[0];
  const rel = ref && ctx.rels.get(ref.attrs['r:id']);
  if (!rel || rel.external || !ctx.zip.has(rel.path)) return null;
  const root = xmlPart(ctx.zip, rel.path, ctx.out);
  if (!root) return null;
  const sub = new Out();
  const inner = { ...ctx, out: sub, rels: readRels(ctx.zip, rel.path, ctx.out), fields: [] };
  try {
    wordBody(root.children, inner);
  } catch (err) {
    if (err !== STOP) throw err;
  }
  ctx.out.absorb(sub);
  const blocks = finish(sub.blocks).filter((b) => b.type !== 'pagebreak').slice(0, 60);
  return blocks.length ? blocks : null;
}

// The fonts saved in the file (word/fontTable.xml → word/fonts/*.odttf).
function wordFonts(zip, out, part) {
  const root = part && xmlPart(zip, part, out);
  if (!root) return [];
  const rels = readRels(zip, part, out);
  const fonts = [];
  for (const f of kids(root, 'w:font')) {
    const family = f.attrs['w:name'];
    for (const [tag, bold, italic] of [['w:embedRegular', false, false], ['w:embedBold', true, false], ['w:embedItalic', false, true], ['w:embedBoldItalic', true, true]]) {
      const e = kid(f, tag);
      const rel = e && rels.get(e.attrs['r:id']);
      if (!rel || rel.external || !zip.has(rel.path) || fonts.length >= MAX_DOC_FONTS) continue;
      try {
        const raw = zip.read(rel.path);
        const data = e.attrs['w:fontKey'] ? deobfuscateOdttf(raw, e.attrs['w:fontKey']) : raw;
        if (data) fonts.push({ family, data, bold, italic });
      } catch (err) {
        if (!(err instanceof ReadError)) throw err;
      }
    }
  }
  return fonts;
}

export function docxToBlocks(zip, out, label) {
  const missing = `${label} is not a Word document ATLAS can read: its main text (word/document.xml) is missing. Open it in Word, save it as .docx and try again.`;
  const main = mainPart(zip, out, 'word/document.xml');
  const doc = xmlPart(zip, main, out, missing);
  const body = kid(doc, 'w:body');
  if (!body) fail(missing);
  const dir = dirOf(main);
  const rels = readRels(zip, main, out);
  const theme = themeFonts(xmlPart(zip, relOfType(rels, 'theme') || `${dir}theme/theme1.xml`, out));
  const styles = wordStyles(xmlPart(zip, relOfType(rels, 'styles') || `${dir}styles.xml`, out), theme);
  const numbering = wordNumbering(xmlPart(zip, relOfType(rels, 'numbering') || `${dir}numbering.xml`, out));
  out.title = propsTitle(zip, out);
  const sections = findAll(body, 'w:sectPr');
  const sectPr = kid(body, 'w:sectPr') || sections[sections.length - 1];
  const pgSz = kid(sectPr, 'w:pgSz');
  if (pgSz) out.landscape = pgSz.attrs['w:orient'] === 'landscape' || Number(pgSz.attrs['w:w']) > Number(pgSz.attrs['w:h']);
  // The page as the document sets it (twentieths of a point).
  const w = twip(pgSz?.attrs['w:w']);
  const h = twip(pgSz?.attrs['w:h']);
  if (w > 0 && h > 0) {
    const m = kid(sectPr, 'w:pgMar')?.attrs || {};
    const mar = (k, d) => (Number.isFinite(twip(m[k])) ? Math.abs(twip(m[k])) : d);
    out.page = {
      width: w, height: h,
      margins: { top: mar('w:top', 72), right: mar('w:right', 72), bottom: mar('w:bottom', 72), left: mar('w:left', 72) },
      header: mar('w:header', 36), footer: mar('w:footer', 36),
    };
  }
  const ctx = { zip, out, rels, style: styles.get, defaultPara: styles.defaultPara, defaultTable: styles.defaultTable, defaults: styles.defaults, theme, numbering, fields: [], table: null };
  out.fonts = wordFonts(zip, out, relOfType(rels, 'fontTable') || `${dir}fontTable.xml`);
  if (sectPr) {
    out.header = wordHeaderFooter({ ...ctx, inHeader: true }, sectPr, 'header');
    out.footer = wordHeaderFooter({ ...ctx, inHeader: true }, sectPr, 'footer');
  }
  wordBody(body.children, ctx);
}

// =============================================================================================
// Excel

// Built-in number formats that show dates or times.
const BUILTIN_FORMATS = { 14: 'date', 15: 'date', 16: 'date', 17: 'date', 18: 'time', 19: 'time', 20: 'time', 21: 'time', 22: 'datetime', 45: 'time', 46: 'time', 47: 'time', 9: 'percent', 10: 'percent' };

// What a number format shows: a date, a time, both, a percentage or a plain number. Text in quotes,
// [colours and locales], escaped characters and padding are not part of the pattern.
function formatKind(id, code) {
  if (code !== undefined) {
    const bare = code.split(';')[0].replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/[\\_*]./g, '');
    if (/%/.test(bare)) return 'percent';
    const time = /[hs]/i.test(bare);
    const date = /[dy]/i.test(bare) || (/m/i.test(bare) && !time);
    if (date && time) return 'datetime';
    if (date) return 'date';
    if (time && /[hs]/i.test(bare) && !/[#0?]/.test(bare)) return 'time';
    if (BUILTIN_FORMATS[id] && !/[#0?]/.test(bare)) return BUILTIN_FORMATS[id];
    return 'number';
  }
  return BUILTIN_FORMATS[id] || 'number';
}
// A number without float noise: 0.30000000000000004 → "0.3".
export const plainNumber = (n) => {
  const v = Number(n.toPrecision(12));
  return Object.is(v, -0) ? '0' : String(v);
};
const pad = (n) => String(n).padStart(2, '0');
// An Excel serial date as YYYY-MM-DD (and HH:MM when it has a time). In the 1900 system Excel counts
// 29 February 1900, a day that never was, so serials from 61 on are one day ahead.
function excelDate(serial, kind, date1904) {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2958466) return null;
  let day = Math.floor(serial);
  const secs = Math.round((serial - day) * 86400);
  const time = `${pad(Math.floor(secs / 3600) % 24)}:${pad(Math.floor(secs / 60) % 60)}`;
  if (kind === 'time') return secs % 60 ? `${time}:${pad(secs % 60)}` : time;
  let ms;
  if (date1904) ms = Date.UTC(1904, 0, 1) + day * 86400000;
  else {
    if (day >= 61) day -= 1;
    ms = Date.UTC(1899, 11, 31) + day * 86400000;
  }
  const d = new Date(ms + (secs >= 86400 ? 86400000 : 0));
  const date = `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return kind === 'datetime' && secs % 86400 ? `${date} ${time}` : date;
}

// 0.89: Excel's colours: rgb (ARGB), a theme colour (with a tint) or one of the indexed colours.
export const INDEXED = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF', '000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF',
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333'];
function tinted(rgb, tint) {
  if (!tint) return rgb;
  return rgb.map((c) => Math.round((tint < 0 ? c * (1 + tint) : c + (1 - c) * tint) * 1000) / 1000);
}
export function excelColor(el, theme) {
  if (!el) return null;
  const a = el.attrs;
  let rgb = null;
  if (/^[0-9a-f]{8}$/i.test(a.rgb || '')) rgb = rgbOf(a.rgb.slice(2));
  else if (/^[0-9a-f]{6}$/i.test(a.rgb || '')) rgb = rgbOf(a.rgb);
  else if (a.theme !== undefined) {
    // Excel counts light 1, dark 1, light 2, dark 2, then the accents.
    const order = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11];
    const hex = theme?.[order[Number(a.theme)] ?? Number(a.theme)];
    rgb = hex ? rgbOf(hex) : null;
  } else if (a.indexed !== undefined && INDEXED[Number(a.indexed)]) rgb = rgbOf(INDEXED[Number(a.indexed)]);
  return rgb ? tinted(rgb, Number(a.tint) || 0) : null;
}
// The colours of a theme (a:clrScheme): dark 1, light 1, dark 2, light 2, accents 1–6, links.
export function themeColors(root) {
  const scheme = root && find(root, 'a:clrScheme');
  if (!scheme) return null;
  return kids(scheme).map((c) => {
    const v = kid(c, 'a:srgbClr')?.attrs.val || kid(c, 'a:sysClr')?.attrs.lastClr;
    return /^[0-9a-f]{6}$/i.test(v || '') ? v : null;
  });
}

function excelStyles(root, theme) {
  const custom = new Map();
  for (const f of kids(kid(root, 'numFmts'), 'numFmt')) custom.set(Number(f.attrs.numFmtId), f.attrs.formatCode || '');
  const on = (f, tag) => !!kid(f, tag) && isOn(kid(f, tag).attrs.val);
  const fonts = kids(kid(root, 'fonts'), 'font').map((f) => ({
    bold: on(f, 'b'), italic: on(f, 'i'), strike: on(f, 'strike'),
    underline: !!kid(f, 'u') && kid(f, 'u').attrs.val !== 'none',
    size: Number(kid(f, 'sz')?.attrs.val) || undefined,
    color: excelColor(kid(f, 'color'), theme),
    font: kid(f, 'name')?.attrs.val,
    script: { superscript: 'sup', subscript: 'sub' }[kid(f, 'vertAlign')?.attrs.val],
  }));
  const fills = kids(kid(root, 'fills'), 'fill').map((f) => {
    const pf = kid(f, 'patternFill');
    if (pf && pf.attrs.patternType && pf.attrs.patternType !== 'none') return excelColor(kid(pf, 'fgColor'), theme) || excelColor(kid(pf, 'bgColor'), theme);
    const stop = find(f, 'stop');
    return stop ? excelColor(kid(stop, 'color'), theme) : null;
  });
  const borders = kids(kid(root, 'borders'), 'border').map((b) => {
    for (const side of ['top', 'bottom', 'left', 'right']) {
      const e = kid(b, side);
      if (e?.attrs.style && e.attrs.style !== 'none') return excelColor(kid(e, 'color'), theme) || [0, 0, 0];
    }
    return null;
  });
  return kids(kid(root, 'cellXfs'), 'xf').map((xf) => {
    const id = Number(xf.attrs.numFmtId) || 0;
    const font = fonts[Number(xf.attrs.fontId) || 0] || {};
    const h = kid(xf, 'alignment')?.attrs.horizontal;
    return {
      kind: formatKind(id, custom.get(id)), code: custom.get(id) ?? BUILTIN_CODES[id], ...font,
      fill: fills[Number(xf.attrs.fillId) || 0] || null,
      border: borders[Number(xf.attrs.borderId) || 0] || null,
      align: h === 'center' || h === 'centerContinuous' ? 'center' : h === 'right' ? 'right' : h === 'left' ? 'left' : null,
    };
  });
}

// Text of a shared or inline string, rich text included; phonetic guides (rPh) are not shown.
function stringText(si) {
  const parts = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (typeof c === 'string') continue;
      if (c.name === 't') parts.push(textOf(c));
      else if (c.name !== 'rPh') walk(c);
    }
  };
  if (si) walk(si);
  return parts.join('');
}

const colIndex = (letters) => {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

// A cell's value as shown: { text, numeric }.
function excelValue(c, ctx) {
  const t = c.attrs.t || 'n';
  const v = kid(c, 'v');
  const raw = v ? textOf(v) : null;
  switch (t) {
    case 's': return { text: ctx.shared[Number(raw)] ?? '' };
    case 'inlineStr': return { text: stringText(kid(c, 'is')) };
    case 'b': return { text: raw === null ? '' : raw === '1' || raw === 'true' ? 'TRUE' : 'FALSE' };
    case 'e': case 'str': return { text: raw ?? '' };
    case 'd': {
      const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(raw || '');
      return { text: m ? (m[2] && m[2] !== '00:00' ? `${m[1]} ${m[2]}` : m[1]) : raw || '', numeric: true };
    }
    default: {
      if (raw === null || raw.trim() === '') return { text: '' };
      const n = Number(raw);
      if (!Number.isFinite(n)) return { text: raw };
      const style = ctx.styles[Number(c.attrs.s) || 0];
      const kind = style?.kind || 'number';
      // As Excel shows it, by the cell's number format (QA 0.65.1); the plain number otherwise.
      const shown = style?.code ? formatExcel(n, style.code, ctx.date1904) : null;
      if (shown !== null && shown !== '') return { text: shown, numeric: true };
      if (kind === 'percent') return { text: `${plainNumber(n * 100)}%`, numeric: true };
      if (kind !== 'number') {
        const d = excelDate(n, kind, ctx.date1904);
        if (d) return { text: d, numeric: true };
      }
      return { text: plainNumber(n), numeric: true };
    }
  }
}

function excelSheet(root, name, ctx) {
  const grid = [];
  let first = -1;
  let next = 0;
  let cut = false;
  for (const row of kids(kid(root, 'sheetData'), 'row')) {
    const r = Number(row.attrs.r) > 0 ? Number(row.attrs.r) - 1 : next;
    next = r + 1;
    if (first >= 0 && r - first >= MAX_ROWS) {
      cut = true;
      break;
    }
    let col = 0;
    for (const c of kids(row, 'c')) {
      const m = /^([A-Z]{1,3})(\d+)$/i.exec(c.attrs.r || '');
      const k = m ? colIndex(m[1]) : col;
      col = k + 1;
      if (k > 16383) continue;
      const { text, numeric } = excelValue(c, ctx);
      if (!text) continue;
      if (first < 0) first = r;
      const st = ctx.styles[Number(c.attrs.s) || 0] || {};
      const cell = { runs: [makeRun(text, st)], align: st.align || (numeric ? 'right' : undefined) };
      if (st.fill) cell.bg = st.fill;
      if (st.border && !ctx.border) ctx.border = st.border;
      cell.border = !!st.border;
      if (!numeric && !st.align) cell.spill = text.length * ((st.size || 11) / 11);
      (grid[r] ||= [])[k] = cell;
    }
    // Empty cells with a colour or borders keep them (a coloured band across a sheet).
    for (const c of kids(row, 'c')) {
      const st = ctx.styles[Number(c.attrs.s) || 0];
      const m = /^([A-Z]{1,3})(\d+)$/i.exec(c.attrs.r || '');
      if (!(st?.fill || st?.border) || !m || first < 0) continue;
      const k = colIndex(m[1]);
      if (k <= 16383 && !(grid[r] ||= [])[k]) grid[r][k] = { runs: [], bg: st.fill || undefined, border: !!st.border };
    }
  }
  ctx.colWidth = colWidths(root);
  // Merged cells: the first one spans the columns; the others are covered.
  for (const mc of kids(kid(root, 'mergeCells'), 'mergeCell')) {
    const m = /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/i.exec(mc.attrs.ref || '');
    if (!m) continue;
    const [c1, r1, c2, r2] = [colIndex(m[1]), Number(m[2]) - 1, colIndex(m[3]), Number(m[4]) - 1];
    if (c2 <= c1 || c2 - c1 > 16384 || r2 < r1) continue;
    for (let r = r1; r <= Math.min(r2, r1 + MAX_ROWS); r++) {
      const row = (grid[r] ||= []);
      row[c1] = { ...(row[c1] || { runs: [] }), colspan: c2 - c1 + 1 };
      if (r > r1) row[c1].runs = [];
      for (let k = c1 + 1; k <= c2; k++) row[k] = null;
    }
  }
  spillText(grid, ctx.colWidth);
  const t = sheetTable(grid, ctx.out, name);
  if (cut) ctx.out.warn(`Sheet ${name}: only the first ${MAX_ROWS.toLocaleString('en-US')} rows were kept.`);
  if (t) {
    const widths = [];
    for (let k = t.first; k < t.first + t.columns; k++) widths.push(Math.round((ctx.colWidth(k) * 7 + 5) * 0.75 * 100) / 100);
    styleSheetTable(t, widths, ctx.border);
  }
  ctx.border = null;
  return t;
}

// Column widths in characters of the default font: k → width.
function colWidths(root) {
  const fmt = kid(root, 'sheetFormatPr')?.attrs || {};
  const dflt = Number(fmt.defaultColWidth) || (Number(fmt.baseColWidth) || 8) + 0.43;
  const spans = kids(kid(root, 'cols'), 'col').map((c) => ({
    lo: Number(c.attrs.min) - 1, hi: Number(c.attrs.max) - 1,
    w: c.attrs.hidden !== undefined && isOn(c.attrs.hidden) ? 0.5 : Number(c.attrs.width) || dflt,
  }));
  return (k) => spans.find((s) => k >= s.lo && k <= s.hi)?.w ?? dflt;
}

export function xlsxToBlocks(zip, out, label) {
  const missing = `${label} is not an Excel workbook ATLAS can read: its list of sheets (xl/workbook.xml) is missing. Open it in Excel, save it as .xlsx and try again.`;
  const main = mainPart(zip, out, 'xl/workbook.xml');
  const wb = dropPrefixes(xmlPart(zip, main, out, missing));
  const dir = dirOf(main);
  const rels = readRels(zip, main, out);
  const part = (type, fallback) => {
    const root = xmlPart(zip, relOfType(rels, type) || `${dir}${fallback}`, out);
    return root ? dropPrefixes(root) : null;
  };
  const sst = part('sharedStrings', 'sharedStrings.xml');
  const themeRoot = xmlPart(zip, relOfType(rels, 'theme') || `${dir}theme/theme1.xml`, out);
  const ctx = {
    out,
    shared: kids(sst, 'si').map(stringText),
    styles: excelStyles(part('styles', 'styles.xml'), themeColors(themeRoot)),
    date1904: (() => { const v = kid(wb, 'workbookPr')?.attrs.date1904; return v !== undefined && isOn(v); })(),
  };
  out.title = propsTitle(zip, out);
  let shown = 0;
  let hidden = 0;
  for (const sh of kids(kid(wb, 'sheets'), 'sheet')) {
    const name = sh.attrs.name || `Sheet ${shown + hidden + 1}`;
    if (sh.attrs.state === 'hidden' || sh.attrs.state === 'veryHidden') {
      hidden++;
      continue;
    }
    const rel = rels.get(sh.attrs['r:id'] ?? Object.entries(sh.attrs).find(([k]) => /:id$/.test(k))?.[1]);
    if (rel && /\/chartsheet$/.test(rel.type)) {
      out.warn(`Sheet ${name} is a chart, which ATLAS cannot put in a PDF; it was left out.`);
      continue;
    }
    const root = rel?.path ? xmlPart(zip, rel.path, out) : null;
    if (!root) {
      out.warn(`Sheet ${name} could not be read and was left out.`);
      continue;
    }
    if (shown++) out.pageBreak();
    out.heading(2, [{ text: name }]);
    const t = excelSheet(dropPrefixes(root), name, ctx);
    if (t) {
      out.add(t.block);
      if (t.wide ?? t.columns > 6) out.landscape = true;
    } else out.paragraph([{ text: '(This sheet is empty.)', italic: true }]);
  }
  if (hidden) out.warn(hidden === 1 ? '1 hidden sheet was left out.' : `${hidden} hidden sheets were left out.`);
  if (!shown) out.paragraph([{ text: '(This workbook has no sheets to show.)', italic: true }]);
}

// PowerPoint: server/pdf/office-pptx.js.

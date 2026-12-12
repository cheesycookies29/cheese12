// PDF Studio (0.89): the fonts a converted document is written with.
//
// A Word, PowerPoint, Excel, OpenDocument, Rich Text, web page, text or e-mail file becomes a PDF
// that keeps its own letters and look: each run of text is drawn in
//   1. the font the file itself carries (Word, PowerPoint and OpenDocument can embed their fonts),
//   2. else a bundled font with the same letter widths as the one the document names (Calibri →
//      Carlito, Cambria → Caladea, Arial → Arimo, Times New Roman → Tinos, Courier New → Cousine;
//      see server/pdf/fonts/README.md), or the closest kind (serif, sans-serif, monospaced),
//   3. else, for text that names no font, the PDF standard fonts (Helvetica, Times, Courier),
// and any character that font lacks (Greek, Cyrillic, Vietnamese, symbols, arrows…) is drawn in the
// first bundled font that has it, so no letter turns into "?" that any of them can show.
//
// Fonts are written into the PDF cut down to the letters used (a "subset"), as Type 0 fonts with a
// ToUnicode map, so the text can still be searched, copied and edited in PDF Studio.
//
// Fonts from uploaded files are never trusted: they are read with bounds checks (server/pdf/sfnt.js),
// and one that cannot be read is skipped (the bundled replacement is used and the user told).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readSfnt, assembleSfnt } from './sfnt.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_DIR = path.join(HERE, 'fonts');
const SITE_FONTS = path.join(HERE, '..', '..', 'public', 'fonts');

const u16 = (b, o) => (o + 2 <= b.length ? b.readUInt16BE(o) : 0);
const i16 = (b, o) => (o + 2 <= b.length ? b.readInt16BE(o) : 0);
const u32 = (b, o) => (o + 4 <= b.length ? b.readUInt32BE(o) : 0);
// A font from a file is not used beyond this size (a document's fonts are usually well under 1 MB).
export const MAX_FONT_BYTES = 12 * 1024 * 1024;
// At most this many fonts are taken from one file.
export const MAX_DOC_FONTS = 40;

let faceNo = 0;

// The English names in a font's name table: { family, sub, full, ps, typoFamily }.
function fontNames(font) {
  const t = font.tables.get('name');
  const out = {};
  if (!t || t.length < 6) return out;
  const count = u16(t, 2);
  const strings = u16(t, 4);
  for (let i = 0; i < count && i < 2000; i++) {
    const r = 6 + i * 12;
    if (r + 12 > t.length) break;
    const pid = u16(t, r);
    const lang = u16(t, r + 4);
    const id = u16(t, r + 6);
    const len = u16(t, r + 8);
    const off = strings + u16(t, r + 10);
    if (![1, 2, 4, 6, 16, 17].includes(id) || off + len > t.length) continue;
    let s;
    if (pid === 3 || pid === 0) {
      if (pid === 3 && lang !== 0x409 && out[id] !== undefined) continue;
      s = Buffer.from(t.subarray(off, off + len - (len % 2))).swap16().toString('utf16le');
    } else if (pid === 1) {
      if (out[id] !== undefined) continue;
      s = t.toString('latin1', off, off + len);
    } else continue;
    s = s.replace(/[\u0000-\u001f]/g, '').trim();
    if (s && (out[id] === undefined || (pid === 3 && lang === 0x409))) out[id] = s;
  }
  return { family: out[16] || out[1] || '', sub: out[17] || out[2] || '', full: out[4] || '', ps: out[6] || '' };
}

// ---------- One font ----------
export class Face {
  // null when the bytes are not a TrueType font this can write (CFF-based OpenType is not cut down
  // here, so such a font is replaced by a bundled one).
  static from(buf, info = {}) {
    if (!Buffer.isBuffer(buf) || buf.length < 64 || buf.length > MAX_FONT_BYTES) return null;
    const font = readSfnt(buf);
    if (!font || font.cff || !font.loca || !font.tables.get('glyf') || !font.tables.get('hmtx') || !font.tables.get('hhea')) return null;
    const uni = font.cmaps.get('3,10') || font.cmaps.get('3,1') || font.cmaps.get('0,4') || font.cmaps.get('0,3') || font.cmaps.get('0,6') || font.cmaps.get('0,2') || font.cmaps.get('0,1') || font.cmaps.get('0,0');
    const sym = font.cmaps.get('3,0');
    if (!uni && !sym) return null;
    try {
      return new Face(font, uni, sym, info);
    } catch {
      return null;
    }
  }

  constructor(font, uni, sym, info) {
    this.font = font;
    this.uni = uni;
    this.sym = sym;
    this.id = `E${++faceNo}`;
    const { tables, numGlyphs } = font;
    const head = tables.get('head');
    const hhea = tables.get('hhea');
    const os2 = tables.get('OS/2');
    const post = tables.get('post');
    const upm = font.unitsPerEm || 1000;
    const k = 1000 / upm;
    this.k = k;
    // Advance widths, in thousandths of the size.
    const hmtx = tables.get('hmtx');
    const nh = Math.max(1, Math.min(numGlyphs, u16(hhea, 34)));
    this.widths = new Uint16Array(numGlyphs);
    let last = 0;
    for (let g = 0; g < numGlyphs; g++) {
      if (g < nh) last = Math.round(u16(hmtx, g * 4) * k);
      this.widths[g] = last;
    }
    const names = fontNames(font);
    // Bold and italic as the font says (OS/2 fsSelection, else head macStyle).
    const sel = os2 && os2.length > 64 ? u16(os2, 62) : 0;
    const mac = u16(head, 44);
    this.bold = info.bold ?? Boolean(sel & 0x20 || mac & 1 || (os2 && u16(os2, 4) >= 600));
    this.italic = info.italic ?? Boolean(sel & 0x01 || mac & 2);
    this.family = info.family || names.family || 'Font';
    this.psName = (names.ps || `${this.family}-${this.bold ? 'Bold' : ''}${this.italic ? 'Italic' : ''}`).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 60) || 'Font';
    this.source = info.source || 'document';
    this.ascent = Math.round((os2 && os2.length >= 72 ? i16(os2, 68) : i16(hhea, 4)) * k) || 800;
    this.descent = Math.round((os2 && os2.length >= 74 ? i16(os2, 70) : i16(hhea, 6)) * k) || -200;
    this.capHeight = os2 && os2.length >= 90 && u16(os2, 0) >= 2 ? Math.round(i16(os2, 88) * k) || Math.round(this.ascent * 0.7) : Math.round(this.ascent * 0.7);
    this.bbox = [i16(head, 36), i16(head, 38), i16(head, 40), i16(head, 42)].map((v) => Math.round(v * k));
    this.italicAngle = post && post.length >= 8 ? post.readInt32BE(4) / 65536 : 0;
    this.fixed = Boolean(post && post.length >= 16 && u32(post, 12));
    this.serif = Boolean(os2 && os2.length > 42 && [2, 3, 4, 5, 6, 7].includes(os2[33]) && os2[32] === 2);
    this.glyphCache = new Map();
  }

  // The glyph for a character (0: none).
  gid(cp) {
    let g = this.glyphCache.get(cp);
    if (g !== undefined) return g;
    g = this.uni?.get(cp) || 0;
    if (!g && this.sym) g = this.sym.get(cp) || this.sym.get(0xf000 + cp) || 0;
    // A glyph cut out of a subset (no outline) does not count, except for spaces.
    if (g && !this.font.hasOutline(g) && !/\s/u.test(String.fromCodePoint(cp))) g = 0;
    this.glyphCache.set(cp, g);
    return g;
  }
  has(cp) { return this.gid(cp) > 0; }
  advance(gid) { return this.widths[gid] || 0; }
}

// ---------- The bundled fonts ----------
// key → files for [regular, bold, italic, bold italic] (a missing face uses the nearest one).
const BUNDLED = {
  carlito: { family: 'Carlito', files: ['Carlito-Regular.ttf', 'Carlito-Bold.ttf', 'Carlito-Italic.ttf', 'Carlito-BoldItalic.ttf'] },
  caladea: { family: 'Caladea', files: ['Caladea-Regular.ttf', 'Caladea-Bold.ttf', 'Caladea-Italic.ttf', 'Caladea-BoldItalic.ttf'] },
  arimo: { family: 'Arimo', files: ['Arimo-Regular.ttf', 'Arimo-Bold.ttf', 'Arimo-Italic.ttf', 'Arimo-BoldItalic.ttf'] },
  tinos: { family: 'Tinos', files: ['Tinos-Regular.ttf', 'Tinos-Bold.ttf', 'Tinos-Italic.ttf', 'Tinos-BoldItalic.ttf'] },
  cousine: { family: 'Cousine', files: ['Cousine-Regular.ttf', 'Cousine-Bold.ttf', 'Cousine-Italic.ttf', 'Cousine-BoldItalic.ttf'] },
  dejavu: { family: 'DejaVu Sans', files: ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf'] },
  // The site's own fonts (public/fonts): a document written in them keeps them.
  dmsans: { family: 'DM Sans', dir: SITE_FONTS, files: ['DMSans-Regular.ttf', 'DMSans-Bold.ttf'] },
  bigshoulders: { family: 'Big Shoulders Display', dir: SITE_FONTS, files: ['BigShouldersDisplay-Bold.ttf', 'BigShouldersDisplay-Bold.ttf'] },
};
const bundledCache = new Map();
function loadBundled(key, slot) {
  const id = `${key}/${slot}`;
  if (bundledCache.has(id)) return bundledCache.get(id);
  const b = BUNDLED[key];
  let face = null;
  const file = b?.files[slot];
  if (file) {
    try {
      face = Face.from(fs.readFileSync(path.join(b.dir || BUNDLED_DIR, file)), { family: b.family, source: 'bundled', bold: slot === 1 || slot === 3 || undefined, italic: slot >= 2 || undefined });
    } catch {
      face = null;
    }
  }
  bundledCache.set(id, face);
  return face;
}
// A bundled family's face nearest to bold/italic: { face, fakeBold, fakeItalic }.
export function bundledFace(key, bold = false, italic = false) {
  const b = BUNDLED[key];
  if (!b) return null;
  const order = bold && italic ? [3, 1, 2, 0] : bold ? [1, 3, 0, 2] : italic ? [2, 3, 0, 1] : [0, 2, 1, 3];
  for (const slot of order) {
    const face = loadBundled(key, slot);
    if (face) return { face, fakeBold: bold && !face.bold, fakeItalic: italic && !face.italic };
  }
  return null;
}

// Font names compared without case, spaces, hyphens, "MT"/"PS" endings or a subset tag.
export const familyKey = (name) => String(name || '').replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[\s_-]+/g, '').replace(/(psmt|mt|ps)$/, '');
// Fonts with the same letter widths as a bundled one.
const SAME = {
  calibri: 'carlito', carlito: 'carlito', calibrilight: 'carlito', calibribody: 'carlito',
  cambria: 'caladea', caladea: 'caladea', cambriamath: 'caladea',
  arial: 'arimo', helvetica: 'arimo', arimo: 'arimo', liberationsans: 'arimo', helveticaneue: 'arimo', arialmt: 'arimo', nimbussans: 'arimo',
  timesnewroman: 'tinos', times: 'tinos', tinos: 'tinos', liberationserif: 'tinos', timesroman: 'tinos', nimbusroman: 'tinos',
  couriernew: 'cousine', courier: 'cousine', cousine: 'cousine', liberationmono: 'cousine', nimbusmono: 'cousine',
  dejavusans: 'dejavu', dmsans: 'dmsans', bigshouldersdisplay: 'bigshoulders',
};
// Otherwise the kind of font, from words in its name.
const SERIF = /(serif|roman|times|georgia|garamond|palatino|baskerville|bookman|bookantiqua|century|cambria|constantia|didot|bodoni|caslon|minion|merriweather|playfair|lora|libre ?baskerville|crimson|charter|sabon|perpetua|rockwell|courierstd|gelasio|ptserif|notoserif|sourceserif|bell|goudy|garamon|mincho|song|ming|batang)/;
const MONO = /(mono|courier|consolas|menlo|monaco|lucidaconsole|code|terminal|fixed|typewriter|ocr)/;
const HUMANIST = /(calibri|aptos|segoe|candara|corbel|gillsans|optima|frutiger|myriad|trebuchet|tahoma|lucidasans|lucidagrande|opensans|lato|sourcesans|notosans|ptsans|ubuntu|nunito|carlito)/;
const SANS_SERIF_FIRST = /(sans|gothic|grotesk|grotesque|arial|helvetica|verdana|roboto|inter|montserrat|poppins|raleway|futura|avenir|franklin|univers)/;

// The bundled family for a font name: { key, same } (same: it has the same letter widths).
export function similarFamily(name, { mono = false } = {}) {
  const k = familyKey(name);
  if (SAME[k]) return { key: SAME[k], same: true };
  if (mono || MONO.test(k)) return { key: 'cousine', same: false };
  if (SANS_SERIF_FIRST.test(k) && !HUMANIST.test(k)) return { key: 'arimo', same: false };
  if (HUMANIST.test(k)) return { key: 'carlito', same: false };
  if (SERIF.test(k)) return { key: 'tinos', same: false };
  return { key: 'arimo', same: false };
}

// ---------- Fonts from a file ----------
// Word's embedded fonts (word/fonts/*.odttf) are scrambled: the first 32 bytes are XORed with the
// font key, a GUID whose bytes are read backwards (ECMA-376 Part 1, 17.8.1).
export function deobfuscateOdttf(data, fontKey) {
  const hex = String(fontKey || '').replace(/[^0-9a-f]/gi, '');
  if (hex.length !== 32 || !Buffer.isBuffer(data) || data.length < 32) return null;
  const key = Buffer.from(hex, 'hex').reverse();
  const out = Buffer.from(data);
  for (let i = 0; i < 32; i++) out[i] ^= key[i % 16];
  return out;
}
// PowerPoint's embedded fonts (ppt/fonts/*.fntdata): a plain font, or Embedded OpenType (EOT) that
// is not compressed (MicroType Express compression is not read: such a font is replaced).
export function unwrapFontData(data) {
  if (!Buffer.isBuffer(data) || data.length < 12) return null;
  const tag = data.toString('latin1', 0, 4);
  if (data.readUInt32BE(0) === 0x00010000 || tag === 'true' || tag === 'OTTO' || tag === 'ttcf') return data;
  if (data.length < 82) return null;
  const eotSize = data.readUInt32LE(0);
  const fontSize = data.readUInt32LE(4);
  const flags = data.readUInt32LE(12);
  if (data.readUInt16LE(34) !== 0x504c || eotSize > data.length || fontSize > eotSize || fontSize < 12) return null;
  if (flags & 0x4) return null; // compressed
  const font = Buffer.from(data.subarray(eotSize - fontSize, eotSize));
  if (flags & 0x10000000) for (let i = 0; i < font.length; i++) font[i] ^= 0x50;
  return font;
}

// ---------- Choosing fonts for a document ----------
// What a run asks for: { font (a family name, or none), bold, italic, mono }. Faces are chosen once
// per family and style; `notes()` says which fonts were replaced, for the user.
export class FontBook {
  // docFonts: [{ family, data (Buffer), bold?, italic? }] from the file.
  constructor(docFonts = []) {
    this.doc = new Map(); // familyKey → [Face]
    this.replaced = new Map(); // wanted name → used family
    this.unreadable = new Set();
    this.missing = new Set();
    this.cache = new Map();
    let n = 0;
    for (const f of docFonts) {
      if (n >= MAX_DOC_FONTS) break;
      const face = Face.from(f.data, { family: f.family || undefined, source: 'document', bold: f.bold, italic: f.italic });
      if (!face) {
        if (f.family) this.unreadable.add(f.family);
        continue;
      }
      n++;
      for (const name of new Set([f.family, face.family].filter(Boolean))) {
        const k = familyKey(name);
        if (!this.doc.has(k)) this.doc.set(k, []);
        this.doc.get(k).push(face);
      }
    }
  }
  get hasDocFonts() { return this.doc.size > 0; }

  // { face (a Face, or null for the standard fonts), fakeBold, fakeItalic, std ('sans' | 'serif' |
  // 'mono'): the standard font and the fallbacks to use }.
  pick({ font, bold = false, italic = false, mono = false } = {}) {
    const id = `${familyKey(font)}|${bold ? 1 : 0}${italic ? 1 : 0}${mono ? 1 : 0}`;
    if (this.cache.has(id)) return this.cache.get(id);
    let out;
    const kind = similarFamily(font || (mono ? 'Courier' : ''), { mono });
    const std = kind.key === 'cousine' ? 'mono' : kind.key === 'tinos' || kind.key === 'caladea' ? 'serif' : 'sans';
    const own = font ? this.doc.get(familyKey(font)) : null;
    if (own?.length) {
      const score = (f) => (f.bold === bold ? 0 : 2) + (f.italic === italic ? 0 : 1);
      const face = [...own].sort((a, b) => score(a) - score(b))[0];
      out = { face, fakeBold: bold && !face.bold, fakeItalic: italic && !face.italic, std };
    } else if (font) {
      const b = bundledFace(kind.key, bold, italic);
      out = b ? { ...b, std } : { face: null, std };
      if (!kind.same) this.replaced.set(String(font).replace(/^[A-Z]{6}\+/, '').slice(0, 60), b?.face.family || 'a standard font');
    } else out = { face: null, std };
    this.cache.set(id, out);
    return out;
  }
  // Faces to try, in order, for a character the chosen one lacks.
  fallbacks(std, bold, italic) {
    const key = std === 'mono' ? 'cousine' : std === 'serif' ? 'tinos' : 'arimo';
    return [bundledFace(key, bold, italic), bundledFace('dejavu', bold, italic)].filter(Boolean);
  }
  // Sentences for the user about fonts that were not kept as they were.
  notes() {
    const out = [];
    if (this.replaced.size) {
      const list = [...this.replaced].slice(0, 6).map(([a, b]) => `${a} (shown in ${b})`).join(', ');
      out.push(`Some fonts are not in the file and ATLAS does not have them, so a similar font was used: ${list}. To keep them exactly, save the file with its fonts embedded (in Word or PowerPoint: Options › Save › Embed fonts in the file) and upload it again.`);
    }
    if (this.unreadable.size) out.push(`Some fonts in the file could not be used (${[...this.unreadable].slice(0, 6).join(', ')}), so a similar font was used.`);
    return out;
  }
}

// ---------- Writing a font into a PDF ----------
// A copy of the font with only these glyphs (and the parts composite glyphs are made of); other
// glyphs are left empty so glyph numbers stay the same. Hinting is left out (viewers do not need it).
export function subsetFont(face, used) {
  const { font } = face;
  const glyf = font.tables.get('glyf');
  const offsets = font.loca;
  const n = font.numGlyphs;
  const keep = new Set([0, ...used].filter((g) => g >= 0 && g < n));
  // Composite glyphs: add their components.
  const queue = [...keep];
  while (queue.length) {
    const g = queue.pop();
    const start = offsets[g];
    const end = offsets[g + 1];
    if (!(end > start) || end > glyf.length || i16(glyf, start) >= 0) continue;
    let at = start + 10;
    for (let guard = 0; guard < 200 && at + 4 <= end; guard++) {
      const flags = u16(glyf, at);
      const comp = u16(glyf, at + 2);
      if (comp < n && !keep.has(comp)) {
        keep.add(comp);
        queue.push(comp);
      }
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      if (!(flags & 0x20)) break;
    }
  }
  const pieces = [];
  const loca = Buffer.alloc((n + 1) * 4);
  let size = 0;
  for (let g = 0; g < n; g++) {
    loca.writeUInt32BE(size, g * 4);
    const start = offsets[g];
    const end = offsets[g + 1];
    if (!keep.has(g) || !(end > start) || end > glyf.length) continue;
    const data = stripHints(glyf.subarray(start, end));
    const padded = data.length % 4 ? Buffer.concat([data, Buffer.alloc(4 - (data.length % 4))]) : data;
    pieces.push(padded);
    size += padded.length;
  }
  loca.writeUInt32BE(size, n * 4);
  const head = Buffer.from(font.tables.get('head'));
  head.writeInt16BE(1, 50); // long offsets
  const tables = new Map([['head', head], ['hhea', font.tables.get('hhea')], ['hmtx', font.tables.get('hmtx')], ['maxp', font.tables.get('maxp')], ['loca', loca], ['glyf', Buffer.concat(pieces)]]);
  for (const t of ['OS/2', 'post']) if (font.tables.get(t)) tables.set(t, font.tables.get(t));
  return assembleSfnt(tables);
}
// A glyph without its hinting instructions.
function stripHints(g) {
  if (g.length < 12) return g;
  const contours = g.readInt16BE(0);
  if (contours > 0) {
    const at = 10 + contours * 2;
    if (at + 2 > g.length) return g;
    const len = g.readUInt16BE(at);
    if (!len || at + 2 + len > g.length) return g;
    const out = Buffer.concat([g.subarray(0, at), Buffer.alloc(2), g.subarray(at + 2 + len)]);
    return out;
  }
  if (contours < 0) {
    // Composite: clear "we have instructions" and drop them.
    const out = Buffer.from(g);
    let at = 10;
    let last = -1;
    for (let guard = 0; guard < 200 && at + 4 <= out.length; guard++) {
      const flags = out.readUInt16BE(at);
      last = at;
      at += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      if (!(flags & 0x20)) break;
    }
    if (last >= 0 && at <= out.length) {
      const flags = out.readUInt16BE(last);
      if (flags & 0x100) {
        out.writeUInt16BE(flags & ~0x100, last);
        return out.subarray(0, at);
      }
    }
    return out;
  }
  return g;
}

// A six-letter subset tag from the glyphs used (the same subset gets the same tag).
export function subsetTag(face, used) {
  const h = createHash('sha1').update(face.psName).update(Buffer.from(Uint32Array.from([...used].sort((a, b) => a - b)).buffer)).digest();
  return Array.from(h.subarray(0, 6), (b) => String.fromCharCode(65 + (b % 26))).join('');
}

const hex4 = (n) => n.toString(16).padStart(4, '0').toUpperCase();
const utf16hex = (s) => Buffer.from(s, 'utf16le').swap16().toString('hex').toUpperCase();
// The ToUnicode map: each glyph used → the text it stands for.
export function toUnicodeCMap(uni) {
  const entries = [...uni].filter(([, t]) => t).sort((a, b) => a[0] - b[0]);
  const lines = ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap', '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def', '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def', '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange'];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    lines.push(`${chunk.length} beginbfchar`);
    for (const [g, t] of chunk) lines.push(`<${hex4(g)}> <${utf16hex(t)}>`);
    lines.push('endbfchar');
  }
  lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
  return lines.join('\n');
}
// The W array: widths of the glyphs used, in runs of consecutive glyphs.
export function widthsArray(face, used) {
  const gids = [...used].sort((a, b) => a - b);
  const out = [];
  let i = 0;
  while (i < gids.length) {
    const start = gids[i];
    const ws = [face.advance(start)];
    while (i + 1 < gids.length && gids[i + 1] === gids[i] + 1) {
      i++;
      ws.push(face.advance(gids[i]));
    }
    out.push(start, ws);
    i++;
  }
  return out;
}

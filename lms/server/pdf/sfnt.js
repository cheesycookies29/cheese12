// PDF Studio (0.88): the TrueType and OpenType fonts embedded in a PDF.
//
// A PDF carries its own fonts (FontFile2, or FontFile3 /OpenType), usually cut down to the letters
// the document uses. This reads enough of one to say which glyphs it really has (a glyph that was
// cut out has no outline), and which glyph a character code draws. webFont() rebuilds it as a font
// a browser accepts, so the page editor shows the document's own letters: a PDF's copy often lacks
// the tables a browser insists on (name, OS/2, post) and maps codes rather than characters.
//
// Everything is bounds-checked: a damaged font gives null (and the page falls back to a standard
// face); nothing here throws on bad input.

const u16 = (b, o) => (o + 2 <= b.length ? b.readUInt16BE(o) : 0);
const i16 = (b, o) => (o + 2 <= b.length ? b.readInt16BE(o) : 0);
const u32 = (b, o) => (o + 4 <= b.length ? b.readUInt32BE(o) : 0);
const MAX_GLYPHS = 65535;

// The font's tables and what the rest needs of them; null when it is not a font this can read.
export function readSfnt(buf) {
  try {
    return parse(buf);
  } catch {
    return null;
  }
}

function parse(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  let at = 0;
  // A collection: its first font.
  if (buf.toString('latin1', 0, 4) === 'ttcf') at = u32(buf, 12);
  const version = u32(buf, at);
  const tag = buf.toString('latin1', at, at + 4);
  const cff = tag === 'OTTO';
  if (version !== 0x00010000 && tag !== 'true' && !cff) return null;
  const count = u16(buf, at + 4);
  if (!count || count > 100 || at + 12 + count * 16 > buf.length) return null;
  const tables = new Map();
  for (let i = 0; i < count; i++) {
    const r = at + 12 + i * 16;
    const name = buf.toString('latin1', r, r + 4);
    const offset = u32(buf, r + 8);
    const length = u32(buf, r + 12);
    if (offset + length > buf.length || offset < 12) continue;
    tables.set(name, buf.subarray(offset, offset + length));
  }
  const maxp = tables.get('maxp');
  const head = tables.get('head');
  if (!maxp || !head || head.length < 54) return null;
  const numGlyphs = Math.min(MAX_GLYPHS, u16(maxp, 4));
  if (!numGlyphs) return null;
  const font = { tables, numGlyphs, cff, unitsPerEm: u16(head, 18) || 1000, cmaps: new Map() };

  // Where each glyph's outline is (glyf): a glyph cut out of a subset has none.
  const loca = tables.get('loca');
  const glyf = tables.get('glyf');
  if (!cff && loca && glyf) {
    const long = i16(head, 50) === 1;
    const n = Math.min(numGlyphs + 1, Math.floor(loca.length / (long ? 4 : 2)));
    const offsets = new Uint32Array(n);
    for (let g = 0; g < n; g++) offsets[g] = long ? u32(loca, g * 4) : u16(loca, g * 2) * 2;
    font.loca = offsets;
    font.hasOutline = (gid) => gid >= 0 && gid + 1 < offsets.length && offsets[gid + 1] > offsets[gid] && offsets[gid + 1] <= glyf.length;
  } else font.hasOutline = null; // a CFF font: whether a glyph is empty is not known here

  // The character maps it has: (platform, encoding) → Map(code → glyph).
  const cmap = tables.get('cmap');
  if (cmap) {
    const n = u16(cmap, 2);
    for (let i = 0; i < n && i < 40; i++) {
      const r = 4 + i * 8;
      const key = `${u16(cmap, r)},${u16(cmap, r + 2)}`;
      if (font.cmaps.has(key)) continue;
      const m = readCmap(cmap, u32(cmap, r + 4));
      if (m) font.cmaps.set(key, m);
    }
  }
  return font;
}

// At most this many characters are looked at in one map (a damaged or hostile font can declare
// ranges that would take minutes to walk).
const CMAP_WORK = 300000;
function readCmap(b, o) {
  if (o + 4 > b.length) return null;
  const format = u16(b, o);
  const map = new Map();
  let work = 0;
  if (format === 0) {
    for (let c = 0; c < 256; c++) if (o + 6 + c < b.length && b[o + 6 + c]) map.set(c, b[o + 6 + c]);
  } else if (format === 4) {
    const segs = u16(b, o + 6) / 2;
    const ends = o + 14;
    const starts = ends + segs * 2 + 2;
    const deltas = starts + segs * 2;
    const ranges = deltas + segs * 2;
    for (let s = 0; s < segs; s++) {
      const end = u16(b, ends + s * 2);
      const start = u16(b, starts + s * 2);
      const delta = i16(b, deltas + s * 2);
      const rangeOffset = u16(b, ranges + s * 2);
      if (end < start || end - start > 65535) continue;
      for (let c = start; c <= end && c !== 0xffff && work++ < CMAP_WORK; c++) {
        let g;
        if (!rangeOffset) g = (c + delta) & 0xffff;
        else {
          const at = ranges + s * 2 + rangeOffset + (c - start) * 2;
          g = u16(b, at);
          if (g) g = (g + delta) & 0xffff;
        }
        if (g) map.set(c, g);
      }
    }
  } else if (format === 6) {
    const first = u16(b, o + 6);
    const n = u16(b, o + 8);
    for (let i = 0; i < n; i++) {
      const g = u16(b, o + 10 + i * 2);
      if (g) map.set(first + i, g);
    }
  } else if (format === 12) {
    const groups = Math.min(u32(b, o + 12), 70000);
    for (let i = 0; i < groups && work < CMAP_WORK; i++) {
      const r = o + 16 + i * 12;
      const lo = u32(b, r);
      const hi = u32(b, r + 4);
      const g0 = u32(b, r + 8);
      if (hi < lo || hi - lo > 200000) continue;
      for (let c = lo; c <= hi && work++ < CMAP_WORK; c++) if (g0 + c - lo) map.set(c, g0 + c - lo);
    }
  } else return null;
  return map;
}

// The glyph a simple (one-byte) TrueType font draws for `code`, the way PDF says to find it
// (ISO 32000 9.6.6.4): a non-symbolic font through its Unicode map and the character the encoding
// names; otherwise its (3,0) map at the code (or F000 + code), or its Macintosh map. 0: none.
export function simpleGlyph(font, code, text, symbolic) {
  if (!font) return 0;
  const win = font.cmaps.get('3,1');
  const sym = font.cmaps.get('3,0');
  const mac = font.cmaps.get('1,0');
  if (!symbolic && win && text && [...text].length === 1) {
    const g = win.get(text.codePointAt(0));
    if (g) return g;
  }
  if (sym) {
    for (const base of [0, 0xf000, 0xf100, 0xf200]) {
      const g = sym.get(base + code);
      if (g) return g;
    }
  }
  if (mac) {
    const g = mac.get(code);
    if (g) return g;
  }
  // A font with no map at all: subsetters often keep the glyphs in code order.
  if (!font.cmaps.size && code < font.numGlyphs) return code;
  return 0;
}

// ---------- A font a browser takes ----------
const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
function checksum(b) {
  const p = pad4(b);
  let sum = 0;
  for (let i = 0; i < p.length; i += 4) sum = (sum + p.readUInt32BE(i)) >>> 0;
  return sum;
}

// A character map (3,1) format 4 for the characters below U+10000 and (3,10) format 12 for all.
function buildCmap(map) {
  const pairs = [...map].filter(([c, g]) => c >= 0 && c <= 0x10ffff && g > 0 && g < 65536).sort((a, b) => a[0] - b[0]);
  // Runs of characters whose glyphs follow on: one segment (or group) each.
  const runs = [];
  for (const [c, g] of pairs) {
    const last = runs[runs.length - 1];
    if (last && c === last.end + 1 && g === last.g + (c - last.start)) last.end = c;
    else runs.push({ start: c, end: c, g });
  }
  const bmp = runs.filter((r) => r.start <= 0xfffe).map((r) => ({ ...r, end: Math.min(r.end, 0xfffe) })).slice(0, 8000);
  const segs = [...bmp, { start: 0xffff, end: 0xffff, g: 0 }];
  const n = segs.length;
  const f4 = Buffer.alloc(16 + n * 8);
  f4.writeUInt16BE(4, 0);
  f4.writeUInt16BE(f4.length, 2);
  f4.writeUInt16BE(n * 2, 6);
  const pow = 2 ** Math.floor(Math.log2(n));
  f4.writeUInt16BE(pow * 2, 8);
  f4.writeUInt16BE(Math.log2(pow), 10);
  f4.writeUInt16BE(n * 2 - pow * 2, 12);
  segs.forEach((s, i) => {
    f4.writeUInt16BE(s.end, 14 + i * 2);
    f4.writeUInt16BE(s.start, 16 + n * 2 + i * 2);
    f4.writeUInt16BE(s.g ? (s.g - s.start + 0x10000) & 0xffff : 1, 16 + n * 4 + i * 2);
    // idRangeOffset 0 for every segment
  });
  const groups = runs.slice(0, 60000);
  const f12 = Buffer.alloc(16 + groups.length * 12);
  f12.writeUInt16BE(12, 0);
  f12.writeUInt32BE(f12.length, 4);
  f12.writeUInt32BE(groups.length, 12);
  groups.forEach((r, i) => {
    f12.writeUInt32BE(r.start, 16 + i * 12);
    f12.writeUInt32BE(r.end, 20 + i * 12);
    f12.writeUInt32BE(r.g, 24 + i * 12);
  });
  const head = Buffer.alloc(4 + 2 * 8);
  head.writeUInt16BE(0, 0);
  head.writeUInt16BE(2, 2);
  head.writeUInt16BE(3, 4);
  head.writeUInt16BE(1, 6);
  head.writeUInt32BE(head.length, 8);
  head.writeUInt16BE(3, 12);
  head.writeUInt16BE(10, 14);
  head.writeUInt32BE(head.length + f4.length, 16);
  return Buffer.concat([head, f4, f12]);
}

function buildName(family, style) {
  const records = [[1, family], [2, style], [3, `${family} ${style} (PDF)`], [4, `${family} ${style}`], [6, `${family}-${style}`.replace(/[^A-Za-z0-9-]/g, '').slice(0, 63) || 'PDFFont']];
  const strings = records.map(([, s]) => Buffer.from(s, 'utf16le').swap16());
  const head = Buffer.alloc(6 + records.length * 12);
  head.writeUInt16BE(0, 0);
  head.writeUInt16BE(records.length, 2);
  head.writeUInt16BE(head.length, 4);
  let at = 0;
  records.forEach(([id], i) => {
    const r = 6 + i * 12;
    head.writeUInt16BE(3, r);
    head.writeUInt16BE(1, r + 2);
    head.writeUInt16BE(0x409, r + 4);
    head.writeUInt16BE(id, r + 6);
    head.writeUInt16BE(strings[i].length, r + 8);
    head.writeUInt16BE(at, r + 10);
    at += strings[i].length;
  });
  return Buffer.concat([head, ...strings]);
}

function buildOs2(font, { weight, italic, bold, first, last }) {
  const hhea = font.tables.get('hhea');
  const ascent = hhea ? i16(hhea, 4) : Math.round(font.unitsPerEm * 0.8);
  const descent = hhea ? i16(hhea, 6) : -Math.round(font.unitsPerEm * 0.2);
  const gap = hhea ? i16(hhea, 8) : 0;
  const b = Buffer.alloc(96);
  b.writeUInt16BE(4, 0); // version
  b.writeInt16BE(Math.round(font.unitsPerEm / 2), 2); // average width (a guess; only for fallbacks)
  b.writeUInt16BE(Math.min(900, Math.max(100, weight)), 4);
  b.writeUInt16BE(5, 6); // normal width
  b.writeUInt16BE(0, 8); // may be embedded anywhere
  b.write('PDF ', 58, 'latin1'); // vendor
  b.writeUInt16BE((italic ? 1 : 0) | (bold ? 0x20 : 0) | (!italic && !bold ? 0x40 : 0) | 0x80, 62);
  b.writeUInt16BE(Math.min(first, 0xffff), 64);
  b.writeUInt16BE(Math.min(last, 0xffff), 66);
  b.writeInt16BE(ascent, 68);
  b.writeInt16BE(descent, 70);
  b.writeInt16BE(gap, 72);
  b.writeUInt16BE(Math.max(0, ascent), 74);
  b.writeUInt16BE(Math.max(0, -descent), 76);
  b.writeUInt32BE(1, 78); // Latin 1 code page
  return b;
}

function buildPost(font, italicAngle) {
  const b = Buffer.alloc(32);
  b.writeUInt32BE(0x00030000, 0);
  b.writeInt32BE(Math.round(italicAngle * 65536), 4);
  b.writeInt16BE(-Math.round(font.unitsPerEm / 10), 8);
  b.writeInt16BE(Math.round(font.unitsPerEm / 20), 10);
  return b;
}

// The font rebuilt for a browser: its glyphs and metrics as they are, with a new Unicode map
// (`chars`: Map(code point → glyph)), names, OS/2 and post tables. null when it cannot be (a CFF
// font, or one missing the tables a TrueType font needs).
export function webFont(font, chars, { family = 'PDF Font', weight = 400, italic = false, italicAngle = 0 } = {}) {
  try {
    if (!font || font.cff || !font.loca) return null;
    for (const t of ['glyf', 'loca', 'head', 'hhea', 'hmtx', 'maxp']) if (!font.tables.has(t)) return null;
    const usable = new Map([...chars].filter(([, g]) => g > 0 && g < font.numGlyphs));
    if (!usable.size) return null;
    const cps = [...usable.keys()];
    const tables = new Map();
    for (const t of ['glyf', 'loca', 'hhea', 'hmtx', 'maxp', 'cvt ', 'fpgm', 'prep', 'gasp']) if (font.tables.has(t)) tables.set(t, Buffer.from(font.tables.get(t)));
    const head = Buffer.from(font.tables.get('head'));
    head.writeUInt32BE(0x5f0f3cf5, 12); // the magic number some PDFs' copies lose
    tables.set('head', head);
    // The horizontal metrics must not claim more entries than there are glyphs.
    const hhea = tables.get('hhea');
    const hmtx = tables.get('hmtx');
    const metrics = u16(hhea, 34);
    if (!metrics || metrics > font.numGlyphs || hmtx.length < metrics * 4) return null;
    tables.set('cmap', buildCmap(usable));
    const style = `${weight >= 600 ? 'Bold' : 'Regular'}${italic ? ' Italic' : ''}`.replace('Regular Italic', 'Italic');
    tables.set('name', buildName(family, style));
    tables.set('OS/2', buildOs2(font, { weight, italic, bold: weight >= 600, first: Math.min(...cps), last: Math.max(...cps) }));
    tables.set('post', buildPost(font, italicAngle));

    return assembleSfnt(tables);
  } catch {
    return null;
  }
}

// A TrueType file from its tables (Map tag → Buffer): the directory, each table padded and
// checksummed, and the head table's checkSumAdjustment set.
export function assembleSfnt(input) {
  const tables = new Map(input);
  if (tables.has('head')) {
    const head = Buffer.from(tables.get('head'));
    head.writeUInt32BE(0, 8); // checkSumAdjustment: counted as 0, set below
    tables.set('head', head);
  }
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const dir = Buffer.alloc(12 + n * 16);
  dir.writeUInt32BE(0x00010000, 0);
  dir.writeUInt16BE(n, 4);
  dir.writeUInt16BE(pow * 16, 6);
  dir.writeUInt16BE(Math.log2(pow), 8);
  dir.writeUInt16BE(n * 16 - pow * 16, 10);
  let offset = dir.length;
  const bodies = [];
  tags.forEach((t, i) => {
    const data = tables.get(t);
    const r = 12 + i * 16;
    dir.write(t, r, 'latin1');
    dir.writeUInt32BE(checksum(data), r + 4);
    dir.writeUInt32BE(offset, r + 8);
    dir.writeUInt32BE(data.length, r + 12);
    const padded = pad4(data);
    bodies.push(padded);
    offset += padded.length;
  });
  const out = Buffer.concat([dir, ...bodies]);
  if (tables.has('head')) {
    const at = dir.readUInt32BE(12 + tags.indexOf('head') * 16 + 8);
    out.writeUInt32BE((0xb1b0afba - checksum(out)) >>> 0, at + 8);
  }
  return out;
}

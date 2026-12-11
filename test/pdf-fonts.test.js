// PDF Studio (0.88): a document's own fonts and design. Its fonts are named as people know them,
// what an embedded (cut-down) font can still write is known from the font itself, changed lines
// and new text are written in the document's font when it has every character (and in the closest
// standard face when it does not), the page's picture carries the font rebuilt for the browser,
// and the editor gets the page's text styles and colours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { PdfWriter, name, ref, FONTS } from '../server/pdf/writer.js';
import { readPdf } from '../server/pdf/reader.js';
import { renderPage, fontNames, encodeIn } from '../server/pdf/render.js';
import { readSfnt, webFont, assembleSfnt } from '../server/pdf/sfnt.js';
import { buildPdf } from '../server/pdf/build.js';
import { cleanEdits, boxLines } from '../server/pdf/edits.js';
import { pageStyles, pageColors, missingIn, fontCss } from '../shared/pdf-design.js';
import { openDb } from '../server/db.js';
import { createApi } from '../server/api.js';

const DM_SANS = fs.readFileSync(new URL('../public/fonts/DMSans-Regular.ttf', import.meta.url));
const full = readSfnt(DM_SANS);
const unicode = full.cmaps.get('3,1');
const gidOf = (ch) => unicode.get(ch.codePointAt(0)) || 0;
const advance = (g) => {
  const n = full.tables.get('hhea').readUInt16BE(34);
  return full.tables.get('hmtx').readUInt16BE(Math.min(g, n - 1) * 4);
};

// The font cut down the way PDF writers do it: every glyph but those of `keep` loses its outline
// (the glyph count, the maps and the metrics stay as they were).
function subsetOf(keep) {
  const gids = new Set([0, ...[...keep].map(gidOf)]);
  const head = Buffer.from(full.tables.get('head'));
  head.writeInt16BE(1, 50); // long offsets
  const glyf = full.tables.get('glyf');
  const parts = [];
  const loca = Buffer.alloc((full.numGlyphs + 1) * 4);
  let at = 0;
  for (let g = 0; g < full.numGlyphs; g++) {
    loca.writeUInt32BE(at, g * 4);
    if (gids.has(g)) {
      const data = glyf.subarray(full.loca[g], full.loca[g + 1]);
      const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
      parts.push(padded);
      at += padded.length;
    }
  }
  loca.writeUInt32BE(at, full.numGlyphs * 4);
  const tables = new Map(full.tables);
  tables.set('head', head);
  tables.set('loca', loca);
  tables.set('glyf', Buffer.concat(parts));
  return assembleSfnt(tables);
}

const USED = 'Hello Docs';
// A page in DM Sans, embedded cut down to the letters of "Hello Docs": as a simple TrueType font
// (one byte a letter) or as a Type0 font (two bytes, the glyph numbers, with a ToUnicode map).
function fontPdf({ type0 = false, subsetName = true, ranges = 0, extra = '' } = {}) {
  const w = new PdfWriter();
  const prog = subsetOf(USED + extra);
  const file = w.stream({ Length1: prog.length }, prog);
  const base = `${subsetName ? 'ABCDEF+' : ''}DMSans-Regular`;
  const fd = w.add({ Type: name('FontDescriptor'), FontName: name(base), Flags: 32, FontBBox: [-100, -300, 1100, 1000], ItalicAngle: 0, Ascent: 992, Descent: -310, CapHeight: 700, StemV: 80, FontWeight: 400, FontFile2: ref(file) });
  const scale = (g) => Math.round((advance(g) * 1000) / full.unitsPerEm);
  let font;
  let show;
  if (!type0) {
    // Widths for every code, as many writers give them: only the font itself says what was cut.
    const widths = Array.from({ length: 95 }, (_, i) => scale(gidOf(String.fromCharCode(32 + i))));
    font = w.add({ Type: name('Font'), Subtype: name('TrueType'), BaseFont: name(base), FirstChar: 32, LastChar: 126, Widths: widths, Encoding: name('WinAnsiEncoding'), FontDescriptor: ref(fd) });
    show = `(${USED}) Tj`;
  } else {
    const used = [...new Set(USED + extra)];
    const hex4 = (n) => n.toString(16).padStart(4, '0');
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${used.length} beginbfchar ${used.map((c) => `<${hex4(gidOf(c))}> <${hex4(c.charCodeAt(0))}>`).join(' ')} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
    // ranges: that many more one-code ranges in the map (a large font's map), in blocks of 100.
    let more = '';
    for (let b = 0; b < ranges / 100; b++) more += ` 100 beginbfrange ${Array.from({ length: 100 }, (_, i) => { const c = 0x2000 + b * 100 + i; return `<${hex4(c)}> <${hex4(c)}> <${hex4(0x4e00 + b * 100 + i)}>`; }).join(' ')} endbfrange`;
    const toUni = w.stream({}, Buffer.from(cmap.replace(' endcmap', `${more} endcmap`), 'latin1'));
    const W = used.flatMap((c) => [gidOf(c), [scale(gidOf(c))]]);
    const cid = w.add({ Type: name('Font'), Subtype: name('CIDFontType2'), BaseFont: name(base), CIDSystemInfo: { Registry: Buffer.from('Adobe'), Ordering: Buffer.from('Identity'), Supplement: 0 }, FontDescriptor: ref(fd), DW: 1000, W, CIDToGIDMap: name('Identity') });
    font = w.add({ Type: name('Font'), Subtype: name('Type0'), BaseFont: name(base), Encoding: name('Identity-H'), DescendantFonts: [ref(cid)], ToUnicode: ref(toUni) });
    show = `<${[...USED].map((c) => hex4(gidOf(c))).join('')}> Tj`;
  }
  const content = `0.114 0.208 0.341 rg BT /F1 24 Tf 72 700 Td ${show} ET 0.659 0.855 0.863 rg 72 600 200 40 re f BT /F1 10 Tf 72 560 Td ${type0 ? `<${hex4(gidOf('H'))}${hex4(gidOf('e'))}>` : '(He)'} Tj ET`;
  w.addPage({ MediaBox: [0, 0, 612, 792], Resources: { Font: { F1: ref(font) } }, Contents: ref(w.stream({}, Buffer.from(content, 'latin1'))) });
  return w.toBuffer();
  function hex4(n) { return n.toString(16).padStart(4, '0'); }
}

// The text of every content stream of an exported page, joined.
const contentOf = (pdf) => pdf.toString('latin1').split('stream\n').slice(1).map((s) => {
  const raw = Buffer.from(s.split('\nendstream')[0], 'latin1');
  try { return inflateSync(raw).toString('latin1'); } catch { return raw.toString('latin1'); }
}).join('\n');

test('font names: the family and style people know, from PostScript names; nothing unsafe kept', () => {
  assert.deepEqual(fontNames('ABCDEF+Montserrat-SemiBoldItalic'), { family: 'Montserrat', style: 'Semi Bold Italic', name: 'Montserrat Semi Bold Italic', postscript: 'Montserrat-SemiBoldItalic' });
  assert.equal(fontNames('TimesNewRomanPS-BoldMT').name, 'Times New Roman Bold');
  assert.equal(fontNames('ArialMT').name, 'Arial');
  assert.equal(fontNames('Calibri,Bold').name, 'Calibri Bold');
  assert.equal(fontNames('HelveticaNeueLight').name, 'Helvetica Neue Light');
  assert.equal(fontNames('DMSans-Regular').name, 'DM Sans');
  assert.equal(fontNames('Whatever', 'Proxima Nova').family, 'Proxima Nova', 'the descriptor\'s FontFamily wins');
  const evil = fontNames('Evil\'"><script>-Bold');
  assert.doesNotMatch(evil.name, /[<>"']/);
  assert.equal(fontNames('').family, 'Unnamed font');
});

test('TrueType: the glyphs a cut-down font really has; rebuilt for a browser with a Unicode map', () => {
  const sub = readSfnt(subsetOf('Hi'));
  assert.ok(sub.hasOutline(gidOf('H')) && sub.hasOutline(gidOf('i')));
  assert.equal(sub.hasOutline(gidOf('Z')), false, 'a glyph cut out has no outline');
  assert.equal(readSfnt(Buffer.from('not a font at all')), null);
  assert.equal(readSfnt(Buffer.alloc(0)), null);
  // A damaged directory is refused, not thrown.
  const broken = Buffer.from(DM_SANS.subarray(0, 64));
  assert.doesNotThrow(() => readSfnt(broken));

  const web = webFont(full, new Map([[0x48, gidOf('H')], [0x1f600, gidOf('i')]]), { family: 'DM Sans', weight: 700, italic: true });
  const back = readSfnt(web);
  assert.equal(back.cmaps.get('3,1').get(0x48), gidOf('H'));
  assert.equal(back.cmaps.get('3,10').get(0x1f600), gidOf('i'), 'beyond U+FFFF in format 12');
  for (const t of ['name', 'OS/2', 'post', 'glyf', 'loca', 'hmtx']) assert.ok(back.tables.has(t), t);
  assert.equal(back.tables.get('OS/2').readUInt16BE(4), 700);
  assert.ok(back.tables.get('name').includes(Buffer.from('DM Sans', 'utf16le').swap16()), 'named DM Sans');
  // The whole file sums to the magic number, as fonts must.
  let sum = 0;
  const p = Buffer.concat([web, Buffer.alloc((4 - (web.length % 4)) % 4)]);
  for (let i = 0; i < p.length; i += 4) sum = (sum + p.readUInt32BE(i)) >>> 0;
  assert.equal(sum, 0xb1b0afba);
  assert.equal(webFont(full, new Map()), null, 'nothing to show: no font');
});

for (const type0 of [false, true]) {
  test(`a page in an embedded font (${type0 ? 'Type0' : 'TrueType'}): named, what it can write, styles, colours, its picture`, () => {
    const doc = readPdf(fontPdf({ type0 }));
    const page = renderPage(doc, 0);
    const run = page.runs.find((r) => r.text === USED);
    assert.equal(run.font, 'F1');
    const f = page.fonts.F1;
    assert.equal(f.name, 'DM Sans');
    assert.equal(f.embedded, true);
    assert.equal(f.subset, true);
    assert.equal(f.usable, true);
    assert.equal(f.web, true);
    // Exactly the letters left in the font (the space too, for the simple font: its glyph is in).
    for (const ch of 'HeloDcs') assert.ok(f.chars.includes(ch), ch);
    for (const ch of 'ZxT2') assert.ok(!f.chars.includes(ch), `${ch} was cut out`);
    // The page's picture carries the font, and its text asks for it by name.
    assert.match(page.svg, /<style>@font-face\{font-family:'pdf0';src:url\(data:font\/ttf;base64,[A-Za-z0-9+/=]+\) format\('truetype'\);font-weight:400;font-style:normal\}<\/style>/);
    assert.match(page.svg, /font-family="'pdf0', 'DM Sans', sans-serif"/);
    assert.doesNotMatch(page.svg, /<script|\son\w+=|href=/i);
    // Its fills, for the colours.
    assert.deepEqual(page.fills.map((x) => x.color), ['#a8dadc']);
    // Writing again: what it has is encoded, what it lacks is said.
    assert.equal(page.fontOf('F1'), null, 'a page kept for showing holds no font (nor the file it is in)');
    assert.equal(Object.getOwnPropertyDescriptor(page, 'fonts').get, undefined, 'its fonts are plain data');
    const kept = renderPage(doc, 0, { keepFonts: true });
    const ok = encodeIn(kept.fontOf('F1'), 'Hello Docs');
    assert.deepEqual(ok.missing, []);
    assert.ok(ok.width > 0);
    assert.deepEqual(encodeIn(kept.fontOf('F1'), 'Hello Zed').missing, ['Z', 'd']);
    assert.equal(kept.fontOf('F9'), null);
  });
}

test('export: a changed line and new text are written in the document\'s font; a missing letter falls back', () => {
  for (const type0 of [false, true]) {
    const doc = readPdf(fontPdf({ type0 }));
    const before = renderPage(doc, 0);
    const line = before.runs.find((r) => r.text === USED);
    const edits = cleanEdits([
      { type: 'replace', run: line.id, text: 'Docs Hello', size: 24, family: 'sans', color: '#1d3557', font: 'F1' },
      { type: 'text', x: 72, y: 300, text: 'Deco Hello', size: 18, family: 'sans', color: '#e63946', font: 'F1' },
      { type: 'text', x: 72, y: 400, text: 'Zebra', size: 18, family: 'serif', color: '#111111', font: 'F1' },
      { type: 'text', x: 72, y: 450, text: 'Plain', size: 12, family: 'sans', color: '#111111' },
    ]);
    const out = buildPdf([{ doc, index: 0, rotate: 0, edits }], {}, {});
    const pdf = Buffer.isBuffer(out) ? out : out.buffer;
    const after = renderPage(readPdf(pdf), 0);
    const by = Object.fromEntries(after.runs.map((r) => [r.text, r]));
    assert.equal(by['Docs Hello'].font, 'F1', 'the changed line keeps the document font');
    assert.equal(by['Deco Hello'].font, 'F1', 'new text in the document font');
    assert.match(by.Zebra.font, /^CoreF/, 'Z, b, r and a are not in the font: the standard face');
    assert.match(by.Plain.font, /^CoreF/);
    assert.equal(by['Docs Hello'].size, 24);
    const content = contentOf(pdf);
    assert.match(content, /BT \/F1 24 Tf 0 0 Td \[<[0-9a-f]+>/, 'drawn through the page\'s own font');
    assert.equal(by.He.font, 'F1', 'the rest of the page as it was');
    // Marked, so the export does not warn about characters the document's font did write.
    assert.equal(edits[0].ownFont, true);
    assert.equal(edits[1].ownFont, true);
    assert.equal(edits[2].ownFont, undefined);
    assert.deepEqual(encodeIn(renderPage(doc, 0, { keepFonts: true }).fontOf('F1'), 'Zebra').missing, ['Z', 'b', 'r', 'a']);
  }
});

test('a font name that is not one of the page\'s, or not a plain name, is ignored (the standard face)', () => {
  const [a, b] = cleanEdits([
    { type: 'text', x: 1, y: 1, text: 'x', font: 'F1 /Evil' },
    { type: 'replace', run: 0, text: 'x', font: 'TT2' },
  ]);
  assert.equal(a.font, null);
  assert.equal(b.font, 'TT2');
  const doc = readPdf(fontPdf());
  const out = buildPdf([{ doc, index: 0, rotate: 0, edits: cleanEdits([{ type: 'text', x: 72, y: 300, text: 'Hello', size: 12, font: 'F7' }]) }], {}, {});
  const after = renderPage(readPdf(Buffer.isBuffer(out) ? out : out.buffer), 0);
  assert.match(after.runs.find((r) => r.text === 'Hello' && r.y < 500).font, /^CoreF/);
});

test('a standard font that is not embedded can write what its encoding has; a font not cut down too', () => {
  const doc = readPdf(fontPdf({ subsetName: false }));
  const f = renderPage(doc, 0).fonts.F1;
  // Not marked as a subset, but the program has only some glyphs: the program still decides.
  assert.equal(f.subset, false);
  assert.ok(!f.chars.includes('Z'));
});

test('design: the page\'s text styles, most used first; its colours; missing characters; CSS', () => {
  const fonts = { F1: { name: 'DM Sans', usable: true, family: 'sans' }, F2: { name: 'Odd', usable: false, family: 'serif' } };
  const runs = [
    { text: 'Body text that is long', size: 10, color: [0, 0, 0], font: 'F1', family: 'sans' },
    { text: 'More body text', size: 10.1, color: [0, 0, 0], font: 'F1', family: 'sans' },
    { text: 'Title', size: 24, color: [0.9, 0.2, 0.27], font: 'F2', family: 'serif', bold: true },
    { text: 'Locked', size: 9, color: [0, 0, 1], font: 'F1', family: 'sans', editable: false },
    { text: '   ', size: 9, color: [0, 1, 0], font: 'F1' },
  ];
  const st = pageStyles(runs, fonts);
  assert.equal(st.length, 2);
  assert.deepEqual(st[0], { font: 'F1', name: 'DM Sans', size: 10, color: '#000000', family: 'sans', bold: false, italic: false, usable: true, sample: 'Body text that is long', count: 36 });
  assert.equal(st[1].usable, false);
  assert.equal(st[1].name, 'Odd');
  assert.deepEqual(pageColors(runs, [{ color: '#ffffff' }, { color: '#a8dadc' }, { color: '#000000' }, { color: 'red' }]), ['#000000', '#0000ff', '#e63345', '#a8dadc']);
  assert.deepEqual(missingIn('Helo', 'Hello world!'), ['w', 'r', 'd', '!']);
  assert.deepEqual(missingIn("Don't", 'Don’t'), [], 'a curly apostrophe written as the straight one');
  assert.deepEqual(missingIn('', '  \n '), []);
  assert.equal(fontCss({ familyName: 'DM Sans', family: 'sans' }, 'ps-doc-1'), '"ps-doc-1", "DM Sans", Helvetica, Arial, sans-serif');
  assert.equal(fontCss({ familyName: 'Bad"; }', family: 'serif' }), '"Times New Roman", Times, serif');
});

// ---------- The API ----------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-pdf-fonts-'));
const db = openDb(path.join(dir, 'db.json'));
const handle = createApi(db);
let cookie = '';
const call = async (method, url, body = {}) => {
  const res = await handle({ method, headers: { cookie }, socket: { remoteAddress: '10.0.0.7' } }, new URL(url, 'http://localhost'), body);
  if (res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'].split(';')[0];
  return res;
};
await call('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'Correct-Horse-42' });

test('API: the page\'s fonts, styles and colours; its fonts for the browser; the picture may use them', async () => {
  const up = (await call('POST', '/api/tools/pdf/sources', { file: { name: 'brand.pdf', data: fontPdf({ type0: true }).toString('base64') } })).data;
  const t = (await call('GET', `/api/tools/pdf/sources/${up.id}/pages/0/text`)).data;
  assert.equal(t.runs.find((r) => r.text === USED).font, 'F1');
  assert.equal(t.fonts.F1.name, 'DM Sans');
  assert.equal(t.fonts.F1.usable, true);
  assert.equal(typeof t.fonts.F1.chars, 'string');
  assert.equal(t.styles[0].font, 'F1');
  assert.equal(t.styles[0].size, 24);
  assert.deepEqual(t.colors, ['#1d3557', '#a8dadc']);
  const font = await call('GET', `/api/tools/pdf/sources/${up.id}/pages/0/fonts/F1`);
  assert.equal(font.headers['Content-Type'], 'font/ttf');
  assert.ok(readSfnt(font.data).cmaps.get('3,1').get('H'.codePointAt(0)) > 0);
  await assert.rejects(call('GET', `/api/tools/pdf/sources/${up.id}/pages/0/fonts/F9`), (err) => err.status === 404);
  await assert.rejects(call('GET', `/api/tools/pdf/sources/${up.id}/pages/0/fonts/..%2Fx`), (err) => err.status === 404);
  const svg = await call('GET', `/api/tools/pdf/sources/${up.id}/pages/0/svg`);
  assert.match(svg.headers['Content-Security-Policy'], /font-src data:/);
  assert.match(svg.headers['Content-Security-Policy'], /default-src 'none'/);
  // Exported with a changed line in the document's font.
  const res = await call('POST', '/api/tools/pdf/export', { pages: [{ source: up.id, page: 0, edits: [{ type: 'replace', run: t.runs[0].id, text: 'Hello Docs Docs', size: 24, family: 'sans', font: 'F1' }] }], fileName: 'Brand' });
  const pdf = res.data;
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(renderPage(readPdf(pdf), 0).runs.find((r) => r.text === 'Hello Docs Docs').font, 'F1');
});

test('API: no "?" warning for characters the document\'s own font or a bundled one wrote; still one for those no font has', async () => {
  const up = (await call('POST', '/api/tools/pdf/sources', { file: { name: 'arrows.pdf', data: fontPdf({ type0: true, extra: 'ő→ł' }).toString('base64') } })).data;
  const t = (await call('GET', `/api/tools/pdf/sources/${up.id}/pages/0/text`)).data;
  const line = t.runs.find((r) => r.text === USED);
  const own = await call('POST', '/api/tools/pdf/export', { pages: [{ source: up.id, page: 0, edits: [{ type: 'replace', run: line.id, text: 'Hello → Docs ł', size: 24, family: 'sans', font: 'F1' }] }], fileName: 'Arrows' });
  assert.equal(own.headers['X-Core-Warning'], undefined, 'written in DM Sans, which has → and ł');
  assert.equal(renderPage(readPdf(own.data), 0).runs.find((r) => r.text.includes('Docs')).font, 'F1');
  // Z is not in the font: the standard face, and a bundled font for the ł it lacks (0.89; it was "?").
  const std = await call('POST', '/api/tools/pdf/export', { pages: [{ source: up.id, page: 0, edits: [{ type: 'replace', run: line.id, text: 'Zoë ł Привет 中', size: 24, family: 'sans', font: 'F1' }] }], fileName: 'Arrows' });
  const warning = decodeURIComponent(std.headers['X-Core-Warning']);
  assert.match(warning, /中/, 'no font CORE has writes Chinese');
  assert.doesNotMatch(warning, /ł|П/);
  const text = renderPage(readPdf(std.data), 0).runs.map((r) => r.text).join('');
  assert.match(text, /ł/);
  assert.match(text, /Привет/);
});

test('done', () => {
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a page that cannot be drawn has no fonts to write in, and says so without throwing', () => {
  const doc = readPdf(fontPdf());
  const r = renderPage(doc, 7);
  assert.match(r.error, /no page 8/);
  assert.deepEqual(r.fonts, {});
  assert.deepEqual(r.fills, []);
  assert.equal(r.fontOf('F1'), null);
});

test('a text box the document font cannot write is wrapped as the standard face writes it', () => {
  const doc = readPdf(fs.readFileSync(new URL('../scripts/fixtures/Booking letter Lancaster Events.pdf', import.meta.url)));
  const text = 'Zigzag fizz jazz quizzes zip by Zed and Zoe';
  const out = buildPdf([{ doc, index: 0, rotate: 0, edits: cleanEdits([{ type: 'text', x: 60, y: 700, w: 60, text, size: 12, family: 'sans', font: 'F5' }]) }], {}, {});
  const drawn = renderPage(readPdf(Buffer.isBuffer(out) ? out : out.buffer), 0).runs.filter((r) => r.y < 842 - 690 && r.y > 842 - 790).map((r) => r.text);
  assert.deepEqual(drawn, boxLines(text, FONTS.regular, 12, 60));
});

test('a font whose character map would take minutes to walk is read in a moment', () => {
  // 4,000 segments, each covering U+0000 to U+FFFE.
  const segs = 4000;
  const f4 = Buffer.alloc(16 + segs * 8);
  f4.writeUInt16BE(4, 0);
  f4.writeUInt16BE(Math.min(65535, f4.length), 2);
  f4.writeUInt16BE(segs * 2, 6);
  for (let i = 0; i < segs; i++) {
    f4.writeUInt16BE(0xfffe, 14 + i * 2);
    f4.writeUInt16BE(0, 16 + segs * 2 + i * 2);
    f4.writeUInt16BE(1, 16 + segs * 4 + i * 2);
  }
  const head = Buffer.alloc(12);
  head.writeUInt16BE(0, 0);
  head.writeUInt16BE(1, 2);
  head.writeUInt16BE(3, 4);
  head.writeUInt16BE(1, 6);
  head.writeUInt32BE(12, 8);
  const tables = new Map(full.tables);
  tables.set('cmap', Buffer.concat([head, f4]));
  const t = Date.now();
  const font = readSfnt(assembleSfnt(tables));
  assert.ok(font, 'still read');
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});

test('a font with a very large Unicode map is read in a moment', () => {
  const doc = readPdf(fontPdf({ type0: true, ranges: 30000 }));
  const t = Date.now();
  const f = renderPage(doc, 0).fonts.F1;
  assert.ok(Date.now() - t < 700, `${Date.now() - t} ms`);
  assert.ok(f.usable);
  assert.ok(f.chars.includes('H'));
});

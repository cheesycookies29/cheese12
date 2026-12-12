// PDF Studio (0.64): uploaded documents turned into the block model the PDF layout draws. Each kind
// of file is built here, in the test, as small as it can be, and the blocks it gives are checked;
// then the safety limits (zip bombs, unsafe names, entities, passwords) and damaged files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deflateRawSync, inflateSync } from 'node:zlib';
import { toBlocks as convert, readZip, parseXml, KINDS } from '../server/pdf/office.js';
import { zipFiles } from '../server/zip.js';
import { docToPdf, layoutNotes } from '../server/pdf/layout.js';
import { readPdf } from '../server/pdf/reader.js';
import { renderPage } from '../server/pdf/render.js';
import { PdfWriter, Content } from '../server/pdf/writer.js';
import { bundledFace } from '../server/pdf/fonts.js';
import { extractText } from '../server/documents-text.js';

// The exact shapes the layout engine expects: only these keys, each of the right kind.
// 0.89: a file with its own look (own: true) also gives spacing, indents and shading.
const LOOK = ['own', 'left', 'right', 'first', 'before', 'after', 'line', 'bg', 'size'];
const KEYS = {
  heading: ['type', 'level', 'runs', 'align', ...LOOK], paragraph: ['type', 'runs', 'align', 'indent', ...LOOK], list: ['type', 'ordered', 'start', 'items'],
  table: ['type', 'rows', 'widths', 'own', 'borders', 'widthsPt', 'align'], slide: ['type', 'number', 'width', 'height', 'bg', 'bgGrad', 'bgImage', 'shapes'], image: ['type', 'data', 'mime', 'width', 'height', 'alt', 'align'], code: ['type', 'text'], rule: ['type'], pagebreak: ['type'],
};
function checkRuns(runs, where) {
  assert.ok(Array.isArray(runs), where);
  for (const run of runs) {
    for (const [k, v] of Object.entries(run)) {
      assert.ok(['text', 'bold', 'italic', 'underline', 'mono', 'size', 'link', 'color', 'font', 'strike', 'bg', 'script', 'caps', 'field'].includes(k), `${where}: run key ${k}`);
      if (['bold', 'italic', 'underline', 'mono', 'strike', 'caps'].includes(k)) assert.equal(v, true, `${where}: ${k}`);
      if (k === 'font') assert.match(v, /^[\p{L}\p{N} ._+-]{1,64}$/u, `${where}: font`);
      if (k === 'script') assert.ok(['sup', 'sub'].includes(v));
    }
    assert.equal(typeof run.text, 'string');
    assert.ok(run.text.length > 0, `${where}: empty run`);
    if ('size' in run) assert.ok(run.size > 0);
    if ('link' in run) assert.match(run.link, /^(https?:|mailto:)/);
    if ('color' in run) assert.ok(run.color.length === 3 && run.color.every((c) => c >= 0 && c <= 1));
  }
}
function validate(res) {
  assert.deepEqual(Object.keys(res).filter((k) => !['page', 'header', 'footer', 'fonts'].includes(k)).sort(), ['blocks', 'landscape', 'title', 'warnings']);
  assert.equal(typeof res.landscape, 'boolean');
  assert.ok(res.title === null || typeof res.title === 'string');
  res.blocks.forEach((b, i) => {
    const where = `block ${i} (${b.type})`;
    assert.ok(KEYS[b.type], where);
    for (const [k, v] of Object.entries(b)) {
      assert.ok(KEYS[b.type].includes(k), `${where}: key ${k}`);
      assert.notEqual(v, undefined, `${where}: ${k} is undefined`);
    }
    if (b.type === 'heading') assert.ok([1, 2, 3, 4].includes(b.level));
    if (b.runs) checkRuns(b.runs, where);
    if (b.type === 'paragraph' && 'align' in b) assert.ok(['left', 'center', 'right', 'justify'].includes(b.align));
    if (b.type === 'paragraph' && 'indent' in b) assert.ok(b.indent >= 0 && b.indent <= 6);
    if (b.type === 'list') b.items.forEach((it) => {
      assert.deepEqual(Object.keys(it).sort(), ['level', 'runs']);
      assert.ok(it.level >= 0 && it.level <= 4);
      checkRuns(it.runs, where);
    });
    if (b.type === 'slide') checkSlide(b, where);
    if (b.type === 'table') checkTable(b, where);
    if (b.type === 'image') assert.ok(Buffer.isBuffer(b.data) && ['image/jpeg', 'image/png'].includes(b.mime));
  });
  // No empty paragraph or page break at either end, and never two empty paragraphs in a row (a
  // file with its own look keeps its blank lines, except at the end).
  const empty = (b) => b && b.type === 'paragraph' && !b.runs.length && !b.own;
  if (res.blocks.length) {
    for (const b of [res.blocks[0], res.blocks[res.blocks.length - 1]]) assert.ok(!empty(b) && b.type !== 'pagebreak');
    const last = res.blocks[res.blocks.length - 1];
    assert.ok(!(last.type === 'paragraph' && !last.runs.length));
  }
  res.blocks.forEach((b, i) => assert.ok(!(empty(b) && empty(res.blocks[i + 1]))));
  return res;
}
const isRgb = (c) => Array.isArray(c) && c.length === 3 && c.every((v) => v >= 0 && v <= 1);
// 0.89: a slide, drawn as it looks: shapes, text boxes, pictures and tables where the slide puts them.
function checkSlide(b, where) {
  assert.ok(b.width >= 72 && b.height >= 72, `${where}: size`);
  if ('bg' in b) assert.ok(isRgb(b.bg));
  b.shapes.forEach((s, i) => {
    const at = `${where} shape ${i} (${s.kind})`;
    assert.ok(['shape', 'picture', 'table'].includes(s.kind), at);
    for (const k of ['x', 'y', 'w', 'h']) assert.ok(Number.isFinite(s[k]), `${at}: ${k}`);
    for (const k of Object.keys(s)) {
      assert.ok(['kind', 'x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'geom', 'adj', 'paths', 'fill', 'fillAlpha', 'fillGrad', 'line', 'lineWidth', 'text', 'textBox', 'data', 'crop', 'alt', 'table'].includes(k), `${at}: key ${k}`);
    }
    if (s.fill) assert.ok(isRgb(s.fill));
    if (s.line) assert.ok(isRgb(s.line) && s.lineWidth > 0);
    if (s.kind === 'picture') assert.ok(Buffer.isBuffer(s.data));
    if (s.kind === 'table') checkTable(s.table, at);
    if (s.text) {
      assert.ok(s.text.inset.length === 4 && ['t', 'ctr', 'b'].includes(s.text.anchor), at);
      s.text.paras.forEach((p) => {
        checkRuns(p.runs, at);
        assert.ok(p.size > 0);
        if (p.bullet) checkRuns(p.bullet.runs, `${at} bullet`);
      });
    }
  });
}
function checkTable(b, where) {
  if (b.type === 'table') b.rows.forEach((row) => {
      for (const k of Object.keys(row)) assert.ok(['header', 'cells', 'height'].includes(k), `${where}: row key ${k}`);
      if ('header' in row) assert.equal(row.header, true);
      row.cells.forEach((c) => {
        for (const k of Object.keys(c)) assert.ok(['runs', 'colspan', 'align', 'bg'].includes(k), `${where}: cell key ${k}`);
        if ('colspan' in c) assert.ok(c.colspan > 1);
        if ('align' in c) assert.ok(['left', 'center', 'right'].includes(c.align));
        checkRuns(c.runs, where);
      });
    });
}
const toBlocks = (...args) => validate(convert(...args));
// Blocks without the look a file gives them (0.89: spacing, indents, fonts, and run sizes equal to
// `size`), for tests about what the document holds.
function bare(v, size) {
  if (Array.isArray(v)) return v.map((x) => bare(x, size));
  if (!v || typeof v !== 'object' || Buffer.isBuffer(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (['own', 'left', 'right', 'first', 'before', 'after', 'line', 'bg', 'borders', 'widthsPt', 'font'].includes(k)) continue;
    if (k === 'size' && (!('text' in v) || x === size)) continue;
    out[k] = bare(x, size);
  }
  return out;
}

// A ZIP of [name, contents, { stored, flags, size }] entries. server/zip.js (zipFiles) flattens
// folders into the names (it makes downloads), so Office packages, which need folders, are built here.
function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, contents, { stored = false, flags = 0, size } = {}] of entries) {
    const raw = Buffer.isBuffer(contents) ? contents : Buffer.from(contents, 'utf8');
    const data = stored ? raw : deflateRawSync(raw);
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags | 0x0800, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(size ?? raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(flags | 0x0800, 8);
    head.writeUInt16LE(stored ? 0 : 8, 10);
    head.writeUInt32LE(data.length, 20);
    head.writeUInt32LE(size ?? raw.length, 24);
    head.writeUInt16LE(n.length, 28);
    head.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(head, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// Enough of a PNG and a JPEG for their signatures; an EMF is anything else.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 2)]);
const EMF = Buffer.concat([Buffer.from([0x01, 0x00, 0x00, 0x00]), Buffer.alloc(24, 3)]);

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const rels = (list) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, ext]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
const core = (title) => `<?xml version="1.0"?><cp:coreProperties xmlns:cp="x" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></cp:coreProperties>`;
const p = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const r = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const drawing = (id, cx, cy, descr) => `<w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Picture 1" descr="${descr}"/><a:graphic><a:graphicData><pic:pic xmlns:pic="p"><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

function docx(body, { styles = '', numbering = '', extraRels = [], files = [] } = {}) {
  return zip([
    ['[Content_Types].xml', '<Types/>'],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'word/document.xml']])],
    ['docProps/core.xml', core('Quarterly report')],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`],
    ['word/_rels/document.xml.rels', rels([['rIdS', 'styles', 'styles.xml'], ['rIdN', 'numbering', 'numbering.xml'], ...extraRels])],
    ['word/styles.xml', `<w:styles ${W}>${styles}</w:styles>`],
    ['word/numbering.xml', `<w:numbering ${W}>${numbering}</w:numbering>`],
    ...files,
  ]);
}

test('KINDS maps every supported extension', () => {
  assert.deepEqual(Object.keys(KINDS).sort(), ['csv', 'doc', 'docx', 'dot', 'htm', 'html', 'markdown', 'md', 'msg', 'odp', 'ods', 'odt', 'pot', 'pps', 'ppt', 'pptx', 'rtf', 'txt', 'xls', 'xlsx', 'xlt']);
  assert.equal(KINDS.markdown, 'md');
  assert.equal(KINDS.htm, 'html');
});

test('docx: headings, runs, links, lists, tables, pictures, page breaks, landscape', () => {
  const styles = `
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
    <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/></w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="Kop2"><w:name w:val="heading 2"/></w:style>
    <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
    <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:rPr><w:i/></w:rPr></w:style>
    <w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>`;
  const numbering = `
    <w:abstractNum w:abstractNumId="10"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="lowerLetter"/></w:lvl></w:abstractNum>
    <w:abstractNum w:abstractNumId="20"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
    <w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>`;
  const list = (id, lvl, text) => p(r(text), `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${id}"/></w:numPr>`);
  const body = [
    p(''),
    p(r('Big title'), '<w:pStyle w:val="Title"/>'),
    p(r('Introduction'), '<w:pStyle w:val="Heading1"/>'),
    p(r('Details'), '<w:pStyle w:val="Kop2"/>'),
    p([
      r('Plain '), r('bold', '<w:b/>'), r(' '), r('it', '<w:i/><w:u w:val="single"/>'), r(' '),
      r('big', '<w:sz w:val="28"/>'), r(' '), r('red', '<w:color w:val="FF0000"/>'), r(' '), r('black', '<w:color w:val="000000"/>'),
      r(' '), r('code', '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>'), r(' '), r('strong', '<w:rStyle w:val="Strong"/>'),
      '<w:r><w:tab/><w:t>tabbed</w:t><w:br/><w:t>next line</w:t></w:r>',
      '<w:del><w:r><w:delText>gone</w:delText></w:r></w:del>', '<w:ins><w:r><w:t> added</w:t></w:r></w:ins>',
      r(' hidden', '<w:vanish/>'),
    ].join(''), '<w:jc w:val="center"/>'),
    p(`<w:hyperlink r:id="rIdL">${r('a link')}</w:hyperlink>${r(' and ')}<w:hyperlink r:id="rIdJ">${r('no link')}</w:hyperlink>`),
    p('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> HYPERLINK "https://field.example" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>field link</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'),
    p('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>7</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'),
    p(r('Quoted'), '<w:pStyle w:val="Quote"/><w:jc w:val="both"/>'),
    p(''), p(''), p(''),
    list(1, 0, 'First'), list(1, 1, 'First a'), list(2, 0, 'Bullet under numbers?'), list(1, 0, 'Second'),
    list(2, 0, 'Bullet one'), list(2, 0, 'Bullet two'),
    p(`${r('Before break')}<w:r><w:br w:type="page"/></w:r>${r('After break')}`),
    `<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="3000"/><w:gridCol w:w="1000"/></w:tblGrid>
      <w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc>${p(r('Name'))}</w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${p(r('Value'))}</w:tc></w:tr>
      <w:tr><w:tc>${p(r('Line 1'))}${p(r('Line 2'))}</w:tc><w:tc>${p(r('42'), '<w:jc w:val="right"/>')}</w:tc><w:tc>${p(drawing('rIdP', 914400, 457200, 'In a cell'))}</w:tc></w:tr></w:tbl>`,
    p(drawing('rIdP', 914400, 457200, 'A logo') + drawing('rIdE', 100, 100, 'Old')),
    p(drawing('rIdE', 100, 100, 'Old 2')),
    p(''),
    '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/></w:sectPr>',
  ].join('');
  const buf = docx(body, {
    styles,
    numbering,
    extraRels: [['rIdL', 'hyperlink', 'https://example.com/a?b=1&amp;c=2', true], ['rIdJ', 'hyperlink', 'javascript:alert(1)', true], ['rIdP', 'image', 'media/image1.png'], ['rIdE', 'image', 'media/image2.emf']],
    files: [['word/media/image1.png', PNG, { stored: true }], ['word/media/image2.emf', EMF]],
  });
  const res = toBlocks(buf, 'docx', { fileName: 'report.docx' });
  assert.equal(res.title, 'Quarterly report');
  assert.equal(res.landscape, true);
  // 0.89: the page as the document sets it (A4 landscape, Word's default margins when none are given).
  assert.deepEqual(res.page, { width: 841.9, height: 595.3, margins: { top: 72, right: 72, bottom: 72, left: 72 }, header: 36, footer: 36 });
  // Empty paragraphs are the document's spacing and are kept (none at the end); the rest is checked
  // without them, and without the look (fonts, sizes, spacing) the file gives, tested below.
  assert.equal(res.blocks.filter((x) => x.type === 'paragraph' && !x.runs.length).length, 4);
  const b = bare(res.blocks.filter((x) => !(x.type === 'paragraph' && !x.runs.length)), 10);
  assert.ok(res.blocks.every((x) => !x.runs || x.runs.every((run) => run.font === 'Times New Roman' || run.mono)), 'no document defaults: Times New Roman, as Word');
  assert.deepEqual(b[0], { type: 'heading', level: 1, runs: [{ text: 'Big title' }] });
  assert.deepEqual(b[1], { type: 'heading', level: 1, runs: [{ text: 'Introduction', bold: true }] }, 'a heading keeps its style: bold here');
  assert.deepEqual(b[2], { type: 'heading', level: 2, runs: [{ text: 'Details' }] }, 'a style named "heading 2" with another id');
  assert.deepEqual(b[3], {
    type: 'paragraph',
    runs: [
      { text: 'Plain ' }, { text: 'bold', bold: true }, { text: ' ' }, { text: 'it', italic: true, underline: true }, { text: ' ' },
      { text: 'big', size: 14 }, { text: ' ' }, { text: 'red', color: [1, 0, 0] }, { text: ' black ' }, { text: 'code', mono: true },
      { text: ' ' }, { text: 'strong', bold: true }, { text: '    tabbed\nnext line added' },
    ],
    align: 'center',
  });
  assert.equal(res.blocks.find((x) => x.runs?.[0]?.text === 'Plain ').runs.find((x) => x.text === 'code').font, 'Courier New');
  assert.deepEqual(b[4].runs, [{ text: 'a link', link: 'https://example.com/a?b=1&c=2' }, { text: ' and no link' }]);
  assert.deepEqual(b[5].runs, [{ text: 'field link', link: 'https://field.example' }]);
  assert.deepEqual(b[6].runs, [{ text: '7', field: 'page' }], 'a page field: its number on each page, not its code');
  assert.deepEqual(b[7], { type: 'paragraph', runs: [{ text: 'Quoted', italic: true }], align: 'justify' });
  assert.deepEqual(b[8], {
    type: 'list', ordered: true,
    items: [{ runs: [{ text: 'First' }], level: 0 }, { runs: [{ text: 'First a' }], level: 1 }],
  });
  assert.deepEqual(b[9], { type: 'list', ordered: false, items: [{ runs: [{ text: 'Bullet under numbers?' }], level: 0 }] });
  assert.deepEqual(b[10].items.map((i) => i.runs[0].text), ['Second']);
  assert.deepEqual(b[11].items.map((i) => i.runs[0].text), ['Bullet one', 'Bullet two']);
  assert.deepEqual(b.slice(12, 15).map((x) => x.type), ['paragraph', 'pagebreak', 'paragraph']);
  assert.equal(b[14].runs[0].text, 'After break');
  const table = b[15];
  assert.equal(table.type, 'table');
  assert.deepEqual(table.widths, [2000, 3000, 1000]);
  assert.deepEqual(res.blocks.find((x) => x.type === 'table').widthsPt, [100, 150, 50]);
  assert.equal(res.blocks.find((x) => x.type === 'table').borders, false, 'no borders in the file: none drawn');
  assert.deepEqual(table.rows[0], { header: true, cells: [{ runs: [{ text: 'Name' }] }, { runs: [{ text: 'Value' }], colspan: 2 }] });
  assert.deepEqual(table.rows[1].cells[0], { runs: [{ text: 'Line 1\nLine 2' }] });
  assert.deepEqual(table.rows[1].cells[1], { runs: [{ text: '42' }], align: 'right' });
  assert.deepEqual(table.rows[1].cells[2], { runs: [] });
  // The picture in the cell comes after the table, then the picture of the next paragraph.
  assert.deepEqual(b[16], { type: 'image', data: PNG, mime: 'image/png', width: 72, height: 36, alt: 'In a cell' });
  assert.equal(b[17].alt, 'A logo');
  assert.equal(b[17].align, 'left', 'a picture sits where its paragraph puts it');
  assert.equal(b.length, 18);
  assert.deepEqual(res.warnings, ['2 pictures in a format a PDF cannot hold (EMF, WMF, GIF, SVG…) were left out.']);
});

test('docx: the main part is required, and damaged or old files get a plain message', () => {
  const noDoc = zip([['_rels/.rels', rels([])], ['word/styles.xml', '<w:styles/>']]);
  assert.throws(() => toBlocks(noDoc, 'docx', { fileName: 'a.docx' }), /“a\.docx” is not a Word document ATLAS can read/);
  assert.throws(() => toBlocks(Buffer.from('just some text, not a zip'), 'docx'), /This file is not a Word document ATLAS can read/);
  const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]);
  assert.throws(() => toBlocks(ole, 'docx'), /password or saved in the older Word format \(\.doc\)/);
  const truncated = docx(p(r('x'))).subarray(0, 60);
  assert.throws(() => toBlocks(truncated, 'docx'), (e) => e instanceof Error && /damaged|partly uploaded/.test(e.message));
  // A main part that is not XML at all.
  const notXml = zip([['word/document.xml', 'no tags here']]);
  assert.throws(() => toBlocks(notXml, 'docx'), /not a Word document ATLAS can read/);
  assert.throws(() => toBlocks(Buffer.alloc(0), 'pdf'), /cannot turn \.pdf files into a PDF/);
});

test('docx: a broken secondary part is skipped with a warning', () => {
  const buf = zip([
    ['word/document.xml', `<w:document ${W}><w:body>${p(r('Still here'))}</w:body></w:document>`],
    ['word/_rels/document.xml.rels', rels([['rIdS', 'styles', 'styles.xml']])],
    ['word/styles.xml', ''],
  ]);
  const res = toBlocks(buf, 'docx');
  // Without styles: Word's own defaults (Calibri 11, 8 pt after, 1.08 lines).
  assert.deepEqual(res.blocks, [{ type: 'paragraph', runs: [{ text: 'Still here', size: 11, font: 'Calibri' }], own: true, after: 8, line: { mult: 1.08 }, size: 11 }]);
  assert.equal(res.title, null);
  assert.equal(res.landscape, false);
  assert.match(res.warnings[0], /word\/styles\.xml/);
});

test('xlsx: sheets in order, values, dates, percentages, merged cells, limits', () => {
  const sheet = (rows, extra = '') => `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${extra}</worksheet>`;
  const buf = zip([
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ['docProps/core.xml', core('Budget')],
    ['xl/workbook.xml', `<workbook xmlns="m" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>
      <sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Secret" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Wide" sheetId="3" r:id="rId3"/><sheet name="Long" sheetId="4" r:id="rId4"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml'], ['rId3', 'worksheet', '/xl/worksheets/sheet3.xml'], ['rId4', 'worksheet', 'worksheets/sheet4.xml'], ['rId9', 'sharedStrings', 'sharedStrings.xml'], ['rId8', 'styles', 'styles.xml']])],
    ['xl/sharedStrings.xml', '<sst><si><t>Name</t></si><si><r><t>Da</t></r><r><rPr><b/></rPr><t>te</t></r><rPh><t>ignored</t></rPh></si><si><t>Pct</t></si></sst>'],
    ['xl/styles.xml', `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;Day&quot; 0.00"/></numFmts>
      <fonts><font/><font><b/></font></fonts>
      <cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="10"/><xf numFmtId="9"/><xf numFmtId="165"/><xf numFmtId="0" fontId="1"/><xf numFmtId="22"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', sheet(`
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="inlineStr"><is><t>Num</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr" s="6"><is><t>Ann</t></is></c><c r="B2" s="1"><v>45306</v></c><c r="C2" s="3"><v>0.125</v></c><c r="D2"><v>0.30000000000000004</v></c><c r="E2" t="b"><v>1</v></c><c r="F2" t="str"><f>A2&amp;"!"</f><v>Ann!</v></c></row>
      <row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" s="2"><v>61</v></c><c r="C3" s="4"><v>0.5</v></c><c r="D3" s="5"><v>3</v></c><c r="E3" t="e"><v>#DIV/0!</v></c><c r="G3"><v></v></c></row>
      <row r="4"><c r="B4" s="1"><v>59</v></c><c r="C4" s="7"><v>45306.5</v></c></row>
      <row r="6"><c r="A6" t="inlineStr"><is><t>Merged</t></is></c></row>`, '<mergeCells><mergeCell ref="A6:C6"/></mergeCells>')],
    ['xl/worksheets/sheet2.xml', sheet('<row r="1"><c r="A1" t="inlineStr"><is><t>hidden</t></is></c></row>')],
    ['xl/worksheets/sheet3.xml', sheet(`<row r="2">${'BCDEFGHI'.split('').map((c, i) => `<c r="${c}2"><v>${i}</v></c>`).join('')}</row>`, '<cols><col min="2" max="9" width="20"/></cols>')],
    ['xl/worksheets/sheet4.xml', sheet(Array.from({ length: 2005 }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`).join(''))],
  ]);
  const res = toBlocks(buf, 'xlsx');
  assert.equal(res.title, 'Budget');
  assert.equal(res.landscape, true, 'a sheet wider than a portrait page');
  const b = res.blocks;
  assert.deepEqual(b.map((x) => x.type), ['heading', 'table', 'pagebreak', 'heading', 'table', 'pagebreak', 'heading', 'table']);
  assert.deepEqual(b[0], { type: 'heading', level: 2, runs: [{ text: 'Summary' }] });
  const rows = b[1].rows;
  assert.equal(rows[0].header, true);
  assert.deepEqual(rows[0].cells.map((c) => c.runs[0]?.text), ['Name', 'Date', 'Pct', 'Num', undefined, undefined]);
  assert.deepEqual(rows[1].cells, [
    { runs: [{ text: 'Ann', bold: true }] },
    { runs: [{ text: '1/15/2024' }], align: 'right' }, // as Excel shows them, by their number formats (0.65.1)
    { runs: [{ text: '12.50%' }], align: 'right' },
    { runs: [{ text: '0.3' }], align: 'right' },
    { runs: [{ text: 'TRUE' }] },
    { runs: [{ text: 'Ann!' }] },
  ]);
  assert.deepEqual(rows[2].cells.map((c) => c.runs[0]?.text), ['Name', '01/03/1900', '50%', 'Day 3.00', '#DIV/0!', undefined], 'empty column G trimmed');
  assert.deepEqual(rows[3].cells.map((c) => c.runs[0]?.text), [undefined, '2/28/1900', '1/15/2024 12:00', undefined, undefined, undefined]);
  assert.equal(rows[4].cells.length, 6, 'the empty row 5 is kept inside the range');
  assert.deepEqual(rows[5].cells.slice(0, 2), [{ runs: [{ text: 'Merged' }], colspan: 3 }, { runs: [] }]);
  assert.equal(rows.length, 6);
  assert.equal(b[3].runs[0].text, 'Wide');
  assert.equal(b[4].rows.length, 1);
  assert.equal(b[4].rows[0].cells.length, 8, 'leading empty column A and row 1 trimmed');
  assert.equal(b[7].rows.length, 2000);
  assert.ok(res.warnings.includes('Sheet Long: only the first 2,000 rows were kept.'));
  assert.ok(res.warnings.includes('1 hidden sheet was left out.'));
  assert.ok(!JSON.stringify(b).includes('hidden'));
});

test('xlsx: the 1904 date system and a missing workbook', () => {
  const buf = zip([
    ['xl/workbook.xml', '<workbook xmlns:r="r"><workbookPr date1904="1"/><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', rels([['rId1', 'worksheet', 'worksheets/sheet1.xml']])],
    ['xl/styles.xml', '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'],
    ['xl/worksheets/sheet1.xml', '<x:worksheet xmlns:x="m"><x:sheetData><x:row r="1"><x:c r="A1" s="1"><x:v>0</x:v></x:c><x:c r="B1" s="1"><x:v>1</x:v></x:c></x:row></x:sheetData></x:worksheet>'],
  ]);
  const res = toBlocks(buf, 'xlsx');
  assert.deepEqual(res.blocks[1].rows[0].cells.map((c) => c.runs[0].text), ['1/1/1904', '1/2/1904'], 'prefixed element names are read too');
  assert.equal(res.landscape, false);
  assert.throws(() => toBlocks(zip([['xl/other.xml', '<a/>']]), 'xlsx'), /not an Excel workbook ATLAS can read/);
});

const PML = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const sp = (ph, paras) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="s"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:txBody><a:bodyPr/>${paras}</p:txBody></p:sp>`;
const ap = (runs, pPr = '') => `<a:p>${pPr}${runs}</a:p>`;
const ar = (text, rPr = '') => `<a:r>${rPr ? rPr : '<a:rPr lang="en-US"/>'}<a:t>${text}</a:t></a:r>`;

// 0.89: a presentation's theme, master and layout, so slides take their look from them.
const THEME = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements>
  <a:clrScheme name="C"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2A44"/></a:dk2><a:lt2><a:srgbClr val="EEEEEE"/></a:lt2>
  <a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:hlink><a:srgbClr val="0563C1"/></a:hlink></a:clrScheme>
  <a:fontScheme name="F"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
  <a:fmtScheme name="S"><a:fillStyleLst/><a:lnStyleLst><a:ln w="12700"/></a:lnStyleLst><a:bgFillStyleLst/></a:fmtScheme></a:themeElements></a:theme>`;
const MASTER = `<p:sldMaster ${PML}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg2"/></a:solidFill></p:bgPr></p:bg><p:spTree>
  <p:sp><p:nvSpPr><p:cNvPr id="9" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="254000"/></a:xfrm><a:prstGeom prst="rect"/><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></p:spPr></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="635000" y="381000"/><a:ext cx="10922000" cy="1270000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:p><a:r><a:t>Master title</a:t></a:r></a:p></p:txBody></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="3" name="B"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="635000" y="1905000"/><a:ext cx="10922000" cy="4318000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:t>Master text</a:t></a:r></a:p></p:txBody></p:sp>
  </p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" hlink="hlink" folHlink="hlink"/>
  <p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4000" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>
  <p:bodyStyle><a:lvl1pPr marL="228600" indent="-228600"><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="2800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>
  <a:lvl2pPr marL="685800" indent="-228600"><a:buFont typeface="Wingdings"/><a:buChar char="§"/><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx1"><a:tint val="75000"/></a:schemeClr></a:solidFill></a:defRPr></a:lvl2pPr></p:bodyStyle><p:otherStyle/></p:txStyles></p:sldMaster>`;
const LAYOUT = `<p:sldLayout ${PML}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>Layout title</a:t></a:r></a:p></p:txBody></p:sp>
  <p:sp><p:nvSpPr><p:cNvPr id="4" name="Logo"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="11176000" y="6096000"/><a:ext cx="762000" cy="508000"/></a:xfrm><a:prstGeom prst="ellipse"/><a:solidFill><a:srgbClr val="ED7D31"/></a:solidFill><a:ln w="25400"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln></p:spPr></p:sp></p:spTree></p:cSld></p:sldLayout>`;
const pptxPackage = (slides, extra = []) => zip([
  ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
  ['docProps/core.xml', core('Kick-off')],
  ['ppt/presentation.xml', `<p:presentation ${PML}><p:sldMasterIdLst><p:sldMasterId r:id="rIdM"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rIdS${i + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`],
  ['ppt/_rels/presentation.xml.rels', rels([['rIdM', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rIdT', 'tableStyles', 'tableStyles.xml'], ...slides.map((_, i) => [`rIdS${i + 1}`, 'slide', `slides/slide${i + 1}.xml`])])],
  ['ppt/slideMasters/slideMaster1.xml', MASTER],
  ['ppt/slideMasters/_rels/slideMaster1.xml.rels', rels([['rId1', 'theme', '../theme/theme1.xml']])],
  ['ppt/theme/theme1.xml', THEME],
  ['ppt/slideLayouts/slideLayout1.xml', LAYOUT],
  ['ppt/slideLayouts/_rels/slideLayout1.xml.rels', rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])],
  ...slides.flatMap(([xml, more = []], i) => [
    [`ppt/slides/slide${i + 1}.xml`, xml],
    [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([['rIdLay', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...more])],
  ]),
  ...extra,
]);
const runsText = (runs) => runs.map((r) => r.text).join('');
const shapeText = (s) => (s.text?.paras || []).map((p) => runsText(p.runs)).join('|');

test('pptx: each slide as it looks — its size, background, master and layout shapes, text where it is, in the theme', () => {
  const slide1 = `<p:sld ${PML}><p:cSld><p:spTree>
    ${sp('<p:ph type="title"/>', ap(ar('Welcome') + '<a:br/>' + ar('to CORE', '<a:rPr i="1" u="sng" sz="2400"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:rPr>')))}
    ${sp('<p:ph idx="1"/>', ap(ar('Point one')) + ap(ar('Sub point'), '<a:pPr lvl="1"/>') + ap(ar('No bullet'), '<a:pPr><a:buNone/></a:pPr>'))}
    <p:sp><p:nvSpPr><p:cNvPr id="7" name="Box"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm rot="5400000"><a:off x="127000" y="5080000"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="roundRect"/><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></p:spPr>
      <p:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>
      <p:txBody><a:bodyPr anchor="ctr" wrap="none" lIns="0"><a:normAutofit fontScale="50000"/></a:bodyPr>${ap(ar('Step', '<a:rPr sz="2000"><a:hlinkClick r:id="rIdL"/></a:rPr>'), '<a:pPr algn="ctr"><a:buAutoNum type="romanUcPeriod" startAt="3"/></a:pPr>')}${ap(ar('Привет', '<a:rPr strike="sngStrike" baseline="30000" cap="all"><a:highlight><a:srgbClr val="FFFF00"/></a:highlight></a:rPr>'))}</p:txBody></p:sp>
    <p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture" descr="Chart"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdP"/><a:srcRect l="10000" r="20000"/></p:blipFill><p:spPr><a:xfrm flipH="1"><a:off x="6350000" y="2540000"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="ellipse"/></p:spPr></p:pic>
    <p:grpSp><p:nvGrpSpPr><p:cNvPr id="8" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="2540000" cy="2540000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="1270000"/></a:xfrm></p:grpSpPr>
      <p:sp><p:nvSpPr><p:cNvPr id="9" name="In"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="635000" y="0"/><a:ext cx="635000" cy="635000"/></a:xfrm><a:custGeom><a:pathLst><a:path w="2" h="2"><a:moveTo><a:pt x="0" y="2"/></a:moveTo><a:lnTo><a:pt x="1" y="0"/></a:lnTo><a:arcTo wR="1" hR="1" stAng="0" swAng="5400000"/><a:close/></a:path></a:pathLst></a:custGeom>
      <a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill></p:spPr></p:sp></p:grpSp>
    ${sp('<p:ph type="sldNum" idx="12"/>', ap('<a:fld id="{1}" type="slidenum"><a:t>1</a:t></a:fld>'))}
  </p:spTree></p:cSld></p:sld>`;
  const slide2 = `<p:sld ${PML}><p:cSld><p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs><a:gs pos="100000"><a:srgbClr val="000000"/></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill></p:bgPr></p:bg><p:spTree>
    <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="1270000"/><a:gridCol w="2540000"/></a:tblGrid>
    <a:tr h="381000"><a:tc gridSpan="2"><a:txBody><a:bodyPr/>${ap(ar('Head'))}</a:txBody></a:tc><a:tc hMerge="1"><a:txBody><a:bodyPr/>${ap('')}</a:txBody></a:tc></a:tr>
    <a:tr h="381000"><a:tc><a:txBody><a:bodyPr/>${ap(ar('a'))}${ap(ar('b'))}</a:txBody></a:tc><a:tc><a:txBody><a:bodyPr/>${ap(ar('9'), '<a:pPr algn="r"/>')}</a:txBody><a:tcPr><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></a:tcPr></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
    <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="c" r:id="rIdC"/></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld></p:sld>`;
  const slide3 = `<p:sld ${PML} showMasterSp="0"><p:cSld><p:spTree>${sp('<p:ph type="body"/>', ap(''))}</p:spTree></p:cSld></p:sld>`;
  const hidden = `<p:sld ${PML} show="0"><p:cSld><p:spTree>${sp('', ap(ar('Secret')))}</p:spTree></p:cSld></p:sld>`;
  const buf = pptxPackage([
    [slide1, [['rIdP', 'image', '../media/image1.jpeg'], ['rIdL', 'hyperlink', 'mailto:team@example.com', true]]],
    [slide2], [slide3], [hidden],
  ], [['ppt/media/image1.jpeg', JPEG]]);
  const res = toBlocks(buf, 'pptx');
  assert.equal(res.title, 'Kick-off');
  assert.equal(res.landscape, true);
  assert.deepEqual(res.page, { width: 960, height: 540, margins: { top: 0, right: 0, bottom: 0, left: 0 }, header: 0, footer: 0 });
  assert.deepEqual(res.blocks.map((b) => [b.type, b.number]), [['slide', 1], ['slide', 2], ['slide', 3]], 'one block per slide; the hidden one is left out');
  const [s1, s2, s3] = res.blocks;
  assert.deepEqual(s1.bg, [0.933, 0.933, 0.933], "the master's background, in the theme's colour");
  // The master's bar and the layout's logo come first; the master's placeholders are not drawn.
  assert.deepEqual(s1.shapes[0], { kind: 'shape', x: 0, y: 0, w: 960, h: 20, rot: 0, flipH: false, flipV: false, geom: 'rect', fill: [0.124, 0.221, 0.394] });
  assert.deepEqual(s1.shapes[1], { kind: 'shape', x: 880, y: 480, w: 60, h: 40, rot: 0, flipH: false, flipV: false, geom: 'ellipse', fill: [0.929, 0.49, 0.192], line: [1, 1, 1], lineWidth: 2 });
  assert.ok(!s1.shapes.some((s) => /Master|Layout/.test(shapeText(s))));
  // The title: where the master puts it, in the master's title style (Georgia, bold, 40 pt, dark 2, centred).
  const title = s1.shapes[2];
  assert.deepEqual([title.x, title.y, title.w, title.h, title.text.anchor], [50, 30, 860, 100, 'ctr']);
  assert.deepEqual(title.text.paras[0].runs, [
    { text: 'Welcome', bold: true, size: 40, color: [0.122, 0.165, 0.267], font: 'Georgia' },
    { text: '\n', bold: true, size: 40, color: [0.122, 0.165, 0.267], font: 'Georgia' },
    { text: 'to CORE', bold: true, italic: true, underline: true, size: 24, color: [0, 0, 1], font: 'Georgia' },
  ]);
  assert.equal(title.text.paras[0].align, 'center');
  // The body: bullets from the master's levels (a Wingdings square for level 2), spacing, indents, a tint.
  const body = s1.shapes[3];
  assert.deepEqual([body.x, body.y, body.w, body.h], [50, 150, 860, 340]);
  const [p1, p2, p3] = body.text.paras;
  assert.deepEqual(p1, { runs: [{ text: 'Point one', size: 28, font: 'Calibri', color: [0, 0, 0] }], size: 28, before: 10, after: 0, bullet: { runs: [{ text: '•', size: 28, color: [0, 0, 0] }], at: -18 }, left: 18, first: 0 });
  assert.deepEqual(p2.bullet.runs[0].text, '■');
  assert.deepEqual(p2.runs[0].color, [0.537, 0.537, 0.537], 'a tint is worked out on light, as PowerPoint does');
  assert.equal(p2.left, 54);
  assert.equal(p3.bullet, undefined);
  // A turned shape with a theme fill, the style's line, white text, shrunk to half, not wrapped.
  const box = s1.shapes[4];
  assert.deepEqual([box.rot, box.geom, box.fill, box.line, box.lineWidth], [90, 'roundRect', [0.929, 0.49, 0.192], [0.267, 0.447, 0.769], 1]);
  assert.deepEqual([box.text.anchor, box.text.nowrap, box.text.inset], ['ctr', true, [0, 3.6, 7.2, 3.6]]);
  assert.deepEqual(box.text.paras[0].runs, [{ text: 'Step', size: 10, link: 'mailto:team@example.com', color: [0.02, 0.388, 0.757], underline: true, font: 'Calibri' }]);
  assert.deepEqual(box.text.paras[0].bullet.runs, [{ text: 'III.', size: 10, color: [0.02, 0.388, 0.757], font: 'Calibri' }]);
  assert.deepEqual(box.text.paras[1].runs, [{ text: 'Привет', size: 9, color: [1, 1, 1], font: 'Calibri', strike: true, bg: [1, 1, 0], script: 'sup', caps: true }]);
  // A cropped, flipped picture in an oval.
  const pic = s1.shapes[5];
  assert.deepEqual({ ...pic, data: pic.data.length }, { kind: 'picture', x: 500, y: 200, w: 200, h: 100, rot: 0, flipH: true, flipV: false, geom: 'ellipse', data: JPEG.length, crop: [0.1, 0, 0.2, 0], alt: 'Chart' });
  // A freeform shape in a group: placed through the group, its outline and gradient kept.
  const free = s1.shapes[6];
  assert.deepEqual([free.x, free.y, free.w, free.h], [200, 100, 100, 100]);
  assert.deepEqual(free.paths, [{ w: 2, h: 2, fill: true, stroke: true, cmds: [['M', 0, 2], ['L', 1, 0], ['A', 1, 1, 0, 90], ['Z']] }]);
  assert.deepEqual(free.fillGrad, { angle: 0, stops: [{ pos: 0, rgb: [1, 0, 0] }, { pos: 1, rgb: [0, 0, 1] }] });
  assert.equal(shapeText(s1.shapes[7]), '1', 'the slide number on the slide');
  // A table in the default table style: header in accent 1 with white bold text, banded rows.
  assert.deepEqual(s2.bgGrad, { angle: 90, stops: [{ pos: 0, rgb: [1, 1, 1] }, { pos: 1, rgb: [0, 0, 0] }] });
  const tbl = s2.shapes.find((s) => s.kind === 'table');
  assert.deepEqual([tbl.x, tbl.y, tbl.w, tbl.h], [100, 100, 300, 100]);
  assert.deepEqual(tbl.table.widthsPt, [100, 200]);
  assert.deepEqual(tbl.table.borders, [1, 1, 1]);
  assert.deepEqual(tbl.table.rows[0], { header: true, height: 30, cells: [{ runs: [{ text: 'Head', bold: true, size: 18, color: [1, 1, 1], font: 'Calibri' }], colspan: 2, bg: [0.267, 0.447, 0.769] }] });
  const [a, nine] = tbl.table.rows[1].cells;
  assert.equal(runsText(a.runs), 'a\nb');
  assert.deepEqual(a.bg, [0.811, 0.836, 0.917], 'the first body row is banded');
  assert.deepEqual([nine.align, nine.bg], ['right', [0, 1, 0]], "a cell's own fill wins");
  // "Hide background graphics": no master or layout shapes; an empty placeholder draws nothing.
  assert.deepEqual(s3.shapes, []);
  assert.deepEqual(res.warnings, ['1 hidden slide was left out.', 'A chart was left out: PowerPoint keeps charts as data, not as a picture. Copy it as a picture in PowerPoint to keep it.']);
  // On pages the size of the slides, every word kept.
  const out = docToPdf(res);
  assert.equal(out.pages, 3);
  assert.match(out.pdf.toString('latin1'), /\/MediaBox \[0 0 960 540\]/);
  assert.match(out.pdf.toString('latin1'), /\/ShadingType 2/);
  assert.match(out.captions[0], /^Welcome to CORE Point one Sub point No bullet Step Привет 1$/);
  assert.deepEqual(out.missing, []);
  assert.ok(out.notes.includes('A picture in this file is damaged and was left out.'), 'a damaged picture is left out, the slides are kept');
});

test('document search reads the words on slides: text boxes and tables', () => {
  const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="T"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1270000" cy="1270000"/></p:xfrm><a:graphic><a:graphicData uri="t"><a:tbl><a:tblGrid><a:gridCol w="1270000"/></a:tblGrid><a:tr h="1"><a:tc><a:txBody><a:bodyPr/>${ap(ar('Budgetline'))}</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  const slide = `<p:sld ${PML}><p:cSld><p:spTree>${sp('<p:ph type="title"/>', ap(ar('Quarterly')))}${table}</p:spTree></p:cSld></p:sld>`;
  const text = extractText(pptxPackage([[slide]]), 'pptx');
  assert.match(text, /Quarterly/);
  assert.match(text, /Budgetline/);
});

test('pptx: a file without a master or a slide size still shows every slide, text in the usual places', () => {
  const slide = `<p:sld ${PML}><p:cSld><p:spTree>${sp('<p:ph type="title"/>', ap(ar('Hello')))}${sp('<p:ph idx="1"/>', ap(ar('Body')))}</p:spTree></p:cSld></p:sld>`;
  const buf = zip([
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml', `<p:presentation ${PML}><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>`],
    ['ppt/_rels/presentation.xml.rels', rels([['rId2', 'slide', 'slides/slide1.xml']])],
    ['ppt/slides/slide1.xml', slide],
  ]);
  const res = toBlocks(buf, 'pptx');
  const [s] = res.blocks;
  assert.deepEqual([s.width, s.height], [720, 540]);
  assert.deepEqual(s.shapes.map((x) => [shapeText(x), Math.round(x.y)]), [['Hello', 22], ['Body', 130]]);
  assert.equal(s.shapes[1].text.paras[0].runs[0].size, 18);
  assert.equal(docToPdf(res).pages, 1);
  // No slides at all.
  const empty = zip([
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']])],
    ['ppt/presentation.xml', `<p:presentation ${PML}><p:sldIdLst/></p:presentation>`],
  ]);
  assert.deepEqual(toBlocks(empty, 'pptx').blocks, [{ type: 'paragraph', runs: [{ text: '(This presentation has no slides.)', italic: true }] }]);
});

const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/"';
function odf(mime, styles, body, files = []) {
  return zip([
    ['mimetype', mime, { stored: true }],
    ['META-INF/manifest.xml', '<manifest:manifest xmlns:manifest="m"/>'],
    ['meta.xml', `<office:document-meta ${ODF_NS}><office:meta><dc:title>ODF title</dc:title></office:meta></office:document-meta>`],
    ['styles.xml', `<office:document-styles ${ODF_NS}><office:styles><style:style style:name="Strong_20_Emphasis" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style></office:styles></office:document-styles>`],
    ['content.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS}><office:automatic-styles>${styles}</office:automatic-styles><office:body>${body}</office:body></office:document-content>`],
    ...files,
  ]);
}

test('odt: headings, spans, spaces, links, nested lists, tables and pictures', () => {
  const styles = `
    <style:style style:name="T1" style:family="text"><style:text-properties fo:font-style="italic" fo:font-size="14pt"/></style:style>
    <style:style style:name="T2" style:family="text" style:parent-style-name="Strong_20_Emphasis"/>
    <style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style>
    <style:style style:name="Tbl" style:family="table"/>
    <text:list-style style:name="L1"><text:list-level-style-number text:level="1"/><text:list-level-style-bullet text:level="2"/></text:list-style>`;
  const body = `<office:text><text:sequence-decls/>
    <text:h text:outline-level="1">Report</text:h>
    <text:h text:outline-level="6">Deep</text:h>
    <text:p text:style-name="P1">Hello   <text:span text:style-name="T1">big italic</text:span> and <text:span text:style-name="T2">bold</text:span><text:s text:c="3"/>x<text:tab/>y<text:line-break/>z <text:a xlink:href="https://example.org">site</text:a> <text:a xlink:href="file:///etc/passwd">file</text:a><text:note><text:note-body><text:p>footnote</text:p></text:note-body></text:note></text:p>
    <text:p/><text:p/>
    <text:list text:style-name="L1"><text:list-item><text:p>One</text:p><text:list><text:list-item><text:p>One dot one</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Two</text:p></text:list-item></text:list>
    <table:table table:name="T"><table:table-column table:number-columns-repeated="3"/>
      <table:table-header-rows><table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>Head</text:p></table:table-cell><table:covered-table-cell/><table:table-cell><text:p>H3</text:p></table:table-cell></table:table-row></table:table-header-rows>
      <table:table-row><table:table-cell table:number-columns-repeated="2"><text:p>rep</text:p></table:table-cell><table:table-cell><text:p>a</text:p><text:p>b</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1000"/></table:table-row>
      <table:table-row table:number-rows-repeated="100000"><table:table-cell table:number-columns-repeated="1024"/></table:table-row>
    </table:table>
    <text:p><draw:frame svg:width="2.54cm" svg:height="1in"><draw:image xlink:href="Pictures/a.png"/><svg:title>Diagram</svg:title></draw:frame></text:p>
    <text:p><draw:frame svg:width="1cm" svg:height="1cm"><draw:image xlink:href="https://evil.example/x.png"/></draw:frame></text:p>
  </office:text>`;
  const res = toBlocks(odf('application/vnd.oasis.opendocument.text', styles, body, [['Pictures/a.png', PNG]]), 'odt');
  assert.equal(res.title, 'ODF title');
  const b = res.blocks;
  assert.deepEqual(bare(b[0], 12), { type: 'heading', level: 1, runs: [{ text: 'Report' }] });
  assert.deepEqual(bare(b[1], 12), { type: 'heading', level: 4, runs: [{ text: 'Deep' }] });
  assert.deepEqual(bare(b[2], 12), {
    type: 'paragraph', align: 'center', runs: [
      { text: 'Hello ' }, { text: 'big italic', italic: true, size: 14 }, { text: ' and ' }, { text: 'bold', bold: true },
      { text: '   x    y\nz ' }, { text: 'site', link: 'https://example.org' }, { text: ' file' },
    ],
  });
  // 0.89: blank lines are the document's own spacing, so both are kept.
  assert.deepEqual(bare(b.slice(3, 5), 12), [{ type: 'paragraph', runs: [] }, { type: 'paragraph', runs: [] }]);
  assert.deepEqual(bare(b[5], 12), {
    type: 'list', ordered: true, items: [
      { runs: [{ text: 'One' }], level: 0 }, { runs: [{ text: 'One dot one' }], level: 1 }, { runs: [{ text: 'Two' }], level: 0 },
    ],
  });
  assert.deepEqual(bare(b[6], 12), {
    type: 'table', rows: [
      { header: true, cells: [{ runs: [{ text: 'Head' }], colspan: 2 }, { runs: [{ text: 'H3' }] }] },
      { cells: [{ runs: [{ text: 'rep' }] }, { runs: [{ text: 'rep' }] }, { runs: [{ text: 'a\nb' }] }] },
    ],
  }, 'repeated cells written out, trailing empty rows and columns dropped');
  assert.deepEqual(b[7], { type: 'image', data: PNG, mime: 'image/png', width: 72, height: 72, alt: 'Diagram', align: 'left' });
  assert.equal(b.length, 8, 'a picture on the web is never fetched');
  assert.deepEqual(res.warnings, []);
});

test('ods: sheets with displayed values, numbers right-aligned, hidden sheets left out', () => {
  const styles = '<style:style style:name="ta2" style:family="table"><style:table-properties table:display="false"/></style:style>';
  const row = (cells, rep = 1) => `<table:table-row table:number-rows-repeated="${rep}">${cells}</table:table-row>`;
  const body = `<office:spreadsheet>
    <table:table table:name="Costs">
      ${row('<table:table-cell office:value-type="string"><text:p>Item</text:p></table:table-cell><table:table-cell><text:p>Price</text:p></table:table-cell><table:table-cell><text:p>When</text:p></table:table-cell><table:table-cell table:number-columns-repeated="16380"/>')}
      ${row('<table:table-cell office:value-type="string"><text:p>Paper</text:p></table:table-cell><table:table-cell office:value-type="currency" office:value="12.5"><text:p>₱12.50</text:p></table:table-cell><table:table-cell office:value-type="date" office:date-value="2024-05-01"/><table:table-cell table:number-columns-repeated="16380"/>')}
      ${row('<table:table-cell table:number-columns-repeated="16384"/>', 1048574)}
    </table:table>
    <table:table table:name="Hidden" table:style-name="ta2">${row('<table:table-cell><text:p>no</text:p></table:table-cell>')}</table:table>
    <table:table table:name="Wide">${row(Array.from({ length: 45 }, (_, i) => `<table:table-cell office:value-type="float" office:value="${i}"><text:p>${i}</text:p></table:table-cell>`).join(''))}</table:table>
    <table:table table:name="Empty">${row('<table:table-cell/>', 10)}</table:table>
  </office:spreadsheet>`;
  const res = toBlocks(odf('application/vnd.oasis.opendocument.spreadsheet', styles, body), 'ods');
  const b = res.blocks;
  assert.deepEqual(b.map((x) => x.type), ['heading', 'table', 'pagebreak', 'heading', 'table', 'pagebreak', 'heading', 'paragraph']);
  assert.deepEqual(b[0], { type: 'heading', level: 2, runs: [{ text: 'Costs' }] });
  assert.deepEqual(b[1].rows, [
    { header: true, cells: [{ runs: [{ text: 'Item' }] }, { runs: [{ text: 'Price' }] }, { runs: [{ text: 'When' }] }] },
    { cells: [{ runs: [{ text: 'Paper' }] }, { runs: [{ text: '₱12.50' }], align: 'right' }, { runs: [{ text: '2024-05-01' }], align: 'right' }] },
  ]);
  assert.equal(b[4].rows[0].cells.length, 40);
  assert.equal(res.landscape, true);
  assert.deepEqual(b[7].runs, [{ text: '(This sheet is empty.)', italic: true }]);
  assert.ok(res.warnings.includes('Sheet Wide: only the first 40 columns were kept.'));
  assert.ok(res.warnings.includes('1 hidden sheet was left out.'));
});

test('odp: each page as it looks — size, background, master shapes, text boxes, bullets, shapes, pictures, tables', () => {
  const stylesXml = `<office:document-styles ${ODF_NS}><office:styles>
    <draw:gradient draw:name="G" draw:style="linear" draw:start-color="#ff0000" draw:end-color="#0000ff" draw:angle="900"/>
    <style:style style:name="M-title" style:family="presentation"><style:graphic-properties draw:textarea-vertical-align="middle" fo:padding-left="0cm"/><style:paragraph-properties fo:text-align="center"/><style:text-properties fo:font-size="40pt" fo:color="#1f2a44" fo:font-weight="bold" fo:font-family="Georgia"/></style:style>
    </office:styles><office:automatic-styles>
    <style:page-layout style:name="PM1"><style:page-layout-properties fo:page-width="28cm" fo:page-height="15.75cm"/></style:page-layout>
    <style:style style:name="Mdp1" style:family="drawing-page"><style:drawing-page-properties draw:fill="solid" draw:fill-color="#eeeeee"/></style:style>
    <style:style style:name="Mgr1" style:family="graphic"><style:graphic-properties draw:fill="solid" draw:fill-color="#4472c4" draw:stroke="none"/></style:style>
    </office:automatic-styles><office:master-styles><style:master-page style:name="M" style:page-layout-name="PM1" draw:style-name="Mdp1">
    <draw:custom-shape draw:style-name="Mgr1" svg:x="0cm" svg:y="0cm" svg:width="28cm" svg:height="0.5cm"><draw:enhanced-geometry draw:type="rectangle"/></draw:custom-shape>
    <draw:frame presentation:class="title" svg:x="1cm" svg:y="1cm" svg:width="26cm" svg:height="2cm"><draw:text-box><text:p>Master title</text:p></draw:text-box></draw:frame>
    <draw:frame presentation:class="page-number" svg:x="25cm" svg:y="14.5cm" svg:width="2cm" svg:height="1cm"><draw:text-box><text:p><text:page-number>&lt;number&gt;</text:page-number></text:p></draw:text-box></draw:frame>
    </style:master-page></office:master-styles></office:document-styles>`;
  const auto = `<style:style style:name="dp1" style:family="drawing-page"><style:drawing-page-properties presentation:display-page-number="true"/></style:style>
    <style:style style:name="pr1" style:family="presentation" style:parent-style-name="M-title"/>
    <style:style style:name="gr1" style:family="graphic"><style:graphic-properties draw:fill="gradient" draw:fill-gradient-name="G" draw:stroke="solid" svg:stroke-color="#000000" svg:stroke-width="0.1cm" draw:textarea-vertical-align="bottom"/></style:style>
    <style:style style:name="gr2" style:family="graphic"><style:graphic-properties draw:stroke="solid" svg:stroke-color="#ff0000" svg:stroke-width="2pt"/></style:style>
    <style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:margin-top="6pt"/><style:text-properties fo:font-size="24pt"/></style:style>
    <style:style style:name="T1" style:family="text"><style:text-properties fo:color="#c00000" fo:font-weight="bold"/></style:style>
    <style:style style:name="ce1" style:family="table-cell"><loext:graphic-properties draw:fill="solid" draw:fill-color="#4472c4"/><style:paragraph-properties fo:border="0.5pt solid #ffffff"/></style:style>
    <style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="1cm"/></style:style>
    <text:list-style style:name="L1"><text:list-level-style-bullet text:level="1" text:bullet-char="●"><style:list-level-properties text:min-label-width="0.6cm"/><style:text-properties fo:color="#ff0000" fo:font-size="50%"/></text:list-level-style-bullet>
      <text:list-level-style-number text:level="2" style:num-format="a" style:num-suffix=")"><style:list-level-properties text:space-before="1cm" text:min-label-width="0.6cm"/></text:list-level-style-number></text:list-style>`;
  const body = `<office:presentation>
    <draw:page draw:name="p1" draw:style-name="dp1" draw:master-page-name="M">
      <draw:frame presentation:style-name="pr1" presentation:class="title" svg:x="1cm" svg:y="1cm" svg:width="26cm" svg:height="2cm"><draw:text-box><text:p>Plan</text:p></draw:text-box></draw:frame>
      <draw:frame presentation:class="outline" svg:x="1cm" svg:y="4cm" svg:width="12cm" svg:height="8cm"><draw:text-box><text:list text:style-name="L1"><text:list-item><text:p text:style-name="P1">Point A</text:p></text:list-item>
        <text:list-item><text:p text:style-name="P1">Point <text:span text:style-name="T1">B</text:span></text:p><text:list><text:list-item><text:p>Sub</text:p></text:list-item><text:list-item><text:p>Sub 2</text:p></text:list-item></text:list></text:list-item></text:list></draw:text-box></draw:frame>
      <draw:frame presentation:class="subtitle" presentation:placeholder="true" svg:x="1cm" svg:y="4cm" svg:width="12cm" svg:height="8cm"><draw:text-box/></draw:frame>
      <draw:custom-shape draw:style-name="gr1" draw:transform="rotate (1.5707963267949) translate (14cm 6cm)" svg:width="4cm" svg:height="2cm"><text:p>Tri</text:p><draw:enhanced-geometry svg:viewBox="0 0 100 100" draw:type="non-primitive" draw:enhanced-path="M 0 100 L 50 0 100 100 Z N"/></draw:custom-shape>
      <draw:custom-shape draw:style-name="gr2" svg:x="1cm" svg:y="1cm" svg:width="1cm" svg:height="1cm"><draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="ooxml-ellipse" draw:enhanced-path="M ?f0 0 Z N"/></draw:custom-shape>
      <draw:line draw:style-name="gr2" svg:x1="20cm" svg:y1="10cm" svg:x2="18cm" svg:y2="12cm"/>
      <draw:frame svg:x="20cm" svg:y="1cm" svg:width="5cm" svg:height="2.5cm"><draw:image xlink:href="Pictures/p.jpg"/><svg:title>Logo</svg:title></draw:frame>
      <draw:frame svg:x="14cm" svg:y="10cm" svg:width="6cm" svg:height="2cm"><table:table><table:table-column/><table:table-column/><table:table-row table:style-name="ro1" table:default-cell-style-name="ce1"><table:table-cell><text:p>Item</text:p></table:table-cell><table:table-cell><text:p>Cost</text:p></table:table-cell></table:table-row></table:table></draw:frame>
    </draw:page>
    <draw:page draw:name="p2" draw:master-page-name="M"><presentation:notes><draw:frame><draw:text-box><text:p>notes</text:p></draw:text-box></draw:frame></presentation:notes></draw:page>
  </office:presentation>`;
  const buf = zip([
    ['mimetype', 'application/vnd.oasis.opendocument.presentation', { stored: true }],
    ['META-INF/manifest.xml', '<manifest:manifest xmlns:manifest="m"/>'],
    ['styles.xml', stylesXml],
    ['content.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS}><office:automatic-styles>${auto}</office:automatic-styles><office:body>${body}</office:body></office:document-content>`],
    ['Pictures/p.jpg', JPEG],
  ]);
  const res = toBlocks(buf, 'odp');
  assert.equal(res.landscape, true);
  assert.deepEqual(res.page, { width: 793.7, height: 446.46, margins: { top: 0, right: 0, bottom: 0, left: 0 }, header: 0, footer: 0 });
  const [s1, s2] = res.blocks;
  assert.deepEqual(res.blocks.map((b) => [b.type, b.number]), [['slide', 1], ['slide', 2]]);
  assert.deepEqual(s1.bg, [0.933, 0.933, 0.933], "the master page's background");
  assert.deepEqual(s1.shapes[0], { kind: 'shape', x: 0, y: 0, w: 793.7, h: 14.17, rot: 0, geom: 'rect', fill: [0.267, 0.447, 0.769] });
  assert.ok(!s1.shapes.some((s) => shapeText(s) === 'Master title'), "a master page's placeholders are not drawn");
  const title = s1.shapes[2];
  assert.deepEqual([title.x, title.y, title.text.anchor, title.text.inset[0]], [28.35, 28.35, 'ctr', 0]);
  assert.deepEqual(title.text.paras[0].runs, [{ text: 'Plan', bold: true, size: 40, color: [0.122, 0.165, 0.267], font: 'Georgia' }]);
  assert.equal(title.text.paras[0].align, 'center');
  const list = s1.shapes[3].text.paras;
  assert.deepEqual(list.map((p) => [runsText(p.runs), p.bullet?.runs[0].text]), [['Point A', '●'], ['Point B', '●'], ['Sub', 'a)'], ['Sub 2', 'b)']]);
  assert.deepEqual(list[0].bullet, { runs: [{ text: '●', size: 12, color: [1, 0, 0] }], at: -17.01 });
  assert.deepEqual([list[0].left, list[0].before, list[0].size], [17.01, 6, 24]);
  assert.deepEqual(list[1].runs[1], { text: 'B', size: 24, color: [0.753, 0, 0], bold: true });
  assert.equal(list[2].left, 45.36);
  // A turned freeform shape with a gradient and an outline; its text at the bottom.
  const tri = s1.shapes[4];
  assert.deepEqual([tri.x, tri.y, tri.w, tri.h, tri.rot], [368.5, 85.04, 113.39, 56.69, -90]);
  assert.deepEqual(tri.paths, [{ w: 100, h: 100, fill: true, stroke: true, cmds: [['M', 0, 100], ['L', 50, 0], ['L', 100, 100], ['Z']] }]);
  assert.deepEqual(tri.fillGrad, { angle: 0, stops: [{ pos: 0, rgb: [1, 0, 0] }, { pos: 1, rgb: [0, 0, 1] }] });
  assert.deepEqual([tri.line, tri.lineWidth, tri.text.anchor], [[0, 0, 0], 2.83, 'b']);
  // A shape whose outline uses formulas: drawn as its kind (an oval), with a red line and no fill.
  assert.deepEqual(s1.shapes[5], { kind: 'shape', x: 28.35, y: 28.35, w: 28.35, h: 28.35, rot: 0, geom: 'ellipse', line: [1, 0, 0], lineWidth: 2 });
  assert.deepEqual(s1.shapes[6], { kind: 'shape', x: 510.24, y: 283.46, w: 56.69, h: 56.7, rot: 0, flipH: true, flipV: false, geom: 'line', line: [1, 0, 0], lineWidth: 2 });
  const pic = s1.shapes[7];
  assert.deepEqual([pic.kind, pic.x, pic.w, pic.alt, Buffer.isBuffer(pic.data)], ['picture', 566.93, 141.73, 'Logo', true]);
  const tbl = s1.shapes[8];
  assert.deepEqual(tbl.table.rows, [{ height: 28.35, cells: [{ runs: [{ text: 'Item' }], bg: [0.267, 0.447, 0.769] }, { runs: [{ text: 'Cost' }], bg: [0.267, 0.447, 0.769] }] }]);
  assert.deepEqual(tbl.table.borders, [1, 1, 1]);
  // The slide number, on the page that shows it (with the master's shapes, under the slide's own).
  assert.deepEqual(s1.shapes[1].text.paras[0].runs, [{ text: '<number>', field: 'page' }]);
  assert.equal(s1.shapes.length, 9);
  // A page with nothing of its own: the master's bar, no slide number; notes are left out.
  assert.deepEqual(s2.shapes, [s1.shapes[0]]);
  const out = docToPdf(res);
  assert.equal(out.pages, 2);
  assert.match(out.captions[0], /^Plan Point A Point B Sub Sub 2 Tri Item Cost/);
  assert.match(out.pdf.toString('latin1'), /\/MediaBox \[0 0 793.7 446.46\]/);
});

test('odf: a password-protected file and a missing content.xml', () => {
  const locked = zip([['mimetype', 'application/vnd.oasis.opendocument.text', { stored: true }], ['META-INF/manifest.xml', '<m:manifest><m:file-entry><m:encryption-data/></m:file-entry></m:manifest>'], ['content.xml', 'garbage']]);
  assert.throws(() => toBlocks(locked, 'odt'), /protected with a password/);
  assert.throws(() => toBlocks(zip([['mimetype', 'x', { stored: true }]]), 'ods'), /not an OpenDocument spreadsheet ATLAS can read/);
});

test('txt: paragraphs, line breaks, columns as code, Latin-1 and BOM', () => {
  const text = '﻿First line\nsecond line\n\n\n\nNext paragraph\r\n\r\nName      Qty   Price\nApple     3     1.20\nPear      10    0.80\n\nThe end.';
  const res = toBlocks(Buffer.from(text, 'utf8'), 'txt');
  assert.equal(res.title, null);
  assert.deepEqual(res.blocks, [
    { type: 'paragraph', runs: [{ text: 'First line\nsecond line' }] },
    { type: 'paragraph', runs: [{ text: 'Next paragraph' }] },
    { type: 'code', text: 'Name      Qty   Price\nApple     3     1.20\nPear      10    0.80' },
    { type: 'paragraph', runs: [{ text: 'The end.' }] },
  ]);
  const latin = toBlocks(Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x80, 0x35]), 'txt');
  assert.deepEqual(latin.blocks[0].runs, [{ text: 'Café €5' }], 'not UTF-8: read as Windows-1252');
  const long = toBlocks(Buffer.from(`${'x'.repeat(300)}\nshort`), 'txt');
  assert.equal(long.blocks[0].type, 'code');
  assert.deepEqual(toBlocks(Buffer.from('  \n'), 'txt').blocks, []);
});

test('txt: a very long file stops at the block limit with a warning', () => {
  const res = toBlocks(Buffer.from(Array.from({ length: 20100 }, (_, i) => `Paragraph ${i}`).join('\n\n')), 'txt');
  assert.equal(res.blocks.length, 20000);
  assert.match(res.warnings[0], /only its first 20,000/);
});

test('md: headings, inline formatting, links, lists, code, rules, tables, quotes', () => {
  const md = [
    '# The *Title*', '', 'Intro with **bold**, *italic*, _also italic_, `code`, snake_case_name and 2 * 3 * 4.',
    'Soft wrap  ', 'hard break and [a link](https://example.com "t") and [bad](javascript:alert(1)) and <https://auto.example>.',
    '', '![A cat](https://cats.example/cat.png)', '', '##### Deep', '', 'Setext', '======', '',
    '- one', '- two', '  - two a', '    - two a i', '- three', '', '3. third', '4. fourth', '',
    '```js', 'const a = 1;', '', '  return a;', '```', '', '---', '', '| Name | Qty | Note |', '|:-----|----:|:---:|',
    '| Pen | 2 | *blue* |', '| Ink \\| cartridge | 10 |', '', '> Quoted **text**', '> goes on', '', '***bold italic*** end',
  ].join('\n');
  const res = toBlocks(Buffer.from(md), 'md');
  assert.equal(res.title, 'The Title');
  const b = res.blocks;
  assert.deepEqual(b[0], { type: 'heading', level: 1, runs: [{ text: 'The ' }, { text: 'Title', italic: true }] });
  assert.deepEqual(b[1], {
    type: 'paragraph', runs: [
      { text: 'Intro with ' }, { text: 'bold', bold: true }, { text: ', ' }, { text: 'italic', italic: true }, { text: ', ' },
      { text: 'also italic', italic: true }, { text: ', ' }, { text: 'code', mono: true },
      { text: ', snake_case_name and 2 * 3 * 4. Soft wrap\nhard break and ' }, { text: 'a link', link: 'https://example.com' },
      { text: ' and bad and ' }, { text: 'https://auto.example', link: 'https://auto.example' }, { text: '.' },
    ],
  });
  assert.deepEqual(b[2], { type: 'paragraph', runs: [{ text: 'A cat', italic: true }] });
  assert.deepEqual(b[3], { type: 'heading', level: 4, runs: [{ text: 'Deep' }] });
  assert.deepEqual(b[4], { type: 'heading', level: 1, runs: [{ text: 'Setext' }] });
  assert.deepEqual(b[5], {
    type: 'list', ordered: false, items: [
      { runs: [{ text: 'one' }], level: 0 }, { runs: [{ text: 'two' }], level: 0 }, { runs: [{ text: 'two a' }], level: 1 },
      { runs: [{ text: 'two a i' }], level: 2 }, { runs: [{ text: 'three' }], level: 0 },
    ],
  });
  assert.deepEqual(b[6], { type: 'list', ordered: true, start: 3, items: [{ runs: [{ text: 'third' }], level: 0 }, { runs: [{ text: 'fourth' }], level: 0 }] });
  assert.deepEqual(b[7], { type: 'code', text: 'const a = 1;\n\n  return a;' });
  assert.deepEqual(b[8], { type: 'rule' });
  assert.deepEqual(b[9], {
    type: 'table', rows: [
      { header: true, cells: [{ runs: [{ text: 'Name' }], align: 'left' }, { runs: [{ text: 'Qty' }], align: 'right' }, { runs: [{ text: 'Note' }], align: 'center' }] },
      { cells: [{ runs: [{ text: 'Pen' }], align: 'left' }, { runs: [{ text: '2' }], align: 'right' }, { runs: [{ text: 'blue', italic: true }], align: 'center' }] },
      { cells: [{ runs: [{ text: 'Ink | cartridge' }], align: 'left' }, { runs: [{ text: '10' }], align: 'right' }, { runs: [], align: 'center' }] },
    ],
  });
  assert.deepEqual(b[10], { type: 'paragraph', runs: [{ text: 'Quoted ', italic: true }, { text: 'text', bold: true, italic: true }, { text: ' goes on', italic: true }], indent: 1 });
  assert.deepEqual(b[11], { type: 'paragraph', runs: [{ text: 'bold italic', bold: true, italic: true }, { text: ' end' }] });
  assert.equal(b.length, 12);
});

test('csv: separator found, header row, numbers right-aligned, limits', () => {
  const res = toBlocks(Buffer.from('Name;Amount;Note\n"Smith; J.";1.234,50;"said ""hi"""\nLee;-12;\n'), 'csv');
  assert.deepEqual(res.blocks, [{
    type: 'table', rows: [
      { header: true, cells: [{ runs: [{ text: 'Name' }] }, { runs: [{ text: 'Amount' }] }, { runs: [{ text: 'Note' }] }] },
      { cells: [{ runs: [{ text: 'Smith; J.' }] }, { runs: [{ text: '1.234,50' }], align: 'right' }, { runs: [{ text: 'said "hi"' }] }] },
      { cells: [{ runs: [{ text: 'Lee' }] }, { runs: [{ text: '-12' }], align: 'right' }, { runs: [] }] },
    ],
  }]);
  assert.equal(res.landscape, false);
  const tabs = toBlocks(Buffer.from('a\tb\tc\td\te\tf\tg\n1\t2\t3\t4\t5\t6\t$7.00\n'), 'csv');
  assert.equal(tabs.blocks[0].rows[0].cells.length, 7);
  assert.equal(tabs.blocks[0].rows[1].cells[6].align, 'right');
  assert.equal(tabs.landscape, true);
  const big = toBlocks(Buffer.from(Array.from({ length: 2100 }, (_, i) => `${i},${Array.from({ length: 50 }, () => 'x').join(',')}`).join('\n')), 'csv');
  assert.equal(big.blocks[0].rows.length, 2000);
  assert.equal(big.blocks[0].rows[0].cells.length, 40);
  assert.deepEqual(big.warnings, ['Only the first 2,000 rows were kept.', 'Only the first 40 columns were kept.']);
});

test('html: safe, limited conversion', () => {
  const html = `<!DOCTYPE html><html><head><title>My &amp; page</title><style>.note { color: red }</style>
    <script>document.write("<p>injected</p>")</script></head><body>
    <!-- a comment <p>hidden</p> -->
    <h1>Welcome&nbsp;home</h1><h5>Small</h5>
    <p align="center">Text with <b>bold</b>, <em>em</em>, <u>under</u>, <code>x = 1</code> and <a href="https://example.com">link</a>
      and <a href="javascript:alert(1)">bad</a>.<br>New line &ndash; &mdash; &hellip; &rsquo;&copy;&euro;&peso;&#8364;&#x41;&eacute;&unknown;</p>
    <ul><li>One<ul><li>One A</li></ul></li><li>Two</li></ul>
    <ol start="5"><li>Five</li></ol>
    <pre>  line 1
  &lt;b&gt;line 2&lt;/b&gt;</pre>
    <hr>
    <table><thead><tr><th>H1</th><th colspan="2">H2</th></tr></thead><tbody><tr><td>a<br>b</td><td align="right">1</td><td><p>x</p><p>y</p></td></tr></tbody></table>
    <p><img src="data:image/png;base64,${PNG.toString('base64')}" alt="dot" width="100" height="50"> <img src="https://example.com/x.png" alt="remote"></p>
    <blockquote>Said once</blockquote>
    <iframe src="https://evil.example">frame</iframe><noscript>nojs</noscript>
    loose text</body></html>`;
  const res = toBlocks(Buffer.from(html), 'html');
  assert.equal(res.title, 'My & page');
  const b = res.blocks;
  assert.deepEqual(b[0], { type: 'heading', level: 1, runs: [{ text: 'Welcome home' }] });
  assert.deepEqual(b[1], { type: 'heading', level: 4, runs: [{ text: 'Small' }] });
  assert.deepEqual(b[2], {
    type: 'paragraph', align: 'center', runs: [
      { text: 'Text with ' }, { text: 'bold', bold: true }, { text: ', ' }, { text: 'em', italic: true }, { text: ', ' },
      { text: 'under', underline: true }, { text: ', ' }, { text: 'x = 1', mono: true }, { text: ' and ' },
      { text: 'link', link: 'https://example.com' }, { text: ' and bad.\nNew line – — … ’©€₱€Aé&unknown;' },
    ],
  });
  assert.deepEqual(b[3], { type: 'list', ordered: false, items: [{ runs: [{ text: 'One' }], level: 0 }, { runs: [{ text: 'One A' }], level: 1 }, { runs: [{ text: 'Two' }], level: 0 }] });
  assert.deepEqual(b[4], { type: 'list', ordered: true, start: 5, items: [{ runs: [{ text: 'Five' }], level: 0 }] });
  assert.deepEqual(b[5], { type: 'code', text: '  line 1\n  <b>line 2</b>' });
  assert.deepEqual(b[6], { type: 'rule' });
  assert.deepEqual(b[7], {
    type: 'table', borders: false, rows: [
      { header: true, cells: [{ runs: [{ text: 'H1', bold: true }] }, { runs: [{ text: 'H2', bold: true }], colspan: 2 }] },
      { cells: [{ runs: [{ text: 'a\nb' }] }, { runs: [{ text: '1' }], align: 'right' }, { runs: [{ text: 'x\ny' }] }] },
    ],
  });
  assert.deepEqual(b[8], { type: 'image', data: PNG, mime: 'image/png', width: 75, height: 37.5, alt: 'dot' });
  assert.deepEqual(b[9], { type: 'paragraph', runs: [{ text: 'remote', italic: true }] });
  assert.deepEqual(b[10], { type: 'paragraph', runs: [{ text: 'Said once' }], indent: 1 });
  assert.deepEqual(b[11], { type: 'paragraph', runs: [{ text: 'loose text' }] });
  assert.equal(b.length, 12);
  const all = JSON.stringify(b);
  for (const word of ['injected', 'hidden', 'color: red', 'frame', 'nojs']) assert.ok(!all.includes(word), word);
});

test('readZip: names, stored and deflated parts, and unsafe names refused', () => {
  const z = readZip(zip([['/a/b.txt', 'hello', { stored: true }], ['c.txt', 'world'], ['dir/', '']]));
  assert.deepEqual(z.names, ['a/b.txt', 'c.txt']);
  assert.equal(z.has('a/b.txt'), true);
  assert.equal(z.has('A/B.TXT'), true, 'part names are not case-sensitive');
  assert.equal(z.read('a/b.txt').toString(), 'hello');
  assert.equal(z.read('c.txt').toString(), 'world');
  assert.throws(() => z.read('missing.txt'), /missing/);
  assert.throws(() => readZip(zip([['../evil.txt', 'x']])), /unsafe name/);
  assert.throws(() => readZip(zip([['word/../../evil.txt', 'x']])), /unsafe name/);
  assert.throws(() => readZip(Buffer.from('PK not really')), /damaged/);
  // Files made by server/zip.js read back too.
  const made = readZip(zipFiles([{ name: 'note.txt', buffer: Buffer.from('from zipFiles'), type: 'text/plain' }, { name: 'pic.png', buffer: PNG, type: 'image/png' }]));
  assert.equal(made.read('note.txt').toString(), 'from zipFiles');
  assert.deepEqual(made.read('pic.png'), PNG);
});

test('readZip: zip bombs stop at the limits', () => {
  const big = Buffer.alloc(5 * 1024 * 1024, 0x41); // 5 MB of "A" packs into a few KB
  const honest = zip([['bomb.xml', big]]);
  assert.ok(honest.length < 20000);
  assert.throws(() => readZip(honest, { maxEntryBytes: 1024 * 1024 }).read('bomb.xml'), /far more data/);
  // The directory lies about the size: inflating itself stops at the limit.
  const liar = zip([['bomb.xml', big, { size: 100 }]]);
  assert.throws(() => readZip(liar, { maxEntryBytes: 1024 * 1024 }).read('bomb.xml'), /far more data/);
  // Several parts under the per-part limit, over the total.
  const many = zip([['a', big], ['b', big], ['c', big]]);
  const z = readZip(many, { maxEntryBytes: 6 * 1024 * 1024, maxTotalBytes: 12 * 1024 * 1024 });
  z.read('a');
  z.read('b');
  assert.throws(() => z.read('c'), /far more data/);
  assert.throws(() => readZip(zip([['a', 'x'], ['b', 'y'], ['c', 'z']]), { maxEntries: 2 }), /more than the 2/);
  // Through toBlocks, the message is for the user.
  const doc = zip([['word/document.xml', Buffer.concat([Buffer.from(`<w:document ${W}><w:body><w:p><w:r><w:t>`), big])]]);
  assert.ok(toBlocks(doc, 'docx').blocks.length === 1, 'within the default limits it reads');
});

test('readZip: encrypted entries, ZIP64 and unknown methods are refused', () => {
  assert.throws(() => readZip(zip([['secret.xml', 'x', { flags: 1 }]])), /protected with a password/);
  assert.throws(() => toBlocks(zip([['word/document.xml', 'x', { flags: 1 }]]), 'docx', { fileName: 'pay.docx' }), /“pay\.docx” is protected with a password/);
  const z64 = zip([['a', 'x']]);
  z64.writeUInt16LE(0xffff, z64.length - 22 + 10);
  assert.throws(() => readZip(z64), /ZIP64/);
  const bz = zip([['a', 'x', { stored: true }]]);
  bz.writeUInt16LE(12, 8); // the local header: bzip2
  bz.writeUInt16LE(12, 30 + 1 + 1 + 10); // the central directory entry
  assert.throws(() => readZip(bz).read('a'), /method ATLAS cannot unpack/);
});

test('parseXml: a small tree, entities, CDATA, comments; a DOCTYPE is never read', () => {
  const t = parseXml(`<?xml version="1.0"?><!-- c --><w:doc a='1' b="x &amp; y &#65;&#x42;"><w:p>Hi &lt;there&gt; <![CDATA[<raw> & ]]><w:br/></w:p><e/></w:doc>`);
  assert.deepEqual(t, {
    name: 'w:doc', attrs: { a: '1', b: 'x & y AB' }, children: [
      { name: 'w:p', attrs: {}, children: ['Hi <there> ', '<raw> & ', { name: 'w:br', attrs: {}, children: [] }] },
      { name: 'e', attrs: {}, children: [] },
    ],
  });
  const laughs = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;"><!ENTITY xxe SYSTEM "file:///etc/passwd"><!ENTITY gt2 "a > b">]><root>&lol2; &xxe; &amp;</root>`;
  assert.deepEqual(parseXml(laughs), { name: 'root', attrs: {}, children: ['&lol2; &xxe; &'] });
  // Through a document: the entity stays as written.
  const doc = zip([['word/document.xml', `<!DOCTYPE w [<!ENTITY e "EXPANDED">]><w:document ${W}><w:body>${p(r('&e;'))}</w:body></w:document>`]]);
  assert.deepEqual(bare(toBlocks(doc, 'docx').blocks, 11), [{ type: 'paragraph', runs: [{ text: '&e;' }] }]);
  assert.throws(() => parseXml('no tags'), /not an XML document/);
  // Lenient with a closing tag that does not match.
  assert.deepEqual(parseXml('<a><b>x</c></b></a>'), { name: 'a', attrs: {}, children: [{ name: 'b', attrs: {}, children: ['x'] }] });
});

test('parseXml: a 10 MB part parses quickly', () => {
  const para = '<w:p><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Some text &amp; more text in a run. </w:t></w:r></w:p>';
  const xml = `<w:document><w:body>${para.repeat(Math.ceil((10 * 1024 * 1024) / para.length))}</w:body></w:document>`;
  const t0 = Date.now();
  const tree = parseXml(xml);
  const ms = Date.now() - t0;
  assert.ok(tree.children[0].children.length > 60000);
  assert.ok(ms < 5000, `took ${ms} ms`);
  // Deep nesting does not overflow the stack.
  const deep = `${'<a>'.repeat(50000)}x${'</a>'.repeat(50000)}`;
  assert.equal(parseXml(deep).name, 'a');
  const nested = (n) => zip([['word/document.xml', `<w:document ${W}><w:body>${'<w:sdt><w:sdtContent>'.repeat(n)}${p(r('deep'))}</w:body></w:document>`]]);
  assert.deepEqual(bare(toBlocks(nested(400), 'docx').blocks, 11), [{ type: 'paragraph', runs: [{ text: 'deep' }] }]);
  assert.ok(Array.isArray(toBlocks(nested(5000), 'docx').blocks), 'past 1,000 levels the rest is flattened, without a crash');
});

test('xlsx number formats: shown as Excel shows them (QA 0.65.1)', async () => {
  const { formatExcel } = await import('../server/pdf/xlsx-format.js');
  const cases = [
    [0.12345, '0%', '12%'], [1234.5, '#,##0.00', '1,234.50'], [1234.5, '"₱"#,##0.00', '₱1,234.50'], [1234.5, '[$₱-3409]#,##0.00', '₱1,234.50'],
    [46096, 'dd/mm/yyyy', '15/03/2026'], [46096, 'mmm d, yyyy', 'Mar 15, 2026'], [46096, 'dddd, mmmm d', 'Sunday, March 15'],
    [46096.5625, 'h:mm AM/PM', '1:30 PM'], [1.5, '[h]:mm', '36:00'], [-1234.5, '#,##0.00;(#,##0.00)', '(1,234.50)'], [-5, '0.0', '-5.0'],
    [0, '#,##0.00;(#,##0.00);"-"', '-'], [1234567, '#,##0,', '1,235'], [5, '00', '05'], [0.5, '0.0%', '50.0%'],
  ];
  for (const [n, code, shown] of cases) assert.equal(formatExcel(n, code), shown, code);
  for (const code of ['General', '@', '0.00E+00', '# ?/?', '[>100]0']) assert.equal(formatExcel(12, code), null, `${code}: the plain number instead`);
});

// Node 20's TextDecoder('windows-1252') reads Latin-1 (0x80-0x9F as control characters): ATLAS
// decodes Windows-1252 itself, the same on every Node.
test('Windows-1252 is decoded by ATLAS, the same on every Node.js', async () => {
  const { decodeCp1252, decodeAs, isCp1252Label } = await import('../server/pdf/cp1252.js');
  assert.equal(decodeCp1252(Buffer.from([0x80, 0x20, 0x93, 0x51, 0x94, 0x96, 0x97, 0x85, 0x99, 0x8c, 0x9f, 0xe9])), '€ “Q”–—…™ŒŸé');
  assert.equal(decodeCp1252(Buffer.from([0x81, 0x8d, 0x8f, 0x90, 0x9d])), '\x81\x8d\x8f\x90\x9d', 'the five unassigned bytes stay as they are (WHATWG)');
  for (const l of ['windows-1252', 'ISO-8859-1', 'latin1', 'us-ascii']) assert.ok(isCp1252Label(l), l);
  assert.equal(decodeAs('iso-8859-1', Buffer.from([0x80])), '€');
  assert.equal(decodeAs('utf-8', Buffer.from('é')), 'é');
  assert.throws(() => decodeAs('no-such-charset', Buffer.from('x')));
});

// ---------- 0.89: the PDF keeps the file's text and design ----------
const ARIMO = fs.readFileSync(new URL('../server/pdf/fonts/Arimo-Regular.ttf', import.meta.url));
const FONT_KEY = '{1A2B3C4D-5E6F-7081-92A3-B4C5D6E7F809}';
// Word's scrambling of an embedded font (fonts.js deobfuscateOdttf undoes it).
const odttf = (font, key) => {
  const k = Buffer.from(key.replace(/[^0-9a-f]/gi, ''), 'hex').reverse();
  const out = Buffer.from(font);
  for (let i = 0; i < 32; i++) out[i] ^= k[i % 16];
  return out;
};
const pdfText = (pdf) => {
  const doc = readPdf(pdf);
  return Array.from({ length: doc.pageCount }, (_, i) => renderPage(doc, i).runs.map((x) => x.text).join(' ')).join('\n');
};
// The page's drawing operators, inflated.
const ops = (pdf) => {
  const s = pdf.toString('latin1');
  let out = '';
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const end = s.indexOf('endstream', m.index);
    try { out += inflateSync(pdf.subarray(m.index + m[0].length, end)).toString('latin1'); } catch { /* not compressed or not content */ }
  }
  return out;
};

test('docx to PDF: an embedded font is written into the PDF, cut down and searchable; a font CORE lacks is replaced and every character kept', () => {
  const body = p(r('Hello brand', '<w:rFonts w:ascii="Brand Sans" w:hAnsi="Brand Sans"/>'))
    + p(r('Привет Ζωή łódź', '<w:rFonts w:ascii="Fancy Script" w:hAnsi="Fancy Script"/><w:color w:val="C00000"/><w:sz w:val="28"/><w:highlight w:val="yellow"/>'))
    + '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1080" w:header="360" w:footer="360"/></w:sectPr>';
  const buf = docx(body, {
    extraRels: [['rIdF', 'fontTable', 'fontTable.xml']],
    files: [
      ['word/fontTable.xml', `<w:fonts ${W}><w:font w:name="Brand Sans"><w:embedRegular r:id="rIdE" w:fontKey="${FONT_KEY}"/></w:font></w:fonts>`],
      ['word/_rels/fontTable.xml.rels', rels([['rIdE', 'font', 'fonts/font1.odttf']])],
      ['word/fonts/font1.odttf', odttf(ARIMO, FONT_KEY)],
    ],
  });
  const res = convert(buf, 'docx', { fileName: 'brand.docx' });
  assert.equal(res.fonts.length, 1);
  assert.equal(res.fonts[0].family, 'Brand Sans');
  assert.deepEqual(res.fonts[0].data.subarray(0, 64), ARIMO.subarray(0, 64), 'unscrambled');
  assert.deepEqual(res.page.margins, { top: 36, right: 54, bottom: 36, left: 54 });
  const out = docToPdf(res, { size: 'a4', margin: 20 });
  const doc = readPdf(out.pdf);
  assert.deepEqual([doc.pages[0].width, doc.pages[0].height], [612, 792], 'the document\'s Letter page, not the A4 asked for');
  const text = pdfText(out.pdf);
  assert.match(text, /Hello brand/);
  assert.match(text, /Привет Ζωή łódź/);
  assert.doesNotMatch(text, /\?/);
  assert.deepEqual(out.missing, []);
  const s = out.pdf.toString('latin1');
  assert.match(s, /\/FontFile2/);
  assert.match(s, /\/ToUnicode/);
  const len = Number(s.match(/\/Length1 (\d+)/)[1]);
  assert.ok(len < ARIMO.length / 2, `cut down: ${len} of ${ARIMO.length} bytes`);
  assert.ok(layoutNotes(out).some((n) => /Fancy Script/.test(n)), 'says which font was replaced');
  assert.ok(!layoutNotes(out).some((n) => /Brand Sans/.test(n)), 'not the one in the file');
  const drawn = ops(out.pdf);
  assert.match(drawn, /0\.753 0 0 rg|0\.75\d* 0 0 rg/, 'the run\'s red');
  assert.match(drawn, /1 1 0 rg/, 'its yellow highlight');
  assert.match(drawn, / 14 Tf/, 'its 14 pt size');
});

test('xlsx to PDF: cell fills, borders and column widths are kept', () => {
  const buf = zip([
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', '<workbook xmlns="m" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Fees" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId8', 'styles', 'styles.xml']])],
    ['xl/styles.xml', `<styleSheet><fonts><font/><font><b/><color rgb="FFFFFFFF"/></font></fonts>
      <fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F4E79"/></patternFill></fill></fills>
      <borders><border/><border><left style="thin"><color rgb="FF000000"/></left><right style="thin"/><top style="thin"/><bottom style="medium"/></border></borders>
      <cellXfs><xf/><xf fontId="1" fillId="2" borderId="1" applyFill="1" applyBorder="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="30" customWidth="1"/></cols><sheetData>
      <row r="1"><c r="A1" t="inlineStr" s="1"><is><t>Item</t></is></c><c r="B1" t="inlineStr" s="1"><is><t>Fee</t></is></c></row>
      <row r="2"><c r="A2" t="inlineStr"><is><t>Tuition</t></is></c><c r="B2"><v>1200</v></c></row></sheetData></worksheet>`],
  ]);
  const res = convert(buf, 'xlsx', { fileName: 'fees.xlsx' });
  const table = res.blocks.find((b) => b.type === 'table');
  assert.ok(table, JSON.stringify(res.blocks.map((b) => b.type)));
  const head = table.rows[0].cells[0];
  assert.deepEqual(head.bg.map((v) => Math.round(v * 255)), [0x1f, 0x4e, 0x79]);
  assert.deepEqual(head.runs[0].color.map((v) => Math.round(v * 255)), [255, 255, 255]);
  assert.deepEqual(table.borders, [0, 0, 0], 'the sheet\'s own borders, in their colour');
  assert.equal(head.border, undefined, 'on the cells that have them');
  assert.equal(table.rows[1].cells[0].border, false, 'and not on those that do not');
  assert.ok(table.widthsPt[0] > table.widthsPt[1] * 2, `the wide first column: ${table.widthsPt}`);
  const out = docToPdf(res, {});
  assert.match(pdfText(out.pdf), /Tuition/);
  assert.match(ops(out.pdf), /0\.122 0\.306 0\.475 rg|0\.12\d* 0\.30\d* 0\.47\d* rg/, 'the fill drawn');
});

test('html to PDF: colours and sizes from the page\'s CSS are kept', () => {
  const res = convert(Buffer.from('<html><head><style>.note { color: #0a7d32; font-size: 18pt } p.box { background: #fff3cd }</style></head><body><p class="note">Green note</p><p class="box">Boxed</p></body></html>'), 'html', { fileName: 'page.html' });
  const run = res.blocks.flatMap((b) => b.runs || []).find((x) => x.text === 'Green note');
  assert.deepEqual(run.color.map((v) => Math.round(v * 255)), [0x0a, 0x7d, 0x32]);
  assert.equal(run.size, 18);
});

test('a gradient is written as a PDF shading; a damaged picture is left out with a note, the rest kept', () => {
  const c = new Content();
  c.save().rect(0, 0, 100, 50, { fill: false, stroke: false }).raw('W n').gradient(0, 0, 100, 0, [{ pos: 0, rgb: [1, 0, 0] }, { pos: 0.5, rgb: [0, 1, 0] }, { pos: 1, rgb: [0, 0, 1] }]).restore();
  const w = new PdfWriter({});
  w.addContentPage(c, [200, 200]);
  const s = w.toBuffer().toString('latin1');
  assert.match(s, /\/ShadingType 2/);
  assert.match(s, /\/FunctionType 3/, 'three stops: a stitching function');
  assert.match(s, /\/Shading <<\s*\/Sh1/);
  const broken = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
  const out = docToPdf({ blocks: [{ type: 'paragraph', runs: [{ text: 'Before' }] }, { type: 'image', data: broken, mime: 'image/jpeg', width: 50, height: 50 }, { type: 'paragraph', runs: [{ text: 'After' }] }] });
  assert.match(pdfText(out.pdf), /Before[\s\S]*After/);
  assert.deepEqual(out.notes, ['A picture in this file is damaged and was left out.']);
});

test('rtf to PDF: colours, sizes, fonts and page margins are kept', () => {
  const rtf = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}{\\f1 Georgia;}}{\\colortbl;\\red200\\green0\\blue0;}\\paperw11906\\paperh16838\\margl720\\margr720\\margt1440\\margb1440 {\\f1\\fs32\\cf1 Big red}\\par Normal\\par}';
  const res = convert(Buffer.from(rtf), 'rtf', { fileName: 'letter.rtf' });
  const run = res.blocks.flatMap((b) => b.runs || []).find((x) => x.text.includes('Big red'));
  assert.equal(run.size, 16);
  assert.equal(run.font, 'Georgia');
  assert.deepEqual(run.color.map((v) => Math.round(v * 255)), [200, 0, 0]);
  assert.deepEqual([Math.round(res.page.width), Math.round(res.page.height)], [595, 842]);
  assert.deepEqual(res.page.margins, { top: 72, right: 36, bottom: 72, left: 36 });
});

test('docx: a built-in heading or title the file names but does not define is still a heading, in Word\'s look', () => {
  const res = convert(docx(p(r('The title'), '<w:pStyle w:val="Title"/>') + p(r('Big part'), '<w:pStyle w:val="Heading1"/>') + p(r('Small part'), '<w:pStyle w:val="Heading2"/>') + p(r('Text'), '<w:pStyle w:val="NoSuchStyle"/>')), 'docx', { fileName: 'plain.docx' });
  const b = res.blocks.filter((x) => x.runs?.length);
  assert.deepEqual(b.map((x) => [x.type, x.level]), [['heading', 1], ['heading', 1], ['heading', 2], ['paragraph', undefined]]);
  assert.deepEqual(b.map((x) => x.runs[0].size), [28, 16, 13, 10]);
  assert.deepEqual(b[1].runs[0].color, [0.184, 0.329, 0.588], 'Word\'s heading blue');
});

// ---------- 0.89 bug hunt ----------
const PHOTO = fs.readFileSync(new URL('../scripts/fixtures/profile-sample.jpg', import.meta.url));

test('layout: a word longer than the line after other words is cut to fit; so is a wide picture after text', () => {
  const g = { size: 'a4', margin: 20 };
  const long = docToPdf({ blocks: [{ type: 'paragraph', runs: [{ text: `See ${'x'.repeat(150)}` }] }] }, g);
  const right = 595.28 - 56.69;
  for (const r of renderPage(readPdf(long.pdf), 0).runs) assert.ok(r.x + r.width <= right + 0.5, `${r.text.length} letters end at ${r.x + r.width}`);
  const pic = docToPdf({ blocks: [{ type: 'paragraph', runs: [{ text: 'Figure 1: ' }, { text: '￼', image: { data: PHOTO, width: 600, height: 100 } }] }] }, g);
  const [, w, x] = ops(pic.pdf).match(/q ([\d.]+) 0 0 [\d.]+ ([\d.]+) [\d.]+ cm \/Im1 Do Q/);
  assert.ok(Number(x) + Number(w) <= right + 0.5, `the picture ends at ${Number(x) + Number(w)}`);
});

test('layout: a picture behind the text (a letterhead in the header) is drawn under the body text', () => {
  const out = docToPdf({
    blocks: [{ type: 'paragraph', runs: [{ text: 'Dear parent' }] }],
    header: [{ type: 'image', data: PHOTO, mime: 'image/jpeg', width: 595, height: 842, float: { x: 0, y: 0, fromX: 'page', fromY: 'page', behind: true } }],
  }, { size: 'a4' });
  const drawn = ops(out.pdf);
  assert.ok(drawn.indexOf('Do Q') < drawn.indexOf('BT'), 'the picture first, then the text over it');
});

test('writer: fake bold outlines only its own text, in the text\'s colour', () => {
  const face = bundledFace('arimo').face;
  const c = new Content();
  c.save().color(1, 1, 1).glyphs(10, 10, face, 12, [face.gid(65)], ['A'], { fakeBold: true }).restore();
  c.glyphs(10, 30, face, 12, [face.gid(66)], ['B']);
  const s = c.toBuffer().toString('latin1');
  assert.match(s, /q 1 1 1 RG 2 Tr [\d.]+ w BT [^\n]* ET Q/);
  assert.doesNotMatch(s.slice(s.lastIndexOf('BT')), /Tr/);
});

test('html: inner <strong> beats an outer font-weight: normal; an unclosed <p> or <td> does not pass its look on', () => {
  const blocks = (h) => convert(Buffer.from(h), 'html', { fileName: 'x.html' }).blocks;
  assert.deepEqual(blocks('<table><tr><td style="font-weight:normal">Total: <strong>P1,000</strong></td></tr></table>')[0].rows[0].cells[0].runs, [{ text: 'Total: ' }, { text: 'P1,000', bold: true }]);
  assert.deepEqual(blocks('<style>p { font-style: normal }</style><p>An <em>important</em> word</p>')[0].runs[1], { text: 'important', italic: true });
  assert.deepEqual(blocks('<p style="color:red">Warning<p>Normal text').map((b) => b.runs), [[{ text: 'Warning', color: [1, 0, 0] }], [{ text: 'Normal text' }]]);
  assert.deepEqual(blocks('<table><tr><td style="font-size:20px">A<td>B</table>')[0].rows[0].cells[1].runs, [{ text: 'B' }]);
});

test('docx: a picture left out of a header is said, as one in the body is', () => {
  const EMF = Buffer.concat([Buffer.from([0x01, 0x00, 0x00, 0x00]), Buffer.alloc(24, 3)]);
  const res = convert(docx(p(r('Body')) + '<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/></w:sectPr>', {
    extraRels: [['rIdH', 'header', 'header1.xml']],
    files: [['word/header1.xml', `<w:hdr ${W}>${p(drawing('rIdP', 914400, 457200, 'Logo'))}</w:hdr>`], ['word/_rels/header1.xml.rels', rels([['rIdP', 'image', 'media/logo.emf']])], ['word/media/logo.emf', EMF]],
  }), 'docx', { fileName: 'letter.docx' });
  assert.ok(res.warnings.some((w) => /1 picture in a format a PDF cannot hold/.test(w)), JSON.stringify(res.warnings));
});

test('pptx: a run with its own colour shows even when its level hides text (noFill)', () => {
  const slide = `<p:sld ${PML}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>
    <p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr><a:noFill/></a:defRPr></a:lvl1pPr></a:lstStyle>${ap(ar('Shown', '<a:rPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr>') + ar(' hidden'))}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const res = convert(pptxPackage([[slide]]), 'pptx', { fileName: 'deck.pptx' });
  const shape = res.blocks[0].shapes.find((s) => s.text);
  assert.equal(shapeText(shape), 'Shown');
});

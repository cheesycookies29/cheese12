// Files are read in one pass: the time to read one grows with its size, not with the square of it.
// ATLAS answers nobody while it reads a file, so each of these small files must be read at once.
// (LIMIT is generous for a slow machine; before the one-pass readers each took 5 seconds or more.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractText, xmlText } from '../server/documents-text.js';
import { htmlToText, parseXml } from '../server/moodle-formats.js';
import { toBlocks, readZip } from '../server/pdf/office.js';
import { readPdf } from '../server/pdf/reader.js';
import { docToPdf } from '../server/pdf/layout.js';
import { zipFiles } from '../server/zip.js';
import { dropBetween, elementBodies, replaceElements, replaceLinks, stripTags } from '../server/text-scan.js';

const LIMIT = 2500;
const quick = (what, f) => {
  const t = performance.now();
  try {
    f();
  } catch (err) {
    assert.ok(err.status || err.message, what); // refusing the file is fine; taking long is not
  }
  const ms = performance.now() - t;
  assert.ok(ms < LIMIT, `${what}: ${Math.round(ms)} ms`);
};
const TAGS = ['<', '<a ', '<a href="', '<a href="">', '<img ', '<script ', '<head>', '<w:tab ', '<title>', '<svg>', '<style>', '&', ' ', 'a', 'a='];

test('the words of a file for search: unfinished tags do not hold ATLAS up', () => {
  for (const t of TAGS) quick(`xml ${t}`, () => extractText(Buffer.from(t.repeat(300_000 / t.length)), 'xml'));
  const part = zipFiles([{ name: 'word/document.xml', buffer: Buffer.from('<'.repeat(400_000)) }], { paths: true });
  assert.ok(part.length < 2000);
  quick('docx', () => extractText(part, 'docx'));
});

test('Moodle questions: unfinished tags, links and attributes do not hold ATLAS up', () => {
  for (const t of TAGS) {
    quick(`html ${t}`, () => htmlToText(t.repeat(300_000 / t.length)));
    quick(`html ${t} >`, () => htmlToText(`${t.repeat(300_000 / t.length)}>`));
    quick(`plain ${t}`, () => htmlToText(t.repeat(300_000 / t.length), 'plain_text'));
  }
  for (const t of ['x', 'x"', 'x ', '=']) quick(`attributes ${t}`, () => parseXml(`<quiz ${t.repeat(300_000 / t.length)}></quiz>`));
});

test('PDF Studio: web pages, Markdown and text are read in one pass, and a very long word is cut quickly', () => {
  for (const t of [...TAGS, '[', '[a](', '[a](data:', '@media', '/*', 'a{', '`', '*a ']) {
    quick(`html ${t}`, () => toBlocks(Buffer.from(`<p>${t.repeat(100_000 / t.length)}`), 'html'));
    quick(`style ${t}`, () => toBlocks(Buffer.from(`<style>${t.repeat(100_000 / t.length)}</style>`), 'html'));
    quick(`md ${t}`, () => toBlocks(Buffer.from(`# a${t.repeat(100_000 / t.length)}x`), 'md'));
  }
  quick('txt spaces', () => toBlocks(Buffer.from(`a${' '.repeat(300_000)}x`), 'txt'));
  quick('long word', () => docToPdf({ blocks: [{ type: 'paragraph', runs: [{ text: 'a'.repeat(400_000) }] }] }));
});

test('PDF Studio: many unfinished trailers in a damaged PDF are read once', () => {
  const start = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R>>endobj\n';
  quick('trailers', () => readPdf(Buffer.from(start + 'trailer<</A('.repeat(16_000), 'latin1')));
});

test('a ZIP part is unpacked again when it is no longer kept, and counts once toward the limit', () => {
  const MB = 1024 * 1024;
  const zip = readZip(zipFiles([1, 2, 3].map((n) => ({ name: `f${n}.bin`, buffer: Buffer.alloc(30 * MB, n) }))), { maxTotalBytes: 95 * MB });
  for (const n of [1, 2, 3, 1, 2, 3]) {
    const part = zip.read(`f${n}.bin`);
    assert.equal(part.length, 30 * MB);
    assert.equal(part[part.length - 1], n);
  }
  const small = readZip(zipFiles([1, 2].map((n) => ({ name: `f${n}.bin`, buffer: Buffer.alloc(30 * MB, n) }))), { maxTotalBytes: 40 * MB });
  small.read('f1.bin');
  assert.throws(() => small.read('f2.bin'), /unpacks to far more data/);
});

test('the one-pass helpers read ordinary text as before', () => {
  assert.equal(xmlText('<w:p><w:t>Niño</w:t><w:tab/><w:t>R&amp;D &lt;1&gt;</w:t></w:p> 2 < 3'), 'Niño R&D <1> 2 < 3');
  assert.equal(stripTags('a <b>c</b> <> 1 < 2'), 'a c <> 1 < 2');
  assert.equal(replaceElements('a<script>x</script >b<style>c', ['script', 'style'], () => '-'), 'a-b<style>c');
  assert.equal(replaceElements('a<video>c', ['video'], () => '-', { toEnd: true }), 'a-');
  assert.equal(replaceLinks('<a name=x>t</a> <a class="k" href=\'http://a/>b\' id=1>go <b>on</b></a>.', (h, l) => `[${h}|${l}]`), '<a name=x>t</a> [http://a/>b|go <b>on</b>].');
  assert.deepEqual([...elementBodies('<title>One</title><p><title a="b">Two</title><title>', 'title')], ['One', 'Two']);
  assert.equal(dropBetween('a/* b */c/* d', '/*', '*/'), 'ac');
  assert.equal(htmlToText('<p>See <a href="https://a.test/x">the page</a>.</p><ul><li>one<li>two</ul>').text, 'See the page (https://a.test/x).\n\n• one\n• two');
  assert.deepEqual(parseXml('<q type="essay" n = \'2\' __proto__="x"/>').children[0].attrs, { type: 'essay', n: '2' });
});

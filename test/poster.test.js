// The reception QR poster's PDF (0.75.3, public/js/poster.js): a one-page PDF around one JPEG,
// written without a library. CORE's own PDF reader (server/pdf/reader.js, PDF Studio) must open it:
// one page of the right size whose only content is the image, which comes back byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { imagePdf, POSTER_SIZES, POSTER_HOWTO, fitName, LEGATI } from '../public/js/poster.js';
import { readPdf, pageJpeg } from '../server/pdf/reader.js';

// A tiny but real baseline JPEG (1 x 1 pixel, white).
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64',
);

test('the poster PDF opens in CORE\'s PDF reader: one page, A4 or A5, the image as it was', () => {
  for (const [size, { pt }] of Object.entries(POSTER_SIZES)) {
    const pdf = Buffer.from(imagePdf(new Uint8Array(JPEG), 1, 1, pt));
    assert.equal(pdf.subarray(0, 8).toString('latin1'), '%PDF-1.4');
    assert.match(pdf.subarray(-6).toString('latin1'), /%%EOF\n$/);
    // Every cross-reference entry points at its object.
    const text = pdf.toString('latin1');
    const xref = Number(text.match(/startxref\n(\d+)\n/)[1]);
    assert.equal(text.slice(xref, xref + 4), 'xref');
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    assert.equal(offsets.length, 5);
    offsets.forEach((o, i) => assert.equal(text.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`, `object ${i + 1}`));
    const doc = readPdf(pdf);
    assert.equal(doc.pages.length, 1, size);
    const jpeg = pageJpeg(doc, 0);
    assert.ok(jpeg, 'the page is one JPEG image');
    assert.deepEqual(Buffer.from(jpeg), JPEG);
  }
});

test('the poster says what to type, by the event\'s Guest check-in switch (0.76)', () => {
  assert.equal(POSTER_HOWTO.name, 'Type your first and last name, then see your table on your phone.');
  assert.equal(POSTER_HOWTO.mobile, 'Type your surname and the last 4 digits of your mobile, then see your table on your phone.');
});

// A stand-in for a canvas: every letter is half the font size wide.
const fakeCanvas = () => ({ font: '', measureText(t) { return { width: String(t).length * Number(/(\d+)px/.exec(this.font)[1]) * 0.5 }; } });

test('0.86.2: the poster fits the event\'s name, never cutting it silently: smaller until two lines, three at the smallest, then an ellipsis', () => {
  const font = (px) => `400 ${px}px Gloock`;
  const sizes = [70, 60, 52, 46];
  // Short: the largest size, one line.
  assert.deepEqual(fitName(fakeCanvas(), 'YEP 2026', 820, sizes, font), { size: 70, lines: ['YEP 2026'] });
  // Longer: a smaller size, and every word is on the poster.
  const long = 'Lancaster Technology and Development Corporation Year-End Party 2026';
  const fit = fitName(fakeCanvas(), long, 820, sizes, font);
  assert.ok(fit.size < 70 && fit.lines.length <= 3, JSON.stringify(fit));
  assert.equal(fit.lines.join(' '), long, 'no word is dropped');
  // Far too long: three lines at the smallest size, the last ending in an ellipsis that fits.
  const huge = Array.from({ length: 40 }, (_, i) => `Word${i}`).join(' ');
  const cut = fitName(fakeCanvas(), huge, 820, sizes, font);
  assert.equal(cut.size, 46);
  assert.equal(cut.lines.length, 3);
  assert.match(cut.lines[2], /…$/);
  assert.ok(cut.lines[2].length * 46 * 0.5 <= 820, 'the ellipsis line fits');
});

test('0.86.2: a name with no spaces wider than the band is broken across lines, never run off the edge', () => {
  const sizes = [70, 60, 52, 46];
  const font = (px) => `${px}px Gloock`;
  const width = (c, line) => c.measureText(line).width;
  const one = 'LTDC-YEP2026-GRAND-CHRISTMAS-CELEBRATION'; // 39 letters: 39 x 35 = 1,365 > 820 at 70
  const c = fakeCanvas();
  const fit = fitName(c, one, 820, sizes, font);
  assert.equal(fit.size, 46, 'the smallest size before breaking the word');
  assert.ok(fit.lines.length >= 2 && fit.lines.length <= 3, JSON.stringify(fit));
  c.font = font(fit.size);
  for (const line of fit.lines) assert.ok(width(c, line) <= 820, `"${line}" fits the band`);
  assert.equal(fit.lines.join(''), one, 'every letter is on the poster');
  // A long word among short ones: still nothing wider than the band.
  const mixed = fitName(fakeCanvas(), `Gala ${'X'.repeat(60)} Night`, 820, sizes, font);
  const m = fakeCanvas();
  m.font = font(mixed.size);
  for (const line of mixed.lines) assert.ok(width(m, line) <= 820, `"${line}" fits the band`);
});

test('0.86.2: the poster wears the Legati colours and faces, as the guest page does', () => {
  const page = fs.readFileSync(new URL('../public/event.html', import.meta.url), 'utf8');
  for (const [k, v] of Object.entries({ green: '--green', goldA: '--gold-a', goldLine: '--gold-line', onGreen: '--on-green' })) {
    assert.match(page, new RegExp(`${v}: ${LEGATI[k]}[;\\s]`, 'i'), `${k} is the guest page's ${v}`);
  }
  assert.match(LEGATI.display, /^Gloock/);
  assert.match(LEGATI.head, /^Oswald/);
});

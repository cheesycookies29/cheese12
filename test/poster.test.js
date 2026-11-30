// The reception QR poster's PDF (0.75.3, public/js/poster.js): a one-page PDF around one JPEG,
// written without a library. CORE's own PDF reader (server/pdf/reader.js, PDF Studio) must open it:
// one page of the right size whose only content is the image, which comes back byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imagePdf, POSTER_SIZES, POSTER_HOWTO } from '../public/js/poster.js';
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

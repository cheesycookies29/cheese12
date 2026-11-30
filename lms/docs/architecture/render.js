// Renders atlas-architecture.svg to a PNG (twice the size, for screens) and a one-page A4 landscape
// PDF (for print). DM Sans is taken from public/fonts/ and embedded, so the result does not depend
// on the fonts installed on this computer.
//
//   node docs/architecture/render.js            (from lms/; needs Playwright with Chromium)
//
// Playwright is only for this script and the browser checks; ATLAS itself has no dependencies.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// require() rather than import: it also finds a Playwright installed globally (NODE_PATH).
const { chromium } = createRequire(import.meta.url)('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONTS = path.join(HERE, '..', '..', 'public', 'fonts');
const SVG = path.join(HERE, 'atlas-architecture.svg');

const svg = fs.readFileSync(SVG, 'utf8');
const [, vw, vh] = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/).map(Number);
const font = (file, weight) => `@font-face { font-family: "DM Sans"; font-weight: ${weight}; src: url(data:font/ttf;base64,${fs.readFileSync(path.join(FONTS, file)).toString('base64')}) format("truetype"); }`;
const fontCss = [font('DMSans-Regular.ttf', 400), font('DMSans-Medium.ttf', 500), font('DMSans-Bold.ttf', 700)].join('\n');

// One page holding the SVG; `css` sizes it for the screen or for paper.
const page = (css) => `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}
html, body { margin: 0; padding: 0; background: #fff; }
${css}</style></head><body>${svg.replace(/<\?xml[^>]*>/, '')}</body></html>`;

const browser = await chromium.launch();
try {
  // PNG: the drawing at its own size, at twice the pixels.
  const png = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2 });
  await png.setContent(page(`svg { display: block; width: ${vw}px; height: ${vh}px; }`));
  await png.evaluate(() => document.fonts.ready);
  await png.locator('svg').screenshot({ path: path.join(HERE, 'atlas-architecture.png') });

  // PDF: one A4 landscape page, 8 mm margins, the drawing scaled to fit and centred.
  const pdf = await browser.newPage();
  await pdf.setContent(page(`@page { size: A4 landscape; margin: 8mm; }
body { width: 281mm; height: 194mm; display: flex; align-items: center; justify-content: center; }
svg { display: block; width: 281mm; height: 194mm; }`));
  await pdf.evaluate(() => document.fonts.ready);
  await pdf.pdf({ path: path.join(HERE, 'atlas-architecture.pdf'), format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  console.log('Wrote atlas-architecture.png and atlas-architecture.pdf');
} finally {
  await browser.close();
}

// Renders atlas-vs-google-classroom.html to an A4 PDF next to it.
// Run: node build-pdf.js   (needs Playwright with Chromium; nothing else)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// lms/ is an ES-module package; Playwright is installed globally, so load it with require.
const { chromium } = createRequire(import.meta.url)('playwright');
const dir = path.dirname(fileURLToPath(import.meta.url));

(async () => {
  const html = path.join(dir, 'atlas-vs-google-classroom.html');
  const pdf = path.join(dir, 'atlas-vs-google-classroom.pdf');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: pdf, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await browser.close();
  console.log('Wrote ' + pdf);
})();

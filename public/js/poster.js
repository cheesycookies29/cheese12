// The reception QR poster (Corp Comm YEP tool, 0.75.3; the Legati look since 0.86.2): the guest page's QR code on a printable
// A4 poster (for the easel) or A5 card (for desks), drawn in the browser and downloaded as a PDF or
// a PNG. Drawn here, not on the server, because with the presence key on, the key is in the QR code
// and only this browser ever sees it (the server keeps its fingerprint).
//
// drawPoster(canvas, opts) draws; posterBlob(opts, 'pdf' | 'png') returns the file; imagePdf() wraps
// a JPEG in a one-page PDF (no library: one image object on one page).

// Page sizes in PDF points (1/72 inch), portrait, and the pixels drawn for them (about 200 dpi).
export const POSTER_SIZES = {
  a4: { label: 'A4 poster (easel)', pt: [595.28, 841.89], px: [1654, 2339] },
  a5: { label: 'A5 card (desk)', pt: [419.53, 595.28], px: [1166, 1654] },
};

// A one-page PDF holding one JPEG image that fills the page.
export function imagePdf(jpeg, pxW, pxH, [ptW, ptH]) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = (chunk) => {
    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const obj = (n, body) => {
    offsets[n] = length;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = length;
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  push(jpeg);
  push('\nendstream\nendobj\n');
  const draw = `q ${ptW} 0 0 ${ptH} 0 0 cm /Im1 Do Q`;
  obj(5, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const xref = length;
  push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(offsets[n]).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// Lines of text that fit `width` at the current font.
function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// What to type, by the event's Guest check-in switch (0.76): the surname and the mobile's last 4
// digits (the default), the first and last name, or (0.84) find your name by typing (0.84.8).
export const POSTER_HOWTO = Object.freeze({
  mobile: 'Type your surname and the last 4 digits of your mobile, then see your table on your phone.',
  name: 'Type your first and last name, then see your table on your phone.',
  // Pick your name (0.84): only from this QR (it carries the presence key).
  pick: 'Scan, type your name, or tap I\'m a walk-in.',
});

// The Legati look (0.86.2), as on the guest page (public/event.html): Legati Green, White and Gold,
// the Legati mark and rows of its chevrons on the band, a gold edge on the card, Gloock for display and
// Oswald for labels (served by CORE), and "Legati webapp | powered by CORE" at the foot.
export const LEGATI = Object.freeze({
  green: '#0a2c2d', goldA: '#f6e574', goldB: '#fffda5', goldLine: '#e3cf4f', onGreen: '#eef3f1', onGreenMuted: '#b4c6c4',
  surface: '#fcfbfc', border: '#d7dddb', text: '#0a2c2d', text2: '#22393a', muted: '#566b6b',
  display: "Gloock, Georgia, 'Times New Roman', serif", head: "Oswald, 'Arial Narrow', 'Roboto Condensed', sans-serif",
});
// The Legati mark (viewBox 0 0 1997 978): the gold chevron and four strokes in the ink.
const MARK = { w: 1997, h: 978, stroke: 120.2, gold: 'M722.5 510.5L1105 892.5L1486.5 510.5', ink: ['M42.5 255.5L467 680L891.5 255.5', 'M934.5 638L1528.5 44', 'M1330 269L1728 667', 'M1529.5 892.5L1953.5 468.5'] };
// CORE's mark (viewBox -266 -266 532 532): two polygons.
const CORE_MARK = [
  [-154, -262, 156, -262, 228, -190, -6, -190, -112, -84, -84, -56, 16, -156, 262, -156, 262, 156, 190, 228, 190, -6, 84, -112, -84, 56, -154, -14],
  [154, 262, -156, 262, -228, 190, 6, 190, 112, 84, 84, 56, -16, 156, -262, 156, -262, -156, -190, -228, -190, 6, -84, 112, 84, -56, 154, 14],
];
function drawMark(c, x, y, width, ink, alpha = 1) {
  const s = width / MARK.w;
  c.save();
  c.globalAlpha = alpha;
  c.translate(x, y);
  c.scale(s, s);
  c.lineWidth = MARK.stroke;
  const gold = c.createLinearGradient(680, 0, 1529, 0);
  gold.addColorStop(0, '#F7CB48');
  gold.addColorStop(0.5, '#F3E976');
  gold.addColorStop(1, '#F7CB48');
  c.strokeStyle = gold;
  c.stroke(new Path2D(MARK.gold));
  c.strokeStyle = ink;
  for (const d of MARK.ink) c.stroke(new Path2D(d));
  c.restore();
}
function drawCoreMark(c, x, y, size, fill) {
  const s = size / 532;
  c.save();
  c.translate(x + size / 2, y + size / 2);
  c.scale(s, s);
  c.fillStyle = fill;
  for (const pts of CORE_MARK) {
    c.beginPath();
    for (let i = 0; i < pts.length; i += 2) c[i ? 'lineTo' : 'moveTo'](pts[i], pts[i + 1]);
    c.closePath();
    c.fill();
  }
  c.restore();
}
// The event's name at the largest size that fits in two lines; at the smallest, three lines and an
// ellipsis on the last if it is longer still (a poster never silently loses part of the name). A word
// wider than the band (a name with no spaces) is broken across lines at the smallest size, never left
// to run off the edge.
const fitsWidth = (c, lines, width) => lines.every((l) => c.measureText(l).width <= width);
function breakLong(c, text, width) {
  return String(text).split(/\s+/).filter(Boolean).flatMap((word) => {
    if (c.measureText(word).width <= width) return [word];
    const parts = [];
    let part = '';
    for (const ch of word) {
      if (part && c.measureText(part + ch).width > width) {
        parts.push(part);
        part = ch;
      } else part += ch;
    }
    if (part) parts.push(part);
    return parts;
  }).join(' ');
}
export function fitName(c, text, width, sizes, font) {
  for (const size of sizes) {
    c.font = font(size);
    const lines = wrap(c, text, width);
    if (lines.length <= 2 && fitsWidth(c, lines, width)) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  c.font = font(size);
  const lines = wrap(c, breakLong(c, text, width), width);
  if (lines.length <= 3) return { size, lines };
  let last = lines.slice(2).join(' ');
  while (last.length > 1 && c.measureText(`${last}…`).width > width) last = last.slice(0, -1).trimEnd();
  return { size, lines: [lines[0], lines[1], `${last}…`] };
}
// Text with letter spacing where the browser draws it (canvas letterSpacing), plain elsewhere.
function spaced(c, px) {
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
}

// opts: { qr (qrcode-generator object, made), url (shown under the code), eventName, details: [lines],
//   size: 'a4' | 'a5', font (the reading face), checkIn: 'mobile' | 'name' | 'pick' }
export function drawPoster(canvas, { qr, url, eventName, details = [], size = 'a4', font = "'Segoe UI', 'DM Sans', Arial, sans-serif", checkIn = 'mobile' }) {
  const L = LEGATI;
  const [W, H] = POSTER_SIZES[size].px;
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  const u = W / 100; // 1% of the width
  const f = (weight, px, face = font) => `${weight} ${Math.round(px)}px ${face}`;
  const left = 9 * u;
  c.fillStyle = L.surface;
  c.fillRect(0, 0, W, H);
  c.textBaseline = 'alphabetic';

  // What the band holds, measured first: the kicker, the event's name, its details. The name is
  // never cut: it gets smaller until it fits in two lines (three at the smallest, then an ellipsis).
  const { size: nameSize, lines: nameLines } = fitName(c, eventName, 82 * u, [7, 6, 5.2, 4.6].map((x) => x * u), (px) => f(400, px, L.display));
  const nameLead = nameSize * 1.17;
  const detailLines = details.filter(Boolean).slice(0, 3);
  const nameTop = 14 * u + nameSize;
  const detailsTop = nameTop + (nameLines.length - 1) * nameLead + 6 * u;
  const band = Math.round(detailsTop + Math.max(0, detailLines.length - 1) * 4.2 * u + 16 * u);

  // The green band, its chevron rows faint in gold, the large mark at the right, the gold edge.
  c.fillStyle = L.green;
  c.fillRect(0, 0, W, band);
  c.save();
  c.beginPath();
  c.rect(0, 0, W, band);
  c.clip();
  const t = u * 1.5; // one chevron tile is 8t wide and 4t high
  c.strokeStyle = 'rgba(246, 229, 116, 0.07)';
  c.lineWidth = 0.6 * t;
  for (let row = 0; row * 4 * t < band + 4 * t; row++) {
    const y0 = row * 4 * t;
    c.beginPath();
    for (let x = -2 * t, i = 0; x < W + 8 * t; x += 2 * t, i++) c[i ? 'lineTo' : 'moveTo'](x, y0 + (i % 2 ? t : 3 * t));
    c.stroke();
  }
  drawMark(c, W - 24 * u, 3 * u, 36 * u, L.goldA, 0.14);
  c.restore();
  const edge = c.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, L.goldA);
  edge.addColorStop(0.5, L.goldB);
  edge.addColorStop(1, L.goldA);
  c.fillStyle = edge;
  c.fillRect(0, band - 0.5 * u, W, 0.5 * u);

  // The mark and the kicker, the event's name in Gloock, its date and venue.
  c.textAlign = 'left';
  drawMark(c, left, 6.4 * u, 8 * u, L.onGreen);
  c.fillStyle = L.goldA;
  c.font = f(500, 2.5 * u, L.head);
  spaced(c, 0.5 * u);
  c.fillText('GUEST CHECK-IN', left + 10.5 * u, 9.6 * u);
  spaced(c, 0);
  c.fillStyle = '#fcfbfc';
  c.font = f(400, nameSize, L.display);
  nameLines.forEach((line, i) => c.fillText(line, left, nameTop + i * nameLead));
  c.fillStyle = L.onGreenMuted;
  c.font = f(500, 2.9 * u);
  detailLines.forEach((line, i) => c.fillText(line, left, detailsTop + i * 4.2 * u, 82 * u));

  // The card lifted over the band: the QR code (a 4-module quiet zone), how to check in.
  c.textAlign = 'center';
  c.font = f(500, 3 * u);
  const howto = wrap(c, POSTER_HOWTO[checkIn] || POSTER_HOWTO.mobile, 66 * u).slice(0, 3);
  const cardX = 9 * u;
  const cardW = 82 * u;
  const cardY = band - 8 * u;
  const below = 31 * u; // the desk line, the address and the lockup under the card
  const textH = 5.5 * u + 3 * u + howto.length * 4.2 * u;
  const n = qr.getModuleCount();
  const box = Math.max(20 * u, Math.min(56 * u, H - cardY - below - textH - 12 * u));
  const cell = Math.floor(box / (n + 8));
  const side = cell * (n + 8);
  const cardH = Math.round(6 * u + side + 5 * u + textH + 4 * u);
  c.save();
  c.shadowColor = 'rgba(10, 44, 45, 0.16)';
  c.shadowBlur = 3.2 * u;
  c.shadowOffsetY = 1.2 * u;
  c.fillStyle = L.surface;
  c.fillRect(cardX, cardY, cardW, cardH);
  c.restore();
  c.strokeStyle = L.border;
  c.lineWidth = Math.max(2, 0.15 * u);
  c.strokeRect(cardX, cardY, cardW, cardH);
  c.fillStyle = L.goldLine;
  c.fillRect(cardX, cardY, cardW, 0.6 * u);
  const x0 = Math.round((W - side) / 2);
  const y0 = Math.round(cardY + 6 * u);
  c.fillStyle = '#ffffff';
  c.fillRect(x0, y0, side, side);
  c.fillStyle = '#0a1a1b';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) c.fillRect(x0 + (col + 4) * cell, y0 + (r + 4) * cell, cell, cell);
  let y = y0 + side + 5 * u + 4 * u;
  c.fillStyle = L.text;
  c.font = f(400, 4.8 * u, L.display);
  c.fillText('Scan with your phone camera', W / 2, y, cardW - 8 * u);
  y += 3 * u + 4 * u;
  c.fillStyle = L.text2;
  c.font = f(500, 3 * u);
  for (const line of howto) {
    c.fillText(line, W / 2, y);
    y += 4.2 * u;
  }

  // Under the card: the desk, the address for those who type it, then Legati webapp | powered by CORE.
  const foot = H - 6 * u;
  c.fillStyle = L.text2;
  c.font = f(600, 2.8 * u);
  c.fillText('If this page doesn\'t open, please go to the registration desk.', W / 2, foot - 15 * u, 90 * u);
  c.fillStyle = L.muted;
  c.font = f(500, 2.3 * u);
  c.fillText(url, W / 2, foot - 10.5 * u, 90 * u);
  // The lockup, measured then drawn centred.
  const markW = 6.4 * u;
  c.font = f(400, 3.4 * u, L.display);
  const wW = c.measureText('Legati webapp').width;
  c.font = f(500, 2 * u, L.head);
  spaced(c, 0.32 * u);
  const byW = c.measureText('POWERED BY').width;
  c.font = f(500, 2.2 * u, L.head);
  spaced(c, 0.45 * u);
  const coreW = c.measureText('CORE').width;
  const total = markW + 2 * u + wW + 2.4 * u + 2.4 * u + byW + 1.4 * u + 2.6 * u + 1 * u + coreW;
  let x = (W - total) / 2;
  const base = foot;
  c.textAlign = 'left';
  drawMark(c, x, base - 3 * u, markW, L.green);
  x += markW + 2 * u;
  spaced(c, 0);
  c.fillStyle = L.text;
  c.font = f(400, 3.4 * u, L.display);
  c.fillText('Legati webapp', x, base);
  x += wW + 2.4 * u;
  c.fillStyle = '#aebbb9';
  c.fillRect(x, base - 3 * u, Math.max(2, 0.15 * u), 3.6 * u);
  x += 2.4 * u;
  c.fillStyle = L.muted;
  c.font = f(500, 2 * u, L.head);
  spaced(c, 0.32 * u);
  c.fillText('POWERED BY', x, base - 0.3 * u);
  x += byW + 1.4 * u;
  drawCoreMark(c, x, base - 2.5 * u, 2.6 * u, L.muted);
  x += 2.6 * u + 1 * u;
  c.fillStyle = L.text2;
  c.font = f(500, 2.2 * u, L.head);
  spaced(c, 0.45 * u);
  c.fillText('CORE', x, base - 0.3 * u);
  spaced(c, 0);
  return canvas;
}

// The poster's faces, served by CORE and declared in styles.css: Gloock and Oswald (Legati), and DM
// Sans for the reading face where Segoe UI is not installed. A canvas draws with what is loaded, so
// they are loaded first.
const POSTER_FONTS = ['400 40px Gloock', '500 40px Oswald', '500 40px "DM Sans"', '600 40px "DM Sans"'];
const fontsReady = () => !document.fonts?.check || POSTER_FONTS.every((f) => document.fonts.check(f));
export async function preparePosterFonts() {
  if (!document.fonts?.load || fontsReady()) return;
  await Promise.all(POSTER_FONTS.map((f) => document.fonts.load(f).catch(() => {})));
}

// The poster drawn and ready: a canvas, fonts loaded first.
export async function posterCanvas(opts) {
  await preparePosterFonts();
  return drawPoster(document.createElement('canvas'), opts);
}

// Print (0.86.2): the poster itself, so the paper copy is the one downloaded, whatever the browser's
// "background graphics" setting, on paper of the size chosen (@page, no margins). The page prints only
// #ca-poster-print while body has ca-print-poster. With the fonts loaded (Generate QR loads them when it
// shows the code), it draws and prints at once, inside the tap: browsers that ask before printing
// without one (Safari) print straight away. Cleared after printing (afterprint, or a second after the
// dialog closes where afterprint never comes), so a later print elsewhere prints its own page.
let clearPrint = null;
export async function printPoster(opts) {
  if (!fontsReady()) await preparePosterFonts();
  clearPrint?.();
  const canvas = drawPoster(document.createElement('canvas'), opts);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Reception QR poster for ${opts.eventName || 'the event'}`);
  let box = document.getElementById('ca-poster-print');
  if (!box) {
    box = Object.assign(document.createElement('div'), { id: 'ca-poster-print' });
    document.body.prepend(box); // first, so a dialog stays the page's last element
  }
  box.replaceChildren(canvas);
  const page = Object.assign(document.createElement('style'), { id: 'ca-poster-page', textContent: `@page { size: ${opts.size === 'a5' ? 'A5' : 'A4'} portrait; margin: 0; }` });
  document.head.append(page);
  document.body.classList.add('ca-print-poster');
  let timer = 0;
  const done = () => {
    window.removeEventListener('afterprint', done);
    clearTimeout(timer);
    document.body.classList.remove('ca-print-poster');
    box.replaceChildren();
    page.remove();
    if (clearPrint === done) clearPrint = null;
  };
  clearPrint = done;
  window.addEventListener('afterprint', done);
  try {
    window.print();
  } catch (err) {
    done();
    throw err;
  }
  timer = setTimeout(done, 1000);
}

// The poster as a file: { blob, name }.
export async function posterBlob(opts, format = 'pdf') {
  const canvas = await posterCanvas(opts);
  const base = `reception-qr-${String(opts.slug || 'event').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()}-${opts.size || 'a4'}`;
  if (format === 'png') return { blob: await new Promise((res) => canvas.toBlob(res, 'image/png')), name: `${base}.png` };
  const jpg = new Uint8Array(await (await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.95))).arrayBuffer());
  const pdf = imagePdf(jpg, canvas.width, canvas.height, POSTER_SIZES[opts.size || 'a4'].pt);
  return { blob: new Blob([pdf], { type: 'application/pdf' }), name: `${base}.pdf` };
}

export function saveBlob({ blob, name }) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

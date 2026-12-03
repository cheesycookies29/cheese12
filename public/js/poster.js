// The reception QR poster (Corp Comm YEP tool, 0.75.3): the guest page's QR code on a printable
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
// digits (the default), the first and last name, or (0.84) pick your name from the list.
export const POSTER_HOWTO = Object.freeze({
  mobile: 'Type your surname and the last 4 digits of your mobile, then see your table on your phone.',
  name: 'Type your first and last name, then see your table on your phone.',
  // Pick your name (0.84): only from this QR (it carries the presence key).
  pick: 'Scan, type the first 3 letters of your surname and pick your name, or tap Walk-in.',
});

// opts: { qr (qrcode-generator object, made), url (shown under the code), eventName, details: [lines],
//   company, brand (colour), size: 'a4' | 'a5', font, checkIn: 'mobile' | 'name' | 'pick' }
export function drawPoster(canvas, { qr, url, eventName, details = [], company = '', brand = '#5d0013', size = 'a4', font = 'DM Sans, Arial, sans-serif', checkIn = 'mobile' }) {
  const [W, H] = POSTER_SIZES[size].px;
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  const u = W / 100; // 1% of the width
  const f = (weight, px) => `${weight} ${Math.round(px)}px ${font}`;
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, W, H);
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';

  // Top band: the company.
  const band = 9 * u;
  c.fillStyle = brand;
  c.fillRect(0, 0, W, band);
  c.fillStyle = '#ffffff';
  c.font = f(700, 3.4 * u);
  c.fillText(wrap(c, company, 90 * u)[0] || '', W / 2, band * 0.62);

  let y = band + 9 * u;
  c.fillStyle = brand;
  c.font = f(700, 3.2 * u);
  c.fillText('CHECK IN HERE', W / 2, y);
  y += 8 * u;
  c.fillStyle = '#111827';
  c.font = f(800, 6.4 * u);
  for (const line of wrap(c, eventName, 88 * u).slice(0, 2)) {
    c.fillText(line, W / 2, y);
    y += 7.4 * u;
  }
  c.fillStyle = '#374151';
  c.font = f(500, 3 * u);
  for (const line of details.filter(Boolean).slice(0, 3)) {
    c.fillText(line, W / 2, y);
    y += 4.4 * u;
  }

  // The QR code on a card, with a 4-module quiet zone.
  const n = qr.getModuleCount();
  const box = Math.min(60 * u, H - y - 38 * u);
  const cell = Math.floor(box / (n + 8));
  const side = cell * (n + 8);
  const x0 = Math.round((W - side) / 2);
  const y0 = Math.round(y + 2 * u);
  c.strokeStyle = '#e5e7eb';
  c.lineWidth = Math.max(2, 0.3 * u);
  c.strokeRect(x0 - 1.5 * u, y0 - 1.5 * u, side + 3 * u, side + 3 * u);
  c.fillStyle = '#111111';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) c.fillRect(x0 + (col + 4) * cell, y0 + (r + 4) * cell, cell, cell);
  y = y0 + side + 9 * u;

  c.fillStyle = '#111827';
  c.font = f(700, 4.6 * u);
  c.fillText('Scan with your phone camera', W / 2, y);
  y += 6.4 * u;
  c.fillStyle = '#374151';
  c.font = f(500, 3 * u);
  for (const line of wrap(c, POSTER_HOWTO[checkIn] || POSTER_HOWTO.mobile, 80 * u).slice(0, 3)) {
    c.fillText(line, W / 2, y);
    y += 4.2 * u;
  }

  // Bottom: the desk, and the address for those who type it.
  const foot = H - 6 * u;
  c.fillStyle = brand;
  c.fillRect(0, H - 1.6 * u, W, 1.6 * u);
  c.fillStyle = '#111827';
  c.font = f(700, 2.9 * u);
  c.fillText('If this page doesn\'t open, please go to the registration desk.', W / 2, foot - 5 * u, 94 * u);
  c.fillStyle = '#6b7280';
  c.font = f(500, 2.4 * u);
  c.fillText(url, W / 2, foot, 94 * u);
  return canvas;
}

// The poster as a file: { blob, name }.
export async function posterBlob(opts, format = 'pdf') {
  if (document.fonts?.load) {
    try {
      await Promise.all([document.fonts.load('800 40px "DM Sans"'), document.fonts.load('500 40px "DM Sans"')]);
    } catch {}
  }
  const canvas = drawPoster(document.createElement('canvas'), opts);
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

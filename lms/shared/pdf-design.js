// PDF Studio (0.88): a document's own fonts and design, as the page editor uses them. The server
// reads them out of the page (server/pdf/render.js); these turn them into what the editor offers:
// the text styles the page uses most, its colours, and which characters a font cannot write.

const hex = (rgb) => (Array.isArray(rgb) ? `#${rgb.map((v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 255).toString(16).padStart(2, '0')).join('')}` : '#111111');
export const rgbHex = hex;

// The text styles of a page, most used first: one per font, size and colour (sizes within a
// quarter point are one), with how much text uses it and a line that shows it.
export function pageStyles(runs, fonts = {}, max = 8) {
  const by = new Map();
  for (const r of runs || []) {
    if (!r || r.editable === false || !String(r.text || '').trim()) continue;
    const size = Math.round(Number(r.size) * 4) / 4;
    if (!(size > 0)) continue;
    const color = hex(r.color);
    const key = `${r.font || r.family}|${size}|${color}|${r.bold ? 1 : 0}${r.italic ? 1 : 0}`;
    const s = by.get(key);
    if (s) s.count += r.text.length;
    else {
      const f = (r.font && fonts[r.font]) || null;
      by.set(key, { font: f ? r.font : null, name: f ? f.name : { sans: 'Sans', serif: 'Serif', mono: 'Fixed' }[r.family] || 'Sans', size, color, family: r.family || 'sans', bold: Boolean(r.bold), italic: Boolean(r.italic), usable: Boolean(f && f.usable), sample: String(r.text).trim().slice(0, 40), count: r.text.length });
    }
  }
  return [...by.values()].sort((a, b) => b.count - a.count).slice(0, max);
}

// A page's colours: those of its text (most used first), then of its shapes; no white, each once.
export function pageColors(runs, fills = [], max = 10) {
  const text = new Map();
  for (const r of runs || []) {
    if (!r || !String(r.text || '').trim()) continue;
    const c = hex(r.color);
    text.set(c, (text.get(c) || 0) + r.text.length);
  }
  const out = [...text].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  for (const f of fills || []) if (f && /^#[0-9a-f]{6}$/.test(f.color) && !out.includes(f.color)) out.push(f.color);
  return out.filter((c) => c !== '#ffffff').slice(0, max);
}

// Characters that stand in for one another when a font lacks one (as the server writes them).
const ALIKE = { '’': "'", '‘': "'", "'": '’', '“': '"', '”': '"', '"': '”', '–': '-', '—': '-', '-': '‐', '‐': '-', '−': '-' };
// The characters of `text` that a document font (its `chars`) cannot write, each once. Spaces
// never count (the server leaves a space's width where the font has none). chars null: a font
// with too many characters to list, taken to have them (the server checks when it writes).
export function missingIn(chars, text, max = 12) {
  if (chars === null) return [];
  const have = new Set(chars || '');
  const out = [];
  for (const ch of String(text ?? '').normalize('NFC')) {
    if (/\s/.test(ch) || ch === '­' || have.has(ch) || (ALIKE[ch] && have.has(ALIKE[ch])) || out.includes(ch)) continue;
    out.push(ch);
    if (out.length >= max) break;
  }
  return out;
}

// The CSS for showing words in a document font: its copy loaded in the browser (`loaded`: the
// name it was loaded under), its own name, then the closest standard family.
const GENERIC = { sans: 'Helvetica, Arial, sans-serif', serif: '"Times New Roman", Times, serif', mono: '"Courier New", Courier, monospace' };
export function fontCss(font, loaded = null) {
  const names = [];
  if (loaded) names.push(`"${loaded}"`);
  if (font?.familyName && /^[A-Za-z0-9 ._-]+$/.test(font.familyName)) names.push(`"${font.familyName}"`);
  names.push(GENERIC[font?.family] || GENERIC.sans);
  return names.join(', ');
}

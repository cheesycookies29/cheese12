// PDF Studio (0.89): text in the fonts it will be drawn with.
//
// shape(text, style, book, size) splits a piece of text into segments, each in one font: the
// standard font (Helvetica, Times, Courier: { std, buf }) or an embedded one (a fonts.js Face:
// { face, gids, texts }), with its width in points. A character the chosen font lacks is drawn in the
// first bundled font that has it; only when none has it does it become "?" (and it is counted in
// `missing`, for the warning).
import { FONTS, encodeWinAnsi, widthOf, faceOf, winAnsiHas, WIN_REPLACE } from './writer.js';

// Characters that are spacing or nothing (soft hyphen, zero-width space, byte-order mark).
const INVISIBLE = new Set([0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);
const SPACES = /^[  -   　]$/u;

// The standard face for a style: { std: 'sans' | 'serif' | 'mono', bold, italic } → base font name.
export const stdFont = (std, bold, italic) => faceOf(std === 'serif' ? 'serif' : std === 'mono' ? 'mono' : 'sans', bold, italic);

// style: { font, bold, italic, mono } as a run has them. Returns { segs, w, missing: [chars] }.
export function shape(text, style, book, size) {
  const bold = Boolean(style.bold);
  const italic = Boolean(style.italic);
  const pick = book ? book.pick({ font: style.font, bold, italic, mono: style.mono }) : { face: null, std: style.mono ? 'mono' : style.serif ? 'serif' : 'sans' };
  const std = stdFont(pick.std, bold, italic);
  const fallbacks = book ? book.fallbacks(pick.std, bold, italic) : [];
  const segs = [];
  const missing = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    if (cur.std) {
      cur.buf = Buffer.from(cur.bytes);
      delete cur.bytes;
      cur.w = widthOf(cur.buf, cur.std, size);
    } else cur.w = cur.adv.reduce((a, x) => a + x, 0) * size / 1000;
    segs.push(cur);
    cur = null;
  };
  const putStd = (bytes) => {
    if (!cur || cur.std !== std) {
      flush();
      cur = { std, bytes: [] };
    }
    cur.bytes.push(...bytes);
  };
  const putFace = (f, gid, t) => {
    if (!cur || cur.face !== f.face || cur.fakeBold !== f.fakeBold || cur.fakeItalic !== f.fakeItalic) {
      flush();
      cur = { face: f.face, fakeBold: Boolean(f.fakeBold), fakeItalic: Boolean(f.fakeItalic), gids: [], texts: [], adv: [] };
    }
    cur.gids.push(gid);
    cur.texts.push(t);
    cur.adv.push(f.face.advance(gid));
  };
  // A character in a font that lacks it: the bundled fonts, then a close stand-in, then "?".
  const elsewhere = (ch, cp, own) => {
    for (const f of fallbacks) {
      const g = f.face.gid(cp);
      if (g) return putFace(f, g, ch);
    }
    const rep = WIN_REPLACE[ch];
    if (rep !== undefined) {
      for (const c of rep) put(c, c.codePointAt(0), own, true);
      return undefined;
    }
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (base !== ch && base.length === 1) return put(base, base.codePointAt(0), own, true);
    missing.push(ch);
    return put('?', 0x3f, own, true);
  };
  const put = (ch, cp, own, last = false) => {
    if (INVISIBLE.has(cp)) return undefined;
    if (SPACES.test(ch)) {
      ch = ' ';
      cp = 0x20;
    }
    if (own) {
      const g = own.face.gid(cp);
      if (g) return putFace(own, g, ch);
    } else if (winAnsiHas(cp)) return putStd(encodeWinAnsi(ch));
    if (last) {
      // A stand-in the font also lacks: the standard font's.
      if (own) return putStd(encodeWinAnsi(ch));
      return putStd(encodeWinAnsi(ch));
    }
    return elsewhere(ch, cp, own);
  };
  const own = pick.face ? pick : null;
  for (const ch of String(text ?? '').normalize('NFC')) put(ch, ch.codePointAt(0), own);
  flush();
  return { segs, w: segs.reduce((a, s) => a + s.w, 0), missing };
}

// The first `avail` points of a shaped piece and the rest (a word wider than a line is cut). At
// least one glyph goes in the first part.
export function cutSegs(segs, avail, size) {
  const head = [];
  let w = 0;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const n = s.std ? s.buf.length : s.gids.length;
    let k = 0;
    let sw = 0;
    for (; k < n; k++) {
      const cw = s.std ? widthOf(s.buf.subarray(k, k + 1), s.std, size) : (s.adv[k] * size) / 1000;
      if (w + sw + cw > avail && (head.length || k > 0)) break;
      sw += cw;
    }
    if (k === n) {
      head.push(s);
      w += s.w;
      continue;
    }
    if (k > 0) head.push(slice(s, 0, k, size));
    const rest = [slice(s, k, n, size), ...segs.slice(i + 1)];
    return { head, rest };
  }
  return { head, rest: [] };
}
// Shaped pieces of at most PIECE glyphs. A word of many thousand letters is cut line by line; from
// short pieces each cut looks at one of them, not at all that is left of the word.
const PIECE = 1000;
export function shortSegs(segs, size) {
  return segs.flatMap((s) => {
    const n = s.std ? s.buf.length : s.gids.length;
    if (n <= PIECE) return [s];
    const out = [];
    for (let a = 0; a < n; a += PIECE) out.push(slice(s, a, Math.min(n, a + PIECE), size));
    return out;
  });
}
function slice(s, a, b, size) {
  if (s.std) {
    const buf = s.buf.subarray(a, b);
    return { std: s.std, buf, w: widthOf(buf, s.std, size) };
  }
  const adv = s.adv.slice(a, b);
  return { ...s, gids: s.gids.slice(a, b), texts: s.texts.slice(a, b), adv, w: (adv.reduce((x, y) => x + y, 0) * size) / 1000 };
}

// Draws shaped segments at (x, y) on a Content; returns the x after them.
export function drawSegs(c, segs, x, y, size) {
  let at = x;
  for (const s of segs) {
    if (s.std) c.text(at, y, s.buf, s.std, size);
    else c.glyphs(at, y, s.face, size, s.gids, s.texts, { fakeBold: s.fakeBold, fakeItalic: s.fakeItalic });
    at += s.w;
  }
  return at;
}
// The text of shaped segments (for captions).
export const segsText = (segs) => segs.map((s) => (s.std ? s.buf.toString('latin1') : s.texts.join(''))).join('');

export { FONTS };

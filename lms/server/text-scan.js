// Finding tags in text that people upload (web pages, Office parts, Moodle questions), in one pass.
//
// A pattern such as /<[^>]*>/g looks harmless, but on text with many "<" and no ">" it reads to the
// end of the text from every "<": the time grows with the square of the size, and ATLAS answers
// nobody meanwhile. The helpers here give what those patterns give, reading the text once.

// f applied to the part of s where every "<" has a ">" after it; the rest cannot hold a whole tag and
// is kept as it is. Inside f, a pattern like /<name\b[^>]*>/ always ends at the next ">".
export function inTags(s, f) {
  const k = s.lastIndexOf('>') + 1;
  return k ? f(s.slice(0, k)) + s.slice(k) : s;
}
export const stripTags = (s, by = '') => inTags(s, (x) => x.replace(/<[^>]+>/g, by));

// Replaces whole elements, from <name …> to </name>, of the given names. An element that never ends
// is left alone, or with { toEnd: true } goes to the end of the text.
export function replaceElements(s, names, f, { toEnd = false } = {}) {
  const open = new RegExp(`<(${names.join('|')})\\b`, 'gi');
  const unclosed = new Set();
  let out = '';
  let at = 0;
  for (let m = open.exec(s); m; m = open.exec(s)) {
    const name = m[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const close = new RegExp(`</${name}\\s*>`, 'gi');
    close.lastIndex = open.lastIndex;
    const e = close.exec(s);
    if (!e && !toEnd) {
      unclosed.add(name); // none after here either
      continue;
    }
    const end = e ? close.lastIndex : s.length;
    out += s.slice(at, m.index) + f(s.slice(m.index, end), name);
    at = end;
    open.lastIndex = end;
  }
  return out + s.slice(at);
}

// What stands between <name …> and </name>, for each element of that name that is closed.
export function* elementBodies(s, name) {
  const open = new RegExp(`<${name}[^>]*>`, 'gi');
  const close = new RegExp(`</${name}\\s*>`, 'gi');
  const head = s.slice(0, s.lastIndexOf('>') + 1);
  for (let m = open.exec(head); m; m = open.exec(head)) {
    close.lastIndex = open.lastIndex;
    const e = close.exec(head);
    if (!e) return;
    yield head.slice(open.lastIndex, e.index);
    open.lastIndex = close.lastIndex;
  }
}

// Links: <a … href="address" …>label</a> becomes f(address, label), both as written.
export function replaceLinks(s, f) {
  const open = /<a\b/gi;
  const close = /<\/a\s*>/gi;
  let next = null; // the first </a> at or after the place last asked about
  const closeAfter = (from) => {
    if (!next || next.index < from) {
      close.lastIndex = from;
      const e = close.exec(s);
      next = e && { index: e.index, end: close.lastIndex };
    }
    return next;
  };
  let out = '';
  let at = 0;
  for (let m = open.exec(s); m; m = open.exec(s)) {
    const gt = s.indexOf('>', m.index);
    if (gt < 0) break;
    const h = /href\s*=\s*["']/i.exec(s.slice(m.index, gt));
    if (!h) {
      open.lastIndex = gt; // nor does any "<a" before that ">" have one
      continue;
    }
    const start = m.index + h.index + h[0].length;
    const quote = s.indexOf(s[start - 1], start);
    const tagEnd = quote < 0 ? -1 : s.indexOf('>', quote);
    if (tagEnd < 0) break;
    const e = closeAfter(tagEnd + 1);
    if (!e) break;
    out += s.slice(at, m.index) + f(s.slice(start, quote), s.slice(tagEnd + 1, e.index));
    at = e.end;
    open.lastIndex = e.end;
  }
  return out + s.slice(at);
}

// Drops everything from each `open` to the next `close` (comments); an unfinished one goes to the end.
export function dropBetween(s, open, close) {
  let out = '';
  let at = 0;
  for (let i = s.indexOf(open); i >= 0; i = s.indexOf(open, at)) {
    out += s.slice(at, i);
    const e = s.indexOf(close, i + open.length);
    if (e < 0) return out;
    at = e + close.length;
  }
  return out + s.slice(at);
}

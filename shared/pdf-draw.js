// PDF Studio's drawings (0.92): what the page editor's paint tools add to a page, as one kind of
// change, `draw`, shared by the editor (shown as SVG, and as a Path2D for the eyedropper) and the
// server (written into the PDF as paths, server/pdf/edits.js).
//
//   draw { kind, x, y, w, h, points?, width, color, fill?, opacity, radius? }
//     kind     pen | marker (freehand), line | arrow, rect | ellipse
//     x, y, w, h   the box it fills, in points from the top-left of the page as shown
//     points   pen, marker, line and arrow: [[u, v], …], each 0–1 across and down the box, so moving
//              changes x and y and resizing changes w and h (a line has two)
//     width    the stroke, in points (0: no outline, for a filled rect or ellipse)
//     fill     rect and ellipse: a colour inside, or null
//     opacity  0.1–1 (a marker is also multiplied, like a highlighter: what is under it stays crisp)
//     radius   rect: the corners' radius, in points
//
// Geometry is a list of segments ['M', x, y] | ['L', x, y] | ['C', x1, y1, x2, y2, x, y] | ['Z'] in
// page points from the top-left; toSvg writes them as SVG path data, the server as PDF operators.

export const DRAW_KINDS = ['pen', 'marker', 'line', 'arrow', 'rect', 'ellipse'];
export const FREEHAND = ['pen', 'marker'];
export const MAX_POINTS = 2000; // a stroke
export const MAX_PAGE_POINTS = 60000; // all the strokes of a page
export const MAX_DRAWS = 1500; // drawings on a page (a page of handwriting is many strokes), besides the other changes

const r2 = (v) => Math.round(v * 100) / 100;
// The points of a drawing in page points.
export function pagePoints(e) {
  return (e.points || []).map(([u, v]) => [e.x + u * e.w, e.y + v * e.h]);
}

// A freehand stroke through its points, smoothed: a quadratic curve from one midpoint to the next
// with the point between as its control (written as the cubic it equals).
function smooth(pts) {
  if (!pts.length) return [];
  if (pts.length === 1) return [['M', ...pts[0]], ['L', pts[0][0] + 0.01, pts[0][1]]]; // a dot (round caps)
  if (pts.length === 2) return [['M', ...pts[0]], ['L', ...pts[1]]];
  const segs = [['M', ...pts[0]]];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let from = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const q = pts[i];
    const to = mid(pts[i], pts[i + 1]);
    segs.push(['C', from[0] + (2 / 3) * (q[0] - from[0]), from[1] + (2 / 3) * (q[1] - from[1]), to[0] + (2 / 3) * (q[0] - to[0]), to[1] + (2 / 3) * (q[1] - to[1]), ...to]);
    from = to;
  }
  segs.push(['L', ...pts[pts.length - 1]]);
  return segs;
}
const K = 0.5523; // a quarter circle as one cubic
function ellipse(x, y, w, h) {
  const rx = w / 2;
  const ry = h / 2;
  const cx = x + rx;
  const cy = y + ry;
  return [['M', cx + rx, cy], ['C', cx + rx, cy + K * ry, cx + K * rx, cy + ry, cx, cy + ry], ['C', cx - K * rx, cy + ry, cx - rx, cy + K * ry, cx - rx, cy],
    ['C', cx - rx, cy - K * ry, cx - K * rx, cy - ry, cx, cy - ry], ['C', cx + K * rx, cy - ry, cx + rx, cy - K * ry, cx + rx, cy], ['Z']];
}
function roundRect(x, y, w, h, rad) {
  const r = Math.max(0, Math.min(rad || 0, w / 2, h / 2));
  if (!r) return [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
  const k = r * (1 - K);
  return [['M', x + r, y], ['L', x + w - r, y], ['C', x + w - k, y, x + w, y + k, x + w, y + r], ['L', x + w, y + h - r], ['C', x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
    ['L', x + r, y + h], ['C', x + k, y + h, x, y + h - k, x, y + h - r], ['L', x, y + r], ['C', x, y + k, x + k, y, x + r, y], ['Z']];
}
// The arrow's head: a filled triangle at the end of the line, sized to its stroke.
function arrowHead(a, b, width) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.01) return null;
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const L = Math.min(len, Math.max(6, width * 4));
  const Wd = Math.max(4, width * 3) / 2;
  const base = [b[0] - ux * L, b[1] - uy * L];
  return { base, segs: [['M', ...b], ['L', base[0] - uy * Wd, base[1] + ux * Wd], ['L', base[0] + uy * Wd, base[1] - ux * Wd], ['Z']] };
}

// { stroke: segments to stroke (or null), fill: segments to fill with `fill` (or null), head: an
// arrow's head, filled with the stroke's colour (or null) }.
export function drawGeometry(e) {
  if (e.kind === 'rect') return { stroke: e.width > 0 ? roundRect(e.x, e.y, e.w, e.h, e.radius) : null, fill: e.fill ? roundRect(e.x, e.y, e.w, e.h, e.radius) : null, head: null };
  if (e.kind === 'ellipse') return { stroke: e.width > 0 ? ellipse(e.x, e.y, e.w, e.h) : null, fill: e.fill ? ellipse(e.x, e.y, e.w, e.h) : null, head: null };
  const pts = pagePoints(e);
  if (e.kind === 'line' || e.kind === 'arrow') {
    const [a, b] = pts.length >= 2 ? pts : [[e.x, e.y], [e.x + e.w, e.y + e.h]];
    const head = e.kind === 'arrow' ? arrowHead(a, b, e.width) : null;
    // The line stops where the head begins, so its square end does not show past the point.
    return { stroke: [['M', ...a], ['L', ...(head ? head.base : b)]], fill: null, head: head?.segs || null };
  }
  return { stroke: smooth(pts), fill: null, head: null };
}

export function toSvg(segs) {
  return (segs || []).map(([op, ...v]) => `${op}${v.map(r2).join(' ')}`).join('');
}

// Whether a point (page points) touches a drawing, within `slack` points: for the eraser.
export function touches(e, px, py, slack = 4) {
  const pad = (e.width || 0) / 2 + slack;
  if (px < e.x - pad || px > e.x + e.w + pad || py < e.y - pad || py > e.y + e.h + pad) return false;
  if (e.kind === 'rect' || e.kind === 'ellipse') {
    if (e.fill) return true;
    // On its outline.
    if (e.kind === 'rect') return Math.min(Math.abs(px - e.x), Math.abs(px - e.x - e.w), Math.abs(py - e.y), Math.abs(py - e.y - e.h)) <= pad;
    const rx = e.w / 2 || 0.01;
    const ry = e.h / 2 || 0.01;
    const d = Math.hypot((px - e.x - rx) / rx, (py - e.y - ry) / ry);
    return Math.abs(d - 1) * Math.min(rx, ry) <= pad;
  }
  const pts = pagePoints(e);
  if (pts.length === 1) return Math.hypot(px - pts[0][0], py - pts[0][1]) <= pad;
  for (let i = 1; i < pts.length; i++) if (segDist(px, py, pts[i - 1], pts[i]) <= pad) return true;
  return false;
}
function segDist(px, py, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2)) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

// A drawing from points in page points (a stroke as drawn, or a line's two ends): its box, and the
// points across it. A straight stroke still has a box (at least 1 point each way).
export function fromPoints(pts) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  return { x: x0, y: y0, w, h, points: pts.map(([x, y]) => [Math.round(((x - x0) / w) * 10000) / 10000, Math.round(((y - y0) / h) * 10000) / 10000]) };
}

// A stroke with the points it does not need: those within `tol` points of the line between the
// ones kept (Ramer–Douglas–Peucker). The first and last are always kept.
export function simplify(pts, tol = 0.3) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i][0], pts[i][1], pts[a], pts[b]);
      if (d > far) (far = d), (at = i);
    }
    if (far > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

// A drawing's points after the page is turned a quarter (clockwise or not): its box is turned by
// the caller, as any box; the points across it follow.
export function turnPoints(points, clockwise) {
  return (points || []).map(([u, v]) => (clockwise ? [1 - v, u] : [v, 1 - u]));
}

const pad = (n) => String(n).padStart(2, '0');

// Local (not UTC) date/time of the machine running the app.
import { createHash } from 'node:crypto';

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localTime(d = new Date()) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Local date and time as 'YYYY-MM-DDTHH:MM' (compared as strings with due dates).
export function localDateTime(d = new Date()) {
  return `${localDate(d)}T${localTime(d)}`;
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

export function addDays(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + n));
}

export const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);

export function required(value, label) {
  if (!value) throw new HttpError(400, `${label} is required.`);
  return value;
}

// If-None-Match against a file's ETag, compared weakly as HTTP says it must be for this header
// (RFC 9110 §13.1.2): a W/ prefix is ignored, several tags may be sent, and "*" matches. Proxies that
// compress a file change its tag on the way out (Cloudflare makes it weak; others add "-gzip",
// "-br" or "-zstd" inside the quotes), so the tag coming back in is matched without those too.
export function etagMatches(header, etag) {
  if (!header || !etag) return false;
  const core = (tag) => tag.trim().replace(/^W\//, '').replace(/^"|"$/g, '').replace(/-(gzip|br|zstd|deflate)$/, '');
  const ours = core(etag);
  return String(header).split(',').some((t) => t.trim() === '*' || core(t) === ours);
}

// Academic's log (auditLog, inside the data file) keeps at most `max` everyday entries: the oldest go
// first. Entries marked kept (graduations, old records, basic education records and their views)
// are never trimmed; they are also in the sealed audit trail (server/audit.js).
export function trimAcademicLog(data, max = 20000) {
  const log = data.auditLog;
  let extra = log.length - max;
  if (extra <= 0) return;
  data.auditLog = log.filter((e) => e.kept || extra-- <= 0);
}

// ----- Two people with the same form open -----
// A form is sent back with the version (rev) of what it was opened on. When someone else saved in between, the
// save is refused, so it does not quietly put the old values back over theirs. Without a rev: not checked.
export const revOf = (value) => createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 16);
export function sameRev(rev, value, what) {
  if (rev && rev !== revOf(value)) throw new HttpError(409, `${what} changed since you opened it: someone else saved it meanwhile. Nothing of yours was saved. Open it again to see their change, then make yours.`);
}

// ----- Lookups while a page is read -----
// A page that lists rows often looks records up by id, or picks a record's rows from a long
// collection (a class's submissions, an obligation's vouchers), once per row. While a GET request is
// answered (its synchronous part, during which nothing else runs, and reading changes no record),
// such lookups build an index of the collection once and reuse it. Anywhere else, and after the
// first await, they search the collection as before, so an index is never out of date after a change.
// A collection is indexed only once it is looked up more than a few times in the same pass (making an
// index costs about as much as eight searches), and again whenever its length changes.
let pass = null; // WeakMap: collection → { n, seen: { field: lookups }, by: Map(field → Map(value → rows)) }
const INDEX_AFTER = 8;
export function readPass(fn) {
  return function readingPass(...args) {
    if (pass) return fn.apply(this, args);
    pass = new WeakMap();
    try {
      return fn.apply(this, args);
    } finally {
      pass = null;
    }
  };
}
// A change (POST, PUT, DELETE) ends any pass it runs in: what follows it searches afresh.
export function changePass(fn) {
  return function changing(...args) {
    pass = null;
    return fn.apply(this, args);
  };
}
function indexOf(list, field) {
  let e = pass.get(list);
  if (!e || e.n !== list.length) pass.set(list, (e = { n: list.length, seen: {}, by: new Map() }));
  let m = e.by.get(field);
  if (m) return m;
  if ((e.seen[field] = (e.seen[field] || 0) + 1) <= INDEX_AFTER) return null;
  m = new Map();
  for (const x of list) {
    const k = x?.[field];
    const rows = m.get(k);
    if (rows) rows.push(x);
    else m.set(k, [x]);
  }
  e.by.set(field, m);
  return m;
}
// The rows of `list` whose `field` is `value` (do not change the array returned).
export function rowsWith(list, field, value) {
  if (!Array.isArray(list)) return [];
  const m = pass && indexOf(list, field);
  return m ? m.get(value) || [] : list.filter((x) => x?.[field] === value);
}
// The first row of `list` whose `field` is `value`, as list.find would give.
export function findBy(list, field, value) {
  if (!Array.isArray(list)) return undefined;
  const m = pass && indexOf(list, field);
  return m ? m.get(value)?.[0] : list.find((x) => x?.[field] === value);
}
export const findById = (list, id) => findBy(list, 'id', id);

// ----- An index kept between requests, for collections that grow at the end -----
// Quiz attempts, submissions and notifications are added at the end of their collection and their
// keys (the activity, the person) never change on a row. appendIndex(field) keeps an index of such a
// collection by `field` across requests: rows added since the last lookup are added to it; when the
// collection is replaced, shortened or has a row removed before its end, the index is made again.
// lookup(list, value) gives the rows with that value, in the collection's order (a fresh array).
export function appendIndex(field) {
  const state = new WeakMap(); // collection → { n: rows indexed, last: the last of them, map }
  return function lookup(list, value) {
    if (!Array.isArray(list)) return [];
    let s = state.get(list);
    if (!s || list.length < s.n || (s.n && list[s.n - 1] !== s.last)) state.set(list, (s = { n: 0, last: undefined, map: new Map() }));
    for (let i = s.n; i < list.length; i++) {
      const rows = s.map.get(list[i]?.[field]);
      if (rows) rows.push(list[i]);
      else s.map.set(list[i]?.[field], [list[i]]);
    }
    s.n = list.length;
    s.last = list[list.length - 1];
    return (s.map.get(value) || []).filter((x) => x?.[field] === value);
  };
}

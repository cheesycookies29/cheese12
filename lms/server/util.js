const pad = (n) => String(n).padStart(2, '0');

// Local (not UTC) date/time of the machine running the app.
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

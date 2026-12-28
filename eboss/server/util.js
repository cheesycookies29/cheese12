import { randomBytes } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => { throw new HttpError(status, message); };
export const text = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
export const need = (v, label) => v || fail(400, `${label} is required.`);
export const newId = () => randomBytes(9).toString('base64url');
export const amount = (v, label, max = 1e10) => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n) || n < 0 || n > max) fail(400, `${label} must be a number, zero or more.`);
  return Math.round(n * 100) / 100;
};
// A JSON body never carries a key that could reach an object's prototype.
export const safeReviver = (key, value) => (['__proto__', 'constructor', 'prototype'].includes(key) ? undefined : value);

// A cell that starts like a formula is quoted, so a spreadsheet shows it instead of running it.
const cell = (v) => {
  let s = String(v ?? '');
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (rows) => `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

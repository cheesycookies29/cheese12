// Offboarding clearance in ATLAS People (HRIS request PL-060 "Allow uploads of supporting documents such as the
// clearance"; docs/council/2026-11-cbsua-requests/analysis/2026-12-02-hris-pl056-pl058-pl060.md).
// Shared by the server (server/hris-clearance.js) and the browser (the employee record's Separation & clearance card,
// People → Clearances, My HR record), so it stays free of Node and DOM APIs.
//
// A clearance per separation: the separation date and reason, the offices that must clear the person (each Cleared
// with who signed for it and the date, or Pending with a remark), and the files (the signed clearance, CS Form No. 7,
// and supporting documents). Open → Completed (every office cleared and at least one file) or Cancelled.

export const DEFAULT_CLEARANCE_OFFICES = [
  'Immediate supervisor or head of office',
  'Accounting',
  'Cashier',
  'Supply and property',
  'Library',
  'Records',
  'ICT',
  'Human Resources',
];
export const DEFAULT_SEPARATION_REASONS = [
  'Resignation',
  'Compulsory retirement',
  'Optional retirement',
  'End of appointment or contract',
  'Transfer to another agency',
  'Dropped from the rolls',
  'Dismissal',
  'Death',
  'Other',
];
export const CLEARANCE_STATUSES = [
  ['open', 'Open'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
];
export const clearanceStatusLabel = (k) => CLEARANCE_STATUSES.find(([id]) => id === k)?.[1] || k;
export const OFFICE_STATUSES = [
  ['pending', 'Pending'],
  ['cleared', 'Cleared'],
];
export const CLEARANCE_LIMITS = { offices: 30, office: 120, reasons: 30, reason: 120, name: 200, remarks: 500, note: 500, files: 20 };

// ----- Settings (People → Clearances → Settings; the Settings center) -----
export const DEFAULT_CLEARANCE_SETTINGS = { offices: [...DEFAULT_CLEARANCE_OFFICES], reasons: [...DEFAULT_SEPARATION_REASONS] };
const cleanList = (v, max, len, fallback) => {
  const out = Array.isArray(v) ? [...new Set(v.map((x) => String(x ?? '').trim().slice(0, len)).filter(Boolean))].slice(0, max) : [];
  return out.length ? out : [...fallback];
};
export function mergeClearanceSettings(s = {}) {
  const v = s && typeof s === 'object' ? s : {};
  return {
    offices: cleanList(v.offices, CLEARANCE_LIMITS.offices, CLEARANCE_LIMITS.office, DEFAULT_CLEARANCE_OFFICES),
    reasons: cleanList(v.reasons, CLEARANCE_LIMITS.reasons, CLEARANCE_LIMITS.reason, DEFAULT_SEPARATION_REASONS),
  };
}

// ----- The rules -----
// What still stops a clearance from being completed: [] when it can be.
export function whatIsLeft(c) {
  const left = [];
  const pending = (c.offices || []).filter((o) => o.status !== 'cleared');
  if (pending.length) left.push(`${pending.length} office${pending.length === 1 ? '' : 's'} still to clear: ${pending.map((o) => o.office).join(', ')}`);
  if (!(c.files || []).length) left.push('attach the signed clearance (and any supporting documents)');
  return left;
}
export const progressOf = (c) => ({ cleared: (c.offices || []).filter((o) => o.status === 'cleared').length, total: (c.offices || []).length });

// An account that goes (server/notifications.js forgetUser): no longer named by id on clearances.
export function forgetClearanceUser(data, userId) {
  if (!userId) return;
  const clear = (o, k = 'by') => {
    if (o && o[k] === userId) o[k] = null;
  };
  for (const c of data.clearances || []) {
    clear(c.started);
    clear(c.closed);
    for (const o of c.offices || []) clear(o.recorded);
    for (const f of c.files || []) clear(f, 'uploadedBy');
    (c.history || []).forEach((h) => clear(h));
  }
}

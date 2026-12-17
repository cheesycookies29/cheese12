// ATLAS Finance – what the person saw, checked before an action changes the record.
//
// A side sheet on the Finance dashboard asks "Approve DV 01-2026-11-0001 for payment: ₱124,300.00 to …?" from the
// page as it was drawn. The voucher may have been returned, edited and sent again since. So the dashboard's actions
// carry `expect` (expectFor: the record's version, amount and status when the page was read) and send it with the
// action; the action's endpoint refuses with 409 and a plain sentence when the record is no longer what was shown:
// "This voucher changed since you opened it: it is now ₱130,000.00. Check it before you decide."
//
// `expect` is optional: an action sent without it (the record's own screen, the demo, other callers) is checked by
// the endpoint's own rules only. Each field of `expect` is checked when it is given.
import { createHash } from 'node:crypto';
import { HttpError } from './util.js';
import { userCan } from '../shared/roles.js';

const round2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const peso = (x) => `₱${round2(x).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The records a dashboard action changes, by the word in its address (/api/finance/<kind>/:id/<action>).
export const EXPECT_KINDS = {
  dvs: { list: 'finDvs', noun: 'voucher', amount: (r) => r.gross },
  prs: { list: 'finPrs', noun: 'purchase request', amount: (r) => r.total },
  pos: { list: 'finPos', noun: 'purchase order', amount: (r) => r.total },
  obligations: { list: 'finObligations', noun: 'obligation request', amount: (r) => r.amount },
  ppmps: { list: 'finPpmps', noun: 'procurement plan', amount: (r) => r.total },
  realignments: { list: 'finRealignments', noun: 'realignment', amount: (r) => r.amount },
  // the items on the report, at cost (those withdrawn from it are not)
  iirusps: { list: 'finIirusps', noun: 'disposal report', amount: (r) => (r.items || []).filter((i) => i.status !== 'withdrawn').reduce((s, i) => s + (Number(i.cost) || 0), 0) },
};
const ACTION_RE = new RegExp(`^/api/finance/(${Object.keys(EXPECT_KINDS).join('|')})/:id/[^/]+$`);
const POST_RE = new RegExp(`^/api/finance/(${Object.keys(EXPECT_KINDS).join('|')})/([^/?]+)/[^/?]+$`);

// The status in words, after "it is now".
const STATUS_WORDS = {
  draft: 'a draft', submitted: 'waiting for approval', certified: 'certified', approved: 'approved', obligated: 'obligated',
  paid: 'paid', partial: 'partly delivered', delivered: 'delivered', ordered: 'ordered', cancelled: 'cancelled',
  superseded: 'replaced by a newer version', returned: 'returned', reported: 'waiting for a decision', decided: 'decided',
  rejected: 'not approved', 'not-approved': 'not approved',
};

// The record's version: any change to it (an edit, a return, a resend) gives another one.
export const versionOf = (rec) => createHash('sha256').update(JSON.stringify(rec)).digest('hex').slice(0, 16);

const recordOf = (data, kind, id) => (data[EXPECT_KINDS[kind].list] || []).find((r) => r.id === id) || null;

// What a dashboard action sends back: { version, amount, status } of the record its address names, or null.
export function expectFor(data, post) {
  const m = POST_RE.exec(String(post || ''));
  if (!m) return null;
  const rec = recordOf(data, m[1], m[2]);
  if (!rec) return null;
  return { version: versionOf(rec), amount: round2(EXPECT_KINDS[m[1]].amount(rec)), status: rec.status || '' };
}

// Refuses (409) when the record is no longer what the person saw. Nothing is said about a record the person may not
// see (the endpoint's own checks answer then), nor about one that is not there (its 404).
export function checkExpected(data, kind, id, expect, user) {
  if (!expect || typeof expect !== 'object' || !userCan(user, 'finance.view')) return;
  const rec = recordOf(data, kind, id);
  if (!rec) return;
  const k = EXPECT_KINDS[kind];
  const now = [];
  const amount = round2(k.amount(rec));
  if (expect.amount != null && round2(expect.amount) !== amount) now.push(peso(amount));
  if (expect.status != null && String(expect.status) !== String(rec.status || '')) now.push(STATUS_WORDS[rec.status] || String(rec.status || 'changed'));
  const changed = now.length || (expect.version != null && String(expect.version) !== versionOf(rec));
  if (!changed) return;
  throw new HttpError(409, `This ${k.noun} changed since you opened it${now.length ? `: it is now ${now.join(' and ')}` : ''}. Check it before you decide.`);
}

// route, with every POST action on those records (approve, certify and obligate, return, do not approve…) checking
// `body.expect` first. The handler keeps its kind (async or not: the dispatcher tells them apart).
export function withExpected(route, data) {
  return (method, pattern, access, handler, opts) => {
    const m = method === 'POST' ? ACTION_RE.exec(pattern) : null;
    if (!m) return route(method, pattern, access, handler, opts);
    const check = (a) => checkExpected(data(), m[1], a.params?.id, a.body?.expect, a.user);
    const wrapped = handler.constructor.name === 'AsyncFunction'
      ? async (a) => { check(a); return handler(a); }
      : (a) => { check(a); return handler(a); };
    return route(method, pattern, access, wrapped, opts);
  };
}

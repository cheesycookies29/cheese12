// CUSTOM APP → events: reading the ca* collections, cleaning what comes in, and what leaves the
// server about a guest. No client's names here or anywhere in server/customapp: an event is data.
//
// Collections in db.json (design A2): caEvents, caTables, caGuests (the aggregate root: the seat is
// on the guest, so a guest can never hold two), caChanges (append-only history, sync cursor and
// idempotency store) and caOutbox (email, Tier 2). Only server/customapp reads or writes them.
import { randomBytes, createHash } from 'node:crypto';
import { HttpError } from '../../util.js';
import { REFUSALS } from '../../../shared/customapp/refusals.js';
import { CLASS_LABELS, SEAT_LABELS, RSVP_LABELS } from '../../../shared/customapp/statuses.js';

export const CA_COLLECTIONS = ['caEvents', 'caTables', 'caGuests', 'caChanges', 'caOutbox'];

// db.data is replaced when a backup is restored: always read the current one.
export const coll = (db, k) => (Array.isArray(db.data[k]) ? db.data[k] : (db.data[k] = []));
export const eventsOf = (db) => coll(db, 'caEvents');
export const tablesOf = (db, eventId) => coll(db, 'caTables').filter((t) => t.eventId === eventId);
export const guestsOf = (db, eventId) => coll(db, 'caGuests').filter((g) => g.eventId === eventId);
export const changesOf = (db, eventId) => coll(db, 'caChanges').filter((c) => c.eventId === eventId);
export const stateOf = (db, ev) => ({ event: ev, tables: tablesOf(db, ev.id), guests: guestsOf(db, ev.id) });

// A refusal from the catalogue: its status and message, with the state as it is now.
export function refusal(code, fresh, message) {
  const r = REFUSALS[code];
  if (!r) throw new Error(`Unknown refusal ${code}`);
  return new HttpError(r.status, message || r.message, { code, fresh });
}
export const bad = (message) => new HttpError(400, message);

export function mustEvent(db, id) {
  const ev = eventsOf(db).find((e) => e.id === String(id || ''));
  if (!ev) throw new HttpError(404, 'That event is not there, or you do not have access to it.');
  return ev;
}

// ----- Text that comes in (import, forms) -----
// One line of plain text: control characters (CR and LF too: they would break an email header),
// zero-width and direction marks removed, spaces collapsed.
export const cleanText = (v, max = 120) => (v == null || typeof v === 'object' ? '' : String(v))
  .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
  .replace(/[​-‏‪-‮⁦-⁩﻿]/g, '')
  .replace(/\s+/g, ' ').trim().slice(0, max);

// The surname as matched (design R2): diacritics stripped, lower case, suffixes (Jr., Sr., II, III,
// IV) dropped, then spaces, hyphens, periods and apostrophes dropped. "Dela Cruz Jr." → "delacruz".
export function canonSurname(v) {
  const s = cleanText(v, 120).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[,]/g, ' ')
    .replace(/(^|\s)(jr|sr|ii|iii|iv)\.?(?=\s|$)/g, ' ');
  return s.replace(/[\s.\-'’‘`]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
}
// A first name (or any part of a name) as matched in check-in by name (0.76): the same cleaning as
// the surname (accents stripped, lower case, spaces, hyphens, periods and apostrophes dropped), but no
// suffix is dropped. "  José-María " → "josemaria".
export function canonName(v) {
  const s = cleanText(v, 160).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return s.replace(/[\s.,\-'’‘`]/g, '').replace(/[^\p{L}\p{N}]/gu, '');
}
// The keys a name is matched by (check-in by name): "first|surname" (the surname as canonSurname,
// so "Dela Cruz Jr." is "delacruz"; each alternative surname too), and "*|" with the whole name run
// together (first then last), for a list whose names were split differently ("Ana Dela" + "Cruz").
// An exact match on one key, never a near one.
export function nameKeysOf(first, lasts) {
  const f = canonName(first);
  const out = new Set();
  for (const last of lasts) {
    const l = canonSurname(last);
    if (!l) continue;
    if (f) out.add(`${f}|${l}`);
    const whole = canonName(`${first || ''} ${last}`);
    if (whole) out.add(`*|${whole}`);
  }
  return out;
}
// A guest's keys: their first name with their surname and alternative surnames, and the name as
// displayed (when the list kept whole names).
export function guestNameKeys(g) {
  const keys = nameKeysOf(g.name?.first, [g.name?.last, ...(g.altSurnames || [])]);
  const display = canonName(g.name?.display);
  if (display) keys.add(`*|${display}`);
  return keys;
}
// What a guest typed (first, last) matches g: one key in common.
export function sameName(typedKeys, g) {
  const keys = guestNameKeys(g);
  for (const k of typedKeys) if (keys.has(k)) return true;
  return false;
}
// The last 4 digits of a mobile number, digits only: "+63 917 123 4567", "09171234567" and
// "917-123-4567" all give "4567"; fewer than 4 digits give "".
export function last4(mobile) {
  const d = String(mobile ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : '';
}
export function lookupOf(g) {
  const surnames = [...new Set([canonSurname(g.name?.last), ...(g.altSurnames || []).map(canonSurname)].filter(Boolean))];
  return { surnames, m4: last4(g.mobile) };
}

// An event's code: its name as a slug with a random suffix ("spring-gala-k3f9"), so the guest page
// address cannot be guessed before the QR code is shown.
export function newEventCode(name) {
  const slug = cleanText(name, 80).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'event';
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const suffix = [...randomBytes(4)].map((b) => alphabet[b % alphabet.length]).join('');
  return `${slug}-${suffix}`;
}

// ----- Invitations (0.74) -----
// A guest's personal invitation token: 32 random bytes (base64url, 43 characters), kept only as this
// SHA-256 on the guest (guest.invite.hash). The link is https://<host>/event/<code>#i=<token>: the
// token is after #, which browsers never send, and the API reads it from the X-Event-Invite header.
export const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
export const newInviteToken = () => randomBytes(32).toString('base64url');
export const inviteHashOf = (token) => createHash('sha256').update(`customapp-invite:${token}`).digest('hex');
export const inviteLink = (base, code, token) => `${String(base || '').replace(/\/+$/, '')}/event/${code}#i=${token}`;
// The links a guest had before (0.75): when an invitation is sent again or revoked, the first half of
// the old link's hash is kept here (the last 5), so a staff member who scans an old QR code is told
// "replaced" or "revoked" instead of "not an invitation". It never finds the guest: only the current
// hash does (Scan QR, scan.js). Left out of every export, with the hash.
export const EARLIER_KEEP = 5;
export const earlierKey = (hash) => String(hash || '').slice(0, 32);
export const earlierLinks = (inv, why) => [...(inv?.earlier || []), ...(inv?.hash ? [{ h: earlierKey(inv.hash), why }] : [])].slice(-EARLIER_KEEP);

// A guest's RSVP status as staff see it (RSVP_STATUSES): their answer on the invitation link (or
// one the Super Administrator recorded), else whether the invitation was opened or sent. A value
// that came with the import ("Yes", "Maybe") is shown beside it, never taken as an answer.
export function rsvpStatusOf(g) {
  const answer = g.rsvpReply?.answer;
  if (answer === 'yes' || answer === 'no') return answer;
  const inv = g.invite || {};
  if (!inv.state || inv.state === 'none' || inv.state === 'revoked') return 'not_invited';
  return inv.openedAt ? 'opened' : 'invited';
}

// ----- What leaves the server about a guest -----
// The audit log names a guest by reference and a masked name ("G-0012 Maria S."), never the
// mobile or email (design R1).
export const maskedName = (g) => `${g.name?.first || ''} ${(g.name?.last || '').charAt(0)}${g.name?.last ? '.' : ''}`.trim();
export const guestLabel = (g) => `${g.ref} ${maskedName(g)}`.trim();
export const maskMobile = (v) => (last4(v) ? `•••• ${last4(v)}` : '');
export function maskEmail(v) {
  const s = String(v || '');
  const at = s.indexOf('@');
  return at > 0 ? `${s.charAt(0)}•••${s.slice(at)}` : '';
}
export const classLabel = (c) => CLASS_LABELS[c] || c;
export const seatLabel = (s) => (s ? SEAT_LABELS[s.status] || s.status : 'Not seated');

// The event's role for an account: 'super' (the Super Administrator), 'staff', 'manager' (CORE's
// customapp.manage: sees the event and can only hand over the Super Administrator) or null.
export function roleOf(ev, user, canManage = false) {
  if (!user) return null;
  if (ev.superAdminUserId === user.id) return 'super';
  if ((ev.staff || []).some((s) => s.userId === user.id && s.active !== false)) return 'staff';
  return canManage ? 'manager' : null;
}

// A guest as staff see it (design A9 access policy): the owner and the Super Administrator see the
// record with contact details masked; other staff see name, company, industry, class and table only.
export function guestView(g, { role, userId, tables, industries, full = false }) {
  const t = g.seat ? tables.find((x) => x.id === g.seat.tableId) : null;
  const industry = (industries || []).find((i) => i.id === g.industryId);
  const base = {
    id: g.id, ref: g.ref, name: g.name, displayName: g.name?.display || `${g.name?.first || ''} ${g.name?.last || ''}`.trim(),
    company: g.company || '', industry: industry?.name || g.industryText || '', industryId: g.industryId || null,
    classification: g.classification, classLabel: classLabel(g.classification),
    // Added at the door on the guest page (check-in by name, 0.76): shown to every staff member.
    source: g.source || null, addedAtDoor: g.source === 'guest-page',
    arrival: { state: g.arrival?.state || 'expected', at: g.arrival?.at || null, via: g.arrival?.via || null },
    seat: g.seat ? { tableId: g.seat.tableId, number: t?.number ?? null, seatNo: g.seat.seatNo ?? null, status: g.seat.status, label: seatLabel(g.seat) } : null,
    ownerUserId: g.ownerUserId || null, active: g.active !== false, rev: g.rev,
    released: g.released ? { at: g.released.at } : null,
    rsvpStatus: rsvpStatusOf(g), rsvpLabel: RSVP_LABELS[rsvpStatusOf(g)],
  };
  const mine = role === 'super' || (role === 'staff' && g.ownerUserId === userId);
  if (!mine) return { ...base, limited: true };
  return {
    ...base, mine: true, designation: g.designation || '', rsvp: g.rsvp || '', deskOnly: Boolean(g.deskOnly),
    mobile: maskMobile(g.mobile), email: full && role === 'super' ? g.email || '' : maskEmail(g.email),
    hasMobile: Boolean(last4(g.mobile)), hasEmail: Boolean(g.email), altSurnames: g.altSurnames || [],
    externalKey: g.externalKey || '',
    // Invitations (0.74): the RSVP status, the answer and the invitation's delivery (no token hash).
    rsvpAt: g.rsvpReply?.at || null, rsvpWaiting: Boolean(g.rsvpReply?.answer === 'yes' && !g.seat),
    invite: g.invite ? { state: g.invite.state || 'none', issuedAt: g.invite.issuedAt || null, sentAt: g.invite.sentAt || null, openedAt: g.invite.openedAt || null, count: g.invite.count || 0, lastError: g.invite.lastError || '' } : { state: 'none' },
  };
}

// Seat on Yes (0.74): on unless the event's Super Administrator turned it off. An event made before
// 0.74 has no such setting and seats on Yes too: that is what was decided for every event.
export const seatsOnYes = (ev) => ev?.settings?.autoSeatOnConfirm !== false;

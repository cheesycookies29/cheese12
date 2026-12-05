// CUSTOM APP → events: the guest page's API (US-014, US-015, US-016), the only code here that answers
// signed-out requests. /api/public/event/:code/* answers only for a live event, is exempt from CORE's
// signed-out limits (server/api.js gives it the event-ip bucket) and uses the event buckets here.
//
//   GET  /api/public/event/:code          { name, date, state: closed | open, opensAt, checkIn: mobile | name } and nothing else
//   POST /api/public/event/:code/verify   { surname, last4 | email, k?, website, elapsedMs }
//        one exact match → commit(selfCheckIn) → { state, token, title, firstName, table, seat, seq, pollMs }
//        anything else  → the referral reply, the same status and the same bytes apart from its code
//      In check-in by name (0.76; since 0.83.1 "First and last name (guest list)"):
//        { first, last, k?, website, elapsedMs }: one guest of that name on the uploaded list →
//        commit(selfCheckIn); no guest of that name → the referral reply (not_on_list: the guest
//        sees the registration staff, who may record them as a walk-in for approval); two or more →
//        the referral reply. The other mode's fields get the referral reply (wrong_mode).
//   POST /api/public/event/:code/cancel   header X-Event-Token (or X-Event-Invite: the invitation link)
//        the guest cancels their own check-in while PENDING SEATING (0.85.4) → commit(selfUndoCheckIn)
//        → { state: 'cancelled' }; seated meanwhile → the status reply (the table); a token that is
//        not a guest's → { state: 'see_desk' }; not saved → { state: 'not_cancelled' }
//   GET  /api/public/event/:code/status   header X-Event-Token, ?since=seq
//        { seq, pollMs, state: pending | seated | see_desk, title, firstName, table, seat } or { seq, pollMs, unchanged }
//   Pick your name (0.84, the Guest check-in switch on "Pick your name from the list (venue QR only)";
//   every request needs the event's presence key and the phone's device id, both in headers):
//   GET  /api/public/event/:code/names?q=<surname>   headers X-Event-Key, X-Event-Device
//        { state: 'names', names: [{ pick, label: "DELA CRUZ, Juan" }] (at most 8), more } for 3 letters
//        or more of a surname (prefix of the normalised surname), only guests on the list not yet
//        checked in; fewer letters → names []; anything wrong → the referral reply
//   POST /api/public/event/:code/pick     { pick, k, website, elapsedMs }, header X-Event-Device
//        a pick value from names (this event, this phone, the last 15 to 30 minutes) → commit(selfCheckIn)
//        → the same status reply as verify; a guest already checked in → the referral reply
//   POST /api/public/event/:code/walkin   { surname, first, company, k, website, elapsedMs }, X-Event-Device
//        → commit(selfRegister): a new guest, checked in, waiting for a table → the status reply; a name
//        a listed guest not yet here has → { state: 'pick_instead', message }; anything else → referral
//
// Rules (design R1, R2):
//  - Check order: the limiter, then the window (live, self check-in open, not read only, the presence
//    key when the event has one), then the input, then the soft cap, then the match.
//  - Exact match on the normalised surname (shared with the import), plus the last 4 digits of the
//    mobile or the full email. No fuzzy match, no candidate list, no first-name fallback.
//  - Check-in by name: exact match of the normalised first and last name (case, accents, spaces,
//    hyphens, apostrophes; model.js nameKeysOf) against every guest of the event, those taken off the
//    list too. A name that is not there gets the referral reply (not_on_list) and writes nothing; the
//    soft cap counts the different first names tried for one surname that did not check in a guest.
//  - Every failure gets the same reply (status 200, the same body but for a random referral code
//    R-1234 from one pool); staff read the real reason by the code (GET …/referral/:code).
//  - Every reply, success or failure, is padded to the same time, so timing tells nothing.
//  - Failed attempts never write to disk: the caps, the failure counts and the referral codes live in
//    bounded maps in memory (3 hours, 5,000 entries), lost on a restart (that fails toward the guest).
//  - Soft cap: 8 different wrong last-4 values (or emails) for one surname in 15 minutes; a value
//    typed again counts once; it clears after 15 minutes or with one tap at the desk. No lockout for
//    anyone else; more than 30 failures in 5 minutes raises an alarm for the Super Administrator.
//  - Pick your name (0.84): a pick value is an HMAC (a key derived from the server key) of the event,
//    the guest, the phone's device id and the 15-minute slot; it is never the guest's id, works only
//    on this event and this phone, for 15 to 30 minutes, and only while the guest is not checked in.
//    A phone may start 8 different surnames (their first 3 letters) in 15 minutes (the soft cap), add
//    3 walk-ins, and send 90 requests a minute (event-token bucket); the type-ahead has its own share
//    of the event's bucket (event-verify, "names:<event>") so it can never stop check-ins; picks and
//    walk-ins are counted per phone and per address (90 a minute) before their own share
//    ("pick:<event>"), so they cannot stop invitation links or the other modes either. Many
//    different surnames from one phone or one address raise the scrape alarm for the Super
//    Administrator (the exceptions inbox, the audit log and their bell).
//  - The status token: 32 random bytes, kept only as its SHA-256 on the guest (at most 5 devices),
//    read only from the X-Event-Token header (the page keeps it in the URL fragment, which browsers
//    never send). Replies are never cached and send no referrer.
import { randomBytes, randomInt, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../../util.js';
import { pollFor } from '../../../shared/customapp/statuses.js';
import { isConfirmed } from '../../../shared/customapp/seating.js';
import { commit } from './commit.js';
import { eventsOf, guestsOf, tablesOf, canonSurname, canonName, cleanText, maskEmail, nameKeysOf, sameName, INVITE_TOKEN_RE, inviteHashOf } from './model.js';
import { guestCheckInOf } from '../../../shared/customapp/statuses.js';
import { moduleName } from '../../../shared/modules.js';
// The module's name as people see it (shared/modules.js), never written into the engine.
const APP_NAME = moduleName('customapp');

export const PUBLIC_LIMITS = Object.freeze({
  capValues: 8, capWindowMs: 15 * 60000, alarmFailures: 30, alarmWindowMs: 5 * 60000,
  ttlMs: 3 * 3600000, maxEntries: 5000, minFillMs: 1500, bodyBytes: 1024, surnameMax: 80, emailMax: 254,
});
// Pick your name (0.84): the type-ahead, the picks and the walk-in form. Per phone (a server-signed
// phone id), per network address and per event; a busy door is about 20 arrivals a minute, possibly
// all behind one venue Wi-Fi address, so the address limits leave room for that.
//   minLetters, maxResults   3 letters before any name; at most 8 names shown
//   prefixCap                different surname starts (first 3 letters) per phone in 15 minutes
//   rootsPerIpMinute/Quarter different starts per address a minute / in 15 minutes (past the
//                            15-minute one: the scrape alarm and the pause)
//   rootsPerEventMinute      different starts for the whole event in a minute
//   namesPerHour…            names shown per event in an hour: max(min, per guest x guests on the list)
//   cappedPhonesAlarm        phones past their cap in 15 minutes that raise the scrape alarm
//   pauseMs                  how long the name list pauses after the scrape alarm (or until resumed)
//   devicesPerIpMinute       new phone ids per address a minute
//   picksPerDevice           check-ins by pick per phone in 15 minutes
//   picksPerIpMinute/Quarter check-ins by pick per address a minute / in 15 minutes
//   picksAlarm               check-ins by pick per event in a minute that alert the Super Administrator
//   walkinsPerDevice/Ip/Event walk-ins in 15 minutes; walkinsAlarm: per event in 10 minutes
//   badPicks, badPicksPerIp  pick values that are not a guest's, per phone / address in 15 minutes
//   slotMs                   a pick value's time slot: it works in its slot and the next (15 to 30 minutes)
//   listsPerDevice           the whole name list (0.84.2, ?all=1) per phone in 15 minutes
//   listsPerIpMinute         the whole list per address a minute (a busy door on one Wi-Fi)
//   listsPerHour…            the whole list per event in an hour: max(min, per guest x guests on the
//                            list); past it the name list pauses as after the scrape alarm
export const PICK_LIMITS = Object.freeze({
  listsPerDevice: 6, listsPerIpMinute: 60, listsPerHourMin: 300, listsPerHourPerGuest: 4,
  minLetters: 3, maxResults: 8, prefixCap: 8, rootsPerIpMinute: 45, rootsPerIpQuarter: 300, rootsPerEventMinute: 60,
  namesPerHourMin: 3000, namesPerHourPerGuest: 25, cappedPhonesAlarm: 3, pauseMs: 5 * 60000, devicesPerIpMinute: 40,
  picksPerDevice: 2, picksPerIpMinute: 30, picksPerIpQuarter: 300, picksAlarm: 15,
  walkinsPerDevice: 2, walkinsPerIp: 5, walkinsPerEvent: 10, walkinsAlarm: 5,
  badPicks: 8, badPicksPerIp: 40, slotMs: 15 * 60000, nameMax: 80, companyMax: 120,
});
// A phone id the server signed: 22 random characters, a dot, 22 of their HMAC for this event.
export const DEVICE_RE = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/;
export const PICK_RE = /^[A-Za-z0-9_-]{27}$/;
// A name or a company as typed on the walk-in form: letters (any language), digits, spaces and . , ' ’ - & ( ) /,
// with at least one letter. Anything else (angle brackets, @, URLs) is not a name.
const PLAIN_TEXT = /^[\p{L}\p{M}\p{N} .,'’&()\/-]+$/u;
export const plainName = (v, max) => typeof v === 'string' && cleanText(v, 300).length >= 1 && cleanText(v, 300).length <= max && PLAIN_TEXT.test(cleanText(v, 300)) && /\p{L}/u.test(v);
// Names typed on the walk-in form, folded before they are compared or kept (security review L4):
// compatibility forms (full-width letters, ligatures) to plain ones (NFKC). A first name or surname is
// in Latin letters (with accents), so a look-alike letter of another script is not a name.
export const fold = (v) => cleanText(typeof v === 'string' ? v.normalize('NFKC') : '', 300);
const LATIN_NAME = /^[\p{Script=Latin}\p{M} .,'’-]+$/u;
export const personName = (v) => plainName(v, PICK_LIMITS.nameMax) && LATIN_NAME.test(fold(v)) && fold(v).length <= PICK_LIMITS.nameMax;
// Programs that are not a guest's phone (the support form's idea, without a dependency).
const UA_DENY = /(bot|crawler|spider|curl\/|wget|python-requests|python-urllib|go-http-client|libwww|scrapy|httpie|java\/|okhttp)/i;
export const REASONS = Object.freeze({
  busy: 'Too many attempts for this event in the last minute (the event limit). Ask the guest to try again, or check them in here.',
  not_live: 'The event is not live.',
  window: 'Outside the self check-in window (before it opens or after it closes).',
  registration_closed: 'Self check-in is closed (the Super Administrator\'s switch).',
  read_only: 'The event is read only.',
  presence_key: 'The page was not opened from the reception QR code (the presence key was missing or wrong).',
  malformed: 'What was sent could not be read (a surname of 1 to 80 letters, and 4 digits or a full email; in check-in by name, a first and a last name of 1 to 80 letters each; for a walk-in, a surname, first name and company in plain letters).',
  // Check-in by name (0.76).
  wrong_mode: 'The page sent the other kind of check-in: the Guest check-in switch changed while it was open. Ask the guest to reload the page, or check them in here.',
  ambiguous_name: 'Two or more guests on the list have this first and last name, so the name alone cannot tell them apart. Check the guest in here.',
  inactive: 'A guest of this name was taken off the list. Ask the Super Administrator.',
  rejected: 'A guest of this name was not admitted by the Super Administrator.',
  // 0.83.1: a name that is not on the uploaded guest list is never added by the guest page.
  not_on_list: 'Name not on the guest list: check the spelling with the guest, look them up by name, or record them as a walk-in for approval.',
  bot: 'It looked like a program, not a person (a hidden field was filled in, or the browser is a known program).',
  too_fast: 'The form was sent faster than a person types.',
  capped: 'Too many different tries for this surname in 15 minutes (the soft cap: wrong numbers, or in check-in by name different first names). Clear the cap and check the guest in here.',
  ambiguous: 'Two guests on the list have this surname and these last 4 digits. Check the guest in here.',
  no_match: 'The surname is on the list, but not with those digits or that email.',
  not_listed: 'No guest on the list has this surname.',
  desk_only: 'This guest is marked desk only (checked in here).',
  unlisted: 'This guest is unlisted and waits for the Super Administrator\'s approval.',
  substituted: 'A substitute took this invitee\'s place (approved by the Super Administrator). Refer them to the Super Administrator.',
  not_saved: 'The check-in could not be saved at that moment. Check the guest in here.',
  // Pick your name (0.84).
  pick_invalid: 'The name picked on the phone is not one that works now: the list was open too long (more than 15 minutes), it came from another phone or event, or it was made up. Ask the guest to type their surname again, or check them in here.',
  already_here: 'This guest is already checked in: someone picked this name on another phone, or they checked in before. Check who they are; if the earlier check-in was wrong, Undo check-in on the guest\'s sheet, then check them in.',
  names_capped: 'This phone asked for the name list too often in 15 minutes (the soft cap, against someone copying the guest list). Check the guest in here.',
  pick_capped: 'This phone sent 8 names in 15 minutes that could not be checked in (the list was open too long, the guest was already here, or the name was made up). Check the guest in here.',
  walkin_capped: 'This phone (2) or this network (5) already added as many walk-ins as it may in 15 minutes. Check the guest in here, or add them as a walk-in for approval.',
  walkin_event_capped: 'Ten walk-ins added themselves on the guest page in the last 15 minutes, the most the event takes. Check the guest in here, or add them as a walk-in for approval.',
  names_paused: 'The name list on the guest page is paused: someone seemed to be copying the guest list (Event control → Exceptions; the Super Administrator can resume it). Check the guest in here.',
  names_busy: 'The name list was asked for very often in the last minute (from this network, or the whole event). Ask the guest to try again in a minute, or check them in here.',
  pick_limit: 'This phone already checked in 2 guests by picking a name in 15 minutes (or this network very many). Check the guest in here.',
  walkin_here: 'A guest of this name is already checked in. Check who they are at the desk.',
  walkin_again: 'A walk-in of this name already checked in on the guest page (another phone?). Find them by name.',
  event_full: 'The event is full: as many guests are here as there are chairs in use, so the guest page could not add a walk-in. Refer them to the Super Administrator.',
  // The personal invitation link (0.74, invite.js).
  invite_invalid: 'The invitation link is not one that works: it was revoked, or sent again (only the newest link works), or it was copied wrongly. Find the guest by name and check them in here, or send their invitation again.',
});

const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');
export const tokenHashOf = (token) => sha256(`customapp-status:${token}`);
export const qrKeyHashOf = (key) => sha256(`customapp-qr:${key}`);
const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const NO_STORE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' };

// A map that forgets: entries older than ttl go, and at most max are kept (the oldest dropped).
function boundedMap(max, ttl, now) {
  const m = new Map();
  const prune = () => {
    const t = now();
    for (const [k, v] of m) if (t - v.at > ttl) m.delete(k);
    while (m.size > max) m.delete(m.keys().next().value);
  };
  return { m, get: (k) => m.get(k), set(k, v) { m.delete(k); m.set(k, v); if (m.size > max) prune(); }, delete: (k) => m.delete(k), prune, get size() { return m.size; } };
}

// The gate's in-memory state, kept per CORE (one per registerCustomApp).
// onScrape(ev, alarm): told when the scrape alarm is raised (at most once per alarm window per
// event): the Super Administrator's bell (index.js).
export function createPublicGate({ now = () => Date.now(), limits = { hit() {} }, audit = null, onScrape = null } = {}) {
  const referrals = boundedMap(PUBLIC_LIMITS.maxEntries, PUBLIC_LIMITS.ttlMs, now); // code → { at, eventId, reason, typed, surnameKey }
  const caps = boundedMap(PUBLIC_LIMITS.maxEntries, PUBLIC_LIMITS.capWindowMs, now); // event|surname → { at, values: Map(value → at) }
  const failures = new Map(); // eventId → [ms] (the last 5 minutes)
  const alarms = new Map(); // eventId → { at, count, auditedAt }
  const timer = setInterval(() => {
    referrals.prune();
    caps.prune();
    stamps.prune();
    rootSets.prune();
    eventStamps.prune();
    eventRoots.prune();
  }, 60000);
  timer.unref?.();

  // A fresh referral code, R- and four digits, not one in use.
  const newCode = () => {
    for (let i = 0; i < 20; i++) {
      const c = `R-${randomInt(1000, 10000)}`;
      if (!referrals.get(c)) return c;
    }
    return `R-${randomInt(1000, 10000)}`;
  };
  const capKey = (eventId, surnameKey) => `${eventId}|${surnameKey}`;
  const capOf = (eventId, surnameKey) => {
    const c = caps.get(capKey(eventId, surnameKey));
    if (!c) return null;
    const t = now();
    for (const [v, at] of c.values) if (t - at > PUBLIC_LIMITS.capWindowMs) c.values.delete(v);
    return c;
  };
  const isCapped = (eventId, surnameKey) => (capOf(eventId, surnameKey)?.values.size || 0) >= PUBLIC_LIMITS.capValues;

  function countFailure(ev) {
    const t = now();
    const list = (failures.get(ev.id) || []).filter((x) => t - x <= PUBLIC_LIMITS.alarmWindowMs);
    list.push(t);
    if (list.length > 2000) list.splice(0, list.length - 2000);
    failures.set(ev.id, list);
    if (list.length > PUBLIC_LIMITS.alarmFailures) {
      const a = alarms.get(ev.id) || { auditedAt: 0 };
      alarms.set(ev.id, { ...a, at: t, count: list.length });
      // Once per 5 minutes in the audit log (its own file, not the data file).
      if (audit && t - a.auditedAt > PUBLIC_LIMITS.alarmWindowMs) {
        alarms.get(ev.id).auditedAt = t;
        try {
          audit.record('customapp.alarm', { entity: 'caEvent', entityId: ev.id, label: ev.name, note: `${list.length} failed guest page checks in 5 minutes. Nobody is locked out; check the referral codes at the desk.` });
        } catch {}
      }
    }
  }
  // The alarm for the Super Administrator: more than 30 failures in the last 5 minutes.
  function alarmOf(eventId) {
    const t = now();
    const n = (failures.get(eventId) || []).filter((x) => t - x <= PUBLIC_LIMITS.alarmWindowMs).length;
    return n > PUBLIC_LIMITS.alarmFailures ? { failures: n, since: new Date(t - PUBLIC_LIMITS.alarmWindowMs).toISOString(), at: new Date(alarms.get(eventId)?.at || t).toISOString() } : null;
  }

  // The one reply every failure gets: the same status and bytes, apart from the code.
  function refer(ev, reason, typed = {}, surnameKey = '') {
    const code = newCode();
    referrals.set(code, { at: now(), eventId: ev?.id || null, reason, typed, surnameKey });
    if (ev && reason !== 'busy') countFailure(ev);
    return { data: { state: 'referred', referral: code, message: 'Please see the registration desk and show this code.' }, headers: NO_STORE };
  }

  // The surnames whose guest page is paused now (the Super Administrator's exceptions inbox).
  function cappedOf(eventId) {
    const out = [];
    for (const k of [...caps.m.keys()]) {
      if (!k.startsWith(`${eventId}|`)) continue;
      const s = k.slice(eventId.length + 1);
      if (isCapped(eventId, s)) out.push({ surnameKey: s, values: capOf(eventId, s).values.size, at: new Date(capOf(eventId, s).at).toISOString() });
    }
    return out;
  }

  // ----- Pick your name (0.84): per phone, per address and per event, in memory like the caps -----
  // Every limit that blocks is per address or per event as well as per phone, so a script that makes
  // up phones gets no further than one phone on the same network (security review, 0.84).
  // A timestamps list per key, the old ones dropped: n(key, windowMs) counts, add(key) records.
  const stamps = boundedMap(PUBLIC_LIMITS.maxEntries * 4, PUBLIC_LIMITS.capWindowMs, now); // key → { at, list: [ms] }
  // The event's own counters are kept apart, so a flood of addresses or phones cannot push them out.
  const eventStamps = boundedMap(PUBLIC_LIMITS.maxEntries, 3600000, now);
  const EVENT_KEY = /^(names|capped|evcap|pkev|wkev|em)\|[^|]+$/;
  const mapOf = (key) => (EVENT_KEY.test(key) ? eventStamps : stamps);
  const listOf = (key, windowMs) => {
    const s = mapOf(key).get(key);
    if (!s) return [];
    const t = now();
    s.list = s.list.filter((x) => t - x < windowMs);
    return s.list;
  };
  const count = (key, windowMs = PUBLIC_LIMITS.capWindowMs) => listOf(key, windowMs).length;
  const stamp = (key, n = 1) => {
    const s = mapOf(key).get(key) || { at: now(), list: [] };
    s.list = s.list.filter((x) => now() - x < 3600000);
    for (let i = 0; i < n; i++) s.list.push(now());
    if (s.list.length > 20000) s.list.splice(0, s.list.length - 20000);
    s.at = now();
    mapOf(key).set(key, s);
  };
  // Distinct surname starts (key → Map(root → at)).
  const rootSets = boundedMap(PUBLIC_LIMITS.maxEntries * 4, PUBLIC_LIMITS.capWindowMs, now);
  const eventRoots = boundedMap(PUBLIC_LIMITS.maxEntries, PUBLIC_LIMITS.capWindowMs, now);
  const rootsOf = (key, windowMs) => {
    const map = EVENT_KEY.test(key) ? eventRoots : rootSets;
    const r = map.get(key) || { at: now(), roots: new Map() };
    const t = now();
    for (const [k, at] of r.roots) if (t - at >= windowMs) r.roots.delete(k);
    r.at = now();
    map.set(key, r);
    return r.roots;
  };
  // The alarms (eventId → { kind → { at, why, count, toldAt, auditedAt } }) and the type-ahead's pause.
  const alarms2 = new Map();
  const pausedUntil = new Map(); // eventId → ms
  const ALARM_TEXT = {
    scrape: (a) => `Guest page name list: ${a.why} (someone may be copying the guest list). The name list is paused for ${PICK_LIMITS.pauseMs / 60000} minutes; guests are sent to the desk.`,
    picks: (a) => `Guest page: ${a.count} guests picked their name in one minute (more than ${PICK_LIMITS.picksAlarm}). If they are not all at the door, undo the guest page check-ins since then (Event control).`,
    walkins: (a) => `Guest page: ${a.count} walk-ins added themselves in 10 minutes (more than ${PICK_LIMITS.walkinsAlarm}).`,
  };
  function raise(ev, kind, info) {
    const t = now();
    const all = alarms2.get(ev.id) || alarms2.set(ev.id, {}).get(ev.id);
    const a = { ...(all[kind] || { toldAt: 0, auditedAt: 0 }), ...info, at: t };
    all[kind] = a;
    if (kind === 'scrape') pausedUntil.set(ev.id, t + PICK_LIMITS.pauseMs);
    if (t - a.auditedAt > PUBLIC_LIMITS.alarmWindowMs) {
      a.auditedAt = t;
      try {
        audit?.record(`customapp.${kind === 'scrape' ? 'scrape' : `alarm-${kind}`}`, { entity: 'caEvent', entityId: ev.id, label: ev.name, note: ALARM_TEXT[kind](a) });
      } catch {}
    }
    if (onScrape && t - a.toldAt > PUBLIC_LIMITS.alarmWindowMs) {
      a.toldAt = t;
      try {
        onScrape(ev, { kind, ...pickAlarmOf(ev.id, kind) });
      } catch {}
    }
  }
  function pickAlarmOf(eventId, kind) {
    const a = alarms2.get(eventId)?.[kind];
    if (!a || now() - a.at > PUBLIC_LIMITS.capWindowMs) return null;
    const until = pausedUntil.get(eventId) || 0;
    return { at: new Date(a.at).toISOString(), why: a.why || '', count: a.count || 0, pausedUntil: kind === 'scrape' && until > now() ? new Date(until).toISOString() : null };
  }
  const L = PICK_LIMITS;
  const M = 60000;
  const Q = PUBLIC_LIMITS.capWindowMs;
  const pick = {
    paused: (eventId) => (pausedUntil.get(eventId) || 0) > now(),
    resume(eventId) {
      const was = (pausedUntil.get(eventId) || 0) > now();
      pausedUntil.delete(eventId);
      const s = alarms2.get(eventId);
      if (s?.scrape) delete s.scrape;
      return was;
    },
    // A new phone id for this address: at most devicesPerIpMinute a minute.
    issue(ev, ip) {
      if (count(`dev|${ev.id}|${ip}`, M) >= L.devicesPerIpMinute) return false;
      stamp(`dev|${ev.id}|${ip}`);
      return true;
    },
    // A surname start (its first 3 letters, normalised): null when it may be shown, else the reason.
    // A start the phone (or address) asked for already is not a new one.
    noteRoot(ev, device, ip, root) {
      if (pick.paused(ev.id)) return 'names_paused';
      const dRoots = rootsOf(`d|${ev.id}|${device}`, Q);
      const ipMin = rootsOf(`im|${ev.id}|${ip}`, M);
      const ipQ = rootsOf(`iq|${ev.id}|${ip}`, Q);
      const evMin = rootsOf(`em|${ev.id}`, M);
      if (!dRoots.has(root) && dRoots.size >= L.prefixCap) {
        stamp(`capped|${ev.id}`);
        if (count(`capped|${ev.id}`, Q) >= L.cappedPhonesAlarm) raise(ev, 'scrape', { why: `${count(`capped|${ev.id}`, Q)} phones asked for more than ${L.prefixCap} different surnames in 15 minutes` });
        return 'names_capped';
      }
      if (!ipQ.has(root) && ipQ.size >= L.rootsPerIpQuarter) {
        raise(ev, 'scrape', { why: `one network address asked for more than ${L.rootsPerIpQuarter} different surnames in 15 minutes` });
        return 'names_paused';
      }
      if (!ipMin.has(root) && ipMin.size >= L.rootsPerIpMinute) return 'names_busy';
      if (!evMin.has(root) && evMin.size >= L.rootsPerEventMinute) {
        stamp(`evcap|${ev.id}`);
        if (count(`evcap|${ev.id}`, Q) >= 3) raise(ev, 'scrape', { why: `more than ${L.rootsPerEventMinute} different surnames a minute were asked for, three times in 15 minutes` });
        return 'names_busy';
      }
      for (const m of [dRoots, ipMin, ipQ, evMin]) m.set(root, now());
      return null;
    },
    // Names shown this hour for the event: false (and the pause) past its cap.
    noteNames(ev, n, listed) {
      const cap = Math.max(L.namesPerHourMin, L.namesPerHourPerGuest * listed);
      if (count(`names|${ev.id}`, 3600000) + n > cap) {
        raise(ev, 'scrape', { why: `more than ${cap} names were shown in an hour` });
        return false;
      }
      stamp(`names|${ev.id}`, n);
      return true;
    },
    // The whole name list (0.84.2): null when it may be sent, else the reason.
    listWhy(ev, device, ip, listed) {
      if (pick.paused(ev.id)) return 'names_paused';
      if (count(`ls|${ev.id}|${device}`) >= L.listsPerDevice) return 'names_capped';
      if (count(`lsip|${ev.id}|${ip}`, M) >= L.listsPerIpMinute) return 'names_busy';
      const cap = Math.max(L.listsPerHourMin, L.listsPerHourPerGuest * listed);
      if (count(`lsev|${ev.id}`, 3600000) >= cap) {
        raise(ev, 'scrape', { why: `the name list was asked for more than ${cap} times in an hour` });
        return 'names_paused';
      }
      stamp(`ls|${ev.id}|${device}`);
      stamp(`lsip|${ev.id}|${ip}`);
      stamp(`lsev|${ev.id}`);
      return null;
    },
    badPick(eventId, device, ip) {
      stamp(`bad|${eventId}|${device}`);
      stamp(`badip|${eventId}|${ip}`);
    },
    badCapped: (eventId, device, ip) => count(`bad|${eventId}|${device}`) >= L.badPicks || count(`badip|${eventId}|${ip}`) >= L.badPicksPerIp,
    // Check-ins by pick: per phone, per address (sized for a busy door behind one Wi-Fi).
    pickWhy(eventId, device, ip) {
      if (count(`pk|${eventId}|${device}`) >= L.picksPerDevice) return 'pick_limit';
      if (count(`pkip|${eventId}|${ip}`, M) >= L.picksPerIpMinute || count(`pkip|${eventId}|${ip}`) >= L.picksPerIpQuarter) return 'pick_limit';
      return null;
    },
    picked(ev, device, ip) {
      stamp(`pk|${ev.id}|${device}`);
      stamp(`pkip|${ev.id}|${ip}`);
      stamp(`pkev|${ev.id}`);
      const n = count(`pkev|${ev.id}`, M);
      if (n > L.picksAlarm) raise(ev, 'picks', { count: n });
    },
    walkinWhy(eventId, device, ip) {
      if (count(`wk|${eventId}|${device}`) >= L.walkinsPerDevice) return 'walkin_capped';
      if (count(`wkip|${eventId}|${ip}`) >= L.walkinsPerIp) return 'walkin_capped';
      if (count(`wkev|${eventId}`) >= L.walkinsPerEvent) return 'walkin_event_capped';
      return null;
    },
    walkin(ev, device, ip) {
      stamp(`wk|${ev.id}|${device}`);
      stamp(`wkip|${ev.id}|${ip}`);
      stamp(`wkev|${ev.id}`);
      const n = count(`wkev|${ev.id}`, 10 * M);
      if (n > L.walkinsAlarm) raise(ev, 'walkins', { count: n });
    },
    // The alarms for the Super Administrator's inbox: scrape, picks, walkins (null when quiet).
    alarmsOf: (eventId) => ({ scrape: pickAlarmOf(eventId, 'scrape'), picks: pickAlarmOf(eventId, 'picks'), walkins: pickAlarmOf(eventId, 'walkins') }),
    scrapeOf: (eventId) => pickAlarmOf(eventId, 'scrape'),
  };

  return {
    referrals, caps, isCapped, alarmOf, refer, capOf, cappedOf, pick, stamps, rootSets,
    // A reply like the referral (the same bytes but for the code) that keeps nothing: for requests
    // without the presence key, so they cannot fill the referral codes or the event's limits (0.84).
    quiet: () => ({ data: { state: 'referred', referral: newCode(), message: 'Please see the registration desk and show this code.' }, headers: NO_STORE }),
    // What the guest typed, as staff may see it: the surname, the digits masked but the last two.
    typedOf(body) {
      const last4 = typeof body?.last4 === 'string' ? body.last4.slice(0, 8) : '';
      const email = typeof body?.email === 'string' ? body.email.slice(0, 254) : '';
      const first = cleanText(body?.first, 80);
      return { surname: cleanText(body?.surname ?? body?.last, 80), ...(first ? { first } : {}), last4: last4 ? `••${last4.slice(-2)}` : '', email: email ? maskEmail(email) : '' };
    },
    // A wrong value for a surname (each different value once).
    addWrong(eventId, surnameKey, value) {
      const k = capKey(eventId, surnameKey);
      const c = capOf(eventId, surnameKey) || { at: now(), values: new Map() };
      if (!c.values.has(value)) c.values.set(value, now());
      c.at = now();
      caps.set(k, c);
    },
    // Staff clear the cap at the desk (one tap).
    clearCap(eventId, surnameKeys) {
      let n = 0;
      for (const s of surnameKeys) if (caps.delete(capKey(eventId, s))) n++;
      return n;
    },
    stop: () => clearInterval(timer),
  };
}

// The status a guest's page shows, from their record: pending (checked in, no table yet), seated
// (a confirmed seat) or see_desk (anything else: the check-in was undone, a released preferred guest).
function statusOf(ev, g, tables) {
  const t = g.seat ? tables.find((x) => x.id === g.seat.tableId) : null;
  // A guest taken off the list (for example a wrong entry added at the door before 0.83.1) is sent to the desk.
  const here = g.arrival?.state === 'checked_in' && g.active !== false;
  const state = here && isConfirmed(g.seat) ? 'seated' : here && !g.seat && !(g.released && g.classification === 'preferred') ? 'pending' : 'see_desk';
  return {
    seq: ev.seq || 0, pollMs: pollFor(ev.flags, state === 'seated' ? 'seated' : 'pending'), state,
    // "Ms. Ana Dela Cruz": the title with the first name too (0.85.5), not "Ms. Dela Cruz".
    title: g.name?.title ? [g.name.title, g.name.first, g.name.last].filter(Boolean).join(' ') : '', firstName: g.name?.first || '',
    // The chair number is for staff only (0.84.8): the guest is told their table; the usher seats them.
    table: state === 'seated' ? t?.number ?? null : null, seat: null,
    checkedInAt: here ? g.arrival.at : null,
    // The "we have emailed this to you" line, only while email is on (if email is cut, the page says
    // "Screenshot this screen" instead, and staff screens hide their email parts).
    emailed: state === 'seated' && !ev.flags?.emailPaused && Boolean(g.email) && ['queued', 'sending', 'sent'].includes(g.notify?.state),
  };
}

// Whether the event takes guest page check-ins right now, or why not.
function closedWhy(ev, nowIso) {
  if (ev.status !== 'live') return 'not_live';
  const w = ev.window || {};
  if ((w.opensAt && nowIso < w.opensAt) || (w.closesAt && nowIso > w.closesAt)) return 'window';
  if (!ev.flags?.registrationOpen) return 'registration_closed';
  if (ev.flags?.readOnly) return 'read_only';
  return null;
}

// Every reply waits until the same moment after the request came in (plus a little noise), so a
// failure cannot be told from a success by its timing. padMs: CUSTOMAPP_VERIFY_PAD_MS, default 350.
const padMsDefault = () => {
  const v = Number(process.env.CUSTOMAPP_VERIFY_PAD_MS);
  return Number.isFinite(v) && v >= 0 ? v : 350;
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// The type-ahead's pad: shorter than a check-in's (it answers every letter), CUSTOMAPP_NAMES_PAD_MS,
// default 150 ms (never more than the check-in's).
const namesPadDefault = (padMs) => {
  const v = Number(process.env.CUSTOMAPP_NAMES_PAD_MS);
  return Number.isFinite(v) && v >= 0 && process.env.CUSTOMAPP_NAMES_PAD_MS !== '' && process.env.CUSTOMAPP_NAMES_PAD_MS !== undefined ? v : Math.min(150, padMs);
};

// A guest who may be picked from the list: on it (or an approved walk-in), not checked in, not desk
// only, not replaced by a substitute or a substitute, not refused, not taken off the list.
export const pickable = (g) => g.active !== false && !g.deskOnly && !g.substitutedBy && !g.substituteFor && g.approval?.state !== 'rejected'
  && (g.arrival?.state || 'expected') === 'expected' && !(g.classification === 'unlisted' && g.approval?.state !== 'approved');
// Why a guest may not be picked (the staff-side reason), or null.
const notPickableWhy = (g) => (g.arrival?.state === 'checked_in' ? 'already_here' : g.active === false ? 'inactive' : g.deskOnly ? 'desk_only' : g.substitutedBy || g.substituteFor ? 'substituted'
  : g.approval?.state === 'rejected' || g.arrival?.state === 'cancelled' ? 'rejected' : g.classification === 'unlisted' && g.approval?.state !== 'approved' ? 'unlisted' : null);
// "DELA CRUZ, Juan": the surname as stored in capitals, the first name as stored.
export const pickLabel = (g) => [String(g.name?.last || '').toLocaleUpperCase('en-PH'), g.name?.first || ''].filter(Boolean).join(', ');

// opts: { ctx (commit context), gate, limits, clock () → ms, padMs, namesPadMs, pickKey (a Buffer:
// secrets.derive), arrivals (the staff notifications, arrivals.js) }
export function registerPublicRoutes(route, db, { ctx, gate, limits = { hit() {} }, clock = () => Date.now(), padMs = padMsDefault(), namesPadMs = namesPadDefault(padMs), pickKey = randomBytes(32), arrivals = null }) {
  const byCode = (code) => eventsOf(db).find((e) => e.code === String(code || '').toLowerCase().slice(0, 60)) || null;
  const liveOr404 = (code) => {
    const ev = byCode(code);
    if (!ev || ev.status !== 'live') throw Object.assign(new HttpError(404, 'Not found.'), { headers: NO_STORE });
    return ev;
  };

  route('GET', '/api/public/event/:code', 'public', ({ params }) => {
    const ev = liveOr404(params.code);
    const open = !closedWhy(ev, new Date(clock()).toISOString());
    return { data: { name: ev.name, date: ev.date, state: open ? 'open' : 'closed', opensAt: ev.window?.opensAt || null, checkIn: guestCheckInOf(ev.flags) }, headers: NO_STORE };
  });

  // The check itself, synchronous from the first look to commit(): nothing is awaited before the
  // write (the same rule as every event write).
  function verifyNow({ params, body, client, headers, ip }) {
    const ev = byCode(params.code);
    if (!ev) return gate.refer(null, 'not_live', gate.typedOf(body));
    // Pick mode: a request without the presence key is not counted against the event or kept (M1).
    if (guestCheckInOf(ev.flags) === 'pick' && !keyOk(ev, body?.k)) {
      try {
        limits.hit('event-token', `nokey:${String(ip || '')}`);
      } catch {}
      return gate.quiet();
    }
    const typed = gate.typedOf(body);
    // 1. The limiter: the event's own bucket (a ballroom shares one address, so not per address).
    try {
      limits.hit('event-verify', ev.id);
    } catch {
      return gate.refer(ev, 'busy', typed);
    }
    // 2. The window, the switches and the presence key.
    const nowIso = new Date(clock()).toISOString();
    const why = closedWhy(ev, nowIso);
    if (why) return gate.refer(ev, why, typed);
    if (ev.qrKeyHash) {
      const k = typeof body?.k === 'string' ? body.k.slice(0, 100) : '';
      if (!k || !sameHash(qrKeyHashOf(k), ev.qrKeyHash)) return gate.refer(ev, 'presence_key', typed);
    }
    // 3. What was sent.
    if (!body || body.__malformed || typeof body !== 'object') return gate.refer(ev, 'malformed', typed);
    if (body.website) return gate.refer(ev, 'bot', typed);
    if (UA_DENY.test(String(client?.ua || headers?.['user-agent'] || ''))) return gate.refer(ev, 'bot', typed);
    if (!(Number(body.elapsedMs) >= PUBLIC_LIMITS.minFillMs)) return gate.refer(ev, 'too_fast', typed);
    // Check-in by name (0.76): first and last name only, on its own path; the other mode's fields
    // (a page opened before the switch changed) get the referral reply.
    // Pick your name (0.84) has its own requests (names, pick, walkin): a form from another mode gets
    // the referral reply, as a page opened before the switch changed.
    if (guestCheckInOf(ev.flags) === 'pick') return gate.refer(ev, 'wrong_mode', typed);
    const byName = guestCheckInOf(ev.flags) === 'name';
    if (byName !== (body.first !== undefined || body.last !== undefined)) return gate.refer(ev, body.first !== undefined || body.last !== undefined || body.surname !== undefined ? 'wrong_mode' : 'malformed', typed);
    if (byName) return byNameNow(ev, body, typed);
    const rawSurname = typeof body.surname === 'string' ? body.surname : '';
    const surnameKey = canonSurname(rawSurname);
    if (!surnameKey || cleanText(rawSurname, 200).length > PUBLIC_LIMITS.surnameMax || surnameKey.length > PUBLIC_LIMITS.surnameMax) return gate.refer(ev, 'malformed', typed);
    let value;
    let match;
    if (body.last4 !== undefined && body.last4 !== '') {
      if (typeof body.last4 !== 'string' || !/^\d{4}$/.test(body.last4)) return gate.refer(ev, 'malformed', typed, surnameKey);
      value = `m:${body.last4}`;
      match = (g) => g.lookup?.m4 === body.last4;
    } else {
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (!email || email.length > PUBLIC_LIMITS.emailMax || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return gate.refer(ev, 'malformed', typed, surnameKey);
      value = `e:${email}`;
      match = (g) => Boolean(g.email) && g.email.toLowerCase() === email;
    }
    // 4. The soft cap for this surname.
    if (gate.isCapped(ev.id, surnameKey)) return gate.refer(ev, 'capped', typed, surnameKey);
    // 5. The match: exactly one guest.
    const named = guestsOf(db, ev.id).filter((g) => g.active !== false && (g.lookup?.surnames || []).includes(surnameKey));
    const hits = named.filter(match);
    if (hits.length !== 1) {
      gate.addWrong(ev.id, surnameKey, value);
      return gate.refer(ev, hits.length > 1 ? 'ambiguous' : named.length ? 'no_match' : 'not_listed', typed, surnameKey);
    }
    const g = hits[0];
    if (g.deskOnly) return gate.refer(ev, 'desk_only', typed, surnameKey);
    if (g.classification === 'unlisted' && g.approval?.state !== 'approved') return gate.refer(ev, 'unlisted', typed, surnameKey);
    if (g.substitutedBy) return gate.refer(ev, 'substituted', typed, surnameKey);
    const token = randomBytes(32).toString('base64url');
    try {
      commit(ctx, ev.id, { synthetic: 'self' }, { type: 'selfCheckIn', guestId: g.id, tokenHash: tokenHashOf(token) });
    } catch (err) {
      // The window closed between the look and the write, or the save failed: the same reply.
      return gate.refer(ev, err.code === 'registration_closed' ? 'window' : err.code === 'read_only' ? 'read_only' : 'not_saved', typed, surnameKey);
    }
    const now = eventsOf(db).find((e) => e.id === ev.id);
    const fresh = guestsOf(db, ev.id).find((x) => x.id === g.id);
    return { data: { ...statusOf(now, fresh, tablesOf(db, ev.id)), token }, headers: NO_STORE };
  }

  // Check-in by name: one guest of that name on the uploaded list is checked in; a name that is not
  // on the list, two or more guests of that name, or a guest who may not check in here get the
  // referral reply (the guest sees the registration staff). Only a check-in ever writes.
  function byNameNow(ev, body, typed) {
    const okText = (v) => typeof v === 'string' && cleanText(v, 200).length <= PUBLIC_LIMITS.surnameMax;
    const surnameKey = okText(body.last) ? canonSurname(body.last) : '';
    if (!okText(body.first) || !canonName(body.first) || !surnameKey || surnameKey.length > PUBLIC_LIMITS.surnameMax) return gate.refer(ev, 'malformed', typed, surnameKey);
    const keys = nameKeysOf(body.first, [body.last]);
    const tried = `n:${canonName(body.first)}`;
    // The soft cap for this surname (different first names that did not check in a listed guest).
    if (gate.isCapped(ev.id, surnameKey)) return gate.refer(ev, 'capped', typed, surnameKey);
    // A walk-in who cancelled their own check-in (0.85.4) may add themselves again.
    const hits = guestsOf(db, ev.id).filter((g) => sameName(keys, g) && !(g.active === false && g.selfCancelledAt));
    if (hits.length !== 1) {
      gate.addWrong(ev.id, surnameKey, tried);
      return gate.refer(ev, hits.length > 1 ? 'ambiguous_name' : 'not_on_list', typed, surnameKey);
    }
    const g = hits[0];
    const why = g.active === false ? 'inactive' : g.deskOnly ? 'desk_only' : g.substitutedBy || g.substituteFor ? 'substituted'
      : g.approval?.state === 'rejected' || g.arrival?.state === 'cancelled' ? 'rejected' : g.classification === 'unlisted' && g.approval?.state !== 'approved' ? 'unlisted' : null;
    if (why) {
      gate.addWrong(ev.id, surnameKey, tried);
      return gate.refer(ev, why, typed, surnameKey);
    }
    const token = randomBytes(32).toString('base64url');
    try {
      commit(ctx, ev.id, { synthetic: 'self' }, { type: 'selfCheckIn', guestId: g.id, tokenHash: tokenHashOf(token) });
    } catch (err) {
      return gate.refer(ev, err.code === 'registration_closed' ? 'window' : err.code === 'read_only' ? 'read_only' : 'not_saved', typed, surnameKey);
    }
    const now = eventsOf(db).find((e) => e.id === ev.id);
    const fresh = guestsOf(db, ev.id).find((x) => x.id === g.id);
    return { data: { ...statusOf(now, fresh, tablesOf(db, ev.id)), token }, headers: NO_STORE };
  }

  route('POST', '/api/public/event/:code/verify', 'public', async (req) => {
    const started = clock();
    let out;
    try {
      out = verifyNow(req);
    } catch (err) {
      console.error(`${APP_NAME} guest page:`, err.message);
      out = gate.refer(byCode(req.params.code), 'not_saved', gate.typedOf(req.body));
    }
    const wait = padMs ? padMs + Math.floor(Math.random() * padMs * 0.15) - (clock() - started) : 0;
    if (wait > 0) await pause(wait);
    return out;
  });

  // ----- Pick your name (0.84) -----
  // A pick value: this event, this guest, this phone, this 15-minute slot. Never the guest's id.
  const slotOf = (ms) => Math.floor(ms / PICK_LIMITS.slotMs);
  const mac = (s, n) => createHmac('sha256', pickKey).update(s).digest('base64url').slice(0, n);
  const pickOf = (eventId, guestId, device, slot) => mac(`customapp-pick|${eventId}|${guestId}|${device}|${slot}`, 27);
  // The guest a pick value names (in its slot or the one before), or null.
  const guestOfPick = (ev, device, value) => {
    const slot = slotOf(clock());
    const b = Buffer.from(value);
    for (const g of guestsOf(db, ev.id)) {
      for (const s of [slot, slot - 1]) if (timingSafeEqual(Buffer.from(pickOf(ev.id, g.id, device, s)), b)) return g;
    }
    return null;
  };
  // A phone id is the server's: random, with its HMAC for this event (POST …/device makes one).
  const newDevice = (ev) => {
    const r = randomBytes(16).toString('base64url').slice(0, 22);
    return `${r}.${mac(`customapp-device|${ev.id}|${r}`, 22)}`;
  };
  const deviceOf = (ev, headers) => {
    const d = String(headers?.['x-event-device'] || '');
    if (!DEVICE_RE.test(d)) return '';
    const [r, sig] = d.split('.');
    return timingSafeEqual(Buffer.from(mac(`customapp-device|${ev.id}|${r}`, 22)), Buffer.from(sig)) ? d : '';
  };
  const keyOk = (ev, key) => {
    const k = typeof key === 'string' ? key.slice(0, 100) : '';
    return Boolean(ev.qrKeyHash) && Boolean(k) && sameHash(qrKeyHashOf(k), ev.qrKeyHash);
  };
  // The first checks of every pick-mode request, before anything is counted against the event or
  // kept (security review M1): an event that answers, its presence key and (needDevice) a phone id
  // the server signed. A request that fails them gets the quiet reply (the referral's bytes, nothing
  // kept), limited per address only. Returns { ev, device } or { out }.
  const pickEntry = (params, key, headers, ip, needDevice = true) => {
    const ev = byCode(params.code);
    const device = ev ? deviceOf(ev, headers) : '';
    if (!ev || ev.status !== 'live' || !keyOk(ev, key) || (needDevice && !device)) {
      try {
        limits.hit('event-token', `nokey:${String(ip || '')}`);
      } catch {}
      return { out: gate.quiet() };
    }
    return { ev, device };
  };
  // Picks and walk-ins are counted per phone and per address first, then in their own share of the
  // event's bucket ("pick:<event>"), never in the one invitation links and the other modes use: one
  // phone or one address can no longer make every guest's check-in "busy" (second review).
  const pickBucketsOk = (ev, device, addr) => {
    try {
      limits.hit('event-token', `pd:${device}`);
      limits.hit('event-token', `pa:${addr}`);
      limits.hit('event-verify', `pick:${ev.id}`);
      return true;
    } catch {
      return false;
    }
  };
  // The window and the switch (a referral the desk can read).
  const pickClosedWhy = (ev) => closedWhy(ev, new Date(clock()).toISOString()) || (guestCheckInOf(ev.flags) !== 'pick' ? 'wrong_mode' : null);
  const isBot = (body, client, headers) => (body?.website ? true : UA_DENY.test(String(client?.ua || headers?.['user-agent'] || '')));
  const checkedIn = (ev, g, token) => {
    const now = eventsOf(db).find((e) => e.id === ev.id);
    const fresh = guestsOf(db, ev.id).find((x) => x.id === g.id);
    return { now, fresh, data: { ...statusOf(now, fresh, tablesOf(db, ev.id)), token } };
  };
  // Every arrival waiting for a table is told to the event's staff (arrivals.js); never in the way.
  const tell = (ev, g, opts) => {
    try {
      if (arrivals && g && g.arrival?.state === 'checked_in' && !g.seat) arrivals.arrival(ev, g, opts);
    } catch (err) {
      console.error(`${APP_NAME} arrival notification:`, err.message);
    }
  };

  // A phone id for this event, on a phone that has the presence key (the page asks once).
  function deviceNow({ params, body, headers, ip, client }) {
    const e = pickEntry(params, body?.k, headers, ip, false);
    if (e.out) return e.out;
    const { ev } = e;
    const why = pickClosedWhy(ev);
    if (why) return gate.refer(ev, why, {});
    if (isBot(body, client, headers)) return gate.refer(ev, 'bot', {});
    if (!gate.pick.issue(ev, String(ip || ''))) return gate.refer(ev, 'busy', {});
    return { data: { state: 'device', device: newDevice(ev) }, headers: NO_STORE };
  }

  // The type-ahead: at most 8 guests on the list, not yet here, whose surname starts with what was typed.
  function namesNow({ params, query, headers, ip, client }) {
    const e = pickEntry(params, headers?.['x-event-key'], headers, ip);
    if (e.out) return e.out;
    const { ev, device } = e;
    const typed = { surname: cleanText(query?.q, 80), last4: '', email: '' };
    // 1. The limiter: the type-ahead's own share of the event's bucket, and the phone's.
    try {
      limits.hit('event-verify', `names:${ev.id}`);
      limits.hit('event-token', `d:${device}`);
    } catch {
      return gate.refer(ev, 'busy', typed);
    }
    // 2. The window and the switch.
    const why = pickClosedWhy(ev);
    if (why) return gate.refer(ev, why, typed);
    if (isBot(null, client, headers)) return gate.refer(ev, 'bot', typed);
    if (gate.pick.paused(ev.id)) return gate.refer(ev, 'names_paused', typed);
    // The whole list (0.84.2, ?all=1): every guest on the list not yet here, by surname, for the
    // guest page's drop-down. Anyone with the reception QR sees every name: the event's choice.
    if (query?.all === '1') {
      const all = guestsOf(db, ev.id);
      const capped = gate.pick.listWhy(ev, device, String(ip || ''), all.filter((g) => g.active !== false && g.classification !== 'unlisted').length);
      if (capped) return gate.refer(ev, capped, typed);
      const list = all.filter(pickable).map((g) => ({ g, label: pickLabel(g) })).sort((a, b) => a.label.localeCompare(b.label, 'en') || String(a.g.company || '').localeCompare(String(b.g.company || '')));
      return { data: { state: 'names', names: labelled(ev, list, device), more: false, all: true }, headers: NO_STORE };
    }
    // 3. What was typed: fewer than 3 letters → no names.
    const raw = typeof query?.q === 'string' ? query.q : '';
    if (cleanText(raw, 200).length > PUBLIC_LIMITS.surnameMax) return gate.refer(ev, 'malformed', typed);
    const q = canonSurname(raw);
    if (q.length < PICK_LIMITS.minLetters) return { data: { state: 'names', names: [], more: false }, headers: NO_STORE };
    // 4. The limits on different surnames: this phone, this address, the event.
    const capped = gate.pick.noteRoot(ev, device, String(ip || ''), q.slice(0, PICK_LIMITS.minLetters));
    if (capped) return gate.refer(ev, capped, typed, q);
    // 5. The names (and how many were shown this hour).
    const all = guestsOf(db, ev.id);
    const hits = all.filter((g) => pickable(g) && (g.lookup?.surnames || []).some((sn) => sn.startsWith(q)));
    const list = hits.map((g) => ({ g, label: pickLabel(g) })).sort((a, b) => a.label.localeCompare(b.label, 'en') || String(a.g.company || '').localeCompare(String(b.g.company || ''))).slice(0, PICK_LIMITS.maxResults);
    if (!gate.pick.noteNames(ev, list.length, all.filter((g) => g.active !== false && g.classification !== 'unlisted').length)) return gate.refer(ev, 'names_paused', typed, q);
    return { data: { state: 'names', names: labelled(ev, list, device), more: hits.length > list.length }, headers: NO_STORE };
  }
  // The names as sent: a pick value for this phone and slot, and the label; two of the same label
  // show their company.
  const labelled = (ev, list, device) => {
    const count = new Map();
    for (const x of list) count.set(x.label, (count.get(x.label) || 0) + 1);
    const slot = slotOf(clock());
    return list.map(({ g, label }) => ({ pick: pickOf(ev.id, g.id, device, slot), label: count.get(label) > 1 && g.company ? `${label} (${cleanText(g.company, 80)})` : label }));
  };

  // A name picked and confirmed: that guest is checked in, as by verify.
  function pickNow({ params, body, headers, ip, client }) {
    const e = pickEntry(params, body?.k, headers, ip);
    if (e.out) return e.out;
    const { ev, device } = e;
    const addr = String(ip || '');
    const none = { surname: '', last4: '', email: '', picked: true };
    if (!pickBucketsOk(ev, device, addr)) return gate.refer(ev, 'busy', none);
    const why = pickClosedWhy(ev);
    if (why) return gate.refer(ev, why, none);
    if (!body || body.__malformed || typeof body !== 'object') return gate.refer(ev, 'malformed', none);
    if (isBot(body, client, headers)) return gate.refer(ev, 'bot', none);
    if (!(Number(body.elapsedMs) >= PUBLIC_LIMITS.minFillMs)) return gate.refer(ev, 'too_fast', none);
    if (typeof body.pick !== 'string' || !PICK_RE.test(body.pick)) return gate.refer(ev, 'malformed', none);
    if (gate.pick.badCapped(ev.id, device, addr)) return gate.refer(ev, 'pick_capped', none);
    const g = guestOfPick(ev, device, body.pick);
    if (!g) {
      gate.pick.badPick(ev.id, device, addr);
      return gate.refer(ev, 'pick_invalid', none);
    }
    const typed = { surname: g.name?.last || '', first: g.name?.first || '', last4: '', email: '', picked: true };
    const surnameKey = g.lookup?.surnames?.[0] || '';
    const no = notPickableWhy(g);
    if (no) {
      gate.pick.badPick(ev.id, device, addr);
      return gate.refer(ev, no, typed, surnameKey);
    }
    // How many this phone and this address may check in (security review H2).
    const limit = gate.pick.pickWhy(ev.id, device, addr);
    if (limit) return gate.refer(ev, limit, typed, surnameKey);
    const token = randomBytes(32).toString('base64url');
    try {
      commit(ctx, ev.id, { synthetic: 'self' }, { type: 'selfCheckIn', guestId: g.id, tokenHash: tokenHashOf(token) });
    } catch (err) {
      return gate.refer(ev, err.code === 'registration_closed' ? 'window' : err.code === 'read_only' ? 'read_only' : 'not_saved', typed, surnameKey);
    }
    gate.pick.picked(ev, device, addr);
    const out = checkedIn(ev, g, token);
    tell(out.now, out.fresh);
    return { data: out.data, headers: NO_STORE };
  }

  // "I'm a walk-in": surname, first name and company; checked in at once, waiting for a table.
  function walkinNow({ params, body, headers, ip, client }) {
    const e = pickEntry(params, body?.k, headers, ip);
    if (e.out) return e.out;
    const { ev, device } = e;
    const addr = String(ip || '');
    const typed = { ...gate.typedOf({ surname: body?.surname, first: body?.first }), company: cleanText(body?.company, 120), walkIn: true };
    if (!pickBucketsOk(ev, device, addr)) return gate.refer(ev, 'busy', typed);
    const why = pickClosedWhy(ev);
    if (why) return gate.refer(ev, why, typed);
    if (!body || body.__malformed || typeof body !== 'object') return gate.refer(ev, 'malformed', typed);
    if (isBot(body, client, headers)) return gate.refer(ev, 'bot', typed);
    if (!(Number(body.elapsedMs) >= PUBLIC_LIMITS.minFillMs)) return gate.refer(ev, 'too_fast', typed);
    if (!personName(body.surname) || !personName(body.first) || !plainName(body.company, PICK_LIMITS.companyMax) || !canonSurname(fold(body.surname)) || !canonName(fold(body.first))) return gate.refer(ev, 'malformed', typed);
    const surnameKey = canonSurname(fold(body.surname));
    // The surname counts toward the same limits as the type-ahead (the form cannot be used to look
    // names up past them, security review M3).
    const capped = gate.pick.noteRoot(ev, device, addr, surnameKey.slice(0, PICK_LIMITS.minLetters));
    if (capped) return gate.refer(ev, capped, typed, surnameKey);
    // A name a guest already has (compared after folding look-alike letters, L4): a listed guest not
    // yet here picks their name instead (the list would show it after 3 letters anyway); anyone
    // else of that name goes to the desk.
    // A walk-in who cancelled their own check-in (0.85.4) is off the list: they may add themselves again.
    const keys = nameKeysOf(fold(body.first), [fold(body.surname)]);
    const hits = guestsOf(db, ev.id).filter((g) => sameName(keys, g) && !(g.active === false && g.selfCancelledAt));
    if (hits.some(pickable)) return { data: { state: 'pick_instead', message: 'Your name is on the guest list. Choose it from the list.' }, headers: NO_STORE };
    if (hits.length) return gate.refer(ev, hits.some((g) => g.source === 'guest-page') ? 'walkin_again' : hits.some((g) => g.arrival?.state === 'checked_in') ? 'walkin_here' : notPickableWhy(hits[0]) || 'walkin_here', typed, surnameKey);
    // Walk-ins per phone, address and event (security review M2).
    const limit = gate.pick.walkinWhy(ev.id, device, addr);
    if (limit) return gate.refer(ev, limit, typed, surnameKey);
    // The event's chairs: refused once everyone here would be more (the engine checks again).
    const capacity = tablesOf(db, ev.id).filter((t) => t.active !== false).reduce((n, t) => n + t.capacity, 0);
    if (guestsOf(db, ev.id).filter((g) => g.active !== false && g.arrival?.state === 'checked_in').length >= capacity) return gate.refer(ev, 'event_full', typed, surnameKey);
    const token = randomBytes(32).toString('base64url');
    let guestId;
    try {
      guestId = commit(ctx, ev.id, { synthetic: 'self' }, { type: 'selfRegister', first: fold(body.first), last: fold(body.surname), company: fold(body.company), tokenHash: tokenHashOf(token) }).guestIds[0];
    } catch (err) {
      return gate.refer(ev, err.code === 'registration_closed' ? 'window' : err.code === 'read_only' ? 'read_only' : err.code === 'no_eligible_seat' ? 'event_full' : err.code === 'guest_moved' ? 'walkin_again' : 'not_saved', typed, surnameKey);
    }
    gate.pick.walkin(ev, device, addr);
    const out = checkedIn(ev, { id: guestId }, token);
    tell(out.now, out.fresh, { walkIn: true });
    return { data: out.data, headers: NO_STORE };
  }

  // Each answer padded to the same time, whatever happened (pad: ms).
  const padded = (fn, pad) => async (req) => {
    const started = clock();
    let out;
    try {
      out = fn(req);
    } catch (err) {
      console.error(`${APP_NAME} guest page:`, err.message);
      out = gate.refer(byCode(req.params.code), 'not_saved', { surname: '', last4: '', email: '' });
    }
    const wait = pad ? pad + Math.floor(Math.random() * pad * 0.15) - (clock() - started) : 0;
    if (wait > 0) await pause(wait);
    return out;
  };
  route('POST', '/api/public/event/:code/device', 'public', padded(deviceNow, namesPadMs));
  route('GET', '/api/public/event/:code/names', 'public', padded(namesNow, namesPadMs));
  route('POST', '/api/public/event/:code/pick', 'public', padded(pickNow, padMs));
  route('POST', '/api/public/event/:code/walkin', 'public', padded(walkinNow, padMs));

  // The guest's own status, by the token in the header (never the address or the query).
  route('GET', '/api/public/event/:code/status', 'public', ({ params, query, headers }) => {
    const ev = liveOr404(params.code);
    const token = String(headers?.['x-event-token'] || '');
    const seeDesk = { seq: 0, pollMs: pollFor(ev.flags, 'seated'), state: 'see_desk', title: '', firstName: '', table: null, seat: null };
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return { data: seeDesk, headers: NO_STORE };
    const hash = tokenHashOf(token);
    // A phone asking far too often (a stuck page) is answered without any work, never refused.
    try {
      limits.hit('event-token', hash.slice(0, 32));
    } catch {
      return { data: { seq: ev.seq || 0, pollMs: pollFor(ev.flags, 'seated'), unchanged: true }, headers: NO_STORE };
    }
    const g = guestsOf(db, ev.id).find((x) => (x.statusTokens || []).some((t) => t.hash === hash));
    if (!g) return { data: seeDesk, headers: NO_STORE };
    const st = statusOf(ev, g, tablesOf(db, ev.id));
    if (query.since !== undefined && Number(query.since) === st.seq) return { data: { seq: st.seq, pollMs: st.pollMs, unchanged: true }, headers: NO_STORE };
    return { data: st, headers: NO_STORE };
  });

  // The guest cancels their own check-in while PENDING SEATING (0.85.4): by the phone's status token,
  // or by their invitation link. Nothing is said about anyone else: a token that is not a guest's
  // gets "see the desk", as the status does.
  route('POST', '/api/public/event/:code/cancel', 'public', ({ params, headers }) => {
    const ev = liveOr404(params.code);
    const token = String(headers?.['x-event-token'] || '');
    const invite = String(headers?.['x-event-invite'] || '');
    const seeDesk = { data: { state: 'see_desk' }, headers: NO_STORE };
    const byToken = /^[A-Za-z0-9_-]{43}$/.test(token);
    if (!byToken && !INVITE_TOKEN_RE.test(invite)) return seeDesk;
    const hash = byToken ? tokenHashOf(token) : inviteHashOf(invite);
    try {
      limits.hit('event-token', `c:${hash.slice(0, 32)}`);
    } catch {
      return { data: { state: 'not_cancelled' }, headers: NO_STORE };
    }
    const g = guestsOf(db, ev.id).find((x) => x.active !== false && (byToken ? (x.statusTokens || []).some((t) => t.hash === hash) : x.invite?.hash === hash));
    if (!g) return seeDesk;
    try {
      commit(ctx, ev.id, { synthetic: 'self' }, { type: 'selfUndoCheckIn', guestId: g.id, ...(byToken ? { tokenHash: hash } : { inviteHash: hash }) });
    } catch (err) {
      if (err.code === 'stale') {
        const fresh = guestsOf(db, ev.id).find((x) => x.id === g.id);
        return { data: statusOf(eventsOf(db).find((e) => e.id === ev.id), fresh, tablesOf(db, ev.id)), headers: NO_STORE };
      }
      return { data: { state: 'not_cancelled' }, headers: NO_STORE };
    }
    try {
      arrivals?.withdraw?.(ev, g.id);
    } catch {}
    return { data: { state: 'cancelled' }, headers: NO_STORE };
  });
}

// For staff: the referral behind a code, and the guests it could be (by the surname typed).
export function referralFor(gate, db, ev, code) {
  const r = gate.referrals.get(String(code || '').toUpperCase().trim());
  if (!r || r.eventId !== ev.id) return null;
  const guests = r.surnameKey ? guestsOf(db, ev.id).filter((g) => g.active !== false && (g.lookup?.surnames || []).includes(r.surnameKey)) : [];
  return { code: String(code).toUpperCase().trim(), at: new Date(r.at).toISOString(), reason: r.reason, reasonText: REASONS[r.reason] || r.reason, typed: r.typed, capped: Boolean(r.surnameKey) && gate.isCapped(ev.id, r.surnameKey), guests, surnameKey: r.surnameKey };
}
export const guestCapKeys = (g) => g.lookup?.surnames || [];

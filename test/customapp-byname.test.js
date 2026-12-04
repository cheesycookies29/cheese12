// CUSTOM APP → events: check-in by name (0.76; guest list only since 0.83.1). The event's Guest
// check-in switch on "First and last name (guest list)": the guest page asks for the first and last
// name only; one guest of that name on the uploaded list is checked in; a name that is not on the list
// gets the one referral reply (not_on_list: the guest sees the registration staff, who may record a
// walk-in for approval) and nothing is written; a name two guests share goes to the desk too.
// Switched back, the surname and last 4 work as before. Guests added at the door by 0.76 to 0.83.0
// (source 'guest-page') still show, count, export and pass I11.
process.env.CUSTOMAPP_VERIFY_PAD_MS = '0';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { company, eventWith, openForGuests, pub, fixture, newCtx, commitAs, codeOf, USERS } from './support/customapp-kit.js';
import { createApi } from '../server/api.js';
import { nameKeysOf, sameName, canonName, lookupOf } from '../server/customapp/events/model.js';
import { checkInvariants } from '../shared/customapp/invariants.js';
import { GUEST_PAGE_ACTOR, CHANGE_TYPES, guestCheckInOf } from '../shared/customapp/statuses.js';
import { PUBLIC_LIMITS, REASONS } from '../server/customapp/events/public.js';

const ROWS = [
  ['N1', 'José María', 'Dela Cruz', 'Northbay Bank', 'Banking', 'jm@example.com', '0917 123 4417', 'regular', 'sam', '', ''],
  ['N2', 'Ana', 'Reyes', 'Palengke', 'Retail', 'ana@example.com', '0917 123 0004', 'regular', 'tess', '', ''],
  // Two guests of the same name (different companies and mobiles): the name alone cannot tell them apart.
  ['N3', 'Liza', 'Ocampo', 'Palengke', 'Retail', 'l1@example.com', '0917 555 7777', 'regular', '', '', ''],
  ['N4', 'Liza', 'Ocampo', 'Harbor Life', 'Insurance', 'l2@example.com', '0918 555 1234', 'regular', '', '', ''],
  ['N5', 'Pedro', "O'Brien-Santos", 'Acme', '', 'p@example.com', '0917 000 9999', 'regular', '', '', ''],
  ['D1', 'Desk', 'Only', 'Acme', '', 'desk@example.com', '0917 000 2222', 'regular', '', '', ''],
];
async function setup({ rows = ROWS, mode = 'name' } = {}) {
  const c = await company();
  const e = await eventWith(c, { rows });
  const code = await openForGuests(c, e);
  if (mode === 'name') assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'name' })).ok);
  const verify = (body, opts) => pub(c, 'POST', `/api/public/event/${code}/verify`, { elapsedMs: 3000, ...body }, opts);
  const status = (token) => pub(c, 'GET', `/api/public/event/${code}/status`, {}, { headers: { 'x-event-token': token } });
  const reason = async (ref) => (await c.as.lead('GET', `${e.base}/referral/${ref}`)).reason;
  const added = () => c.db.data.caGuests.filter((g) => g.source === 'guest-page');
  const auditOf = (action) => fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a.action === action);
  return { c, e, code, verify, status, reason, added, auditOf };
}
const sansCode = (r) => JSON.stringify(r.body).replace(/"R-\d{4}"/, '"R-****"');
// A guest added at the door by 0.76 to 0.83.0 (selfRegister, no longer made): the record as it was
// written then, so the screens, counts, exports and I11 are checked against data already on a server.
function doorGuest(db, eventId, first, last, { at = new Date().toISOString(), ref = 'TG-D001' } = {}) {
  const display = `${first} ${last}`;
  const g = {
    id: `door-${ref}`, eventId, ref, externalKey: null, source: 'guest-page',
    name: { first, last, display }, designation: '', company: '', industryId: null, industryText: '', email: '', mobile: '',
    classification: 'unlisted', tags: [], rsvp: '', ownerUserId: null,
    arrival: { state: 'checked_in', at, by: null, via: 'qr' },
    approval: { state: 'approved', kind: 'self', auto: true, by: GUEST_PAGE_ACTOR, at, requestedBy: null, requestedAt: at, note: 'Added on the guest page (check-in by name)', classification: 'regular', industryId: null, identity: { name: display, company: '' } },
    seat: null, statusTokens: [], flags: [], notify: { state: 'none' }, deskOnly: false, altSurnames: [], active: true, rev: 0,
  };
  g.lookup = lookupOf(g);
  db.data.caGuests.push(g);
  return g;
}
// What the event keeps on disk (everything a check-in would change).
const stored = (c) => JSON.stringify([c.db.data.caEvents, c.db.data.caGuests, c.db.data.caTables, c.db.data.caChanges, c.db.data.caOutbox]);

describe('Check-in by name (0.76; guest list only, 0.83.1)', () => {
  test('GIVEN names typed with other case, accents, extra spaces, hyphens and apostrophes WHEN matched THEN they match the list exactly once, and a near miss is not a match', async () => {
    const keys = (f, l) => nameKeysOf(f, [l]);
    const listed = { name: { first: 'José María', last: 'Dela Cruz', display: 'José María Dela Cruz' } };
    for (const [f, l] of [['jose maria', 'dela cruz'], ['  JOSÉ   MARÍA ', 'DELA-CRUZ'], ['José-María', 'Dela  Cruz'], ['jose maria', 'dela cruz jr.'], ['José', 'María Dela Cruz']]) assert.ok(sameName(keys(f, l), listed), `${f} ${l}`);
    for (const [f, l] of [['Jose Mari', 'Dela Cruz'], ['Jose Maria', 'De la Cruzz'], ['Maria', 'Dela Cruz'], ['', 'Dela Cruz']]) assert.ok(!sameName(keys(f, l), listed), `${f} ${l} is not the same name`);
    assert.equal(canonName("  O'Brien-Santos "), 'obriensantos');
    assert.ok(sameName(keys('pedro', 'obrien santos'), { name: { first: 'Pedro', last: "O'Brien-Santos", display: "Pedro O'Brien-Santos" } }));
    // Through the guest page: one guest of that name is checked in, as by the surname and digits.
    const { c, e, verify } = await setup();
    const r = await verify({ first: '  jose   MARIA ', last: 'DELA-cruz' });
    assert.deepEqual([r.body.state, r.body.firstName, r.body.table], ['pending', 'José María', null]);
    assert.match(r.body.token, /^[A-Za-z0-9_-]{43}$/);
    assert.deepEqual([e.guest('N1').arrival.state, e.guest('N1').arrival.via], ['checked_in', 'qr']);
    const ch = c.db.data.caChanges.at(-1);
    assert.deepEqual([ch.type, ch.via, ch.actorId], ['selfCheckIn', 'self', null]);
    assert.equal((await verify({ first: 'pedro', last: 'obrien santos' })).body.state, 'pending');
    assert.equal(e.guest('N5').arrival.state, 'checked_in');
  });

  test('GIVEN a name on the list WHEN the guest checks in THEN they wait for a table in their owner\'s queue, and staff seat them as usual', async () => {
    const { c, e, verify, status } = await setup();
    const r = await verify({ first: 'Ana', last: 'Reyes' });
    assert.equal(r.body.state, 'pending');
    const tess = (await c.as.tess('GET', `${e.base}/changes`)).board;
    assert.ok(tess.waiting.some((g) => g.id === e.guest('N2').id && !g.addedAtDoor), 'in Tess\'s queue, not marked as added');
    assert.ok((await e.cmd('tess', { type: 'assign', guestId: e.guest('N2').id, tableId: e.tables[5], seatNo: 1 })).ok);
    const st = (await status(r.body.token)).body;
    assert.deepEqual([st.state, st.table, st.seat], ['seated', 5, null], 'the table, never the chair (0.84.8)');
  });

  test('GIVEN a name not on the list WHEN the guest checks in THEN the uniform referral reply (not_on_list), counted like a wrong attempt, nothing is written, and staff read "Name not on the guest list" by the code', async () => {
    const { c, e, verify, reason, added, auditOf } = await setup();
    const before = stored(c);
    const auditsBefore = fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8');
    const r = await verify({ first: 'Maya', last: 'Stranger', website: '' });
    assert.equal(r.status, 200);
    assert.equal(r.body.state, 'referred');
    assert.match(r.body.referral, /^R-\d{4}$/);
    assert.equal(r.body.token, undefined, 'no status token: not checked in');
    assert.equal(await reason(r.body.referral), 'not_on_list');
    // Nothing written: no guest, no change, no seq, no audit entry.
    assert.equal(stored(c), before, 'the event\'s data is unchanged');
    assert.equal(added().length, 0);
    assert.equal(auditOf('customapp.self-register').length, 0);
    assert.equal(fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8'), auditsBefore, 'no audit entry');
    // The same status, headers and bytes as any other failure (here a malformed one and a shared name).
    const bad = await verify({ first: 'Maya', last: '' });
    const two = await verify({ first: 'Liza', last: 'Ocampo' });
    assert.equal(await reason(bad.body.referral), 'malformed');
    assert.equal(sansCode(r), sansCode(bad));
    assert.equal(sansCode(r), sansCode(two));
    assert.deepEqual(r.headers, bad.headers);
    assert.doesNotMatch(JSON.stringify(r.body), /Maya|Stranger|list|not_on/i);
    // A first name of a surname on the list that is not on it: the same.
    assert.equal(await reason((await verify({ first: 'Maria', last: 'Reyes' })).body.referral), 'not_on_list');
    assert.equal(e.guest('N2').arrival.state, 'expected', 'Ana Reyes is not checked in by another first name');
    // Staff read the reason in plain words, what was typed, and the guests of that surname.
    const ref = await c.as.lead('GET', `${e.base}/referral/${r.body.referral}`);
    assert.equal(ref.reason, 'not_on_list');
    assert.equal(ref.reasonText, REASONS.not_on_list);
    assert.match(ref.reasonText, /^Name not on the guest list: check the spelling with the guest, look them up by name, or record them as a walk-in for approval\.$/);
    assert.deepEqual([ref.typed.first, ref.typed.surname], ['Maya', 'Stranger']);
    assert.deepEqual(ref.guests, []);
    assert.deepEqual((await c.as.sam('GET', `${e.base}/referral/${r.body.referral}`)).reason, 'not_on_list', 'any staff member at the desk reads it');
    // The way in for someone not on the list stays a walk-in for the Super Administrator to approve.
    const w = await e.cmd('sam', { type: 'createUnlisted', guest: { first: 'Maya', last: 'Stranger' } });
    assert.ok(w.ok, JSON.stringify(w));
    const walkin = c.db.data.caGuests.find((g) => g.name.last === 'Stranger');
    assert.deepEqual([walkin.classification, walkin.approval.state, walkin.arrival.state, walkin.source ?? null], ['unlisted', 'pending', 'expected', null]);
    // Until approved, the walk-in's own name on the guest page is still the desk.
    assert.ok(['desk_only', 'unlisted'].includes(await reason((await verify({ first: 'Maya', last: 'Stranger' })).body.referral)));
    assert.deepEqual(checkInvariants({ event: c.db.data.caEvents[0], tables: c.db.data.caTables, guests: c.db.data.caGuests }), []);
  });

  test('GIVEN a spy on db.save() and the timing pad WHEN names not on the list are sent THEN save is never called, and a listed name and an unlisted one take the same padded time', async () => {
    process.env.CUSTOMAPP_VERIFY_PAD_MS = '150';
    try {
      const { c, verify } = await setup();
      const save = c.db.save;
      let saves = 0;
      c.db.save = function spy() {
        saves++;
        return save.call(this);
      };
      const time = async (body) => {
        const t = process.hrtime.bigint();
        const r = await verify(body);
        return [Number(process.hrtime.bigint() - t) / 1e6, r];
      };
      try {
        const [miss, r] = await time({ first: 'Maya', last: 'Stranger' });
        assert.equal(r.body.state, 'referred');
        assert.equal(saves, 0, 'a name not on the list never writes the data file');
        const [hit, ok] = await time({ first: 'Ana', last: 'Reyes' });
        assert.equal(ok.body.state, 'pending');
        assert.ok(saves > 0, 'a check-in does');
        for (const ms of [hit, miss]) assert.ok(ms >= 145 && ms < 400, `padded to about 150 ms (${ms})`);
        assert.ok(Math.abs(hit - miss) < 80, `checked in ${hit} ms and not on the list ${miss} ms look the same`);
      } finally {
        c.db.save = save;
      }
    } finally {
      process.env.CUSTOMAPP_VERIFY_PAD_MS = '0';
    }
  });

  test('GIVEN a name two guests share WHEN the guest checks in THEN the uniform referral reply, with no hint, and nobody is checked in or added', async () => {
    const { c, e, verify, reason, added } = await setup();
    const two = await verify({ first: 'liza', last: 'OCAMPO' });
    assert.equal(two.body.state, 'referred');
    assert.equal(await reason(two.body.referral), 'ambiguous_name');
    const bad = await verify({ first: '', last: 'Ocampo' });
    assert.equal(await reason(bad.body.referral), 'malformed');
    assert.equal(sansCode(two), sansCode(bad), 'the same bytes as any other failure');
    assert.doesNotMatch(JSON.stringify(two.body), /Ocampo|Liza|two|ambiguous/i);
    assert.equal(c.db.data.caGuests.filter((g) => g.arrival.state === 'checked_in').length, 0);
    assert.equal(added().length, 0);
    // Staff read the reason by the code, with the guests of that surname.
    const ref = await c.as.lead('GET', `${e.base}/referral/${two.body.referral}`);
    assert.equal(ref.typed.first, 'liza');
    assert.equal(ref.guests.length, 2);
  });

  test('GIVEN a listed name sent twice, from two phones at once and in another case THEN one check-in, the later phones get its status and staff see "verified again", and nobody is added', async () => {
    const { c, e, verify, added, status } = await setup();
    const first = await verify({ first: 'Ana', last: 'Reyes' });
    const again = await Promise.all([verify({ first: 'ANA ', last: ' reyes' }), verify({ first: 'ana', last: 'Reyes' })]);
    for (const r of again) assert.equal(r.body.state, 'pending');
    assert.notEqual(again[0].body.token, first.body.token);
    const g = e.guest('N2');
    assert.equal(g.statusTokens.length, 3);
    assert.ok(g.flags.some((f) => f.kind === 'reverified_other_device'));
    assert.equal(c.db.data.caChanges.filter((ch) => (ch.diff || []).some((d) => d.id === g.id && d.f === 'arrival' && d.to === 'checked_in')).length, 1, 'checked in once');
    assert.equal((await status(first.body.token)).body.state, 'pending', 'the first phone keeps working');
    // Many phones racing with a name that is not on the list: all go to the desk, nobody is added.
    const many = await Promise.all(Array.from({ length: 6 }, () => verify({ first: 'Rita', last: 'Racer' })));
    assert.ok(many.every((r) => r.body.state === 'referred'));
    assert.equal(added().length, 0);
    assert.equal(c.db.data.caGuests.length, ROWS.length);
  });

  test('GIVEN every chair taken by guests who are here WHEN a name on the list checks in THEN it still checks in, and a name not on the list is the desk (not_on_list), whatever the room', async () => {
    const { c, e, verify, reason } = await setup();
    for (const id of Object.values(e.tables)) assert.ok((await e.cmd('lead', { type: 'table.update', tableId: id, capacity: 1 })).ok);
    for (const ref of ['N1', 'N5', 'D1']) assert.ok((await e.cmd('lead', { type: 'checkIn', guestId: e.guest(ref).id })).ok);
    assert.equal(await reason((await verify({ first: 'One', last: 'TooMany' })).body.referral), 'not_on_list');
    assert.equal((await verify({ first: 'Ana', last: 'Reyes' })).body.state, 'pending', 'a guest on the list is never turned away');
    assert.equal(c.db.data.caGuests.length, ROWS.length);
  });

  test('GIVEN the switch WHEN turned back to Surname and mobile digits THEN name requests get the referral reply and the surname and last 4 work as before, and the other way round', async () => {
    const { c, e, code, verify, reason, added, auditOf } = await setup({ mode: 'mobile' });
    assert.equal((await pub(c, 'GET', `/api/public/event/${code}`)).body.checkIn, 'mobile');
    assert.equal(await reason((await verify({ first: 'Maya', last: 'Stranger' })).body.referral), 'wrong_mode');
    assert.equal(added().length, 0, 'nobody is added while the switch is off');
    assert.equal((await verify({ surname: 'Reyes', last4: '0004' })).body.state, 'pending');
    // Staff turn it on: the page asks for the name, and the surname and digits are refused.
    assert.equal((await e.cmd('sam', { type: 'setFlag', flag: 'guestCheckIn', value: 'name' })).code, 'needs_super_admin');
    assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'name' })).ok);
    assert.equal((await pub(c, 'GET', `/api/public/event/${code}`)).body.checkIn, 'name');
    assert.equal(await reason((await verify({ surname: 'Dela Cruz', last4: '4417' })).body.referral), 'wrong_mode');
    assert.equal((await verify({ first: 'Pedro', last: "O'Brien-Santos" })).body.state, 'pending');
    assert.equal(await reason((await verify({ first: 'Maya', last: 'Stranger' })).body.referral), 'not_on_list');
    // And off again, at once, with no restart.
    assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'mobile' })).ok);
    assert.equal(await reason((await verify({ first: 'Another', last: 'Stranger' })).body.referral), 'wrong_mode');
    assert.equal(added().length, 0);
    assert.equal((await verify({ surname: 'Dela Cruz', last4: '4417' })).body.state, 'pending');
    assert.deepEqual(auditOf('customapp.flag').filter((a) => a.note.startsWith('guestCheckIn')).map((a) => a.note), ['guestCheckIn: mobile → name', 'guestCheckIn: name → mobile']);
    // selfRegister no longer adds anyone in name mode (0.83.1; since 0.84 only a walk-in in pick mode,
    // venue QR only): refused for the guest page in name mode, and never a staff command.
    const ctx = newCtx(c.db, () => new Date().toISOString());
    assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'name' })).ok);
    assert.equal(codeOf(() => commitAs(ctx, e.id, { synthetic: 'self' }, { type: 'selfRegister', first: 'X', last: 'Y', company: 'Z', tokenHash: 'a'.repeat(64) })), 'registration_closed');
    assert.equal(codeOf(() => commitAs(ctx, e.id, c.db.data.users.find((u) => u.username === 'lead'), { type: 'selfRegister', first: 'X', last: 'Y', tokenHash: 'a'.repeat(64) })), 'http400');
    assert.equal((await e.cmd('lead', { type: 'selfRegister', first: 'X', last: 'Y' })).status, 400, 'not a staff command');
    assert.equal(added().length, 0);
  });

  test('GIVEN name mode WHEN the window is closed, self check-in is off, the event is read only, the presence key is missing, or the form is a program\'s THEN the referral reply and nobody is checked in', async () => {
    const { c, e, verify, reason, added } = await setup();
    const name = { first: 'Ana', last: 'Reyes' };
    const cases = [
      [{ first: 'x'.repeat(81), last: 'Stranger' }, 'malformed'],
      [{ first: 'Maya', last: '' }, 'malformed'],
      [{ first: 'Maya', last: '---' }, 'malformed'],
      [{ ...name, website: 'http://spam.example' }, 'bot'],
      [{ ...name, elapsedMs: 200 }, 'too_fast'],
    ];
    for (const [body, why] of cases) assert.equal(await reason((await verify(body)).body.referral), why, JSON.stringify(body).slice(0, 50));
    assert.equal(await reason((await verify(name, { headers: { 'user-agent': 'curl/8.4' } })).body.referral), 'bot');
    const ev = c.db.data.caEvents[0];
    const w = ev.window;
    ev.window = { ...w, closesAt: new Date(Date.now() - 1000).toISOString() };
    assert.equal(await reason((await verify(name)).body.referral), 'window');
    ev.window = w;
    await e.cmd('lead', { type: 'setFlag', flag: 'registrationOpen', value: false });
    assert.equal(await reason((await verify(name)).body.referral), 'registration_closed');
    await e.cmd('lead', { type: 'setFlag', flag: 'registrationOpen', value: true });
    await e.cmd('lead', { type: 'setFlag', flag: 'readOnly', value: true });
    assert.equal(await reason((await verify(name)).body.referral), 'read_only');
    await e.cmd('lead', { type: 'setFlag', flag: 'readOnly', value: false });
    const on = await c.as.lead('POST', `${e.base}/qr-key`, { on: true });
    assert.equal(await reason((await verify(name)).body.referral), 'presence_key');
    assert.equal(await reason((await verify({ ...name, k: 'wrong' })).body.referral), 'presence_key');
    assert.equal(e.guest('N2').arrival.state, 'expected');
    assert.equal((await verify({ ...name, k: on.key })).body.state, 'pending', 'from the reception QR');
    assert.equal(e.guest('N2').arrival.state, 'checked_in');
    assert.equal(await reason((await verify({ first: 'Maya', last: 'Stranger', k: on.key })).body.referral), 'not_on_list');
    assert.equal(added().length, 0);
  });

  test('GIVEN limits ON WHEN a ballroom of phones sends names from one address THEN no 429, the event ceiling gives the referral reply (busy), and the soft cap stops one surname collecting new first names', async () => {
    const before = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const { c, code, added } = await setup();
      const handle = createApi(c.db, { rateLimits: true });
      const send = async (body) => {
        try {
          const res = await handle({ method: 'POST', headers: { 'x-forwarded-for': '203.0.113.7', 'user-agent': 'Mozilla/5.0 (iPhone)' }, socket: { remoteAddress: '127.0.0.1' } }, new URL(`/api/public/event/${code}/verify`, 'http://localhost'), { elapsedMs: 3000, ...body });
          return { status: 200, body: res.data };
        } catch (err) {
          return { status: err.status || 500, body: { error: err.message } };
        }
      };
      // Different first names not on the list for one surname count as wrong attempts: the 9th is capped (8 a quarter of an hour).
      const why = (r) => handle.customapp.gate.referrals.get(r.body.referral)?.reason;
      for (let i = 0; i < PUBLIC_LIMITS.capValues; i++) assert.equal(why(await send({ first: `Name${i}`, last: 'Spammer' })), 'not_on_list');
      assert.equal(why(await send({ first: 'Name99', last: 'Spammer' })), 'capped');
      // Other first names for a surname on the list too; the guest of that name is then capped as well, until the desk clears it.
      for (let i = 0; i < PUBLIC_LIMITS.capValues; i++) assert.equal(why(await send({ first: `Other${i}`, last: 'Dela Cruz' })), 'not_on_list');
      assert.equal(why(await send({ first: 'José María', last: 'Dela Cruz' })), 'capped');
      assert.equal(added().length, 0);
      assert.equal((await send({ first: 'Ana', last: 'Reyes' })).body.state, 'pending', 'a guest on the list is not locked out by it');
      const many = await Promise.all(Array.from({ length: 950 }, () => send({ first: 'Liza', last: 'Ocampo' })));
      assert.equal(many.filter((r) => r.status === 429).length, 0);
      assert.ok(many.every((r) => r.body.state === 'referred'));
      assert.equal(handle.customapp.gate.referrals.get(many.at(-1).body.referral)?.reason, 'busy');
    } finally {
      if (before === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = before;
    }
  });

  test('GIVEN guests added at the door before 0.83.1 WHEN staff work with them THEN they still carry a badge, Find guest filters them, the counts show them, the owner or the Super Administrator corrects the name, the Super Administrator removes a wrong entry (its phone goes to the desk), and the inbox has no burst item', async () => {
    const { c, e, verify, status, reason } = await setup();
    const g = doorGuest(c.db, e.id, 'Mya', 'Strnger');
    await verify({ first: 'Ana', last: 'Reyes' });
    // Their phone (a second device by the name, as any listed guest's).
    const r = await verify({ first: 'Mya', last: 'Strnger' });
    assert.equal(r.body.state, 'pending', 'an approved guest added at the door is on the list now');
    const door = await c.as.lead('GET', `${e.base}/guests?source=door`);
    assert.deepEqual(door.guests.map((x) => [x.displayName, x.addedAtDoor, x.source]), [['Mya Strnger', true, 'guest-page']]);
    assert.equal((await c.as.lead('GET', `${e.base}/guests?q=Reyes`)).guests[0].addedAtDoor, false);
    assert.equal((await c.as.lead('GET', e.base)).counts.addedAtDoor, 1);
    const lead = (await c.as.lead('GET', `${e.base}/changes`)).board;
    const card = lead.waiting.find((x) => x.id === g.id);
    assert.ok(card && card.why.includes('no_owner') && card.addedAtDoor, JSON.stringify(card));
    const sheet = await c.as.lead('GET', `${e.base}/guests/${g.id}`);
    assert.deepEqual([sheet.door.canRename, sheet.door.canRemove, sheet.canSeat, sheet.approval.kind, sheet.approval.state], [true, true, true, 'self', 'approved']);
    assert.ok((await c.as.lead('GET', `${e.base}/room`)).waiting.some((x) => x.guestId === g.id && x.addedAtDoor), 'the room plan marks them');
    // Staff who do not own them cannot touch them; their owner may correct the name only.
    assert.equal((await e.cmd('sam', { type: 'guest.update', guestId: g.id, first: 'Maya' })).code, 'needs_super_admin');
    assert.ok((await e.cmd('lead', { type: 'delegateGuests', ids: [g.id], ownerUserId: c.ids.sam })).ok);
    assert.equal((await c.as.sam('GET', `${e.base}/guests/${g.id}`)).door.canRemove, false);
    assert.ok((await e.cmd('sam', { type: 'guest.update', guestId: g.id, first: 'Maya', last: 'Stranger' })).ok);
    assert.equal(c.db.data.caGuests.find((x) => x.id === g.id).name.display, 'Maya Stranger');
    assert.deepEqual(c.db.data.caGuests.find((x) => x.id === g.id).lookup.surnames, ['stranger']);
    assert.equal((await e.cmd('sam', { type: 'guest.update', guestId: g.id, active: false })).code, 'needs_super_admin');
    assert.equal((await e.cmd('sam', { type: 'guest.update', guestId: e.guest('N1').id, first: 'X' })).code, 'needs_super_admin', 'names on the list are the Super Administrator\'s');
    // The corrected name finds them again from another phone.
    assert.equal((await verify({ first: 'maya', last: 'stranger' })).body.state, 'pending');
    // Removed: off the list and the counts; the phone goes to the desk; the name is the desk too.
    assert.ok((await e.cmd('lead', { type: 'guest.update', guestId: g.id, active: false })).ok);
    assert.equal((await status(r.body.token)).body.state, 'see_desk');
    assert.equal((await c.as.lead('GET', `${e.base}/guests?source=door`)).total, 0);
    assert.equal((await c.as.lead('GET', e.base)).counts.addedAtDoor, 0);
    assert.equal(await reason((await verify({ first: 'Maya', last: 'Stranger' })).body.referral), 'inactive');
    // Many guests added at the door within 5 minutes no longer raise an inbox item (the page adds nobody).
    for (let i = 0; i < 11; i++) doorGuest(c.db, e.id, `Crowd${i}`, `Person${i}`, { ref: `TG-D1${String(i).padStart(2, '0')}` });
    const items = (await c.as.lead('GET', `${e.base}/exceptions`)).items;
    assert.ok(!items.some((it) => it.kind === 'added_burst'), JSON.stringify(items.map((it) => it.kind)));
    assert.deepEqual(checkInvariants({ event: c.db.data.caEvents[0], tables: c.db.data.caTables, guests: c.db.data.caGuests }), []);
  });

  test('GIVEN guests added at the door before 0.83.1 WHEN the event is exported THEN the JSON and the guests CSV carry the source', async () => {
    const { c, e } = await setup();
    doorGuest(c.db, e.id, 'Maya', 'Stranger');
    const exp = await c.as.lead('GET', `${e.base}/export.json`);
    const g = exp.guests.find((x) => x.name.last === 'Stranger');
    assert.equal(g.source, 'guest-page');
    assert.equal(g.approval.auto, true);
    assert.equal(exp.guests.find((x) => x.externalKey === 'N1').source, undefined);
    const csv = (await c.as.lead('GET', `${e.base}/export.csv?kind=guests`)).toString('utf8');
    const lines = csv.trim().split('\r\n');
    assert.match(lines[0], /,Source,Active$/);
    assert.match(lines.find((l) => l.includes('Stranger')), /,Added at the door \(guest page\),Yes$/);
    assert.match(lines.find((l) => l.includes('Dela Cruz')), /,Guest list,Yes$/);
  });
});

describe('I11: an unlisted guest is checked in only once approved; an automatic approval only for a guest added at the door', () => {
  test('GIVEN a guest added at the door before 0.83.1 WHEN the records are broken by hand THEN I11 catches the breaks, and the engine no longer adds such a guest in name mode', () => {
    const db = fixture({ tables: [{ n: 1 }], guests: [{ ref: 'A' }], flags: { registrationOpen: true, guestCheckIn: 'name' } });
    const ctx = newCtx(db);
    assert.equal(guestCheckInOf(db.data.caEvents[0].flags), 'name');
    const g = doorGuest(db, 'ev1', 'Maya', 'Stranger', { at: '2026-12-09T11:00:00.000Z' });
    const state = () => ({ event: db.data.caEvents[0], tables: db.data.caTables, guests: db.data.caGuests });
    assert.deepEqual(checkInvariants(state()), []);
    const rules = () => checkInvariants(state()).map((v) => v.rule);
    // The guest page no longer adds a guest in name mode (only a walk-in in pick mode, 0.84).
    assert.equal(codeOf(() => commitAs(ctx, 'ev1', { synthetic: 'self' }, { type: 'selfRegister', first: 'New', last: 'Person', company: 'Acme', tokenHash: 'c'.repeat(64) })), 'registration_closed');
    assert.equal(db.data.caGuests.length, 2);
    assert.ok(CHANGE_TYPES.includes('selfRegister'), 'kept so the change log of an event from 0.76 to 0.83.0 still reads');
    // An automatic approval on anyone but a guest added on the guest page.
    const saved = { ...g };
    g.source = undefined;
    assert.deepEqual(rules(), ['I11']);
    Object.assign(g, saved);
    g.approval = { ...g.approval, by: USERS.lead.id };
    assert.deepEqual(rules(), ['I11']);
    Object.assign(g, saved);
    // Checked in while waiting for approval (a walk-in is not).
    g.approval = { state: 'pending', kind: 'walkin' };
    assert.deepEqual(rules(), ['I11']);
    Object.assign(g, saved);
    assert.deepEqual(rules(), []);
    // A guest on the list who is here cannot be made unlisted (it would break I11).
    db.data.caGuests[0].arrival = { state: 'checked_in', at: '2026-12-09T10:30:00.000Z', by: USERS.lead.id, via: 'desk' };
    assert.equal(codeOf(() => commitAs(ctx, 'ev1', USERS.lead, { type: 'guest.update', guestId: 'g-A', classification: 'unlisted' })), 'http400');
  });
});

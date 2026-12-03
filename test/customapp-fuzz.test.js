// CUSTOM APP → events: seeded random command sequences (US-013, AC-079). Random actors (the Super
// Administrator, two staff, a CORE administrator), random guests and tables, wrong scopes and stale
// revisions, over reserved and confirmed seats. After every step every invariant holds, no seat is a
// hold or lapses, a seat is only ever cleared by a release or an unseat, and every refusal is from
// the catalogue (or a 400 for input that makes no sense). FUZZ_SEEDS raises the count (1,000 at the
// freeze); a failure prints its seed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, newCtx, commitAs, USERS } from './support/customapp-kit.js';
import { checkInvariants } from '../shared/customapp/invariants.js';
import { REFUSALS } from '../shared/customapp/refusals.js';
import { SEAT_STATUSES, GUEST_PAGE_ACTOR } from '../shared/customapp/statuses.js';
import { lookupOf } from '../server/customapp/events/model.js';

const SEEDS = Number(process.env.FUZZ_SEEDS) || 200;
const STEPS = 70;
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32);
}

function world(rand) {
  const tables = [
    { n: 1, cls: 'preferred', owner: 'sam', cap: 4 }, { n: 2, cls: 'regular', owner: 'sam', cap: 3 }, { n: 3, cls: 'regular', owner: 'tess', cap: 4 },
    { n: 4, cls: 'regular', cap: 2 }, { n: 5, cls: 'employee', owner: 'tess', cap: 3 }, { n: 6, cls: 'mixed', cap: 2 },
  ];
  const owners = [null, 'sam', 'tess'];
  const guests = Array.from({ length: 22 }, (_, i) => {
    const cls = i < 5 ? 'preferred' : i > 18 ? 'employee' : 'regular';
    return { ref: `F${i}`, cls, owner: owners[Math.floor(rand() * 3)], arrived: rand() < 0.3, seat: cls === 'preferred' && i < 4 ? [1, i + 1, 'reserved'] : null };
  });
  for (const g of guests) if (g.seat && g.arrived) g.seat[2] = 'confirmed';
  // Self check-in open, with check-in by name (0.76; it no longer adds anyone, 0.83.1) or pick your
  // name (0.84, with the presence key): there the guest page checks in guests on the list and adds
  // walk-ins (selfRegister). Guests added in name mode before 0.83.1 are in the world (seedDoorGuests).
  const mode = rand() < 0.5 ? 'pick' : 'name';
  const db = fixture({ tables, guests, settings: { mixedTables: rand() < 0.5, releaseDelegable: rand() < 0.3, seatNumbers: rand() < 0.7 ? 'all' : 'preferred' }, flags: { registrationOpen: true, guestCheckIn: mode } });
  if (mode === 'pick') db.data.caEvents[0].qrKeyHash = 'f'.repeat(64);
  seedDoorGuests(db);
  return db;
}
// Two guests added at the door by 0.76 to 0.83.0 (the record selfRegister wrote): checked in, approved
// automatically, unlisted, unowned and waiting.
function seedDoorGuests(db) {
  const at = '2026-12-09T10:45:00.000Z';
  for (const [i, last] of ['Doorone', 'Doortwo'].entries()) {
    const g = {
      id: `g-D${i}`, eventId: 'ev1', ref: `TG-D00${i + 1}`, externalKey: null, source: 'guest-page', name: { first: 'Door', last, display: `Door ${last}` },
      designation: '', company: '', industryId: null, industryText: '', email: '', mobile: '', classification: 'unlisted', tags: [], rsvp: '', ownerUserId: null,
      arrival: { state: 'checked_in', at, by: null, via: 'qr' },
      approval: { state: 'approved', kind: 'self', auto: true, by: GUEST_PAGE_ACTOR, at, requestedBy: null, requestedAt: at, classification: 'regular', industryId: null },
      seat: null, statusTokens: [], flags: [], notify: { state: 'none' }, deskOnly: false, altSurnames: [], active: true, rev: 0,
    };
    g.lookup = lookupOf(g);
    db.data.caGuests.push(g);
  }
}

function randomCommand(rand, db) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const g = () => pick(db.data.caGuests).id;
  const t = () => pick(db.data.caTables).id;
  const seat = () => (rand() < 0.1 ? null : 1 + Math.floor(rand() * 4));
  const kinds = [
    () => ({ type: 'checkIn', guestId: g() }),
    () => ({ type: 'checkIn', guestId: g() }),
    () => ({ type: 'undoCheckIn', guestId: g() }),
    () => ({ type: 'assign', guestId: g(), tableId: t(), seatNo: seat() }),
    () => ({ type: 'assign', guestId: g(), tableId: t(), seatNo: seat() }),
    () => ({ type: 'assign', placements: [{ guestId: g(), tableId: t(), seatNo: seat() }, { guestId: g(), tableId: t(), seatNo: seat() }], allowSplit: rand() < 0.5 }),
    // Tier 2: walk-ins, substitutes and their approval, groups sent to the Super Administrator, resend.
    () => ({ type: 'createUnlisted', guest: { first: 'Walk', last: `In${Math.floor(rand() * 99)}` } }),
    // The guest page: a walk-in adds themselves (pick mode only; refused in name mode and changes
    // nothing), and a guest on the list checks in (selfCheckIn).
    () => ({ type: 'selfRegister', first: 'Door', last: `Guest${Math.floor(rand() * 40)}`, company: 'Acme', tokenHash: 'd'.repeat(64), asGuestPage: true }),
    () => ({ type: 'selfCheckIn', guestId: g(), tokenHash: 'e'.repeat(64), asGuestPage: true }),
    () => ({ type: 'substitute', originalId: g(), newGuest: { first: 'Sub', last: `Stitute${Math.floor(rand() * 99)}` }, seat: rand() < 0.3 ? 'release' : 'transfer' }),
    () => ({ type: 'approve', guestId: g(), classification: pick(['preferred', 'regular', 'employee']), seat: rand() < 0.3 ? 'release' : 'transfer' }),
    () => ({ type: 'reject', guestId: g(), note: 'Not on the list' }),
    () => ({ type: 'refer', guestIds: [g(), g()] }),
    () => ({ type: 'notify', guestId: g() }),
    () => ({ type: 'transfer', guestId: g(), tableId: t(), seatNo: seat() }),
    () => ({ type: 'swap', guestIds: [g(), g()] }),
    () => ({ type: 'unseat', guestId: g(), reason: 'fuzz' }),
    () => ({ type: 'reserve', guestId: g(), tableId: t(), seatNo: seat() }),
    () => ({ type: 'release', guestId: g(), reason: rand() < 0.9 ? 'No-show' : '' }),
    () => ({ type: 'table.update', tableId: t(), capacity: 1 + Math.floor(rand() * 5) }),
    () => ({ type: 'table.update', tableId: t(), active: rand() < 0.6 }),
    () => ({ type: 'table.update', tableId: t(), classification: pick(['preferred', 'regular', 'employee', 'mixed']) }),
    () => ({ type: 'table.update', tableId: t(), ownerUserId: pick([null, USERS.sam.id, USERS.tess.id]) }),
    () => ({ type: 'table.relocate', fromTableId: t(), toTableId: t(), deactivate: rand() < 0.5 }),
    () => ({ type: 'guest.update', guestId: g(), ownerUserId: pick([null, USERS.sam.id, USERS.tess.id]) }),
    () => ({ type: 'guest.update', guestId: g(), classification: pick(['preferred', 'regular', 'employee']) }),
    () => ({ type: 'setFlag', flag: 'readOnly', value: rand() < 0.3 }),
    () => ({ type: 'event.update', settings: { mixedTables: rand() < 0.5 } }),
  ];
  const cmd = pick(kinds)();
  // A stale revision now and then, and a replayed opId now and then.
  if (rand() < 0.15 && cmd.guestId) cmd.expect = { [cmd.guestId]: Math.floor(rand() * 3) };
  cmd.opId = rand() < 0.05 ? 'replayed' : `op-${Math.floor(rand() * 1e9)}`;
  return cmd;
}

test('GIVEN 200 seeds WHEN random sequences of assign, check-in, release, transfer, swap, substitute, group, reclassify, deactivate, delegate, guests added at the door before 0.83.1, guest page check-ins and walk-ins (pick mode only) run over reserved and confirmed guests with wrong scopes and stale revs THEN checkInvariants is [] after every step, no holds exist, nothing is released by expiry and every refusal is from the catalogue', () => {
  const tally = { ok: 0, refused: 0, bad: 0, codes: new Set() };
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rand = rng(seed);
    const db = world(rand);
    const ctx = newCtx(db);
    const actors = [USERS.lead, USERS.lead, USERS.sam, USERS.tess, USERS.ada];
    for (let step = 0; step < STEPS; step++) {
      let actor = actors[Math.floor(rand() * actors.length)];
      const cmd = randomCommand(rand, db);
      if (cmd.asGuestPage) {
        delete cmd.asGuestPage;
        actor = { synthetic: 'self', username: 'guest page' };
      }
      const seatsBefore = new Map(db.data.caGuests.map((g) => [g.id, g.seat]));
      const where = `seed ${seed}, step ${step}: ${actor.username} ${JSON.stringify(cmd)}`;
      const guestsBefore = db.data.caGuests.length;
      const pickMode = db.data.caEvents[0].flags.guestCheckIn === 'pick';
      try {
        commitAs(ctx, 'ev1', actor, cmd);
        if (cmd.type === 'selfRegister') {
          assert.ok(pickMode, `${where}: the guest page added a guest in name mode`);
          const added = db.data.caGuests.at(-1);
          assert.deepEqual([added.source, added.arrival.state, added.approval.state, added.approval.auto, added.seat, added.company], ['guest-page', 'checked_in', 'approved', true, null, 'Acme'], where);
          tally.walkins = (tally.walkins || 0) + 1;
        }
        tally.ok++;
      } catch (err) {
        if (err.code === 'ERR_ASSERTION') throw err;
        if (cmd.type === 'selfRegister') assert.equal(db.data.caGuests.length, guestsBefore, `${where}: refused, and nobody added`);
        if (err.status === 400) tally.bad++;
        else {
          assert.ok(err.code && REFUSALS[err.code], `${where}: refused outside the catalogue: ${err.status} ${err.message}`);
          assert.equal(err.status, REFUSALS[err.code].status, where);
          tally.refused++;
          tally.codes.add(err.code);
        }
      }
      const state = { event: db.data.caEvents[0], tables: db.data.caTables, guests: db.data.caGuests };
      assert.deepEqual(checkInvariants(state), [], where);
      for (const g of db.data.caGuests) {
        if (g.seat) assert.ok(SEAT_STATUSES.includes(g.seat.status) && !('expiresAt' in g.seat), `${where}: ${g.ref} holds ${JSON.stringify(g.seat)}`);
        // A seat is cleared only by a release or an unseat, never by time.
        // (A substitute's approval hands the invitee's seat over in the same change, or releases it.)
        if (seatsBefore.get(g.id) && !g.seat) assert.ok(['release', 'unseat', 'substitute', 'approve'].includes(db.data.caChanges.at(-1)?.type), `${where}: ${g.ref} lost a seat`);
      }
    }
  }
  assert.ok(tally.ok > SEEDS * 5, `enough changes were made (${tally.ok})`);
  assert.ok(tally.walkins > 0, 'walk-ins were added in pick mode');
  if (process.env.FUZZ_REPORT) console.log(tally);
  for (const code of ['out_of_scope', 'needs_super_admin', 'table_full', 'seat_taken', 'not_eligible', 'stale', 'already_checked_in', 'read_only', 'table_has_claims', 'guest_moved']) assert.ok(tally.codes.has(code), `the fuzz never produced ${code}`);
});

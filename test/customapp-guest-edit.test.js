// CUSTOM APP → events: Find guest → Add guest, Edit guest and Remove guest (0.84.5). The Super
// Administrator only; an added guest goes through the guest list upload's checks; removing frees the
// seat and takes them off every list; adding them again puts them back.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { company, eventWith } from './support/customapp-kit.js';

const ROWS = [
  ['P1', 'Maria', 'Santos', 'Northbay Bank', 'Banking', 'maria@example.com', '+63 917 123 4417', 'preferred', 'sam', '1', '1'],
  ['R1', 'Ana', 'Cruz', 'Northbay Bank', 'Banking', 'ana@example.com', '0917 123 0003', 'regular', 'sam', '', ''],
];

describe('0.84.5: add, edit and remove a guest on Find guest', async () => {
  const c = await company();
  const e = await eventWith(c, { rows: ROWS });
  const lead = c.as.lead;
  const listed = async (q) => (await lead('GET', `${e.base}/guests?q=${encodeURIComponent(q)}`)).guests;
  let added;

  test('GIVEN event staff WHEN they add a guest THEN refused: only the Super Administrator', async () => {
    const r = await c.as.sam('POST', `${e.base}/guests`, { first: 'Lito', last: 'Lapid', company: 'Acme' });
    assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(r));
    assert.equal((await listed('Lapid')).length, 0);
  });
  test('GIVEN the Super Administrator WHEN they add a guest with details THEN listed, with a ref, as the upload would make them', async () => {
    const r = await lead('POST', `${e.base}/guests`, { first: 'Lito', last: 'Lapid', company: 'Acme', designation: 'CEO', email: 'Lito@Example.com', mobile: '0917 555 0101', classification: 'preferred', industry: 'Banking', ownerUserId: c.ids.sam });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(r.ref, /^[A-Z]+-\d{4}$/);
    added = c.db.data.caGuests.find((g) => g.id === r.guestId);
    assert.equal(added.name.display, 'Lito Lapid');
    assert.equal(added.email, 'lito@example.com');
    assert.equal(added.classification, 'preferred');
    assert.equal(added.ownerUserId, c.ids.sam);
    assert.ok(added.industryId);
    assert.equal(added.arrival.state, 'expected');
    assert.equal((await listed('Lapid')).length, 1);
  });
  test('GIVEN the same name and company WHEN added again THEN 409, already on the list, nothing added', async () => {
    const n = c.db.data.caGuests.length;
    const r = await lead('POST', `${e.base}/guests`, { first: 'lito', last: 'LAPID', company: 'Acme' });
    assert.equal(r.status, 409, JSON.stringify(r));
    assert.match(r.error, /already on the list/);
    assert.equal(c.db.data.caGuests.length, n);
  });
  test('GIVEN wrong input WHEN added THEN 400 in plain words', async () => {
    for (const [body, re] of [[{ first: 'X' }, /surname/], [{ last: 'Y', email: 'not-an-email' }, /email/], [{ last: 'Y', industry: 'Shipping' }, /industry/], [{ last: 'Y', industryId: 'nope' }, /industry/], [{ last: 'Y', classification: 'zzz' }, /preferred, regular or employee/], [{ last: 'Y', ownerUserId: 'nobody' }, /owner/]]) {
      const r = await lead('POST', `${e.base}/guests`, body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.match(r.error, re);
    }
  });
  test('GIVEN the added guest WHEN the Super Administrator edits their details THEN saved; staff cannot', async () => {
    const r = await e.cmd('lead', { type: 'guest.update', guestId: added.id, first: 'Manuel', last: 'Lapid', company: 'Acme Corp', mobile: '0917 555 0202', classification: 'regular' });
    assert.ok(r.ok, JSON.stringify(r));
    const g = c.db.data.caGuests.find((x) => x.id === added.id);
    assert.equal(g.name.display, 'Manuel Lapid');
    assert.equal(g.company, 'Acme Corp');
    assert.equal(g.classification, 'regular');
    const s = await e.cmd('sam', { type: 'guest.update', guestId: added.id, company: 'Nope' });
    assert.ok(s.status >= 400, JSON.stringify(s));
  });
  test('GIVEN a seated, checked-in guest WHEN removed THEN off the list, seat freed, guest page ended, in the history; staff cannot remove', async () => {
    const g0 = e.guest('R1');
    assert.ok((await e.cmd('sam', { type: 'checkIn', guestId: g0.id })).ok);
    const seat = await e.cmd('sam', { type: 'assign', guestId: g0.id, tableId: e.tables[3], seatNo: 4 });
    assert.ok(seat.ok, JSON.stringify(seat));
    const no = await e.cmd('sam', { type: 'guest.remove', guestId: g0.id });
    assert.ok(no.status >= 400, JSON.stringify(no));
    const r = await e.cmd('lead', { type: 'guest.remove', guestId: g0.id });
    assert.ok(r.ok, JSON.stringify(r));
    const g = e.guest('R1');
    assert.equal(g.active, false);
    assert.equal(g.seat, null);
    assert.deepEqual(g.statusTokens, []);
    assert.equal((await listed('Cruz')).length, 0);
    const table = (await lead('GET', e.base)).tables.find((t) => t.id === e.tables[3]);
    assert.equal(table.claims, 0, 'the chair is free again');
    const ch = c.db.data.caChanges.filter((x) => x.eventId === e.id && x.type === 'guest.remove');
    assert.equal(ch.length, 1);
    assert.equal((await e.cmd('lead', { type: 'guest.remove', guestId: g0.id })).status, 400, 'already off');
  });
  test('GIVEN a removed guest WHEN added again (by hand or in an upload) THEN back on the list, the same record', async () => {
    const g0 = e.guest('R1');
    const r = await lead('POST', `${e.base}/guests`, { ref: 'R1', first: 'Ana', last: 'Cruz', company: 'Northbay Bank' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.guestId, g0.id);
    assert.equal(r.back, true);
    assert.equal(e.guest('R1').active, true);
    assert.equal((await listed('Cruz')).length, 1);
    // An upload brings a removed guest back too.
    assert.ok((await e.cmd('lead', { type: 'guest.remove', guestId: g0.id })).ok);
    const pv = await lead('POST', `${e.base}/import`, { format: 'csv', data: 'Ref,First name,Surname,Company\nR1,Ana,Cruz,Northbay Bank\n' });
    assert.ok((await lead('POST', `${e.base}/import/${pv.jobId}/apply`, {})).ok);
    assert.equal(e.guest('R1').active, true);
  });
  test('GIVEN the list WHEN read with offset and limit (Find guest scrolls, 0.84.6) THEN the pages join up to the whole list in order', async () => {
    const all = await lead('GET', `${e.base}/guests?limit=300`);
    const a = await lead('GET', `${e.base}/guests?offset=0&limit=2`);
    const b = await lead('GET', `${e.base}/guests?offset=2&limit=300`);
    assert.equal(a.total, all.total);
    assert.deepEqual([...a.guests, ...b.guests].map((g) => g.id), all.guests.map((g) => g.id));
    assert.equal((await lead('GET', `${e.base}/guests?offset=9999`)).guests.length, 0);
    assert.equal((await lead('GET', `${e.base}/guests?offset=-5&limit=1`)).offset, 0);
  });
});

// 0.85.6: Find guest → Select → Select all → Remove selected, one command for all of them.
describe('0.85.6: remove the selected guests at once', async () => {
  const c = await company();
  const e = await eventWith(c, {
    rows: [
      ['A1', 'Ben', 'Reyes', 'Acme', 'Banking', 'ben@example.com', '0917 000 0001', 'regular', 'sam', '', ''],
      ['A2', 'Cora', 'Lim', 'Acme', 'Banking', 'cora@example.com', '0917 000 0002', 'regular', 'sam', '', ''],
      ['A3', 'Dan', 'Tan', 'Acme', 'Banking', 'dan@example.com', '0917 000 0003', 'regular', 'sam', '', ''],
      ['A4', 'Eva', 'Go', 'Acme', 'Banking', 'eva@example.com', '0917 000 0004', 'regular', 'sam', '', ''],
    ],
  });
  const ids = (...refs) => refs.map((r) => e.guest(r).id);
  const changes = () => c.db.data.caChanges.filter((x) => x.eventId === e.id && x.type === 'guest.removeMany');

  test('GIVEN event staff WHEN they remove several guests THEN refused, nobody is removed', async () => {
    const r = await e.cmd('sam', { type: 'guest.removeMany', guestIds: ids('A1', 'A2') });
    assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(r));
    assert.equal(e.guest('A1').active, true);
    assert.equal(changes().length, 0);
  });
  test('GIVEN a seated, checked-in guest, one not arrived and one already removed WHEN the Super Administrator removes all three THEN the two still on the list go in one change, the seat is freed', async () => {
    assert.ok((await e.cmd('sam', { type: 'checkIn', guestId: e.guest('A1').id })).ok);
    assert.ok((await e.cmd('sam', { type: 'assign', guestId: e.guest('A1').id, tableId: e.tables[4], seatNo: 2 })).ok);
    assert.ok((await e.cmd('lead', { type: 'guest.remove', guestId: e.guest('A3').id })).ok);
    const r = await e.cmd('lead', { type: 'guest.removeMany', guestIds: [...ids('A1', 'A2', 'A3'), e.guest('A1').id] });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.removed, 2);
    assert.equal(r.seatsFreed, 1);
    assert.equal(r.skipped, 1, 'A3 was already off the list');
    for (const ref of ['A1', 'A2']) {
      const g = e.guest(ref);
      assert.equal(g.active, false, ref);
      assert.equal(g.seat, null, ref);
      assert.deepEqual(g.statusTokens, [], ref);
    }
    assert.equal(e.guest('A4').active, true, 'a guest not selected stays');
    const table = (await c.as.lead('GET', e.base)).tables.find((t) => t.id === e.tables[4]);
    assert.equal(table.claims, 0, 'the chair is free again');
    assert.equal(changes().length, 1, 'one change for all of them');
    assert.deepEqual([...changes()[0].guestIds].sort(), ids('A1', 'A2').sort());
    const list = (await c.as.lead('GET', `${e.base}/guests?limit=300`)).guests.map((g) => g.id);
    assert.deepEqual(list, ids('A4'));
  });
  test('GIVEN guests already off the list, none chosen, or one not in this event WHEN removed THEN 400 or 404, nothing changes', async () => {
    assert.equal((await e.cmd('lead', { type: 'guest.removeMany', guestIds: ids('A1', 'A3') })).status, 400);
    assert.equal((await e.cmd('lead', { type: 'guest.removeMany', guestIds: [] })).status, 400);
    assert.equal((await e.cmd('lead', { type: 'guest.removeMany' })).status, 400);
    const r = await e.cmd('lead', { type: 'guest.removeMany', guestIds: [e.guest('A4').id, 'nope'] });
    assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(r));
    assert.equal(e.guest('A4').active, true, 'one unknown id refuses the whole change');
    assert.equal(changes().length, 1);
  });
  test('GIVEN the Find guest screen THEN the Super Administrator has Select, Select all and Remove selected, and the history names the change', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../public/js/views/customapp.js', import.meta.url), 'utf8');
    assert.match(src, /ev\.role === 'super' \? html`<p class="ca-seltools">/);
    assert.match(src, /Select all \$\{loaded\.total\}/);
    assert.match(src, /type: 'guest\.removeMany', guestIds/);
    assert.match(src, /'guest\.removeMany': 'Removed from the list \(with others\)'/);
  });
});

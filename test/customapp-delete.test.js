// CUSTOM APP → events: deleting an event (0.84.4). Only those who can create events, never while it
// is live, only with its name typed exactly; everything of that event goes, other events stay.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { company, eventWith } from './support/customapp-kit.js';

const ROWS = [
  ['P1', 'Maria', 'Santos', 'Northbay Bank', 'Banking', 'maria@example.com', '+63 917 123 4417', 'preferred', 'sam', '1', '1'],
  ['R1', 'Ana', 'Cruz', 'Northbay Bank', 'Banking', 'ana@example.com', '0917 123 0003', 'regular', 'sam', '', ''],
];
const COLLS = ['caTables', 'caGuests', 'caChanges', 'caOutbox'];
const rowsOf = (c, id) => Object.fromEntries(COLLS.map((k) => [k, (c.db.data[k] || []).filter((x) => x.eventId === id).length]));

describe('0.84.4: delete an event', async () => {
  const c = await company();
  const gone = await eventWith(c, { rows: ROWS });
  const kept = await eventWith(c, { rows: ROWS });
  const name = c.db.data.caEvents.find((e) => e.id === gone.id).name;
  const statusTo = async (e, status) => {
    const now = await c.as.lead('GET', e.base);
    return c.as.lead('PATCH', e.base, { rev: now.rev, status });
  };

  test('GIVEN an event WHEN its staff or its Super Administrator (event staff accounts) delete it THEN 403: only those who can create events may', async () => {
    for (const who of ['sam', 'lead']) assert.equal((await c.as[who]('POST', `${gone.base}/delete`, { confirmName: name })).status, 403, who);
    assert.ok(c.db.data.caEvents.some((e) => e.id === gone.id));
  });
  test('GIVEN a live event WHEN an administrator deletes it THEN 400, close it first, and nothing is removed', async () => {
    const r = await statusTo(gone, 'live');
    assert.equal(r.status, 'live', JSON.stringify(r));
    const d = await c.admin('POST', `${gone.base}/delete`, { confirmName: name });
    assert.equal(d.status, 400);
    assert.match(d.error, /live\. Close it first/);
    assert.ok(rowsOf(c, gone.id).caGuests > 0);
    assert.equal((await statusTo(gone, 'closed')).status, 'closed');
  });
  test('GIVEN a closed event WHEN the name typed is wrong or missing THEN 400 and nothing is removed', async () => {
    for (const confirmName of [undefined, '', name.toLowerCase(), `${name}x`]) {
      const d = await c.admin('POST', `${gone.base}/delete`, { confirmName });
      assert.equal(d.status, 400, String(confirmName));
    }
    assert.ok(c.db.data.caEvents.some((e) => e.id === gone.id));
  });
  test('GIVEN a closed event and its 5-minute copies WHEN deleted with its name THEN its event, tables, guests, history, emails, bell links and copies go; the other event is untouched', async () => {
    const ev = c.db.data.caEvents.find((e) => e.id === gone.id);
    const other = c.db.data.caEvents.find((e) => e.id === kept.id);
    const dir = path.join(c.db.dir, 'backups', 'events');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${ev.code}-20261209T180000000Z-seq5.json`), '{}');
    fs.writeFileSync(path.join(dir, `${other.code}-20261209T180000000Z-seq5.json`), '{}');
    c.db.data.notifications = [...(c.db.data.notifications || []), { id: 'n-gone', link: `#/customapp/find?e=${ev.id}&status=waiting` }, { id: 'n-kept', link: `#/customapp/find?e=${other.id}` }];
    c.db.data.caOutbox = [...(c.db.data.caOutbox || []), { id: 'o-gone', eventId: ev.id }];
    const before = rowsOf(c, kept.id);
    const guests = rowsOf(c, gone.id).caGuests;
    const r = await c.admin('POST', `${gone.base}/delete`, { confirmName: `  ${name} ` });
    assert.equal(r.deleted, true, JSON.stringify(r));
    assert.equal(r.guests, guests);
    assert.ok(!c.db.data.caEvents.some((e) => e.id === gone.id));
    assert.deepEqual(rowsOf(c, gone.id), { caTables: 0, caGuests: 0, caChanges: 0, caOutbox: 0 });
    assert.deepEqual(rowsOf(c, kept.id), before, 'the other event keeps everything');
    assert.deepEqual(c.db.data.notifications.filter((n) => n.id.startsWith('n-')).map((n) => n.id), ['n-kept']);
    assert.deepEqual(fs.readdirSync(dir), [`${other.code}-20261209T180000000Z-seq5.json`]);
    // Saved, not only in memory.
    const disk = JSON.parse(fs.readFileSync(c.db.file, 'utf8'));
    assert.ok(!disk.caEvents.some((e) => e.id === gone.id));
    assert.equal((await c.admin('GET', gone.base)).status, 404);
    assert.ok(!(await c.admin('GET', '/api/customapp/events')).events.some((e) => e.id === gone.id));
  });
  test('GIVEN the deletion WHEN the audit log is read THEN one entry with the counts and no guest\'s name or contact', () => {
    const lines = fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const hit = lines.filter((l) => l.entityId === gone.id && /^Deleted/.test(l.note || ''));
    assert.equal(hit.length, 1);
    assert.match(hit[0].note, /Deleted \(was closed\): 2 guests, 6 tables/);
    assert.doesNotMatch(JSON.stringify(hit[0]), /Santos|Cruz|example\.com|0917/);
  });
});

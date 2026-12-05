// CUSTOM APP → events: pick your name from the list (0.84, venue QR only). The event's Guest check-in
// switch on "Pick your name from the list": it needs the presence key; the guest types 3 letters of
// their surname (GET …/names), picks "SURNAME, First name" and confirms (POST …/pick), or is a walk-in
// (POST …/walkin); either way they wait for a table with PENDING SEATING, staff are told, and the
// phone shows the table once staff seat them. Replies are compared as bytes; refusal reasons are read
// the way staff read them, by the referral code.
process.env.CUSTOMAPP_VERIFY_PAD_MS = '0';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { company, eventWith, openForGuests, pub, memoryDb } from './support/customapp-kit.js';
import { createApi } from '../server/api.js';
import { PICK_LIMITS, PICK_RE, pickable, pickLabel } from '../server/customapp/events/public.js';
import { createArrivalNotifier, ARRIVAL_NOTIFY, ARRIVAL_KIND, arrivalName } from '../server/customapp/events/arrivals.js';
import { checkInvariants } from '../shared/customapp/invariants.js';
import { GUEST_CHECKIN, GUEST_CHECKIN_LABELS, guestCheckInOf } from '../shared/customapp/statuses.js';

const ROWS = [
  ['P1', 'Juan', 'Dela Cruz', 'Northbay Bank', 'Banking', 'juan@example.com', '0917 123 4417', 'regular', 'sam', '', ''],
  ['P2', 'Ana', 'Reyes', 'Palengke', 'Retail', 'ana@example.com', '0917 123 0004', 'regular', 'tess', '', ''],
  // Two guests with the same name: the company tells them apart in the list.
  ['P3', 'Maria', 'Santos', 'Acme Corp', 'Retail', 'm1@example.com', '0917 555 7777', 'regular', '', '', ''],
  ['P4', 'Maria', 'Santos', 'Harbor Life', 'Insurance', 'm2@example.com', '0918 555 1234', 'regular', '', '', ''],
  // A preferred guest with a reserved chair: picked, they are seated at once.
  ['V1', 'Pia', 'Valdez', 'Northbay Bank', 'Banking', 'pia@example.com', '0917 333 0001', 'preferred', '', '1', '3'],
  // Ten surnames starting "Del": more than the list shows.
  ...['Delgado', 'Del Rosario', 'Dela Paz', 'Dela Rosa', 'Dela Torre', 'Delfin', 'Dellosa', 'Del Mundo', 'Dela Vega', 'Delos Santos'].map((last, i) => [`L${i}`, `Guest${i}`, last, 'Northbay Bank', 'Banking', `l${i}@example.com`, `0917 777 ${String(1000 + i)}`, 'regular', '', '', '']),
  ['X1', 'Desk', 'Onlyone', 'Acme Corp', '', 'desk@example.com', '0917 000 2222', 'regular', '', '', ''],
  ['X2', 'Gone', 'Onlytwo', 'Acme Corp', '', 'gone@example.com', '0917 000 3333', 'regular', '', '', ''],
  ['X3', 'Here', 'Onlythree', 'Acme Corp', '', 'here@example.com', '0917 000 4444', 'regular', '', '', ''],
  ['X4', 'Sub', 'Onlyfour', 'Acme Corp', '', 'sub@example.com', '0917 000 5555', 'regular', '', '', ''],
];
// A live event in pick mode with its presence key; api: the calls a phone makes.
async function setup({ rows = ROWS, room } = {}) {
  const c = await company();
  const e = await eventWith(c, { rows, ...(room ? { room } : {}) });
  const code = await openForGuests(c, e);
  const on = await c.as.lead('POST', `${e.base}/qr-key`, { on: true });
  assert.ok(on.key, JSON.stringify(on));
  assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'pick' })).ok);
  const key = on.key;
  // A phone id the server signs (POST …/device with the presence key), from an address (remote).
  const device = async (remote = '10.0.0.50') => (await pub(c, 'POST', `/api/public/event/${code}/device`, { k: key }, { remote })).body.device;
  const DEV = await device();
  const DEV2 = await device();
  const names = (q, { k = key, device = DEV, ...opts } = {}) => pub(c, 'GET', `/api/public/event/${code}/names?q=${encodeURIComponent(q)}`, {}, { ...opts, headers: { ...(k ? { 'x-event-key': k } : {}), ...(device ? { 'x-event-device': device } : {}), ...(opts.headers || {}) } });
  const pick = (value, { k = key, device = DEV, remote = '10.0.0.50', ...body } = {}) => pub(c, 'POST', `/api/public/event/${code}/pick`, { pick: value, k, website: '', elapsedMs: 3000, ...body }, { remote, headers: device ? { 'x-event-device': device } : {} });
  const walkin = (body, { k = key, device = DEV, remote = '10.0.0.50' } = {}) => pub(c, 'POST', `/api/public/event/${code}/walkin`, { k, website: '', elapsedMs: 4000, ...body }, { remote, headers: device ? { 'x-event-device': device } : {} });
  const status = (token) => pub(c, 'GET', `/api/public/event/${code}/status`, {}, { headers: { 'x-event-token': token } });
  const verify = (body) => pub(c, 'POST', `/api/public/event/${code}/verify`, { elapsedMs: 3000, k: key, ...body });
  const reason = async (ref) => (await c.as.lead('GET', `${e.base}/referral/${ref}`)).reason;
  const labelOf = async (q, label, opts) => (await names(q, opts)).body.names.find((x) => x.label === label);
  const bell = (who) => c.db.data.notifications.filter((n) => n.userId === c.ids[who] && n.kind === ARRIVAL_KIND);
  const flush = () => c.handle.customapp.arrivals.flush();
  const undo = (who, since, more = {}) => e.cmd(who, { type: 'undoGuestPage', since, ...more });
  return { c, e, code, key, names, pick, walkin, status, verify, reason, labelOf, bell, flush, device, DEV, DEV2, undo };
}
const sansCode = (r) => JSON.stringify(r.body).replace(/"R-\d{4}"/, '"R-****"');
const stored = (c) => JSON.stringify([c.db.data.caEvents, c.db.data.caGuests, c.db.data.caTables, c.db.data.caChanges]);

describe('Pick your name (0.84): the switch and the presence key', () => {
  test('GIVEN the Guest check-in switch WHEN set to pick without a presence key THEN it is refused; with the key it is set, the key cannot be turned off under it, and the page is told the mode', async () => {
    assert.deepEqual(GUEST_CHECKIN, ['mobile', 'name', 'pick']);
    assert.equal(GUEST_CHECKIN_LABELS.pick, 'Pick your name from the list (venue QR only)');
    assert.equal(guestCheckInOf({ guestCheckIn: 'pick' }), 'pick');
    assert.equal(guestCheckInOf({ guestCheckIn: 'other' }), 'mobile');
    const c = await company();
    const e = await eventWith(c, { rows: ROWS.slice(0, 2) });
    const code = await openForGuests(c, e);
    const r = await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'pick' });
    assert.equal(r.status, 400);
    assert.match(r.error, /presence key/);
    assert.equal(guestCheckInOf(c.db.data.caEvents[0].flags), 'mobile');
    // Staff cannot set it at all.
    assert.equal((await e.cmd('sam', { type: 'setFlag', flag: 'guestCheckIn', value: 'pick' })).code, 'needs_super_admin');
    await c.as.lead('POST', `${e.base}/qr-key`, { on: true });
    assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'pick' })).ok);
    assert.equal((await pub(c, 'GET', `/api/public/event/${code}`)).body.checkIn, 'pick');
    const off = await c.as.lead('POST', `${e.base}/qr-key`, { on: false });
    assert.equal(off.status, 400);
    assert.match(off.error, /Switch Guest check-in to another way first/);
    assert.ok(c.db.data.caEvents[0].qrKeyHash, 'the key stays on');
    // A new key (off and on) is possible once the switch is changed back.
    assert.ok((await e.cmd('lead', { type: 'setFlag', flag: 'guestCheckIn', value: 'mobile' })).ok);
    assert.ok((await c.as.lead('POST', `${e.base}/qr-key`, { on: false })).ok);
  });

  test('GIVEN pick mode WHEN names, pick, walkin or device come without the presence key, with a wrong one, or without a phone id the server signed THEN the same reply as a referral, nothing kept (no referral code, nothing counted against the event) and nothing written', async () => {
    const { c, code, names, pick, walkin, verify, labelOf, device, DEV } = await setup();
    const good = await labelOf('dela', 'DELA CRUZ, Juan');
    const gate = c.handle.customapp.gate;
    const before = stored(c);
    const codes = gate.referrals.size;
    const other = await setup();
    const quiet = [
      await names('dela', { k: '' }), await names('dela', { k: 'wrong-key' }), await names('dela', { device: '' }), await names('dela', { device: 'made-up-0123456789abcdef' }),
      await names('dela', { device: `${'A'.repeat(22)}.${'B'.repeat(22)}` }), await names('dela', { device: other.DEV }),
      await pick(good.pick, { k: '' }), await pick(good.pick, { k: 'nope' }), await pick(good.pick, { device: '' }),
      await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' }, { k: '' }),
      await pub(c, 'POST', `/api/public/event/${code}/device`, { k: 'nope' }),
      await verify({ surname: 'Dela Cruz', last4: '4417', k: undefined }),
    ];
    for (const r of quiet) {
      assert.equal(r.status, 200);
      assert.equal(r.body.state, 'referred', JSON.stringify(r.body));
      assert.match(r.body.referral, /^R-\d{4}$/);
      assert.equal(sansCode(r), sansCode(quiet[0]), 'the same bytes, but for the code');
      assert.deepEqual(r.headers, quiet[0].headers);
    }
    assert.equal(gate.referrals.size, codes, 'no referral code kept');
    assert.equal(quiet[0].headers['Cache-Control'], 'no-store');
    // A phone id is a signed one: another phone's id from another event does not work here; this one does.
    assert.match(DEV, /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}$/);
    assert.notEqual(await device(), DEV, 'a new one each time');
    // With the key: the referral reply for what the desk should know.
    const kept = [[await names('dela', { headers: { 'user-agent': 'python-requests/2.31' } }), 'bot'], [await pick(good.pick, { website: 'spam' }), 'bot'], [await pick(good.pick, { elapsedMs: 200 }), 'too_fast'], [await verify({ surname: 'Dela Cruz', last4: '4417' }), 'wrong_mode'], [await verify({ first: 'Juan', last: 'Dela Cruz' }), 'wrong_mode']];
    for (const [r, why] of kept) {
      assert.equal(gate.referrals.get(r.body.referral)?.reason, why);
      assert.equal(sansCode(r), sansCode(quiet[0]));
    }
    assert.equal(stored(c), before, 'nothing written');
  });

  test('GIVEN limits on WHEN 1,000 requests without the presence key arrive THEN the event\'s buckets are untouched (the name list and check-ins work) and no referral code is kept', async () => {
    const { c, code, key, DEV } = await setup();
    const handle = createApi(c.db, { rateLimits: true });
    const send = (k, q = 'dela', ip = '10.9.9.9') => handle({ method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-event-key': k, 'x-event-device': DEV }, socket: { remoteAddress: ip } }, new URL(`http://localhost/api/public/event/${code}/names?q=${q}`), {}).then((r) => r.data);
    const pickJunk = () => handle({ method: 'POST', headers: { 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-event-device': DEV }, socket: { remoteAddress: '10.9.9.9' } }, new URL(`http://localhost/api/public/event/${code}/pick`), { pick: 'x'.repeat(27), k: 'junk', elapsedMs: 3000 }).then((r) => r.data).catch((err) => ({ status: err.status }));
    for (let i = 0; i < 600; i++) await send('junk');
    for (let i = 0; i < 400; i++) await pickJunk();
    assert.equal(handle.customapp.gate.referrals.size, 0, 'no referral code kept');
    const real = await send(key, 'dela', '10.0.0.50');
    assert.equal(real.state, 'names', JSON.stringify(real));
  });

  test('GIVEN limits on WHEN phones with the presence key flood pick and walk-in THEN each phone and address is stopped at 90 a minute, and the event\'s own check-in bucket (invitation links, the other modes) is never filled (second review)', async () => {
    const { c, code, key } = await setup();
    const handle = createApi(c.db, { rateLimits: true });
    const call = (method, url, body, ip, device) => handle({ method, headers: { 'user-agent': 'Mozilla/5.0 (iPhone)', ...(device ? { 'x-event-device': device } : {}) }, socket: { remoteAddress: ip } }, new URL(`http://localhost/api/public/event/${code}/${url}`), body).then((r) => r.data);
    const why = (r) => handle.customapp.gate.referrals.get(r.referral)?.reason;
    // One phone on one address: 90 get past the buckets, the rest are busy; another address goes on.
    const dev = (await call('POST', 'device', { k: key }, '10.1.0.1')).device;
    const out = [];
    for (let i = 0; i < 95; i++) out.push(await call('POST', i % 2 ? 'walkin' : 'pick', { k: key, pick: '', elapsedMs: 3000, website: '' }, '10.1.0.1', dev));
    assert.equal(out.filter((r) => why(r) === 'busy').length, 5);
    assert.equal(why(out[0]), 'malformed');
    const other = (await call('POST', 'device', { k: key }, '10.1.0.2')).device;
    assert.equal(why(await call('POST', 'pick', { k: key, pick: '', elapsedMs: 3000, website: '' }, '10.1.0.2', other)), 'malformed');
    // Eleven addresses, 90 each: the picks' share of the event runs out at 900 ...
    for (let a = 3; a <= 12; a++) {
      const ip = `10.1.0.${a}`;
      const d = (await call('POST', 'device', { k: key }, ip)).device;
      for (let i = 0; i < 90; i++) await call('POST', 'pick', { k: key, pick: '', elapsedMs: 3000, website: '' }, ip, d);
    }
    const last = await call('POST', 'device', { k: key }, '10.1.0.13');
    assert.equal(why(await call('POST', 'pick', { k: key, pick: '', elapsedMs: 3000, website: '' }, '10.1.0.13', last.device)), 'busy');
    // ... and the event's own bucket is untouched: a check-in by surname is answered (here, the
    // wrong mode for this event), never "busy".
    const v = await call('POST', 'verify', { k: key, surname: 'Reyes', last4: '0004', elapsedMs: 3000 }, '10.2.0.1');
    assert.notEqual(why(v), 'busy', JSON.stringify(v));
  });

  test('GIVEN pick mode WHEN the window is closed, self check-in is off or the event is read only THEN names, pick and walk-in get the referral reply', async () => {
    const { c, e, names, pick, walkin, reason, labelOf } = await setup();
    const good = await labelOf('reyes', 'REYES, Ana');
    await e.cmd('lead', { type: 'setFlag', flag: 'registrationOpen', value: false });
    for (const r of [await names('reyes'), await pick(good.pick), await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' })]) assert.equal(await reason(r.body.referral), 'registration_closed');
    await e.cmd('lead', { type: 'setFlag', flag: 'registrationOpen', value: true });
    await e.cmd('lead', { type: 'setFlag', flag: 'readOnly', value: true });
    assert.equal(await reason((await pick(good.pick)).body.referral), 'read_only');
    await e.cmd('lead', { type: 'setFlag', flag: 'readOnly', value: false });
    assert.equal((await pick(good.pick)).body.state, 'pending');
    assert.equal(c.db.data.caGuests.find((g) => g.externalKey === 'P2').arrival.state, 'checked_in');
  });
});

describe('Pick your name: the whole list, found by typing (0.84.2; 0.84.8)', () => {
  const all = (t, { k = t.key, device = t.DEV, remote = '10.0.0.50' } = {}) => pub(t.c, 'GET', `/api/public/event/${t.code}/names?all=1`, {}, { remote, headers: { ...(k ? { 'x-event-key': k } : {}), ...(device ? { 'x-event-device': device } : {}) } });
  test('GIVEN pick mode WHEN the phone asks for the whole list THEN every guest on the list not yet here, "SURNAME, First name" by surname, two of a name with their company, and nothing else about them', async () => {
    const t = await setup();
    const r = await all(t);
    assert.equal(r.body.state, 'names');
    assert.equal(r.headers['Cache-Control'], 'no-store');
    const labels = r.body.names.map((x) => x.label);
    assert.equal(labels.length, ROWS.length, 'every guest on the list (none here yet)');
    assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b, 'en')), 'by surname');
    assert.ok(labels.includes('DELA CRUZ, Juan'));
    assert.ok(labels.includes('SANTOS, Maria (Acme Corp)') && labels.includes('SANTOS, Maria (Harbor Life)'));
    for (const x of r.body.names) assert.deepEqual(Object.keys(x).sort(), ['label', 'pick']);
    assert.doesNotMatch(JSON.stringify(r.body), /example\.com|0917|Banking/, 'no contact or other details');
    // Checked in: off the list, for the next phone too.
    const juan = r.body.names.find((x) => x.label === 'DELA CRUZ, Juan');
    assert.equal((await t.pick(juan.pick)).body.state, 'pending');
    assert.ok(!(await all(t, { device: t.DEV2 })).body.names.some((x) => x.label === 'DELA CRUZ, Juan'));
  });

  test('GIVEN an event in pick mode with no guest list WHEN nobody is left to choose THEN an empty list, not a refusal (the page says there are no names to choose from)', async () => {
    const t = await setup();
    // Nobody left to choose: every guest taken off the list (as if none had been uploaded).
    for (const g of t.c.db.data.caGuests) g.active = false;
    const r = await all(t);
    assert.deepEqual([r.body.state, r.body.names], ['names', []]);
  });

  test('GIVEN the whole list WHEN asked without the presence key or a signed phone id, or with the name list paused THEN the quiet reply or the referral, never a name', async () => {
    const t = await setup();
    for (const r of [await all(t, { k: '' }), await all(t, { k: 'wrong' }), await all(t, { device: '' }), await all(t, { device: 'x'.repeat(22) + '.' + 'y'.repeat(22) })]) {
      assert.notEqual(r.body.state, 'names');
      assert.ok(!r.body.names);
    }
    const ev = t.c.db.data.caEvents[0];
    for (let i = 0; i < 400; i++) t.c.handle.customapp.gate.pick.listWhy(ev, `d${i}`, `10.3.${i}.1`, 20);
    const r = await all(t);
    assert.equal(r.body.state, 'referred');
    assert.equal(await t.reason(r.body.referral), 'names_paused');
  });

  test('GIVEN one phone WHEN it asks for the whole list more than 6 times in 15 minutes THEN the desk code (names_capped); another phone still gets it', async () => {
    const t = await setup();
    for (let i = 0; i < PICK_LIMITS.listsPerDevice; i++) assert.equal((await all(t)).body.state, 'names', `list ${i + 1}`);
    const r = await all(t);
    assert.equal(await t.reason(r.body.referral), 'names_capped');
    assert.equal((await all(t, { device: t.DEV2 })).body.state, 'names');
  });

  test('GIVEN the guest page WHEN in pick mode THEN a search box (a combobox) narrows the names as the guest types, a tap opens Is this you?, and a list older than 10 minutes is asked for again before the pick is sent (0.84.8)', () => {
    const src = fs.readFileSync(new URL('../public/js/event.js', import.meta.url), 'utf8');
    const form = src.slice(src.indexOf('async function loadNames()'), src.indexOf('// "I\'m a walk-in"'));
    assert.match(form, /names\?all=1/);
    assert.match(form, /<input id="pk-q" type="search" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="pk-list"/);
    assert.match(form, /<ul class="picks" id="pk-list" role="listbox"/);
    assert.match(form, /Type your name, then tap it in the list\./);
    assert.doesNotMatch(form, /<select|pk-next|optgroup/, 'the old drop-down is gone');
    assert.match(form, /Is this you\?/);
    assert.match(form, /Date\.now\(\) - loadedAt > LIST_FRESH_MS/);
    assert.doesNotMatch(form, /names\?q=/, 'filtered on the phone: no request per letter');
    assert.match(form, /There are no names to choose from\. Tap I\\'m a walk-in, or go to the registration desk\./);
    assert.match(form, /No name matches\. Check the spelling, or tap I\\'m a walk-in\./);
    assert.match(form, /const SHOW = 8;/);
    assert.match(form, /getElementById\('pk-back'\)\.addEventListener\('click', \(\) => pickForm\(typed, shownAt\)\)/, 'No, go back keeps when the form was first shown');
    assert.match(fs.readFileSync(new URL('../public/js/poster.js', import.meta.url), 'utf8'), /pick: 'Scan, type your name, or tap I\\'m a walk-in\.'/);
  });

  test('GIVEN the name search WHEN a guest types THEN any word of the name matches from its first letter, case, accents, spaces and hyphens do not matter, every word typed must match, and the typed letters are marked (0.84.8)', () => {
    const src = fs.readFileSync(new URL('../public/js/event.js', import.meta.url), 'utf8');
    const code = src.slice(src.indexOf('const fold = '), src.indexOf('const SHOW = 8;'));
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const { fold, keyOf, matchOf, marked } = new Function('esc', `${code}; return { fold, keyOf, matchOf, marked };`)(esc);
    const words = (q) => q.normalize('NFC').split(/\s+/).map(fold).filter(Boolean);
    const names = ['DELA CRUZ, Juan', 'DELGADO, Ana', 'NÚÑEZ, José', 'SANTOS-REYES, María', "O'BRIEN, Liam", 'REYES, Ana (Acme)'];
    const find = (q) => names.filter((n) => matchOf(keyOf(n), words(q)));
    assert.deepEqual(find('d'), ['DELA CRUZ, Juan', 'DELGADO, Ana']);
    assert.deepEqual(find('dela cruz'), ['DELA CRUZ, Juan']);
    assert.deepEqual(find('delacruz'), ['DELA CRUZ, Juan'], 'spaces do not matter');
    assert.deepEqual(find('Dela-Cruz'), ['DELA CRUZ, Juan'], 'hyphens do not matter');
    assert.deepEqual(find('cruz'), ['DELA CRUZ, Juan'], 'a later word of the surname');
    assert.deepEqual(find('juan'), ['DELA CRUZ, Juan'], 'the first name');
    assert.deepEqual(find('nunez'), ['NÚÑEZ, José'], 'accents do not matter');
    assert.deepEqual(find('jose nú'), ['NÚÑEZ, José'], 'words in any order, accents typed or not');
    assert.deepEqual(find('reyes'), ['SANTOS-REYES, María', 'REYES, Ana (Acme)']);
    assert.deepEqual(find('reyes ana'), ['REYES, Ana (Acme)'], 'every word must match');
    assert.deepEqual(find('obrien'), ["O'BRIEN, Liam"], 'apostrophes do not matter');
    assert.deepEqual(find('ruz'), [], 'only from the start of a word');
    assert.deepEqual(find('zzz'), []);
    assert.equal(matchOf(keyOf('REYES, Ana (Acme)'), words('reyes')).first, true, 'a surname match is listed first');
    assert.equal(matchOf(keyOf('SANTOS-REYES, María'), words('reyes')).first, false);
    const k = keyOf('NÚÑEZ, José');
    assert.equal(marked(k, matchOf(k, words('nun jo')).hit), '<b>NÚÑ</b>EZ, <b>Jo</b>sé');
    const k2 = keyOf('DELA CRUZ, Juan');
    assert.equal(marked(k2, matchOf(k2, words('delac')).hit), '<b>DELA</b> <b>C</b>RUZ, Juan');
    const k3 = keyOf('<b>X</b>, Y');
    assert.equal(marked(k3, new Set()), '&lt;b&gt;X&lt;/b&gt;, Y', 'escaped');
  });
});

describe('Guest page: seated note and footer; Find guest: Upload guest list (0.84.2)', () => {
  test('GIVEN a seated guest WHEN the page shows the table THEN it says to keep the page open, and every guest page ends with Data powered by Lancaster CORE technology', () => {
    const src = fs.readFileSync(new URL('../public/js/event.js', import.meta.url), 'utf8');
    const seated = src.slice(src.indexOf("if (st.state === 'seated')"), src.indexOf("} else if (st.state === 'pending')"));
    assert.match(seated, /<p class="keep" id="keep-open">Keep this page open in your browser: if your table changes, it updates here\.<\/p>/);
    const page = fs.readFileSync(new URL('../public/event.html', import.meta.url), 'utf8');
    // 0.85.2 (Legati look): the footer lockup is the Legati mark, Legati webapp, powered by CORE.
    assert.match(page, /<footer>If this page does not work, please go to the registration desk\.<span class="lock"><svg class="lg" aria-hidden="true" focusable="false"><use href="#lg"\/><\/svg><span class="w">Legati webapp<\/span> <span class="by">powered by <svg aria-hidden="true" focusable="false"><use href="#m"\/><\/svg><b>CORE<\/b><\/span><\/span><\/footer>/);
  });
  test('GIVEN the guest page WHEN it loads THEN the Legati look: the green band with the Legati mark, the gold kicker, the card lifted over it, fonts served by CORE; the kicker follows the screen (0.85.2)', () => {
    const page = fs.readFileSync(new URL('../public/event.html', import.meta.url), 'utf8');
    assert.match(page, /--green: #0a2c2d;/);
    assert.match(page, /header \{ background: var\(--green\) url\("data:image\/svg\+xml,/);
    assert.match(page, /<symbol id="lg" viewBox="0 0 1997 978">/);
    assert.match(page, /<svg class="wm" aria-hidden="true" focusable="false"><use href="#lg"\/><\/svg>/);
    assert.match(page, /<small class="kicker" id="ev-kicker">Guest check-in<\/small>/);
    assert.match(page, /main \{ flex: 1; padding: 0 16px 32px; margin-top: -36px;/);
    for (const f of ['Gloock-Regular.woff2', 'Oswald-Medium.woff2']) {
      assert.match(page, new RegExp(`src: url\\(/fonts/${f.replace('.', '\\.')}\\)`));
      assert.ok(fs.statSync(new URL(`../public/fonts/${f}`, import.meta.url)).size > 5000, f);
    }
    assert.doesNotMatch(page, /fonts\.googleapis|fonts\.gstatic/, 'nothing fetched from outside CORE');
    const src = fs.readFileSync(new URL('../public/js/event.js', import.meta.url), 'utf8');
    assert.match(src, /kicker\(st\.state === 'seated' \? 'Your table' : 'Guest check-in'\)/);
    assert.match(src, /kicker\('Your invitation'\)/);
  });

  test('GIVEN Find guest WHEN the Super Administrator opens it THEN Upload guest list opens the same upload as Setup (staff do not see it)', () => {
    const src = fs.readFileSync(new URL('../public/js/views/customapp.js', import.meta.url), 'utf8');
    const find = src.slice(src.indexOf('export async function findGuestView('), src.indexOf('async function search()', src.indexOf('export async function findGuestView(')));
    assert.match(find, /\$\{ev\.role === 'super' \? html`<p class="ca-walkin-row"><button type="button" class="btn" data-upload-guests>/);
    assert.match(find, /wireGuestImport\(form, base,/);
    const setupView = src.slice(src.indexOf('export async function eventSetupView('));
    assert.match(setupView, /wireGuestImport\(el\.querySelector\('#ca-import'\), base,/);
  });

  test('GIVEN the upload WHEN a staff member (not the Super Administrator) sends a file THEN it is refused', async () => {
    const { c, e } = await setup();
    const r = await c.as.sam('POST', `${e.base}/import`, { format: 'csv', data: 'Ref,First name,Surname\nZ1,Zed,Zulu\n' }).catch((err) => err);
    assert.ok(r.status >= 400 || r.error, JSON.stringify(r));
  });
});

describe('Reception QR sheet with the presence key on (0.84.1)', () => {
  test('GIVEN pick mode with the key on WHEN a new key is made THEN it stays in pick mode, the old QR\'s key is refused, the new one lists names, and guests already checked in keep their page', async () => {
    const { c, e, code, key, names, labelOf, pick, status } = await setup();
    const done = await pick((await labelOf('reyes', 'REYES, Ana')).pick);
    assert.equal(done.body.state, 'pending');
    const again = await c.as.lead('POST', `${e.base}/qr-key`, { on: true });
    assert.ok(again.key && again.key !== key);
    assert.match(again.url, new RegExp(`/event/${code}#k=${again.key}$`));
    assert.equal(guestCheckInOf(c.db.data.caEvents[0].flags), 'pick');
    assert.equal((await names('dela', { k: key })).body.state, 'referred', 'the old QR no longer lists names');
    assert.equal((await names('dela', { k: again.key })).body.state, 'names');
    assert.equal((await status(done.body.token)).body.state, 'pending', 'a guest already checked in keeps their page');
  });

  test('GIVEN Generate QR (0.85) WHEN the key is on THEN Generate QR makes a new key (after a confirm) and shows its QR code, never a QR of the plain address; with the key off the plain address; Event control links there', () => {
    const src = fs.readFileSync(new URL('../public/js/views/customapp.js', import.meta.url), 'utf8');
    const view = src.slice(src.indexOf('export async function generateQrView('), src.indexOf('export async function eventControlView('));
    assert.match(view, /const keyed = sa && ev\.qrKey;/);
    assert.match(view, /let url = `\$\{location\.origin\}\/event\/\$\{ev\.code\}`;\n    if \(keyed\) \{/);
    assert.match(view, /confirmLabel: 'Generate QR'/);
    // The button is kept before the confirm is awaited: e.currentTarget is null by then, and Generate QR did nothing.
    assert.match(view, /const btn = e\.currentTarget;/);
    assert.doesNotMatch(view, /e\.currentTarget\.disabled/);
    assert.match(view, /await api\.post\(`\$\{base\}\/qr-key`, \{ on: true, opId: opId\(\) \}\)/);
    assert.match(view, /url = `\$\{location\.origin\}\$\{new URL\(r\.url, location\.origin\)\.pathname\}#k=\$\{r\.key\}`;/);
    assert.match(view, /Only the event's Super Administrator generates the reception QR code\./);
    const control = src.slice(src.indexOf('export async function eventControlView('));
    assert.match(control, /<a class="btn" href="#\/customapp\/qr\?e=\$\{id\}" id="ca-qr">/);
    const make = control.slice(control.indexOf('const makeKey = async'));
    assert.match(make, /qrSheet\(`\$\{location\.origin\}\$\{new URL\(r\.url, location\.origin\)\.pathname\}#k=\$\{r\.key\}`, true\)/);
  });

  test('GIVEN Generate QR (0.85) WHEN staff look at "Guest page right now" THEN it gives the same reason, in the same order, that the guest page has for showing "Please see the registration desk"', () => {
    const src = fs.readFileSync(new URL('../public/js/views/customapp.js', import.meta.url), 'utf8');
    const body = src.slice(src.indexOf('export function guestPageNow('), src.indexOf('const sampleUrl ='));
    const guestPageNow = new Function('fmtManila', `${body.replace('export function', 'function')}; return guestPageNow;`)((iso) => iso);
    const live = { status: 'live', window: { opensAt: '2026-12-09T09:00:00.000Z', closesAt: '2026-12-09T15:00:00.000Z' }, flags: { registrationOpen: true } };
    const at = '2026-12-09T10:00:00.000Z';
    assert.equal(guestPageNow(live, at).open, true);
    const shut = (ev, now = at) => guestPageNow(ev, now);
    assert.match(shut({ ...live, status: 'draft' }).why, /not live/);
    assert.equal(shut({ ...live, status: 'draft' }).where, 'setup');
    const early = shut(live, '2026-12-09T08:00:00.000Z');
    assert.deepEqual([early.open, early.soon, early.where], [false, true, 'setup']);
    assert.match(shut(live, '2026-12-09T16:00:00.000Z').why, /window closed/);
    assert.match(shut({ ...live, flags: { registrationOpen: false } }).why, /Self check-in is off/);
    assert.equal(shut({ ...live, flags: { registrationOpen: false } }).where, 'control');
    assert.match(shut({ ...live, flags: { registrationOpen: true, readOnly: true } }).why, /Read only is on/);
    // The first reason wins, as on the server (closedWhy).
    assert.match(shut({ ...live, status: 'draft', flags: {} }).why, /not live/);
    const server = fs.readFileSync(new URL('../server/customapp/events/public.js', import.meta.url), 'utf8');
    const order = server.slice(server.indexOf('function closedWhy('), server.indexOf('function closedWhy(') + 500);
    assert.ok(order.indexOf("'not_live'") < order.indexOf("'window'") && order.indexOf("'window'") < order.indexOf("'registration_closed'") && order.indexOf("'registration_closed'") < order.indexOf("'read_only'"));
  });

  test('GIVEN the sample guest page (0.85) WHEN it is opened THEN it answers the page in the browser only, with made-up names, and stays at Pending seating (0.85.3: nothing seats a guest by itself), and it is never added to a real event page', () => {
    const sample = fs.readFileSync(new URL('../public/js/event-sample.js', import.meta.url), 'utf8');
    assert.match(sample, /if \(!u\.pathname\.startsWith\('\/api\/public\/event\/sample'\)\) return real\(url, opts\);/);
    assert.match(sample, /state: 'pending', title: '', firstName: who, table: null, seat: null/);
    assert.doesNotMatch(sample, /state: 'seated'|table: \d/, 'the sample never shows a table appearing on its own');
    assert.match(sample, /if \(path === '\/status'\) return json\(\{ seq: 1, pollMs: 2500, unchanged: true \}\);/);
    const page = fs.readFileSync(new URL('../public/event.html', import.meta.url), 'utf8');
    assert.doesNotMatch(page, /event-sample/);
    const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
    assert.match(server, /\/\^\\\/event\\\/sample\\\/\?\$\/\.test\(url\.pathname\)/);
  });
});

describe('Pick your name (0.84): the type-ahead', () => {
  test('GIVEN guests on the list WHEN fewer than 3 letters are typed THEN no names; with 3 or more THEN "SURNAME, First name" of guests whose surname starts so, at most 8, and nothing else about them', async () => {
    const { names } = await setup();
    for (const q of ['', 'd', 'De', ' d-e ', "d'", '12']) {
      const r = await names(q);
      assert.deepEqual(r.body, { state: 'names', names: [], more: false }, q);
      assert.equal(r.headers['Cache-Control'], 'no-store');
    }
    const r = await names('dela c');
    assert.deepEqual(r.body.names.map((x) => x.label), ['DELA CRUZ, Juan']);
    assert.deepEqual(Object.keys(r.body.names[0]).sort(), ['label', 'pick']);
    // Spaces, hyphens, accents and case do not matter (the surname as the import keeps it).
    for (const q of ['DELA-CRUZ', 'délacruz', ' dela  cruz ']) assert.deepEqual((await names(q)).body.names.map((x) => x.label), ['DELA CRUZ, Juan'], q);
    // A prefix only: "ruz" finds nobody.
    assert.deepEqual((await names('ruz')).body.names, []);
    // Ten surnames start "Del": 8 shown, and more to come.
    const del = await names('del');
    assert.equal(del.body.names.length, PICK_LIMITS.maxResults);
    assert.equal(del.body.more, true);
    assert.deepEqual(del.body.names.map((x) => x.label), [...del.body.names.map((x) => x.label)].sort((a, b) => a.localeCompare(b, 'en')), 'in order');
    const dela = await names('dela');
    assert.deepEqual(dela.body.names.map((x) => x.label), ['DELA CRUZ, Juan', 'DELA PAZ, Guest2', 'DELA ROSA, Guest3', 'DELA TORRE, Guest4', 'DELA VEGA, Guest8']);
    assert.equal(dela.body.more, false);
  });

  test('GIVEN two guests of the same name WHEN listed THEN the company tells them apart; and guests checked in, desk only, taken off the list, unlisted and waiting, replaced by a substitute or not admitted are never listed', async () => {
    const { c, e, names } = await setup();
    assert.deepEqual((await names('san')).body.names.map((x) => x.label), ['SANTOS, Maria (Acme Corp)', 'SANTOS, Maria (Harbor Life)']);
    const g = (ref) => c.db.data.caGuests.find((x) => x.externalKey === ref);
    assert.deepEqual((await names('only')).body.names.map((x) => x.label), ['ONLYFOUR, Sub', 'ONLYONE, Desk', 'ONLYTHREE, Here', 'ONLYTWO, Gone']);
    assert.ok((await e.cmd('lead', { type: 'guest.update', guestId: g('X1').id, deskOnly: true })).ok);
    assert.ok((await e.cmd('lead', { type: 'guest.update', guestId: g('X2').id, active: false })).ok);
    assert.ok((await e.cmd('sam', { type: 'checkIn', guestId: g('X3').id })).ok);
    // A substitute approved for X4: X4 is replaced (and the substitute is checked in).
    assert.ok((await e.cmd('lead', { type: 'substitute', originalId: g('X4').id, newGuest: { first: 'Sam', last: 'Onlyfive', company: 'Acme Corp' } })).ok);
    // A walk-in waiting for approval (not on the list yet), and one not admitted.
    assert.ok((await e.cmd('sam', { type: 'createUnlisted', guest: { first: 'Wait', last: 'Onlysix', company: 'Acme Corp' } })).ok);
    const no = await e.cmd('sam', { type: 'createUnlisted', guest: { first: 'Not', last: 'Onlyseven', company: 'Acme Corp' } });
    assert.ok((await e.cmd('lead', { type: 'reject', guestId: no.guestId, note: 'Not invited' })).ok);
    assert.deepEqual((await names('only')).body.names, [], 'nobody left to pick');
    for (const ref of ['X1', 'X2', 'X3', 'X4']) assert.equal(pickable(g(ref)), false, ref);
    assert.equal(pickable(g('P1')), true);
    assert.equal(pickLabel({ name: { first: 'José', last: 'de la Peña' } }), 'DE LA PEÑA, José');
  });

  test('GIVEN phones WHEN one asks for more than 8 different surname starts in 15 minutes THEN it gets the desk code (names_capped), another phone is not affected; three such phones raise the scrape alarm: the name list pauses (desk code for everyone), the Super Administrator sees it in the inbox, the audit log and their bell, and Resume brings it back', async () => {
    const { c, e, names, reason, device, DEV2 } = await setup();
    const starts = ['dela', 'rey', 'san', 'val', 'only', 'aaa', 'bbb', 'ccc'];
    for (const q of starts) assert.equal((await names(q)).body.state, 'names', q);
    // Typing on within a start the phone already asked for is not a new start.
    assert.equal((await names('delacr')).body.state, 'names');
    assert.equal((await names('delg')).body.state, 'names');
    const capped = await names('ddd');
    assert.equal(await reason(capped.body.referral), 'names_capped');
    assert.equal((await names('ddd', { device: DEV2 })).body.state, 'names', 'another phone');
    assert.equal((await c.as.sam('GET', `${e.base}/referral/${capped.body.referral}`)).reason, 'names_capped');
    // Two more phones past their cap (other addresses): the scrape alarm.
    for (const ip of ['10.0.1.1', '10.0.1.2']) {
      const d = await device(ip);
      for (const q of starts) await names(q, { device: d, remote: ip });
      assert.ok(['names_capped', 'names_paused'].includes(await reason((await names('eee', { device: d, remote: ip })).body.referral)));
    }
    assert.equal(await reason((await names('dela', { device: DEV2 })).body.referral), 'names_paused', 'paused for every phone');
    const ev = await c.as.lead('GET', e.base);
    const item = ev.exceptions.find((x) => x.kind === 'scrape');
    assert.ok(item, JSON.stringify(ev.exceptions.map((x) => x.kind)));
    assert.match(item.title, /name list is paused/);
    assert.equal(item.paused, true);
    assert.equal(ev.exceptions[0].kind, 'scrape', 'on top of the inbox');
    const audit = fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a.action === 'customapp.scrape');
    assert.equal(audit.length, 1);
    const told = c.db.data.notifications.filter((n) => n.kind === 'customapp.scrape');
    assert.deepEqual(told.map((n) => n.userId), [c.ids.lead], 'the Super Administrator only');
    assert.equal(told[0].link, `#/customapp/control?e=${e.id}`);
    // Resume: the Super Administrator only, at once.
    assert.equal((await c.as.sam('POST', `${e.base}/names/resume`, {})).code, 'needs_super_admin');
    assert.equal((await c.as.lead('POST', `${e.base}/names/resume`, {})).resumed, true);
    assert.equal((await names('dela', { device: DEV2 })).body.state, 'names');
    // Without Resume it resumes by itself after 5 minutes.
    for (const ip of ['10.0.2.1', '10.0.2.2', '10.0.2.3']) {
      const d = await device(ip);
      for (const q of [...starts, 'fff']) await names(q, { device: d, remote: ip });
    }
    assert.equal(await reason((await names('dela', { device: DEV2 })).body.referral), 'names_paused');
    const real = Date.now;
    try {
      Date.now = () => real() + 5 * 60000 + 1000;
      assert.equal((await names('dela', { device: DEV2 })).body.state, 'names');
    } finally {
      Date.now = real;
    }
  });

  test('GIVEN phone ids made up one after another from one address (a script) WHEN they ask for surnames THEN the address and event limits hold: 40 new ids a minute, 45 different surnames a minute per address, 60 for the event, and past 300 in 15 minutes from one address the list pauses', async () => {
    const { names, reason, device } = await setup();
    const roots = [];
    for (const a of 'abcdefghijklmnopqrstuvwxyz') for (const b of 'aeiou') roots.push(`${a}${b}n`);
    // New phone ids: 40 a minute per address (DEV and DEV2 came from it already).
    const ids = [];
    for (let i = 0; i < 41; i++) ids.push(await device('10.5.0.1'));
    assert.equal(ids.filter(Boolean).length, PICK_LIMITS.devicesPerIpMinute, 'the 41st is refused');
    assert.equal(await device('10.5.0.2') !== undefined, true, 'another address still gets one');
    // One address, a new phone per 7 surnames: 45 different surnames in a minute, then the desk.
    const phones = ids.filter(Boolean);
    const out = [];
    for (let i = 0; i < 60; i++) out.push((await names(roots[i], { device: phones[Math.floor(i / 7)] })).body);
    assert.equal(out.filter((r) => r.state === 'names').length, PICK_LIMITS.rootsPerIpMinute);
    assert.equal(await reason(out.at(-1).referral), 'names_busy');
    // The whole event: 60 different surnames a minute (another address asks for 15 more, then 1 too many).
    const d2 = await device('10.5.0.3');
    const d3 = await device('10.5.0.3');
    const more = [];
    for (let i = 60; i < 76; i++) more.push((await names(roots[i], { device: i < 68 ? d2 : d3, remote: '10.5.0.3' })).body);
    assert.equal(more.filter((r) => r.state === 'names').length, 15);
    assert.equal(await reason(more.at(-1).referral), 'names_busy');
    // Over 15 minutes, minute after minute: past 300 from one address, the scrape alarm pauses the list.
    const all = [];
    for (const a of 'bcdfghjklmnpqrstvwxyz') for (const b of 'aeiou') for (const x of 'bdgkmrst') all.push(`${a}${b}${x}`);
    const real = Date.now;
    let paused = false;
    let n = 0;
    try {
      for (let m = 1; m <= 9 && !paused; m++) {
        Date.now = () => real() + m * 61000;
        const fresh = [];
        for (let i = 0; i < 7; i++) fresh.push(await device('10.5.0.9'));
        for (let i = 0; i < 45 && !paused; i++) {
          const r = (await names(all[n++], { device: fresh[Math.floor(i / 7)], remote: '10.5.0.9' })).body;
          if (r.state !== 'names') {
            assert.equal(await reason(r.referral), 'names_paused');
            paused = true;
          }
        }
      }
    } finally {
      Date.now = real;
    }
    assert.equal(n, PICK_LIMITS.rootsPerIpQuarter + 1, 'the 301st different surname from the address');
    assert.ok(paused, 'the list paused');
  });

  test('GIVEN a busy door behind one Wi-Fi address WHEN 20 honest phones arrive in one minute THEN every one gets a phone id, finds its name and checks in', async () => {
    const surnames = ['Abad', 'Bautista', 'Cruz', 'Dizon', 'Espino', 'Flores', 'Garcia', 'Hernandez', 'Ilagan', 'Jimenez', 'Katigbak', 'Lopez', 'Mendoza', 'Navarro', 'Ocampo', 'Pascual', 'Quinto', 'Reyes', 'Santos', 'Torres'];
    const rows = surnames.map((last, i) => [`N${i}`, `Guest${i}`, last, 'Northbay Bank', 'Banking', `n${i}@example.com`, `0917 888 ${String(1000 + i)}`, 'regular', '', '', '']);
    const { e, names, pick, device } = await setup({ rows });
    for (const [i, last] of surnames.entries()) {
      const d = await device('192.168.1.1');
      assert.ok(d, `phone ${i} got an id`);
      // Each types 3 letters, then 4 (another start for some), then picks.
      await names(last.slice(0, 3), { device: d, remote: '192.168.1.1' });
      const r = (await names(last.slice(0, 4), { device: d, remote: '192.168.1.1' })).body;
      const mine = r.names?.find((x) => x.label === `${last.toUpperCase()}, Guest${i}`);
      assert.ok(mine, `${last}: ${JSON.stringify(r)}`);
      const ok = await pick(mine.pick, { device: d, remote: '192.168.1.1' });
      assert.equal(ok.body.state, 'pending', `${last}: ${JSON.stringify(ok.body)}`);
    }
    for (let i = 0; i < 20; i++) assert.equal(e.guest(`N${i}`).arrival.state, 'checked_in');
  });

  test('GIVEN limits on WHEN one phone sends more than 90 name requests a minute THEN it gets the referral reply (busy), never a 429, and other phones go on', async () => {
    const { c, code, key, DEV, DEV2 } = await setup();
    const handle = createApi(c.db, { rateLimits: true });
    const ask = (device) => handle({ method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-event-key': key, 'x-event-device': device }, socket: { remoteAddress: '10.0.0.50' } }, new URL(`http://localhost/api/public/event/${code}/names?q=dela`), {}).then((r) => r.data);
    const out = [];
    for (let i = 0; i < 95; i++) out.push(await ask(DEV));
    assert.equal(out.filter((r) => r.state === 'names').length, 90);
    assert.equal(out.at(-1).state, 'referred');
    assert.equal(handle.customapp.gate.referrals.get(out.at(-1).referral).reason, 'busy');
    assert.equal((await ask(DEV2)).state, 'names');
  });

  test('GIVEN a pad WHEN names succeed, are short or fail THEN every reply takes at least the pad', async () => {
    const { c, code, key, DEV } = await setup();
    process.env.CUSTOMAPP_NAMES_PAD_MS = '120';
    let handle;
    try {
      handle = createApi(c.db);
    } finally {
      delete process.env.CUSTOMAPP_NAMES_PAD_MS;
    }
    const timed = async (q, k = key) => {
      const t = Date.now();
      await handle({ method: 'GET', headers: { 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-event-key': k, 'x-event-device': DEV }, socket: { remoteAddress: '10.0.0.50' } }, new URL(`http://localhost/api/public/event/${code}/names?q=${q}`), {});
      return Date.now() - t;
    };
    for (const [q, k] of [['dela', key], ['de', key], ['dela', 'wrong']]) assert.ok((await timed(q, k)) >= 115, `${q} ${k}`);
  });
});

describe('Pick your name (0.84): pick values', () => {
  test('GIVEN a name from the list WHEN its pick value is looked at, sent from another phone, another event, later, forged or for another guest THEN it is opaque and works only here, on this phone, for 15 to 30 minutes', async () => {
    const t = await setup();
    const { c, e, names, pick, reason, DEV2 } = t;
    const juan = c.db.data.caGuests.find((g) => g.externalKey === 'P1');
    const r = (await names('dela cruz')).body.names[0];
    assert.match(r.pick, PICK_RE);
    assert.ok(!r.pick.includes(juan.id) && !r.pick.includes(juan.ref) && !JSON.stringify((await names('dela cruz')).body).includes(juan.id), 'never the guest\'s id');
    assert.notEqual((await names('dela cruz', { device: DEV2 })).body.names[0].pick, r.pick, 'another phone gets another value');
    // Another phone, a forged value, a value of another event: not a guest.
    assert.equal(await reason((await pick(r.pick, { device: DEV2 })).body.referral), 'pick_invalid');
    assert.equal(await reason((await pick('A'.repeat(27))).body.referral), 'pick_invalid');
    assert.equal(await reason((await pick('short')).body.referral), 'malformed');
    const other = await setup();
    const there = (await other.names('dela cruz')).body.names[0];
    assert.equal(await reason((await pick(there.pick)).body.referral), 'pick_invalid', 'from another event');
    assert.equal((await pick(there.pick, { device: other.DEV })).body.referral && c.handle.customapp.gate.referrals.get((await pick(there.pick, { device: other.DEV })).body.referral), undefined, 'another event\'s phone id is not one here');
    // Time: still good 14 minutes later (this slot or the next), gone after 31.
    const real = Date.now;
    try {
      Date.now = () => real() + 31 * 60000;
      assert.equal(await reason((await pick(r.pick)).body.referral), 'pick_invalid', 'expired');
      Date.now = () => real() + 14 * 60000;
      const ok = await pick(r.pick);
      assert.equal(ok.body.state, 'pending', `${JSON.stringify(ok.body)} ${ok.body.referral ? c.handle.customapp.gate.referrals.get(ok.body.referral)?.reason : ''}`);
    } finally {
      Date.now = real;
    }
    assert.equal(juan.arrival?.state, 'expected', 'the snapshot is the record before');
    assert.equal(c.db.data.caGuests.find((g) => g.externalKey === 'P1').arrival.state, 'checked_in');
    assert.equal(e.guest('P2').arrival.state, 'expected', 'a value names one guest only');
  });

  test('GIVEN a phone that sends 8 pick values that are not a guest\'s THEN it is capped (the desk code) even with a good one, and nothing is written', async () => {
    const { c, pick, reason, labelOf } = await setup();
    const good = await labelOf('reyes', 'REYES, Ana');
    for (let i = 0; i < PICK_LIMITS.badPicks; i++) assert.equal(await reason((await pick(String(i).padStart(27, 'x'))).body.referral), 'pick_invalid');
    assert.equal(await reason((await pick(good.pick)).body.referral), 'pick_capped');
    assert.equal(c.db.data.caGuests.find((g) => g.externalKey === 'P2').arrival.state, 'expected');
  });
});

describe('Pick your name (0.84): check-in, PENDING SEATING, the table, notifications', () => {
  test('GIVEN a phone with the presence key WHEN the guest types 3 letters, picks their name and confirms THEN they are checked in (selfCheckIn), the phone shows pending, every staff member is told once, staff seat them and the phone shows the table', async () => {
    const { c, e, names, pick, status, bell, reason } = await setup();
    const choice = (await names('del')).body.names.find((x) => x.label === 'DELA CRUZ, Juan');
    const r = await pick(choice.pick);
    assert.equal(r.body.state, 'pending');
    assert.equal(r.body.firstName, 'Juan');
    assert.match(r.body.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(r.headers['Cache-Control'], 'no-store');
    const juan = e.guest('P1');
    assert.deepEqual([juan.arrival.state, juan.arrival.via], ['checked_in', 'qr']);
    const ch = c.db.data.caChanges.at(-1);
    assert.deepEqual([ch.type, ch.via, ch.actorId], ['selfCheckIn', 'self', null]);
    assert.deepEqual((await status(r.body.token)).body.state, 'pending');
    // Every account on the staff and the Super Administrator: one notification, linking to the guest.
    for (const who of ['lead', 'sam', 'tess']) {
      const n = bell(who);
      assert.equal(n.length, 1, who);
      assert.equal(n[0].title, 'Juan DELA CRUZ (Northbay Bank) checked in on the guest page and is waiting for a table');
      assert.equal(n[0].link, `#/customapp/find?e=${e.id}&status=waiting&guest=${juan.id}`);
      assert.equal(n[0].module, 'customapp');
    }
    assert.equal(bell('hana').length, 0, 'not someone off the event');
    // Staff see it in their bell through the API.
    const mine = await c.as.sam('GET', '/api/notifications');
    assert.ok(mine.items.some((n) => n.title.startsWith('Juan DELA CRUZ')));
    // No longer listed; a second phone that still has the value gets the desk code, never his status.
    assert.deepEqual((await names('dela cruz')).body.names, []);
    const again = await pick(choice.pick);
    assert.equal(again.body.token, undefined);
    assert.equal(await reason(again.body.referral), 'already_here');
    assert.equal(juan.statusTokens?.length ?? e.guest('P1').statusTokens.length, 1);
    assert.equal(e.guest('P1').statusTokens.length, 1, 'no second device took over his status');
    // Staff (his owner) seat him; the phone shows the table and seat.
    assert.ok((await e.cmd('sam', { type: 'assign', guestId: juan.id, tableId: e.tables[3], seatNo: 2 })).ok);
    const st = (await status(r.body.token)).body;
    assert.deepEqual([st.state, st.table, st.seat], ['seated', 3, null]);
    // One notification per guest, however often.
    c.handle.customapp.arrivals.arrival(c.db.data.caEvents[0], e.guest('P1'));
    assert.equal(bell('lead').length, 1);
    assert.deepEqual(checkInvariants({ event: c.db.data.caEvents[0], tables: c.db.data.caTables, guests: c.db.data.caGuests }), []);
  });

  test('GIVEN a preferred guest with a reserved chair WHEN they pick their name THEN they are seated at once and nobody is told (not waiting)', async () => {
    const { e, pick, labelOf, bell } = await setup();
    const r = await pick((await labelOf('val', 'VALDEZ, Pia')).pick);
    assert.deepEqual([r.body.state, r.body.table, r.body.seat], ['seated', 1, null]);
    assert.equal(e.guest('V1').seat.status, 'confirmed');
    assert.equal(bell('lead').length, 0);
  });

  test('GIVEN a wrong name picked WHEN any staff member undoes the check-in THEN the guest is expected again and listed, the phone that picked says to see the desk, and the real guest picks their name', async () => {
    const { c, e, names, pick, status, labelOf, DEV2 } = await setup();
    const stranger = await pick((await labelOf('rey', 'REYES, Ana', { device: DEV2 })).pick, { device: DEV2 });
    assert.equal(stranger.body.state, 'pending');
    const ana = e.guest('P2');
    assert.equal(ana.ownerUserId, c.ids.tess);
    // Sam is not her owner, but the check-in was made on the guest page and she has no seat.
    const sheet = await c.as.sam('GET', `${e.base}/guests/${ana.id}`);
    assert.equal(sheet.canUndo, true);
    assert.equal(sheet.canSeat, false);
    assert.ok((await e.cmd('sam', { type: 'undoCheckIn', guestId: ana.id, reason: 'Checked in by mistake' })).ok);
    assert.equal(e.guest('P2').arrival.state, 'expected');
    assert.deepEqual(e.guest('P2').statusTokens, []);
    assert.equal((await status(stranger.body.token)).body.state, 'see_desk');
    const audit = fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a.action === 'customapp.undo-check-in');
    assert.match(audit.at(-1).note, /Check-in undone; the guest page ended on 1 device\. Checked in by mistake/);
    // Listed again; she picks herself.
    const mine = await pick((await labelOf('rey', 'REYES, Ana')).pick);
    assert.equal(mine.body.state, 'pending');
    // A desk check-in stays the owner's or the Super Administrator's to undo.
    assert.ok((await e.cmd('lead', { type: 'checkIn', guestId: e.guest('P3').id })).ok);
    assert.equal((await e.cmd('sam', { type: 'undoCheckIn', guestId: e.guest('P3').id })).code, 'out_of_scope');
    assert.equal((await names('dela')).body.state, 'names');
  });
});

describe('Pick your name (0.84): walk-ins', () => {
  test('GIVEN "I\'m a walk-in" WHEN the guest types their surname, first name and company THEN a new guest is checked in at once, approved automatically, added at the door, waiting for a table; staff are told; staff seat them and the phone shows the table', async () => {
    const { c, e, walkin, status, bell } = await setup();
    const before = (await c.as.lead('GET', e.base)).counts;
    const r = await walkin({ surname: 'Santos', first: 'Marisol', company: 'Acme Corp' });
    assert.equal(r.body.state, 'pending', JSON.stringify(r.body));
    assert.equal(r.body.firstName, 'Marisol');
    const g = c.db.data.caGuests.at(-1);
    assert.deepEqual([g.name.first, g.name.last, g.company, g.source, g.classification, g.arrival.state, g.arrival.via, g.approval.state, g.approval.auto, g.approval.via, g.ownerUserId, g.seat], ['Marisol', 'Santos', 'Acme Corp', 'guest-page', 'unlisted', 'checked_in', 'qr', 'approved', true, 'pick', null, null]);
    assert.match(g.ref, /^TG-D\d{3}$/);
    assert.equal(c.db.data.caChanges.at(-1).type, 'selfRegister');
    const after = (await c.as.lead('GET', e.base)).counts;
    assert.deepEqual([after.checkedIn - before.checkedIn, after.waiting - before.waiting, after.addedAtDoor, after.invited - before.invited], [1, 1, 1, 0]);
    for (const who of ['lead', 'sam', 'tess']) assert.deepEqual(bell(who).map((n) => n.title), ['Walk-in Marisol SANTOS (Acme Corp) is waiting for a table']);
    // The sheet says what happened; a walk-in is the Super Administrator's to seat.
    const sheet = await c.as.lead('GET', `${e.base}/guests/${g.id}`);
    assert.equal(sheet.door.walkIn, true);
    assert.ok((await e.cmd('lead', { type: 'assign', guestId: g.id, tableId: e.tables[4], seatNo: 1 })).ok);
    const st = (await status(r.body.token)).body;
    assert.deepEqual([st.state, st.table, st.seat], ['seated', 4, null]);
    assert.deepEqual(checkInvariants({ event: c.db.data.caEvents[0], tables: c.db.data.caTables, guests: c.db.data.caGuests }), []);
  });

  test('GIVEN a walk-in WHEN the name is a listed guest not yet here THEN "pick your name instead" and nothing is written; a guest already here, a walk-in again, a full event, a missing or odd field get the referral reply', async () => {
    const { c, e, walkin, reason, DEV2 } = await setup();
    const before = stored(c);
    const r = await walkin({ surname: 'DELA-CRUZ', first: ' juan ', company: 'Anything' });
    assert.deepEqual(r.body, { state: 'pick_instead', message: 'Your name is on the guest list. Choose it from the list.' });
    assert.equal(stored(c), before);
    // Fields: all needed, plain text, within their lengths.
    for (const body of [{ surname: 'Lim', first: 'Ben', company: '' }, { surname: 'Lim', first: '', company: 'Acme' }, { surname: '<b>Lim</b>', first: 'Ben', company: 'Acme' }, { surname: 'Lim', first: 'Ben', company: 'http://x.example' }, { surname: 'L'.repeat(81), first: 'Ben', company: 'Acme' }, { surname: 'Lim', first: 'Ben', company: 'A'.repeat(121) }, { surname: '123', first: 'Ben', company: 'Acme' }, { surname: 'Lim', first: 'Ben' }]) {
      assert.equal(await reason((await walkin(body)).body.referral), 'malformed', JSON.stringify(body));
    }
    assert.equal(stored(c), before, 'nothing written');
    // A company with "&", "." and "( )" is plain text.
    assert.equal((await walkin({ surname: "O'Neil", first: 'Ben', company: 'Smith & Co. (Manila)' })).body.state, 'pending');
    // The same name again (another phone): the desk.
    assert.equal(await reason((await walkin({ surname: "o'neil", first: 'BEN', company: 'Other' }, { device: DEV2 })).body.referral), 'walkin_again');
    // A listed guest already here.
    assert.ok((await e.cmd('lead', { type: 'checkIn', guestId: e.guest('P2').id })).ok);
    assert.equal(await reason((await walkin({ surname: 'Reyes', first: 'Ana', company: 'Palengke' }, { device: DEV2 })).body.referral), 'walkin_here');
  });

  test('GIVEN walk-ins WHEN one phone adds a third, one address a sixth, or the event an eleventh in 15 minutes THEN the desk code; more than 5 in 10 minutes alert the Super Administrator (inbox and bell)', async () => {
    const { c, e, walkin, reason, device } = await setup();
    const W = (n) => ({ surname: `Walk${n}`, first: 'Ben', company: 'Acme' });
    const d1 = await device('10.7.0.1');
    assert.equal((await walkin(W('aa'), { device: d1, remote: '10.7.0.1' })).body.state, 'pending');
    assert.equal((await walkin(W('ab'), { device: d1, remote: '10.7.0.1' })).body.state, 'pending');
    assert.equal(await reason((await walkin(W('ac'), { device: d1, remote: '10.7.0.1' })).body.referral), 'walkin_capped', 'a third from one phone');
    // One address: 5 (new phones each time).
    for (const n of ['ad', 'ae', 'af']) assert.equal((await walkin(W(n), { device: await device('10.7.0.1'), remote: '10.7.0.1' })).body.state, 'pending');
    assert.equal(await reason((await walkin(W('ag'), { device: await device('10.7.0.1'), remote: '10.7.0.1' })).body.referral), 'walkin_capped', 'a sixth from one address');
    // The event: 10 in 15 minutes, from any address.
    for (const [i, n] of ['ba', 'bb', 'bc', 'bd', 'be'].entries()) assert.equal((await walkin(W(n), { device: await device(`10.7.1.${i}`), remote: `10.7.1.${i}` })).body.state, 'pending');
    assert.equal(await reason((await walkin(W('bf'), { device: await device('10.7.2.1'), remote: '10.7.2.1' })).body.referral), 'walkin_event_capped');
    assert.equal(c.db.data.caGuests.filter((g) => g.source === 'guest-page').length, 10);
    const ev = await c.as.lead('GET', e.base);
    const item = ev.exceptions.find((x) => x.kind === 'walkins');
    assert.ok(item);
    assert.match(item.title, /walk-ins added themselves on the guest page in 10 minutes/);
    assert.ok(c.db.data.notifications.some((n) => n.kind === 'customapp.walkins' && n.userId === c.ids.lead));
  });

  test('GIVEN a look-alike of a listed name (full-width letters, a ligature) WHEN typed as a walk-in THEN it is folded and the guest is told to pick their name; letters of another script are not a name', async () => {
    const { c, walkin, reason } = await setup();
    const before = stored(c);
    for (const [first, surname] of [['Ｊｕａｎ', 'ＤＥＬＡ ＣＲＵＺ'], ['Juan', 'Dela\u200b Cruz'], ['Ｊuan', 'dela cruz']]) assert.equal((await walkin({ surname, first, company: 'Acme' })).body.state, 'pick_instead', `${first} ${surname}`);
    // A Cyrillic "а" in "Juаn": not a name in Latin letters.
    assert.equal(await reason((await walkin({ surname: 'Dela Cruz', first: 'Ju\u0430n', company: 'Acme' })).body.referral), 'malformed');
    assert.equal(stored(c), before);
    // A ligature is folded before it is kept.
    assert.equal((await walkin({ surname: 'Ruﬃno', first: 'Ben', company: 'Ａcme' })).body.state, 'pending');
    const g = c.db.data.caGuests.at(-1);
    assert.deepEqual([g.name.last, g.company], ['Ruffino', 'Acme']);
  });

  test('GIVEN an event as full as its chairs WHEN a walk-in checks in THEN the referral reply (event_full) and nobody is added', async () => {
    const rows = ROWS.slice(0, 2);
    const { c, e, walkin, reason } = await setup({ rows, room: { rows: 1, cols: 1, chairsPerTable: 2, stageSide: 'right' } });
    for (const ref of ['P1', 'P2']) assert.ok((await e.cmd('lead', { type: 'checkIn', guestId: e.guest(ref).id })).ok);
    const n = c.db.data.caGuests.length;
    assert.equal(await reason((await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' })).body.referral), 'event_full');
    assert.equal(c.db.data.caGuests.length, n);
  });
});

describe('Pick your name (0.84): limits on check-ins, the bulk undo, notifications again', () => {
  const many = Array.from({ length: 36 }, (_, i) => [`M${i}`, `Guest${i}`, `Many${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`, 'Acme Corp', 'Retail', `m${i}@example.com`, `0917 999 ${String(1000 + i)}`, 'regular', '', '', '']);
  test('GIVEN picks WHEN one phone checks in a third guest, or one address a 31st in a minute THEN the desk code (pick_limit); more than 15 a minute alert the Super Administrator', async () => {
    const { c, e, names, pick, reason, device } = await setup({ rows: [...ROWS, ...many] });
    const label = (i) => `MANY${String.fromCharCode(97 + Math.floor(i / 26)).toUpperCase()}${String.fromCharCode(97 + (i % 26)).toUpperCase()}, Guest${i}`;
    const pickOne = async (i, d, ip) => {
      const r = (await names(`Many${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`, { device: d, remote: ip })).body;
      const x = r.names?.find((n) => n.label === label(i));
      assert.ok(x, `${label(i)}: ${JSON.stringify(r)}`);
      return pick(x.pick, { device: d, remote: ip });
    };
    const d = await device('10.8.0.1');
    assert.equal((await pickOne(0, d, '10.8.0.1')).body.state, 'pending');
    assert.equal((await pickOne(1, d, '10.8.0.1')).body.state, 'pending');
    assert.equal(await reason((await pickOne(2, d, '10.8.0.1')).body.referral), 'pick_limit', 'a third guest from one phone');
    // One address, a new phone for every two: 30 a minute.
    let ok = 2;
    let i = 3;
    let phone = null;
    for (; i < 34; i++) {
      if (i % 2) phone = await device('10.8.0.1');
      const r = await pickOne(i, phone, '10.8.0.1');
      if (r.body.state === 'pending') ok++;
      else {
        assert.equal(await reason(r.body.referral), 'pick_limit');
        break;
      }
    }
    assert.equal(ok, PICK_LIMITS.picksPerIpMinute);
    const ev = await c.as.lead('GET', e.base);
    assert.ok(ev.exceptions.find((x) => x.kind === 'picks'), 'more than 15 a minute');
    assert.ok(c.db.data.notifications.some((n) => n.kind === 'customapp.picks' && n.userId === c.ids.lead));
    // The next minute the address may go on.
    const real = Date.now;
    try {
      Date.now = () => real() + 61000;
      assert.equal((await pickOne(35, await device('10.8.0.1'), '10.8.0.1')).body.state, 'pending');
    } finally {
      Date.now = real;
    }
  });

  test('GIVEN guest page check-ins since a time WHEN staff undo them all THEN a count first, then only check-ins on the guest page without a seat staff gave are undone (a confirmed reservation back to reserved), the phones see the desk, and it is audited', async () => {
    const { c, e, pick, labelOf, status, undo, walkin, device } = await setup();
    const sinceIso = new Date(Date.now() - 60000).toISOString();
    const since = new Date(Date.now() - 60000 + 8 * 3600000).toISOString().slice(0, 16);
    const juan = await pick((await labelOf('dela', 'DELA CRUZ, Juan')).pick);
    const pia = await pick((await labelOf('val', 'VALDEZ, Pia')).pick);
    const d3 = await device();
    const ana = await pick((await labelOf('rey', 'REYES, Ana', { device: d3 })).pick, { device: d3 });
    const w = await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' });
    assert.deepEqual([juan.body.state, pia.body.state, ana.body.state, w.body.state], ['pending', 'seated', 'pending', 'pending']);
    // Ana seated by staff since: kept. A desk check-in: kept.
    assert.ok((await e.cmd('tess', { type: 'assign', guestId: e.guest('P2').id, tableId: e.tables[5], seatNo: 1 })).ok);
    assert.ok((await e.cmd('lead', { type: 'checkIn', guestId: e.guest('P3').id })).ok);
    const pv = await undo('sam', since, { preview: true });
    assert.equal(pv.count, 3, JSON.stringify(pv));
    assert.equal(pv.unchanged, true, 'the count changes nothing');
    assert.equal(e.guest('P1').arrival.state, 'checked_in');
    const r = await undo('sam', since, { reason: 'A phone checked in names' });
    assert.equal(r.count, 3);
    assert.equal(e.guest('P1').arrival.state, 'expected');
    assert.deepEqual([e.guest('V1').arrival.state, e.guest('V1').seat.status], ['expected', 'reserved']);
    assert.equal(e.guest('P2').arrival.state, 'checked_in', 'seated by staff: kept');
    assert.equal(e.guest('P3').arrival.state, 'checked_in', 'checked in at the desk: kept');
    assert.equal(c.db.data.caGuests.find((g) => g.name.last === 'Lim').arrival.state, 'expected');
    for (const t of [juan, pia, w]) assert.equal((await status(t.body.token)).body.state, 'see_desk');
    assert.equal((await status(ana.body.token)).body.state, 'seated');
    const audit = fs.readFileSync(path.join(c.dir, 'audit-log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a.action === 'customapp.undo-guest-page');
    assert.match(audit.at(-1).note, new RegExp(`^3 guest page check-ins since ${sinceIso.slice(0, 16)}`));
    assert.equal((await undo('sam', since, { preview: true })).count, 0);
    assert.equal((await undo('sam', 'yesterday')).status, 400);
    assert.deepEqual(checkInvariants({ event: c.db.data.caEvents[0], tables: c.db.data.caTables, guests: c.db.data.caGuests }), []);
  });

  test('GIVEN a check-in undone WHEN the guest picks their name again THEN staff are told again (one notification per check-in)', async () => {
    const { e, pick, labelOf, bell } = await setup();
    assert.equal((await pick((await labelOf('rey', 'REYES, Ana')).pick)).body.state, 'pending');
    assert.equal(bell('lead').length, 1);
    assert.ok((await e.cmd('sam', { type: 'undoCheckIn', guestId: e.guest('P2').id })).ok);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal((await pick((await labelOf('rey', 'REYES, Ana')).pick)).body.state, 'pending');
    assert.equal(bell('lead').length, 2);
  });
});

describe('Pick your name (0.84): staff notifications on a busy night', () => {
  test('GIVEN more than 10 arrivals in a minute WHEN told THEN 10 single notifications, then one summary of the rest at the end of the minute; one per guest; each person keeps at most 60', () => {
    let t = Date.parse('2026-12-09T11:00:00Z');
    const users = ['u-lead', 'u-sam', 'u-tess', 'u-off'].map((id) => ({ id, active: id !== 'u-off' }));
    const db = memoryDb({ users, notifications: [] });
    const n = createArrivalNotifier(db, { now: () => t, timers: false });
    const ev = { id: 'ev1', name: 'Test Gala', superAdminUserId: 'u-lead', staff: [{ userId: 'u-sam' }, { userId: 'u-tess' }, { userId: 'u-off' }, { userId: 'u-gone', active: false }] };
    const guest = (i) => ({ id: `g${i}`, name: { first: `First${i}`, last: `Last${i}` }, company: i % 2 ? 'Acme' : '' });
    const out = [];
    for (let i = 0; i < 25; i++) {
      out.push(n.arrival(ev, guest(i), { walkIn: i === 20 }));
      t += 1000;
    }
    assert.equal(out.filter((x) => x === 'single').length, ARRIVAL_NOTIFY.perMinute);
    assert.equal(out.filter((x) => x === 'queued').length, 15);
    assert.equal(n.arrival(ev, guest(3)), null, 'once per guest');
    const of = (id) => db.data.notifications.filter((x) => x.userId === id);
    assert.equal(of('u-lead').length, 10);
    assert.equal(of('u-off').length, 0, 'an account that is off');
    n.flush();
    const sum = of('u-sam').at(-1);
    assert.equal(sum.title, '15 more guests checked in on the guest page and are waiting for a table');
    assert.match(sum.body, /^First10 LAST10, First11 LAST11 \(Acme\) and 13 more \(1 walk-in\) · Test Gala$/);
    assert.equal(sum.link, '#/customapp/find?e=ev1&status=waiting');
    assert.equal(of('u-tess').length, 11);
    assert.equal(arrivalName(guest(1)), 'First1 LAST1 (Acme)');
    // Hundreds of arrivals over the night: each person keeps the newest 60 of these, and their other notifications.
    db.data.notifications.push({ id: 'x', userId: 'u-sam', module: 'hr', kind: 'request.waiting', title: 'Leave', body: '', link: '#/approvals', at: '2026-12-09T10:00:00.000Z', readAt: null });
    for (let i = 100; i < 300; i++) {
      t += 7000;
      n.arrival(ev, guest(i));
    }
    n.flush();
    assert.equal(of('u-sam').filter((x) => x.kind === ARRIVAL_KIND).length, ARRIVAL_NOTIFY.keepPerPerson);
    assert.ok(of('u-sam').some((x) => x.id === 'x'), 'the leave request is still there');
  });
});

describe('Cancel my check-in (0.85.4)', () => {
  const cancel = (c, code, token, headers = {}) => pub(c, 'POST', `/api/public/event/${code}/cancel`, {}, { headers: { ...(token ? { 'x-event-token': token } : {}), ...headers } });
  const clean = (c) => assert.deepEqual(checkInvariants({ event: c.db.data.caEvents[0], tables: c.db.data.caTables, guests: c.db.data.caGuests }), []);

  test('GIVEN a listed guest checked in on their phone and waiting for a table WHEN they cancel THEN they are expected again, the phone link stops working, staff history says so, and they can pick their name again', async () => {
    const { c, e, code, pick, labelOf, status } = await setup();
    const r = await pick((await labelOf('reyes', 'REYES, Ana')).pick);
    assert.equal(r.body.state, 'pending');
    const out = await cancel(c, code, r.body.token);
    assert.deepEqual(out.body, { state: 'cancelled' });
    assert.equal(out.headers['Cache-Control'], 'no-store');
    const g = e.guest('P2');
    assert.deepEqual([g.arrival.state, g.arrival.via, g.active, g.statusTokens.length], ['expected', null, true, 0]);
    assert.ok(g.selfCancelledAt);
    const ch = c.db.data.caChanges.at(-1);
    assert.deepEqual([ch.type, ch.via, ch.actorId], ['selfUndoCheckIn', 'self', null]);
    assert.equal((await status(r.body.token)).body.state, 'see_desk', 'the old link no longer shows anything');
    assert.equal((await cancel(c, code, r.body.token)).body.state, 'see_desk', 'a second cancel finds nothing');
    clean(c);
    // Picked again: checked in again.
    const again = await pick((await labelOf('reyes', 'REYES, Ana')).pick);
    assert.equal(again.body.state, 'pending', JSON.stringify(again.body));
    assert.equal(e.guest('P2').arrival.state, 'checked_in');
  });

  test('GIVEN a walk-in waiting for a table WHEN they cancel THEN they are taken off the list (counts drop) and may add themselves again under the same name', async () => {
    const { c, e, code, walkin, reason } = await setup();
    const before = (await c.as.lead('GET', e.base)).counts;
    const r = await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' });
    assert.equal(r.body.state, 'pending');
    const id = c.db.data.caGuests.at(-1).id;
    assert.deepEqual((await cancel(c, code, r.body.token)).body, { state: 'cancelled' });
    const g = c.db.data.caGuests.find((x) => x.id === id);
    assert.deepEqual([g.active, g.arrival.state], [false, 'expected']);
    const after = (await c.as.lead('GET', e.base)).counts;
    assert.deepEqual([after.checkedIn, after.waiting], [before.checkedIn, before.waiting]);
    clean(c);
    const again = await walkin({ surname: 'LIM', first: 'ben', company: 'Acme' });
    assert.equal(again.body.state, 'pending', JSON.stringify(again.body) + await reason(again.body.referral));
  });

  test('GIVEN a guest staff have seated, a guest staff checked in at the desk, a wrong or missing token WHEN cancel is sent THEN nothing changes: the seated guest gets their table back, the others see the desk', async () => {
    const { c, e, code, pick, labelOf } = await setup();
    const r = await pick((await labelOf('reyes', 'REYES, Ana')).pick);
    const as = await e.cmd('lead', { type: 'assign', guestId: e.guest('P2').id, tableId: e.tables[4], seatNo: 1 });
    assert.ok(as.ok, JSON.stringify(as));
    const seated = await cancel(c, code, r.body.token);
    assert.deepEqual([seated.body.state, seated.body.table], ['seated', 4]);
    assert.equal(e.guest('P2').arrival.state, 'checked_in');
    assert.ok((await e.cmd('lead', { type: 'checkIn', guestId: e.guest('P1').id })).ok);
    const before = stored(c);
    for (const t of ['', 'x'.repeat(43), 'not a token']) assert.equal((await cancel(c, code, t)).body.state, 'see_desk');
    assert.equal(stored(c), before, 'nothing written');
    assert.equal((await pub(c, 'POST', '/api/public/event/no-such/cancel', {}, { headers: { 'x-event-token': r.body.token } })).status, 404);
  });

  test('GIVEN staff were told of an arrival WHEN the guest cancels THEN the notification leaves every bell, and checking in again tells them again (bug hunt 0.85.5)', async () => {
    const { c, code, walkin, bell } = await setup();
    const r = await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' });
    assert.equal(bell('sam').length, 1);
    assert.deepEqual((await cancel(c, code, r.body.token)).body, { state: 'cancelled' });
    for (const who of ['lead', 'sam', 'tess']) assert.deepEqual(bell(who), [], who);
    await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' });
    assert.equal(bell('sam').length, 1);
  });

  test('GIVEN staff were told of arrivals WHEN the Super Administrator removes the guests (Remove selected, or one by one) THEN their notifications leave every bell (bug hunt 0.85.6)', async () => {
    const { c, e, walkin, bell } = await setup();
    await walkin({ surname: 'Lim', first: 'Ben', company: 'Acme' });
    await walkin({ surname: 'Tan', first: 'Cy', company: 'Acme' }, { remote: '10.0.0.51' });
    assert.equal(bell('sam').length, 2);
    const idOf = (last) => c.db.data.caGuests.find((g) => g.eventId === e.id && g.name?.last === last).id;
    assert.ok((await e.cmd('lead', { type: 'guest.removeMany', guestIds: [idOf('Lim')] })).ok);
    assert.equal(bell('sam').length, 1, 'only the guest still on the list');
    assert.ok((await e.cmd('lead', { type: 'guest.remove', guestId: idOf('Tan') })).ok);
    for (const who of ['lead', 'sam', 'tess']) assert.deepEqual(bell(who), [], who);
  });

  test('GIVEN the staff sound watch WHEN boards arrive THEN the first board is silent, a guest sent back to waiting is silent, the same guest checking in again chimes, and a table change chimes (bug hunt 0.85.5)', async () => {
    globalThis.document ??= { documentElement: { dataset: {} } };
    const { soundWatch } = await import('../public/js/views/customapp-live.js');
    const w = soundWatch();
    const seated = (id, tableId) => ({ id, seat: { tableId } });
    assert.equal(w({ waiting: [{ id: 'a', waitingSince: 't1' }], seated: [seated('b', 'T1')] }), null, 'the first board');
    assert.equal(w({ waiting: [], seated: [seated('a', 'T2'), seated('b', 'T1')] }), null, 'seated');
    assert.equal(w({ waiting: [{ id: 'a', waitingSince: 't1' }], seated: [seated('b', 'T1')] }), null, 'sent back to waiting');
    assert.equal(w({ waiting: [], seated: [seated('b', 'T1')] }), null, 'cancelled');
    assert.equal(w({ waiting: [{ id: 'a', waitingSince: 't2' }], seated: [seated('b', 'T1')] }), 'arrival', 'checked in again');
    assert.equal(w({ waiting: [{ id: 'a', waitingSince: 't2' }], seated: [seated('b', 'T3')] }), 'moved');
    assert.equal(w({ waiting: [], tables: [{ id: 'T4', chairs: [{ guestId: 'b' }] }] }), 'moved', 'the room board');
  });

  test('GIVEN the engine WHEN staff, a manager or the system send selfUndoCheckIn THEN it is refused; only the guest page may', async () => {
    const { e, pick, labelOf } = await setup();
    await pick((await labelOf('reyes', 'REYES, Ana')).pick);
    const id = e.guest('P2').id;
    const r = await e.cmd('lead', { type: 'selfUndoCheckIn', guestId: id, tokenHash: e.guest('P2').statusTokens[0].hash });
    assert.notEqual(r.ok, true);
    assert.equal(e.guest('P2').arrival.state, 'checked_in');
  });
});

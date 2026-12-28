import test from 'node:test';
import assert from 'node:assert/strict';
import { office, PDF } from './helpers.js';
import { seedDemo } from '../server/demo.js';
import { memoryDb } from '../server/db.js';
import { createApi, sniff } from '../server/api.js';

const code = (status) => (err) => err.status === status;
test('a new business goes from application to a permit anyone can check', async () => {
  const o = office();
  const id = await o.send();
  await o.release(id);
  const a = await o.as('ana', 'GET', `/api/my/applications/${id}`);
  assert.equal(a.status, 'released');
  assert.match(a.permit.no, /^BP-2026-00001$/);
  assert.equal(a.permit.validUntil, '2026-12-31');
  const v = await o.as(null, 'GET', `/api/public/verify/${a.permit.no}`);
  assert.equal(v.status, 'active');
  // Nothing personal is public.
  assert.ok(!/Test Ana|Purok 1|09170000000|example\.com/.test(JSON.stringify(v)));
  assert.equal((await o.as(null, 'GET', '/api/public/verify/BP-2026-99999')).found, false);
  o.day('2027-01-04');
  assert.equal((await o.as(null, 'GET', `/api/public/verify/${a.permit.no}`)).status, 'expired');
});
test('incomplete applications are not accepted, and say what is missing', async () => {
  const o = office();
  const a = await o.as('ana', 'POST', '/api/my/applications', { type: 'new', form: { businessName: 'X' } });
  await assert.rejects(o.as('ana', 'POST', `/api/my/applications/${a.id}/submit`), /required/);
});
test('people see and change only what is theirs', async () => {
  const o = office();
  const id = await o.send();
  const file = o.db.data.files[0].id;
  await assert.rejects(o.as('ben', 'GET', `/api/my/applications/${id}`), code(404));
  await assert.rejects(o.as('ben', 'GET', `/api/files/${file}`), code(404));
  await assert.rejects(o.as('inspector', 'GET', `/api/files/${file}`), code(404));
  await assert.rejects(o.as('ana', 'GET', `/api/staff/applications/${id}`), code(403));
  await assert.rejects(o.as(null, 'GET', '/api/staff/users'), code(401));
  await assert.rejects(o.staff('zoning', id, 'accept'), code(403));
  await o.staff('bplo', id, 'accept');
  for (const [who, step] of [['bplo', 'review'], ['cashier', 'issue'], ['assessor', 'collect'], ['bplo', 'approve'], ['admin', 'approve']]) await assert.rejects(o.staff(who, id, step, { decision: 'approve' }), code(403));
  const draft = await o.as('ana', 'POST', '/api/my/applications', { type: 'new', form: {} });
  await assert.rejects(o.as('bplo', 'GET', `/api/staff/applications/${draft.id}`), code(404)); // a draft is private
});
test('steps cannot be skipped or repeated', async () => {
  const o = office();
  const id = await o.send();
  await assert.rejects(o.staff('mayor', id, 'approve', { decision: 'approve' }), code(409));
  await assert.rejects(o.as('ana', 'POST', `/api/my/applications/${id}/pay`, { channel: 'wallet' }), code(409));
  await o.staff('bplo', id, 'accept');
  await assert.rejects(o.staff('bplo', id, 'accept'), code(409));
  await o.staff('fire', id, 'review', { decision: 'endorsed' });
  await assert.rejects(o.staff('fire', id, 'review', { decision: 'endorsed' }), code(409));
});
test('a correction stops the clock, keeps other endorsements, and only that office looks again', async () => {
  const o = office();
  const id = await o.send();
  await o.staff('bplo', id, 'accept');
  await o.staff('fire', id, 'review', { decision: 'endorsed' });
  o.day('2026-03-03');
  await assert.rejects(o.staff('health', id, 'review', { decision: 'returned' }), /reason/i);
  await o.staff('health', id, 'review', { decision: 'returned', remarks: 'Blurred' });
  await o.staff('zoning', id, 'review', { decision: 'endorsed' }); // others carry on
  o.day('2026-03-20');
  const a = await o.as('ana', 'POST', `/api/my/applications/${id}/submit`);
  assert.equal(a.clock.used, 1);
  assert.deepEqual(a.waiting, ['mho', 'meo', 'menro']);
});
test('a changed place after a correction goes to every office again', async () => {
  const o = office();
  const id = await o.send();
  await o.staff('bplo', id, 'accept');
  await o.staff('fire', id, 'review', { decision: 'endorsed' });
  await o.staff('health', id, 'review', { decision: 'returned', remarks: 'Fix' });
  const a = await o.as('ana', 'GET', `/api/my/applications/${id}`);
  await o.as('ana', 'PUT', `/api/my/applications/${id}`, { form: { ...a.form, address: 'Purok 9' } });
  assert.equal((await o.as('ana', 'POST', `/api/my/applications/${id}/submit`)).waiting.length, 5);
});
test('one extension only, and none once the time has lapsed', async () => {
  const o = office();
  const id = await o.send();
  await o.staff('bplo', id, 'accept');
  assert.equal((await o.staff('bplo', id, 'extend', { reason: 'Flood' })).clock.limit, 6);
  await assert.rejects(o.staff('bplo', id, 'extend', { reason: 'Again' }), code(409));
  const other = await o.send('ben');
  await o.staff('bplo', other, 'accept');
  o.day('2026-03-20');
  await assert.rejects(o.staff('bplo', other, 'extend', { reason: 'Late' }), /lapsed/);
});
test('counter payments need the exact amount and a receipt not used before', async () => {
  const o = office();
  const ids = [await o.send(), await o.send('ben')];
  for (const id of ids) { await o.staff('bplo', id, 'accept'); await o.endorse(id); await o.staff('assessor', id, 'issue'); }
  const due = o.db.data.applications[0].assessment.total;
  await assert.rejects(o.staff('cashier', ids[0], 'collect', { receiptNo: '1', amount: due - 1 }), code(400));
  await o.staff('cashier', ids[0], 'collect', { receiptNo: 'or-1', amount: due });
  await assert.rejects(o.staff('cashier', ids[1], 'collect', { receiptNo: 'OR-1', amount: due }), code(409));
  assert.equal((await o.as('cashier', 'GET', '/api/staff/collections')).total, due);
});
test('renewal, change and closing carry the business forward', async () => {
  const o = office('2026-02-02T09:00:00+08:00');
  await o.release(await o.send());
  const biz = o.db.data.businesses[0];
  o.day('2027-01-05');
  await o.release(await o.send('ana', 'renewal', { lines: [{ code: 'sari', gross: 400000 }] }, biz.id), ['health', 'fire']);
  assert.equal(o.db.data.permits.at(-1).validUntil, '2027-12-31');
  await assert.rejects(o.as('ben', 'POST', '/api/my/applications', { type: 'renewal', businessId: biz.id }), code(404));
  await o.release(await o.send('ana', 'amendment', { amend: { kind: 'name', to: 'Better Store' } }, biz.id), []);
  assert.equal(biz.name, 'Better Store');
  assert.deepEqual(o.db.data.permits.filter((p) => p.status === 'active').map((p) => [p.name, p.validUntil]), [['Better Store', '2027-12-31']]);
  o.day('2027-06-01');
  await o.release(await o.send('ana', 'retirement', { lines: [{ code: 'sari', gross: 400000 }], lastDay: '2027-05-31' }, biz.id), []);
  assert.equal(biz.status, 'retired');
  assert.equal(o.db.data.applications.at(-1).assessment.total, 100); // the tax was already paid in January
  assert.match(o.db.data.permits.at(-1).no, /^CC-/);
  assert.equal(o.db.data.permits.filter((p) => p.status === 'active').length, 0);
});
test('an inspector records only their own visits, and a failed point holds the endorsement', async () => {
  const o = office();
  const id = await o.send();
  await o.staff('bplo', id, 'accept');
  const i = await o.as('fire', 'POST', '/api/staff/inspections', { applicationId: id, inspectorId: 'inspector', date: '2026-03-02' });
  await assert.rejects(o.staff('fire', id, 'review', { decision: 'endorsed' }), /inspection/);
  await assert.rejects(o.as('inspector', 'POST', `/api/staff/inspections/${i.id}/result`, { recommendation: 'reinspect' }), code(400));
  await o.as('inspector', 'POST', `/api/staff/inspections/${i.id}/result`, { recommendation: 'reinspect', findings: 'No extinguisher', deadline: '2026-03-05', lat: 7.5, lng: 124.1 });
  await assert.rejects(o.staff('fire', id, 'review', { decision: 'endorsed' }), /inspection/);
  const j = await o.as('fire', 'POST', '/api/staff/inspections', { applicationId: id, inspectorId: 'inspector', date: '2026-03-02' });
  await o.as('inspector', 'POST', `/api/staff/inspections/${j.id}/result`, { recommendation: 'pass' });
  await o.staff('fire', id, 'review', { decision: 'endorsed' });
});
test('only real PDF, JPG and PNG files are kept', async () => {
  assert.equal(sniff(Buffer.from('<script>')), null);
  const o = office();
  const a = await o.as('ana', 'POST', '/api/my/applications', { type: 'new', form: {} });
  await assert.rejects(o.as('ana', 'POST', `/api/my/applications/${a.id}/files`, { requirement: 'sketch', name: 'x.pdf', data: Buffer.from('<html>').toString('base64') }), /Only PDF/);
  for (let n = 0; n < 2; n += 1) await o.as('ana', 'POST', `/api/my/applications/${a.id}/files`, { requirement: 'sketch', name: 'x.pdf', data: PDF });
  assert.equal(o.db.data.files.length, 1); // the replaced one is gone
});
test('settings stay inside the legal ceilings, and every change is in the audit trail', async () => {
  const o = office();
  await assert.rejects(o.as('admin', 'PUT', '/api/staff/settings/fees', { surcharge: 0.3 }), /25%/);
  await assert.rejects(o.as('bplo', 'PUT', '/api/staff/settings/fees', {}), code(403));
  await o.as('admin', 'PUT', '/api/staff/settings/fees', { regulatory: { mayor: 650 }, surcharge: 0.2 });
  assert.equal(o.db.data.audit.at(-1).action, 'Fees changed');
  assert.equal(o.api.audit.verify().ok, true);
  o.db.data.audit[0].detail = 'edited';
  assert.deepEqual(o.api.audit.verify().brokenAt, 1);
});
test('the demo data runs through the real steps, on any day of the year', async () => {
  for (const day of ['2026-12-28', '2027-01-02', '2027-02-15', '2027-06-20', '2028-02-29']) {
    const db = memoryDb();
    const clock = () => new Date(`${day}T15:00:00+08:00`);
    await seedDemo(db, clock);
    const api = createApi(db, { clock });
    assert.equal(api.audit.verify().ok, true, day);
    assert.ok(db.data.audit.every((e) => e.at <= clock().toISOString()), day);
    const seen = new Set(db.data.applications.map((a) => a.status));
    assert.equal(seen.size, 9, `${day}: ${[...seen]}`);
  }
});

// ----- Found in the bug hunt of 28 December 2026 -----
const renew = (o, biz) => o.send('ana', 'renewal', { lines: [{ code: 'sari', gross: 400000 }] }, biz.id);
test('a suspended, revoked or expired permit cannot be got around with a change or a renewal', async () => {
  const o = office();
  await o.release(await o.send());
  const [biz] = o.db.data.businesses;
  const [p] = o.db.data.permits;
  const change = () => o.send('ana', 'amendment', { amend: { kind: 'name', to: 'New Name' } }, biz.id);
  const open = await change();
  await o.as('bplo', 'POST', `/api/staff/permits/${p.id}/status`, { status: 'suspended', reason: 'Unsafe' });
  await assert.rejects(o.release(open, []), /no permit in force/); // suspended while the change was under way
  o.db.data.applications.at(-1).status = 'disapproved';
  await assert.rejects(change(), /suspended/);
  o.day('2026-12-10');
  await assert.rejects(renew(o, biz), /suspended/);
  await o.as('bplo', 'POST', `/api/staff/permits/${p.id}/status`, { status: 'active', reason: 'Fixed' });
  o.day('2027-01-05');
  await assert.rejects(change(), /no permit in force/);
  await renew(o, biz);
});
test('a year is renewed once, and next year only from December', async () => {
  const o = office();
  await o.release(await o.send());
  const [biz] = o.db.data.businesses;
  await assert.rejects(renew(o, biz), /already renewed/);
  o.day('2026-12-10');
  await o.release(await renew(o, biz), ['health', 'fire']);
  await assert.rejects(renew(o, biz), /already renewed/);
  // A change in December keeps the year already paid for.
  await o.release(await o.send('ana', 'amendment', { amend: { kind: 'name', to: 'New Name' } }, biz.id), []);
  assert.equal(o.db.data.permits.at(-1).validUntil, '2027-12-31');
});
test('a failed inspection holds the endorsement until a visit passes', async () => {
  const o = office();
  const id = await o.send();
  await o.staff('bplo', id, 'accept');
  const visit = () => o.as('fire', 'POST', '/api/staff/inspections', { applicationId: id, inspectorId: 'inspector', date: '2026-03-02' });
  const result = (i, recommendation) => o.as('inspector', 'POST', `/api/staff/inspections/${i.id}/result`, { recommendation, findings: 'Seen' });
  await result(await visit(), 'fail');
  await assert.rejects(o.staff('fire', id, 'review', { decision: 'endorsed' }), /not passed/);
  await result(await visit(), 'pass');
  await o.staff('fire', id, 'review', { decision: 'endorsed' });
});
test('a riskier line after a correction brings its own class, time and offices', async () => {
  const o = office();
  const id = await o.send();
  await o.staff('bplo', id, 'accept');
  await o.staff('health', id, 'review', { decision: 'returned', remarks: 'Wrong line' });
  const a = await o.as('ana', 'GET', `/api/my/applications/${id}`);
  await o.as('ana', 'PUT', `/api/my/applications/${id}`, { form: { ...a.form, lines: [{ code: 'fuel', capital: 1 }] } });
  await o.as('ana', 'POST', `/api/my/applications/${id}/files`, { requirement: 'fuel', name: 'a.pdf', data: PDF });
  const b = await o.as('ana', 'POST', `/api/my/applications/${id}/submit`);
  assert.equal(b.complexity, 'technical');
  assert.equal(b.clock.limit, 20);
});
test('fees saved for a later date wait for that date', async () => {
  const o = office();
  const fee = async () => (await o.as(null, 'POST', '/api/public/estimate', { type: 'new', line: 'sari', value: 1000 })).items.find((i) => i.id === 'mayor').amount;
  await o.as('admin', 'PUT', '/api/staff/settings/fees', { regulatory: { mayor: 900 }, effectivity: '2026-04-01' });
  assert.equal(await fee(), 500);
  o.day('2026-04-01');
  assert.equal(await fee(), 900);
});
test('a reset swaps in complete demo data', async () => {
  const o = office();
  await o.as('admin', 'POST', '/api/staff/demo/reset', { confirm: 'RESET' });
  assert.equal(o.api.audit.verify().ok, true);
  assert.ok(o.db.getFile(o.db.data.files[0].id).length > 100);
});
test('a malformed renewal is refused politely', async () => {
  const o = office();
  await o.release(await o.send());
  o.day('2026-12-10');
  const a = await o.as('ana', 'POST', '/api/my/applications', { type: 'renewal', businessId: o.db.data.businesses[0].id, form: { lines: 'x' } });
  await assert.rejects(o.as('ana', 'POST', `/api/my/applications/${a.id}/submit`), /gross sales/);
});
test('a new business signed after New Year is valid for the new year', async () => {
  const o = office('2026-12-29T09:00:00+08:00');
  const id = await o.send();
  o.day('2027-01-05');
  assert.equal((await o.release(id)).permit.validUntil, '2027-12-31');
});
test('time the offices take does not make an on-time renewal late', async () => {
  const o = office();
  await o.release(await o.send());
  o.day('2027-01-19');
  const id = await renew(o, o.db.data.businesses[0]);
  await o.staff('bplo', id, 'accept');
  o.day('2027-01-22');
  await o.endorse(id, ['health', 'fire']);
  assert.equal(o.db.data.applications.at(-1).assessment.items.some((i) => i.kind === 'penalty'), false);
});
test('a password is taken exactly as typed, spaces included', async () => {
  const o = office();
  const r = await o.as(null, 'POST', '/api/auth/register', { name: 'Test', email: 'space@example.com', mobile: '09171234567', password: 'my pass 123 ' });
  await o.as(null, 'POST', '/api/auth/confirm', { pendingId: r.pendingId, code: r.demoCode });
  await o.as(null, 'POST', '/api/auth/login', { username: 'space@example.com', password: 'my pass 123 ' });
  await assert.rejects(o.as(null, 'POST', '/api/auth/login', { username: 'space@example.com', password: 'my pass 123' }), code(401));
});
test('a changed role breaks the audit seal', async () => {
  const o = office();
  await o.send();
  o.db.data.audit[0].role = 'admin';
  assert.equal(o.api.audit.verify().ok, false);
});

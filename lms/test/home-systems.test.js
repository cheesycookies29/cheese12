// Choosing a system, after CORE's home (docs/home-systems.md): the order (pinned first, then the
// others, then coming soon), pinning with the star (only systems you can open, saved on the
// account, kept through backup and restore). What waits in each system is the home's day sheet
// (test/home-wait.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './support.js';
import { orderSystems, canOpen } from '../shared/systems.js';

const status = (code) => (e) => e.status === code;

test('order: pinned first in the order pinned, then the others, then coming soon', () => {
  const sys = [
    { id: 'uis', status: 'live', url: '/academic/' }, { id: 'lms', status: 'live', url: '/lms/' },
    { id: 'rex', status: 'soon', url: '' }, { id: 'hris', status: 'live', url: '/hris/' }, { id: 'fmis', status: 'live', url: '/finance/' },
  ];
  assert.deepEqual(orderSystems(sys).map((s) => s.id), ['uis', 'lms', 'hris', 'fmis', 'rex']);
  assert.deepEqual(orderSystems(sys, ['fmis', 'lms']).map((s) => s.id), ['fmis', 'lms', 'uis', 'hris', 'rex']);
  assert.deepEqual(orderSystems(sys, ['rex', 'gone']).map((s) => s.id), ['uis', 'lms', 'hris', 'fmis', 'rex'], 'a system you cannot open is never pinned first');
  assert.equal(canOpen({ status: 'live', url: '' }), false);
});

async function demoSchool() {
  const env = setup();
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  return { env, admin, as };
}

test('pinning: only systems you can open, saved on the account, kept through a restore', async () => {
  const { env, admin, as } = await demoSchool();
  const student = await as('student.demo');
  assert.deepEqual(await student.put('/api/me/favorite-systems', { systems: ['fmis', 'lms', 'fmis'] }), { favoriteSystems: ['fmis', 'lms'] });
  assert.deepEqual((await (await as('student.demo')).get('/api/hub/status')).user.favoriteSystems, ['fmis', 'lms'], 'on another device too');
  await assert.rejects(student.put('/api/me/favorite-systems', { systems: ['hris'] }), status(400), 'students have no People');
  await assert.rejects(student.put('/api/me/favorite-systems', { systems: ['rex'] }), status(400), 'coming soon');
  await assert.rejects(student.put('/api/me/favorite-systems', { systems: 'lms' }), status(400));
  await assert.rejects(env.client().put('/api/me/favorite-systems', { systems: [] }), status(401));
  // Restore: known systems kept, others dropped.
  const backup = await admin.get('/api/admin/backup');
  backup.users.find((u) => u.username === 'student.demo').favoriteSystems = ['lms', 'nope', '__proto__'];
  backup.users.find((u) => u.username === 'teacher.demo').favoriteSystems = 'not a list';
  await admin.post('/api/admin/restore', backup);
  const by = (n) => env.db.data.users.find((u) => u.username === n);
  assert.deepEqual(by('student.demo').favoriteSystems, ['lms']);
  assert.ok(!('favoriteSystems' in by('teacher.demo')));
  // Unpinning everything removes the field.
  assert.deepEqual(await (await as('student.demo')).put('/api/me/favorite-systems', { systems: [] }), { favoriteSystems: [] });
  assert.ok(!('favoriteSystems' in by('student.demo')));
});

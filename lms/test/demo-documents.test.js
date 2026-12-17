// The demo school's Documents, Forms & downloads and Chat (server/documents-demo.js): every demo
// account finds its own files, shares, received files, links and trash; every audience its forms;
// every account its conversations, and the administrator reported messages to decide. Access rules
// hold (a student sees no staff folder), and removing the demo takes all of it away.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setup } from './support.js';

const STAFF = ['registrar.demo', 'dean.demo', 'teacher.demo', 'cashier.demo', 'accountant.demo', 'budget.demo', 'supply.demo', 'head.demo', 'hr.demo', 'payroll.demo', 'staff.demo'];

test('demo documents, forms and chat for every demo account; removed with the demo', async () => {
  const env = setup({ today: '2026-12-17' });
  const admin = env.client();
  await admin.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: 'password123' });
  await admin.post('/api/admin/demo');
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: username === 'admin' ? 'password123' : 'demo1234' });
    return c;
  };
  const list = (c, view) => c.get(`/api/docs/list?view=${view}`).then((r) => r.documents);

  for (const username of ['admin', ...STAFF]) {
    const c = username === 'admin' ? admin : await as(username);
    const files = await c.get('/api/docs/list?view=folder');
    assert.ok(files.documents.length + files.folders.length >= 2, `${username}: My files`);
    assert.ok((await list(c, 'shared')).length >= 3, `${username}: Shared with me`);
    if (username !== 'admin') assert.ok((await list(c, 'received')).length >= 1, `${username}: Received`);
    assert.ok((await c.get('/api/docs/links')).links.length >= 1, `${username}: My links`);
    assert.ok((await list(c, 'trash')).length >= 1, `${username}: Trash`);
    const top = (await c.get('/api/docs/folders')).folders.filter((f) => !f.personal && !f.parentId);
    assert.ok(top.length >= 3, `${username}: School folders`);
    assert.ok((await c.get('/api/forms?module=tools')).total >= 1, `${username}: Tools forms`);
    assert.ok((await c.get('/api/me/chat')).threads.length >= 1, `${username}: Chat`);
  }
  // The student: their own files, a classmate's share and the folders for everyone; no staff folder.
  const carlo = await as('student.demo');
  const shared = await list(carlo, 'shared');
  assert.ok(shared.some((d) => d.title === 'IT 201 lab 3 - group work'));
  const folders = (await carlo.get('/api/docs/folders')).folders.map((f) => f.name);
  for (const staffOnly of ['Memoranda and office orders', 'Finance office', 'Human Resources', 'Academic Council']) assert.ok(!folders.includes(staffOnly), staffOnly);
  assert.ok(folders.includes('Library resources'));
  assert.ok((await list(carlo, 'trash')).length >= 1);
  assert.ok((await carlo.get('/api/forms?module=fmis')).total >= 2, 'Finance forms for students');
  assert.ok((await carlo.get('/api/forms?module=tools')).total >= 1, 'Tools forms for students');
  // Every share between people who may share: staff with staff, a student with a classmate or a teacher.
  const D = env.db.data;
  const user = (id) => D.users.find((u) => u.id === id);
  for (const d of D.documents.filter((x) => x.demo)) {
    for (const g of (d.acl || []).filter((x) => x.type === 'user')) {
      const [from, to] = [user(d.ownerId), user(g.id)];
      assert.ok(to && to.role !== 'guardian' && to.role !== 'applicant', `${d.title}: shared with ${to?.role}`);
      if (to.role === 'student') assert.ok(from.role === 'teacher' || from.role === 'student', `${d.title}: a student gets it from ${from.role}`);
    }
  }
  // Parents and applicants: their forms and (parents) their conversations.
  const parent = await as('parent.demo');
  assert.ok((await parent.get('/api/forms?module=tools')).total >= 1);
  assert.ok((await parent.get('/api/me/chat')).threads.length >= 2);
  const applicant = await as('applicant.demo');
  assert.ok((await applicant.get('/api/forms?module=tools')).total >= 1, 'a public guide for applicants');
  // Document circulation: every state; System → Chat: something to decide.
  assert.equal(D.forms.filter((f) => f.status === 'awaiting').length, 6);
  assert.equal(D.forms.filter((f) => f.status === 'notused').length, 1);
  const chat = await admin.get('/api/system/chat');
  assert.equal(chat.open, 2);
  assert.deepEqual(chat.reports.map((r) => r.status).sort(), ['kept', 'open', 'open', 'removed']);
  const control = await admin.get('/api/docs/admin');
  assert.ok(control.held >= 1 && control.unreviewed >= 10 && control.refused.length >= 4 && control.integrity);

  // Refreshing the demo makes the same set again, not twice.
  const docs = D.documents.length;
  await admin.post('/api/admin/demo');
  assert.equal(env.db.data.documents.length, docs);
  assert.ok((await (await as('cashier.demo')).get('/api/docs/list?view=folder')).documents.length >= 2, 'the new accounts own the new files');

  await admin.del('/api/admin/demo');
  const after = env.db.data;
  assert.equal(after.documents.length, 0);
  assert.equal(after.docLinks.length, 0);
  assert.equal(after.docNotices.length, 0);
  assert.equal(after.docRefused.length, 0);
  assert.ok(!after.docIntegrity);
  assert.ok(after.docFolders.every((f) => f.kind === 'personal' && f.ownerId === after.users.find((u) => u.username === 'admin').id));
  assert.equal(after.chatThreads.length + after.chatMessages.length + after.chatReports.length, 0);
  assert.equal(after.forms.length, 60);
  assert.ok(after.forms.every((f) => f.status === 'awaiting' && !f.versions.length && !f.demoFill));
  env.api.documents.flushIndex();
  fs.rmSync(env.api.documents.dir, { recursive: true, force: true });
});

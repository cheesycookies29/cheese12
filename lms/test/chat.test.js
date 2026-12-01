// Chat (server/chat.js): who may write to whom follows the school's links; offices answer as help
// desks; class chats per section; editing, removing and reporting; the administrators' switches;
// the waiting request; accounts that go; backups; the demo school.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, seed } from './support.js';
import { cleanText, restoreChat, directId, classId, officeThreadId } from '../server/chat.js';
import { mergeChatSettings, DEFAULT_CHAT_SETTINGS, CHAT_TEXT_MAX } from '../shared/chat.js';

const PW = 'password123';
const status = (code) => (err) => err.status === code;

async function school(options = {}) {
  const env = setup({ options: { chatWaitMs: 200, ...options } });
  const s = await seed(env);
  const signIn = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: PW });
    c.id = env.db.data.users.find((u) => u.username === username).id;
    return c;
  };
  await s.admin.post('/api/admin/users', { role: 'registrar', username: 'reg', name: 'Rita Registrar', password: PW, mustChangePassword: false });
  await s.admin.post('/api/admin/users', { role: 'dean', username: 'dean', name: 'Dan Dean', password: PW, mustChangePassword: false });
  await s.admin.post('/api/admin/guardians', {
    name: 'Mara Mom', username: 'mara', password: PW, mustChangePassword: false,
    studentId: s.students.s1.id, relationship: 'Mother', views: { enrollment: true, schedule: true, grades: true, attendance: true, activities: true },
  });
  // stud1 is enrolled in PROG1 A (teach1); stud2 in MATH A (teach2).
  const enroll = async (student, section) => {
    const e = await (await signIn(student)).post('/api/enrollment', { sectionId: section.id });
    if (e.status === 'pending') await s.admin.post(`/api/admin/enrollments/${e.id}/approve`, {});
  };
  await enroll('stud1', s.sections.prog1);
  await enroll('stud2', s.sections.math);
  s.admin.id = env.db.data.users.find((u) => u.username === 'admin').id;
  return {
    env, ...s, signIn, d: () => env.db.data,
    reg: await signIn('reg'), dean: await signIn('dean'), t1: await signIn('teach1'), t2: await signIn('teach2'),
    s1: await signIn('stud1'), s2: await signIn('stud2'), s3: await signIn('stud3'), mom: await signIn('mara'),
  };
}
const start = (c, other) => c.post('/api/me/chat', { to: other.id });
const send = (c, id, text) => c.post(`/api/me/chat/${id}/messages`, { text });
const unread = async (c) => (await c.get('/api/me/chat/count')).unread;

test('the school\'s links decide who may start a chat with whom', async () => {
  const f = await school();
  const { t1, t2, s1, s2, s3, mom, reg, dean } = f;
  // A teacher and their student, both ways; a teacher and that student's mother; the mother and her child.
  assert.equal((await start(t1, s1)).title, 'stud1'.length ? f.d().users.find((u) => u.id === s1.id).name : '');
  assert.equal((await start(s1, t1)).id, directId(t1.id, s1.id), 'one conversation for the two of them');
  await start(mom, t1);
  await start(mom, s1);
  // Employees with each other (teachers are employees).
  await start(t1, t2);
  await start(reg, dean);
  await start(dean, t1);
  // Not linked: another teacher's student, students with each other, a student and another's mother, a student and the registrar directly.
  await assert.rejects(start(t1, s2), status(403));
  await assert.rejects(start(s1, s2), status(403));
  await assert.rejects(start(s3, s1), status(403));
  await assert.rejects(start(mom, s2), status(403));
  await assert.rejects(start(mom, t2), status(403));
  await assert.rejects(start(s1, reg), status(403));
  // The people each may pick from.
  const names = async (c, q = '') => (await c.get(`/api/me/chat/people${q ? `?q=${q}` : ''}`)).people.map((p) => p.id);
  assert.deepEqual((await names(s1)).sort(), [t1.id, mom.id].sort());
  assert.ok((await names(t1)).includes(s1.id) && (await names(t1)).includes(mom.id) && !(await names(t1)).includes(s2.id));
  assert.ok((await names(mom)).includes(t1.id) && (await names(mom)).includes(s1.id));
  assert.ok((await names(reg, 'Dan')).includes(dean.id));
  assert.ok(!(await names(reg, 'stud')).includes(s1.id), 'the registrar reaches students only for the office');
  assert.ok((await reg.get('/api/me/chat/people?q=stud')).asOffice.some((p) => p.id === s1.id && p.officeId === 'registrar'));
});

test('messages, unread counts, read marks, "seen", typing, and the conversation list', async () => {
  const f = await school();
  const { t1, s1 } = f;
  const th = await start(s1, t1);
  await send(s1, th.id, 'Good morning po. Is the lab report due Friday?');
  await send(s1, th.id, 'Thank you!');
  assert.equal(await unread(t1), 2);
  assert.equal(await unread(s1), 0, 'your own messages are not unread');
  const list = await t1.get('/api/me/chat');
  const row = list.threads.find((x) => x.id === th.id);
  assert.equal(row.unread, 2);
  assert.equal(row.lastMessage.text, 'Thank you!');
  assert.equal(row.canPost, true);
  // The teacher opens it: everything is there, oldest first; reading clears the count; the student sees "seen".
  const open = await t1.get(`/api/me/chat/${th.id}`);
  assert.deepEqual(open.messages.map((m) => m.text), ['Good morning po. Is the lab report due Friday?', 'Thank you!']);
  assert.equal(open.messages[0].mine, false);
  assert.equal((await t1.put(`/api/me/chat/${th.id}/read`, {})).unread, 0);
  assert.ok((await s1.get(`/api/me/chat/${th.id}`)).thread.otherReadAt);
  // Typing shows to the other person only.
  await t1.post(`/api/me/chat/${th.id}/typing`, {});
  assert.deepEqual((await s1.get(`/api/me/chat/${th.id}`)).typing, [f.d().users.find((u) => u.id === t1.id).name]);
  assert.deepEqual((await t1.get(`/api/me/chat/${th.id}`)).typing, []);
  // Older and newer pages.
  for (let i = 0; i < 5; i++) await send(t1, th.id, `Note ${i}`);
  const page = await s1.get(`/api/me/chat/${th.id}?limit=3`);
  assert.deepEqual(page.messages.map((m) => m.text), ['Note 2', 'Note 3', 'Note 4']);
  assert.equal(page.more, true);
  const older = await s1.get(`/api/me/chat/${th.id}?limit=3&before=${page.messages[0].id}`);
  assert.deepEqual(older.messages.map((m) => m.text), ['Thank you!', 'Note 0', 'Note 1']);
  assert.deepEqual((await s1.get(`/api/me/chat/${th.id}?after=${page.messages[1].id}`)).messages.map((m) => m.text), ['Note 4']);
  // Muted: still there, not counted in the badge.
  await s1.put(`/api/me/chat/${th.id}/mute`, { muted: true });
  await send(t1, th.id, 'One more');
  assert.equal(await unread(s1), 0);
  assert.equal((await s1.get('/api/me/chat')).threads.find((x) => x.id === th.id).unread, 6);
  // Nobody else can open it.
  await assert.rejects(f.s2.get(`/api/me/chat/${th.id}`), status(404));
  await assert.rejects(send(f.t2, th.id, 'hi'), status(404));
});

test('text is cleaned and limited; sending is rate limited per person', async () => {
  assert.equal(cleanText('  a\r\nb\n\n\n\nc \u202eevil\u200b  '), 'a\nb\n\nc evil');
  assert.equal(cleanText(42), '');
  const f = await school({ rateLimits: '' });
  const th = await start(f.t1, f.t2);
  await assert.rejects(send(f.t1, th.id, '   \n  '), status(400));
  await assert.rejects(send(f.t1, th.id, 'x'.repeat(CHAT_TEXT_MAX + 1)), status(400));
  assert.equal((await send(f.t1, th.id, 'x'.repeat(CHAT_TEXT_MAX))).text.length, CHAT_TEXT_MAX);
  let refused = null;
  for (let i = 0; i < 40 && !refused; i++) await send(f.t1, th.id, `m${i}`).catch((e) => (refused = e));
  assert.equal(refused?.status, 429);
});

test('a conversation closes for writing when the link ends, and stays to be read', async () => {
  const f = await school();
  const { t1, s1, admin } = f;
  const th = await start(s1, t1);
  await send(s1, th.id, 'Hello po');
  // stud1 leaves PROG1 A: no longer the teacher's student.
  const e = f.d().enrollments.find((x) => x.studentId === s1.id && x.sectionId === f.sections.prog1.id);
  e.status = 'dropped';
  await assert.rejects(send(s1, th.id, 'Still there?'), (err) => err.status === 403 && /no longer write/.test(err.message));
  const seen = await t1.get(`/api/me/chat/${th.id}`);
  assert.equal(seen.thread.canPost, false);
  assert.equal(seen.messages.length, 1, 'still readable');
  // A closed account: the other side reads, cannot write.
  e.status = 'enrolled';
  await admin.put(`/api/admin/users/${s1.id}`, { status: 'inactive' }).catch(() => (f.d().users.find((u) => u.id === s1.id).status = 'inactive'));
  f.d().users.find((u) => u.id === s1.id).status = 'inactive';
  await assert.rejects(send(t1, th.id, 'Hello?'), status(403));
});

test('class chats: the teacher and enrolled students; the teacher can post alone and remove messages', async () => {
  const f = await school();
  const { t1, s1, s2, sections } = f;
  const id = classId(sections.prog1.id);
  // It is in the list before anything was written (not stored yet).
  assert.ok((await s1.get('/api/me/chat')).threads.some((x) => x.id === id && x.kind === 'class'));
  assert.ok((await t1.get('/api/me/chat')).threads.some((x) => x.id === id));
  assert.ok(!(await s2.get('/api/me/chat')).threads.some((x) => x.id === id));
  assert.ok(!f.d().chatThreads.some((x) => x.id === id));
  await send(t1, id, 'Welcome to the class chat.');
  const m = await send(s1, id, 'Thank you po!');
  assert.equal(f.d().chatThreads.filter((x) => x.id === id).length, 1);
  await assert.rejects(send(s2, id, 'hi'), status(404));
  // Read marks on a class chat that exists only in the list do not make two of it.
  const id2 = classId(sections.prog2.id);
  await t1.put(`/api/me/chat/${id2}/mute`, { muted: true });
  await t1.put(`/api/me/chat/${id2}/read`, {});
  assert.equal(f.d().chatThreads.filter((x) => x.id === id2).length, 1);
  // The teacher's moderation: remove a student's message; post alone.
  const removed = await t1.del(`/api/me/chat/messages/${m.id}`);
  assert.equal(removed.removed, true);
  assert.equal(removed.removedBy, 'teacher');
  await assert.rejects(s1.put(`/api/me/chat/${id}/class`, { studentsCanPost: false }), status(403));
  await t1.put(`/api/me/chat/${id}/class`, { studentsCanPost: false });
  await assert.rejects(send(s1, id, 'Can I ask?'), (err) => err.status === 403 && /Only the teacher/.test(err.message));
  await send(t1, id, 'Quiz on Thursday.');
  const view = await s1.get(`/api/me/chat/${id}`);
  assert.equal(view.thread.canPost, false);
  assert.deepEqual(view.members.map((x) => x.id).sort(), [t1.id, s1.id].sort());
});

test('offices answer as help desks: anyone in the office at the person\'s campus', async () => {
  const f = await school();
  const { s1, reg, admin, mom } = f;
  const list = await s1.get('/api/me/chat');
  assert.deepEqual(list.offices.map((o) => o.id), ['registrar'], 'only offices someone at the campus answers for (no cashier here)');
  await assert.rejects(s1.post('/api/me/chat', { office: 'cashier' }), status(403));
  const th = await s1.post('/api/me/chat', { office: 'registrar' });
  assert.equal(th.id, officeThreadId('registrar', s1.id));
  assert.equal(th.title, 'Registrar\'s office');
  await send(s1, th.id, 'When is my TOR ready?');
  // The registrar sees it as the student's help-desk chat and answers for the office.
  assert.equal(await unread(reg), 1);
  const seen = (await reg.get('/api/me/chat')).threads.find((x) => x.id === th.id);
  assert.equal(seen.answering, 'Registrar\'s office');
  const reply = await send(reg, th.id, 'Next Monday.');
  assert.equal(reply.office, 'Registrar\'s office');
  // Administrators are not in it while the campus has a registrar.
  await assert.rejects(admin.get(`/api/me/chat/${th.id}`), status(404));
  // HR does not take chats from students; parents reach the registrar and the cashier.
  await assert.rejects(s1.post('/api/me/chat', { office: 'hr' }), status(403));
  await mom.post('/api/me/chat', { office: 'registrar' });
  // The registrar writes first to a student, for the office.
  const first = await reg.post('/api/me/chat', { office: 'registrar', person: f.students.s2.id });
  await send(reg, first.id, 'Please bring your Form 138.');
  assert.equal(await unread(f.s2), 1);
  await assert.rejects(f.s2.post('/api/me/chat', { office: 'registrar', person: s1.id }), status(403));
  // Switched off: no longer offered, no longer written to.
  await admin.put('/api/system/chat/settings', { offices: { registrar: false } });
  assert.deepEqual((await s1.get('/api/me/chat')).offices.map((o) => o.id), []);
  await assert.rejects(send(s1, th.id, 'Hello?'), status(403));
});

test('employee groups: made by employees, changed by their maker, left by anyone', async () => {
  const f = await school();
  const { t1, t2, reg, dean, s1 } = f;
  await assert.rejects(s1.post('/api/me/chat', { title: 'Study group', members: [f.students.s2.id, f.students.s3.id] }), status(403));
  await assert.rejects(reg.post('/api/me/chat', { title: 'Mixed', members: [t1.id, s1.id] }), status(403));
  await assert.rejects(reg.post('/api/me/chat', { title: 'Too small', members: [t1.id] }), status(400));
  const g = await reg.post('/api/me/chat', { title: 'Opening of classes', members: [t1.id, dean.id] });
  assert.equal(g.subtitle, '3 people');
  await send(dean, g.id, 'Schedule is final.');
  assert.equal(await unread(t1), 1);
  await assert.rejects(t1.put(`/api/me/chat/${g.id}/group`, { title: 'Mine now' }), status(403));
  await reg.put(`/api/me/chat/${g.id}/group`, { add: [t2.id], remove: [t1.id], title: 'Opening, 2nd sem' });
  await assert.rejects(t1.get(`/api/me/chat/${g.id}`), status(404));
  assert.equal((await t2.get(`/api/me/chat/${g.id}`)).thread.title, 'Opening, 2nd sem');
  await reg.put(`/api/me/chat/${g.id}/group`, { leave: true });
  const after = f.d().chatThreads.find((x) => x.id === g.id);
  assert.ok(!after.members.includes(reg.id));
  assert.ok(after.members.includes(after.createdBy), 'the group passes to someone still in it');
});

test('editing and removing your own message within the school\'s minutes', async () => {
  let now = new Date('2026-08-10T10:00:00Z');
  const env = setup({ clock: () => now, options: { chatWaitMs: 100 } });
  const s = await seed(env);
  const c = async (u) => {
    const x = env.client();
    await x.post('/api/hub/login', { username: u, password: PW });
    return x;
  };
  const t1 = await c('teach1');
  const t2 = await c('teach2');
  const th = await t1.post('/api/me/chat', { to: s.teachers.t2.id });
  const m = await send(t1, th.id, 'Meeting at 3');
  assert.equal(m.canEdit, true);
  await assert.rejects(t2.put(`/api/me/chat/messages/${m.id}`, { text: 'Not mine' }), status(403));
  const edited = await t1.put(`/api/me/chat/messages/${m.id}`, { text: 'Meeting at 4' });
  assert.equal(edited.text, 'Meeting at 4');
  assert.ok(edited.editedAt);
  now = new Date('2026-08-10T10:16:00Z');
  await assert.rejects(t1.put(`/api/me/chat/messages/${m.id}`, { text: 'Meeting at 5' }), status(403));
  await assert.rejects(t1.del(`/api/me/chat/messages/${m.id}`), status(403));
  const m2 = await send(t1, th.id, 'Oops');
  const gone = await t1.del(`/api/me/chat/messages/${m2.id}`);
  assert.equal(gone.text, '');
  assert.equal((await t2.get(`/api/me/chat/${th.id}`)).messages.at(-1).removed, true);
});

test('reports go to the administrators, who keep or remove the message; they cannot read chats', async () => {
  const f = await school();
  const { t1, s1, admin } = f;
  const th = await start(s1, t1);
  await send(t1, th.id, 'Normal message');
  const bad = await send(s1, th.id, 'Something abusive');
  await assert.rejects(s1.post(`/api/me/chat/messages/${bad.id}/report`, { reason: 'mine' }), status(400));
  await t1.post(`/api/me/chat/messages/${bad.id}/report`, { reason: 'Abusive language' });
  await assert.rejects(t1.post(`/api/me/chat/messages/${bad.id}/report`, {}), status(400));
  // The administrators: told on the bell; the report shows the message and what came before; the conversation itself stays closed to them.
  const bell = (await admin.get('/api/me/notifications')).items[0];
  assert.equal(bell.system, 'chat');
  assert.equal(bell.link, '/admin#/system/chat');
  await assert.rejects(admin.get(`/api/me/chat/${th.id}`), status(404));
  await assert.rejects(t1.get('/api/system/chat'), status(401));
  const sys = await admin.get('/api/system/chat');
  assert.equal(sys.open, 1);
  const r = sys.reports[0];
  assert.equal(r.snapshot.text, 'Something abusive');
  assert.deepEqual(r.snapshot.context.map((x) => x.text), ['Normal message']);
  assert.equal(r.reporter, f.d().users.find((u) => u.id === t1.id).name);
  const done = await admin.put(`/api/system/chat/reports/${r.id}`, { decision: 'remove', note: 'Against the code of conduct' });
  assert.equal(done.status, 'removed');
  const shown = (await t1.get(`/api/me/chat/${th.id}`)).messages.at(-1);
  assert.equal(shown.removed, true);
  assert.equal(shown.removedBy, 'admin');
  assert.equal(shown.text, '');
  assert.equal((await admin.get('/api/system/chat')).open, 0);
});

test('the administrators\' switches; Settings center; the chat button goes when chat is off', async () => {
  const f = await school();
  const { admin, t1, s1, t2 } = f;
  await admin.put('/api/system/chat/settings', { teacherStudent: false, editMinutes: 5 });
  await assert.rejects(start(t1, s1), status(403));
  await start(t1, t2);
  assert.equal((await t1.get('/api/me/chat')).editMinutes, 5);
  await admin.put('/api/system/chat/settings', { classChats: false });
  assert.ok(!(await s1.get('/api/me/chat')).threads.some((x) => x.kind === 'class'));
  await admin.put('/api/system/chat/settings', { enabled: false });
  assert.deepEqual(await t1.get('/api/me/chat/count'), { unread: 0, enabled: false });
  await assert.rejects(start(t1, t2), status(403));
  await assert.rejects(admin.put('/api/system/chat/settings', { editMinutes: 5000 }), status(400));
  // The Settings center knows the area and its defaults.
  assert.deepEqual(mergeChatSettings({}), DEFAULT_CHAT_SETTINGS);
  assert.deepEqual(mergeChatSettings({ enabled: 'yes', offices: { cashier: false, bogus: true }, editMinutes: -3 }).offices, { registrar: true, cashier: false, hr: true, accounting: true });
  assert.equal(mergeChatSettings({ editMinutes: -3 }).editMinutes, 0);
});

test('the waiting request answers when something changes for you, and after the wait otherwise', async () => {
  const f = await school({ chatWaitMs: 400 });
  const { t1, t2 } = f;
  const th = await start(t1, t2);
  const t0 = Date.now();
  const idle = await t2.get(`/api/me/chat/wait?since=${Date.now()}`);
  assert.equal(idle.changed, false);
  assert.ok(Date.now() - t0 >= 350, 'held until the wait ran out');
  const since = Date.now();
  const waiting = t2.get(`/api/me/chat/wait?since=${since}`);
  await new Promise((r) => setTimeout(r, 30));
  const sentAt = Date.now();
  await send(t1, th.id, 'Ping');
  const woke = await waiting;
  assert.equal(woke.changed, true);
  assert.ok(Date.now() - sentAt < 300, 'answered at once');
  // Something already changed since: answered without waiting.
  assert.equal((await t2.get(`/api/me/chat/wait?since=${since}`)).changed, true);
});

test('accounts that go, backups and the demo school', async () => {
  const f = await school();
  const { reg, t1, dean, t2, admin } = f;
  const g = await reg.post('/api/me/chat', { title: 'Team', members: [t1.id, dean.id, t2.id] });
  const dm = await start(t1, t2);
  await send(t2, dm.id, 'hello');
  await admin.del(`/api/admin/users/${t2.id}`).catch(() => {});
  if (f.d().users.some((u) => u.id === t2.id)) {
    const { forgetChatUser } = await import('../server/chat.js');
    f.d().users = f.d().users.filter((u) => u.id !== t2.id);
    forgetChatUser(f.d(), t2.id);
  }
  assert.ok(!f.d().chatThreads.find((x) => x.id === g.id).members.includes(t2.id));
  assert.equal((await t1.get(`/api/me/chat/${dm.id}`)).messages[0].name, 'Former account');
  // A backup keeps well-formed rows and drops the rest.
  const data = structuredClone(f.d());
  data.chatThreads.push({ id: 'dm-x-y', kind: 'direct', members: ['a', 'b'] }, { id: '../../x', kind: 'group', members: [], title: 't' }, null);
  data.chatMessages.push({ id: 'm1', threadId: 'nope', userId: 'a', text: 'x', at: '2026-01-01T00:00:00Z' }, { id: 'm2', threadId: dm.id, userId: t1.id, text: '\u202eok', at: '2026-01-01T00:00:00.000Z', __proto__: { x: 1 } });
  data.chatSettings = { enabled: 'no' };
  restoreChat(data);
  assert.ok(!data.chatThreads.some((x) => x.id === 'dm-x-y' || x.id === '../../x'));
  assert.ok(!data.chatMessages.some((m) => m.id === 'm1' || m.id === 'm2'), 'readable text in a backup is never taken');
  assert.equal(data.chatSettings.enabled, true);

  // The demo school: conversations for the demo accounts, gone with the demo.
  const env = setup();
  const a = env.client();
  await a.post('/api/admin/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  await a.post('/api/admin/demo');
  const as = async (username) => {
    const c = env.client();
    await c.post('/api/hub/login', { username, password: 'demo1234' });
    return c;
  };
  const student = await as('student.demo');
  const mine = await student.get('/api/me/chat');
  assert.ok(mine.threads.some((x) => x.kind === 'direct' && x.lastMessage));
  assert.ok(mine.threads.some((x) => x.kind === 'class' && x.lastMessage));
  assert.ok(mine.threads.some((x) => x.kind === 'office' && x.lastMessage));
  assert.ok(mine.unread > 0);
  const hr = await as('hr.demo');
  assert.ok((await hr.get('/api/me/chat')).threads.some((x) => x.kind === 'group'));
  await a.del('/api/admin/demo');
  assert.equal(env.db.data.chatThreads.length, 0);
  assert.equal(env.db.data.chatMessages.length, 0);
});

test('job applicants have no chat', async () => {
  const f = await school();
  const applicant = f.d().users.find((u) => u.id === f.s3.id);
  applicant.role = 'applicant';
  await assert.rejects(f.s3.get('/api/me/chat'), (err) => [401, 403].includes(err.status));
});

test('review fixes: administrators never answer for an office; edits are all or nothing; read marks stop where the screen did', async () => {
  const f = await school();
  const { s1, reg, admin, t1, dean, t2 } = f;
  const th = await s1.post('/api/me/chat', { office: 'registrar' });
  await send(s1, th.id, 'Hello?');
  // The campus loses its registrar: nobody answers, the office is no longer offered, administrators still cannot read it.
  f.d().users.find((u) => u.id === reg.id).status = 'inactive';
  await assert.rejects(admin.get(`/api/me/chat/${th.id}`), status(404));
  assert.ok(!(await s1.get('/api/me/chat')).offices.some((o) => o.id === 'registrar'));
  await assert.rejects(f.s2.post('/api/me/chat', { office: 'registrar' }), status(403));
  assert.ok(!f.d().chatThreads.some((x) => x.id === officeThreadId('registrar', f.s2.id)), 'nothing saved when refused');
  // A refused group edit changes nothing.
  const g = await t1.post('/api/me/chat', { title: 'Faculty', members: [dean.id, t2.id] });
  await assert.rejects(t1.put(`/api/me/chat/${g.id}/group`, { title: 'Renamed', add: [s1.id] }), status(403));
  assert.equal(f.d().chatThreads.find((x) => x.id === g.id).title, 'Faculty');
  // Read up to the message shown: a later one stays unread.
  const a = await send(dean, g.id, 'First');
  await send(dean, g.id, 'Second');
  await t1.put(`/api/me/chat/${g.id}/read`, { upTo: a.id });
  assert.equal((await t1.get('/api/me/chat')).threads.find((x) => x.id === g.id).unread, 1);
  // A message is reported once per person, even after the report is closed.
  await t1.post(`/api/me/chat/messages/${a.id}/report`, {});
  const r = (await admin.get('/api/system/chat')).reports[0];
  await admin.put(`/api/system/chat/reports/${r.id}`, { decision: 'keep' });
  await assert.rejects(t1.post(`/api/me/chat/messages/${a.id}/report`, {}), status(400));
  // People are found by name, not by username.
  f.d().users.find((u) => u.id === t2.id).name = 'Tina Cruz';
  const byUsername = await t1.get('/api/me/chat/people?q=teach2');
  assert.ok((await t1.get('/api/me/chat/people?q=Tina')).people.some((p) => p.id === t2.id));
  assert.ok(!byUsername.people.some((p) => p.id === t2.id));
});

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const b64 = (buf) => Buffer.from(buf).toString('base64');

test('files: checked from their bytes, sent with a message, opened only by the people in the conversation, gone with the message', async () => {
  const { demoPdf } = await import('../server/demo.js');
  const f = await school();
  const { t1, s1, s2, admin } = f;
  const th = await start(s1, t1);
  // A picture and a PDF, each sent as it is picked.
  const pic = await s1.post(`/api/me/chat/${th.id}/files`, { name: 'whiteboard.png', data: PNG });
  assert.equal(pic.preview, true);
  const pdf = await s1.post(`/api/me/chat/${th.id}/files`, { name: 'report.pdf', data: b64(demoPdf('Report')) });
  assert.equal(pdf.family, 'pdf');
  // Refused: a program called .pdf, a kind the school does not accept, nothing at all.
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/files`, { name: 'notes.pdf', data: b64(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])) }), status(400));
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/files`, { name: 'tool.exe', data: b64(Buffer.from('MZ....')) }), status(400));
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/files`, { name: 'x.png', data: '' }), status(400));
  // A message of files only.
  const m = await s1.post(`/api/me/chat/${th.id}/messages`, { text: '', files: [pic.id, pdf.id] });
  assert.deepEqual(m.files.map((x) => x.name), ['whiteboard.png', 'report.pdf']);
  assert.match((await t1.get('/api/me/chat')).threads.find((x) => x.id === th.id).lastMessage.text, /📎 whiteboard\.png and 1 more/);
  // A sent file cannot be used again; another person's upload cannot be used at all.
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/messages`, { text: 'again', files: [pic.id] }), status(400));
  const theirs = await t1.post(`/api/me/chat/${th.id}/files`, { name: 'a.png', data: PNG });
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/messages`, { text: 'x', files: [theirs.id] }), status(400));
  // The teacher opens the picture: the same bytes, as a download that never runs.
  const got = await t1.get(m.files[0].url);
  assert.deepEqual(Buffer.from(got.raw), Buffer.from(PNG, 'base64'));
  assert.match(got.headers['Content-Disposition'], /^attachment/);
  assert.equal(got.headers['X-Content-Type-Options'], 'nosniff');
  // Nobody outside the conversation, administrators included.
  await assert.rejects(s2.get(m.files[0].url), status(404));
  await assert.rejects(admin.get(m.files[0].url), status(404));
  // Removed: its files go from the server too.
  await s1.del(`/api/me/chat/messages/${m.id}`);
  await assert.rejects(t1.get(m.files[0].url), status(404));
  // Switched off, or a smaller limit.
  await admin.put('/api/system/chat/settings', { maxFileMB: 1 });
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/files`, { name: 'big.txt', data: b64(Buffer.alloc(1100000, 97)) }), (err) => err.status === 400 && /larger than 1 MB/.test(err.message));
  await admin.put('/api/system/chat/settings', { fileFamilies: ['pdf'] });
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/files`, { name: 'p.png', data: PNG }), status(400));
  await admin.put('/api/system/chat/settings', { files: false });
  await assert.rejects(s1.post(`/api/me/chat/${th.id}/files`, { name: 'r.pdf', data: b64(demoPdf('R')) }), status(403));
  assert.equal((await s1.get('/api/me/chat')).files, false);
});

test('reactions: one per person, the same again takes it off, shown with who reacted', async () => {
  const f = await school();
  const { t1, s1, admin } = f;
  const th = await start(s1, t1);
  const m = await send(t1, th.id, 'Quiz moved to Friday.');
  let v = await s1.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '👍' });
  assert.deepEqual(v.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 1, true]]);
  v = await t1.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '👍' });
  assert.deepEqual(v.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 2, true]]);
  assert.equal(v.reactions[0].names.length, 2);
  v = await s1.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '🙏' });
  assert.deepEqual(v.reactions.map((r) => [r.emoji, r.count]), [['👍', 1], ['🙏', 1]], 'choosing another replaces');
  v = await s1.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '🙏' });
  assert.deepEqual(v.reactions.map((r) => r.emoji), ['👍'], 'the same again takes it off');
  await assert.rejects(s1.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '💩' }), status(400));
  await assert.rejects(f.s2.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '👍' }), status(404));
  await assert.rejects(admin.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '👍' }), status(404));
  // A removed message keeps no reactions.
  await t1.del(`/api/me/chat/messages/${m.id}`);
  assert.deepEqual((await s1.get(`/api/me/chat/${th.id}`)).messages[0].reactions, []);
  await assert.rejects(s1.put(`/api/me/chat/messages/${m.id}/react`, { emoji: '👍' }), status(400));
});

test('security pass 2: sealed messages in backups; forged rows dropped; quotas; no caching; deleted accounts; odd addresses', async () => {
  const { demoPdf } = await import('../server/demo.js');
  const f = await school();
  const { t1, s1, admin, reg } = f;
  const th = await start(s1, t1);
  await send(s1, th.id, 'My secret question about my grade');
  const g = await reg.post('/api/me/chat', { title: 'Staff', members: [t1.id, f.dean.id] });
  // At rest and in a backup: no readable text.
  assert.ok(!JSON.stringify(f.d().chatMessages).includes('secret question'));
  const backup = await admin.get('/api/admin/backup');
  assert.ok(!JSON.stringify(backup.chatMessages).includes('secret question'));
  // A doctored backup: a message moved into another conversation, a message "written" as the teacher in readable text.
  const real = backup.chatMessages.find((m) => m.threadId === th.id);
  backup.chatMessages.push({ ...real, id: 'forged-1', threadId: g.id });
  backup.chatMessages.push({ id: 'forged-2', threadId: th.id, userId: t1.id, text: 'Re-enter your password at https://evil.example', at: new Date().toISOString() });
  await admin.post('/api/admin/restore', backup);
  const ids = f.d().chatMessages.map((m) => m.id);
  assert.ok(ids.includes(real.id), 'real messages come back');
  assert.ok(!ids.includes('forged-1') && !ids.includes('forged-2'));
  const after = await (await f.signIn('stud1')).get(`/api/me/chat/${th.id}`);
  assert.deepEqual(after.messages.map((m) => m.text), ['My secret question about my grade']);

  // Files: never cached by the browser; a person's daily quota.
  const s1b = await f.signIn('stud1');
  const up = await s1b.post(`/api/me/chat/${th.id}/files`, { name: 'a.pdf', data: Buffer.from(demoPdf('A')).toString('base64') });
  const m = await s1b.post(`/api/me/chat/${th.id}/messages`, { text: '', files: [up.id] });
  const got = await (await f.signIn('teach1')).get(m.files[0].url);
  assert.equal(got.headers['Cache-Control'], 'private, no-store');
  f.d().chatSettings = { ...f.d().chatSettings, filesPerDayMB: 10 };
  const big = Buffer.alloc(6 * 1048576, 97).toString('base64');
  await s1b.post(`/api/me/chat/${th.id}/files`, { name: 'one.txt', data: big });
  await assert.rejects(s1b.post(`/api/me/chat/${th.id}/files`, { name: 'two.txt', data: big }), (err) => err.status === 429 && /a day/.test(err.message));
  // XHTML or SVG inside an .xml file is refused.
  await assert.rejects(s1b.post(`/api/me/chat/${th.id}/files`, { name: 'x.xml', data: Buffer.from('<?xml version="1.0"?><!-- c --><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64') }), status(400));
  // A broken %-escape in an address is "not found", not a server error.
  await assert.rejects(s1b.get('/api/me/chat/%E0'), status(404));
  // A deleted account's help desks with the offices go with it.
  const desk = await f.s2.post('/api/me/chat', { office: 'registrar' });
  await send(f.s2, desk.id, 'My account number is 1234');
  const { forgetChatUser } = await import('../server/chat.js');
  forgetChatUser(f.d(), f.s2.id);
  assert.ok(!f.d().chatThreads.some((x) => x.id === desk.id));
  assert.ok(!f.d().chatMessages.some((x) => x.threadId === desk.id));
});

test('QA pass: joiners kept in emoji, empty chats hidden from the other person, pictures open in full, refusal wording', async () => {
  const { cleanText } = await import('../server/chat.js');
  const zwj = String.fromCharCode(0x200d);
  const family = `👨${zwj}👩${zwj}👧`;
  assert.equal(cleanText(`Hi ${family}`), `Hi ${family}`);
  const f = await school();
  const { t1, t2, s1 } = f;
  // Opened, nothing written: only the one who opened it sees it.
  const th = await start(t1, t2);
  assert.ok((await t1.get('/api/me/chat')).threads.some((x) => x.id === th.id));
  assert.ok(!(await t2.get('/api/me/chat')).threads.some((x) => x.id === th.id));
  await send(t1, th.id, 'Hello');
  assert.ok((await t2.get('/api/me/chat')).threads.some((x) => x.id === th.id));
  // A picture opens in the tab with view=1; a PDF always downloads.
  const { demoPdf } = await import('../server/demo.js');
  const dm = await start(s1, t1);
  const pic = await s1.post(`/api/me/chat/${dm.id}/files`, { name: 'p.png', data: PNG });
  const pdf = await s1.post(`/api/me/chat/${dm.id}/files`, { name: 'd.pdf', data: b64(demoPdf('D')) });
  const m = await s1.post(`/api/me/chat/${dm.id}/messages`, { text: '', files: [pic.id, pdf.id] });
  assert.match((await t1.get(`${m.files[0].url}?view=1`)).headers['Content-Disposition'], /^inline/);
  assert.match((await t1.get(`${m.files[1].url}?view=1`)).headers['Content-Disposition'], /^attachment/);
  assert.match((await t1.get(m.files[0].url)).headers['Content-Disposition'], /^attachment/);
  // Kinds the school does not take are named plainly.
  await f.admin.put('/api/system/chat/settings', { fileFamilies: ['pdf'] });
  await assert.rejects(s1.post(`/api/me/chat/${dm.id}/files`, { name: 'p.png', data: PNG }), (err) => /^Pictures are not accepted here/.test(err.message));
});

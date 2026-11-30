// Chat (server/chat.js, 0.77, ported from ATLAS's lms/test/chat.test.js): who may write to whom
// follows CORE's links (everyone with an account, project members, offices), each switch, project
// chats following the member list, offices as help desks, administrators who cannot read, reports,
// the edit window, reactions, files (kinds, sizes, encryption at rest, download headers, removal),
// limits, the waiting request, accounts that go, backups and the demo, and Event staff kept out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { openDb } from '../server/db.js';
import { createApi } from '../server/api.js';
import { pagePolicy } from '../server/security.js';
import { cleanText, restoreChat, directId, projectThreadId, officeThreadId } from '../server/chat.js';
import { mergeChatSettings, DEFAULT_CHAT_SETTINGS, CHAT_TEXT_MAX, NO_CHAT_ROLES } from '../shared/chat.js';
import { docToPdf } from '../server/pdf/layout.js';

const PW = 'Chat-Check-2026';
const ROOT = path.resolve('.');
const status = (code) => (err) => err.status === code;
const pdfOf = (title) => docToPdf({ title, blocks: [{ type: 'paragraph', runs: [{ text: title }] }] }, { size: 'a4' }).pdf;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const b64 = (buf) => Buffer.from(buf).toString('base64');

// A company: an administrator, HR (manager and staff), payroll, IT, a helpdesk agent, sales, a project
// manager, two employees and an event staff member; a project of Pia's with Juan and Ivan on it.
async function company({ rateLimits = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-chat-'));
  const db = openDb(path.join(dir, 'db.json'));
  const handle = createApi(db, { rateLimits });
  const client = () => {
    let cookie = '';
    const call = async (method, url, body = {}) => {
      const res = await handle({ method, headers: { cookie }, socket: { remoteAddress: '10.0.0.9' } }, new URL(url, 'http://localhost'), body);
      if (res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'].split(';')[0];
      return Buffer.isBuffer(res.data) ? { raw: res.data, headers: res.headers } : res.data;
    };
    return call;
  };
  const admin = client();
  await admin('POST', '/api/auth/setup', { name: 'Ada Admin', username: 'admin', password: PW });
  admin.id = db.data.users[0].id;
  const emp = async (no, firstName, lastName) => admin('POST', '/api/employees', { employeeNo: no, firstName, lastName, hireDate: '2024-01-01', payType: 'monthly', rate: 30000, email: `${firstName.toLowerCase()}@company.com` });
  const juanRec = await emp('E-1', 'Juan', 'Cruz');
  const anaRec = await emp('E-2', 'Ana', 'Reyes');
  const as = { admin };
  const account = async (username, role, name, employeeId = null) => {
    const u = await admin('POST', '/api/users', { name, username, role, employeeId, password: PW, mustChangePassword: false });
    const c = client();
    await c('POST', '/api/auth/login', { username, password: PW });
    c.id = u.id;
    as[username] = c;
    return c;
  };
  await account('hana', 'hr', 'Hana Santos');
  await account('hugo', 'hrstaff', 'Hugo Lim');
  await account('paolo', 'payroll', 'Paolo Pay');
  await account('ivan', 'it', 'Ivan Tech');
  await account('sid', 'support', 'Sid Desk');
  await account('sara', 'sales', 'Sara Sales');
  await account('pia', 'pm', 'Pia Manager');
  await account('juan', 'employee', 'Juan Cruz', juanRec.id);
  await account('ana', 'employee', 'Ana Reyes', anaRec.id);
  await account('lead', 'eventstaff', 'Lea Event');
  const project = await as.pia('POST', '/api/pm/projects', { name: 'LMS rollout', type: 'Client', startDate: '2026-11-02', members: [{ userId: as.juan.id, role: 'member' }, { userId: as.ivan.id, role: 'member' }] });
  return { db, dir, handle, client, as, ...as, project, d: () => db.data };
}
const start = (c, other) => c('POST', '/api/me/chat', { to: other.id });
const send = (c, id, text) => c('POST', `/api/me/chat/${id}/messages`, { text });
const unread = async (c) => (await c('GET', '/api/me/chat/count')).unread;
const people = async (c, q = '') => (await c('GET', `/api/me/chat/people${q ? `?q=${encodeURIComponent(q)}` : ''}`)).people.map((p) => p.id);

test('everyone with an account writes to anyone else, one to one; Event staff are not in chat at all', async () => {
  const f = await company();
  const { juan, ana, hana, sara, admin, lead } = f;
  const th = await start(juan, ana);
  assert.equal(th.id, directId(juan.id, ana.id));
  assert.equal(th.title, 'Ana Reyes');
  assert.equal((await start(ana, juan)).id, th.id, 'one conversation for the two of them');
  await start(sara, hana);
  await start(admin, juan);
  await assert.rejects(start(juan, juan), status(403));
  // Event staff: no chat, refused everywhere, in nobody's list, and the count is simply off.
  assert.ok(NO_CHAT_ROLES.includes('eventstaff'));
  await assert.rejects(lead('GET', '/api/me/chat'), status(403));
  await assert.rejects(lead('GET', '/api/me/chat/people?q=an'), status(403), 'no company directory for Event staff');
  await assert.rejects(lead('POST', '/api/me/chat', { to: juan.id }), status(403));
  await assert.rejects(lead('GET', '/api/me/chat/wait?since=0'), status(403));
  assert.deepEqual(await lead('GET', '/api/me/chat/count'), { unread: 0, enabled: false });
  await assert.rejects(start(juan, lead), status(403));
  assert.ok(!(await people(juan)).includes(lead.id) && !(await people(juan, 'Lea')).includes(lead.id));
  await assert.rejects(juan('POST', '/api/me/chat', { title: 'With events', members: [ana.id, lead.id] }), status(403));
  // A disabled account: the conversation stays to read, closed for writing.
  await send(juan, th.id, 'Hello Ana');
  f.d().users.find((u) => u.id === ana.id).active = false;
  await assert.rejects(send(juan, th.id, 'Still there?'), status(403));
  assert.equal((await juan('GET', `/api/me/chat/${th.id}`)).thread.canPost, false);
  assert.equal((await juan('GET', `/api/me/chat/${th.id}`)).messages.length, 1);
  assert.ok(!(await people(juan, 'Ana')).includes(ana.id));
});

test('messages, unread counts, read marks, "seen", typing, paging and mute', async () => {
  const { juan, ana, sara } = await company();
  const th = await start(juan, ana);
  await send(juan, th.id, 'Good morning. Is the report due Friday?');
  await send(juan, th.id, 'Thank you!');
  assert.equal(await unread(ana), 2);
  assert.equal(await unread(juan), 0, 'your own messages are not unread');
  const row = (await ana('GET', '/api/me/chat')).threads.find((x) => x.id === th.id);
  assert.equal(row.unread, 2);
  assert.equal(row.lastMessage.text, 'Thank you!');
  const open = await ana('GET', `/api/me/chat/${th.id}`);
  assert.deepEqual(open.messages.map((m) => m.text), ['Good morning. Is the report due Friday?', 'Thank you!']);
  assert.equal((await ana('PUT', `/api/me/chat/${th.id}/read`, {})).unread, 0);
  assert.ok((await juan('GET', `/api/me/chat/${th.id}`)).thread.otherReadAt, 'Seen');
  await ana('POST', `/api/me/chat/${th.id}/typing`, {});
  assert.deepEqual((await juan('GET', `/api/me/chat/${th.id}`)).typing, ['Ana Reyes']);
  assert.deepEqual((await ana('GET', `/api/me/chat/${th.id}`)).typing, []);
  for (let i = 0; i < 5; i++) await send(ana, th.id, `Note ${i}`);
  const page = await juan('GET', `/api/me/chat/${th.id}?limit=3`);
  assert.deepEqual(page.messages.map((m) => m.text), ['Note 2', 'Note 3', 'Note 4']);
  assert.equal(page.more, true);
  const older = await juan('GET', `/api/me/chat/${th.id}?limit=3&before=${page.messages[0].id}`);
  assert.deepEqual(older.messages.map((m) => m.text), ['Thank you!', 'Note 0', 'Note 1']);
  await juan('PUT', `/api/me/chat/${th.id}/mute`, { muted: true });
  await send(ana, th.id, 'One more');
  assert.equal(await unread(juan), 0, 'muted: not on the button');
  assert.equal((await juan('GET', '/api/me/chat')).threads.find((x) => x.id === th.id).unread, 6);
  // Nobody else can open it.
  await assert.rejects(sara('GET', `/api/me/chat/${th.id}`), status(404));
  await assert.rejects(send(sara, th.id, 'hi'), status(404));
});

test('text is cleaned and limited; sending, searching and reporting are rate limited per person', async () => {
  assert.equal(cleanText('  a\r\nb\n\n\n\nc ‮evil​  '), 'a\nb\n\nc evil');
  assert.equal(cleanText(42), '');
  const f = await company({ rateLimits: true });
  const th = await start(f.juan, f.ana);
  await assert.rejects(send(f.juan, th.id, '   \n  '), status(400));
  await assert.rejects(send(f.juan, th.id, 'x'.repeat(CHAT_TEXT_MAX + 1)), status(400));
  assert.equal((await send(f.juan, th.id, 'x'.repeat(CHAT_TEXT_MAX))).text.length, CHAT_TEXT_MAX);
  let refused = null;
  for (let i = 0; i < 40 && !refused; i++) await send(f.juan, th.id, `m${i}`).catch((e) => (refused = e));
  assert.equal(refused?.status, 429);
  let searches = null;
  for (let i = 0; i < 130 && !searches; i++) await f.ana('GET', '/api/me/chat/people?q=ju').catch((e) => (searches = e));
  assert.equal(searches?.status, 429);
  const list = (await f.hana('GET', `/api/me/chat/${th.id}`).catch(() => null));
  assert.equal(list, null, 'HR is not in their chat');
  const th2 = await start(f.paolo, f.ana);
  const ids = [];
  for (let i = 0; i < 11; i++) ids.push((await send(f.ana, th2.id, `r${i}`)).id);
  let reports = null;
  for (const id of ids.filter(Boolean)) await f.paolo('POST', `/api/me/chat/messages/${id}/report`, {}).catch((e) => (reports = e));
  assert.equal(reports?.status, 429);
});

test('groups: made by anyone with chat, changed by their maker, left by anyone, all or nothing', async () => {
  const { juan, ana, hana, sara, pia, lead } = await company();
  await assert.rejects(juan('POST', '/api/me/chat', { title: 'Too small', members: [ana.id] }), status(400));
  await assert.rejects(juan('POST', '/api/me/chat', { title: '', members: [ana.id, hana.id] }), status(400));
  const g = await juan('POST', '/api/me/chat', { title: 'Team lunch', members: [ana.id, hana.id] });
  assert.equal(g.subtitle, '3 people');
  await send(hana, g.id, 'Friday at noon?');
  assert.equal(await unread(ana), 1);
  await assert.rejects(ana('PUT', `/api/me/chat/${g.id}/group`, { title: 'Mine now' }), status(403));
  // A refused change changes nothing.
  await assert.rejects(juan('PUT', `/api/me/chat/${g.id}/group`, { title: 'Renamed', add: [lead.id] }), status(403));
  assert.equal((await juan('GET', `/api/me/chat/${g.id}`)).thread.title, 'Team lunch');
  await juan('PUT', `/api/me/chat/${g.id}/group`, { add: [sara.id], remove: [ana.id], title: 'Team lunch, Friday' });
  await assert.rejects(ana('GET', `/api/me/chat/${g.id}`), status(404));
  assert.equal((await sara('GET', `/api/me/chat/${g.id}`)).thread.title, 'Team lunch, Friday');
  await assert.rejects(pia('GET', `/api/me/chat/${g.id}`), status(404));
  await juan('PUT', `/api/me/chat/${g.id}/group`, { leave: true });
  await assert.rejects(juan('GET', `/api/me/chat/${g.id}`), status(404));
  const view = await hana('GET', `/api/me/chat/${g.id}`);
  assert.deepEqual(view.members.map((m) => m.name).sort(), ['Hana Santos', 'Sara Sales']);
});

test('project chats follow the member list; the project\'s managers post alone and remove messages', async () => {
  const f = await company();
  const { pia, juan, ivan, ana, admin, project } = f;
  const id = projectThreadId(project.id);
  // In the list of everyone on the project before anything was written (not stored yet).
  for (const c of [pia, juan, ivan]) assert.ok((await c('GET', '/api/me/chat')).threads.some((x) => x.id === id && x.kind === 'project'));
  assert.ok(!(await ana('GET', '/api/me/chat')).threads.some((x) => x.id === id));
  assert.ok(!(await admin('GET', '/api/me/chat')).threads.some((x) => x.id === id), 'administrators are not in it by their power');
  await assert.rejects(admin('GET', `/api/me/chat/${id}`), status(404));
  assert.ok(!f.d().chatThreads.some((x) => x.id === id));
  await send(pia, id, 'Welcome to the project chat.');
  const m = await send(juan, id, 'Thanks!');
  assert.equal(f.d().chatThreads.filter((x) => x.id === id).length, 1);
  await assert.rejects(send(ana, id, 'hi'), status(404));
  // Ana joins the project: she is in the chat, with its history; Ivan leaves: he is out.
  await pia('PUT', `/api/pm/projects/${project.id}/members`, { members: [{ userId: pia.id, role: 'manager' }, { userId: juan.id, role: 'member' }, { userId: ana.id, role: 'viewer' }] });
  assert.equal((await ana('GET', `/api/me/chat/${id}`)).messages.length, 2);
  assert.equal(await unread(ana), 2);
  await assert.rejects(ivan('GET', `/api/me/chat/${id}`), status(404));
  // Moderation: a manager removes a member's message and posts alone; members cannot.
  assert.equal((await juan('GET', `/api/me/chat/${id}`)).messages[0].canRemove, false);
  const removed = await pia('DELETE', `/api/me/chat/messages/${m.id}`);
  assert.equal(removed.removedBy, 'manager');
  await assert.rejects(juan('PUT', `/api/me/chat/${id}/project`, { membersCanPost: false }), status(403));
  await pia('PUT', `/api/me/chat/${id}/project`, { membersCanPost: false });
  await assert.rejects(send(juan, id, 'Can I ask?'), (err) => err.status === 403 && /managers/.test(err.message));
  await send(pia, id, 'Demo on Thursday.');
  const view = await juan('GET', `/api/me/chat/${id}`);
  assert.equal(view.thread.canPost, false);
  assert.deepEqual(view.members.map((x) => x.id).sort(), [pia.id, juan.id, ana.id].sort());
  // The project closes: the chat is kept to read. Switched off: no new project chats in the lists.
  await pia('PUT', `/api/me/chat/${id}/project`, { membersCanPost: true });
  const p = f.d().pmProjects.find((x) => x.id === project.id);
  p.status = 'completed';
  await assert.rejects(send(juan, id, 'After the end'), (err) => err.status === 403 && /completed/.test(err.message));
  p.status = 'active';
  await admin('PUT', '/api/admin/chat/settings', { projectChats: false });
  await assert.rejects(send(pia, id, 'Off?'), status(403));
  const other = await pia('POST', '/api/pm/projects', { name: 'Second project', type: 'Internal', startDate: '2026-11-02', members: [{ userId: juan.id, role: 'member' }] });
  assert.ok(!(await juan('GET', '/api/me/chat')).threads.some((x) => x.id === projectThreadId(other.id)));
  assert.ok((await juan('GET', '/api/me/chat')).threads.some((x) => x.id === id), 'one with messages stays to read');
});

test('offices answer as help desks: HR, Payroll and the IT Service Desk; never administrators', async () => {
  const f = await company();
  const { juan, ana, hana, hugo, paolo, ivan, sid, admin } = f;
  const list = await juan('GET', '/api/me/chat');
  assert.deepEqual(list.offices.map((o) => o.id), ['hr', 'payroll', 'it']);
  assert.deepEqual((await admin('GET', '/api/me/chat')).offices, [], 'administrators do not write to offices');
  const th = await juan('POST', '/api/me/chat', { office: 'hr' });
  assert.equal(th.id, officeThreadId('hr', juan.id));
  assert.equal(th.title, 'HR office');
  await send(juan, th.id, 'I need a certificate of employment.');
  // HR Manager and HR Staff both see it and answer for the office; payroll and IT do not.
  assert.equal(await unread(hana), 1);
  assert.equal(await unread(hugo), 1);
  assert.equal((await hana('GET', '/api/me/chat')).threads.find((x) => x.id === th.id).answering, 'HR office');
  const reply = await send(hugo, th.id, 'Two working days.');
  assert.equal(reply.office, 'HR office');
  await assert.rejects(paolo('GET', `/api/me/chat/${th.id}`), status(404));
  await assert.rejects(admin('GET', `/api/me/chat/${th.id}`), status(404), 'administrators never read an office');
  // The IT Service Desk: whoever works tickets (IT and helpdesk agents).
  const it = await ana('POST', '/api/me/chat', { office: 'it' });
  await send(ana, it.id, 'Is the VPN down?');
  assert.equal(await unread(ivan), 1);
  assert.equal(await unread(sid), 1);
  // Office staff write first, for the office, to someone; nobody else can.
  assert.ok((await paolo('GET', '/api/me/chat/people?q=Ana')).asOffice.some((p) => p.id === ana.id && p.officeId === 'payroll'));
  const first = await paolo('POST', '/api/me/chat', { office: 'payroll', person: ana.id });
  await send(paolo, first.id, 'Please check your bank details.');
  assert.equal(await unread(ana), 1);
  await assert.rejects(ana('POST', '/api/me/chat', { office: 'payroll', person: juan.id }), status(403));
  // Nobody works there any more: not offered, nothing saved when asked. Switched off: closed.
  f.d().users.find((u) => u.id === paolo.id).active = false;
  assert.ok(!(await juan('GET', '/api/me/chat')).offices.some((o) => o.id === 'payroll'));
  await assert.rejects(juan('POST', '/api/me/chat', { office: 'payroll' }), status(403));
  assert.ok(!f.d().chatThreads.some((x) => x.id === officeThreadId('payroll', juan.id)), 'nothing saved when refused');
  await admin('PUT', '/api/admin/chat/settings', { offices: { hr: false } });
  assert.ok(!(await juan('GET', '/api/me/chat')).offices.some((o) => o.id === 'hr'));
  await assert.rejects(send(juan, th.id, 'Hello?'), status(403));
});

test('editing and removing your own message within the administrator\'s minutes', async () => {
  const f = await company();
  const { juan, ana, admin } = f;
  const th = await start(juan, ana);
  const m = await send(juan, th.id, 'Meeting at 3');
  assert.equal(m.canEdit, true);
  await assert.rejects(ana('PUT', `/api/me/chat/messages/${m.id}`, { text: 'Not mine' }), status(403));
  await assert.rejects(ana('DELETE', `/api/me/chat/messages/${m.id}`), status(403));
  const edited = await juan('PUT', `/api/me/chat/messages/${m.id}`, { text: 'Meeting at 4' });
  assert.equal(edited.text, 'Meeting at 4');
  assert.ok(edited.editedAt);
  // Older than the window: neither changed nor removed.
  f.d().chatMessages.find((x) => x.id === m.id).at = new Date(Date.now() - 16 * 60000).toISOString();
  await assert.rejects(juan('PUT', `/api/me/chat/messages/${m.id}`, { text: 'Meeting at 5' }), status(403));
  await assert.rejects(juan('DELETE', `/api/me/chat/messages/${m.id}`), status(403));
  await admin('PUT', '/api/admin/chat/settings', { editMinutes: 30 });
  assert.equal((await juan('PUT', `/api/me/chat/messages/${m.id}`, { text: 'Meeting at 5' })).text, 'Meeting at 5');
  await admin('PUT', '/api/admin/chat/settings', { editMinutes: 0 });
  const m2 = await send(juan, th.id, 'Oops');
  assert.equal(m2.canEdit, false);
  await admin('PUT', '/api/admin/chat/settings', { editMinutes: 15 });
  const m3 = await send(juan, th.id, 'Oops again');
  const gone = await juan('DELETE', `/api/me/chat/messages/${m3.id}`);
  assert.equal(gone.text, '');
  assert.equal((await ana('GET', `/api/me/chat/${th.id}`)).messages.at(-1).removed, true);
});

test('reports go to the administrators, who keep or remove the message; they cannot read chats; audited without the text', async () => {
  const f = await company();
  const { juan, ana, admin, hana } = f;
  const th = await start(juan, ana);
  await send(ana, th.id, 'Normal message');
  const bad = await send(juan, th.id, 'Something abusive');
  await assert.rejects(juan('POST', `/api/me/chat/messages/${bad.id}/report`, { reason: 'mine' }), status(400));
  await ana('POST', `/api/me/chat/messages/${bad.id}/report`, { reason: 'Abusive language' });
  await assert.rejects(ana('POST', `/api/me/chat/messages/${bad.id}/report`, {}), status(400), 'once per person');
  const bell = (await admin('GET', '/api/notifications')).items[0];
  assert.equal(bell.module, 'system');
  assert.equal(bell.link, '#/admin/chat');
  await assert.rejects(admin('GET', `/api/me/chat/${th.id}`), status(404));
  await assert.rejects(hana('GET', '/api/admin/chat'), status(403));
  const sys = await admin('GET', '/api/admin/chat');
  assert.equal(sys.open, 1);
  const r = sys.reports[0];
  assert.equal(r.snapshot.text, 'Something abusive');
  assert.deepEqual(r.snapshot.context.map((x) => x.text), ['Normal message']);
  assert.equal(r.reporter, 'Ana Reyes');
  const done = await admin('PUT', `/api/admin/chat/reports/${r.id}`, { decision: 'remove', note: 'Against the code of conduct' });
  assert.equal(done.status, 'removed');
  const shown = (await juan('GET', `/api/me/chat/${th.id}`)).messages.at(-1);
  assert.equal(shown.removed, true);
  assert.equal(shown.removedBy, 'admin');
  assert.equal(shown.text, '');
  assert.equal((await admin('GET', '/api/admin/chat')).open, 0);
  // The audit log: the decision and the settings, never a message's text; people's chatting is not there.
  const text = JSON.stringify((await admin('GET', '/api/audit?limit=2000')).entries);
  assert.match(text, /chat\.report-remove/);
  assert.doesNotMatch(text, /Something abusive|Normal message/);
  assert.doesNotMatch(text, /\/api\/me\/chat/, 'sending and reading are not entries');
});

test('the administrators\' switches; the Settings center; chat off hides the button', async () => {
  const f = await company();
  const { admin, juan, ana, hana } = f;
  await admin('PUT', '/api/admin/chat/settings', { staff: false, editMinutes: 5 });
  await assert.rejects(start(juan, ana), status(403));
  assert.deepEqual(await people(juan, 'Ana'), []);
  assert.equal((await juan('GET', '/api/me/chat')).editMinutes, 5);
  await admin('PUT', '/api/admin/chat/settings', { staff: true, staffGroups: false });
  await assert.rejects(juan('POST', '/api/me/chat', { title: 'G', members: [ana.id, hana.id] }), status(403));
  await admin('PUT', '/api/admin/chat/settings', { enabled: false });
  assert.deepEqual(await juan('GET', '/api/me/chat/count'), { unread: 0, enabled: false });
  await assert.rejects(start(juan, ana), status(403));
  await assert.rejects(admin('PUT', '/api/admin/chat/settings', { editMinutes: 5000 }), status(400));
  await assert.rejects(admin('PUT', '/api/admin/chat/settings', { fileFamilies: ['exe'] }), status(400));
  await assert.rejects(admin('PUT', '/api/admin/chat/settings', { offices: { bogus: true } }), status(400));
  await assert.rejects(hana('PUT', '/api/admin/chat/settings', { enabled: true }), status(403));
  // The Settings center knows the area, its defaults, and restores them through the screen's route.
  const center = await admin('GET', '/api/admin/config');
  assert.ok(center.areas.some((a) => a.id === 'chat' && a.resettable));
  await admin('POST', '/api/admin/config/reset', { area: 'chat' });
  assert.equal(f.d().chatSettings.enabled, true);
  const hist = await admin('GET', '/api/admin/config/history');
  assert.ok(JSON.stringify(hist).includes('Chat'));
  assert.deepEqual(mergeChatSettings({}), DEFAULT_CHAT_SETTINGS);
  assert.deepEqual(mergeChatSettings({ enabled: 'yes', offices: { payroll: false, bogus: true }, editMinutes: -3 }).offices, { hr: true, payroll: false, it: true });
  assert.equal(mergeChatSettings({ editMinutes: -3 }).editMinutes, 0);
});

test('the waiting request answers when something changes for you, at most a few per person, and does not keep a session alive', async () => {
  const f = await company();
  const { juan, ana } = f;
  const th = await start(juan, ana);
  const since = Date.now();
  const waiting = ana('GET', `/api/me/chat/wait?since=${since}`);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(f.handle.chat.waiting(), 1);
  const sentAt = Date.now();
  await send(juan, th.id, 'Ping');
  const woke = await waiting;
  assert.equal(woke.changed, true);
  assert.ok(Date.now() - sentAt < 500, 'answered at once');
  assert.equal(f.handle.chat.waiting(), 0);
  assert.equal((await ana('GET', `/api/me/chat/wait?since=${since}`)).changed, true, 'already changed: no wait');
  // The count and the wait are not activity: the server is told not to touch the session.
  const src = fs.readFileSync(path.join(ROOT, 'server', 'api.js'), 'utf8');
  assert.match(src, /UNATTENDED = new Set\(\['\/api\/notifications\/count', '\/api\/me\/chat\/count', '\/api\/me\/chat\/wait'\]\)/);
  assert.match(src, /touch: !\(req\.method === 'GET' && UNATTENDED\.has\(url\.pathname\)\)/);
});

test('files: checked from their bytes, encrypted at rest, sent as downloads, only to the conversation, gone with the message', async () => {
  const f = await company();
  const { juan, ana, sara, admin } = f;
  const th = await start(juan, ana);
  const pic = await juan('POST', `/api/me/chat/${th.id}/files`, { name: 'whiteboard.png', data: PNG });
  assert.equal(pic.preview, true);
  const pdf = await juan('POST', `/api/me/chat/${th.id}/files`, { name: 'report.pdf', data: b64(pdfOf('Report')) });
  assert.equal(pdf.family, 'pdf');
  // Refused: a program called .pdf, a program by name, a web page, nothing at all, not base64.
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'notes.pdf', data: b64(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])) }), status(400));
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'tool.exe', data: b64(Buffer.from('MZ....')) }), status(400));
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'page.txt', data: b64(Buffer.from('<html><script>alert(1)</script></html>')) }), status(400));
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'x.png', data: '' }), status(400));
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'x.png', data: '!!!' }), status(400));
  await assert.rejects(sara('POST', `/api/me/chat/${th.id}/files`, { name: 'a.png', data: PNG }), status(404), 'only into your own conversations');
  const m = await juan('POST', `/api/me/chat/${th.id}/messages`, { text: '', files: [pic.id, pdf.id] });
  assert.deepEqual(m.files.map((x) => x.name), ['whiteboard.png', 'report.pdf']);
  assert.match((await ana('GET', '/api/me/chat')).threads.find((x) => x.id === th.id).lastMessage.text, /📎 whiteboard\.png and 1 more/);
  // Encrypted at rest: the stored file is not the picture, and does not contain the PDF's text.
  const stored = f.d().chatMessages.find((x) => x.id === m.id).files;
  for (const s of stored) {
    const file = path.join(f.dir, 'chat-files', s.id.slice(0, 2), s.id);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.subarray(0, 4).toString(), 'CDM1');
    assert.equal(bytes.indexOf(Buffer.from(PNG, 'base64').subarray(1, 8)), -1);
    assert.equal(bytes.indexOf(Buffer.from('%PDF')), -1);
  }
  assert.ok(!fs.existsSync(path.join(f.dir, 'documents', stored[0].id.slice(0, 2), stored[0].id)), 'not in the Documents store');
  // Sent once: not again, and nobody else's upload can be used.
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/messages`, { text: 'again', files: [pic.id] }), status(400));
  const theirs = await ana('POST', `/api/me/chat/${th.id}/files`, { name: 'a.png', data: PNG });
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/messages`, { text: 'x', files: [theirs.id] }), status(400));
  // The other person downloads it: the same bytes, as an attachment that never runs.
  const got = await ana('GET', m.files[0].url);
  assert.deepEqual(Buffer.from(got.raw), Buffer.from(PNG, 'base64'));
  assert.match(got.headers['Content-Disposition'], /^attachment; filename="whiteboard\.png"/);
  assert.equal(got.headers['Content-Type'], 'image/png');
  assert.equal(got.headers['X-Content-Type-Options'], 'nosniff');
  assert.match(got.headers['Content-Security-Policy'], /sandbox/);
  assert.match(got.headers['Content-Security-Policy'], /default-src 'none'/);
  // Nobody outside the conversation, administrators included.
  await assert.rejects(sara('GET', m.files[0].url), status(404));
  await assert.rejects(admin('GET', m.files[0].url), status(404));
  // Removed: its files go from the server too.
  await juan('DELETE', `/api/me/chat/messages/${m.id}`);
  await assert.rejects(ana('GET', m.files[0].url), status(404));
  for (const s of stored) assert.ok(!fs.existsSync(path.join(f.dir, 'chat-files', s.id.slice(0, 2), s.id)));
  // Smaller limit, other kinds, switched off.
  await admin('PUT', '/api/admin/chat/settings', { maxFileMB: 1 });
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'big.txt', data: b64(Buffer.alloc(1100000, 97)) }), (err) => err.status === 400 && /larger than 1 MB/.test(err.message));
  await admin('PUT', '/api/admin/chat/settings', { fileFamilies: ['pdf'] });
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'p.png', data: PNG }), (err) => err.status === 400 && /Admin panel → Chat/.test(err.message));
  await admin('PUT', '/api/admin/chat/settings', { files: false });
  await assert.rejects(juan('POST', `/api/me/chat/${th.id}/files`, { name: 'r.pdf', data: b64(pdfOf('R')) }), status(403));
  assert.equal((await juan('GET', '/api/me/chat')).files, false);
});

test('reactions: one per person, the same again takes it off, shown with who reacted', async () => {
  const { juan, ana, sara, admin } = await company();
  const th = await start(juan, ana);
  const m = await send(juan, th.id, 'Demo moved to Friday.');
  let v = await ana('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '👍' });
  assert.deepEqual(v.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 1, true]]);
  v = await juan('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '👍' });
  assert.deepEqual(v.reactions.map((r) => [r.emoji, r.count, r.mine]), [['👍', 2, true]]);
  assert.deepEqual(v.reactions[0].names.sort(), ['Ana Reyes', 'Juan Cruz']);
  v = await ana('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '🙏' });
  assert.deepEqual(v.reactions.map((r) => [r.emoji, r.count]), [['👍', 1], ['🙏', 1]], 'choosing another replaces');
  v = await ana('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '🙏' });
  assert.deepEqual(v.reactions.map((r) => r.emoji), ['👍'], 'the same again takes it off');
  await assert.rejects(ana('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '💩' }), status(400));
  await assert.rejects(sara('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '👍' }), status(404));
  await assert.rejects(admin('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '👍' }), status(404));
  await juan('DELETE', `/api/me/chat/messages/${m.id}`);
  assert.deepEqual((await ana('GET', `/api/me/chat/${th.id}`)).messages[0].reactions, []);
  await assert.rejects(ana('PUT', `/api/me/chat/messages/${m.id}/react`, { emoji: '👍' }), status(400));
});

test('review fixes kept: read marks stop where the screen did; people are found by name, never yourself', async () => {
  const f = await company();
  const { juan, ana, hana, sara } = f;
  const g = await juan('POST', '/api/me/chat', { title: 'Team', members: [ana.id, hana.id] });
  const a = await send(ana, g.id, 'First');
  await send(ana, g.id, 'Second');
  await juan('PUT', `/api/me/chat/${g.id}/read`, { upTo: a.id });
  assert.equal((await juan('GET', '/api/me/chat')).threads.find((x) => x.id === g.id).unread, 1);
  assert.ok((await people(juan, 'Sara')).includes(sara.id));
  assert.ok(!(await people(juan, 'Juan')).includes(juan.id), 'never yourself');
  // By name, not by username.
  f.d().users.find((u) => u.id === sara.id).name = 'Tina Cruz';
  assert.ok((await people(juan, 'Tina')).includes(sara.id));
  assert.ok(!(await people(juan, 'sara')).includes(sara.id));
});

test('accounts that go, backups (export, restore, validation) and the demo', async () => {
  const f = await company();
  const { juan, ana, hana, sara, admin } = f;
  const g = await juan('POST', '/api/me/chat', { title: 'Team', members: [ana.id, hana.id, sara.id] });
  const dm = await start(juan, sara);
  await send(sara, dm.id, 'hello');
  await juan('PUT', `/api/me/chat/messages/${(await send(juan, dm.id, 'hi')).id}/react`, { emoji: '👍' });
  await admin('DELETE', `/api/users/${sara.id}`);
  assert.ok(!f.d().chatThreads.find((x) => x.id === g.id).members.includes(sara.id));
  assert.equal((await juan('GET', `/api/me/chat/${dm.id}`)).messages[0].name, 'Former account');
  await assert.rejects(send(juan, dm.id, 'Still?'), status(403));
  // The full backup carries the chat; a restore checks every row against the accounts and projects in it.
  const backup = await admin('GET', '/api/admin/export');
  assert.ok(backup.chatThreads.length && backup.chatMessages.length);
  const data = structuredClone(backup);
  data.chatThreads.push({ id: 'dm-x-y', kind: 'direct', members: ['a', 'b'] }, { id: '../../x', kind: 'group', members: [], title: 't' }, null, { id: 'project-nope', kind: 'project', projectId: 'nope' }, { id: 'office-hr-ghost', kind: 'office', officeId: 'hr', personId: 'ghost' });
  data.chatMessages.push({ id: 'm1', threadId: 'nope', userId: 'a', text: 'x', at: '2026-01-01T00:00:00Z' }, { id: 'm2', threadId: dm.id, userId: juan.id, text: '‮ok', at: '2026-01-01T00:00:00.000Z', reactions: { '👍': ['ghost', juan.id], '💩': [juan.id] }, files: [{ id: '../../etc/passwd', sha256: 'x', family: 'pdf', size: 1 }] });
  data.chatReports.push({ id: 'r1', messageId: 'm1', reporterId: juan.id, at: '2026-01-01T00:00:00Z', snapshot: {} });
  data.chatSettings = { enabled: 'no', editMinutes: 99999 };
  await admin('POST', '/api/admin/import', { ...data, password: PW });
  const d = f.d();
  assert.ok(!d.chatThreads.some((x) => ['dm-x-y', '../../x', 'project-nope', 'office-hr-ghost'].includes(x.id)));
  const m2 = d.chatMessages.find((m) => m.id === 'm2');
  assert.equal(m2.text, 'ok');
  assert.deepEqual(m2.reactions, { '👍': [juan.id] });
  assert.equal(m2.files, undefined);
  assert.ok(!d.chatMessages.some((m) => m.id === 'm1'));
  assert.ok(!d.chatReports.some((r) => r.id === 'r1'));
  assert.equal(d.chatSettings.enabled, true);
  assert.equal(d.chatSettings.editMinutes, 1440);
  assert.equal(d.chatThreads.find((x) => x.id === g.id)?.title, 'Team', 'good rows come back');
  // A backup from before chat: the current switches stay; no rows.
  const old = structuredClone(backup);
  for (const k of ['chatThreads', 'chatMessages', 'chatReports', 'chatSettings']) delete old[k];
  await admin('PUT', '/api/admin/chat/settings', { editMinutes: 7 });
  await admin('POST', '/api/admin/import', { ...old, password: PW });
  assert.equal(f.d().chatSettings.editMinutes, 7);
  assert.deepEqual(f.d().chatThreads, []);
  // restoreChat on its own: nothing but arrays and the settings.
  const bare = { users: [] };
  restoreChat(bare);
  assert.deepEqual([bare.chatThreads, bare.chatMessages, bare.chatReports], [[], [], []]);
  // "Erase all data": the conversations go, with their files.
  const th = await start(juan, ana);
  const up = await juan('POST', `/api/me/chat/${th.id}/files`, { name: 'p.png', data: PNG });
  const sent = await juan('POST', `/api/me/chat/${th.id}/messages`, { text: 'pic', files: [up.id] });
  const blob = f.d().chatMessages.find((m) => m.id === sent.id).files[0].id;
  await admin('POST', '/api/admin/reset');
  assert.deepEqual(f.d().chatMessages, []);
  assert.ok(!fs.existsSync(path.join(f.dir, 'chat-files', blob.slice(0, 2), blob)));
});

test('the demo: conversations for the demo accounts (a project chat with a file, offices, a group), gone with the demo', async () => {
  const f = await company();
  const { admin } = f;
  await admin('POST', '/api/admin/demo');
  const as = async (username) => {
    const c = f.client();
    await c('POST', '/api/auth/login', { username, password: 'demo1234' });
    return c;
  };
  const juan = await as('employee.demo');
  const mine = await juan('GET', '/api/me/chat');
  assert.ok(mine.threads.some((x) => x.kind === 'direct' && x.lastMessage));
  assert.ok(mine.threads.some((x) => x.kind === 'project' && x.lastMessage));
  assert.ok(mine.threads.some((x) => x.kind === 'office' && x.lastMessage));
  assert.ok(mine.unread > 0);
  const project = mine.threads.find((x) => x.kind === 'project' && x.lastMessage);
  const withFile = (await juan('GET', `/api/me/chat/${project.id}`)).messages.find((m) => m.files.length);
  assert.equal(withFile.files[0].family, 'pdf');
  assert.ok((await juan('GET', withFile.files[0].url)).raw.subarray(0, 5).toString() === '%PDF-');
  const hr = await as('hr.demo');
  assert.ok((await hr('GET', '/api/me/chat')).threads.some((x) => x.kind === 'group'));
  const event = await as('event.demo');
  await assert.rejects(event('GET', '/api/me/chat'), status(403));
  // Loading again replaces it; removing it takes it all.
  await admin('POST', '/api/admin/demo');
  assert.equal(f.d().chatThreads.filter((x) => x.kind === 'group' && x.demo).length, 1);
  await admin('DELETE', '/api/admin/demo');
  assert.equal(f.d().chatThreads.filter((x) => x.demo).length, 0);
  assert.equal(f.d().chatMessages.filter((x) => x.demo).length, 0);
});

test('the Chat page: its own address, the same Content-Security-Policy, and no change to it', () => {
  const page = fs.readFileSync(path.join(ROOT, 'public', 'chat', 'index.html'), 'utf8');
  const csp = pagePolicy(ROOT);
  const inline = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)];
  assert.ok(inline.length);
  for (const m of inline) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`), 'its inline script is already allowed');
  assert.match(page, /src="\/js\/chat\/app\.js"/);
});

test('a held waiting request is counted but not as a slow one on the Security monitor', async () => {
  const { createMonitor } = await import('../server/monitor.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-chat-mon-'));
  const mon = createMonitor(dir, { sessions: () => [] });
  mon.observe({ method: 'GET', route: '/api/me/chat/wait', kind: 'api', path: '/api/me/chat/wait', status: 200, ms: 25000, held: true });
  mon.observe({ method: 'GET', route: '/api/me/chat', kind: 'api', path: '/api/me/chat', status: 200, ms: 12 });
  assert.equal(mon.totals.http.get('GET|/api/me/chat/wait|200'), 1, 'counted');
  assert.equal(mon.totals.hist.has('GET|/api/me/chat/wait'), false, 'not in the response times');
  assert.equal(mon.totals.hist.get('GET|/api/me/chat').n, 1);
  mon.stop?.();
});

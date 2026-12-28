// Chat: messages between people in ATLAS, in every system (the chat button in the top bar and the
// Messages page, public/js/account/chat.js). Who may write to whom follows the school's own links
// (shared/chat.js): employees with each other, a teacher with their students and the students'
// parents, a parent with their linked students, a group chat per class, and each office as a help
// desk. The rule is checked every time a message is sent, so a conversation closes for writing when
// the link ends (a student drops the class, a guardian link is removed) and stays to be read.
//
// Data (db.json):
//  chatThreads   { id, kind, members? (direct, group), sectionId (class), officeId + personId +
//                  campusId (office), title (group), createdBy, createdAt, lastAt, studentsCanPost
//                  (class), reads: { userId: iso }, muted: [userId], demo? }
//                  Ids: direct "dm-<a>-<b>" (the two account ids, sorted), class "class-<sectionId>",
//                  office "office-<officeId>-<personId>", group a random id. A class's chat and an
//                  office's help desk exist from their first message, read mark or mute.
//  chatMessages  { id, threadId, userId, sealed, bytes?, at, editedAt?, removedAt?, removedBy?, office?, demo?,
//                  reactions?: { emoji: [userId] } }
//                  sealed: the message's text and its files ({ text, files: [{ id, name, ext, family, mime,
//                  size, sha256 }] }), encrypted (AES-256-GCM, a key derived from the server key) and bound to
//                  the message's id, conversation and sender: a backup carries no readable conversation, and a
//                  row moved or written into a backup does not open, so a restore drops it. bytes: the size
//                  of its files (for the quotas).
//                  A file is kept encrypted in data/chat-files (server/dms/blobs.js, a key of its own derived
//                  from the server key); it goes when its message is removed. Files are not in a backup.
//                  office: the office a reply was written for (its staff answer as the office).
//  chatReports   { id, messageId, threadId, reporterId, reason, at, status: open|kept|removed,
//                  closedBy?, closedAt?, note?, snapshot: { author, authorId, text, at, context[] } }
//  chatSettings  shared/chat.js DEFAULT_CHAT_SETTINGS (System → Chat).
//
// Administrators cannot read conversations: they see only what someone reported (the message and
// the five before it), and can remove it. Sending, reading and muting are not changes to the
// school's records, so they are not in the audit trail; the administrator's decisions are.
//
// New messages reach an open page within a second or two without a socket: each tab keeps one
// request waiting (GET /api/me/chat/wait, up to 25 s) that answers as soon as something changes for
// that person. The waits are in memory, so a restart only makes each tab ask again.
import { randomUUID, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBlobStore, BlobError } from './dms/blobs.js';
import { asideOf, setAside, takeBack, sweepAside } from './set-aside.js';
import { checkFile, contentDisposition, FAMILY, mimeOf } from './dms/types.js';
import { HttpError } from './util.js';
import { t } from './validate.js';
import { ROLES, userCan } from '../shared/roles.js';
import { inCampus } from './campus.js';
import { notify, clip } from './notifications.js';
import { moreChatDemo } from './documents-demo.js';
import {
  CHAT_TEXT_MAX, GROUP_TITLE_MAX, GROUP_MEMBERS_MAX, REPORT_REASON_MAX, STAFF_ROLES, CHAT_OFFICES, OFFICE_IDS, officeOf,
  mergeChatSettings, CHAT_SWITCHES, REACTIONS, FILES_PER_MESSAGE, PREVIEW_EXTS, CHAT_FILE_CHOICES, DAY_MB_RANGE, TOTAL_GB_RANGE,
} from '../shared/chat.js';

export const WAIT_MS = 25000;
const TYPING_MS = 6000;
const WAITERS_PER_PERSON = 8;
const PAGE_DEFAULT = 40;
const PAGE_MAX = 100;
const CONTEXT = 5; // messages before a reported one, shown with it
const SEARCH_MAX = 30;
const IN_CLASS = ['enrolled', 'completed'];
const ID_RE = /^[A-Za-z0-9-]{1,120}$/;

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};

// A message's text: line breaks kept (at most one empty line in a row), other control characters and
// the invisible marks that reorder text (bidirectional overrides, zero-width) taken out, trimmed.
export function cleanText(v) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '') // the joiners U+200C/U+200D stay (they build emoji)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const isStaff = (u) => Boolean(u) && STAFF_ROLES.includes(u.role);
const roleLabel = (u) => ROLES[u?.role]?.label || '';
export const directId = (a, b) => `dm-${[a, b].sort().join('-')}`;
export const classId = (sectionId) => `class-${sectionId}`;
export const officeThreadId = (officeId, personId) => `office-${officeId}-${personId}`;

// ----- Who is linked to whom -----
// The term has not ended (or has no end date): its class chat and its teacher–student links are open.
function termOpen(d, termId, today) {
  const term = d.terms.find((x) => x.id === termId);
  return !term?.endDate || term.endDate >= today;
}
const activeUser = (d, id) => d.users.find((u) => u.id === id && u.status === 'active') || null;
// The students a teacher teaches now: enrolled in one of their sections (or finished it this term).
function teachesStudent(d, teacherId, studentId, today) {
  const sections = new Map(d.sections.filter((s) => s.teacherId === teacherId).map((s) => [s.id, s]));
  return d.enrollments.some((e) => e.studentId === studentId && sections.has(e.sectionId)
    && (e.status === 'enrolled' || (e.status === 'completed' && termOpen(d, sections.get(e.sectionId).termId, today))));
}
const guardianOf = (d, guardianId, studentId) => d.guardianLinks.some((l) => l.guardianId === guardianId && l.studentId === studentId && l.status === 'active');
const linkedStudents = (d, guardianId) => d.guardianLinks.filter((l) => l.guardianId === guardianId && l.status === 'active').map((l) => l.studentId);

// Why `a` and `b` may write to each other one to one, or null. The same both ways.
export function pairReason(d, a, b, s, today) {
  if (!a || !b || a.id === b.id || !s.enabled) return null;
  if (isStaff(a) && isStaff(b)) return s.staff ? 'staff' : null;
  const [teacher, other] = a.role === 'teacher' ? [a, b] : b.role === 'teacher' ? [b, a] : [null, null];
  if (teacher && other.role === 'student') return s.teacherStudent && teachesStudent(d, teacher.id, other.id, today) ? 'teacher-student' : null;
  if (teacher && other.role === 'guardian') return s.teacherGuardian && linkedStudents(d, other.id).some((id) => teachesStudent(d, teacher.id, id, today)) ? 'teacher-guardian' : null;
  const [guardian, student] = a.role === 'guardian' ? [a, b] : b.role === 'guardian' ? [b, a] : [null, null];
  if (guardian && student.role === 'student') return s.guardianStudent && guardianOf(d, guardian.id, student.id) ? 'guardian-student' : null;
  return null;
}

// Who answers for an office to a person: the office's staff (its permission; never administrators,
// who do not read conversations) at one of the person's campuses. A person with no campus, or whose
// campuses have nobody in that office, has nobody: the office is not offered to them.
const answers = (u, office, person) => u.status === 'active' && u.role !== 'admin' && userCan(u, office.permission)
  && (person?.campusIds || []).some((c) => inCampus(u, c));
export function officeStaff(d, office, person) {
  return person ? d.users.filter((u) => u.id !== person.id && answers(u, office, person)) : [];
}
const campusOfPerson = (p) => p?.campusIds?.[0] || null;

// The people in a conversation now (active accounts).
export function memberIds(d, th) {
  if (th.kind === 'direct' || th.kind === 'group') return (th.members || []).filter((id) => activeUser(d, id));
  if (th.kind === 'class') {
    const s = d.sections.find((x) => x.id === th.sectionId);
    if (!s) return [];
    const ids = [s.teacherId, ...d.enrollments.filter((e) => e.sectionId === s.id && IN_CLASS.includes(e.status)).map((e) => e.studentId)];
    return [...new Set(ids)].filter((id) => id && activeUser(d, id));
  }
  if (th.kind === 'office') {
    const office = officeOf(th.officeId);
    const person = activeUser(d, th.personId);
    if (!office || !person) return [];
    return [person.id, ...officeStaff(d, office, person).map((u) => u.id)];
  }
  return [];
}
// May `u` open this conversation? Only while they are in it: a member of a direct or group chat, the
// teacher or a student of the class, the person or someone answering for the office. Checked without
// scanning the school (the conversation list runs it on every conversation).
// mine: the sections `u` is in as a student (a Set), when the caller already has it.
function canSee(d, u, th, mine = null) {
  if (th.kind === 'direct' || th.kind === 'group') return (th.members || []).includes(u.id);
  if (th.kind === 'class') {
    const sec = d.sections.find((x) => x.id === th.sectionId);
    if (!sec) return false;
    if (sec.teacherId === u.id) return true;
    return mine ? mine.has(sec.id) : d.enrollments.some((e) => e.sectionId === sec.id && e.studentId === u.id && IN_CLASS.includes(e.status));
  }
  if (th.kind === 'office') {
    if (th.personId === u.id) return true;
    const office = officeOf(th.officeId);
    if (!office || u.role === 'admin' || !userCan(u, office.permission)) return false;
    return answers(u, office, activeUser(d, th.personId));
  }
  return false;
}
const studentSections = (d, u) => new Set(d.enrollments.filter((e) => e.studentId === u.id && IN_CLASS.includes(e.status)).map((e) => e.sectionId));

// Why `u` cannot write here now, or null when they can.
function postBlock(d, u, th, s, today) {
  if (!s.enabled) return 'Chat is switched off by the school.';
  if (th.kind === 'direct') {
    const other = activeUser(d, (th.members || []).find((id) => id !== u.id));
    if (!other) return 'This person\'s account is closed. You can read the conversation.';
    return pairReason(d, u, other, s, today) ? null : `You can no longer write to ${other.name}: the link between you (a class, a parent link, or the school's chat settings) has ended. You can read the conversation.`;
  }
  if (th.kind === 'group') {
    if (!s.staffGroups || !s.staff) return 'Employee groups are switched off by the school. You can read the conversation.';
    return isStaff(u) ? null : 'Only employees write in employee groups.';
  }
  if (th.kind === 'class') {
    if (!s.classChats) return 'Class chats are switched off by the school.';
    const sec = d.sections.find((x) => x.id === th.sectionId);
    if (!sec || !termOpen(d, sec.termId, today)) return 'This class has ended. Its chat is kept to read.';
    if (sec.teacherId !== u.id && th.studentsCanPost === false) return 'Only the teacher posts in this class chat.';
    return null;
  }
  if (th.kind === 'office') {
    const office = officeOf(th.officeId);
    if (!office || !s.offices[office.id]) return `Chat with the ${office?.label || 'office'} is switched off by the school.`;
    return null;
  }
  return 'You cannot write here.';
}

export function registerChatRoutes(route, { db, clock = () => new Date(), today = () => clock().toISOString().slice(0, 10), hit = () => {}, waitMs = WAIT_MS, secrets = null, dir = null, downloads = null }) {
  const d = () => db.data;
  // Files: encrypted at rest, in data/chat-files beside db.json (a temporary folder for a database in memory).
  const filesDir = dir || (db.dir ? path.join(db.dir, 'chat-files') : path.join(os.tmpdir(), `atlas-chat-${randomUUID()}`));
  const blobs = secrets ? createBlobStore(filesDir, secrets.derive('chat.master-key')) : null;
  const textKey = secrets ? secrets.derive('chat.text-key') : null;
  // ----- A message's content: sealed in db.json, opened when shown -----
  const aad = (m) => Buffer.from(`${m.id}|${m.threadId}|${m.userId}`);
  const opened = new WeakMap(); // row -> { sealed, content }
  function content(m) {
    if (!m.sealed) return { text: typeof m.text === 'string' ? m.text : '', files: Array.isArray(m.files) ? m.files : [] }; // not sealed yet (demo rows, before sealAll)
    const hit0 = opened.get(m);
    if (hit0 && hit0.sealed === m.sealed) return hit0.content;
    let c = { text: '', files: [], broken: true };
    try {
      const raw = Buffer.from(m.sealed, 'base64');
      const dec = createDecipheriv('aes-256-gcm', textKey, raw.subarray(0, 12));
      dec.setAAD(aad(m));
      dec.setAuthTag(raw.subarray(12, 28));
      const v = JSON.parse(Buffer.concat([dec.update(raw.subarray(28)), dec.final()]).toString('utf8'));
      c = { text: typeof v.text === 'string' ? v.text : '', files: Array.isArray(v.files) ? v.files : [] };
    } catch {}
    opened.set(m, { sealed: m.sealed, content: c });
    return c;
  }
  function setContent(m, { text = '', files = [] }) {
    m.bytes = files.reduce((n, f) => n + (Number(f.size) || 0), 0);
    if (!m.bytes) delete m.bytes;
    if (!textKey) {
      m.text = text;
      if (files.length) m.files = files;
      else delete m.files;
      return;
    }
    const iv = randomBytes(12);
    const enc = createCipheriv('aes-256-gcm', textKey, iv);
    enc.setAAD(aad(m));
    const body = Buffer.concat([enc.update(JSON.stringify({ text, files }), 'utf8'), enc.final()]);
    m.sealed = Buffer.concat([iv, enc.getAuthTag(), body]).toString('base64');
    delete m.text;
    delete m.files;
  }
  // Rows not sealed yet (made by the demo, or from before sealing) are sealed in place.
  function sealAll() {
    let n = 0;
    for (const m of d().chatMessages || []) if (!m.sealed && textKey) (setContent(m, content(m)), n++);
    return n;
  }
  const dropFiles = (m) => {
    const c = content(m);
    for (const f of c.files) {
      try {
        blobs?.remove(f.id);
      } catch {}
    }
    if (c.files.length && m.id) setContent(m, { text: c.text, files: [] });
  };
  const dropFile = (f) => {
    try {
      blobs?.remove(f.id);
    } catch {}
  };
  // Files sent but not yet on a message (the composer uploads each as it is picked): kept 30 minutes.
  const pending = new Map(); // id -> { id, owner, threadId, file, at }
  const PENDING_MS = 30 * 60000;
  const PENDING_PER_PERSON = 12;
  function sweepPending() {
    const old = Date.now() - PENDING_MS;
    for (const [id, x] of pending) if (x.at < old) (pending.delete(id), dropFile(x.file));
  }
  const nowIso = () => clock().toISOString();
  const settings = () => mergeChatSettings(d().chatSettings);
  const name = (id) => d().users.find((u) => u.id === id)?.name || 'Former account';
  const section = (id) => d().sections.find((x) => x.id === id) || null;
  const sectionTitle = (s) => (s ? `${d().courses.find((c) => c.id === s.courseId)?.code || '?'} ${s.name}` : 'A class');

  // ----- Messages by conversation, kept in memory and rebuilt when the list is replaced or grows -----
  const idx = { ref: null, len: -1, map: new Map() };
  function byThread() {
    const list = d().chatMessages;
    if (idx.ref === list && idx.len === list.length) return idx.map;
    idx.map = new Map();
    for (const m of list) {
      if (!idx.map.has(m.threadId)) idx.map.set(m.threadId, []);
      idx.map.get(m.threadId).push(m);
    }
    for (const arr of idx.map.values()) arr.sort((a, b) => a.at.localeCompare(b.at));
    idx.ref = list;
    idx.len = list.length;
    return idx.map;
  }
  const messagesOf = (threadId) => byThread().get(threadId) || [];

  // ----- Waiting tabs and who is typing (in memory) -----
  const waiters = new Map(); // userId -> Set(wake)
  const changedAt = new Map(); // userId -> ms of the last change for them
  const typing = new Map(); // threadId -> Map(userId -> until ms)
  function touch(ids) {
    const ms = Date.now();
    for (const id of new Set(ids)) {
      changedAt.set(id, ms);
      for (const wake of waiters.get(id) || []) wake();
    }
  }

  // ----- The conversations someone is in -----
  // Real rows, and a class chat for each section they teach or are enrolled in now (made at its first
  // message, read mark or mute).
  function threadsOf(u) {
    const s = settings();
    const out = [];
    const have = new Set();
    const mine = studentSections(d(), u);
    for (const th of d().chatThreads) {
      if (th.kind === 'class' && !s.classChats && !messagesOf(th.id).length) continue;
      // A one-to-one or office chat someone opened but wrote nothing in yet: only they see it.
      if ((th.kind === 'direct' || th.kind === 'office') && th.createdBy !== u.id && !messagesOf(th.id).length) continue;
      if (!canSee(d(), u, th, mine)) continue;
      out.push(th);
      have.add(th.id);
    }
    if (s.enabled && s.classChats) {
      const t0 = today();
      const sections = u.role === 'teacher'
        ? d().sections.filter((x) => x.teacherId === u.id)
        : u.role === 'student'
          ? d().enrollments.filter((e) => e.studentId === u.id && IN_CLASS.includes(e.status)).map((e) => section(e.sectionId)).filter(Boolean)
          : [];
      for (const sec of sections) {
        const id = classId(sec.id);
        if (have.has(id) || !termOpen(d(), sec.termId, t0)) continue;
        have.add(id);
        out.push({ id, kind: 'class', sectionId: sec.id, createdAt: null, lastAt: null, reads: {}, muted: [], virtual: true });
      }
    }
    return out;
  }
  // A conversation by id that `u` may open (a class chat or office help desk is made when needed).
  function threadFor(u, id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) fail('Conversation not found.', 404);
    let th = d().chatThreads.find((x) => x.id === id);
    if (!th && id.startsWith('class-')) {
      const sec = section(id.slice(6));
      if (sec) th = { id, kind: 'class', sectionId: sec.id, createdBy: null, createdAt: null, lastAt: null, studentsCanPost: true, reads: {}, muted: [], virtual: true };
    }
    if (!th || !canSee(d(), u, th)) fail('Conversation not found.', 404);
    return th;
  }
  // A class chat shown before anything happened in it is stored at its first message, read mark or mute.
  function persist(th) {
    if (!th.virtual) return th;
    delete th.virtual;
    th.createdAt = nowIso();
    d().chatThreads.push(th);
    return th;
  }

  function unreadIn(u, th) {
    const since = th.reads?.[u.id] || '';
    let n = 0;
    for (const m of messagesOf(th.id)) if (m.userId !== u.id && !m.removedAt && m.at > since) n++;
    return n;
  }
  function lastOf(th) {
    const list = messagesOf(th.id);
    const m = list[list.length - 1];
    if (!m) return null;
    const byOffice = Boolean(m.office && m.userId !== th.personId);
    const c = content(m);
    return { id: m.id, userId: m.userId, byOffice, name: byOffice ? officeOf(m.office)?.label || name(m.userId) : name(m.userId), text: m.removedAt ? '' : clip(c.text || (c.files.length ? `📎 ${c.files[0].name}${c.files.length > 1 ? ` and ${c.files.length - 1} more` : ''}` : ''), 120), removed: Boolean(m.removedAt), at: m.at };
  }

  // A conversation as the screens show it to `u`.
  function view(u, th) {
    const s = settings();
    const out = { id: th.id, kind: th.kind, title: '', subtitle: '', avatarId: null, icon: null, unread: unreadIn(u, th), muted: (th.muted || []).includes(u.id), lastMessage: lastOf(th), lastAt: th.lastAt || null };
    const block = postBlock(d(), u, th, s, today());
    out.canPost = !block;
    out.why = block || '';
    if (th.kind === 'direct') {
      const otherId = (th.members || []).find((id) => id !== u.id);
      const other = d().users.find((x) => x.id === otherId);
      out.title = other?.name || 'Former account';
      out.subtitle = other ? roleLabel(other) : '';
      out.avatarId = other ? other.id : null;
      out.otherReadAt = th.reads?.[otherId] || null;
    } else if (th.kind === 'group') {
      const n = memberIds(d(), th).length;
      out.title = th.title || 'Group';
      out.subtitle = `${n} ${n === 1 ? 'person' : 'people'}`;
      out.icon = 'users';
      out.mine = th.createdBy === u.id;
    } else if (th.kind === 'class') {
      const sec = section(th.sectionId);
      const course = sec && d().courses.find((c) => c.id === sec.courseId);
      const term = sec && d().terms.find((x) => x.id === sec.termId);
      out.title = sectionTitle(sec);
      out.subtitle = [course?.title, term?.name].filter(Boolean).join(' · ') || 'Class chat';
      out.icon = 'cap';
      out.teacher = sec?.teacherId === u.id;
      out.studentsCanPost = th.studentsCanPost !== false;
    } else if (th.kind === 'office') {
      const office = officeOf(th.officeId);
      const person = d().users.find((x) => x.id === th.personId);
      if (th.personId === u.id) {
        out.title = office?.label || 'Office';
        out.subtitle = 'Help desk · anyone in the office may answer';
        out.icon = 'building';
      } else {
        out.title = person?.name || 'Former account';
        out.subtitle = `${office?.label || 'Office'} · ${roleLabel(person) || 'help desk'}`;
        out.avatarId = person ? person.id : null;
        out.answering = office?.label || '';
      }
      out.officeId = th.officeId;
    }
    return out;
  }
  const order = (a, b) => (b.lastAt || '').localeCompare(a.lastAt || '') || a.title.localeCompare(b.title);
  function totalUnread(u) {
    let n = 0;
    for (const th of threadsOf(u)) if (!(th.muted || []).includes(u.id)) n += unreadIn(u, th);
    return n;
  }

  function messageView(u, th, m, s) {
    const mine = m.userId === u.id;
    const editable = mine && !m.removedAt && s.editMinutes > 0 && Date.parse(nowIso()) - Date.parse(m.at) <= s.editMinutes * 60000;
    const sec = th.kind === 'class' ? section(th.sectionId) : null;
    const c = content(m);
    return {
      id: m.id, userId: m.userId, name: name(m.userId), at: m.at, text: m.removedAt ? '' : c.text,
      editedAt: m.editedAt || null, removed: Boolean(m.removedAt), removedBy: m.removedAt ? m.removedBy || 'sender' : null,
      office: m.office ? officeOf(m.office)?.label || '' : '', mine, canEdit: editable,
      canRemove: !m.removedAt && (editable || (sec && sec.teacherId === u.id)),
      canReport: !mine && !m.removedAt,
      files: m.removedAt ? [] : c.files.map((f) => ({ id: f.id, name: f.name, size: f.size, family: f.family, ext: f.ext, preview: PREVIEW_EXTS.includes(f.ext), url: `/api/me/chat/files/${m.id}/${f.id}` })),
      reactions: m.removedAt ? [] : REACTIONS.map((emoji) => {
        const ids = m.reactions?.[emoji] || [];
        return { emoji, count: ids.length, mine: ids.includes(u.id), names: ids.slice(0, 8).map(name) };
      }).filter((r) => r.count),
    };
  }

  // ----- The API: the signed-in person's own conversations -----
  const ensure = () => {
    for (const k of ['chatThreads', 'chatMessages', 'chatReports']) if (!Array.isArray(d()[k])) d()[k] = [];
  };
  const opts = { audit: false };
  const noApplicants = (u) => {
    if (u.role === 'applicant') fail('Chat is for the school\'s people.', 403);
  };

  route('GET', '/api/me/chat', 'me', ({ user: u }) => {
    noApplicants(u);
    ensure();
    const s = settings();
    const threads = threadsOf(u).map((th) => view(u, th)).sort(order);
    const offices = s.enabled ? CHAT_OFFICES.filter((o) => s.offices[o.id] && o.serves.includes(u.role) && officeStaff(d(), o, u).length).map((o) => ({ id: o.id, label: o.label, about: o.about, threadId: officeThreadId(o.id, u.id) })) : [];
    return {
      enabled: s.enabled, editMinutes: s.editMinutes,
      unread: threads.filter((x) => !x.muted).reduce((n, x) => n + x.unread, 0),
      threads, offices,
      canStart: s.enabled && (isStaff(u) ? s.staff : true),
      canGroup: s.enabled && s.staff && s.staffGroups && isStaff(u),
      files: Boolean(s.files && blobs), maxFileMB: s.maxFileMB,
      fileAccept: s.fileFamilies.flatMap((id) => FAMILY[id]?.exts || []).map((x) => `.${x}`).join(','),
    };
  }, opts);

  route('GET', '/api/me/chat/count', 'me', ({ user: u }) => {
    if (u.role === 'applicant') return { unread: 0, enabled: false };
    ensure();
    const s = settings();
    return { unread: s.enabled ? totalUnread(u) : 0, enabled: s.enabled };
  }, opts);

  // Waits until something changes for this person (a message, an edit, someone typing), at most 25 s.
  // since: the `at` of the last answer (ms). The answer: { at, changed }.
  route('GET', '/api/me/chat/wait', 'me', async ({ user: u, query }) => {
    noApplicants(u);
    const since = Number(query.since) || 0;
    const ready = () => (changedAt.get(u.id) || 0) > since;
    // A few tabs per person wait at once; more answer straight away (and ask again later).
    if (!ready() && (waiters.get(u.id)?.size || 0) < WAITERS_PER_PERSON) {
      await new Promise((resolve) => {
        const set = waiters.get(u.id) || new Set();
        waiters.set(u.id, set);
        let timer = null;
        const wake = () => {
          clearTimeout(timer);
          set.delete(wake);
          if (!set.size) waiters.delete(u.id);
          resolve();
        };
        timer = setTimeout(wake, waitMs);
        set.add(wake);
      });
    } else if (!ready()) {
      await new Promise((r) => setTimeout(r, Math.min(3000, waitMs))); // too many tabs waiting: answer after a pause, not at once
    }
    return { at: Date.now(), changed: ready() };
  }, opts);

  // People this person may start a chat with. q: part of a name (employees search the whole staff).
  route('GET', '/api/me/chat/people', 'me', ({ user: u, query }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const s = settings();
    if (!s.enabled) return { people: [] };
    const q = String(query.q || '').trim().toLowerCase().slice(0, 60);
    const t0 = today();
    const people = [];
    const add = (p, why) => {
      if (!p || p.id === u.id || p.status !== 'active' || people.some((x) => x.id === p.id)) return;
      if (q && !p.name.toLowerCase().includes(q)) return;
      people.push({ id: p.id, name: p.name, role: roleLabel(p), why, staff: isStaff(p), threadId: directId(u.id, p.id) });
    };
    // Teachers: their students and the students' parents. Students: their teachers and parents. Parents: their students and the students' teachers.
    if (u.role === 'teacher') {
      const mine = d().sections.filter((x) => x.teacherId === u.id);
      for (const sec of mine) {
        for (const e of d().enrollments.filter((x) => x.sectionId === sec.id && (x.status === 'enrolled' || (x.status === 'completed' && termOpen(d(), sec.termId, t0))))) {
          const st = activeUser(d(), e.studentId);
          if (s.teacherStudent) add(st, `Student · ${sectionTitle(sec)}`);
          if (s.teacherGuardian && st) for (const l of d().guardianLinks.filter((x) => x.studentId === st.id && x.status === 'active')) add(activeUser(d(), l.guardianId), `Parent of ${st.name}`);
        }
      }
    }
    if (u.role === 'student') {
      // The section that makes the link: enrolled now, or finished in a term still open (not an earlier term's).
      const linking = (e) => e.status === 'enrolled' || (e.status === 'completed' && termOpen(d(), section(e.sectionId)?.termId, t0));
      for (const e of d().enrollments.filter((x) => x.studentId === u.id && linking(x))) {
        const sec = section(e.sectionId);
        if (sec && s.teacherStudent) add(activeUser(d(), sec.teacherId), `Teacher · ${sectionTitle(sec)}`);
      }
      if (s.guardianStudent) for (const l of d().guardianLinks.filter((x) => x.studentId === u.id && x.status === 'active')) add(activeUser(d(), l.guardianId), 'Your parent or guardian');
    }
    if (u.role === 'guardian') {
      for (const sid of linkedStudents(d(), u.id)) {
        const st = activeUser(d(), sid);
        if (!st) continue;
        if (s.guardianStudent) add(st, 'Your student');
        if (s.teacherGuardian) for (const e of d().enrollments.filter((x) => x.studentId === sid && (x.status === 'enrolled' || (x.status === 'completed' && termOpen(d(), section(x.sectionId)?.termId, t0))))) {
          const sec = section(e.sectionId);
          if (sec) add(activeUser(d(), sec.teacherId), `${st.name}'s teacher · ${sectionTitle(sec)}`);
        }
      }
    }
    // Employees: any other employee (a search of at least 2 letters, or the first ones by name).
    if (isStaff(u) && s.staff) {
      const staff = d().users.filter((p) => isStaff(p) && p.status === 'active' && p.id !== u.id).sort((a, b) => a.name.localeCompare(b.name));
      for (const p of q.length >= 2 ? staff : staff.slice(0, 12)) add(p, roleLabel(p));
    }
    // Office staff: the people their office serves at their campuses, found by name (2 letters or more).
    const answering = CHAT_OFFICES.filter((o) => s.offices[o.id] && u.role !== 'admin' && userCan(u, o.permission));
    const asOffice = [];
    if (answering.length && q.length >= 2) {
      for (const p of d().users) {
        if (p.status !== 'active' || p.id === u.id || !p.name.toLowerCase().includes(q)) continue;
        for (const o of answering) {
          if (!o.serves.includes(p.role) || !(p.campusIds || []).some((c) => inCampus(u, c))) continue;
          asOffice.push({ id: p.id, name: p.name, role: roleLabel(p), officeId: o.id, office: o.label, threadId: officeThreadId(o.id, p.id) });
          if (asOffice.length >= SEARCH_MAX) break;
        }
        if (asOffice.length >= SEARCH_MAX) break;
      }
    }
    return { people: people.slice(0, SEARCH_MAX), asOffice };
  }, opts);

  // Start (or find) a conversation:
  //   { to: accountId }                  one to one
  //   { office: id }                     this person's help desk with an office
  //   { office: id, person: accountId }  office staff writing to someone the office serves
  //   { title, members: [accountId] }    an employee group (employees only)
  route('POST', '/api/me/chat', 'me', ({ user: u, body }) => {
    noApplicants(u);
    ensure();
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const s = settings();
    if (!s.enabled) fail('Chat is switched off by the school.', 403);
    const at = nowIso();
    if (body.to) {
      const other = activeUser(d(), body.to);
      if (!other || !pairReason(d(), u, other, s, today())) fail('You cannot start a chat with this person.', 403);
      const id = directId(u.id, other.id);
      let th = d().chatThreads.find((x) => x.id === id);
      if (!th) {
        th = { id, kind: 'direct', members: [u.id, other.id].sort(), createdBy: u.id, createdAt: at, lastAt: null, reads: {}, muted: [] };
        d().chatThreads.push(th);
        db.save();
      }
      return view(u, th);
    }
    if (body.office) {
      const office = officeOf(body.office);
      if (!office || !s.offices[office.id]) fail('That office cannot be reached by chat.', 403);
      let person = u;
      if (body.person && body.person !== u.id) {
        person = activeUser(d(), body.person);
        if (!person || u.role === 'admin' || !userCan(u, office.permission) || !office.serves.includes(person.role) || !(person.campusIds || []).some((c) => inCampus(u, c))) fail('You cannot write to this person for that office.', 403);
      } else if (!office.serves.includes(u.role)) fail(`The ${office.label} does not take chats from your account type.`, 403);
      if (!officeStaff(d(), office, person).length) fail(`Nobody at ${person.id === u.id ? 'your' : 'this person\'s'} campus answers for the ${office.label} in ATLAS yet.`, 403);
      const id = officeThreadId(office.id, person.id);
      let th = d().chatThreads.find((x) => x.id === id);
      if (!th) {
        th = { id, kind: 'office', officeId: office.id, personId: person.id, campusId: campusOfPerson(person), createdBy: u.id, createdAt: at, lastAt: null, reads: {}, muted: [] };
        if (!canSee(d(), u, th)) fail('You cannot write to this person for that office.', 403);
        d().chatThreads.push(th);
        db.save();
      }
      if (!canSee(d(), u, th)) fail('You cannot write to this person for that office.', 403);
      return view(u, th);
    }
    if (body.members) {
      if (!isStaff(u) || !s.staff || !s.staffGroups) fail('Only employees make group chats.', 403);
      const title = clip(body.title, GROUP_TITLE_MAX);
      if (!title) fail('Give the group a name.');
      const ids = [...new Set([u.id, ...body.members])];
      if (ids.length < 3) fail('A group needs at least two other people. For one person, start a one-to-one chat.');
      if (ids.length > GROUP_MEMBERS_MAX) fail(`A group has at most ${GROUP_MEMBERS_MAX} people.`);
      for (const id of ids) if (!isStaff(activeUser(d(), id))) fail('Groups are for employees only.', 403);
      const th = { id: randomUUID(), kind: 'group', title, members: ids, createdBy: u.id, createdAt: at, lastAt: at, reads: { [u.id]: at }, muted: [] };
      d().chatThreads.push(th);
      db.save();
      touch(ids);
      return view(u, th);
    }
    fail('Choose a person, an office or the people of a group.');
  }, { ...opts, body: { to: t.str(80), office: t.oneOf(...OFFICE_IDS), person: t.str(80), title: t.str(200), members: t.arr(t.str(80), GROUP_MEMBERS_MAX) } });

  // One conversation and its messages. before / after: a message id, for older or newer messages.
  route('GET', '/api/me/chat/:id', 'me', ({ user: u, params, query }) => {
    noApplicants(u);
    ensure();
    const s = settings();
    const th = threadFor(u, params.id);
    const all = messagesOf(th.id);
    const limit = Math.min(PAGE_MAX, Math.max(1, Number.parseInt(query.limit, 10) || PAGE_DEFAULT));
    let list;
    let more = false;
    if (query.after) {
      const i = all.findIndex((m) => m.id === query.after);
      list = i < 0 ? all.slice(-limit) : all.slice(i + 1);
    } else {
      const end = query.before ? Math.max(0, all.findIndex((m) => m.id === query.before)) : all.length;
      const start = Math.max(0, end - limit);
      list = all.slice(start, end);
      more = start > 0;
    }
    const now = Date.now();
    const typingNow = [...(typing.get(th.id) || new Map())].filter(([id, until]) => id !== u.id && until > now).map(([id]) => name(id));
    const out = { thread: view(u, th), messages: list.map((m) => messageView(u, th, m, s)), more, typing: typingNow };
    if (th.kind === 'group' || th.kind === 'class') out.members = memberIds(d(), th).map((id) => ({ id, name: name(id), role: roleLabel(d().users.find((x) => x.id === id)) })).sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }, opts);

  route('POST', '/api/me/chat/:id/messages', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    ensure();
    hit('chat', u.id, 'You are sending messages very fast. Wait a moment, then try again.');
    const s = settings();
    const text = cleanText(body.text);
    const fileIds = [...new Set(body.files || [])];
    if (!text && !fileIds.length) fail('Write a message first.');
    if (text.length > CHAT_TEXT_MAX) fail(`A message is at most ${CHAT_TEXT_MAX} characters.`);
    if (fileIds.length > FILES_PER_MESSAGE) fail(`A message has at most ${FILES_PER_MESSAGE} files.`);
    const th = threadFor(u, params.id);
    const block = postBlock(d(), u, th, s, today());
    if (block) fail(block, 403);
    if (fileIds.length && !s.files) fail('Files in chat are switched off by the school.', 403);
    sweepPending();
    const files = fileIds.map((id) => {
      const x = pending.get(id);
      if (!x || x.owner !== u.id || x.threadId !== th.id) fail('A file was not found. It may have waited too long: attach it again.');
      return x;
    });
    for (const x of files) pending.delete(x.id);
    persist(th);
    // Each message in a conversation is later than the one before (read marks compare times).
    let at = nowIso();
    if (th.lastAt && at <= th.lastAt) at = new Date(Date.parse(th.lastAt) + 1).toISOString();
    const m = { id: randomUUID(), threadId: th.id, userId: u.id, at };
    setContent(m, { text, files: files.map((x) => x.file) });
    if (th.kind === 'office' && th.personId !== u.id) m.office = th.officeId;
    d().chatMessages.push(m);
    th.lastAt = at;
    th.reads = { ...(th.reads || {}), [u.id]: at };
    typing.get(th.id)?.delete(u.id);
    db.save();
    touch(memberIds(d(), th));
    return messageView(u, th, m, s);
  }, { ...opts, body: { text: t.str(CHAT_TEXT_MAX * 2), files: t.arr(t.str(80), FILES_PER_MESSAGE) } });

  // A file for the message being written: checked from its bytes against the school's kinds and size,
  // then kept encrypted until the message is sent (or for 30 minutes). data: the file in base64.
  route('POST', '/api/me/chat/:id/files', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    ensure();
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const s = settings();
    if (!s.files || !blobs) fail('Files in chat are switched off by the school.', 403);
    const th = threadFor(u, params.id);
    const block = postBlock(d(), u, th, s, today());
    if (block) fail(block, 403);
    sweepPending();
    if ([...pending.values()].filter((x) => x.owner === u.id).length >= PENDING_PER_PERSON) fail('Send the files you attached first, or remove some.');
    const name = clip(body.name, 200) || 'file';
    const data = typeof body.data === 'string' ? body.data : '';
    if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail('The file could not be read. Attach it again.');
    const buf = Buffer.from(data, 'base64');
    if (!buf.length) fail(`${name} is empty.`);
    if (buf.length > s.maxFileMB * 1048576) fail(`${name} is larger than ${s.maxFileMB} MB, the most a chat file may be.`);
    // Quotas: this person's files in the last 24 hours, and all chat files on the server.
    const dayAgo = new Date(Date.now() - 86400000).toISOString();
    let mine = 0;
    let total = 0;
    for (const x of pending.values()) {
      total += x.file.size;
      if (x.owner === u.id) mine += x.file.size;
    }
    for (const m of d().chatMessages) {
      total += m.bytes || 0;
      if (m.userId === u.id && m.at > dayAgo) mine += m.bytes || 0;
    }
    if (mine + buf.length > s.filesPerDayMB * 1048576) fail(`You have sent ${Math.round(mine / 1048576)} MB of files in the last 24 hours; the school allows ${s.filesPerDayMB} MB a day. Try again later, or share a big file from ATLAS Documents.`, 429);
    if (total + buf.length > s.filesTotalGB * 1073741824) fail('Chat has no room for more files on the server. Tell an administrator.', 507);
    const c = checkFile(buf, name, s.fileFamilies);
    if (!c.ok) fail(String(c.reason).replace(/web pages and svg, and office files/, 'web pages and SVG, and Office files').replace(/\bCORE\b/g, 'ATLAS').replace(/ An administrator can allow them in Document control\./, ' An administrator can allow them under System → Chat.'));
    const { blobId, sha256, size } = blobs.put(buf);
    const id = randomUUID();
    const file = { id: blobId, name: c.name, ext: c.ext, family: c.family, mime: c.mime, size, sha256 };
    pending.set(id, { id, owner: u.id, threadId: th.id, file, at: Date.now() });
    return { id, name: c.name, size, family: c.family, ext: c.ext, preview: PREVIEW_EXTS.includes(c.ext) };
  }, { ...opts, body: { name: t.str(400), data: t.str(Math.ceil((10 * 1048576 * 4) / 3) + 8) } });
  // Taken off before sending.
  route('DELETE', '/api/me/chat/uploads/:pid', 'me', ({ user: u, params }) => {
    const x = pending.get(params.pid);
    if (x && x.owner === u.id) (pending.delete(x.id), dropFile(x.file));
    return { ok: true };
  }, opts);
  // A file of a message in a conversation this person is in. Pictures are shown in the conversation;
  // every file is sent as a download, never run, and kept by the browser only for this person.
  route('GET', '/api/me/chat/files/:mid/:fid', 'me', ({ user: u, params, ip, query }) => {
    noApplicants(u);
    ensure();
    const m = d().chatMessages.find((x) => x.id === params.mid);
    if (!m || m.removedAt) fail('File not found.', 404);
    threadFor(u, m.threadId);
    const f = content(m).files.find((x) => x.id === params.fid);
    if (!f || !blobs) fail('File not found.', 404);
    const release = downloads ? downloads.enter({ user: u, ip }, f.size) : () => {};
    try {
      const data = blobs.get(f.id, f.sha256);
      return {
        raw: data, type: f.mime, release,
        headers: {
          // A picture opened in full (view=1) shows in the tab; every other file, and every other way, downloads.
          'Content-Disposition': contentDisposition(query.view === '1' && PREVIEW_EXTS.includes(f.ext) && f.family === 'image' ? 'inline' : 'attachment', f.name),
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'X-Content-Type-Options': 'nosniff', 'X-Download-Options': 'noopen', 'Cache-Control': 'private, no-store', // never kept by the browser: shared computers, and files removed later 'Cross-Origin-Resource-Policy': 'same-origin',
        },
      };
    } catch (err) {
      release();
      if (err instanceof BlobError) fail(err.code === 'missing' ? 'File not found.' : 'This file could not be read.', err.code === 'missing' ? 404 : 500);
      throw err;
    }
  }, opts);

  // A reaction: one per person on a message; the same one again takes it off. emoji '' takes it off.
  route('PUT', '/api/me/chat/messages/:mid/react', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    ensure();
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const m = d().chatMessages.find((x) => x.id === params.mid);
    if (!m) fail('Message not found.', 404);
    const th = threadFor(u, m.threadId);
    if (m.removedAt) fail('This message was removed.');
    const s = settings();
    const block = postBlock(d(), u, th, s, today());
    if (block) fail(block, 403);
    const had = REACTIONS.find((e) => (m.reactions?.[e] || []).includes(u.id)) || '';
    const next = body.emoji && body.emoji !== had ? body.emoji : '';
    const reactions = {};
    for (const e of REACTIONS) {
      const ids = (m.reactions?.[e] || []).filter((id) => id !== u.id);
      if (e === next) ids.push(u.id);
      if (ids.length) reactions[e] = ids;
    }
    if (Object.keys(reactions).length) m.reactions = reactions;
    else delete m.reactions;
    db.save();
    touch(memberIds(d(), th));
    return messageView(u, th, m, s);
  }, { ...opts, body: { emoji: t.oneOf('', ...REACTIONS) } });

  // Read up to the message the screen showed last (upTo: its id), else up to the last one.
  route('PUT', '/api/me/chat/:id/read', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const th = threadFor(u, params.id);
    const list = messagesOf(th.id);
    const last = (body.upTo ? list.find((m) => m.id === body.upTo) : list.at(-1))?.at;
    if (last && (th.reads?.[u.id] || '') < last) {
      persist(th);
      th.reads = { ...(th.reads || {}), [u.id]: last };
      db.save();
      touch(th.kind === 'direct' ? memberIds(d(), th) : [u.id]); // the other person sees "Seen"
    }
    return { unread: totalUnread(u) };
  }, { ...opts, body: { upTo: t.str(80) } });

  route('PUT', '/api/me/chat/:id/mute', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const th = persist(threadFor(u, params.id));
    const set = new Set(th.muted || []);
    if (Boolean(body.muted) !== set.has(u.id)) {
      if (body.muted) set.add(u.id);
      else set.delete(u.id);
      th.muted = [...set];
      db.save();
      touch([u.id]);
    }
    return view(u, th);
  }, { ...opts, body: { muted: t.bool() } });

  // Someone is typing: shown to the others for a few seconds.
  route('POST', '/api/me/chat/:id/typing', 'me', ({ user: u, params }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const th = threadFor(u, params.id);
    if (postBlock(d(), u, th, settings(), today())) return { ok: false };
    const now = Date.now();
    const map = typing.get(th.id) || new Map();
    typing.set(th.id, map);
    for (const [id, until] of map) if (until <= now) map.delete(id);
    const fresh = (map.get(u.id) || 0) - now < TYPING_MS - 2500; // tell the others at most every 2.5 s
    map.set(u.id, now + TYPING_MS);
    // Shown to the others in chats of up to 12 people; a big class chat does not wake every tab for it.
    const others = memberIds(d(), th).filter((id) => id !== u.id);
    if (fresh && others.length < 12) touch(others);
    return { ok: true };
  }, opts);

  // A class chat: the teacher lets students post, or posts alone.
  route('PUT', '/api/me/chat/:id/class', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const th = threadFor(u, params.id);
    if (th.kind !== 'class' || section(th.sectionId)?.teacherId !== u.id) fail('Only the class\'s teacher changes this.', 403);
    if ((th.studentsCanPost !== false) !== (body.studentsCanPost !== false)) {
      persist(th);
      th.studentsCanPost = body.studentsCanPost !== false;
      db.save();
      touch(memberIds(d(), th));
    }
    return view(u, th);
  }, { ...opts, body: { studentsCanPost: t.bool() } });

  // A group: its maker renames it and adds or removes people; anyone may leave.
  route('PUT', '/api/me/chat/:id/group', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const th = threadFor(u, params.id);
    if (th.kind !== 'group') fail('This is not a group.');
    const before = new Set(th.members);
    if (body.leave) {
      th.members = th.members.filter((id) => id !== u.id);
      if (th.createdBy === u.id) th.createdBy = th.members.find((id) => activeUser(d(), id)) || null; // the group passes to someone still in it
      db.save();
      touch([...before]);
      return { left: true };
    }
    if (th.createdBy !== u.id) fail('Only the person who made the group changes it.', 403);
    const title = body.title != null ? clip(body.title, GROUP_TITLE_MAX) : th.title;
    if (!title) fail('Give the group a name.');
    const add = (body.add || []).filter((id) => !before.has(id));
    for (const id of add) if (!isStaff(activeUser(d(), id))) fail('Groups are for employees only.', 403);
    const remove = new Set((body.remove || []).filter((id) => id !== u.id));
    const next = [...th.members.filter((id) => !remove.has(id)), ...new Set(add)];
    if (next.length > GROUP_MEMBERS_MAX) fail(`A group has at most ${GROUP_MEMBERS_MAX} people.`);
    th.title = title; // everything checked: only now is anything changed
    th.members = next;
    db.save();
    touch([...before, ...next]);
    return view(u, th);
  }, { ...opts, body: { title: t.str(200), add: t.arr(t.str(80), GROUP_MEMBERS_MAX), remove: t.arr(t.str(80), GROUP_MEMBERS_MAX), leave: t.bool() } });

  const ownMessage = (u, id) => {
    const m = d().chatMessages.find((x) => x.id === id);
    if (!m) fail('Message not found.', 404);
    const th = threadFor(u, m.threadId);
    return { m, th };
  };
  route('PUT', '/api/me/chat/messages/:mid', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const s = settings();
    const { m, th } = ownMessage(u, params.mid);
    if (!messageView(u, th, m, s).canEdit) fail(s.editMinutes ? `You can change your own messages for ${s.editMinutes} minutes after sending them.` : 'Messages cannot be changed.', 403);
    const text = cleanText(body.text);
    if (!text) fail('Write a message first.');
    if (text.length > CHAT_TEXT_MAX) fail(`A message is at most ${CHAT_TEXT_MAX} characters.`);
    const was = content(m);
    if (text !== was.text) {
      setContent(m, { text, files: was.files });
      m.editedAt = nowIso();
      db.save();
      touch(memberIds(d(), th));
    }
    return messageView(u, th, m, s);
  }, { ...opts, body: { text: t.str(CHAT_TEXT_MAX * 2) } });
  // Removed: the sender (within the edit time), or a class's teacher in its chat.
  route('DELETE', '/api/me/chat/messages/:mid', 'me', ({ user: u, params }) => {
    noApplicants(u);
    hit('chatOther', u.id, 'Too many chat requests. Wait a moment, then try again.');
    ensure();
    const s = settings();
    const { m, th } = ownMessage(u, params.mid);
    if (!messageView(u, th, m, s).canRemove) fail('You cannot remove this message.', 403);
    m.removedAt = nowIso();
    m.removedBy = m.userId === u.id ? 'sender' : 'teacher';
    delete m.reactions;
    dropFiles(m); // its files go from the server too
    setContent(m, { text: '', files: [] });
    db.save();
    touch(memberIds(d(), th));
    return messageView(u, th, m, s);
  }, opts);

  // A message someone finds abusive or unsafe goes to the administrators, with the five before it.
  route('POST', '/api/me/chat/messages/:mid/report', 'me', ({ user: u, params, body }) => {
    noApplicants(u);
    ensure();
    hit('chatReport', u.id, 'You reported several messages just now. Wait a while, then try again.');
    const { m, th } = ownMessage(u, params.mid);
    if (m.userId === u.id || m.removedAt) fail('You cannot report this message.');
    if (d().chatReports.some((r) => r.messageId === m.id && r.reporterId === u.id)) fail('You already reported this message. An administrator looks at every report.');
    const list = messagesOf(th.id);
    const i = list.indexOf(m);
    const context = list.slice(Math.max(0, i - CONTEXT), i).map((x) => ({ author: name(x.userId), text: x.removedAt ? '(removed)' : [content(x).text, ...content(x).files.map((f) => `📎 ${f.name}`)].filter(Boolean).join('\n'), at: x.at }));
    const reason = clip(body.reason, REPORT_REASON_MAX);
    const at = nowIso();
    const r = {
      id: randomUUID(), messageId: m.id, threadId: th.id, reporterId: u.id, reason, at, status: 'open',
      snapshot: { author: name(m.userId), authorId: m.userId, text: [content(m).text, ...content(m).files.map((f) => `📎 ${f.name}`)].filter(Boolean).join('\n'), at: m.at, where: view(u, th).title, kind: th.kind, context },
    };
    d().chatReports.push(r);
    const admins = d().users.filter((x) => x.role === 'admin' && x.status === 'active').map((x) => x.id);
    notify(d(), admins, { system: 'chat', kind: 'chat.reported', title: `${u.name} reported a message in a chat`, body: reason ? `Reason: ${reason}` : 'Open it to decide whether it stays', link: '/admin#/system/chat' }, { actorId: u.id, at });
    db.save();
    return { ok: true };
  }, { ...opts, body: { reason: t.str(REPORT_REASON_MAX * 2) } });

  // ----- System → Chat: the administrators' switches and the reported messages -----
  const adminOnly = (u) => {
    if (u?.role !== 'admin') fail('System → Chat is for administrators.', 403);
  };
  route('GET', '/api/system/chat', 'admin', ({ user: u }) => {
    adminOnly(u);
    ensure();
    const reports = d().chatReports.slice().sort((a, b) => (b.status === 'open') - (a.status === 'open') || b.at.localeCompare(a.at)).slice(0, 200)
      .map((r) => ({ ...r, reporter: name(r.reporterId), closedByName: r.closedBy ? name(r.closedBy) : null, messageRemoved: Boolean(d().chatMessages.find((m) => m.id === r.messageId)?.removedAt) }));
    const kinds = {};
    for (const th of d().chatThreads) kinds[th.kind] = (kinds[th.kind] || 0) + 1;
    return { settings: settings(), reports, open: reports.filter((r) => r.status === 'open').length, totals: { conversations: d().chatThreads.length, messages: d().chatMessages.length, kinds } };
  }, opts);
  const SETTINGS_BODY = { ...Object.fromEntries(CHAT_SWITCHES.map(([k]) => [k, t.bool()])), offices: t.obj(Object.fromEntries(OFFICE_IDS.map((id) => [id, t.bool()]))), editMinutes: t.int(0, 1440), maxFileMB: t.int(1, 10), filesPerDayMB: t.int(DAY_MB_RANGE[0], DAY_MB_RANGE[1]), filesTotalGB: t.int(TOTAL_GB_RANGE[0], TOTAL_GB_RANGE[1]), fileFamilies: t.arr(t.oneOf(...CHAT_FILE_CHOICES.map(([id]) => id)), CHAT_FILE_CHOICES.length) };
  route('PUT', '/api/system/chat/settings', 'admin', ({ user: u, body }) => {
    adminOnly(u);
    d().chatSettings = mergeChatSettings({ ...settings(), ...body, offices: { ...settings().offices, ...(body.offices || {}) } });
    db.save();
    touch(d().users.map((x) => x.id)); // every open tab reloads its list
    return d().chatSettings;
  }, { body: SETTINGS_BODY });
  // Decide on a report: keep the message, or remove it (from everyone's view; the report keeps its text).
  route('PUT', '/api/system/chat/reports/:rid', 'admin', ({ user: u, params, body }) => {
    adminOnly(u);
    ensure();
    const r = d().chatReports.find((x) => x.id === params.rid) || fail('Report not found.', 404);
    if (!['keep', 'remove'].includes(body.decision)) fail('Keep the message or remove it.');
    const at = nowIso();
    if (body.decision === 'remove') {
      const m = d().chatMessages.find((x) => x.id === r.messageId);
      if (m && !m.removedAt) {
        m.removedAt = at;
        m.removedBy = 'admin';
        delete m.reactions;
        dropFiles(m);
        setContent(m, { text: '', files: [] });
        const th = d().chatThreads.find((x) => x.id === m.threadId);
        if (th) touch(memberIds(d(), th));
      }
      // Every open report of the same message is settled with it.
      for (const x of d().chatReports) if (x.messageId === r.messageId && x.status === 'open') Object.assign(x, { status: 'removed', closedBy: u.id, closedAt: at, note: clip(body.note, REPORT_REASON_MAX) });
    }
    Object.assign(r, { status: body.decision === 'remove' ? 'removed' : 'kept', closedBy: u.id, closedAt: at, note: clip(body.note, REPORT_REASON_MAX) });
    db.save();
    return { ...r, reporter: name(r.reporterId), closedByName: name(u.id) };
  }, { body: { decision: t.oneOf('keep', 'remove'), note: t.str(REPORT_REASON_MAX * 2) } });

  // Files on disk that no message (or pending upload) refers to: left by a restart with uploads not yet
  // sent, a restore, the demo going, or an account that went. Removed at start-up and every hour.
  // At a restore they are set aside for 30 days instead (server/set-aside.js), so it can be undone.
  const aside = asideOf(filesDir);
  function sweepOrphans({ keep = false } = {}) {
    if (!blobs || !fs.existsSync(filesDir)) return 0;
    const used = new Set([...pending.values()].map((x) => x.file.id));
    for (const m of d().chatMessages || []) for (const f of content(m).files) used.add(f.id);
    let n = 0;
    for (const sub of fs.readdirSync(filesDir)) {
      const subDir = path.join(filesDir, sub);
      if (!/^[0-9a-f]{2}$/.test(sub) || !fs.statSync(subDir).isDirectory()) continue;
      for (const f of fs.readdirSync(subDir)) {
        const id = f.replace(/\.part$/, '');
        if (/^[0-9a-f]{32}$/.test(id) && !used.has(id) && (f === id || Date.now() - fs.statSync(path.join(subDir, f)).mtimeMs > 3600000)) {
          try {
            if (keep && f === id) setAside(aside, id, path.join(subDir, f));
            else fs.rmSync(path.join(subDir, f), { force: true });
            n++;
          } catch {}
        }
      }
    }
    return n;
  }
  if (sealAll()) db.save(); // rows from before sealing
  setTimeout(() => {
    try {
      sweepOrphans();
    } catch {}
  }, 5000).unref?.();
  setInterval(() => {
    try {
      sweepPending();
      sweepOrphans();
      sweepAside(aside);
    } catch {}
  }, 3600000).unref?.();

  return {
    touch,
    pending: () => [...waiters.values()].reduce((n, s) => n + s.size, 0),
    sealAll,
    // After a restore: messages whose sealed content does not open here (written into the backup, moved
    // from another conversation or sender, or from another server) go; a file is kept on one message only,
    // and only while it is on this server; its type comes from its name. Then files nobody refers to go.
    afterRestore() {
      const seenBlobs = new Set();
      const keep = [];
      for (const m of d().chatMessages || []) {
        const c = content(m);
        if (c.broken) continue;
        for (const f of c.files) if (plainObj(f) && /^[0-9a-f]{32}$/.test(f.id)) takeBack(aside, f.id, path.join(filesDir, f.id.slice(0, 2), f.id));
        const files = c.files.filter((f) => plainObj(f) && /^[0-9a-f]{32}$/.test(f.id) && !seenBlobs.has(f.id) && fs.existsSync(path.join(filesDir, f.id.slice(0, 2), f.id)))
          .slice(0, FILES_PER_MESSAGE).map((f) => ({ ...f, mime: mimeOf(String(f.ext || '').toLowerCase()) || 'application/octet-stream' }));
        files.forEach((f) => seenBlobs.add(f.id));
        if (files.length !== c.files.length || files.some((f, i) => f.mime !== c.files[i]?.mime)) setContent(m, { text: c.text, files });
        if (!m.removedAt && !c.text && !files.length) continue;
        keep.push(m);
      }
      d().chatMessages = keep;
      const ids = new Set(keep.map((m) => m.id));
      d().chatReports = (d().chatReports || []).filter((r) => ids.has(r.messageId));
      sweepOrphans({ keep: true });
    },
    sweepOrphans,
    // The demo school's files: removed with the demo (before its messages go).
    removeDemoFiles() {
      for (const m of d().chatMessages || []) if (m.demo) dropFiles(m);
    },
    // A file on one demo message, so the demo shows one (pdf: server/demo.js demoPdf).
    addDemoFiles(pdf) {
      if (!blobs) return;
      const m = (d().chatMessages || []).find((x) => x.demo && x.demoFile);
      if (!m) return;
      const buf = Buffer.from(pdf('Lab report guide', ['Computer Programming 2', 'Format: PDF, your name and section on page 1.', 'Due: Friday, 5 PM.']));
      const c = checkFile(buf, 'Lab report guide.pdf', ['pdf']);
      const { blobId, sha256, size } = blobs.put(buf);
      delete m.demoFile;
      setContent(m, { text: content(m).text, files: [{ id: blobId, name: c.name, ext: c.ext, family: c.family, mime: c.mime, size, sha256 }] });
    },
  };
}

// ----- Accounts that go, demo data, backups -----
// An account that goes: out of every group, its read marks and mutes go; its messages stay in the
// conversations they were part of (shown as "Former account").
export function forgetChatUser(data, userId) {
  // Their help-desk conversations with the offices go whole (their files are removed by the next sweep).
  const theirs = new Set((data.chatThreads || []).filter((th) => th.kind === 'office' && th.personId === userId).map((th) => th.id));
  if (theirs.size) {
    data.chatThreads = data.chatThreads.filter((th) => !theirs.has(th.id));
    data.chatMessages = (data.chatMessages || []).filter((m) => !theirs.has(m.threadId));
    const left = new Set(data.chatMessages.map((m) => m.id));
    data.chatReports = (data.chatReports || []).filter((r) => left.has(r.messageId));
  }
  for (const th of data.chatThreads || []) {
    if (th.kind === 'group') th.members = (th.members || []).filter((id) => id !== userId);
    if (th.reads) delete th.reads[userId];
    if (th.muted) th.muted = th.muted.filter((id) => id !== userId);
  }
  data.chatThreads = (data.chatThreads || []).filter((th) => th.kind !== 'group' || th.members.length);
  for (const m of data.chatMessages || []) {
    if (!m.reactions) continue;
    for (const e of Object.keys(m.reactions)) {
      m.reactions[e] = m.reactions[e].filter((id) => id !== userId);
      if (!m.reactions[e].length) delete m.reactions[e];
    }
    if (!Object.keys(m.reactions).length) delete m.reactions;
  }
}

export function removeChatDemo(data) {
  const demoThreads = new Set((data.chatThreads || []).filter((th) => th.demo).map((th) => th.id));
  data.chatMessages = (data.chatMessages || []).filter((m) => !m.demo && !demoThreads.has(m.threadId));
  data.chatThreads = (data.chatThreads || []).filter((th) => !th.demo);
  const ids = new Set(data.users.map((u) => u.id));
  const messages = new Set(data.chatMessages.map((m) => m.id));
  data.chatReports = (data.chatReports || []).filter((r) => !r.demo && messages.has(r.messageId) && ids.has(r.reporterId));
  for (const id of [...new Set(data.chatThreads.flatMap((th) => [...(th.members || []), ...Object.keys(th.reads || {})]))]) if (!ids.has(id)) forgetChatUser(data, id);
}

// The demo school: a few conversations between the demo accounts, worded as people write.
export function addChatDemo(data, nowMs = Date.now()) {
  removeChatDemo(data);
  const byName = (username) => data.users.find((u) => u.demo && u.username === username && u.status === 'active') || null;
  const at = (minutesAgo) => new Date(nowMs - minutesAgo * 60000).toISOString();
  const say = (th, who, minutesAgo, text, extra = {}) => {
    if (!who) return null;
    const m = { id: randomUUID(), threadId: th.id, userId: who.id, text, at: at(minutesAgo), demo: true, ...extra };
    data.chatMessages.push(m);
    if (!th.lastAt || th.lastAt < m.at) th.lastAt = m.at;
    return m;
  };
  const thread = (row) => {
    const th = { createdAt: at(60 * 24 * 3), lastAt: null, reads: {}, muted: [], demo: true, ...row };
    data.chatThreads.push(th);
    return th;
  };
  const readAll = (th, ...people) => {
    for (const p of people) if (p && th.lastAt) th.reads[p.id] = th.lastAt;
  };
  const teacher = byName('teacher.demo');
  const student = byName('student.demo');
  const registrar = byName('registrar.demo');
  const hr = byName('hr.demo');
  const payroll = byName('payroll.demo');
  const dean = byName('dean.demo');

  // A student and their teacher.
  if (teacher && student) {
    const th = thread({ id: directId(teacher.id, student.id), kind: 'direct', members: [teacher.id, student.id].sort(), createdBy: student.id });
    say(th, student, 300, 'Good morning po, Sir/Ma\'am. May I ask if the lab report can be handed in as a PDF instead of a Word file?');
    say(th, teacher, 280, 'Good morning. Yes, a PDF is fine. Put your name and section on the first page.');
    say(th, student, 275, 'Noted po, thank you!');
    say(th, teacher, 30, 'Reminder: the deadline is Friday at 5 PM. The submission page closes then.');
    readAll(th, teacher);
    th.reads[student.id] = at(275);
  }
  // A class chat for one of the teacher's sections, with the demo student in it.
  const sec = teacher && data.sections.find((s) => s.teacherId === teacher.id && data.enrollments.some((e) => e.sectionId === s.id && e.studentId === student?.id && e.status === 'enrolled'));
  if (sec) {
    const th = thread({ id: classId(sec.id), kind: 'class', sectionId: sec.id, createdBy: teacher.id, studentsCanPost: true });
    const classmates = data.enrollments.filter((e) => e.sectionId === sec.id && e.status === 'enrolled' && e.studentId !== student?.id).map((e) => data.users.find((u) => u.id === e.studentId)).filter((u) => u?.status === 'active');
    say(th, teacher, 60 * 26, 'Welcome to our class chat. Questions about lessons and activities are welcome here; for personal matters, message me directly.');
    say(th, classmates[0], 60 * 25, 'Thank you po! Is the quiz on Thursday open book?');
    say(th, teacher, 60 * 24, 'No, it is closed book. It covers lessons 1 to 3.');
    const welcome = data.chatMessages.at(-1);
    say(th, teacher, 60 * 23, 'Here is the guide for the lab report.', { demoFile: true });
    say(th, student, 90, 'Will the slides for lesson 3 be uploaded under Resources?');
    const up = say(th, teacher, 45, 'Yes, they are up now.');
    if (up) up.reactions = { '👍': [student?.id, classmates[0]?.id].filter(Boolean), '🙏': [classmates[1]?.id].filter(Boolean) };
    if (welcome && classmates[0]) welcome.reactions = { '❤️': [classmates[0].id] };
    say(th, classmates[1], 12, 'Thank you, Sir/Ma\'am!');
    readAll(th, teacher);
  }
  // A student writes to the registrar's office.
  if (student && registrar) {
    const th = thread({ id: officeThreadId('registrar', student.id), kind: 'office', officeId: 'registrar', personId: student.id, campusId: campusOfPerson(student), createdBy: student.id });
    say(th, student, 60 * 6, 'Hello po. I requested a copy of my grades last week. How do I know when it is ready?');
    say(th, registrar, 60 * 5, 'Hello! You will get a notice under the bell when it is ready for release, and it also shows under My requests in Academic.', { office: 'registrar' });
    readAll(th, student, registrar);
  }
  // Two employees.
  if (hr && payroll) {
    const th = thread({ id: directId(hr.id, payroll.id), kind: 'direct', members: [hr.id, payroll.id].sort(), createdBy: payroll.id });
    say(th, payroll, 50, 'Hi, the new appointees this month: are their records complete? I need their TIN and bank details before the run.');
    say(th, hr, 20, 'Two are still missing their TIN. I will send them a reminder today.');
    readAll(th, hr);
  }
  // An employee group.
  const group = [hr, payroll, dean, registrar].filter(Boolean);
  if (group.length >= 3) {
    const th = thread({ id: randomUUID(), kind: 'group', title: 'Opening of classes', members: group.map((u) => u.id), createdBy: (registrar || group[0]).id });
    say(th, registrar || group[0], 60 * 30, 'For the opening of classes: enrollment closes on the 15th. Please send your offices\' schedules for the week.');
    say(th, dean || group[1], 60 * 29, 'The college schedule is final. I will post it in Documents.');
    say(th, hr || group[2], 60 * 4, 'HR\'s orientation for new faculty is on the first Monday, 9 AM.');
    readAll(th, ...group.slice(0, 2));
  }
  // Every other demo account's conversations, and reported messages for System → Chat (server/documents-demo.js).
  moreChatDemo(data, { byName, thread, say, readAll, at, directId, officeThreadId, classId, uuid: randomUUID });
}

// A backup's chat: rows of the right shape for accounts in it are kept; anything else is left out.
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const isIso = (v) => typeof v === 'string' && ISO_RE.test(v);
const plainObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export function restoreChat(data) {
  const users = new Set(data.users.map((u) => u.id));
  const sections = new Set(data.sections.map((s) => s.id));
  const threads = [];
  const seen = new Set();
  for (const th of Array.isArray(data.chatThreads) ? data.chatThreads : []) {
    if (!plainObj(th) || typeof th.id !== 'string' || !ID_RE.test(th.id) || seen.has(th.id)) continue;
    const base = { id: th.id, kind: th.kind, createdBy: users.has(th.createdBy) ? th.createdBy : null, createdAt: isIso(th.createdAt) ? th.createdAt : null, lastAt: isIso(th.lastAt) ? th.lastAt : null };
    base.reads = Object.fromEntries(Object.entries(plainObj(th.reads) ? th.reads : {}).filter(([id, v]) => users.has(id) && isIso(v)));
    base.muted = Array.isArray(th.muted) ? th.muted.filter((id) => users.has(id)) : [];
    if (th.demo === true) base.demo = true;
    if (th.kind === 'direct') {
      // Two accounts, at least one still at the school (the other may have been deleted since).
      const members = Array.isArray(th.members) ? th.members.filter((id) => typeof id === 'string' && ID_RE.test(id)) : [];
      if (members.length !== 2 || !members.some((id) => users.has(id)) || th.id !== directId(members[0], members[1])) continue;
      base.members = members.slice().sort();
    } else if (th.kind === 'group') {
      const members = Array.isArray(th.members) ? [...new Set(th.members.filter((id) => isStaff(data.users.find((u) => u.id === id))))].slice(0, GROUP_MEMBERS_MAX) : [];
      const title = clip(th.title, GROUP_TITLE_MAX);
      if (!members.length || !title) continue;
      Object.assign(base, { members, title });
    } else if (th.kind === 'class') {
      if (!sections.has(th.sectionId) || th.id !== classId(th.sectionId)) continue;
      Object.assign(base, { sectionId: th.sectionId, studentsCanPost: th.studentsCanPost !== false });
    } else if (th.kind === 'office') {
      if (!officeOf(th.officeId) || !users.has(th.personId) || th.id !== officeThreadId(th.officeId, th.personId)) continue;
      Object.assign(base, { officeId: th.officeId, personId: th.personId, campusId: typeof th.campusId === 'string' ? th.campusId : null });
    } else continue;
    seen.add(th.id);
    threads.push(base);
  }
  const threadIds = new Set(threads.map((x) => x.id));
  const msgIds = new Set();
  const messages = [];
  for (const m of Array.isArray(data.chatMessages) ? data.chatMessages : []) {
    if (!plainObj(m) || typeof m.id !== 'string' || !ID_RE.test(m.id) || msgIds.has(m.id) || !threadIds.has(m.threadId) || typeof m.userId !== 'string' || !ID_RE.test(m.userId) || !isIso(m.at)) continue;
    // Only sealed content is taken (the server checks it opens, after the restore: registerChatRoutes
    // afterRestore); readable text or file lists in a backup are never trusted.
    if (typeof m.sealed !== 'string' || m.sealed.length > 60000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(m.sealed)) continue;
    const row = { id: m.id, threadId: m.threadId, userId: m.userId, sealed: m.sealed, at: m.at };
    if (Number.isInteger(m.bytes) && m.bytes > 0) row.bytes = m.bytes;
    if (isIso(m.editedAt)) row.editedAt = m.editedAt;
    if (isIso(m.removedAt)) Object.assign(row, { removedAt: m.removedAt, removedBy: ['sender', 'teacher', 'admin'].includes(m.removedBy) ? m.removedBy : 'sender' });
    if (OFFICE_IDS.includes(m.office)) row.office = m.office;
    if (m.demo === true) row.demo = true;
    if (plainObj(m.reactions) && !m.removedAt) {
      const r = {};
      for (const e of REACTIONS) {
        const ids = Array.isArray(m.reactions[e]) ? [...new Set(m.reactions[e].filter((id) => users.has(id)))] : [];
        if (ids.length) r[e] = ids;
      }
      if (Object.keys(r).length) row.reactions = r;
    }
    msgIds.add(m.id);
    messages.push(row);
  }
  const reports = [];
  for (const r of Array.isArray(data.chatReports) ? data.chatReports : []) {
    if (!plainObj(r) || typeof r.id !== 'string' || !ID_RE.test(r.id) || !users.has(r.reporterId) || !isIso(r.at) || !plainObj(r.snapshot) || !msgIds.has(r.messageId)) continue;
    const s = r.snapshot;
    reports.push({
      id: r.id, messageId: String(r.messageId || ''), threadId: String(r.threadId || ''), reporterId: r.reporterId, reason: clip(r.reason, REPORT_REASON_MAX), at: r.at,
      status: ['open', 'kept', 'removed'].includes(r.status) ? r.status : 'open',
      ...(users.has(r.closedBy) ? { closedBy: r.closedBy } : {}), ...(isIso(r.closedAt) ? { closedAt: r.closedAt } : {}), ...(r.note ? { note: clip(r.note, REPORT_REASON_MAX) } : {}),
      snapshot: {
        author: clip(s.author, 200), authorId: String(s.authorId || ''), text: cleanText(s.text).slice(0, CHAT_TEXT_MAX), at: isIso(s.at) ? s.at : r.at, where: clip(s.where, 200), kind: clip(s.kind, 20),
        context: (Array.isArray(s.context) ? s.context : []).slice(0, CONTEXT).filter(plainObj).map((c) => ({ author: clip(c.author, 200), text: cleanText(c.text).slice(0, CHAT_TEXT_MAX), at: isIso(c.at) ? c.at : r.at })),
      },
      ...(r.demo === true ? { demo: true } : {}),
    });
  }
  data.chatThreads = threads;
  data.chatMessages = messages;
  data.chatReports = reports;
  data.chatSettings = mergeChatSettings(data.chatSettings);
}

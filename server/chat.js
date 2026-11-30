// Chat: messages between people in CORE, ported from Lancaster ATLAS (lms/server/chat.js). The chat
// button in the top bar of every module, and the Chat page of its own at /chat/ (public/js/chat.js).
// Who may write to whom follows the company's own links (shared/chat.js): employees with each other
// (one to one and in groups), a group chat per project for the people on its member list, and each
// office (HR, Payroll, the IT Service Desk) as a help desk. The rule is checked every time a message
// is sent, so a conversation closes for writing when the link ends (an account is disabled, someone
// leaves a project, a switch is turned off) and stays to be read.
//
// Data (db.json):
//  chatThreads   { id, kind, members? (direct, group), projectId (project), officeId + personId
//                  (office), title (group), createdBy, createdAt, lastAt, membersCanPost (project),
//                  reads: { userId: iso }, muted: [userId], demo? }
//                  Ids: direct "dm-<a>-<b>" (the two account ids, sorted), project "project-<projectId>",
//                  office "office-<officeId>-<personId>", group a random id. A project's chat and an
//                  office's help desk exist from their first message, read mark or mute.
//  chatMessages  { id, threadId, userId, text, at, editedAt?, removedAt?, removedBy?, office?, demo?,
//                  files?: [{ id, name, ext, family, mime, size, sha256 }], reactions?: { emoji: [userId] } }
//                  A file is kept encrypted in data/chat-files (server/dms/blobs.js, a key of its own
//                  derived from the server key); it goes when its message is removed. The files are not
//                  in a backup (the rows are). office: the office a reply was written for.
//  chatReports   { id, messageId, threadId, reporterId, reason, at, status: open|kept|removed,
//                  closedBy?, closedAt?, note?, snapshot: { author, authorId, text, at, where, kind, context[] } }
//  chatSettings  shared/chat.js DEFAULT_CHAT_SETTINGS (Admin panel → Chat, and the Settings center).
//
// Administrators cannot read conversations: they see only what someone reported (the message and
// the five before it), and can remove it. Administrators never answer for an office, and are in a
// project's chat only when they are on its member list. Sending, reading and muting are not changes
// to the company's records, so they are not in the audit log (and never a message's text); the
// administrators' decisions and the settings are.
//
// New messages reach an open page within a second or two without a socket: each tab keeps one
// request waiting (GET /api/me/chat/wait, up to 25 s) that answers as soon as something changes for
// that person. The waits are in memory (a restart only makes each tab ask again), a few per person
// and a bounded number in all, and they do not keep an idle session alive (server/api.js).
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { createBlobStore, BlobError } from './dms/blobs.js';
import { checkFile, FAMILY } from './dms/types.js';
import { HttpError } from './util.js';
import { noAudit, diff } from './audit.js';
import { ROLES, userCan } from '../shared/roles.js';
import { moduleOn } from '../shared/modules.js';
import { OPEN_PROJECT, PROJECT_STATUS } from '../shared/projects.js';
import { notify, clip } from './notifications.js';
import {
  CHAT_TEXT_MAX, GROUP_TITLE_MAX, GROUP_MEMBERS_MAX, REPORT_REASON_MAX, CHAT_OFFICES, OFFICE_IDS, officeOf, chatRole,
  mergeChatSettings, CHAT_SWITCHES, REACTIONS, FILES_PER_MESSAGE, PREVIEW_EXTS, CHAT_FILE_CHOICES, FILE_MB_RANGE, EDIT_MINUTES_RANGE, CHAT_KINDS,
} from '../shared/chat.js';

export const WAIT_MS = 25000;
const TYPING_MS = 6000;
const WAITERS_PER_PERSON = 8;
const WAITERS_MAX = 2000; // waiting requests in all: past this, each answers after a pause instead
const PAGE_DEFAULT = 40;
const PAGE_MAX = 100;
const CONTEXT = 5; // messages before a reported one, shown with it
const SEARCH_MAX = 30;
const ID_RE = /^[A-Za-z0-9-]{1,120}$/;
const MB = 1048576;
export const CHAT_FILE_BODY = Math.ceil((FILE_MB_RANGE[1] * MB) / 3) * 4 + 64 * 1024; // server.js: the upload's body limit

const fail = (msg, status = 400) => {
  throw new HttpError(status, msg);
};
// Request fields: text of at most `max` characters, a list of ids, a yes or no.
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : v == null ? '' : fail('Send text.'));
const ids = (v, max) => {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === 'string' && x.length <= 80)) fail(`Send a list of at most ${max}.`);
  return v;
};

// A message's text: line breaks kept (at most one empty line in a row), other control characters and
// the invisible marks that reorder text (bidirectional overrides, zero-width) taken out, trimmed.
export function cleanText(v) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Someone who chats: an active account of a type with chat (not Event staff).
export const isChatter = (u) => Boolean(u) && u.active === true && chatRole(u.role);
const roleLabel = (u) => (u ? u.companyRole || ROLES[u.role]?.label || '' : '');
export const directId = (a, b) => `dm-${[a, b].sort().join('-')}`;
export const projectThreadId = (projectId) => `project-${projectId}`;
export const officeThreadId = (officeId, personId) => `office-${officeId}-${personId}`;

// ----- Who is linked to whom -----
const activeUser = (d, id) => d.users.find((u) => u.id === id && isChatter(u)) || null;

// Why `a` and `b` may write to each other one to one, or null. The same both ways.
export function pairReason(a, b, s) {
  if (!a || !b || a.id === b.id || !s.enabled || !isChatter(a) || !isChatter(b)) return null;
  return s.staff ? 'staff' : null;
}

// Who answers for an office: its account types or permission; never administrators.
export const answersFor = (u, office) => isChatter(u) && u.role !== 'admin' && Boolean(office)
  && ((office.roles || []).includes(u.role) || (office.permission ? userCan(u, office.permission) : false));
// Who may write to an office: everyone with chat but administrators.
const servedBy = (u) => isChatter(u) && u.role !== 'admin';
export function officeStaff(d, office, person) {
  return person ? d.users.filter((u) => u.id !== person.id && answersFor(u, office)) : [];
}

// A project and its chat: the people on its member list (administrators only when listed). Templates have none.
const projectOf = (d, id) => (d.pmProjects || []).find((p) => p.id === id && !p.isTemplate) || null;
const onProject = (p, u) => Boolean(p && u && p.members.some((m) => m.userId === u.id));
const managesProject = (p, u) => Boolean(p && u && p.members.some((m) => m.userId === u.id && m.role === 'manager'));

// The people in a conversation now (active accounts with chat).
export function memberIds(d, th) {
  if (th.kind === 'direct' || th.kind === 'group') return (th.members || []).filter((id) => activeUser(d, id));
  if (th.kind === 'project') {
    const p = projectOf(d, th.projectId);
    return p ? [...new Set(p.members.map((m) => m.userId))].filter((id) => activeUser(d, id)) : [];
  }
  if (th.kind === 'office') {
    const office = officeOf(th.officeId);
    const person = activeUser(d, th.personId);
    if (!office || !person) return [];
    return [person.id, ...officeStaff(d, office, person).map((u) => u.id)];
  }
  return [];
}
// May `u` open this conversation? Only while they are in it: a member of a direct or group chat,
// on the project's member list, the person or someone answering for the office. Checked per
// conversation without scanning the company (the conversation list runs it on every one).
function canSee(d, u, th) {
  if (!isChatter(u)) return false;
  if (th.kind === 'direct' || th.kind === 'group') return (th.members || []).includes(u.id);
  if (th.kind === 'project') return onProject(projectOf(d, th.projectId), u);
  if (th.kind === 'office') {
    if (th.personId === u.id) return true;
    const office = officeOf(th.officeId);
    return answersFor(u, office) && Boolean(activeUser(d, th.personId));
  }
  return false;
}

// Why `u` cannot write here now, or null when they can.
function postBlock(d, u, th, s) {
  if (!s.enabled) return 'Chat is switched off by the company.';
  if (th.kind === 'direct') {
    const other = activeUser(d, (th.members || []).find((id) => id !== u.id));
    if (!other) return 'This person\'s account is closed. You can read the conversation.';
    return pairReason(u, other, s) ? null : `You can no longer write to ${other.name}: the company's chat settings have changed. You can read the conversation.`;
  }
  if (th.kind === 'group') {
    if (!s.staffGroups || !s.staff) return 'Groups are switched off by the company. You can read the conversation.';
    return isChatter(u) ? null : 'You cannot write here.';
  }
  if (th.kind === 'project') {
    if (!s.projectChats) return 'Project chats are switched off by the company. You can read the conversation.';
    const p = projectOf(d, th.projectId);
    if (!p) return 'This project is no longer in Project Management. Its chat is kept to read.';
    if (!moduleOn(d.modules, 'projects')) return 'Project Management is turned off for the company. The chat is kept to read.';
    if (!OPEN_PROJECT.includes(p.status)) return `This project is ${String(PROJECT_STATUS[p.status] || 'closed').toLowerCase()}. Its chat is kept to read.`;
    if (!managesProject(p, u) && th.membersCanPost === false) return 'Only the project\'s managers post in this chat.';
    return null;
  }
  if (th.kind === 'office') {
    const office = officeOf(th.officeId);
    if (!office || !s.offices[office.id]) return `Chat with the ${office?.label || 'office'} is switched off by the company.`;
    if (th.personId === u.id && !officeStaff(d, office, u).length) return `Nobody works in the ${office.label} in CORE now. Your conversation is kept.`;
    return null;
  }
  return 'You cannot write here.';
}

export function registerChatRoutes(route, db, { audit, limits, secrets = null, dir = null, clock = () => new Date(), waitMs = WAIT_MS }) {
  const d = () => db.data;
  const hit = (name, key, message) => limits.hit(name, key, message);
  // Files: encrypted at rest, in data/chat-files beside db.json, with a key of their own.
  const filesDir = dir || (db.dir ? path.join(db.dir, 'chat-files') : path.join(os.tmpdir(), `core-chat-${randomUUID()}`));
  const blobs = secrets ? createBlobStore(filesDir, secrets.derive('chat.master-key')) : null;
  const dropFiles = (m) => {
    for (const f of m.files || []) {
      try {
        blobs?.remove(f.id);
      } catch {}
    }
    if (m.files) m.files = [];
  };
  // Files sent but not yet on a message (the composer uploads each as it is picked): kept 30 minutes.
  const pending = new Map(); // id -> { id, owner, threadId, file, at }
  const PENDING_MS = 30 * 60000;
  const PENDING_PER_PERSON = 12;
  function sweepPending() {
    const old = Date.now() - PENDING_MS;
    for (const [id, x] of pending) if (x.at < old) (pending.delete(id), dropFiles({ files: [x.file] }));
  }
  const nowIso = () => clock().toISOString();
  const settings = () => mergeChatSettings(d().chatSettings);
  const name = (id) => d().users.find((u) => u.id === id)?.name || 'Former account';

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
  let waiting = 0;
  const changedAt = new Map(); // userId -> ms of the last change for them
  const typing = new Map(); // threadId -> Map(userId -> until ms)
  function touch(list) {
    const ms = Date.now();
    for (const id of new Set(list)) {
      changedAt.set(id, ms);
      for (const wake of waiters.get(id) || []) wake();
    }
  }

  // ----- The conversations someone is in -----
  // Real rows, and a project chat for each open project they are on (made at its first message, read mark or mute).
  function threadsOf(u) {
    const s = settings();
    const out = [];
    const have = new Set();
    for (const th of d().chatThreads) {
      if (th.kind === 'project' && !s.projectChats && !messagesOf(th.id).length) continue;
      if (!canSee(d(), u, th)) continue;
      out.push(th);
      have.add(th.id);
    }
    if (s.enabled && s.projectChats && moduleOn(d().modules, 'projects')) {
      for (const p of d().pmProjects || []) {
        if (p.isTemplate || !OPEN_PROJECT.includes(p.status) || !onProject(p, u)) continue;
        const id = projectThreadId(p.id);
        if (have.has(id)) continue;
        have.add(id);
        out.push({ id, kind: 'project', projectId: p.id, createdAt: null, lastAt: null, membersCanPost: true, reads: {}, muted: [], virtual: true });
      }
    }
    return out;
  }
  // A conversation by id that `u` may open (a project's chat or an office's help desk is made when needed).
  function threadFor(u, id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) fail('Conversation not found.', 404);
    let th = d().chatThreads.find((x) => x.id === id);
    if (!th && id.startsWith('project-')) {
      const p = projectOf(d(), id.slice(8));
      if (p) th = { id, kind: 'project', projectId: p.id, createdBy: null, createdAt: null, lastAt: null, membersCanPost: true, reads: {}, muted: [], virtual: true };
    }
    if (!th || !canSee(d(), u, th)) fail('Conversation not found.', 404);
    return th;
  }
  // A project's chat shown before anything happened in it is stored at its first message, read mark or mute.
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
    const files = m.files?.length ? `📎 ${m.files[0].name}${m.files.length > 1 ? ` and ${m.files.length - 1} more` : ''}` : '';
    return { id: m.id, userId: m.userId, byOffice, name: byOffice ? officeOf(m.office)?.label || name(m.userId) : name(m.userId), text: m.removedAt ? '' : clip(m.text || files, 120), removed: Boolean(m.removedAt), at: m.at };
  }

  // A conversation as the screens show it to `u`.
  function view(u, th) {
    const s = settings();
    const out = { id: th.id, kind: th.kind, title: '', subtitle: '', avatarId: null, icon: null, unread: unreadIn(u, th), muted: (th.muted || []).includes(u.id), lastMessage: lastOf(th), lastAt: th.lastAt || null };
    const block = postBlock(d(), u, th, s);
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
    } else if (th.kind === 'project') {
      const p = projectOf(d(), th.projectId);
      out.title = p?.name || 'A former project';
      out.subtitle = p ? [p.key || p.code, 'Project chat', PROJECT_STATUS[p.status]].filter(Boolean).join(' · ') : 'Project chat';
      out.icon = 'layers';
      out.manager = managesProject(p, u);
      out.membersCanPost = th.membersCanPost !== false;
      out.projectId = p ? p.id : null;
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
    const moderator = th.kind === 'project' && managesProject(projectOf(d(), th.projectId), u);
    return {
      id: m.id, userId: m.userId, name: name(m.userId), at: m.at, text: m.removedAt ? '' : m.text,
      editedAt: m.editedAt || null, removed: Boolean(m.removedAt), removedBy: m.removedAt ? m.removedBy || 'sender' : null,
      office: m.office ? officeOf(m.office)?.label || '' : '', mine, canEdit: editable,
      canRemove: !m.removedAt && (editable || moderator),
      canReport: !mine && !m.removedAt,
      files: m.removedAt ? [] : (m.files || []).map((f) => ({ id: f.id, name: f.name, size: f.size, family: f.family, ext: f.ext, preview: PREVIEW_EXTS.includes(f.ext), url: `/api/me/chat/files/${m.id}/${f.id}` })),
      reactions: m.removedAt ? [] : REACTIONS.map((emoji) => {
        const list = m.reactions?.[emoji] || [];
        return { emoji, count: list.length, mine: list.includes(u.id), names: list.slice(0, 8).map(name) };
      }).filter((r) => r.count),
    };
  }

  // ----- The API: the signed-in person's own conversations -----
  const ensure = () => {
    for (const k of ['chatThreads', 'chatMessages', 'chatReports']) if (!Array.isArray(d()[k])) d()[k] = [];
  };
  ensure();
  // Every route here: not for Event staff (their account type opens the Corp Comm YEP tool only),
  // and not an entry in the audit log (sending, reading and typing change no company record).
  const me = (u) => {
    noAudit();
    if (!isChatter(u)) fail('Chat is not part of your account type.', 403);
    ensure();
  };

  route('GET', '/api/me/chat', 'auth', ({ user: u }) => {
    me(u);
    const s = settings();
    const threads = threadsOf(u).map((th) => view(u, th)).sort(order);
    const offices = s.enabled && servedBy(u) ? CHAT_OFFICES.filter((o) => s.offices[o.id] && officeStaff(d(), o, u).length).map((o) => ({ id: o.id, label: o.label, about: o.about, threadId: officeThreadId(o.id, u.id) })) : [];
    return {
      enabled: s.enabled, editMinutes: s.editMinutes,
      unread: threads.filter((x) => !x.muted).reduce((n, x) => n + x.unread, 0),
      threads, offices,
      canStart: s.enabled && s.staff,
      canGroup: s.enabled && s.staff && s.staffGroups,
      files: Boolean(s.files && blobs), maxFileMB: s.maxFileMB,
      fileAccept: s.fileFamilies.flatMap((id) => FAMILY[id]?.exts || []).map((x) => `.${x}`).join(','),
    };
  });

  // The count on the chat button (polled with the waiting request: neither keeps a session alive).
  route('GET', '/api/me/chat/count', 'auth', ({ user: u }) => {
    noAudit();
    if (!isChatter(u)) return { unread: 0, enabled: false };
    ensure();
    const s = settings();
    return { unread: s.enabled ? totalUnread(u) : 0, enabled: s.enabled };
  });

  // Waits until something changes for this person (a message, an edit, someone typing), at most 25 s.
  // since: the `at` of the last answer (ms). The answer: { at, changed }.
  route('GET', '/api/me/chat/wait', 'auth', async ({ user: u, query }) => {
    me(u);
    const since = Number(query.since) || 0;
    const ready = () => (changedAt.get(u.id) || 0) > since;
    // A few tabs per person, and a bounded number in all, wait at once; the others answer after a pause.
    if (!ready() && (waiters.get(u.id)?.size || 0) < WAITERS_PER_PERSON && waiting < WAITERS_MAX) {
      await new Promise((resolve) => {
        const set = waiters.get(u.id) || new Set();
        waiters.set(u.id, set);
        let timer = null;
        const wake = () => {
          clearTimeout(timer);
          if (set.delete(wake)) waiting--;
          if (!set.size) waiters.delete(u.id);
          resolve();
        };
        timer = setTimeout(wake, waitMs);
        timer.unref?.();
        set.add(wake);
        waiting++;
      });
    } else if (!ready()) {
      await new Promise((r) => setTimeout(r, Math.min(3000, waitMs)).unref?.());
    }
    return { at: Date.now(), changed: ready() };
  });

  // People this person may start a chat with, by part of their name (2 letters or more; without, the
  // first ones by name). Office staff also find the people their office serves (asOffice).
  route('GET', '/api/me/chat/people', 'auth', ({ user: u, query }) => {
    me(u);
    hit('chat-other', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const s = settings();
    if (!s.enabled) return { people: [], asOffice: [] };
    const q = String(query.q || '').trim().toLowerCase().slice(0, 60);
    const people = [];
    if (s.staff) {
      const all = d().users.filter((p) => isChatter(p) && p.id !== u.id && (!q || p.name.toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
      for (const p of q.length >= 2 ? all.slice(0, SEARCH_MAX) : all.slice(0, 12)) people.push({ id: p.id, name: p.name, role: roleLabel(p), why: roleLabel(p), threadId: directId(u.id, p.id) });
    }
    const answering = CHAT_OFFICES.filter((o) => s.offices[o.id] && answersFor(u, o));
    const asOffice = [];
    if (answering.length && q.length >= 2) {
      for (const p of d().users) {
        if (!servedBy(p) || p.id === u.id || !p.name.toLowerCase().includes(q)) continue;
        for (const o of answering) asOffice.push({ id: p.id, name: p.name, role: roleLabel(p), officeId: o.id, office: o.label, threadId: officeThreadId(o.id, p.id) });
        if (asOffice.length >= SEARCH_MAX) break;
      }
    }
    return { people, asOffice: asOffice.slice(0, SEARCH_MAX) };
  });

  // Start (or find) a conversation:
  //   { to: accountId }                  one to one
  //   { office: id }                     this person's help desk with an office
  //   { office: id, person: accountId }  office staff writing to someone, for the office
  //   { title, members: [accountId] }    a group
  route('POST', '/api/me/chat', 'auth', ({ user: u, body }) => {
    me(u);
    hit('chat-other', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const s = settings();
    if (!s.enabled) fail('Chat is switched off by the company.', 403);
    const at = nowIso();
    if (body.to) {
      const other = activeUser(d(), str(body.to, 80));
      if (!other || !pairReason(u, other, s)) fail('You cannot start a chat with this person.', 403);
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
        person = activeUser(d(), str(body.person, 80));
        if (!person || !answersFor(u, office) || !servedBy(person)) fail('You cannot write to this person for that office.', 403);
      } else if (!servedBy(u)) fail(`The ${office.label} does not take chats from your account type.`, 403);
      if (!officeStaff(d(), office, person).length) fail(`Nobody works in the ${office.label} in CORE yet.`, 403);
      const id = officeThreadId(office.id, person.id);
      let th = d().chatThreads.find((x) => x.id === id);
      if (!th) {
        th = { id, kind: 'office', officeId: office.id, personId: person.id, createdBy: u.id, createdAt: at, lastAt: null, reads: {}, muted: [] };
        if (!canSee(d(), u, th)) fail('You cannot write to this person for that office.', 403);
        d().chatThreads.push(th);
        db.save();
      }
      if (!canSee(d(), u, th)) fail('You cannot write to this person for that office.', 403);
      return view(u, th);
    }
    if (body.members) {
      if (!s.staff || !s.staffGroups) fail('Groups are switched off by the company.', 403);
      const title = clip(str(body.title, 200), GROUP_TITLE_MAX);
      if (!title) fail('Give the group a name.');
      const list = [...new Set([u.id, ...ids(body.members, GROUP_MEMBERS_MAX)])];
      if (list.length < 3) fail('A group needs at least two other people. For one person, start a one-to-one chat.');
      if (list.length > GROUP_MEMBERS_MAX) fail(`A group has at most ${GROUP_MEMBERS_MAX} people.`);
      for (const id of list) if (!activeUser(d(), id)) fail('Pick the people of a group from the list.', 403);
      const th = { id: randomUUID(), kind: 'group', title, members: list, createdBy: u.id, createdAt: at, lastAt: at, reads: { [u.id]: at }, muted: [] };
      d().chatThreads.push(th);
      db.save();
      touch(list);
      return view(u, th);
    }
    fail('Choose a person, an office or the people of a group.');
  });

  // A file of a message in a conversation this person is in. Pictures are shown in the conversation;
  // every file is sent as a download that never runs (attachment, its type from the bytes, nosniff,
  // a sandbox), kept by the browser only for this person.
  route('GET', '/api/me/chat/files/:mid/:fid', 'auth', ({ user: u, params }) => {
    me(u);
    const m = d().chatMessages.find((x) => x.id === params.mid);
    if (!m || m.removedAt) fail('File not found.', 404);
    threadFor(u, m.threadId);
    const f = (m.files || []).find((x) => x.id === params.fid);
    if (!f || !blobs) fail('File not found.', 404);
    try {
      const data = blobs.get(f.id, f.sha256);
      return {
        data,
        headers: {
          'Content-Type': f.mime, 'Content-Disposition': disposition(f.name),
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'X-Content-Type-Options': 'nosniff', 'X-Download-Options': 'noopen', 'Cache-Control': 'private, max-age=86400, immutable', 'Cross-Origin-Resource-Policy': 'same-origin',
        },
      };
    } catch (err) {
      if (err instanceof BlobError) fail(err.code === 'missing' ? 'File not found. It may not have been restored with a backup.' : 'This file could not be read.', err.code === 'missing' ? 404 : 500);
      throw err;
    }
  });

  // One conversation and its messages. before / after: a message id, for older or newer messages.
  route('GET', '/api/me/chat/:id', 'auth', ({ user: u, params, query }) => {
    me(u);
    const s = settings();
    const th = threadFor(u, params.id);
    const all = messagesOf(th.id);
    const limit = Math.min(PAGE_MAX, Math.max(1, Number.parseInt(query.limit, 10) || PAGE_DEFAULT));
    let list;
    let more = false;
    if (query.after) {
      const i = all.findIndex((m) => m.id === query.after);
      list = i < 0 ? all.slice(-limit) : all.slice(i + 1, i + 1 + PAGE_MAX);
    } else {
      const end = query.before ? Math.max(0, all.findIndex((m) => m.id === query.before)) : all.length;
      const start = Math.max(0, end - limit);
      list = all.slice(start, end);
      more = start > 0;
    }
    const now = Date.now();
    const typingNow = [...(typing.get(th.id) || new Map())].filter(([id, until]) => id !== u.id && until > now).map(([id]) => name(id));
    const out = { thread: view(u, th), messages: list.map((m) => messageView(u, th, m, s)), more, typing: typingNow };
    if (th.kind === 'group' || th.kind === 'project') out.members = memberIds(d(), th).map((id) => ({ id, name: name(id), role: roleLabel(d().users.find((x) => x.id === id)) })).sort((a, b) => a.name.localeCompare(b.name));
    return out;
  });

  route('POST', '/api/me/chat/:id/messages', 'auth', ({ user: u, params, body }) => {
    me(u);
    hit('chat-send', u.id, 'You are sending messages very fast. Wait a moment, then try again.');
    const s = settings();
    const text = cleanText(str(body.text, CHAT_TEXT_MAX * 2));
    const fileIds = [...new Set(ids(body.files, FILES_PER_MESSAGE))];
    if (!text && !fileIds.length) fail('Write a message first.');
    if (text.length > CHAT_TEXT_MAX) fail(`A message is at most ${CHAT_TEXT_MAX} characters.`);
    const th = threadFor(u, params.id);
    const block = postBlock(d(), u, th, s);
    if (block) fail(block, 403);
    if (fileIds.length && !s.files) fail('Files in chat are switched off by the company.', 403);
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
    const m = { id: randomUUID(), threadId: th.id, userId: u.id, text, at };
    if (files.length) m.files = files.map((x) => x.file);
    if (th.kind === 'office' && th.personId !== u.id) m.office = th.officeId;
    d().chatMessages.push(m);
    th.lastAt = at;
    th.reads = { ...(th.reads || {}), [u.id]: at };
    typing.get(th.id)?.delete(u.id);
    db.save();
    touch(memberIds(d(), th));
    return messageView(u, th, m, s);
  });

  // A file for the message being written: checked from its bytes against the company's kinds and
  // size, then kept encrypted until the message is sent (or for 30 minutes). data: the file in base64.
  route('POST', '/api/me/chat/:id/files', 'auth', ({ user: u, params, body }) => {
    me(u);
    hit('chat-other', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const s = settings();
    if (!s.files || !blobs) fail('Files in chat are switched off by the company.', 403);
    const th = threadFor(u, params.id);
    const block = postBlock(d(), u, th, s);
    if (block) fail(block, 403);
    sweepPending();
    if ([...pending.values()].filter((x) => x.owner === u.id).length >= PENDING_PER_PERSON) fail('Send the files you attached first, or remove some.');
    const fileName = clip(str(body.name, 400), 200) || 'file';
    const data = typeof body.data === 'string' ? body.data : '';
    if (!data || data.length > CHAT_FILE_BODY || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail('The file could not be read. Attach it again.');
    const buf = Buffer.from(data, 'base64');
    if (!buf.length) fail(`${fileName} is empty.`);
    if (buf.length > s.maxFileMB * MB) fail(`${fileName} is larger than ${s.maxFileMB} MB, the most a chat file may be.`);
    const c = checkFile(buf, fileName, s.fileFamilies);
    if (!c.ok) fail(String(c.reason).replace(/ An administrator can allow them in Document control\./, ' An administrator can allow them under Admin panel → Chat.'));
    const { blobId, sha256, size } = blobs.put(buf);
    const id = randomUUID();
    const file = { id: blobId, name: c.name, ext: c.ext, family: c.family, mime: c.mime, size, sha256 };
    pending.set(id, { id, owner: u.id, threadId: th.id, file, at: Date.now() });
    return { id, name: c.name, size, family: c.family, ext: c.ext, preview: PREVIEW_EXTS.includes(c.ext) };
  });
  // Taken off before sending.
  route('DELETE', '/api/me/chat/uploads/:pid', 'auth', ({ user: u, params }) => {
    me(u);
    const x = pending.get(params.pid);
    if (x && x.owner === u.id) (pending.delete(x.id), dropFiles({ files: [x.file] }));
    return { ok: true };
  });

  // A reaction: one per person on a message; the same one again takes it off. emoji '' takes it off.
  route('PUT', '/api/me/chat/messages/:mid/react', 'auth', ({ user: u, params, body }) => {
    me(u);
    hit('chat-other', u.id, 'Too many chat requests. Wait a moment, then try again.');
    if (body.emoji != null && body.emoji !== '' && !REACTIONS.includes(body.emoji)) fail('Choose one of the reactions.');
    const m = d().chatMessages.find((x) => x.id === params.mid);
    if (!m) fail('Message not found.', 404);
    const th = threadFor(u, m.threadId);
    if (m.removedAt) fail('This message was removed.');
    const s = settings();
    const block = postBlock(d(), u, th, s);
    if (block) fail(block, 403);
    const had = REACTIONS.find((e) => (m.reactions?.[e] || []).includes(u.id)) || '';
    const next = body.emoji && body.emoji !== had ? body.emoji : '';
    const reactions = {};
    for (const e of REACTIONS) {
      const list = (m.reactions?.[e] || []).filter((id) => id !== u.id);
      if (e === next) list.push(u.id);
      if (list.length) reactions[e] = list;
    }
    if (Object.keys(reactions).length) m.reactions = reactions;
    else delete m.reactions;
    db.save();
    touch(memberIds(d(), th));
    return messageView(u, th, m, s);
  });

  // Read up to the message the screen showed last (upTo: its id), else up to the last one.
  route('PUT', '/api/me/chat/:id/read', 'auth', ({ user: u, params, body }) => {
    me(u);
    const th = threadFor(u, params.id);
    const list = messagesOf(th.id);
    const upTo = body.upTo == null ? null : str(body.upTo, 80);
    const last = (upTo ? list.find((m) => m.id === upTo) : list.at(-1))?.at;
    if (last && (th.reads?.[u.id] || '') < last) {
      persist(th);
      th.reads = { ...(th.reads || {}), [u.id]: last };
      db.save();
      touch(th.kind === 'direct' ? memberIds(d(), th) : [u.id]); // the other person sees "Seen"
    }
    return { unread: totalUnread(u) };
  });

  route('PUT', '/api/me/chat/:id/mute', 'auth', ({ user: u, params, body }) => {
    me(u);
    const th = persist(threadFor(u, params.id));
    const set = new Set(th.muted || []);
    if (body.muted === true) set.add(u.id);
    else set.delete(u.id);
    th.muted = [...set];
    db.save();
    touch([u.id]);
    return view(u, th);
  });

  // Someone is typing: shown to the others for a few seconds.
  route('POST', '/api/me/chat/:id/typing', 'auth', ({ user: u, params }) => {
    me(u);
    hit('chat-other', u.id, 'Too many chat requests. Wait a moment, then try again.');
    const th = threadFor(u, params.id);
    if (postBlock(d(), u, th, settings())) return { ok: false };
    const now = Date.now();
    const map = typing.get(th.id) || new Map();
    typing.set(th.id, map);
    for (const [id, until] of map) if (until <= now) map.delete(id);
    const fresh = (map.get(u.id) || 0) - now < TYPING_MS - 2500; // tell the others at most every 2.5 s
    map.set(u.id, now + TYPING_MS);
    if (fresh) touch(memberIds(d(), th).filter((id) => id !== u.id));
    return { ok: true };
  });

  // A project's chat: its managers let members post, or post alone.
  route('PUT', '/api/me/chat/:id/project', 'auth', ({ user: u, params, body }) => {
    me(u);
    const th = threadFor(u, params.id);
    if (th.kind !== 'project' || !managesProject(projectOf(d(), th.projectId), u)) fail('Only the project\'s managers change this.', 403);
    persist(th);
    th.membersCanPost = body.membersCanPost !== false;
    db.save();
    touch(memberIds(d(), th));
    return view(u, th);
  });

  // A group: its maker renames it and adds or removes people; anyone may leave.
  route('PUT', '/api/me/chat/:id/group', 'auth', ({ user: u, params, body }) => {
    me(u);
    const th = threadFor(u, params.id);
    if (th.kind !== 'group') fail('This is not a group.');
    const before = new Set(th.members);
    if (body.leave === true) {
      th.members = th.members.filter((id) => id !== u.id);
      if (th.createdBy === u.id) th.createdBy = th.members.find((id) => activeUser(d(), id)) || null; // the group passes to someone still in it
      db.save();
      touch([...before]);
      return { left: true };
    }
    if (th.createdBy !== u.id) fail('Only the person who made the group changes it.', 403);
    const title = body.title != null ? clip(str(body.title, 200), GROUP_TITLE_MAX) : th.title;
    if (!title) fail('Give the group a name.');
    const add = ids(body.add, GROUP_MEMBERS_MAX).filter((id) => !before.has(id));
    for (const id of add) if (!activeUser(d(), id)) fail('Pick the people of a group from the list.', 403);
    const remove = new Set(ids(body.remove, GROUP_MEMBERS_MAX).filter((id) => id !== u.id));
    const next = [...th.members.filter((id) => !remove.has(id)), ...new Set(add)];
    if (next.length > GROUP_MEMBERS_MAX) fail(`A group has at most ${GROUP_MEMBERS_MAX} people.`);
    th.title = title; // everything checked: only now is anything changed
    th.members = next;
    db.save();
    touch([...before, ...next]);
    return view(u, th);
  });

  const ownMessage = (u, id) => {
    const m = d().chatMessages.find((x) => x.id === id);
    if (!m) fail('Message not found.', 404);
    const th = threadFor(u, m.threadId);
    return { m, th };
  };
  route('PUT', '/api/me/chat/messages/:mid', 'auth', ({ user: u, params, body }) => {
    me(u);
    const s = settings();
    const { m, th } = ownMessage(u, params.mid);
    if (!messageView(u, th, m, s).canEdit) fail(s.editMinutes ? `You can change your own messages for ${s.editMinutes} minutes after sending them.` : 'Messages cannot be changed.', 403);
    const text = cleanText(str(body.text, CHAT_TEXT_MAX * 2));
    if (!text) fail('Write a message first.');
    if (text.length > CHAT_TEXT_MAX) fail(`A message is at most ${CHAT_TEXT_MAX} characters.`);
    if (text !== m.text) {
      m.text = text;
      m.editedAt = nowIso();
      db.save();
      touch(memberIds(d(), th));
    }
    return messageView(u, th, m, s);
  });
  // Removed: the sender (within the edit time), or a project's manager in its chat.
  route('DELETE', '/api/me/chat/messages/:mid', 'auth', ({ user: u, params }) => {
    me(u);
    const s = settings();
    const { m, th } = ownMessage(u, params.mid);
    if (!messageView(u, th, m, s).canRemove) fail('You cannot remove this message.', 403);
    m.removedAt = nowIso();
    m.removedBy = m.userId === u.id ? 'sender' : 'manager';
    m.text = '';
    delete m.reactions;
    dropFiles(m); // its files go from the server too
    db.save();
    touch(memberIds(d(), th));
    return messageView(u, th, m, s);
  });

  // A message someone finds abusive or unsafe goes to the administrators, with the five before it.
  route('POST', '/api/me/chat/messages/:mid/report', 'auth', ({ user: u, params, body }) => {
    me(u);
    hit('chat-report', u.id, 'You reported several messages just now. Wait a while, then try again.');
    const { m, th } = ownMessage(u, params.mid);
    if (m.userId === u.id || m.removedAt) fail('You cannot report this message.');
    if (d().chatReports.some((r) => r.messageId === m.id && r.reporterId === u.id)) fail('You already reported this message. An administrator looks at every report.');
    const list = messagesOf(th.id);
    const i = list.indexOf(m);
    const withFiles = (x) => [x.text, ...(x.files || []).map((f) => `📎 ${f.name}`)].filter(Boolean).join('\n');
    const context = list.slice(Math.max(0, i - CONTEXT), i).map((x) => ({ author: name(x.userId), text: x.removedAt ? '(removed)' : withFiles(x), at: x.at }));
    const reason = clip(str(body.reason, REPORT_REASON_MAX * 2), REPORT_REASON_MAX);
    const at = nowIso();
    const r = {
      id: randomUUID(), messageId: m.id, threadId: th.id, reporterId: u.id, reason, at, status: 'open',
      snapshot: { author: name(m.userId), authorId: m.userId, text: withFiles(m), at: m.at, where: view(u, th).title, kind: th.kind, context },
    };
    d().chatReports.push(r);
    const admins = d().users.filter((x) => x.role === 'admin' && x.active).map((x) => x.id);
    notify(db, admins, { module: 'system', kind: 'chat.reported', title: `${u.name} reported a message in a chat`, body: reason ? `Reason: ${reason}` : 'Open it to decide whether it stays', link: '#/admin/chat' }, { actorId: u.id, at });
    db.save();
    return { ok: true };
  });

  // ----- Admin panel → Chat: the administrators' switches and the reported messages -----
  // users.manage stays with administrators (shared/roles.js ADMIN_ONLY_PERMISSIONS).
  const reportOut = (r) => ({ ...r, reporter: name(r.reporterId), closedByName: r.closedBy ? name(r.closedBy) : null, messageRemoved: Boolean(d().chatMessages.find((m) => m.id === r.messageId)?.removedAt) });
  route('GET', '/api/admin/chat', 'users.manage', () => {
    ensure();
    const reports = d().chatReports.slice().sort((a, b) => (b.status === 'open') - (a.status === 'open') || b.at.localeCompare(a.at)).slice(0, 200).map(reportOut);
    const kinds = Object.fromEntries(Object.keys(CHAT_KINDS).map((k) => [k, 0]));
    for (const th of d().chatThreads) kinds[th.kind] = (kinds[th.kind] || 0) + 1;
    const answering = Object.fromEntries(CHAT_OFFICES.map((o) => [o.id, d().users.filter((u) => answersFor(u, o)).length]));
    return { settings: settings(), reports, open: d().chatReports.filter((r) => r.status === 'open').length, totals: { conversations: d().chatThreads.length, messages: d().chatMessages.length, kinds }, answering };
  });
  route('PUT', '/api/admin/chat/settings', 'users.manage', ({ body }) => {
    const before = settings();
    const b = body && typeof body === 'object' ? body : {};
    for (const [k] of CHAT_SWITCHES) if (b[k] !== undefined && typeof b[k] !== 'boolean') fail(`${k}: on or off.`);
    if (b.offices !== undefined && (typeof b.offices !== 'object' || Array.isArray(b.offices) || b.offices === null || !Object.entries(b.offices).every(([k, v]) => OFFICE_IDS.includes(k) && typeof v === 'boolean'))) fail('Offices: on or off for each office.');
    const whole = (v, [lo, hi], label) => {
      if (v === undefined) return;
      if (!Number.isInteger(v) || v < lo || v > hi) fail(`${label}: a whole number from ${lo} to ${hi}.`);
    };
    whole(b.editMinutes, EDIT_MINUTES_RANGE, 'Minutes to change a message');
    whole(b.maxFileMB, FILE_MB_RANGE, 'Largest file (MB)');
    if (b.fileFamilies !== undefined && (!Array.isArray(b.fileFamilies) || !b.fileFamilies.length || !b.fileFamilies.every((x) => CHAT_FILE_CHOICES.some(([id]) => id === x)))) fail('Tick at least one kind of file, or switch Files in chat off.');
    const pickKnown = Object.fromEntries(['editMinutes', 'maxFileMB', 'fileFamilies', ...CHAT_SWITCHES.map(([k]) => k)].filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));
    d().chatSettings = mergeChatSettings({ ...before, ...pickKnown, offices: { ...before.offices, ...(b.offices || {}) } });
    db.save();
    const changes = diff(before, d().chatSettings);
    if (changes.length) audit.record('chat.settings', { entity: 'settings', label: 'Chat', changes });
    touch(d().users.map((x) => x.id)); // every open tab reloads its list
    return d().chatSettings;
  });
  // Decide on a report: keep the message, or remove it (from everyone's view; the report keeps its text).
  route('PUT', '/api/admin/chat/reports/:rid', 'users.manage', ({ user: u, params, body }) => {
    ensure();
    const r = d().chatReports.find((x) => x.id === params.rid) || fail('Report not found.', 404);
    if (!['keep', 'remove'].includes(body.decision)) fail('Keep the message or remove it.');
    const note = clip(str(body.note, REPORT_REASON_MAX * 2), REPORT_REASON_MAX);
    const at = nowIso();
    if (body.decision === 'remove') {
      const m = d().chatMessages.find((x) => x.id === r.messageId);
      if (m && !m.removedAt) {
        m.removedAt = at;
        m.removedBy = 'admin';
        m.text = '';
        delete m.reactions;
        dropFiles(m);
        const th = d().chatThreads.find((x) => x.id === m.threadId);
        if (th) touch(memberIds(d(), th));
      }
      // Every open report of the same message is settled with it.
      for (const x of d().chatReports) if (x.messageId === r.messageId && x.status === 'open') Object.assign(x, { status: 'removed', closedBy: u.id, closedAt: at, note });
    }
    Object.assign(r, { status: body.decision === 'remove' ? 'removed' : 'kept', closedBy: u.id, closedAt: at, note });
    db.save();
    // On record: who decided, on whose message, where (never the message's text).
    audit.record(body.decision === 'remove' ? 'chat.report-remove' : 'chat.report-keep', { entity: 'chatReport', entityId: r.id, label: `A message by ${r.snapshot.author} (${CHAT_KINDS[r.snapshot.kind] || 'chat'}), reported by ${name(r.reporterId)}`, note });
    return reportOut(r);
  });

  return {
    touch,
    waiting: () => waiting,
    // The demo's files: removed with the demo (before its messages go).
    removeDemoFiles() {
      for (const m of d().chatMessages || []) if (m.demo) dropFiles(m);
    },
    // Every chat file: "Erase all data" takes them with the conversations.
    removeAllFiles() {
      for (const m of d().chatMessages || []) dropFiles(m);
      for (const x of pending.values()) dropFiles({ files: [x.file] });
      pending.clear();
    },
    // A file on one demo message, so the demo shows one. pdf(title, lines): a small PDF (server/api.js).
    addDemoFiles(pdf) {
      if (!blobs) return;
      const m = (d().chatMessages || []).find((x) => x.demo && x.demoFile);
      if (!m) return;
      const buf = Buffer.from(pdf('UAT checklist', ['LMS phase 2, Northfield State University', 'Sign-in, enrolment and grade export, each with the expected result.', 'Mark each line Pass or Fail, with the tester\'s name and the date.']));
      const c = checkFile(buf, 'UAT checklist.pdf', ['pdf']);
      const { blobId, sha256, size } = blobs.put(buf);
      m.files = [{ id: blobId, name: c.name, ext: c.ext, family: c.family, mime: c.mime, size, sha256 }];
      delete m.demoFile;
    },
  };
}

// The download name, safe in a header.
const disposition = (fileName) => `attachment; filename="${String(fileName).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;

// ----- Accounts that go, demo data, backups -----
// An account that goes: out of every group, its read marks, mutes and reactions go; its messages
// stay in the conversations they were part of (shown as "Former account").
export function forgetChatUser(data, userId) {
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
  const users = new Set(data.users.map((u) => u.id));
  const messages = new Set(data.chatMessages.map((m) => m.id));
  data.chatReports = (data.chatReports || []).filter((r) => !r.demo && messages.has(r.messageId) && users.has(r.reporterId));
  for (const id of [...new Set(data.chatThreads.flatMap((th) => [...(th.members || []), ...Object.keys(th.reads || {})]))]) if (!users.has(id)) forgetChatUser(data, id);
  // A direct chat or a help desk whose person went with the demo goes with them.
  data.chatThreads = data.chatThreads.filter((th) => (th.kind !== 'direct' || th.members.some((id) => users.has(id))) && (th.kind !== 'office' || users.has(th.personId)));
  const threads = new Set(data.chatThreads.map((th) => th.id));
  data.chatMessages = data.chatMessages.filter((m) => threads.has(m.threadId));
}

// The demo company: a few conversations between the demo accounts, worded as people write.
export function addChatDemo(data, nowMs = Date.now()) {
  for (const k of ['chatThreads', 'chatMessages', 'chatReports']) if (!Array.isArray(data[k])) data[k] = [];
  removeChatDemo(data);
  const byName = (username) => data.users.find((u) => u.demo && u.username === username && u.active) || null;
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
  const pm = byName('pm.demo');
  const juan = byName('employee.demo');
  const hr = byName('hr.demo');
  const payroll = byName('payroll.demo');
  const it = byName('it.demo');
  const sales = byName('sales.demo');

  // A project manager and a team lead.
  if (pm && juan) {
    const th = thread({ id: directId(pm.id, juan.id), kind: 'direct', members: [pm.id, juan.id].sort(), createdBy: pm.id });
    say(th, pm, 300, 'Hi Juan, can your team take the grade export bug before Friday? Northfield wants it in the next UAT round.');
    say(th, juan, 280, 'Yes. Mark has the fix in review; I will move the task to Testing once it is merged.');
    say(th, pm, 275, 'Great, thanks!');
    say(th, pm, 25, 'Reminder: the client demo is tomorrow at 10 AM. Please have the staging site ready by 9.');
    readAll(th, pm);
    th.reads[juan.id] = at(275);
  }
  // The chat of the first open demo project both of them are on.
  const project = pm && juan && (data.pmProjects || []).find((p) => p.demo && !p.isTemplate && OPEN_PROJECT.includes(p.status) && p.members.some((m) => m.userId === pm.id && m.role === 'manager') && p.members.some((m) => m.userId === juan.id));
  if (project) {
    const th = thread({ id: projectThreadId(project.id), kind: 'project', projectId: project.id, createdBy: pm.id, membersCanPost: true });
    const others = project.members.map((m) => data.users.find((u) => u.id === m.userId)).filter((u) => u?.active && u.id !== pm.id && u.id !== juan.id);
    const welcome = say(th, pm, 60 * 26, 'Welcome to the project chat. Quick questions here; anything that needs follow-up goes on a task.');
    say(th, others[0], 60 * 25, 'Noted. Is the UAT environment the same as last phase?');
    say(th, pm, 60 * 24, 'Yes, the same staging server, with fresh test accounts.');
    say(th, pm, 60 * 23, 'Here is the UAT checklist the client will use.', { demoFile: true });
    // A remark someone reported: what an administrator sees under Admin panel → Chat.
    const rude = say(th, others[1] || others[0], 60 * 22, 'Again? Whoever wrote that export never tested anything. Typical.');
    say(th, juan, 90, 'Will the client test on their own laptops or in our office?');
    const up = say(th, pm, 45, 'Their own laptops, on site. I will bring two spares just in case.');
    if (up) up.reactions = { '👍': [juan.id, others[0]?.id].filter(Boolean), '🙏': [others[1]?.id].filter(Boolean) };
    if (welcome && others[0]) welcome.reactions = { '❤️': [others[0].id] };
    say(th, others[1] || others[0], 12, 'Thank you! I will prepare the test data tonight.');
    readAll(th, pm);
    if (rude) {
      const list = data.chatMessages.filter((m) => m.threadId === th.id).sort((x, y) => x.at.localeCompare(y.at));
      const name = (id) => data.users.find((u) => u.id === id)?.name || 'Former account';
      const before = list.slice(Math.max(0, list.indexOf(rude) - 5), list.indexOf(rude));
      data.chatReports.push({
        id: randomUUID(), messageId: rude.id, threadId: th.id, reporterId: juan.id, reason: 'Insulting a teammate in front of the team.', at: at(60 * 21), status: 'open', demo: true,
        snapshot: { author: name(rude.userId), authorId: rude.userId, text: rude.text, at: rude.at, where: project.name, kind: 'project', context: before.map((x) => ({ author: name(x.userId), text: x.files?.length || x.demoFile ? [x.text, '📎 UAT checklist.pdf'].join('\n') : x.text, at: x.at })) },
      });
    }
  }
  // A team lead writes to the HR office.
  if (juan && hr) {
    const th = thread({ id: officeThreadId('hr', juan.id), kind: 'office', officeId: 'hr', personId: juan.id, createdBy: juan.id });
    say(th, juan, 60 * 6, 'Hello, I need a certificate of employment for a bank loan. How long does it take?');
    say(th, hr, 60 * 5, 'Hi Juan! Usually two working days. File it under My Requests and we will send it as a PDF.', { office: 'hr' });
    readAll(th, juan, hr);
  }
  // A quick question for the IT Service Desk.
  if (juan && it) {
    const th = thread({ id: officeThreadId('it', juan.id), kind: 'office', officeId: 'it', personId: juan.id, createdBy: juan.id });
    say(th, juan, 60 * 30, 'Is the VPN down? It keeps asking me to sign in again.');
    say(th, it, 60 * 29, 'A certificate was renewed this morning. Remove the old profile and sign in again; it should hold after that.', { office: 'it' });
    say(th, juan, 60 * 28, 'That worked, thank you.');
    readAll(th, juan, it);
  }
  // A group.
  const group = [hr, payroll, pm, sales].filter(Boolean);
  if (group.length >= 3) {
    const th = thread({ id: randomUUID(), kind: 'group', title: 'Year-end party', members: group.map((u) => u.id), createdBy: (hr || group[0]).id });
    say(th, hr || group[0], 60 * 30, 'The year-end party is on December 19. Please send your teams\' headcount by Friday.');
    say(th, payroll || group[1], 60 * 29, 'Payroll: 3 of us, all attending.');
    say(th, sales || group[2], 60 * 4, 'Sales: 6, and one guest from Meridian if that is all right.');
    readAll(th, ...group.slice(0, 2));
  }
}

// A backup's chat: rows of the right shape, for accounts and projects in it, are kept; anything else is left out.
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const isIso = (v) => typeof v === 'string' && ISO_RE.test(v);
const plainObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export function restoreChat(data) {
  const users = new Set((data.users || []).map((u) => u.id));
  const projects = new Set((data.pmProjects || []).filter((p) => !p.isTemplate).map((p) => p.id));
  const threads = [];
  const seen = new Set();
  for (const th of Array.isArray(data.chatThreads) ? data.chatThreads : []) {
    if (!plainObj(th) || typeof th.id !== 'string' || !ID_RE.test(th.id) || seen.has(th.id)) continue;
    const base = { id: th.id, kind: th.kind, createdBy: users.has(th.createdBy) ? th.createdBy : null, createdAt: isIso(th.createdAt) ? th.createdAt : null, lastAt: isIso(th.lastAt) ? th.lastAt : null };
    base.reads = Object.fromEntries(Object.entries(plainObj(th.reads) ? th.reads : {}).filter(([id, v]) => users.has(id) && isIso(v)));
    base.muted = Array.isArray(th.muted) ? [...new Set(th.muted.filter((id) => users.has(id)))] : [];
    if (th.demo === true) base.demo = true;
    if (th.kind === 'direct') {
      // Two accounts, at least one still in the backup (the other may have been deleted since).
      const members = Array.isArray(th.members) ? th.members.filter((id) => typeof id === 'string' && ID_RE.test(id)) : [];
      if (members.length !== 2 || !members.some((id) => users.has(id)) || th.id !== directId(members[0], members[1])) continue;
      base.members = members.slice().sort();
    } else if (th.kind === 'group') {
      const members = Array.isArray(th.members) ? [...new Set(th.members.filter((id) => users.has(id)))].slice(0, GROUP_MEMBERS_MAX) : [];
      const title = clip(th.title, GROUP_TITLE_MAX);
      if (!members.length || !title) continue;
      Object.assign(base, { members, title });
    } else if (th.kind === 'project') {
      if (!projects.has(th.projectId) || th.id !== projectThreadId(th.projectId)) continue;
      Object.assign(base, { projectId: th.projectId, membersCanPost: th.membersCanPost !== false });
    } else if (th.kind === 'office') {
      if (!officeOf(th.officeId) || !users.has(th.personId) || th.id !== officeThreadId(th.officeId, th.personId)) continue;
      Object.assign(base, { officeId: th.officeId, personId: th.personId });
    } else continue;
    seen.add(th.id);
    threads.push(base);
  }
  const threadIds = new Set(threads.map((x) => x.id));
  const msgIds = new Set();
  const messages = [];
  const families = CHAT_FILE_CHOICES.map(([id]) => id);
  for (const m of Array.isArray(data.chatMessages) ? data.chatMessages : []) {
    if (!plainObj(m) || typeof m.id !== 'string' || !ID_RE.test(m.id) || msgIds.has(m.id) || !threadIds.has(m.threadId) || typeof m.userId !== 'string' || !ID_RE.test(m.userId) || !isIso(m.at)) continue;
    const removed = isIso(m.removedAt);
    const text = removed ? '' : cleanText(m.text).slice(0, CHAT_TEXT_MAX);
    const row = { id: m.id, threadId: m.threadId, userId: m.userId, text, at: m.at };
    if (isIso(m.editedAt)) row.editedAt = m.editedAt;
    if (removed) Object.assign(row, { removedAt: m.removedAt, removedBy: ['sender', 'manager', 'admin'].includes(m.removedBy) ? m.removedBy : 'sender' });
    if (OFFICE_IDS.includes(m.office)) row.office = m.office;
    if (m.demo === true) row.demo = true;
    const files = (Array.isArray(m.files) && !removed ? m.files : []).filter((f) => plainObj(f) && /^[0-9a-f]{32}$/.test(f.id) && /^[0-9a-f]{64}$/.test(f.sha256) && families.includes(f.family) && Number.isInteger(f.size) && f.size > 0)
      .slice(0, FILES_PER_MESSAGE).map((f) => ({ id: f.id, name: clip(f.name, 200) || 'file', ext: clip(f.ext, 10).toLowerCase(), family: f.family, mime: clip(f.mime, 100) || 'application/octet-stream', size: f.size, sha256: f.sha256 }));
    if (files.length) row.files = files;
    if (!row.text && !files.length && !removed) continue;
    if (plainObj(m.reactions) && !removed) {
      const r = {};
      for (const e of REACTIONS) {
        const list = Array.isArray(m.reactions[e]) ? [...new Set(m.reactions[e].filter((id) => users.has(id)))] : [];
        if (list.length) r[e] = list;
      }
      if (Object.keys(r).length) row.reactions = r;
    }
    msgIds.add(m.id);
    messages.push(row);
  }
  const reports = [];
  const reportIds = new Set();
  for (const r of Array.isArray(data.chatReports) ? data.chatReports : []) {
    if (!plainObj(r) || typeof r.id !== 'string' || !ID_RE.test(r.id) || reportIds.has(r.id) || !users.has(r.reporterId) || !isIso(r.at) || !plainObj(r.snapshot) || !msgIds.has(r.messageId)) continue;
    const s = r.snapshot;
    reportIds.add(r.id);
    reports.push({
      id: r.id, messageId: r.messageId, threadId: messages.find((m) => m.id === r.messageId).threadId, reporterId: r.reporterId, reason: clip(r.reason, REPORT_REASON_MAX), at: r.at,
      status: ['open', 'kept', 'removed'].includes(r.status) ? r.status : 'open',
      ...(users.has(r.closedBy) ? { closedBy: r.closedBy } : {}), ...(isIso(r.closedAt) ? { closedAt: r.closedAt } : {}), ...(r.note ? { note: clip(r.note, REPORT_REASON_MAX) } : {}),
      snapshot: {
        author: clip(s.author, 200), authorId: typeof s.authorId === 'string' ? s.authorId.slice(0, 80) : '', text: cleanText(s.text).slice(0, CHAT_TEXT_MAX), at: isIso(s.at) ? s.at : r.at, where: clip(s.where, 200), kind: Object.hasOwn(CHAT_KINDS, s.kind) ? s.kind : 'direct',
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

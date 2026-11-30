// Chat: messages between people in CORE (server/chat.js; public/js/chat.js), ported from Lancaster
// ATLAS (lms/shared/chat.js). Shared by the server and the browser: the kinds of conversation, the
// offices people can write to, and the administrator's switches (Admin panel → Chat).
//
// Who may write to whom follows the company's own links, never "anyone to anyone":
//  - employees with each other: any active CORE account (one to one, and groups an employee makes);
//  - each project: one group chat for the people on its member list (Project Management), kept in
//    step with that list; the project's managers can let only themselves post, and remove messages;
//  - an office (HR, Payroll, the IT Service Desk) as a help desk: a person writes to the office, and
//    whoever works there answers for it. Only offices someone works in are offered.
// Event staff (the account type confined to the Corp Comm YEP tool) have no chat at all, and are not
// in anyone's list. Administrators switch each of these on or off; they cannot read conversations,
// only the messages someone reported to them.
// Patterns from n8n's chat (packages/frontend/@n8n/chat), as in ATLAS: a windowed list and a full
// page, a welcome screen, day groups, a typing indicator, Enter to send and Shift+Enter for a new line.
import { ROLES } from './roles.js';

export const CHAT_TEXT_MAX = 2000;
export const GROUP_TITLE_MAX = 80;
export const GROUP_MEMBERS_MAX = 60;
export const REPORT_REASON_MAX = 300;
export const EDIT_MINUTES_RANGE = [0, 1440];

// Account types with no chat: those confined to one module (Event staff: the Corp Comm YEP tool only).
export const NO_CHAT_ROLES = Object.entries(ROLES).filter(([, r]) => Array.isArray(r.modules)).map(([id]) => id);
export const chatRole = (role) => Object.hasOwn(ROLES, role) && !NO_CHAT_ROLES.includes(role);

// Reactions on a message: one per person (choosing another replaces it; the same one again takes it off).
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
export const REACTION_NAMES = { '👍': 'Like', '❤️': 'Love', '😂': 'Funny', '😮': 'Surprised', '😢': 'Sad', '🙏': 'Thank you' };

// Files on a message: up to FILES_PER_MESSAGE, each at most settings.maxFileMB, of the kinds the company
// allows (checked from the file's bytes, as in Documents: server/dms/types.js), kept encrypted on the server.
export const FILES_PER_MESSAGE = 4;
export const FILE_MB_RANGE = [1, 10];
export const CHAT_FILE_CHOICES = [
  ['pdf', 'PDF'], ['image', 'Pictures'], ['word', 'Word'], ['excel', 'Excel'], ['powerpoint', 'PowerPoint'],
  ['legacy', 'Office 97–2003'], ['opendocument', 'OpenDocument'], ['rtf', 'Rich Text (RTF)'], ['text', 'Text and CSV'],
  ['archive', 'ZIP archives'], ['audio', 'Audio'], ['video', 'Video'],
];
export const CHAT_FILE_DEFAULT = ['pdf', 'image', 'word', 'excel', 'powerpoint', 'legacy', 'opendocument', 'text'];
// Pictures the browser shows in the conversation (others are a file card to download).
export const PREVIEW_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];

// The kinds of conversation.
export const CHAT_KINDS = {
  direct: 'One to one',
  group: 'Group',
  project: 'Project',
  office: 'Office',
};

// The offices people write to. Who answers for one: the account types in `roles`, or anyone with
// `permission` (shared/roles.js), never an administrator (administrators do not read conversations).
// Every account with chat but administrators may write to an office.
export const CHAT_OFFICES = [
  { id: 'hr', label: 'HR office', roles: ['hr', 'hrstaff'], about: 'Your employee record, leave and requests, attendance, certificates.' },
  { id: 'payroll', label: 'Payroll office', roles: ['payroll'], about: 'Payslips, deductions, adjustments and year-to-date totals.' },
  { id: 'it', label: 'IT Service Desk', permission: 'helpdesk.agent', about: 'A quick IT question. For a problem to follow up, file a ticket.' },
];
export const OFFICE_IDS = CHAT_OFFICES.map((o) => o.id);
export const officeOf = (id) => CHAT_OFFICES.find((o) => o.id === id) || null;

// The administrator's switches (Admin panel → Chat). editMinutes: how long a sender may change or
// remove their own message (0: never).
export const CHAT_SWITCHES = [
  ['enabled', 'Chat', 'Messages between people, from the chat button in the top bar of every module. Off: the button goes; conversations are kept.'],
  ['staff', 'Employees with each other', 'Anyone with a CORE account may write to anyone else, one to one (Event staff have no chat).'],
  ['staffGroups', 'Groups', 'People may make group chats with others (up to 60 people).'],
  ['projectChats', 'Project chats', 'A group chat for each project, for the people on its member list. Its managers can let only themselves post, and remove messages.'],
  ['files', 'Files in chat', 'People may attach files to messages (pictures, PDFs, Office files…), up to 4 at a time. Files are encrypted on the server.'],
];
export const DEFAULT_CHAT_SETTINGS = {
  enabled: true, staff: true, staffGroups: true, projectChats: true, files: true,
  maxFileMB: 10, fileFamilies: [...CHAT_FILE_DEFAULT],
  offices: Object.fromEntries(OFFICE_IDS.map((id) => [id, true])),
  editMinutes: 15,
};
export function mergeChatSettings(s = {}) {
  const src = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  const out = {};
  for (const [key] of CHAT_SWITCHES) out[key] = typeof src[key] === 'boolean' ? src[key] : DEFAULT_CHAT_SETTINGS[key];
  out.maxFileMB = DEFAULT_CHAT_SETTINGS.maxFileMB;
  const mb = Math.round(Number(src.maxFileMB));
  if (Number.isFinite(mb)) out.maxFileMB = Math.min(FILE_MB_RANGE[1], Math.max(FILE_MB_RANGE[0], mb));
  const fams = Array.isArray(src.fileFamilies) ? CHAT_FILE_CHOICES.map(([id]) => id).filter((id) => src.fileFamilies.includes(id)) : [];
  out.fileFamilies = fams.length ? fams : [...CHAT_FILE_DEFAULT];
  const offices = src.offices && typeof src.offices === 'object' && !Array.isArray(src.offices) ? src.offices : {};
  out.offices = Object.fromEntries(OFFICE_IDS.map((id) => [id, typeof offices[id] === 'boolean' ? offices[id] : true]));
  const m = Math.round(Number(src.editMinutes));
  out.editMinutes = Number.isFinite(m) ? Math.min(EDIT_MINUTES_RANGE[1], Math.max(EDIT_MINUTES_RANGE[0], m)) : DEFAULT_CHAT_SETTINGS.editMinutes;
  return out;
}

// Links in a message become clickable when they are web addresses (http or https).
export const LINK_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

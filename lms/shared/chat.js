// Chat: messages between people in ATLAS (server/chat.js; public/js/account/chat.js). Shared by the
// server and the browser: the kinds of conversation, the offices people can write to, and the
// administrator's switches (System → Chat).
//
// Who may write to whom follows the school's own links, never "anyone to anyone":
//  - employees with each other (one to one, and groups an employee makes);
//  - a teacher with the students in the sections they teach, and with those students' parents and
//    guardians; a parent or guardian with the students linked to them;
//  - each class: one group chat per section, for its teacher and its enrolled students;
//  - an office (the registrar, the cashier, HR, accounting) as a help desk: a person writes to the
//    office, and whoever works there at the person's campus answers for it.
// Students never start a chat with other students, and nobody outside the school (job applicants)
// chats. Administrators switch each of these on or off; they cannot read conversations, only the
// messages someone reported to them.
// Patterns from n8n's chat (packages/frontend/@n8n/chat): a windowed list and a full page, a
// welcome screen, day groups, a typing indicator, Enter to send and Shift+Enter for a new line.

export const CHAT_TEXT_MAX = 2000;
export const GROUP_TITLE_MAX = 80;
export const GROUP_MEMBERS_MAX = 60;
export const REPORT_REASON_MAX = 300;
export const EDIT_MINUTES_RANGE = [0, 1440];

// Reactions on a message: one per person (choosing another replaces it; the same one again takes it off).
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
export const REACTION_NAMES = { '👍': 'Like', '❤️': 'Love', '😂': 'Funny', '😮': 'Surprised', '😢': 'Sad', '🙏': 'Thank you' };

// Files on a message: up to FILES_PER_MESSAGE, each at most settings.maxFileMB, of the kinds the school
// allows (checked from the file's bytes, as in ATLAS Documents), kept encrypted on the server.
export const FILES_PER_MESSAGE = 4;
export const FILE_MB_RANGE = [1, 10];
// Quotas: what one person may send in a day, and all chat files together on the server.
export const DAY_MB_RANGE = [10, 2000];
export const TOTAL_GB_RANGE = [1, 1000];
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
  class: 'Class',
  office: 'Office',
};

// The offices people write to. permission: who answers for the office (shared/roles.js); serves: the
// account types that may write to it. Employees are every account type of the school's staff.
export const STAFF_ROLES = ['admin', 'registrar', 'dean', 'teacher', 'hr', 'payroll', 'staff', 'accountant', 'budget', 'cashier', 'supply', 'approver'];
export const CHAT_OFFICES = [
  { id: 'registrar', label: 'Registrar\'s office', permission: 'students.manage', serves: ['student', 'guardian', 'teacher'], about: 'Enrollment, records, grades on record and documents such as the TOR.' },
  { id: 'cashier', label: 'Cashier', permission: 'finance.collect', serves: ['student', 'guardian', ...STAFF_ROLES.filter((r) => r !== 'admin')], about: 'Payments, orders of payment and official receipts.' },
  { id: 'hr', label: 'HR office', permission: 'employees.edit', serves: STAFF_ROLES.filter((r) => r !== 'admin'), about: 'Employee records, leave, appointments and service records.' },
  { id: 'accounting', label: 'Accounting office', permission: 'finance.accounts', serves: STAFF_ROLES.filter((r) => r !== 'admin'), about: 'Vouchers, liquidations, deductions and payroll accounting.' },
];
export const OFFICE_IDS = CHAT_OFFICES.map((o) => o.id);
export const officeOf = (id) => CHAT_OFFICES.find((o) => o.id === id) || null;

// The administrator's switches (System → Chat). editMinutes: how long a sender may change or remove
// their own message (0: never).
export const CHAT_SWITCHES = [
  ['enabled', 'Chat', 'Messages between people in every system. Off: the chat button goes from every top bar; conversations are kept.'],
  ['staff', 'Employees with each other', 'Any employee may write to any other, one to one.'],
  ['staffGroups', 'Employee groups', 'Employees may make group chats with other employees (up to 60 people).'],
  ['teacherStudent', 'Teachers and their students', 'A teacher and a student enrolled in a section they teach.'],
  ['teacherGuardian', 'Teachers and parents', 'A teacher and the parents and guardians of their students.'],
  ['guardianStudent', 'Parents and their students', 'A parent or guardian and the students linked to them.'],
  ['classChats', 'Class chats', 'A group chat for each section: its teacher and enrolled students. The teacher can let only themself post.'],
  ['files', 'Files in chat', 'People may attach files to messages (pictures, PDFs, Office files…), up to 4 at a time. Files are encrypted on the server.'],
];
export const DEFAULT_CHAT_SETTINGS = {
  enabled: true, staff: true, staffGroups: true, teacherStudent: true, teacherGuardian: true, guardianStudent: true, classChats: true, files: true,
  maxFileMB: 10, fileFamilies: [...CHAT_FILE_DEFAULT], filesPerDayMB: 100, filesTotalGB: 20,
  offices: Object.fromEntries(OFFICE_IDS.map((id) => [id, true])),
  editMinutes: 15,
};
export function mergeChatSettings(s = {}) {
  const src = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  const out = {};
  for (const [key] of CHAT_SWITCHES) out[key] = typeof src[key] === 'boolean' ? src[key] : DEFAULT_CHAT_SETTINGS[key];
  const offices = src.offices && typeof src.offices === 'object' && !Array.isArray(src.offices) ? src.offices : {};
  out.offices = Object.fromEntries(OFFICE_IDS.map((id) => [id, typeof offices[id] === 'boolean' ? offices[id] : true]));
  const m = Math.round(Number(src.editMinutes));
  out.editMinutes = Number.isFinite(m) ? Math.min(EDIT_MINUTES_RANGE[1], Math.max(EDIT_MINUTES_RANGE[0], m)) : DEFAULT_CHAT_SETTINGS.editMinutes;
  const mb = Math.round(Number(src.maxFileMB));
  out.maxFileMB = Number.isFinite(mb) ? Math.min(FILE_MB_RANGE[1], Math.max(FILE_MB_RANGE[0], mb)) : DEFAULT_CHAT_SETTINGS.maxFileMB;
  const fams = Array.isArray(src.fileFamilies) ? CHAT_FILE_CHOICES.map(([id]) => id).filter((id) => src.fileFamilies.includes(id)) : [];
  out.fileFamilies = fams.length ? fams : [...CHAT_FILE_DEFAULT];
  const clamp = (v, [lo, hi], dflt) => (Number.isFinite(Math.round(Number(v))) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : dflt);
  out.filesPerDayMB = clamp(src.filesPerDayMB, DAY_MB_RANGE, DEFAULT_CHAT_SETTINGS.filesPerDayMB);
  out.filesTotalGB = clamp(src.filesTotalGB, TOTAL_GB_RANGE, DEFAULT_CHAT_SETTINGS.filesTotalGB);
  return out;
}

// Links in a message become clickable when they are web addresses (http or https) or pages in ATLAS.
export const LINK_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

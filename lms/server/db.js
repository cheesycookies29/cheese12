// Tiny JSON-file database: all data lives in data/db.json next to the app.
// Every collection is a plain array of records with an `id`, so moving to a real
// database later (e.g. Amazon RDS for PostgreSQL) is one table per collection.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { defaultModuleConfig } from '../shared/modules.js';
import { defaultSystemSettings, defaultToolSettings } from '../shared/systems.js';
import { DEFAULT_NUMBERING } from '../shared/numbering.js';
import { DEFAULT_SETTINGS as HR_DEFAULTS } from '../shared/calc.js';
import { DEFAULT_LEAVE_TYPES } from '../shared/leave.js';
import { TITLES, DEFAULT_REGISTRATION_FIELDS, mergeRegistrationFields } from '../shared/registration.js';
import { mergeHrSettings } from './hris.js';
import { migrateLeaveTypes } from './hris-leave.js';
import { mergeAcademicSettings } from './academic.js';
import { mergeFeeSettings } from '../shared/fees.js';
import { mergeSso } from './sso.js';
import { mergeCloudflare } from './cloudflare.js';
import { mergeFinanceSettings, mergeChart } from './finance.js';
import { DEFAULT_RECRUITMENT_STAGES, mergePeopleSettings, mergeRecruitmentStages, migrateApplications } from '../shared/recruitment.js';
import { mergeAssessment, migrateRatings } from '../shared/recruitment-assess.js';
import { mergeApplicantDocs } from '../shared/recruitment-docs.js';
import { DEFAULT_PLANTILLA_SETTINGS, mergePlantillaSettings } from '../shared/plantilla.js';
import { mergeAppointmentSettings } from '../shared/appointment.js';
import { mergeDueSettings } from '../shared/due-dates.js';
import { mergeChatSettings } from '../shared/chat.js';
import { mergeLdSettings } from '../shared/ld.js';
import { mergePerfSettings } from '../shared/perf.js';
import { mergeClearanceSettings } from '../shared/clearance.js';
import { DEFAULT_GRADING_POLICY } from '../shared/grading-policy.js';

export const DEFAULT_SETTINGS = {
  schoolName: 'Lancaster Academy',
  currentTermId: null,
  passingGrade: 75, // final grades are percentages; at or above this passes
  enrollment: {
    requireApproval: true, // student requests wait for the registrar
    allowWaitlist: true, // full sections take a waitlist instead of refusing
    waitlistLimit: 10, // per section; 0 = no limit
    maxUnits: 24, // per student per term (enrolled + pending + waitlisted)
    programCoursesOnly: true, // students ask only for subjects of their curriculum or program (E8); the registrar can add others
  },
  // Student self-registration ("Register account" on the ATLAS home page; shared/registration.js).
  registration: {
    open: false, // the sign-in card shows "Register account"; new accounts wait for the registrar
    termsUrl: '', // the school's Terms of Use: an address, or
    termsText: '', // its text (neither: the form shows no Terms of Use link)
    privacyUrl: '', // the Privacy Policy: an address, or
    privacyText: '', // its text (neither: ATLAS's built-in notice, defaultPrivacyText)
    fields: DEFAULT_REGISTRATION_FIELDS, // what the form asks besides the name and contact: each hidden, optional or required (E1)
  },
  branding: {
    theme: 'maroon', // a preset from shared/themes.js, or 'custom'
    color: '', // the brand colour when theme is 'custom' (#rrggbb)
    accent: '', // the accent colour when theme is 'custom' (#rrggbb); empty = ATLAS's gold
    logo: '', // a small image as a data: URL; empty = the ATLAS mark
    tagline: '',
    mode: 'atlas', // whose brand leads: 'atlas', or 'school' ("<school>, powered by ATLAS"; shared/brand.js)
    shortName: '', // the school's short name, the brand in school mode (at most 24 characters)
  },
  // Sign-in and passwords (server/auth.js).
  security: {
    minPasswordLength: 8, // 8–64
    requireLettersAndDigits: false, // a password must mix letters and digits
    lockoutAttempts: 5, // wrong passwords in a row before the username is locked on that address; ten times as many lock it everywhere (3–20)
    lockoutMinutes: 5, // how long it stays locked (1–120)
    idleHours: 8, // signed out after this long without using ATLAS (1–72)
    maxSessionHours: 12, // and this long after signing in, however busy (1–168; never shorter than idleHours)
    forcePasswordChange: false, // new accounts always change their password at first sign-in (staff cannot untick it)
    requestsPerMinute: 300, // rate limit: requests per signed-in person per minute; four times as many per address when signed out (60–3000)
    signInFailuresPerAddress: 30, // wrong passwords from one network address, across all usernames, before it pauses 15 minutes (10–1000)
    schoolNetworks: [], // the addresses campuses reach the internet through: [{ cidr, label }] (server/ratelimit.js parseNetwork)
    schoolNetworkFactor: 20, // their per-address limits (sign-ins, wrong passwords, signed-out requests, applications, Keycloak) are multiplied by this (1–100)
    twoFactor: 'off', // who must use 2-step verification: off, admins, staff (every account but students and parents) or all (shared/two-factor.js)
  },
  // Learn: uploads, quizzes and what parents are warned about.
  learn: {
    maxUploadMb: 10, // largest file a person can upload (1–15)
    quizGraceSeconds: 30, // answers sent this long after the deadline still count (network delay; 0–300)
    absenceAlert: 3, // a parent's dashboard shows absences in red from this many in a term (1–30)
  },
  examIntegrity: { pageLeaveLog: false, dpoReference: '', dpoName: '', retentionDays: 180 }, // Learn: the exam page-leave log, off until the DPO approves (server/exam-integrity.js)
  numbering: structuredClone(DEFAULT_NUMBERING), // shared/numbering.js
  systems: defaultSystemSettings(), // other systems on the ATLAS home page: { status: soon | live | hidden, url }
  sso: mergeSso(), // single sign-on with Keycloak (server/sso.js); the client secret is in OIDC_CLIENT_SECRET, never here
  tools: defaultToolSettings(), // ATLAS Tools (shared/systems.js): which account types may use each tool
  cloudflare: mergeCloudflare(), // System → Cloudflare (server/cloudflare.js): the hostname set up and what was done; never the API token
  plantilla: structuredClone(DEFAULT_PLANTILLA_SETTINGS), // ATLAS People → Plantilla: the PSIPOP's signatories (shared/plantilla.js)
  people: mergePeopleSettings(), // ATLAS People: how long job applicants' accounts last, the warning, the removal, the sign-up fields (shared/recruitment.js)
  recruitmentStages: structuredClone(DEFAULT_RECRUITMENT_STAGES), // ATLAS People: the stages an application goes through, and the final outcomes (PL-015)
  assessment: mergeAssessment(), // ATLAS People: position categories, assessment templates and the comparative list's captions (PL-018, PL-066; shared/recruitment-assess.js)
  appointmentPapers: mergeAppointmentSettings(), // ATLAS People: the signatories and wording of the appointment papers (PL-025; shared/appointment.js)
  dueDates: mergeDueSettings(), // ATLAS People: the due-date rules (renewal, probation, step increment, retirement), their lead days and who is told (PL-053; shared/due-dates.js)
  applicantDocs: mergeApplicantDocs(), // ATLAS People: the applicant upload policy and the default requirements checklists (PL-006, PL-007, PL-022; shared/recruitment-docs.js)
};

// Activity types and their share of the running grade (weights are percentages;
// all 0 = every point counts the same).
export const DEFAULT_ACTIVITY_TYPES = [
  { id: 'task', name: 'Assignment', weight: 30, active: true },
  { id: 'short-quiz', name: 'Short Quiz', weight: 20, active: true },
  { id: 'long-quiz', name: 'Long Quiz', weight: 20, active: true },
  { id: 'exam', name: 'Examination', weight: 30, active: true },
];

export function emptyData() {
  return {
    version: 1,
    settings: structuredClone(DEFAULT_SETTINGS),
    modules: defaultModuleConfig(), // which portal modules students and teachers get
    campuses: [], // the school's sites; each has its own people, sections, news and events (server/campus.js)
    users: [], // admins, registrars, teachers, students (and student applicants)
    programs: [], // e.g. BS Information Technology
    terms: [], // e.g. 1st Semester 2026–2027, with an enrollment window
    courses: [], // the catalog: code, title, units, prerequisites
    sections: [], // a course offered in a term: teacher, meetings, capacity
    enrollments: [], // a student in a section: pending / enrolled / waitlisted / dropped / rejected / completed
    lessons: [],
    announcements: [],
    assignments: [], // tasks (hand in work) and quizzes (questions, auto-graded)
    submissions: [], // work handed in for tasks
    attempts: [], // quiz attempts
    rubrics: [], examAccess: [], examEvents: [], examCodeTries: [], // Learn: teachers' rubric bank (server/rubrics.js); quiz access codes and the page-leave log (server/exam-integrity.js)
    activityTypes: structuredClone(DEFAULT_ACTIVITY_TYPES),
    gradingPolicy: structuredClone(DEFAULT_GRADING_POLICY), // Learn's grading policy: fixed school-wide types, or teachers set their class's within limits (server/learn-grading.js)
    gradePolicyTerms: [], // the grading policy each term keeps from its first day of classes (types, weights, limits)
    classGrading: [], // a class's own activity types and weights (when the policy lets teachers set them), with every change
    courseImports: [], // Learn: content imported into a class (Moodle XML, Moodle backup, CSV): what was made and skipped (server/learn-import.js)
    evaluationProfiles: [], // the faculty evaluation export's column profiles (server/evaluation-export.js)
    evaluationExports: [], // the faculty evaluation export's log: who exported which term, for what purpose
    attendance: [], // one record per section per date: { records: { studentId: present|late|absent|excused } }
    files: [], // uploaded files' details; the bytes are in data/files/<id>
    resources: [], // class resources: a file or a link
    news: [], // school news posts, with reactions and comments
    events: [], // school events
    roleOverrides: {}, // ATLAS Control → Roles & permissions: { role: { add: [...], remove: [...] } } (shared/roles.js)
    settingsLog: [], // Settings center: who changed which setting, when, from what to what (server/config.js)
    counters: { studentNo: {}, employeeNo: {}, documentRequest: {}, appointment: {} }, // last number issued in each series (per year when the format has one)
    guardianLinks: [], // a parent or guardian account linked to a student, with what it may see (server/guardian.js)
    // ----- HRIS (server/hris.js) -----
    hrSettings: structuredClone(HR_DEFAULTS), // pay rules, contributions, tax tables, default schedule
    employees: [], // employee records, each at a campus; an account links to one with user.employeeId
    timeEntries: [], // the DTR: one record per employee per date (work, remote or leave)
    payrollRuns: [], // per campus and pay period (or bonus), with computed payslips
    payrollDeductions: [], // government payroll: an employee's loans and other recurring deductions
    leaveTypes: structuredClone(DEFAULT_LEAVE_TYPES),
    leaveCredits: [], // per-employee credits for a year, replacing the leave type's default
    leaveAccess: [], // a leave type given to, or taken from, one employee
    leaveAdjustments: [], // days added or taken away, with a reason
    requests: [], // leave and remote-work requests
    jobOpenings: [], // Recruitment: job openings posted by HR (server/recruitment.js)
    jobApplications: [], // applications to them, from applicant accounts (external) and employees (internal)
    jobDocuments: [], // applicants' documents against each opening's checklist; the files themselves are encrypted in data/applicant-files (server/recruitment-docs.js)
    plantillaItems: [], // the plantilla register: one record per position (item) as DBM issued it (server/plantilla.js)
    dueMarks: [], // Due dates: an occurrence marked done, snoozed or reopened, with who, when and the note; kept while the employee exists (server/due-dates.js)
    // Learning and development (server/hris-ld.js; shared/ld.js; PL-054, PL-055)
    ldTrainings: [], // trainings HR records at a campus: type, provider, dates, hours, slots, cost, status
    ldIdps: [], // one Individual Development Plan per employee per year: items; draft → submitted → approved or returned
    ldApplications: [], // training applications citing an IDP item: pending → approved / returned / disapproved; attended, completed
    ldRecords: [], // an employee's training records (PDS Section VII): from completed applications, or past trainings they add (verified by HR)
    ldSettings: mergeLdSettings(), // Training needs an IDP item (requireIdp)
    // Performance and rewards (server/hris-perf.js; shared/perf.js; PL-056, PL-058)
    perfRatings: [], // one IPCR rating per employee per rating period: the final numerical rating, who rated, the signed form; a development need below the required rating (an IDP item)
    rewards: [], // awards per employee: kind, title, date, conferred by, basis, cash amount, certificate
    perfSettings: mergePerfSettings(), // rating periods, the required rating, the kinds of award
    // Offboarding clearance (server/hris-clearance.js; shared/clearance.js; PL-060)
    clearances: [], // one per separation: date, reason, the offices that clear the employee, the files; open → completed or cancelled
    clearanceSettings: mergeClearanceSettings(), // the offices that clear an employee, the reasons for separation
    dueAlertsSent: {}, // Due dates: the lead days already sent to the bell, per occurrence and recipient group ({ key: { hr: [days], employee: [days] } }); pruned when it is done or gone
    guideEdits: [], // administrators' versions of the Help & guides pages (server/guides.js)
    // ----- Academic (server/academic.js) -----
    academicSettings: mergeAcademicSettings(), // grading scale, requirements, document fees, signatories
    colleges: [], // colleges/departments; a program belongs to one (program.collegeId)
    curricula: [], // a program's prospectus for a series: year levels → terms → courses; draft, posted or retired
    studentProfiles: [], // personal details, student type, educational background, requirements received
    gradeSheets: [], // one per section: submitted → approved → posted (or returned), with the grades
    academicRecords: [], // the permanent record: one subject result per student and term (or credited)
    gradeChanges: [], // rectifications and INC completions, approved by someone other than the requester
    documentRequests: [], // TOR, certificates…: requested → paid (an order of payment at the cashier) → processing → ready → released
    studentHolds: [], // holds an office puts on a student (library, accounting…): active until lifted; stop releases and transcripts
    issuedDocuments: [], // printed documents with a verification code and what they said
    auditLog: [], // who changed what in Academic
    graduations: [], legacyBatches: [], basicEdSettings: { enabled: false }, basicEdLearners: [], basicEdRecords: [], // graduation records, old-records batches (server/academic-records.js); basic education, off by default (server/basic-ed.js)
    // ----- Fees and free higher education (server/fees.js) -----
    feeSettings: mergeFeeSettings(), // the rules, each to confirm with CBSUA: laboratory fee basis, officially enrolled when, FHE rules, grant types
    feeSchedules: [], // per term, campus, program and year level: draft → submitted → approved (locked); lines linked to Finance's revenue items
    registrations: [], // a student's registration for a term: officially enrolled (when, how), the FHE decision, history
    assessments: [], // frozen assessments: lines, FHE, grants, net payable, the schedule version; re-assessing supersedes
    grants: [], // scholarships and grants per student and term, with UniFAST's validation result
    ordersOfPayment: [], // orders of payment from an assessment, paid with official receipts at the cashier
    unifastImports: [], // UniFAST validation files imported: who was matched and the result (not the file's rows)
    // ----- Finance (server/finance*.js) -----
    finSettings: mergeFinanceSettings(), // entity, funds, offices, PAPs, banks, signatories, numbering, taxes, thresholds, period lock
    finCounters: {}, // document number series
    finAccounts: mergeChart([]), // the chart of accounts (Revised Chart of Accounts for NGAs)
    finCards: [], // card file: suppliers, employees, accountable officers, agencies, individuals
    finJournals: [], // journal entry vouchers (posted or draft)
    finAppropriations: [], finAllotments: [], finAllocations: [], finNcas: [], finObligations: [], // budget: allotments, their allocations to offices, ORS/BURS
    finItems: [], finStock: [], finPrs: [], finPos: [], finIars: [], finRis: [], finCounts: [], // procurement and inventory
    finRfqs: [], finAbstracts: [], // requests for quotation and abstracts of quotations (finance-rfq.js)
    finPriceList: [], finPpmps: [], finApps: [], finRealignments: [], // procurement planning: CSE prices, PPMPs, APPs; budget realignment documents
    finProperty: [], finDepRuns: [], // PPE and semi-expendable property
    finIirusps: [], // reports of unserviceable semi-expendable property (IIRUSP), several items each
    finDvs: [], finLddaps: [], finLiquidations: [], finRemittances: [], finBankRecons: [], // disbursement
    finBooklets: [], finReceipts: [], finRcds: [], finRevenueTargets: [], // revenue
    finCashFlowMap: [], finFsNotes: [], // financial statements: the cash flow map's changes, the Notes per year
    finCashReports: [], finAcicAgreements: [], // certified cash reports (RCI, ADA issued, ACIC, FAR 4, RAAF) and the ACIC layout agreements (server/finance-cash-reports.js)
    finAttachments: [], finRouting: [], // files on Finance documents (the files themselves: data/finance-files, encrypted) and their routing log (server/finance-routing.js)
    finAudit: [], // who did what in Finance
    pdfSignatures: [], // PDF Studio's signature records: who signed which file (its SHA-256), for Verify a signed PDF
    auditSeal: null, // { seq, hash } of the audit log's last entry (server/audit.js): entries taken off its end are noticed
    auditDemo: [], // the demo school's sample audit trail (the real one is in audit-log.jsonl, server/audit.js)
    chatThreads: [], // Chat: conversations (one to one, groups, classes, office help desks; server/chat.js)
    chatMessages: [], // Chat: their messages
    chatReports: [], // Chat: messages reported to the administrators (System → Chat)
    chatSettings: mergeChatSettings(), // Chat: the administrators' switches (shared/chat.js)
    notifications: [], // the bell: one row per person and event, 60 days and 200 per person at most (server/notifications.js)
    // ----- Documents (server/documents.js); the files themselves are encrypted in data/documents -----
    docFolders: [], // folders: shared, or a person's own (My files), with their grants
    documents: [], // documents with their versions, check-out, grants, classification, trash and legal hold
    docLinks: [], // links for people outside the school (only a hash of each token)
    docEvents: [], // each document's and folder's activity
    docRefused: [], // uploads refused, with the reason (Document control)
    docNotices: [], // "your link was opened", "a file arrived" for the people concerned
    docSettings: {}, // Document control (server/dms/policy.js)
  };
}

export function mergeSettings(s = {}) {
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...s,
    enrollment: { ...DEFAULT_SETTINGS.enrollment, ...(s.enrollment || {}) },
    registration: { ...DEFAULT_SETTINGS.registration, ...(s.registration || {}), fields: mergeRegistrationFields(s.registration?.fields) },
    branding: { ...DEFAULT_SETTINGS.branding, ...(s.branding || {}) },
    security: { ...DEFAULT_SETTINGS.security, ...(s.security || {}) },
    learn: { ...DEFAULT_SETTINGS.learn, ...(s.learn || {}) },
    numbering: { ...DEFAULT_NUMBERING, ...(s.numbering || {}) },
    systems: Object.fromEntries(Object.entries(defaultSystemSettings()).map(([id, v]) => [id, { ...v, ...(s.systems?.[id] || {}) }])),
    sso: mergeSso(s.sso),
    cloudflare: mergeCloudflare(s.cloudflare),
    people: mergePeopleSettings(s.people),
    recruitmentStages: mergeRecruitmentStages(s.recruitmentStages),
    assessment: mergeAssessment(s.assessment),
    applicantDocs: mergeApplicantDocs(s.applicantDocs),
    appointmentPapers: mergeAppointmentSettings(s.appointmentPapers),
    dueDates: mergeDueSettings(s.dueDates),
    plantilla: mergePlantillaSettings(s.plantilla),
    tools: Object.fromEntries(Object.entries(defaultToolSettings()).map(([id, v]) => [id, { ...v, ...(s.tools?.[id] || {}) }])),
  };
}

function normalize(data) {
  const base = emptyData();
  const out = { ...base, ...data };
  for (const k of Object.keys(base)) if (Array.isArray(base[k]) && !Array.isArray(out[k])) out[k] = [];
  out.settings = mergeSettings(data.settings);
  out.modules = { ...defaultModuleConfig(), ...(data.modules || {}) };
  out.counters = { studentNo: {}, employeeNo: {}, documentRequest: {}, appointment: {}, orderOfPayment: {}, merf: {}, ...(data.counters || {}) };
  if (!out.dueAlertsSent || typeof out.dueAlertsSent !== 'object' || Array.isArray(out.dueAlertsSent)) out.dueAlertsSent = {}; // records from before due dates: nothing sent yet
  if (!Array.isArray(data.activityTypes)) out.activityTypes = structuredClone(DEFAULT_ACTIVITY_TYPES);
  out.hrSettings = mergeHrSettings(data.hrSettings);
  // A school that already ran (private, SSS) payroll before government payroll existed stays private
  // until someone switches it in Payroll setup.
  if (!data.hrSettings?.payrollSystem && (data.payrollRuns || []).some((r) => !r.system)) out.hrSettings.payrollSystem = 'private';
  out.academicSettings = mergeAcademicSettings(data.academicSettings);
  out.feeSettings = mergeFeeSettings(data.feeSettings);
  out.chatSettings = mergeChatSettings(data.chatSettings);
  out.ldSettings = mergeLdSettings(data.ldSettings);
  out.perfSettings = mergePerfSettings(data.perfSettings);
  out.clearanceSettings = mergeClearanceSettings(data.clearanceSettings);
  out.finSettings = mergeFinanceSettings(data.finSettings);
  out.finAccounts = mergeChart(data.finAccounts);
  out.finCounters = { ...(data.finCounters || {}) };
  if (!Array.isArray(data.leaveTypes)) out.leaveTypes = structuredClone(DEFAULT_LEAVE_TYPES);
  // Self-registered students from before nameTitle: their honorific was kept as the job title.
  for (const u of out.users) if (u.registeredVia === 'self' && TITLES.includes(u.title) && !u.nameTitle) (u.nameTitle = u.title), delete u.title;
  migrateLeaveTypes(out);
  migrateApplications(out); // job applications from before the recruitment stages (PL-015)
  migrateRatings(out); // single ratings from before several assessors become the HR office's rating (PL-021)
  ensureCampuses(out);
  // Assignments from before quizzes and activity types: tasks of the default type.
  for (const a of out.assignments) {
    a.kind ||= 'task';
    if (!a.typeId) a.typeId = (out.activityTypes.find((t) => t.id === (a.kind === 'quiz' ? 'short-quiz' : 'task')) || out.activityTypes[0])?.id || '';
  }
  return out;
}

// Every school has at least one campus. Data from before campuses (or a new, empty
// school) gets a "Main Campus", and records without a campus are placed in it.
export function ensureCampuses(data) {
  if (!data.campuses.length) data.campuses.push({ id: randomUUID(), name: 'Main Campus', code: 'MAIN', address: '', createdAt: new Date().toISOString() });
  const first = data.campuses[0].id;
  for (const s of data.sections) s.campusId ||= first;
  for (const k of ['employees', 'payrollRuns']) for (const x of data[k] || []) x.campusId ||= first;
  for (const u of data.users) if (u.role !== 'admin' && u.role !== 'applicant' && !(u.campusIds?.length)) u.campusIds = [first]; // applicants belong to no campus
  for (const k of ['news', 'events']) for (const x of data[k]) if (x.campusId === undefined) x.campusId = null; // null: every campus
  return data;
}

// ----- Writing the data file -----
// The store is written as compact JSON, one collection at a time: the file is exactly
// JSON.stringify(data), which every ATLAS reads, but no one string holds the whole store (V8 stops a
// string at about 512 million characters, which a school's year of records can pass). Small
// collections are written together, in pieces of about a megabyte.
const PIECE = 1 << 20;
function writeAll(fd, text) {
  const bytes = Buffer.from(text, 'utf8');
  for (let at = 0; at < bytes.length;) at += fs.writeSync(fd, bytes, at, bytes.length - at);
}
export function writeJsonFile(file, data, mode = 0o640) {
  const fd = fs.openSync(file, 'w', mode);
  try {
    let piece = '{';
    let first = true;
    for (const key of Object.keys(data)) {
      const value = JSON.stringify(data[key]);
      if (value === undefined) continue; // left out, as JSON.stringify leaves out undefined and functions
      piece += `${first ? '' : ','}${JSON.stringify(key)}:`;
      first = false;
      if (value.length < PIECE) {
        piece += value;
        if (piece.length < PIECE) continue;
      } else {
        writeAll(fd, piece);
        piece = value;
      }
      writeAll(fd, piece);
      piece = '';
    }
    writeAll(fd, `${piece}}`);
    fs.fsyncSync(fd); // on the disk before it takes the data file's name: a power cut leaves the old file or the new one
  } finally {
    fs.closeSync(fd);
  }
}
// A backup to download: the store written the same way to a file of its own, readable by ATLAS only,
// beside the data (or in the system's temporary folder), which the download then sends and deletes.
export function writeBackupFile(db, data = db.data) {
  const dir = db.dir || os.tmpdir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `backup-${randomUUID()}.json.tmp`);
  try {
    writeJsonFile(file, data, 0o600);
  } catch (err) {
    fs.rmSync(file, { force: true });
    throw err;
  }
  return file;
}

// ----- Reading the data file -----
// As one string when it fits, as always. A file too large for one string (V8 stops at about 512
// million characters) is the same JSON object read one collection at a time: the bytes of each value
// are found and parsed on their own. Older files, indented or not, read either way.
const WHOLE_MAX = 256 * 1024 * 1024;
// A file that cannot be read as JSON says so without quoting it: Node's own error carries the file's text,
// and the message goes to the server's log.
export function readJsonFile(file, { wholeMax = WHOLE_MAX } = {}) {
  try {
    if (fs.statSync(file).size <= wholeMax) return JSON.parse(fs.readFileSync(file, 'utf8'));
    return parseObjectByValue(fs.readFileSync(file));
  } catch (err) {
    if (err instanceof SyntaxError) throw new SyntaxError(`${path.basename(file)} is damaged: it is not complete JSON.`);
    throw err;
  }
}
// The newest copy of the data beside it (nightly, before an update, before a restore), to name when the
// data file cannot be read.
function newestCopy(dir) {
  try {
    const folder = path.join(dir, 'backups');
    const files = fs.readdirSync(folder).filter((f) => /^db-.*\.json$/.test(f)).map((f) => ({ f, at: fs.statSync(path.join(folder, f)).mtimeMs }));
    return files.length ? path.join(folder, files.sort((a, b) => b.at - a.at)[0].f) : null;
  } catch {
    return null;
  }
}
function readDataFile(file) {
  try {
    return readJsonFile(file);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    const copy = newestCopy(path.dirname(file));
    throw Object.assign(new Error(`The data file ${file} is damaged, so ATLAS did not start. ${copy ? `The newest copy is ${copy}: keep the damaged file aside, put this copy in its place and start ATLAS again.` : 'No copy was found in the backups folder beside it.'}`), { code: 'DATA_FILE_DAMAGED' });
  }
}
const isSpace = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
const notJson = () => {
  throw new SyntaxError('The data file is not a JSON object.');
};
function skipSpace(buf, i) {
  while (i < buf.length && isSpace(buf[i])) i++;
  return i;
}
function stringEnd(buf, i) { // buf[i] is the opening quote; the index after the closing one
  for (let j = i + 1; j < buf.length; j++) {
    if (buf[j] === 0x5c) j++; // \ escapes the next character
    else if (buf[j] === 0x22) return j + 1;
  }
  return notJson();
}
function valueEnd(buf, i) {
  const c = buf[i];
  if (c === 0x22) return stringEnd(buf, i);
  if (c === 0x7b || c === 0x5b) {
    let depth = 0;
    for (let j = i; j < buf.length; j++) {
      const x = buf[j];
      if (x === 0x22) j = stringEnd(buf, j) - 1;
      else if (x === 0x7b || x === 0x5b) depth++;
      else if ((x === 0x7d || x === 0x5d) && --depth === 0) return j + 1;
    }
    return notJson();
  }
  let j = i; // a number, true, false or null
  while (j < buf.length && !isSpace(buf[j]) && buf[j] !== 0x2c && buf[j] !== 0x7d && buf[j] !== 0x5d) j++;
  return j;
}
function parseObjectByValue(buf) {
  const out = {};
  let i = skipSpace(buf, 0);
  if (buf[i] !== 0x7b) notJson();
  i = skipSpace(buf, i + 1);
  if (buf[i] === 0x7d) return out;
  for (;;) {
    if (buf[i] !== 0x22) notJson();
    const keyEnd = stringEnd(buf, i);
    const key = JSON.parse(buf.toString('utf8', i, keyEnd));
    i = skipSpace(buf, keyEnd);
    if (buf[i] !== 0x3a) notJson();
    i = skipSpace(buf, i + 1);
    const end = valueEnd(buf, i);
    // As JSON.parse: an own property, whatever its name (even "__proto__").
    Object.defineProperty(out, key, { value: JSON.parse(buf.toString('utf8', i, end)), enumerable: true, writable: true, configurable: true });
    i = skipSpace(buf, end);
    if (buf[i] === 0x2c) i = skipSpace(buf, i + 1);
    else if (buf[i] === 0x7d && skipSpace(buf, i + 1) === buf.length) return out;
    else notJson();
  }
}

// saveSoon(): for changes that may wait a few seconds and that losing in a crash costs little (the
// time of a sign-in, a notification marked read). Calls within SAVE_SOON_MS make one save; a full
// save() meanwhile covers them. saveLater() is the same for what may wait minutes (where the audit log
// ends). flush() saves now if one is waiting (ATLAS calls it when it stops).
export const SAVE_SOON_MS = 5000;
export const SAVE_LATER_MS = 10 * 60 * 1000;
function waitingSave(run, ms) {
  let timer = null;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return {
    cancel,
    waiting: () => Boolean(timer),
    start() {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        run();
      }, ms);
      timer.unref?.();
    },
  };
}

// What people are told when the server cannot write the data file.
const FULL = new Set(['ENOSPC', 'EDQUOT']);
export function cannotSave(code) {
  return Object.assign(new Error(`ATLAS could not save this${FULL.has(code) ? ': the server\'s disk is full' : ''}. Nothing was changed. Tell the person who looks after the server, and try again later.`), { status: 503, saveFailed: true });
}

// While the data cannot be saved, a save is tried again at most this often.
const RETRY_MS = 5000;
export function openDb(file, { soonMs = SAVE_SOON_MS, laterMs = SAVE_LATER_MS, retryMs = RETRY_MS } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let data = normalize(fs.existsSync(file) ? readDataFile(file) : emptyData());

  // Written to a temporary file, then renamed over the data file: a crash mid-save leaves the last
  // complete file in place.
  const write = () => {
    db.generation += 1;
    soon.cancel(); // this save covers a waiting saveSoon
    later.cancel();
    const tmp = `${file}.tmp`;
    try {
      writeJsonFile(tmp, data, 0o640); // not readable by other accounts on the computer
      fs.renameSync(tmp, file);
    } catch (err) {
      try {
        fs.rmSync(tmp, { force: true }); // half a file on a full disk only takes room
      } catch {}
      if (!db.failing) console.error(`  Could not save the data file (${err.code || err.message}). Changes are refused until it can be saved.`);
      db.failing = { since: db.failing?.since || new Date().toISOString(), code: err.code || 'ERROR', triedAt: Date.now() };
      throw err;
    }
    if (db.failing) console.log('  The data file is saved again.');
    db.failing = null;
  };
  // A save that nobody is waiting for: what it holds stays in memory and is saved later.
  const quietly = () => {
    try {
      write();
      return true;
    } catch {
      return false;
    }
  };
  const db = {
    dir: path.dirname(file),
    file, // the data file itself (the Security monitor shows its size and checks its permissions)
    get data() {
      return data;
    },
    // How many times the data was saved (or replaced): a Finance request that failed puts the books back
    // only when nothing was saved since it started (server/api.js).
    generation: 0,
    failing: null, // { since, code } while the data file cannot be written
    rollbacks: 0, // how many times a change was dropped because it could not be saved
    onRollback: null, // called after one (server/api.js: what is worked out from the data)
    replace(next) {
      data = normalize(next);
      db.save();
    },
    // A change that cannot be saved is not kept either: every change is saved as it is made, so the data
    // file holds the data as it was before this one, and it is read again.
    save() {
      try {
        write();
      } catch (err) {
        if (!fs.existsSync(file)) throw err; // the very first save: there is nothing to go back to
        data = normalize(readDataFile(file));
        db.rollbacks += 1;
        db.onRollback?.();
        throw cannotSave(err.code);
      }
    },
    // While saving fails: tries again (not more often than retryMs). True when the data can be saved.
    trySave() {
      if (!db.failing) return true;
      if (Date.now() - db.failing.triedAt < retryMs) return false;
      return quietly();
    },
    saveSoon: () => soon.start(),
    saveLater: () => later.start(),
    flush() {
      if (soon.waiting() || later.waiting()) quietly();
    },
  };
  const soon = waitingSave(quietly, soonMs);
  const later = waitingSave(quietly, laterMs);
  if (!fs.existsSync(file)) db.save();
  return db;
}

// In-memory database for tests: nothing is written.
export function memoryDb(initial = emptyData()) {
  let data = normalize(initial);
  const db = {
    dir: null,
    generation: 0,
    get data() {
      return data;
    },
    replace(next) {
      data = normalize(next);
      db.generation += 1;
    },
    save() {
      db.generation += 1;
    },
    failing: null,
    rollbacks: 0,
    onRollback: null,
    trySave: () => true,
    saveSoon() {},
    saveLater() {},
    flush() {},
  };
  return db;
}

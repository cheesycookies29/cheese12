// The built-in forms catalog of Document circulation (server/forms.js): every form the school's
// people fill and hand in, or that ATLAS prints from its records, as the modules ask for them. ATLAS
// builds no templates: the school's administrator uploads each office's own copy in Document
// circulation. Until then the form is listed there as "Awaiting file" (a record made once from this
// catalog when the server starts), and the screens that ask for it say so (public/js/forms.js
// formLink: "Get the form", or "Form not uploaded yet (ask the … office)").
//
// Each entry:
//  - tag: a short code, T-NN, that stays with the form across versions. The screens that ask for a
//    form name it by its tag, never by its title, so a school may retitle its forms freely.
//  - title, module (shared/forms.js FORM_MODULES), category, office (who keeps it, as in "ask the …").
//  - kind: 'fill' (a blank form people fill and hand in) or 'reference' (ATLAS prints it from its
//    records; the uploaded copy is the office's reference layout).
//  - audience and public: who may download it by default. A form people fill goes to the account
//    types that hand it in, and is Public where people outside the school need it (a job
//    application, an enrollment form, a request for a document, the PDS applicants send). A
//    reference layout goes to the module's offices only (MODULE_OFFICES).
//  - usedAt: the screens (path and route) that ask for it, if any.
//
// Tag ranges: People T-01 to T-19 and T-70 to T-79; Finance T-20 to T-39; Academic T-40 to T-49 and
// T-60 to T-69; Learn and school-wide T-50 to T-59.

// Account types working for the school (the employees of every office).
const EMPLOYEES = ['teacher', 'registrar', 'dean', 'hr', 'payroll', 'staff', 'accountant', 'budget', 'cashier', 'supply', 'approver', 'admin'];
// The offices that run each module: they get its reference layouts.
export const MODULE_OFFICES = {
  home: ['admin'],
  uis: ['registrar', 'dean', 'admin'],
  lms: ['registrar', 'admin'],
  hris: ['hr', 'payroll', 'admin'],
  fmis: ['accountant', 'budget', 'cashier', 'supply', 'admin'],
  tools: ['admin'],
};
export const FORM_KINDS = [['fill', 'Form to fill'], ['reference', 'Reference layout']];
export const formKindLabel = (k) => FORM_KINDS.find(([x]) => x === k)?.[1] || '';

const fill = (tag, title, module, category, office, audience, usedAt = [], extra = {}) => ({ tag, title, module, category, office, kind: 'fill', audience, public: false, usedAt, ...extra });
const ref = (tag, title, module, category, office, usedAt = []) => ({ tag, title, module, category, office, kind: 'reference', audience: [...MODULE_OFFICES[module]], public: false, usedAt });
const PUBLIC = { public: true };
const HR = 'HR office';
const REG = 'registrar\'s office';
const ACC = 'accounting office';
const CASH = 'cashier\'s office';
const BUD = 'budget office';
const SUP = 'supply office';

export const FORM_CATALOG = [
  // ----- People (T-01 to T-19, T-70 to T-79) -----
  fill('T-01', 'Personal Data Sheet (CSC Form 212, current revision)', 'hris', 'Personnel records', HR, EMPLOYEES, ['/hris/#/jobs', '/hris/#/me/profile'], PUBLIC),
  ref('T-02', 'Work Experience Sheet', 'hris', 'Personnel records', HR, ['/hris/#/me/profile', '/hris/#/jobs/experience']),
  ref('T-03', 'Appointment form (CSC)', 'hris', 'Appointment', HR, ['/hris/#/recruitment']),
  ref('T-04', 'Panunumpa sa Katungkulan / Oath of Office', 'hris', 'Appointment', HR, ['/hris/#/recruitment']),
  ref('T-05', 'Certificate of Assumption to Duty', 'hris', 'Appointment', HR, ['/hris/#/recruitment']),
  fill('T-06', 'Certificate of employment / service (school format)', 'hris', 'Certificates', HR, ['hr', 'admin']),
  ref('T-07', 'Plantilla of Personnel (PSIPOP)', 'hris', 'Plantilla', HR, ['/hris/#/plantilla']),
  fill('T-08', 'Job vacancy publication (CSC format)', 'hris', 'Recruitment', HR, ['hr', 'admin'], ['/hris/#/recruitment']),
  fill('T-09', 'Statement of Assets, Liabilities and Net Worth (SALN, current version)', 'hris', 'Personnel records', HR, EMPLOYEES),
  fill('T-10', 'Application for Leave (CSC Form 6)', 'hris', 'Leave', HR, EMPLOYEES, ['/hris/#/me/requests']),
  fill('T-11', 'Request for missing time entries', 'hris', 'Attendance', HR, EMPLOYEES, ['/hris/#/me/requests']),
  fill('T-12', 'Work-from-home monitoring form (targets and accomplishments)', 'hris', 'Attendance', HR, EMPLOYEES, ['/hris/#/me/requests']),
  fill('T-13', 'Individual Performance Commitment and Review (IPCR)', 'hris', 'Performance', HR, EMPLOYEES, ['/hris/#/jobs']),
  fill('T-14', 'Individual Development Plan (IDP)', 'hris', 'Learning and development', HR, EMPLOYEES),
  ref('T-15', 'Payslip (school format with signatories)', 'hris', 'Payroll', HR, ['/hris/#/payroll', '/hris/#/me/payslips']),
  fill('T-16', 'Clearance (students and employees)', 'home', 'Clearance', 'registrar\'s office (students) or the HR office (employees)', [...EMPLOYEES, 'student'], ['/']),
  fill('T-17', 'Job application form / letter of application', 'hris', 'Recruitment', HR, ['hr', 'admin'], ['/hris/#/jobs'], PUBLIC),
  fill('T-18', 'Request for a certificate (certificate of employment, service record)', 'hris', 'Certificates', HR, EMPLOYEES),
  fill('T-19', 'Application for training (with the IDP)', 'hris', 'Learning and development', HR, EMPLOYEES),
  ref('T-70', 'Comparative assessment of applicants (selection board comparative list)', 'hris', 'Recruitment', HR, ['/hris/#/recruitment']),
  // CS Form 48: a prescribed form ATLAS is to print from the DTR, like the PSIPOP (no screen prints it yet).
  ref('T-71', 'Daily Time Record (CS Form 48)', 'hris', 'Attendance', HR),
  // ----- Finance (T-20 to T-39) -----
  ref('T-20', 'Obligation Request and Status (ORS) / Budget Utilization Request and Status (BURS)', 'fmis', 'Budget', BUD, ['/finance/#/obligations']),
  ref('T-21', 'Disbursement Voucher (DV)', 'fmis', 'Disbursement', ACC, ['/finance/#/dvs']),
  fill('T-22', 'Request for Check Cancellation and Notice of Check Cancellation', 'fmis', 'Cash', CASH, ['cashier', 'accountant', 'admin'], ['/finance/#/dvs']),
  ref('T-23', 'Report of Checks Issued', 'fmis', 'Cash', CASH),
  ref('T-24', 'Report of ADA Issued, ADA / LDDAP-ADA', 'fmis', 'Cash', CASH, ['/finance/#/lddap']),
  ref('T-25', 'Monthly Report of Accountability for Accountable Forms (RAAF)', 'fmis', 'Cash', CASH, ['/finance/#/booklets']),
  ref('T-26', 'Advice of Checks Issued and Cancelled (ACIC)', 'fmis', 'Cash', CASH),
  ref('T-27', 'Monthly Report of Disbursement', 'fmis', 'Reports', ACC),
  ref('T-28', 'Authority to Debit / Credit Account', 'fmis', 'Cash', CASH),
  ref('T-29', 'Financial statements and trial balance (the office\'s formats)', 'fmis', 'Reports', ACC, ['/finance/#/trial-balance', '/finance/#/statements']),
  ref('T-30', 'Budget reports: FRA and BFARs (FAR No. 1, 1-A, 2, 2-A)', 'fmis', 'Budget', BUD, ['/finance/#/budget-reports']),
  ref('T-31', 'Alphalist of Taxes Withheld', 'fmis', 'Tax', ACC, ['/finance/#/taxes']),
  fill('T-32', 'Procurement forms: PPMP, PR, RFQ, Abstract of Quotations, BAC Resolution, PO / JO, NOD, IAR', 'fmis', 'Procurement', SUP, EMPLOYEES, ['/finance/#/me/requests', '/finance/#/prs']),
  fill('T-33', 'Property Return Slip (semi-expendable and equipment)', 'fmis', 'Property', SUP, EMPLOYEES, ['/finance/#/property']),
  fill('T-34', 'Cash advance request', 'fmis', 'Disbursement', ACC, EMPLOYEES, ['/finance/#/advances']),
  fill('T-35', 'Liquidation Report (GAM Appendix 44), with the itinerary of travel, certificate of travel completed and reimbursement expense receipt', 'fmis', 'Disbursement', ACC, EMPLOYEES, ['/finance/#/advances']),
  ref('T-36', 'Requisition and Issue Slip (RIS, GAM Appendix 63)', 'fmis', 'Supplies', SUP, ['/finance/#/me/requests', '/finance/#/ris']),
  ref('T-37', 'Property Acknowledgment Receipt (PAR), Inventory Custodian Slip (ICS) and property / inventory transfer (PTR, ITR)', 'fmis', 'Property', SUP, ['/finance/#/property']),
  ref('T-38', 'Report of Collections and Deposits (RCD, GAM Appendix 26)', 'fmis', 'Cash', CASH, ['/finance/#/rcds']),
  ref('T-39', 'Semi-expendable property reports: IIRUSP, RegSPI and RSPI (COA Circular 2022-004)', 'fmis', 'Property', SUP, ['/finance/#/property']),
  // ----- Academic (T-40 to T-49, T-60 to T-69) -----
  ref('T-40', 'Transcript of Records (regular, transferee, graduate school, shifted, old records)', 'uis', 'Records', REG, ['/academic/#/requests']),
  ref('T-41', 'Certificate of Grades (chosen term)', 'uis', 'Certifications', REG, ['/academic/#/requests']),
  ref('T-42', 'Certification of Enrollment (chosen term)', 'uis', 'Certifications', REG, ['/academic/#/requests']),
  ref('T-43', 'GWA certification', 'uis', 'Certifications', REG, ['/academic/#/requests']),
  ref('T-44', 'Honorable dismissal / transfer credential and other certifications', 'uis', 'Certifications', REG, ['/academic/#/requests']),
  ref('T-45', 'Form 137 (laboratory high school)', 'uis', 'Records', REG),
  ref('T-46', 'Certificate of Registration (COR) with free-tuition lines', 'uis', 'Enrollment', REG, ['/academic/#/me/registration']),
  ref('T-47', 'Enrollment masterlist report', 'uis', 'Reports', REG, ['/academic/#/reports']),
  ref('T-48', 'Class record', 'lms', 'Grades', REG),
  fill('T-49', 'Enrollment form (new students and transferees)', 'uis', 'Enrollment', REG, ['student', 'registrar', 'admin'], ['/#register', '/academic/#/students'], PUBLIC),
  // ----- Learn and school-wide (T-50 to T-59) -----
  fill('T-50', 'Excuse letter', 'lms', 'Attendance', REG, ['student', 'guardian', 'teacher', 'registrar', 'admin'], ['/lms/#/']),
  fill('T-51', 'Class observation form', 'lms', 'Teaching', 'dean\'s office', ['teacher', 'registrar', 'admin']),
  fill('T-52', 'Request for ID replacement', 'home', 'Requests', 'registrar\'s office (students) or the HR office (employees)', [...EMPLOYEES, 'student'], ['/']),
  fill('T-53', 'Travel order / request for authority to travel', 'hris', 'Travel', HR, EMPLOYEES),
  // ----- Academic, continued -----
  fill('T-60', 'Request for a document (transcript, certification, authenticated copy)', 'uis', 'Records', REG, ['student', 'registrar', 'admin'], ['/academic/#/me/requests', '/academic/#/requests'], PUBLIC),
  fill('T-61', 'Shifting form (change of program)', 'uis', 'Enrollment', REG, ['student', 'registrar', 'dean', 'admin'], ['/academic/#/students']),
  fill('T-62', 'Change of grade / completion of INC form', 'uis', 'Grades', REG, ['teacher', 'registrar', 'dean', 'admin'], ['/academic/#/students', '/academic/#/changes']),
  ref('T-63', 'Grade sheet (report of grades)', 'uis', 'Grades', REG, ['/academic/#/grade-sheets']),
  ref('T-64', 'Free higher education billing forms (UniFAST Form 2 billing details, with the list of grantees)', 'uis', 'Free higher education', REG, ['/academic/#/reports']),
];

// ----- Tags -----
// A tag: letters, digits and dashes, up to 16, in capitals ("t-01" is "T-01").
export const TAG_MAX = 16;
export const TAG_RE = /^[A-Z0-9](?:[A-Z0-9-]{0,14}[A-Z0-9])?$/;
export const normalizeTag = (v) => String(v ?? '').trim().toUpperCase().replace(/\s+/g, '-').slice(0, TAG_MAX + 4);
export const catalogEntry = (tag) => FORM_CATALOG.find((e) => e.tag === normalizeTag(tag)) || null;
export const CATALOG_TAGS = FORM_CATALOG.map((e) => e.tag);

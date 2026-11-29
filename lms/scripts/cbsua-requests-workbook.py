# Builds ATLAS_vs_CBSUA_EndUser_Requests.xlsx: CBSUA's punch list joined with the council's maps.
import re, sys
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.formatting.rule import FormulaRule

SRC = sys.argv[1]
import os
MAT = os.environ.get('MATRIX_DIR', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'council', '2026-11-cbsua-requests', 'matrix')) + '/'
OUT = sys.argv[2]

def clean(s):
    s = re.sub(r'\*\*(.+?)\*\*', r'\1', s or '')
    s = s.replace('`', '').replace('<br>', '\n').strip()
    return '' if s in ('—', '-') else s

def rows_of(md):
    out = {}
    for line in open(MAT + md, encoding='utf-8'):
        m = re.match(r'^\|\s*((?:LMS-|UIS-|X-)?PL-\d+)\s*\|(.*)\|\s*$', line)
        if not m: continue
        cells = [c.strip() for c in re.split(r'(?<!\\)\|', m.group(2))]
        if len(cells) < 6: continue
        out[m.group(1)] = dict(area=clean(cells[0]), request=clean(cells[1]), status=clean(cells[2]), where=clean(cells[3]), meet=clean(cells[4]), effort=clean(cells[5]))
    return out

def section(md, title):
    text = open(MAT + md, encoding='utf-8').read()
    m = re.search(r'^## ' + re.escape(title) + r'.*?$(.*?)(?=^## |\Z)', text, re.S | re.M)
    return m.group(1).strip() if m else ''

maps = {'HRIS': rows_of('hris.md'), 'FMIS': rows_of('fmis.md')}
al = rows_of('academic-lms.md')
maps['LMS'] = {k[4:]: v for k, v in al.items() if k.startswith('LMS-')}
maps['UIS'] = {k[4:]: v for k, v in al.items() if k.startswith('UIS-')}
maps['Cross-System'] = {k[2:]: v for k, v in al.items() if k.startswith('X-')}

# Council plan per item
DECLINED = {('LMS', 'PL-07'), ('LMS', 'PL-09'), ('LMS', 'PL-14'), ('HRIS', 'PL-041'), ('FMIS', 'PL-65'), ('FMIS', 'PL-79'), ('FMIS', 'PL-71'), ('FMIS', 'PL-78'), ('UIS', 'PL-10'), ('UIS', 'PL-52')}
DECLINE_NOTE = {
    ('LMS', 'PL-07'): 'Redesigned: one ATLAS account per person; faculty accounts are managed in the Admin panel (Teachers), which is Learn\'s admin; People is to become the source for faculty.',
    ('LMS', 'PL-09'): 'Redesigned: one ATLAS account per person; roles are set in Roles & permissions and per-account Access (Configurable, as LMS PL-08).',
    ('LMS', 'PL-14'): 'Declined as asked: no lockdown browser or webcam. Instead: time limits, shuffled questions, page-leave logs disclosed to students; Safe Exam Browser possibly later, opt-in per exam.',
    ('HRIS', 'PL-041'): 'Declined: no auto-approval. Reminders, then escalation to the next officer.',
    ('FMIS', 'PL-65'): 'Partly declined: accounts with balances or use are deactivated, not deleted; unused accounts can be hidden.',
    ('FMIS', 'PL-79'): 'Declined: posted or cancelled entries are never deleted; hidden from the default lists instead.',
    ('FMIS', 'PL-71'): 'Redesigned: "Copy as a new draft" instead of reopening a cancelled beginning balance.',
    ('FMIS', 'PL-78'): 'Redesigned: "Copy as a new draft" instead of reopening a cancelled JEV; a prior-period entry once statements are issued.',
    ('UIS', 'PL-10'): 'Redesigned: the administrator configures the grade-change route but is never a step in it.',
    ('UIS', 'PL-52'): 'Redesigned pending DPO and legal office: hold release of official documents (TOR, certifications), not the student\'s view of own grades.',
}
DECISION = {
    ('FMIS', 'PL-30'): 'Decision needed: a draft PO without a supplier is fine; an approved PO needs one.',
    ('FMIS', 'PL-47'): 'Decision needed: ACIC changes need the COA auditor\'s and the bank\'s written agreement.',
    ('FMIS', 'PL-48'): 'Decision needed: ACIC changes need the COA auditor\'s and the bank\'s written agreement.',
    ('FMIS', 'PL-49'): 'Decision needed: removing ACIC signature lines needs COA\'s written agreement.',
    ('FMIS', 'PL-50'): 'Decision needed: ACIC changes need the COA auditor\'s and the bank\'s written agreement.',
    ('UIS', 'PL-24'): 'Decision needed: the Accounting Office confirms whether the doc stamp line is proof of documentary stamp tax paid.',
    ('HRIS', 'PL-035'): 'Decision needed: SALN out of the pilot; the DPO decides whether ATLAS holds SALNs.',
}
def ids(tab, *rng):
    out = set()
    for a in rng:
        if isinstance(a, tuple):
            for n in range(a[0], a[1] + 1): out.add((tab, fmt(tab, n)))
        else: out.add((tab, fmt(tab, a)))
    return out
def fmt(tab, n): return f'PL-{n:03d}' if tab == 'HRIS' else f'PL-{n:02d}'
NEW_MODULE = {}
# Only items still to build. Recruitment, the plantilla register, appointments, due dates (People) and
# fees with free higher education (Academic) were built in November 2026; their entries were removed.
for k in ids('HRIS', 17, 32): NEW_MODULE[k] = 'PDS wave'
for k in ids('HRIS', 54, 55, 56, 58): NEW_MODULE[k] = 'L&D, SPMS/IPCR and rewards wave'
for k in ids('FMIS', 4, 22, (24, 28), 119): NEW_MODULE[k] = 'PPMP / APP wave'
for k in ids('FMIS', 5, 113, 114, 115): NEW_MODULE[k] = 'Procurement pipeline wave'
for k in ids('FMIS', 94): NEW_MODULE[k] = 'Year-end statements (Cash Flows, Notes)'
for k in ids('UIS', 33, 44): NEW_MODULE[k] = 'Form 137 (with document templates)'

def plan(tab, iid, status, full=''):
    k = (tab, iid)
    built = re.search(r'\b(20\d\d-\d\d-\d\d)\b', full or '')
    if k in DECLINED: return 'Declined / redesigned', DECLINE_NOTE[k]
    if k in DECISION: return 'Decision needed', DECISION[k]
    s = status.lower()
    if s.startswith('has'): return 'No build needed', (f'Built in ATLAS on {built.group(1)}; show it in the office demo.' if built else 'ATLAS already does this; show it in the office demo.')
    if s.startswith('configurable'): return 'No build needed', 'Already an admin setting in ATLAS; set it during onboarding.'
    if s.startswith('not atlas'): return 'No build needed', 'About the current vendor\'s own system; see the ATLAS note for the matching safeguard.'
    if k in NEW_MODULE: return 'New module (later wave)', NEW_MODULE[k]
    return 'Configuration / build', ''

CHANGES = [
    ('2026-11-29', 'Enrollment workflow fixes (UIS PL-02/03, 11, 25, 26, 28, 29, 36, 38, 39, 46, 51, 52; LMS PL-12)', "From the workflow review: grades post only for officially enrolled students (teachers see each student's registration status; posting others needs a reason); no order of payment before the FHE decision; Create Student Account asks program, student type and year, sex, birth date, citizenship, LRN, address and first degree (each Hidden/Optional/Required); document requests with a fee are paid at the cashier through an order of payment; TOR and certification prints need a request or a reason; holds by office block document release (and can hide grades: setting, off); FHE billing CSV lists officially enrolled students; a warning when a fee schedule lacks fee kinds; Learn seat requests limited to the student's program; nobody approves a fee schedule they submitted. UIS PL-52 Has (setting)."),
    ('2026-11-29', 'All (owner request): forms catalog in ATLAS', "Forms catalog built into ATLAS Document circulation: the 59 forms of the 'CBSUA form templates' sheet are already listed there, each under the tag T-NN (the same number as CBSUA-T-NN, without the school prefix) with the status Awaiting file, its module, category, office and who it is for (forms to fill: the account types that hand them in, Public for the PDS, job application, enrollment form and request for a document; reference layouts: the module's offices only). The CBSUA admin (or the module's keeper) chooses Upload the file on each row: it is published at once. Forms CBSUA does not use: More -> Not used here (can be undone). Every screen that asks for a form shows Get the form (or 'Form not uploaded yet (ask the ... office)'): File a request (T-10, T-12), My HR record (T-01), applicant checklists (PDS T-01, performance rating T-13, job application T-17; HR sets a form tag per checklist item), Request a document (T-60), student requirements and Create Student Account (T-49), grade changes (T-62), grade sheets (T-63), attendance (T-50), cash advances and liquidation (T-34, T-35), Request supplies (T-36), purchase request (T-32), Certify Box C (T-21), Void payment (T-22), property Return (T-33). Forms gain a Tag field (unique, kept across versions) and an Office field. Statuses unchanged."),
    ('2026-11-29', 'All (owner request): forms to submit', "Forms to submit, rechecked across every module: 59 forms tagged (20 new), with where each is submitted in ATLAS. The 'CBSUA form templates' sheet has a new column 'Submitted at / required by (ATLAS screen)'. New tags: People CBSUA-T-17 to T-19 and T-70 (job application form, request for a certificate, application for training, comparative assessment of applicants); Finance T-34 to T-39 (cash advance request, liquidation report, RIS, PAR/ICS/PTR, RCD, semi-expendable property reports); Academic T-49 and T-60 to T-64 (enrollment form, request for a document, shifting form, change of grade / INC completion, grade sheet, UniFAST billing forms); Learn T-50 and T-51 (excuse letter, class observation form); school-wide T-52 and T-53 (ID replacement, travel order). Corrected: the clearance (T-16) is school-wide; MERF (T-11) also covers PL-042, IPCR (T-13) PL-021, DV (T-21) PL-117."),
    ('2026-11-29', 'All 269 (matrix review)', 'Matrix review: statuses and texts brought up to date with the November builds; 3 status changes (HRIS PL-029 Has, FMIS PL-106 Partly, LMS PL-09 Configurable); how-to steps checked in the app and corrected; the duplicate PL-021 how-to removed.'),
    ('2026-11-29', 'UIS PL-11, 26, 28, 29, 38, 39, 51', "Fees and free higher education: fee schedules per term, campus, program and year level (registrar prepares, accountant approves); registration status and assessments from the student's load; FHE eligibility rules confirmed by the registrar, with the RA 10931 line on the assessment and the COR; scholarships and grants with UniFAST validation import and billing amounts; orders of payment in the cashier's queue with the official receipt posting to the revenue items; students see My assessment; reports. All seven Has (rules and templates to confirm)."),
    ('2026-11-29', 'Owner decision: forms through the document catalog', "As in the ERP, every form to be printed is uploaded by the CBSUA admin in Document circulation and downloaded there; ATLAS builds no document templates for now. Form-only requests moved to Configurable: HRIS PL-001, 026, 031, 035, 036, 044; FMIS PL-34, 35, 112. The 'CBSUA form templates' sheet now lists every form as uploaded by the CBSUA admin."),
    ('2026-11-27', 'QA and security pass (PL-003 to PL-053, Document circulation, registration)', "Security review and QA of everything built this month, all findings fixed: Confirm the appointment needs the right to manage accounts to set an account type; work experience campus-scoped; selection-board members cannot apply to openings they judge; stricter file checks for every upload (macros, programs inside ZIP and Office files, encrypted or scripted PDFs); capped downloads and uploads; due dates marked done stay in the history with Reopen; 'Upload the new file' replaces the file HR sent back; warnings before issuing appointment papers; readable buttons in dark mode with the school's colour."),
    ('2026-11-27', 'All (owner request): CBSUA form templates', "New sheet 'CBSUA form templates' and a 'CBSUA form template (tag)' column: the forms specific to CBSUA that the requests depend on (CBSUA-T-01 to CBSUA-T-48), what each is for, the items it answers, and where it will be tagged and uploaded in ATLAS Document circulation once the office sends its template."),
    ('2026-11-26', 'HRIS PL-053', 'Due dates and alerts: renewal, probation evaluation, step increment and retirement dates from the appointment data; rules with lead days and recipients (HR settings -> Alerts and due dates); Due dates page with mark done, snooze, CSV and print; bell alerts once per lead day; HR dashboard card. PL-053 Has.'),
    ('2026-11-26', 'All (owner request): Document circulation', 'Document circulation: one place to upload and keep every downloadable form of every module except Documents (Admin panel or any system -> System -> Document circulation, and Tools beside PDF Studio). Each upload is a new version kept encrypted with who uploaded it and when; a Versions dropdown downloads earlier ones; restore, retire. Per-module managers (registrar: Academic and Learn; HR Manager: People; Chief Accountant: Finance). Users get the current version under Forms & downloads in each system; public forms on the sign-in page.'),
    ('2026-11-26', 'HRIS PL-023, PL-025 (also PL-017, PL-032)', 'Work experience entries (employee, HR, applicant) with HR verification, CSV import and a printable Work Experience Sheet. Appoint a Selected applicant: appointment form, Panunumpa sa Katungkulan, Oath of Office (English) and Certificate of Assumption from editable wording; numbered issues, reprint, cancel and reissue; confirm makes the person an employee (same sign-in), fills the plantilla item and counts the opening; date of assumption issues the certificate. PL-023 and PL-025 Has; PL-017 and PL-032 Partly.'),
    ('2026-11-26', 'HRIS PL-021, PL-022 (also PL-006, PL-007)', 'Selection board: assessors named per opening rate independently; combined by average, average without highest and lowest, or board consensus; Performance rating criterion; comparative list with per-assessor breakdown and signature lines. Applicant documents: checklist per opening, uploads per item (type checked, encrypted, 2 MB per file by default), Accepted / Needs a new file with notes on the bell, completeness, optional required-before-applying. PL-021 and PL-022 Has; PL-006 and PL-007 Partly (settings for applicant documents).'),
    ('2026-11-26', 'HRIS PL-018, PL-019, PL-020 (also PL-021, PL-066)', 'Recruitment assessment: assessment templates per position category (Faculty, Non-teaching) with criteria and weights totalling 100% (example templates to replace with the merit selection plan); HR rates applicants per criterion, ATLAS totals and ranks them, comparative list (CSV, A4 print); applicant profile for HR (prints on A4); opt-in pool of applicants (12 months by default) with search and Invite to apply. PL-018, 019, 020 Has; PL-021 Partly (several assessors still to come); PL-066 note.'),
    ('2026-11-26', 'Owner request (not in the 269)', 'Student self-registration: a Register account button on the sign-in page opens Create Student Account (preferred campus, title, first/middle/last name, email, mobile, password and confirmation, Terms of Use and Privacy Policy). Accounts stay pending until the registrar admits them; everyone can sign in with their username or email. Replaces Apply for admission.'),
    ('2026-11-26', 'HRIS PL-016', 'Applicant sign-up fields: HR shows, hides or requires each optional field (mobile, sex, date of birth, home address, highest education, preferred campus = the "branch"); only the mobile number is shown by default; document uploads and an employee ID are never asked at sign-up. PL-016 now Has.'),
    ('2026-11-26', 'HRIS PL-015', 'Application progress tracker in People: applicants (and employees who applied) see the recruitment stages with dates, what happens at the current stage, HR\'s notes (from "HR office") and the outcome; the bell links to it. Stages are configurable with fixed meanings (HR settings -> Recruitment stages): default Application received, Initial screening, Assessment (examination or interview), Deliberation, Final decision; outcomes Selected, Not qualified, Not selected, Withdrawn. HR moves applications forward, back one stage with a reason, or to an outcome, singly or in bulk, with a note and an internal remark. Earlier statuses migrated. PL-015 now Has; default stages to confirm against the school\'s merit selection plan.'),
    ('2026-11-26', 'HRIS PL-014 (also PL-027, PL-045)', 'Plantilla register in People: one record per DBM item number (recorded as issued) with position, salary grade, authorized and actual annual salary, office, campus, fund source and status (Filled, Vacant, Unfunded, Abolished); the incumbent is linked to the employee record; filters, totals, CSV and a printable PSIPOP (Legal landscape). Columns to confirm against HR\'s PSIPOP sample. Vacant items can post a job opening (PL-027); items carry a fund source (PL-045 now Partly).'),
    ('2026-11-26', 'HRIS PL-003, PL-004 (also PL-015, 027, 028, 029)', 'Recruitment, first slice in People: HR posts job openings (salary from the salary grade, plantilla item, CSC qualification standards, Internal only or Open to all) and follows applications with a status; outsiders sign up with basic details for a temporary applicant account (365 days by default, warned before, closed, then removed; Selected applicants kept); employees apply internally with their own account (PL-004 redesigned: no second account). PL-003, 004 and 028 now Has; 015, 027 and 029 Partly.'),
    ('2026-11-26', 'UIS PL-16, 37, 49; HRIS PL-026', 'School branding: the whole app can lead with the school (Branding -> "Our school, powered by ATLAS"). Notes added; statuses unchanged.'),
    ('2026-11-25', 'All 269', 'First version: every item mapped against ATLAS and reviewed by the council.'),
]
BRAND_NOTE = 'Update 2026-11-26: the whole app can now lead with the school (Admin panel -> Settings & branding -> Branding -> "Our school, powered by ATLAS"): seal, short name and colours in the top bar, sign-in pages, system names and icons.'
UPDATES = {('UIS', 'PL-16'): BRAND_NOTE + ' Several logos on one document still wait for document templates.',
           ('UIS', 'PL-37'): BRAND_NOTE, ('UIS', 'PL-49'): BRAND_NOTE,
           ('HRIS', 'PL-026'): BRAND_NOTE + ' Letterhead lines: CBSUA\'s forms with their letterhead go in Document circulation (owner decision 2026-11-29); document templates deferred.'}

# CBSUA's own forms: templates to collect and tag in Document circulation (owner's request, 2026-11-27).
# Two kinds (owner decision 2026-11-29): forms people fill are uploaded in Document circulation and
# downloaded there; documents ATLAS prints from its own records keep printing from ATLAS, and the
# uploaded form is the reference layout.
FORM_PRINTS = "ATLAS prints it from its records; the uploaded form in Document circulation is the reference layout"
FORM_BLANK = 'Uploaded by the CBSUA admin in Document circulation; users download and print it (no ATLAS template for now)'
# (tag, form, tab, items, kind, Document circulation module, suggested category, office that provides it, note,
#  submitted at / required by: who hands it to whom, and the ATLAS screen where it is submitted, typed or asked for)
# Tag ranges: People T-01 to T-19, Finance T-20 to T-39, Academic T-40 to T-49 (full; overflow T-60 to T-69),
# Learn and school-wide (General) T-50 to T-59, People overflow T-70 to T-79. Rechecked across every module on 2026-11-29.
FORM_TEMPLATES = [
    ('CBSUA-T-01', 'Personal Data Sheet (CSC Form 212, current revision)', 'HRIS', ['PL-017', 'PL-030', 'PL-031'], FORM_BLANK, 'People', 'Personnel records', 'HR office', 'ATLAS keeps only the work experience part (PL-023); the rest of the PDS is not built (PL-017).',
     "Applicant or employee -> HR: People -> Job openings -> the opening -> Your documents -> Upload on 'Personal Data Sheet (CS Form 212)', a required item of both default checklists (HR settings -> Applicant documents; Edit on the opening). An employee's own PDS for the 201 file goes to HR on paper."),
    ('CBSUA-T-02', 'Work Experience Sheet', 'HRIS', ['PL-023'], FORM_PRINTS, 'People', 'Personnel records', 'HR office', 'CSC asks for it with the PDS; it is not on the default applicant checklists.',
     'Typed by the employee (People -> My HR record -> Work experience) or applicant (People -> My work experience), printed with Work Experience Sheet -> Print; HR verifies the entries. When HR wants it with an application, HR adds it to the opening\'s Documents to upload.'),
    ('CBSUA-T-03', 'Appointment form (CSC)', 'HRIS', ['PL-025'], FORM_PRINTS, 'People', 'Appointment', 'HR office', 'Wording, signatories and form number in HR settings -> Appointment papers.',
     'Issued by HR, not submitted in ATLAS: People -> Recruitment -> Job openings -> the opening -> Appoint -> Issue papers. The signed form goes to CSC with the appointment requirements, outside ATLAS.'),
    ('CBSUA-T-04', 'Panunumpa sa Katungkulan / Oath of Office', 'HRIS', ['PL-025'], FORM_PRINTS, 'People', 'Appointment', 'HR office', 'Wording, signatories and form number in HR settings -> Appointment papers.',
     'Issued by HR (Appoint -> Issue papers); the appointee signs it before the administering officer and HR keeps it, outside ATLAS.'),
    ('CBSUA-T-05', 'Certificate of Assumption to Duty', 'HRIS', ['PL-025'], FORM_PRINTS, 'People', 'Appointment', 'HR office', 'Wording, signatories and form number in HR settings -> Appointment papers.',
     'Issued by HR: Appoint -> Date of assumption -> Record the date of assumption (Issue the certificate now); signed by the head of office and kept by HR.'),
    ('CBSUA-T-06', 'Certificate (employment / service) with the updated header', 'HRIS', ['PL-024', 'PL-026'], FORM_BLANK, 'People', 'Certificates', 'HR office', 'ATLAS issues no certificate of employment or service record yet (PL-024, PL-059); HR fills the uploaded template.',
     'Issued by HR on an employee\'s request (the request: CBSUA-T-18); no ATLAS screen.'),
    ('CBSUA-T-07', 'Plantilla of Personnel (PSIPOP)', 'HRIS', ['PL-014'], FORM_PRINTS, 'People', 'Plantilla', 'HR office', 'Legal landscape; signatories in Plantilla -> Signatories.',
     'HR -> budget office and DBM: People -> Plantilla -> Print PSIPOP; submitted outside ATLAS.'),
    ('CBSUA-T-08', 'Job vacancy publication (CSC format)', 'HRIS', ['PL-027'], FORM_BLANK, 'People', 'Recruitment', 'HR office', 'The CSC publication print is still to build (PL-027); until then HR fills the uploaded format from the opening.',
     'HR -> CSC for publication, outside ATLAS; the opening itself is typed in People -> Recruitment -> Job openings -> New opening (or Plantilla -> a vacant item -> Post a job opening).'),
    ('CBSUA-T-09', 'Statement of Assets, Liabilities and Net Worth (SALN, current version)', 'HRIS', ['PL-035'], FORM_BLANK, 'People', 'Personnel records', 'HR office', '',
     'Employee -> HR, on paper, yearly; ATLAS has no SALN screen (PL-035: the DPO decides whether ATLAS ever holds SALNs).'),
    ('CBSUA-T-10', 'Application for Leave (CSC Form 6) with the updated header', 'HRIS', ['PL-036'], FORM_BLANK, 'People', 'Leave', 'HR office', 'Leave is filed and approved in ATLAS, which prints no leave application (PL-036). Demo copy: HR-F-012 in People\'s Forms & downloads.',
     'Typed: People -> Leave & requests -> File a request (employee -> HR, who decides in People -> Leave & approvals). A leave filed on this paper form: HR enters it with Record leave on the employee\'s leave page.'),
    ('CBSUA-T-11', 'MERF (request for missing time entries)', 'HRIS', ['PL-040', 'PL-041', 'PL-042'], FORM_BLANK, 'People', 'Attendance', 'HR office', 'Paper MERF: HR corrects the DTR. Whether this makes PL-040 Partly is for the owner to decide.',
     'Employee -> approving officer -> HR, on paper; no ATLAS screen (PL-040 Missing). HR then corrects the entry in People -> Attendance (DTR).'),
    ('CBSUA-T-12', 'Work-from-home monitoring form (targets and accomplishments)', 'HRIS', ['PL-044'], FORM_BLANK, 'People', 'Attendance', 'HR office', '',
     'Employee -> supervisor and HR, on paper. The remote day itself is filed in People -> Leave & requests -> File a request -> Remote work (work from home), which takes no attachment.'),
    ('CBSUA-T-13', 'Individual Performance Commitment and Review (IPCR), legal landscape', 'HRIS', ['PL-001', 'PL-021', 'PL-056'], FORM_BLANK, 'People', 'Performance', 'HR office / PMT', 'ATLAS has no IPCR (PL-056).',
     "Employee -> head and PMT, on paper. Asked for in ATLAS as 'Performance rating' (optional item of both default applicant checklists: People -> the opening -> Your documents); the source of the Performance rating criterion assessors rate (People -> Ratings to do); due at the probation evaluation (People -> Due dates)."),
    ('CBSUA-T-14', 'Individual Development Plan (IDP)', 'HRIS', ['PL-054'], FORM_BLANK, 'People', 'Learning and development', 'HR office', '',
     'Employee -> head and HR, on paper, yearly; no ATLAS screen (no L&D module, PL-054).'),
    ('CBSUA-T-15', 'Payslip (CBSUA format with signatories)', 'HRIS', ['PL-008', 'PL-050', 'PL-051'], FORM_PRINTS, 'People', 'Payroll', 'HR office / Accounting', '',
     'Issued by payroll, not submitted: People -> Payroll -> the run -> payslips; employees see My payslips.'),
    ('CBSUA-T-16', 'Clearance (students and employees)', 'HRIS', ['PL-060'], FORM_BLANK, 'ATLAS home (school-wide)', 'Clearance', 'HR office (employees) / Registrar (students)', 'Corrected 2026-11-29: the clearance is school-wide (students leaving or graduating, employees leaving or retiring), as the demo copy GEN-F-001 on the ATLAS home shows; it was listed under People only.',
     'Leaving employee -> each office -> HR; leaving or graduating student -> each office -> registrar; on paper. ATLAS has no clearance checklist or upload (PL-060 Missing): separation is a date and the Inactive status on the employee record.'),
    ('CBSUA-T-17', 'Job application form / letter of application', 'HRIS', ['PL-022'], FORM_BLANK, 'People', 'Recruitment', 'HR office', 'New 2026-11-29. Demo copy HR-F-020, Public, says "upload it with your application", but no default checklist item asks for it.',
     "Applicant -> HR: downloaded from the sign-in page's Forms (Public) or People -> Forms & downloads; uploaded under the opening -> Your documents only if HR adds an item for it (Edit -> Documents to upload, or HR settings -> Applicant documents). The typed alternative is the Cover note on People -> Job openings -> Apply."),
    ('CBSUA-T-18', 'Request for a certificate (certificate of employment, service record)', 'HRIS', ['PL-024', 'PL-059'], FORM_BLANK, 'People', 'Certificates', 'HR office', 'New 2026-11-29. The certificate HR then issues is CBSUA-T-06.',
     "Employee -> HR, on paper; ATLAS has no HR request for certificates (PL-059 Partly; Academic's document requests are the pattern to follow)."),
    ('CBSUA-T-19', 'Application for training (linked to the IDP)', 'HRIS', ['PL-054', 'PL-055'], FORM_BLANK, 'People', 'Learning and development', 'HR office', 'New 2026-11-29.',
     'Employee -> head -> HR / L&D, on paper, with the IDP (CBSUA-T-14); no ATLAS screen (no L&D module, PL-054, PL-055).'),
    ('CBSUA-T-70', 'Comparative assessment of applicants (HRMPSB comparative list)', 'HRIS', ['PL-018', 'PL-021'], FORM_PRINTS, 'People', 'Recruitment', 'HR office / HRMPSB secretariat', 'New 2026-11-29 (People overflow: T-01 to T-19 are full, so People continues at T-70). Title and signature line in HR settings -> Assessment templates.',
     'Selection board (HRMPSB) -> appointing officer: assessors rate in People -> Ratings to do; HR prints People -> Recruitment -> Job openings -> the opening -> Comparative list -> Print.'),
    ('CBSUA-T-20', 'Obligation Request and Status (ORS) / Budget Utilization Request and Status (BURS)', 'FMIS', ['PL-10', 'PL-15', 'PL-99'], FORM_PRINTS, 'Finance', 'Budget', 'Budget office', '',
     'Requesting office (Box A) -> budget office (Box B): typed in Finance -> Obligations -> New, or made from a PO or a payroll run; printed from the record.'),
    ('CBSUA-T-21', 'Disbursement Voucher (DV)', 'FMIS', ['PL-06', 'PL-100', 'PL-101', 'PL-117'], FORM_PRINTS, 'Finance', 'Disbursement', 'Accounting office', 'Its supporting documents (invoices, receipts, contracts) are evidence, not school forms; ATLAS takes no attachments on Finance documents (PL-117).',
     "Requesting office -> accounting (Box C) -> head of agency (Box D): Finance -> Disbursement vouchers -> New voucher -> Submit to accounting; Box C: Certify, ticking 'supporting documents complete and amount claimed proper' (the documents themselves stay on paper)."),
    ('CBSUA-T-22', 'Request for Check Cancellation and Notice of Check Cancellation', 'FMIS', ['PL-34', 'PL-35'], FORM_BLANK, 'Finance', 'Cash', 'Cashier', 'Voids are recorded on the DV in ATLAS.',
     'Cashier -> accounting (and the bank), on paper; the accountant records it on the paid voucher: Finance -> Disbursement vouchers -> the DV -> Void payment (reason spoiled, stale, cancelled or lost).'),
    ('CBSUA-T-23', 'Report of Checks Issued', 'FMIS', ['PL-36', 'PL-37', 'PL-38'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'Not printed yet: the report is to build (PL-36).',
     'Cashier -> accounting and COA; to build (PL-36).'),
    ('CBSUA-T-24', 'Report of ADA Issued, ADA / LDDAP-ADA', 'FMIS', ['PL-39', 'PL-40', 'PL-41', 'PL-56'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'ATLAS prints the LDDAP-ADA; the Report of ADA Issued is to build (PL-39).',
     'Cashier -> the bank (LDDAP-ADA, printed in Finance -> LDDAP-ADA) and accounting / COA (the report, to build).'),
    ('CBSUA-T-25', 'Monthly Report of Accountability for Accountable Forms (RAAF)', 'FMIS', ['PL-44', 'PL-45', 'PL-46'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'The RAAF covers O.R. booklets only for now (PL-44, PL-45).',
     'Cashier -> accounting and COA, monthly: Finance -> Accountable forms.'),
    ('CBSUA-T-26', 'Advice of Checks Issued and Cancelled (ACIC)', 'FMIS', ['PL-49'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'Not printed yet: the ACIC is to build (PL-47 to PL-50).',
     'Cashier -> the bank and COA; to build.'),
    ('CBSUA-T-27', 'Monthly Report of Disbursement (Fund 101 / GAA)', 'FMIS', ['PL-54'], FORM_PRINTS, 'Finance', 'Reports', 'Accounting office', 'Not printed yet (PL-54).',
     'Accounting -> management and COA; to build.'),
    ('CBSUA-T-28', 'Authority to Debit / Credit Account', 'FMIS', ['PL-57'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'Not printed yet (PL-57).',
     'Cashier -> the bank; to build.'),
    ('CBSUA-T-29', "Financial statements and trial balance (the office's existing formats)", 'FMIS', ['PL-95'], FORM_PRINTS, 'Finance', 'Reports', 'Accounting office', 'ATLAS prints the trial balance and the statements of financial position and performance; the others are to build (PL-92, PL-94).',
     'Accounting -> management and COA: Finance -> Trial balance and Financial statements.'),
    ('CBSUA-T-30', 'Budget reports: FRA and BFARs (FAR No. 1, 1-A, 2, 2-A)', 'FMIS', ['PL-13', 'PL-14'], FORM_PRINTS, 'Finance', 'Budget', 'Budget office', 'ATLAS prints FAR No. 1 (SAAODB), FAR No. 3, the RAOD and the SCBAA; the FRA and FAR No. 1-A, 2 and 2-A are to build (PL-13, PL-14).',
     'Budget office -> DBM and COA: Finance -> Budget reports.'),
    ('CBSUA-T-31', 'Alphalist of Taxes Withheld', 'FMIS', ['PL-105'], FORM_PRINTS, 'Finance', 'Tax', 'Accounting office', 'ATLAS prints the monthly summary by ATC, the quarterly alphalist and BIR 2307; the Alphalist of Taxes Withheld is to build (PL-105).',
     'Accounting -> BIR: Finance -> Taxes withheld (filed in BIR\'s own systems).'),
    ('CBSUA-T-32', 'Procurement forms: PPMP, PR, RFQ, Abstract of Quotations, BAC Resolution, PO / JO, NOD, IAR', 'FMIS', ['PL-05', 'PL-23', 'PL-29', 'PL-30', 'PL-114', 'PL-115'], FORM_BLANK, 'Finance', 'Procurement', 'BAC secretariat / Supply office', 'ATLAS already prints the PR, PO and IAR from its records; the PPMP, RFQ, abstract, BAC resolution and NOD come from Document circulation. Demo copy of the RFQ: FIN-F-005.',
     'PR: employee -> head -> supply office: Finance -> Supply & purchase requests -> Purchase request (approved in Purchase requests). RFQ: BAC -> suppliers, who return their quotations; no RFQ in ATLAS, the quotes are typed under Abstract of quotations (optional) on the PO. PO: Finance -> Purchase orders. IAR: delivery -> inspection committee / supply office: the PO -> IAR. PPMP, BAC resolution and NOD: on paper.'),
    ('CBSUA-T-33', 'Property Return Slip (semi-expendable and equipment)', 'FMIS', ['PL-112'], FORM_BLANK, 'Finance', 'Property', 'Supply office', 'The return is recorded in ATLAS with its condition.',
     'Custodian -> supply office, on paper; recorded in Finance -> Property -> the item -> Return (condition).'),
    ('CBSUA-T-34', 'Cash advance request', 'FMIS', [], FORM_BLANK, 'Finance', 'Disbursement', 'Accounting office', 'New 2026-11-29. Demo copy FIN-F-009. No matrix item asks for it.',
     'Employee or officer -> accounting and cashier, on paper (with the travel order for travel, CBSUA-T-53); the cashier then makes the advance voucher: Finance -> Cash advances -> New advance (DV). ATLAS refuses a new advance while one is unsettled.'),
    ('CBSUA-T-35', 'Liquidation Report (GAM Appendix 44), with the itinerary of travel, certificate of travel completed and reimbursement expense receipt', 'FMIS', ['PL-80', 'PL-96', 'PL-98'], FORM_BLANK, 'Finance', 'Disbursement', 'Accounting office', 'New 2026-11-29. ATLAS records the liquidation but prints no Liquidation Report; the receipts behind it are evidence, not school forms.',
     "Officer -> accounting, on paper with the receipts; the accountant types it in Finance -> Cash advances -> Liquidate (Expenses, 'Liquidation Report, Appendix 44'), with the refund's O.R."),
    ('CBSUA-T-36', 'Requisition and Issue Slip (RIS, GAM Appendix 63)', 'FMIS', [], FORM_PRINTS, 'Finance', 'Supplies', 'Supply office', 'New 2026-11-29. No matrix item asks for it.',
     'Employee -> supply office: typed in Finance -> Supply & purchase requests -> Request supplies; approved and issued in Finance -> Requisitions; printed from the record.'),
    ('CBSUA-T-37', 'Property Acknowledgment Receipt (PAR), Inventory Custodian Slip (ICS) and property / inventory transfer (PTR, ITR)', 'FMIS', [], FORM_PRINTS, 'Finance', 'Property', 'Supply office', 'New 2026-11-29. No matrix item asks for the forms themselves (RegSPI and RSPI from the ICS issues: CBSUA-T-39).',
     'Custodian signs it and returns it to the supply office: Finance -> Property -> the item -> Issue (PAR or ICS) or Transfer; printed from the record. The employee sees it under Finance -> My accountabilities.'),
    ('CBSUA-T-38', 'Report of Collections and Deposits (RCD, GAM Appendix 26)', 'FMIS', ['PL-118'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'New 2026-11-29.',
     'Collecting officer -> accounting, with the O.R. duplicates and the deposit slips: Finance -> Collections & deposits -> Prepare RCD; printed from the record.'),
    ('CBSUA-T-39', 'Semi-expendable property reports: IIRUSP, RegSPI and RSPI (COA Circular 2022-004)', 'FMIS', ['PL-109', 'PL-110', 'PL-111'], FORM_PRINTS, 'Finance', 'Property', 'Supply office', 'New 2026-11-29. Not printed yet: the three reports are to build (PL-109 to PL-111).',
     'Supply office / custodian -> inspection committee, accounting and COA. Disposal is recorded in Finance -> Property -> the item -> Dispose (IIRUP); ICS issues are in each item\'s history.'),
    ('CBSUA-T-40', 'Transcript of Records: regular, transferee, graduate school, shifted, old records', 'UIS', ['PL-02', 'PL-03', 'PL-15', 'PL-18', 'PL-24', 'PL-53', 'PL-60'], FORM_PRINTS, 'Academic', 'Records', 'Registrar', 'One TOR layout today; variants wait for document templates (deferred).',
     'Issued by the registrar on a request: student -> registrar in Academic -> Document requests -> Request a document, or at the window (CBSUA-T-60).'),
    ('CBSUA-T-41', 'Certificate of Grades (chosen term)', 'UIS', ['PL-32', 'PL-43'], FORM_PRINTS, 'Academic', 'Certifications', 'Registrar', 'Prints for the current term; a term picker is to build (PL-32).',
     'Issued by the registrar on a request (Academic -> Document requests; CBSUA-T-60).'),
    ('CBSUA-T-42', 'Certification of Enrollment (chosen term)', 'UIS', ['PL-34', 'PL-45'], FORM_PRINTS, 'Academic', 'Certifications', 'Registrar', 'Prints for the current term; a term picker is to build (PL-34).',
     'Issued by the registrar on a request (Academic -> Document requests; CBSUA-T-60).'),
    ('CBSUA-T-43', 'GWA certification', 'UIS', ['PL-31', 'PL-42'], FORM_PRINTS, 'Academic', 'Certifications', 'Registrar', 'Not printed yet: the GWA is computed, the certification is to build (PL-42).',
     'To be issued on a request once built (CBSUA-T-60).'),
    ('CBSUA-T-44', 'Honorable dismissal / transfer credential and other certifications', 'UIS', ['PL-31', 'PL-56', 'PL-37', 'PL-50'], FORM_PRINTS, 'Academic', 'Certifications', 'Registrar', 'ATLAS prints the honorable dismissal and the certificate of good moral character; the transfer credential and the other certifications are to build (PL-31, PL-56).',
     'Issued by the registrar on a request (Academic -> Document requests; CBSUA-T-60).'),
    ('CBSUA-T-45', 'Form 137 (laboratory high school)', 'UIS', ['PL-33', 'PL-44'], FORM_PRINTS, 'Academic', 'Records', 'Registrar (laboratory high school)', 'Not built: Form 137 needs basic-education records first (PL-33).',
     'Laboratory high school registrar -> the receiving school, on request; not built.'),
    ('CBSUA-T-46', 'Certificate of Registration (COR) with free-tuition lines', 'UIS', ['PL-39'], FORM_PRINTS, 'Academic', 'Enrollment', 'Registrar', '',
     'Printed by the student (Academic -> Registration (COR) -> Print my COR) or the registrar; not submitted.'),
    ('CBSUA-T-47', 'Enrollment masterlist report', 'UIS', ['PL-25', 'PL-36', 'PL-46'], FORM_PRINTS, 'Academic', 'Reports', 'Registrar', 'ATLAS prints the enrollment list; a masterlist with chosen columns is to build (PL-25).',
     'Registrar -> CHED and management: Academic -> Reports -> Enrollment list.'),
    ('CBSUA-T-48', 'Class record', 'LMS', ['PL-12'], FORM_PRINTS, 'Learn', 'Grades', 'Registrar / faculty', 'Not printed yet: the gradebook exports CSV only (PL-12).',
     'Teacher -> dean and registrar, on paper; Learn -> the class -> Grades exports CSV only.'),
    ('CBSUA-T-49', 'Enrollment form (new students and transferees)', 'UIS', [], FORM_BLANK, 'Academic', 'Enrollment', 'Registrar', 'New 2026-11-29. Demo copy REG-F-001 (Public). No matrix item asks for it.',
     'New student or transferee -> registrar, on paper with the admission requirements. In ATLAS the student registers (sign-in page -> Register account -> Create Student Account), the registrar admits (Admin panel -> Applicants) and ticks each requirement received (Academic -> Students -> the student -> Overview -> Requirements; list in Academic -> Settings -> Admission requirements).'),
    ('CBSUA-T-50', 'Excuse letter', 'LMS', [], FORM_BLANK, 'Learn', 'Attendance', 'Registrar / class advisers', 'New 2026-11-29. Demo copy LRN-F-002. No matrix item asks for it.',
     'Parent or guardian fills it; the student gives it to the adviser or teacher, on paper. In ATLAS the teacher marks the day Excused (Learn -> the class -> Attendance); nothing is uploaded.'),
    ('CBSUA-T-51', 'Class observation form', 'LMS', [], FORM_BLANK, 'Learn', 'Teaching', 'Dean / program chair', 'New 2026-11-29. Demo copy LRN-F-011. No matrix item asks for it.',
     'Program chair (observer) -> dean / HR, on paper; no ATLAS screen.'),
    ('CBSUA-T-52', 'Request for ID replacement', 'General', [], FORM_BLANK, 'ATLAS home (school-wide)', 'Requests', 'Registrar (students) / HR office (employees)', 'New 2026-11-29. Demo copy GEN-F-004. The affidavit of loss it asks for is a notarized document, not a school form.',
     'Student -> registrar, employee -> HR, on paper (with an affidavit of loss for a lost ID); no ATLAS screen.'),
    ('CBSUA-T-53', 'Travel order / request for authority to travel', 'General', [], FORM_BLANK, 'People', 'Travel', 'HR office / approving officer', 'New 2026-11-29. The demo copy HR-F-031 is Retired and says it was replaced by "the travel request in Finance", but Finance has no travel request (only the cash advance kind "Official local travel"): publish CBSUA\'s current form.',
     'Employee -> head -> approving officer / HR, on paper; no ATLAS screen. It supports a travel cash advance (CBSUA-T-34) and its liquidation (CBSUA-T-35).'),
    ('CBSUA-T-60', 'Request for a document (transcript, certification, authenticated copy)', 'UIS', [], FORM_BLANK, 'Academic', 'Records', 'Registrar', 'New 2026-11-29. Demo copy REG-F-007. The documents it asks for are CBSUA-T-40 to T-44.',
     'Student -> registrar: typed in Academic -> Document requests -> Request a document; at the window the registrar records it in Academic -> Document requests (paid with an O.R., released with a claim). The paper form is for requests at the window.'),
    ('CBSUA-T-61', 'Shifting form (change of program)', 'UIS', [], FORM_BLANK, 'Academic', 'Enrollment', 'Registrar', 'New 2026-11-29. Demo copy REG-F-010 (still a draft). No matrix item asks for it.',
     "Student -> present and new program chairs -> registrar, on paper; no ATLAS screen: the registrar changes the program and curriculum on the student's record (Academic -> Students -> the student -> Profile)."),
    ('CBSUA-T-62', 'Change of grade / completion of INC form', 'UIS', ['PL-10'], FORM_BLANK, 'Academic', 'Grades', 'Registrar', 'New 2026-11-29. ATLAS has one approval (the dean); the multi-level route is UIS PL-10.',
     'Teacher -> dean -> registrar, on paper; the registrar types it in Academic -> Students -> the student -> Grades -> Complete INC or Change (corrected grade, reason) -> Ask for approval, and the dean approves under Grade changes. Nothing is attached.'),
    ('CBSUA-T-63', 'Grade sheet (report of grades)', 'UIS', ['PL-09'], FORM_PRINTS, 'Academic', 'Grades', 'Registrar', 'New 2026-11-29.',
     'Teacher -> dean -> registrar: typed in Academic -> Grade sheets -> Submit grade sheet; the dean approves, the registrar posts; Print gives the paper copy with signature lines.'),
    ('CBSUA-T-64', 'UniFAST free higher education billing forms (Form 2 billing details, with the list of grantees)', 'UIS', ['PL-26'], FORM_PRINTS, 'Academic', 'Free higher education', 'Registrar / Accounting office', 'New 2026-11-29. The exact current UniFAST template is to confirm (PL-26).',
     'Registrar and accounting -> UniFAST / CHED each term: Academic -> Reports -> Enrollment list -> FHE billing CSV.'),
]

# How to use each update, step by step (from the Help guides). Shown in the "How to use it" column.
BRANDING_FLOW = ('Administrator (Admin panel):\n1. Settings & branding -> Branding -> Brand: choose "Our school, powered by ATLAS".\n2. Type the school short name (e.g. CBSUA).\n3. Upload logo: the school seal (square, transparent background).\n4. Colours: School colour and Accent (e.g. green #126131, gold #EDE344); check the Preview.\n5. Save settings: the top bar, sign-in pages, system names and icons now show the school.\nHelp: Administrator guide -> "Lead with your school\'s name and seal".')
EXTRA_HOWTO = [
    ('All', 'Owner request', "Document circulation: upload and keep every downloadable form per module, with versions and who uploaded them (not in CBSUA's list)", 'Built 2026-11-26', 'Administrator or module manager:\n1. Admin panel (or Academic, People, Finance) -> System -> Document circulation; or ATLAS home -> Tools -> Open Document circulation.\n2. Upload a form -> file, Title, Module, Category, Form code / revision; tick who may see it, or Public.\n3. Publish now (or Keep as a draft) -> Upload.\n4. When the form changes: New version on its row -> file and Change note -> Upload version.\n5. Earlier versions: pick one under Versions -> Download; More -> Restore a version -> Restore.\n6. More -> Retire hides it from users; Bring back publishes it again.\n7. Settings: largest file and file types. Roles & permissions -> Document circulation: who keeps which module.\nUsers:\n1. Open the system the form belongs to -> Forms & downloads (school-wide forms: ATLAS home).\n2. Search -> Download.\nWithout an account: sign-in page -> Forms -> Download.\nHelp: Admin guide -> Document circulation; Getting started -> Get a form.'),
    ('All', 'Owner request', 'Register account button and Create Student Account page (not in CBSUA\'s list)', 'Built 2026-11-26',
     'Administrator / registrar (Admin panel):\n1. Settings & branding -> Registration: turn registration open (the Register account button shows only then).\n2. Optionally set the Terms of Use and the Privacy Policy, each as a link or your own text (without Terms, no Terms link is shown; a built-in privacy notice is used until you write one).\nStudent (ATLAS home):\n3. Register account -> Create Student Account: preferred campus, title, first/middle/last name, email, mobile (09XXXXXXXXX), password twice -> Register student account.\n4. The confirmation page says the registrar reviews it.\nRegistrar:\n5. Admin panel -> Applicants -> Admit (or Decline).\nStudent:\n6. Signs in with their email (or username) and password.\nHelp: Getting started -> registering; Registrar guide -> Applicants; Administrator guide -> Registration.'),
]
# One flow for every request met by a form in Document circulation (owner decision 2026-11-29).
FORM_KEEPER = {'People': ('HR Manager', 'HR guide -> "Keep People\'s forms"'), 'Finance': ('Chief Accountant', 'Accountant guide -> "Keep Finance\'s forms"')}
def form_flow(module, tag):
    keeper, guide = FORM_KEEPER[module]
    short = tag.replace('CBSUA-', '')
    return (f'The CBSUA admin uploads it in Document circulation, where it is already listed as {short} (Awaiting file); users download it in Forms & downloads.\n'
            f'CBSUA admin or {keeper} ({module}):\n1. System -> Document circulation -> Show them (forms awaiting a file), or search {short}.\n'
            f'2. Upload the file on its row -> the office\'s file -> Upload and publish (module, category, office and who may see it are already set; More -> Edit details to change them).\n'
            f'3. A new revision later: New version on its row -> file and Change note -> Upload version. Not used at CBSUA: More -> Not used here.\n'
            f'Users: {module} -> Forms & downloads -> Search -> Download, or Get the form on the screen that asks for it; then print and fill it.\n'
            f'Help: Administrator guide -> "Upload a form"; {guide}.')
HOW_TO = {
    ('UIS', 'PL-52'): "Registrar or the office (Academic):\n1. Students -> the student -> Overview -> Holds -> Put a hold -> office, reason -> Put the hold.\n2. While it is on, Release and Print of the TOR or certifications are refused unless you give an override reason.\n3. Lift the hold when settled.\nAccountant (Finance): Student holds -> Put a hold / Lift.\nOptional (Settings -> Holds): A hold hides the student's grades (off by default; to confirm with the DPO).\nStudent: a red notice shows the hold and which office to see.\nHelp: Registrar guide -> holds; Accountant guide -> student holds.",
    ('UIS', 'PL-11'): 'Registrar (Academic):\n1. Fee schedules -> New schedule -> Term, Program, Year level (Start from: an empty schedule or a copy) -> Create.\n2. Add a line for each fee (Kind, Fee, Amount, Revenue item (Finance), FHE tick) -> Save lines -> Submit for approval -> Submit.\nAccountant (Finance):\n1. Revenue -> Fee schedules -> pick Waiting for approval -> open the schedule.\n2. Check each line -> Approve -> Approve (or Return -> What to fix -> Return).\nTo change an approved schedule: open it -> New version (approved again).\nNext term: open the schedule -> Copy to another term -> the term -> Copy (a draft to submit).\nRules: Fee schedules -> Rules tab.\nHelp: Registrar guide -> "Prepare a fee schedule and submit it"; Accountant guide -> "Approve a fee schedule".',
    ('UIS', 'PL-29'): 'Registrar (Academic):\n1. Students -> the student -> Fees tab -> Assess (status becomes Assessed).\n2. The student is Officially enrolled when paid in full or nothing is left to pay (setting: Fee schedules -> Rules).\n3. To enroll officially before payment: Officially enroll... -> reason.\nThe status shows on the record, the lists and the COR.\nMany at once: Assessments -> Assess all not yet assessed -> Assess them.',
    ('UIS', 'PL-39'): "Registrar (Academic):\n1. Students -> the student -> Fees tab -> Free higher education: each rule shows Met, Not met or Not known.\n2. Confirm when the rules decide it; otherwise Decide... -> Eligible or Not eligible, Reason -> Save the decision; Disqualification... to mark a reason.\n3. Re-assess: the assessment shows 'Less: Free Higher Education (RA 10931)' and the net payable; it prints on the COR.\nRules: Fee schedules -> Rules (to confirm with the school).",
    ('UIS', 'PL-28'): "Registrar (Academic):\n1. Students -> the student -> Fees tab -> Scholarships and grants -> Add -> Kind, Sponsor and Reference no. (optional), It gives (an amount or a percentage), Amount or percentage, Fee lines it covers -> Add -> Re-assess.\n2. Scholarships -> Import UniFAST file -> the CSV file, what UniFAST validated (Free higher education or a grant kind) and, if needed, the values that mean validated -> Preview.\n3. The file's columns: pick any ATLAS did not find -> Preview again -> read the preview -> Import.\n4. Each student is marked validated, not validated or not found; UniFAST validation files -> Report lists them.\nHelp: Registrar guide -> \"Import UniFAST's validation file\".",
    ('UIS', 'PL-26'): 'Registrar (Academic): Reports -> Enrollment list -> FHE billing CSV (lecture and laboratory units and the amounts from each assessment).',
    ('UIS', 'PL-38'): "Registrar (Academic): Students -> the student -> Fees tab -> Order of payment -> Make it (the number appears; it is in the cashier's queue).\nCashier (Finance):\n1. Revenue -> Orders of payment -> To be paid.\n2. Receive payment on the row -> fund cluster (if several), Amount received, Date, Mode -> Issue O.R. (the O.R. opens to print).\n3. The student becomes officially enrolled per the rule.\nStudent: Academic -> My assessment shows the order of payment, payments and balance.\nPrinting is optional: Print on the order of payment (Finance) or on My assessment.",
    ('UIS', 'PL-51'): "Registrar (Academic): Students -> the student -> Fees tab -> Order of payment -> Make it (the number appears; it is in the cashier's queue).\nCashier (Finance):\n1. Revenue -> Orders of payment -> To be paid.\n2. Receive payment on the row -> fund cluster (if several), Amount received, Date, Mode -> Issue O.R. (the O.R. opens to print).\n3. The student becomes officially enrolled per the rule.\nStudent: Academic -> My assessment shows the order of payment, payments and balance.\nPrinting is optional: Print on the order of payment (Finance) or on My assessment.",
    ('HRIS', 'PL-053'): "HR (People):\n1. HR dashboard -> Due in the next 30 days (or People -> Due dates).\n2. Filter by rule, campus, office or window (overdue, next 30/60/90/180 days, 12 months), or search.\n3. Mark done on a row -> Done on, note (for a step increment keep 'Record this date on the employee record as the date of last step increment' ticked) -> Mark done.\n4. Snooze -> 7 to 90 days, note -> Snooze (it comes back by itself).\n5. Show snoozed and done -> Reopen to undo.\n6. Export CSV or Print.\n7. Open 'dates are missing' to see who lacks an end date or birth date; fill them in Employees -> Edit -> Dates for due-date alerts.\n8. HR settings -> Alerts and due dates: lead days, period/age, statuses, who is told -> Save alert settings.\nEmployee (if HR turns it on for renewal or retirement): My HR record -> Coming up; the same alert arrives on the bell.\nHelp: HR guide -> due dates.",
    ('HRIS', 'PL-023'): 'Employee (People):\n1. My HR record -> Work experience -> Add an entry (or Add another entry).\n2. Dates (or tick Present), position, agency, Government service (Yes or No) and the rest; Add another accomplishment for each one -> Add.\n3. Reorder with the arrows; Edit or Remove.\n4. Work Experience Sheet -> untick entries to leave off -> Print.\nApplicant: People -> My work experience -> Add an entry -> Add -> Work Experience Sheet -> Print.\nHR:\n1. Employees -> the employee -> Work experience -> Verify (or Mark not verified).\n2. Long history: Import CSV -> Download the template -> fill it -> choose the file -> Import.\n3. Work Experience Sheet -> Print. For an applicant: the opening -> their name -> Work experience -> Verify.\nHelp: Employee guide -> work experience; HR guide; Applicant guide.',
    ('HRIS', 'PL-025'): 'HR (People):\n1. HR settings -> Appointment papers: signatories, agency, place; replace the built-in wording with your CSC forms -> Save appointment papers.\n2. Recruitment -> Job openings -> the opening -> Appoint on the Selected application (Appointment to come back to one already started).\n3. Check every field, pick the Status of appointment -> Save and continue.\n4. Issue papers -> tick the papers -> Issue; View and print -> Print for each.\n5. Confirm the appointment: pick the Account type -> Confirm the appointment -> confirm (close the opening if offered).\n6. When the person assumes: Date of assumption -> keep Issue the certificate now ticked -> Record the date of assumption.\n7. To correct an issued paper: Cancel and reissue -> reason and corrections -> Cancel and reissue.\nAppointed person: sign in with the same username and password -> My HR record -> Appointment papers -> the paper -> Print.\nHelp: HR guide -> appointments; Employee guide -> appointment papers.',
    ('HRIS', 'PL-032'): 'Work experience (done): My HR record -> Work experience -> Add another entry at the bottom; Add another accomplishment inside an entry; HR can Import CSV for long histories. Other PDS sections follow PL-017.',
    ('HRIS', 'PL-017'): 'Work experience part (done): see PL-023. The other PDS sections (family, education, eligibility, voluntary work, training, references) are not built yet.',
    ('HRIS', 'PL-021'): "HR (People):\n1. HR settings -> Assessment templates: pick Combine the assessors' ratings (average / without highest and lowest / board consensus); for promotions add a Performance rating criterion and replace the example values -> Save assessment templates.\n2. Recruitment -> Job openings -> the opening -> Selection board -> Name the assessors -> choose each person, type a title (e.g. Chairperson) -> Save the board.\n3. Follow 'Rated by 2 of 3' in the Rating column.\n4. HR may also rate for the HR office: the opening -> Rate on the applicant's row -> a score 0-100 per criterion -> Save rating (optional when a board is named).\n5. Board consensus: Rating on the applicant's row -> type the agreed scores -> Save the consensus.\n6. Comparative list -> Export CSV or Print.\nAssessor (People):\n1. Ratings to do -> the opening -> Rate on an applicant.\n2. A score 0-100 per criterion (performance rating: pick the adjectival rating and type the Source).\n3. Save draft, or Submit rating.\nHelp: HR guide -> selection board; Assessor guide.",
    ('HRIS', 'PL-022'): "HR (People):\n1. The opening -> Edit -> Documents to upload (tick Required documents must be uploaded before applying if wanted) -> Save changes.\n2. On the opening, choose an applicant's documents badge (or Incomplete documents to filter).\n3. Download each file -> Accept, or Needs a new file... -> note -> Ask and tell the applicant.\nApplicant or employee:\n1. The opening (or My applications -> See its progress) -> Your documents -> Upload on each item.\n2. Replace or Remove until the closing date.\n3. When the bell says HR asks for a new file: open the application -> Upload the new file.\nHelp: HR guide -> applicant documents; Applicant guide -> upload your documents.",
    ('HRIS', 'PL-006'): "HR (People):\n1. HR settings -> Applicant documents.\n2. Tick the File types allowed (PDF, Word, Excel, pictures).\n3. Save applicant documents.\nAdministrators: Settings center -> ATLAS People -> Applicant documents.\nApplies to applicants' documents; other uploads keep their own rules.",
    ('HRIS', 'PL-007'): 'HR (People):\n1. HR settings -> Applicant documents.\n2. Set Largest file (MB) (2 by default, 1-10) and Most files per application.\n3. Edit the help text on compressing and splitting files.\n4. Save applicant documents.\nApplicants see the limit above the checklist and a message saying how to make a file smaller when it is too large.',
    ('HRIS', 'PL-018'): "HR (People):\n1. HR settings -> Assessment templates.\n2. Position categories: check Faculty and Non-teaching and pick each one's Default template.\n3. Templates: change each criterion's name, What it rates and Weight (%) to the merit selection plan.\n4. Check the total says Total 100% (any other total is refused).\n5. Printed comparative list: type the title and the signature line (e.g. HRMPSB Secretariat).\n6. Save assessment templates.\nThen, on each opening: Recruitment -> Job openings -> New opening / Edit -> Assessment -> Position category (the template fills in) -> Save opening (Save changes on an existing opening).\nHelp: HR guide -> assessment templates.",
    ('HRIS', 'PL-066'): 'Nothing to do: ATLAS refuses assessment templates whose weights do not total exactly 100%, and each score is 0-100, so no total can exceed 100. See PL-018.',
    ('HRIS', 'PL-019'): "HR (People):\n1. Choose the applicant's name on an opening, or Profile in Recruitment -> Applicant accounts.\n2. Read the details, account dates, applications with their history, and pool status.\n3. Tick Include internal remarks and/or Include ratings if they should be printed.\n4. Print (A4).\nHelp: HR guide -> applicant profile.",
    ('HRIS', 'PL-020'): "Applicant or employee:\n1. At sign-up tick Keep me in the school's pool of applicants ... for 12 months, or later: My applications -> Pool of applicants -> tick -> Save my choice.\n2. If an application ends Not selected or Not qualified, the bell says you are in the pool and until when.\n3. If HR invites you, open the bell notice -> the opening -> Apply.\n4. To leave: My applications -> Leave the pool.\nHR (People):\n1. Recruitment -> Pool of applicants.\n2. Search or filter (category, education, campus, rating range, date) -> Filter.\n3. Invite to apply -> pick an open opening -> note -> Send the invitation.\n4. Add someone who agreed: Applicant profile -> Add to the pool (reason). Remove: Remove from the pool (reason).\n5. Pool length: HR settings -> Job applicants -> Keep in the pool of applicants (months) 1-36 -> Save HR settings.\nHelp: HR guide -> pool of applicants; Applicant guide -> the pool.",
    ('HRIS', 'PL-003'): 'HR (People):\n1. HR settings -> Job applicants: set how many days applicant accounts last (365 by default, 30-1095), the warning days (30) and the removal days after closing (30; 0 = keep).\n2. Save HR settings.\n3. Recruitment -> Applicant accounts: see each account\'s closing date; Extend (days to add) or Remove.\nApplicant: sees "Your applicant account is open until ..." on Job openings and My applications, and a bell notice before it closes.\nHelp: HR guide -> "Extend or remove an applicant account"; Applicant guide -> "Know when your account closes".',
    ('HRIS', 'PL-004'): 'Employee (People, own account):\n1. People -> Job openings (under Me): openings open to everyone and those marked Internal only.\n2. Choose the opening, read the salary and qualification standards.\n3. Apply -> Cover note -> Send application. It is marked Internal and linked to the employee record.\n4. My applications -> See its progress.\nHR: to post an opening for employees only, set Who may apply = Internal only.\nHelp: Employee guide -> "Apply for a job opening".',
    ('HRIS', 'PL-014'): 'HR (People -> Plantilla):\n1. Record an item: item number exactly as DBM issued it, position title, salary grade (authorized annual salary fills in), campus and office, fund source and PSIPOP codes, status, date created and authority. Record item.\n2. Open a vacant item -> Link an incumbent -> pick the employee -> Link (the item becomes Filled).\n3. Filters (campus, office, fund source, status, salary grade) and totals; Export CSV.\n4. Print PSIPOP -> choose the As of date -> Print on Legal paper, landscape.\n5. Items brought over from employee records: "Show them" -> check against DBM\'s list -> Mark as reviewed.\n6. Plantilla -> Signatories -> names and titles -> Save (a blank Budget Officer or head of agency uses Finance\'s signatories).\nHelp: HR guide -> "The plantilla register", "Record a plantilla item", "Print the PSIPOP".',
    ('HRIS', 'PL-015'): 'HR (People -> Recruitment -> Job openings -> an opening):\n1. On an applicant\'s row choose Move -> pick the next stage or a final outcome -> Note to the applicant (optional) -> Internal remark (optional, HR only) -> Save and tell the applicant.\n2. Several at once: tick them -> Move chosen... -> stage -> one note -> Move and tell the applicants.\n3. Back one stage: Move -> Back to ... -> reason (required).\n4. Stages themselves: HR settings -> Recruitment stages (label, what the applicant reads, order, retire) -> Save recruitment stages.\nApplicant / employee: My applications -> See its progress: the stages with dates, what happens now, and the notes from HR. Each change arrives on the bell.\nHelp: HR guide -> "Move an application to another stage", "Set the recruitment stages"; Applicant guide -> "Follow your application".',
    ('HRIS', 'PL-016'): 'HR (People):\n1. HR settings -> Applicant sign-up fields.\n2. For each field (mobile, sex, date of birth, home address, highest education, preferred campus) choose Hidden, Optional or Required.\n3. Save HR settings. The sign-up form and its privacy notice follow at once.\nDocument uploads and an employee ID are never asked at sign-up.\nHelp: HR guide -> "Choose what the applicant sign-up asks".',
    ('HRIS', 'PL-028'): 'Applicant (ATLAS home):\n1. Job openings -> Sign up to apply.\n2. Full name, email, (mobile and any field HR turned on), username, password.\n3. Read Your privacy -> tick I have read this notice -> Create my applicant account.\nHR chooses the extra fields: see PL-016.\nHelp: Applicant guide -> "Sign up for an applicant account".',
    ('HRIS', 'PL-027'): 'HR (People):\n1. Recruitment -> Job openings -> New opening, or Plantilla -> a vacant item -> Post a job opening (item no., title, salary grade, campus and office filled in).\n2. Salary grade: the monthly salary shows and applicants see it. Fill in the qualification standards, vacancies, closing date, Who may apply.\n3. Status Open -> Save opening.\nStill to come: the CSC publication print format.\nHelp: HR guide -> "Post a job opening".',
    ('HRIS', 'PL-029'): 'Applicant flow today: ATLAS home -> Job openings -> Sign up to apply -> choose an opening -> Apply -> My applications -> See its progress. To be reviewed with HR and real applicants.\nHelp: Applicant guide (Walkthrough).',
    ('HRIS', 'PL-045'): 'HR (People -> Plantilla): each item\'s fund source (fund cluster and program/activity/project) is set when recording or editing it; filter the register and the PSIPOP by fund source. Still to come: payroll filtering and the ORS split by fund.',
    ('HRIS', 'PL-005'): 'HR (People): Employees -> the employee -> Appointment history (rows added by Confirm the appointment; the person sees the same in My HR record).',
    ('HRIS', 'PL-034'): 'HR (People):\n1. HR settings -> Alerts and due dates -> Probation evaluation: Probation period (months) -> Save alert settings.\n2. Employees -> Edit -> Dates for due-date alerts -> Date of original appointment (filled on Confirm the appointment) -> Save changes.\n3. People -> Due dates lists each probation evaluation.\nHelp: HR guide -> "Set the alerts and due dates".',
    ('HRIS', 'PL-001'): form_flow('People', 'CBSUA-T-13'),
    ('HRIS', 'PL-031'): form_flow('People', 'CBSUA-T-01'),
    ('HRIS', 'PL-035'): form_flow('People', 'CBSUA-T-09'),
    ('HRIS', 'PL-036'): form_flow('People', 'CBSUA-T-10'),
    ('HRIS', 'PL-044'): form_flow('People', 'CBSUA-T-12'),
    ('FMIS', 'PL-34'): form_flow('Finance', 'CBSUA-T-22'),
    ('FMIS', 'PL-35'): form_flow('Finance', 'CBSUA-T-22'),
    ('FMIS', 'PL-112'): form_flow('Finance', 'CBSUA-T-33'),
    ('HRIS', 'PL-026'): BRANDING_FLOW + '\nHR Manager (People): System -> Document circulation -> Show them (forms awaiting a file) -> Upload the file on the row of the form (e.g. T-06, the certificate) -> the form with CBSUA\'s letterhead -> Upload and publish. Appointment papers: HR settings -> Appointment papers -> Agency on the papers, Place, Form number to print -> Save appointment papers.',
    ('UIS', 'PL-16'): BRANDING_FLOW,
    ('UIS', 'PL-37'): BRANDING_FLOW,
    ('UIS', 'PL-49'): BRANDING_FLOW,
}
# ---------- read the original workbook ----------
wb_in = openpyxl.load_workbook(SRC, data_only=True)
COLS_STD = ('A', 'B', 'C', 'D', 'E', 'F')  # id, module, user, category, description, priority
records = []
for ws in wb_in.worksheets:
    tab = ws.title
    for r in range(5, ws.max_row + 1):
        iid = ws[f'A{r}'].value
        if not iid or not str(iid).startswith('PL-'): continue
        if tab == 'Cross-System':
            module, user, cat, desc, prio = ws[f'B{r}'].value, '', ws[f'C{r}'].value, ws[f'D{r}'].value, ws[f'E{r}'].value
        else:
            module, user, cat, desc, prio = (ws[f'{c}{r}'].value for c in ('B', 'C', 'D', 'E', 'F'))
        m = maps.get(tab, {}).get(str(iid).strip())
        if not m:
            print('NO MAP ROW', tab, iid); m = dict(area='', request='', status='Not mapped', where='', meet='', effort='')
        raw = re.sub(r'\s*\(.*$', '', m['status']).strip() or m['status']
        status = next((x for x in ('Has', 'Configurable', 'Partly', 'Missing', 'Not ATLAS') if raw.lower().startswith(x.lower())), raw)
        p, note = plan(tab, str(iid).strip(), status, m['status'])
        upd = UPDATES.get((tab, str(iid).strip()))
        if upd: note = (note + ' ' if note else '') + upd
        records.append(dict(forms='\n'.join(f'{f[0]} {f[1]}' for f in FORM_TEMPLATES if f[2] == tab and str(iid).strip() in f[3]), howto=HOW_TO.get((tab, str(iid).strip()), ''), tab=tab, id=str(iid).strip(), module=module or '', user=user or '', cat=cat or '', desc=str(desc or '').strip(), prio=prio or '',
                            status=status, status_full=m['status'], where=m['where'], meet=m['meet'], effort=m['effort'], plan=p, note=note, area=m['area']))

# ---------- styles ----------
MAROON = '5D0013'
HEAD = Font(bold=True, color='FFFFFF', name='Calibri', size=11)
HEAD_FILL = PatternFill('solid', fgColor=MAROON)
TITLE = Font(bold=True, size=16, color=MAROON)
SUB = Font(italic=True, size=10, color='555555')
WRAP = Alignment(wrap_text=True, vertical='top')
CENTER = Alignment(horizontal='center', vertical='top', wrap_text=True)
thin = Side(style='thin', color='D9D9D9')
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)
STATUS_FILL = {'Has': 'C6EFCE', 'Configurable': 'B7E1E6', 'Partly': 'FFEB9C', 'Missing': 'FFC7CE', 'Not ATLAS': 'E7E6E6'}
PLAN_FILL = {'No build needed': 'C6EFCE', 'Configuration / build': 'FFF2CC', 'New module (later wave)': 'F8CBAD', 'Declined / redesigned': 'D9D2E9', 'Decision needed': 'BDD7EE'}

wb = openpyxl.Workbook()
# ---------- Summary ----------
ws = wb.active
ws.title = 'Summary'
ws['A1'] = 'CBSUA end-user requests vs Lancaster ATLAS'
ws['A1'].font = TITLE
ws['A2'] = 'Source: CBSUA punch list from the October 15, 2026 demos of the current vendor\'s systems (269 items). Coverage checked against the ATLAS code; updated 2026-11-29 (version 0.8.0-alpha). Changes since the first version: sheet "Change log". Council recommendations: lms/docs/council/2026-11-cbsua-requests/README.md.'
ws['A2'].font = SUB
ws.merge_cells('A2:H2'); ws['A2'].alignment = WRAP; ws.row_dimensions[2].height = 45
tabs = ['HRIS', 'FMIS', 'LMS', 'UIS', 'Cross-System']
statuses = ['Has', 'Configurable', 'Partly', 'Missing', 'Not ATLAS']
r0 = 4
ws.cell(r0, 1, 'ATLAS coverage today').font = Font(bold=True, size=12, color=MAROON)
hdr = ['Tab'] + statuses + ['Total', 'Covered now (Has + Configurable)']
for j, h in enumerate(hdr, 1):
    c = ws.cell(r0 + 1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
for i, t in enumerate(tabs + ['All'], r0 + 2):
    ws.cell(i, 1, t).font = Font(bold=(t == 'All'))
    ws.cell(i, 1).border = BORDER
    for j, s in enumerate(statuses, 2):
        if t == 'All':
            col = get_column_letter(j); v = f'=SUM({col}{r0+2}:{col}{i-1})'
        else:
            v = f'=COUNTIFS(\'All items\'!$A:$A,"{t}",\'All items\'!$H:$H,"{s}")'
        c = ws.cell(i, j, v); c.alignment = CENTER; c.border = BORDER; c.fill = PatternFill('solid', fgColor=STATUS_FILL[s])
    tot = ws.cell(i, 7, f'=SUM(B{i}:F{i})'); tot.alignment = CENTER; tot.border = BORDER; tot.font = Font(bold=True)
    cov = ws.cell(i, 8, f'=IFERROR((B{i}+C{i})/G{i},0)'); cov.number_format = '0%'; cov.alignment = CENTER; cov.border = BORDER
    if t == 'All':
        for j in range(1, 9): ws.cell(i, j).font = Font(bold=True)

r1 = r0 + 10
ws.cell(r1, 1, 'Council plan per item').font = Font(bold=True, size=12, color=MAROON)
plans = list(PLAN_FILL)
for j, h in enumerate(['Tab'] + plans + ['Total'], 1):
    c = ws.cell(r1 + 1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
for i, t in enumerate(tabs + ['All'], r1 + 2):
    ws.cell(i, 1, t).border = BORDER
    for j, p in enumerate(plans, 2):
        v = f'=SUM({get_column_letter(j)}{r1+2}:{get_column_letter(j)}{i-1})' if t == 'All' else f'=COUNTIFS(\'All items\'!$A:$A,"{t}",\'All items\'!$M:$M,"{p}")'
        c = ws.cell(i, j, v); c.alignment = CENTER; c.border = BORDER; c.fill = PatternFill('solid', fgColor=PLAN_FILL[p])
    c = ws.cell(i, 7, f'=SUM(B{i}:F{i})'); c.alignment = CENTER; c.border = BORDER; c.font = Font(bold=True)
    if t == 'All':
        for j in range(1, 8): ws.cell(i, j).font = Font(bold=True)

r2 = r1 + 10
ws.cell(r2, 1, 'How to read the columns').font = Font(bold=True, size=12, color=MAROON)
legend = [
    ('Has', 'ATLAS already does this as asked.'),
    ('Configurable', 'An administrator can already set this in ATLAS.'),
    ('Partly', 'ATLAS does part of it; the "What is needed" column says what is missing.'),
    ('Missing', 'ATLAS does not do this yet.'),
    ('Not ATLAS', 'About the current vendor\'s own bug, data or rollout; the ATLAS note says whether ATLAS gets it right.'),
    ('Effort', 'S = up to 3 days, M = 1–3 weeks, L = more than 3 weeks (estimate, before CBSUA\'s samples); — = nothing to build (an estimate in brackets is for a later build the owner deferred).'),
    ('No build needed', 'Has, Configurable or Not ATLAS: answered by a demo or by onboarding settings.'),
    ('Configuration / build', 'Met mainly through ATLAS\'s planned configuration features (templates, number series, lists, routes, grading, imports, reports) or small builds.'),
    ('New module (later wave)', 'A new module to scope and price separately (PDS, L&D/SPMS/IPCR and rewards, PPMP/APP and procurement, Form 137, year-end statements).'),
    ('Declined / redesigned', 'Not built as asked; an alternative is offered (see the note).'),
    ('Decision needed', 'Needs a written decision from CBSUA, COA, the DPO or the office before building.'),
]
for i, (k, v) in enumerate(legend, r2 + 1):
    a = ws.cell(i, 1, k); a.font = Font(bold=True)
    fill = STATUS_FILL.get(k) or PLAN_FILL.get(k)
    if fill: a.fill = PatternFill('solid', fgColor=fill)
    b = ws.cell(i, 2, v); ws.merge_cells(start_row=i, start_column=2, end_row=i, end_column=8); b.alignment = WRAP
    ws.row_dimensions[i].height = 30
ws.column_dimensions['A'].width = 26
for col in 'BCDEFG': ws.column_dimensions[col].width = 16
ws.column_dimensions['H'].width = 22
ws.sheet_view.showGridLines = False

# ---------- item sheets ----------
COLS = [('Tab', 11), ('Item ID', 10), ('Module / topic', 22), ('Requested by', 20), ('Original request', 48), ('Priority', 10),
        ('ATLAS area', 20), ('ATLAS covers it?', 14), ('Where in ATLAS today', 48), ('What is needed', 52), ('Effort', 8), ('Council note', 44), ('Council plan', 20), ('How to use it (updates)', 60),
        ('CBSUA form template (tag)', 30), ('CBSUA comments', 30), ('LTDC response / target', 30)]

def item_sheet(name, recs):
    ws = wb.create_sheet(name)
    for j, (h, w) in enumerate(COLS, 1):
        c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
        ws.column_dimensions[get_column_letter(j)].width = w
    # Column order in the sheet: Tab, ID, Module, User, Request, Priority, Area, Status, Where, Meet, Effort, Note, Plan, comments...
    for i, x in enumerate(recs, 2):
        module = ' / '.join(v for v in (str(x['module']), str(x['cat'])) if v and v not in ('None',))
        vals = [x['tab'], x['id'], module, x['user'], x['desc'], x['prio'], x['area'], x['status'], x['where'], x['meet'], x['effort'], x['note'], x['plan'], x['howto'], x['forms'], '', '']
        for j, v in enumerate(vals, 1):
            c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
        for j in (2, 6, 8, 11): ws.cell(i, j).alignment = CENTER
        s = ws.cell(i, 8); s.fill = PatternFill('solid', fgColor=STATUS_FILL.get(x['status'], 'FFFFFF')); s.font = Font(bold=True)
        p = ws.cell(i, 13); p.fill = PatternFill('solid', fgColor=PLAN_FILL.get(x['plan'], 'FFFFFF'))
        if x['howto']: ws.cell(i, 14).fill = PatternFill('solid', fgColor='E2EFDA')
        if x['forms']: ws.cell(i, 15).fill = PatternFill('solid', fgColor='FCE4D6')
    ws.freeze_panes = 'C2'
    last = len(recs) + 1
    tname = re.sub(r'[^A-Za-z]', '', name) or 'Items'
    t = Table(displayName=f'T_{tname}', ref=f'A1:{get_column_letter(len(COLS))}{last}')
    t.tableStyleInfo = TableStyleInfo(name='TableStyleLight1', showRowStripes=False)
    ws.add_table(t)
    ws.sheet_view.zoomScale = 90
    return ws

item_sheet('All items', records)
for t in tabs: item_sheet(t, [x for x in records if x['tab'] == t])

# ---------- Declined & decisions ----------
ws = wb.create_sheet('Declined & decisions')
hdr = [('Tab', 11), ('Item ID', 10), ('Original request', 55), ('Council plan', 20), ('What ATLAS offers instead / what is needed', 70)]
for j, (h, w) in enumerate(hdr, 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
i = 2
for x in records:
    if x['plan'] in ('Declined / redesigned', 'Decision needed'):
        for j, v in enumerate([x['tab'], x['id'], x['desc'], x['plan'], x['note']], 1):
            c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
        ws.cell(i, 4).fill = PatternFill('solid', fgColor=PLAN_FILL[x['plan']])
        i += 1
ws.freeze_panes = 'A2'

# ---------- ATLAS issues found ----------
ws = wb.create_sheet('ATLAS issues found')
issues = [
    ('F1', 'People', 'Legal pay parameters (GSIS shares, ECC, PERA, overtime, tax-exempt ceiling, cash gift, PEI, clothing) are plain settings an administrator can change; tardiness can be taken from salary before vacation leave.', 'Dated tables citing their circular, shipped by LTDC; any override needs a reason, a second approver and a log entry.'),
    ('F2', 'People', 'Flexible time is never charged undertime (a 6-hour day is paid as 8); the late grace period is a free setting; a remote day counts as a full day without an accomplishment report.', 'Charge undertime against the 8-hour day within the flexi band; remove the free grace period; require the WFH accomplishment report.'),
    ('F3', 'People', '"SPL" is seeded as Solo Parent Leave (CSC: Special Privilege Leave); no Forced or Wellness Leave; private-sector Emergency Leave included; credits given yearly, not accrued monthly; CSC late/undertime conversion drifts from the table.', 'A CSC leave preset with fixed internal ids and editable labels; monthly accrual; the CSC conversion table as fixed code.'),
    ('F4', 'Finance', 'Reprinted Finance documents (e.g. a posted JEV) show today\'s signatories instead of those at signing.', 'Freeze signatories and printed lines when a document is signed or posted.'),
    ('F5', 'Finance / all', 'Two numbering engines that disagree; Finance\'s does not check numbers already used; a month token forces a monthly reset (cause of FMIS PL-38/40).', 'One numbering engine with a reset period separate from the format.'),
    ('F6', 'Finance', 'ADA Disbursement Journal (GAM App. 52) missing; bank reconciliation has App. 81 only (no App. 80 for the MDS account); liquidations post to the General Journal.', 'Add the ADA journal and App. 80; post liquidations to the Cash Disbursement Journal.'),
    ('F7', 'System', 'The settings change log keeps only 5,000 entries and cannot undo values over 20 kB; the settings import rolls back from a snapshot.', 'An uncapped, append-only change log and transactional imports with the storage move.'),
    ('F8', 'Academic', 'The public document check (/verify) shows the GWA.', 'For the DPO to decide; possibly show only that the document is genuine.'),
    ('F9', 'People', 'No Daily Time Record printout (CS Form 48), which COA requires.', 'Add the DTR printout on the document template engine.'),
]
hdr = [('#', 6), ('Area', 14), ('Issue in ATLAS today', 80), ('Recommended fix (awaiting approval)', 70)]
for j, (h, w) in enumerate(hdr, 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
for i, row in enumerate(issues, 2):
    for j, v in enumerate(row, 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
ws.freeze_panes = 'A2'

# ---------- Questions for CBSUA ----------
# Raised while building (newest first), then those in the council's maps. Answers are filled in by hand.
BUILD_QUESTIONS = [
    # (area, item, ask whom, question)
    ('UIS', 'PL-52', 'Registrar / DPO', "Should a hold hide the student's grades at all (off by default)? Which offices may put holds (registrar, accounting, library, clearance, others)? Should a hold block every certification or only the TOR?"),
    ('UIS', 'PL-38', 'Registrar / Cashier', 'Should payments made outside ATLAS (a typed O.R. number) ever be allowed for document requests? It is off by default. Which Finance revenue items are used for document fees (transcript, certifications)?'),
    ('UIS', 'PL-29', 'Registrar', 'May grades of a student who is not officially enrolled be posted with a reason (a promissory note, for example), or never?'),
    ('UIS', 'PL-39', 'Registrar', 'Are the Create Student Account fields right (program, student type and year, sex, birth date, citizenship required; LRN, address, first degree optional)? Should LRN be required for new students from senior high school? Should a student whose FHE is undecided be assessed (today: assessed, not billed)?'),
    ('LMS', 'PL-12', 'Registrar', "May students without a program request general-education subjects in Learn? Today seat requests are limited to the student's program or curriculum."),
    ('UIS', 'PL-28', 'UniFAST focal person', "Does UniFAST's validation file carry an amount column, and under which header? (Used when 'Add missing grants from the file' is on.)"),
    ('UIS', 'PL-11', 'Registrar / Accounting', 'Please send the current fee schedule per program and year level (tuition per unit, laboratory fees per unit or per subject, miscellaneous and other school fees) and the revenue account and fund of each fee.'),
    ('UIS', 'PL-39', 'Registrar', 'Which miscellaneous and other school fees does Free Higher Education cover? What is the residency rule (program length plus how many years; do summers count)? Which disqualifications apply, and how are citizenship and an earlier degree verified?'),
    ('UIS', 'PL-28', 'UniFAST focal person', 'Which grants reduce fees (TES is often paid as cash, not deducted)? Please send a sample UniFAST validation file and the current Form 2 billing template.'),
    ('UIS', 'PL-29', 'Accounting / Cashier', 'Is a student officially enrolled only when paid in full, or after a down payment (what percentage)?'),
    ('UIS', 'PL-38', 'Cashier', 'Does the order of payment ever need to be printed? It is on screen now, with a plain Print button.'),
    ('All', 'CBSUA form templates', 'Each office', "Please send each form on the 'CBSUA form templates' sheet as used today: the blank template (Word/Excel or PDF) and one filled sample, with its form code and revision, and say which may be downloaded by the public."),
    ('HRIS', 'PL-053', 'HR office', 'Probation: is the evaluation due 6 months from the assumption or the effective date? Is there also a 3-month evaluation?'),
    ('HRIS', 'PL-053', 'HR office', 'Step increments: 3 years from the last step or the last appointment? Do promotions and transfers restart the count? Do leave without pay or an unsatisfactory rating move the date?'),
    ('HRIS', 'PL-053', 'HR office', 'Renewal: are 60, 30 and 7 days the right lead times, and which statuses are renewed? Do coterminous appointments carry an end date?'),
    ('HRIS', 'PL-053', 'HR office', "Retirement: should optional retirement (60) also check 15 years of service? Is 180 days' notice enough for the GSIS papers?"),
    ('HRIS', 'PL-053', 'HR office', "Who should be told: heads of office (ATLAS needs an employee-to-head link first) and the employees themselves? Should job orders' and contracts of service's end dates be tracked too?"),
    ('All', 'Document circulation', 'Records office / each office', "Which forms does each office hand out today, with their form codes and revisions? Who keeps each office's forms (default: registrar for Academic and Learn, HR Manager for People, Chief Accountant for Finance)? Should supply or budget officers also keep Finance's forms?"),
    ('All', 'Document circulation', 'Records office', 'Should a new version of a form be approved before users see it (for example by the records or QMS office)? ATLAS publishes on upload today.'),
    ('HRIS', 'PL-025', 'HR office', 'Which revisions of the appointment form, the oath of office and the certificate of assumption do you use? Please send filled samples, the exact Filipino oath wording, and say whether form numbers are printed.'),
    ('HRIS', 'PL-023', 'HR office', 'Does the Work Experience Sheet list the same fields as your copy? Which PDS revision applies, and how are salary grade and step written there?'),
    ('HRIS', 'PL-025', 'HR office', "Is the list of natures of appointment right (original, promotion, transfer, reemployment, reappointment, reclassification, demotion)? What are your standard 'vice' reasons?"),
    ('HRIS', 'PL-025', 'HR office', 'Who signs each paper (appointing authority, HRMO, HRMPSB chairperson, head of office)? Who administers the oath?'),
    ('HRIS', 'PL-025', 'HR office', 'When does an appointment take effect? Can the date of assumption come before the date of signing?'),
    ('HRIS', 'PL-023', 'HR office', "Should an applicant's work experience lock on any decision, or only once Selected (as now)?"),
    ('HRIS', 'PL-025', 'HR office', 'When an outside applicant becomes an employee, which account type should they get, and which record fields should HR fill in at once?'),
    ('HRIS', 'PL-021', 'HR office', "Which combining rule does the merit selection plan use (average, without highest and lowest, board consensus)? Is the average taken per criterion or of each assessor's total?"),
    ('HRIS', 'PL-021', 'HR office', "How are adjectival ratings converted to points (examples: Outstanding 100, Very Satisfactory 90, Satisfactory 75, Unsatisfactory 50, Poor 25)? Which period's IPCR counts? Do external applicants get a typed score or 'not applicable'?"),
    ('HRIS', 'PL-021', 'HR office', 'Should assessors see the combined result after submitting? May they change a submitted rating?'),
    ('HRIS', 'PL-022 / PL-006 / PL-007', 'HR office', 'What are the document checklists for faculty and non-teaching posts? Is 2 MB per file confirmed? Should Word and Excel be accepted?'),
    ('HRIS', 'PL-022', 'HR office', "Should 'required documents before applying' be on by default for some openings?"),
    ('HRIS', 'PL-022', 'DPO', "How long are an internal applicant's files kept for a decided application not in the pool (now: until HR removes them)? Is an appeal period a reason to keep files longer?"),
    ('HRIS', 'PL-022', 'DPO', 'Are audited downloads by assessors enough, or should viewing in the browser replace downloading?'),
    ('HRIS', 'PL-018', 'HR office', 'What are the merit selection plan criteria and weights for faculty and for non-teaching positions? (ATLAS ships example templates to replace.)'),
    ('HRIS', 'PL-018', 'HR office', 'Faculty ranking (NBC 461): a separate template, or separate categories by rank?'),
    ('HRIS', 'PL-018 / PL-021', 'HR office', 'Does the process publish comparative assessment results to applicants? Today applicants never see scores.'),
    ('HRIS', 'PL-021', 'HR office', 'How many assessors usually sit on a selection board, and who chairs it?'),
    ('HRIS', 'PL-021', 'HR office', "Exact caption, name and title on the comparative list's signature line."),
    ('HRIS', 'PL-020', 'HR office', 'Is a 12-month pool right? Should HR be able to add to the pool only after an outcome?'),
    ('HRIS', 'PL-020', 'DPO', "Is the pool opt-in wording and its privacy note enough as consent (RA 10173)? Should a pool member's best rating be kept in the pool? Is keeping the applicant account open for the pool period acceptable?"),
    ('HRIS', 'PL-020', 'DPO', 'Retention after purge: anonymous scores kept (so rankings stay true), comments removed. Is that right?'),
    ('HRIS', 'PL-019', 'DPO', 'Is the "confidential" footer enough on printed applicant profiles?'),
    ('Academic', 'Student registration', 'Registrar', 'Titles on the registration form: is Mr., Ms., Mrs. the full list, or should Dr., Engr., Atty. or a neutral option be added?'),
    ('Academic', 'Student registration', 'Legal office / DPO', 'Terms of Use and Privacy Policy: will the university give a link or text for each? Is the built-in privacy notice acceptable until then (it lists what the form collects and why)?'),
    ('Academic', 'Student registration', 'Registrar', 'Mobile numbers: Philippine mobiles only (09XXXXXXXXX / +639XXXXXXXXX), or also landlines and foreign numbers for international applicants?'),
    ('Academic', 'Student registration', 'Registrar', 'Should the middle name be required? Is a separate suffix field (Jr., III) needed for TORs?'),
    ('Academic', 'Student registration', 'Registrar', 'Should registrars get a bell notice for each new registration? Today they see the Applicants count only.'),
    ('HRIS', 'PL-016', 'HR office', 'Which applicant sign-up fields should be asked, and which required? (Suggested: all hidden except the mobile number; the rest with the application or the PDS.)'),
    ('HRIS', 'PL-016', 'HR office', 'Is 18 the right minimum age for applicants, or does it depend on the position?'),
    ('HRIS', 'PL-016', 'HR office / DPO', 'Sex at sign-up: is Male / Female (as on the PDS) enough, or should there be "prefer not to say" when the field is optional?'),
    ('HRIS', 'PL-016', 'HR office', 'Should "preferred campus" also allow an office or college?'),
    ('HRIS', 'PL-030', 'HR office', 'Which PDS revision and date format (dd/mm/yyyy?) apply? Dates currently show as "Apr 17, 1996".'),
    ('HRIS', 'PL-022', 'HR office', 'Which documents should each application ask for, and are they per position?'),
    ('HRIS', 'PL-015', 'HR office', 'Do the five default recruitment stages (Application received, Initial screening, Assessment, Deliberation, Final decision) match the merit selection plan? Are others needed (background check, posting of comparative assessment results, pre-employment requirements)?'),
    ('HRIS', 'PL-015', 'HR office', 'Keep the "Not qualified" outcome? Is its wording to applicants right?'),
    ('HRIS', 'PL-015 / PL-018', 'HR office', 'Do faculty and non-teaching positions follow different recruitment stages?'),
    ('HRIS', 'PL-015', 'HR office', 'How should notes to applicants be signed: "HR office", "Human Resource Management Office", or another name?'),
    ('HRIS', 'PL-015', 'HR office', 'When HR moves an application back a stage, should the applicant see the reason (today they see the new stage, not the reason)?'),
    ('HRIS', 'PL-015', 'HR office', 'Should examination and interview dates be fields on the tracker rather than written in a note?'),
    ('HRIS', 'PL-014', 'HR office / Budget Officer', 'Please send the PSIPOP sample and the current plantilla item list with fund sources, to check the printed columns.'),
    ('HRIS', 'PL-014', 'HR office / Budget Officer', 'What values do Area code, Area type and Level take on the PSIPOP?'),
    ('HRIS', 'PL-014', 'HR office', 'Date of original appointment: government-wide or at the school? Should the employee record carry date of last promotion and eligibility (they print blank now)?'),
    ('HRIS', 'PL-014', 'HR office / Budget Officer', 'Exact PSIPOP signature captions and signatories (now: Prepared by HR officer, Certified correct Budget Officer, Approved by head of agency).'),
    ('HRIS', 'PL-014', 'HR office / Budget Officer', 'Should the Budget Officer be able to read the plantilla register? (That role cannot see employee records today.)'),
    ('HRIS', 'PL-014', 'Budget Officer', 'Print the PSIPOP per fund cluster or per campus? Group rows by office or by program/activity/project?'),
    ('HRIS', 'PL-014', 'Budget Officer', 'Do internally generated fund (fund 05) items go on the PSIPOP or on a separate list?'),
    ('HRIS', 'PL-014', 'HR office', 'Should vacant rows on the PSIPOP say "VACANT"?'),
    ('HRIS', 'PL-003 / PL-004', 'HR office', 'Students and parents cannot apply for job openings today (only outsiders and employees). Should they be able to?'),
    ('HRIS', 'PL-003', 'HR office / DPO', 'Applicant accounts last 365 days and are removed 30 days after closing (selected applicants are kept). Are these periods right under the records retention schedule?'),
    ('All', 'Branding', 'University', 'Official files: the CBSUA seal (SVG, or PNG of 1,000 px or more, transparent), the Bagong Pilipinas logo, the ISO certification mark with its usage rules, campus/college logos, and a current letterhead sample.'),
    ('All', 'Council', 'University', 'Name one focal person per office (Registrar, HR, Accounting, Budget, Cashier, Supply/BAC, a faculty group) for walkthroughs and sign-off of each configured form.'),
    ('All', 'Council', 'DPO / legal office', 'Decisions pack: SALN in ATLAS; holds on grades or documents; masterlist exports with personal data; applicant pool retention; exam page-leave logs; ID photos on TORs; whether the public document check should show the GWA; the signed records retention matrix.'),
]
ws = wb.create_sheet('Questions for CBSUA')
hdr = [('#', 5), ('Area', 11), ('Item', 18), ('Ask', 20), ('Question / sample needed', 95), ('Source', 16), ('CBSUA answer', 40), ('Date answered', 14)]
for j, (h, w) in enumerate(hdr, 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
i = 2
def qrow(area, item, who, txt, source):
    global i
    for j, v in enumerate([i - 1, area, item, who, txt, source, '', ''], 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
    i += 1
for area, item, who, txt in BUILD_QUESTIONS:
    qrow(area, item, who, txt, 'Raised while building')
for area, md in (('HRIS', 'hris.md'), ('FMIS', 'fmis.md'), ('LMS / UIS', 'academic-lms.md')):
    sec = section(md, 'Questions for CBSUA')
    parent = ''
    for raw in sec.splitlines():
        indent = len(raw) - len(raw.lstrip())
        line = raw.strip()
        m = re.match(r'^(?:[-*]|\d+\.)\s+(.*)$', line)
        if not m:
            if line.startswith('|') and not line.startswith('|---') and not re.match(r'^\|\s*(#|Question|Area|ID)\b', line):
                cells = [clean(c) for c in line.strip('|').split('|')]
                txt = ' — '.join(c for c in cells if c)
            else:
                continue
        else:
            txt = clean(m.group(1))
        if not txt: continue
        if m and indent == 0: parent = txt
        if m and indent > 0 and parent: txt = parent.rstrip(':') + ': ' + txt
        ids = ', '.join(list(dict.fromkeys(re.findall(r'(?:UIS-|LMS-|X-)?PL-\d+', txt)))[:4])
        qrow(area, ids, '', txt, 'Council map (' + md + ')')
ws.freeze_panes = 'E2'
ws.auto_filter.ref = f'A1:H{i - 1}'

# ---------- Open decisions for LTDC (internal: remove this sheet before sharing with CBSUA) ----------
OWNER_DECISIONS = [
    ('ATLAS today', 'Fix the problems found in ATLAS (council F1-F9): legal pay rates editable by admins; flexi time never charged undertime; grace period; SPL leave clash, Forced/Wellness leave, monthly accrual; Finance reprints show today\'s signatories; two numbering engines; ADA journal and App. 80 missing; DTR printout; public check shows the GWA.'),
    ('CBSUA', 'Send CBSUA the answer sheet and the request for samples and decisions (drafted by Claude for review)?'),
    ('CBSUA', 'Accept the council\'s order of work: AWS move, then the storage move to node:sqlite, then the configuration features (number series, lookup lists, routes, grading, imports, reports)? Document templates dropped for now (owner decision 2026-11-29: forms through Document circulation).'),
    ('CBSUA', 'Agree to decline the six requests, each offered with an alternative: separate LMS accounts, lockdown browser, MERF auto-approval, deleting posted entries, admin inside the grade route, hiding grades for unmet requirements.'),
    ('AWS move', 'D9: who owns the new AWS account (council recommends the university, with LTDC access through IAM Identity Center)?'),
    ('AWS move', 'D1: the new domain (e.g. atlas.cbsua.edu.ph) and who runs its DNS.'),
    ('AWS move', 'D2: keep the old DuckDNS name for printed QR codes, under school custody (recommended).'),
    ('AWS move', 'D3: region (stay in ap-southeast-1, recommended); D4: how long the old account\'s data is kept (target 30 days, at most 60).'),
    ('AWS move', 'D5: does the new account already have CORE ERP or a GitHub OIDC provider? D6: does Keycloak move or change address? D7: Cloudflare during the move (recommended: no)? D8: the maintenance window (book 3 hours).'),
    ('CORE ERP', 'Port the security fixes to CORE ERP (PDF engine page budget; Documents legal hold, docs.manage per account, confidential links, restricted documents)?'),
    ('Demo data', 'Replace demo addresses and campus names that point to real places near CBSUA (e.g. "San Jose, Pili, Camarines Sur", Sipocot, Pasacao, Calabanga) with made-up ones?'),
    ('Tests', 'Investigate the one-time test failure on Node 22 in GitHub (run for c7185db; the next run passed)?'),
    ('Server', 'A local test server may still run on port 3981 in Claude\'s session container (its stop command was blocked); stop it?'),
]
ws = wb.create_sheet('Open decisions (LTDC)')
for j, (h, w) in enumerate([('#', 5), ('Area', 14), ('Decision for LTDC (internal; remove before sharing)', 110), ('Decision', 30), ('Date', 14)], 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
for n, (area, txt) in enumerate(OWNER_DECISIONS, 2):
    for j, v in enumerate([n - 1, area, txt, '', ''], 1):
        c = ws.cell(n, j, v); c.alignment = WRAP; c.border = BORDER
ws.freeze_panes = 'C2'
ws.sheet_properties.tabColor = 'C00000'

ws = wb.create_sheet('How to use the updates')
for j, (h, w) in enumerate([('Tab', 11), ('Item ID', 10), ('Original request', 50), ('ATLAS now', 12), ('How to use it, step by step', 110)], 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
r = 2
for x in records:
    if not x['howto']: continue
    for j, v in enumerate([x['tab'], x['id'], x['desc'], x['status'], x['howto']], 1):
        c = ws.cell(r, j, v); c.alignment = WRAP; c.border = BORDER
    ws.cell(r, 4).fill = PatternFill('solid', fgColor=STATUS_FILL.get(x['status'], 'FFFFFF'))
    r += 1
for tab_, iid_, desc_, status_, flow_ in EXTRA_HOWTO:
    for j, v in enumerate([tab_, iid_, desc_, status_, flow_], 1):
        c = ws.cell(r, j, v); c.alignment = WRAP; c.border = BORDER
    r += 1
ws.freeze_panes = 'C2'

ws = wb.create_sheet('CBSUA form templates')
ws['A1'] = "CBSUA's own forms and ATLAS Document circulation"
ws['A1'].font = TITLE
ws['A2'] = ("In ATLAS each form is already listed in Document circulation under the tag T-NN (the same number), awaiting the admin's upload. "
            "Forms specific to CBSUA that the end-user requests depend on. For each: get the office's current template (blank and one filled sample), "
            "then the CBSUA admin uploads it in ATLAS -> System -> Document circulation -> Show them (forms awaiting a file) -> Upload the file on the row with its tag (published at once; module, category and office are already set) "
            "(not Public unless the office says so). Owner decision 2026-11-29: as in the ERP, forms people fill are uploaded there and users download them under Forms & downloads; ATLAS builds no templates for now. "
            "Two kinds (column Kind): blank forms people fill (green), and documents ATLAS prints from its own records (blue), for which the uploaded form is the reference layout. "
            "Rechecked across every module on 2026-11-29: column 'Submitted at / required by' says who hands each form to whom and the ATLAS screen where it is submitted, typed or asked for. "
            "Tags: People T-01 to T-19, Finance T-20 to T-39, Academic T-40 to T-49 and T-60 to T-69, Learn and school-wide (General) T-50 to T-59, People overflow T-70 to T-79.")
ws['A2'].font = SUB; ws.merge_cells('A2:M2'); ws['A2'].alignment = WRAP; ws.row_dimensions[2].height = 92
fh = [('Tag', 13), ('Form', 44), ('Tab', 8), ('Items', 22), ('ATLAS covers the items?', 22), ('Kind', 30), ('Document circulation module', 16), ('Suggested category', 18), ('Office that provides it', 20), ('Submitted at / required by (ATLAS screen)', 48), ('Template received (date)', 14), ('Tagged in ATLAS (date)', 14), ('Notes', 30)]
for j, (h, w) in enumerate(fh, 1):
    c = ws.cell(4, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
byid = {(x['tab'], x['id']): x for x in records}
for i, (tag, form, tab, items, kind, mod, cat, office, fnote, submitted) in enumerate(FORM_TEMPLATES, 5):
    sts = ', '.join(f"{it} {byid[(tab, it)]['status']}" for it in items if (tab, it) in byid)
    for j, v in enumerate([tag, form, tab, ', '.join(items), sts, kind, mod, cat, office, submitted, '', '', fnote], 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
    ws.cell(i, 1).font = Font(bold=True)
    ws.cell(i, 6).fill = PatternFill('solid', fgColor='E2EFDA' if kind == FORM_BLANK else 'DDEBF7')
ws.freeze_panes = 'C5'
missing = [(t, it) for f in FORM_TEMPLATES for t, it in [(f[2], i) for i in f[3]] if (t, it) not in byid]
if missing: print('FORM TAG NO ITEM', missing)
ws = wb.create_sheet('Change log')
for j, (h, w) in enumerate([('Date', 12), ('Items', 26), ('What changed for end users', 110)], 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
for i, row in enumerate(CHANGES, 2):
    for j, v in enumerate(row, 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
ws.freeze_panes = 'A2'
order = ['Summary', 'Change log', 'How to use the updates', 'CBSUA form templates', 'All items', 'HRIS', 'FMIS', 'LMS', 'UIS', 'Cross-System', 'Declined & decisions', 'ATLAS issues found', 'Questions for CBSUA', 'Open decisions (LTDC)']
wb._sheets = [wb[n] for n in order]
wb.active = 0
for w in wb.worksheets:
    w.page_setup.orientation = 'landscape'
    w.page_setup.paperSize = w.PAPERSIZE_A4
    w.page_setup.fitToWidth = 1
    w.page_setup.fitToHeight = 0
    w.sheet_properties.pageSetUpPr.fitToPage = True
    w.print_title_rows = '1:1' if w.title != 'Summary' else None
wb.save(OUT)
from collections import Counter
print('records', len(records))
print(Counter((x['tab'], x['status']) for x in records))
print(Counter(x['plan'] for x in records))
print('questions', wb['Questions for CBSUA'].max_row - 1)

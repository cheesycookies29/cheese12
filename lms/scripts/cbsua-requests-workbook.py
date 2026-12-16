# Builds ATLAS_vs_CBSUA_EndUser_Requests.xlsx: CBSUA's punch list joined with the council's maps, and next to it
# <out>-INTERNAL-LTDC.xlsx, the internal sheet of open decisions for LTDC (never sent to the client).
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
    # Markdown to cell text. Code in backticks is kept here (the md matrix is the developers' evidence) and
    # taken out of the client's columns at render time by plain().
    s = re.sub(r'\*\*(.+?)\*\*', r'\1', s or '')
    s = s.replace('<br>', '\n').strip()
    return '' if s in ('—', '-') else s

# Plain wording for the client's columns: the md matrix keeps its code evidence for developers.
_CODE_REF = re.compile(r'`|\b(?:server|shared|public|scripts|docs|test)/\S*|\b[\w.-]+\.(?:js|mjs|css|json|py)\b|\b[\w-]+\.js:\d|(?<![\w.])(?:GET|POST|PUT|DELETE) /|/api/')
_TOKEN = re.compile(r'^[A-Za-z]*\{[A-Za-z0-9]+\}[A-Za-z0-9{}\-]*$')
def _is_code(s): return bool(_CODE_REF.search(s))
def _drop_code_paren(m):
    inner = m.group(1)
    if not _is_code(inner): return m.group(0)
    kept = []
    for part in inner.split(';'):
        if not _is_code(part):
            if part.strip(): kept.append(part.strip())
            continue
        items = [x.strip() for x in re.split(r',\s*|\s+and\s+', part) if x.strip() and not _is_code(x)]
        if items: kept.append(', '.join(items))
    return f' ({"; ".join(kept)})' if kept else ''
# Code names that sit inside a sentence: the plain words that keep the sentence whole.
_WORDS = {"'opening'": '"opening"', '<thead>': 'table heading', '@page': 'page rule', 'academic.css': "Academic's print style",
          'academic.records': 'the records permission', 'academic.view': 'the view permission', 'academicRecords': 'the academic records',
          'source: legacy': 'legacy records', 'applicantAccountDays': 'a set number of days', 'applicantWarnDays': 'a set number of days',
          'applicantPurgeDays': 'a set number of days', 'applicantPoolMonths': 'a set number of months', 'branding.logo': 'The school logo',
          'burs': 'BURS', 'ors': 'ORS', 'department': 'The department', 'employeeNo': 'Employee numbers',
          'enrollment.override': '"override enrollment"', 'grades.approve': 'the grade-approval permission', 'hireDate': 'The date hired',
          'separationDate': 'the date separated', 'learn.maxUploadMb': "Learn's upload limit", 'leave.approve': 'the leave-approval permission',
          'nextNo': 'numbering', 'opensAt': 'the opening date', 'security.schoolNetworks': "the school's networks", 'termId': 'term',
          'settings.edit': 'the settings permission', 'shared/finance.js': 'The chart of accounts', 'dvFields': 'The voucher', 'payDv': 'payment'}
def plain(s):
    if not s: return s
    s = re.sub(r'`[^`\n]*`', lambda m: m.group(0).replace('()', '').replace('(', ' ').replace(')', ' '), s)  # code calls hold no parentheses
    s = re.sub(r'`([^`\n]*)`', lambda m: m.group(1) if _TOKEN.match(m.group(1)) else m.group(0), s)  # number formats stay
    prev = None
    while prev != s:  # innermost parentheses first
        prev = s
        s = re.sub(r'\s*\(([^()\n]*)\)', _drop_code_paren, s)
    code = r'(?:`[^`\n]+`|(?:server|shared|public)/[\w./-]+|[\w-]+\.(?:js|css)(?::\d+(?:[-–]\d+)?)?)'
    s = re.sub(r'\s*\b(?:in|from|of|through|via|by|see|on)\s+' + code + r'(?:(?:,\s*|\s+and\s+|\s+with\s+)' + code + r')*', '', s)
    s = re.sub(r'`([^`\n]+)`', lambda m: _WORDS.get(m.group(1).strip(), m.group(0)), s)
    s = re.sub(r'(^|\n|[.:;]\s+|- )' + code + r'(?:\s*(?:,|and|with)?\s*' + code + r')*\s+(provides|refuses|gives|covers|shows|makes|accepts|lists)\b',
               lambda m: m.group(1) + 'ATLAS ' + m.group(2), s)
    s = re.sub(r'(^|\n|[.:;]\s+|- )' + code + r'(?:\s*(?:,|and)?\s*' + code + r')*\s*:\s*', lambda m: m.group(1), s)
    s = re.sub(code, '', s)
    s = re.sub(r'[ \t]{2,}', ' ', s)
    s = re.sub(r'[ \t]+([,;:]|\.(?!\.))', r'\1', s)  # a space left before punctuation (an ellipsis stays)
    s = re.sub(r'\(\s*\)', '', s)
    s = re.sub(r'([,;:])\s*([.;,])', r'\2', s)
    s = re.sub(r'(^|\n)\s*[,;:]\s*', r'\1', s)
    s = re.sub(r'(^|\n|- )([a-z])', lambda m: m.group(1) + m.group(2).upper(), s)
    return s.strip()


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
# UIS PL-52 and LMS PL-07 left this list on 2026-11-30 (council review): both are Has, and a row must never show Has and
# Declined at once. Their redesign notes moved to UPDATES. HRIS PL-041 (Has, redesigned) followed on 2026-12-12.
DECLINED = {('LMS', 'PL-09'), ('LMS', 'PL-14'), ('FMIS', 'PL-65'), ('FMIS', 'PL-79'), ('FMIS', 'PL-71'), ('FMIS', 'PL-78'), ('UIS', 'PL-10')}
DECLINE_NOTE = {
    ('LMS', 'PL-09'): 'Redesigned: one ATLAS account per person; roles are set in Roles & permissions and per-account Access (Configurable, as LMS PL-08).',
    ('LMS', 'PL-14'): 'Declined as asked: no lockdown browser or webcam. Instead: time limits, shuffled questions, page-leave logs disclosed to students; Safe Exam Browser possibly later, opt-in per exam.',
    ('FMIS', 'PL-65'): 'Partly declined: accounts with balances or use are deactivated, not deleted; unused accounts can be hidden.',
    ('FMIS', 'PL-79'): 'Declined: posted or cancelled entries are never deleted; hidden from the default lists instead.',
    ('FMIS', 'PL-71'): 'Redesigned: "Copy as a new draft" instead of reopening a cancelled beginning balance.',
    ('FMIS', 'PL-78'): 'Redesigned: "Copy as a new draft" instead of reopening a cancelled JEV; a prior-period entry once statements are issued.',
    ('UIS', 'PL-10'): 'Redesigned: the administrator configures the grade-change route but is never a step in it.',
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
for k in ids('FMIS', 5, 29, 102, 113, 114, 115): NEW_MODULE[k] = 'Procurement pipeline wave'
for k in ids('FMIS', 94): NEW_MODULE[k] = 'Year-end statements (Cash Flows, Notes)'
for k in ids('UIS', 33, 44): NEW_MODULE[k] = 'Form 137 (with document templates)'

def plan(tab, iid, status, full=''):
    k = (tab, iid)
    built = re.search(r'\b(20\d\d-\d\d-\d\d)\b', full or '')
    if k in DECLINED: return 'Declined / redesigned', DECLINE_NOTE[k]
    if k in DECISION: return 'Decision needed', DECISION[k]
    s = status.lower()
    if s.startswith('has'): return 'No build needed', (f'Built in ATLAS on {built.group(1)}; show it in the office demo.' if built else 'ATLAS already does this; show it in the office demo.')
    if s.startswith('configurable'):
        tag = next((f[0].replace('CBSUA-', '') for f in FORM_TEMPLATES if f[4] == FORM_BLANK and (tab, iid) in form_items(f)), None)
        if tag and 'Document circulation' in (full or ''):  # a form-only row: nothing to set until the office's file arrives
            return 'No build needed', f"Upload the office's {tag} in Document circulation when the office sends it."
        return 'No build needed', 'Already an admin setting in ATLAS; set it during onboarding (see How to use it).'
    if s.startswith('not atlas'): return 'No build needed', 'About the current vendor\'s own system; see the ATLAS note for the matching safeguard.'
    if k in NEW_MODULE: return 'New module (later wave)', NEW_MODULE[k]
    return 'Configuration / build', ''

CHANGES = [
    ('2026-12-16', 'FMIS PL-12, PL-13 (and PL-08)', "Built at the owner's request: (1) PL-12: Finance -> Budget & allotments -> By office distributes each allotment to the offices (the responsibility centers in the Control panel): Allocate gives an office its share, Move moves an office's unused balance to another office or back, and every allocation and move is kept with who recorded it. The shares cannot add up to more than the allotment. Once an allotment is distributed, Box B (and an increase by adjustment) also checks the requesting office's balance and refuses beyond it; the request must name its office. The ORS shows the office's allocation; a new request shows the office's balance next to each allotment. Allotments not distributed work as before; a payroll sent to Finance names its responsibility center when its allotment is distributed. (2) PL-13: Finance -> Budget reports -> FRA, the Fund/Resource Allocation: each office's allocation by fund, PAP and class, its obligations, balance and share used, office totals, the part not allocated and a summary by class; Print (Prepared by the Budget Officer, Approved by the head of agency) and CSV. Its layout will be matched to CBSUA's sample FRA once received. (3) Print on Budget reports works again. Status changes: PL-12 from Missing to Has; PL-13 from Missing to Partly (Missing 37 to 35). PL-08 now lacks only the 80%/95% alerts."),
    ('2026-12-12', 'FMIS PL-37, PL-41, PL-46', 'Decided: the immediate head of office appears on the Report of Checks Issued, the Report of ADA Issued and the report of accountable forms (checks on hand) as a "Noted by" signature only, next to the certifying officer the form names, never in place of that officer. The name is kept as it was at signing. Not built yet; the rows stay Missing.'),
    ('2026-12-12', 'FMIS PL-119', 'Decided: a purchase request that goes over the office\'s PPMP balance will be blocked, with no setting to only warn or turn the check off. The way out is an approved PPMP or APP amendment. Not built yet: it comes with PPMP planning (PL-28); the row stays Missing.'),
    ('2026-12-12', 'All (council check of every row); UIS PL-01, PL-06, PL-53; HRIS PL-067', "A council checked every row again against the current software. Four rows moved from Has to Partly: UIS PL-01 (one record per student with campus and permission checks, but access by role is being narrowed to what each role needs, deans to their college, and an access rule between campuses is being tightened); UIS PL-06 (prerequisites are checked with clear messages, but only against Learn's grades: credited subjects, completed INCs and grade corrections on the record are not counted yet); UIS PL-53 (the TOR remarks follow the student's current type, and Continuing students, the default, print none; the meaning of the request is still to confirm); HRIS PL-067 (only the starting year's leave credits are checked, and holidays are charged as leave days). Wording corrected on other rows, with the fixes pending written in (for example holidays in payroll and leave, the final pay period, year-end tax and the BIR 2316, and changes to a student's profile that do not yet go to History). Print on some Finance report screens (for example Unreleased checks, the bank reconciliation and the order of payment) is being fixed: use the CSV or the browser's print (Ctrl+P) meanwhile. Has 72 to 68, Partly 123 to 127; Missing stays 37."),
    ('2026-12-09', 'LMS PL-18, PL-20; UIS PL-53; FMIS PL-27, PL-52, PL-53 (Batch 1)', "Built as the council's Batch 1 (quick wins): (1) LMS PL-20: an assignment can be marked Done in class (recitation, seatwork, laboratory); nothing is handed in, nobody shows as missing, and the teacher types every student's score on one Enter scores screen; the scores count in the gradebook. (2) LMS PL-18: in the quiz builder, Paste questions reads questions written as text (one or several answers, true/false, short answers, essays, points), Copy from another quiz brings questions from any of the teacher's quizzes, and Save questions as text downloads them. (3) FMIS PL-52 and PL-53: an Unreleased checks screen lists the checks paid but not yet received by the payee, by year issued and fund, as of a date, with the days out and stale checks marked; CSV (Print on this screen is being fixed; the browser's print works meanwhile). (4) FMIS PL-27 (owner decision 3): a purchase request cannot be submitted without its APP reference, its line in the approved APP; a PO made without a PR cites it too; there is no switch to turn this off. (5) UIS PL-53: the TOR prints Remarks listing only the admission requirements not yet submitted (Lacking: ...), in fixed wording; no free text. Status changes: all six from Missing to Has (Missing 43 to 37)."),
    ('2026-12-09', 'FMIS controls; LMS grades (Batch 0: defects)', "Fixed before building more, from the council's review of the Missing rows: (1) disposal of property takes two people: the supply office reports it on the IIRUP with who inspected it, and the approving officer approves it (or not, with a reason) before it comes off the books; (2) a voided check's number is never issued again; (3) a purchase order cannot be for more than its approved purchase request; (4) a school's own account keeps its title once it is used in an entry; (5) Learn's final grades lock once the grade sheet is submitted, so a teacher can no longer change a submitted grade in Learn. No status changes."),
    ('2026-12-09', 'All (council on the Missing rows)', "A council reviewed the 47 Missing rows against the code and the law. Status changes: UIS PL-42 (the GWA prints on the Certificate of Grades and the TOR) and UIS PL-50 (the header comes from Branding) from Missing to Partly; FMIS PL-65 (accounts can be switched off) from Missing to Partly; FMIS PL-17 (a habit of the other vendor's entry screen) from Missing to Not ATLAS. Missing 47 to 43. The council's build plan is in batches; Batches 0 and 1 are approved."),
    ('2026-12-02', 'Not on the list (design)', 'The home page, the Systems menu and the Admin panel took Lancaster CORE\'s new look (0.78): a two-tone picture for every system and tool in the school\'s colours, and plainer tiles (no coloured stripes; the same highlight on hover and keyboard focus). No status changes.'),
    ('2026-12-02', 'HRIS PL-056, PL-058, PL-060', 'Built after a written analysis of People: (1) PL-056 IPCR ratings: HR records each employee\'s final IPCR rating per rating period with the signed form; a rating below the required rating (Satisfactory by default, a setting) adds a development need to the employee\'s IDP for the year the next period starts, which the employee cannot remove. (2) PL-058 Rewards & recognition: a register of awards with certificates, shown on the employee record and My HR record, and a loyalty award due date (off until the PRAISE policy confirms it). (3) PL-060 the offboarding clearance: the offices that must clear a separating employee, their signatures, the signed clearance and supporting documents attached; completing it writes the separation date and closes the record. A QA check followed; its 12 findings were fixed the same day (a refused change no longer half-applies; the employee\'s changes to a development need are kept; no overlapping rating periods; a completed clearance closes the record on the date of separation). All three from Missing to Has; no HRIS item is Missing now.'),
    ('2026-12-01', 'HRIS PL-047, PL-054, PL-055', 'Built after a written analysis of People: (1) PL-047 proportional deductions for faculty: a teaching load per teacher (loaded from Academic plus consultation hours); late, undertime and absences count only within it, at the daily rate / 480, so a missed class costs its minutes, not a whole day; HR settings choose proportional or like other staff (to confirm with HR). (2) PL-054 and PL-055 Learning & development: trainings, a yearly IDP per employee approved by HR, training applications that must cite an item of the approved IDP (setting), approval with slots, attendance, completion with hours and certificate, training records and an hours report. A QA check of the computations followed; its findings were fixed the same day (weekdays without classes stay work days; a class day with no class taught is an absence; classes at every campus; L&D hours caps, locked Done items, correcting a completion). All three from Missing to Has.'),
    ('2026-12-01', 'Not on the list (new in ATLAS)', 'Chat between people in every system, as its own page (/chat/): teachers with their students and parents, parents with their children, employees with each other and in groups, a class chat per section, and the registrar, cashier, HR and accounting as help desks. Files (checked by content, encrypted) and reactions; reports to the administrators, who cannot read conversations. No request status changes: no item on the list asked for chat. Passed a QA and a security assessment (fixes applied).'),
    ('2026-11-30', 'HRIS PL-040 (also PL-041, PL-042)', 'MERF for missing time entries: employees file the missing entries online with a reason and attachment; approvers approve, return or disapprove; approval writes the entries into the DTR with a trail and a MERF number. Optional lunch out/in on the DTR (four entries a day as on CS Form 48). Requests are never approved automatically: reminders after 3 days and escalation to HR after 5 (settings), also for leave and remote work. PL-040 Has; PL-041 declined as asked, alternative built.'),
    ('2026-11-30', 'All (council review applied; owner decisions)', "Council review applied: a second council (2026-11-29) checked every row against the code, the law, the Help guides and the forms, and the owner accepted its suggestions. Status changes: HRIS PL-001, 026, 036, 038 and 062 from Configurable to Partly (ATLAS's own prints keep a fixed paper size and have no letterhead; no CSC Form 6 print; Forced Leave cannot be set up; no campus or hire-year part in employee numbers); HRIS PL-029 from Has to Partly (not yet walked through with users); FMIS PL-15 from Has to Partly (the payroll ORS is not split by PAP); FMIS PL-34 from Configurable to Partly (a cancelled-checks report was asked for); FMIS PL-27 from Has to Missing (a PR must cite an APP line, RA 12009). The UIS counts now match the rows (Has 13, Missing 7). Owner decisions: (1) the prescribed forms ATLAS prints from its own records (CS Form 48 DTR, CSC Form 6 from a leave request, NOSI and NOSA) will be built in, like the PSIPOP; (2) UIS PL-52 stays Has for the document holds, and hiding grades is locked off, its setting hidden, until the DPO answers; (3) FMIS PL-27: a typed APP reference will be required on every PR until planning exists; (4) HRIS PL-025 stays Has (papers), with the open hiring defects written in; (5) settings set by law get a 'prescribed' level an administrator cannot change, starting with the FHE rules (a later step); (6) this workbook: questions as one packet per office, in plain wording. Also: the open hiring, leave, notification and collections issues are written into their rows; UIS PL-52 and LMS PL-07 are no longer shown as Declined; every Configurable row has its steps; a new form tag T-71 (CS Form 48, DTR); the RFQ and the NOD (FMIS PL-29, 102) join the procurement wave. 'Has' means ATLAS does it, not that it is ready to go live: the first council's gates (storage, separation of duties, F1-F9) are still open."),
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
           ('UIS', 'PL-52'): 'Owner decision 2026-11-30: the holds on releasing documents are the answer (built). Hiding grades is not offered: it stays off until the Data Protection Officer answers.',
           ('LMS', 'PL-07'): 'By design: one ATLAS account per person; faculty accounts are managed in the Admin panel (Teachers), which is Learn\'s admin; People is to become the source for faculty (LMS PL-01).',
           ('FMIS', 'PL-27'): 'Owner decision 2026-11-30: a purchase request must cite an APP line (RA 12009). Built 2026-12-09: a PR cannot be submitted without its APP reference, typed until procurement planning exists; there is no switch to turn it off.',
           ('HRIS', 'PL-041'): 'Redesigned (2026-11-30): never approved automatically; one reminder to the approvers, then the HR managers are told and the request shows Escalated.',
           ('HRIS', 'PL-025'): 'Owner decision 2026-11-30: stays Has for the papers; the open hiring defects listed under "Where in ATLAS today" are to be fixed before go-live.',
           ('HRIS', 'PL-036'): 'Owner decision 2026-11-30: ATLAS will print CSC Form 6 from the approved leave request (planned).',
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
def form_items(f):
    # The (tab, item) pairs a form answers: 'PL-04' is in the form's own tab; 'UIS:PL-52' names another tab.
    return [tuple(it.split(':', 1)) if ':' in it else (f[2], it) for it in f[3]]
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
    ('CBSUA-T-10', 'Application for Leave (CSC Form 6) with the updated header', 'HRIS', ['PL-036'], FORM_BLANK, 'People', 'Leave', 'HR office', 'Leave is filed and approved in ATLAS (People -> Leave & requests -> File a request), which prints no leave application yet. Owner decision 2026-11-30: ATLAS will print CSC Form 6 from the approved request, like the PSIPOP (planned); until then this uploaded copy is only the paper form to sign. Demo copy: HR-F-012 in People\'s Forms & downloads.',
     'Typed: People -> Leave & requests -> File a request (employee -> HR, who decides in People -> Leave & approvals). A leave filed on this paper form: HR enters it with Record leave on the employee\'s leave page.'),
    ('CBSUA-T-11', 'MERF (request for missing time entries)', 'HRIS', ['PL-040', 'PL-041', 'PL-042'], FORM_BLANK, 'People', 'Attendance', 'HR office', 'Paper MERF: HR corrects the DTR. Whether this makes PL-040 Partly is for the owner to decide. No screen offers it yet (Get the form): link it from My requests and Attendance.',
     'Employee -> approving officer -> HR, on paper; no ATLAS screen (PL-040 Missing). HR then corrects the entry in People -> Attendance (DTR).'),
    ('CBSUA-T-12', 'Work-from-home monitoring form (targets and accomplishments)', 'HRIS', ['PL-044'], FORM_BLANK, 'People', 'Attendance', 'HR office', '',
     'Employee -> supervisor and HR, on paper. The remote day itself is filed in People -> Leave & requests -> File a request -> Remote work (work from home), which takes no attachment.'),
    ('CBSUA-T-13', 'Individual Performance Commitment and Review (IPCR), legal landscape', 'HRIS', ['PL-001', 'PL-021', 'PL-056'], FORM_BLANK, 'People', 'Performance', 'HR office / PMT', 'Since 2026-12-02 HR records the final rating of each IPCR in People -> Performance (IPCR), with the signed form attached (PL-056); the form itself stays CBSUA\'s. It is also due at the probation evaluation (People -> Due dates).',
     "Employee -> head and PMT, on paper. Asked for in ATLAS as 'Performance rating' (optional item of both default applicant checklists: People -> the opening -> Your documents); the source of the Performance rating criterion assessors rate (People -> Ratings to do); due at the probation evaluation (People -> Due dates)."),
    ('CBSUA-T-14', 'Individual Development Plan (IDP)', 'HRIS', ['PL-054'], FORM_BLANK, 'People', 'Learning and development', 'HR office', '',
     'Employee -> HR in ATLAS since 2026-12-01: People -> My development -> My IDP (Submit to HR; HR approves under Learning & development -> IDPs). The paper form stays for signatures if HR wants them.'),
    ('CBSUA-T-15', 'Payslip (CBSUA format with signatories)', 'HRIS', ['PL-008', 'PL-050', 'PL-051'], FORM_PRINTS, 'People', 'Payroll', 'HR office / Accounting', '',
     'Issued by payroll, not submitted: People -> Payroll -> the run -> payslips; employees see My payslips.'),
    ('CBSUA-T-16', 'Clearance (students and employees)', 'General', ['HRIS:PL-060', 'UIS:PL-52'], FORM_BLANK, 'ATLAS home (school-wide)', 'Clearance', 'HR office (employees) / Registrar (students)', 'Corrected 2026-11-29: the clearance is school-wide (students leaving or graduating, employees leaving or retiring), as the demo copy GEN-F-001 on the ATLAS home shows; it was listed under People only. For employees it is the CSC clearance from money, property and legal accountabilities (CS Form 7). For students, the holds by office (UIS PL-52) already block releasing documents until each office lifts its hold.',
     'Leaving employee -> each office -> HR; leaving or graduating student -> each office -> registrar; on paper. For employees, since 2026-12-02: the employee record -> Separation & clearance lists the offices, records who signed for each, and takes the signed form and supporting documents (PL-060).'),
    ('CBSUA-T-17', 'Job application form / letter of application', 'HRIS', ['PL-022'], FORM_BLANK, 'People', 'Recruitment', 'HR office', 'New 2026-11-29. Demo copy HR-F-020, Public, says "upload it with your application", but no default checklist item asks for it.',
     "Applicant -> HR: downloaded from the sign-in page's Forms (Public) or People -> Forms & downloads; uploaded under the opening -> Your documents only if HR adds an item for it (Edit -> Documents to upload, or HR settings -> Applicant documents). The typed alternative is the Cover note on People -> Job openings -> Apply."),
    ('CBSUA-T-18', 'Request for a certificate (certificate of employment, service record)', 'HRIS', ['PL-024', 'PL-059'], FORM_BLANK, 'People', 'Certificates', 'HR office', 'New 2026-11-29. The certificate HR then issues is CBSUA-T-06.',
     "Employee -> HR, on paper; ATLAS has no HR request for certificates (PL-059 Partly; Academic's document requests are the pattern to follow)."),
    ('CBSUA-T-19', 'Application for training (linked to the IDP)', 'HRIS', ['PL-054', 'PL-055'], FORM_BLANK, 'People', 'Learning and development', 'HR office', 'New 2026-11-29.',
     'Employee -> HR in ATLAS since 2026-12-01: People -> My development -> apply, citing an item of the approved IDP; HR decides under Learning & development -> Applications. The paper form stays for the head of office\'s signature until approval routes exist (PL-042).'),
    ('CBSUA-T-70', 'Comparative assessment of applicants (HRMPSB comparative list)', 'HRIS', ['PL-018', 'PL-021'], FORM_PRINTS, 'People', 'Recruitment', 'HR office / HRMPSB secretariat', 'New 2026-11-29 (People overflow: T-01 to T-19 are full, so People continues at T-70). Title and signature line in HR settings -> Assessment templates.',
     'Selection board (HRMPSB) -> appointing officer: assessors rate in People -> Ratings to do; HR prints People -> Recruitment -> Job openings -> the opening -> Comparative list -> Print.'),
    ('CBSUA-T-71', 'Daily Time Record (CS Form 48)', 'HRIS', [], FORM_PRINTS, 'People', 'Attendance', 'HR office', 'New 2026-11-30 (owner decision 1): a prescribed form ATLAS will print from its own records (the DTR in People -> Attendance), like the PSIPOP; planned, not built yet. The uploaded form is the reference layout. No CBSUA item asks for it, but COA requires it monthly (issue F9).',
     'Employee -> head of office (who certifies it) -> HR, monthly; ATLAS keeps the time entries in People -> Attendance but does not print CS Form 48 yet.'),
    ('CBSUA-T-20', 'Obligation Request and Status (ORS) / Budget Utilization Request and Status (BURS)', 'FMIS', ['PL-10', 'PL-15', 'PL-99'], FORM_PRINTS, 'Finance', 'Budget', 'Budget office', '',
     'Requesting office (Box A) -> budget office (Box B): typed in Finance -> Obligations -> New, or made from a PO or a payroll run; printed from the record.'),
    ('CBSUA-T-21', 'Disbursement Voucher (DV)', 'FMIS', ['PL-06', 'PL-100', 'PL-101', 'PL-117'], FORM_PRINTS, 'Finance', 'Disbursement', 'Accounting office', 'Its supporting documents (invoices, receipts, contracts) are evidence, not school forms; ATLAS takes no attachments on Finance documents (PL-117).',
     "Requesting office -> accounting (Box C) -> head of agency (Box D): Finance -> Disbursement vouchers -> New voucher -> Submit to accounting; Box C: Certify, ticking 'supporting documents complete and amount claimed proper' (the documents themselves stay on paper)."),
    ('CBSUA-T-22', 'Request for Check Cancellation and Notice of Check Cancellation', 'FMIS', ['PL-35'], FORM_BLANK, 'Finance', 'Cash', 'Cashier', 'Voids are recorded on the DV in ATLAS. PL-34 asked for a cancelled-checks report, which is not this form (to build in the cashier\'s register pack).',
     'Cashier -> accounting (and the bank), on paper; the accountant records it on the paid voucher: Finance -> Disbursement vouchers -> the DV -> Void payment (reason spoiled, stale, cancelled or lost).'),
    ('CBSUA-T-23', 'Report of Checks Issued', 'FMIS', ['PL-36', 'PL-37', 'PL-38'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'Not printed yet: the report is to build (PL-36).',
     'Cashier -> accounting and COA; to build (PL-36).'),
    ('CBSUA-T-24', 'Report of ADA Issued, ADA / LDDAP-ADA', 'FMIS', ['PL-39', 'PL-40', 'PL-41', 'PL-56'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'ATLAS prints the LDDAP-ADA; the Report of ADA Issued is to build (PL-39).',
     'Cashier -> the bank (LDDAP-ADA, printed in Finance -> LDDAP-ADA) and accounting / COA (the report, to build).'),
    ('CBSUA-T-25', 'Monthly Report of Accountability for Accountable Forms (RAAF)', 'FMIS', ['PL-44', 'PL-45', 'PL-46'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'The RAAF covers O.R. booklets only for now (PL-44, PL-45).',
     'Cashier -> accounting and COA, monthly: Finance -> Accountable forms.'),
    ('CBSUA-T-26', 'Advice of Checks Issued and Cancelled (ACIC)', 'FMIS', ['PL-47', 'PL-48', 'PL-49', 'PL-50', 'PL-51'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'Not printed yet: the ACIC is to build (PL-47 to PL-51); columns or signature lines are dropped only with the COA auditor\'s and the bank\'s written agreement.',
     'Cashier -> the bank and COA; to build.'),
    ('CBSUA-T-27', 'Monthly Report of Disbursement (Fund 101 / GAA)', 'FMIS', ['PL-54'], FORM_PRINTS, 'Finance', 'Reports', 'Accounting office', 'Not printed yet (PL-54).',
     'Accounting -> management and COA; to build.'),
    ('CBSUA-T-28', 'Authority to Debit / Credit Account', 'FMIS', ['PL-57'], FORM_PRINTS, 'Finance', 'Cash', 'Cashier', 'Not printed yet (PL-57).',
     'Cashier -> the bank; to build.'),
    ('CBSUA-T-29', "Financial statements and trial balance (the office's existing formats)", 'FMIS', ['PL-95'], FORM_PRINTS, 'Finance', 'Reports', 'Accounting office', 'ATLAS prints the trial balance and the statements of financial position and performance; the others are to build (PL-92, PL-94).',
     'Accounting -> management and COA: Finance -> Trial balance and Financial statements.'),
    ('CBSUA-T-30', 'Budget reports: FRA and BFARs (FAR No. 1, 1-A, 2, 2-A)', 'FMIS', ['PL-13', 'PL-14'], FORM_PRINTS, 'Finance', 'Budget', 'Budget office', 'ATLAS prints FAR No. 1 (SAAODB), FAR No. 3, the RAOD, the SCBAA and, since 2026-12-16, the FRA (PL-13; its layout to be matched to CBSUA\'s sample); FAR No. 1-A, 2 and 2-A are to build (PL-14).',
     'Budget office -> DBM and COA: Finance -> Budget reports.'),
    ('CBSUA-T-31', 'Alphalist of Taxes Withheld', 'FMIS', ['PL-105'], FORM_PRINTS, 'Finance', 'Tax', 'Accounting office', 'ATLAS prints the monthly summary by ATC, the quarterly alphalist and BIR 2307; the Alphalist of Taxes Withheld is to build (PL-105).',
     'Accounting -> BIR: Finance -> Taxes withheld (filed in BIR\'s own systems).'),
    ('CBSUA-T-32', 'Procurement forms: PPMP, PR, RFQ, Abstract of Quotations, BAC Resolution, PO / JO, NOD, IAR', 'FMIS', ['PL-04', 'PL-05', 'PL-22', 'PL-23', 'PL-28', 'PL-29', 'PL-30', 'PL-102', 'PL-113', 'PL-114', 'PL-115', 'PL-119'], FORM_BLANK, 'Finance', 'Procurement', 'BAC secretariat / Supply office', 'ATLAS already prints the PR, PO and IAR from its records; the PPMP, RFQ, abstract, BAC resolution and NOD come from Document circulation. Demo copy of the RFQ: FIN-F-005.',
     'PR: employee -> head -> supply office: Finance -> Supply & purchase requests -> Purchase request (approved in Purchase requests). RFQ: BAC -> suppliers, who return their quotations; no RFQ in ATLAS, the quotes are typed under Abstract of quotations (optional) on the PO. PO: Finance -> Purchase orders. IAR: delivery -> inspection committee / supply office: the PO -> IAR. PPMP, BAC resolution and NOD: on paper.'),
    ('CBSUA-T-33', 'Property Return Slip (semi-expendable and equipment)', 'FMIS', ['PL-112'], FORM_BLANK, 'Finance', 'Property', 'Supply office', 'The return is recorded in ATLAS with its condition.',
     'Custodian -> supply office, on paper; recorded in Finance -> Property -> the item -> Return (condition).'),
    ('CBSUA-T-34', 'Cash advance request', 'FMIS', [], FORM_BLANK, 'Finance', 'Disbursement', 'Accounting office', 'New 2026-11-29. Demo copy FIN-F-009. No matrix item asks for it.',
     'Employee or officer -> accounting and cashier, on paper (with the travel order for travel, CBSUA-T-53); the cashier then makes the advance voucher: Finance -> Cash advances -> New advance (DV). ATLAS refuses a new advance while one is unsettled.'),
    ('CBSUA-T-35', 'Liquidation Report (GAM Appendix 44), with the itinerary of travel, certificate of travel completed and reimbursement expense receipt', 'FMIS', ['PL-80', 'PL-96', 'PL-98'], FORM_BLANK, 'Finance', 'Disbursement', 'Accounting office', 'New 2026-11-29. ATLAS records the liquidation but prints no Liquidation Report; the receipts behind it are evidence, not school forms.',
     "Officer -> accounting, on paper with the receipts; the accountant types it in Finance -> Cash advances -> Liquidate (Expenses, 'Liquidation Report, Appendix 44'), with the refund's O.R."),
    ('CBSUA-T-36', 'Requisition and Issue Slip (RIS, GAM Appendix 63)', 'FMIS', [], FORM_PRINTS, 'Finance', 'Supplies', 'Supply office', 'New 2026-11-29. No matrix item asks for it.',
     'Employee -> supply office: typed in Finance -> Supply & purchase requests -> Request supplies; approved and issued in Finance -> Requisitions; printed from the record.'),
    ('CBSUA-T-37', 'Property Acknowledgment Receipt (PAR), Inventory Custodian Slip (ICS) and property / inventory transfer (PTR, ITR)', 'FMIS', [], FORM_PRINTS, 'Finance', 'Property', 'Supply office', 'New 2026-11-29. ATLAS prints the PAR and the ICS from the record; a transfer (PTR, ITR) is recorded and numbered but not printed yet. No matrix item asks for the forms themselves (RegSPI and RSPI from the ICS issues: CBSUA-T-39).',
     'Custodian signs it and returns it to the supply office: Finance -> Property -> the item -> Issue (PAR or ICS, printed from the record) or Transfer (recorded; the PTR or ITR is not printed yet). The employee sees it under Finance -> My accountabilities.'),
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
    ('FMIS', 'PL-12'): "Budget Officer (Finance):\n1. Budget & allotments -> By office (set the year and fund -> Show).\n2. On the allotment: Allocate -> From: Not allocated yet; To: the office; Amount, Date, Reference (FRA or memorandum) -> Record. Repeat for each office.\n3. To move: Move... on the office's row -> To: another office, or Back to not allocated; Amount, Reason -> Record.\n4. Box B then also checks the office's balance: Obligations -> the request -> The office's allocation shows its share, what it has obligated, its balance and this request; Certify and obligate (Box B).\nThe offices: Control panel -> Funds & offices (Chief Accountant).\nKeep the PS allotment for payroll not distributed: payroll requests have no office.\nHelp: Budget Officer guide -> 'Distribute an allotment to the offices'.",
    ('FMIS', 'PL-13'): "Budget Officer (Finance):\n1. Budget reports -> FRA.\n2. The year and the fund (or all) -> Show.\n3. Each office: its allocation by fund, PAP and class, obligations, balance and % used, with its total; then the part not allocated; a summary by class.\n4. Print (Prepared by: Budget Officer; Approved by: head of agency, from Control panel -> Signatories) or CSV.\nHelp: Budget Officer guide -> 'Prepare the budget reports'.",
    ('LMS', 'PL-20'): "Teacher (Learn):\n1. The class -> Activities -> New assignment -> tick Done in class (recitation, seatwork, laboratory); keep Students can see it ticked (a draft cannot be scored) -> Save.\n2. After the class: open the activity -> Enter scores.\n3. Type each student's score (out of the points) -> Save scores. A blank box is left out of the student's running %: type 0 for a student who was absent. Each student is told their score.\n4. The scores count in Grades like any other activity. Students see Done in class; parents see Done in class, not scored yet, until the score is in.",
    ('LMS', 'PL-18'): "Teacher (Learn -> the class -> Activities -> New quiz or exam, or Edit on a quiz):\n1. Under the questions, Many at once -> Paste questions.\n2. Paste the questions as text, a blank line between questions: the question, the choices (A., B., ...) and ANSWER: A (one answer), ANSWER: A, C (several), ANSWER: TRUE or FALSE, ANSWER: word | other word (short answer) or ANSWER: ESSAY; POINTS: is optional -> Add questions. A question that cannot be read is named and nothing is added: correct it and choose Add questions again. There is no file upload: open the file and paste its text; an Excel sheet with one question per row is not read.\n3. Or Copy from another quiz -> pick the quiz (any term) -> untick what you don't want -> Copy selected.\n4. Save questions as text downloads the questions in the same format.\n5. Check the questions -> Create quiz (or Save changes).",
    ('FMIS', 'PL-52'): 'Cashier or accountant (Finance):\n1. Unreleased checks (under LDDAP-ADA in the sidebar).\n2. Checks issued in: the year (or All years); As of: the date; the fund (or all) -> Show.\n3. Each check: voucher, payee, net amount, days out; over six months is marked Stale; totals per fund at the foot.\n4. CSV, or the browser\'s print (Ctrl+P) until the Print button is fixed.\n5. When the payee receives a check: open its voucher -> Box E: receipt; it leaves the list.',
    ('FMIS', 'PL-53'): 'Cashier or accountant (Finance -> Unreleased checks):\n1. Checks issued in: the year; As of: 31 December -> Show.\n2. CSV for the yearly report of unreleased checks, or the browser\'s print (Ctrl+P) until the Print button is fixed.\nRun it before voiding that year\'s stale checks: a check voided later drops out of the report (a fix pending).',
    ('FMIS', 'PL-27'): 'Requesting office (Finance -> Supply & purchase requests -> Purchase request):\n1. Fill in the office, fund, purpose, the APP reference (the line of the approved APP, e.g. APP 2027, item 14) and the items -> Submit. Without the APP reference the PR is not submitted.\n2. An older draft PR (made before 2026-12-09) asks for the APP reference when you choose Submit on it.\nSupply office: Prepare PO from the approved PR (the APP reference comes over), or New PO without a PR (type the APP reference).\nThe APP reference prints on the PR and the PO. It cannot be switched off. It is typed and not checked against an APP (ATLAS holds none yet): the approver reads it.',
    ('UIS', 'PL-53'): "Registrar (Academic):\n1. Students -> the student -> Overview -> Requirements: tick each admission requirement as it is submitted (saved at once).\n2. Documents -> Print a document -> Transcript of Records -> Print (from the request, or with the reason).\n3. The TOR's Remarks list each requirement not yet submitted as Lacking: <requirement>. Once ticked, the next printout has no remark for it. There is no free-text remark.\n4. The remarks follow the student's type: only the requirements ticked for that type in Settings -> Admission requirements count, and none is ticked for Continuing students by default. Keep a student who still owes documents under their admission type (New student, Transferee...), or tick Continuing student for the requirement -> Save requirements.\n5. To match CBSUA's wording (e.g. Form 137), rename the requirement in Settings -> Admission requirements -> Save requirements.",
    ('HRIS', 'PL-040'): 'Employee (People):\n1. My attendance -> File a MERF (or Leave & requests -> File a request -> Missing time entries (MERF)).\n2. Pick the day (it starts on your latest day with a missing entry).\n3. Tick each missing entry and type its time; type the reason; attach a file if you have one.\n4. Submit for approval. If it comes back Returned: Correct and resubmit.\nApprover (Leave & approvals -> Requests): read the MERF row (number, entries, reason, days waiting) -> Approve, Return (note) or Disapprove.\nHR: HR settings -> Attendance and requests -> Record the lunch break (four entries a day), the MERF window, the reminder and escalation days -> Save HR settings. In Attendance (DTR), corrected entries show the MERF number; Edit shows the trail.\nHelp: Employee guide -> MERF; HR guide -> MERF.',
    ('HRIS', 'PL-047'): 'HR (People -> Employees -> the teacher):\n1. Teaching load -> Set the teaching load (or Change).\n2. Load from Academic (the teacher account must be linked to the employee record): this term\'s class meetings fill the list.\n3. Add a block for consultation or office hours that count as official time (day, start, end, what it is).\n4. Save the teaching load. Reload it each new term.\nPayroll then charges only the minutes of the load missed (late, undertime, lunch over a class, or a day with no record), at the daily rate / 480, never a whole day for a missed class; the payslip shows the load scheduled and missed under Attendance.\nTo go back to the old rule for all teachers: HR settings -> Attendance and requests -> Deductions for faculty -> Like other staff.\nHelp: HR guide -> "Set a teacher\'s teaching load (proportional deductions)"; Payroll officer guide -> Questions.',
    ('HRIS', 'PL-056'): 'HR (People -> Performance (IPCR)):\n1. Pick the Rating period -> Record on the employee\'s row.\n2. Final rating (1 to 5, as on the signed form), Rated by, Date rated, the Signed IPCR attached.\n3. Below the required rating: the Development need (competency, activity, target date) -> Record. It goes to the employee\'s IDP for the year the next rating period starts, marked From the IPCR.\n4. Change (with a reason) to correct a rating; Export CSV for the period.\nSettings (Performance (IPCR) -> Settings): rating periods, required rating (or Off).\nEmployee: My development -> My IPCR ratings.\nHelp: HR guide -> "Record IPCR ratings (and the development need)"; Employee guide -> "See your IPCR ratings".',
    ('HRIS', 'PL-058'): 'HR (People -> Rewards & recognition, or the employee record -> Performance and rewards -> Award):\n1. Record an award: employee, kind, date given, the award as on the certificate, conferred by, cash amount, basis, the certificate -> Record.\n2. Filter by year and kind; Export CSV.\nThe kinds: Performance (IPCR) -> Settings -> Kinds of award.\nLoyalty award reminders: HR settings -> Alerts and due dates -> Loyalty award (off by default).\nEmployee: My HR record -> My awards.\nHelp: HR guide -> "Record an award".',
    ('HRIS', 'PL-060'): 'HR (People -> Employees -> the employee -> Separation & clearance):\n1. Start a clearance: date of separation, reason, the offices that must clear them -> Start.\n2. As each office signs: Mark cleared (signed by, date); or Pending with a remark.\n3. Attach a file: the signed clearance (CS Form No. 7) and supporting documents.\n4. Complete (once every office has cleared and a file is attached): the separation date goes on the record, which becomes Inactive once the date has come.\nPeople -> Clearances lists them; the lists of offices and reasons are under its Settings.\n5. Then turn off the person\'s sign-in after the clearance is complete (ATLAS does not yet do it): an administrator, in Admin panel -> System -> Users & Access -> Edit on their row -> untick Account is active (can sign in) -> Save.\nEmployee: My HR record -> My clearance.\nHelp: HR guide -> "Clear a separating employee".',
    ('HRIS', 'PL-054'): 'Employee (People -> My development):\n1. My IDP -> pick the year -> Write my IDP: Competency to develop, Objective, Development activity, Target date per item (Add an item for more) -> Save draft -> Submit to HR.\n2. Once HR approves it: apply for a training and choose the IDP item it serves (an outside training can be described too).\nHR (People -> Learning & development -> IDPs): Review -> Approve, or a note and Return.\nThe rule: with Training needs an IDP item on (Learning & development -> Settings; on by default), an application must cite an item of the employee\'s approved IDP for the training\'s year. Completing the training marks the item Done.\nHelp: Employee guide -> "Write your IDP and apply for a training"; HR guide -> "Approve an IDP".',
    ('HRIS', 'PL-055'): 'HR (People -> Learning & development):\n1. Trainings -> Record a training: title, type (as on the PDS), conducted or sponsored by, mode, venue, dates, hours, slots, cost per participant; status Open -> Record.\n2. Applications: Approve (slots are checked), Return with a note, or Disapprove.\n3. On the training\'s page: mark each approved participant Attended or Did not attend; Complete with the hours (the training\'s by default) and the certificate. This writes a verified training record.\n4. Records and report: Verify the past trainings employees added; the hours per employee for the year; Export CSV.\nHelp: HR guide -> "Run a training and its applications", "Verify training records and see the hours report".',
    ('HRIS', 'PL-037'): 'Employee (People):\n1. Leave & requests -> File a request -> pick the Request (leave type) and the dates.\n2. The form shows the work days and how many days of that leave are left; a request for more days than are left is refused with "Not enough ... credits".\n3. Submit for approval.\nHR recording past leave (Leave & approvals -> Employee leave -> Record leave) must tick Allow going over the balance to go below zero.\nFix pending: only the year the leave starts is checked, and a holiday inside the dates is counted as a leave day; HR corrects such a request by hand meanwhile.\nHelp: Employee guide -> "File a leave request"; HR guide -> "Change one employee\'s leave".',
    ('HRIS', 'PL-067'): 'As PL-037: filing is refused when the days left are not enough, and the approver\'s Approve checks the balance again.\nMeanwhile, for leave that crosses New Year or includes a holiday: check the days charged before approving, and correct the balance in Leave & approvals -> Employee leave.\nHelp: HR guide -> "Change one employee\'s leave".',
    ('HRIS', 'PL-052'): 'HR (People):\n1. Appointing: Recruitment -> Job openings -> the opening -> Appoint -> Status of appointment is never filled in for you: pick it (Permanent, Temporary...).\n2. An existing employee: Employees -> the employee -> Edit -> Appointment status -> Save changes. Choosing a Plantilla item does not change it.',
    ('HRIS', 'PL-065'): 'Nothing to do: each save shows a short message and the form closes. Requests and decisions arrive on the bell (Notifications, top of the screen), which checks for new notices every minute; there is no email or SMS yet (PL-061).',
    ('HRIS', 'PL-041'): 'Nothing to do: requests are never approved automatically. After the reminder days the approvers get one reminder; after the escalation days the HR managers are told and the request shows Escalated in Leave & approvals -> Requests. Change the days: HR settings -> Attendance and requests.',
    ('UIS', 'PL-52'): "Registrar or the office (Academic):\n1. Students -> the student -> Overview -> Holds -> Put a hold -> Office, Reason -> Put the hold.\n2. While it is on, Release and Print of the TOR or certifications are refused unless you give a Reason for overriding the hold (kept in the audit and on the printout).\n3. Lift the hold when settled: Lift -> note -> Lift.\nAccountant (Finance): Student holds -> Put a hold / Lift.\nThe offices that put holds: Academic -> Settings -> Enrollment workflow -> Offices that put holds -> Save.\nStudent: a notice shows the hold and which office to see.\nGrades are not hidden: hiding grades is not offered until the Data Protection Officer answers (owner decision 2026-11-30).\nHelp: Registrar guide -> 'Put a hold on a student, or lift it'; Accountant guide -> 'Put a hold on a student, or lift it'.",
    ('UIS', 'PL-11'): 'Registrar (Academic):\n1. Fee schedules -> New schedule -> Term, Program, Year level (Start from: an empty schedule or a copy) -> Create.\n2. Add a line for each fee (Kind, Fee, Amount, Revenue item (Finance), FHE tick) -> Save lines -> Submit for approval -> Submit.\nAccountant (Finance):\n1. Revenue -> Fee schedules -> pick Waiting for approval -> open the schedule.\n2. Check each line -> Approve -> Approve (or Return -> What to fix -> Return).\nTo change an approved schedule: open it -> New version (approved again).\nNext term: open the schedule -> Copy to another term -> the term -> Copy (a draft to submit).\nRules: Fee schedules -> Rules tab.\nHelp: Registrar guide -> "Prepare a fee schedule and submit it"; Accountant guide -> "Approve a fee schedule".',
    ('UIS', 'PL-29'): 'Registrar (Academic):\n1. Students -> the student -> Fees tab -> Assess (status becomes Assessed).\n2. The student is Officially enrolled when paid in full or nothing is left to pay (setting: Fee schedules -> Rules).\n3. To enroll officially before payment: Officially enroll... -> reason.\nThe status shows on the record, the lists and the COR.\nMany at once: Assessments -> Assess all not yet assessed -> Assess them.\nThe student needs a Program (Students -> the student -> Profile) before Assess.\nHelp: Registrar guide -> "Assess a student".',
    ('UIS', 'PL-39'): "Registrar (Academic):\n1. Students -> the student -> Fees tab -> Free higher education: each rule shows Met, Not met or Not known.\n2. Confirm when the rules decide it; otherwise Decide... -> Eligible or Not eligible, Reason -> Save the decision; Disqualification... to mark a reason.\n3. Re-assess: the assessment shows 'Less: Free Higher Education (RA 10931)' and the net payable; it prints on the COR.\nRules: Fee schedules -> Rules (to confirm with the school; the rules set by law are to get a 'prescribed' level an administrator cannot change, owner decision 2026-11-30).\nHelp: Registrar guide -> \"Decide free higher education\".",
    ('UIS', 'PL-28'): "Registrar (Academic):\n1. Students -> the student -> Fees tab -> Scholarships and grants -> Add -> Kind, Sponsor and Reference no. (optional), It gives (an amount or a percentage), Amount or percentage, Fee lines it covers -> Add -> Re-assess.\n2. Scholarships -> Import UniFAST file -> the CSV file, what UniFAST validated (Free higher education or a grant kind) and, if needed, the values that mean validated -> Preview.\n3. The file's columns: pick any ATLAS did not find -> Preview again -> read the preview -> Import.\n4. Each student is marked validated, not validated or not found; UniFAST validation files -> Report lists them.\nHelp: Registrar guide -> \"Import UniFAST's validation file\".",
    ('UIS', 'PL-26'): 'Registrar (Academic): Reports -> Enrollment list -> FHE billing CSV (lecture and laboratory units and the amounts from each assessment). It lists the officially enrolled; tick Include assessed students only when UniFAST asks. Keep the file you send: the CSV is worked out again from the current assessments each time.',
    ('UIS', 'PL-38'): "Registrar (Academic): Students -> the student -> Fees tab -> Order of payment -> Make it (the number appears; it is in the cashier's queue).\nMake it waits for the FHE decision: until free higher education is decided (Fees tab -> Free higher education -> Confirm, or Decide...), the Order of payment button is greyed out ('Free higher education is not decided yet').\nCashier (Finance):\n1. Revenue -> Orders of payment -> To be paid.\n2. Receive payment on the row -> fund cluster (if several), Amount received, Date, Mode -> Issue O.R. (the O.R. opens to print).\n3. The student becomes officially enrolled per the rule.\nStudent: Academic -> My assessment shows the order of payment, payments and balance.\nPrinting is optional: My assessment prints it; Print on the Finance order of payment is being fixed (use the browser's print, Ctrl+P, meanwhile).\nHelp: Cashier guide -> 'Receive a payment on an order of payment'; Registrar guide -> 'Decide free higher education'.",
    ('UIS', 'PL-51'): "Registrar (Academic): Students -> the student -> Fees tab -> Order of payment -> Make it (the number appears; it is in the cashier's queue).\nMake it waits for the FHE decision: until free higher education is decided (Fees tab -> Free higher education -> Confirm, or Decide...), the Order of payment button is greyed out ('Free higher education is not decided yet').\nCashier (Finance):\n1. Revenue -> Orders of payment -> To be paid.\n2. Receive payment on the row -> fund cluster (if several), Amount received, Date, Mode -> Issue O.R. (the O.R. opens to print).\n3. The student becomes officially enrolled per the rule.\nStudent: Academic -> My assessment shows the order of payment, payments and balance.\nPrinting is optional: My assessment prints it; Print on the Finance order of payment is being fixed (use the browser's print, Ctrl+P, meanwhile).\nHelp: Cashier guide -> 'Receive a payment on an order of payment'; Registrar guide -> 'Decide free higher education'.",
    ('HRIS', 'PL-053'): "HR (People):\n1. HR dashboard -> Due in the next 30 days (or People -> Due dates).\n2. Filter by rule, campus, office or window (overdue, next 30/60/90/180 days, 12 months), or search.\n3. Mark done on a row -> Done on, note (for a step increment keep 'Record this date on the employee record as the date of last step increment' ticked) -> Mark done.\n4. Snooze -> 7 to 90 days, note -> Snooze (it comes back by itself).\n5. Show snoozed and done -> Reopen to undo.\n6. Export CSV or Print.\n7. Open 'dates are missing' to see who lacks an end date or birth date; fill them in Employees -> Edit -> Dates for due-date alerts.\n8. HR settings -> Alerts and due dates: lead days, period/age, statuses, who is told -> Save alert settings.\nEmployee (if HR turns it on for renewal or retirement): My HR record -> Coming up; the same alert arrives on the bell.\nHelp: HR guide -> due dates.",
    ('HRIS', 'PL-023'): 'Employee (People):\n1. My HR record -> Work experience -> Add an entry (or Add another entry).\n2. Dates (or tick Present), position, agency, Government service (Yes or No) and the rest; Add another accomplishment for each one -> Add.\n3. Reorder with the arrows; Edit or Remove.\n4. Work Experience Sheet -> untick entries to leave off -> Print.\nApplicant: People -> My work experience -> Add an entry -> Add -> Work Experience Sheet -> Print.\nHR:\n1. Employees -> the employee -> Work experience -> Verify (or Mark not verified).\n2. Long history: Import CSV -> Download the template -> fill it -> choose the file -> Import.\n3. Work Experience Sheet -> Print. For an applicant: the opening -> their name -> Work experience -> Verify.\nHelp: Employee guide -> work experience; HR guide; Applicant guide.',
    ('HRIS', 'PL-025'): 'HR (People):\n1. HR settings -> Appointment papers: signatories, agency, place; replace the built-in wording with your CSC forms -> Save appointment papers.\n2. Recruitment -> Job openings -> the opening -> Appoint on the Selected application (Appointment to come back to one already started).\n3. Check every field, pick the Status of appointment -> Save and continue.\n4. Issue papers -> tick the papers -> Issue; View and print -> Print for each.\n5. Confirm the appointment: pick the Account type -> Confirm the appointment -> confirm (close the opening if offered). Only Staff, HR and payroll are offered (Staff by default), so a faculty hire currently gets a Staff account: ask an administrator for the teacher account in Learn until this is fixed.\n6. When the person assumes: Date of assumption -> keep Issue the certificate now ticked -> Record the date of assumption.\n7. To correct an issued paper: Cancel and reissue -> reason and corrections -> Cancel and reissue.\nAppointed person: sign in with the same username and password -> My HR record -> Appointment papers -> the paper -> Print.\nHelp: HR guide -> appointments; Employee guide -> appointment papers.',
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
    ('HRIS', 'PL-036'): ('File it in People -> Leave & requests -> File a request: the leave is filed and decided in ATLAS. The paper Application for Leave (T-10) is only the copy to sign where the office still asks for one, not a second filing.\n'
                         'Employee (People):\n1. Leave & requests -> File a request -> Request (the leave type), From, To, Reason (attach the medical certificate if asked) -> Submit for approval.\n2. The bell says when HR decides; approved days appear in your attendance.\n'
                         'HR (People): Leave & approvals -> Requests -> Approve (or Reject) on the row.\n'
                         'The paper form: ' + form_flow('People', 'CBSUA-T-10') + '\nOwner decision 2026-11-30: ATLAS will print CSC Form 6 from the approved request (planned).'),
    ('HRIS', 'PL-044'): ('File it in People -> Leave & requests -> File a request: the remote day is filed and decided in ATLAS. The monitoring form (T-12, targets and accomplishments) goes to the supervisor on paper: a remote request takes no attachment yet.\n'
                         'Employee (People): Leave & requests -> File a request -> Request: Remote work (work from home), From, To, Reason -> Submit for approval.\n'
                         'The monitoring form: ' + form_flow('People', 'CBSUA-T-12')),
    ('FMIS', 'PL-34'): ('Today a void is recorded on the voucher; the cancelled-checks report is still to build.\nAccountant (Finance):\n1. Disbursement vouchers -> the DV -> Void payment -> Reason (spoiled, stale, cancelled or lost), Date -> Void payment.\n2. The payment entry is reversed and the voucher goes back to "to pay".'),
    ('FMIS', 'PL-35'): ('Accountant (Finance): record the void on the voucher: Disbursement vouchers -> the DV -> Void payment -> Reason (spoiled, stale, cancelled or lost), Date -> Void payment. The Request and Notice of Check Cancellation are offered there (Get the form).\n'
                        'The forms: ' + form_flow('Finance', 'CBSUA-T-22')),
    ('FMIS', 'PL-112'): form_flow('Finance', 'CBSUA-T-33'),
    ('HRIS', 'PL-026'): BRANDING_FLOW + '\nHR Manager (People): System -> Document circulation -> Show them (forms awaiting a file) -> Upload the file on the row of the form (e.g. T-06, the certificate) -> the form with CBSUA\'s letterhead -> Upload and publish. Appointment papers: HR settings -> Appointment papers -> Agency on the papers, Place, Form number to print -> Save appointment papers.',
    ('UIS', 'PL-16'): BRANDING_FLOW,
    # Configurable rows: the steps for onboarding (council review 2026-11-30; labels checked in public/js).
    ('HRIS', 'PL-038'): 'HR (People):\n1. Leave & approvals -> Leave types -> Add leave type (or Edit on a row).\n2. Code, Name, Annual credits (blank = no limit), Paid leave, Who gets it, Limited to (a gender), Medical certificate needed when longer than (days) -> Add or Save.\n3. To add Special Privilege Leave with the code SPL, first Edit Solo Parent Leave and give it another code (e.g. SOLO): codes are unique.\nNot possible yet: Forced Leave charged to Vacation Leave (a CSC leave preset is planned). The CSC Omnibus Rules ask for a medical certificate only beyond 5 days of sick leave: to confirm with HR.\nHelp: HR guide -> "Manage leave types".',
    ('HRIS', 'PL-062'): 'Administrator (Admin panel):\n1. Settings & branding -> Numbering -> Employee numbers: type the format with {YYYY} or {YY} (year), {MM} (month) and {N} (serial, e.g. {N4} for 4 digits); Next shows the number it would give.\n2. Save settings.\nNot possible yet: a campus part or the year hired (the year is the year the number is given). Send us a sample number first.',
    ('FMIS', 'PL-02'): 'Chief Accountant or administrator (Finance -> Control panel):\n1. Taxes & rules -> Withholding taxes on government money payments -> Add ATC (ATC, Kind, Payee, Nature, Rate %, Description) -> Save.\n2. Banks & fees -> Bank accounts -> Add bank account (Bank, Account no., Fund, Ledger account) -> Save.\n3. Funds & offices -> Fund clusters in use (tick), Responsibility centers (offices), Programs, activities and projects -> Save.\n4. Users -> New account, or Change on a row; Roles and what they may do lists each Finance role.\nAdministrator (Admin panel): System -> Roles & permissions -> tick or untick -> Save permissions.',
    ('FMIS', 'PL-11'): 'Chief Accountant or administrator (Finance -> Control panel -> Banks & fees):\n1. Fees collected on official receipts -> Add fee.\n2. Fee (name), Credit to (the revenue account), Default amount, Fund.\n3. Save. The fee is offered on Issue O.R. and in the fee schedules.',
    ('FMIS', 'PL-75'): 'Chief Accountant or administrator (Finance -> Control panel -> Funds & offices):\n1. Fund clusters in use: tick 06 Business Related Funds; untick 07 Trust Receipts.\n2. Save. A cluster already used by a document cannot be removed.',
    ('LMS', 'PL-08'): 'Administrator (Admin panel):\n1. System -> Roles & permissions: each account type in a column, each permission in a row, by system (Learn, Academic, People, Finance).\n2. Tick or untick -> Save permissions (Restore built-in undoes a change).\n3. One person only: System -> Users & Access -> Access on their row -> add or remove a permission.\nNot possible yet: account types of your own (e.g. Program chair, VPAA).',
    ('LMS', 'PL-09'): 'Administrator (Admin panel):\n1. Faculty accounts: Teachers (System -> Users & Access lists every account).\n2. What faculty may do: System -> Roles & permissions -> the Teacher column -> tick or untick -> Save permissions.\n3. One faculty member only: System -> Users & Access -> Access on their row.',
    ('UIS', 'PL-17'): "Registrar (Academic):\n1. Settings -> Rules and signatory -> Registrar's name (signature line) and Title.\n2. Save. The name prints on the TOR, the certifications and the COR.\nOne name serves every campus today.\nHelp: Registrar guide -> 'Change the academic settings'.",
    ('UIS', 'PL-20'): "Registrar (Academic): Settings -> Rules and signatory -> Registrar's name (signature line) and Title -> Save (as UIS PL-17).",
    ('UIS', 'PL-48'): 'Administrator (Admin panel):\n1. System -> Roles & permissions -> the Academic permission "Edit student records, credit subjects, post grade sheets, issue documents".\n2. Tick it for the account type that should edit student information (it also lets them post grade sheets and issue documents) -> Save permissions; or give it to one person: System -> Users & Access -> Access.\nThe staff member then edits: Academic -> Students -> the student -> Profile -> Save. Changes to the program, curriculum, year level, citizenship and earlier degree are kept under History; changes to names, birth date, sex, address and student type are not yet (a fix pending).',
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
        if upd: note = (note + ('' if note.endswith('.') else '.') + ' ' if note else '') + upd
        records.append(dict(forms='\n'.join(f'{f[0]} {f[1]}' for f in FORM_TEMPLATES if (tab, str(iid).strip()) in form_items(f)), howto=HOW_TO.get((tab, str(iid).strip()), ''), tab=tab, id=str(iid).strip(), module=module or '', user=user or '', cat=cat or '', desc=str(desc or '').strip(), prio=prio or '',
                            status=status, status_full=m['status'], where=m['where'], meet=m['meet'], effort=m['effort'], plan=p, note=note, area=m['area']))

# The offices the questions go to (owner decision 6, 2026-11-30), in the order of the packets.
OFFICES = [('Registrar', 'REG'), ('HR', 'HR'), ('Accounting', 'ACC'), ('Budget', 'BUD'), ('Cashier', 'CSH'), ('Supply / BAC', 'SUP'),
           ('UniFAST focal person', 'UNI'), ('DPO', 'DPO'), ('ICT', 'ICT'), ("President's office / Admin", 'ADM')]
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
ws['A2'] = 'Source: CBSUA punch list from the October 15, 2026 demos of the current vendor\'s systems (269 items). Coverage checked against the ATLAS code; updated 2026-12-16 (FMIS PL-12 budget by office and PL-13 FRA built; a check of every row against the code moved UIS PL-01, PL-06, PL-53 and HRIS PL-067 to Partly; Batch 1 built 2026-12-09: LMS PL-18, PL-20, UIS PL-53, FMIS PL-27, PL-52, PL-53; HRIS PL-056, PL-058 and PL-060 on 2026-12-02; PL-047, PL-054 and PL-055 on 2026-12-01; MERF 2026-11-30; version 0.8.0-alpha). Changes since the first version: sheet "Change log". Questions for each office: sheet "Questions for CBSUA".'
ws['A2'].font = SUB
ws.merge_cells('A2:H2'); ws['A2'].alignment = WRAP; ws.row_dimensions[2].height = 45
ws['A3'] = 'Has means ATLAS does it; it does not mean ready to go live. The first council\'s gates (storage, separation of duties, F1–F9) are still open.'
ws['A3'].font = Font(bold=True, color='C00000')
ws.merge_cells('A3:H3'); ws['A3'].alignment = WRAP; ws.row_dimensions[3].height = 30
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
r3 = r2 + len(legend) + 2
ws.cell(r3, 1, 'Questions for CBSUA, by office').font = Font(bold=True, size=12, color=MAROON)
for j, h in enumerate(['Office', 'Questions', 'Before pilot'], 1):
    c = ws.cell(r3 + 1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
for i, (office, _) in enumerate(OFFICES + [('All', '')], r3 + 2):
    ws.cell(i, 1, office).border = BORDER
    if office == 'All':
        vals = [f'=SUM(B{r3+2}:B{i-1})', f'=SUM(C{r3+2}:C{i-1})']
    else:
        vals = [f'=COUNTIFS(\'Questions for CBSUA\'!$A:$A,"{office}")', f'=COUNTIFS(\'Questions for CBSUA\'!$A:$A,"{office}",\'Questions for CBSUA\'!$D:$D,"Before pilot")']
    for j, v in enumerate(vals, 2):
        c = ws.cell(i, j, v); c.alignment = CENTER; c.border = BORDER
    if office == 'All':
        for j in range(1, 4): ws.cell(i, j).font = Font(bold=True)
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
        vals = [x['tab'], x['id'], module, x['user'], x['desc'], x['prio'], x['area'], x['status'], plain(x['where']), plain(x['meet']), x['effort'], plain(x['note']), x['plan'], plain(x['howto']), x['forms'], '', '']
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
        for j, v in enumerate([x['tab'], x['id'], x['desc'], x['plan'], plain(x['note'])], 1):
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
    ('F6', 'Finance', 'ADA Disbursement Journal (GAM App. 52) missing; the bank reconciliation (App. 80 for the MDS account, App. 81 for the AGDB account) has no printed statement with the bank-side items; liquidations post to the General Journal.', 'Add the ADA journal and the printed reconciliation statements; post liquidations to the Cash Disbursement Journal.'),
    ('F7', 'System', 'The settings change log keeps only 5,000 entries and cannot undo values over 20 kB; the settings import rolls back from a snapshot.', 'An uncapped, append-only change log and transactional imports with the storage move.'),
    ('F8', 'Academic', 'The public document check (/verify) shows the GWA.', 'For the DPO to decide; possibly show only that the document is genuine.'),
    ('F9', 'People', 'No Daily Time Record printout (CS Form 48), which COA requires.', 'A built-in CS Form 48 print from the DTR, like the PSIPOP (owner decision 1, 2026-11-30: prescribed forms ATLAS prints from its own records are built in, not deferred templates). Planned.'),
    ('F10', 'People', 'Payroll has no holiday list: a holiday is counted as an absence, and a leave request counts it as a leave day; a pay period split into two runs pays each part in full.', 'A holiday list shared by payroll and leave; pay each run only for its own days. Fix before the next live payroll.'),
    ('F11', 'People', 'No year-end tax adjustment and no BIR 2316; job order and contract of service pay is taxed as compensation.', 'The year-end adjustment and the BIR 2316; tax job order and contract of service pay as the contract and the BIR rules require.'),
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
# One packet per office (owner decision 6, 2026-11-30): each question says what the office is asked for (Send us,
# Confirm the default, Decide) and when it is needed (Before pilot, Later). Built from the questions raised while
# building and the matrix files' question sections (which stay in the md files for developers), with the duplicates
# merged, the stale ones dropped and the missing ones added by the council review. Answers are filled in by hand.
SEND, CONF, DEC = 'Send us', 'Confirm the default', 'Decide'
PRE, LATER = 'Before pilot', 'Later'
BUILD_QUESTIONS = [
    # (office, kind, when, items, question)
    # ----- Registrar -----
    ('Registrar', SEND, PRE, 'UIS PL-11', 'The current fee schedule per program and year level (tuition per unit, laboratory fees per unit or per subject, miscellaneous and other school fees), with the revenue account and fund of each fee (with the Accounting office).'),
    ('Registrar', SEND, PRE, 'UIS PL-01, PL-35; Cross-System PL-01', "The fields of the student master file you keep today, with a sample export, to check ATLAS's student profile before the import; and the old records to bring in (format and school years covered)."),
    ('Registrar', SEND, PRE, 'UIS PL-55', 'Every approved curriculum, per program and series.'),
    ('Registrar', SEND, PRE, 'UIS PL-59', 'The code of each campus for student numbers (for example SID, PIL, CAL, PHS). Does the serial restart each year per campus? Are existing student numbers kept as they are?'),
    ('Registrar', SEND, LATER, 'UIS PL-02, 15, 16, 18, 21, 24, 53, 60', 'A sample of each TOR in use (regular, transferee, graduate school, shiftee, old record, undergraduate who did not finish), with the header lines per campus (address, email, phone), which logos go where, watermark or none, the "Doc. stamp paid" line, and the wording of graduation remarks and of remarks for deficiencies.'),
    ('Registrar', SEND, LATER, 'UIS PL-31, 32, 34, 42, 56', 'Samples of the certifications: GWA (per term or cumulative?), honorable dismissal, transfer credential, Certificate of Grades and of Enrollment for a chosen term, and the other certifications each campus issues, with their signatories and fees.'),
    ('Registrar', SEND, LATER, 'UIS PL-25, PL-40', 'The masterlist columns you need, what FTE and REV mean and how each is computed, and the version of the CHED enrollment list in use.'),
    ('Registrar', SEND, LATER, 'LMS PL-16, PL-18', 'From the faculty: the rubric formats teachers use, and the question files they would import (Word, Excel or Aiken).'),
    ('Registrar', CONF, PRE, 'Student registration', 'Create Student Account asks for program, student type and year, sex, birth date and citizenship (required) and LRN, home address and first degree (optional). Is that right? Should the LRN be required for new students from senior high school? Should the middle name be required, and is a suffix field (Jr., III) needed for the TOR? Titles are Mr., Ms. and Mrs.: add Dr., Engr., Atty. or a neutral option? Mobile numbers are Philippine mobiles only: also landlines or foreign numbers?'),
    ('Registrar', CONF, PRE, 'UIS PL-29', 'Grades post only for officially enrolled students. May the grades of a student who is not officially enrolled be posted with a reason (a promissory note, for example), or never?'),
    ('Registrar', CONF, PRE, 'UIS PL-39', 'A student whose free higher education is not decided yet is assessed, but gets no order of payment until it is decided. Is that right?'),
    ('Registrar', CONF, PRE, 'Learn seat requests', "Students may ask for seats only in subjects of their program or curriculum. May students without a program ask for general-education subjects?"),
    ('Registrar', CONF, PRE, 'UIS PL-17, PL-20', "One registrar's name and title prints on every campus's documents. Does each campus have its own registrar who signs its documents?"),
    ('Registrar', CONF, LATER, 'Student registration', 'Should registrars get a notice for each new registration? Today they see the count of applicants only.'),
    ('Registrar', DEC, PRE, 'UIS PL-52', 'Holds: which offices may put and lift holds (Registrar, Accounting, Library, Clearance, others)? Should a hold block every certification or only the TOR? (Whether a hold may ever hide grades is for the Data Protection Officer.)'),
    ('Registrar', DEC, PRE, 'UIS PL-09, PL-10', 'Grade changes after the lock: the approval levels in order (department head, VPAA, others), who stands at each level per campus, and the grade cut-off dates per term.'),
    ('Registrar', DEC, LATER, 'UIS PL-14, PL-23', 'The remarks list: each code with its meaning and effect (AC, OD, UD, NA, NG, NRG; are NPE and S retired?). For each: does it pass, earn units, count in the GWA? Do old records keep retired codes?'),
    ('Registrar', DEC, LATER, 'LMS PL-10, 13, 19', 'The grade formula: grading periods and their weights, the transmutation table (base 50 or 60?), rounding, and whether these differ by college. May teachers set their own activity types and weights, and within what limits?'),
    ('Registrar', DEC, LATER, 'UIS PL-33, PL-44', 'Form 137 for the laboratory high school: a sample, and a decision: does ATLAS keep the laboratory high school\'s records (DepEd grading, quarters), or only print Form 137 from records kept elsewhere?'),
    ('Registrar', DEC, LATER, 'LMS PL-14', "Which exams need integrity controls, and on which devices (school laboratories or students' own phones)?"),
    ('Registrar', DEC, LATER, 'UIS PL-35, 47, 55; LMS PL-05', 'What was meant by "old records" (UIS PL-35), "the status should not be editable" (UIS PL-47), "complete, not data by curriculum" (UIS PL-55), and the pass marks in LMS PL-05 (per quiz or per course)?'),
    # ----- HR -----
    ('HR', CONF, PRE, 'HRIS PL-040', 'MERF: how far back may a MERF be filed (now: the current and previous pay period)? Four entries a day as on CS Form 48 (lunch out and in), or one time in and out? Should a lunch longer than scheduled count as late (as built) or undertime?'),
    ('HR', DEC, PRE, 'HRIS PL-040, PL-042', 'Who approves a MERF: HR only (as built, like leave), or the head of office first? Must the signed paper MERF still be kept with the one approved in ATLAS?'),
    ('HR', CONF, LATER, 'HRIS PL-041', 'Reminders after 3 days and escalation to HR after 5 (never automatic approval): are these right, and are they calendar or working days?'),
    ('HR', SEND, PRE, 'HRIS PL-014, PL-045', 'The PSIPOP sample (current DBM format) and the current plantilla item list with the fund source of each item; the values the Area code, Area type and Level columns take.'),
    ('HR', SEND, PRE, 'HRIS PL-025', 'The revisions of the appointment form (CS Form 33-A or 33-B, to confirm), the oath of office and the certificate of assumption you use, with filled samples, the exact Filipino oath wording, and whether form numbers are printed.'),
    ('HR', SEND, PRE, 'HRIS PL-018, 021, 066', "The merit selection plan and the selection board's rating sheets: the criteria and weights for faculty and for non-teaching positions (and faculty ranking under NBC 461, if separate); the combining rule (average, without highest and lowest, consensus; per criterion or of each assessor's total); how adjectival ratings convert to points; which IPCR period counts; what external applicants get."),
    ('HR', SEND, PRE, 'HRIS PL-017, 023, 030, 031', 'Which PDS revision do you use now? CSC MC No. 05, s. 2026 adopts a revised PDS (CS Form 212), per agency memoranda. Please send a filled PDS of that revision and a Work Experience Sheet, and say how salary grade and step are written there.'),
    ('HR', SEND, PRE, 'HRIS PL-022', 'The document checklists for faculty and for non-teaching posts. Do they differ per position?'),
    ('HR', SEND, PRE, 'HRIS PL-027', 'The CSC publication format you use (CS Form 9, request for publication) and the minimum posting period you follow.'),
    ('HR', SEND, PRE, 'HRIS PL-039', "The leave cards: each employee's Vacation and Sick Leave balances, to bring into ATLAS as opening balances."),
    ('HR', SEND, PRE, 'HRIS PL-062', 'A sample employee ID number and how it is built (campus, year hired, serial).'),
    ('HR', SEND, LATER, 'HRIS PL-024, 026, 050, 051', 'The updated letterhead, the certificate of employment and service record samples, and the payslip sample with its signatories and footnote wording.'),
    ('HR', SEND, LATER, 'HRIS PL-009', 'The agency upload formats you file (GSIS, PhilHealth, Pag-IBIG, BIR alphalist), with a recent file of each.'),
    ('HR', SEND, LATER, 'HRIS PL-013, 048, 049', 'Samples of the personnel complement, the personnel profile and the new and separated employees reports, and the charts management wants.'),
    ('HR', SEND, LATER, 'HRIS PL-040 to 044, PL-063', 'The MERF form and policy, and the flexible work arrangement policy (allowed patterns, limits per week) with the work-from-home accomplishment form.'),
    ('HR', SEND, LATER, 'HRIS PL-046, PL-047', 'The tardiness conversion table in use, and the written policy on proportional deductions for faculty. ATLAS now charges a missed class by its minutes at the daily rate / 480: confirm that basis, whether consultation hours count as official time, whether PERA is reduced for partly missed days, whether leave without pay on a class day is a whole day, and how daily-rated or job-order faculty are paid for a missed class (per hour of load?).'),
    ('HR', SEND, LATER, 'HRIS PL-054 to 056, PL-058', 'The IDP form, the SPMS/IPCR forms and rating thresholds, the L&D policy and the rewards (PRAISE) policy. For the new Learning & development screens: who approves a training application (HR alone now; the head of office first?), whether trainings are per campus or school-wide, and whether a training may be approved without an IDP item.'),
    ('HR', SEND, LATER, 'HRIS PL-060', 'The clearance form (CS Form 7 for employees), the offices that sign it, and the reasons for separation. ATLAS now offers by default: the immediate supervisor or head of office, Accounting, Cashier, Supply and property, Library, Records, ICT and HR. Should the offices sign in ATLAS themselves rather than HR recording their signatures?'),
    ('HR', SEND, LATER, 'HRIS PL-056, PL-058', 'For the new Performance (IPCR) and Rewards screens: are IPCR rating periods semestral (January-June, July-December) or yearly? Which rating calls for a development need in the IDP (ATLAS: below Satisfactory)? Should the rating feed PEI eligibility? The kinds of award under the PRAISE policy, and the loyalty award rule (10 years, then every 5?).'),
    ('HR', CONF, PRE, 'HRIS PL-015', 'Do the five default recruitment stages (Application received, Initial screening, Assessment, Deliberation, Final decision) match the merit selection plan? Are others needed (background check, posting of results, pre-employment requirements)? Do faculty and non-teaching posts follow different stages? Keep the "Not qualified" outcome and its wording? Notes to applicants are signed "HR office": the right name? Should an applicant see the reason when moved back a stage?'),
    ('HR', CONF, PRE, 'HRIS PL-016, PL-028', 'Applicant sign-up: only the mobile number is asked by default, the rest hidden. Which fields should be asked, and which required? Is 18 the right minimum age? Sex as Male / Female (as on the PDS), or also "prefer not to say" when optional? Should "preferred campus" also allow an office or college?'),
    ('HR', CONF, PRE, 'HRIS PL-003, PL-004', 'Applicant accounts last 365 days and are removed 30 days after closing (selected applicants are kept): right under your records retention schedule? Students and parents cannot apply for job openings today (only outsiders and employees): should they?'),
    ('HR', CONF, PRE, 'HRIS PL-006, 007, 022', "Applicant files: 2 MB per file, with Word and Excel accepted; leave certificates up to 5 MB. Right? Should 'required documents before applying' be on by default for some openings?"),
    ('HR', CONF, PRE, 'HRIS PL-034, 052, 053', 'Your appointment statuses, with the probation length and renewal period of each. Is the probation evaluation due 6 months from the assumption or from the effective date? Is there also a 3-month evaluation?'),
    ('HR', CONF, PRE, 'HRIS PL-053', 'Due dates: step increments every 3 years from the last step or the last appointment (do promotions and transfers restart it; do leave without pay or an unsatisfactory rating move it)? Renewal reminders 60, 30 and 7 days before, for which statuses? Optional retirement at 60 with 15 years of service? Is 180 days enough for the GSIS papers? Who is told: heads of office, the employees? Track job orders\' and contracts of service\'s end dates too?'),
    ('HR', CONF, PRE, 'HRIS PL-014', 'The PSIPOP signature captions and signatories (now: Prepared by the HR officer, Certified correct by the Budget Officer, Approved by the head of agency). Should vacant rows say "VACANT"?'),
    ('HR', CONF, LATER, 'HRIS PL-020', 'A 12-month pool of applicants: right? Should HR add people to the pool only after an outcome?'),
    ('HR', CONF, LATER, 'HRIS PL-021', 'How many assessors sit on a selection board, and who chairs it? The exact caption, name and title on the comparative list. Should assessors see the combined result after submitting, and may they change a submitted rating?'),
    ('HR', CONF, LATER, 'HRIS PL-023', "Does the Work Experience Sheet list the same fields as your copy? Should an applicant's work experience lock on any decision, or only once Selected (as now)?"),
    ('HR', DEC, PRE, 'HRIS PL-025, PL-057; LMS PL-01', 'When an outside applicant becomes an employee: which account type should a faculty hire get (Teacher, so they can teach in Learn)? Which record fields does HR fill at once (TIN, GSIS, PhilHealth, Pag-IBIG)? Does pay start at the date of assumption or the effective date, and can the assumption come before the date signed?'),
    ('HR', DEC, PRE, 'HRIS PL-025', "Is the list of natures of appointment right (original, promotion, transfer, reemployment, reappointment, reclassification, demotion)? Your standard 'vice' reasons? Who signs each paper (appointing authority, HRMO, HRMPSB chairperson, head of office), and who administers the oath?"),
    ('HR', DEC, PRE, 'HRIS PL-038, PL-039', 'Leave policy: do credits accrue monthly (1.25 days) or at the start of the year? When do new hires start earning? The Forced Leave rule; the Wellness Leave (CSC MC No. 01, s. 2026: 5 days a year, not cumulative, forfeited at year end, per agency memoranda) and how CBSUA applies it to faculty and to COS/JO workers; the vacation service credits for faculty; the medical certificate for sick leave beyond 5 days (CSC Omnibus Rules on Leave; ATLAS asks after 3 days by default).'),
    ('HR', DEC, PRE, 'HRIS PL-042', 'Who recommends leave for each office (the supervisor or the head of office), before HR or the approving officer decides?'),
    ('HR', DEC, PRE, 'HRIS PL-014', 'The date of original appointment: government-wide or at the school? Should the record carry the date of last promotion and the civil service eligibility (they print blank on the PSIPOP now)?'),
    ('HR', DEC, PRE, 'CS Form 48 (T-71)', 'The Daily Time Record (CS Form 48): who certifies it (the head of office?) and when it is due each month. ATLAS will print it from its records.'),
    ('HR', DEC, LATER, 'HRIS PL-018, PL-021', 'Who records the choice of the selected applicant: the appointing authority or HR? Does the process publish the comparative assessment results to applicants (today applicants never see scores)?'),
    ('HR', DEC, LATER, 'HRIS PL-005', 'The list of separation reasons you use (resignation, retirement, end of contract, transfer, dismissal, death, others).'),
    # ----- Accounting -----
    ('Accounting', SEND, PRE, 'FMIS PL-18, 42, 57', "Which GAM fund cluster and campus each of CBSUA's funds 101, 161, 163 and 164 belongs to, the bank account each is paid from, and the modes of payment each uses."),
    ('Accounting', SEND, PRE, 'FMIS PL-38, 40, 63, 64', 'The exact format of each number series, and whether each resets yearly or monthly.'),
    ('Accounting', SEND, LATER, 'FMIS PL-94, PL-95', 'Your current Statement of Financial Position, Statement of Financial Performance, Statement of Changes in Net Assets/Equity, Trial Balance and Notes. Are statements per fund, consolidated, or both, and compared with the prior year?'),
    ('Accounting', SEND, LATER, 'FMIS PL-105', 'The "Alphalist of Taxes Withheld" sample. Must it include compensation tax from payroll? Is a BIR file format expected?'),
    ('Accounting', SEND, LATER, 'FMIS PL-117', 'The documentary requirements per transaction type that the Chief Accountant checks at Box C.'),
    ('Accounting', CONF, PRE, 'UIS PL-38', 'Which revenue items are used for document fees (transcript, certifications)?'),
    ('Accounting', CONF, LATER, 'FMIS PL-96, PL-120', 'Has COA agreed to one summary JEV per day? Confirm that liquidations of special disbursing officers\' and payroll advances (Report of Cash Disbursements) go to the Cash Disbursement Journal, and travel liquidations (Liquidation Report) stay in the General Journal.'),
    ('Accounting', DEC, PRE, 'FMIS PL-103', 'With the COA auditor: are student fees recorded at assessment (accrual) or on collection? Is the UniFAST billing recorded as Due from NGAs, or as income when received?'),
    ('Accounting', DEC, PRE, 'UIS PL-38, PL-51; FMIS PL-118', 'Who is designated in writing to issue orders of payment (GAM Appendix 28)? ATLAS lets the registrar issue them from the assessment.'),
    ('Accounting', DEC, PRE, 'FMIS PL-103, PL-118', 'Online payments (for example Link.BizPortal): are they receipted by electronic O.R., and credited straight to Cash in Bank?'),
    ('Accounting', DEC, PRE, 'UIS PL-29', 'Is a student officially enrolled only when paid in full, or after a down payment (what percentage)?'),
    ('Accounting', DEC, LATER, 'FMIS PL-47 to 51', 'The ACIC: which fields (ACIC No., allocation no., object code, signature lines) may be dropped, confirmed in writing by the Accounting Office, the COA auditor and the bank? Is the ACIC limited to the government servicing bank\'s accounts?'),
    ('Accounting', DEC, LATER, 'UIS PL-24', 'Is the "Doc. stamp paid" line on the TOR proof of documentary stamp tax paid?'),
    # ----- Budget -----
    ('Budget', SEND, LATER, 'FMIS PL-13, PL-14', 'A sample Fund/Resource Allocation (FRA), and the DBM templates you submit (FAR No. 1-A, 2 and 2-A).'),
    ('Budget', SEND, LATER, 'FMIS PL-12, PL-19', 'The list of divisions and units, which level the ORS/BURS should carry, and whether budgets are allocated per division or per unit.'),
    ('Budget', CONF, PRE, 'HRIS PL-014', 'Should the Budget Officer read the plantilla register? Print the PSIPOP per fund cluster or per campus, grouped by office or by program/activity/project? Do internally generated fund (fund 05) items go on the PSIPOP or on a separate list?'),
    ('Budget', DEC, LATER, 'FMIS PL-15; HRIS PL-045', "Should the payroll ORS be split by program/activity/project and by each plantilla item's fund? Today one payroll ORS takes one fund."),
    # ----- Cashier -----
    ('Cashier', SEND, LATER, 'FMIS PL-34 to 54', 'Samples of your reports: cancelled checks, Report of Checks Issued, Report of ADA Issued, RAAF for checks, unreleased checks and the Report of Disbursement.'),
    ('Cashier', CONF, LATER, 'UIS PL-38, PL-51', 'The order of payment is on screen with a Print button. Does it ever need to be printed?'),
    ('Cashier', DEC, PRE, 'UIS PL-38', 'Should payments made outside ATLAS (a typed O.R. number on a document request) ever be allowed? It is off by default: the cashier receives every payment from the order of payment.'),
    ('Cashier', DEC, LATER, 'FMIS PL-33, 35, 43', 'Check statuses: what does each mean, who moves a check from one to the next, and does "Preparation" for an ADA mean that nothing after it is tracked?'),
    ('Cashier', DEC, LATER, 'FMIS PL-37, 41, 46', '"Immediate head of office" on the reports (shown as "Noted by", next to the certifying officer the form names): the head of the preparer\'s office, the Cashier\'s Office or the requesting office?'),
    # ----- Supply / BAC -----
    ('Supply / BAC', SEND, LATER, 'FMIS PL-04, 22 to 28, PL-119', 'The PPMP and APP templates in use, how versions are approved, and where the common-use supplies price list comes from. (A PR over the PPMP will be blocked; the way out is an approved PPMP or APP amendment.) (To be ready for the FY 2028 indicative PPMP, early 2027.)'),
    ('Supply / BAC', DEC, PRE, 'FMIS PL-27', 'What was meant by "a PR can be created without an APP"? ATLAS now requires every PR to cite its APP line (RA 12009), e.g. \'APP 2027, item 14\': until procurement planning is in ATLAS, which APP reference should be typed on a PR?'),
    ('Supply / BAC', SEND, LATER, 'FMIS PL-05, 30, 114', 'The stages per mode of procurement (under RA 12009 and its IRR), what "supplier name blank" on the PO means, who sits on the Inspection Committee, and who signs which part of the IAR.'),
    ('Supply / BAC', SEND, LATER, 'FMIS PL-109 to 112', 'The versions of the IIRUSP, RegSPI, RSPI and the property return slip you use.'),
    # ----- UniFAST focal person -----
    ('UniFAST focal person', SEND, PRE, 'UIS PL-28', "A sample UniFAST validation file. Does it carry an amount column, and under which header?"),
    ('UniFAST focal person', SEND, PRE, 'UIS PL-26', 'The current Form 2 billing template with the list of grantees, and how a billing is numbered per term and campus.'),
    ('UniFAST focal person', CONF, PRE, 'UIS PL-28', 'Which grants reduce the fees on the assessment, and which are paid to the student as cash (TES often is)?'),
    ('UniFAST focal person', DEC, PRE, 'UIS PL-39', 'Which miscellaneous and other school fees does free higher education cover? The law fixes the residency at the program length plus one year: do summers count, and what is UniFAST\'s practice? Which disqualifications apply, and how are citizenship and an earlier degree checked?'),
    # ----- DPO (and the legal office) -----
    ('DPO', DEC, PRE, 'UIS PL-52', "May a hold ever hide a student's own grades? It is not offered, and stays off, until you answer in writing (the right of access under RA 10173)."),
    ('DPO', DEC, PRE, 'UIS PL-52', 'With the legal office: may an Accounting hold for unpaid fees block the release of a TOR? (RA 11984 keeps the school\'s power to withhold records and credentials; does CBSUA\'s policy allow it for the TOR?)'),
    ('DPO', DEC, PRE, 'UIS PL-25 to 27, 36, 46', 'Exports of personal data (masterlists, the CHED list, the FHE billing): which columns may be exported, should a purpose be asked each time, and every export logged? Which fields are masked by default?'),
    ('DPO', DEC, PRE, 'Public document check', "The public check of a printed document shows the student's name and GWA. Should it show only that the document is genuine?"),
    ('DPO', DEC, PRE, 'Student profile', 'Religion is collected on the student profile (sensitive personal information). May it be dropped?'),
    ('DPO', DEC, PRE, 'HRIS PL-003, PL-020', "The signed records retention matrix. Applicants' data is removed 30 days after the account closes (0 keeps it for ever), and the removal log keeps the person's name: are these right?"),
    ('DPO', DEC, PRE, 'HRIS PL-020', "The pool of applicants: is the opt-in wording and its privacy note enough as consent? May a pool member's best rating be kept, and the applicant account stay open for the pool period? After removal, anonymous scores are kept (so rankings stay true) and comments removed: right?"),
    ('DPO', DEC, PRE, 'Student registration', 'With the legal office: will the university give a link or text for the Terms of Use and the Privacy Policy? Is the built-in privacy notice acceptable until then?'),
    ('DPO', DEC, LATER, 'HRIS PL-022', "How long are an internal applicant's files kept for a decided application not in the pool (now: until HR removes them)? Is an appeal period a reason to keep them longer? Are audited downloads by assessors enough, or should viewing replace downloading?"),
    ('DPO', CONF, LATER, 'HRIS PL-019', 'Printed applicant profiles carry a "confidential" footer. Is that enough?'),
    ('DPO', DEC, LATER, 'HRIS PL-017, PL-035; LMS PL-14; UIS PL-22', 'Also for the decisions pack: should ATLAS ever hold SALNs; a privacy impact assessment for the PDS; the exam page-leave logs shown to teachers; ID photos on TORs.'),
    ('DPO', DEC, LATER, 'LMS PL-15', 'A data-sharing agreement for sending sections, teachers and students to FTEES.'),
    # ----- ICT -----
    ('ICT', SEND, LATER, 'LMS PL-06', 'A sample export from the old LMS (VLP). Is it Moodle-based, and which version? Which content must move: lessons, files, quizzes, past grades?'),
    ('ICT', DEC, PRE, 'LMS PL-01', 'Is ATLAS People to be the source of faculty records, or another HRIS? Which identifier links a faculty member across systems?'),
    ('ICT', DEC, LATER, 'LMS PL-15', 'FTEES: what it is, who runs it, and how it takes data (API, file or by hand); which data it needs (faculty, sections, students per section) and when.'),
    # ----- President's office / Admin -----
    ("President's office / Admin", DEC, PRE, 'All', 'Name one focal person per office (Registrar, HR, Accounting, Budget, Cashier, Supply/BAC, UniFAST, DPO, ICT, a faculty group) for the walkthroughs and the sign-off of each configured form.'),
    ("President's office / Admin", SEND, PRE, 'UIS PL-16, 37, 49', 'The official files: the university seal (SVG, or PNG of 1,000 px or more, transparent), the Bagong Pilipinas logo, the ISO certification mark with its usage rules, campus and college logos, and a current letterhead sample.'),
    ("President's office / Admin", DEC, PRE, 'Declined & decisions sheet', "Accept the 7 requests declined or redesigned, each with the alternative on the 'Declined & decisions' sheet: roles managed in one place (LMS PL-09); no lockdown browser (LMS PL-14); accounts deactivated, not deleted (FMIS PL-65); posted entries never deleted (FMIS PL-79); 'Copy as a new draft' instead of reopening (FMIS PL-71, PL-78); the administrator outside the grade route (UIS PL-10)."),
    ("President's office / Admin", DEC, LATER, 'FMIS PL-09', 'The approval routes for the PR, the PO and the DV: the approvers in order, and any amount above which another approval is needed.'),
    ("President's office / Admin", DEC, PRE, 'Document circulation', "Who keeps each office's forms (default: the registrar for Academic and Learn, the HR Manager for People, the Chief Accountant for Finance; should supply or budget officers also keep Finance's)? Should a new version of a form be approved (for example by the records or QMS office) before users see it? ATLAS publishes on upload today."),
]
# One "send us your forms" line per office, from the forms sheet.
def office_of_form(office):
    o = office.lower()
    return [n for n, keys in (('Registrar', ('registrar', 'dean')), ('HR', ('hr office',)), ('Accounting', ('accounting',)), ('Budget', ('budget',)),
                              ('Cashier', ('cashier',)), ('Supply / BAC', ('supply', 'bac'))) if any(k in o for k in keys)]
for name, _ in OFFICES:
    tags = [f[0].replace('CBSUA-', '') for f in FORM_TEMPLATES if name in office_of_form(f[7])]
    if tags:
        BUILD_QUESTIONS.append((name, SEND, PRE, 'CBSUA form templates', f"Each form the 'CBSUA form templates' sheet lists for your office ({', '.join(tags)}): the blank form (Word, Excel or PDF) and one filled sample, with its form code and revision; say which may be downloaded by the public."))
KIND_ORDER, WHEN_ORDER = [SEND, CONF, DEC], [PRE, LATER]
office_rank = {n: k for k, (n, _) in enumerate(OFFICES)}
assert all(q[0] in office_rank and q[1] in KIND_ORDER and q[2] in WHEN_ORDER for q in BUILD_QUESTIONS)
QUESTIONS = sorted(BUILD_QUESTIONS, key=lambda q: (office_rank[q[0]], KIND_ORDER.index(q[1]), WHEN_ORDER.index(q[2])))
ws = wb.create_sheet('Questions for CBSUA')
hdr = [('Office', 22), ('#', 8), ('Ask for', 18), ('When', 13), ('Item', 24), ('Question / sample needed', 90), ('CBSUA answer', 40), ('Date answered', 14)]
for j, (h, w) in enumerate(hdr, 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
KIND_FILL = {SEND: 'FCE4D6', CONF: 'E2EFDA', DEC: 'BDD7EE'}
per_office = {}
for i, (office, kind, when, item, txt) in enumerate(QUESTIONS, 2):
    per_office[office] = per_office.get(office, 0) + 1
    code = dict(OFFICES)[office]
    for j, v in enumerate([office, f'{code}-{per_office[office]:02d}', kind, when, item, plain(txt), '', ''], 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
    ws.cell(i, 1).font = Font(bold=True)
    ws.cell(i, 3).fill = PatternFill('solid', fgColor=KIND_FILL[kind])
    if when == PRE: ws.cell(i, 4).font = Font(bold=True, color='C00000')
ws.freeze_panes = 'C2'
ws.auto_filter.ref = f'A1:H{len(QUESTIONS) + 1}'

# ---------- Open decisions for LTDC: internal, written to a separate file (<out>-INTERNAL-LTDC.xlsx) ----------
DECIDED = 'Decided: council suggestion accepted'
OWNER_DECISIONS = [
    # (area, decision for LTDC, decision, date)
    ('Safeguards', 'Build the safeguards before any real CBSUA data: node:sqlite storage with cross-module transactions; audit logs never trimmed; administrators without transactional powers, a second person to finalise payroll, grades approved and posted by different people; a prescribed settings level for rules set by law; the first council\'s F1-F9.', 'Deferred by the owner ("not yet; keep note for later")', '2026-11-30'),
    ('Council 2026-11-29', '1. Prescribed forms ATLAS prints from its own records (CS Form 48 DTR, CSC Form 6 from a leave request, NOSI/NOSA): built in as record prints, like the PSIPOP, not the deferred document templates? Planned, not built now.', DECIDED, '2026-11-30'),
    ('Council 2026-11-29', '2. UIS PL-52: lock grade hiding off and hide its setting until the DPO answers? Status: Has (document holds, the redesigned alternative); grade hiding declined pending the DPO; removed from DECLINED.', DECIDED + ' (built: the server refuses it, the screens no longer show it)', '2026-11-30'),
    ('Council 2026-11-29', '3. FMIS PL-27 Missing: a PR must cite an APP line (RA 12009); until planning exists, a typed APP reference is required; once on, it cannot be switched off. Planned, not built now. Built 2026-12-09 (Batch 1): PL-27 Has; no switch to turn it off.', DECIDED, '2026-11-30'),
    ('Council 2026-11-29', '4. HRIS PL-025: stays Has (papers), with the open hiring defects written into the row, until the hiring fixes land.', DECIDED, '2026-11-30'),
    ('Council 2026-11-29', '5. A "prescribed" level for settings set by law, starting with the FHE rules (residency, citizenship, first degree): decided, built in a later step (the gates).', DECIDED, '2026-11-30'),
    ('Council 2026-11-29', '6. The client workbook: questions as one packet per office (Send us / Confirm the default / Decide; Before pilot / Later); plain wording with no code paths in client columns; this LTDC sheet as a separate internal file.', DECIDED + ' (applied in this build)', '2026-11-30'),
    ('Council 2026-11-29', '7. HRIS PL-040 (MERF): count the paper MERF route (the form in Document circulation, HR corrects the DTR) and make the row Partly, or keep it Missing?', 'Superseded: the owner had the MERF built (PL-040 Has)', '2026-11-30'),
    ('Council 2026-12-09', 'The four status changes of the council check applied (Missing 47 to 43).', DECIDED, '2026-12-09'),
    ('Council 2026-12-09', 'Batch 0, then Batch 1, approved and built (Missing 37).', DECIDED, '2026-12-09'),
    ('Council 2026-12-09', 'Ten new questions for CBSUA saved for later, not sent.', DECIDED, '2026-12-09'),
    ('Council 2026-12-12', 'FMIS PL-119: a PR that goes over the office\'s PPMP balance is blocked, with no warn or off setting (the way out is an approved PPMP or APP amendment). Decided, not built: PPMP planning (PL-28) comes first.', DECIDED, '2026-12-12'),
    ('Council 2026-12-12', 'FMIS PL-37, 41, 46: the immediate head of office is a "Noted by" slot only, never in place of the certifying officer the form names; the name is frozen at signing. Decided, not built.', DECIDED, '2026-12-12'),
    ('ATLAS today', 'Fix the problems found in ATLAS (council F1-F9): legal pay rates editable by admins; flexi time never charged undertime; grace period; SPL leave clash, Forced/Wellness leave, monthly accrual; Finance reprints show today\'s signatories; two numbering engines; ADA journal and App. 80 missing; DTR printout (now a built-in record print: decision 1); public check shows the GWA.', '', ''),
    ('ATLAS today', "The council's order of work after this documentation step: the gates before any real data (storage on node:sqlite with one transaction across modules, audit logs never trimmed, administrators without transactional powers, a second person to finalise payroll, the prescribed settings level); then the hiring pipeline with offices and identity; collections hardening; the CSC leave preset and ledger with CS Form 48 and Form 6; the shared reports kit and numbering engine; the cashier's register pack; procurement planning in four steps.", '', ''),
    ('CBSUA', 'Send CBSUA the client workbook (questions packet per office, samples and decisions)?', '', ''),
    ('CBSUA', 'Accept the council\'s order of work: AWS move, then the storage move to node:sqlite, then the configuration features (number series, lookup lists, routes, grading, imports, reports)? Document templates dropped for now (owner decision 2026-11-29: forms through Document circulation).', '', ''),
    ('CBSUA', 'Agree to the 8 requests declined or redesigned, each offered with an alternative: LMS PL-09 (roles in one place), LMS PL-14 (no lockdown browser), HRIS PL-041 (no MERF auto-approval), FMIS PL-65 (deactivate, not delete), PL-79 (never delete posted entries), PL-71 and PL-78 (copy as a new draft), UIS PL-10 (the administrator outside the grade route). UIS PL-52 and LMS PL-07 are no longer on the list: both are Has.', '', ''),
    ('AWS move', 'D9: who owns the new AWS account (council recommends the university, with LTDC access through IAM Identity Center)?', '', ''),
    ('AWS move', 'D1: the new domain (e.g. atlas.cbsua.edu.ph) and who runs its DNS.', '', ''),
    ('AWS move', 'D2: keep the old DuckDNS name for printed QR codes, under school custody (recommended).', '', ''),
    ('AWS move', 'D3: region (stay in ap-southeast-1, recommended); D4: how long the old account\'s data is kept (target 30 days, at most 60).', '', ''),
    ('AWS move', 'D5: does the new account already have CORE ERP or a GitHub OIDC provider? D6: does Keycloak move or change address? D7: Cloudflare during the move (recommended: no)? D8: the maintenance window (book 3 hours).', '', ''),
    ('CORE ERP', 'Port the security fixes to CORE ERP (PDF engine page budget; Documents legal hold, docs.manage per account, confidential links, restricted documents)?', '', ''),
    ('Demo data', 'Replace demo addresses and campus names that point to real places near CBSUA (e.g. "San Jose, Pili, Camarines Sur", Sipocot, Pasacao, Calabanga) with made-up ones?', 'Decided: keep the real place names', '2026-12-13'),
    ('Tests', 'Investigate the one-time test failure on Node 22 in GitHub (run for c7185db; the next run passed)?', '', ''),
    ('Server', 'A local test server may still run on port 3981 in Claude\'s session container (its stop command was blocked); stop it?', '', ''),
]
wb_internal = openpyxl.Workbook()
wsi = wb_internal.active
wsi.title = 'Open decisions (LTDC)'
for j, (h, w) in enumerate([('#', 5), ('Area', 18), ('Decision for LTDC (internal: never sent to the client)', 110), ('Decision', 34), ('Date', 14)], 1):
    c = wsi.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    wsi.column_dimensions[get_column_letter(j)].width = w
for n, (area, txt, decision, date) in enumerate(OWNER_DECISIONS, 2):
    for j, v in enumerate([n - 1, area, txt, decision, date], 1):
        c = wsi.cell(n, j, v); c.alignment = WRAP; c.border = BORDER
    if decision: wsi.cell(n, 4).fill = PatternFill('solid', fgColor='C6EFCE')
wsi.freeze_panes = 'C2'
wsi.sheet_properties.tabColor = 'C00000'

ws = wb.create_sheet('How to use the updates')
for j, (h, w) in enumerate([('Tab', 11), ('Item ID', 10), ('Original request', 50), ('ATLAS now', 12), ('How to use it, step by step', 110)], 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
r = 2
for x in records:
    if not x['howto']: continue
    for j, v in enumerate([x['tab'], x['id'], x['desc'], x['status'], plain(x['howto'])], 1):
        c = ws.cell(r, j, v); c.alignment = WRAP; c.border = BORDER
    ws.cell(r, 4).fill = PatternFill('solid', fgColor=STATUS_FILL.get(x['status'], 'FFFFFF'))
    r += 1
for tab_, iid_, desc_, status_, flow_ in EXTRA_HOWTO:
    for j, v in enumerate([tab_, iid_, desc_, status_, plain(flow_)], 1):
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
    pairs = form_items((tag, form, tab, items))
    label = lambda t, it: it if t == tab else f'{t} {it}'
    sts = ', '.join(f"{label(t, it)} {byid[(t, it)]['status']}" for t, it in pairs if (t, it) in byid)
    for j, v in enumerate([tag, form, tab, ', '.join(label(t, it) for t, it in pairs), sts, kind, mod, cat, office, plain(submitted), '', '', plain(fnote)], 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
    ws.cell(i, 1).font = Font(bold=True)
    ws.cell(i, 6).fill = PatternFill('solid', fgColor='E2EFDA' if kind == FORM_BLANK else 'DDEBF7')
ws.freeze_panes = 'C5'
missing = [(t, it) for f in FORM_TEMPLATES for t, it in form_items(f) if (t, it) not in byid]
if missing: print('FORM TAG NO ITEM', missing)
ws = wb.create_sheet('Change log')
for j, (h, w) in enumerate([('Date', 12), ('Items', 26), ('What changed for end users', 110)], 1):
    c = ws.cell(1, j, h); c.font = HEAD; c.fill = HEAD_FILL; c.alignment = CENTER; c.border = BORDER
    ws.column_dimensions[get_column_letter(j)].width = w
for i, row in enumerate(CHANGES, 2):
    for j, v in enumerate(row, 1):
        c = ws.cell(i, j, v); c.alignment = WRAP; c.border = BORDER
ws.freeze_panes = 'A2'
order = ['Summary', 'Change log', 'How to use the updates', 'Questions for CBSUA', 'CBSUA form templates', 'All items', 'HRIS', 'FMIS', 'LMS', 'UIS', 'Cross-System', 'Declined & decisions', 'ATLAS issues found']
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
# The internal sheet goes to its own file next to the client's, so it can never ship inside it.
OUT_INTERNAL = re.sub(r'\.xlsx$', '', OUT) + '-INTERNAL-LTDC.xlsx'
wsi.page_setup.orientation = 'landscape'; wsi.page_setup.paperSize = wsi.PAPERSIZE_A4
wb_internal.save(OUT_INTERNAL)
print('internal', OUT_INTERNAL)
from collections import Counter
print('records', len(records))
print(Counter((x['tab'], x['status']) for x in records))
print(Counter(x['plan'] for x in records))
print('questions', len(QUESTIONS), per_office)

# Strategist, round 1: the 47 Missing rows, in batches

**Lens:** value, scope and order. One developer, one batch approved at a time, and a Missing count that falls in a
way CBSUA's offices can see in a demo. Sizes use the matrix scale (S up to 3 days, M 1–3 weeks, L over 3 weeks,
tests and guides included) and are given in developer-days. The December builds (HRIS PL-047, 054, 055 built and
QA-checked in two days) ran faster than this scale, so treat the days as a ceiling.

**Honesty rule kept:** a row leaves Missing only when the thing works, has its guide and passes its QA check. It
becomes **Has (date)**, or **Partly** when only part of the request is met (said per row below). None of this makes
anything "ready to go live": the safeguards the owner deferred (storage, logs, separation of duties, prescribed
settings, F1–F9) stay open, and with PostgreSQL parked every new collection is one more thing to move later.

## Position

**Core recommendation:** Ship **Batch 1 (quick wins, 9 rows)** now, Learn items first so they land before the
January go/no-go. Then **Batch 2 (the Cashier's registers, 5 rows)**. Both add almost no new data to `db.json`:
they are prints and reports over records ATLAS already keeps. Procurement planning (PPMP/APP) is third, but only
once the BAC confirms it will prepare the FY 2028 indicative PPMP in ATLAS; otherwise the Learn teaching pack is third.

**Key argument:** About a fifth of the Missing rows are reports and prints over data ATLAS already holds: unreleased
checks are paid DVs with no Box E receipt (`finance-cash.js`, `d.receipt`); RegSPI and RSPI are the ICS entries
in each item's history; the IIRUSP is the disposal record (`finance-supply.js:586–609`); the GWA is already computed
(`shared/academic.js` `gwa`). These close rows for days of work each, need no CBSUA answer, and do not widen the
storage risk. The big waves (PPMP/APP, financial statements, office budgets) are where the compliance value is, but
each needs CBSUA's templates or decisions, and each is weeks of work; starting them without the answers is how a
batch gets built twice. Six rows should not be built until CBSUA answers, and two of them (Form 137) probably not at all.

**Risks if ignored:**
- Starting with PPMP/APP (the largest gap) means two months with almost no visible change and a design guessed
  without the BAC's templates.
- Leaving the cheap report rows Missing tells CBSUA's Cashier and Supply offices nothing moved for them, when it
  could have, in days.
- Building record prints and the TOR remarks before the samples arrive risks retakes of the same screens.

**Dependencies on other domains:** the Controller to confirm the GAM appendix layouts for Batch 2 (App. 13, 35,
FAR No. 4) and the SMO annexes for Batch 1 (Question 15, fmis.md); the Advocate to confirm the Learn items are what
pilot teachers need first; the Guardian to agree that Batch 1 and 2 add no personal data worth a gate.

## The batches, in order

| # | Batch | Rows leaving Missing | Days | Missing after |
|---|---|---|---|---|
| 1 | Quick wins | LMS-PL-20, LMS-PL-18; FMIS PL-52, 53, 109, 110, 111, 65; UIS-PL-42 (9) | 18–20 | **38** |
| 2 | Cashier's registers | FMIS PL-36, 37, 41, 46, 54 (5) | 18–20 | **33** |
| 3 | Procurement planning, steps 1–2 | FMIS PL-22, 24, 25, 26, then 27, 28, 119 (7) | 45–50 | **26** |
| 4 | Learn teaching pack | LMS-PL-16, LMS-PL-11, LMS-PL-14 (3) | 25–30 | **23** |
| 5 | ACIC and bank types | FMIS PL-51, 47, 48, 49, 50 (5) | 8–10 | **18** |
| 6 | Document tracking | FMIS PL-55, 117 (2) | 20–25 | **16** |
| 7 | Office budgets and the FRA | FMIS PL-12, 13, 17, 04 (4) | 25–30 | **12** |
| 8 | TOR remarks and graduation | UIS-PL-21, 53, 50 (3) | 10–15 | **9** |
| 9 | Procurement step 4: RFQ onward | FMIS PL-29 (1) | 3 (RFQ alone) | **8** |
| 10 | Financial statements | FMIS PL-92, 94 (2) | 25–30 | **6** |
| — | Answers first, maybe never | LMS-PL-06, 10, 15; UIS-PL-33, 44, 35 (6) | — | 6 stay Missing until answered |

Batches 3 and 4 swap if the BAC does not confirm the FY 2028 PPMP by mid-January, or if the Learn pilot starts
and needs exam integrity before midterms (then Batch 4 goes third: 47 → 38 → 33 → 30).

### Batch 1. Quick wins (9 rows, 18–20 days, 47 → 38)

Build in this order, so the Learn rows are done before the 2027-01-08 go/no-go:

| Row | What to build | Days | Status after |
|---|---|---|---|
| LMS-PL-20 | "Scored in class" on an activity: a score grid in the gradebook, no hand-in | 3 | Has |
| LMS-PL-18 | Question import from a CSV template and from Aiken and GIFT text into a quiz, through the same checks as the quiz editor (`server/quiz.js` already validates up to 200 questions); export a quiz's questions. **Scope cut:** the question bank per course waits for Batch 4 (the request is import and export; the bank was our addition) | 5 | Has |
| PL-52, PL-53 | "Unreleased checks": paid DVs with no Box E receipt, with age and a year or date-range picker | 3 | Has |
| PL-109 | IIRUSP print from the disposal records, several items per report | 2 | Has |
| PL-110, PL-111 | RegSPI and RSPI from the ICS issues in each item's history, per fund and period | 3 | Has |
| PL-65 | The declined request's alternative: added accounts never posted to can be hidden from lists; used accounts are deactivated, never deleted | 2 | Has (redesigned), as HRIS PL-041 |
| UIS-PL-42 | GWA certification as a seventh built-in document type (per term or cumulative, chosen when requested), a record print like the other six | 2 | Has |

- **What CBSUA gets:** teachers can score recitations and lab work and bring quizzes in from files in the first week
  of the pilot term; the Cashier sees which checks are still in the vault; Supply prints the three COA Circular
  2022-004 reports it cannot print today; the Registrar issues a GWA certificate.
- **Depends on:** nothing from CBSUA. Question 15 (SMO annex versions) and Question 2 (per term or cumulative GWA)
  are confirmations, not blockers: build to COA Circular 2022-004 and offer both GWA scopes.
- **Side benefit:** GIFT import is how a Moodle-based VLP exports quizzes, so LMS-PL-06 may become Partly here
  without a converter (confirm with the VLP sample, Question 10, academic-lms.md).
- **Risk of not doing it:** the cheapest visible progress in the list is left on the table; the pilot opens without
  question import, which the first council put in the January scope.

### Batch 2. Cashier's registers (5 rows, 18–20 days, 38 → 33)

| Row | What to build | Days |
|---|---|---|
| (kit) | One period picker (day, month, year, range) and an .xlsx writer on the existing `server/zip.js`, used by every register report | 4 |
| PL-36 | Report of Checks Issued (GAM App. 35) per bank account and fund | 4 |
| PL-41 | Report of ADA Issued (App. 13) from the LDDAP-ADA lists, so the signatory rule has a report to sit on | 3 |
| PL-54 | Monthly Report of Disbursements (FAR No. 4) per fund | 5 |
| PL-37, 41, 46 | A signatory slot per report that prints **a chosen office's Head** (Control panel → offices already has the column). **Scope cut:** not the whole theme 2 rule engine, and not "the preparer's office", which needs a user-to-office link ATLAS does not have | 3 |

- **What CBSUA gets:** the Cashier's daily, monthly and yearly registers from ATLAS, in Excel, signed by the head
  they named. The Cashier's Office is the office with the most Missing rows, so this is the most visible batch.
- **Also moves Partly rows forward** (not counted above): PL-39 and PL-40 (ADA report), PL-45 (period), and the
  kit serves every later report.
- **Depends on:** Question 4 (fmis.md: the head of which office). Build the slot so either answer is a setting.
  Question 2 samples are welcome but the GAM appendices are prescribed, so build to them.
- **Risk of not doing it:** the registers are what a COA auditor asks the Cashier for monthly; without them the
  Fund 05 pilot cannot replace the old system's cash reports.

### Batch 3. Procurement planning, steps 1–2 (7 rows, 45–50 days, 33 → 26)

- **Step 1 (PL-22, 24, 25, 26):** PPMP per office and year with versions (Indicative, Final, Amended,
  Supplemental) and one current version; APP consolidated from approved PPMPs and changed only by amendment; a
  yearly CSE price list imported by CSV as the default unit cost. About 35 days.
- **Step 2 (PL-27, 28, 119):** a PR cites an APP line and picks its lines from the office's PPMP; each line checked
  against the PPMP balance (block or warn, a setting). About 12 days. **PL-27:** the typed APP reference of owner
  decision 3 is only a stop-gap (Partly); doing step 2 directly makes it Has and saves building the stop-gap twice.
- **What CBSUA gets:** RA 12009's planning chain, with no procurement outside the APP; the largest single gap closed.
- **Depends on:** Question 9 (PPMP/APP templates, how versions are approved, CSE source, block or warn) and the
  BAC confirming the FY 2028 indicative PPMP will be prepared in ATLAS (early 2027). PL-04 waits for Batch 7.
- **Risk of not doing it:** miss the FY 2028 indicative PPMP window, and the next natural start is a year later.
- **Risk of doing it now:** the largest new data set in the list goes onto `db.json` while the storage move is
  parked. It posts no money, which makes it the least dangerous large wave to build before the gates.

### Batch 4. Learn teaching pack (3 rows, 25–30 days, 26 → 23)

- **LMS-PL-16:** rubric builder (criteria × levels with points) on tasks and essay questions, kept per teacher.
  The college rubric bank comes later.
- **LMS-PL-11:** Copy class content from an earlier section of the same course (lessons, resources, activities,
  quizzes, dates shifted, no student data), plus the question bank from Batch 1's cut. The class file export can
  wait: the copy meets the request.
- **LMS-PL-14:** integrity options that need no DPO notice first (full screen, one question at a time, shuffled
  choices, access code, school networks only). The page-leave log follows the DPO's exam-log notice. No lockdown.
  Status Has (redesigned) once the log ships; Partly before.
- **Depends on:** Question 17 (rubric samples), Question 15 (which exams, which devices), the DPO's exam-log notice.
- **Risk of not doing it:** copy-class matters at the start of the next term (mid-2027), integrity at the pilot's
  midterms; neither is needed in January.

### Batch 5. ACIC and bank types (5 rows, 8–10 days, 23 → 18)

- PL-51: a flag on each bank account (MDS/government servicing bank or commercial) deciding which reports include it.
- PL-47 to 50: the ACIC (App. 39) per MDS account, with the column and signature switches **locked until the COA
  auditor's and the bank's written agreement is recorded**. If they agree: Has. If they refuse: the ACIC keeps the
  prescribed columns and the rows are answered "declined, with the auditor's written position", as PL-65.
- **Depends on:** Question 2 (fmis.md) answered in writing. **Do not unlock the switches without it.**
- **Risk of not doing it:** low until checks are issued from ATLAS; it is small, so do it when the letter arrives.

### Batch 6. Document tracking (2 rows, 20–25 days, 18 → 16)

PL-55 (a routing log with "received by" an office and the time, on the DV and in a tracking report) and PL-117
(attachments on PR, PO, IAR, ORS, DV and liquidations, seen at every step, reusing `server/files.js`; the required
attachments checklist at Box C once Question 12 is answered). High daily value for every office, but it adds files
and a log to the store, so it is better after the storage decision is revisited.

### Batch 7. Office budgets and the FRA (4 rows, 25–30 days, 16 → 12)

PL-12 (allocations per office under each allotment; the ORS draws on its office's allocation), PL-13 (FRA printed
from them), PL-17 (only with a monthly disbursement program: blanks are zero, months add up to the allotment) and
PL-04 (PPMP vs allotment vs obligation, realignment as an allotment modification; needs Batch 3). Depends on
Questions 6 and 7 (office structure, FRA sample). PL-17 alone is not worth building.

### Batch 8. TOR remarks and graduation (3 rows, 10–15 days, 12 → 9)

UIS-PL-21 (a graduation record: date, degree, honors, board or special order number, printed as the TOR's remark)
and UIS-PL-53 (deficiency remarks **taken from the student's unmet admission requirements**, not typed into the
document, which keeps the rule that a TOR shows only recorded data). UIS-PL-50 only if the owner agrees to a narrow
**letterhead setting** (header lines per campus and one footer line, shared with HRIS PL-026), not the deferred
template editor; otherwise it stays Missing (9 → 10). Depends on Question 1 (TOR samples and wording).

### Batch 9. RFQ (1 row, 3 days for the RFQ alone, 9 → 8)

PL-29: an RFQ sent to many suppliers with no supplier required, quotes recorded against it. It belongs to the
procurement wave's step 4 (RFQ, abstract, award, NOD, under RA 12009), which also moves PL-05, 102, 114 and 115
(Partly). Do not build the RFQ alone ahead of that design.

### Batch 10. Financial statements (2 rows, 25–30 days, 8 → 6)

PL-94 (Statement of Cash Flows, direct method, from cash lines with an activity mapping; the Notes as an editable
template filled with schedules) and PL-92 (the SCNA/E, built with its PPSAS title, so PL-92 costs nothing extra).
Depends on Question 8 (the office's current statements; per fund or consolidated; prior-year comparison). Needed
before the first year-end ATLAS closes, which is after the Fund 05 pilot, so it is late on purpose.

## The six rows to hold

| Row | Hold for | Recommendation |
|---|---|---|
| LMS-PL-10 | Question 5 (grade formula; may teachers set types, within what limits) | Build the grading policy only with the answer; free types per teacher break comparability across sections |
| LMS-PL-06 | Question 10 (a VLP export sample) | No bespoke converter until the sample shows one is needed; Batch 1's GIFT import may make it Partly |
| LMS-PL-15 | Question 9 (what FTEES is, and how it takes data) | If FTEES takes a file, a CSV of sections, teachers and enrolled students is S; if it reads the UIS directly, the row is Not ATLAS |
| UIS-PL-33, 44 | Question 3 (does ATLAS keep the laboratory high school's records?) | **Do not build on spec.** A basic-education records module (grade levels, quarters, DepEd scale, SF10) is L for two rows, the worst value per day in the list. If the records stay elsewhere: Not ATLAS. If ATLAS must keep them: a separately priced wave |
| UIS-PL-35 | Question 16 (what "old record" means) and the storage condition | The first council required `academicRecords` in a real table before any legacy import; with storage parked this row is blocked, not just waiting |

## Not to build as asked

- **PL-65:** no deleting accounts; hide unused ones (Batch 1).
- **PL-47 to 50:** no removing prescribed ACIC columns without COA's written agreement (Batch 5).
- **LMS-PL-14:** no lockdown promise; integrity options (Batch 4).
- **UIS-PL-50:** no free template editor while the owner's deferral stands; a letterhead setting at most.
- **UIS-PL-33, 44:** no basic-education module on spec.
- **PL-17:** not without the monthly program it belongs to.

## Concessions and checks against my blind spots

- I cut LMS-PL-18's question bank and LMS-PL-11's class file export. Both are still built, later; the rows are met
  without them. If teachers in the pilot need a bank in week one, the Advocate should say so.
- Batches 1 and 2 add reports, not foundations. The foundation they do add (period picker and .xlsx writer) is
  reused by Batches 5, 7 and 10 and by Academic's reports, so it is not throwaway speed.
- Every batch after 2 puts more data into `db.json` while the storage move is parked. The owner should decide,
  before Batch 3, whether the deferred safeguards come back on the table; I would not start Batch 6 without that.

## Questions to send CBSUA now (so later batches are not blocked)

fmis.md Questions 2 (cashier samples and the COA letter on ACIC), 4 (which head), 6–7 (offices, FRA), 8 (statements),
9 (PPMP/APP, and the BAC's FY 2028 timing), 12 (attachments); academic-lms.md Questions 1 (TOR), 3 (Form 137),
5 (grading), 9 (FTEES), 10 (VLP), 16 ("old record"). They fit the office packets already in the workbook.

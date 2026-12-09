# Brief: the 47 Missing items in the CBSUA compliance matrix

**Asked by the owner (2026-12-09):** "Have council take a look at the missing updates for now."
**Mode:** review and recommendation. **Nothing is built until the owner approves.** The PostgreSQL work is parked
(2026-12-09); ATLAS stays on `db.json` and the no-dependency rule stands.

## Where things stand

The matrix (`lms/docs/council/2026-11-cbsua-requests/matrix/`) has 269 rows: Has 66, Configurable 15, Partly 120,
**Missing 47**, Not ATLAS 21. HRIS has no Missing rows. The 47 are: **FMIS 32** (`fmis.md`), **LMS 8** and **UIS 7**
(`academic-lms.md`). The rows are end users' comments on demos of another vendor's systems (CBSUA's punch list of
2026-10-15), checked against the ATLAS code. Each row's last two columns are our own proposal and effort (S/M/L).

Read first:
- the matrix files themselves (the intro, the "How to read it" notes, the owner decisions, and each tab's own sections
  after the table: questions for CBSUA, how-to, waves);
- `lms/docs/council/2026-11-cbsua-matrix-review/README.md` (the last review; owner decisions of 2026-11-30, e.g.
  decision 3: a PR must cite an APP line);
- `lms/docs/council/2026-11-cbsua-modules/README.md` (the first council's gates: storage, separation of duties,
  F1–F9; the owner deferred the safeguards on 2026-11-30, "keep note of the safeguards later");
- the code under `lms/` (`server/finance*.js`, `server/academic*.js`, `server/classroom*.js`, `server/forms.js`,
  `shared/*`, `public/js/finance/`, `public/js/portal/`, `public/js/academic/` …).

Standing rules: no dependencies beyond Node's standard library; no staff names and no CBSUA name or logo in the app;
forms people fill are uploaded by the CBSUA admin (owner decision 2026-11-29), ATLAS builds no document templates for
now; every user-visible change updates the guides.

## The question

For **each** of the 47 rows:
1. **Is it really Missing?** Check the code; say if it is Partly or Has (with the path), or Not ATLAS (a vendor quirk).
2. **Is the request right?** Does it match Philippine government rules (COA, DBM, GAM, RA 12009 and its IRR, BIR,
   CHED, DepEd for the laboratory high school), or is it a habit of the old system, a policy CBSUA must decide, or
   something that would weaken a control?
3. **What would meeting it take** in ATLAS (size S/M/L, what it depends on, what it touches)?
4. **Question for CBSUA** before building, if any.

Then, overall: **the order** — batches the owner could approve one at a time (quick wins first, then the waves such as
procurement planning PPMP/APP), and anything that should **not** be built.

## The 47 rows (as they are in the matrix today)

| ID | Area | Request | ATLAS today | Where | To meet it | Effort |
|---|---|---|---|---|---|---|
| FMIS PL-04 | Budget | Bring the APP/PPMP into budget realignment and tracking | Missing | No PPMP or APP anywhere in `finance-supply.js` | PPMP per office and APP per year as versioned documents, a PPMP vs allotment vs obligation view, and realignment recorded as an allotment modification | L |
| FMIS PL-12 | Budget allocation | Distribute the budget to each office | Missing | Allotments are by fund, PAP and class only (`budgetLine`); offices exist only as responsibility centers | Allocations per office under each allotment; the ORS draws on its office's allocation; reports by office | M |
| FMIS PL-13 | Budget reports | Include the Fund/Resource Allocation (FRA) | Missing | None | Print it from the per-office allocations (PL-12), to CBSUA's sample | M |
| FMIS PL-17 | Budget setup | Monthly fields default to zero | Missing | No monthly breakdown (no monthly disbursement or cash program) | If a monthly program is added, blanks count as 0 and the months must add up to the allotment | S after a monthly disbursement program (BED 3, M) |
| FMIS PL-22 | PPMP | PPMP in Indicative, Amended and Supplemental versions | Missing | None | PPMP document with a version type (Indicative, Final, Amended, Supplemental) and its history; one current version per office and year (theme 6) | L |
| FMIS PL-24 | APP | APP in Indicative, Amended and Supplemental versions | Missing | None | The same versioning as the PPMP | M |
| FMIS PL-25 | APP | Simpler APP updating | Missing | None | APP consolidated from the approved PPMPs and changed by amendment, not retyped | M |
| FMIS PL-26 | APP | CSE prices updated every year | Missing | Stock items have no price list (`itemFields`) | Yearly price list for common-use supplies and equipment, imported by CSV, used as the default unit cost in the PPMP and PR | M |
| FMIS PL-27 | PR | A PR can be created without an APP | Missing (owner decision 3, 2026-11-30) | A PR needs no APP or PPMP today (`POST /api/finance/prs`). RA 12009 allows no procurement outside the approved APP; read with PL-28 and PL-119, the office is pointing at a missing control | **Owner decision 3 (2026-11-30):** a PR must cite an APP line (RA 12009). Until procurement planning exists, a typed APP reference is required on every PR; once the rule is on, it cannot be switched off. Planned, not built now; then PR lines come from the PPMP/APP (PL-28, PL-119) | S, then in the PPMP wave |
| FMIS PL-28 | PR | A PR can be created once a PPMP exists | Missing | No PPMP | PR lines picked from the office's PPMP (PL-119) | M |
| FMIS PL-29 | RFQ | Supplier name not required on the RFQ | Missing | No RFQ | RFQ document sent to many suppliers, with no supplier required; quotes recorded against it (PL-05) | S |
| FMIS PL-36 | Issued checks | Report daily, monthly and yearly | Missing | No Report of Checks Issued (GAM App. 35) | RCI per bank account and fund, with a period picker (day, month, year) and Excel export (theme 3) | M |
| FMIS PL-37 | Issued checks | Signatory is the immediate head of office | Missing | Reports print fixed keys (accountant, head of agency) | A signatory rule "head of the preparer's office", taken from the office's Head (Control panel → offices already has a Head column) (theme 2) | S |
| FMIS PL-41 | Issued ADA | Signatory is the immediate head of office | Missing | Same as PL-37 | Same as PL-37 | (in PL-37) |
| FMIS PL-46 | Checks on hand | Signatory is the immediate head of office | Missing | Same as PL-37 | Same as PL-37 | (in PL-37) |
| FMIS PL-47 | ACIC | Remove the ACIC No. | Missing | No ACIC (App. 39) | ACIC per MDS bank account, from a template where optional columns can be switched off. Prescribed columns stay unless COA agrees (theme 3) | M |
| FMIS PL-48 | ACIC | Remove the allocation number | Missing | No ACIC | A column switch in the ACIC template, only with the COA auditor's and the bank's written agreement (as PL-47) | S |
| FMIS PL-49 | ACIC | Remove "Received by", "Verified by" and "Posted by" | Missing | No ACIC | A configurable signature block on the template, only with the COA auditor's and the bank's written agreement (as PL-47) | S |
| FMIS PL-50 | ACIC | Remove the object code column | Missing | No ACIC | A column switch in the template, only with the COA auditor's and the bank's written agreement (as PL-47) | S |
| FMIS PL-51 | ACIC | Applies only to DBP bank accounts | Missing | Bank accounts have no type (`bankAccounts`: name, number, fund, ledger account) | A flag on each bank account (government servicing bank / MDS, or commercial) that decides which reports include it | S |
| FMIS PL-52 | Disbursed checks | Rename as "Unreleased Checks" | Missing | Paid vouchers with no Box E receipt are the unreleased checks, but there is no report | An "Unreleased checks" report (paid, not received), with age | S |
| FMIS PL-53 | Unreleased checks | Generate it yearly | Missing | No report | Period picker (theme 3) | S |
| FMIS PL-54 | Report of Disbursement | Monthly Report of Disbursement for Fund 101/GAA | Missing | Only the CKDJ/CDJ journal lists | Monthly Report of Disbursements (FAR No. 4, App. 23) per fund | M |
| FMIS PL-55 | Cashier receiving | Record the date and time the Cashier's Office receives documents | Missing | Timestamps only for preparing, certifying, approving and paying (`certifiedBy.at`, `approvedBy.at`) | Routing log: "received by" an office, with date and time, at each step; shown on the DV and in a tracking report (theme 7) | M |
| FMIS PL-65 | Chart of accounts | Delete accounts that are unused and have no balance | Missing | Accounts can be switched off but not deleted; default accounts are added back on update (`mergeChart`) | Partly declined (as the council's decline note): accounts with balances or use are deactivated, never deleted; added accounts never posted to can be hidden from the lists; default accounts are hidden, not removed | S |
| FMIS PL-92 | Financial statements | Retitle as "Statement of Changes in Net Assets/Equity" | Missing | ATLAS has no SCNA/E yet | Build it with the PPSAS title (PL-94) | M |
| FMIS PL-94 | Financial statements | Add the Statement of Cash Flows and the Notes | Missing | FINANCE-PLAN §4 lists both as not built | Statement of Cash Flows (direct method) from cash lines, with an activity mapping per account and source the school can set; SCNA/E; Notes as an editable template filled with schedules | L |
| FMIS PL-109 | Semi-expendable property | IIRUSP missing | Missing | Disposal (with an IIRUP number) works for PPE and semi-expendable items, but nothing prints (`/property/:id/dispose`) | IIRUSP print (COA Circular 2022-004) from the disposal data, several items per report | S |
| FMIS PL-110 | Semi-expendable property | RegSPI missing | Missing | ICS issues are only in each item's history | Register from the ICS issues, per fund and period | S |
| FMIS PL-111 | Semi-expendable property | RSPI missing | Missing | Same data as PL-110, no report | RSPI per month from the ICS issues | S |
| FMIS PL-117 | Attachments / routing | Uploaded attachments do not follow the document to the next office | Missing | Finance documents take no attachments; uploads exist elsewhere in ATLAS (`server/files.js`, ATLAS Documents) | Attachments on PR, PO, IAR, ORS, DV and liquidations, kept on the document and seen at every step; a configurable checklist of required attachments per transaction type at Box C | M |
| FMIS PL-119 | PPMP > PR | No control stopping a PR from going over the office's PPMP | Missing | No PPMP | Check each PR line against the PPMP balance per item; block or warn, as a setting | M |
| LMS-PL-06 | Data migration | Check whether the old LMS's (VLP) course data fits, and build converters for migration. | **Missing** | No course import. ATLAS imports settings (Settings center → Export & import, JSON), a work-experience CSV (People) and UniFAST's validation CSV with column mapping, a preview and an import log (`server/fees.js`). These are a pattern for an importer, but nothing exists for course content. | Write an importer for VLP's export (if it is a Moodle backup: lessons, files and quizzes as Moodle XML or GIFT) into class shells, without student data. Needs a sample export first. | L |
| LMS-PL-10 | Grading | Teachers, not the LMS administrator, configure their own exam and activity types. | **Missing** | Activity types and weights are one list for the whole school, edited under `settings.edit` (Admin panel → **Activity types & grading**; `server/admin.js` `PUT /api/admin/activity-types`; `standing()` in `server/classroom.js`). | Add a school **grading policy**: either fixed school-wide types, or "teachers may add class types and weights", with limits (weights total 100%, required types such as the exam, a share range per type). Store the class's own types on the section. Show the weights on the grade sheet for the dean. | M |
| LMS-PL-11 | Course content | Back up lesson plans and activities, and restore them from the last school year into the new one. | **Missing** | No copy and no export of a class. | Add **Copy class content** from an earlier section of the same course: lessons, resources, activities and quizzes with their questions, with dates shifted to the new term and no student data. Add an export and import of one class as a file. | M |
| LMS-PL-14 | Exams | Stop students from opening other tabs or applications during an exam. | **Missing** | Quizzes have time limits, deadlines checked by the server, shuffling, attempts and answer visibility (`server/quiz.js`). There are no integrity controls. | Do not promise a lockdown (see the conflicts section). Offer integrity options: log when a student leaves the page (shown to the teacher), ask for full screen, one question at a time, shuffle the choices, question pools, an access code, limit to `security.schoolNetworks`. Optionally later: accept only Safe Exam Browser for chosen exams. | M |
| LMS-PL-15 | Integration | Connect the LMS to FTEES for faculty evaluation. | **Missing** | No faculty evaluation in ATLAS. | Export or push sections, teachers and enrolled students (whom each student evaluates) in the format FTEES needs. Results stay in FTEES unless CBSUA wants them in People. Needs the FTEES specification. | M |
| LMS-PL-16 | Grading | Grading with rubrics. | **Missing** | A score and feedback per submission; essay points per question. | Add a **rubric builder** (criteria × levels with points), attached to tasks and essay questions, with a rubric bank for each teacher or college. | M |
| LMS-PL-18 | Exams | Import files to make quizzes faster (and export them). | **Missing** | Quiz *results* export to CSV (`public/js/portal/views/quiz.js`); questions do not. | Add **question import** from a CSV or Excel template and from Aiken or GIFT text, export a quiz's questions, and keep a question bank per course. | M |
| LMS-PL-20 | Grading | Record face-to-face outputs and activities in student records. | **Missing** | A score needs a handed-in submission (`POST /api/submissions/:id/grade`), so work done in class cannot be scored. | Add a **"Scored in class"** option on an activity: the teacher types scores for every student in a grid in the gradebook, with no hand-in. | S |
| UIS-PL-21 | TOR | No button for graduation remarks. | **Missing** | Candidates for graduation are listed (`/reports/graduation`), but there is no graduation record. | A **graduation record** (date, degree, honors, board or special order number), printed as the TOR's graduation remark. The wording goes in the template. | M |
| UIS-PL-33 | Records | Form 137 for the laboratory high school, like the TOR. | **Missing** | Academic is built for tertiary records (1.00–5.00 scale, semesters). | A basic-education record (grade levels, quarters, the DepEd scale) and a Form 137 (SF10) template. Decide first whether ATLAS keeps the laboratory high school's records. | L |
| UIS-PL-35 | Records | Old records. | **Missing** | Only crediting, one subject at a time. | **Import legacy records** (CSV or Excel) into `academicRecords` as `source: legacy`, with term names and a checksum per campus, after the storage move (council condition). | M |
| UIS-PL-42 | Certifications | GWA certification (Sipocot). | **Missing** | The GWA is computed (`shared/academic.js` `gwa`), but no certificate exists. | A GWA certification template (per term or cumulative). | S |
| UIS-PL-44 | Records | Form 137 for printing (Sipocot). | **Missing** | As UIS-PL-33. | As UIS-PL-33. | (in UIS-PL-33) |
| UIS-PL-50 | Documents | The header and footer can be edited. | **Missing** | Headers and footers are fixed in `printView` (`documents.js`). | Editable header and footer text per template and campus (theme 1). | M |
| UIS-PL-53 | TOR | TOR remarks for deficiencies. | **Missing** | The TOR has no remarks block. | A remarks field on the TOR request or template (for example "lacking: Form 137"). Needs a sample. | S |

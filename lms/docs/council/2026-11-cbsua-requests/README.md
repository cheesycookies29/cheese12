# Council meeting: CBSUA's end-user requests, and a configurable ATLAS

**Date:** 2026-11-25. **Mode:** meeting, with recommendations. **Nothing is built until the owner approves.**

**Panel (6):**
- Strategist: scope and order
- Architect: configuration model
- Advocate: end users, Learn and Academic
- PeopleOps: HRIS and CSC rules
- Controller: government accounting, budget and treasury
- Guardian: compliance and privacy

## Topic

**The input:** 269 end-user requests from the October 15, 2026 demos of the systems CBSUA uses today, which
come from another vendor:
- HRIS: 67
- FMIS: 120
- LMS: 21
- UIS: 60
- cross-system: 1

**The goal:** make ATLAS configurable enough to cater to these requests, and agree the next steps.

**The record:**
- Each item is mapped against ATLAS in [matrix/](matrix/): [hris.md](matrix/hris.md), [fmis.md](matrix/fmis.md) and [academic-lms.md](matrix/academic-lms.md).
- The brief is [rounds/brief.md](rounds/brief.md).
- Each member's words are in [rounds/](rounds/).

The source spreadsheet is not in the repository. The maps refer to offices and roles, never to people.

## Where ATLAS stands (from the maps)

**Today (2026-12-18, counted from the rows of the three matrix files; unchanged since 2026-12-16):**

| Tab | Has | Configurable | Partly | Missing | Not ATLAS* |
|---|---|---|---|---|---|
| HRIS (67) | 26 | 3 | 32 | 0 | 6 |
| FMIS (120) | 53 | 5 | 51 | 0 | 11 |
| LMS (21) | 9 | 2 | 10 | 0 | 0 |
| UIS (60) | 12 | 5 | 38 | 0 | 5 |
| Cross-system (1) | 0 | 0 | 1 | 0 | 0 |
| **All (269)** | **100** | **15** | **132** | **0** | **22** |

No row is Missing since the builds of 2026-12-16. Has means ATLAS does it, not that it is ready to go live: the first
council's gates are still open. Each matrix file's notes under "Counts" say what moved and when.

Checked again the same day after the fixes from the code review (see "What's new" in the in-app guides): no status
changed, as none of them closed the whole gap a Partly row names; the rows' texts now say what the fixes do (for example
the Box C reason asked for by default, closed periods of certified cash reports, realignment approvals and plan vs budget
by fund, NCA validity at payment, the holiday list, Separate and archive, and the posted record deciding "passed").

Checked again on 2026-12-18, after the dashboard rework of 2026-12-17 (each module's dashboard and the ATLAS home as a day sheet of what waits for each person) and the fuller demo school (every feature has sample records in each of its states): no status changed. HRIS PL-013 and PL-048 and FMIS PL-59 now say what the reworked dashboards show; HRIS PL-013 stays Partly (no breakdown by sex, age, salary grade or appointment, and no headcount trend).

**At the meeting (2026-11-25):**

| Tab | Has | Configurable | Partly | Missing | Not ATLAS* |
|---|---|---|---|---|---|
| HRIS (67) | 5 | 2 | 24 | 30 | 6 |
| FMIS (120) | 25 | 3 | 48 | 34 | 10 |
| LMS (21) | 5 | 1 | 7 | 8 | 0 |
| UIS (60) | 5 | 5 | 32 | 13 | 5 |
| Cross-system (1) | 0 | 0 | 1 | 0 | 0 |

\* About the other vendor's own bugs, data or rollout. The maps say whether ATLAS gets each one right.

**The Strategist's four buckets:**
- **About 72 items need no build.** ATLAS has them, they are already settings, or they are not about ATLAS. CBSUA gets an answer sheet for these.
- **About 120 items become configuration.**
- **About 70 are new modules,** not configuration, and should be priced as separate waves:
  - recruitment and selection;
  - the PDS / 201 file and the plantilla register;
  - L&D, SPMS/IPCR and rewards;
  - SALN;
  - PPMP/APP and the procurement chain;
  - fees and FHE (UniFAST, RA 10931);
  - Form 137;
  - the Statement of Cash Flows and the Notes.
- **About 6 are declined, each with an alternative** (see section 4).

The list was written about another vendor's demo, so an ATLAS demo per office is the cheapest way to retire items.

## 1. The configuration model (Architect, agreed by all)

Not seven separate settings screens. **One shared store of versioned definitions**, which every mechanism uses:
- **The school edits data. The code renders it and enforces the law.**
- **Each signed or posted record keeps the version it used:** its definition id, version and hash, and what it actually printed.
- **Changes are made by one person and approved by another.** An administrator drafts; the owning office approves (the Registrar, the Chief Accountant or the HR Office). An administrator never approves their own change, and is never a step in a business approval route.
- **Effective dates.** Changes that affect the books or official records take effect from a date. Finance changes (numbering, chart of accounts, signatories, templates) need the Chief Accountant's approval. *(Controller)*
- **Every element has a "prescribed" level** *(Guardian)*:
  - **Locked:** changes only with an LTDC release.
  - **Concurrence:** needs the agency's written agreement, for example the COA auditor's, plus a second approver.
  - **School:** the school's own choice.
- **The change log is never trimmed.** Today `server/config.js` keeps only the last 5,000 entries and cannot undo values over 20 kB.

| Mechanism | Items served (about) | What it adds | What stays fixed |
|---|---|---|---|
| **Document templates** | 55 | paper size and orientation, versioned letterhead, several logos, signatory slots by role (from a dated `officeHolders` table), footnote tokens ("generated by… on…"), repeated table headers, term or period picker | the QR and verification code; "Nothing follows"; the boxes of COA/DBM/CSC forms; required signature blocks; no free HTML. Reprints come from the snapshot taken at issue |
| **Number series** | 12 | **one** numbering engine (today Finance has its own); a reset period separate from the format; tokens `{F}` `{SF}` `{J}` `{CAMPUS}`; separate BURS and ORS series; the fund passed to every series | an issued number is never reused or edited; gaps are explained; official receipts follow the pre-printed forms |
| **Lookup lists with rules** | 25 | grade remarks (OD, UD, NG, AC…), leave types, appointment and check statuses, journal types, funds under fund clusters, fee types | an internal meaning never changes once used, only its label; the GAM books; the ORS/BURS mapping; CSC leave types can be renamed, not removed |
| **Approval routes** | 22 | steps per document type, OIC/delegates, reminders and escalation | legal steps (for example DV Boxes A–E) cannot be removed or reordered; the requester never approves; **no auto-approval** |
| **Grading policy** | 11 | the grading period, transmutation, rounding and pass marks; activity types teachers can set within limits; rubrics | the board-approved grading system; a section keeps the policy its term opened with; posted grades change only through the grade-change route |
| **Import templates** | 11 | CSV/Excel templates for every master list: accounts, students, employees, sections, enrollments, curricula, opening balances, questions | the same checks as the screens; one transaction per batch; undo of the last batch |
| **Report definitions** | 30 | one period picker (day, month, quarter, year), column choice, .xlsx export, filters across campuses | prescribed columns are locked, and dropping one needs a recorded written waiver; exports with personal data need their own permission and a purpose, and are logged |

**Dependence on the storage move to `node:sqlite`:**
- **Can be built before the move:** the definitions, lookups and office holders are small, so built-ins, checks, printouts and number formatting can be written and tested now.
- **Needs the new store:** version history and logos; number counters, which must commit together with their document (this replaces `finSnap`); approval steps; import batches; report runs.

## 2. Problems already in ATLAS today (found during the review)

These are not new requests. They are defects or risks in the current code, listed for the owner's decision.

| # | Problem | Raised by |
|---|---|---|
| F1 | **Legal pay parameters are plain settings an administrator can change:** GSIS shares, ECC, PERA, overtime rates and cap, the tax-exempt ceiling, the cash gift, PEI and clothing. An administrator can also take tardiness from salary instead of vacation leave first. They should be **dated tables that cite their circular, shipped by LTDC**; an override needs a reason, a second approver and a log entry. | PeopleOps |
| F2 | **Flexible time is never charged undertime.** A 6-hour day is paid as 8 (`shared/calc.js`, `shared/gov-pay.js`), which risks a COA disallowance. **The late grace period** is a free setting, though CSC has none. **A remote day** counts as a full day with no accomplishment report. | PeopleOps |
| F3 | **"SPL" is seeded as Solo Parent Leave.** On the CSC leave form, SPL is Special Privilege Leave. The leave preset also lacks Forced Leave and Wellness Leave, has the private-sector Emergency Leave, and gives credits in full each year instead of accruing them monthly. **The CSC late/undertime conversion** drifts from the table. | PeopleOps, HRIS map |
| F4 | **Finance reprints use today's signatories.** A posted JEV reprinted after a new Chief Accountant takes over shows the new name. Academic already keeps what it issued. | Architect |
| F5 | **There are two numbering engines, and they disagree.** Finance's does not check for numbers already used, and a month in the format forces a monthly reset. This is the cause of FMIS PL-38/40. | Architect, FMIS map |
| F6 | **The ADA Disbursement Journal (GAM App. 52) is missing** from the journals. **Bank reconciliation has App. 81 only,** not App. 80 for the MDS account. **Liquidations post to the General Journal.** | Controller, FMIS map |
| F7 | **The settings change log is capped** (5,000 entries) and cannot undo large values. **The settings import rolls back from a snapshot,** the same pattern as `finSnap`. | Guardian, Architect |
| F8 | **The public check of an issued document** (`/api/verify`) shows the GWA. The DPO should decide whether it should. | Guardian |
| F9 | **There is no Daily Time Record printout** (CS Form 48), which COA requires. | PeopleOps |

## 3. Small things users can't find, or that already exist

*(Advocate, maps)*
- The registrar's name is already a setting (UIS-PL-20).
- **Print** always uses the current term, though the server accepts another. This one cause is behind four certification requests (UIS-PL-32/34/43/45).
- Pop-up notifications exist (HRIS PL-065).
- Finance list pages wait for a **Show** or **Find** button (FMIS PL-58). They should load on open, as one rule for the whole UI.
- Dashboards exist. Keep "Waiting for you" at the top, with preset cards per role, not a dashboard builder.

## 4. Requests ATLAS should decline, each with an alternative (all members)

| Request | Instead |
|---|---|
| Separate faculty accounts managed in the LMS (LMS-PL-07/09) | One ATLAS account per person; People is the source for faculty; Learn roles are kept in the Admin panel |
| A lockdown browser for exams (LMS-PL-14) | Integrity options (time limits, shuffled questions, page-leave logs disclosed to students and deleted after the appeal window); Safe Exam Browser possibly later, opt-in per exam. No webcam |
| Auto-approve a MERF after 3–5 days (HRIS PL-041) | Reminders, then escalation to the next officer |
| Delete posted or cancelled entries, or reopen cancelled JEVs (FMIS PL-65/79/71/78) | Hide them from the default lists; "Copy as a new draft"; a prior-period entry once statements are issued; unused accounts can be deactivated |
| An administrator ("SuperAdmin") as a step in grade approval (UIS-PL-10) | The administrator configures the route but is never a step in it |
| Hiding students' grades over unmet requirements (UIS-PL-52) | A hold on releasing official documents (TOR, certifications), not on the student seeing their own grades, pending the DPO's and legal office's decision |

**Needs a decision before going ahead:**
- **An approved PO with no supplier (FMIS PL-30).** A draft without a supplier is fine.
- **Removing ACIC signature lines and columns (PL-47–50).** Needs the COA auditor's and the bank's written agreement.
- **Removing the documentary stamp line (UIS-PL-24).** The Accounting Office should confirm first.
- **SALN in ATLAS (HRIS PL-035).** Out of the pilot, for the DPO to decide.

## 5. What CBSUA must provide (from all three maps)

- **Samples, one per form, signed by the office that signs the form:**
  - TOR variants, certifications and Form 137;
  - payslip, leave form, PDS and plantilla (DBM PSIPOP);
  - the CSC publication format;
  - the Cashier's reports;
  - the financial statements in the office's format;
  - the FRA.
- **Decisions:**
  - the fund map (what 101, 161, 163 and 164 are, and whether campuses keep their own books);
  - the number formats;
  - the grading formula and transmutation;
  - the remarks codes;
  - the approval levels per document;
  - the student-number format per campus;
  - the cut-over date and closing trial balance;
  - the documentary requirements per transaction;
  - the COA auditor's written positions;
  - the revisions of the CSC forms in use;
  - the Wellness Leave circular.
- **DPO and legal pack:**
  - SALN;
  - grade and document holds;
  - the export column catalog;
  - how long the applicant pool is kept;
  - the exam-log notice;
  - ID photos on TORs (a separate photo field, never the profile picture);
  - the public check showing the GWA;
  - the signed records retention matrix that the earlier council required.

## 6. Working method with the offices (FMIS PL-116)

- **People:**
  - one **focal person per CBSUA office**, with a named counterpart at LTDC per module;
  - **60–90 minute walkthroughs** of one real transaction in each office: Registrar, HR, Accounting, Budget, Cashier, Supply/BAC and a faculty group.
- **A form register.** Each form has a status, an owner office, its agency and citation, and a prescribed level.
- **Configuration screens.** Office staff, not developers, should be able to use them safely:
  - **draft → preview with a real record at real paper size → test → publish**;
  - locked parts shown with a padlock and the reason.
- **Sign-off and testing:**
  - sign-off by the head who signs the form;
  - the DPO co-signs anything with personal data;
  - the COA auditor's agreement is attached for concurrence-level changes;
  - testing replays last month's real cases on a training copy, with synthetic or masked data.
- **The configuration of record.** Each sign-off saves a configuration export (versioned, with effective dates). CBSUA keeps it.
- **Declined requests** are answered in writing, with a demo of the alternative, and CBSUA acknowledges them.

## 7. Order of work: the council's recommendation for the next 6–8 weeks

The gates from the earlier councils come first. They are part of every member's answer.

| Weeks | Step |
|---|---|
| 1–2 | **No code.** Send CBSUA the four-bucket answer sheet and the requests pack (samples, decisions, DPO pack). Name the focal persons. Hold the office walkthroughs. Write the design note for the shared configuration store and the register of prescribed elements. |
| 1–4 | **Gates.** The AWS move (council 2026-11-aws-move). Then the `node:sqlite` storage move, with the configuration and numbering tables in its first schema, and a synchronous commit replacing `finSnap` (tested: a failed request leaves no gap in any series). Administrators without transactional powers. **No new feature writes to `db.json`.** |
| 1–4, alongside (owner to approve) | **Fixes to what is already wrong (section 2):** F1–F3 in People (dated legal tables, flexi undertime, grace period, CSC leave preset with SPL fixed), F4 (frozen Finance signatories), F6 (ADA journal, App. 80). **Small things users asked for that add no data:** list pages that load on open, the term picker on certifications, repeated table headers in printouts, the printable class record, scoring in-class work, availability windows on resources. |
| 3–6 | **One numbering engine** (reset period, tokens, fund passed to every series, BURS separate); **lookup lists with fixed internal meanings**; **funds under clusters**. |
| 4–8 | **Document templates v1** with draft, preview, test and publish, and the guardrails: prescribed levels, maker-checker, an uncapped change log and frozen issued documents. Start with the Certificate of Grades and the payslip, then the TOR, COE, leave form, DV, ORS/BURS, JEV and the Cashier's reports. **Import framework** (accounts, sections, enrollments, employees, curricula, questions) and the .xlsx writer, ahead of the January pilot. |
| By week 8 | **Signed specs** for approval routes, the grading policy and report definitions (built after CBSUA's answers). **The Fund 05 Finance pilot specified** with its test pack. People's later waves (service record, plantilla, recruitment, PDS) come only after two reconciled parallel payroll runs. |

**January pilot scope** (2027-01-08 go/no-go, Strategist): the ATLAS home, Learn and System; bulk-loaded
accounts; Keycloak for everyone; question import. Academic, People and Finance follow their own gates.

## Verdict

**The council recommends that ATLAS meet these requests mainly through configuration, on one shared,
versioned and guarded configuration store, after the storage and AWS gates, not before them.** About a
quarter of the list needs no build. About 70 items are new modules for later, separately priced waves.
Six requests are declined with alternatives.

The first two weeks need no code, only CBSUA's samples and decisions. The defects in section 2 should be
fixed early, because they are wrong today whatever CBSUA asks.

**Awaiting the owner's approval:** which steps to start, and in particular:
- whether to fix the defects in section 2;
- whether to send the answer sheet and requests pack to CBSUA.

## Keeping the matrix current

Whenever a change reaches end users, the owner asked for an updated workbook:

1. Update the item's row in [matrix/](matrix/): its status (with the date, for example "Has (2026-11-26)"), where it is, and what is left.
2. Add a line to `CHANGES` in `lms/scripts/cbsua-requests-workbook.py`, and the step-by-step flow for using it to `HOW_TO` (shown in the "How to use it" column and sheet), and any question it raises for CBSUA to `BUILD_QUESTIONS` (sheet "Questions for CBSUA"); decisions for LTDC go to `OWNER_DECISIONS` (sheet "Open decisions (LTDC)", removed before sharing).
3. Rebuild: `python3 lms/scripts/cbsua-requests-workbook.py <CBSUA's original .xlsx> <out.xlsx>`, and send the workbook to the owner.

The workbook carries the requesters' names from CBSUA's original file, so it is never committed (the repository is public).

## CBSUA form templates

**Owner decision, 2026-11-29: forms through the document catalog.** As in the ERP, every form to be printed is
uploaded by the CBSUA admin in Document circulation and downloaded there. ATLAS builds no document templates for now,
so the council's "document templates" mechanism is deferred. Form-only requests are Configurable (HRIS PL-031, 035, 044;
FMIS PL-35, 112); HRIS PL-001, 026, 036 and FMIS PL-34 became Partly on 2026-11-30.

Many requests depend on forms that are CBSUA's own (PDS, appointment papers, payslip, ORS/BURS and DV, cash reports,
procurement forms, TOR and certifications, and more). The workbook lists them on the sheet **CBSUA form templates**
(tags CBSUA-T-01 to CBSUA-T-48), each with the items it answers, whether ATLAS prints it or users download it blank,
and the Document circulation module and category to tag it under. Each template is uploaded in ATLAS → System →
Document circulation, with its tag in **Form code / revision**, once the office sends it. The list is kept in
`FORM_TEMPLATES` in `lms/scripts/cbsua-requests-workbook.py`.

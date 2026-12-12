# Council: the 47 Missing rows of the CBSUA compliance matrix

**Date:** 2026-12-09. **Mode:** review and recommendation. **Owner's decisions (2026-12-09):** see
[the end of this page](#owners-decisions-2026-12-09).

**Asked by the owner:** "Have council take a look at the missing updates for now." (The PostgreSQL work was parked the
same day; ATLAS stays on `db.json`.)

**Panel (6):**
- Controller: the 32 FMIS rows, government accounting, treasury and procurement.
- Architect: all 47 rows against the code, shared work, dependencies.
- Guardian: law, regulation, privacy and controls.
- Skeptic: tried to prove each status and proposal wrong.
- Advocate: the 15 LMS and UIS rows, from the users' side.
- Strategist: value, order, batches.

The brief, with the 47 rows as they stood, is in [rounds/brief.md](rounds/brief.md); each member's round is in
[rounds/r1/](rounds/r1/). One round was enough: the members agree on almost everything that matters, and the few
disagreements are listed below for the owner.

## Verdict

About 40 of the 47 rows are really Missing. Four are not (below). Most requests follow the rules, and several add
controls the rules already require (the APP rule, the PPMP limit, the semi-expendable registers, routing, the cash flow
statement). **A few would weaken a control if built as asked:** the ACIC removals, deleting accounts, a head-of-office
signatory in place of the accountable officer, and any switch that turns the APP rule or the PPMP limit off. Those get a
safe version or are not built.

The council also found **defects in what ATLAS already does** that no row mentions. They should be fixed before the
first batch, because three of the batches build on them (Batch 0).

## Status changes

**Agreed (two or more members), proposed for the matrix:**

| Row | Now | Proposed | Why | Members |
|---|---|---|---|---|
| UIS-PL-42 (GWA certification) | Missing | Partly | The COG prints the term GWA and the TOR the cumulative GWA (`server/academic.js`); only the certificate itself is missing | Architect, Skeptic, Advocate |
| UIS-PL-50 (editable header and footer) | Missing | Partly | The header comes from Branding and the campus name; it cannot be edited as a letterhead | Architect, Skeptic |
| FMIS PL-65 (delete unused accounts) | Missing | Partly | Accounts can be switched off and then leave the pick lists and refuse postings | Controller, Architect |
| FMIS PL-17 (monthly fields default to zero) | Missing | Not ATLAS | A habit of the old system's entry screen; the real need is a monthly disbursement program (PL-12/13) | Controller, Skeptic (Architect parks it) |

With these four, the counts would be **Has 66, Configurable 15, Partly 123, Missing 43, Not ATLAS 22**.

**Proposed by one member, or disputed (owner to decide, or leave as is):**

| Row | Proposal | For | Against |
|---|---|---|---|
| LMS-PL-20 (face-to-face work) | Partly | Skeptic: teachers type final grades and can fill them from the running % (`classroom.js:452-475`) | Advocate: a score needs a handed-in submission, and work with no score is ignored, so it is Missing as asked |
| UIS-PL-53 (TOR deficiency remarks) | Partly | Architect: issued documents print a footer note, and requirements are tracked | Advocate, Skeptic: nothing reaches the TOR yet |
| FMIS PL-29 (RFQ without a supplier) | Configurable | Architect: the blank RFQ is in Document circulation (T-32) | Skeptic: ATLAS has no RFQ record at all; it belongs with PL-05 and is M |
| FMIS PL-92 (retitle the statement) | Not ATLAS | Skeptic: a vendor label | Controller: keep, counted inside PL-94 |

**Effort counted once (no status change):** PL-24 inside PL-22, PL-53 inside PL-52, PL-92 inside PL-94, PL-48–50 inside
PL-47.

**Sizes too small in the matrix (Skeptic, with the Controller on PL-27 and PL-109):** PL-27, 29, 37, 51 and 109 are M,
not S; PL-117 and UIS-PL-35 are L, not M; LMS-PL-06 and LMS-PL-15 cannot be sized until CBSUA answers.

## Not to build as asked (all members who looked agree)

| Request | Why | Safe version |
|---|---|---|
| Remove the ACIC No. and the Received/Verified/Posted lines (PL-47, 49) | The ACIC is the bank's document too; the lines are the control | ATLAS fills them automatically. A field is hidden on the print only with the COA auditor's and the bank's written agreement, filed in ATLAS |
| Remove the allocation (NCA) number and the object code (PL-48, 50) | Same | Same; the switches stay locked until COA agrees in writing |
| Delete accounts (PL-65) | COA-prescribed accounts, and any account ever used or referenced, must stay | Hide or switch off. Only an account the school added, never posted to and referenced nowhere (banks, fee items, ORS/PO lines, property classes, ATCs) may be deleted, with a logged reason |
| A switch that turns off the APP rule or the PPMP limit (PL-27, 119) | Against RA 12009 and owner decision 3 | The PPMP limit blocks; the way out is an approved PPMP/APP amendment. The matrix's own "block or warn" for PL-119 is withdrawn |
| The head of office as the signatory (PL-37, 41, 46) | The form names the accountable officer | Add the head as a "Noted by" slot, never the preparer; the name is frozen at signing (F4) |
| Free-text remarks on the TOR (UIS-PL-53) | The TOR only prints from the posted record | The remark comes from the requirements not yet met, in wording from a fixed list |
| An exam lockdown that stops students opening other tabs (LMS-PL-14) | A browser cannot do it | Honest integrity options: shuffled questions and choices, one question at a time, time limits, and a log of leaving the page (with the DPO's approval). Safe Exam Browser later, as an opt-in |
| A printed IIRUSP after a one-person disposal (PL-109) | Under COA Circular 2022-004 the report comes before disposal; until Batch 0 one person disposed and the loss posted at once | Two steps: proposed and inspected, then approved by a different person, then written off (built 2026-12-09, Batch 0; the IIRUSP print is still to build); one number for a batch of items |

## Defects found in what ATLAS does today (Batch 0)

Checked against the code by the chair; none is on the matrix.

1. **A voided check number can be issued again.** The duplicate check only looks at paid vouchers
   (`server/finance-cash.js`, `/api/finance/dvs/:id/pay`); a voided number is kept in `d.voided` and never checked.
2. **A PO can be made without a PR** (`server/finance-supply.js`, `POST /api/finance/pos`: `prId` is optional), and
   larger than its PR. That gets around the APP rule (PL-27) and the PPMP limit (PL-119) before they are built.
3. **Learn final grades can be changed after the grade sheet is submitted or posted**
   (`server/classroom.js`, `PUT /api/classes/:id/final-grades` does not look at the sheet). Academic keeps its snapshot,
   so the two stop agreeing. LMS-PL-10, 16 and 20 add more ways to change these numbers.
4. **A disposal of property is recorded and written off by one person in one step** (`finance-supply.js`, disposal).
5. **A custom account's title can be changed after it is used**, which changes the titles on past reports (Skeptic,
   `finance.js`).
6. **A budget realignment is an edit of the appropriation's amount**, with no modification document (Controller).
7. **The office on PRs and ORSs is free text**, not checked against a list (Architect). PL-12, 13, 37, 41, 46 and 119 need
   one office list that users belong to.

Also: `fmis.md` cites the Finance rollback at `server/api.js:1251`; it has moved (Skeptic).

## The order: batches the owner can approve one at a time

Days are ceilings (the Strategist's scale; the December builds ran faster). Missing counts assume the four agreed status
changes above (43 to start).

| # | Batch | Rows | Days | Missing after | Needs first |
|---|---|---|---|---|---|
| 0 | **Fix the defects** | 1–5 above (6 and 7 go with Batches 6 and 2) | 5–8 | 43 | nothing |
| 1 | **Quick wins** | LMS-PL-20 (an Enter scores grid, "done in class"), LMS-PL-18 (paste questions, copy from another quiz), PL-52/53 (Unreleased Checks, yearly), PL-27 (an APP reference on every PR and on a PO made without one: owner decision 3), UIS-PL-53 (TOR remarks from unmet requirements) | 15–18 | 37 | nothing |
| 2 | **Cashier's and property reports** | PL-36, 37, 41, 46, 54 (one period picker, signature rules, an .xlsx writer), PL-109, 110, 111 (with the two-step disposal and several items per report); the office list | 28–32 | 29 | nothing |
| 3 | **Learn teaching pack** | LMS-PL-11 (copy a class as drafts), LMS-PL-16 (rubrics), LMS-PL-14 (the honest integrity options) | 25–30 | 26 | the DPO on logging (PL-14) |
| 4 | **Letterhead and graduation** | UIS-PL-21 (a graduation record and its TOR line); the letterhead closes UIS-PL-50 and HRIS PL-026 (both Partly) | 10–15 | 25 | the authority the graduation remark cites |
| 5 | **Document tracking** | PL-55 (a Received stamp), PL-117 (attachments follow the document) | 20–25 | 23 | the storage gate for files (Controller) |
| 6 | **Procurement planning** | PL-22, 24, 25, 26, 28, 119, then PL-04, 12, 13 (realignments as documents) | 70–80 | 14 | the BAC confirms it will prepare the FY 2028 indicative PPMP in ATLAS; the owner's decision on the deferred safeguards |
| 7 | **ACIC and bank types** | PL-51 (DBP only), PL-47–50 (filled automatically; removal switches locked) | 8–10 | 9 | COA and the bank in writing |
| 8 | **RFQ and financial statements** | PL-29 (with PL-05), PL-92, 94 | 30–35 | 6 | nothing |

**Wait for CBSUA (6 rows):** LMS-PL-06 (VLP migration: a sample export without personal data), LMS-PL-10 (the grading
policy; weights are university policy and must be frozen per term), LMS-PL-15 (what FTEES is, who runs it, an agreement
if it is not CBSUA's own), UIS-PL-33 and 44 (does ATLAS keep the laboratory high school's records? If not, SF10 goes
through Document circulation and the rows become Not ATLAS; PL-44 may be the request letter, not SF10), UIS-PL-35 (old
records: an "enter old records" grid per student, with a second person's check, counts as an import under the storage
gate).

**Timing:** the FY 2028 indicative PPMP is prepared early in 2027, so Batch 6 must start by about February to be used for
it; otherwise it waits a year. The Strategist's alternative puts it third, if the BAC confirms early.

## Where the members differ

- **Batch 1 contents.** The Controller would put the semi-expendable registers and PL-65 first; the Strategist and the
  Advocate would put the Learn items first (before the January go/no-go). The chair's order keeps the Learn items in
  Batch 1 and moves the registers to Batch 2, because PL-109 needs the two-step disposal.
- **Procurement planning: third or sixth.** Strategist: third if the BAC confirms. Architect and Controller: after the
  reports, and only once the owner decides the safeguards.
- **Document tracking and the storage gate.** The Controller would wait for the storage move (attachments are files);
  the Architect would build it on today's store. With PostgreSQL parked, the chair puts it fifth.

## Questions for CBSUA (from all rounds)

**Held by the owner (2026-12-09): saved for later, not sent yet.**

1. ACIC: will COA and DBP agree in writing to any field being hidden? Does DBP take the ACIC electronically?
2. Does the BAC prepare the FY 2028 indicative PPMP in ATLAS? How are emergency purchases handled against the APP rule?
3. Who approves budget realignments, and on what document?
4. Does the DPO approve logging when a student leaves an exam page?
5. What is FTEES, who runs it, and is there an API?
6. Can the old LMS (VLP) give a sample export without personal data?
7. The grading policy: do teachers set activity types and weights, or the university?
8. Which authority does the TOR's graduation remark cite (the Board of Regents resolution?)
9. Does ATLAS keep the laboratory high school's records (minors, DepEd SF10)?
10. The GWA certificate: which GWA (term, year, cumulative), and is F8 (the GWA on the public check) settled first?

## For the owner

1. Apply the four agreed status changes to the matrix (Missing 47 → 43)?
2. Approve **Batch 0** (the defects), then **Batch 1**?
3. Send the ten questions to CBSUA now, so Batches 3, 4, 6 and 7 are not held up?

## Owner's decisions (2026-12-09)

1. **The four agreed status changes are applied** to the matrix: UIS-PL-42, UIS-PL-50 and FMIS PL-65 to Partly, FMIS
   PL-17 to Not ATLAS. Counts now: Has 66, Configurable 15, Partly 123, **Missing 43**, Not ATLAS 22. The disputed
   proposals (LMS-PL-20, UIS-PL-53, PL-29, PL-92) are left as they were.
2. **Batch 0, then Batch 1, are approved.**
3. **The ten questions for CBSUA are saved for later**, not sent.

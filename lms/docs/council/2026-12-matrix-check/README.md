# Council: check of the updated CBSUA compliance matrix

**Date:** 2026-12-12. **Mode:** review; the agreed changes were applied the same day.

**Asked by the owner:** "Build an updated compliance matrix and have council check."

**Panel (6):**
- Skeptic: tried to prove every Has and Configurable row wrong, hardest on the six rows built on 2026-12-09.
- Controller: the 120 FMIS rows and the fees chain.
- PeopleOps: the 67 HRIS rows.
- Architect: the 82 LMS, UIS and cross-system rows, and the links between tabs.
- Guardian: law, regulation, records and the owner's decisions across all three tabs.
- Advocate: the client workbook as CBSUA's offices will read it: how-to flows, labels, change log.

Each member checked the rows against today's code, ran the demo where it mattered, and judged each row against the
defects found by the whole-application review of 2026-12-11. The rule was: a defect that makes the row's claim untrue
moves the row to Partly; a defect in something the row rightly says exists stays as "a fix pending" in the row's text.

The members' rounds are kept out of this repository: they cite the review's security findings, which stay private until
fixed. This page carries the outcome only.

## Verdict

The matrix holds. Every count table matched its rows before the check, and the workbook's statuses matched the matrix
row for row. Four rows claimed more than ATLAS does today and move from Has to Partly. About sixty rows keep their
status but needed their text corrected: things that have since been built, claims a little wider than the code, legal
citations that have changed, and defects that are now named on the row as fixes pending.

**Missing stays at 37.**

## Status changes (applied)

| Row | Was | Now | Why | Members |
|---|---|---|---|---|
| UIS-PL-06 (prerequisites) | Has | Partly | Enrollment checks prerequisites against Learn's grades only. Credited subjects, completed INCs and grade corrections on the student's record are not counted, so a credited transferee can be refused and a corrected grade is not seen. One source of truth for "passed" is planned. | Architect, Guardian, Skeptic |
| UIS-PL-01 (student master records, access by role) | Has | Partly | Access by role is wider than each role needs (deans see the whole campus, not their college), and an access rule between campuses is being tightened. | Guardian; Skeptic agreed the text was untrue |
| UIS-PL-53 (TOR deficiency remarks) | Has | Partly | The remarks follow the student's current type, so a Continuing student (the default) prints none, and a change of type is not yet in History. What CBSUA means by the request is still to confirm. | Skeptic; the chair agreed |
| HRIS PL-067 (no leave without credits) | Has | Partly | Only the credits of the year the leave starts are checked, so leave over New Year can take the next year's credits below zero; holidays are charged as leave days. | Skeptic; the chair agreed (PeopleOps preferred a note) |

**Considered and kept at Has, with a fix-pending note:** HRIS PL-037 (the same leave check, but it is a prompt and it
does prompt), FMIS PL-53 (the yearly unreleased-checks report is right if it is run before that year's stale checks
are voided), FMIS PL-52, PL-27, LMS-PL-18, LMS-PL-20, HRIS PL-047 and PL-060, and the Finance rows named below.

**Counts after the changes:**

| Tab | Has | Configurable | Partly | Missing | Not ATLAS | Total |
|---|---|---|---|---|---|---|
| HRIS | 26 | 3 | 32 | 0 | 6 | 67 |
| FMIS | 25 | 5 | 52 | 27 | 11 | 120 |
| LMS | 6 | 2 | 7 | 6 | 0 | 21 |
| UIS | 11 | 5 | 35 | 4 | 5 | 60 |
| Cross-system | 0 | 0 | 1 | 0 | 0 | 1 |
| **All** | **68** | **15** | **127** | **37** | **22** | **269** |

## Text corrections (applied)

- **Print on twelve Finance report screens is being fixed.** The reports work on screen; the browser's own print
  (Ctrl+P) prints them with their print layout, and eight of the twelve also export CSV. Rows, how-to flows and the
  change log no longer offer the Print button on those screens until it is fixed (PL-52, PL-53, UIS-PL-38, UIS-PL-51
  and others).
- **Built since the text was written:** the HRIS introduction (IPCR, learning and development, rewards and the
  clearance now exist), PL-042 escalation, theme 3, the unreleased-checks line in the missing-forms list, the two-step
  disposal (PL-109), the PL-27 "planned" note, and themes 1 and 8 in the academic tab.
- **Claims wider than the code:** UIS-PL-11 (only the submitter of a fee schedule is refused approval; the rule is being
  tightened), UIS-PL-48 (some profile changes are not yet in History), PL-77 (most modules have no undo), PL-07
  (remittance fixes pending), LMS-PL-18 (an Excel sheet with one question per row is not read; text is pasted, not
  uploaded), LMS-PL-20 (a blank score is left out of the running %: type 0 for an absent student), PL-27 (the APP
  reference is typed, not checked against an APP), PL-005 (deleting an employee is for records made by mistake;
  offboarding goes through the clearance), UIS-PL-53's screen labels.
- **One source of truth for "passed":** UIS-PL-04, 05, 07, 10, 14, 21, 54 and LMS-PL-13 now say that credits, INC
  completions and grade corrections reach the record but not Learn; a new line in the gaps table.
- **Fixes pending named on their rows:** Finance (PL-06, 07, 56, 82, 89, 100, 102, 105, 118; UIS-PL-29, 39), People
  (PL-009, 025, 037, 040, 047, 057, 060) and Learn (LMS-PL-21). People's payroll arithmetic, the year-end tax, the
  last pay of a leaver and the attendance lock are new lines in the HRIS gaps table.

## Law and regulation

- **BIR:** the alphalist of employees goes with the annual 1604-C, not the monthly 1601-C. ATLAS makes no year-end tax
  adjustment and issues no BIR 2316 yet (PL-009).
- **GAM:** the ADA Disbursement Journal is Appendix 52, not one of Appendices 1–4; the bank reconciliation statement is
  Appendix 80 for MDS accounts and 81 for AGDB accounts.
- **RA 11984** bars refusing exams to disadvantaged students over unpaid fees but keeps the school's power to withhold
  records and credentials. The matrix had cited it as limiting withholding; corrected in conflict 7 and the DPO
  question.
- **CSC, 2026:** agency memoranda cite CSC MC No. 05, s. 2026 (a revised Personal Data Sheet) and CSC MC No. 01, s.
  2026 (Wellness Leave: five days a year, not cumulative, forfeited at year end). Both are recorded as "to confirm
  against the circular"; the date format of the new PDS is not stated until it is.
- **Data privacy:** NPC Circular 16-01 was repealed by NPC Circular 2023-06. The matrix cites neither; any new text should cite 2023-06.
- Every other GAM appendix, RA 10931, the CSC leave rules, EO 64's tranches and RA 12009 were checked and are right.

## Workbook

- A 2026-12-12 line in the change log; the 2026-12-09 lines corrected (Learn and the record do not "always agree";
  Print on unreleased checks).
- How-to flows corrected for PL-52, PL-53, UIS PL-38, PL-48, PL-53 and LMS PL-20; PL-060 tells HR to turn off the
  person's sign-in after the clearance until ATLAS does it.
- Owner decisions brought up to date (decision 3 built; the 2026-12-09 decisions).
- Existing questions corrected for the PDS revision, the Wellness Leave circular and RA 11984. **No new questions were
  added:** the owner is holding the ten new questions, and the three "confirm the default" questions the Advocate
  proposed are held with them.
- New how-to flows for HRIS PL-037, PL-052, PL-065 and PL-067. Still open: about 30 older Has and Configurable rows
  have no how-to flow. PL-033 got none: the Add employee form always proposes the next `EMP-` number and ignores a
  changed numbering format, so its "a number is given if left blank" cannot be shown from the screen (a fix pending).
- HRIS PL-041 left the Declined list: a row is never Has and Declined at once, so its note now reads "Redesigned".
- The ATLAS issues sheet gains two People lines: no holiday list in payroll or leave, and a split pay period paying
  each part in full; no year-end tax adjustment or BIR 2316.

## For the owner

1. **PL-119: decided 2026-12-12, block.** A PR that goes over the office's PPMP balance is blocked, with no warn or
   off setting; the way out is an approved PPMP or APP amendment. The row's text now says so. Not built: it needs PPMP
   planning (PL-28) first.
   **Head-of-office signatory (PL-37, 41, 46): decided 2026-12-12, "Noted by" only.** The head of office is added
   as a "Noted by" slot, never in place of the certifying officer the form names; the name is kept as it was at
   signing. The rows now say so. Not built: the reports themselves (PL-36, 39, 44) come first.
2. **Held questions.** Thirteen questions are now waiting: the ten from 2026-12-09 and the Advocate's three.
3. **The fixes behind the four Partly rows** are in the whole-application review's batches (Learn and Academic, people
   and payroll, security); none is built without your approval.

# Council brief: cross-reference review of the CBSUA compliance matrix

**Date:** 2026-11-29.
**Mode:** review only. Nothing is built or changed in the app. The owner asked: "have council take a look at the matrix. cross reference everything for now."

## What exists

The 269 end-user requests from CBSUA (HRIS 67, FMIS 120, LMS 21, UIS 60, cross-system 1) are mapped against ATLAS in:
- `../../2026-11-cbsua-requests/matrix/hris.md`, `fmis.md`, `academic-lms.md`. Each row has: ID, area, request, status (Has, Configurable, Partly, Missing, Not ATLAS), where in ATLAS, what would meet it, and effort.
- The client workbook generator, `lms/scripts/cbsua-requests-workbook.py`. It holds:
  - `HOW_TO`: the step-by-step flows given to the client;
  - `UPDATES`, `DECLINED`, `DECISION`, `NEW_MODULE`: the council plan per item;
  - `FORM_TEMPLATES`: 59 CBSUA forms, tags CBSUA-T-NN;
  - `CHANGES`: the change log;
  - `BUILD_QUESTIONS`: the questions for CBSUA's offices;
  - `OWNER_DECISIONS`.

  Read it as data; do not run it.

Current totals: Has 61, Configurable 21, Partly 112, Missing 54, Not ATLAS 21.

## What happened since the first council (2026-11-25)

**Built** (see `git log --oneline 7a08c40..HEAD`):
- **Recruitment:** PL-003/004, 014–016, 018–023, 025, 053.
- **School branding** and **Register account**.
- **Document circulation,** and a built-in **forms catalog** of 59 forms with tags T-NN. These are awaiting files that the school's admin uploads; screens show "Get the form" (`shared/form-catalog.js`).
- **Fees and free higher education:** UIS PL-11, 26, 28, 29, 38, 39, 51.
- **Enrollment workflow fixes:**
  - grades post only for students who are officially enrolled;
  - no order of payment before the FHE decision;
  - fuller registration;
  - document payments go through the cashier;
  - holds (UIS PL-52).
- **A security and QA pass.**
- **A matrix review** (2026-11-29) that corrected 56 out-of-date rows.

**Owner decisions:**
- Forms to be printed go through Document circulation, as in the ERP; there are no document templates for now. Form-only items are Configurable.
- PL-004 was redesigned.
- PL-040 (the MERF) stays Missing until the owner decides.

**Open issues from the workflow review:** `scratchpad`-only. The summary is below; the enrollment ones are now fixed.
- Hiring and appointment:
  - an applicant can be Selected without ratings or documents;
  - a faculty hire becomes a Staff account;
  - pay starts at the effective date instead of the assumption date;
  - a new employee record has no TIN, GSIS, PhilHealth or Pag-IBIG number;
  - a draft payroll run blocks a promotion only at the last step;
  - pay is not prorated mid-period;
  - the Learn account is not moved with a campus transfer.
- Leave and attendance:
  - leave types are not CSC-aligned;
  - there is no supervisor recommendation on leave;
  - there is no CSC Form 48 DTR print.
- Notifications are bell only.
- Finance: no PPMP, APP, RFQ or NOD (already Missing in the matrix).

**The first council's conditions** are in `../../2026-11-cbsua-requests/README.md` and `../../2026-11-cbsua-modules/README.md`:
- storage moves to `node:sqlite` before real volume;
- separation of duties;
- the F1–F9 ATLAS defects;
- Academic and Finance are "not yet".

## The task: cross-reference everything

Each member takes their slice and their lens, and checks the matrix against **every other source**:
1. **Matrix ↔ code:** does each status hold? Cite file:line.
2. **Matrix ↔ CBSUA's own wording:** does what ATLAS does actually answer what the office asked, or only something near it?
3. **Matrix ↔ the how-to flows and the guides** (`lms/docs/guides/`).
4. **Matrix ↔ the forms:** `FORM_TEMPLATES` ↔ `shared/form-catalog.js` ↔ the items each form answers ↔ the screens with "Get the form".
5. **Matrix ↔ the open workflow issues:** is each issue reflected in the right row's status or text?
6. **Matrix ↔ the questions for CBSUA:** does every open or "to confirm" item have a question? Are any questions already answered or stale?
7. **Matrix ↔ the first council's conditions and the owner's decisions:** met, partly, or still open?
8. **Across tabs:** dependencies (e.g. UIS fees ↔ FMIS collections PL-103/118), duplicates, contradictions, consistent effort and status wording.

## Members, slices and lenses

| Member | Slice | Lens |
|---|---|---|
| Skeptic | Every **Has** and **Configurable** row (82), all tabs | Is it really met? Over-claims, weak evidence, "met in spirit" claims. |
| Architect | Cross-tab dependencies; forms catalog ↔ workbook ↔ code; data model | Consistency, duplicates, hidden coupling, what one build would close across tabs. |
| Guardian | Every row with a legal or regulatory angle (COA, CSC, DBM, CHED, BIR, RA 10931, RA 12009 procurement, the Data Privacy Act) | Compliance claims, "to confirm" items, declined items, the first council's conditions. |
| Advocate | How-to flows, guides, the questions sheet, the open workflow issues | Would an office using the workbook succeed? Is every open issue on the matrix? |
| PeopleOps | HRIS rows (67) | CSC and HR practice; "To meet it" and effort; priority. |
| Controller | FMIS rows (120) | COA, GAM and DBM practice; "To meet it" and effort; priority; the UIS fees ↔ FMIS links. |

## Rules
- **Review only.** Do not edit the matrix, the script or the app. Write only your own round file:
  `lms/docs/council/2026-11-cbsua-matrix-review/rounds/r1-<your-name-lowercase>.md`.
  If writing it is refused, return the full text as your answer instead.
- No personal names (offices and roles only); the repository is public. No security-test details.
- Be concrete: item IDs, file:line, the exact correction ("status → X; Where → '…'").
- About 800–1,200 words, ending with:
  - **Corrections:** a table of row, current, proposed and why;
  - **Gaps:** issues not on the matrix;
  - **Your top 5 actions**, in order.

# Round 1: Advocate (what the offices receive and use)

**Slice:** `HOW_TO` / `EXTRA_HOWTO` / `form_flow`, `BUILD_QUESTIONS` and the matrix question sections, the guides, and the open workflow issues.
**Method:** I parsed the matrix and the script as data (with `ast`, without running it). I checked 170 button and screen labels from the how-to flows against `public/js`, `server` and `shared`, and the 22 guide headings the flows cite against `docs/guides/`.

## 1. Do the how-to flows exist, and do they match the guides and screens?

**What is right.** All 170 labels exist in the app, apart from two that are worded a little differently on screen ("N dates are missing", "Total 100%"). All 22 cited guide headings exist. The recruitment, fees and Document circulation flows are accurate and can be followed.

**Coverage.** There are 44 `HOW_TO` keys and 2 extra flows. **48 of the 82 Has and Configurable rows have no how-to.** The ones that hurt most are the 10 **Configurable** rows, because the council plan for them says "set it during onboarding" and gives no steps:
- HRIS PL-038 and PL-062;
- FMIS PL-02, 11 and 75;
- LMS PL-08 and 09;
- UIS PL-17, 20 and 48.

The guides already cover each of these, so one line pointing to the guide would do. The 38 Has rows without a flow are mostly "shown in the demo" items (FMIS PL-16, 27, 68 and others). Each needs only a one-line pointer.

**Mismatches that would make an office fail:**
- **UIS PL-52, step "Optional (Settings -> Holds)".** No such screen exists. The setting is **Academic → Settings → Enrollment workflow → "A hold hides the student's grades"** (`public/js/academic/views/settings.js:64-68`). The registrar guide (`registrar.md:244`) uses the right path.
- **HRIS PL-036 and PL-044 (`form_flow`).** The flow says "download it, then print and fill it". Leave and remote work are filed **in ATLAS** (`employee.md:84-93`), so an employee who follows the workbook files on paper and HR never sees the request. The flow should start with "File it in People → Leave & requests → File a request; the form is the paper copy to sign".
- **FMIS PL-34 and PL-35.** The flow only uploads the T-22 form. It never says how the void is recorded: Finance → Disbursement vouchers → the DV → **Void payment**. The matrix's Where column for PL-34 also says "**Upload a form** … form code CBSUA-T-22". Following that creates a second entry next to the T-22 row that is already in the catalog. It should say "Upload the file on the T-22 row".
- **UIS PL-38 and PL-51.** The two flows are identical. Neither gives the blocked state: **Make it** waits until free higher education is decided (`registrar.md:338`). This is the first place a registrar will get stuck. Neither has a Help line either; it should point to the Cashier guide, "Receive a payment on an order of payment". UIS PL-26, 29 and 39 also lack Help lines. PL-29 should add "the student needs a Program before Assess".
- **HRIS PL-025, step 5 "pick the Account type".** The list offers only Staff, HR or payroll, and Staff is the default (`public/js/hris/views/appointment.js:143`, `server/appointment.js:526`). A faculty hire cannot become a Teacher here, and the flow does not say so.
- **The plan note on the 9 form-only Configurable rows** says "Already an admin setting in ATLAS". It should say "Upload the office's form in Document circulation".
- **Guide names.** The Help lines say "HR guide" and "Admin guide" / "Administrator guide", but the Help screen shows titles such as "Running HR in ATLAS People". Use the titles people see on screen.

## 2. Are the open workflow issues on the matrix?

| Issue | Where it belongs | On the matrix today? |
|---|---|---|
| Selected without ratings or documents | PL-015, PL-021, PL-025 | **No.** PL-025 is plain Has. |
| A faculty hire becomes a Staff account | PL-025, LMS-PL-01 | Only partly: LMS-PL-01 says HR creates only HR-side accounts; PL-025 says nothing. |
| Pay starts at the effective date, not the assumption date | PL-025, PL-057 | **No.** |
| The new employee record has no TIN, GSIS, PhilHealth or Pag-IBIG number | PL-025, PL-057 | **No.** Only BUILD_QUESTIONS asks "which fields should HR fill". |
| A draft payroll run blocks a promotion only at the last step | PL-025 | **No.** |
| Pay is not prorated mid-period | No row (PL-039 covers leave proration only) | **No.** |
| The Learn account does not move with a campus transfer | PL-057 | **No.** PL-057 says "Learn accounts link to employees", which overstates it. |
| Leave types are not CSC-aligned | PL-038 | **Contradicted:** the row is **Configurable**, yet its own text names the SPL clash and the missing Forced Leave rule (F3). |
| No supervisor recommendation on leave | PL-042 | Yes: "no recommending step". |
| No CSC Form 48 DTR print | No row; only F9 | **No.** It also has no form tag. |
| Notifications go to the bell only | PL-065, PL-053, PL-015 | **No.** Only PL-061 says "ATLAS sends no email". External applicants learn of stage changes only if they sign in. |
| PPMP, APP, RFQ, NOD | FMIS PL-04, 05, 22–28 | Yes (Missing). |

**UIS PL-52 contradicts itself.** The row is **Has (setting)**, and the change log says so. But the item is still in `DECLINED` (`cbsua-requests-workbook.py:41`), so its plan cell and the "Declined & decisions" sheet show **Declined / redesigned**, with a note that says hiding grades is *not* offered. The `OWNER_DECISIONS` entry still asks the owner to "decline the six requests … hiding grades for unmet requirements" (line 610). `DECLINED` actually holds 10 items.

## 3. The questions for CBSUA

There are 156 rows: 72 from `BUILD_QUESTIONS` and 84 from the three matrix sections. The structure works against the offices:
- **84 rows have an empty "Ask" column** (`qrow(area, ids, '', …)`, line 601). An office head cannot filter for "my questions".
- **About 8 rows are only headings.** The parser turns "PL-038, PL-039 Leave policy:" and FMIS "1. Fund codes:" into rows of their own.
- **The Area column uses five names for the same things:** HRIS, UIS, LMS, Academic and "LMS / UIS".

**Duplicates (about 25 rows):**
- Order of payment print: BUILD 506 and academic Q8.
- Fee schedule, FHE rules, the officially-enrolled rule and the UniFAST samples: BUILD 502–505 and academic Q7.
- Holds: BUILD 496 and academic Q13.
- PSIPOP sample: BUILD 555 and HRIS PL-014.
- Appointment papers: BUILD 515 and PL-025.
- Merit selection plan: BUILD 522, 523 and 529, and PL-018/021/066.
- The 365-day applicant account: BUILD 564 and PL-003.
- 2 MB and Word/Excel uploads: BUILD 525 and PL-006/007.
- The PDS revision and date format, asked three times: BUILD 516 and 547, and PL-017/030.
- Applicant checklists: BUILD 525 and 548.
- Probation: BUILD 508 and PL-052/034/053.
- Form samples: BUILD 507 already asks for every form on the templates sheet, so the per-form sample requests in HRIS (PL-001, 024/026/036, 050/051, 054–058, 060), FMIS Q2, Q7, Q13 and Q15, and academic Q1–3 repeat it.

**Stale questions:**
- Academic Q13 ("which requirements lock a student's grades"). It was written for the old declined design; BUILD 496 replaces it.
- HRIS PL-001 ("forms that must print on Legal"). Uploaded forms keep their own paper size.
- HRIS PL-036 (the leave form sample). It is now a Document circulation upload, covered by BUILD 507.
- BUILD 543 (sign-up fields). Already built; recast it as "confirm the default".

**Tagged to the wrong item:**
- The seat-request question is tagged LMS PL-12, which is the class record.
- The Create Student Account fields question is tagged UIS PL-39, which is FHE; it belongs to "Student registration".

**Open items with no question:**
- FMIS PL-103: should Accounting recognise a receivable at assessment, and the UniFAST share as due from CHED?
- UIS PL-01: the master-file fields at import.
- PL-005: the list of separation reasons.
- PL-025: which account type a faculty hire should get, and whether pay starts at assumption. The second is asked only indirectly by BUILD 519.

**Is 156 too many?** Yes. HR alone has about 70. **Proposal:** one packet per office, each in three parts:
1. **Send us** (samples and files), as a single checklist.
2. **Confirm the default**: "ATLAS does X. OK, or change it to ___".
3. **Decide**: policy questions.

Mark each row *Before pilot* or *Later*. After merging the duplicates, the packets come to roughly:
- HR: about 30;
- Registrar: about 15;
- Accounting, Cashier and Budget: about 22;
- Supply and BAC: about 6;
- UniFAST focal person: 3;
- DPO and legal office: one decisions pack of about 10;
- University (focal persons, branding files, accepting the declines): 4.

## 4. Can a non-technical office head read it?

- **114 of 269 "Where in ATLAS today" cells contain code**, such as `server/numbering.js`, `POST /api/finance/prs`, `pendingByLine` or `@page psipop`:
  - HRIS: 33 of 67;
  - FMIS: 42 of 120;
  - Academic: 39 of 82.

  `clean()` strips the backticks but keeps the text.
- **UIS PL-11's "What is needed" is stale and technical.** It says "Remove the administrator's exception … (server/fees.js:290)", but the exception is already gone (`server/fees.js:296-297`: "administrators included").
- **The "Open decisions (LTDC)" sheet is built into the client workbook and removed by hand.** It holds AWS, server and session-container notes. One missed step sends it to CBSUA.
- **Acronyms are fine.** The offices use ORS, JEV, PSIPOP and FHE themselves. Code is not.

## Corrections

| Row | Current | Proposed | Why |
|---|---|---|---|
| UIS PL-52 plan | In `DECLINED`: "Declined / redesigned", note "not the student's view of own grades" | Remove from `DECLINED`; plan "No build needed (setting; DPO to confirm)" | Status is Has; a setting hides grades |
| `OWNER_DECISIONS` line 610 | "decline the six … hiding grades" | List the items in `DECLINED` now, without UIS PL-52 | Stale, and the count is wrong |
| UIS PL-52 how-to | "Settings -> Holds" | "Academic → Settings → Enrollment workflow → A hold hides the student's grades" | That screen does not exist |
| HRIS PL-038 | Configurable | **Partly**. Where: add "SPL code already used by Solo Parent Leave; no Forced Leave rule (F3); leave types not CSC-aligned" | It cannot be fully configured today |
| HRIS PL-025 | Has, wording to replace | "Has (papers)". Where: add "Open: Selected possible without ratings or accepted documents; account type only Staff/HR/payroll; pay from the effective date; no TIN/GSIS/PhilHealth/Pag-IBIG on the new record; a draft payroll run blocks only at the last step" | These workflow issues are missing from the matrix |
| HRIS PL-057 | "Learn accounts link to employees" | Add "a campus transfer does not move the Learn account; pay is not prorated mid-period" | Overstated |
| HRIS PL-015, PL-053, PL-065 | Bell implied | Add "bell only; no email or SMS (see PL-061)" | Applicants and heads who do not sign in miss them |
| UIS PL-11 What is needed | "Remove the administrator's exception (server/fees.js:290)" | Delete the sentence | Already fixed; contains a file path |
| FMIS PL-34 Where | "Upload a form … form code CBSUA-T-22" | "Upload the file on the T-22 row (already listed)" | Creates a duplicate |
| HOW_TO HRIS PL-036, PL-044 | "download … print and fill" | Start with "File it in People → Leave & requests → File a request" | Risk of filing twice, or only on paper |
| HOW_TO FMIS PL-34, PL-35 | Upload only | Add "Disbursement vouchers → the DV → Void payment" | The void is never recorded |
| HOW_TO UIS PL-38, PL-51 | No blocked state, no Help line | Add "Make it waits until FHE is decided"; add a Help line to the Cashier guide | First dead end |
| Plan note, 9 form-only rows | "Already an admin setting" | "Upload the office's form in Document circulation" | Misleading |
| BUILD question "seat requests" | Item LMS PL-12 | "Learn seat requests" | Wrong item |
| BUILD question "Create Student Account fields" | Item UIS PL-39 | "Student registration" | Wrong item |
| Academic Q13 (holds) | Present | Delete; keep BUILD 496 | Stale |

## Gaps (issues not on the matrix)

1. Pay is not prorated mid-period (no row).
2. The Learn account does not move with a campus transfer.
3. There is no CSC Form 48 DTR print. F9 covers it, but there is no matrix row and no form tag; add a reference-layout tag.
4. Notifications are bell only (no email or SMS), across recruitment, due dates and leave.
5. 48 Has and Configurable rows have no how-to.
6. 84 questions have no addressee.
7. There are no questions for FMIS PL-103, UIS PL-01, PL-005 separation reasons, or the account type for faculty hires.
8. The internal LTDC sheet ships inside the client workbook.

## Top 5 actions

1. **Fix UIS PL-52 everywhere:** `DECLINED`, the plan note, `OWNER_DECISIONS` and the how-to path. A client should never see "Declined" next to "Has".
2. **Put the open workflow issues on the matrix:** PL-038 → Partly; add the gap text to PL-025, PL-057, PL-015, PL-053 and PL-065; add the four gap items above.
3. **Rebuild the questions sheet as office packets.** Fill "Ask" on all rows; merge the about 25 duplicates and remove the stale questions; drop the heading-only rows; use Send / Confirm / Decide; mark *Before pilot*. Target about 105 rows, none for "everyone".
4. **Complete the how-tos.**
   - First, one line each for the 10 Configurable rows.
   - Next, correct PL-036/044, FMIS PL-34/35 and UIS PL-38/51/29 as in the table, with the blocked states and Help titles as they appear on screen.
   - Then one-line pointers for the 38 Has rows.
5. **Make the workbook readable to offices.** Move code references out of "Where" into an internal column or the markdown only. Generate the LTDC sheet as a separate internal file.

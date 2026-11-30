# Council: cross-reference review of the CBSUA compliance matrix

**Date:** 2026-11-29. **Mode:** review only. **Applied 2026-11-30:** the owner accepted the council's suggestions ("apply the corrections with council suggestions"); see [Owner's decisions, 2026-11-30](#owners-decisions-2026-11-30) and the [record of what was applied](#what-was-applied-2026-11-30).

**Panel (6):**
- Skeptic: every Has and Configurable row.
- Architect: cross-tab links, forms chain, data model.
- Guardian: law and regulation, first-council conditions.
- Advocate: how-to flows, guides, questions.
- PeopleOps: the 67 HRIS rows.
- Controller: the 120 FMIS rows and the fees chain.

The brief is in [rounds/brief.md](rounds/brief.md); each member's round is in [rounds/](rounds/).

## Verdict

The matrix is honest about what ATLAS has. About 60 of the 82 Has/Configurable rows hold as written, and 119 of the 120 FMIS statuses hold against the code. All 170 button and screen labels in the how-to flows exist, and the 59 forms agree on tag and kind between the workbook and the app.

Its weaknesses are three:
1. A handful of rows say more than the code does.
2. The open workflow issues (hiring, leave, payroll, notifications) are not on the matrix.
3. The client workbook is hard for offices to use: 48 usable rows have no how-to, 156 questions are not grouped by office, code paths appear in client columns, and the internal LTDC sheet ships inside the client file.

And one thing the matrix cannot show: **"Has" is not "ready to go live".** The first council's gates (storage, separation of duties, F1–F9) are still open.

## Status changes

**Agreed (two or more members):**

| Row | Now | Proposed | Members |
|---|---|---|---|
| HRIS PL-038 (leave types) | Configurable | Partly: Forced Leave cannot be set; the SPL code is taken by Solo Parent Leave | Skeptic, Guardian, Advocate, PeopleOps |
| HRIS PL-001 (legal/landscape prints) | Configurable | Partly: the budget forms are ATLAS's own prints; no paper size is set | Skeptic, Architect |
| HRIS PL-026 (headers) | Configurable | Partly: ATLAS's own prints have no letterhead (same need as UIS-PL-50) | Skeptic, Architect |
| UIS counts table | Has 12, Missing 8 | Has 13, Missing 7 (the rows' own count) | Skeptic, Architect, Guardian |

**Proposed by one member, no objection:**

| Row | Now | Proposed |
|---|---|---|
| HRIS PL-062 | Configurable | Partly (PeopleOps): no campus or hire-year part in employee numbers. |
| HRIS PL-036 | Configurable | Partly (Skeptic): the on-screen request prints no CSC Form 6, so offices risk filing twice. The Guardian would keep Configurable but add a built-in Form 6 print. |
| FMIS PL-34 | Configurable | Partly (Skeptic): CBSUA asked for a cancelled-checks *report*; T-22 is PL-35's form. |
| FMIS PL-15 | Has | Partly (Architect): the payroll ORS is one fund per run, one allotment per class; several PAPs are not split. |
| HRIS PL-029 | Has | Partly (Skeptic): not yet walked through with users. |

**Split, for the owner:**

| Row | Positions | Council's suggestion |
|---|---|---|
| UIS-PL-52 (unmet requirements hide grades) | Skeptic: Configurable, because hiding is an off setting and Learn's running % still shows. Guardian: Has for *document holds* (the redesigned alternative), with grade hiding locked off until the DPO answers. Advocate and Architect: remove it from `DECLINED`, because the workbook now shows Has and "Declined" at once. | Has (holds). Grade hiding stays declined and locked off pending the DPO; the setting is hidden until then. |
| FMIS PL-27 (PR without an APP) | Controller: Missing, because RA 12009 allows no procurement outside the APP. Guardian: keep "Has as asked" but default to warn and note the conflict. | Missing, with a typed APP reference required until PPMP/APP exists. |
| HRIS PL-025 (appointment papers) | Guardian: Partly. Skeptic, PeopleOps and Advocate: "Has (papers)" with the open defects written into the row. | Has (papers), with the defects listed, until the hiring fixes land. |

## Text corrections, agreed

- **UIS-PL-11 and theme 7:** delete "remove the administrator's exception (`fees.js:290`)". It was fixed today (all six).
- **HRIS PL-018, 021, 022, 025, 057, LMS-PL-01/07:** write in the open hiring defects:
  - Selected is possible without ratings or documents;
  - a faculty hire gets a Staff account;
  - pay runs from the effective date;
  - no government IDs on the new record;
  - a campus move skips the Learn account.
- **HRIS PL-014:** civil service eligibility prints blank; the date of last promotion cannot be typed.
- **HRIS PL-039:** balances reset yearly, with no carry-over or opening balances. PL-037 and PL-067 point to it.
- **HRIS PL-015, 053, 065:** notices are bell only, with no email or SMS.
- **FMIS PL-103, 118, UIS-PL-26, 28, 38, 51:** the Controller's collections notes:
  - online payments should go straight to Cash in Bank;
  - Accounting reviews RCD entries;
  - no administrator O.R. cancellation;
  - O.R. date order is checked;
  - the frozen, numbered UniFAST billing;
  - sponsor receivables;
  - refunds;
  - the Chief Accountant's designation of who issues orders of payment (GAM App. 28).
- **FMIS PL-82** (close through Revenue and Expense Summary), **PL-96** (SDO liquidations in the CDJ), **PL-98/101** (object-code NORSA/NBURSA), **PL-84** (App. 80 too).
- **fmis.md:43:** say the storage condition is unmet.
- **Effort de-duplication:** HRIS PL-009 / FMIS PL-105 is the same alphalist; mirror rows say "(in …)".
- **Workbook:**
  - remove UIS-PL-52 and LMS-PL-07 from `DECLINED`;
  - fix `OWNER_DECISIONS` (the decline count);
  - correct the UIS-PL-52 how-to path (Academic → Settings → Enrollment workflow);
  - make the plan note for form-only rows read "Upload the office's T-NN when it arrives";
  - `FORM_TEMPLATES`:
    - T-26 lists PL-47–51;
    - T-32 adds PL-04, 22, 28, 102, 113, 119;
    - T-16 is general, plus UIS-PL-52;
    - T-37: PTR/ITR are not printed;
  - put FMIS PL-29 and PL-102 in the procurement wave.
- **How-tos:**
  - PL-036 and PL-044 start "File it in People → Leave & requests". The paper form is not the way to file.
  - FMIS PL-34/35 add Void payment.
  - UIS-PL-38/51 add "Make it waits for the FHE decision".
  - Write the missing how-tos, first for the 10 Configurable onboarding settings.
- **Guides:**
  - `hr.md:860, 872` cites the Labor Code and a 3-day certificate; it should cite the CSC rules and 5 days.
  - `cashier.md:207` contradicts the order-of-payment flow.
  - `accountant.md:15`: the cashier's RCD also posts entries.
- **Questions:**
  - fix 2 mis-tagged questions;
  - delete the stale ones;
  - add the missing questions: FMIS PL-103 accrual or on collection; the faculty account type; PL-005 separation reasons; UIS-PL-01; the PDS date format (the 2017 form prints mm/dd/yyyy).

## Gaps the matrix does not show

| Gap | Raised by |
|---|---|
| **Storage gate:** one JSON file of 66 collections. The Finance rollback only covers `fin*` collections, so a failed receipt step can leave an order of payment marked paid. | Architect, Guardian, Skeptic |
| **Separation of duties in code:** administrators still hold every transactional permission (approve own leave and requisitions, cancel any O.R., delete a finalised payroll). No second person finalises payroll. | Guardian, Controller |
| **Audit logs trimmed** at 20,000 (Academic) and 30,000 (Finance) entries; grade postings and override reasons would be lost within a term. | Guardian |
| **Statutory rules are switches:** the FHE rules (residency accepts 0–5 extra years) and the leave rules sit in settings an admin can change, with no "prescribed" level. | Guardian |
| **CS Form 48 (DTR)** is on no row and not in the forms list. COA requires it monthly. | PeopleOps, Guardian, Advocate |
| **Leave ledger:** carry-over, monthly earning, opening balances, monetization, terminal leave; the CSC preset. | PeopleOps |
| **Salary changes:** NOSI and NOSA, mid-period proration, the service record as an output. | PeopleOps, Advocate |
| **Offices and identity:** four office lists, the head of office as free text, no supervisor link, no shared person record, account type not derived from the position. | Architect, PeopleOps |
| **Receivables:** assessments, FHE billing and sponsor grants are not booked; no refunds. | Controller, Architect |
| **Notifications:** bell only. | Advocate, PeopleOps |
| **Privacy:** exports of personal data are not logged; religion is still collected; the retention matrix is unsigned. | Guardian |

## Decisions for the owner

1. **Prescribed forms that ATLAS prints from its own records** (CSC Form 48 DTR, CSC Form 6 from a leave request, NOSI): are these built in like the PSIPOP? The council's view: yes. They are record prints, not the deferred document templates. Uploaded blank forms cannot carry ATLAS's data.
2. **UIS-PL-52 grade hiding:** lock it off and hide the setting until the DPO answers (council), or keep the off-by-default setting.
3. **FMIS PL-27:** Missing, with an APP reference required (council), or keep it as a warning.
4. **HRIS PL-025:** Has (papers) with defects listed (council), or Partly.
5. **Statutory settings:** add a "prescribed" level that locks rules set by law, starting with the FHE rules (council: yes).
6. **Client workbook:**
   - questions as one packet per office (Send us / Confirm / Decide; about 105 instead of 156);
   - plain words instead of code paths in client columns;
   - the LTDC sheet produced as a separate internal file (council: yes).
7. **PL-040 (MERF):** still open from before.

## Owner's decisions, 2026-11-30

The owner said: "apply the corrections with council suggestions". Each decision for the owner above is decided as the council suggested:

1. **Prescribed forms ATLAS prints from its own records** (CS Form 48 DTR, CSC Form 6 from a leave request, NOSI/NOSA) are built in as record prints, like the PSIPOP. They are not the deferred document templates. Planned, not built now. CS Form 48 has a form tag, T-71 (reference layout, People).
2. **UIS-PL-52:** grade hiding is locked off and its setting hidden until the DPO answers. Status: **Has (document holds, the redesigned alternative); grade hiding declined pending the DPO**. It leaves `DECLINED`. Built the same day: the server treats the setting as off whatever is stored and refuses to turn it on (400, *Declined pending the DPO's answer*); the settings screen and the Settings center no longer show it.
3. **FMIS PL-27 → Missing.** A PR must cite an APP line (RA 12009). Until planning exists, a typed APP reference is required; once on, it cannot be switched off. Planned, not built now.
4. **HRIS PL-025** stays **Has (papers)**, with the open hiring defects written into the row.
5. **A "prescribed" level for settings set by law**, starting with the FHE rules: decided, built in a later step (the gates).
6. **The client workbook:**
   - the questions are one packet per office (Send us / Confirm the default / Decide; Before pilot / Later);
   - plain wording, with no code paths in the client's columns (cleaned when the workbook is built; the md matrix keeps its evidence);
   - the internal LTDC sheet is generated as a separate internal file (`<out>-INTERNAL-LTDC.xlsx`), not inside the client workbook.

Still open: **PL-040 (MERF)**, decision 7.

### What was applied, 2026-11-30

- **Statuses:** HRIS PL-001, 026, 036, 038, 062 → Partly; HRIS PL-029 → Partly; FMIS PL-15 and PL-34 → Partly; FMIS PL-27 → Missing; the UIS counts set to the rows (Has 13, Missing 7). New totals: Has 58, Configurable 15, Partly 120, Missing 55, Not ATLAS 21 (269).
- **Text:** the corrections above and in the rounds' tables, the "Has is not ready to go live" note at the top of each matrix file and on the workbook's Summary, and a "Gaps found by the 2026-11-29 council" section at the end of each matrix file. CBSUA's 269 IDs are unchanged.
- **Workbook:** `DECLINED` without UIS-PL-52 and LMS-PL-07; how-tos for every Configurable row; the form-only plan note; `FORM_TEMPLATES` (T-16, T-22, T-26, T-32, T-37, T-11/13 notes, new T-71); RFQ and NOD in the procurement wave; 110 questions in ten office packets.
- **Guides:** the HR guide's leave rules (CSC Omnibus Rules on Leave), the cashier's order-of-payment answer, the accountant's review of system entries, and the hold setting removed.

## Recommended order of work

1. **Apply the matrix and workbook corrections** in one commit. Documentation only; half a day.
2. **The gates, before any real data:**
   - storage on `node:sqlite`, with one transaction across modules;
   - audit logs that are never trimmed;
   - administrators without transactional powers;
   - a second person to finalise payroll;
   - the "prescribed" settings level.
3. **Hiring pipeline, with offices and identity:**
   - a guard on Selected;
   - date hired = assumption;
   - Teacher account type for faculty;
   - government IDs asked and masked;
   - an eligibility field;
   - posting-period check;
   - supervisor link;
   - Learn follows campus moves.
4. **Collections hardening** (Controller, about 3 weeks):
   - online payments to Cash in Bank;
   - Accounting review of system entries;
   - O.R. date order;
   - frozen UniFAST billing;
   - receivables and refunds.
5. **CSC leave preset and ledger,** plus **CS Form 48 and Form 6 prints** (needs decision 1).
6. **Shared kits:** the reports kit (closes about 9 rows) and one numbering engine (about 7).
7. **The cashier's register pack** (8 rows), then **procurement planning** in four steps (office budgets → PPMP/APP → PR within the PPMP → RFQ to NOD), timed for the FY 2028 indicative PPMP in early 2027.

## Deferred by the owner, 2026-11-30: the safeguards (step 2)

The owner said "not yet; keep note of the safeguards for later". They are **not built**, and remain a condition before any real CBSUA data goes into ATLAS:

1. **Storage:** move to `node:sqlite`, with one transaction across modules. Today a failed receipt step can leave an order of payment marked paid.
2. **Audit logs that are never trimmed.** Today Academic keeps 20,000 entries and Finance 30,000.
3. **Separation of duties in code:**
   - administrators lose transactional powers (approving their own leave and requisitions, cancelling any O.R., deleting a finalised payroll);
   - a second person finalises payroll;
   - grades are approved and posted by different people.
4. **A "prescribed" settings level** that locks rules set by law, starting with the FHE rules (owner decision 5).
5. **The F1–F9 defects** from the first council.

Raise these again before the pilot, and before every build that adds new data.

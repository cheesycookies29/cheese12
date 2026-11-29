# Round 1: Guardian (compliance and privacy)

**Slice:** every matrix row with a legal or regulatory angle: COA (GAM, NGAS), CSC, DBM, CHED, BIR, RA 10931 and UniFAST, RA 12009, and the Data Privacy Act (RA 10173).
**Method:** each row checked against the code (file:line, paths relative to `lms/`), `DECLINED`, `DECISION`, `BUILD_QUESTIONS` and `OWNER_DECISIONS` in `scripts/cbsua-requests-workbook.py`, and the first council's conditions.
**Severity:** **Mandatory** means a fine, a disallowance or a breach of a council condition. **Strongly recommended** and **Advisory** are lower.

## Position

**Core recommendation:** the matrix is mostly honest about features. Its weak point is controls. Several rows marked Has rest on rules that the law fixes but that ATLAS stores as plain switches a single registrar, accountant or administrator can turn off. One declined request (UIS-PL-52) shipped as a setting. Before any of these rows is shown to CBSUA as compliant, the statutory switches need to be locked and the administrator taken out of transactional routes.

## Findings by regime

**Data Privacy Act**
- **UIS-PL-52: a declined item was built.** The council declined hiding grades (README §4), and the workbook lists it in `DECLINED` with the note "hold release of official documents, not the student's view of own grades". The code still ships "A hold hides the student's grades". The default is off, but the registrar can turn it on alone with `academic.settings` (`server/academic.js:268`, `:1114-1121`; `server/classroom.js:482`). Nothing asks for the DPO's decision. This conflicts with the right of access (RA 10173 §16(c)). **Mandatory:** lock the setting off until the DPO's decision is written down.
- **F8 is still open.** The public `/api/verify/:code` returns the student's full name and GWA (`server/academic.js:1049-1058`).
- **Religion is still collected** on the student profile (`server/academic.js:532`). The first council said to drop it (sensitive personal information, §3(l)).
- **Exports of personal data are not logged.** The CHED list, the FHE billing CSV and the Students CSV are built in the browser (`toCsv`) from `academic.view` reports (`server/academic.js:1214`). No purpose is asked and nothing is logged. Conflict #8's safeguard is applied to UIS-PL-36/46 only; it should cover UIS-PL-25/26/27 too.
- **Retention.** The applicant purge works (`server/recruitment.js:298`). But `applicantPurgeDays: 0` means applicants are kept forever (`shared/recruitment.js:151,160`), and the purge audit entry keeps the person's name (`recruitment.js:299`). The signed retention matrix is still only a question.

**RA 10931 and UniFAST**
- **UIS-PL-39 is marked Has, but the statutory rules are switches.** Citizenship, first degree, residency and "not disqualified" can each be turned off, and `extraYears` accepts 0–5 (`server/fees.js:106-116`; defaults in `shared/fees.js:272-277`). The registrar guide says so ("each can be switched off", `docs/guides/registrar.md:363`). The law allows one year beyond the program length. Theme 7 claims "RA 10931 coverage rules follow the law", which the code does not enforce. **Mandatory** before the first UniFAST billing.
- **One person controls the billing chain.** The registrar can override official enrollment (`fees.js:724`) and the FHE decision (`fees.js:652-658`), and also produces the FHE billing CSV. A UniFAST or COA audit expects a second check, for example by Accounting, before billing (**Strongly recommended**).
- **FMIS PL-103:** the receivable due from CHED/UniFAST needs COA's position on the accrual basis. The FMIS questions do not ask for it.

**CSC**
- **PL-025 over-claims.** An application can go to Selected from any stage, with no ratings or required documents (`server/recruitment.js:587-606`), although ORAOHRA requires the selection board's comparative assessment first. `hireDate` is set to the effective date, not the date of assumption (`server/appointment.js:530`). The wording is not yet CSC's, and the new record has no TIN, GSIS, PhilHealth or Pag-IBIG number. None of this appears on the row.
- **PL-038 is not Configurable.** A Forced Leave rule cannot be configured, and SPL is still seeded as Solo Parent Leave (`shared/leave.js:14`, F3).
- **CSC Form 6 (PL-036) and CS Form 48 (F9) are forms the law prescribes.** The owner's deferral of document templates should not apply to them: they should be built-in prints, as the PSIPOP is. F9's recorded fix ("on the document template engine", workbook `issues`) is now blocked by that deferral. Form 48 is on no matrix row and not in `FORM_TEMPLATES`.

**COA, GAM and DBM**
- The matrix's COA claims for PL-79, PL-71/78 and PL-30 match `DECLINED` and `DECISION`. **PL-48/49/50** propose "a column switch" without the condition that COA and the bank agree in writing, which is required for PL-47 and stated in `DECISION`.
- **Audit trails are trimmed, not only the settings log.** Academic's log keeps 20,000 entries (`server/academic.js:63`, `server/fees.js:50`) and Finance's 30,000 (`server/finance.js:102`). Grade postings, "posted anyway" reasons and hold overrides fill 20,000 entries within one CBSUA term. This is not in F1–F9.

**RA 12009 (procurement)**
- No row cites RA 12009. **PL-27** ("a PR can be created without an APP") is marked Has, but the procurement law requires procurement to be in the approved APP. The meaning of the request has to be confirmed (it is more likely a complaint about a missing control), and a default of "warn" (later "block") planned. The procurement wave (PL-05, themes 6–7) should follow RA 12009 and its IRR, not RA 9184.

**BIR and CHED:** PL-105 (compensation tax missing from the alphalist) is correctly Partly. PL-009 depends on government ID numbers that a new appointee's record lacks. UIS-PL-24 (documentary stamp) is correctly a decision.

## The first council's conditions

| Condition | Status | Evidence |
|---|---|---|
| Storage on `node:sqlite` before real volume | **Open** | `server/db.js:1-3` (one JSON file); no `node:sqlite` anywhere |
| Finance rollback snapshot replaced | **Open** | `server/api.js:1251,1260`: `finSnap` is still restored after an awaited handler fails |
| SoD: fee schedule (fixed today) | **Partly** | Self-approval is refused for everyone (`server/fees.js:292-293`), but the message names "an administrator" as an approver; `admin` holds `*` (`shared/roles.js:27`) |
| SoD: a second person finalises payroll | **Open** | `server/hris.js:807-813`: the person with `payroll.edit` who prepares the run also finalises it |
| SoD: approving and posting grades by different people | **Open** in code | `server/academic.js:702-706,730`: no check that the approver is not the poster or the teacher; it relies on default roles. Grade changes: **met** (`:814`) |
| SoD: administrators without transactional powers | **Open** | `shared/roles.js:27` (`*`); administrators are exempt from the own-record rule (`server/hris-leave.js:13-14`) and from the own-requisition rule (`server/finance-supply.js:357`); they can cancel any collector's O.R. (`server/finance-cash.js:545`) and delete a finalised payroll (`server/hris.js:836`) |
| F1 legal pay parameters | **Open** | `shared/settings-catalog.js:159-173`: plain settings, no circular, no second approver |
| F2 flexi undertime and grace | **Open** | `shared/calc.js:140-143`, `shared/gov-pay.js:304`, `settings-catalog.js:150` |
| F3 SPL, Forced and Wellness Leave, accrual | **Open** | `shared/leave.js:14` |
| F4 frozen Finance signatories | **Open** | `public/js/finance/views/print.js:12` reads the current settings |
| F5 one numbering engine | **Open** | `server/finance.js:106-111`: no check for numbers already used; `{MM}` resets the series |
| F6 ADA journal, App. 80 | **Open** | `shared/finance.js:525-530`: four journals |
| F7 change log capped | **Open** | `server/config.js:291` (5,000 entries), `:237` |
| F8 GWA on the public check | **Open** | `server/academic.js:1057` |
| F9 DTR (CS Form 48) | **Open** | no print; its planned fix depends on deferred templates |
| Academic "not yet" | **Holds** | `academicRecords` not in a table; grade SoD open; religion collected; no PIA |
| Finance "not yet" | **Holds** | snapshot, admin powers, retention matrix: all open; the §5 confirmations are not evidenced |

## The questions sheet

- **Missing questions:**
  - the APP rule under RA 12009 (BAC, PL-27);
  - the accrual basis and the CHED receivable (COA, PL-103);
  - who signs CS Form 48;
  - a data-sharing agreement for FTEES (LMS-PL-15);
  - whether Accounting holds for unpaid fees may block TOR release (legal office).
- **To reframe:** the residency question (UIS-PL-39) should state that the law fixes one year and ask only about summers and UniFAST practice.
- **Stale:** none found. The UIS-PL-11 "admin exception" text in the matrix is stale, but it is not a question.

## Corrections

| Row | Current | Proposed | Why |
|---|---|---|---|
| UIS-PL-52 | Has (setting off) | Has (document holds, the redesigned alternative). To meet it: "grade hiding declined pending the DPO; setting locked off" | `DECLINED`; README §4; `academic.js:268` |
| UIS counts (academic-lms.md) | Has 12, Missing 8 | Has 13, Missing 7 | The rows count 13 and 7; the totals then match the brief's 61 and 54 |
| UIS-PL-11 and theme 7 | "Remove the administrator's exception (`fees.js:290`)" | "Self-approval refused for all (`fees.js:292-293`); remove administrators as approvers" | Fixed today; the line moved |
| UIS-PL-39 | Has | Has. Where: "the statutory rules are switches (`fees.js:106-116`)". To meet it: lock citizenship, first degree and residency (+1 year) at the Locked level. S | RA 10931; theme 7 over-claims |
| HRIS PL-025 | Has | Partly. Add: Selected without ratings or documents; pay from the effective date; no government IDs; wording not CSC's. M | `recruitment.js:587-606`; `appointment.js:530`; ORAOHRA |
| HRIS PL-038 | Configurable | Partly (Forced Leave rule and SPL clash: F3). S | `leave.js:14`; CSC leave rules |
| HRIS PL-036 | Configurable, "later: S" | Keep. To meet it: "CSC Form 6 printed built-in from the request (credits certification, recommendation)" | Prescribed form; not a template |
| FMIS PL-48/49/50 | "A column switch" | "...only with the COA auditor's and the bank's written agreement" | `DECISION`; theme 3 |
| FMIS PL-27 | Has | Has as asked; meaning to confirm; conflicts with the APP rule; default "warn" | RA 12009 |
| FMIS PL-05, themes 6–7 | no legal basis cited | "Stages and modes per RA 12009 and its IRR" | The new procurement law |
| FMIS PL-65 | "Delete added accounts never posted to" | Align with `DECLINE_NOTE` ("hidden"), or change the note | Contradiction |
| Workbook F9 fix | "On the document template engine" | "Built-in CS Form 48 print, like the PSIPOP" | Templates deferred |

## Gaps (not on the matrix)

1. Academic and Finance audit logs are trimmed at 20,000 and 30,000 entries (`academic.js:63`, `fees.js:50`, `finance.js:102`).
2. CS Form 48 (DTR) is on no row and not in `FORM_TEMPLATES`.
3. Hiring issues are missing from PL-025, PL-009 and LMS-PL-01:
   - Selected without ratings;
   - a faculty hire becomes a Staff account;
   - pay starts at the effective date;
   - no government IDs on the new record;
   - no proration;
   - a draft payroll blocks a promotion only at the last step;
   - the Learn account is not moved with a campus transfer.
4. Administrator exemptions in transactional routes (see the conditions table).
5. There is no "prescribed level" (Locked / Concurrence / School) on any setting, so statutory rules are indistinguishable from preferences (`shared/settings-catalog.js`).
6. Exports of personal data are unlogged (UIS-PL-25/26/27).
7. One person controls the UniFAST billing chain.
8. Religion is still collected, and F8 is still open.
9. The retention matrix is unsigned; `applicantPurgeDays: 0` keeps applicants forever; the purge audit keeps names.

## Top 5 actions

1. **Lock the statutory switches (S, before any billing or live term):** the FHE rules, `holdsHideGrades` (off until the DPO decides in writing), and the F1 pay parameters. Each gets a prescribed level, and changes need a second approver.
2. **Correct the rows above today** (documents only), including the UIS counts and the stale `fees.js:290` text.
3. **Enforce separation of duties in code:**
   - take `*` away from administrators in Finance, payroll and grade routes;
   - check that the person who approves a grade sheet is neither the teacher nor the person who posts it;
   - a second person finalises payroll;
   - remove the administrator exemptions (`hris-leave.js:14`, `finance-supply.js:357`, `finance-cash.js:545`, `hris.js:836`).
4. **The storage gate as the first council set it:** `node:sqlite`, synchronous commits instead of `finSnap`, and append-only audit logs with no cap (settings, Academic, Finance), before any CBSUA data is imported.
5. **Send the extended DPO and legal pack:** holds (including Accounting holds), the GWA on the public check, dropping religion, the export log, retention (applicant purge included), a PIA for the PDS, the FTEES agreement. Also record an owner decision that prescribed forms (CSC Form 6, CS Form 48, the CSC appointment forms) are built-in prints, not deferred templates.

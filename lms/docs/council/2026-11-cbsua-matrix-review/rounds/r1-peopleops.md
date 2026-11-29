# Round 1 — PeopleOps: the 67 HRIS rows

**Slice:** `../../2026-11-cbsua-requests/matrix/hris.md`, PL-001 to PL-067.
**Lens:** CSC and DBM practice for a state university: the merit selection plan and HRMPSB, CS Form 33 appointments, probation, step increments, the CSC Omnibus Rules on Leave, CS Form 48, the PDS (CS Form 212), the SALN, the SPMS/IPCR and L&D.
**Read:** the matrix; `server/hris*.js`, `recruitment*.js`, `plantilla.js`, `appointment.js`, `due-dates.js`; `shared/leave.js`, `gov-pay.js`, `due-dates.js`, `plantilla.js`, `form-catalog.js`; the HR guides; and `scripts/cbsua-requests-workbook.py`, read as data.

## Verdict

The counts hold: Has 20, Configurable 8, Partly 25, Missing 8 and Not ATLAS 6, which make 67. The code bears out the November recruitment rows (PL-003/004, 014–023, 025, 053). The print claims also hold (`hris.css:275, 328, 358, 508, 749`).

The weakness is elsewhere. **None of the hiring or leave issues from the workflow review appears in any HRIS row.** Two statuses also claim more than the code does: PL-038 and PL-062.

Under CSC rules, the gaps that matter most are these. The leave ledger does not follow the Omnibus Rules. Confirm the appointment writes an employee record that is wrong for pay. There is no CS Form 48.

## 1. Hiring and appointment (PL-015, 021, 025, 057)

- **A Selected outcome needs no ratings and no documents.** `planMove` lets any stage go straight to an outcome (`server/recruitment.js:606`). `onDecided` only updates the pool (`recruitment-assess.js:760–768`). Under the merit selection plan, the HRMPSB's comparative assessment and the appointing authority's choice come before selection. ATLAS records neither as a gate, and it records nothing about who chose.
- **Pay starts at the effective date, not at assumption.** Confirm the appointment sets `hireDate: f.effectiveDate` (`appointment.js:530`). Payroll counts days from `hireDate` (`gov-pay.js:217, 298`). The salary should accrue from the actual assumption to duty, so paying for days before it is a COA disallowance risk. The PSIPOP's "Date of original appointment" also reads `hireDate` (`plantilla.js:74`). Due dates read a separate `originalAppointmentDate` (`shared/due-dates.js:18`). That gives two sources for one CSC date.
- **A faculty hire gets a Staff account.**
  - The account type defaults to `'staff'` (`appointment.js:525`). Only HR, payroll and staff types can be given (`hris.js:335`), so Teacher is not offered.
  - The record is marked `teaching` (`appointment.js:530`), but the person has no Learn access as a teacher.
  - A campus transfer moves only People accounts (`appointment.js:567`), so the Learn account stays at the old campus.
- **No government IDs at onboarding.**
  - The TIN, GSIS, PhilHealth and Pag-IBIG fields exist (`hris.js:60, 66`), but Confirm asks for none of them.
  - Payroll and the remittance CSV run with blanks (`payroll-gov.js:105`).
  - The first council's condition also still stands: mask these numbers.
- **Draft payroll runs.** A draft run is refused only for a campus move, and only at Confirm (`appointment.js:536`); otherwise it is only a warning (`:300`).
- **A rate change in mid-period is not split.** A new hire is prorated (`gov-pay.js:298–300`). A promotion, a step increment or a NOSA taking effect mid-period is paid at one rate for the whole period.
- **The PSIPOP prints two columns blank or wrong:**
  - "Civil service eligibility" (`shared/plantilla.js:102`) is always blank, because `eligibility` is not in `EMPLOYEE_FIELDS` (`hris.js:57–70`).
  - `lastPromotionDate` is not in that list either, so it cannot be typed, although the comment at `plantilla.js:73` says it can. A PSIPOP with a blank eligibility column is not ready to submit to DBM.
- **No check on the publication period.** Openings take any closing date (`recruitment.js:526–531`). The appointment's publication dates are free fields (`shared/appointment.js:80–82`). RA 7041 and the ORAOHRA set a minimum posting period, which HR is to confirm with CSC, and nothing checks the date signed against it.

## 2. Leave (PL-036–039, 042, 046, 067)

- **The defaults are private-sector** (`shared/leave.js:8–16`):
  - SPL is Solo Parent Leave, and codes must be unique (`hris-leave.js:64`), so HR must rename it before adding Special Privilege Leave;
  - Emergency Leave is 3 days instead of CSC's Special Emergency (Calamity) Leave;
  - the Sick Leave certificate is required after 3 days, where the Omnibus Rules require one only beyond 5 successive days.
- **Forced Leave cannot be configured.** It is 5 days a year, charged to Vacation Leave and forfeited if not taken. A separate type with 5 credits gives the wrong balances. **PL-038 is therefore Partly, not Configurable.**
- **The balances are not CSC balances.**
  - `leaveBalances` gives each type's full annual credits per calendar year and carries nothing over (`hris-leave.js:78–95`). CSC Vacation and Sick Leave are cumulative.
  - There is no monthly earning of 1.25 days, no reduced earning for leave without pay, and no import of opening balances from CBSUA's leave cards.
  - This blocks monetization and terminal leave later. PL-037 and PL-067 enforce a balance that is itself wrong.
- **The HR guide is wrong for a state university.**
  - `hr.md:872` says the defaults come from the Labor Code's Service Incentive Leave, which does not cover government employees and is not among the defaults.
  - `hr.md:860` states the 3-day certificate rule.
- **No supervisor recommendation.** Approval is one step by anyone with `leave.approve` (`hris-leave.js:154–194`, `269`). There is no link from an employee to a supervisor or head of office anywhere. CSC Form 6 has a recommendation box (7.B), which ATLAS cannot fill.
- **First council items F2 and F3 are still open:**
  - the grace period is a free setting (`hris.js:265`);
  - flexible time is never charged undertime (`gov-pay.js:304`);
  - one minute is 1/480 of a day rather than the CSC table (`gov-pay.js:306`).

## 3. Forms and the catalog

- **No CS Form 48, the DTR (F9).** There is no form tag for it, no print in `time.js`, and no row in the matrix.
- **The owner decision should be clarified, not reversed.** Form 48 and an approved Form 6 with the certification of leave credits are prints from records ATLAS keeps, the same kind as the PSIPOP and the appointment papers (`FORM_PRINTS`). They are not blank templates. T-10 is filed as `FORM_BLANK`.
- **T-11 (MERF) has no `usedAt` screen**, although PL-040's paper route depends on it. Link it from My requests and Attendance.
- **T-13 (IPCR):** the workbook says it is due at the probation evaluation, but the catalog lists only `/hris/#/jobs`.
- **T-16 (clearance):** for employees this is the CSC clearance from money, property and legal accountabilities (CS Form 7). Name it.
- **Missing from the catalog:**
  - the service record;
  - the NOSI and the NOSA;
  - the Position Description Form;
  - the medical certificate (CS Form 211);
  - the Report on Appointments Issued;
  - CS Form 9, the request for publication. PL-027's "CSC publication format" is this form.

## 4. Questions to fix

- **PL-030:** CS Form 212 (Revised 2017) prints dates as **mm/dd/yyyy**, not dd/mm/yyyy. The question should ask which revision applies before any date setting is built.
- **PL-062:** the question itself assumes campus and hire-year parts, which ATLAS cannot produce. The status should wait for the answer.
- **New questions:**
  - who recommends leave for each office;
  - the opening leave balances and leave cards;
  - the minimum posting period CBSUA follows;
  - whether the appointing authority or HR records the choice of the selected applicant.

## Corrections

| Row | Current | Proposed | Why |
|---|---|---|---|
| PL-038 | Configurable, S | **Partly**, S. To meet it: a CSC preset (Special Privilege Leave 3, Forced Leave 5 charged to Vacation Leave, Wellness Leave, Special Emergency 5, Sick Leave certificate after 5 days) and renaming Solo Parent Leave to SOLO | Forced Leave cannot be set up today; SPL clashes (`shared/leave.js:14`, `hris-leave.js:64`) |
| PL-039 | Partly, M | Partly, M. To meet it: add **carry-over** of Vacation and Sick Leave, reduced earning for leave without pay, an **opening-balance import** and a leave card print | `hris-leave.js:78–95` resets every year |
| PL-062 | Configurable, S | **Partly** (to confirm), S | No campus or hire-year token; the question assumes both |
| PL-014 | Has | Has. Where: add "Civil service eligibility prints blank; Date of last promotion cannot be typed; Date of original appointment = date hired". To meet it: add `eligibility` and `lastPromotionDate` to the record now (S) | `hris.js:57–70`, `plantilla.js:73–74` |
| PL-021 | Has | Has. To meet it: Selected only when the board's ratings are complete and the required documents are Accepted, or with a recorded reason; record the appointing officer's choice (S) | `recruitment.js:606` |
| PL-025 | Has | Has. Where: add the known defects (hire date = effective date; account type Staff only; no government IDs asked). To meet it: hire date = assumption; account type by position category (Teacher for faculty); TIN, GSIS, PhilHealth and Pag-IBIG asked at Confirm (S) | `appointment.js:525, 530`; the review's open issues |
| PL-057 | Partly | Partly. Where: add "a faculty appointee gets a Staff account, not Teacher; a campus transfer does not move the Learn account" | `appointment.js:567`, `hris.js:335` |
| PL-042 | Partly, M | Partly, M. Where: add "no supervisor or head-of-office link exists; Form 6 box 7.B cannot be filled" | `hris-leave.js:269` |
| PL-009 | Partly, M | Partly, M. Where: add "rows can carry blank member IDs; nothing checks them" | `payroll-gov.js:105` |
| PL-027 | Partly, S | Partly, S. To meet it: name **CS Form 9**; enforce the minimum posting period; the date signed on or after the end of posting | `recruitment.js:526`, `shared/appointment.js:80–82` |
| PL-044 | Configurable | Configurable. To meet it: let a remote request take the accomplishment report as an attachment, reusing leave attachments (S) | CSC flexible work arrangement policy; F2 |
| PL-053 | Has | Has. To meet it: "Mark done" on a step increment issues the **NOSI**, adds a history row and changes the step (M, later) | `shared/due-dates.js:37`: "never changes the step or the pay" |
| PL-065 | Has | Has. Where: add "bell and toast only; no email or SMS" | Open issue in the brief |
| PL-030 (question) | dd/mm/yyyy | Ask which revision; the 2017 revision is mm/dd/yyyy | CS Form 212 (2017) |
| `hr.md:860, 872` | Labor Code leave; 3-day certificate | CSC Omnibus Rules wording; 5 days | Guide is wrong for a state university |
| Catalog T-11, T-13, T-16 | no or partial `usedAt`; generic clearance | link T-11 and T-13 to their screens; T-16 named as CS Form 7 for employees | §3 |

## Gaps (not on the matrix)

1. **CS Form 48 (the DTR print)**, F9: no row. COA requires it every month. Effort S–M.
2. **Leave ledger:** carry-over, monetization, terminal leave and opening balances.
3. **The hiring defects** in §1: hire date, account type, IDs, the Selected guard, the publication period, the eligibility field.
4. **The salary-change mechanism:**
   - issuing the NOSI and the NOSA;
   - splitting a period when the rate changes mid-period.
5. **Separate, unreconciled data:**
   - the service record as its own output, needed for GSIS retirement and certifications; today it is only implied in PL-005 and PL-059;
   - two sources for the date of original appointment.
6. **CSC reporting:**
   - the Report on Appointments Issued;
   - tracking that each appointment was submitted to the CSC field office.
7. **First council conditions still open** (no HRIS row):
   - F1, F2 and F3;
   - a second person to finalize payroll;
   - masked government IDs.

## Top 5 actions, in order

1. **Fix the hiring pipeline (S each, about one week together).** In one change:
   - hire date = date of assumption;
   - the account type follows the position category, and the Learn campus moves on transfer;
   - government IDs asked at Confirm, with masking;
   - `eligibility` and `lastPromotionDate` on the record;
   - the Selected guard;
   - the publication-period check.
   These protect pay and the PSIPOP, which already exist.
2. **CSC leave preset and ledger (M)**, covering PL-038, 039 and 046 and F3:
   - fix SPL;
   - Forced Leave charged to Vacation Leave;
   - Wellness Leave and Special Emergency Leave;
   - the 5-day certificate;
   - monthly accrual with carry-over, the effect of leave without pay, opening-balance import, and the CSC conversion table.
   Correct `hr.md` in the same commit.
3. **Prints from records:** CS Form 48 and an approved CS Form 6 with the credits certification (S–M). First ask the owner to confirm that these are prints from records, like the PSIPOP, and not "document templates".
4. **Approval routes with an employee-to-supervisor link (M), PL-042.** This adds the recommending step and unblocks PL-040 (MERF as an attendance correction), PL-041 (escalation instead of auto-approval), PL-059 and the routing of the L&D wave.
5. **The service record and separation (M):** PL-005 history rows typed by HR, separation reasons, and the CS Form 7 clearance checklist (PL-060). Then start the **PDS (PL-017, L)**, the base for the IPCR/SPMS and L&D wave (PL-054–056).

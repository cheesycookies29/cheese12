# CBSUA requests mapped to ATLAS People (HRIS)

> **Has means ATLAS does it; it does not mean ready to go live.** The first council's gates (storage, separation of duties, F1–F9) are still open. Council review applied 2026-11-30 (`../../2026-11-cbsua-matrix-review/README.md`).

**Source:** the HRIS tab of CBSUA's punchlist from the October 15, 2026 executive meeting (items PL-001 to
PL-067). The items are end users' feedback on demos of the **current vendor's** systems, not of ATLAS.
**Read for this map:** `lms/server/hris.js`, `hris-leave.js`, `hris-finance.js`, `hris-geo.js`,
`lms/shared/gov-pay.js`, `shared/leave.js`, `shared/settings-catalog.js`, `server/config.js`,
`shared/numbering.js` with `server/numbering.js`, `shared/roles.js`, `public/js/hris/**` with `public/css/hris.css`, the
`hr`, `payroll`, `employee` and `applicant` guides, the README's HRIS and Government payroll sections, and the
earlier council verdict (`../../2026-11-cbsua-modules/README.md`: People "not yet, 4–3"). Checked again on
2026-11-29 after the November builds: `server/recruitment*.js`, `plantilla.js`, `appointment.js`,
`work-experience.js`, `due-dates.js` and `forms.js` (Document circulation), and `shared/recruitment*.js`,
`plantilla.js`, `appointment.js` and `due-dates.js`. Checked again on 2026-12-18, after the dashboard rework of 2026-12-17 and the fuller demo school: no status changed; PL-013 and PL-048 say what the reworked HR dashboard shows.

**What ATLAS People is today.** It covers employee records, sign-in accounts, the DTR and time clock,
clock-in locations, leave and remote-work requests, and government payroll. Payroll includes EO 64
salary grades, GSIS, PERA and RATA, loans, bonus runs, the General Payroll and remittance summaries, and
the hand-off to Finance (ORS, DV, remittance vouchers). It has recruitment (openings, applicant accounts,
stages, ratings, documents, pool), a plantilla register with the PSIPOP, appointments with their papers
and history, the Work Experience Sheet, due dates, and Document circulation for forms. Since 2026-11-30 it has
the MERF (missing time entries) with reminders and escalation, and since 2026-12-01/02 a teaching load for faculty
deductions, learning and development with the IDP, IPCR ratings linked to the IDP, rewards and recognition, and the
offboarding clearance (PL-040, PL-047, PL-054 to PL-060). It has no full PDS or 201 file and no SALN.

**Forms (owner decision 2026-11-29):** as in the ERP, every form people fill is uploaded by the CBSUA
admin (or the HR Manager, who keeps People's forms) in Document circulation, and users download it under
Forms & downloads. ATLAS builds no document templates for now; the rows that asked only for a form are
Configurable on that basis.

**What an administrator can configure today for People** (`shared/settings-catalog.js`, saved through
`server/config.js` with history, undo, export and import):
- HR settings: employer address and TIN, default work schedule;
- HR settings for recruitment and appointments (all also in the Settings center): Job applicants,
  Applicant sign-up fields, Recruitment stages, Assessment templates, Applicant documents, Appointment
  papers, Alerts and due dates;
- the PSIPOP signatories (Plantilla → Signatories);
- Payroll setup: system, frequency, grace period, GSIS, PERA, net-pay floor, tardiness and overtime rules,
  bonus amounts, contribution tables, tax tables, payroll fund;
- leave types: code, name, paid, annual credits, who gets it, gender, medical-certificate threshold;
- clock-in locations;
- the employee-number and appointment-paper number formats (Numbering);
- permissions per account type (Roles and permissions);
- branding: school name, short name, seal and colours ("Our school, powered by ATLAS");
- Document circulation: CBSUA's own forms, with versions.

The following are **fixed in code**:
- appointment statuses (`APPOINTMENTS`) and deduction types (`DEDUCTION_TYPES`), in `shared/gov-pay.js`;
- leave-certificate attachment types and the 5 MB limit, in `shared/leave.js`;
- the payslip layout and its footnote;
- the paper size per print in `public/css/hris.css` (A4; the General Payroll and the comparative list A4
  landscape; the PSIPOP Legal landscape);
- single-step leave approval by anyone holding `leave.approve` at the campus.

Status key:
- **Has:** works as asked.
- **Configurable:** an admin can set it today.
- **Partly:** some of it exists.
- **Missing:** not built.
- **Not ATLAS:** a bug in, or the data of, the other vendor's system. The row still says whether ATLAS's
  equivalent is right.

Effort: **S** is up to about 3 days; **M** is 1–3 weeks; **L** is more than 3 weeks or a new module. A dash
means nothing needs to be built; an estimate in brackets ("— (later: M)") is for a later build the owner deferred.

## The items

| ID | Area | Request | ATLAS today | Where | To meet it | Effort |
|---|---|---|---|---|---|---|
| PL-001 | Form templates & design | Print forms such as the IPCR and budget forms in landscape and on legal paper, not A4. | Partly (2026-11-30: ATLAS's own prints keep a fixed paper size) | `public/css/hris.css`: the payslip prints on A4, the General Payroll and the comparative list on A4 landscape, and the PSIPOP on **Legal landscape** (`@page psipop`); each is fixed in CSS. Finance sets no paper size (`finance.css` has no `@page`), so the browser's default applies; Academic prints on A4. The budget forms are ATLAS's own prints (T-30, a reference layout): an uploaded file does not change their paper. ATLAS has no IPCR. Document circulation keeps CBSUA's own forms (PDF, Word, Excel…) on whatever paper and orientation the office made them; the HR Manager keeps People's forms. | The IPCR (T-13): owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A per-form **print profile** in a new "Document templates" settings area: paper size (A4, Letter, Legal, Long), orientation and margins, applied with a named `@page`. Until then, ATLAS's own prints (the budget forms, payroll) keep their fixed paper. | — (later: M) |
| PL-002 | Form templates & design | Repeat the column headers on every page of multi-page tables. | Partly | The People prints built in November repeat their headings and keep rows whole: the PSIPOP, the comparative list and the Work Experience Sheet (`thead { display: table-header-group }`, `tr { break-inside: avoid }` in `hris.css`). The payroll register and the General Payroll use a real `<thead>` without that rule, and so do Finance's prints. `academic.css` has the rule for its stackable tables. | Make the two rules global print rules (in `styles.css`), so the payroll register, the General Payroll and Finance's reports get them too, and add a Playwright print check of a 3-page General Payroll. | S |
| PL-003 | Account management | Temporary job-applicant accounts that expire, by default after 365 days. | Has (2026-11-26) | People → Recruitment → Applicant accounts; HR settings → Job applicants (`server/recruitment.js`). Outsiders sign up from Job openings; accounts last `applicantAccountDays` (365, 30–1095), a bell warning `applicantWarnDays` before (30), closed at expiry, removed `applicantPurgeDays` after (30; 0 = keep; Selected applicants are never removed automatically); HR can extend or remove. | Done. | — |
| PL-004 | Account management | Internal staff seeking promotion or transfer apply through a separate applicant account. | Has, redesigned (2026-11-26) | Owner's decision: employees apply from People self-service → Job openings with their **own** account; the application is marked Internal and linked to their employee record (no second account). Openings can be Internal only. | Done as redesigned. | — |
| PL-005 | Account management | An offboarding flow that deactivates the account, and a rehire that reuses the existing record instead of creating a duplicate. | Partly | `server/hris.js` provides:<br>- the Inactive status, a date separated, and disabling or unlinking the account;<br>- duplicate employee numbers are refused;<br>- **Separate and archive** (since the fixes of 2026-12-16; `POST /api/hris/employees/:id/separate`): the record becomes Inactive with the date and reason and who archived it, everything is kept, and the linked sign-in account is disabled and signed out (an administrator's or a Finance office account is left for an administrator); refused while a clearance is open, for a future date, and on one's own record;<br>- **Delete** only for a record made in error with nothing attached, which vacates its plantilla item; both are in the audit trail under the employee's name and number.<br>**Appointment history** (2026-11-26, `server/appointment.js`): Confirm the appointment adds a dated row (position, SG/step, salary, status, nature, item no., office, campus) and closes the open one. The first appointment also adds a row for the record as it was. The rows show on the employee record and in My HR record.<br>**Since 2026-12-02** the clearance (PL-060) records the separation date and a reason from a list, and completing it writes the date and makes the record Inactive.<br>Still missing:<br>- rows come only from Appoint: a change made on the record, a separation or a rehire adds none;<br>- Add employee does not look for an existing person;<br>- an Inactive record cannot be appointed, and a former employee who signs up as an outside applicant becomes a second record;<br>- completing the clearance makes the record Inactive but does not yet close the linked sign-in (a fix pending; Separate and archive does, but is refused while a clearance is open);<br>- a regular payroll run leaves out an employee whose record is Inactive, so the days worked in the last pay period before the separation date are not paid (a fix pending). | - Separation steps: a reason from a lookup list, disable the account (done by Separate and archive since 2026-12-16), end loans, vacate the item, then clearance (PL-060), closed with a history row.<br>- Let HR add history rows by hand (earlier service, changes made on the record), so the appointment history becomes the **service record**.<br>- On Add employee and on Confirm the appointment, look for an existing person by name and birth date and offer to reactivate that record (rehire), with a new history row.<br>The list of separation reasons is a question to HR (2026-11-30). | M |
| PL-006 | Document uploads | Accept PDF, DOC/DOCX and XLS/XLSX for documents, and JPEG, PNG and GIF for profile pictures. | Partly (2026-11-26) | Applicant documents: the allowed types are a setting (PDF, DOC/DOCX, XLS/XLSX, JPEG/PNG/GIF by default; checked from the content), HR settings → Applicant documents (2026-11-26). Still fixed elsewhere: HR certificates allow only PDF, JPEG, PNG and WebP (`shared/leave.js`, `ATTACHMENT_TYPES`). ATLAS Documents has a configurable file-type list (`documents.families`). There are no profile pictures in People. | One **upload policy per purpose** (leave certificate, applicant file, clearance, profile picture) in the settings catalog. Each picks file families from Documents' list (`server/dms/types.js`), which already refuses macros and scripts. | S |
| PL-007 | Document uploads | A 2 MB cap per upload, with a clear error and advice on compressing or splitting the file. | Partly (2026-11-26) | Applicant documents: 2 MB per file by default (setting, 1-10 MB), with a message saying how to compress or split, and a help text (2026-11-26). Still fixed elsewhere: The HR limit is 5 MB, fixed in code (`MAX_ATTACHMENT_BYTES`), with a clear error. Photos are shrunk in the browser (`public/js/hris/attachments.js`). Learn and Documents have their own MB settings. | Put the size in the same per-purpose upload policy and generate the message from the rule ("limit 2 MB; scan at 150 dpi or split the file"). PDF Studio already compresses and splits PDFs: link to it from the error. | S |
| PL-008 | Payroll & remittances | Payslip and summary layouts that fit many deduction and earning columns. | Partly | `public/js/hris/views/payroll-gov.js`: the payslip lists any number of deductions as rows. The register and General Payroll have fixed columns, with loans in one column. A4 only. | A per-template column set for the register and General Payroll (choose and group columns, e.g. "GSIS loans" as one column), on the Legal or landscape print profile (PL-001; deferred, owner decision 2026-11-29). | M |
| PL-009 | Payroll & remittances | Remittance reports generated automatically from processed payroll. | Partly | The Remittances tab gives a summary and a CSV per agency (`payroll-gov.js`), and the Finance tab makes remittance vouchers (`server/hris-finance.js`). They are not the agencies' own upload formats. Rows can carry blank member IDs and nothing checks them; a new appointee's record has none (PL-025). Job-order and contract-of-service taxes are counted as compensation tax, so they are missing from the 2307 and the alphalist (a fix pending). No year-end tax adjustment and no BIR 2316 yet (a fix pending). | **Export templates per agency**: column order and headers for GSIS, PhilHealth, Pag-IBIG and the BIR (1601-C monthly; 1604-C with the alphalist of employees), kept as data so a format change is an update to the template, not to code. This build also gives the BIR Alphalist of Taxes Withheld with compensation tax: FMIS PL-105 is the same alphalist, so its effort is counted here. Also: the year-end adjustment on the last regular payroll of the year and the BIR 2316 from the same data by 31 January (RR 2-98 as amended by RR 11-2018), and job-order and contract-of-service taxes as their own tax lines. | M |
| PL-010 | User support | Inline advisories for upload errors, account-creation steps and file limits. | Partly | Errors are specific ("The file is too large … The limit is 5 MB").<br>- Applicant documents (2026-11-26) show the allowed types and the size limit above the checklist, HR's help on compressing and splitting files, and a size message that says what to do (`shared/recruitment-docs.js`).<br>- The applicant sign-up says what it asks and why ("Basic information only…"), with a hint per field and a privacy notice that lists exactly the fields collected.<br>- Leave certificates show a fixed hint ("PDF or a photo, up to 5 MB"). | Generate the leave-certificate hint from an upload policy (PL-006/007), as the applicant one is. Add a short numbered list (sign up → apply → upload your documents → follow the progress) to the public Job openings page. | S |
| PL-011 | Login & authentication | Login with Keycloak does not work. | Not ATLAS | The vendor's integration. ATLAS has OIDC sign-in with Keycloak (PKCE, signature checks), "Set up for me" and "Test connection" (`server/sso.js`, `server/keycloak-admin.js`). | Nothing to build. Use the January Keycloak gate from the earlier council and test it against CBSUA's realm. | — |
| PL-012 | Login & authentication | Login verification could be bypassed through "forgot password". | Not ATLAS | A security defect in the vendor's system. ATLAS has no self-service password reset: staff reset passwords, or Keycloak handles it. | Nothing to configure. Treat it as a security test item; Keycloak self-service reset is already a January gate. | — |
| PL-013 | Dashboard | A full dashboard with charts of the data in the system. | Partly | Reworked 2026-12-17 as day sheets (`public/js/hris/views/dashboard.js`, `payroll-dashboard.js`, `server/hris-dashboard.js`):<br>- **HR dashboard**: what waits for HR (leave, MERFs, applications, IDPs, clearances), each with its age and a side sheet to decide it; **In today** (scheduled, not in yet, late); **Coming up** (approved leave, last days and due dates of PL-053 in the next two weeks); **Employees by office** (bars, headcount and teaching, hires in the last 30 days); **Plantilla** (items filled, vacant, unfunded).<br>- **Payroll dashboard**: deadlines, the latest payroll, what is to remit, and **Payrolls this year** (net pay by run, a trend over the year).<br>- **My day** for each employee.<br>There are still no trends of headcount over time, and nothing by sex, age, salary grade or appointment; the bars by employment status and the birthdays of the earlier dashboard were dropped in the rework. | Dashboard cards fed by the report definitions of PL-048: headcount by any field, joiners and leavers by month, leave use, tardiness. Pick cards per role. | M |
| PL-014 | Plantilla creation | Plantilla fields per DBM's Personal Services Itemization and Plantilla of Personnel (PSIPOP); HR to give the sample. | Has (2026-11-26), columns to confirm with HR's sample | People → Plantilla (`server/plantilla.js`, `shared/plantilla.js`): one record per DBM item no. (recorded as issued, unique), position, SG, authorized and actual annual salary (`salaryFor`), office, campus, fund source, status (Filled / Vacant / Unfunded / Abolished), incumbent linked to the employee record; filters, totals, CSV; printable PSIPOP (Legal landscape, repeated headers, signatories, Nothing follows). The PSIPOP columns are one list (`PSIPOP_COLUMNS`) to match HR's sample. Existing free-text item numbers moved into the register (unknown ones as drafts to review). Signatories: Plantilla → **Signatories** (also in the Settings center); a blank one falls back to Finance's signatories. **Prints blank or wrong (2026-11-30):** "Civil service eligibility" always prints blank (no eligibility field on the record, `hris.js:57–70`); the date of last promotion cannot be typed (although `plantilla.js:73` says it can); "Date of original appointment" reads the date hired, while Due dates read a separate original-appointment date. | Confirm the columns, area code/type/level values and signatories with HR's PSIPOP sample. Add the eligibility and the date of last promotion to the employee record now, and use one date of original appointment (S, with the hiring fixes). | S (two fields) |
| PL-015 | Recruitment | Applicants can track the progress of their application. | Has (2026-11-26) | People → My applications → **See its progress** (`server/recruitment.js`, `shared/recruitment.js`): a tracker of the school's recruitment stages (done, current, to come, with dates; a vertical list on phones), the current stage's description, HR's notes (signed "HR office") and the outcome; the bell links to it. Stages are a lookup list with fixed meanings (HR settings → Recruitment stages; Settings center): in-progress stages HR adds, renames, reorders and retires (never deletes once used); outcomes Selected, Not qualified, Not selected, Withdrawn with fixed meanings. HR moves applications forward, back one stage with a reason, or to an outcome, one or several at once, with a note and an internal remark; history per application; counts per stage. Earlier statuses migrated with their history. Notices go to the bell only, with no email or SMS (see PL-061): applicants and heads who do not sign in miss them. | Done. Confirm the default stages (Application received → Initial screening → Assessment → Deliberation → Final decision) against the school's merit selection plan. The pool of applicants (PL-020) stays apart from the outcomes: applicants who opted in enter it when an application ends Not selected or Not qualified. | — |
| PL-016 | Registration | Remove Branch, document upload and Employee ID from the applicant registration. | Has (2026-11-26) | The applicant sign-up never asks for document uploads or an employee ID (documents come with each application; employees apply with their own account). HR settings → Applicant sign-up fields (also in the Settings center): mobile number (Optional by default), sex, date of birth (18 or older), home address, highest educational attainment and preferred campus (the "branch") are each Hidden / Optional / Required, Hidden by default; the privacy notice lists exactly the fields asked; values are removed with the account. | Done. HR to choose which fields to ask. | — |
| PL-017 | User profile, 201 file | Profile fields per the 2026 version of the PDS (CSC Form 212). | Partly (2026-11-26) | `EMPLOYEE_FIELDS` in `server/hris.js` covers about 40 personal, employment, pay and ID fields. Work experience is now kept as structured entries (PL-023). There is no family, education, eligibility, voluntary work, training or references. CSC MC No. 05, s. 2026 adopts a revised PDS (CS Form 212), per agency memoranda; the CSC text is to be confirmed. | A structured **PDS** (repeating sections), versioned by CSC revision, so that a new CSC version adds a schema rather than rework. It prints as the CSC form. Employees edit it, and HR verifies changes. | L |
| PL-018 | Recruitment | Different criteria for faculty and non-teaching positions, per CBSUA policy; there is no EETE rating. | Has (2026-11-26), templates to set from the merit selection plan | HR settings → Assessment templates (`server/recruitment-assess.js`): position categories (Faculty, Non-teaching, more) each with a default template of criteria (EETE plus exam, interview, work sample or teaching demonstration) with weights that must total 100%; example templates to replace; each opening uses its category's template, frozen at the first rating. **Open (2026-11-30):** nothing enforces the ratings: an application can be moved to **Selected** from any stage with no ratings and no accepted documents (`recruitment.js:606`), though the merit selection plan expects the board's comparative assessment first. | Set the real criteria and weights from the merit selection plan. The Selected guard is in PL-021. | — |
| PL-019 | Recruitment | Produce an applicant profile. | Has (2026-11-26) | Applicant profile (from an opening or Applicant accounts): details given at sign-up, account dates, every application with stage, outcome, notes and ratings, pool status; internal applicants show their employee record; prints on A4 (internal remarks and ratings only when ticked). It also lists each application's documents with their status, and the person's work experience with a link to the Work Experience Sheet. | Done. Add the rest of the PDS once it is built (PL-017). | — |
| PL-020 | Recruitment | Move disqualified and unselected applicants to a "pool of applicants". | Has (2026-11-26) | Recruitment → Pool of applicants: people who opted in (never by default; they can leave any time) enter the pool when an application ends Not selected or Not qualified, for `applicantPoolMonths` (12, 1–36); search by category, education, campus, rating, date; Invite to apply sends a bell notice; retention handled by the daily sweep. | Done. | — |
| PL-021 | Recruitment | Rating computations for the competency exam, interview, work sample test and performance rating. | Has (2026-11-26) | Assessment templates (PL-018) with criteria for the competency examination, interview, work sample, teaching demonstration, EETE and **Performance rating** (adjectival table to points, example values; not applicable for external applicants by default). A **selection board** per opening: assessors rate independently; combined by average, average without highest and lowest, or board consensus (per template); rated-by progress; comparative list with per-assessor breakdown for HR and signature lines (CSV, A4). **Open (2026-11-30):** nothing enforces the ratings: an application can be moved to **Selected** from any stage with no ratings and no accepted documents (`recruitment.js:606`), though the merit selection plan expects the board's comparative assessment first. | Set the combining rule and the adjectival conversion from the merit selection plan. Allow Selected only when the board's ratings are complete and the required documents are Accepted, or with a recorded reason; record the appointing officer's choice (S). | S (the Selected guard) |
| PL-022 | Recruitment | Each applicant can upload attachments. | Has (2026-11-26) | A document checklist per opening (defaults per position category); applicants and employees upload files per item (type checked from the content, encrypted at rest, `server/recruitment-docs.js`); statuses Uploaded / Accepted / Needs a new file with HR's note on the bell; completeness per application; optional "required before applying"; HR and the opening's assessors only; removed with the account. **Open (2026-11-30):** accepted documents are not required before Selected (see PL-021). | Done; the Selected guard is in PL-021. | — |
| PL-023 | Employee 201 file | The PDS also generates the Work Experience Sheet. | Has (2026-11-26), layout to confirm against CSC's current form | Work experience on My HR record, the employee record and the applicant profile (`server/work-experience.js`, `shared/work-experience.js`): dates or Present, position, office, agency and location, supervisor, status, government service, SG/step, salary, duties, accomplishments one per line; reorder; HR verifies; CSV import with a template. **Work Experience Sheet** prints on A4, newest first, with entries ticked or left off. Applicants keep their own until Selected; on appointment the entries move to the new employee record. | Confirm the fields and layout with HR's WES sample; the rest of the PDS is PL-017. | — |
| PL-024 | Certificate | The certificate has the wrong header; use the updated version. | Not ATLAS | The header of the vendor's certificate. ATLAS People issues no certificate of employment or service record. It does issue the **Certificate of Assumption to Duty** with the appointment papers (PL-025): numbered, frozen when issued, with the school's header from Branding and the form number typed in HR settings → Appointment papers. | Nothing to build for the vendor's bug. CBSUA's certificate templates (CBSUA-T-06) are uploaded in Document circulation (owner decision 2026-11-29). When ATLAS prints COEs or service records (PL-059), take the header from Branding, as the appointment papers do. | — |
| PL-025 | Recruitment | Generate the appointment form, certificate of assumption, oath of office (Panunumpa sa Katungkulan) and their PDFs from the selected applicant's data. | Has (2026-11-26: the papers), with the open hiring defects below (owner decision 4, 2026-11-30) | **Appoint** on a Selected application (`server/appointment.js`, `shared/appointment.js`; permission `hris.appoint`): pre-filled details (name, address, position, plantilla item, SG/step, salary from `salaryFor`, nature, status never pre-filled, vice and reason, office, campus, dates, publication, board deliberation, signatories). Papers: appointment form, Panunumpa sa Katungkulan, Oath of Office (English), Certificate of Assumption, from editable merge-field wording in HR settings → Appointment papers; each issue is numbered (`APT{YYYY}-{N4}`) and frozen as issued; reprint, cancel and reissue with a reason. **Confirm the appointment** makes the external applicant an employee (same sign-in) or updates the internal one, with an appointment history row; the plantilla item becomes Filled and the opening's count goes up. Date of assumption issues the certificate. The person sees and prints their papers in My HR record.<br>**Open defects (2026-11-30), to fix with the hiring step:**<br>- an application can be Selected without ratings or accepted documents (PL-021);<br>- Confirm offers only the Staff, HR and payroll account types, Staff by default (`appointment.js:525`), so a faculty hire gets a **Staff** account, not Teacher;<br>- the date hired, and so pay, starts on the **effective date**, not the date of assumption (`appointment.js:530`);<br>- the new record asks for no TIN, GSIS, PhilHealth or Pag-IBIG number;<br>- a draft payroll run blocks a campus move only at the last step;<br>- the built-in wording is a placeholder, not yet checked against CSC's appointment form (CS Form 33-A or 33-B, by CBSUA's accreditation status: to confirm);<br>- an appointment can still be confirmed after the application was moved away from Selected (a fix pending). | Replace the built-in wording with CSC's current forms; confirm natures, vice reasons, signatories and the oath text with HR. Fix the defects: Selected only with ratings and accepted documents (or a recorded reason); date hired = date of assumption; the account type from the position category (Teacher for faculty); TIN, GSIS, PhilHealth and Pag-IBIG asked at Confirm and masked; Confirm only while the application is Selected. Status stays Has (papers) until the fixes land (owner decision 4). | S (the fixes) |
| PL-026 | Header | Headers should be dynamic and easy to update. | Partly (2026-11-30: ATLAS's own prints have no letterhead) | The headers come from:<br>- Branding ("Our school, powered by ATLAS"): school name, short name, seal and colours;<br>- HR settings: the employer address and TIN;<br>- the campus;<br>- Finance: the entity name and address;<br>- HR settings → Appointment papers: on the appointment papers, the agency, the place and a form number per paper.<br>ATLAS's own prints have no letterhead block ("Republic of the Philippines", the office, the ISO code, the revision date). | Forms CBSUA fills (T-06): owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: One **letterhead** per document template: lines, logo, right-hand block (form no., revision, effective date). It is versioned with an effective date, so old printouts keep their header. ATLAS's own prints (payslips, the PSIPOP, the appointment papers, the COR, the TOR) still have no letterhead: the same need as UIS-PL-50. | — (later: in UIS-PL-50) |
| PL-027 | HR posting | Job postings include the monthly salary and the other details of CSC's publication format. | Partly (2026-11-26) | A vacant plantilla item has "Post a job opening", which fills the item no., title, SG and campus (2026-11-26). Job openings show the monthly salary from the salary grade, the plantilla item no. and the CSC qualification standards; the CSC publication print format is still to come. The salary for an SG and step is available (`salaryFor` in `shared/gov-pay.js`). | Vacancy posting from a plantilla item, with the salary filled in automatically, printed as **CS Form 9** (request for publication of vacant positions). Enforce the minimum posting period (RA 7041 and the ORAOHRA; HR to confirm the period with CSC), and check that the appointment's date signed is on or after the end of posting (`recruitment.js:526`, `shared/appointment.js:80–82`). | S |
| PL-028 | Applicant account | Ask only for basic information when creating the account. | Has (2026-11-26) | The applicant sign-up asks only for full name, email, username and password, plus the fields HR turns on (mobile number Optional by default, the rest Hidden). Documents come with each application (`signUpView` in `public/js/hub/app.js`). | Done. HR chooses the extra fields (PL-016). | — |
| PL-029 | Applicant account | Make the applicant workflow user-friendly. | Partly (2026-11-30: built, not yet walked through with users) | The applicant's path:<br>1. ATLAS home → Job openings → **Sign up to apply**.<br>2. People → Job openings → **Apply** (cover note).<br>3. **Your documents**.<br>4. My applications → **See its progress** (stages, notes from HR, the bell).<br>The applicant also has **My work experience** and can choose to join the pool of applicants. Employees apply from self-service with their own account. Not yet reviewed with CBSUA's HR office or with real applicants. | Walk through the flow with CBSUA's HR office and a few applicants, and fix what they find. Not a setting. | S |
| PL-030 | Applicant account | Dates as dd/mm/yyyy per the CSC PDS format. | Partly | Screens show "Aug 7, 2026" (`fmtDate` in `public/js/ui.js`). The new prints write dates out in full: the Work Experience Sheet as "June 3, 2019" (`longDate`, `shared/work-experience.js`), and the appointment papers as "Month d, yyyy" or "ika-d ng …" (`writeDate`, `shared/appointment.js`). Date inputs follow the browser's locale; data is stored as YYYY-MM-DD. | A **date-format setting per printed form** (the PDS prints its own format), leaving storage alone. Confirm the format the current PDS uses (see the questions). | S |
| PL-031 | PDS | Change the format to CSC's updated PDS. | Configurable (2026-11-29, Document circulation) | See PL-017. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: See PL-017 (a versioned PDS schema and print template). | — (later: in PL-017) |
| PL-032 | PDS | An "add another" button at the bottom of repeating sections (trainings and so on). | Partly (2026-11-26) | Work experience has **Add another entry** at the bottom and **Add another accomplishment**, plus a CSV import (PL-023). Other PDS sections wait for PL-017. | Part of the PDS editor: an add button after each repeating section, plus a CSV import for long training lists. | (in PL-017) |
| PL-033 | Employee records | Generate the employee number automatically. | Has | `server/numbering.js` (`employeeNo`): the next free number is suggested on a new record and given if left blank. Its format is under Admin panel → Settings & branding → Numbering. Faculty also have a second, hand-typed employee number on the Learn account (`server/admin.js:63`), never generated and never linked to People's number (see LMS-PL-01). | — | — |
| PL-034 | Employee records | Show the probationary period. | Partly | - Private mode has a "Probationary" status; the government list (`APPOINTMENTS`) has none.<br>- Since 2026-11-26, People → Due dates gives a **probation evaluation** for an original permanent appointment (or a Probationary employee). It is due when the probation period ends: 6 months by default (1–24), set in HR settings → Alerts and due dates. The period counts from the **Date of original appointment** on the record, filled on Confirm the appointment.<br>- HR is told on the bell; the employee is not.<br>- The record does not show when probation ends. | Show "Probation ends …" on the employee record and in My HR record, from the same rule. Per-status rules (renewal months) belong with the lookup-list work. | S |
| PL-035 | SALN | Use the new SALN version. | Configurable (2026-11-29, Document circulation) | ATLAS holds no SALN. The blank form goes in Document circulation (CBSUA-T-09); whether ATLAS should ever hold SALN data is the DPO's decision. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A SALN template (versioned) with declarant and spouse sections. SALN is sensitive: decide first whether ATLAS should hold it (privacy impact assessment). | — (later: M) |
| PL-036 | Leave | Update the leave form header. | Partly (2026-11-30: no Form 6 print; owner decision 1) | ATLAS prints no leave application (CSC Form 6). Leave is filed and decided on screen (People → Leave & requests → File a request), while the blank Form 6 (T-10) sits beside it under Get the form, and the employee guide offers both without saying which counts: an office risks filing twice, or only on paper. | **Owner decision 1 (2026-11-30):** CSC Form 6 is a prescribed form ATLAS prints from its own records: printed built-in from the approved request (the leave details, the certification of leave credits, the recommendation and the approval), like the PSIPOP. It is not one of the deferred document templates. Planned, not built now. Until then the leave is filed in ATLAS, and the uploaded Form 6 (T-10) is only the paper copy to sign where the office still asks for one. | S (decision 1, planned) |
| PL-037 | Leave | Show a prompt when no leave credits are available. | Has | `buildRequest` in `server/hris-leave.js` refuses with "Not enough … credits: n day(s) left". The request form shows the days left. The balance it checks is the yearly lump sum of PL-039 (no monthly earning, no carry-over, no opening balances), so a CSC-correct block waits for PL-039. Fix pending: the prompt checks only the year the leave starts (see PL-067). Since the fixes of 2026-12-16 the holidays on HR's list (HR settings → Holidays) are not counted as leave days. | Balances as PL-039. | — |
| PL-038 | Leave | Sick, Vacation, Forced, Special Privilege and Wellness Leave must be available. | Partly (2026-11-30) | Leave types (`/hris/#/leave`, `leaveTypes` area). The defaults are private-sector (`shared/leave.js:8–16`): SL, VL, Emergency (3 days, not CSC's Special Emergency (Calamity) Leave), Maternity, Paternity, **SPL = Solo Parent Leave**, LWOP. Codes are unique (`hris-leave.js:64`), so HR must rename Solo Parent Leave before adding Special Privilege Leave. **Forced Leave cannot be set up**: it is charged to Vacation Leave and forfeited if not taken, and a type has no "charged to" rule; a separate type with 5 credits gives wrong balances. The Sick Leave certificate default is after 3 days, where the CSC Omnibus Rules on Leave ask for one beyond 5 successive days. | A **CSC leave preset** for government schools: Special Privilege Leave 3, Forced Leave 5 charged to Vacation Leave, Wellness Leave (CSC MC No. 01, s. 2026: 5 days a year, not cumulative, forfeited at year end, per agency memoranda; to confirm against the circular), Special Emergency (Calamity) Leave 5, the Sick Leave certificate after 5 days, and Solo Parent Leave renamed (e.g. SOLO); plus a "charged to another type" rule. HR can already add Special Privilege and Wellness Leave by hand. | S |
| PL-039 | Leave | New employees do not earn leave credits automatically. | Partly | `leaveBalances` (`hris-leave.js:78–95`) gives every employee the type's full annual credits per calendar year from 1 January, and **carries nothing over**: CSC Vacation and Sick Leave are cumulative. There is no monthly earning, no reduced earning for leave without pay, and no import of opening balances from the leave cards. HR can override credits per person and year. PL-037 and PL-067 check against these balances. | **Accrual rules per leave type**: front-loaded or monthly (1.25 days a month of service), the start (hire date, or after N months), and proration; **carry-over** of Vacation and Sick Leave; reduced earning for leave without pay; an **opening-balance import** from the leave cards; a leave card print. It gives CSC-correct balances, and later monetization and terminal leave. | M |
| PL-040 | MERF | A MERF for employees with no lunch in/out entries. | Has (2026-11-30), rules to confirm with HR | People → Leave & requests → File a request → **Missing time entries (MERF)**, or My attendance → File a MERF (`server/hris-merf.js`, `shared/merf.js`): the employee picks the day and the missing entries with times, a reason and an optional attachment; one per day, within a window of pay periods (setting, default the current and previous), never for a finalized payroll. Approvers as for leave approve, return (note) or disapprove; approval writes the entries into the DTR, which keeps a trail (MERF number, who filed, who approved, when). MERF number series `MERF{YYYY}-{N4}`. Optional **lunch out/in** on the DTR (HR settings → Attendance and requests → Record the lunch break; four entries a day as on CS Form 48; off by default); a lunch longer than scheduled counts as late. The paper MERF (T-11) is linked as Get the form; filing in ATLAS is what counts. A fix pending outside the MERF: a lock on attendance in a paid payroll period is being added (see the gaps below). | Confirm with HR: the filing window, four entries or one pair, how a long lunch is counted, and whether the head of office recommends first (PL-042). | — |
| PL-041 | MERF | Treat a MERF as approved if not acted on within 3–5 days. | Has, redesigned (2026-11-30): no auto-approval; reminders and escalation instead | Never approved automatically. A sweep reminds the approvers once after 3 days and tells the HR managers once after 5 days, marking the request **Escalated** (settings: HR settings → Attendance and requests); applies to MERF, leave and remote-work requests; no reminder is sent twice. | Confirm the reminder and escalation days (calendar or working days). | — |
| PL-042 | MERF | Approving officers and signatories can be chosen or added by hand. | Partly | Since 2026-11-30, MERF, leave and remote-work requests remind their approvers after N days and escalate to the HR managers after M days (PL-041).<br>- Leave and remote-work approvers are any account with `leave.approve` at the campus (`decidersFor` in `server/notifications.js`), and the roles editor can grant it.<br>- There are no per-office approvers and no recommending step, and requests print nothing.<br>- People's own papers have named signatories: the appointment papers (HR settings → Appointment papers), the PSIPOP (Plantilla → Signatories, falling back to Finance's) and the comparative list's captions (Assessment templates). Finance has its own.<br>- No supervisor or head-of-office link exists anywhere (the office head is free text in Finance), so CSC Form 6 box 7.B (recommendation) cannot be filled. | **Approval routes** per request type: steps (recommending, approving), each resolved to the office head, a named officer or a role, with an OIC/delegate. Reuse the signatory settings above for the names printed on the form. | M |
| PL-043 | WFH | Flexible schedules for employees' different work patterns. | Partly | Each employee has one schedule (shift, break, work days) plus FLEX. Remote work is requested per date range. There are no rotating or alternating patterns. | **Schedule patterns** as a lookup list (e.g. 4-day compressed week, alternating WFH weeks), with dated assignment to employees. Remote days follow the pattern without a request when the policy allows. | M |
| PL-044 | WFH | A WFH monitoring form with targets and accomplishments. | Configurable (2026-11-29, Document circulation) | Remote work records days only, and a remote request takes no attachment: the filled form stays on paper. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A WFH accomplishment report per remote day or week (targets, accomplishments, supervisor sign-off), from a template. It is attached to the remote request. Sooner (S): let a remote request take the accomplishment report as an attachment, reusing the leave attachments. | — (later: M) |
| PL-045 | Payroll | Add a division showing the salary's source of funds, for filtering. | Partly (2026-11-26) | Plantilla items carry a fund source (fund cluster and fund from Finance's lists) and the register filters by it; payroll filtering and the ORS split by fund are still to come. One payroll fund for everyone (`gov.payrollFund`). `department` is free text. Finance has funds and offices lists. | A **fund source** per employee or plantilla item (fund cluster + office/PAP from Finance's lists). Filter the register by it and split the ORS by fund. | M |
| PL-046 | Late | Convert lateness with the CSC conversion table. | Partly | `computeGovPayslip`: a minute is 1/480 of a day and the total is rounded to 0.001. The CSC table rounds per minute (e.g. 30 min = 0.062), so results can differ by 0.001. | A **conversion table** setting (built-in CSC table as the default), used for leave charges and deductions. | S |
| PL-047 | Late | Proportional deductions for faculty. | Has (2026-12-01), rule to confirm with HR | People → Employees → the teacher → **Teaching load** (loaded from Academic's class meetings this term, plus consultation hours by hand; `server/hris.js` teaching-load routes). A Teaching employee with a load is charged only for the scheduled minutes of it they missed: late before the time in (grace on the first class), undertime after the time out, lunch over a class; a day with no record costs its scheduled minutes, not a whole day (`shared/calc.js` `computeEntry`, `shared/gov-pay.js`). Same per-minute rate as staff (daily ÷ 480); unpaid leave stays a whole day; PERA loses 1/22 per day with no record. HR settings → **Deductions for faculty** (proportional, or like other staff). The payslip shows the load scheduled and missed. Analysis: `analysis/2026-12-01-hris-pl047-pl054-pl055.md`. Since the fixes of 2026-12-16 a holiday on HR's list is not an absence, and work on it is never late, undertime or a missed class. Fix pending (for all payroll, not only faculty): a run prepared before its period ends charges the days still to come. The load has no term dates, so between terms clear or reload it, or class days with no record are charged. | Confirm with HR: the per-minute basis, whether consultation hours count, PERA on partly missed days. Not in this build: overload pay and vacation service credits (need CBSUA's policy). | — |
| PL-048 | All modules | Generate the personnel complement and personnel profile automatically. | Partly | - The HR dashboard counts employees by office (since 2026-12-17; by employment status no longer); the employee CSV export filters by department, status and category.<br>- **People → Plantilla** (2026-11-26) gives the complement of positions: items by office, campus, fund source, salary grade and status (Filled / Vacant / Unfunded), totals of authorized and actual annual salaries, CSV, and the printed PSIPOP. | - **Report definitions** for the personnel profile (fields, grouping, filters), with print and Excel export: by office, SG, appointment, sex, age band, and education (after the PDS).<br>- Ask whether the plantilla register and the PSIPOP already serve as CBSUA's personnel complement. | M |
| PL-049 | All modules | Generate lists of new and separated employees automatically. | Partly | `hireDate` and `separationDate` are stored. People → Clearances lists separations with their dates and reasons per campus, but there is no joiners and leavers report for a period. | A preset report in PL-048: joiners and leavers for a period, by campus and office, in the format CBSUA files. | S |
| PL-050 | Payslip | Follow the CBSUA payslip format, with signatories. | Partly | A fixed layout (`govPayslipCard` in `payroll-gov.js`): logo, employer, address and TIN, a "received by" line, and no signatories. | A payslip template: sections and labels, signatory slots (e.g. the HRMO, the accountant from Finance's signatories), and the print profile. | M |
| PL-051 | Payslip | The payslip footnote says who generated it. | Partly | The footer says "system-generated by [school]", without the user or the time. | Footnote tokens in the template: `{generatedBy}`, `{generatedAt}`, `{reference}`. Default: "Generated by … on …". | S |
| PL-052 | Employment type | A plantilla position does not automatically mean permanent. | Has | The appointment status (`APPOINTMENTS`) is separate from the plantilla item. Neither the plantilla register (PL-014) nor Appoint (PL-025) infers it: on an appointment, the status is never pre-filled. | Done. | — |
| PL-053 | Prompts | Alerts for employees due for renewal or evaluation, based on the appointment date. | Has (2026-11-26), rules to confirm against CSC rules and HR policy | People → **Due dates** (`server/due-dates.js`, `shared/due-dates.js`; permission `hris.due`): renewal (end date of temporary, casual, contractual, substitute, coterminous appointments; 60/30/7 days before), probation evaluation (original permanent appointment, 6 months; 30 days before), step increment (every 3 years in the same position; 30 days before; never changes pay), compulsory retirement (65; 180 days before), optional retirement (60; off). New record dates: appointment end, original appointment, last step increment (filled on Confirm the appointment; blanks never guessed). Rules, lead days and recipients in HR settings → Alerts and due dates (Settings center). One bell alert per occurrence and lead day to HR (optionally the employee); list with filters, mark done, snooze, CSV, print; HR dashboard card. Notices go to the bell only, with no email or SMS (see PL-061): applicants and heads who do not sign in miss them. | Confirm the rules with HR; a head-of-office link is needed before heads can be told. Later (M): "Mark done" on a step increment issues the NOSI (owner decision 1, 2026-11-30: a print from ATLAS's records), adds a history row and changes the step; today it never changes the step or the pay. | — |
| PL-054 | Learning & development | Link the IDP to training applications. | Has (2026-12-01) | People → **My development**: each employee writes a yearly IDP (competency, objective, activity, target date), submits it, HR approves or returns it (People → Learning & development → IDPs). A training application must cite an item of the employee's **approved** IDP for the training's year (setting **Training needs an IDP item**, on by default; `server/hris-ld.js` `checkIdp`). Completing the training marks the item Done. | Confirm with HR: the IDP form CBSUA uses, and whether the head of office recommends first (that waits for approval routes, PL-042). | — |
| PL-055 | Learning & development | No L&D module was presented. | Has (2026-12-01) | People → **Learning & development** (HR, permission `hris.ld`): trainings per campus (PDS types, provider, dates, hours, slots, cost, status); applications (LD{YYYY}-{N4}) to an open or outside training with approve, return or disapprove and slots checked; attendance; completion with hours and a certificate writes a verified training record; past trainings employees add for HR to verify; hours per employee per year with a CSV export (`server/hris-ld.js`, `shared/ld.js`). | Later: the head of office's recommendation (PL-042), the IPCR rule (PL-056), the PDS print of the trainings (PL-017), training content in Learn. Confirm with HR: whether trainings are per campus or school-wide. | — |
| PL-056 | Performance management | Link the IPCR to L&D when the required rating is not met. | Has (2026-12-02), rules to confirm | People → **Performance (IPCR)** (permission `hris.performance`; `server/hris-perf.js`, `shared/perf.js`): HR records each employee's final IPCR rating per rating period (semestral by default, or yearly), with the rater, the date and the signed form attached; the adjectival rating follows the CSC SPMS scale. A rating below the **Required rating** (Satisfactory by default; a setting, or Off) needs a development need (competency, activity), which becomes an item of the employee's IDP for the year the next rating period starts (a draft IDP is started if there is none), marked From the IPCR: the employee cannot remove it or change its competency and objective. A corrected or removed rating takes the item off again unless a training application cites it. The employee sees their ratings on My development; the employee record shows them. The IPCR form itself stays CBSUA's (filled and signed outside ATLAS). | Confirm with HR: CBSUA's SPMS guidelines, the rating periods and the required rating. Later: an electronic IPCR (targets, Q/E/T per output) once CBSUA's form is in hand; the rating feeding PEI eligibility; office ratings (OPCR/DPCR). | — |
| PL-057 | All modules | All modules must be linked. | Partly | - Leave writes to the DTR, the DTR feeds payroll (since the fixes of 2026-12-16 payroll and leave leave out the holidays on HR's list, and a regular run covers exactly one pay period, so a split period is not paid twice), payroll goes to Finance (ORS, DV, remittances), and a Learn account can be linked to an employee.<br>- **Open (2026-11-30):** Confirm the appointment makes a faculty hire a Staff account, not Teacher (`appointment.js:525`), and a campus transfer moves only People-side accounts, not the Learn account (`hris.js:522`, `appointment.js:567`); pay is not prorated when the rate changes mid-period (a promotion, a step increment or a NOSA).<br>- Since November, plantilla items link to employee records and use Finance's offices and fund clusters.<br>- Confirm the appointment turns an applicant into an employee (same sign-in), moves their work experience, fills the plantilla item, and feeds Due dates.<br>- PSIPOP signatories fall back to Finance's.<br>- Since 2026-12-01/02: L&D (the IDP), IPCR ratings linked to the IDP, rewards and the clearance are built on the employee record. The rest of the PDS does not exist yet. | Build the remaining modules on the employee record and the plantilla item, not as separate stores. | (in others) |
| PL-058 | Rewards & recognition | Improve rewards and recognition. | Has (2026-12-02), kinds to confirm | People → **Rewards & recognition** (permission `hris.performance`; `server/hris-perf.js`): a register of awards per employee (kind from a list HR keeps: loyalty award, best employee, superior accomplishment, suggestion, Gantimpala Agad, CSC Honor Awards, other), title, date, conferred by, basis, cash amount and the certificate; filters by year and kind, CSV. Shown on the employee record and on My HR record (My awards); the employee is told on the bell. A **Loyalty award** due date (10 years of service, then every 5; from the original appointment or the date hired) in Due dates, off by default. | Confirm CBSUA's PRAISE policy: the kinds of award and the loyalty award rule. Later: nominations and the PRAISE committee's selection in ATLAS. | — |
| PL-059 | Microtransactions | Requests are available and carry a "system-generated" footnote. | Partly | Leave and remote-work requests exist. There are no requests for certificates (COE, service record) and no printed request slips. | A **request catalog** (types from a lookup list, each with an approval route and output template), with the system-generated footnote token. Academic's document requests are the pattern. | M |
| PL-060 | Offboarding | Allow uploads of supporting documents such as the clearance. | Has (2026-12-02), offices to confirm | The employee record → **Separation & clearance** (`server/hris-clearance.js`, `shared/clearance.js`; HR with `employees.edit`): a clearance per separation with the date, the reason (a list HR keeps) and the offices that must clear the employee (a list HR keeps; added or dropped per person). Each office is marked Cleared (who signed, the date) or Pending with a remark. Files: the signed clearance (CS Form No. 7) and supporting documents, PDF or pictures, checked from their content, private. **Completed** only when every office has cleared and a file is attached; it writes the separation date on the record and makes it Inactive once the date has come; while one is open, Edit cannot set the record Inactive. People → **Clearances** lists them; the employee follows theirs on My HR record. Fixes pending: completing the clearance does not yet close the person's sign-in (HR or an administrator turns it off by hand meanwhile); a regular run leaves the person out once the record is Inactive, so the last pay period is not paid. Since 2026-12-16 a record with a clearance (or any other history) cannot be deleted, only separated and archived (PL-005). | Confirm the clearance form and the offices that sign it. Close or limit the sign-in when the record closes, and pay the days up to the date of separation in the final run. Later: offices signing in ATLAS themselves; Finance accountabilities (cash advances, property) listed automatically, which needs a link between Finance's payees and employee records. | — |
| PL-061 | Login & authentication | The generated username differs from the one in the credentials email. | Not ATLAS | The vendor's account email. ATLAS sends no email: HR types or accepts the username, and it is shown on screen when the account is created (`POST /api/hris/employees/:id/account`). | None now. If ATLAS starts sending credential emails, fill them from the saved account, not from the form. With Keycloak, there is no ATLAS password to send. | — |
| PL-062 | Employee ID | Employee ID numbering follows CBSUA's scheme. | Partly (to confirm, 2026-11-30) | Admin panel → Settings & branding → Numbering, `employeeNo` (tokens `{YYYY}` `{YY}` `{MM}` `{N}`; yearly reset). The year is the date the number is given, not the hire year, and there is no campus token. So CBSUA's campus and hire-year parts cannot be produced today. | Add `{CAMPUS}` and hire-year tokens (with the one numbering engine, F5). If CBSUA's scheme needs neither, this becomes a setting. Wait for the sample before building. | S |
| PL-063 | WFH scheduling | WFH scheduling follows the policy and stays flexible. | Partly | See PL-043. | See PL-043. Policy limits (e.g. at most N WFH days a week) become checks on the remote request. | (in PL-043) |
| PL-064 | Participants page | Make the add button easy to notice. | Not ATLAS | A UI detail of the vendor's page. ATLAS's pattern puts the main action as a filled button in the page head ("Add employee", "File a request"). | Keep that pattern for the future L&D participants screen. | — |
| PL-065 | Notifications | Notifications pop up, and forms clear after saving. | Has | A toast after each save, modal forms that close on save, and the bell for requests and decisions. Bell and toast only, with no email or SMS: the bell polls a count every 60 seconds (`public/js/account/notifications.js:190-196`), so a new notice does not pop up; "pop up" is met only by the save toast. | Email notices (PL-061) if CBSUA wants them. | — |
| PL-066 | Application | The EETE rating must not exceed 100%. | Not ATLAS | A computation bug in the vendor's system. ATLAS's assessment templates (PL-018) include the EETE criteria (Education, Experience, Training, Eligibility), with an exam, an interview, a work sample or a teaching demonstration. The weights must total exactly 100%, and each score is 0–100, so no total can exceed 100 (`shared/recruitment-assess.js`). | Nothing to build: done in PL-018 and PL-021. | — |
| PL-067 | Leave | A leave request cannot go ahead without enough credits. | Partly (2026-12-12) | Filing is refused when credits are short, and approval re-checks the balance (`server/hris-leave.js`). HR recording past leave needs an explicit "Allow going over the balance" tick. But only the starting year's credits are checked, so leave that crosses New Year can take the next year's credits below zero. Since the fixes of 2026-12-16 the holidays on HR's list (HR settings → Holidays) are left out of the days charged, on filing and at approval. A CSC-correct balance also waits for PL-039: the balance checked is the yearly lump sum (no monthly earning, no carry-over, no opening balances). | Check each year's days against that year's credits; then balances as PL-039. | S (then in PL-039) |

### Counts

| Tab | Has | Configurable | Partly | Missing | Not ATLAS | Total |
|---|---|---|---|---|---|---|
| People (HRIS) | 26 | 3 | 32 | 0 | 6 | 67 |

Updated 2026-12-16 (fixes from the code review, `docs/guides/whats-new.md`): no status changed. PL-067 stays Partly: holidays
are no longer charged as leave days, but leave that crosses New Year still takes only the starting year's credits. Text
updated: PL-005 and PL-060 (Separate and archive; a record with history is never deleted), PL-037 and PL-067 (holidays not
counted as leave days), PL-047 and PL-057 (holidays are not absences; one whole pay period per run); gaps (payroll
arithmetic, separation, separation of duties, privacy) and theme 8.

Updated 2026-12-12 (council check of every row against the code and the whole-application review of 2026-12-11):
PL-067 moved from Has to Partly (only the starting year's credits are checked, and holidays are charged as leave days).
Text corrected: the intro (the MERF, L&D, IPCR, rewards and the clearance are built), PL-042 (escalation exists), theme 3,
PL-005, and the BIR forms in PL-009; fixes pending written into PL-005, 009, 025, 037, 040, 047, 057 and 060; new gaps
below (payroll arithmetic, year-end tax, separation, attendance integrity).

Updated 2026-12-02: PL-056 (IPCR ratings linked to the IDP), PL-058 (rewards and recognition, with a loyalty award due date) and PL-060 (the offboarding clearance) moved from Missing to Has, after an analysis of People written before the build (`analysis/2026-12-02-hris-pl056-pl058-pl060.md`) and a QA check, whose 12 findings were fixed the same day (a refused change no longer half-applies; the employee's changes to a development need are kept; no overlapping rating periods; a completed clearance closes the record on the date of separation). No HRIS item is Missing now.

Updated 2026-12-01: PL-047 (proportional deductions for faculty), PL-054 (the IDP in training applications) and PL-055 (the Learning & development module) moved from Missing to Has, after an analysis of People written before the build (`analysis/2026-12-01-hris-pl047-pl054-pl055.md`) and a QA check of the computations; its findings were fixed the same day (faculty: weekdays without classes stay work days, a class day with no class taught is an absence, every campus's classes; L&D: hours caps, Done items locked, correcting a completion).

Updated 2026-11-30 (council review applied): PL-001, PL-026, PL-036, PL-038 and PL-062 moved from Configurable to Partly, and
PL-029 from Has to Partly (not yet walked through with users). PL-025 stays Has (papers), with its open defects written in.

Updated 2026-11-29: PL-029 moved from Partly to Has (the applicant flow is built; it is still to review with HR
and applicants).

## Configurability themes

One configurable mechanism each, grouped by the items it would serve.

### 1. Document templates and print layout

Deferred: owner decision 2026-11-29, forms go through Document circulation and ATLAS builds no document
templates for now. The rest of this theme is kept for later. **Owner decision 1 (2026-11-30):** the prescribed forms ATLAS
prints from its own records (CS Form 48 DTR, CSC Form 6 from a leave request, the NOSI and NOSA) are built in as
record prints, like the PSIPOP; they are not these templates. Planned, not built now.

Paper, orientation, repeated headers, letterhead, logo, signatories, footnotes, merge fields.
**Items:** PL-001, 002, 008, 023, 024, 025, 026, 027, 030, 035, 036, 044, 050, 051, 059 (and the PSIPOP print in 014).

**Today:**
- Branding sets the school name, short name, seal and colours.
- HR settings set the employer address and TIN.
- Finance has an entity name and address and named **signatories** (head, accountant, budget, cashier).
- Academic has the registrar's name and title.
- The appointment papers have editable wording, signatories, agency, place and a form number per paper
  (HR settings → Appointment papers); the PSIPOP has its own signatories (Plantilla → Signatories).
- Document circulation keeps CBSUA's own forms, on whatever paper the office made them.
- Every other layout is in code, and paper size is fixed in CSS (A4; the General Payroll and the
  comparative list A4 landscape; the PSIPOP Legal landscape).

**To add:** a "Document templates" area in `settings-catalog.js`. Per form:
- print profile;
- letterhead lines and right-hand block (form no., revision), versioned by effective date;
- signatory slots bound to an office or role;
- footnote tokens;
- column sets for wide tables.

What the law fixes (the content of CSC, DBM and COA forms) stays in the built-in template. The school configures the header, signatories and paper.

### 2. Lookup lists and the rules attached to them

**Items:**
- appointment statuses with probation and renewal rules: PL-034, 052, 053;
- leave types with accrual, a CSC preset and "charged to" rules: PL-038, 039;
- offices and fund sources: PL-045;
- position categories: PL-018, 047;
- separation reasons: PL-005;
- request types: PL-059;
- schedule patterns: PL-043, 063;
- the CSC conversion table: PL-046.

**Today:**
- Leave types are a full admin list (credits, paid, who gets it, gender, certificate rule).
- Payroll setup holds the tardiness rule and the leave type charged.
- `APPOINTMENTS`, `DEDUCTION_TYPES` and employment statuses are **constants in code**.
- `department` is free text, though Finance has an offices list.

**To add:**
- make those constants lists, with flags (e.g. "job order: no GSIS"), kept read-only where law fixes them;
- People should use Finance's offices and funds rather than a second list.

### 3. Approval routes and approving officers

**Items:** PL-040, 041, 042, 054, 059, 060 (and the "Appoint" step in 025).

**Today:**
- One step: any account with `leave.approve` at the employee's campus decides.
- Nobody may decide their own request (`notOwnRecord`) (this rule is being tightened, 2026-12-12).
- The bell tells approvers. Since 2026-11-30, requests waiting N days remind their approvers, and after M days the HR
  managers are told and the request shows Escalated (PL-041); nothing is approved automatically.
- Permissions per account type can be changed in Roles and permissions.

**To add:** per request type:
- ordered steps (recommending, approving), each resolved to the office head, a named officer or a role, with an OIC/delegate and dates;
- the signatory names on the printed form.

### 4. Structured HR forms and field lists

PDS, applicant sign-up, plantilla, rating templates.
**Items:** PL-014, 016, 017, 018, 019, 021, 023, 028, 031, 032, 066.

**Today:**
- Applicant sign-up fields: HR shows, hides or requires each optional field (PL-016).
- Assessment templates per position category, with weights validated to 100% (PL-018, 021, 066).
- The PSIPOP prints from one column list (`PSIPOP_COLUMNS`) to match HR's sample (PL-014).
- Work experience is structured, with the Work Experience Sheet (PL-023).
- The rest of the employee record is a fixed field list (`EMPLOYEE_FIELDS`).

**To add:**
- a versioned built-in schema for the CSC PDS, which is not a free-form builder, so compliance holds (PL-017, 031, 032).

### 5. Reports, dashboards and date-based alerts

**Items:** PL-009, 013, 045, 048, 049, 053.

**Today:**
- HR dashboard counts and bar lists, with a "due in the next 30 days" card, and the employee CSV export.
- The plantilla register with totals, CSV and the PSIPOP.
- Remittance summaries with CSV per agency, and Finance's tax reports.
- Alert rules on dates (end of appointment, probation, step increment, retirement), with lead days and
  recipients, delivered to the bell (People → Due dates, PL-053).

**To add:**
- report definitions (fields, grouping, filters, print and Excel export) and per-agency export templates.

### 6. Document upload rules

**Items:** PL-006, 007, 010, 022, 060.

**Today:**
- ATLAS Documents: configurable file families and maximum MB.
- Learn: `maxUploadMb`.
- People, applicant documents: the file types, the largest file (2 MB by default) and the most files are settings (PL-006/007).
- People, leave certificates: fixed at PDF, JPEG, PNG and WebP, up to 5 MB, in `shared/leave.js`.

**To add:**
- an upload policy per purpose (leave certificate, applicant file, clearance, profile picture) that reuses Documents' families;
- error and hint text generated from the policy.

### 7. Number series

**Items:** PL-033, 062 (and new series for plantilla items in 014, applications in 015, and requests and certificates in 059).

**Today:** Admin panel → Settings & branding → Numbering for `employeeNo` and the appointment papers
(`APT{YYYY}-{N4}`), with the student, document-request and order-of-payment series:
- tokens `{YYYY}` `{YY}` `{MM}` `{N}`;
- yearly or monthly reset;
- numbers in use are skipped.

Finance has its own numbering.

**To add:**
- `{CAMPUS}` and hire-year tokens;
- the new series registered in `server/numbering.js` `SERIES`.

### 8. Account lifecycle

**Items:** PL-003, 004, 005, 060, 061.

**Today:**
- Accounts can be disabled or unlinked, and Keycloak SSO is available.
- Security settings cover passwords and sessions.
- Applicant accounts expire (PL-003), and Confirm the appointment adds dated appointment-history rows (PL-005).
- Since 2026-12-16 Separate and archive disables the sign-in and keeps the record (PL-005), and nobody links, unlinks or changes their own sign-in account in People.

**To add:**
- account expiry for the other account types;
- history rows HR can add by hand, so the appointment history becomes the service record;
- a duplicate-person check on add, with rehire of an existing record.

## Questions for CBSUA

Ask for these before building:

**Plantilla and positions**
- **PL-014 Plantilla per DBM:** the HR office to give the PSIPOP sample (current DBM format) and the current item list, with fund sources (also needed for PL-045).
- **PL-052, PL-034, PL-053:** CBSUA's appointment statuses, with the probation length and renewal period for each, and who is told before an appointment ends.

**PDS and personal records**
- **PL-017, PL-031, PL-023, PL-030 PDS:** a filled copy of the PDS revision now in use (CSC MC No. 05, s. 2026 adopts a revised CS Form 212, per agency memoranda; the CSC text is to be confirmed) and its Work Experience Sheet, so the date format and fields follow that revision. Confirm the revision before any date setting is built.
- **PL-035 SALN:** the SALN form version, and whether CBSUA wants ATLAS to hold SALNs at all (the DPO to confirm under the privacy assessment).

**Forms, headers and payslips**
- **PL-024, PL-026, PL-036 headers:** the updated letterhead and the current leave application (CSC Form 6) and certificate samples, with their form or ISO codes.
- **PL-001:** the list of forms that must print on Legal or landscape, with a sample of each (the IPCR and the budget forms).
- **PL-050, PL-051 Payslip:** the CBSUA payslip sample with its signatories and footnote wording.

**Recruitment**
- **PL-018, PL-021, PL-066 Recruitment ratings:** CBSUA's merit selection plan and the selection board's rating sheets (EETE weights, exam, interview, work sample, performance rating) for faculty and for non-teaching staff.
- **PL-027 Posting:** a sample of the CSC publication format CBSUA uses (CS Form 9), and the minimum posting period CBSUA follows.
- **PL-025:** samples of the appointment form, certificate of assumption and oath of office (Panunumpa sa Katungkulan), and the appointing and attesting officers.
- **PL-025, LMS-PL-01 Faculty hires:** which account type a faculty hire gets (Teacher), whether pay starts at the date of assumption, and which record fields HR fills at Confirm (TIN, GSIS, PhilHealth, Pag-IBIG).
- **PL-021:** whether the appointing authority or HR records the choice of the selected applicant.
- **PL-003 Applicant accounts:** confirm the 365-day expiry.

**Leave and attendance**
- **PL-038, PL-039 Leave policy:**
  - whether credits accrue monthly (1.25 days) or are given at the start of the year;
  - when new hires start earning;
  - the Forced Leave rule;
  - how CBSUA applies the Wellness Leave (CSC MC No. 01, s. 2026: 5 days a year, not cumulative, forfeited at year end, per agency memoranda; to confirm against the circular) to faculty and to contract-of-service and job-order staff;
  - the vacation service credits for faculty.
- **PL-039 Opening balances:** the leave cards (Vacation and Sick Leave balances) to import.
- **PL-040, PL-041, PL-042 MERF:** the MERF form and policy, the approving officers per office (who recommends leave for each office), and acceptance of escalation instead of auto-approval after 3–5 days.
- **CS Form 48 (DTR):** who certifies it (the head of office) and when it is due (owner decision 1: ATLAS will print it).
- **PL-043, PL-044, PL-063 WFH:** CBSUA's flexible work arrangement policy (allowed patterns, limits per week) and the WFH accomplishment form.
- **PL-046, PL-047 Tardiness:** the conversion table in use, and the written policy on proportional deductions for faculty.

**Payroll and remittances**
- **PL-009:** which agency upload formats CBSUA files (GSIS, PhilHealth, Pag-IBIG, BIR alphalist), with a recent file of each.

**Reports and dashboard**
- **PL-048, PL-049, PL-013 Reports:** samples of the personnel complement, the personnel profile and the new and separated employees reports, and the charts management wants.

**Numbering and uploads**
- **PL-062 Employee ID:** a sample of the CBSUA employee ID number and how it is built (campus, year hired, serial). The status waits for the answer.
- **PL-006, PL-007 Uploads:** confirm the 2 MB cap (applicant documents: 2 MB by default; leave certificates: 5 MB) and whether Word and Excel files are wanted as applicant attachments.

**Performance, L&D, rewards and offboarding**
- **PL-054, PL-055, PL-056, PL-058:** the IDP form, the SPMS/IPCR forms and rating thresholds, the L&D policy, and the rewards (PRAISE) policy.
- **PL-060 Offboarding:** the clearance form (CS Form 7 for employees) and the offices that sign it.
- **PL-005 Separation:** the list of separation reasons CBSUA uses.

## Gaps found by the 2026-11-29 council

The cross-reference review (`../../2026-11-cbsua-matrix-review/README.md`) found these issues on no row. They are recorded
here or as a note on the closest row; CBSUA's IDs are unchanged.

| Gap | Recorded at | Next step |
|---|---|---|
| **CS Form 48 (DTR)**: no print, no row; COA requires it monthly (F9). | Form tag T-71 (reference layout, 2026-11-30); theme 1 | Owner decision 1: ATLAS prints it from the DTR, like the PSIPOP. Planned. |
| **Leave ledger**: carry-over, monthly earning, opening balances, monetization, terminal leave; the CSC preset. | PL-038, PL-039 (PL-037, PL-067 point to it) | The CSC leave preset and ledger (council order of work, step 5). |
| **Salary changes**: the NOSI and NOSA are not issued; pay is not split when the rate changes mid-period; the service record is not an output. | PL-053 (NOSI), PL-057 (proration), PL-005 (service record) | Decision 1 covers the NOSI and NOSA as record prints. |
| **Hiring defects**: Selected without ratings or documents; a faculty hire gets a Staff account; pay from the effective date; no government IDs; a campus move skips the Learn account. | PL-018, 021, 022, 025, 057; LMS-PL-01, LMS-PL-07 | The hiring step (order of work, step 3). |
| **Offices and identity**: four office lists, the head of office as free text, no supervisor link, no shared person record, the account type not derived from the position. | PL-042, PL-045, PL-047, PL-053 | One build with offices and approval routes. |
| **Notifications**: bell only. | PL-015, PL-053, PL-065 (and PL-061) | Email notices, if CBSUA wants them. |
| **Separation of duties**: administrators approve their own leave (exempt from the own-record rule) and delete a finalised payroll; no second person finalises payroll; the own-record rule is being tightened (2026-12-12; since 2026-12-16 an HR officer can no longer link, unlink or change their own sign-in account or record to get round it); since 2026-12-16 an employee with records is separated and archived, not deleted. | First council conditions (F1–F3 open); theme 3; PL-005 | The gates, before real data. |
| **Statutory rules are switches**: the leave and pay rules sit in settings an administrator can change. | Theme 2 (F1, F3) | Owner decision 5: a "prescribed" settings level, built with the gates. |
| **Privacy**: government IDs are not masked; exports and reads of personal data (medical certificates, payslips, 201 views) are not logged (backup downloads and restores are, since 2026-12-16); changes to people's records are logged without the person or the old and new values (being fixed); the retention matrix is unsigned. | PL-003, PL-020 (questions to the DPO) | The DPO decisions pack. |

### Found by the whole-application review (2026-12-11)

| Gap | Recorded at | Next step |
|---|---|---|
| **Payroll arithmetic**: the last pay period of a separated employee is left out; a run made before its period ends charges the days still to come. Fixed 2026-12-16: a holiday list (HR settings → Holidays: regular holidays loaded for a year, local ones per campus), so a holiday is no longer an absence or a leave day; a regular run covers exactly one pay period. | PL-057, PL-047, PL-037, PL-067, PL-060 | Before the next live payroll. The holidays were built as a People list, not from the Calendar: the owner to confirm. |
| **Year-end tax**: no annual adjustment of withholding on compensation and no BIR 2316; job-order and contract-of-service taxes counted as compensation tax. | PL-009 (FMIS PL-105) | Before the December payroll; in the parallel-run gate. |
| **Separation**: the sign-in stays after the clearance (Separate and archive disables it, but not while a clearance is open). Fixed 2026-12-16: a record with history is separated and archived, never deleted. | PL-005, PL-060 | Before real data. |
| **Attendance integrity**: a lock on attendance in a paid payroll period is being added. | CS Form 48 gap row; PL-040 | Before the next live payroll. |

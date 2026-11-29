# CBSUA requests mapped to ATLAS People (HRIS)

**Source:** the HRIS tab of CBSUA's punchlist from the October 15, 2026 executive meeting (items PL-001 to
PL-067). The items are end users' feedback on demos of the **current vendor's** systems, not of ATLAS.
**Read for this map:** `lms/server/hris.js`, `hris-leave.js`, `hris-finance.js`, `hris-geo.js`,
`lms/shared/gov-pay.js`, `shared/leave.js`, `shared/settings-catalog.js`, `server/config.js`,
`shared/numbering.js` with `server/numbering.js`, `shared/roles.js`, `public/js/hris/**` with `public/css/hris.css`, the
`hr`, `payroll`, `employee` and `applicant` guides, the README's HRIS and Government payroll sections, and the
earlier council verdict (`../../2026-11-cbsua-modules/README.md`: People "not yet, 4–3"). Checked again on
2026-11-29 after the November builds: `server/recruitment*.js`, `plantilla.js`, `appointment.js`,
`work-experience.js`, `due-dates.js` and `forms.js` (Document circulation), and `shared/recruitment*.js`,
`plantilla.js`, `appointment.js` and `due-dates.js`.

**What ATLAS People is today.** It covers employee records, sign-in accounts, the DTR and time clock,
clock-in locations, leave and remote-work requests, and government payroll. Payroll includes EO 64
salary grades, GSIS, PERA and RATA, loans, bonus runs, the General Payroll and remittance summaries, and
the hand-off to Finance (ORS, DV, remittance vouchers). It has recruitment (openings, applicant accounts,
stages, ratings, documents, pool), a plantilla register with the PSIPOP, appointments with their papers
and history, the Work Experience Sheet, due dates, and Document circulation for forms. It has no full PDS
or 201 file, performance management (IPCR), learning and development, rewards, SALN or offboarding
clearance.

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
| PL-001 | Form templates & design | Print forms such as the IPCR and budget forms in landscape and on legal paper, not A4. | Configurable (2026-11-29, Document circulation) | `public/css/hris.css`: the payslip prints on A4, the General Payroll and the comparative list on A4 landscape, and the PSIPOP on **Legal landscape** (`@page psipop`); each is fixed in CSS. Finance and Academic print on A4. ATLAS has no IPCR. Document circulation keeps CBSUA's own forms (PDF, Word, Excel…) on whatever paper and orientation the office made them; the HR Manager keeps People's forms. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A per-form **print profile** in a new "Document templates" settings area: paper size (A4, Letter, Legal, Long), orientation and margins, applied with a named `@page`. | — (later: M) |
| PL-002 | Form templates & design | Repeat the column headers on every page of multi-page tables. | Partly | The People prints built in November repeat their headings and keep rows whole: the PSIPOP, the comparative list and the Work Experience Sheet (`thead { display: table-header-group }`, `tr { break-inside: avoid }` in `hris.css`). The payroll register and the General Payroll use a real `<thead>` without that rule, and so do Finance's prints. `academic.css` has the rule for its stackable tables. | Make the two rules global print rules (in `styles.css`), so the payroll register, the General Payroll and Finance's reports get them too, and add a Playwright print check of a 3-page General Payroll. | S |
| PL-003 | Account management | Temporary job-applicant accounts that expire, by default after 365 days. | Has (2026-11-26) | People → Recruitment → Applicant accounts; HR settings → Job applicants (`server/recruitment.js`). Outsiders sign up from Job openings; accounts last `applicantAccountDays` (365, 30–1095), a bell warning `applicantWarnDays` before (30), closed at expiry, removed `applicantPurgeDays` after (30; 0 = keep; Selected applicants are never removed automatically); HR can extend or remove. | Done. | — |
| PL-004 | Account management | Internal staff seeking promotion or transfer apply through a separate applicant account. | Has, redesigned (2026-11-26) | Owner's decision: employees apply from People self-service → Job openings with their **own** account; the application is marked Internal and linked to their employee record (no second account). Openings can be Internal only. | Done as redesigned. | — |
| PL-005 | Account management | An offboarding flow that deactivates the account, and a rehire that reuses the existing record instead of creating a duplicate. | Partly | `server/hris.js` provides:<br>- the Inactive status, a date separated, and disabling or unlinking the account;<br>- duplicate employee numbers are refused;<br>- removing a record vacates its plantilla item.<br>**Appointment history** (2026-11-26, `server/appointment.js`): Confirm the appointment adds a dated row (position, SG/step, salary, status, nature, item no., office, campus) and closes the open one. The first appointment also adds a row for the record as it was. The rows show on the employee record and in My HR record.<br>Still missing:<br>- rows come only from Appoint: a change made on the record, a separation or a rehire adds none;<br>- there is no separation reason;<br>- Add employee does not look for an existing person;<br>- an Inactive record cannot be appointed, and a former employee who signs up as an outside applicant becomes a second record. | - Separation steps: a reason from a lookup list, disable the account, end loans, vacate the item, then clearance (PL-060), closed with a history row.<br>- Let HR add history rows by hand (earlier service, changes made on the record), so the appointment history becomes the **service record**.<br>- On Add employee and on Confirm the appointment, look for an existing person by name and birth date and offer to reactivate that record (rehire), with a new history row. | M |
| PL-006 | Document uploads | Accept PDF, DOC/DOCX and XLS/XLSX for documents, and JPEG, PNG and GIF for profile pictures. | Partly (2026-11-26) | Applicant documents: the allowed types are a setting (PDF, DOC/DOCX, XLS/XLSX, JPEG/PNG/GIF by default; checked from the content), HR settings → Applicant documents (2026-11-26). Still fixed elsewhere: HR certificates allow only PDF, JPEG, PNG and WebP (`shared/leave.js`, `ATTACHMENT_TYPES`). ATLAS Documents has a configurable file-type list (`documents.families`). There are no profile pictures in People. | One **upload policy per purpose** (leave certificate, applicant file, clearance, profile picture) in the settings catalog. Each picks file families from Documents' list (`server/dms/types.js`), which already refuses macros and scripts. | S |
| PL-007 | Document uploads | A 2 MB cap per upload, with a clear error and advice on compressing or splitting the file. | Partly (2026-11-26) | Applicant documents: 2 MB per file by default (setting, 1-10 MB), with a message saying how to compress or split, and a help text (2026-11-26). Still fixed elsewhere: The HR limit is 5 MB, fixed in code (`MAX_ATTACHMENT_BYTES`), with a clear error. Photos are shrunk in the browser (`public/js/hris/attachments.js`). Learn and Documents have their own MB settings. | Put the size in the same per-purpose upload policy and generate the message from the rule ("limit 2 MB; scan at 150 dpi or split the file"). PDF Studio already compresses and splits PDFs: link to it from the error. | S |
| PL-008 | Payroll & remittances | Payslip and summary layouts that fit many deduction and earning columns. | Partly | `public/js/hris/views/payroll-gov.js`: the payslip lists any number of deductions as rows. The register and General Payroll have fixed columns, with loans in one column. A4 only. | A per-template column set for the register and General Payroll (choose and group columns, e.g. "GSIS loans" as one column), on the Legal or landscape print profile (PL-001; deferred, owner decision 2026-11-29). | M |
| PL-009 | Payroll & remittances | Remittance reports generated automatically from processed payroll. | Partly | The Remittances tab gives a summary and a CSV per agency (`payroll-gov.js`), and the Finance tab makes remittance vouchers (`server/hris-finance.js`). They are not the agencies' own upload formats. | **Export templates per agency**: column order and headers for GSIS, PhilHealth, Pag-IBIG and the BIR 1601-C/alphalist, kept as data so a format change is an update to the template, not to code. | M |
| PL-010 | User support | Inline advisories for upload errors, account-creation steps and file limits. | Partly | Errors are specific ("The file is too large … The limit is 5 MB").<br>- Applicant documents (2026-11-26) show the allowed types and the size limit above the checklist, HR's help on compressing and splitting files, and a size message that says what to do (`shared/recruitment-docs.js`).<br>- The applicant sign-up says what it asks and why ("Basic information only…"), with a hint per field and a privacy notice that lists exactly the fields collected.<br>- Leave certificates show a fixed hint ("PDF or a photo, up to 5 MB"). | Generate the leave-certificate hint from an upload policy (PL-006/007), as the applicant one is. Add a short numbered list (sign up → apply → upload your documents → follow the progress) to the public Job openings page. | S |
| PL-011 | Login & authentication | Login with Keycloak does not work. | Not ATLAS | The vendor's integration. ATLAS has OIDC sign-in with Keycloak (PKCE, signature checks), "Set up for me" and "Test connection" (`server/sso.js`, `server/keycloak-admin.js`). | Nothing to build. Use the January Keycloak gate from the earlier council and test it against CBSUA's realm. | — |
| PL-012 | Login & authentication | Login verification could be bypassed through "forgot password". | Not ATLAS | A security defect in the vendor's system. ATLAS has no self-service password reset: staff reset passwords, or Keycloak handles it. | Nothing to configure. Treat it as a security test item; Keycloak self-service reset is already a January gate. | — |
| PL-013 | Dashboard | A full dashboard with charts of the data in the system. | Partly | `public/js/hris/views/dashboard.js` shows:<br>- headcount (teaching / non-teaching), in today, requests to review;<br>- **due in the next 30 days** (PL-053);<br>- the latest payroll, today's attendance, leave in the next two weeks;<br>- bar lists by department and by employment status, and birthdays.<br>There are no trends over time, and nothing by sex, age, salary grade or appointment. | Dashboard cards fed by the report definitions of PL-048: headcount by any field, joiners and leavers by month, leave use, tardiness. Pick cards per role. | M |
| PL-014 | Plantilla creation | Plantilla fields per DBM's Personal Services Itemization and Plantilla of Personnel (PSIPOP); HR to give the sample. | Has (2026-11-26), columns to confirm with HR's sample | People → Plantilla (`server/plantilla.js`, `shared/plantilla.js`): one record per DBM item no. (recorded as issued, unique), position, SG, authorized and actual annual salary (`salaryFor`), office, campus, fund source, status (Filled / Vacant / Unfunded / Abolished), incumbent linked to the employee record; filters, totals, CSV; printable PSIPOP (Legal landscape, repeated headers, signatories, Nothing follows). The PSIPOP columns are one list (`PSIPOP_COLUMNS`) to match HR's sample. Existing free-text item numbers moved into the register (unknown ones as drafts to review). Signatories: Plantilla → **Signatories** (also in the Settings center); a blank one falls back to Finance's signatories. | Confirm the columns, area code/type/level values and signatories with HR's PSIPOP sample. | — |
| PL-015 | Recruitment | Applicants can track the progress of their application. | Has (2026-11-26) | People → My applications → **See its progress** (`server/recruitment.js`, `shared/recruitment.js`): a tracker of the school's recruitment stages (done, current, to come, with dates; a vertical list on phones), the current stage's description, HR's notes (signed "HR office") and the outcome; the bell links to it. Stages are a lookup list with fixed meanings (HR settings → Recruitment stages; Settings center): in-progress stages HR adds, renames, reorders and retires (never deletes once used); outcomes Selected, Not qualified, Not selected, Withdrawn with fixed meanings. HR moves applications forward, back one stage with a reason, or to an outcome, one or several at once, with a note and an internal remark; history per application; counts per stage. Earlier statuses migrated with their history. | Done. Confirm the default stages (Application received → Initial screening → Assessment → Deliberation → Final decision) against the school's merit selection plan. The pool of applicants (PL-020) stays apart from the outcomes: applicants who opted in enter it when an application ends Not selected or Not qualified. | — |
| PL-016 | Registration | Remove Branch, document upload and Employee ID from the applicant registration. | Has (2026-11-26) | The applicant sign-up never asks for document uploads or an employee ID (documents come with each application; employees apply with their own account). HR settings → Applicant sign-up fields (also in the Settings center): mobile number (Optional by default), sex, date of birth (18 or older), home address, highest educational attainment and preferred campus (the "branch") are each Hidden / Optional / Required, Hidden by default; the privacy notice lists exactly the fields asked; values are removed with the account. | Done. HR to choose which fields to ask. | — |
| PL-017 | User profile, 201 file | Profile fields per the 2026 version of the PDS (CSC Form 212). | Partly (2026-11-26) | `EMPLOYEE_FIELDS` in `server/hris.js` covers about 40 personal, employment, pay and ID fields. Work experience is now kept as structured entries (PL-023). There is no family, education, eligibility, voluntary work, training or references. | A structured **PDS** (repeating sections), versioned by CSC revision, so that a new CSC version adds a schema rather than rework. It prints as the CSC form. Employees edit it, and HR verifies changes. | L |
| PL-018 | Recruitment | Different criteria for faculty and non-teaching positions, per CBSUA policy; there is no EETE rating. | Has (2026-11-26), templates to set from the merit selection plan | HR settings → Assessment templates (`server/recruitment-assess.js`): position categories (Faculty, Non-teaching, more) each with a default template of criteria (EETE plus exam, interview, work sample or teaching demonstration) with weights that must total 100%; example templates to replace; each opening uses its category's template, frozen at the first rating. | Set the real criteria and weights from the merit selection plan. | — |
| PL-019 | Recruitment | Produce an applicant profile. | Has (2026-11-26) | Applicant profile (from an opening or Applicant accounts): details given at sign-up, account dates, every application with stage, outcome, notes and ratings, pool status; internal applicants show their employee record; prints on A4 (internal remarks and ratings only when ticked). It also lists each application's documents with their status, and the person's work experience with a link to the Work Experience Sheet. | Done. Add the rest of the PDS once it is built (PL-017). | — |
| PL-020 | Recruitment | Move disqualified and unselected applicants to a "pool of applicants". | Has (2026-11-26) | Recruitment → Pool of applicants: people who opted in (never by default; they can leave any time) enter the pool when an application ends Not selected or Not qualified, for `applicantPoolMonths` (12, 1–36); search by category, education, campus, rating, date; Invite to apply sends a bell notice; retention handled by the daily sweep. | Done. | — |
| PL-021 | Recruitment | Rating computations for the competency exam, interview, work sample test and performance rating. | Has (2026-11-26) | Assessment templates (PL-018) with criteria for the competency examination, interview, work sample, teaching demonstration, EETE and **Performance rating** (adjectival table to points, example values; not applicable for external applicants by default). A **selection board** per opening: assessors rate independently; combined by average, average without highest and lowest, or board consensus (per template); rated-by progress; comparative list with per-assessor breakdown for HR and signature lines (CSV, A4). | Set the combining rule and the adjectival conversion from the merit selection plan. | — |
| PL-022 | Recruitment | Each applicant can upload attachments. | Has (2026-11-26) | A document checklist per opening (defaults per position category); applicants and employees upload files per item (type checked from the content, encrypted at rest, `server/recruitment-docs.js`); statuses Uploaded / Accepted / Needs a new file with HR's note on the bell; completeness per application; optional "required before applying"; HR and the opening's assessors only; removed with the account. | Done. | — |
| PL-023 | Employee 201 file | The PDS also generates the Work Experience Sheet. | Has (2026-11-26), layout to confirm against CSC's current form | Work experience on My HR record, the employee record and the applicant profile (`server/work-experience.js`, `shared/work-experience.js`): dates or Present, position, office, agency and location, supervisor, status, government service, SG/step, salary, duties, accomplishments one per line; reorder; HR verifies; CSV import with a template. **Work Experience Sheet** prints on A4, newest first, with entries ticked or left off. Applicants keep their own until Selected; on appointment the entries move to the new employee record. | Confirm the fields and layout with HR's WES sample; the rest of the PDS is PL-017. | — |
| PL-024 | Certificate | The certificate has the wrong header; use the updated version. | Not ATLAS | The header of the vendor's certificate. ATLAS People issues no certificate of employment or service record. It does issue the **Certificate of Assumption to Duty** with the appointment papers (PL-025): numbered, frozen when issued, with the school's header from Branding and the form number typed in HR settings → Appointment papers. | Nothing to build for the vendor's bug. CBSUA's certificate templates (CBSUA-T-06) are uploaded in Document circulation (owner decision 2026-11-29). When ATLAS prints COEs or service records (PL-059), take the header from Branding, as the appointment papers do. | — |
| PL-025 | Recruitment | Generate the appointment form, certificate of assumption, oath of office (Panunumpa sa Katungkulan) and their PDFs from the selected applicant's data. | Has (2026-11-26), wording to replace with CSC's current forms | **Appoint** on a Selected application (`server/appointment.js`, `shared/appointment.js`; permission `hris.appoint`): pre-filled details (name, address, position, plantilla item, SG/step, salary from `salaryFor`, nature, status never pre-filled, vice and reason, office, campus, dates, publication, board deliberation, signatories). Papers: appointment form, Panunumpa sa Katungkulan, Oath of Office (English), Certificate of Assumption, from editable merge-field wording in HR settings → Appointment papers; each issue is numbered (`APT{YYYY}-{N4}`) and frozen as issued; reprint, cancel and reissue with a reason. **Confirm the appointment** makes the external applicant an employee (same sign-in) or updates the internal one, with an appointment history row; the plantilla item becomes Filled and the opening's count goes up. Date of assumption issues the certificate. The person sees and prints their papers in My HR record. | Replace the built-in wording with CSC's current forms; confirm natures, vice reasons, signatories and the oath text with HR. | — |
| PL-026 | Header | Headers should be dynamic and easy to update. | Configurable (2026-11-29, Document circulation) | The headers come from:<br>- Branding ("Our school, powered by ATLAS"): school name, short name, seal and colours;<br>- HR settings: the employer address and TIN;<br>- the campus;<br>- Finance: the entity name and address;<br>- HR settings → Appointment papers: on the appointment papers, the agency, the place and a form number per paper.<br>ATLAS's own prints have no letterhead block ("Republic of the Philippines", the office, the ISO code, the revision date). | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: One **letterhead** per document template: lines, logo, right-hand block (form no., revision, effective date). It is versioned with an effective date, so old printouts keep their header. | — (later: M) |
| PL-027 | HR posting | Job postings include the monthly salary and the other details of CSC's publication format. | Partly (2026-11-26) | A vacant plantilla item has "Post a job opening", which fills the item no., title, SG and campus (2026-11-26). Job openings show the monthly salary from the salary grade, the plantilla item no. and the CSC qualification standards; the CSC publication print format is still to come. The salary for an SG and step is available (`salaryFor` in `shared/gov-pay.js`). | Vacancy posting from a plantilla item, with the salary filled in automatically, printed in the CSC publication format template. | S |
| PL-028 | Applicant account | Ask only for basic information when creating the account. | Has (2026-11-26) | The applicant sign-up asks only for full name, email, username and password, plus the fields HR turns on (mobile number Optional by default, the rest Hidden). Documents come with each application (`signUpView` in `public/js/hub/app.js`). | Done. HR chooses the extra fields (PL-016). | — |
| PL-029 | Applicant account | Make the applicant workflow user-friendly. | Has (2026-11-26), to review with HR and applicants | The applicant's path:<br>1. ATLAS home → Job openings → **Sign up to apply**.<br>2. People → Job openings → **Apply** (cover note).<br>3. **Your documents**.<br>4. My applications → **See its progress** (stages, notes from HR, the bell).<br>The applicant also has **My work experience** and can choose to join the pool of applicants. Employees apply from self-service with their own account. Not yet reviewed with CBSUA's HR office or with real applicants. | Walk through the flow with CBSUA's HR office and a few applicants, and fix what they find. Not a setting. | S |
| PL-030 | Applicant account | Dates as dd/mm/yyyy per the CSC PDS format. | Partly | Screens show "Aug 7, 2026" (`fmtDate` in `public/js/ui.js`). The new prints write dates out in full: the Work Experience Sheet as "June 3, 2019" (`longDate`, `shared/work-experience.js`), and the appointment papers as "Month d, yyyy" or "ika-d ng …" (`writeDate`, `shared/appointment.js`). Date inputs follow the browser's locale; data is stored as YYYY-MM-DD. | A **date-format setting per printed form** (the PDS prints its own format), leaving storage alone. Confirm the format the current PDS uses (see the questions). | S |
| PL-031 | PDS | Change the format to CSC's updated PDS. | Configurable (2026-11-29, Document circulation) | See PL-017. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: See PL-017 (a versioned PDS schema and print template). | — (later: in PL-017) |
| PL-032 | PDS | An "add another" button at the bottom of repeating sections (trainings and so on). | Partly (2026-11-26) | Work experience has **Add another entry** at the bottom and **Add another accomplishment**, plus a CSV import (PL-023). Other PDS sections wait for PL-017. | Part of the PDS editor: an add button after each repeating section, plus a CSV import for long training lists. | (in PL-017) |
| PL-033 | Employee records | Generate the employee number automatically. | Has | `server/numbering.js` (`employeeNo`): the next free number is suggested on a new record and given if left blank. Its format is under Admin panel → Settings & branding → Numbering. | — | — |
| PL-034 | Employee records | Show the probationary period. | Partly | - Private mode has a "Probationary" status; the government list (`APPOINTMENTS`) has none.<br>- Since 2026-11-26, People → Due dates gives a **probation evaluation** for an original permanent appointment (or a Probationary employee). It is due when the probation period ends: 6 months by default (1–24), set in HR settings → Alerts and due dates. The period counts from the **Date of original appointment** on the record, filled on Confirm the appointment.<br>- HR is told on the bell; the employee is not.<br>- The record does not show when probation ends. | Show "Probation ends …" on the employee record and in My HR record, from the same rule. Per-status rules (renewal months) belong with the lookup-list work. | S |
| PL-035 | SALN | Use the new SALN version. | Configurable (2026-11-29, Document circulation) | ATLAS holds no SALN. The blank form goes in Document circulation (CBSUA-T-09); whether ATLAS should ever hold SALN data is the DPO's decision. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A SALN template (versioned) with declarant and spouse sections. SALN is sensitive: decide first whether ATLAS should hold it (privacy impact assessment). | — (later: M) |
| PL-036 | Leave | Update the leave form header. | Configurable (2026-11-29, Document circulation) | ATLAS prints no leave application (CSC Form 6). Requests are on screen only. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A printable leave application from a template, with the letterhead (PL-026), the credits certification and the recommending and approving signatories (PL-042). | — (later: S) |
| PL-037 | Leave | Show a prompt when no leave credits are available. | Has | `buildRequest` in `server/hris-leave.js` refuses with "Not enough … credits: n day(s) left". The request form shows the days left. | — | — |
| PL-038 | Leave | Sick, Vacation, Forced, Special Privilege and Wellness Leave must be available. | Configurable | Leave types (`/hris/#/leave`, `leaveTypes` area). The defaults are private-sector: SL, VL, Emergency, Maternity, Paternity, **SPL = Solo Parent Leave**, LWOP. There is no Forced Leave rule (taken from VL, forfeited if not used). | HR can add Special Privilege and Wellness Leave now. Add a **CSC leave preset** for government schools (fixing the SPL code clash) and a "charged to another type" rule for Forced Leave. | S |
| PL-039 | Leave | New employees do not earn leave credits automatically. | Partly | `leaveBalances` gives every employee the type's full annual credits from 1 January. HR can override credits per person and year. There is no accrual. | **Accrual rules per leave type**: front-loaded or monthly (1.25 days a month of service), the start (hire date, or after N months), and proration. It also gives CSC-correct balances. | M |
| PL-040 | MERF | A MERF for employees with no lunch in/out entries. | Missing | One time in and time out per day, with a fixed break (`validateEntry`). Only HR corrects the DTR. There is no employee correction request. | A new request kind, **attendance correction (MERF)**: the employee files the missing punches with a reason, and approval writes them into the DTR (like leave). Optionally four punches a day. Owner to decide: CBSUA's MERF form (CBSUA-T-11) can already be circulated in Document circulation, and HR corrects the DTR, so a paper MERF works today. If the owner agrees to count that route, this row becomes Partly ("Paper MERF: the form is in Document circulation and HR corrects the DTR"). | M |
| PL-041 | MERF | Treat a MERF as approved if not acted on within 3–5 days. | Missing | There is no timeout or escalation. | Do not auto-approve, since it would let unreviewed time into payroll. Add **reminders and escalation** in the approval route (after N days, remind, then pass to the alternate approver), with N as a setting. | S |
| PL-042 | MERF | Approving officers and signatories can be chosen or added by hand. | Partly | - Leave and remote-work approvers are any account with `leave.approve` at the campus (`decidersFor` in `server/notifications.js`), and the roles editor can grant it.<br>- There are no per-office approvers, no recommending step and no escalation, and requests print nothing.<br>- People's own papers have named signatories: the appointment papers (HR settings → Appointment papers), the PSIPOP (Plantilla → Signatories, falling back to Finance's) and the comparative list's captions (Assessment templates). Finance has its own. | **Approval routes** per request type: steps (recommending, approving), each resolved to the office head, a named officer or a role, with an OIC/delegate. Reuse the signatory settings above for the names printed on the form. | M |
| PL-043 | WFH | Flexible schedules for employees' different work patterns. | Partly | Each employee has one schedule (shift, break, work days) plus FLEX. Remote work is requested per date range. There are no rotating or alternating patterns. | **Schedule patterns** as a lookup list (e.g. 4-day compressed week, alternating WFH weeks), with dated assignment to employees. Remote days follow the pattern without a request when the policy allows. | M |
| PL-044 | WFH | A WFH monitoring form with targets and accomplishments. | Configurable (2026-11-29, Document circulation) | Remote work records days only, and a remote request takes no attachment: the filled form stays on paper. | Owner decision 2026-11-29: as in the ERP, the CBSUA admin uploads this form in Document circulation (the document catalog) and users download it from Forms & downloads and print it; ATLAS builds no template for it for now. Earlier plan, kept for later: A WFH accomplishment report per remote day or week (targets, accomplishments, supervisor sign-off), from a template. It is attached to the remote request. | — (later: M) |
| PL-045 | Payroll | Add a division showing the salary's source of funds, for filtering. | Partly (2026-11-26) | Plantilla items carry a fund source (fund cluster and fund from Finance's lists) and the register filters by it; payroll filtering and the ORS split by fund are still to come. One payroll fund for everyone (`gov.payrollFund`). `department` is free text. Finance has funds and offices lists. | A **fund source** per employee or plantilla item (fund cluster + office/PAP from Finance's lists). Filter the register by it and split the ORS by fund. | M |
| PL-046 | Late | Convert lateness with the CSC conversion table. | Partly | `computeGovPayslip`: a minute is 1/480 of a day and the total is rounded to 0.001. The CSC table rounds per minute (e.g. 30 min = 0.062), so results can differ by 0.001. | A **conversion table** setting (built-in CSC table as the default), used for leave charges and deductions. | S |
| PL-047 | Late | Proportional deductions for faculty. | Missing | Faculty are paid like other staff, from the work schedule. The README lists teacher leave rules (proportional vacation pay) as not included. | Faculty rules from CBSUA's policy: deductions based on the teaching load, and vacation service credits. Selected per category (`teaching`). | M |
| PL-048 | All modules | Generate the personnel complement and personnel profile automatically. | Partly | - The dashboard counts by department and status; the employee CSV export filters by department, status and category.<br>- **People → Plantilla** (2026-11-26) gives the complement of positions: items by office, campus, fund source, salary grade and status (Filled / Vacant / Unfunded), totals of authorized and actual annual salaries, CSV, and the printed PSIPOP. | - **Report definitions** for the personnel profile (fields, grouping, filters), with print and Excel export: by office, SG, appointment, sex, age band, and education (after the PDS).<br>- Ask whether the plantilla register and the PSIPOP already serve as CBSUA's personnel complement. | M |
| PL-049 | All modules | Generate lists of new and separated employees automatically. | Partly | `hireDate` and `separationDate` are stored. There is no report. | A preset report in PL-048: joiners and leavers for a period, by campus and office, in the format CBSUA files. | S |
| PL-050 | Payslip | Follow the CBSUA payslip format, with signatories. | Partly | A fixed layout (`govPayslipCard` in `payroll-gov.js`): logo, employer, address and TIN, a "received by" line, and no signatories. | A payslip template: sections and labels, signatory slots (e.g. the HRMO, the accountant from Finance's signatories), and the print profile. | M |
| PL-051 | Payslip | The payslip footnote says who generated it. | Partly | The footer says "system-generated by [school]", without the user or the time. | Footnote tokens in the template: `{generatedBy}`, `{generatedAt}`, `{reference}`. Default: "Generated by … on …". | S |
| PL-052 | Employment type | A plantilla position does not automatically mean permanent. | Has | The appointment status (`APPOINTMENTS`) is separate from the plantilla item. Neither the plantilla register (PL-014) nor Appoint (PL-025) infers it: on an appointment, the status is never pre-filled. | Done. | — |
| PL-053 | Prompts | Alerts for employees due for renewal or evaluation, based on the appointment date. | Has (2026-11-26), rules to confirm against CSC rules and HR policy | People → **Due dates** (`server/due-dates.js`, `shared/due-dates.js`; permission `hris.due`): renewal (end date of temporary, casual, contractual, substitute, coterminous appointments; 60/30/7 days before), probation evaluation (original permanent appointment, 6 months; 30 days before), step increment (every 3 years in the same position; 30 days before; never changes pay), compulsory retirement (65; 180 days before), optional retirement (60; off). New record dates: appointment end, original appointment, last step increment (filled on Confirm the appointment; blanks never guessed). Rules, lead days and recipients in HR settings → Alerts and due dates (Settings center). One bell alert per occurrence and lead day to HR (optionally the employee); list with filters, mark done, snooze, CSV, print; HR dashboard card. | Confirm the rules with HR; a head-of-office link is needed before heads can be told. | — |
| PL-054 | Learning & development | Link the IDP to training applications. | Missing | — | Part of an L&D module: an IDP per employee per year, and training applications linked to IDP items, through the approval routes (PL-042). | L (module) |
| PL-055 | Learning & development | No L&D module was presented. | Missing | — | L&D module: trainings, participants, attendance, certificates; training hours feed the PDS. ATLAS Learn can host training content. | L (module) |
| PL-056 | Performance management | Link the IPCR to L&D when the required rating is not met. | Missing | There is no performance management. Payroll can leave a person out of a bonus with the remark "rating below Satisfactory". | SPMS/IPCR module with rating periods. A rule (configurable threshold) creates an IDP item when the rating is below it. The rating feeds bonus eligibility (PEI). | L (module) |
| PL-057 | All modules | All modules must be linked. | Partly | - Leave writes to the DTR, the DTR feeds payroll, payroll goes to Finance (ORS, DV, remittances), and Learn accounts link to employees.<br>- Since November, plantilla items link to employee records and use Finance's offices and fund clusters.<br>- Confirm the appointment turns an applicant into an employee (same sign-in), moves their work experience, fills the plantilla item, and feeds Due dates.<br>- PSIPOP signatories fall back to Finance's.<br>- The rest of the PDS, performance management, L&D and offboarding do not exist yet. | Build the remaining modules on the employee record and the plantilla item, not as separate stores. | (in others) |
| PL-058 | Rewards & recognition | Improve rewards and recognition. | Missing | — | A rewards register (award, date, basis), shown in the 201 file, per CBSUA's PRAISE policy. | M |
| PL-059 | Microtransactions | Requests are available and carry a "system-generated" footnote. | Partly | Leave and remote-work requests exist. There are no requests for certificates (COE, service record) and no printed request slips. | A **request catalog** (types from a lookup list, each with an approval route and output template), with the system-generated footnote token. Academic's document requests are the pattern. | M |
| PL-060 | Offboarding | Allow uploads of supporting documents such as the clearance. | Missing | Separation is only a date and an Inactive status. The clearance form can be circulated in Document circulation (CBSUA-T-16; the demo data has a "Clearance form"), but nothing can be attached to an employee's separation. | A **clearance checklist** per separation (offices to sign off, from a list), with attachments under the upload policy. The record cannot be closed until it is complete. Finance accountabilities (property, cash advances) are already in ATLAS. | M |
| PL-061 | Login & authentication | The generated username differs from the one in the credentials email. | Not ATLAS | The vendor's account email. ATLAS sends no email: HR types or accepts the username, and it is shown on screen when the account is created (`POST /api/hris/employees/:id/account`). | None now. If ATLAS starts sending credential emails, fill them from the saved account, not from the form. With Keycloak, there is no ATLAS password to send. | — |
| PL-062 | Employee ID | Employee ID numbering follows CBSUA's scheme. | Configurable | Admin panel → Settings & branding → Numbering, `employeeNo` (tokens `{YYYY}` `{YY}` `{MM}` `{N}`; yearly reset). The year is the date the number is given, not the hire year, and there is no campus token. | If CBSUA's scheme needs them, add `{CAMPUS}` and hire-year tokens. Otherwise this is a setting now. | S |
| PL-063 | WFH scheduling | WFH scheduling follows the policy and stays flexible. | Partly | See PL-043. | See PL-043. Policy limits (e.g. at most N WFH days a week) become checks on the remote request. | (in PL-043) |
| PL-064 | Participants page | Make the add button easy to notice. | Not ATLAS | A UI detail of the vendor's page. ATLAS's pattern puts the main action as a filled button in the page head ("Add employee", "File a request"). | Keep that pattern for the future L&D participants screen. | — |
| PL-065 | Notifications | Notifications pop up, and forms clear after saving. | Has | A toast after each save, modal forms that close on save, and the bell for requests and decisions. | — | — |
| PL-066 | Application | The EETE rating must not exceed 100%. | Not ATLAS | A computation bug in the vendor's system. ATLAS's assessment templates (PL-018) include the EETE criteria (Education, Experience, Training, Eligibility), with an exam, an interview, a work sample or a teaching demonstration. The weights must total exactly 100%, and each score is 0–100, so no total can exceed 100 (`shared/recruitment-assess.js`). | Nothing to build: done in PL-018 and PL-021. | — |
| PL-067 | Leave | A leave request cannot go ahead without enough credits. | Has | Filing is refused when credits are short. Approval re-checks the balance. HR recording past leave needs an explicit "Allow going over the balance" tick. | — | — |

### Counts

| Tab | Has | Configurable | Partly | Missing | Not ATLAS | Total |
|---|---|---|---|---|---|---|
| People (HRIS) | 20 | 8 | 25 | 8 | 6 | 67 |

Updated 2026-11-29: PL-029 moved from Partly to Has (the applicant flow is built; it is still to review with HR
and applicants).

## Configurability themes

One configurable mechanism each, grouped by the items it would serve.

### 1. Document templates and print layout

Deferred: owner decision 2026-11-29, forms go through Document circulation and ATLAS builds no document
templates for now. The rest of this theme is kept for later.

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
- Nobody may decide their own request (`notOwnRecord`).
- The bell tells approvers.
- Permissions per account type can be changed in Roles and permissions.

**To add:** per request type:
- ordered steps (recommending, approving), each resolved to the office head, a named officer or a role, with an OIC/delegate and dates;
- reminders and escalation after N days instead of auto-approval;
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
- **PL-017, PL-031, PL-023, PL-030 PDS:** the exact PDS revision meant by "2026 version", with a filled sample, the Work Experience Sheet sample, and the date format that revision prescribes.
- **PL-035 SALN:** the SALN form version, and whether CBSUA wants ATLAS to hold SALNs at all (the DPO to confirm under the privacy assessment).

**Forms, headers and payslips**
- **PL-024, PL-026, PL-036 headers:** the updated letterhead and the current leave application (CSC Form 6) and certificate samples, with their form or ISO codes.
- **PL-001:** the list of forms that must print on Legal or landscape, with a sample of each (the IPCR and the budget forms).
- **PL-050, PL-051 Payslip:** the CBSUA payslip sample with its signatories and footnote wording.

**Recruitment**
- **PL-018, PL-021, PL-066 Recruitment ratings:** CBSUA's merit selection plan and the selection board's rating sheets (EETE weights, exam, interview, work sample, performance rating) for faculty and for non-teaching staff.
- **PL-027 Posting:** a sample of the CSC publication format CBSUA uses.
- **PL-025:** samples of the appointment form, certificate of assumption and oath of office (Panunumpa sa Katungkulan), and the appointing and attesting officers.
- **PL-003 Applicant accounts:** confirm the 365-day expiry.

**Leave and attendance**
- **PL-038, PL-039 Leave policy:**
  - whether credits accrue monthly (1.25 days) or are given at the start of the year;
  - when new hires start earning;
  - the Forced Leave rule;
  - which circular the Wellness Leave follows;
  - the vacation service credits for faculty.
- **PL-040, PL-041, PL-042 MERF:** the MERF form and policy, the approving officers per office, and acceptance of escalation instead of auto-approval after 3–5 days.
- **PL-043, PL-044, PL-063 WFH:** CBSUA's flexible work arrangement policy (allowed patterns, limits per week) and the WFH accomplishment form.
- **PL-046, PL-047 Tardiness:** the conversion table in use, and the written policy on proportional deductions for faculty.

**Payroll and remittances**
- **PL-009:** which agency upload formats CBSUA files (GSIS, PhilHealth, Pag-IBIG, BIR alphalist), with a recent file of each.

**Reports and dashboard**
- **PL-048, PL-049, PL-013 Reports:** samples of the personnel complement, the personnel profile and the new and separated employees reports, and the charts management wants.

**Numbering and uploads**
- **PL-062 Employee ID:** a sample of the CBSUA employee ID number and how it is built (campus, year hired, serial).
- **PL-006, PL-007 Uploads:** confirm the 2 MB cap (applicant documents: 2 MB by default; leave certificates: 5 MB) and whether Word and Excel files are wanted as applicant attachments.

**Performance, L&D, rewards and offboarding**
- **PL-054, PL-055, PL-056, PL-058:** the IDP form, the SPMS/IPCR forms and rating thresholds, the L&D policy, and the rewards (PRAISE) policy.
- **PL-060 Offboarding:** the clearance form and the offices that sign it.

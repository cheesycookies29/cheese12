# Round 1: Guardian (law, regulation, privacy and controls)

**Slice:** the 47 Missing rows (FMIS 32, LMS 8, UIS 7), read against COA (GAM, circulars), RA 12009 and its IRR,
DBM, BIR, CHED, DepEd (the laboratory high school) and the Data Privacy Act (RA 10173).
**Method:** each row read in the brief, the matrix files and the two earlier council READMEs, and spot-checked
in the code where a control is at stake (paths relative to `lms/`).
**Severity:** **Mandatory** = a breach of a law, a COA disallowance risk, or a broken council condition.
**Strongly recommended** = a control an auditor or the NPC would expect. **Advisory** = good practice.
**Citations:** I name a rule by number only where I am confident. "To confirm" means CBSUA's legal office, DPO,
BAC secretariat or COA auditor must confirm the exact rule or edition before we build.

## Position

**Core recommendation:** almost every Missing row asks for something the rules support, and several (PL-27, 28,
119, 55, 117, 92, 94, 109–111) ask ATLAS to add a control the rules require. Six requests, as worded, would
weaken a control: PL-47, 48, 49, 50 (cut prescribed ACIC fields), PL-65 (delete accounts) and PL-29 (RFQ with no
supplier). Each has a safe version below. Two more carry a hidden weakening in the matrix's own proposal: PL-119's
"block or warn, as a setting" contradicts owner decision 3, and PL-37/41/46's "head of office" must never replace a
signatory the form prescribes.

**Key argument:** the rules that matter here are about evidence. RA 12009 needs every procurement traceable to an
approved APP line; COA needs prescribed forms with their certifications intact, documents with their supporting
papers (COA Circular 2012-001), and numbers that are never reused; CHED and DepEd need permanent records that
are accurate and traceable to their source; the Data Privacy Act needs a lawful basis, a notice, proportionate
collection and security for each new flow (old LMS, proctoring logs, FTEES, legacy records, attachments). ATLAS
can meet all of that, but only after the deferred safeguards, because most of these rows create new records
whose value as evidence depends on storage that does not lose writes, audit logs that are not trimmed, and
separation of duties enforced in code.

**Risks if ignored:**
- **Regulatory (high):** a PR without an APP line, or a PR over the PPMP allowed by a "warn" setting, is
  procurement outside the APP (RA 12009). ACIC fields removed without COA's written agreement are a finding on the
  disbursing officer's accounts.
- **Privacy (high):** exam page-leave logs, FTEES feeds, the old LMS export and legacy records are new processing
  of students' (and for the laboratory high school, minors') data, with no notice, PIA or DPO sign-off in place.
- **Audit (high):** routing logs, APP amendments, graduation records and legacy imports go into audit logs that are
  trimmed at 20,000 (Academic) and 30,000 (Finance) entries (`server/academic.js:63`, `server/fees.js:50`,
  `server/finance.js:102`).

**Dependencies on other domains:** Architect: the storage move and one transaction per request before any row
that creates records; a single numbering engine (F5); signatories frozen on signing (F4). Controller: the
prescribed ACIC/RCI/FAR layouts and the year-end treatment of unreleased checks. Advocate: notices shown to
students in the exam and FTEES flows.

## Requests that would weaken a control, and the safe version

| Row | As asked | The control at stake | Safe version | Severity |
|---|---|---|---|---|
| PL-47 | Remove the ACIC No. | The ACIC is a prescribed form (GAM App. 39) the servicing bank uses to validate checks drawn on the MDS account. Its serial is how the bank, the accountant and COA match each advice to the checks. | Keep the number. ATLAS issues it from the one numbering engine (F5) and keeps it even if a layout ever hides it. Hiding it on print only with the COA auditor's **and** the bank's written agreement, filed in ATLAS with the template change. | Mandatory |
| PL-48 | Remove the allocation number | Ties each check to the NCA it draws on; without it the bank cannot check the NCA balance. | As PL-47. If the request means CBSUA's bank no longer needs it, get that in writing from the bank. | Mandatory |
| PL-49 | Remove "Received by", "Verified by", "Posted by" | These are the acknowledgement and verification blocks, the evidence that the bank received the advice and someone checked it. | Keep the blocks. If the bank now takes the ACIC electronically, replace the wet signatures with the bank's electronic acknowledgement (reference, date, time) recorded on the ACIC in ATLAS, only after COA agrees in writing. | Mandatory |
| PL-50 | Remove the object code column | Lower risk; the object code supports the check against the allotment class. | A column switch, but only with the same written agreement; ATLAS keeps the code in its data. | Strongly recommended |
| PL-65 | Delete unused accounts with no balance | The Revised Chart of Accounts is prescribed by COA; an agency does not delete prescribed accounts, and a deleted account breaks old reports and the audit trail. | As the matrix: prescribed (default) accounts are hidden, never deleted; an account the school added and **never posted to** may be deleted, with a logged reason; any account ever used is only switched off. | Mandatory for prescribed accounts |
| PL-29 | Supplier name not required on the RFQ | Canvass integrity: the auditor checks that the RFQ really went to several suppliers (the "three quotations" practice) and that the quotes match. A generic RFQ with no distribution record allows paper canvasses. | The printed RFQ may be generic (posted, or sent to many), but ATLAS records **who it was sent to** (supplier, date, how, by whom), the PhilGEPS posting reference where required, each quote received, and warns below the minimum number of suppliers the mode requires (number per RA 12009 IRR, to confirm). | Strongly recommended |
| PL-119 | "Block or warn, as a setting" (the matrix's own proposal) | Owner decision 3 (2026-11-30): a PR must cite an APP line, and once on, the rule cannot be switched off. A "warn" mode lets a PR exceed the approved plan. | **Block** a PR line that exceeds the PPMP/APP quantity or amount; the way out is an approved PPMP/APP amendment, not an override. "Warn" only for a unit price above the plan's estimate while the line total stays within it. Locked as a prescribed setting. | Mandatory |
| PL-37, 41, 46 | Signatory is "the immediate head of office" | Each report has a certifying officer the form names (for example the disbursing officer certifies the RCI). | Add "head of the preparer's office" as a reviewer ("Noted by") slot; never replace the certifying officer the form prescribes. If the preparer is the head, the slot goes one level up, never to the preparer. Freeze the name at signing (F4). | Mandatory |

## Row by row

Verdict: **Rules** = the request matches the rules (often the rules require it). **Conditional** = matches the rules
with the condition stated. **Weakens** = see the table above. **Policy** = CBSUA must decide or confirm first.
Safeguard codes: **S** storage move and one transaction, **A** audit logs never trimmed, **D** separation of duties
in code, **P** "prescribed" settings level, **F4/F5/F6/F7/F8** the first council's defects, **PIA** the privacy
pack (notice, PIA, DPO sign-off).

### FMIS: budget and procurement planning

| Row | Verdict | The rule and the Guardian's condition | Needs |
|---|---|---|---|
| PL-04 APP/PPMP in realignment | Rules, conditional | Realignment is a modification of allotment with an authority behind it: DBM approval or the GAA's general provisions for Fund 01 (the SUC President's authority to use savings is limited by the GAA, to confirm), a Board of Regents resolution for internally generated income under RA 8292. Record each realignment as a modification citing that authority, never as an edit of the allotment; the PPMP/APP amendment follows it. | S, A, D (prepared and approved by different people) |
| PL-12 Budget per office | Rules | An internal sub-allocation. Office allocations may not add up to more than the allotment; the ORS draws on its office's allocation; Box B stays with Budget. | S, D |
| PL-13 FRA | Rules | CBSUA's own report from PL-12. Needs a sample. | — |
| PL-17 Monthly zeros | Rules | Months must add up to the allotment (DBM BED forms). No issue. | — |
| PL-22 PPMP versions | Rules | RA 12009 and its IRR expect an indicative PPMP with the budget proposal and a final one after the GAA, then amendments and supplements. Each version is approved by the head of the office (not the preparer), keeps its history, and the approved one cannot be edited, only amended. | S, A, D, F5 |
| PL-24 APP versions | Rules | The APP is approved by the Head of the Procuring Entity and must be posted (RA 12009 transparency; where and when, to confirm). Same versioning as PL-22; posting date and reference recorded. | S, A, D |
| PL-25 Simpler APP updating | Rules, conditional | "Simpler" must mean consolidated from the approved PPMPs, never retyped or edited in place. Every change is an amendment with a reason and approval. | as PL-24 |
| PL-26 CSE prices yearly | Rules | Common-use supplies are bought from the Procurement Service–DBM; the price list comes from its catalogue (rule under RA 12009, to confirm the section). Each list is dated, its source and importer recorded; the PPMP/PR keeps the price it used. The import must be one transaction with a preview (not the settings-import snapshot pattern, F7). | S, F7 |
| PL-27 PR without an APP | Rules (decided) | RA 12009: no procurement outside the approved APP. Owner decision 3 stands: typed APP reference now, locked once on. Confirm with the BAC how **emergency** procurement is handled: the safe path is an urgent APP amendment approved by the HOPE before the PR, flagged as emergency, not a bypass. | P, A |
| PL-28 PR from the PPMP | Rules | PR lines picked from the office's approved PPMP. | S, P |
| PL-29 RFQ, no supplier | Weakens as worded | See the table: generic print, recorded distribution and quotes. | F5, A |
| PL-119 PR over the PPMP | Rules; matrix proposal weakens | See the table: block, not a setting. | P, D |

### FMIS: cashier and disbursement reports

| Row | Verdict | The rule and the Guardian's condition | Needs |
|---|---|---|---|
| PL-36 RCI periods | Rules | Report of Checks Issued (GAM App. 35, as the matrix has it). The prescribed columns and the disbursing officer's certification stay; the period picker and Excel export are fine. | F5, F4 |
| PL-37 RCI signatory | Conditional | See the table: an added "Noted by", resolved from the office head and frozen at signing; ask CBSUA which office (matrix question 4). | F4, D |
| PL-41 ADA signatory | Conditional | As PL-37, on the Report of ADA Issued (App. 13). | F4, F6 |
| PL-46 Checks on hand signatory | Conditional | As PL-37. Ask which report "checks on hand" is. | F4 |
| PL-47 ACIC No. | Weakens | See the table. | F5, P |
| PL-48 Allocation No. | Weakens | See the table. | P |
| PL-49 Received/Verified/Posted | Weakens | See the table. | P |
| PL-50 Object code | Weakens (lower) | See the table. | P |
| PL-51 ACIC only for DBP accounts | Rules, reworded | The rule is about the **kind** of account, not the bank: the ACIC is for checks drawn on the MDS account against an NCA. Flag each bank account as MDS / government depository / other; the ACIC lists MDS accounts. Do not hard-code a bank's name. | F6 |
| PL-52 Unreleased checks report | Rules | Useful control: checks prepared but not received. Age them and flag stale checks (a check is commonly stale after six months, to confirm). The year-end treatment of unreleased checks (reversal or cancellation entries) is for the Controller and auditor. Note: the Box E receipt date is typed today (`server/finance-cash.js:286`), so the age can be backdated; record the server time beside it. | A |
| PL-53 Yearly | Rules | Period picker. | — |
| PL-54 Report of Disbursements | Rules | A DBM–COA financial accountability report (FAR No. 4 in the joint circular on FARs; confirm the edition and layout with the Budget Office). Prescribed layout, fixed. | F6 |
| PL-55 Cashier receiving time | Rules (a control) | A routing log supports COA's review and the processing times under RA 11032 (Ease of Doing Business). The time is the server's, the receiver is the signed-in person, nothing can be backdated or edited, and corrections are new entries. | S, A |

### FMIS: accounts, statements, property, attachments

| Row | Verdict | The rule and the Guardian's condition | Needs |
|---|---|---|---|
| PL-65 Delete accounts | Weakens as worded | See the table. The matrix's partial decline is right. Today accounts are only switched off and defaults come back (`server/finance.js:79-84`). | A |
| PL-92 SCNA/E title | Rules | PPSAS 1 and the GAM name it "Statement of Changes in Net Assets/Equity". The title is fixed, not a setting. | — |
| PL-94 Cash flows and Notes | Rules | PPSAS 1 and 2 require both; the GAM prescribes the direct method for the cash flow statement (to confirm the chapter). The activity mapping per account is a setting the Accountant owns and changes are logged; the Notes are the Accountant's text with ATLAS's schedules, and the issued set is frozen. | A, F4 |
| PL-109 IIRUSP | Rules | COA Circular 2022-004 on semi-expendable property (annex numbers to confirm, matrix question 15). **A control gap this exposes:** one person with `finance.property` records the disposal and the derecognition entry posts at once (`server/finance-supply.js:586-605`). The IIRUSP carries the inspection and the approval of disposal; record those (inspection officer, approving head, disposal committee, COA witness where required) before the entry posts. | D, F5 |
| PL-110 RegSPI | Rules | Same circular. From the ICS issues; no issue. | — |
| PL-111 RSPI | Rules | Same circular; the RSPI supports Accounting's entry for issues. No issue. | — |
| PL-117 Attachments follow the document | Rules (a control), with privacy conditions | COA Circular 2012-001 lists the supporting documents per transaction; the Box C checklist matches it. Conditions: (1) attachments cannot be removed or replaced once the step that relied on them is signed (keep a hash and versions); (2) they follow the document's access rules, not "anyone in Finance" (they carry IDs, bank details, payroll and sometimes medical papers: DPA §20 security); (3) they are in the backup and in the retention matrix (financial records, period per the National Archives schedule, to confirm); (4) e-copies do not replace the originals the COA auditor receives unless the auditor agrees. | S, A, D, PIA |

### LMS (Learn)

| Row | Verdict | The rule and the Guardian's condition | Needs |
|---|---|---|---|
| LMS-PL-06 Migrate the old LMS (VLP) | Conditional (privacy) | Course content only, as the matrix says. Use the export's "without user data" option (in Moodle, a backup without users), and scan what comes over for student names inside forum posts, file names and feedback. Past LMS grades and submissions are not official records (the official grades are the UIS's): do not migrate them; if CBSUA wants them kept, they stay in the old system's archive under its retention period. The VLP contract should be checked for data return and deletion at the end (DPA §14 on subcontracting). Teachers' materials: who owns them is CBSUA's IP policy under RA 8293, to confirm; moving them within CBSUA's own systems is not in doubt. | S, PIA |
| LMS-PL-10 Teacher-defined types | Policy | The grading system is a university academic policy (Academic Council, approved by the Board of Regents under RA 8292, to confirm). The matrix's answer (a school policy, teachers within limits, weights shown to the dean) is right. Changes apply to new terms only, are logged, and a class's weights are frozen once its grade sheet is submitted. | P, F7, D (dean approves) |
| LMS-PL-11 Copy class content | Rules | No student data or scores copied (the matrix says so). Advisory: third-party files keep their licence terms. | — |
| LMS-PL-14 Exam integrity | Conditional (privacy) | Logging page-leave events and full-screen exits is monitoring of students. The lawful basis is the university's public function (DPA §12(e)), but it must be **proportionate** (§11): log events only during the attempt, no webcam, microphone or screen recording, no software on students' own devices. Students are told before the exam what is logged (in the privacy notice and on the quiz start screen), can see their own log, and the log is a flag for the teacher, never an automatic penalty. Keep the logs a short, fixed time (for example until the grade appeal period closes, to confirm), then delete. Safe Exam Browser only in school laboratories. Do not call it a lockdown (matrix conflict 2). | S (per-attempt events are a high-volume per-student collection), PIA |
| LMS-PL-15 FTEES link | Conditional (privacy) | Faculty evaluation by students also feeds faculty ranking (NBC 461, to confirm FTEES's role). Rules for the link: (1) if FTEES is run by a vendor or another office's server, a written agreement (outsourcing under DPA §14, or a data sharing agreement under NPC Circular 2020-03 if another controller); (2) send the minimum: section, teacher and a student identifier or token, not profiles, emails or grades; (3) over an authenticated HTTPS API or a logged export, never e-mailed spreadsheets; (4) the evaluations must stay anonymous to the faculty member; (5) results imported into People are employee personal data, seen only by HR and the evaluators. Needs the FTEES specification and who runs it. | PIA, A |
| LMS-PL-16 Rubrics | Rules | No issue. Advisory: show the rubric to students before they submit. | — |
| LMS-PL-18 Question import/export | Rules | Exam confidentiality: question banks seen only by the course's teachers, exports logged. | A |
| LMS-PL-20 Scored in class | Rules | Scores typed by the teacher of record only, each entry logged with who and when, and nothing changes once the grade sheet is submitted except through the grade-change route. | S, A, D |

### UIS (Academic)

| Row | Verdict | The rule and the Guardian's condition | Needs |
|---|---|---|---|
| UIS-PL-21 Graduation record | Rules, conditional | The graduation remark must cite the authority that confirmed the graduates. For a state university that is usually the **Board of Regents resolution**; CHED Special Orders are for private HEIs (to confirm with the registrar). The record is entered by the registrar and checked by a second person, only for a student the evaluation shows complete (`/reports/graduation` already computes it), honors computed from the academic policy's rules, not typed. Once a TOR is issued with it, it changes only by a logged correction. | S, A, D, F4 |
| UIS-PL-33 Form 137 / SF10 | Policy first | DepEd governs the laboratory high school's records: SF10 is the learner's permanent record, grades per DepEd Order No. 8, s. 2015 (quarterly grades, transmutation), the LRN as identifier (ATLAS already validates its format, `shared/registration.js:84`). Questions before building: (1) does CBSUA want ATLAS to be the system of record for basic education, alongside DepEd's LIS, or only to print? (2) DepEd's rules on how SF10 is released (school to school on request, to confirm with the Division). Learners are **minors**: the PIA must cover them, parents' or guardians' access, and the retention of permanent records. | Decision, S, PIA |
| UIS-PL-35 Old records | Conditional | Permanent academic records (keep for good under the National Archives schedule, RA 9470, period to confirm). Lawful basis is the university's legal duty and public function; no new consent is needed, but the notice must say it. The import is the storage gate's own condition: into tables, `source: legacy`, per-campus counts and checksums, one batch logged and verified by a second person, the scanned source kept, and legacy rows corrected only through the grade-change route (accuracy, DPA §11(c); the student's right to rectification, §16). | S, A, D, PIA |
| UIS-PL-42 GWA certification | Conditional | Which grades count in the GWA is the academic policy's (for example NSTP, PE), not ATLAS's. **F8:** the public check (`server/academic.js:1053-1063`) returns the name and GWA of any valid code. A GWA certificate makes that exposure its purpose; the DPO should decide F8 before this ships (show only what the paper shows, after the code is entered, as now). | F8 |
| UIS-PL-44 Form 137 printing | Policy | As UIS-PL-33. | as UIS-PL-33 |
| UIS-PL-50 Header and footer | Conditional | Theme 1 is deferred (owner, 2026-11-29). When built: registrar sign-off and preview, the template version kept on every issued document, and locked parts (verification code, QR, signatory block, "Nothing follows"), as matrix conflict 10. Text typed by CBSUA is its data; ATLAS ships no CBSUA name or logo. | F4, P |
| UIS-PL-53 TOR deficiency remarks | Conditional; partly there | ATLAS already tracks admission requirements per student, with who and when (`server/academic.js:216`). The remark should come from that record (for example "Lacking: Form 137"), not free text typed onto an official document, and must never state a money debt or anything sensitive. It must not appear on the public check. Needs CBSUA's wording. | F8 |

## Rows that depend on the deferred safeguards (owner, 2026-11-30)

None of these should go live before the safeguards they lean on. Building in the sandbox is fine; real CBSUA
data is not.

| Safeguard | Rows that depend on it |
|---|---|
| **Storage and one transaction** | Every FMIS row (Finance is "not yet" until the storage move, `fmis.md`); UIS-PL-21, 33/44, 35; LMS-PL-06, 14, 20; PL-117 (files outside `db.json` must be in the same backup) |
| **Audit logs never trimmed** | PL-04, 22, 24, 25, 27, 29, 52, 55, 65, 94, 117; LMS-PL-15, 18, 20; UIS-PL-21, 35 |
| **Separation of duties in code** | PL-04, 12, 22, 24, 37/41/46, 109, 117, 119; LMS-PL-10, 20; UIS-PL-21, 35. Also: administrators must not be approvers in any new route (today `admin` holds `*`, `shared/roles.js`) |
| **"Prescribed" settings level** | PL-27, 28, 119 (APP rule locked); PL-47–50 (prescribed ACIC fields); PL-65 (default accounts); LMS-PL-10 (grading limits); UIS-PL-50 (locked template parts) |
| **F4 frozen signatories** | PL-36, 37, 41, 46, 94; UIS-PL-21, 50 |
| **F5 one numbering engine** | PL-22, 29, 36, 47, 109 (PPMP/APP, RFQ, RCI, ACIC, IIRUSP numbers) |
| **F6 ADA journal and App. 80** | PL-41, 51, 54 |
| **F7 settings log and import snapshot** | PL-26 (price import); LMS-PL-10 (policy history) |
| **F8 GWA on the public check** | UIS-PL-42, 53 (and 21 if honors are shown) |
| **Privacy pack (notice, PIA, DPO)** | LMS-PL-06, 14, 15; UIS-PL-33/44, 35; PL-117 |

## Rows that need a CBSUA policy or legal answer before building

1. **PL-47–50 (ACIC):** the COA auditor's and the servicing bank's written position on each field. Without it,
   build the ACIC with every prescribed field and no switches.
2. **PL-27 / PL-119:** the BAC's handling of emergency procurement and the APP reference format (matrix question 17).
3. **PL-04:** who approves realignments per fund (DBM, the President under the GAA, the Board of Regents).
4. **PL-37/41/46:** which office's head, and on which slot (added reviewer, not the certifying officer).
5. **LMS-PL-14:** the DPO's approval of the integrity log (what is logged, the notice, how long it is kept).
6. **LMS-PL-15:** what FTEES is, who runs it, and an agreement if it is not CBSUA's own system.
7. **LMS-PL-06:** the VLP export without user data, and CBSUA's IP policy on course materials.
8. **LMS-PL-10:** the academic policy on activity types and weights (Academic Council or Board of Regents).
9. **UIS-PL-21:** the authority cited on the TOR for graduation (Board of Regents resolution or other).
10. **UIS-PL-33/44:** whether ATLAS keeps basic-education records at all, and DepEd's release rules for SF10.
11. **UIS-PL-42 / F8:** the DPO's decision on what the public check shows.
12. **PL-117:** the retention period and whether the COA auditor accepts e-copies of supporting documents.

## Order, from the compliance angle

- **Safe quick wins once Finance's gates are met** (record prints with no policy question): PL-92 title, PL-109–111
  (with the disposal approval step), PL-52/53, PL-36 and PL-54 to the prescribed layouts, PL-51 as an account
  type flag, PL-55 routing log, LMS-PL-16, LMS-PL-11, LMS-PL-20.
- **Procurement planning wave** (PL-04, 12, 13, 22, 24–28, 119, 29) as one package under RA 12009, built so the APP
  rule is locked from the first day; do not ship PL-28 or PL-119 with a "warn only" mode.
- **After the privacy pack:** LMS-PL-14, LMS-PL-15, LMS-PL-06, UIS-PL-35, PL-117.
- **After a CBSUA decision:** UIS-PL-33/44, UIS-PL-21 wording, UIS-PL-42 (F8), LMS-PL-10.
- **Do not build as asked:** PL-47, 48, 49 and 50 as plain column switches, PL-65 as deletion of prescribed or used
  accounts, PL-29 without a distribution record, PL-119 as a switchable warning, and any "lockdown" claim for
  LMS-PL-14. Each has the safe version above.

## Non-negotiables before any of these rows goes live

1. The deferred safeguards that row depends on (table above), and the storage move before any new record type.
2. No procurement path outside an approved APP line, and no setting that turns that off.
3. No prescribed form field or certification removed without the COA auditor's written agreement filed in ATLAS.
4. A DPO-approved notice and PIA entry for every new flow of students' data (proctoring logs, FTEES, legacy
   records, migration, attachments), and minors covered before any laboratory high school record is held.

# Skeptic, round 1: the 47 Missing rows

**Lens:** risk and honesty. I tried to prove each status wrong. Then I looked for proposals that would weaken a
control, promise something ATLAS cannot do, or are too small for what they touch. Paths are relative to `lms/`.
Line numbers are from the code as it is on 2026-12-09.

**Core recommendation:** about 40 of the 47 statuses hold. But a good part of the to-do list is built on an
assumption the code does not support: that one control at the PR is enough. Today a PO can be made with no PR, and
an ORS with no PO. So any APP or PPMP rule placed only on the PR can be walked around. Several S estimates also
assume shared parts that do not exist yet: a period picker, a user-to-office link, check booklets, and MDS bank
accounts. Fix four existing defects first. Then ship the read-only reports. Keep everything that adds new data
behind the deferred storage and separation-of-duties gates.

## 1. Status corrections (with evidence)

| Row | Matrix | Should be | Evidence and reason |
|---|---|---|---|
| LMS-PL-20 | Missing | **Partly** | Teachers type any final grade from 0 to 100 (`server/classroom.js:452-475`), and there is a **Fill empty finals from running %** button (`public/js/portal/views/classes.js:429-432`). So work done in class can already count in the final grade. What is missing is recording each in-class activity. |
| UIS-PL-42 | Missing | **Partly** | The Certificate of Grades prints the term GWA (`server/academic.js:983-986`, `public/js/academic/views/documents.js:204`). The TOR prints the cumulative GWA (`academic.js:979`). Only a standalone GWA certificate is missing. |
| UIS-PL-50 | Missing | **Partly** | The document header already comes from Branding: logo, school name and campus (`documents.js:239-242`, `documentPayload` `academic.js:976`). The footer and address lines are fixed. HRIS PL-026, the "same need", was moved to Partly on 2026-11-30, so the two rows should agree. |
| FMIS PL-92 | Missing, M | **Not ATLAS (vendor's title); "(in PL-94)"** | It asks to rename the vendor's statement. ATLAS has no SCNA/E to rename. PL-94 (L) already includes building the SCNA/E, so the M here **counts the same work twice**. |
| FMIS PL-17 | Missing | **Not ATLAS** | It is a quirk of the vendor's form (blank monthly fields). ATLAS has no monthly fields (`finance-budget.js` `budgetLine` has no months). The real request is a monthly disbursement program; if CBSUA wants it, give it its own row. |
| FMIS PL-48, 49, 50 | Missing, S each | **Declined pending COA and the bank; "(in PL-47)"** | These ask to remove fields from the vendor's ACIC. ATLAS has no ACIC. Three S's for switches on a form that does not exist inflate the effort, and the switches themselves are harmful (section 2). |
| FMIS PL-53 | Missing, S | **"(in PL-52)"** | A yearly period on the same report. It also needs the theme-3 period picker, which is not built. Each report today has its own selector (fmis.md theme 3). |
| UIS-PL-44 | Missing, "(in UIS-PL-33)" | **Ask first** | "Form 137 for printing" at a college campus is often the registrar's *request letter for Form 137* sent to the student's former high school, not a laboratory-school SF10. If so, it is a form for Document circulation (Configurable), not part of an L build. |

Statuses I tried to break that **hold**: PL-04, 12, 13, 22, 24–28, 36, 47, 51, 54, 55, 65, 94, 109–111, 117, 119;
LMS-PL-06, 10, 11, 14, 15, 16, 18; UIS-PL-21, 33, 35, 53. Nothing in `server/`, `shared/` or `public/js/` does
these: I searched for ppmp, rfq, acic, rubric, aiken, gift, moodle, FTEES, copy/clone, visibilitychange, graduation
record, DepEd, SF10 and legacy.

Two notes that change no status:
- The PPMP paper form is listed in the form catalog (T-32, `shared/form-catalog.js:84`). Offices can download it
  once the admin uploads it. That is paper, not the planning control.
- The bank reconciliation already lists checks issued but not yet cleared (`server/finance.js:775-790`). The data
  for an RCI exists; the report does not.

## 2. Proposals that would cause harm, or that promise too much

| Row | Risk | Severity | What to do instead |
|---|---|---|---|
| **PL-27** (typed APP reference) | **Easy to go around.** `POST /api/finance/pos` takes an optional PR (`finance-supply.js:198-206`, `prId: pr?.id \|\| null`). `POST /api/finance/obligations` needs no PO (PL-03). Putting the rule on the PR only moves the gap to the PO. Also, a free-text "APP ref" accepts anything ("N/A", "APP 2027"): it looks like a control to COA but checks nothing. | High | Require an approved PR (or an APP reference) on every PO. Give the reference a fixed format, and let the BAC secretariat confirm it on the PR. The "cannot be switched off" lock should be the deferred **prescribed level** (owner decision 5), not a one-off lock. **M, not S.** |
| **PL-119 / PL-28** ("block or warn, as a setting") | A "warn" or "off" setting turns RA 12009's "no procurement outside the APP" into an option. Also, PO lines are not checked against the PR: the PO's `items` come from the request body, and its total is never compared with the PR's (`finance-supply.js:203-210`). A PR within the PPMP can still become a larger PO. | High | Block by default. Allow "warn" only as a dated transition that ends by itself. Check PO lines against the PR and the PPMP balance too, and release the balance when a PR or PO is cancelled. |
| **PL-47–50** (ACIC column and signature switches) | The software cannot check "only with the COA auditor's and the bank's written agreement". Whoever holds `finance.settings` flips the switch. The ACIC number and the allocation/NCA reference are what the bank and the auditor match against. Removing "Received by" removes the proof the bank got the list. | High | Build the prescribed App. 39 ACIC only. If COA and the bank agree in writing, change the layout in code, in a release, with the letter on file. Do not build switches. |
| **PL-25** ("simpler APP updating") | If "simpler" means editing the approved APP in place, it skips the HoPE's approval of each update and the re-posting. Today's budget screens show the pattern to avoid: an appropriation is edited in place (`finance-budget.js:104-111`), and an allotment can be deleted (`DELETE /api/finance/allotments/:id`). | High | The matrix's proposal (consolidate from approved PPMPs, change only by a numbered, approved amendment) is right. Write "never edited in place" into the row. PL-04's realignment needs a modification document as well, not an edit: there is no modification kind in `ALLOTMENT_KINDS` (`finance-budget.js:14`). |
| **PL-65** (delete accounts) | The proposal (hide, never delete) is right, but "never posted to" is too narrow. Accounts are also referenced by bank accounts (`code`), revenue and fee items, ORS lines, PO lines, property classes and ATCs. Also, a custom account's **title can be changed after it is used** (`finance.js:606`), which silently changes the titles on past reports. | Medium | "Unused" must mean no reference anywhere, settings included. Lock the title once an account has entries. |
| **PL-109** (IIRUSP print from the disposal) | Under COA Circular 2022-004 the IIRUSP comes **before** disposal: inspected, then approved by the head of agency. ATLAS disposes in one step, by one person with `finance.property`, and the loss is posted at the same moment (`finance-supply.js:586-609`). A form printed afterwards makes an unapproved disposal look approved. Each item also gets its own IIRUP number (`:589`), so "several items per report" has no data to draw on. | High | Two steps (proposed and inspected, then approved by a different person, then derecognized) and a disposal batch with one number. **M, not S.** |
| **PL-110/111** (RegSPI, RSPI) | Property is one record per unit, and each issue takes a new ICS number (`finance-supply.js:573`). Fifty chairs issued together get 50 ICS numbers, while on paper one ICS covers them. Returns have no document number (`docNo: ''`, `:584`), so the register's "returned" column cannot cite one. | Low | S, if CBSUA accepts one row per unit (label it so). Batch issues are M. Ask question 15 first. |
| **LMS-PL-10** (class activity types) | `standing()` reads the weights live (`classroom.js:407-437`), and "Fill from running %" copies the result into final grades. A teacher who can re-weight after seeing the scores can move the grades. A school-wide edit today also re-weights every running class. | High | Freeze a class's types and weights at the first score, or at least at grade-sheet submission, and print them on the sheet the dean approves. Changes after that go through the dean. |
| **LMS-PL-14** (exam integrity) | The matrix is right not to promise lockdown. The other risks: page-leave logs are full of false alarms on phones (a call, the screen locking, the network dropping). `security.schoolNetworks` is a campus's shared exit address, kept for the rate limits (`api.js:153-160`); it means "on campus", not "in the exam room". "One question at a time" means nothing if the client already has all the questions. | Medium | Show logs to the teacher as signs, never as an automatic penalty, and say so in the privacy notice. Serve one question at a time from the server, if that option is offered. Call the network option "campus only". |
| **LMS-PL-15** (FTEES) | Sending every section's student list to another system is a disclosure of personal data. M is a guess with no specification. | Medium | No data sharing agreement, no build. Effort: "unknown until the spec". |
| **LMS-PL-06** (VLP migration) | An L commitment with no sample. Moodle backups carry HTML, embedded files (`@@PLUGINFILE@@`) and answer keys. Who owns the teachers' materials is also undecided. | Medium | A 2–3 day spike on a real export first; size it after. Imported HTML goes through the same cleaning as typed content. |
| **LMS-PL-11** (class export file) | A class file holds the answer keys, and files get emailed around. | Medium | Copying from section to section inside ATLAS first. If export is built, a quiz's answer keys go only to its own teachers, and every export is logged. |
| **UIS-PL-53** (TOR deficiency remarks) | A free-text field on the TOR breaks theme 1's own rule: "data comes only from the posted record, never typed into the document". | Medium | Take the remark from the unmet requirements ATLAS already tracks (`requirementsFor`, `academic.js:214-216`), using wording from a fixed list. Still S. |
| **UIS-PL-50** (editable footer) | An editable footer can drop "Valid only with the registrar's signature and the school's dry seal…" (`documents.js:198`) and the verification line. | Medium | Header lines and address editable. The validity note, QR code and verification code fixed (conflict 10). |
| **UIS-PL-35** (legacy import) | Crediting accepts only passing grades and courses in today's catalog, one subject at a time, by one person with `academic.records` and no second check (`academic.js:604-620`). An import by the same route lets one person write thousands of grades. Old records have failing grades, retired remarks (NPE, S) and retired course codes. | High | Maker-checker on each batch, per-campus counts and checksums (first council), course and remark mapping tables. Only after `academicRecords` is in a table. **L, not M.** |
| **UIS-PL-21** (graduation record) | It goes on the TOR permanently. For an SUC the authority is the Board of Regents' resolution (no CHED special order). | Medium | The registrar records it, a second person confirms it against the BOR resolution, and it cannot be changed once printed. |
| **PL-29** (RFQ without a supplier) | The request is **right**: an RFQ goes to several suppliers or is posted publicly. The harm would be letting "no supplier" spread to the quotes, the abstract or an approved PO (PL-30). Today's PO quotes are optional, with no minimum of three for SVP (`finance-supply.js:209`). | Low | RFQ with no supplier. Each quote names one, and the award and PO name one. But ATLAS has **no RFQ** at all: this is part of PL-05, not an S. |

## 3. Existing defects these rows would build on (fix first, S each)

1. **A voided check number can be issued again.** The duplicate check looks only at vouchers now paid
   (`finance-cash.js:261`). Voiding clears `checkNo` and keeps the old number only in `d.voided` (`:276-277`). Any
   RCI (PL-36) or ACIC (PL-47) would then list one check number twice. Voiding also sets `receipt: null`, which
   erases the Box E proof that a check was released before it was voided. Keep it in `voided`.
2. **A PO without a PR, and a PO larger than its PR** (`finance-supply.js:198-210`). This defeats PL-27, 28 and 119
   before they are built.
3. **Learn final grades can change after the grade sheet is submitted or posted.** `PUT /api/classes/:id/final-grades`
   never checks the sheet (`classroom.js:452-475`). The posted record keeps its snapshot, so Learn and Academic stop
   agreeing, and the student sees a different grade in each. LMS-PL-10, 16 and 20 add more ways to change Learn's
   numbers, so lock them once the sheet is submitted.
4. **A custom account title can be changed after it is used** (`finance.js:606`). See PL-65.

Also: fmis.md cites the Finance rollback as `server/api.js:1251`. It is now at `api.js:1311-1320`.

## 4. Sizes that are too small

| Row | Matrix | Realistic | Why |
|---|---|---|---|
| PL-27 | S | **M** | The PO and ORS paths (defect 2); the lock needs the prescribed level. |
| PL-29 | S | **(in PL-05), M** | No RFQ document exists: number series, print, link to the PR, quotes. |
| PL-37 (and 41, 46) | S | **M**, and after the reports | Users have no office in Finance; the office head is a typed name (`finance.js:313`). "Head of the preparer's office" has nothing to read. Three of the reports to be signed do not exist (RCI, PL-36; Report of ADA Issued, PL-39; RAAF for checks, PL-44). The name has to be frozen when the report is signed. |
| PL-51 | S | **M** | The MDS is hard-coded per fund: funds 01 and 07 use the MDS cash account with no bank account (`finance.js:149-157`). A "type" flag on bank accounts would be a second source of truth, and fund 01 checks carry no bank account for an ACIC to list. It goes with theme 4 (PL-42, M). |
| PL-109 | S | **M** | Two-step disposal and batch numbering (section 2). |
| PL-110/111 | S | S, or **M** for batch ICS | Section 2. |
| PL-12 | M | **M–L** | The office on an ORS, PR, PO and RIS is unchecked free text (`finance-budget.js:191`, `finance-supply.js:135, 346`). Office codes must be checked and existing documents cleaned before an allocation can be charged by office. The hierarchy (PL-19) also feeds into it. |
| PL-117 | M | **L** | Files must go in the encrypted blob store (`server/dms/blobs.js`, as `server/forms.js` does), never in `db.json`. They must be read-only once Box C certifies. They need a retention period (COA, about 10 years), backups of the blobs, and masking for IDs and bank details. The Finance rollback does not cover blobs. |
| UIS-PL-35 | M | **L** | Section 2. |
| LMS-PL-15 | M | **Unknown** | No spec, no data sharing agreement. |
| LMS-PL-06 | L | **Unknown**; spike S | No sample. |
| PL-36 / PL-47 | M | M, **after PL-31 (M)** | The RCI and ACIC are completeness controls over check stock. With typed check numbers and no check booklets (PL-31 Partly), a skipped or spoiled blank check is never recorded, so the reports cannot show gaps. |
| LMS-PL-20 | S | S, plus the lock (defect 3) | Without the lock, an in-class score grid is one more way to change grades after posting. |

Sizes I accept: PL-04, 22 (L); PL-24, 25, 26, 28, 54, 55 (M); PL-52 (S, if limited to *check* payments: ADA
payments never get a Box E receipt, so "paid, no receipt" would list every ADA as an unreleased check);
LMS-PL-11, 14, 16, 18 (M); UIS-PL-33 (L); UIS-PL-21 (M); UIS-PL-42, 53 (S).

## 5. Risks of building before the deferred gates

The owner deferred the safeguards on 2026-11-30 ("keep note of the safeguards for later"). fmis.md itself says
"nothing in this matrix should be built before the storage move". These rows make that concrete:

- **Storage.** Every Finance write takes a deep copy of every `fin*` collection (`api.js:1311`). Each new collection
  (PPMPs, APP versions, price lists, routing logs, attachment metadata) makes **every** Finance write slower.
  New collections not named `fin*` are left out of the rollback entirely. Attachments (PL-117), question banks
  (LMS-PL-18), rubrics (LMS-PL-16), legacy records (UIS-PL-35) and class copies (LMS-PL-11) are all volume. Build
  them on `db.json` and the work is done twice, at cut-over.
- **The audit log is trimmed** at 30,000 entries for Finance (`finance.js:102`) and 20,000 for Academic
  (`academic.js:63`). APP amendment history, routing timestamps (PL-55), grade-weight changes and import batches
  must live on the document itself, never only in the audit log.
- **Separation of duties.** Administrators still hold every transactional permission. Each new approval (PPMP and
  APP approval, the IIRUSP's approval, the graduation record, legacy import batches, class weight changes) must
  check maker ≠ checker in its own route from the first commit. Otherwise it inherits the gap, and the later fix
  has more places to cover.
- **The prescribed level** (owner decision 5) is the natural home for the PL-27 lock, the PL-119 block and anything
  COA prescribes in the ACIC. One-off locks built now become a second lock mechanism to unpick.
- **Academic is "not yet".** UIS-PL-21, 33 and 35 write official records into `academicRecords` while it is still a
  JSON array.

**What I concede (the cost of not shipping):** the read-only reports in batch B add no data and no new powers. Holding
them for the gates buys nothing. The Fund 05 pilot also needs the cashier's registers.

## 6. Suggested batches, from my lens

- **A. Fix first (S each, under 1 week together):** the four defects in section 3.
- **B. Read-only reports from existing data (S):** PL-52 (checks only), PL-110/111 (one row per unit, labelled),
  UIS-PL-42, UIS-PL-53 (taken from the requirements), LMS-PL-20 (after defect 3), PL-65 (hide only).
- **C. The cashier's registers, after PL-31's check booklets:** PL-36, 37/41/46 (once offices and users are linked),
  47 (prescribed layout), 51 (with theme 4), 54.
- **D. After the storage gate:** PL-117, PL-55, LMS-PL-10 (frozen weights), 11, 14, 16, 18; UIS-PL-21, 35.
- **E. The procurement wave:** PL-12, 13, 04, 22, 24, 25, 26, 27 (with the PO rule), 28, 119, 29 (inside PL-05).
- **Do not build:** ACIC column and signature switches (PL-48–50); "warn" or "off" for the PPMP control
  without an end date; free-text TOR remarks; any claim of lockdown; an editable validity note on documents;
  deleting accounts, beyond hiding them.
- **Wait for an answer:** LMS-PL-06 (sample), LMS-PL-15 (spec and data sharing agreement), UIS-PL-33/44 (decision and
  meaning), PL-17 and PL-92 (vendor quirks; PL-94 with year-end closing), PL-13 (FRA sample).

## Questions for CBSUA this round adds

1. **PL-27/119:** are POs ever made without a PR (emergency purchases, or repeat orders)? If so, under which RA 12009
   mode, and who confirms it is in the APP?
2. **PL-109:** who inspects and who approves a disposal of semi-expendable property, and is that before the item is
   taken off the books?
3. **PL-110:** is one ICS issued for a batch of identical items (for example 50 chairs), or one per unit?
4. **UIS-PL-44:** is "Form 137 for printing" the laboratory school's SF10, or the registrar's request letter to a
   student's former high school?
5. **LMS-PL-10:** after the first scores are in, may a teacher change the weights, and who approves the change?

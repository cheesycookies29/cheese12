# Round 1 — Architect: the 47 Missing rows against the code and the data model

**Lens:** what the code has today, what each row would add to the data model, and which rows share one piece of
work. Checked against `lms/` on 2026-12-09 (the last feature commit is 16f9d91; nothing touching these rows was built
after the 2026-11-30 review). Paths are relative to `lms/`.

## 1. Verdict in short

- **42 of the 47 hold as Missing.** Five say less than the code does: FMIS PL-65 and UIS-PL-42 are **Partly**, UIS-PL-53 and
  UIS-PL-50 are **Partly** (UIS-PL-50 only marginally), and FMIS PL-29 is **Configurable for now** under the owner's forms rule. FMIS
  PL-27 stays Missing, but only because of owner decision 3: the request as typed is already true.
- **For many rows the data is already recorded and only the report is missing.** The RCI, the ACIC, unreleased checks, FAR No. 4,
  RegSPI, RSPI and IIRUSP are read models over `finDvs`, `finLddaps`, `finJournals` and `finProperty`. They add no new
  transactional data, so they are the safest work while the storage gate stays open.
- **The 47 rows come down to about 12 pieces of work**, not 47 (section 3). The biggest is procurement planning (9 rows). Its
  real foundation is not the PPMP but **one office list that users belong to**. Today offices are free text on the PR
  and the ORS.
- **LMS-PL-14 cannot be built as asked** in a browser. What can honestly be offered is in section 5.

## 2. Ground rules for any build below

1. **The storage gate is still open**, and the safeguards were deferred on 2026-11-30. Reports and prints (read models)
   add no risk. New transactional collections (PPMP, APP, allocations, attachments, graduations, rubrics) do. I put
   them after the quick wins and ask the owner to decide on them with the safeguards (section 6).
2. **New Finance collections must be named `fin*`.** The rollback in `server/api.js:1311` snapshots every `fin*`
   key on each Finance write; a collection with another name falls outside it. A second consequence is that the
   snapshot is a deep clone of all `fin*` data on every write, so PPMP lines (offices × items × versions) make every
   Finance POST slower. They are acceptable on `db.json` at one school's size, but the PPMP should keep its lines inside the
   document and keep no derived balances.
3. **Uploaded bytes are not in the rollback.** `createFileStore` (`server/files.js:31`) writes to `data/files` and to
   `db.data.files`, which is not `fin*`. Finance attachments need their own metadata collection (`finFiles`), so a rolled-back
   request leaves only an orphan file on disk, never a dangling reference.
4. Every user-visible piece below includes its guide update and screenshots (CLAUDE.md). The sizes include them.

## 3. Shared pieces of work (each closes several rows)

| # | Piece | Rows it closes | What it is |
|---|---|---|---|
| A | **One office list, with membership** | PL-12, 13, 22, 28, 119, 04; PL-37/41/46 if "preparer's office"; PL-55 | `finSettings.offices` (code, name, head as free text) plus `parent` (division → unit, PL-19), `headUserId`, and `user.officeCode`. Validate `office` on PR and ORS against it (today it is `String(body.office)`, unchecked: `finance-supply.js:136`, `finance-budget.js:191`). |
| B | **Reports kit** | PL-36, 52, 53, 54, 47–50, 109–111, 13; later 92/94 | One period picker (day, month, quarter, year, range), the report header and signature block, and a **table → .xlsx writer**. There is no such writer: `toXlsx` (`server/pdf/convert.js:700`) writes converted PDF pages, not rows. |
| C | **Signatory slots by rule** (theme 2, the smallest part) | PL-37, 41, 46, 49 | A report's slot resolves to a role key, "head of office X" (from `offices[].head`), or a named person, and is frozen on the printed copy. |
| D | **Bank account type** (theme 4, the smallest part) | PL-51, and the ACIC's scope | `bankAccounts[].kind`: `mds` (government servicing bank) or `commercial`. |
| E | **Document folder: routing log and attachments** | PL-55, PL-117 | One component on PR, PO, IAR, ORS, DV and liquidations: a `trail` of received and acted events per office, and `finFiles` attachments with a required checklist per transaction type at Box C (`docsComplete: true` is set blindly today, `finance-cash.js:224`). |
| F | **Procurement planning** | PL-22, 24, 25, 26, 27, 28, 119, 04 | `finPriceList`, `finPpmps`, `finApps`, and PR lines linked to PPMP lines (section 4). |
| G | **Multi-item property documents** | PL-109, 110, 111 | Today every item gets its own ICS number and its own IIRUP number (`finance-supply.js:573`, `:589`), so an ICS of ten chairs is ten ICS. Issue several items on one ICS, and dispose of several items on one IIRUSP. |
| H | **Statements from an account activity map** | PL-92, PL-94 | Each account's cash-flow activity (operating, investing, financing) and equity movement type, with defaults by account group that the school can change. |
| I | **Letterhead and footer** | UIS-PL-50; HRIS PL-026 (Partly); the header in theme 3 | Per campus: address lines, up to three logos, and a footer line per printed form (an ISO document code and revision, if CBSUA uses them). Rendered by one shared function. Today about ten view files build their own print head (`academic/views/documents.js:239`, `finance/views/print.js:14`, `hris/views/payroll-gov.js:154`, `academic/views/reports.js:39`). |
| J | **Academic record prints** | UIS-PL-42, 21, 53 | New built-in prints from the posted record, in the same spirit as owner decision 1 (record prints are not the deferred templates). |
| K | **Import framework** (X-PL-01) | UIS-PL-35, LMS-PL-06, LMS-PL-18, PL-26 | A template, a dry run with errors per row, one batch with a log and an undo. `shared/csv.js` and the .xlsx reader (`server/pdf/office-ooxml.js:595`) exist. |
| L | **Class content package** | LMS-PL-11, 18, 06 | One JSON format for a class's lessons, resources, activities and questions (no student data). Copying, export and import, the question bank and the VLP converter all read or write it. |
| M | **Grading policy** | LMS-PL-10, 16, 20 | Activity types, weights and scoring live with the section when the school allows it. `standing()` reads them (`server/classroom.js:407`). |

## 4. Row by row

Status: **M** Missing confirmed; **P** Partly; **C** Configurable; **NB** do not build as asked. Size is S/M/L as in
the matrix, for one developer with tests and guides.

### FMIS — budget and procurement planning (pieces A, F)

| Row | Code check | What it would touch | Size | Needs first |
|---|---|---|---|---|
| PL-12 office allocations | **M.** Allotments carry fund, PAP and class only (`budgetLine`, `finance-budget.js:87`). The ORS has an `office`, but it is unchecked text, so even "obligations by office" is unreliable. | New `finAllocations {allotmentId, office, amount, ref, date}`. A check at Box B (`/obligations/:id/obligate`) that the ORS's office has allocation left, as a setting `finance.allocationCheck` (off, warn or block). A by-office view on the budget screen. | M | A |
| PL-13 FRA | **M.** T-30 is a reference layout only (`shared/form-catalog.js:82`). | A print over `finAllocations` and obligations, in kit B. | S after PL-12 (M with an unusual sample) | PL-12, B, the sample (Q7) |
| PL-17 monthly zero defaults | **M**, but there is nothing to default: ATLAS has no monthly program (revenue targets are yearly, `finance-cash.js:632`). | Only if the BED (monthly disbursement program) is built. | S inside a BED build | **Park** until BEDs are asked for |
| PL-04 APP/PPMP in realignment | **M.** | A PPMP vs allocation vs obligation view per office and object code. A realignment is recorded as an allotment modification: an adjusting allotment pair. `budgetLine` already takes `allowNegative` (`finance-budget.js:94`), but no screen uses it, and a pair is not linked as one modification. | M | F, PL-12 |
| PL-26 CSE prices | **M.** `finItems` have no price; the PR has a typed "Est. unit cost" (`finance/views/inventory.js:88`). | `finPriceList {fy, itemCode, description, unit, price, source}` with a CSV import. It supplies the default unit cost in PPMP and PR lines. | M (S without the import framework, using a one-off CSV upload) | K, or a one-off importer |
| PL-22 PPMP versions | **M.** No PPMP anywhere. | `finPpmps` (model below), office screens, approval by the office head, print. | L | A, PL-26 |
| PL-24 APP versions | **M.** | `finApps`, versioned like the PPMP. | M | PL-22 |
| PL-25 simpler APP updating | **M.** | The APP is a consolidation of the approved PPMP versions; an amendment re-consolidates the changed offices only. No retyping. | (in PL-24) | PL-22 |
| PL-27 PR needs an APP line | **M by owner decision 3.** As typed, the request (a PR without an APP) is already how ATLAS works (`POST /api/finance/prs`, `finance-supply.js:132`). | Step 1 (S): `appRef` text, required on submit. A setting `finance.requireAppRef` that, once on, the server refuses to turn off (the same pattern as UIS-PL-52's locked setting). Step 2: `appRef` is replaced by `ppmpLineId` per PR line; old PRs keep their text. | S, then in PL-28 | none (step 1) |
| PL-28 PR from the PPMP | **M.** | `lineItems()` (`finance-supply.js:111`) takes `ppmpLineId`. Description, unit and cost come from the PPMP line, and the office must match. | M | PL-22, PL-24 |
| PL-119 PR over the PPMP | **M.** | Balance per PPMP line = planned − Σ PR lines that are not cancelled. Checked on submit and approve; the setting is warn or block, with block once the APP is final. | (in PL-28; S on its own) | PL-28 |
| PL-29 RFQ without a supplier | **C for now.** The blank RFQ is in Document circulation under T-32 (`form-catalog.js:84`), the same basis on which PL-34, 35 and 112 became Configurable. As a record it is **M**: the PO keeps quotes (`finance-supply.js:209`), but there is no RFQ document. | `finRfqs {prId, no, items, sentTo[], quotes[]}`, with the PO's quotes taken from it. It belongs to the RFQ-to-NOD step of the procurement wave. | S (as a record) | PL-28; the modes of procurement under RA 12009 |

**PPMP and APP model (F).** I keep it flat and give the lines a stable identity, so that PR balances survive amendments:

```
finPpmps  { id, office, fy, version, type: indicative|final|amended|supplemental, status: draft|submitted|approved|superseded,
            supersedes, reason, lines: [{ key, pap, code (UACS object), itemCode?, description, unit, qty, unitCost,
            amount, mode, months[] }], submittedBy, approvedBy{headUserId,at} }
finApps   { id, fy, version, type, status, ppmps: [{ ppmpId, version }], approvedBy, bacResolutionNo }
PR line   + ppmpId, ppmpLineKey        (balance = line amount − Σ PR lines that are not cancelled; never stored)
```

One rule keeps it sound: **exactly one approved version per office and year is current**, and approving version n+1
marks version n superseded in the same write. A line `key` is carried across versions, so a PR linked to line `k` still
points at it after an amendment, and an amendment that cuts a line below what PRs already use is refused.

### FMIS — the cashier's reports (pieces B, C, D)

| Row | Code check | What it would touch | Size | Needs first |
|---|---|---|---|---|
| PL-36 RCI daily/monthly/yearly | **M** as a report. The data is complete: paid DVs with `mode`, `checkNo`, `paidDate`, `bankId` and `net`, and voided checks in `d.voided[]` (`finance-cash.js:276`). | `GET /api/finance/reports/rci?bank&fund&from&to`, a print and .xlsx. | S on kit B (M with the kit) | B |
| PL-37, 41, 46 signatory = head of office | **M.** Reports print fixed keys (`print.js:12`). `offices[].head` exists but is printed nowhere. | Kit C. "Head of office X" can be resolved today, from `offices[].head`. "Head of the **preparer's** office" cannot: users have no office (piece A). PL-41 (ADA issued) and PL-46 (checks on hand) also need their own reports, which do not exist (Report of ADA Issued is Partly under PL-39; there is no checks-on-hand report). | S (the rule); the reports are separate | C; Q4 (which office); A if "preparer's office" |
| PL-47 ACIC No., PL-48 allocation no., PL-49 signatures, PL-50 object code (remove) | **M** (no ACIC, `form-catalog.js:78` is a reference layout). | Build the ACIC (App. 39) **as prescribed**, per MDS account (D), from paid checks and voided checks. **Do not build the column switches now.** The ACIC No. is what the bank and COA match on. Each removal becomes S when the COA auditor's and the bank's written agreement arrives, and the switch then sits on the template. | M (the ACIC); S per removal later | B, D; written agreement |
| PL-51 ACIC only for DBP accounts | **M.** `bankAccounts` has `{id, name, number, fund, code}` (`server/finance.js:40`). | D: a `kind` flag on each account. Reports filter on it; `cashAccount()` (`finance.js:149`) can use it later. | S | none |
| PL-52 "Unreleased checks", PL-53 yearly | **M** as a report. "Paid, with no Box E receipt" is exactly `status==='paid' && !receipt` (`finance-cash.js:283`). | A report with age in days and the period picker. | S | B (or its own picker) |
| PL-54 Report of Disbursements (FAR 4) | **M.** Only journal lists. | A monthly report per fund from paid DVs and LDDAPs (by PAP, class and object code through the ORS line, `dvView`'s `charges`). | M | B; the DBM template |

### FMIS — routing, attachments, chart of accounts, statements, property

| Row | Code check | What it would touch | Size | Needs first |
|---|---|---|---|---|
| PL-55 Cashier receiving time | **M.** The DV keeps the time each step acted (`certifiedBy.at`, `approvedBy.at`, `finance-cash.js:224, 235`), not when a document was received. | E: `trail[] {at, office, action: received\|forwarded\|acted, by}` on each document, a **Receive** button per office queue, and a tracking report. | M (with PL-117) | A (office of the receiver) |
| PL-117 attachments travel | **M.** Finance documents take no files. Leave requests show the pattern (`hris-leave.js:594`, using the file store). | E: `finFiles {id, doc: {kind, id}, name, mime, size, by, at, label}`, its own download route checked by Finance permissions (the Learn file route requires a `sectionId`, `files.js:153`), and a required-attachments checklist per nature of payment at Box C. | M | Q12 (the checklist) |
| PL-65 delete unused accounts | **P.** Switching off exists (`PUT /api/finance/accounts/:code`, `finance.js:604`). Switched-off accounts leave every pick list (`finance/state.js:49`), and posting to them is refused (`finance.js:116`). | Delete only **added** accounts never posted to; never delete defaults (`mergeChart` adds them back, `finance.js:79`); a "Hide switched-off" filter on the chart. **A gap I found:** an account with a balance can be switched off today. Refuse that. | S | none |
| PL-92 SCNA/E title | **M** (no statement; `FINANCE-PLAN.md:273`). | Build the SCNA/E under its PPSAS title, from equity accounts and the year's surplus (`statements/position` already computes `net`, `finance.js:723`). | M | H; Q8 |
| PL-94 Cash flows and Notes | **M.** | SCF by the direct method: each cash line in `finJournals` is classified by its counter-lines' activity (H), and lines are split in proportion when an entry is mixed. The Notes are a text template with schedules (PPE, receivables, payables) filled from existing reports. | L (SCF M + Notes M) | H; Q8 samples |
| PL-109 IIRUSP | **M** as a print. Disposal records mode, IIRUP number and appraised value (`finance-supply.js:609`), one item per number. | G: dispose of several items in one action under one number, then the IIRUSP print. The same applies to PPE's IIRUP, which is also not printed. | S (print) + S (batch disposal) | G; Q15 (annex version) |
| PL-110 RegSPI | **M.** ICS issues exist only in each item's `history[]`, and the expense journal carries `source.kind:'ics'` (`finance-supply.js:576`). | A register over `finProperty[].history`, per fund and period, with returns and disposals as later columns. It reads better once one ICS can hold several items (G). | S | G (recommended), B |
| PL-111 RSPI | **M.** The same data. | A monthly report that agrees with the GJ entries made at issue. It is the basis of the issue JEV, as the RSMI is for supplies (`/api/finance/rsmi`, `finance-supply.js:413`). | S | PL-110 |

### LMS (pieces K, L, M)

| Row | Code check | What it would touch | Size | Needs first |
|---|---|---|---|---|
| LMS-PL-06 VLP migration | **M.** | A converter from VLP's export into the class package (L). If VLP is Moodle, the `.mbz` is a gzip tarball: `node:zlib` plus a small tar reader, no dependency. Quizzes come in through the PL-18 parsers. | L | L, PL-18; **a sample export** (Q10) |
| LMS-PL-10 teacher-defined types | **M.** `activityTypes` is one school-wide collection, edited by an administrator (`admin.js:607`). `standing()` reads it directly (`classroom.js:409`). | M: `settings.learn.gradePolicy {mode: school\|class, required[], minShare, maxShare}`; `section.activityTypes` when the mode is `class`; a server check that the weights total 100% and stay within limits; the weights printed on the grade sheet (Academic) for the dean. A posted grade keeps the types it was computed with. | M | Q5 (policy) |
| LMS-PL-11 copy and back up a class | **M.** | L: `GET /api/classes/:id/package`, `POST /api/classes/:id/copy-from {sectionId}` and `POST …/import`. Files are scoped to a section (`files.js:153`), so a copy **duplicates the file bytes** under the new section. Dates shift by the term offset. No submissions, attempts or scores are copied. | M | none |
| LMS-PL-14 no other tabs | **NB as asked** (section 5). | Integrity options on the quiz: `quiz.integrity {logLeave, fullScreen, oneAtATime, accessCode, networks}`. Leave events are appended to the attempt through the existing `PUT /api/attempts/:id` (`quiz.js:213`). | M | Q15 (which exams, which devices) |
| LMS-PL-15 FTEES | **M.** The enrollment list is per student, not section × teacher × student (`academic.js:1218`). | A CSV export of sections, teachers and enrolled students first (S); an API push only once FTEES's specification is known (M). | S–M | **FTEES spec** (Q9) |
| LMS-PL-16 rubrics | **M.** A score and feedback per submission (`classroom.js:377`); essay points per question. | `rubrics {ownerId, scope: teacher\|college, criteria[{label, levels[{label, points}]}]}`. `assignment.rubricId`; on a submission, `rubricScores[]`, whose total becomes `score` (the gradebook is unchanged). | M | M (piece) helps; samples (Q17) |
| LMS-PL-18 question import/export | **M.** Results export only. `validateQuestions` (`quiz.js:22`) is the single gate. | Parsers (CSV/.xlsx template, Aiken, GIFT) → `validateQuestions` → the quiz, or a course **question bank** `questionBanks {courseId, questions[]}`. Export to the same formats. | M | L (the package format); K for .xlsx |
| LMS-PL-20 scores for in-class work | **M.** A score needs a hand-in (`POST /api/submissions/:id/grade`); only a student creates a submission (`classroom.js:345`). | `assignment.inClass: true`. A teacher grid that writes submissions with `{inClass: true, submittedAt: null}`. `resultFor()` (`classroom.js:268`) already counts any submission with a score. | S | none |

### UIS

| Row | Code check | What it would touch | Size | Needs first |
|---|---|---|---|---|
| UIS-PL-21 graduation remark | **M.** Candidates only (`/reports/graduation`, `academic.js:1264`); no graduation record or status. | `graduations {studentId, programId, curriculumId, date, honors, approvalRef, preparedBy, approvedBy}` prepared by the registrar and approved by someone else. The TOR payload prints the remark (`documentPayload`, `academic.js:979`). An SUC's authority is usually the Board of Regents' approval of the list of graduates, not a CHED special order; to confirm (Q1). | M | Q1 wording; separation of duties |
| UIS-PL-33 Form 137 (lab HS), UIS-PL-44 Form 137 Sipocot | **M.** Academic is tertiary only. The LRN is captured (`shared/registration.js:84`); T-45 is a reference layout (`form-catalog.js:98`). | A basic-education record would need its own parts: grade levels, quarters, learning areas, the DepEd scale, and a general average. That is a **second grading model** beside 1.00–5.00, touching `shared/academic.js`, grade sheets, the TOR engine and reports. | L | **CBSUA's decision** (Q3) whether ATLAS keeps lab HS records at all |
| UIS-PL-35 old records | **M.** Crediting one subject at a time (`academic.js:616`). The model is ready: records carry `source` (`credited`, `grade-sheet`), so `legacy` fits without a schema change. | An import through K, with term names, a per-campus count and a checksum, and one logged batch with an undo. | M | K; **the storage gate** (the earlier council's condition for any UIS import) |
| UIS-PL-42 GWA certification | **P.** The term GWA prints on the COG and the cumulative GWA on the TOR (`documents.js:196, 204`; `academic.js:979–985`). There is no standalone certificate. | A seventh entry in `DOCUMENT_TYPES` (`shared/academic.js:62`), with a term-or-cumulative option and a letter body. The fee, the request, the order of payment, holds and the QR code all follow automatically. | S | Q2 sample |
| UIS-PL-50 editable header/footer | **P** (marginal). The header comes from Branding (name, logo) and the campus name (`academic.js:977`); there are no address lines, no extra logos and no footer text. | I (the letterhead): `campuses[].letterhead {lines[], logos[]}` and `settings.printFooters {formKey: text}`, rendered by one function used by all prints. What stays fixed: the QR code, the verification code and "Nothing follows". | M | Q1 header lines |
| UIS-PL-53 TOR deficiency remarks | **P.** An issued document has a `note` printed in the footer (`academic.js:1007`, `documents.js:246`), but it holds system notes only. Admission requirements are tracked (`requirementsFor`, `academic.js:214`). | `remarks` on the TOR: **derived** from unmet requirements ("Lacking: Form 137") plus an optional typed line, frozen in the payload. | S | Q1 sample |

## 5. Infeasible, or should not be built as asked

1. **LMS-PL-14, lockdown.** A web page cannot see or stop other applications, other devices or a second browser.
   `visibilitychange` and `blur` events say only that the page lost focus, and they are easy to fake from the console.
   Honest offer: (a) **log page-leave events** and show them to the teacher as a signal, never as an automatic penalty;
   (b) a full-screen request; (c) one question at a time, with no going back; (d) shuffled choices and question pools (PL-18's bank);
   (e) an access code given out in the room; (f) a limit to the campus networks (`security.schoolNetworks` exists, but
   behind Cloudflare the client address must come from `clientIp()` in `server/ratelimit.js`, which already serves the rate limits). For high-stakes exams in
   school laboratories, later: accept only **Safe Exam Browser** (by checking its request header hash) as an opt-in per exam.
   The quiz screen and the guide must say what each option does and what it does not do.
2. **PL-47, 48, 50 (removing ACIC columns).** Do not build switches ahead of the written agreement; build the prescribed
   App. 39. PL-49 (the signature block) is only a template slot, but it needs the same agreement.
3. **PL-65 as literally asked.** Never delete an account that has a posting or a default account. Delete only added accounts never posted to.
4. **PL-27 as typed.** Build the control (a PR cites the APP), not the request.
5. **PL-17.** Nothing to build until a monthly program exists. Park it.

## 6. Build batches, in dependency order

Each batch can be approved on its own. The safeguards (storage, uncapped audit, separation of duties) are still
deferred. **Batches 1–3 are mostly read models and prints** and add little new data. **Batches 5–6 create new
transactional records** and should be approved together with a decision on the safeguards.

| Batch | Contents | Rows closed | Size | Why here |
|---|---|---|---|---|
| **1. Quick wins** | PR `appRef` with the lock-on setting; bank `kind` flag; chart: delete never-used added accounts, hide switched-off accounts, refuse switching off an account with a balance; unreleased checks report; in-class scores; GWA certificate; TOR deficiency remarks | PL-27 (step 1), PL-51, PL-65, PL-52, PL-53, LMS-PL-20, UIS-PL-42, UIS-PL-53 | ~8 × S, about 3–4 weeks | No dependencies; each is a field, a report or a built-in print |
| **2. Reports kit and the cashier's and property reports** | Kit B (period picker, header and signature block, .xlsx table writer) and kit C (signatory rule) → RCI, ACIC as prescribed, FAR No. 4; multi-item ICS and batch disposal (G) → IIRUSP, RegSPI, RSPI | PL-36, 37, 41*, 46*, 47–50 (prescribed ACIC; removals wait), 54, 109, 110, 111 | M + 6 × S, about 5–6 weeks | The data is already recorded; *PL-41/46 also need their own reports (Report of ADA Issued, checks on hand), which go in the same batch |
| **3. Letterhead and graduation** | Piece I across Academic, Finance and People prints; the graduation record | UIS-PL-50 (+ HRIS PL-026), UIS-PL-21 | 2 × M | I touches every print, so it is done once, before more prints are added |
| **4. Learn content and grading** | The class package and copying; question import, export and bank; the grading policy; rubrics; integrity options | LMS-PL-11, 18, 10, 16, 14 | 5 × M, about 8–10 weeks | L comes first: PL-18 and later PL-06 write into it |
| **5. Document folder** | Routing log and attachments on Finance documents, with the Box C checklist | PL-55, PL-117 | M+M (one design) | Needs A's office list for "received by"; new files on disk |
| **6. Procurement planning wave** | A (offices, hierarchy, membership, PR/ORS validation) → PL-12 allocations → PL-13 FRA → PL-26 price list → PL-22/24/25 PPMP and APP → PL-28/119 PR from the PPMP (the typed `appRef` becomes a line link) → PL-04 the plan vs budget view and realignment → PL-29 RFQ in the RFQ-to-NOD step | PL-12, 13, 26, 22, 24, 25, 28, 119, 04, 29, PL-27 (step 2) | L + L + 4 × M, about 14–18 weeks | **Timing conflict.** The FY 2028 indicative PPMP is due in early 2027. If ATLAS is to carry it, this wave starts **before** batches 3–4, and the owner must decide the safeguards first. Otherwise CBSUA prepares the FY 2028 indicative PPMP outside ATLAS, and the wave aims at the FY 2028 final or amended versions. |
| **7. Financial statements** | Activity map H → SCNA/E, SCF, Notes | PL-92, PL-94 | L | Waits for CBSUA's samples (Q8); no other row depends on it |
| **Parked** | Monthly program defaults; Form 137; legacy records; VLP migration; FTEES | PL-17; UIS-PL-33, 44; UIS-PL-35; LMS-PL-06; LMS-PL-15 | — | Each waits on a decision, a sample, a specification or the storage gate |

**Critical path inside batch 6:** the office list (A) is the first commit, because PL-12, the PPMP's owner, the head-of-office approval
and the PR check all key on `office`. Today that is free text on PRs and ORSs, so existing records need a one-time mapping
to office codes (a dry run listing the unmatched values, then a fix by the budget officer). Build the PPMP and the APP
in one release; a PPMP with no APP gives the BAC nothing new.

## 7. What I need from the other members

- **Guardian:** confirm the RA 12009 IRR terms for the PPMP and APP version types, and whether the SUC graduation authority is the
  BOR resolution (UIS-PL-21). Also check refusing to switch off an account with a balance (PL-65), and the lock-on rule for `appRef`.
- **Controller:** whether PL-37/41/46 mean the Cashier's Office head (S today, from `offices[].head`) or the preparer's office
  (which needs piece A); the FAR No. 4 layout; whether RegSPI and RSPI must agree with the issue JEVs monthly.
- **Advocate:** the screens for the PPMP (office users) and the in-class score grid, and the wording of the integrity options
  so that teachers are not promised a lockdown.
- **Skeptic:** challenge the batch 6 timing, and whether batches 1–3 may go ahead while the safeguards are deferred.
